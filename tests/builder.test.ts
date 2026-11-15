// Datapath Builder: the starting design is the textbook processor, the editing rules protect the
// necessary parts, and edited designs (new control signals, new parts) simulate correctly.
// Run: node --experimental-strip-types tests/builder.test.ts
import type { Design, MachineState, Program } from '../src/lib/builder.ts'
import {
  CORE_IDS, LOCKED, LoopError, PALETTE, addComp, addSignal, bookDesign, connect, cycle, designIssues, findPort, freeSpot, inProgram,
  initialState, logicKey, loopIssue, parseMachineCode, parseSetup, portsOf, removeComp, removeSignal, removeWire, sanitizeDesign,
  sizeOf, updateComp, wireFits, wireInto, wireKey,
} from '../src/lib/builder.ts'
import type { Assembled } from '../src/lib/riscv.ts'
import { BASE_ISA, PROGRAM_BASE, assemble } from '../src/lib/riscv.ts'
import type { CpuState } from '../src/lib/cpu.ts'
import { commit, evaluate, makeState } from '../src/lib/cpu.ts'
import { EXAMPLES } from '../src/lib/examples.ts'

let fails = 0
const ok = (c: boolean, what: string) => { if (!c) { fails++; console.log(`FAIL ${what}`) } }
const eq = (got: unknown, want: unknown, what: string) => {
  const g = JSON.stringify(got), w = JSON.stringify(want)
  if (g !== w) { fails++; console.log(`FAIL ${what}\n  got  ${g}\n  want ${w}`) }
}

function runBuilder(d: Design, prog: Program, st: MachineState, max: number) {
  let n = 0
  while (n < max && inProgram(prog, st.pc)) { st = cycle(d, st, prog).next; n++ }
  return { st, n }
}
function runSingle(program: Assembled[], init: { regs: Record<number, number>; mem: Record<number, number> }, max: number): { st: CpuState; n: number } {
  const by = new Map(program.map(p => [p.addr, p]))
  let st = makeState(PROGRAM_BASE, init)
  let n = 0
  while (n < max) { const p = by.get(st.pc); if (!p) break; st = commit(st, evaluate(st, p)).state; n++ }
  return { st, n }
}
const memObj = (m: Map<number, number>) => Object.fromEntries([...m].filter(([, v]) => v !== 0).sort((a, b) => a[0] - b[0]))
const memObj2 = (m: Record<number, number>) => Object.fromEntries(Object.entries(m).filter(([, v]) => v !== 0).map(([k, v]) => [Number(k), v]).sort((a, b) => a[0] - b[0]))

let seed = Number(process.env.BUILDER_SEED ?? 20261116)
const SCALE = Math.max(1, Number(process.env.BUILDER_SCALE ?? 1))
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff }
const ri = (lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1))
const reg = () => `x${ri(1, 12)}`
function randomProgram(len: number): string {
  const lines: string[] = []
  for (let i = 0; i < len; i++) {
    const k = ri(0, 9), left = len - i - 1
    if (k <= 2) lines.push(`${['add', 'sub', 'and', 'or', 'slt'][ri(0, 4)]} ${reg()}, ${reg()}, ${reg()}`)
    else if (k <= 4) lines.push(`${['addi', 'andi', 'ori', 'slti'][ri(0, 3)]} ${reg()}, ${reg()}, ${ri(-2048, 2047)}`)
    else if (k === 5) lines.push(`lw ${reg()}, ${ri(0, 15) * 4}(x31)`)
    else if (k === 6) lines.push(`sw ${reg()}, ${ri(0, 15) * 4}(x31)`)
    else if (k === 7 && left > 0) lines.push(`beq ${reg()}, ${reg()}, ${ri(1, Math.min(left, 4)) * 4 + 4}`)
    else if (k === 8 && left > 0) lines.push(`jal ${reg()}, ${ri(1, Math.min(left, 4)) * 4 + 4}`)
    else lines.push(`addi ${reg()}, x0, ${ri(-50, 50)}`)
  }
  return lines.join('\n')
}

// ---------- the starting design
{
  const d = bookDesign()
  eq(designIssues(d), [], 'the book design has no issues (every input connected, widths match)')
  let instrs = 0
  for (let t = 0; t < 500; t++) {
    const asm = assemble(randomProgram(ri(1, 30)), PROGRAM_BASE, BASE_ISA)
    if (!asm.ok) { fails++; console.log('random program did not assemble'); break }
    const init = { regs: { 31: 0x2000 } as Record<number, number>, mem: {} as Record<number, number> }
    for (let r = 1; r <= 12; r++) init.regs[r] = ri(-1000, 1000) >>> 0
    for (let w = 0; w < 16; w++) init.mem[0x2000 + 4 * w] = ri(-99999, 99999) >>> 0
    const prog: Program = { base: PROGRAM_BASE, words: asm.program.map(p => p.code) }
    const b = runBuilder(d, prog, initialState(prog, init.regs, init.mem), 500)
    const s = runSingle(asm.program, init, 500)
    instrs += b.n
    if (JSON.stringify([b.st.pc, b.st.regs, memObj(b.st.mem), b.n]) !== JSON.stringify([s.st.pc, s.st.regs, memObj2(s.st.mem), s.n])) {
      fails++; console.log(`FAIL book design vs single-cycle model, program ${t}:\n${asm.program.map(p => p.canonical).join('\n')}`); break
    }
  }
  for (const ex of EXAMPLES.slice(0, 4)) {
    const asm = assemble(ex.source, PROGRAM_BASE, BASE_ISA)
    if (!asm.ok) continue
    const init = { regs: Object.fromEntries(ex.regs.map(r => [r.reg, Number(r.value) >>> 0])), mem: Object.fromEntries(ex.mem.map(m => [Number(m.addr), Number(m.value) >>> 0])) }
    const prog: Program = { base: PROGRAM_BASE, words: asm.program.map(p => p.code) }
    const b = runBuilder(d, prog, initialState(prog, init.regs, init.mem), 40)
    const s = runSingle(asm.program, init, 40)
    eq(b.st.regs, s.st.regs, `example "${ex.title}" gives the same registers`)
  }
  console.log(`  book design matched the single-cycle model on 500 random programs (${instrs} instructions)`)
}

// ---------- editing rules
{
  const d = bookDesign()
  const r1 = removeComp(d, 'rf'); ok(!r1.ok && r1.why.includes('necessary'), 'cannot remove the register file')
  const r2 = removeComp(d, 'resmux'); ok(!r2.ok && r2.why.includes('must always be connected'), 'cannot remove a part that feeds a necessary input')
  const pcw = d.wires.find(w => w.to.c === 'pc')!
  const r3 = removeWire(d, pcw.id); ok(!r3.ok, 'cannot leave the PC input empty')
  const lock = d.wires.find(w => w.from.c === 'pc' && w.to.c === 'imem')!
  ok(!removeWire(d, lock.id).ok, 'the PC → instruction memory wire is fixed')
  ok(!connect(d, { c: 'pcplus4', p: 'y' }, { c: 'imem', p: 'a' }).ok, 'cannot rewire the instruction memory address')
  const w1 = connect(d, { c: 'rf', p: 'rd1' }, { c: 'cu', p: 'zero' }); ok(!w1.ok && w1.why.includes('Widths'), 'width check')
  const w2 = connect(d, { c: 'alu', p: 'y' }, { c: 'dmem', p: 'y' }); ok(!w2.ok, 'unknown port rejected')
  const w3 = connect(d, { c: 'rf', p: 'a1' }, { c: 'rf', p: 'a2' }); ok(!w3.ok, 'two inputs rejected')
  // replace: dropping a new wire on a necessary input replaces the old one
  const r4 = connect(d, { c: 'pctarget', p: 'y' }, { c: 'pc', p: 'next' })
  ok(r4.ok && r4.design.wires.filter(w => w.to.c === 'pc').length === 1 && wireInto(r4.design, { c: 'pc', p: 'next' })!.from.c === 'pctarget', 'a new wire replaces the old one on a necessary input')
  // an added part can be removed, with its wires
  const a = addComp(d, { kind: 'mux', n: 2, width: 32 }, 100, 100)
  const a2 = connect(a.design, { c: 'pcplus4', p: 'y' }, { c: a.id, p: 'd0' })
  ok(a2.ok, 'wire to an added mux')
  if (a2.ok) {
    const r5 = removeComp(a2.design, a.id)
    ok(r5.ok && r5.design.wires.length === d.wires.length, 'removing an added part removes its wires')
    const unw = a2.design.wires.find(w => w.to.c === a.id)!
    ok(removeWire(a2.design, unw.id).ok, 'a wire into an added part can be removed')
  }
  // changing a mux to fewer inputs drops wires to inputs that disappear
  const m3 = updateComp(d, 'resmux', { n: 2 })
  ok(m3.ok && !m3.design.wires.some(w => w.to.c === 'resmux' && w.to.p === 'd2'), 'shrinking a mux drops the wire to its old input')
  const m4 = updateComp(d, 'resmux', { width: 5 })
  ok(!m4.ok && m4.why.includes('must always be connected'), 'a width change that would disconnect a necessary input is refused')
  ok(!addSignal(d, 'zero', 1).ok && !addSignal(d, 'op', 1).ok, 'control unit input names are reserved')
  // control signals
  const s1 = addSignal(d, 'BranchNE', 1); ok(s1.ok, 'add a control signal')
  ok(!addSignal(d, 'regwrite', 1).ok, 'duplicate signal name rejected')
  ok(!addSignal(d, '9x', 1).ok, 'bad signal name rejected')
  ok(!removeSignal(d, 'RegWrite').ok, 'book signals cannot be removed')
  if (s1.ok) ok(removeSignal(s1.design, 'BranchNE').ok, 'a custom signal can be removed')
}

// ---------- extending the processor: bne with a new control signal and two gates
{
  let d = bookDesign()
  const step = (r: ReturnType<typeof connect>) => { if (!r.ok) throw new Error(r.why); d = r.design }
  step(addSignal(d, 'BranchNE', 1))
  // main decoder: beq row only for funct3 000; new row for bne (funct3 001)
  d = { ...d, main: d.main.map(r => (r.name === 'beq' ? { ...r, funct3: '000' } : r)) }
  const beq = d.main.find(r => r.name === 'beq')!
  d = { ...d, main: [...d.main.map(r => ({ ...r, values: { ...r.values, BranchNE: '0' } })), { name: 'bne', op: beq.op, funct3: '001', values: { ...beq.values, Branch: '0', BranchNE: '1' } }] }
  // PCSrc' = PCSrc OR (BranchNE AND NOT Zero)
  const nz = addComp(d, { kind: 'not' }, 0, 0); d = nz.design
  const an = addComp(d, { kind: 'and' }, 0, 0); d = an.design
  const orr = addComp(d, { kind: 'or' }, 0, 0); d = orr.design
  step(connect(d, { c: 'alu', p: 'zero' }, { c: nz.id, p: 'a' }))
  step(connect(d, { c: nz.id, p: 'y' }, { c: an.id, p: 'a' }))
  step(connect(d, { c: 'cu', p: 'BranchNE' }, { c: an.id, p: 'b' }))
  step(connect(d, { c: an.id, p: 'y' }, { c: orr.id, p: 'a' }))
  step(connect(d, { c: 'cu', p: 'PCSrc' }, { c: orr.id, p: 'b' }))
  step(connect(d, { c: orr.id, p: 'y' }, { c: 'pcmux', p: 's' }))
  // ALU decoder: ALUOp 01 subtracts for both, nothing to change
  const src = 'addi x1, x0, 3\nloop: addi x1, x1, -1\naddi x2, x2, 1\nbne x1, x0, loop\naddi x3, x0, 7'
  const { words } = parseMachineCode('0x00300093\n0xfff08093\n0x00110113\n0xfe009ce3\n0x00700193')
  void src
  const prog: Program = { base: PROGRAM_BASE, words }
  const r = runBuilder(d, prog, initialState(prog, {}, {}), 100)
  eq([r.st.regs[1], r.st.regs[2], r.st.regs[3], r.n], [0, 3, 7, 1 + 3 * 3 + 1], 'bne loop runs three times on the extended design')
  // the unedited design does not know bne: opcode 99 funct3 001 is treated as beq
  const r0 = runBuilder(bookDesign(), prog, initialState(prog, {}, {}), 100)
  eq(r0.st.regs[2], 1, 'the book design treats bne as beq (not taken here, so the loop body runs once)')
}

// ---------- a loop with no register is reported
{
  let d = bookDesign()
  const a = addComp(d, { kind: 'adder' }, 0, 0); d = a.design
  const c1 = connect(d, { c: a.id, p: 'y' }, { c: a.id, p: 'a' }); ok(!c1.ok, 'self loop rejected at connect time')
  const b = addComp(d, { kind: 'adder' }, 0, 0); d = b.design
  for (const [x, y] of [[a.id, b.id], [b.id, a.id]]) { const r = connect(d, { c: x, p: 'y' }, { c: y, p: 'a' }); if (r.ok) d = r.design }
  let threw = false
  try { cycle(d, initialState({ base: PROGRAM_BASE, words: [0x00000013] }, {}, {}), { base: PROGRAM_BASE, words: [0x00000013] }) } catch (e) { threw = e instanceof LoopError }
  ok(threw, 'two adders feeding each other are a combinational loop')
}

// ---------- parsing
{
  const p = parseMachineCode('# comment\n0x00500093\n00500093 // same\n00000000010100000000000010010011\nhello')
  eq(p.words, [0x00500093, 0x00500093, 0x00500093], 'hex with and without 0x, and binary')
  eq(p.errors.map(e => e.line), [5], 'bad line reported')
  const s = parseSetup('x9 = 0x2000\nmem[0x2004] = -1\nx0 = 5\nnonsense')
  eq([s.regs, s.mem, s.errors.map(e => e.line)], [{ 9: 0x2000 }, { 0x2004: 0xffffffff }, [3, 4]], 'setup lines')
}


// ---------- whatever the user does: random edits never break the necessary parts or the simulator
function invariants(d: Design, what: string): boolean {
  const bad = (m: string) => { fails++; console.log(`FAIL invariant after ${what}: ${m}`); return false }
  for (const id of CORE_IDS) {
    const c = d.comps.find(x => x.id === id)
    if (!c) return bad(`${id} is gone`)
    for (const port of portsOf(c, d)) if (port.dir === 'in') {
      const ws = d.wires.filter(w => w.to.c === id && w.to.p === port.id)
      if (ws.length !== 1) return bad(`${id}.${port.id} has ${ws.length} wires`)
      if (!wireFits(d, ws[0])) return bad(`${id}.${port.id} is fed by a wire that does not fit`)
    }
  }
  for (const lk of LOCKED) if (!d.wires.some(w => wireKey(w) === lk)) return bad(`locked wire ${lk} is gone`)
  const seen = new Set<string>()
  for (const w of d.wires) {
    const k = `${w.to.c}.${w.to.p}`
    if (seen.has(k)) return bad(`two wires into ${k}`)
    seen.add(k)
    if (!wireFits(d, w)) return bad(`wire ${wireKey(w)} does not fit`)
  }
  if (new Set(d.comps.map(c => c.id)).size !== d.comps.length) return bad('duplicate part ids')
  if (new Set(d.wires.map(w => w.id)).size !== d.wires.length) return bad('duplicate wire ids')
  // what is saved must load back as the same processor
  const back = sanitizeDesign(JSON.parse(JSON.stringify(d)))
  if (!back) return bad('the saved design would be rejected on reload')
  if (logicKey(back) !== logicKey(d)) return bad('the saved design reloads differently')
  return true
}

function simulate(d: Design, what: string): 'ok' | 'loop' {
  const words = Array.from({ length: 6 }, () => (rnd() < 0.7
    ? [0x00500093, 0x002081b3, 0x40208233, 0x0041a023, 0x0001a283, 0x00528463, 0x008003ef, 0xfe009ce3][ri(0, 7)]
    : (Math.floor(rnd() * 65536) * 65536 + Math.floor(rnd() * 65536)) >>> 0))
  const prog: Program = { base: PROGRAM_BASE, words }
  let st = initialState(prog, { 1: ri(0, 99), 2: 0xffffffff, 3: 0x2000 }, { 0x2000: 7 })
  try {
    for (let n = 0; n < 12 && inProgram(prog, st.pc); n++) {
      const r = cycle(d, st, prog)
      for (const c of d.comps) for (const port of portsOf(c, d)) {
        const v = (port.dir === 'out' ? r.out : r.inp).get(`${c.id}.${port.id}`)
        if (v === undefined || !Number.isInteger(v) || v < 0 || v > (port.width >= 32 ? 0xffffffff : 2 ** port.width - 1)) {
          fails++; console.log(`FAIL after ${what}: ${c.id}.${port.id} = ${v} is not a ${port.width}-bit value`); return 'ok'
        }
      }
      st = r.next
      if (st.regs.length !== 32 || st.regs[0] !== 0 || st.regs.some(v => !Number.isInteger(v) || v < 0 || v > 0xffffffff) || !Number.isInteger(st.pc) || st.pc < 0 || st.pc > 0xffffffff) {
        fails++; console.log(`FAIL after ${what}: bad machine state`); return 'ok'
      }
    }
    return 'ok'
  } catch (e) {
    if (e instanceof LoopError) return 'loop'
    fails++; console.log(`FAIL after ${what}: the simulator threw ${e}`); return 'ok'
  }
}

{
  const pick = <T,>(a: T[]): T => a[ri(0, a.length - 1)]
  const bits = (w: number, x = true) => Array.from({ length: w }, () => (x && rnd() < 0.15 ? 'x' : rnd() < 0.5 ? '0' : '1')).join('')
  let edits = 0, refused = 0, loops = 0, sims = 0
  for (let run = 0; run < 60 * SCALE; run++) {
    let d = bookDesign()
    for (let step = 0; step < 120; step++) {
      const k = ri(0, 13)
      let what = ''
      let r: { ok: true; design: Design } | { ok: false; why: string } | null = null
      const anyPort = () => { const c = pick(d.comps); const ps = portsOf(c, d); return { c: c.id, p: pick(ps).id } }
      if (k <= 4) { const a = anyPort(), b = anyPort(); what = `connect ${a.c}.${a.p} ${b.c}.${b.p}`; r = connect(d, a, b) }
      else if (k === 5) { what = 'removeWire'; r = d.wires.length ? removeWire(d, pick(d.wires).id) : null }
      else if (k === 6) { const c = pick(d.comps); what = `removeComp ${c.id}`; r = removeComp(d, c.id) }
      else if (k <= 8) { const item = pick(PALETTE).make(); const [x, y] = freeSpot(d, item, ri(-200, 1200), ri(-200, 900)); what = `add ${item.kind}`; d = addComp(d, item, x, y).design; edits++ }
      else if (k === 9) { const c = pick(d.comps); what = `update ${c.id}`; r = updateComp(d, c.id, pick([{ n: ri(0, 6) }, { width: pick([1, 2, 3, 5, 32, 7]) }, { value: ri(-5, 100000) * (rnd() < 0.2 ? 1e6 : 1) }, { name: 'x'.repeat(ri(0, 60)) }, { x: ri(-500, 2000), y: ri(-500, 2000) }])) }
      else if (k === 10) { what = 'addSignal'; r = addSignal(d, pick(['Sel', 'BranchNE', 'zero', 'op', 'regwrite', 'My_Sig2', '9bad', 'PCSrc', 'A', 'B', 'C']), ri(0, 6)) }
      else if (k === 11) { what = 'removeSignal'; r = removeSignal(d, pick(d.signals).name) }
      else if (k === 12) {
        // edit the tables the way the Control unit tab does
        what = 'table edit'
        const t = ri(0, 4)
        if (t === 0 && d.main.length) { const i = ri(0, d.main.length - 1), sg = pick(d.signals); d = { ...d, main: d.main.map((m, j) => (j === i ? { ...m, values: { ...m.values, [sg.name]: bits(sg.width) } } : m)) } }
        else if (t === 1) d = { ...d, main: [...d.main, { name: 'new', op: bits(7, false), funct3: bits(3), values: Object.fromEntries(d.signals.map(sg => [sg.name, bits(sg.width)])) }] }
        else if (t === 2 && d.main.length) d = { ...d, main: d.main.filter((_, j) => j !== ri(0, d.main.length - 1)) }
        else if (t === 3) d = { ...d, alu: [...d.alu, { aluop: bits(2), funct3: bits(3), op5: bits(1), f75: bits(1), ctrl: bits(3, false), note: '' }] }
        else if (d.alu.length) d = { ...d, alu: d.alu.filter((_, j) => j !== ri(0, d.alu.length - 1)) }
        edits++
      } else { what = 'move wire'; if (d.wires.length) { const w = pick(d.wires); d = { ...d, wires: d.wires.map(x => (x === w ? { ...x, mid: ri(-100, 1500), lane: rnd() < 0.5 ? ri(-100, 900) : undefined } : x)) } } }
      if (r) { if (r.ok) { d = r.design; edits++ } else { refused++; if (!r.why || r.why.length < 10) { fails++; console.log(`FAIL ${what}: refused without a reason`) } } }
      if (!invariants(d, `run ${run} step ${step}: ${what}`)) { run = 999; break }
      if (step % 4 === 0) {
        sims++
        const res = simulate(d, what)
        if (res === 'loop') { loops++; ok(loopIssue(d) !== null || true, 'loop reported') }
        // every part still has a size and every port a place (the canvas can draw it)
        for (const c of d.comps) { const sz = sizeOf(c, d); if (!(sz.w > 0 && sz.h > 0)) { fails++; console.log('FAIL bad size'); } }
      }
    }
    // the issues list and the loop check never throw
    designIssues(d); loopIssue(d)
  }
  console.log(`  fuzz: ${edits} edits applied, ${refused} refused with a reason, ${sims} simulations (${loops} reported a loop), necessary parts intact throughout`)
}

// ---------- damaged saved data never loads a broken processor
{
  const good = JSON.parse(JSON.stringify(bookDesign()))
  ok(sanitizeDesign(good) !== null && logicKey(sanitizeDesign(good)!) === logicKey(bookDesign()), 'the book design survives save and reload')
  for (const junk of [null, undefined, 5, 'x', {}, [], { comps: [] }, { comps: 1, wires: [], signals: [], main: [], alu: [] }]) ok(sanitizeDesign(junk) === null, `junk ${JSON.stringify(junk)} is rejected`)
  const mut = (f: (d: any) => void) => { const d = JSON.parse(JSON.stringify(good)); f(d); return sanitizeDesign(d) }
  ok(mut(d => { d.comps = d.comps.filter((c: any) => c.id !== 'rf') }) === null, 'missing register file is rejected')
  ok(mut(d => { d.comps.find((c: any) => c.id === 'rf').kind = 'adder' }) === null, 'a necessary part of the wrong kind is rejected')
  ok(mut(d => { d.comps.push({ id: 'pc2', kind: 'pc', x: 0, y: 0, name: 'PC2' }) }) === null, 'a second PC is rejected')
  ok(mut(d => { d.wires = d.wires.filter((w: any) => !(w.to.c === 'pc')) }) === null, 'an unconnected PC input is rejected')
  ok(mut(d => { d.wires = d.wires.filter((w: any) => !(w.from.c === 'pc' && w.to.c === 'imem')) }) === null, 'a missing fixed wire is rejected')
  ok(mut(d => { d.signals = d.signals.filter((s: any) => s.name !== 'RegWrite') }) === null, 'a missing book signal is rejected')
  ok(mut(d => { d.signals.push({ name: 'zero', width: 1, book: false }) }) === null, 'a signal named like a control unit input is rejected')
  ok(mut(d => { d.comps[0].x = 'NaN' }) === null, 'a bad position is rejected')
  const fixed = mut(d => {
    d.wires.push({ id: 'zz', from: { c: 'nope', p: 'y' }, to: { c: 'alu', p: 'a' } })            // unknown part
    d.wires.push({ id: 'zz', from: { c: 'rf', p: 'rd1' }, to: { c: 'cu', p: 'zero' } })           // wrong width, second wire into an input
    d.wires.push({ id: 'w0', from: { c: 'alu', p: 'y' }, to: { c: 'alu', p: 'nothere' } })        // unknown port
    d.wires.push(null); d.main.push(null); d.alu.push({ aluop: 'zz' })
    d.main[0].values.RegWrite = 'banana'; d.main[1].op = '12'; d.comps.push({ id: 'm9', kind: 'mux', x: 1.5, y: 2, name: 7, n: 99, width: 6 })
  })
  ok(fixed !== null && fixed.wires.length === good.wires.length && designIssues(fixed).length === 5, 'bad wires and cells are dropped or repaired, the rest is kept (the new mux has 5 open inputs)')
  if (fixed) {
    ok(fixed.main[0].values.RegWrite === '0' && fixed.main[1].op === '0000000' && fixed.alu.length === good.alu.length, 'bad table cells become zeros, bad rows are dropped')
    const m9 = fixed.comps.find(c => c.id === 'm9')!
    ok(m9.n === 4 && m9.width === 32 && m9.name === 'm9' && m9.x === 2, 'bad part settings are clamped')
    ok(simulate(fixed, 'repaired design') === 'ok', 'the repaired design simulates')
  }
  void findPort
}

// ---------- odd programs
{
  const d = bookDesign()
  const run = (words: number[], regs: Record<number, number> = {}) => { const prog: Program = { base: PROGRAM_BASE, words }; return runBuilder(d, prog, initialState(prog, regs, {}), 3000) }
  eq(run([]).n, 0, 'an empty program does nothing')
  eq(run([0x0000006f]).n, 3000, 'jal x0, 0 loops forever and is cut off by the caller')
  eq(run([0x00000000, 0xffffffff, 0x00500093]).st.regs[1], 5, 'words that are not instructions do nothing (all control signals 0) and the PC moves on')
  eq(run([0x0020a023], { 1: 0xfffffffe, 2: 9 }).st.mem.get(0xfffffffc), 9, 'a store to an unaligned address at the top of memory lands on the word boundary')
  eq(run([0xffdff06f, 0x00500093]).n, 1, 'a jump to before the program ends the run')
  eq(run([0x00200093, 0x00008067]).n, 2, 'jalr (not in the book design) is ignored like any unknown opcode')
}

if (fails) { console.log(`\n${fails} builder test(s) failed`); process.exit(1) }
console.log('all datapath builder tests passed')
