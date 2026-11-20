/**
 * The textbook's pipelined RISC-V processor (Harris & Harris section 7.5, Figure 7.61; lecture slides 52–87).
 *
 * Five stages — Fetch, Decode, Execute, Memory, Writeback — separated by four pipeline registers
 * (IF/ID = "D", ID/EX = "E", EX/MEM = "M", MEM/WB = "W" in the book's naming). The control unit is the
 * single-cycle one; its signals travel down the pipeline with the instruction.
 *
 * Hazard Unit (book section 7.5.3, slide 80):
 *   ForwardAE = 10 if (Rs1E == RdM) & RegWriteM & (Rs1E != 0)      forward ALUResultM
 *             = 01 if (Rs1E == RdW) & RegWriteW & (Rs1E != 0)      forward ResultW
 *             = 00 otherwise                                       use the register file (RD1E)
 *   ForwardBE likewise with Rs2E.
 *   lwStall = ResultSrcE0 & ((Rs1D == RdE) | (Rs2D == RdE))
 *   StallF = StallD = lwStall
 *   FlushD = PCSrcE
 *   FlushE = lwStall | PCSrcE
 * Branches and jumps are resolved in Execute: PCSrcE = (BranchE & ZeroE) | JumpE. The processor
 * predicts "not taken", so a taken branch or a jal flushes the two instructions behind it.
 *
 * The register file is written on the falling edge (first half of the cycle) and read in the second
 * half, so Decode sees a value that Writeback writes in the same cycle.
 */
import type { Assembled } from './riscv.ts'
import { ALU_DECODER, MAIN_DECODER, alu, extend } from './cpu.ts'
import { DELAYS, TC_MULTI, TC_SINGLE } from './multicycle.ts'

const u32 = (n: number) => n >>> 0
const bits = (s: string) => parseInt(s.replace(/x/g, '0'), 2)

export type StageName = 'F' | 'D' | 'E' | 'M' | 'W'
export const STAGE_ORDER: StageName[] = ['F', 'D', 'E', 'M', 'W']
export const STAGE_TITLE: Record<StageName, string> = { F: 'Fetch', D: 'Decode', E: 'Execute', M: 'Memory', W: 'Writeback' }

/** Control signals produced in Decode (all as numbers; don't-cares are 0). */
export interface Ctrl {
  RegWrite: number
  ResultSrc: number
  MemWrite: number
  Jump: number
  Branch: number
  ALUControl: number
  ALUSrc: number
  ImmSrc: number
}
export const NO_CTRL: Ctrl = { RegWrite: 0, ResultSrc: 0, MemWrite: 0, Jump: 0, Branch: 0, ALUControl: 0, ALUSrc: 0, ImmSrc: 0 }

/** The single-cycle control unit (Tables 7.2 and 7.3 with jal). Unknown opcodes — including 0, a cleared register — give all zeros. */
export function controlOf(instr: number): { ctrl: Ctrl; row: string | null } {
  const op = instr & 0x7f
  const row = MAIN_DECODER.find(r => r.op === op)
  if (!row) return { ctrl: NO_CTRL, row: null }
  const funct3 = (instr >>> 12) & 7
  const op5 = (instr >>> 5) & 1
  const f75 = (instr >>> 30) & 1
  let aluRow: number | null
  if (row.ALUOp === 'xx') aluRow = null
  else if (row.ALUOp === '00') aluRow = 0
  else if (row.ALUOp === '01') aluRow = 1
  else aluRow = funct3 === 0 ? (op5 && f75 ? 3 : 2) : funct3 === 2 ? 4 : funct3 === 6 ? 5 : funct3 === 7 ? 6 : null
  return {
    row: row.label,
    ctrl: {
      RegWrite: bits(row.RegWrite), ResultSrc: bits(row.ResultSrc), MemWrite: bits(row.MemWrite), Jump: bits(row.Jump),
      Branch: bits(row.Branch), ALUControl: aluRow === null ? 0 : bits(ALU_DECODER[aluRow].ALUControl), ALUSrc: bits(row.ALUSrc), ImmSrc: bits(row.ImmSrc),
    },
  }
}

/** Which instruction a stage holds. seq numbers instructions in fetch order; null = a bubble / empty. */
export interface Tag { seq: number; pc: number; instr: number; inProgram: boolean }

/** Pipeline register contents, named after the stage they feed (book convention). */
export interface RegD { tag: Tag | null; InstrD: number; PCD: number; PCPlus4D: number }
export interface RegE { tag: Tag | null; ctrl: Ctrl; RD1E: number; RD2E: number; PCE: number; Rs1E: number; Rs2E: number; RdE: number; ImmExtE: number; PCPlus4E: number }
export interface RegM { tag: Tag | null; RegWriteM: number; ResultSrcM: number; MemWriteM: number; ALUResultM: number; WriteDataM: number; RdM: number; PCPlus4M: number }
export interface RegW { tag: Tag | null; RegWriteW: number; ResultSrcW: number; ALUResultW: number; ReadDataW: number; RdW: number; PCPlus4W: number }

export const EMPTY_D: RegD = { tag: null, InstrD: 0, PCD: 0, PCPlus4D: 0 }
export const EMPTY_E: RegE = { tag: null, ctrl: NO_CTRL, RD1E: 0, RD2E: 0, PCE: 0, Rs1E: 0, Rs2E: 0, RdE: 0, ImmExtE: 0, PCPlus4E: 0 }
export const EMPTY_M: RegM = { tag: null, RegWriteM: 0, ResultSrcM: 0, MemWriteM: 0, ALUResultM: 0, WriteDataM: 0, RdM: 0, PCPlus4M: 0 }
export const EMPTY_W: RegW = { tag: null, RegWriteW: 0, ResultSrcW: 0, ALUResultW: 0, ReadDataW: 0, RdW: 0, PCPlus4W: 0 }

export interface PipeMachine {
  pc: number
  regs: number[]
  mem: Record<number, number>
  d: RegD
  e: RegE
  m: RegM
  w: RegW
  /** Next sequence number to give a fetched instruction. */
  seq: number
  cycle: number
}

export interface Program { base: number; words: number[] }

export function pipeReset(pc: number, init: { regs?: Record<number, number>; mem?: Record<number, number> }): PipeMachine {
  const regs = new Array<number>(32).fill(0)
  for (const [k, v] of Object.entries(init.regs ?? {})) { const i = Number(k); if (i > 0 && i < 32) regs[i] = u32(v) }
  const mem: Record<number, number> = {}
  for (const [k, v] of Object.entries(init.mem ?? {})) mem[u32(u32(Number(k)) & ~3)] = u32(v)
  return { pc, regs, mem, d: EMPTY_D, e: EMPTY_E, m: EMPTY_M, w: EMPTY_W, seq: 0, cycle: 0 }
}

export const programOf = (asm: Assembled[], base: number): Program => ({ base, words: asm.map(a => u32(a.code)) })
export const inProgram = (p: Program, pc: number) => pc >= p.base && pc < p.base + 4 * p.words.length && (pc - p.base) % 4 === 0
const fetchWord = (p: Program, pc: number) => (inProgram(p, pc) ? p.words[(pc - p.base) / 4] : 0)

export interface Hazard {
  ForwardAE: number
  ForwardBE: number
  lwStall: number
  StallF: number
  StallD: number
  FlushD: number
  FlushE: number
}

/** Everything that happens in one clock cycle, plus the machine after the clock edge. */
export interface PipeCycle {
  cycle: number
  /** Which instruction each stage works on during this cycle. */
  stages: Record<StageName, Tag | null>
  // Fetch
  PCF: number; InstrF: number; PCPlus4F: number; PCFnext: number
  // Decode
  InstrD: number; ctrlD: Ctrl; rowD: string | null; Rs1D: number; Rs2D: number; RdD: number; RD1: number; RD2: number; ImmExtD: number
  /** Register values Decode read that Writeback wrote earlier in the same cycle. */
  readAfterWrite: { reg: number; value: number }[]
  // Execute
  SrcAE: number; WriteDataE: number; SrcBE: number; ALUResultE: number; ZeroE: number; PCTargetE: number; PCSrcE: number
  // Memory
  ReadDataM: number
  // Writeback
  ResultW: number
  hazard: Hazard
  /** Writes performed this cycle. */
  regWrite: { reg: number; value: number } | null
  memWrite: { addr: number; value: number } | null
  /** Instructions discarded at this clock edge (taken branch / jal). */
  flushed: Tag[]
  /** The instruction that finished (left Writeback) this cycle. */
  retired: Tag | null
  after: PipeMachine
}

export function pipeCycle(s: PipeMachine, prog: Program): PipeCycle {
  const { d, e, m, w } = s

  // ---------- Writeback (first half of the cycle: the register file is written on the falling edge)
  const ResultW = w.ResultSrcW === 1 ? w.ReadDataW : w.ResultSrcW === 2 ? w.PCPlus4W : w.ALUResultW
  const regs = s.regs.slice()
  let regWrite: PipeCycle['regWrite'] = null
  if (w.RegWriteW && w.RdW !== 0) { regs[w.RdW] = u32(ResultW); regWrite = { reg: w.RdW, value: u32(ResultW) } }

  // ---------- Decode (second half: reads see the value just written)
  const InstrD = d.InstrD
  const { ctrl: ctrlD, row: rowD } = d.tag ? controlOf(InstrD) : { ctrl: NO_CTRL, row: null }
  const Rs1D = (InstrD >>> 15) & 31, Rs2D = (InstrD >>> 20) & 31, RdD = (InstrD >>> 7) & 31
  const RD1 = Rs1D === 0 ? 0 : regs[Rs1D]
  const RD2 = Rs2D === 0 ? 0 : regs[Rs2D]
  const readAfterWrite = regWrite && d.tag ? [Rs1D, Rs2D].filter((r, i, a) => r === regWrite.reg && a.indexOf(r) === i).map(r => ({ reg: r, value: regWrite.value })) : []
  const ImmExtD = extend(InstrD, ctrlD.ImmSrc)

  // ---------- Hazard unit: forwarding into Execute
  const fwd = (rs: number) => (rs !== 0 && m.RegWriteM && rs === m.RdM ? 0b10 : rs !== 0 && w.RegWriteW && rs === w.RdW ? 0b01 : 0b00)
  const ForwardAE = fwd(e.Rs1E) // a bubble has Rs1E = Rs2E = 0, so it never forwards
  const ForwardBE = fwd(e.Rs2E)

  // ---------- Execute
  const pick = (f: number, rf: number) => (f === 0b10 ? m.ALUResultM : f === 0b01 ? u32(ResultW) : rf)
  const SrcAE = pick(ForwardAE, e.RD1E)
  const WriteDataE = pick(ForwardBE, e.RD2E)
  const SrcBE = e.ctrl.ALUSrc ? e.ImmExtE : WriteDataE
  const ALUResultE = alu(SrcAE, SrcBE, e.ctrl.ALUControl)
  const ZeroE = ALUResultE === 0 ? 1 : 0
  const PCTargetE = u32(e.PCE + e.ImmExtE)
  const PCSrcE = (e.ctrl.Branch & ZeroE) | e.ctrl.Jump

  // ---------- Memory
  const addrM = u32(m.ALUResultM & ~3)
  const ReadDataM = s.mem[addrM] ?? 0
  const mem = { ...s.mem }
  let memWrite: PipeCycle['memWrite'] = null
  if (m.MemWriteM) { mem[addrM] = u32(m.WriteDataM); memWrite = { addr: addrM, value: u32(m.WriteDataM) } }

  // ---------- Fetch
  const PCF = s.pc
  const InstrF = fetchWord(prog, PCF)
  const PCPlus4F = u32(PCF + 4)
  const PCFnext = PCSrcE ? PCTargetE : PCPlus4F

  // ---------- Hazard unit: stalls and flushes
  // exactly the book's equation: it compares the raw instruction fields, even for instructions that do not use rs1 / rs2
  const lwStall = (e.ctrl.ResultSrc & 1) && (Rs1D === e.RdE || Rs2D === e.RdE) ? 1 : 0
  const hazard: Hazard = { ForwardAE, ForwardBE, lwStall, StallF: lwStall, StallD: lwStall, FlushD: PCSrcE, FlushE: lwStall | PCSrcE }

  // ---------- clock edge
  const fetchedTag: Tag = { seq: s.seq, pc: PCF, instr: InstrF, inProgram: inProgram(prog, PCF) }
  const flushed: Tag[] = []
  let nd: RegD
  if (hazard.FlushD) { nd = EMPTY_D; if (!hazard.StallF) flushed.push(fetchedTag) }
  else if (hazard.StallD) nd = d
  else nd = { tag: fetchedTag, InstrD: InstrF, PCD: PCF, PCPlus4D: PCPlus4F }
  let ne: RegE
  if (hazard.FlushE) { ne = EMPTY_E; if (PCSrcE && d.tag) flushed.unshift(d.tag) }
  else ne = { tag: d.tag, ctrl: ctrlD, RD1E: RD1, RD2E: RD2, PCE: d.PCD, Rs1E: Rs1D, Rs2E: Rs2D, RdE: RdD, ImmExtE: ImmExtD, PCPlus4E: d.PCPlus4D }
  const nm: RegM = { tag: e.tag, RegWriteM: e.ctrl.RegWrite, ResultSrcM: e.ctrl.ResultSrc, MemWriteM: e.ctrl.MemWrite, ALUResultM: ALUResultE, WriteDataM: WriteDataE, RdM: e.RdE, PCPlus4M: e.PCPlus4E }
  const nw: RegW = { tag: m.tag, RegWriteW: m.RegWriteM, ResultSrcW: m.ResultSrcM, ALUResultW: m.ALUResultM, ReadDataW: ReadDataM, RdW: m.RdM, PCPlus4W: m.PCPlus4M }
  const fetchedNew = !hazard.StallF && !hazard.FlushD
  const after: PipeMachine = {
    pc: hazard.StallF ? PCF : PCFnext, regs, mem, d: nd, e: ne, m: nm, w: nw,
    seq: fetchedNew || (hazard.FlushD && !hazard.StallF) ? s.seq + 1 : s.seq,
    cycle: s.cycle + 1,
  }
  return {
    cycle: s.cycle + 1,
    stages: { F: fetchedTag, D: d.tag, E: e.tag, M: m.tag, W: w.tag },
    PCF, InstrF, PCPlus4F, PCFnext,
    InstrD, ctrlD, rowD, Rs1D, Rs2D, RdD, RD1, RD2, ImmExtD, readAfterWrite,
    SrcAE, WriteDataE, SrcBE, ALUResultE, ZeroE, PCTargetE, PCSrcE,
    ReadDataM, ResultW: u32(ResultW),
    hazard, regWrite, memWrite, flushed, retired: w.tag, after,
  }
}

/** Real program instructions still in the pipeline registers. */
export const inFlight = (s: PipeMachine) => [s.d.tag, s.e.tag, s.m.tag, s.w.tag].filter((t): t is Tag => !!t && t.inProgram)

/** The run is over when the PC has left the program and no program instruction is still in flight. */
export const pipeDone = (s: PipeMachine, prog: Program) => !inProgram(prog, s.pc) && inFlight(s).length === 0

/* ------------------------------------------------------------------ whole-run statistics */

export interface RunStats {
  cycles: number
  retired: number
  stalls: number
  flushes: number
  /** Taken branches and jumps (each flushes up to two instructions). */
  taken: number
  forwards: number
}

export function statsOf(history: PipeCycle[]): RunStats {
  let retired = 0, stalls = 0, flushes = 0, taken = 0, forwards = 0
  for (const c of history) {
    if (c.retired?.inProgram) retired++
    if (c.hazard.lwStall) stalls++
    if (c.hazard.FlushD) taken++
    flushes += c.flushed.filter(t => t.inProgram).length
    if (c.hazard.ForwardAE) forwards++
    if (c.hazard.ForwardBE) forwards++
  }
  return { cycles: history.length, retired, stalls, flushes, taken, forwards }
}

/* ------------------------------------------------------------------ timing (Equation 7.5, Table 7.7) */

/** Equation 7.5 terms with Table 7.7's delays. */
export const STAGE_TIMES = {
  Fetch: DELAYS.tpcq + DELAYS.tmem + DELAYS.tsetup,
  Decode: 2 * (DELAYS.tRFread + DELAYS.tsetup),
  Execute: DELAYS.tpcq + 4 * DELAYS.tmux + DELAYS.tALU + DELAYS.tAndOr + DELAYS.tsetup,
  Memory: DELAYS.tpcq + DELAYS.tmem + DELAYS.tsetup,
  Writeback: 2 * (DELAYS.tpcq + DELAYS.tmux + DELAYS.tRFsetup),
}
/** Example 7.10: max[290, 300, 350, 290, 260] = 350 ps (the Execute stage). */
export const TC_PIPE = Math.max(...Object.values(STAGE_TIMES))
export { TC_SINGLE, TC_MULTI }

/** Example 7.9 (book): 25% loads (40% stall), 10% stores, 11% branches (50% taken), 2% jumps, 52% ALU → CPI 1.25. */
export const CPI_BOOK = 0.25 * (0.6 * 1 + 0.4 * 2) + 0.1 * 1 + 0.11 * (0.5 * 1 + 0.5 * 3) + 0.02 * 3 + 0.52 * 1
/** The lecture slides' version: 13% branches (jumps counted as branches), no separate jumps → CPI 1.23. */
export const CPI_SLIDES = 0.25 * (0.6 * 1 + 0.4 * 2) + 0.1 * 1 + 0.13 * (0.5 * 1 + 0.5 * 3) + 0.52 * 1

/** Multicycle cycles for one instruction (book section 7.4): beq 3; R, I, jal, sw 4; lw 5. */
export function multicycleCycles(instr: number): number {
  const op = instr & 0x7f
  return op === 0x63 ? 3 : op === 0x03 ? 5 : 4
}
