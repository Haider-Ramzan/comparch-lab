// Extended single-cycle RISC-V processor model.
//
// Hardware added over the base processor:
//   • ALU: 4-bit ALUControl, 10 operations, and N Z C V flags instead of only Zero
//   • Control unit: branch logic that turns funct3 + flags into "Taken"
//   • PC mux: 3 inputs — PCPlus4, PCTarget and ALUResult (for jalr)
//   • Result mux: 5 inputs — adds PCTarget (auipc) and ImmExt (lui)
//   • Extend unit: U-type mode (ImmSrc is now 3 bits)

import type { Assembled, Kind } from './riscv.ts'
import { u32 } from './riscv.ts'
import type { CpuState } from './cpu.ts'
import type { CoreSignals } from './machine.ts'

export interface ExtDecoderRow {
  kind: Kind
  label: string
  op: number
  RegWrite: string
  ImmSrc: string
  ALUSrc: string
  MemWrite: string
  ResultSrc: string
  Branch: string
  ALUOp: string
  Jump: string
  Jalr: string
}

export const EXT_MAIN_DECODER: ExtDecoderRow[] = [
  { kind: 'load', label: 'lw', op: 3, RegWrite: '1', ImmSrc: '000', ALUSrc: '1', MemWrite: '0', ResultSrc: '001', Branch: '0', ALUOp: '00', Jump: '0', Jalr: '0' },
  { kind: 'store', label: 'sw', op: 35, RegWrite: '0', ImmSrc: '001', ALUSrc: '1', MemWrite: '1', ResultSrc: 'xxx', Branch: '0', ALUOp: '00', Jump: '0', Jalr: '0' },
  { kind: 'rtype', label: 'R-type', op: 51, RegWrite: '1', ImmSrc: 'xxx', ALUSrc: '0', MemWrite: '0', ResultSrc: '000', Branch: '0', ALUOp: '10', Jump: '0', Jalr: '0' },
  { kind: 'branch', label: 'B-type', op: 99, RegWrite: '0', ImmSrc: '010', ALUSrc: '0', MemWrite: '0', ResultSrc: 'xxx', Branch: '1', ALUOp: '01', Jump: '0', Jalr: '0' },
  { kind: 'ialu', label: 'I-type ALU', op: 19, RegWrite: '1', ImmSrc: '000', ALUSrc: '1', MemWrite: '0', ResultSrc: '000', Branch: '0', ALUOp: '10', Jump: '0', Jalr: '0' },
  { kind: 'jal', label: 'jal', op: 111, RegWrite: '1', ImmSrc: '011', ALUSrc: 'x', MemWrite: '0', ResultSrc: '010', Branch: '0', ALUOp: 'xx', Jump: '1', Jalr: '0' },
  { kind: 'jalr', label: 'jalr', op: 103, RegWrite: '1', ImmSrc: '000', ALUSrc: '1', MemWrite: '0', ResultSrc: '010', Branch: '0', ALUOp: '00', Jump: '0', Jalr: '1' },
  { kind: 'lui', label: 'lui', op: 55, RegWrite: '1', ImmSrc: '100', ALUSrc: 'x', MemWrite: '0', ResultSrc: '100', Branch: '0', ALUOp: 'xx', Jump: '0', Jalr: '0' },
  { kind: 'auipc', label: 'auipc', op: 23, RegWrite: '1', ImmSrc: '100', ALUSrc: 'x', MemWrite: '0', ResultSrc: '011', Branch: '0', ALUOp: 'xx', Jump: '0', Jalr: '0' },
]

export interface ExtAluDecoderRow {
  ALUOp: string
  funct3: string
  opf7: string
  instr: string
  ALUControl: string
  opName: string
}

export const EXT_ALU_DECODER: ExtAluDecoderRow[] = [
  { ALUOp: '00', funct3: 'x', opf7: 'x', instr: 'lw, sw, jalr', ALUControl: '0000', opName: 'add' },
  { ALUOp: '01', funct3: 'x', opf7: 'x', instr: 'all branches', ALUControl: '0001', opName: 'subtract' },
  { ALUOp: '10', funct3: '000', opf7: '00, 01, 10', instr: 'add, addi', ALUControl: '0000', opName: 'add' },
  { ALUOp: '10', funct3: '000', opf7: '11', instr: 'sub', ALUControl: '0001', opName: 'subtract' },
  { ALUOp: '10', funct3: '001', opf7: 'x', instr: 'sll, slli', ALUControl: '0111', opName: 'shift left logical' },
  { ALUOp: '10', funct3: '010', opf7: 'x', instr: 'slt, slti', ALUControl: '0101', opName: 'set less than' },
  { ALUOp: '10', funct3: '011', opf7: 'x', instr: 'sltu, sltiu', ALUControl: '0110', opName: 'set less than unsigned' },
  { ALUOp: '10', funct3: '100', opf7: 'x', instr: 'xor, xori', ALUControl: '0100', opName: 'xor' },
  { ALUOp: '10', funct3: '101', opf7: 'x0', instr: 'srl, srli', ALUControl: '1000', opName: 'shift right logical' },
  { ALUOp: '10', funct3: '101', opf7: 'x1', instr: 'sra, srai', ALUControl: '1001', opName: 'shift right arithmetic' },
  { ALUOp: '10', funct3: '110', opf7: 'x', instr: 'or, ori', ALUControl: '0011', opName: 'or' },
  { ALUOp: '10', funct3: '111', opf7: 'x', instr: 'and, andi', ALUControl: '0010', opName: 'and' },
]

export const EXT_ALU_OPS: Record<string, { name: string; short: string; symbol: string }> = {
  '0000': { name: 'add', short: 'add', symbol: '+' },
  '0001': { name: 'subtract', short: 'sub', symbol: '−' },
  '0010': { name: 'and', short: 'and', symbol: '&' },
  '0011': { name: 'or', short: 'or', symbol: '|' },
  '0100': { name: 'xor', short: 'xor', symbol: '^' },
  '0101': { name: 'set less than', short: 'slt', symbol: '<' },
  '0110': { name: 'set less than unsigned', short: 'sltu', symbol: '<u' },
  '0111': { name: 'shift left logical', short: 'sll', symbol: '<<' },
  '1000': { name: 'shift right logical', short: 'srl', symbol: '>>' },
  '1001': { name: 'shift right arithmetic', short: 'sra', symbol: '>>>' },
}

export interface BranchRule { funct3: number; name: string; expr: string; meaning: string; test: (f: Flags) => number }

export const BRANCH_RULES: BranchRule[] = [
  { funct3: 0b000, name: 'beq', expr: 'Z', meaning: 'the difference is zero, so rs1 = rs2', test: f => f.z },
  { funct3: 0b001, name: 'bne', expr: 'NOT Z', meaning: 'the difference is not zero, so rs1 ≠ rs2', test: f => 1 - f.z },
  { funct3: 0b100, name: 'blt', expr: 'N XOR V', meaning: 'the true (signed) result of rs1 − rs2 is negative', test: f => f.n ^ f.v },
  { funct3: 0b101, name: 'bge', expr: 'NOT (N XOR V)', meaning: 'the true (signed) result of rs1 − rs2 is not negative', test: f => 1 - (f.n ^ f.v) },
  { funct3: 0b110, name: 'bltu', expr: 'NOT C', meaning: 'the subtraction needed a borrow, so rs1 < rs2 unsigned', test: f => 1 - f.c },
  { funct3: 0b111, name: 'bgeu', expr: 'C', meaning: 'no borrow was needed, so rs1 ≥ rs2 unsigned', test: f => f.c },
]

export interface Flags { n: number; z: number; c: number; v: number }

export interface ExtSignals extends CoreSignals {
  op: number
  funct3: number
  funct7b5: number
  op5: number
  row: ExtDecoderRow
  aluRowIndex: number | null
  RegWrite: string
  ImmSrc: string
  ALUSrc: string
  MemWrite: string
  ResultSrc: string
  Branch: string
  ALUOp: string
  Jump: string
  Jalr: string
  ALUControl: string
  /** '00' PC + 4, '01' PCTarget, '10' ALUResult (jalr). */
  PCSrc: string
  branchRule: BranchRule | null
  taken: number
  flags: Flags
  rd1: number
  rd2: number
  immExt: number
  srcA: number
  srcB: number
  aluResult: number
  memAddr: number
  readData: number
  writeData: number
  result: number
  pcPlus4: number
  pcTarget: number
  /** ALUResult with bit 0 cleared — the jalr target. */
  pcJump: number
  pcNext: number
}

const sext = (v: number, bits: number) => (v << (32 - bits)) >> (32 - bits)
const num = (s: string) => parseInt(s.replace(/x/g, '0'), 2)
const bit31 = (v: number) => (v >>> 31) & 1

export function extendExt(instr: number, immSrc: number): number {
  const i = u32(instr)
  switch (immSrc) {
    case 0: return u32(sext(i >>> 20, 12))
    case 1: return u32(sext(((i >>> 25) << 5) | ((i >>> 7) & 0x1f), 12))
    case 2: return u32(sext((((i >>> 31) & 1) << 12) | (((i >>> 7) & 1) << 11) | (((i >>> 25) & 0x3f) << 5) | (((i >>> 8) & 0xf) << 1), 13))
    case 3: return u32(sext((((i >>> 31) & 1) << 20) | (((i >>> 12) & 0xff) << 12) | (((i >>> 20) & 1) << 11) | (((i >>> 21) & 0x3ff) << 1), 21))
    default: return u32(i & 0xfffff000)
  }
}

export function aluExt(a: number, b: number, ctrl: string): { result: number; flags: Flags } {
  a = u32(a)
  b = u32(b)
  let result = 0
  let c = 0
  let v = 0
  const sh = b & 31
  switch (ctrl) {
    case '0000': {
      const full = a + b
      result = u32(full)
      c = full > 0xffffffff ? 1 : 0
      v = bit31(a) === bit31(b) && bit31(result) !== bit31(a) ? 1 : 0
      break
    }
    case '0001': {
      // a − b is computed as a + ~b + 1, exactly like the hardware adder.
      const full = a + u32(~b) + 1
      result = u32(full)
      c = full > 0xffffffff ? 1 : 0
      v = bit31(a) !== bit31(b) && bit31(result) !== bit31(a) ? 1 : 0
      break
    }
    case '0010': result = u32(a & b); break
    case '0011': result = u32(a | b); break
    case '0100': result = u32(a ^ b); break
    case '0101': result = (a | 0) < (b | 0) ? 1 : 0; break
    case '0110': result = a < b ? 1 : 0; break
    case '0111': result = u32(a << sh); break
    case '1000': result = a >>> sh; break
    case '1001': result = u32((a | 0) >> sh); break
    default: result = 0
  }
  return { result, flags: { n: bit31(result), z: result === 0 ? 1 : 0, c, v } }
}

function aluDecodeExt(aluOp: string, funct3: number, op5: number, funct7b5: number): number | null {
  if (aluOp === 'xx') return null
  if (aluOp === '00') return 0
  if (aluOp === '01') return 1
  switch (funct3) {
    case 0b000: return op5 && funct7b5 ? 3 : 2
    case 0b001: return 4
    case 0b010: return 5
    case 0b011: return 6
    case 0b100: return 7
    case 0b101: return funct7b5 ? 9 : 8
    case 0b110: return 10
    default: return 11
  }
}

export function evaluateExt(state: CpuState, a: Assembled): ExtSignals {
  const instr = u32(a.code)
  const op = instr & 0x7f
  const funct3 = (instr >>> 12) & 7
  const funct7b5 = (instr >>> 30) & 1
  const op5 = (instr >>> 5) & 1
  const a1 = (instr >>> 15) & 31
  const a2 = (instr >>> 20) & 31
  const a3 = (instr >>> 7) & 31

  const row = EXT_MAIN_DECODER.find(r => r.op === op)!
  const aluRowIndex = aluDecodeExt(row.ALUOp, funct3, op5, funct7b5)
  const ALUControl = aluRowIndex === null ? 'xxxx' : EXT_ALU_DECODER[aluRowIndex].ALUControl

  const rd1 = state.regs[a1]
  const rd2 = state.regs[a2]
  const immExt = extendExt(instr, num(row.ImmSrc))
  const srcA = rd1
  const srcB = num(row.ALUSrc) ? immExt : rd2
  const { result: aluResult, flags } = aluExt(srcA, srcB, ALUControl.includes('x') ? '0000' : ALUControl)
  const memAddr = u32(aluResult & ~3)
  const readData = state.mem[memAddr] ?? 0
  const pcPlus4 = u32(state.pc + 4)
  const pcTarget = u32(state.pc + immExt)
  const pcJump = u32(aluResult & ~1)

  const branchRule = row.Branch === '1' ? BRANCH_RULES.find(r => r.funct3 === funct3) ?? null : null
  const taken = branchRule ? branchRule.test(flags) : 0

  const results = [aluResult, readData, pcPlus4, pcTarget, immExt]
  const result = results[num(row.ResultSrc)] ?? aluResult

  const PCSrc = row.Jalr === '1' ? '10' : (num(row.Branch) & taken) | num(row.Jump) ? '01' : '00'
  const pcNext = PCSrc === '10' ? pcJump : PCSrc === '01' ? pcTarget : pcPlus4

  return {
    kind: a.def.kind, pc: state.pc, instr, op, funct3, funct7b5, op5, a1, a2, a3,
    row, aluRowIndex,
    RegWrite: row.RegWrite, ImmSrc: row.ImmSrc, ALUSrc: row.ALUSrc, MemWrite: row.MemWrite,
    ResultSrc: row.ResultSrc, Branch: row.Branch, ALUOp: row.ALUOp, Jump: row.Jump, Jalr: row.Jalr,
    ALUControl, PCSrc, branchRule, taken, flags,
    rd1, rd2, immExt, srcA, srcB, aluResult, memAddr, readData, writeData: rd2,
    result, pcPlus4, pcTarget, pcJump, pcNext,
  }
}

export const flagStr = (f: Flags) => `${f.n}${f.z}${f.c}${f.v}`
