// Paste each RARS test program into the assembler page, click Run, and check RARS's pass rule in the UI.
// Needs:  npm i -D puppeteer-core,  npm run test:rars:fetch,  and a running dev server.
// Usage:  npm run test:ui:rars
// Env:    BROWSER=path\to\chrome-or-edge.exe   APP_URL=http://localhost:5173
import puppeteer from 'puppeteer-core'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..', 'rars', 'cache')
const URL = process.env.APP_URL ?? 'http://localhost:5173'
const BROWSER = process.env.BROWSER ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const SKIP = new Set(['csr.s', 'exception.s']) // need CSRs / traps, which the simulator leaves out

if (!existsSync(root)) { console.error(`No test programs in ${root}. Run "npm run test:rars:fetch" first.`); process.exit(1) }
const files = [
  ...readdirSync(root).filter(f => f.endsWith('.s')).map(f => join(root, f)),
  ...readdirSync(join(root, 'riscv-tests')).filter(f => f.endsWith('.s')).map(f => join(root, 'riscv-tests', f)),
].filter(f => !SKIP.has(f.slice(root.length + 1).replace(/\\/g, '/')))

const browser = await puppeteer.launch({ executablePath: BROWSER, headless: true })
const page = await browser.newPage()
await page.setViewport({ width: 1440, height: 900 })
const errors = []
page.on('pageerror', e => errors.push(e.message))
const wait = ms => new Promise(r => setTimeout(r, ms))
const click = t => page.evaluate(t => {
  const b = [...document.querySelectorAll('button')].find(x => x.textContent.includes(t) && !x.disabled)
  if (b) { b.click(); return true }
  return false
}, t)

const fails = []
for (const f of files) {
  const name = f.slice(root.length + 1).replace(/\\/g, '/')
  const src = readFileSync(f, 'utf8')
  const stdout = (/^#stdout:(.*)$/m.exec(src)?.[1] ?? '').replace(/\\n/g, '\n')
  await page.goto(`${URL}/#/assembler`, { waitUntil: 'networkidle0' })
  await page.evaluate(() => localStorage.clear())
  await page.reload({ waitUntil: 'networkidle0' })
  await page.evaluate(src => {
    const ta = document.querySelector('textarea')
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(ta, src)
    ta.dispatchEvent(new Event('input', { bubbles: true }))
  }, src)
  await wait(150)
  const errorSpec = /^#error on lines:(.*)$/m.exec(src)
  if (errorSpec) {
    const got = await page.evaluate(() => [...document.querySelectorAll('.diag-item--err .diag-line')].map(e => e.textContent))
    const want = errorSpec[1].split(',').map(s => 'Line ' + s.trim())
    if (JSON.stringify(got) !== JSON.stringify(want)) fails.push(`${name}: errors ${got}, expected ${want}`)
    continue
  }
  if (!(await click('Assemble & run'))) { fails.push(`${name}: did not assemble`); continue }
  await wait(200)
  await click('▶ Run')
  await wait(250)
  const status = await page.evaluate(() => document.querySelector('.tb-status')?.textContent)
  const out = await page.evaluate(() => {
    const clone = document.querySelector('.console').cloneNode(true)
    clone.querySelectorAll('.console-sys, .console-err, .dim').forEach(e => e.remove())
    return clone.textContent
  })
  if (status !== 'Finished — exit code 42' || out !== stdout) fails.push(`${name}: status "${status}", output ${JSON.stringify(out)}`)
}
console.log(`RARS tests through the UI: ${files.length - fails.length} / ${files.length} passed (${SKIP.size} skipped: ${[...SKIP].join(', ')})`)
fails.forEach(f => console.log('  FAIL ' + f))
if (errors.length) console.log('PAGE ERRORS ' + errors.join(' | '))
await browser.close()
if (fails.length || errors.length) process.exit(1)
