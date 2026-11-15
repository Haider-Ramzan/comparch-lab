// Randomized differential tests. Everything is checked against an independent implementation:
//   1. a bit-string reference encoder  vs  the three assemblers (base, extended, full)
//   2. a BigInt reference interpreter  vs  the full simulator
//   3. the base and extended single-cycle datapath models  vs  the full simulator, cycle by cycle
// A fixed seed keeps runs reproducible; set FUZZ_SEED / FUZZ_SCALE to explore more.

import assert from 'node:assert/strict'
import { assemble, BASE_ISA, EXT_ISA, hex32 } from '../src/lib/riscv.ts'
import { assembleProgram } from '../src/lib/asm/assembler.ts'
import { decode, disasm } from '../src/lib/asm/decode.ts'
import { Simulator } from '../src/lib/asm/sim.ts'
import { commit, evaluate, makeState } from '../src/lib/cpu.ts'
import type { CpuState } from '../src/lib/cpu.ts'
import { evaluateExt } from '../src/lib/cpuExt.ts'

const SEED = Number(process.env.FUZZ_SEED ?? 20261113)
const SCALE = Number(process.env.FUZZ_SCALE ?? 1)

// ---------------------------------------------------------------- random

function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const R = rng(SEED)
const int = (lo: number, hi: number) => lo + Math.floor(R() * (hi - lo + 1))
const pick = <T>(xs: readonly T[]): T => xs[Math.floor(R() * xs.length)]
/** Interesting 32-bit values: edges, small numbers, random. */
function val32(): number {
  const r = R()
  if (r < 0.25) return pick([0, 1, 2, 3, -1, -2, 0x7fffffff, 0x80000000, 0x80000001, 0xffffffff, 0x7ffff800, 0x800, 0x7ff, 0xfffff800, 31, 32, 33]) >>> 0
  if (r < 0.5) return int(-64, 64) >>> 0
  return Math.floor(R() * 4294967296) >>> 0
}
const imm12 = () => (R() < 0.3 ? pick([-2048, 2047, 0, -1, 1, 0x7ff, -0x800]) : int(-2048, 2047))

// ---------------------------------------------------------------- 1. reference encoder (bit strings)

const bits = (v: number, n: number) => ((v % 2 ** n) + 2 ** n).toString(2).slice(-n).padStart(n, '0')
const fromBits = (s: string) => { assert.equal(s.length, 32, s); return parseInt(s, 2) >>> 0 }
const regb = (r: number) => bits(r, 5)

const RT: Record<string, [string, string]> = { // name: [funct7, funct3]
  add: ['0000000', '000'], sub: ['0100000', '000'], sll: ['0000000', '001'], slt: ['0000000', '010'], sltu: ['0000000', '011'],
  xor: ['0000000', '100'], srl: ['0000000', '101'], sra: ['0100000', '101'], or: ['0000000', '110'], and: ['0000000', '111'],
  mul: ['0000001', '000'], mulh: ['0000001', '001'], mulhsu: ['0000001', '010'], mulhu: ['0000001', '011'],
  div: ['0000001', '100'], divu: ['0000001', '101'], rem: ['0000001', '110'], remu: ['0000001', '111'],
}
const IT: Record<string, string> = { addi: '000', slti: '010', sltiu: '011', xori: '100', ori: '110', andi: '111' }
const SHT: Record<string, [string, string]> = { slli: ['0000000', '001'], srli: ['0000000', '101'], srai: ['0100000', '101'] }
const LT: Record<string, string> = { lb: '000', lh: '001', lw: '010', lbu: '100', lhu: '101' }
const ST: Record<string, string> = { sb: '000', sh: '001', sw: '010' }
const BT: Record<string, string> = { beq: '000', bne: '001', blt: '100', bge: '101', bltu: '110', bgeu: '111' }

interface Ins { name: string; rd: number; rs1: number; rs2: number; imm: number }

function refEncode(i: Ins): number {
  const { name, rd, rs1, rs2, imm } = i
  if (name in RT) return fromBits(RT[name][0] + regb(rs2) + regb(rs1) + RT[name][1] + regb(rd) + '0110011')
  if (name in IT) return fromBits(bits(imm, 12) + regb(rs1) + IT[name] + regb(rd) + '0010011')
  if (name in SHT) return fromBits(SHT[name][0] + bits(imm, 5) + regb(rs1) + SHT[name][1] + regb(rd) + '0010011')
  if (name in LT) return fromBits(bits(imm, 12) + regb(rs1) + LT[name] + regb(rd) + '0000011')
  if (name === 'jalr') return fromBits(bits(imm, 12) + regb(rs1) + '000' + regb(rd) + '1100111')
  if (name in ST) { const b = bits(imm, 12); return fromBits(b.slice(0, 7) + regb(rs2) + regb(rs1) + ST[name] + b.slice(7) + '0100011') }
  if (name in BT) {
    const b = bits(imm, 13) // b[0] = imm[12] ... b[12] = imm[0]
    return fromBits(b[0] + b.slice(2, 8) + regb(rs2) + regb(rs1) + BT[name] + b.slice(8, 12) + b[1] + '1100011')
  }
  if (name === 'jal') {
    const b = bits(imm, 21) // b[0] = imm[20]
    return fromBits(b[0] + b.slice(10, 20) + b[9] + b.slice(1, 9) + regb(rd) + '1101111')
  }
  if (name === 'lui') return fromBits(bits(imm, 20) + regb(rd) + '0110111')
  if (name === 'auipc') return fromBits(bits(imm, 20) + regb(rd) + '0010111')
  throw new Error('no ref encoding for ' + name)
}

const ALL = [...Object.keys(RT), ...Object.keys(IT), ...Object.keys(SHT), ...Object.keys(LT), ...Object.keys(ST), ...Object.keys(BT), 'jal', 'jalr', 'lui', 'auipc']
const EXT_SET = new Set(Object.keys(EXT_ISA.instructions))
const BASE_SET = new Set(Object.keys(BASE_ISA.instructions))

function randIns(name: string): Ins {
  const r = () => int(0, 31)
  const i: Ins = { name, rd: r(), rs1: r(), rs2: r(), imm: 0 }
  if (name in IT || name in LT || name === 'jalr' || name in ST) i.imm = imm12()
  if (name in SHT) i.imm = int(0, 31)
  if (name in BT) i.imm = int(-1024, 1023) * 4
  if (name === 'jal') i.imm = int(-262144, 262143) * 4
  if (name === 'lui' || name === 'auipc') i.imm = int(0, 0xfffff)
  return i
}

function asmText(i: Ins): string {
  const x = (n: number) => (R() < 0.5 ? 'x' + n : ['zero', 'ra', 'sp', 'gp', 'tp', 't0', 't1', 't2', 's0', 's1', 'a0', 'a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 's2', 's3', 's4', 's5', 's6', 's7', 's8', 's9', 's10', 's11', 't3', 't4', 't5', 't6'][n])
  const num = (v: number) => (R() < 0.3 && v >= 0 ? '0x' + v.toString(16) : String(v))
  const { name, rd, rs1, rs2, imm } = i
  if (name in RT) return `${name} ${x(rd)}, ${x(rs1)}, ${x(rs2)}`
  if (name in IT || name in SHT) return `${name} ${x(rd)}, ${x(rs1)}, ${num(imm)}`
  if (name in LT || name === 'jalr') return `${name} ${x(rd)}, ${num(imm)}(${x(rs1)})`
  if (name in ST) return `${name} ${x(rs2)}, ${num(imm)}(${x(rs1)})`
  if (name in BT) return `${name} ${x(rs1)}, ${x(rs2)}, ${imm}`
  if (name === 'jal') return `jal ${x(rd)}, ${imm}`
  return `${name} ${x(rd)}, 0x${imm.toString(16)}`
}

let encChecks = 0
const N_ENC = 25000 * SCALE
for (let n = 0; n < N_ENC; n++) {
  const ins = randIns(pick(ALL))
  const src = asmText(ins)
  const want = refEncode(ins)
  // full assembler (text at 0 so branch offsets are literal)
  const p = assembleProgram(src, { textBase: 0x1000, dataBase: 0x100000, stackPointer: 0x7ffffff0, globalPointer: 0x100000 })
  assert.ok(p.ok, `full assembler rejected "${src}": ${JSON.stringify(p.lines[0].error)}`)
  assert.equal(p.text.length, 1, src)
  assert.equal(hex32(p.text[0].code), hex32(want), `full assembler: ${src}`)
  // decoder recovers the fields
  const d = decode(want)
  assert.ok(d.valid, src)
  assert.equal(d.name, ins.name, src)
  const usesRd = !(ins.name in ST || ins.name in BT)
  const usesRs1 = !['jal', 'lui', 'auipc'].includes(ins.name)
  const usesRs2 = ins.name in RT || ins.name in ST || ins.name in BT
  if (usesRd) assert.equal(d.rd, ins.rd, 'rd ' + src)
  if (usesRs1) assert.equal(d.rs1, ins.rs1, 'rs1 ' + src)
  if (usesRs2) assert.equal(d.rs2, ins.rs2, 'rs2 ' + src)
  if (!(ins.name in RT)) assert.equal(d.imm, ins.imm, 'imm ' + src)
  // the disassembly assembles back to the same word
  const back = assembleProgram(disasm(d), p.layout)
  assert.equal(hex32(back.text[0]?.code ?? 0), hex32(want), `round trip: ${src} -> ${disasm(d)}`)
  // the processor assemblers agree for the instructions they support
  if (EXT_SET.has(ins.name)) {
    const e = assemble(src, 0x1000, EXT_ISA)
    assert.ok(e.ok, `extended assembler rejected "${src}": ${JSON.stringify(e.lines[0].error)}`)
    assert.equal(hex32(e.program[0].code), hex32(want), `extended assembler: ${src}`)
  }
  if (BASE_SET.has(ins.name)) {
    const b = assemble(src, 0x1000, BASE_ISA)
    assert.ok(b.ok, `base assembler rejected "${src}": ${JSON.stringify(b.lines[0].error)}`)
    assert.equal(hex32(b.program[0].code), hex32(want), `base assembler: ${src}`)
  }
  encChecks++
}

// every possible 32-bit word: decode -> disasm -> assemble must reproduce valid words
let decChecks = 0
for (let n = 0; n < 20000 * SCALE; n++) {
  // random bits with a real opcode, so most words are valid instructions
  const w = ((Math.floor(R() * 4294967296) & ~0x7f) | pick([0x33, 0x13, 0x03, 0x23, 0x63, 0x6f, 0x67, 0x37, 0x17])) >>> 0
  const d = decode(w)
  if (!d.valid || d.name === 'fence') continue
  // without the C extension, branch/jump targets must be multiples of 4; the assembler rejects others on purpose
  if ((d.fmt === 'B' || d.fmt === 'J') && d.imm % 4 !== 0) continue
  const p = assembleProgram(disasm(d), { textBase: 0, dataBase: 0x100000, stackPointer: 0x7ffffff0, globalPointer: 0 })
  assert.ok(p.ok, `could not reassemble ${hex32(w)} = ${disasm(d)}`)
  assert.equal(hex32(p.text[0].code), hex32(w), `decode/assemble mismatch for ${hex32(w)} (${disasm(d)})`)
  decChecks++
}

// ---------------------------------------------------------------- 2. reference interpreter vs simulator

const B = (v: number) => BigInt.asIntN(32, BigInt(v | 0))
const BU = (v: number) => BigInt.asUintN(32, BigInt(v >>> 0))
const W = (b: bigint) => Number(BigInt.asUintN(32, b))

/** Independent RV32IM semantics on BigInt. Returns the new rd value (or null) and next pc. */
function refExec(i: Ins, x: number[], pc: number, mem: Map<number, number>): { rd: number | null; next: number; store?: [number, number, number] } {
  const a = x[i.rs1], b = x[i.rs2]
  const sa = B(a), sb = B(b), ua = BU(a), ub = BU(b), im = BigInt(i.imm)
  const sh = (v: number) => BigInt(v & 31)
  let rd: bigint | null = null
  let next = (pc + 4) >>> 0
  const ld = (size: number, signed: boolean) => {
    const addr = W(ua + im)
    let v = 0n
    for (let k = size - 1; k >= 0; k--) v = (v << 8n) | BigInt(mem.get((addr + k) >>> 0) ?? 0)
    return signed ? BigInt.asIntN(size * 8, v) : v
  }
  switch (i.name) {
    case 'add': rd = sa + sb; break
    case 'sub': rd = sa - sb; break
    case 'sll': rd = ua << sh(b); break
    case 'slt': rd = sa < sb ? 1n : 0n; break
    case 'sltu': rd = ua < ub ? 1n : 0n; break
    case 'xor': rd = ua ^ ub; break
    case 'srl': rd = ua >> sh(b); break
    case 'sra': rd = sa >> sh(b); break
    case 'or': rd = ua | ub; break
    case 'and': rd = ua & ub; break
    case 'mul': rd = sa * sb; break
    case 'mulh': rd = (sa * sb) >> 32n; break
    case 'mulhsu': rd = (sa * ub) >> 32n; break
    case 'mulhu': rd = (ua * ub) >> 32n; break
    case 'div': rd = sb === 0n ? -1n : sa === -(2n ** 31n) && sb === -1n ? sa : sa / sb; break
    case 'divu': rd = ub === 0n ? 2n ** 32n - 1n : ua / ub; break
    case 'rem': rd = sb === 0n ? sa : sa === -(2n ** 31n) && sb === -1n ? 0n : sa % sb; break
    case 'remu': rd = ub === 0n ? ua : ua % ub; break
    case 'addi': rd = sa + im; break
    case 'slti': rd = sa < im ? 1n : 0n; break
    case 'sltiu': rd = ua < BigInt.asUintN(32, im) ? 1n : 0n; break
    case 'xori': rd = BigInt.asUintN(32, sa ^ im); break
    case 'ori': rd = BigInt.asUintN(32, sa | im); break
    case 'andi': rd = BigInt.asUintN(32, sa & im); break
    case 'slli': rd = ua << im; break
    case 'srli': rd = ua >> im; break
    case 'srai': rd = sa >> im; break
    case 'lb': rd = ld(1, true); break
    case 'lh': rd = ld(2, true); break
    case 'lw': rd = ld(4, false); break
    case 'lbu': rd = ld(1, false); break
    case 'lhu': rd = ld(2, false); break
    case 'sb': return { rd: null, next, store: [W(ua + im), 1, b & 0xff] }
    case 'sh': return { rd: null, next, store: [W(ua + im), 2, b & 0xffff] }
    case 'sw': return { rd: null, next, store: [W(ua + im), 4, b >>> 0] }
    case 'beq': if (ua === ub) next = W(BigInt(pc) + im); break
    case 'bne': if (ua !== ub) next = W(BigInt(pc) + im); break
    case 'blt': if (sa < sb) next = W(BigInt(pc) + im); break
    case 'bge': if (sa >= sb) next = W(BigInt(pc) + im); break
    case 'bltu': if (ua < ub) next = W(BigInt(pc) + im); break
    case 'bgeu': if (ua >= ub) next = W(BigInt(pc) + im); break
    case 'jal': rd = BigInt(pc + 4); next = W(BigInt(pc) + im); break
    case 'jalr': rd = BigInt(pc + 4); next = W((ua + im) & ~1n); break
    case 'lui': rd = im << 12n; break
    case 'auipc': rd = BigInt(pc) + (im << 12n); break
  }
  return { rd: rd === null ? null : W(rd), next }
}

const LAYOUT = { textBase: 0x1000, dataBase: 0x100000, stackPointer: 0x7ffffff0, globalPointer: 0x100000 }
const DATA = 0x8000 // scratch memory for loads and stores, reached through x31

let simChecks = 0
const N_SIM = 3000 * SCALE
for (let n = 0; n < N_SIM; n++) {
  // one random instruction per program position; x31 always points into the scratch area
  const len = int(1, 12)
  const ins: Ins[] = []
  for (let k = 0; k < len; k++) {
    const i = randIns(pick(ALL))
    if (i.rd >= 30) i.rd = int(1, 29)                            // x30 = code base, x31 = data pointer
    if (i.name in LT || i.name in ST) {
      i.rs1 = 31
      const size = i.name === 'lw' || i.name === 'sw' ? 4 : i.name === 'lh' || i.name === 'lhu' || i.name === 'sh' ? 2 : 1
      i.imm = int(-16, 16) * size
    }
    if (i.name in BT || i.name === 'jal') i.imm = 4 * int(1, 3) // forward only, stays inside or just past
    if (i.name === 'jalr') { i.rs1 = 30; i.imm = 4 * int(k + 1, len) } // forward, relative to the code base in x30
    ins.push(i)
  }
  const p = assembleProgram(ins.map(asmText).join('\n'), LAYOUT)
  assert.ok(p.ok, ins.map(asmText).join(' ; '))
  const sim = new Simulator(p)
  const x = Array.from({ length: 32 }, (_, k) => (k === 0 ? 0 : val32()))
  x[31] = DATA
  x[30] = 0x1000
  sim.regs = x.slice()
  const ref = new Map<number, number>()
  for (let a = DATA - 64; a < DATA + 64; a++) { const b = int(0, 255); ref.set(a, b); sim.mem.writeByte(a, b) }
  let pc = 0x1000
  for (let steps = 0; steps < 40; steps++) {
    const k = (pc - 0x1000) / 4
    if (k < 0 || k >= ins.length || !Number.isInteger(k)) break
    const r = refExec(ins[k], x, pc, ref)
    if (r.rd !== null && ins[k].rd !== 0) x[ins[k].rd] = r.rd
    if (r.store) { const [a, size, v] = r.store; for (let q = 0; q < size; q++) ref.set((a + q) >>> 0, (v >>> (8 * q)) & 0xff) }
    pc = r.next
    sim.step()
    assert.notEqual(sim.status.kind, 'error', `sim error on ${asmText(ins[k])}: ${JSON.stringify(sim.status)}`)
    assert.equal(sim.pc, pc, `pc after ${asmText(ins[k])}`)
    for (let q = 0; q < 32; q++) assert.equal(sim.regs[q] >>> 0, x[q] >>> 0, `x${q} after ${asmText(ins[k])} (regs ${x.map(v => hex32(v)).join(',')})`)
    if (r.store) for (let q = 0; q < 4; q++) assert.equal(sim.mem.readByte(r.store[0] + q), ref.get((r.store[0] + q) >>> 0) ?? 0, `memory after ${asmText(ins[k])}`)
    simChecks++
  }
}

// ---------------------------------------------------------------- 3. single-cycle datapaths vs simulator

function datapathVsSim(isaName: 'base' | 'ext', programs: number) {
  const names = [...(isaName === 'base' ? BASE_SET : EXT_SET)]
  const isa = isaName === 'base' ? BASE_ISA : EXT_ISA
  const ev = isaName === 'base' ? evaluate : evaluateExt
  let cycles = 0
  for (let n = 0; n < programs; n++) {
    const len = int(2, 14)
    const ins: Ins[] = []
    for (let k = 0; k < len; k++) {
      const i = randIns(pick(names))
      if (i.rd === 8 || i.rd === 9) i.rd = int(10, 31)             // x8 = code base, x9 = data pointer
      if (i.name === 'lw' || i.name === 'sw') { i.rs1 = 9; i.imm = int(-8, 8) * 4 }
      if (i.name in BT || i.name === 'jal') i.imm = 4 * (int(0, len) - k)   // loops allowed, capped below
      if (i.name === 'jalr') { i.rs1 = 8; i.imm = 4 * int(0, len - 1) }
      ins.push(i)
    }
    const src = ins.map(asmText).join('\n')
    const small = assemble(src, 0x1000, isa)
    assert.ok(small.ok, `${isaName} assembler: ${src} :: ${JSON.stringify(small.lines.find(l => l.error)?.error)}`)
    const full = assembleProgram(src, LAYOUT)
    assert.ok(full.ok, src)
    assert.deepEqual(small.program.map(a => a.code), full.text.map(w => w.code), `assemblers disagree on:\n${src}`)

    const regs: Record<number, number> = {}
    for (let q = 1; q < 32; q++) regs[q] = val32()
    regs[9] = 0x2000
    regs[8] = 0x1000
    const words: Record<number, number> = {}
    for (let a = 0x2000 - 32; a <= 0x2000 + 32; a += 4) words[a] = val32()
    let st: CpuState = makeState(0x1000, { regs, mem: words })
    const sim = new Simulator(full)
    sim.regs = st.regs.slice()
    for (const [a, v] of Object.entries(words)) sim.mem.write(Number(a), 4, v)
    const by = new Map(small.program.map(a => [a.addr, a]))

    for (let c = 0; c < 60; c++) {
      const a = by.get(st.pc)
      if (!a) break
      const s = ev(st, a)
      // datapath-internal invariants
      const d = decode(a.code)
      // shifts: Extend outputs all 12 bits of Instr[31:20] (funct7 included); only the ALU ignores the top 7
      const immWant = d.fmt === 'U' ? (d.imm << 12) >>> 0 : ['slli', 'srli', 'srai'].includes(d.name) ? ((a.code | 0) >> 20) >>> 0 : d.imm >>> 0
      if (d.fmt !== 'R') assert.equal(s.immExt >>> 0, immWant, `ImmExt for ${a.canonical}`)
      assert.equal(s.srcA >>> 0, st.regs[(a.code >>> 15) & 31] >>> 0, 'SrcA is RD1 = register[Instr[19:15]], whatever the format')
      assert.equal(s.pcPlus4, (st.pc + 4) >>> 0, 'PCPlus4')
      assert.equal(s.pcTarget, (st.pc + s.immExt) >>> 0, 'PCTarget')
      st = commit(st, s).state
      sim.step()
      assert.equal(st.pc, sim.pc, `${isaName}: pc after ${a.canonical}\n${src}`)
      for (let q = 0; q < 32; q++) assert.equal(st.regs[q] >>> 0, sim.regs[q] >>> 0, `${isaName}: x${q} after ${a.canonical}\n${src}`)
      for (let w = 0x2000 - 32; w <= 0x2000 + 32; w += 4) assert.equal((st.mem[w] ?? 0) >>> 0, sim.mem.read(w, 4), `${isaName}: mem[${hex32(w)}] after ${a.canonical}`)
      cycles++
    }
  }
  return cycles
}

const baseCycles = datapathVsSim('base', 2500 * SCALE)
const extCycles = datapathVsSim('ext', 2500 * SCALE)

console.log(`fuzz (seed ${SEED}): ${encChecks} encodings, ${decChecks} random words decoded, ${simChecks} simulator steps, ${baseCycles} base-datapath cycles, ${extCycles} extended-datapath cycles — all agree`)
