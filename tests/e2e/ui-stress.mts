// UI stress test for the two single-cycle pages.
// For each random program: type it into the editor, click every encoding step of every instruction,
// press → through every datapath step, then compare the final register panel with the processor model.
//
// Needs:  npm i -D puppeteer-core     and a running dev server (npm run dev).
// Usage:  npm run test:ui -- 15       (programs per page, default 12)
// Env:    BROWSER=path\to\chrome-or-edge.exe   APP_URL=http://localhost:5173
import puppeteer from 'puppeteer-core'
import { assemble, BASE_ISA, EXT_ISA } from '../../src/lib/riscv.ts'
import { commit, evaluate, makeState } from '../../src/lib/cpu.ts'
import { evaluateExt } from '../../src/lib/cpuExt.ts'
import { compact } from '../../src/lib/format.ts'

const PROGRAMS = Number(process.argv[2] ?? 12)
const URL = process.env.APP_URL ?? 'http://localhost:5173'
const BROWSER = process.env.BROWSER ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'

let seed = Number(process.env.UI_SEED ?? 7)
const R = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff }
const int = (lo: number, hi: number) => lo + Math.floor(R() * (hi - lo + 1))
const pick = <T,>(xs: T[]) => xs[Math.floor(R() * xs.length)]

const BASE_OPS = ['add', 'sub', 'and', 'or', 'slt', 'addi', 'andi', 'ori', 'slti', 'lw', 'sw', 'beq', 'jal']
const EXT_OPS = [...BASE_OPS, 'sll', 'srl', 'sra', 'sltu', 'xor', 'slli', 'srli', 'srai', 'sltiu', 'xori', 'bne', 'blt', 'bge', 'bltu', 'bgeu', 'lui', 'auipc']

/** Registers get random starting values; x9 is the data pointer; branches and jumps go forward so programs end. */
function program(ops: string[]): string {
  const lines: string[] = []
  for (const r of [1, 2, 3, 4, 5, 6, 7, 8, 10, 11]) lines.push(`addi x${r}, x0, ${int(-2048, 2047)}`)
  lines.push('addi x9, x0, 1024')
  const n = int(5, 10)
  const reg = () => pick([0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13])
  for (let k = 0; k < n; k++) {
    const op = pick(ops)
    const left = n - k
    if (['add', 'sub', 'and', 'or', 'slt', 'sll', 'srl', 'sra', 'sltu', 'xor'].includes(op)) lines.push(`${op} x${reg()}, x${reg()}, x${reg()}`)
    else if (['slli', 'srli', 'srai'].includes(op)) lines.push(`${op} x${reg()}, x${reg()}, ${int(0, 31)}`)
    else if (['addi', 'andi', 'ori', 'slti', 'sltiu', 'xori'].includes(op)) lines.push(`${op} x${reg()}, x${reg()}, ${int(-2048, 2047)}`)
    else if (op === 'lw') lines.push(`lw x${reg()}, ${4 * int(0, 8)}(x9)`)
    else if (op === 'sw') lines.push(`sw x${reg()}, ${4 * int(0, 8)}(x9)`)
    else if (op === 'jal') lines.push(`jal x${reg()}, ${4 * int(1, Math.min(3, left))}`)
    else if (op === 'lui' || op === 'auipc') lines.push(`${op} x${reg()}, 0x${int(0, 0xfffff).toString(16)}`)
    else lines.push(`${op} x${reg()}, x${reg()}, ${4 * int(1, Math.min(3, left))}`)
  }
  return lines.join('\n')
}

function expected(src: string, ext: boolean) {
  const asm = assemble(src, 0x1000, ext ? EXT_ISA : BASE_ISA)
  if (!asm.ok) throw new Error('generator made an invalid program:\n' + src)
  const by = new Map(asm.program.map(a => [a.addr, a]))
  let st = makeState(0x1000, { regs: {}, mem: {} })
  let cycles = 0
  for (let a = by.get(st.pc); a && cycles < 500; a = by.get(st.pc)) { st = commit(st, (ext ? evaluateExt : evaluate)(st, a)).state; cycles++ }
  return { regs: st.regs, cycles }
}

const browser = await puppeteer.launch({ executablePath: BROWSER, headless: true })
const page = await browser.newPage()
await page.setViewport({ width: 1440, height: 900 })
const errors: string[] = []
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
page.on('pageerror', e => errors.push('PAGEERROR ' + e.message))
const wait = (ms: number) => new Promise(r => setTimeout(r, ms))
const click = (t: string) => page.evaluate((t: string) => {
  const b = [...document.querySelectorAll('button')].find(x => x.textContent!.includes(t) && !(x as HTMLButtonElement).disabled) as HTMLButtonElement | undefined
  if (b) { b.click(); return true }
  return false
}, t)

let failed = false
for (const [route, ext] of [['single-cycle', false], ['single-cycle-extended', true]] as const) {
  const s = { programs: 0, instructions: 0, datapathSteps: 0, encodeClicks: 0 }
  for (let n = 0; n < PROGRAMS; n++) {
    const src = program(ext ? EXT_OPS : BASE_OPS)
    const exp = expected(src, ext)
    await page.goto(`${URL}/#/${route}`, { waitUntil: 'networkidle0' })
    await page.evaluate(() => localStorage.clear())
    await page.reload({ waitUntil: 'networkidle0' })
    await page.evaluate((src: string) => {
      const ta = document.querySelector('textarea')!
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(ta, src)
      ta.dispatchEvent(new Event('input', { bubbles: true }))
    }, src)
    for (let k = 0; k < 2; k++) await page.evaluate(() => { document.querySelectorAll('.init-row .icon-btn').forEach(b => (b as HTMLButtonElement).click()) })
    await wait(100)
    if (!(await click('Convert to machine code'))) { console.log(`FAIL ${route}: could not convert\n${src}`); failed = true; continue }
    await wait(150)
    const nInstr = await page.evaluate(() => document.querySelectorAll('.pl').length)
    for (let i = 0; i < nInstr; i++) {
      await page.evaluate((i: number) => (document.querySelectorAll('.pl')[i] as HTMLButtonElement).click(), i)
      const pills = await page.evaluate(() => document.querySelectorAll('.pill').length)
      for (let k = 0; k < pills; k++) { await page.evaluate((k: number) => (document.querySelectorAll('.pill')[k] as HTMLButtonElement).click(), k); s.encodeClicks++ }
    }
    await click('Run on the datapath')
    await wait(150)
    let presses = 0
    while (presses < 6000 && !(await page.evaluate(() => document.querySelector('.ex-head h2')?.textContent === 'Program finished'))) {
      await page.keyboard.press('ArrowRight')
      presses++
    }
    const ui = await page.evaluate(() => [...document.querySelectorAll('.reg')].map(r => r.querySelector('.reg-v')!.textContent))
    const tag = await page.evaluate(() => document.querySelector('.ex-tag')?.textContent ?? '')
    const diff = exp.regs.map((v, i) => (compact(v) !== ui[i] ? `x${i}: ui ${ui[i]} model ${compact(v)}` : '')).filter(Boolean)
    if (diff.length) { console.log(`FAIL ${route} program ${n}: ${diff.join(', ')}\n${src}`); failed = true }
    if (!tag.startsWith(`${exp.cycles} instruction`)) { console.log(`FAIL ${route} program ${n}: UI says "${tag}", model ran ${exp.cycles}`); failed = true }
    s.programs++
    s.instructions += exp.cycles
    s.datapathSteps += presses
  }
  console.log(`${route}: ${s.programs} programs, ${s.instructions} instructions, ${s.datapathSteps} datapath steps, ${s.encodeClicks} encoding steps`)
}
if (errors.length) { console.log('PAGE ERRORS ' + errors.slice(0, 10).join(' | ')); failed = true }
else console.log('no console or page errors')
await browser.close()
if (failed) process.exit(1)
