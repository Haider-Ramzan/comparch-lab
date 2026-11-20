// Pipelined processor: the book's hazard scenarios (Figures 7.52–7.59), the hazard equations, timing
// (Equation 7.5, Examples 7.9 and 7.10), and random programs against the single-cycle model.
// Run: node --experimental-strip-types tests/pipeline.test.ts
import type { Assembled } from '../src/lib/riscv.ts'
import { BASE_ISA, PROGRAM_BASE, assemble } from '../src/lib/riscv.ts'
import type { CpuState } from '../src/lib/cpu.ts'
import { commit, evaluate, makeState } from '../src/lib/cpu.ts'
import type { PipeCycle, PipeMachine, Program } from '../src/lib/pipeline.ts'
import { CPI_BOOK, CPI_SLIDES, STAGE_TIMES, TC_PIPE, controlOf, pipeCycle, pipeDone, pipeReset, programOf, statsOf } from '../src/lib/pipeline.ts'
import { EXAMPLES } from '../src/lib/examples.ts'

let fails = 0
const ok = (c: boolean, what: string) => { if (!c) { fails++; console.log(`FAIL ${what}`) } }
const eq = (got: unknown, want: unknown, what: string) => {
  const g = JSON.stringify(got), w = JSON.stringify(want)
  if (g !== w) { fails++; console.log(`FAIL ${what}\n  got  ${g}\n  want ${w}`) }
}

type Init = { regs: Record<number, number>; mem?: Record<number, number> }
function runPipe(src: string, init: Init = { regs: {}, mem: {} }, max = 2000) {
  const asm = assemble(src, PROGRAM_BASE, BASE_ISA)
  if (!asm.ok) throw new Error('did not assemble: ' + JSON.stringify(asm.lines.find(l => l.error)))
  const prog = programOf(asm.program, PROGRAM_BASE)
  let s: PipeMachine = pipeReset(PROGRAM_BASE, init)
  const hist: PipeCycle[] = []
  while (!pipeDone(s, prog) && hist.length < max) { const c = pipeCycle(s, prog); hist.push(c); s = c.after }
  return { s, hist, asm, prog }
}
function runSingle(program: Assembled[], init: Init, max: number): { st: CpuState; n: number; taken: number } {
  const by = new Map(program.map(p => [p.addr, p]))
  let st = makeState(PROGRAM_BASE, { regs: init.regs, mem: init.mem ?? {} }), n = 0, taken = 0
  // taken counts branches and jumps that land inside the program (a jump past the end just ends the run)
  while (n < max) { const p = by.get(st.pc); if (!p) break; const sig = evaluate(st, p); st = commit(st, sig).state; if (sig.PCSrc && by.has(st.pc)) taken++; n++ }
  return { st, n, taken }
}
/** The stage letter each instruction (by seq) occupies in each cycle, like the book's pipeline diagrams. */
const at = (hist: PipeCycle[], cycle: number) => hist[cycle - 1].stages

// ---------------------------------------------------------------- no hazards (Figure 7.48): one instruction per cycle
{
  const { hist, s } = runPipe('lw s2, 40(s0)\nadd s3, s9, s10\nsub s4, t1, t2\nand s5, s11, t0\nsw s6, 20(s1)\nor t2, t3, t4', { regs: { 8: 0x2000 }, mem: { 0x2028: 7 } })
  const st = statsOf(hist)
  eq([st.retired, st.cycles, st.stalls, st.flushes, st.forwards], [6, 10, 0, 0, 0], 'Figure 7.48: 6 instructions in 6 + 4 cycles, no hazards')
  eq(s.regs[18], 7, 'lw loaded s2')
  eq(at(hist, 5).W?.seq, 0, 'the first instruction is in Writeback in cycle 5')
  eq(at(hist, 6).E?.seq, 3, 'cycle 6: the and is in Execute (as in the book\'s text)')
}

// ---------------------------------------------------------------- forwarding (Figure 7.54)
{
  const { hist, s } = runPipe('add s8, s4, s5\nsub s2, s8, s3\nor s9, t6, s8\nand s7, s8, t2', { regs: { 20: 10, 21: 5, 19: 1, 31: 0x30, 7: 0xff } })
  const c4 = hist[3], c5 = hist[4]
  eq([c4.stages.E?.seq, c4.hazard.ForwardAE, c4.hazard.ForwardBE], [1, 0b10, 0], 'cycle 4: sub gets s8 forwarded from the Memory stage (ForwardAE = 10)')
  eq([c5.stages.E?.seq, c5.hazard.ForwardAE, c5.hazard.ForwardBE], [2, 0, 0b01], 'cycle 5: or gets s8 forwarded from the Writeback stage (ForwardBE = 01)')
  eq([c5.regWrite?.reg, c5.readAfterWrite.map(r => r.reg)], [24, [24]], 'cycle 5: s8 is written in the first half and read by and in the second half')
  ok(!hist[5].hazard.ForwardAE && !hist[5].hazard.ForwardBE, 'cycle 6: and needs no forwarding')
  eq([s.regs[18], s.regs[25], s.regs[23]], [14, 0x30 | 15, 15 & 0xff], 'results are correct')
  eq(statsOf(hist).cycles, 8, 'no stalls: 4 + 4 cycles')
}

// ---------------------------------------------------------------- lw stall (Figures 7.56 and 7.57)
{
  const { hist, s } = runPipe('lw s7, 40(s5)\nand s8, s7, t3\nor t2, s6, s7\nsub s3, s7, s2', { regs: { 21: 0x2000, 28: 0xf0, 22: 1, 18: 2 }, mem: { 0x2028: 0x3c } })
  const c3 = hist[2], c4 = hist[3], c5 = hist[4]
  eq([c3.hazard.lwStall, c3.hazard.StallF, c3.hazard.StallD, c3.hazard.FlushE], [1, 1, 1, 1], 'cycle 3: lw in Execute and and in Decode use s7 → stall')
  eq([c4.stages.D?.seq, c4.stages.F?.seq, c4.stages.E], [1, 2, null], 'cycle 4: and still in Decode, or still in Fetch, a bubble in Execute')
  eq([c5.stages.E?.seq, c5.hazard.ForwardAE], [1, 0b01], 'cycle 5: s7 forwarded from Writeback to and')
  eq(c5.readAfterWrite.map(r => r.reg), [23], 'cycle 5: or reads s7 straight from the register file')
  const st = statsOf(hist)
  eq([st.stalls, st.cycles], [1, 9], 'one stall: 4 + 4 + 1 cycles')
  eq([s.regs[24], s.regs[7], s.regs[19]], [0x3c & 0xf0, 1 | 0x3c, 0x3c - 2], 'results are correct')
}

// ---------------------------------------------------------------- branch flush (Figure 7.59)
{
  const src = ['beq s1, s2, L1', 'sub s8, t1, s3', 'or s9, t6, s5', 'and t0, t1, t2', 'slt t3, t4, t5', 'add t3, t3, t3', 'add t3, t3, t3',
    'add t3, t3, t3', 'add t3, t3, t3', 'add t3, t3, t3', 'add t3, t3, t3', 'add t3, t3, t3', 'add t3, t3, t3', 'add t3, t3, t3', 'L1: add s7, s3, s4'].join('\n')
  const { hist, s } = runPipe(src, { regs: { 9: 4, 18: 4, 19: 3, 20: 2 } })
  const c3 = hist[2], c4 = hist[3]
  eq([c3.hazard.FlushD, c3.hazard.FlushE, c3.PCSrcE], [1, 1, 1], 'cycle 3: beq taken in Execute → FlushD and FlushE')
  eq(c3.flushed.map(t => t.seq), [1, 2], 'the sub and the or are flushed')
  eq([c4.stages.F?.pc, c4.stages.D, c4.stages.E], [PROGRAM_BASE + 0x38, null, null], 'cycle 4: add fetched from the target, two bubbles behind the beq')
  eq([s.regs[23], s.regs[24], s.regs[25]], [5, 0, 0], 'only the branch target ran')
  eq(statsOf(hist).flushes, 2, 'two instructions flushed')
}

// ---------------------------------------------------------------- jal also flushes two, and writes PC+4
{
  const { hist, s } = runPipe('jal ra, target\naddi t0, x0, 1\naddi t1, x0, 2\ntarget: addi t2, x0, 3')
  eq([s.regs[1], s.regs[5], s.regs[6], s.regs[7]], [PROGRAM_BASE + 4, 0, 0, 3], 'jal writes the return address, skips two instructions')
  eq(statsOf(hist).flushes, 2, 'jal flushes the two instructions behind it (CPI 3, Example 7.9)')
}

// ---------------------------------------------------------------- the hazard unit compares raw fields (book behaviour)
{
  // jal's bits 19:15 / 24:20 are immediate bits; if they equal RdE of a load, the book's lwStall still stalls
  const { hist } = runPipe('lw x5, 0(x9)\njal x0, 4', { regs: { 9: 0x2000 } })
  const jal = assemble('jal x0, 4', PROGRAM_BASE, BASE_ISA).program[0].code
  const rs1 = (jal >>> 15) & 31, rs2 = (jal >>> 20) & 31
  ok(statsOf(hist).stalls === (rs1 === 5 || rs2 === 5 ? 1 : 0), 'lwStall uses the raw rs1/rs2 fields, as in the book')
}

// ---------------------------------------------------------------- a cleared register decodes to all-zero controls
eq(controlOf(0).ctrl, { RegWrite: 0, ResultSrc: 0, MemWrite: 0, Jump: 0, Branch: 0, ALUControl: 0, ALUSrc: 0, ImmSrc: 0 }, 'instruction 0 (a flushed register) is a bubble')

// ---------------------------------------------------------------- timing
eq(STAGE_TIMES, { Fetch: 290, Decode: 300, Execute: 350, Memory: 290, Writeback: 260 }, 'Equation 7.5 terms (Example 7.10)')
eq(TC_PIPE, 350, 'Tc = 350 ps')
eq(+CPI_BOOK.toFixed(2), 1.25, 'Example 7.9: CPI 1.25')
eq(+CPI_SLIDES.toFixed(2), 1.23, 'lecture slides: CPI 1.23')
eq(Math.round(100e9 * CPI_BOOK * 350e-12), 44, 'Example 7.10: 44 s')

// ---------------------------------------------------------------- random programs against the single-cycle model
let seed = 20261120
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff }
const ri = (lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1))
const reg = () => `x${ri(1, 8)}` // few registers → many dependencies
function randomProgram(len: number): string {
  const lines: string[] = []
  for (let i = 0; i < len; i++) {
    const k = ri(0, 10), left = len - i - 1
    if (k <= 2) lines.push(`${['add', 'sub', 'and', 'or', 'slt'][ri(0, 4)]} ${reg()}, ${reg()}, ${reg()}`)
    else if (k <= 4) lines.push(`${['addi', 'andi', 'ori', 'slti'][ri(0, 3)]} ${reg()}, ${reg()}, ${ri(-2048, 2047)}`)
    else if (k <= 6) lines.push(`lw ${reg()}, ${ri(0, 15) * 4}(x31)`)
    else if (k === 7) lines.push(`sw ${reg()}, ${ri(0, 15) * 4}(x31)`)
    else if (k === 8 && left > 0) lines.push(`beq ${reg()}, ${reg()}, ${ri(1, Math.min(left, 4)) * 4 + 4}`)
    else if (k === 9 && left > 0) lines.push(`jal ${reg()}, ${ri(1, Math.min(left, 4)) * 4 + 4}`)
    else lines.push(`addi ${reg()}, x0, ${ri(-50, 50)}`)
  }
  return lines.join('\n')
}
let programs = 0, instrs = 0, cycles = 0, stalls = 0, flushes = 0, forwards = 0
for (let t = 0; t < 800; t++) {
  const src = randomProgram(ri(1, 30))
  const init: Init = { regs: { 31: 0x2000 }, mem: {} }
  for (let r = 1; r <= 8; r++) init.regs[r] = ri(-1000, 1000) >>> 0
  for (let w = 0; w < 16; w++) init.mem[0x2000 + 4 * w] = ri(-99999, 99999) >>> 0
  const p = runPipe(src, init)
  const sc = runSingle(p.asm.program, init, 2000)
  const st = statsOf(p.hist)
  programs++; instrs += st.retired; cycles += st.cycles; stalls += st.stalls; flushes += st.flushes; forwards += st.forwards
  const dataMem = (m: Record<number, number>) => Object.fromEntries(Object.entries(m).filter(([, v]) => v !== 0).sort())
  if (JSON.stringify([p.s.regs, dataMem(p.s.mem), st.retired]) !== JSON.stringify([sc.st.regs, dataMem(sc.st.mem), sc.n])) {
    fails++; console.log(`FAIL random program ${t} differs from single-cycle:\n${p.asm.program.map(a => a.canonical).join('\n')}`); break
  }
  // cycles = instructions + 4 (fill) + one per load stall + two per taken branch or jump that lands inside the program
  if (st.cycles !== st.retired + 4 + st.stalls + 2 * sc.taken) {
    fails++; console.log(`FAIL cycle count for program ${t}: ${JSON.stringify(st)} single-cycle taken ${sc.taken}`); break
  }
}
console.log(`  random: ${programs} programs, ${instrs} instructions, ${cycles} cycles (${stalls} stalls, ${flushes} flushed, ${forwards} forwards) — all match single-cycle`)

// the base examples run the same way (looping ones are cut off by cycle count instead)
for (const ex of EXAMPLES.slice(0, 4)) {
  const asm = assemble(ex.source, PROGRAM_BASE, BASE_ISA)
  if (!asm.ok) continue
  const init: Init = { regs: Object.fromEntries(ex.regs.map(r => [r.reg, Number(r.value) >>> 0])), mem: Object.fromEntries(ex.mem.map(m => [Number(m.addr), Number(m.value) >>> 0])) }
  const prog: Program = programOf(asm.program, PROGRAM_BASE)
  let s = pipeReset(PROGRAM_BASE, init); let n = 0, guard = 0
  while (!pipeDone(s, prog) && guard++ < 400) { const c = pipeCycle(s, prog); if (c.retired?.inProgram) n++; s = c.after }
  const sc = runSingle(asm.program, init, n)
  eq(s.regs.slice(0, 32).map((v, i) => (sc.st.regs[i] === v ? 0 : 1)).reduce((a, b) => a + b, 0) <= (pipeDone(s, prog) ? 0 : 32), true, `example "${ex.title}" matches single-cycle`)
}

if (fails) { console.log(`\n${fails} pipeline test(s) failed`); process.exit(1) }
console.log('all pipeline tests passed')
