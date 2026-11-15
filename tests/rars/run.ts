// Runs RARS's own test programs through our assembler + simulator using RARS's pass/fail rules
// (from RARS test/Test.java):
//   • normal programs must terminate normally, with exit code 42 and exactly the expected #stdout:
//   • "#error on lines: a, b" programs must fail to assemble on exactly those lines
// Usage:  node --experimental-strip-types tests/rars/run.ts [folder]     (default: tests/rars/cache)
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { assembleProgram, LAYOUT_PRESETS } from '../../src/lib/asm/assembler.ts'
import { Simulator } from '../../src/lib/asm/sim.ts'

const root = process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), 'cache')
if (!existsSync(root)) {
  console.error(`No test programs in ${root}. Run "npm run test:rars:fetch" first.`)
  process.exit(1)
}

/** Tests that need features this simulator deliberately leaves out. */
const KNOWN_UNSUPPORTED: Record<string, string> = {
  'csr.s': 'control and status registers',
  'exception.s': 'trap handling (utvec, uepc, uret)',
}

const files = [
  ...readdirSync(root).filter(f => f.endsWith('.s')).map(f => join(root, f)),
  ...(existsSync(join(root, 'riscv-tests')) ? readdirSync(join(root, 'riscv-tests')).filter(f => f.endsWith('.s')).map(f => join(root, 'riscv-tests', f)) : []),
]

let pass = 0
const fails: string[] = []
const skipped: string[] = []
for (const path of files) {
  const name = path.slice(root.length + 1).replace(/\\/g, '/')
  if (name in KNOWN_UNSUPPORTED) { skipped.push(`${name} (needs ${KNOWN_UNSUPPORTED[name]})`); continue }
  const src = readFileSync(path, 'utf8')
  let stdin = '', stdout = '', errLines: number[] | null = null
  for (const line of src.split('\n')) {
    if (!line.startsWith('#')) break
    if (line.startsWith('#error on lines:')) errLines = line.replace('#error on lines:', '').split(',').map(s => parseInt(s.trim(), 10))
    else if (line.startsWith('#stdin:')) stdin = line.replace('#stdin:', '').replace(/\\n/g, '\n')
    else if (line.startsWith('#stdout:')) stdout = line.replace('#stdout:', '').replace(/\\n/g, '\n')
  }
  const p = assembleProgram(src, LAYOUT_PRESETS.rars.layout)
  const errs = p.lines.filter(l => l.kind === 'error')
  if (errLines) {
    const got = errs.map(l => l.line)
    if (JSON.stringify(got) === JSON.stringify(errLines)) pass++
    else fails.push(`${name}: expected assembly errors on lines ${errLines}, got ${got.length ? got : 'none'}`)
    continue
  }
  if (errs.length) { fails.push(`${name}: failed to assemble — line ${errs[0].line}: ${errs[0].error!.message}`); continue }
  const sim = new Simulator(p)
  sim.input = stdin
  sim.run(5_000_000)
  const st = sim.status
  if (st.kind !== 'exited') { fails.push(`${name}: ended abnormally — ${st.kind === 'error' ? st.message : JSON.stringify(st)}`); continue }
  if (st.code !== 42) { fails.push(`${name}: exit code ${st.code}, expected 42 (failing test number in gp: ${sim.regs[3]})`); continue }
  if (sim.console !== stdout) { fails.push(`${name}: stdout ${JSON.stringify(sim.console)}, expected ${JSON.stringify(stdout)}`); continue }
  pass++
}

const ran = files.length - skipped.length
console.log(`RARS tests: ${pass} / ${ran} passed${skipped.length ? `, ${skipped.length} skipped` : ''}`)
for (const s of skipped) console.log('  SKIP ' + s)
for (const f of fails) console.log('  FAIL ' + f)
if (fails.length) process.exit(1)
