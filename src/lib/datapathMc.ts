// Geometry of the multicycle datapath drawing (Figure 7.27), and which wires each FSM state uses.
// Coordinates are SVG units in a 1020 × 670 view box.

import type { McCycle, McStateName, McWrite } from './multicycle.ts'
import { hex32 } from './riscv.ts'

export type McWireId =
  | 'pc_adr' | 'pc_srca' | 'pc_old' | 'adr' | 'rd_ir' | 'rd_data' | 'instr'
  | 'i_op' | 'i_f3' | 'i_f7' | 'i_a1' | 'i_a2' | 'i_a3' | 'i_ext'
  | 'rd1' | 'rd2' | 'old_srca' | 'a_srca' | 'wd_srcb' | 'wd_mem' | 'immext' | 'four'
  | 'srca' | 'srcb' | 'alu_out' | 'alu_res' | 'zero' | 'aluout_res' | 'data_res'
  | 'result' | 'res_wd3' | 'res_adr' | 'res_pc'
  | 'c_pcwrite' | 'c_adrsrc' | 'c_memwrite' | 'c_irwrite' | 'c_irwrite2' | 'c_regwrite' | 'c_immsrc'
  | 'c_alusrca' | 'c_alusrcb' | 'c_alucontrol' | 'c_resultsrc'

export type McCompId = 'pc' | 'adrmux' | 'mem' | 'ir' | 'datareg' | 'rf' | 'ext' | 'oldpc' | 'areg' | 'wdreg' | 'srcamux' | 'srcbmux' | 'alu' | 'aluout' | 'resmux' | 'ctrl'

export interface McWireDef {
  id: McWireId
  pts: [number, number][]
  control?: boolean
  name: string
  desc: string
  value: (c: McCycle) => string
}

const b = (n: number, w: number) => n.toString(2).padStart(w, '0')
const full = (v: number) => `${hex32(v)}  (${v | 0})`

export const MC_WIRES: McWireDef[] = [
  { id: 'pc_adr', pts: [[96, 370], [108, 370], [108, 350], [125, 350]], name: 'PC → Adr mux (0)', desc: 'The PC offered as the memory address — used in Fetch to read the instruction.', value: c => full(c.before.pc) },
  { id: 'pc_srca', pts: [[96, 370], [108, 370], [108, 250], [700, 250]], name: 'PC → SrcA mux (00)', desc: 'The PC offered to the ALU — used in Fetch to compute PC + 4.', value: c => full(c.before.pc) },
  { id: 'pc_old', pts: [[96, 370], [108, 370], [108, 250], [580, 250], [580, 295], [592, 295]], name: 'PC → OldPC', desc: 'OldPC copies the PC when IRWrite = 1 (in Fetch), so the instruction\'s own address is kept after PC moves on to PC + 4.', value: c => full(c.before.pc) },
  { id: 'adr', pts: [[145, 375], [175, 375]], name: 'Adr', desc: 'The memory address: PC (AdrSrc = 0) or Result (AdrSrc = 1).', value: c => full(c.adr) },
  { id: 'rd_ir', pts: [[285, 375], [300, 375], [300, 340], [318, 340]], name: 'ReadData → IR', desc: 'The word read from memory. The instruction register loads it when IRWrite = 1.', value: c => full(c.readData) },
  { id: 'rd_data', pts: [[285, 375], [300, 375], [300, 440], [318, 440]], name: 'ReadData → Data', desc: 'The word read from memory. The Data register loads it on every clock edge.', value: c => full(c.readData) },
  { id: 'instr', pts: [[374, 340], [392, 340]], name: 'Instr', desc: 'The instruction held in IR. Its bit fields are wired to the control unit, the register file and the Extend unit.', value: c => hex32(c.instr) },
  { id: 'i_op', pts: [[392, 340], [392, 125], [400, 125]], name: 'Instr[6:0] — op', desc: 'Opcode: the Main FSM uses it to choose the next state after Decode; the Instruction Decoder uses it to pick ImmSrc.', value: c => `${b(c.op, 7)}  (${c.op})` },
  { id: 'i_f3', pts: [[392, 340], [392, 145], [400, 145]], name: 'Instr[14:12] — funct3', desc: 'Used by the ALU Decoder when ALUOp = 10.', value: c => b(c.funct3, 3) },
  { id: 'i_f7', pts: [[392, 340], [392, 165], [400, 165]], name: 'Instr[30] — funct7 bit 5', desc: 'Tells sub apart from add (with op bit 5).', value: c => String(c.funct7b5) },
  { id: 'i_a1', pts: [[392, 340], [420, 340]], name: 'Instr[19:15] → A1', desc: 'rs1: the register read on port 1.', value: c => `${b(c.rs1, 5)}  (x${c.rs1})` },
  { id: 'i_a2', pts: [[392, 340], [392, 390], [420, 390]], name: 'Instr[24:20] → A2', desc: 'rs2: the register read on port 2.', value: c => `${b(c.rs2, 5)}  (x${c.rs2})` },
  { id: 'i_a3', pts: [[392, 340], [392, 412], [420, 412]], name: 'Instr[11:7] → A3', desc: 'rd: the register written when RegWrite = 1.', value: c => `${b(c.rd, 5)}  (x${c.rd})` },
  { id: 'i_ext', pts: [[392, 340], [392, 505], [420, 505]], name: 'Instr[31:7]', desc: 'Every bit that could be part of an immediate goes to the Extend unit.', value: c => b(c.instr >>> 7, 25) },
  { id: 'rd1', pts: [[560, 340], [592, 340]], name: 'RD1', desc: 'Value of register rs1. Register A captures it on every clock edge.', value: c => full(c.rd1) },
  { id: 'rd2', pts: [[560, 390], [592, 390]], name: 'RD2', desc: 'Value of register rs2. Register WriteData captures it on every clock edge.', value: c => full(c.rd2) },
  { id: 'old_srca', pts: [[648, 295], [700, 295]], name: 'OldPC → SrcA mux (01)', desc: 'The address of the current instruction — used for the branch/jump target and for jal\'s return address.', value: c => full(c.before.oldPC) },
  { id: 'a_srca', pts: [[648, 340], [700, 340]], name: 'A → SrcA mux (10)', desc: 'rs1, as captured in register A.', value: c => full(c.before.a) },
  { id: 'wd_srcb', pts: [[648, 390], [700, 390]], name: 'WriteData → SrcB mux (00)', desc: 'rs2, as captured in register WriteData — the ALU\'s second operand for R-type and beq.', value: c => full(c.before.writeData) },
  { id: 'wd_mem', pts: [[648, 390], [658, 390], [658, 610], [160, 610], [160, 440], [175, 440]], name: 'WriteData → memory WD', desc: 'The value sw stores. It is written to memory when MemWrite = 1.', value: c => full(c.before.writeData) },
  { id: 'immext', pts: [[560, 505], [672, 505], [672, 420], [700, 420]], name: 'ImmExt → SrcB mux (01)', desc: 'The sign-extended immediate. It has no register: it only depends on Instr, which stays fixed for the whole instruction.', value: c => full(c.immExt) },
  { id: 'four', pts: [[682, 450], [700, 450]], name: '4 → SrcB mux (10)', desc: 'The constant 4, for PC + 4.', value: () => '4' },
  { id: 'srca', pts: [[720, 295], [760, 295]], name: 'SrcA', desc: 'The ALU\'s first operand: PC (00), OldPC (01) or A (10).', value: c => full(c.srcA) },
  { id: 'srcb', pts: [[720, 420], [760, 420]], name: 'SrcB', desc: 'The ALU\'s second operand: WriteData (00), ImmExt (01) or 4 (10).', value: c => full(c.srcB) },
  { id: 'alu_out', pts: [[820, 370], [860, 370]], name: 'ALUResult → ALUOut', desc: 'ALUOut captures the ALU result on every clock edge, so the next state can use it.', value: c => full(c.aluResult) },
  { id: 'alu_res', pts: [[820, 370], [840, 370], [840, 480], [940, 480], [940, 430], [960, 430]], name: 'ALUResult → Result mux (10)', desc: 'The ALU result straight to Result, without waiting for ALUOut — Fetch uses this to load PC + 4 in the same cycle.', value: c => full(c.aluResult) },
  { id: 'zero', pts: [[820, 310], [836, 310], [836, 175]], name: 'Zero', desc: '1 when ALUResult is 0. In BEQ, PCWrite = Branch AND Zero.', value: c => String(c.zero) },
  { id: 'aluout_res', pts: [[916, 370], [960, 370]], name: 'ALUOut → Result mux (00)', desc: 'The value the ALU computed in the previous cycle.', value: c => full(c.before.aluOut) },
  { id: 'data_res', pts: [[374, 440], [384, 440], [384, 570], [950, 570], [950, 400], [960, 400]], name: 'Data → Result mux (01)', desc: 'The word lw read from memory in the previous cycle.', value: c => full(c.before.data) },
  { id: 'result', pts: [[980, 400], [1005, 400], [1005, 650], [405, 650]], name: 'Result', desc: 'Chosen by ResultSrc. It goes to the PC, to the Adr mux and to the register file\'s WD3.', value: c => full(c.result) },
  { id: 'res_wd3', pts: [[405, 650], [405, 437], [420, 437]], name: 'Result → WD3', desc: 'The value written to rd when RegWrite = 1.', value: c => full(c.result) },
  { id: 'res_adr', pts: [[405, 650], [114, 650], [114, 400], [125, 400]], name: 'Result → Adr mux (1)', desc: 'Lets ALUOut (through Result) become the memory address for lw and sw.', value: c => full(c.result) },
  { id: 'res_pc', pts: [[405, 650], [30, 650], [30, 370], [52, 370]], name: 'PCNext = Result', desc: 'The value the PC loads when PCWrite = 1.', value: c => full(c.result) },

  { id: 'c_pcwrite', control: true, pts: [[400, 40], [74, 40], [74, 335]], name: 'PCWrite', desc: 'PCWrite = PCUpdate OR (Branch AND Zero). 1: the PC loads Result at the clock edge.', value: c => String(c.PCWrite) },
  { id: 'c_adrsrc', control: true, pts: [[400, 60], [135, 60], [135, 340]], name: 'AdrSrc', desc: 'Memory address: 0 = PC, 1 = Result.', value: c => c.ctrl.AdrSrc },
  { id: 'c_memwrite', control: true, pts: [[400, 80], [230, 80], [230, 305]], name: 'MemWrite', desc: '1: memory stores WriteData at Adr on the clock edge.', value: c => c.ctrl.MemWrite },
  { id: 'c_irwrite', control: true, pts: [[400, 100], [346, 100], [346, 305]], name: 'IRWrite', desc: '1: IR loads the word read from memory (and OldPC loads the PC) on the clock edge.', value: c => c.ctrl.IRWrite },
  { id: 'c_irwrite2', control: true, pts: [[620, 175], [620, 275]], name: 'IRWrite', desc: 'The same IRWrite signal enables OldPC.', value: c => c.ctrl.IRWrite },
  { id: 'c_regwrite', control: true, pts: [[490, 175], [490, 305]], name: 'RegWrite', desc: '1: the register file writes Result into rd on the clock edge.', value: c => c.ctrl.RegWrite },
  { id: 'c_immsrc', control: true, pts: [[572, 175], [572, 470], [490, 470], [490, 486]], name: 'ImmSrc', desc: 'From the Instruction Decoder (opcode only): 00 I, 01 S, 10 B, 11 J.', value: c => c.ImmSrc },
  { id: 'c_alusrca', control: true, pts: [[710, 175], [710, 237]], name: 'ALUSrcA', desc: 'SrcA: 00 = PC, 01 = OldPC, 10 = A.', value: c => c.ctrl.ALUSrcA },
  { id: 'c_alusrcb', control: true, pts: [[734, 175], [734, 364], [710, 364], [710, 377]], name: 'ALUSrcB', desc: 'SrcB: 00 = WriteData, 01 = ImmExt, 10 = 4.', value: c => c.ctrl.ALUSrcB },
  { id: 'c_alucontrol', control: true, pts: [[790, 175], [790, 280]], name: 'ALUControl', desc: 'From the ALU Decoder: 000 add, 001 subtract, 010 and, 011 or, 101 slt.', value: c => c.ALUControl },
  { id: 'c_resultsrc', control: true, pts: [[850, 60], [970, 60], [970, 357]], name: 'ResultSrc', desc: 'Result: 00 = ALUOut, 01 = Data, 10 = ALUResult.', value: c => c.ctrl.ResultSrc },
]

export const MC_WIRE_IDS = MC_WIRES.map(w => w.id)

export const MC_JUNCTIONS: { x: number; y: number; wires: McWireId[] }[] = [
  { x: 108, y: 370, wires: ['pc_adr', 'pc_srca', 'pc_old'] },
  { x: 108, y: 350, wires: ['pc_adr', 'pc_srca', 'pc_old'] },
  { x: 580, y: 250, wires: ['pc_srca', 'pc_old'] },
  { x: 300, y: 375, wires: ['rd_ir', 'rd_data'] },
  { x: 392, y: 340, wires: ['instr'] },
  { x: 392, y: 165, wires: ['i_op', 'i_f3', 'i_f7'] },
  { x: 392, y: 145, wires: ['i_op', 'i_f3'] },
  { x: 392, y: 390, wires: ['i_a2', 'i_a3', 'i_ext'] },
  { x: 392, y: 412, wires: ['i_a3', 'i_ext'] },
  { x: 658, y: 390, wires: ['wd_srcb', 'wd_mem'] },
  { x: 840, y: 370, wires: ['alu_out', 'alu_res'] },
  { x: 405, y: 650, wires: ['result', 'res_wd3', 'res_adr', 'res_pc'] },
  { x: 114, y: 650, wires: ['res_adr', 'res_pc'] },
]

/** What each state uses — the highlighted flows of Figures 7.32–7.44. */
export const MC_FLOW: Record<McStateName, McWireId[]> = {
  Fetch: ['pc_adr', 'adr', 'rd_ir', 'pc_old', 'pc_srca', 'four', 'srca', 'srcb', 'alu_res', 'result', 'res_pc',
    'c_adrsrc', 'c_irwrite', 'c_irwrite2', 'c_alusrca', 'c_alusrcb', 'c_alucontrol', 'c_resultsrc', 'c_pcwrite'],
  Decode: ['instr', 'i_op', 'i_f3', 'i_f7', 'i_a1', 'i_a2', 'rd1', 'rd2', 'i_ext', 'immext', 'old_srca', 'srca', 'srcb', 'alu_out',
    'c_alusrca', 'c_alusrcb', 'c_alucontrol', 'c_immsrc'],
  MemAdr: ['instr', 'i_op', 'i_ext', 'immext', 'a_srca', 'srca', 'srcb', 'alu_out', 'c_alusrca', 'c_alusrcb', 'c_alucontrol', 'c_immsrc'],
  MemRead: ['aluout_res', 'result', 'res_adr', 'adr', 'rd_data', 'c_resultsrc', 'c_adrsrc'],
  MemWB: ['data_res', 'result', 'res_wd3', 'instr', 'i_a3', 'c_resultsrc', 'c_regwrite'],
  MemWrite: ['aluout_res', 'result', 'res_adr', 'adr', 'wd_mem', 'c_resultsrc', 'c_adrsrc', 'c_memwrite'],
  ExecuteR: ['instr', 'i_op', 'i_f3', 'i_f7', 'a_srca', 'wd_srcb', 'srca', 'srcb', 'alu_out', 'c_alusrca', 'c_alusrcb', 'c_alucontrol'],
  ExecuteI: ['instr', 'i_op', 'i_f3', 'i_f7', 'i_ext', 'immext', 'a_srca', 'srca', 'srcb', 'alu_out', 'c_alusrca', 'c_alusrcb', 'c_alucontrol', 'c_immsrc'],
  ALUWB: ['aluout_res', 'result', 'res_wd3', 'instr', 'i_a3', 'c_resultsrc', 'c_regwrite'],
  BEQ: ['a_srca', 'wd_srcb', 'srca', 'srcb', 'zero', 'aluout_res', 'result', 'res_pc', 'c_alusrca', 'c_alusrcb', 'c_alucontrol', 'c_resultsrc', 'c_pcwrite'],
  JAL: ['aluout_res', 'result', 'res_pc', 'old_srca', 'four', 'srca', 'srcb', 'alu_out', 'c_alusrca', 'c_alusrcb', 'c_alucontrol', 'c_resultsrc', 'c_pcwrite'],
}

/** Components doing useful work in each state. */
export const MC_COMPS: Record<McStateName, McCompId[]> = {
  Fetch: ['pc', 'adrmux', 'mem', 'srcamux', 'srcbmux', 'alu', 'resmux', 'ctrl'],
  Decode: ['ir', 'rf', 'ext', 'oldpc', 'srcamux', 'srcbmux', 'alu', 'ctrl'],
  MemAdr: ['ir', 'ext', 'areg', 'srcamux', 'srcbmux', 'alu', 'ctrl'],
  MemRead: ['aluout', 'resmux', 'adrmux', 'mem', 'ctrl'],
  MemWB: ['datareg', 'resmux', 'rf', 'ctrl'],
  MemWrite: ['aluout', 'resmux', 'adrmux', 'mem', 'wdreg', 'ctrl'],
  ExecuteR: ['ir', 'areg', 'wdreg', 'srcamux', 'srcbmux', 'alu', 'ctrl'],
  ExecuteI: ['ir', 'ext', 'areg', 'srcamux', 'srcbmux', 'alu', 'ctrl'],
  ALUWB: ['aluout', 'resmux', 'rf', 'ctrl'],
  BEQ: ['areg', 'wdreg', 'srcamux', 'srcbmux', 'alu', 'aluout', 'resmux', 'ctrl'],
  JAL: ['aluout', 'resmux', 'oldpc', 'srcamux', 'srcbmux', 'alu', 'ctrl'],
}

/** The storage element each clock-edge write lands in. */
export const WRITE_COMP: Record<McWrite['target'], McCompId> = {
  PC: 'pc', IR: 'ir', OldPC: 'oldpc', A: 'areg', WriteData: 'wdreg', ALUOut: 'aluout', Data: 'datareg', reg: 'rf', mem: 'mem',
}
