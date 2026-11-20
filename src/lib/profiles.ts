// The two single-cycle processors share one page; a profile holds what differs.

import type { Isa } from './riscv.ts'
import { BASE_ISA, EXT_ISA, MC_ISA } from './riscv.ts'
import type { Example } from './examples.ts'
import { EXAMPLES, EXT_EXAMPLES, MC_EXAMPLES, PIPE_EXAMPLES } from './examples.ts'
import type { Machine } from './machine.ts'
import { evaluate } from './cpu.ts'
import { evaluateExt } from './cpuExt.ts'
import { USED, WIRES } from './datapath.ts'
import { EXT_USED, EXT_WIRES } from './datapathExt.ts'
import { Datapath } from '../components/Datapath.tsx'
import { ExtDatapath } from '../components/ExtDatapath.tsx'
import { buildSteps } from '../components/steps.tsx'
import { buildStepsExt } from '../components/stepsExt.tsx'

/** What the Write page and the help drawer need: the instruction set and how to talk about it. */
export interface IsaProfile {
  id: 'base' | 'extended' | 'multicycle' | 'pipelined'
  title: string
  storeKey: string
  isa: Isa
  examples: Example[]
  notSupported: { what: string; why: string }[]
  /** Hardware that differs from the base single-cycle processor, listed in the help drawer. */
  whatsNew?: { title: string; detail: string }[]
  /** One line shown above the editor instead of the extended processor's banner. */
  banner?: string
  /** Heading of the "what's new" help section. */
  newTitle?: string
  /** Title of the memory column in "Starting values". */
  memTitle?: string
  /** Extra sentence about where things live in memory. */
  memNote?: string
}

export interface Profile extends IsaProfile {
  id: 'base' | 'extended'
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  machine: Machine<any>
}

export const BASE_PROFILE: Profile = {
  id: 'base',
  title: 'Single-Cycle Processor',
  storeKey: 'riscv-visualizer-v1',
  isa: BASE_ISA,
  examples: EXAMPLES,
  notSupported: [
    { what: 'jalr', why: 'It needs PC = rs1 + imm, but ALUResult has no wire back to the PC mux. The PC can only become PC + 4 or PC + imm.' },
    { what: 'lui, auipc (U-type)', why: 'The Extend unit has no U-type mode — ImmSrc is 2 bits and all four values are used by I, S, B and J.' },
    { what: 'bne, blt, bge, bltu, bgeu', why: 'The control unit only sees the Zero flag, and PCSrc = (Branch AND Zero) OR Jump. That can only decide "equal".' },
    { what: 'xor, sll, srl, sra, sltu (and their -i forms)', why: 'The ALU has a 3-bit ALUControl with only five operations: add, subtract, and, or, slt.' },
    { what: 'lb, lh, lbu, lhu, sb, sh', why: 'Data memory reads and writes whole 32-bit words only.' },
  ],
  machine: { evaluate, buildSteps, Diagram: Datapath, wireIds: WIRES.map(w => w.id), used: USED },
}

export const EXT_PROFILE: Profile = {
  id: 'extended',
  title: 'Single-Cycle Processor — Extended',
  storeKey: 'riscv-visualizer-ext-v1',
  isa: EXT_ISA,
  examples: EXT_EXAMPLES,
  notSupported: [
    { what: 'lb, lh, lbu, lhu, sb, sh', why: 'Byte and half-word access needs a data memory with byte enables and a unit that extends the loaded value. This memory works in whole 32-bit words.' },
    { what: 'mul, div, rem', why: 'These belong to the M extension; there is no multiplier or divider.' },
    { what: 'ecall, ebreak, fence, csr*', why: 'System instructions need control and status registers and trap handling.' },
    { what: 'call, la, li with a big constant', why: 'These pseudo-instructions expand to two instructions. Write the two instructions yourself (the checker shows you which).' },
  ],
  whatsNew: [
    { title: 'ALU: 10 operations and 4 flags', detail: 'ALUControl grows to 4 bits (adds xor, sltu, sll, srl, sra). Instead of only Zero, the ALU outputs N, Z, C and V.' },
    { title: 'Branch logic in the control unit', detail: 'funct3 picks a condition on the flags, so beq, bne, blt, bge, bltu and bgeu all work.' },
    { title: 'PC mux: 3 inputs', detail: 'ALUResult (rs1 + imm) can now become the next PC. That is jalr — returning from functions.' },
    { title: 'Result mux: 5 inputs', detail: 'ImmExt (for lui) and PCTarget (for auipc) can now be written to a register.' },
    { title: 'Extend: U-type', detail: 'ImmSrc grows to 3 bits. The new mode puts Instr[31:12] in the upper bits and zeros below.' },
  ],
  machine: { evaluate: evaluateExt, buildSteps: buildStepsExt, Diagram: ExtDatapath, wireIds: EXT_WIRES.map(w => w.id), used: EXT_USED, hasNew: true },
}

/** The book's multicycle processor (section 7.4): same instructions, different hardware. */
export const MC_PROFILE: IsaProfile = {
  id: 'multicycle',
  title: 'Multicycle Processor',
  storeKey: 'comparch-multicycle-v1',
  isa: MC_ISA,
  examples: MC_EXAMPLES,
  banner: 'The book\'s multicycle processor (section 7.4) runs the same 13 instructions as the base single-cycle processor — each one over 3, 4 or 5 shorter clock cycles.',
  newTitle: 'How it differs from single-cycle',
  memTitle: 'Memory (32-bit words)',
  memNote: 'Instructions and data share this one memory, so keep data away from 0x1000 unless you mean to overwrite the program.',
  notSupported: [
    { what: 'jalr', why: 'The Main FSM in the book (Figure 7.45) has no state for opcode 1100111, so after Decode the controller has nowhere to go. The book only builds states for lw, sw, R-type, I-type ALU, beq and jal.' },
    { what: 'lui, auipc (U-type)', why: 'The Instruction Decoder\'s ImmSrc is 2 bits and all four values are used by I, S, B and J, so the Extend unit has no U-type layout — and the FSM has no state for them.' },
    { what: 'bne, blt, bge, bltu, bgeu', why: 'The controller only sees the Zero flag: PCWrite = PCUpdate OR (Branch AND Zero). That can only decide "equal".' },
    { what: 'xor, sll, srl, sra, sltu (and their -i forms)', why: 'The ALU is the single-cycle one: a 3-bit ALUControl with five operations — add, subtract, and, or, slt.' },
    { what: 'lb, lh, lbu, lhu, sb, sh', why: 'The memory reads and writes whole 32-bit words only.' },
    { what: 'mul, div, ecall, csr*', why: 'No multiplier, divider or system hardware.' },
  ],
  whatsNew: [
    { title: 'One memory for instructions and data', detail: 'The instruction is read in Fetch and data in a later cycle, so a single Instr / Data Memory is enough. The Adr mux picks the PC or Result as the address.' },
    { title: 'One ALU, no extra adders', detail: 'The ALU also computes PC + 4 (in Fetch), the branch target (in Decode) and the return address (in JAL). Two muxes, SrcA and SrcB, feed it.' },
    { title: 'Non-architectural registers', detail: 'IR, OldPC, A, WriteData, ALUOut and Data hold results from one cycle to the next. IR and OldPC load only when IRWrite = 1; the others load on every clock edge.' },
    { title: 'An FSM instead of a decoder', detail: 'The Main FSM (a Moore machine) gives different control signals on each cycle. The ALU Decoder is unchanged; a small Instruction Decoder makes ImmSrc from the opcode.' },
    { title: 'Write enables', detail: 'PCWrite = PCUpdate OR (Branch AND Zero) decides when the PC changes. IRWrite, RegWrite and MemWrite are asserted only in the states that need them.' },
  ],
}

export const PIPE_PROFILE: IsaProfile = {
  id: 'pipelined',
  title: 'Pipelined Processor',
  storeKey: 'comparch-pipelined-v1',
  isa: BASE_ISA,
  examples: PIPE_EXAMPLES,
  banner: 'The book\'s pipelined processor (section 7.5, Figure 7.61) runs the same 13 instructions as the base single-cycle processor — up to five at once, one per stage, with a Hazard Unit for forwarding, stalls and flushes.',
  newTitle: 'How it differs from single-cycle',
  notSupported: BASE_PROFILE.notSupported,
  whatsNew: [
    { title: 'Five stages, four pipeline registers', detail: 'Fetch, Decode, Execute, Memory and Writeback each take one cycle. Registers between them (IF/ID, ID/EX, EX/MEM, MEM/WB) hold each instruction\'s values; signals get the suffix F, D, E, M or W.' },
    { title: 'Control travels with the instruction', detail: 'The control unit is the single-cycle one, in Decode. Its signals are pipelined along and drop off where they are used (RegWrite and ResultSrc go all the way to Writeback).' },
    { title: 'Register file: write first, read second', detail: 'It is written on the falling clock edge (first half of the cycle) and read in the second half, so a result written in Writeback can be read in Decode in the same cycle. Rd travels with the instruction so the right register is written.' },
    { title: 'Hazard Unit', detail: 'Forwarding muxes in front of the ALU take a result from the Memory or Writeback stage. A load followed by an instruction that uses it stalls one cycle. A taken branch or a jal, decided in Execute, flushes the two instructions behind it.' },
  ],
}
