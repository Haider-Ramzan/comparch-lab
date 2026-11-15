// Multicycle RISC-V processor (Harris & Harris, section 7.4, Figures 7.27, 7.28 and 7.45).
//
// One call to cycle() is one clock cycle = one state of the Main FSM. It works out every signal of the
// datapath for that state (combinational logic) and then what the clock edge at the end of the cycle
// writes. Non-architectural registers A, WriteData, ALUOut and Data have no enable, so they capture a
// new value on every edge; IR and OldPC load only when IRWrite = 1; the PC only when PCWrite = 1.

import type { Assembled } from './riscv.ts'
import { u32 } from './riscv.ts'
import type { InitialState } from './cpu.ts'
import { ALU_DECODER, alu, extend } from './cpu.ts'

export type McStateName = 'Fetch' | 'Decode' | 'MemAdr' | 'MemRead' | 'MemWB' | 'MemWrite' | 'ExecuteR' | 'ALUWB' | 'ExecuteI' | 'JAL' | 'BEQ'

/** Outputs of the Main FSM. Mux selects are 'x…' when the book leaves them as don't care; enables are '0'/'1'. */
export interface FsmOut {
  AdrSrc: string
  IRWrite: string
  ALUSrcA: string
  ALUSrcB: string
  ALUOp: string
  ResultSrc: string
  PCUpdate: string
  Branch: string
  RegWrite: string
  MemWrite: string
}

export const FSM_SIGNALS: (keyof FsmOut)[] = ['AdrSrc', 'IRWrite', 'ALUSrcA', 'ALUSrcB', 'ALUOp', 'ResultSrc', 'PCUpdate', 'Branch', 'RegWrite', 'MemWrite']
const ENABLES = new Set<keyof FsmOut>(['IRWrite', 'PCUpdate', 'Branch', 'RegWrite', 'MemWrite'])
const WIDTH: Record<keyof FsmOut, number> = { AdrSrc: 1, IRWrite: 1, ALUSrcA: 2, ALUSrcB: 2, ALUOp: 2, ResultSrc: 2, PCUpdate: 1, Branch: 1, RegWrite: 1, MemWrite: 1 }

export interface StateDef {
  name: McStateName
  num: number
  /** What the state does, as a register transfer (the table under Figure 7.45). */
  rt: string
  /** Exactly the signals the book lists in this state's bubble. */
  listed: Partial<FsmOut>
}

export const STATES: Record<McStateName, StateDef> = {
  Fetch: { name: 'Fetch', num: 0, rt: 'Instr ← Mem[PC]; PC ← PC + 4', listed: { AdrSrc: '0', IRWrite: '1', ALUSrcA: '00', ALUSrcB: '10', ALUOp: '00', ResultSrc: '10', PCUpdate: '1' } },
  Decode: { name: 'Decode', num: 1, rt: 'ALUOut ← PCTarget', listed: { ALUSrcA: '01', ALUSrcB: '01', ALUOp: '00' } },
  MemAdr: { name: 'MemAdr', num: 2, rt: 'ALUOut ← rs1 + imm', listed: { ALUSrcA: '10', ALUSrcB: '01', ALUOp: '00' } },
  MemRead: { name: 'MemRead', num: 3, rt: 'Data ← Mem[ALUOut]', listed: { ResultSrc: '00', AdrSrc: '1' } },
  MemWB: { name: 'MemWB', num: 4, rt: 'rd ← Data', listed: { ResultSrc: '01', RegWrite: '1' } },
  // The book's table prints "Mem[ALUOut] ← rd"; the value written is rs2 (the WriteData register), as its text says.
  MemWrite: { name: 'MemWrite', num: 5, rt: 'Mem[ALUOut] ← rs2', listed: { ResultSrc: '00', AdrSrc: '1', MemWrite: '1' } },
  ExecuteR: { name: 'ExecuteR', num: 6, rt: 'ALUOut ← rs1 op rs2', listed: { ALUSrcA: '10', ALUSrcB: '00', ALUOp: '10' } },
  ALUWB: { name: 'ALUWB', num: 7, rt: 'rd ← ALUOut', listed: { ResultSrc: '00', RegWrite: '1' } },
  ExecuteI: { name: 'ExecuteI', num: 8, rt: 'ALUOut ← rs1 op imm', listed: { ALUSrcA: '10', ALUSrcB: '01', ALUOp: '10' } },
  JAL: { name: 'JAL', num: 9, rt: 'PC ← ALUOut; ALUOut ← PC + 4', listed: { ALUSrcA: '01', ALUSrcB: '10', ALUOp: '00', ResultSrc: '00', PCUpdate: '1' } },
  BEQ: { name: 'BEQ', num: 10, rt: 'ALUResult = rs1 − rs2; if Zero, PC ← ALUOut', listed: { ALUSrcA: '10', ALUSrcB: '00', ALUOp: '01', ResultSrc: '00', Branch: '1' } },
}

export const STATE_ORDER: McStateName[] = ['Fetch', 'Decode', 'MemAdr', 'MemRead', 'MemWB', 'MemWrite', 'ExecuteR', 'ALUWB', 'ExecuteI', 'JAL', 'BEQ']

/** All ten outputs for a state: unlisted enables are 0, unlisted mux selects are don't care. */
export function fsmOutputs(state: McStateName): FsmOut {
  const l = STATES[state].listed
  const out = {} as FsmOut
  for (const k of FSM_SIGNALS) out[k] = l[k] ?? (ENABLES.has(k) ? '0' : 'x'.repeat(WIDTH[k]))
  return out
}

export const OP = { lw: 0b0000011, sw: 0b0100011, rtype: 0b0110011, itype: 0b0010011, jal: 0b1101111, beq: 0b1100011 } as const

/** The opcodes the Main FSM knows, as labelled on the arcs out of Decode. */
export const OP_NAME: Record<number, string> = { 3: 'lw', 35: 'sw', 51: 'R-type', 19: 'I-type ALU', 111: 'jal', 99: 'beq' }

/** Instruction Decoder: ImmSrc from the opcode alone (Table 7.6's ImmSrc column). */
export function immSrcOf(op: number): string {
  switch (op) {
    case OP.lw: case OP.itype: return '00'
    case OP.sw: return '01'
    case OP.beq: return '10'
    case OP.jal: return '11'
    default: return 'xx'
  }
}

/** Next state of the Main FSM (Figure 7.45). null: the FSM has no arc for this opcode. */
export function nextState(state: McStateName, op: number): McStateName | null {
  switch (state) {
    case 'Fetch': return 'Decode'
    case 'Decode':
      if (op === OP.lw || op === OP.sw) return 'MemAdr'
      if (op === OP.rtype) return 'ExecuteR'
      if (op === OP.itype) return 'ExecuteI'
      if (op === OP.jal) return 'JAL'
      if (op === OP.beq) return 'BEQ'
      return null
    case 'MemAdr': return op === OP.lw ? 'MemRead' : op === OP.sw ? 'MemWrite' : null
    case 'MemRead': return 'MemWB'
    case 'ExecuteR': case 'ExecuteI': case 'JAL': return 'ALUWB'
    default: return 'Fetch' // MemWB, MemWrite, ALUWB, BEQ
  }
}

/** The states one instruction passes through, Fetch first. */
export function pathFor(op: number): McStateName[] {
  const out: McStateName[] = ['Fetch']
  let s: McStateName | null = 'Fetch'
  for (let i = 0; i < 8; i++) {
    s = nextState(s, op)
    if (!s || s === 'Fetch') break
    out.push(s)
  }
  return out
}

// ---------------------------------------------------------------------------- machine state

export interface McMachine {
  pc: number
  regs: number[]
  /** One memory for instructions and data, word-addressed (low two address bits ignored). */
  mem: Record<number, number>
  ir: number
  oldPC: number
  a: number
  writeData: number
  aluOut: number
  data: number
  state: McStateName
}

/** Reset: the program is loaded into memory, every other register is 0, and the FSM starts in Fetch. */
export function mcReset(pc: number, init: InitialState, program: Assembled[]): McMachine {
  const regs = new Array<number>(32).fill(0)
  for (const [k, v] of Object.entries(init.regs)) {
    const i = Number(k)
    if (i > 0 && i < 32) regs[i] = u32(v)
  }
  const mem: Record<number, number> = {}
  for (const [k, v] of Object.entries(init.mem)) mem[u32(Number(k)) & ~3] = u32(v)
  for (const p of program) mem[p.addr] = u32(p.code)
  return { pc, regs, mem, ir: 0, oldPC: 0, a: 0, writeData: 0, aluOut: 0, data: 0, state: 'Fetch' }
}

/** Starting data words that the program would overwrite (instructions and data share one memory). */
export function codeClashes(init: InitialState, program: Assembled[]): number[] {
  const code = new Set(program.map(p => p.addr))
  return Object.keys(init.mem).map(k => u32(Number(k)) & ~3).filter(a => code.has(a))
}

export type RegName = 'PC' | 'IR' | 'OldPC' | 'A' | 'WriteData' | 'ALUOut' | 'Data'

export interface McWrite {
  /** Which storage element the clock edge writes. */
  target: RegName | 'reg' | 'mem'
  old: number
  value: number
  reg?: number
  addr?: number
  /** True when a later state (or the program) actually uses the value written here. */
  matters: boolean
}

export interface McCycle {
  state: McStateName
  def: StateDef
  ctrl: FsmOut
  // the instruction register and its fields (wired straight from the IR's bits)
  instr: number
  op: number
  funct3: number
  funct7b5: number
  op5: number
  rs1: number
  rs2: number
  rd: number
  ImmSrc: string
  ALUControl: string
  aluRowIndex: number | null
  PCWrite: number
  // datapath values (unsigned 32-bit)
  adr: number
  readData: number
  rd1: number
  rd2: number
  immExt: number
  srcA: number
  srcB: number
  aluResult: number
  zero: number
  result: number
  /** The state after this cycle; null when the FSM has no arc (unknown opcode in Decode). */
  next: McStateName | null
  /** Register contents during the cycle (before the clock edge). */
  before: McMachine
  after: McMachine
  writes: McWrite[]
}

const bin = (s: string) => parseInt(s.replace(/x/g, '0'), 2)

function aluDecode(aluOp: string, funct3: number, op5: number, funct7b5: number): number | null {
  if (aluOp === '00' || aluOp === 'xx') return 0
  if (aluOp === '01') return 1
  switch (funct3) {
    case 0b000: return op5 && funct7b5 ? 3 : 2
    case 0b010: return 4
    case 0b110: return 5
    case 0b111: return 6
    default: return null
  }
}

/** Which values written at the end of each state are used afterwards. */
const MATTERS: Record<McStateName, Set<McWrite['target']>> = {
  Fetch: new Set(['PC', 'IR', 'OldPC']),
  Decode: new Set(['A', 'WriteData', 'ALUOut']),
  MemAdr: new Set(['ALUOut']),
  MemRead: new Set(['Data']),
  MemWB: new Set(['reg']),
  MemWrite: new Set(['mem']),
  ExecuteR: new Set(['ALUOut']),
  ExecuteI: new Set(['ALUOut']),
  ALUWB: new Set(['reg']),
  BEQ: new Set(['PC']),
  JAL: new Set(['PC', 'ALUOut']),
}

/** One clock cycle: everything the current FSM state computes, then the clock edge. */
export function cycle(m: McMachine): McCycle {
  const state = m.state
  const def = STATES[state]
  const ctrl = fsmOutputs(state)

  const instr = u32(m.ir)
  const op = instr & 0x7f
  const funct3 = (instr >>> 12) & 7
  const funct7b5 = (instr >>> 30) & 1
  const op5 = (instr >>> 5) & 1
  const rs1 = (instr >>> 15) & 31
  const rs2 = (instr >>> 20) & 31
  const rd = (instr >>> 7) & 31

  const ImmSrc = immSrcOf(op)
  const aluRowIndex = aluDecode(ctrl.ALUOp, funct3, op5, funct7b5)
  const ALUControl = ctrl.ALUOp === 'xx' ? 'xxx' : aluRowIndex === null ? 'xxx' : ALU_DECODER[aluRowIndex].ALUControl

  // Combinational datapath. Don't-care selects are driven as 0 by this model.
  const rd1 = m.regs[rs1]
  const rd2 = m.regs[rs2]
  const immExt = extend(instr, bin(ImmSrc))
  const srcA = [m.pc, m.oldPC, m.a][bin(ctrl.ALUSrcA)] ?? m.pc
  const srcB = [m.writeData, immExt, 4][bin(ctrl.ALUSrcB)] ?? m.writeData
  const aluResult = alu(srcA, srcB, bin(ALUControl))
  const zero = aluResult === 0 ? 1 : 0
  const result = [m.aluOut, m.data, aluResult][bin(ctrl.ResultSrc)] ?? m.aluOut
  const adr = bin(ctrl.AdrSrc) ? result : m.pc
  const readData = m.mem[u32(adr) & ~3] ?? 0
  const PCWrite = (bin(ctrl.PCUpdate) | (bin(ctrl.Branch) & zero)) ? 1 : 0
  const next = nextState(state, op)

  // ----- the clock edge at the end of the cycle
  const matters = MATTERS[state]
  const writes: McWrite[] = []
  const regs = m.regs.slice()
  const mem = { ...m.mem }
  const after: McMachine = { ...m, regs, mem, state: next ?? state }
  const put = (target: RegName, old: number, value: number) => writes.push({ target, old, value, matters: matters.has(target) })

  if (PCWrite) { after.pc = u32(result); put('PC', m.pc, after.pc) }
  if (ctrl.IRWrite === '1') {
    after.ir = u32(readData); put('IR', m.ir, after.ir)
    after.oldPC = m.pc; put('OldPC', m.oldPC, m.pc)
  }
  after.a = rd1; put('A', m.a, rd1)
  after.writeData = rd2; put('WriteData', m.writeData, rd2)
  after.aluOut = aluResult; put('ALUOut', m.aluOut, aluResult)
  after.data = readData; put('Data', m.data, readData)
  if (ctrl.RegWrite === '1' && rd !== 0) {
    writes.push({ target: 'reg', reg: rd, old: m.regs[rd], value: result, matters: true })
    regs[rd] = u32(result)
  }
  if (ctrl.MemWrite === '1') {
    const addr = u32(adr) & ~3
    writes.push({ target: 'mem', addr, old: m.mem[addr] ?? 0, value: m.writeData, matters: true })
    mem[addr] = m.writeData
  }

  return {
    state, def, ctrl, instr, op, funct3, funct7b5, op5, rs1, rs2, rd, ImmSrc, ALUControl, aluRowIndex, PCWrite,
    adr: u32(adr), readData, rd1, rd2, immExt, srcA, srcB, aluResult, zero, result, next, before: m, after, writes,
  }
}

// ---------------------------------------------------------------------------- performance (section 7.4.4)

/** Table 7.7: delays of the circuit elements, in ps. */
export const DELAYS = { tpcq: 40, tsetup: 50, tmux: 30, tAndOr: 20, tALU: 120, tdec: 25, text: 35, tmem: 200, tRFread: 100, tRFsetup: 60 }

/** Equation 7.4: T_c,multi = t_pcq + t_dec + 2 t_mux + max(t_ALU, t_mem) + t_setup = 375 ps. */
export const TC_MULTI = DELAYS.tpcq + DELAYS.tdec + 2 * DELAYS.tmux + Math.max(DELAYS.tALU, DELAYS.tmem) + DELAYS.tsetup

/** Equation 7.3 / Example 7.4: T_c,single = t_pcq + 2 t_mem + t_RFread + t_ALU + t_mux + t_RFsetup = 750 ps. */
export const TC_SINGLE = DELAYS.tpcq + 2 * DELAYS.tmem + DELAYS.tRFread + DELAYS.tALU + DELAYS.tmux + DELAYS.tRFsetup

/** Cycles per instruction type in the multicycle processor. */
export const CYCLES: Record<string, number> = { beq: 3, 'R-type': 4, 'I-type ALU': 4, jal: 4, sw: 4, lw: 5 }
