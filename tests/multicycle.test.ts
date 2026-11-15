// Multicycle processor (section 7.4): the state table, cycle counts, a worked lw trace, and a
// differential test against the single-cycle model on random programs.
// Run: node --experimental-strip-types tests/multicycle.test.ts
import { MC_ISA, PROGRAM_BASE, assemble } from '../src/lib/riscv.ts'
import type { Assembled } from '../src/lib/riscv.ts'
import { commit, evaluate, makeState } from '../src/lib/cpu.ts'
import type { CpuState } from '../src/lib/cpu.ts'
import type { McMachine } from '../src/lib/multicycle.ts'
import { CYCLES, STATES, TC_MULTI, TC_SINGLE, codeClashes, cycle, fsmOutputs, mcReset, nextState, pathFor } from '../src/lib/multicycle.ts'
import { EXAMPLES } from '../src/lib/examples.ts'

let fails = 0
const eq = (got: unknown, want: unknown, what: string) => {
  const g = JSON.stringify(got), w = JSON.stringify(want)
  if (g !== w) { fails++; console.log(`FAIL ${what}\n  got  ${g}\n  want ${w}`) }
}
const ok = (c: boolean, what: string) => { if (!c) { fails++; console.log(`FAIL ${what}`) } }

// ---------------------------------------------------------------- Figure 7.45
eq(fsmOutputs('Fetch'), { AdrSrc: '0', IRWrite: '1', ALUSrcA: '00', ALUSrcB: '10', ALUOp: '00', ResultSrc: '10', PCUpdate: '1', Branch: '0', RegWrite: '0', MemWrite: '0' }, 'S0 Fetch outputs')
eq(fsmOutputs('Decode'), { AdrSrc: 'x', IRWrite: '0', ALUSrcA: '01', ALUSrcB: '01', ALUOp: '00', ResultSrc: 'xx', PCUpdate: '0', Branch: '0', RegWrite: '0', MemWrite: '0' }, 'S1 Decode outputs')
eq(fsmOutputs('MemWrite'), { AdrSrc: '1', IRWrite: '0', ALUSrcA: 'xx', ALUSrcB: 'xx', ALUOp: 'xx', ResultSrc: '00', PCUpdate: '0', Branch: '0', RegWrite: '0', MemWrite: '1' }, 'S5 MemWrite outputs')
eq(fsmOutputs('BEQ'), { AdrSrc: 'x', IRWrite: '0', ALUSrcA: '10', ALUSrcB: '00', ALUOp: '01', ResultSrc: '00', PCUpdate: '0', Branch: '1', RegWrite: '0', MemWrite: '0' }, 'S10 BEQ outputs')
eq(fsmOutputs('JAL'), { AdrSrc: 'x', IRWrite: '0', ALUSrcA: '01', ALUSrcB: '10', ALUOp: '00', ResultSrc: '00', PCUpdate: '1', Branch: '0', RegWrite: '0', MemWrite: '0' }, 'S9 JAL outputs')
eq(Object.values(STATES).map(s => s.num), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 'state numbers S0 … S10')
eq(nextState('Decode', 0b1100111), null, 'jalr has no arc out of Decode')
eq(pathFor(0b0000011), ['Fetch', 'Decode', 'MemAdr', 'MemRead', 'MemWB'], 'lw path')
eq(pathFor(0b0100011), ['Fetch', 'Decode', 'MemAdr', 'MemWrite'], 'sw path')
eq(pathFor(0b0110011), ['Fetch', 'Decode', 'ExecuteR', 'ALUWB'], 'R-type path')
eq(pathFor(0b0010011), ['Fetch', 'Decode', 'ExecuteI', 'ALUWB'], 'I-type path')
eq(pathFor(0b1101111), ['Fetch', 'Decode', 'JAL', 'ALUWB'], 'jal path')
eq(pathFor(0b1100011), ['Fetch', 'Decode', 'BEQ'], 'beq path')

// ---------------------------------------------------------------- section 7.4.4
const cpi = 0.11 * CYCLES.beq + (0.10 + 0.02 + 0.52) * 4 + 0.25 * CYCLES.lw
eq(Math.round(cpi * 100) / 100, 4.14, 'Example 7.7: CPI = 4.14')
eq(TC_MULTI, 375, 'Equation 7.4 with Table 7.7: 375 ps')
eq(TC_SINGLE, 750, 'Example 7.4: 750 ps')
eq(Math.round(100e9 * cpi * TC_MULTI * 1e-12), 155, 'Example 7.8: 155 seconds')

// ---------------------------------------------------------------- the lw walk-through (5 cycles)
{
  const asm = assemble('lw x6, 8(x9)', PROGRAM_BASE, MC_ISA)
  let m = mcReset(PROGRAM_BASE, { regs: { 9: 0x2000 }, mem: { 0x2008: 42 } }, asm.program)
  const seen: string[] = []
  const c0 = cycle(m); seen.push(c0.state); m = c0.after
  eq([m.pc, m.ir, m.oldPC], [0x1004, asm.program[0].code >>> 0, 0x1000], 'Fetch: PC ← PC + 4, IR ← instruction, OldPC ← PC')
  const c1 = cycle(m); seen.push(c1.state); m = c1.after
  eq([m.a, c1.ImmSrc], [0x2000, '00'], 'Decode: A ← x9; Instr Decoder ImmSrc = 00')
  const c2 = cycle(m); seen.push(c2.state); m = c2.after
  eq(m.aluOut, 0x2008, 'MemAdr: ALUOut ← x9 + 8')
  const c3 = cycle(m); seen.push(c3.state); m = c3.after
  eq([c3.adr, m.data], [0x2008, 42], 'MemRead: Adr = ALUOut through Result, Data ← 42')
  const c4 = cycle(m); seen.push(c4.state); m = c4.after
  eq([m.regs[6], m.state], [42, 'Fetch'], 'MemWB: x6 ← Data, back to Fetch')
  eq(seen, ['Fetch', 'Decode', 'MemAdr', 'MemRead', 'MemWB'], 'lw takes 5 cycles')
}

// beq: taken and not taken; the target is computed in Decode, PC loads it in BEQ only if Zero
{
  const asm = assemble('beq x1, x2, 12', PROGRAM_BASE, MC_ISA)
  for (const [x2, want] of [[5, 0x100C], [6, 0x1004]] as const) {
    let m = mcReset(PROGRAM_BASE, { regs: { 1: 5, 2: x2 }, mem: {} }, asm.program)
    m = cycle(m).after
    const d = cycle(m); m = d.after
    eq(m.aluOut, 0x100C, 'Decode computes OldPC + imm = branch target')
    const b = cycle(m); m = b.after
    eq([b.zero, b.PCWrite, m.pc, m.state], [x2 === 5 ? 1 : 0, x2 === 5 ? 1 : 0, want, 'Fetch'], `beq with x2 = ${x2}`)
  }
}

// jal: PC ← target in JAL, rd ← OldPC + 4 in ALUWB
{
  const asm = assemble('jal x1, 16', PROGRAM_BASE, MC_ISA)
  let m = mcReset(PROGRAM_BASE, { regs: {}, mem: {} }, asm.program)
  const states: string[] = []
  for (let i = 0; i < 4; i++) { const c = cycle(m); states.push(c.state); m = c.after }
  eq([states, m.pc, m.regs[1]], [['Fetch', 'Decode', 'JAL', 'ALUWB'], 0x1010, 0x1004], 'jal: 4 cycles, PC = target, ra = PC + 4')
}

// unknown opcode: the FSM has no arc out of Decode
{
  let m = mcReset(PROGRAM_BASE, { regs: {}, mem: {} }, [])
  m = cycle(m).after // fetches the empty word 0
  eq(cycle(m).next, null, 'opcode 0: no next state')
}

eq(codeClashes({ regs: {}, mem: { 0x1000: 7, 0x2000: 1 } }, assemble('add x1, x2, x3', PROGRAM_BASE, MC_ISA).program), [0x1000], 'starting data on top of the program is reported')

// ---------------------------------------------------------------- differential test against single-cycle
function runSingle(program: Assembled[], init: { regs: Record<number, number>; mem: Record<number, number> }, max: number): { st: CpuState; n: number } {
  const by = new Map(program.map(p => [p.addr, p]))
  let st = makeState(PROGRAM_BASE, init)
  let n = 0
  while (n < max) {
    const p = by.get(st.pc)
    if (!p) break
    st = commit(st, evaluate(st, p)).state
    n++
  }
  return { st, n }
}

function runMulti(program: Assembled[], init: { regs: Record<number, number>; mem: Record<number, number> }, max: number) {
  const code = new Set(program.map(p => p.addr))
  let m: McMachine = mcReset(PROGRAM_BASE, init, program)
  let n = 0, cycles = 0
  const perOp: Record<number, number[]> = {}
  let started = 0, op = 0
  while (n < max) {
    if (m.state === 'Fetch' && !code.has(m.pc)) break
    const c = cycle(m)
    if (c.state === 'Fetch') started = cycles
    if (c.state === 'Decode') op = c.op
    if (c.next === null) throw new Error('stuck')
    m = c.after
    cycles++
    if (m.state === 'Fetch') { n++; (perOp[op] ??= []).push(cycles - started) }
  }
  return { m, n, cycles, perOp }
}

let seed = 20261115
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff }
const ri = (lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1))
const reg = () => `x${ri(1, 12)}`

function randomProgram(len: number): string {
  const lines: string[] = []
  for (let i = 0; i < len; i++) {
    const k = ri(0, 9)
    const left = len - i - 1
    if (k <= 2) lines.push(`${['add', 'sub', 'and', 'or', 'slt'][ri(0, 4)]} ${reg()}, ${reg()}, ${reg()}`)
    else if (k <= 4) lines.push(`${['addi', 'andi', 'ori', 'slti'][ri(0, 3)]} ${reg()}, ${reg()}, ${ri(-2048, 2047)}`)
    else if (k === 5) lines.push(`lw ${reg()}, ${ri(0, 15) * 4}(x31)`)
    else if (k === 6) lines.push(`sw ${reg()}, ${ri(0, 15) * 4}(x31)`)
    else if (k === 7 && left > 0) lines.push(`beq ${reg()}, ${reg()}, ${ri(1, Math.min(left, 4)) * 4 + 4}`) // forward only
    else if (k === 8 && left > 0) lines.push(`jal ${reg()}, ${ri(1, Math.min(left, 4)) * 4 + 4}`)
    else lines.push(`addi ${reg()}, x0, ${ri(-50, 50)}`)
  }
  return lines.join('\n')
}

let programs = 0, instrs = 0, totalCycles = 0
for (let t = 0; t < 600; t++) {
  const asm = assemble(randomProgram(ri(1, 30)), PROGRAM_BASE, MC_ISA)
  if (!asm.ok) { fails++; console.log('FAIL random program did not assemble', asm.lines.find(l => l.error)); break }
  const init = { regs: { 31: 0x2000 } as Record<number, number>, mem: {} as Record<number, number> }
  for (let r = 1; r <= 12; r++) init.regs[r] = ri(-1000, 1000)
  for (let w = 0; w < 16; w++) init.mem[0x2000 + 4 * w] = ri(-99999, 99999)
  const s = runSingle(asm.program, init, 500)
  const mc = runMulti(asm.program, init, 500)
  programs++; instrs += mc.n; totalCycles += mc.cycles
  // data memory: compare every data word (the multicycle memory also holds the code)
  const data = (mem: Record<number, number>) => Object.fromEntries(Object.entries(mem).filter(([a]) => Number(a) >= 0x2000))
  if (JSON.stringify([s.st.pc, s.st.regs, data(s.st.mem), s.n]) !== JSON.stringify([mc.m.pc, mc.m.regs, data(mc.m.mem), mc.n])) {
    fails++; console.log(`FAIL differential: program ${t}\n${asm.program.map(p => p.canonical).join('\n')}`); break
  }
  for (const [op, list] of Object.entries(mc.perOp)) {
    const want = pathFor(Number(op)).length
    if (list.some(c => c !== want)) { fails++; console.log(`FAIL cycle count for op ${op}: ${list} want ${want}`); break }
  }
}

// every example program for the base processor also runs the same way (looping ones are cut off)
for (const ex of EXAMPLES.slice(0, 4)) {
  const asm = assemble(ex.source, PROGRAM_BASE, MC_ISA)
  if (!asm.ok) continue
  const init = { regs: Object.fromEntries(ex.regs.map(r => [r.reg, Number(r.value)])), mem: Object.fromEntries(ex.mem.map(m => [Number(m.addr), Number(m.value)])) }
  const s = runSingle(asm.program, init, 40)
  const mc = runMulti(asm.program, init, 40)
  ok(JSON.stringify(s.st.regs) === JSON.stringify(mc.m.regs) && s.n === mc.n, `example "${ex.title}" matches single-cycle`)
}

if (fails) { console.log(`${fails} multicycle test(s) failed`); process.exit(1) }
console.log(`all multicycle tests passed (${programs} random programs, ${instrs} instructions, ${totalCycles} cycles, CPI ${(totalCycles / instrs).toFixed(2)})`)
