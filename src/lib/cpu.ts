// Single-cycle RISC-V processor model (Harris & Harris style).
// evaluate() computes every signal in the datapath for one instruction;
// commit() applies what happens on the rising clock edge.

import type { Assembled, Kind } from './riscv.ts'
import { u32 } from './riscv.ts'

export interface CpuState {
  pc: number
  regs: number[]
  mem: Record<number, number>
}

export interface InitialState {
  regs: Record<number, number>
  mem: Record<number, number>
}

export function makeState(pc: number, init: InitialState): CpuState {
  const regs = new Array<number>(32).fill(0)
  for (const [k, v] of Object.entries(init.regs)) {
    const i = Number(k)
    if (i > 0 && i < 32) regs[i] = u32(v)
  }
  const mem: Record<number, number> = {}
  for (const [k, v] of Object.entries(init.mem)) mem[u32(Number(k)) & ~3] = u32(v)
  return { pc, regs, mem }
}

/** One row of the main decoder truth table. 'x' means don't care. */
export interface DecoderRow {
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
}

export const MAIN_DECODER: DecoderRow[] = [
  { kind: 'load', label: 'lw', op: 3, RegWrite: '1', ImmSrc: '00', ALUSrc: '1', MemWrite: '0', ResultSrc: '01', Branch: '0', ALUOp: '00', Jump: '0' },
  { kind: 'store', label: 'sw', op: 35, RegWrite: '0', ImmSrc: '01', ALUSrc: '1', MemWrite: '1', ResultSrc: 'xx', Branch: '0', ALUOp: '00', Jump: '0' },
  { kind: 'rtype', label: 'R-type', op: 51, RegWrite: '1', ImmSrc: 'xx', ALUSrc: '0', MemWrite: '0', ResultSrc: '00', Branch: '0', ALUOp: '10', Jump: '0' },
  { kind: 'branch', label: 'beq', op: 99, RegWrite: '0', ImmSrc: '10', ALUSrc: '0', MemWrite: '0', ResultSrc: 'xx', Branch: '1', ALUOp: '01', Jump: '0' },
  { kind: 'ialu', label: 'I-type ALU', op: 19, RegWrite: '1', ImmSrc: '00', ALUSrc: '1', MemWrite: '0', ResultSrc: '00', Branch: '0', ALUOp: '10', Jump: '0' },
  { kind: 'jal', label: 'jal', op: 111, RegWrite: '1', ImmSrc: '11', ALUSrc: 'x', MemWrite: '0', ResultSrc: '10', Branch: '0', ALUOp: 'xx', Jump: '1' },
]

export interface AluDecoderRow {
  ALUOp: string
  funct3: string
  opf7: string
  instr: string
  ALUControl: string
  opName: string
}

export const ALU_DECODER: AluDecoderRow[] = [
  { ALUOp: '00', funct3: 'x', opf7: 'x', instr: 'lw, sw', ALUControl: '000', opName: 'add' },
  { ALUOp: '01', funct3: 'x', opf7: 'x', instr: 'beq', ALUControl: '001', opName: 'subtract' },
  { ALUOp: '10', funct3: '000', opf7: '00, 01, 10', instr: 'add, addi', ALUControl: '000', opName: 'add' },
  { ALUOp: '10', funct3: '000', opf7: '11', instr: 'sub', ALUControl: '001', opName: 'subtract' },
  { ALUOp: '10', funct3: '010', opf7: 'x', instr: 'slt, slti', ALUControl: '101', opName: 'set less than' },
  { ALUOp: '10', funct3: '110', opf7: 'x', instr: 'or, ori', ALUControl: '011', opName: 'or' },
  { ALUOp: '10', funct3: '111', opf7: 'x', instr: 'and, andi', ALUControl: '010', opName: 'and' },
]

export const ALU_OPS: Record<string, { name: string; symbol: string }> = {
  '000': { name: 'add', symbol: '+' },
  '001': { name: 'subtract', symbol: '−' },
  '010': { name: 'and', symbol: '&' },
  '011': { name: 'or', symbol: '|' },
  '101': { name: 'set less than', symbol: '<' },
}

export interface Signals {
  kind: Kind
  pc: number
  instr: number
  // instruction slices (taken blindly from the bits, exactly like the wires do)
  op: number
  funct3: number
  funct7b5: number
  op5: number
  a1: number
  a2: number
  a3: number
  // control (strings keep the don't-cares visible)
  row: DecoderRow
  aluRowIndex: number | null
  RegWrite: string
  ImmSrc: string
  ALUSrc: string
  MemWrite: string
  ResultSrc: string
  Branch: string
  ALUOp: string
  Jump: string
  ALUControl: string
  PCSrc: number
  // datapath values (all unsigned 32-bit)
  rd1: number
  rd2: number
  immExt: number
  srcA: number
  srcB: number
  aluResult: number
  zero: number
  memAddr: number
  readData: number
  writeData: number
  result: number
  pcPlus4: number
  pcTarget: number
  pcNext: number
}

const sext = (v: number, bits: number) => (v << (32 - bits)) >> (32 - bits)
const num = (s: string) => parseInt(s.replace(/x/g, '0'), 2)

export function extend(instr: number, immSrc: number): number {
  const i = u32(instr)
  switch (immSrc) {
    case 0: return u32(sext(i >>> 20, 12))
    case 1: return u32(sext(((i >>> 25) << 5) | ((i >>> 7) & 0x1f), 12))
    case 2: return u32(sext((((i >>> 31) & 1) << 12) | (((i >>> 7) & 1) << 11) | (((i >>> 25) & 0x3f) << 5) | (((i >>> 8) & 0xf) << 1), 13))
    default: return u32(sext((((i >>> 31) & 1) << 20) | (((i >>> 12) & 0xff) << 12) | (((i >>> 20) & 1) << 11) | (((i >>> 21) & 0x3ff) << 1), 21))
  }
}

export function alu(a: number, b: number, ctrl: number): number {
  switch (ctrl) {
    case 0b000: return u32(a + b)
    case 0b001: return u32(a - b)
    case 0b010: return u32(a & b)
    case 0b011: return u32(a | b)
    case 0b101: return (a | 0) < (b | 0) ? 1 : 0
    default: return 0
  }
}

function aluDecode(aluOp: string, funct3: number, op5: number, funct7b5: number): number | null {
  if (aluOp === 'xx') return null
  if (aluOp === '00') return 0
  if (aluOp === '01') return 1
  switch (funct3) {
    case 0b000: return op5 && funct7b5 ? 3 : 2
    case 0b010: return 4
    case 0b110: return 5
    case 0b111: return 6
    default: return null
  }
}

export function evaluate(state: CpuState, a: Assembled): Signals {
  const instr = u32(a.code)
  const op = instr & 0x7f
  const funct3 = (instr >>> 12) & 7
  const funct7b5 = (instr >>> 30) & 1
  const op5 = (instr >>> 5) & 1
  const a1 = (instr >>> 15) & 31
  const a2 = (instr >>> 20) & 31
  const a3 = (instr >>> 7) & 31

  const row = MAIN_DECODER.find(r => r.op === op)!
  const aluRowIndex = aluDecode(row.ALUOp, funct3, op5, funct7b5)
  const ALUControl = aluRowIndex === null ? 'xxx' : ALU_DECODER[aluRowIndex].ALUControl

  const rd1 = state.regs[a1]
  const rd2 = state.regs[a2]
  const immExt = extend(instr, num(row.ImmSrc))
  const srcA = rd1
  const srcB = num(row.ALUSrc) ? immExt : rd2
  const aluResult = alu(srcA, srcB, num(ALUControl))
  const zero = aluResult === 0 ? 1 : 0
  const memAddr = u32(aluResult & ~3)
  const readData = state.mem[memAddr] ?? 0
  const pcPlus4 = u32(state.pc + 4)
  const pcTarget = u32(state.pc + immExt)
  const rs = num(row.ResultSrc)
  const result = rs === 0 ? aluResult : rs === 1 ? readData : pcPlus4
  const PCSrc = (num(row.Branch) & zero) | num(row.Jump)
  const pcNext = PCSrc ? pcTarget : pcPlus4

  return {
    kind: a.def.kind, pc: state.pc, instr, op, funct3, funct7b5, op5, a1, a2, a3,
    row, aluRowIndex,
    RegWrite: row.RegWrite, ImmSrc: row.ImmSrc, ALUSrc: row.ALUSrc, MemWrite: row.MemWrite,
    ResultSrc: row.ResultSrc, Branch: row.Branch, ALUOp: row.ALUOp, Jump: row.Jump,
    ALUControl, PCSrc,
    rd1, rd2, immExt, srcA, srcB, aluResult, zero, memAddr, readData, writeData: rd2,
    result, pcPlus4, pcTarget, pcNext,
  }
}

export interface Commit {
  state: CpuState
  regWrite: { reg: number; value: number; old: number } | null
  /** RegWrite was 1 but the destination is x0, which ignores writes. */
  wroteX0: boolean
  memWrite: { addr: number; value: number; old: number } | null
}

/** The signals the clock edge needs. Both processor models provide them. */
export interface CommitInput {
  RegWrite: string
  MemWrite: string
  a3: number
  result: number
  memAddr: number
  writeData: number
  pcNext: number
}

/** What changes on the rising clock edge. */
export function commit(state: CpuState, s: CommitInput): Commit {
  const regs = state.regs.slice()
  const mem = { ...state.mem }
  let regWrite: Commit['regWrite'] = null
  let memWrite: Commit['memWrite'] = null
  let wroteX0 = false
  if (s.RegWrite === '1') {
    if (s.a3 === 0) wroteX0 = true
    else {
      regWrite = { reg: s.a3, value: s.result, old: regs[s.a3] }
      regs[s.a3] = s.result
    }
  }
  if (s.MemWrite === '1') {
    memWrite = { addr: s.memAddr, value: s.writeData, old: mem[s.memAddr] ?? 0 }
    mem[s.memAddr] = s.writeData
  }
  return { state: { pc: s.pcNext, regs, mem }, regWrite, wroteX0, memWrite }
}
