// Geometry and metadata for the extended datapath drawing (SVG units).
// Layout follows the base datapath; new wires: alu_pc (jalr), pct_r (auipc), immext_r (lui).

import type { Kind } from './riscv.ts'
import { hex32 } from './riscv.ts'
import type { ExtSignals } from './cpuExt.ts'
import { flagStr } from './cpuExt.ts'
import { compact, hex } from './format.ts'

export type ExtWireId =
  | 'pcnext' | 'pc_im' | 'pc_add4' | 'pc_tgt' | 'four' | 'instr'
  | 'i_op' | 'i_f3' | 'i_f7' | 'i_a1' | 'i_a2' | 'i_a3' | 'i_ext'
  | 'rd1' | 'rd2_b' | 'rd2_wd' | 'immext_b' | 'immext_t' | 'immext_r' | 'srcb'
  | 'alu_a' | 'alu_r' | 'alu_pc' | 'flags' | 'readdata' | 'pc4_mux' | 'pc4_res' | 'pctarget' | 'pct_r' | 'result'
  | 'c_pcsrc' | 'c_resultsrc' | 'c_memwrite' | 'c_alucontrol' | 'c_alusrc' | 'c_immsrc' | 'c_regwrite'

export type ExtCompId = 'pcmux' | 'pc' | 'im' | 'ctrl' | 'rf' | 'ext' | 'srcbmux' | 'alu' | 'dm' | 'resmux' | 'add4' | 'addt'

export interface ExtWireDef {
  id: ExtWireId
  pts: [number, number][]
  control?: boolean
  /** Added in the extended datapath (highlighted by "Show what's new"). */
  isNew?: boolean
  name: string
  desc: string
  value: (s: ExtSignals) => string
}

const b = (n: number, w: number) => n.toString(2).padStart(w, '0')
const full = (v: number) => `${hex32(v)}  (${v | 0})`

export const EXT_WIRES: ExtWireDef[] = [
  { id: 'pcnext', pts: [[90, 330], [140, 330]], name: 'PCNext', desc: 'The address the PC will load on the next clock edge.', value: s => full(s.pcNext) },
  { id: 'pc_im', pts: [[166, 330], [225, 330]], name: 'PC', desc: 'Address of the instruction being executed.', value: s => full(s.pc) },
  { id: 'pc_add4', pts: [[166, 330], [193, 330], [193, 550], [245, 550]], name: 'PC', desc: 'PC feeding the +4 adder.', value: s => full(s.pc) },
  { id: 'pc_tgt', pts: [[166, 330], [193, 330], [193, 475], [740, 475]], name: 'PC', desc: 'PC feeding the target adder (branches, jal and auipc).', value: s => full(s.pc) },
  { id: 'four', pts: [[225, 600], [245, 600]], name: '4', desc: 'Constant 4 — every instruction is 4 bytes long.', value: () => '4' },
  { id: 'instr', pts: [[315, 330], [372, 330]], name: 'Instr', desc: 'The 32-bit machine code read from instruction memory.', value: s => hex32(s.instr) },
  { id: 'i_op', pts: [[372, 330], [372, 95], [420, 95]], name: 'Instr[6:0] — op', desc: 'Opcode: tells the control unit what kind of instruction this is.', value: s => `${b(s.op, 7)}  (${s.op})` },
  { id: 'i_f3', pts: [[372, 330], [372, 120], [420, 120]], name: 'Instr[14:12] — funct3', desc: 'Selects the exact operation, or the branch condition.', value: s => b(s.funct3, 3) },
  { id: 'i_f7', pts: [[372, 330], [372, 145], [420, 145]], name: 'Instr[30] — funct7 bit 5', desc: 'Tells sub apart from add, and sra/srai apart from srl/srli.', value: s => String(s.funct7b5) },
  { id: 'i_a1', pts: [[372, 330], [430, 330]], name: 'Instr[19:15] → A1', desc: 'Register number to read on port 1 (rs1).', value: s => `${b(s.a1, 5)}  (x${s.a1})` },
  { id: 'i_a2', pts: [[372, 330], [372, 375], [430, 375]], name: 'Instr[24:20] → A2', desc: 'Register number to read on port 2 (rs2).', value: s => `${b(s.a2, 5)}  (x${s.a2})` },
  { id: 'i_a3', pts: [[372, 330], [372, 398], [430, 398]], name: 'Instr[11:7] → A3', desc: 'Register number to write (rd).', value: s => `${b(s.a3, 5)}  (x${s.a3})` },
  { id: 'i_ext', pts: [[372, 330], [372, 525], [430, 525]], name: 'Instr[31:7]', desc: 'Every bit that could be part of an immediate goes to the Extend unit.', value: s => b(s.instr >>> 7, 25) },
  { id: 'rd1', pts: [[570, 330], [740, 330]], name: 'RD1 / SrcA', desc: 'Value of register rs1 — the first operand of the ALU.', value: s => full(s.rd1) },
  { id: 'rd2_b', pts: [[570, 375], [665, 375]], name: 'RD2', desc: 'Value of register rs2, offered to the SrcB mux.', value: s => full(s.rd2) },
  { id: 'rd2_wd', pts: [[570, 375], [610, 375], [610, 440], [880, 440], [880, 415], [915, 415]], name: 'WriteData', desc: 'Value of register rs2, offered to data memory as the value to store.', value: s => full(s.rd2) },
  { id: 'immext_b', pts: [[570, 525], [640, 525], [640, 405], [665, 405]], name: 'ImmExt', desc: 'The 32-bit immediate, offered to the SrcB mux.', value: s => full(s.immExt) },
  { id: 'immext_t', pts: [[570, 525], [740, 525]], name: 'ImmExt', desc: 'The 32-bit immediate, feeding the target adder.', value: s => full(s.immExt) },
  { id: 'immext_r', isNew: true, pts: [[570, 525], [700, 525], [700, 560], [1100, 560], [1100, 435], [1110, 435]], name: 'ImmExt → Result', desc: 'NEW: the immediate offered straight to the Result mux (input 100). lui uses it to write the upper immediate into rd.', value: s => full(s.immExt) },
  { id: 'srcb', pts: [[685, 390], [740, 390]], name: 'SrcB', desc: 'The second operand of the ALU, chosen by ALUSrc.', value: s => full(s.srcB) },
  { id: 'alu_a', pts: [[800, 360], [915, 360]], name: 'ALUResult', desc: 'ALU output used as the data memory address.', value: s => full(s.aluResult) },
  { id: 'alu_r', pts: [[800, 360], [895, 360], [895, 255], [1070, 255], [1070, 335], [1110, 335]], name: 'ALUResult', desc: 'ALU output offered to the Result mux (input 000).', value: s => full(s.aluResult) },
  { id: 'alu_pc', isNew: true, pts: [[800, 360], [895, 360], [895, 690], [38, 690], [38, 355], [70, 355]], name: 'ALUResult → PC mux', desc: 'NEW: rs1 + imm sent back to the PC mux (input 10) so jalr can jump to an address held in a register. Bit 0 is cleared on the way.', value: s => full(s.pcJump) },
  { id: 'flags', isNew: true, pts: [[800, 340], [825, 340], [825, 225], [395, 225], [395, 175], [420, 175]], name: 'Flags — N Z C V', desc: 'NEW: Negative, Zero, Carry and oVerflow from the ALU. The branch logic combines them to decide every branch condition.', value: s => `N=${s.flags.n} Z=${s.flags.z} C=${s.flags.c} V=${s.flags.v}` },
  { id: 'readdata', pts: [[1005, 360], [1110, 360]], name: 'ReadData', desc: 'The word read from data memory (Result mux input 001).', value: s => full(s.readData) },
  { id: 'pc4_mux', pts: [[300, 575], [330, 575], [330, 650], [50, 650], [50, 305], [70, 305]], name: 'PCPlus4', desc: 'Address of the next instruction in order (PC mux input 00).', value: s => full(s.pcPlus4) },
  { id: 'pc4_res', pts: [[300, 575], [1085, 575], [1085, 385], [1110, 385]], name: 'PCPlus4', desc: 'PC + 4 offered to the Result mux (input 010) — jal and jalr save it as the return address.', value: s => full(s.pcPlus4) },
  { id: 'pctarget', pts: [[800, 500], [830, 500], [830, 670], [25, 670], [25, 330], [70, 330]], name: 'PCTarget', desc: 'PC + ImmExt: where a taken branch or jal goes (PC mux input 01).', value: s => full(s.pcTarget) },
  { id: 'pct_r', isNew: true, pts: [[800, 500], [1092, 500], [1092, 410], [1110, 410]], name: 'PCTarget → Result', desc: 'NEW: PC + ImmExt offered to the Result mux (input 011). auipc uses it to write PC + (imm << 12) into rd.', value: s => full(s.pcTarget) },
  { id: 'result', pts: [[1130, 385], [1160, 385], [1160, 610], [405, 610], [405, 418], [430, 418]], name: 'Result', desc: 'The value offered to the register file for writing (WD3).', value: s => full(s.result) },
  { id: 'c_pcsrc', control: true, isNew: true, pts: [[490, 35], [505, 35], [505, 8], [80, 8], [80, 295]], name: 'PCSrc (2 bits)', desc: '00: PC + 4.  01: PCTarget (taken branch, jal).  10: ALUResult (jalr). Now 2 bits wide.', value: s => s.PCSrc },
  { id: 'c_resultsrc', control: true, isNew: true, pts: [[490, 58], [1120, 58], [1120, 325]], name: 'ResultSrc (3 bits)', desc: 'Picks Result: 000 ALUResult, 001 ReadData, 010 PC + 4, 011 PCTarget, 100 ImmExt. Now 3 bits wide.', value: s => s.ResultSrc },
  { id: 'c_memwrite', control: true, pts: [[490, 81], [975, 81], [975, 285]], name: 'MemWrite', desc: '1: data memory stores WriteData at the clock edge.', value: s => s.MemWrite },
  { id: 'c_alucontrol', control: true, isNew: true, pts: [[490, 104], [770, 104], [770, 315]], name: 'ALUControl (4 bits)', desc: 'Tells the ALU which of its 10 operations to perform. Now 4 bits wide.', value: s => s.ALUControl },
  { id: 'c_alusrc', control: true, pts: [[490, 127], [675, 127], [675, 365]], name: 'ALUSrc', desc: '0: SrcB = register RD2.  1: SrcB = the immediate.', value: s => s.ALUSrc },
  { id: 'c_immsrc', control: true, isNew: true, pts: [[490, 150], [595, 150], [595, 450], [500, 450], [500, 506]], name: 'ImmSrc (3 bits)', desc: 'Immediate layout: 000 I, 001 S, 010 B, 011 J, 100 U. Now 3 bits wide.', value: s => s.ImmSrc },
  { id: 'c_regwrite', control: true, pts: [[490, 173], [520, 173], [520, 285]], name: 'RegWrite', desc: '1: the register file writes Result into rd at the clock edge.', value: s => s.RegWrite },
]

export const EXT_JUNCTIONS: { x: number; y: number; wires: ExtWireId[] }[] = [
  { x: 193, y: 330, wires: ['pc_add4', 'pc_tgt'] },
  { x: 193, y: 475, wires: ['pc_add4', 'pc_tgt'] },
  { x: 372, y: 330, wires: ['instr'] },
  { x: 372, y: 120, wires: ['i_op', 'i_f3'] },
  { x: 372, y: 145, wires: ['i_op', 'i_f3', 'i_f7'] },
  { x: 372, y: 375, wires: ['i_a2', 'i_a3', 'i_ext'] },
  { x: 372, y: 398, wires: ['i_a3', 'i_ext'] },
  { x: 610, y: 375, wires: ['rd2_b', 'rd2_wd'] },
  { x: 640, y: 525, wires: ['immext_b', 'immext_t', 'immext_r'] },
  { x: 700, y: 525, wires: ['immext_t', 'immext_r'] },
  { x: 895, y: 360, wires: ['alu_a', 'alu_r', 'alu_pc'] },
  { x: 330, y: 575, wires: ['pc4_mux', 'pc4_res'] },
  { x: 830, y: 500, wires: ['pctarget', 'pct_r'] },
]

const COMMON: ExtWireId[] = ['pcnext', 'pc_im', 'pc_add4', 'four', 'instr', 'i_op', 'i_f3', 'i_f7', 'pc4_mux', 'c_pcsrc', 'c_memwrite', 'c_regwrite']

/** Wires whose value actually matters for each kind of instruction. */
export const EXT_USED: Record<Kind, Set<string>> = {
  rtype: new Set<ExtWireId>([...COMMON, 'i_a1', 'i_a2', 'i_a3', 'rd1', 'rd2_b', 'srcb', 'alu_r', 'result', 'c_alusrc', 'c_alucontrol', 'c_resultsrc']),
  ialu: new Set<ExtWireId>([...COMMON, 'i_a1', 'i_a3', 'i_ext', 'rd1', 'immext_b', 'srcb', 'alu_r', 'result', 'c_immsrc', 'c_alusrc', 'c_alucontrol', 'c_resultsrc']),
  load: new Set<ExtWireId>([...COMMON, 'i_a1', 'i_a3', 'i_ext', 'rd1', 'immext_b', 'srcb', 'alu_a', 'readdata', 'result', 'c_immsrc', 'c_alusrc', 'c_alucontrol', 'c_resultsrc']),
  store: new Set<ExtWireId>([...COMMON, 'i_a1', 'i_a2', 'i_ext', 'rd1', 'rd2_wd', 'immext_b', 'srcb', 'alu_a', 'c_immsrc', 'c_alusrc', 'c_alucontrol']),
  branch: new Set<ExtWireId>([...COMMON, 'i_a1', 'i_a2', 'i_ext', 'rd1', 'rd2_b', 'srcb', 'flags', 'immext_t', 'pc_tgt', 'pctarget', 'c_immsrc', 'c_alusrc', 'c_alucontrol']),
  jal: new Set<ExtWireId>([...COMMON, 'i_a3', 'i_ext', 'immext_t', 'pc_tgt', 'pctarget', 'pc4_res', 'result', 'c_immsrc', 'c_resultsrc']),
  jalr: new Set<ExtWireId>([...COMMON, 'i_a1', 'i_a3', 'i_ext', 'rd1', 'immext_b', 'srcb', 'alu_pc', 'pc4_res', 'result', 'c_immsrc', 'c_alusrc', 'c_alucontrol', 'c_resultsrc']),
  lui: new Set<ExtWireId>([...COMMON, 'i_a3', 'i_ext', 'immext_r', 'result', 'c_immsrc', 'c_resultsrc']),
  auipc: new Set<ExtWireId>([...COMMON, 'i_a3', 'i_ext', 'immext_t', 'pc_tgt', 'pct_r', 'result', 'c_immsrc', 'c_resultsrc']),
}

export interface ExtBadgeDef {
  id: string
  wires: ExtWireId[]
  x: number
  y: number
  text: (s: ExtSignals) => string
}

export const EXT_BADGES: ExtBadgeDef[] = [
  { id: 'pcnext', wires: ['pcnext'], x: 111, y: 384, text: s => hex(s.pcNext) },
  { id: 'pc', wires: ['pc_im'], x: 196, y: 314, text: s => hex(s.pc) },
  { id: 'rd1', wires: ['rd1'], x: 635, y: 316, text: s => compact(s.rd1) },
  { id: 'rd2', wires: ['rd2_b', 'rd2_wd'], x: 637, y: 361, text: s => compact(s.rd2) },
  { id: 'immext', wires: ['immext_b', 'immext_t', 'immext_r'], x: 605, y: 542, text: s => compact(s.immExt) },
  { id: 'srcb', wires: ['srcb'], x: 712, y: 407, text: s => compact(s.srcB) },
  { id: 'alu', wires: ['alu_a', 'alu_r', 'alu_pc'], x: 840, y: 393, text: s => compact(s.aluResult) },
  { id: 'readdata', wires: ['readdata'], x: 1046, y: 377, text: s => compact(s.readData) },
  { id: 'pc4', wires: ['pc4_mux', 'pc4_res'], x: 368, y: 592, text: s => hex(s.pcPlus4) },
  { id: 'pctarget', wires: ['pctarget', 'pct_r'], x: 868, y: 514, text: s => hex(s.pcTarget) },
  { id: 'jump', wires: ['alu_pc'], x: 470, y: 690, text: s => hex(s.pcJump) },
  { id: 'flags', wires: ['flags'], x: 610, y: 225, text: s => 'NZCV ' + flagStr(s.flags) },
  { id: 'result', wires: ['result'], x: 1105, y: 626, text: s => compact(s.result) },
]
