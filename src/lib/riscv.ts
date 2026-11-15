// RISC-V assembler. Parses, validates and encodes one program (one instruction per line)
// for a given instruction-set profile (the base or the extended single-cycle processor).

export type Fmt = 'R' | 'I' | 'S' | 'B' | 'U' | 'J'
export type Kind = 'rtype' | 'ialu' | 'load' | 'store' | 'branch' | 'jal' | 'jalr' | 'lui' | 'auipc'

export interface InstrDef {
  name: string
  fmt: Fmt
  kind: Kind
  opcode: number
  funct3?: number
  funct7?: number
  /** I-type shift: the immediate is a 5-bit shift amount and funct7 sits in imm[11:5]. */
  shamt?: boolean
  syntax: string
  meaning: string
  /** What funct3 selects, shown on the encoding page. */
  f3Desc?: string
}

const R = (name: string, funct3: number, funct7: number, meaning: string, f3Desc: string): InstrDef =>
  ({ name, fmt: 'R', kind: 'rtype', opcode: 0b0110011, funct3, funct7, syntax: `${name} rd, rs1, rs2`, meaning, f3Desc })
const IA = (name: string, funct3: number, meaning: string, f3Desc: string): InstrDef =>
  ({ name, fmt: 'I', kind: 'ialu', opcode: 0b0010011, funct3, syntax: `${name} rd, rs1, imm`, meaning, f3Desc })
const SH = (name: string, funct3: number, funct7: number, meaning: string, f3Desc: string): InstrDef =>
  ({ name, fmt: 'I', kind: 'ialu', opcode: 0b0010011, funct3, funct7, shamt: true, syntax: `${name} rd, rs1, shamt`, meaning, f3Desc })
const BR = (name: string, funct3: number, meaning: string, f3Desc: string): InstrDef =>
  ({ name, fmt: 'B', kind: 'branch', opcode: 0b1100011, funct3, syntax: `${name} rs1, rs2, label`, meaning, f3Desc })

const LW: InstrDef = { name: 'lw', fmt: 'I', kind: 'load', opcode: 0b0000011, funct3: 0b010, syntax: 'lw rd, imm(rs1)', meaning: 'rd = memory[rs1 + imm]', f3Desc: 'word (32 bits)' }
const SW: InstrDef = { name: 'sw', fmt: 'S', kind: 'store', opcode: 0b0100011, funct3: 0b010, syntax: 'sw rs2, imm(rs1)', meaning: 'memory[rs1 + imm] = rs2', f3Desc: 'word (32 bits)' }
const JAL: InstrDef = { name: 'jal', fmt: 'J', kind: 'jal', opcode: 0b1101111, syntax: 'jal rd, label', meaning: 'rd = PC + 4; PC = PC + offset' }

/** Instructions the base single-cycle datapath can execute. */
export const INSTRUCTIONS: Record<string, InstrDef> = Object.fromEntries([
  R('add', 0b000, 0b0000000, 'rd = rs1 + rs2', 'add or sub (funct7 decides)'),
  R('sub', 0b000, 0b0100000, 'rd = rs1 − rs2', 'add or sub (funct7 decides)'),
  R('and', 0b111, 0b0000000, 'rd = rs1 & rs2', 'and'),
  R('or', 0b110, 0b0000000, 'rd = rs1 | rs2', 'or'),
  R('slt', 0b010, 0b0000000, 'rd = (rs1 < rs2) ? 1 : 0', 'set less than'),
  IA('addi', 0b000, 'rd = rs1 + imm', 'add'),
  IA('andi', 0b111, 'rd = rs1 & imm', 'and'),
  IA('ori', 0b110, 'rd = rs1 | imm', 'or'),
  IA('slti', 0b010, 'rd = (rs1 < imm) ? 1 : 0', 'set less than'),
  LW, SW,
  BR('beq', 0b000, 'if (rs1 == rs2) PC = PC + offset', 'branch if equal'),
  JAL,
].map(d => [d.name, d]))

/** Instructions the extended single-cycle datapath can execute (RV32I minus byte/half memory and system). */
export const EXT_INSTRUCTIONS: Record<string, InstrDef> = Object.fromEntries(([
  R('add', 0b000, 0b0000000, 'rd = rs1 + rs2', 'add or sub (funct7 decides)'),
  R('sub', 0b000, 0b0100000, 'rd = rs1 − rs2', 'add or sub (funct7 decides)'),
  R('sll', 0b001, 0b0000000, 'rd = rs1 << rs2[4:0]', 'shift left logical'),
  R('slt', 0b010, 0b0000000, 'rd = (rs1 < rs2) ? 1 : 0', 'set less than (signed)'),
  R('sltu', 0b011, 0b0000000, 'rd = (rs1 < rs2) ? 1 : 0, unsigned', 'set less than (unsigned)'),
  R('xor', 0b100, 0b0000000, 'rd = rs1 ^ rs2', 'xor'),
  R('srl', 0b101, 0b0000000, 'rd = rs1 >> rs2[4:0], zero fill', 'shift right (funct7 picks logical or arithmetic)'),
  R('sra', 0b101, 0b0100000, 'rd = rs1 >> rs2[4:0], sign fill', 'shift right (funct7 picks logical or arithmetic)'),
  R('or', 0b110, 0b0000000, 'rd = rs1 | rs2', 'or'),
  R('and', 0b111, 0b0000000, 'rd = rs1 & rs2', 'and'),
  IA('addi', 0b000, 'rd = rs1 + imm', 'add'),
  IA('slti', 0b010, 'rd = (rs1 < imm) ? 1 : 0', 'set less than (signed)'),
  IA('sltiu', 0b011, 'rd = (rs1 < imm) ? 1 : 0, unsigned', 'set less than (unsigned)'),
  IA('xori', 0b100, 'rd = rs1 ^ imm', 'xor'),
  IA('ori', 0b110, 'rd = rs1 | imm', 'or'),
  IA('andi', 0b111, 'rd = rs1 & imm', 'and'),
  SH('slli', 0b001, 0b0000000, 'rd = rs1 << shamt', 'shift left logical'),
  SH('srli', 0b101, 0b0000000, 'rd = rs1 >> shamt, zero fill', 'shift right (funct7 picks logical or arithmetic)'),
  SH('srai', 0b101, 0b0100000, 'rd = rs1 >> shamt, sign fill', 'shift right (funct7 picks logical or arithmetic)'),
  LW, SW,
  BR('beq', 0b000, 'if (rs1 == rs2) PC = PC + offset', 'branch if equal'),
  BR('bne', 0b001, 'if (rs1 != rs2) PC = PC + offset', 'branch if not equal'),
  BR('blt', 0b100, 'if (rs1 < rs2) PC = PC + offset', 'branch if less than (signed)'),
  BR('bge', 0b101, 'if (rs1 >= rs2) PC = PC + offset', 'branch if greater or equal (signed)'),
  BR('bltu', 0b110, 'if (rs1 < rs2) PC = PC + offset, unsigned', 'branch if less than (unsigned)'),
  BR('bgeu', 0b111, 'if (rs1 >= rs2) PC = PC + offset, unsigned', 'branch if greater or equal (unsigned)'),
  JAL,
  { name: 'jalr', fmt: 'I', kind: 'jalr', opcode: 0b1100111, funct3: 0b000, syntax: 'jalr rd, imm(rs1)', meaning: 'rd = PC + 4; PC = rs1 + imm', f3Desc: 'always 000 for jalr' },
  { name: 'lui', fmt: 'U', kind: 'lui', opcode: 0b0110111, syntax: 'lui rd, imm20', meaning: 'rd = imm20 << 12' },
  { name: 'auipc', fmt: 'U', kind: 'auipc', opcode: 0b0010111, syntax: 'auipc rd, imm20', meaning: 'rd = PC + (imm20 << 12)' },
] as InstrDef[]).map(d => [d.name, d]))

const NO_ALU = 'The ALU in this datapath has a 3-bit ALUControl and can only add, subtract, AND, OR and set-less-than.'
const NO_BRANCH = 'The control unit only receives the ALU\'s Zero flag and computes PCSrc = (Branch AND Zero) OR Jump, so beq is the only conditional branch it can decide.'
const NO_BYTES = 'The data memory here reads and writes whole 32-bit words only, so only lw and sw are available.'
const NO_U = 'This is a U-type instruction. The Extend unit only knows the I, S, B and J immediate layouts (ImmSrc is 2 bits and all four values are taken), and there is no path that puts the upper immediate into a register.'
const NO_BYTES_EXT = 'Byte and half-word loads and stores need a data memory with byte enables and a unit that extends the loaded byte or half-word. This datapath reads and writes whole 32-bit words only.'
const NO_M = 'Multiply and divide belong to the M extension; this datapath has no multiplier or divider.'
const NO_SYS = 'System instructions need privileged hardware (control and status registers, traps) that this datapath does not have.'

/** Real RISC-V instructions the base datapath cannot run, with the hardware reason. */
export const UNSUPPORTED: Record<string, string> = {
  jalr: 'jalr needs PC = rs1 + imm. The ALU can compute that, but ALUResult has no wire back to the PC mux — the PC can only receive PC + 4 or PC + imm.',
  lui: NO_U,
  auipc: NO_U,
  bne: NO_BRANCH, blt: NO_BRANCH, bge: NO_BRANCH, bltu: NO_BRANCH, bgeu: NO_BRANCH,
  sll: NO_ALU, srl: NO_ALU, sra: NO_ALU, xor: NO_ALU, sltu: NO_ALU,
  slli: NO_ALU, srli: NO_ALU, srai: NO_ALU, xori: NO_ALU, sltiu: NO_ALU,
  lb: NO_BYTES, lh: NO_BYTES, lbu: NO_BYTES, lhu: NO_BYTES, sb: NO_BYTES, sh: NO_BYTES,
  mul: 'Multiply and divide belong to the M extension; this datapath has no multiplier.',
  div: 'Multiply and divide belong to the M extension; this datapath has no divider.',
  rem: 'Multiply and divide belong to the M extension; this datapath has no divider.',
  ecall: 'System instructions need privileged hardware that this datapath does not have.',
  ebreak: 'System instructions need privileged hardware that this datapath does not have.',
  ret: 'ret is a pseudo-instruction for jalr x0, ra, 0 — and jalr is not supported: ALUResult has no wire back to the PC mux.',
  jr: 'jr is a pseudo-instruction for jalr x0, rs, 0 — and jalr is not supported: ALUResult has no wire back to the PC mux.',
  call: 'call expands to auipc + jalr, and neither is supported by this datapath. Use jal for nearby functions.',
  la: 'la expands to auipc + addi, and auipc is not supported by this datapath.',
  bnez: NO_BRANCH, bgt: NO_BRANCH, ble: NO_BRANCH, bgtu: NO_BRANCH, bleu: NO_BRANCH,
  not: 'not is a pseudo-instruction for xori rd, rs, -1, and the ALU here has no XOR.',
  neg: 'neg is a pseudo-instruction for sub rd, x0, rs — write it that way.',
}

/** Real RISC-V instructions the extended datapath still cannot run. */
export const EXT_UNSUPPORTED: Record<string, string> = {
  lb: NO_BYTES_EXT, lh: NO_BYTES_EXT, lbu: NO_BYTES_EXT, lhu: NO_BYTES_EXT, sb: NO_BYTES_EXT, sh: NO_BYTES_EXT,
  mul: NO_M, mulh: NO_M, mulhu: NO_M, mulhsu: NO_M, div: NO_M, divu: NO_M, rem: NO_M, remu: NO_M,
  ecall: NO_SYS, ebreak: NO_SYS, fence: NO_SYS, csrrw: NO_SYS, csrrs: NO_SYS, csrrc: NO_SYS,
  call: 'call expands to two instructions (auipc + jalr). Write them yourself, or use jal for nearby functions.',
  la: 'la expands to two instructions (auipc + addi). Write them yourself, for example: auipc rd, 0 then addi rd, rd, offset.',
}

export interface Isa {
  instructions: Record<string, InstrDef>
  unsupported: Record<string, string>
  pseudos: Set<string>
}

export const BASE_ISA: Isa = { instructions: INSTRUCTIONS, unsupported: UNSUPPORTED, pseudos: new Set(['nop', 'mv', 'li', 'j', 'beqz']) }
const MC_NO_STATE = 'the Main FSM in the book (Figure 7.45) has no state for it, so after Decode the controller has nowhere to go.'
const MC_NO_ALU = 'The ALU is the same as in the single-cycle processor: ALUControl is 3 bits and the ALU can only add, subtract, AND, OR and set-less-than (Table 7.3).'
const MC_NO_BRANCH = 'The controller only sees the ALU\'s Zero flag: PCWrite = PCUpdate OR (Branch AND Zero). That can only decide "equal", so beq is the only conditional branch.'
const MC_NO_U = 'This is a U-type instruction. The Instruction Decoder\'s ImmSrc is 2 bits and all four values are taken by I, S, B and J, so the Extend unit has no U-type layout — and ' + MC_NO_STATE
const MC_NO_BYTES = 'The memory reads and writes whole 32-bit words only, so only lw and sw are available.'

/** Real RISC-V instructions the book's multicycle processor (section 7.4) cannot run. */
export const MC_UNSUPPORTED: Record<string, string> = {
  jalr: 'jalr (opcode 1100111) is not in the book\'s multicycle processor: ' + MC_NO_STATE + ' (The datapath could compute rs1 + imm, but the book only adds states for lw, sw, R-type, I-type ALU, beq and jal.)',
  lui: MC_NO_U,
  auipc: MC_NO_U,
  bne: MC_NO_BRANCH, blt: MC_NO_BRANCH, bge: MC_NO_BRANCH, bltu: MC_NO_BRANCH, bgeu: MC_NO_BRANCH,
  sll: MC_NO_ALU, srl: MC_NO_ALU, sra: MC_NO_ALU, xor: MC_NO_ALU, sltu: MC_NO_ALU,
  slli: MC_NO_ALU, srli: MC_NO_ALU, srai: MC_NO_ALU, xori: MC_NO_ALU, sltiu: MC_NO_ALU,
  lb: MC_NO_BYTES, lh: MC_NO_BYTES, lbu: MC_NO_BYTES, lhu: MC_NO_BYTES, sb: MC_NO_BYTES, sh: MC_NO_BYTES,
  mul: 'Multiply and divide belong to the M extension; this processor has no multiplier.',
  div: 'Multiply and divide belong to the M extension; this processor has no divider.',
  rem: 'Multiply and divide belong to the M extension; this processor has no divider.',
  ecall: 'System instructions need privileged hardware (control and status registers, traps) that this processor does not have.',
  ebreak: 'System instructions need privileged hardware (control and status registers, traps) that this processor does not have.',
  ret: 'ret is a pseudo-instruction for jalr x0, ra, 0 — and jalr is not supported: ' + MC_NO_STATE,
  jr: 'jr is a pseudo-instruction for jalr x0, rs, 0 — and jalr is not supported: ' + MC_NO_STATE,
  call: 'call expands to auipc + jalr, and neither is supported. Use jal for nearby functions.',
  la: 'la expands to auipc + addi, and auipc is not supported.',
  bnez: MC_NO_BRANCH, bgt: MC_NO_BRANCH, ble: MC_NO_BRANCH, bgtu: MC_NO_BRANCH, bleu: MC_NO_BRANCH,
  not: 'not is a pseudo-instruction for xori rd, rs, -1, and the ALU here has no XOR.',
  neg: 'neg is a pseudo-instruction for sub rd, x0, rs — write it that way.',
}

/** The book's multicycle processor runs the same instructions as the base single-cycle one. */
export const MC_ISA: Isa = { instructions: INSTRUCTIONS, unsupported: MC_UNSUPPORTED, pseudos: new Set(['nop', 'mv', 'li', 'j', 'beqz']) }

export const EXT_ISA: Isa = {
  instructions: EXT_INSTRUCTIONS,
  unsupported: EXT_UNSUPPORTED,
  pseudos: new Set(['nop', 'mv', 'li', 'j', 'beqz', 'bnez', 'bgt', 'ble', 'bgtu', 'bleu', 'not', 'neg', 'ret', 'jr', 'seqz']),
}

export const ABI_NAMES = [
  'zero', 'ra', 'sp', 'gp', 'tp', 't0', 't1', 't2', 's0', 's1', 'a0', 'a1', 'a2', 'a3', 'a4', 'a5',
  'a6', 'a7', 's2', 's3', 's4', 's5', 's6', 's7', 's8', 's9', 's10', 's11', 't3', 't4', 't5', 't6',
]

const REG_LOOKUP: Record<string, number> = (() => {
  const m: Record<string, number> = { fp: 8 }
  ABI_NAMES.forEach((n, i) => { m[n] = i; m['x' + i] = i })
  return m
})()

export const PROGRAM_BASE = 0x1000

export class AsmError extends Error {
  hint?: string
  constructor(message: string, hint?: string) {
    super(message)
    this.hint = hint
  }
}

export interface Assembled {
  line: number
  addr: number
  source: string
  def: InstrDef
  rd?: number
  rs1?: number
  rs2?: number
  /** Immediate value. B/J: byte offset from this instruction. U: the 20-bit upper field. Shifts: shamt. */
  imm?: number
  targetLabel?: string
  targetAddr?: number
  code: number
  /** Set when the user wrote a pseudo-instruction that was expanded. */
  pseudo?: string
  canonical: string
}

export interface LineResult {
  line: number
  raw: string
  kind: 'empty' | 'label' | 'instr' | 'error'
  label?: string
  error?: { message: string; hint?: string }
  note?: string
  instr?: Assembled
}

export interface AssembleResult {
  lines: LineResult[]
  program: Assembled[]
  labels: Record<string, number>
  ok: boolean
  errorCount: number
}

export const u32 = (n: number) => n >>> 0

export function parseNumber(tok: string): number | null {
  const t = tok.trim().replace(/_/g, '')
  const m = /^([+-]?)(0x[0-9a-f]+|0b[01]+|\d+)$/i.exec(t)
  if (!m) return null
  const body = m[2].toLowerCase()
  let v: number
  if (body.startsWith('0x')) v = parseInt(body.slice(2), 16)
  else if (body.startsWith('0b')) v = parseInt(body.slice(2), 2)
  else v = parseInt(body, 10)
  if (!Number.isFinite(v)) return null
  return m[1] === '-' ? -v : v
}

function parseReg(tok: string, role: string): number {
  const t = tok.trim().toLowerCase()
  if (t === '') throw new AsmError(`Missing register for ${role}.`)
  if (t in REG_LOOKUP) return REG_LOOKUP[t]
  const m = /^x(\d+)$/.exec(t)
  if (m) throw new AsmError(`x${m[1]} does not exist.`, 'RISC-V has 32 registers: x0 to x31.')
  if (parseNumber(t) !== null) {
    throw new AsmError(`Expected a register for ${role}, but got the number ${tok.trim()}.`, 'Registers are written x0–x31 (or names like t0, s1, a0).')
  }
  throw new AsmError(`"${tok.trim()}" is not a register (needed for ${role}).`, 'Use x0–x31 or ABI names like zero, ra, sp, t0, s1, a0.')
}

function fits(v: number, lo: number, hi: number) { return v >= lo && v <= hi }

function parseImm12(tok: string, what: string): number {
  const v = parseNumber(tok)
  if (v === null) {
    if (tok.trim().toLowerCase() in REG_LOOKUP) {
      throw new AsmError(`Expected a number for ${what}, but got register ${tok.trim()}.`, 'Use the register form of the instruction (e.g. add instead of addi) to combine two registers.')
    }
    throw new AsmError(`"${tok.trim()}" is not a valid number for ${what}.`, 'Write decimal (-12), hex (0x1F) or binary (0b101).')
  }
  if (!fits(v, -2048, 2047)) {
    let hint = 'A 12-bit two\'s complement immediate holds −2048 to 2047.'
    if (v > 2047 && v <= 4095) hint += ` If you meant the bit pattern 0x${v.toString(16).toUpperCase()}, write it as ${v - 4096}.`
    throw new AsmError(`${what} ${tok.trim()} does not fit in 12 bits.`, hint)
  }
  return v
}

function parseShamt(tok: string): number {
  const v = parseNumber(tok)
  if (v === null) throw new AsmError(`"${tok.trim()}" is not a valid shift amount.`, 'A shift amount is a number from 0 to 31.')
  if (!fits(v, 0, 31)) throw new AsmError(`Shift amount ${tok.trim()} is out of range.`, 'Registers have 32 bits, so a shift amount is 0 to 31 (it is stored in 5 bits).')
  return v
}

function parseUpper(tok: string): number {
  const v = parseNumber(tok)
  if (v === null) throw new AsmError(`"${tok.trim()}" is not a valid upper immediate.`, 'Write a 20-bit number, for example 0x12345.')
  if (!fits(v, 0, 0xfffff)) {
    throw new AsmError(`Upper immediate ${tok.trim()} does not fit in 20 bits.`, 'lui and auipc take the upper 20 bits only: 0 to 0xFFFFF. The value placed in the register is this number shifted left by 12.')
  }
  return v
}

const LABEL_RE = /^[A-Za-z_.][\w.]*$/

function parseMem(tok: string): { imm: number; rs1: number } {
  const m = /^(.*)\(\s*([^()]*)\s*\)$/.exec(tok.trim())
  if (!m) throw new AsmError(`"${tok.trim()}" is not a memory operand.`, 'Memory addresses are written offset(base), for example 8(x9) or -4(sp).')
  const rs1 = parseReg(m[2], 'the base address')
  const imm = m[1].trim() === '' ? 0 : parseImm12(m[1], 'Offset')
  return { imm, rs1 }
}

const regName = (r: number) => 'x' + r
const hexU = (v: number) => '0x' + v.toString(16).toUpperCase()

interface Slot { line: number; body: string; addr: number }

function splitOperands(rest: string): string[] {
  const t = rest.trim()
  if (t === '') return []
  const parts = t.split(',').map(s => s.trim())
  if (parts.some(p => p === '')) throw new AsmError('There is an extra or misplaced comma.', 'Separate operands with exactly one comma each.')
  return parts
}

function expectCount(ops: string[], n: number, syntax: string, name: string) {
  if (ops.length !== n) {
    if (ops.length === 1 && n > 1 && /\s/.test(ops[0])) {
      throw new AsmError(`${name} needs ${n} operands separated by commas.`, `Write it as: ${syntax}`)
    }
    throw new AsmError(`${name} needs ${n} operand${n === 1 ? '' : 's'}, but ${ops.length} ${ops.length === 1 ? 'was' : 'were'} given.`, `Write it as: ${syntax}`)
  }
}

/** Split a 32-bit constant into lui + addi values (addi sign-extends, hence the + 0x800). */
export function splitConstant(v: number): { upper: number; lower: number } {
  const x = u32(v)
  const upper = ((x + 0x800) >>> 12) & 0xfffff
  const lower = ((x - (upper << 12)) << 20) >> 20
  return { upper, lower }
}

/** Expand the pseudo-instructions a profile accepts into real ones. */
function expandPseudo(mn: string, ops: string[], isa: Isa): { mn: string; ops: string[]; pseudo: string } | null {
  if (!isa.pseudos.has(mn)) return null
  const ext = isa.instructions === EXT_INSTRUCTIONS
  switch (mn) {
    case 'nop':
      expectCount(ops, 0, 'nop', 'nop')
      return { mn: 'addi', ops: ['x0', 'x0', '0'], pseudo: 'nop' }
    case 'mv':
      expectCount(ops, 2, 'mv rd, rs', 'mv')
      return { mn: 'addi', ops: [ops[0], ops[1], '0'], pseudo: 'mv' }
    case 'li': {
      expectCount(ops, 2, 'li rd, imm', 'li')
      const v = parseNumber(ops[1])
      if (v !== null && !fits(v, -2048, 2047)) {
        if (ext) {
          if (!fits(v, -(2 ** 31), 2 ** 32 - 1)) throw new AsmError(`${ops[1]} does not fit in 32 bits.`)
          const { upper, lower } = splitConstant(v)
          throw new AsmError(`li with ${ops[1]} needs two instructions, and this assembler only expands pseudo-instructions into one.`, `Write it as: lui ${ops[0]}, ${hexU(upper)} then addi ${ops[0]}, ${ops[0]}, ${lower}`)
        }
        throw new AsmError(`li with ${ops[1]} needs lui + addi, and lui is not supported by this datapath.`, 'Only constants from −2048 to 2047 can be loaded here (they become a single addi).')
      }
      return { mn: 'addi', ops: [ops[0], 'x0', ops[1]], pseudo: 'li' }
    }
    case 'j':
      expectCount(ops, 1, 'j label', 'j')
      return { mn: 'jal', ops: ['x0', ops[0]], pseudo: 'j' }
    case 'beqz':
      expectCount(ops, 2, 'beqz rs, label', 'beqz')
      return { mn: 'beq', ops: [ops[0], 'x0', ops[1]], pseudo: 'beqz' }
    case 'bnez':
      expectCount(ops, 2, 'bnez rs, label', 'bnez')
      return { mn: 'bne', ops: [ops[0], 'x0', ops[1]], pseudo: 'bnez' }
    case 'bgt': case 'ble': case 'bgtu': case 'bleu': {
      expectCount(ops, 3, `${mn} rs1, rs2, label`, mn)
      const real = { bgt: 'blt', ble: 'bge', bgtu: 'bltu', bleu: 'bgeu' }[mn]
      return { mn: real, ops: [ops[1], ops[0], ops[2]], pseudo: mn }
    }
    case 'not':
      expectCount(ops, 2, 'not rd, rs', 'not')
      return { mn: 'xori', ops: [ops[0], ops[1], '-1'], pseudo: 'not' }
    case 'neg':
      expectCount(ops, 2, 'neg rd, rs', 'neg')
      return { mn: 'sub', ops: [ops[0], 'x0', ops[1]], pseudo: 'neg' }
    case 'seqz':
      expectCount(ops, 2, 'seqz rd, rs', 'seqz')
      return { mn: 'sltiu', ops: [ops[0], ops[1], '1'], pseudo: 'seqz' }
    case 'ret':
      expectCount(ops, 0, 'ret', 'ret')
      return { mn: 'jalr', ops: ['x0', '0(ra)'], pseudo: 'ret' }
    case 'jr':
      expectCount(ops, 1, 'jr rs', 'jr')
      return { mn: 'jalr', ops: ['x0', `0(${ops[0]})`], pseudo: 'jr' }
    default:
      return null
  }
}

function resolveTarget(tok: string, pc: number, labels: Record<string, number>, lo: number, hi: number, bitsName: string) {
  const t = tok.trim()
  const num = parseNumber(t)
  let offset: number
  let targetLabel: string | undefined
  if (num !== null) {
    offset = num
  } else if (LABEL_RE.test(t)) {
    if (t.toLowerCase() in REG_LOOKUP) throw new AsmError(`Expected a label or offset, but got register ${t}.`)
    if (!(t in labels)) {
      const known = Object.keys(labels)
      const close = known.find(k => k.toLowerCase() === t.toLowerCase())
      throw new AsmError(`Label "${t}" is not defined anywhere in the program.`, close ? `Labels are case-sensitive — did you mean "${close}"?` : known.length ? `Defined labels: ${known.join(', ')}.` : 'Define a label by writing a name followed by a colon, e.g. "loop:".')
    }
    targetLabel = t
    offset = labels[t] - pc
  } else {
    throw new AsmError(`"${t}" is not a valid label or offset.`, 'Use a label name (loop) or a byte offset (-12).')
  }
  if (offset % 4 !== 0) {
    throw new AsmError(`Offset ${offset} is not a multiple of 4.`, 'Every instruction is 4 bytes, so a branch or jump must move by a multiple of 4 bytes.')
  }
  if (!fits(offset, lo, hi)) {
    throw new AsmError(`The target is ${offset} bytes away, which does not fit in the ${bitsName} offset.`, `Allowed range: ${lo} to ${hi} bytes.`)
  }
  return { offset, targetLabel, targetAddr: u32(pc + offset) }
}

// ---------- encoders ----------

export function encodeR(funct7: number, rs2: number, rs1: number, funct3: number, rd: number, op: number) {
  return u32((funct7 << 25) | (rs2 << 20) | (rs1 << 15) | (funct3 << 12) | (rd << 7) | op)
}
export function encodeI(imm: number, rs1: number, funct3: number, rd: number, op: number) {
  return u32(((imm & 0xfff) << 20) | (rs1 << 15) | (funct3 << 12) | (rd << 7) | op)
}
export function encodeS(imm: number, rs2: number, rs1: number, funct3: number, op: number) {
  const i = imm & 0xfff
  return u32(((i >> 5) << 25) | (rs2 << 20) | (rs1 << 15) | (funct3 << 12) | ((i & 0x1f) << 7) | op)
}
export function encodeB(imm: number, rs2: number, rs1: number, funct3: number, op: number) {
  const i = imm & 0x1fff
  return u32((((i >> 12) & 1) << 31) | (((i >> 5) & 0x3f) << 25) | (rs2 << 20) | (rs1 << 15) | (funct3 << 12) | (((i >> 1) & 0xf) << 8) | (((i >> 11) & 1) << 7) | op)
}
export function encodeU(imm20: number, rd: number, op: number) {
  return u32(((imm20 & 0xfffff) << 12) | (rd << 7) | op)
}
export function encodeJ(imm: number, rd: number, op: number) {
  const i = imm & 0x1fffff
  return u32((((i >> 20) & 1) << 31) | (((i >> 1) & 0x3ff) << 21) | (((i >> 11) & 1) << 20) | (((i >> 12) & 0xff) << 12) | (rd << 7) | op)
}

function assembleOne(slot: Slot, labels: Record<string, number>, isa: Isa): Assembled {
  const m = /^(\S+)\s*(.*)$/.exec(slot.body)!
  let mn = m[1].toLowerCase()
  let ops = splitOperands(m[2])
  let pseudo: string | undefined

  if (mn.endsWith(':')) throw new AsmError('A label must be followed by an instruction on the same line or the next one.')
  if (mn.includes(',')) throw new AsmError(`"${m[1]}" is not an instruction.`, 'Do not put a comma after the instruction name: write add x1, x2, x3.')

  if (mn in isa.unsupported) {
    throw new AsmError(`${mn} is a real RISC-V instruction, but this datapath cannot execute it.`, isa.unsupported[mn])
  }

  const ex = expandPseudo(mn, ops, isa)
  if (ex) { mn = ex.mn; ops = ex.ops; pseudo = ex.pseudo }

  const def = isa.instructions[mn]
  if (!def) {
    const names = Object.keys(isa.instructions)
    const close = names.find(n => n.startsWith(mn.slice(0, 2)) && Math.abs(n.length - mn.length) <= 1)
    throw new AsmError(`"${m[1]}" is not an instruction this processor knows.`, close ? `Did you mean ${close}? Supported: ${names.join(', ')}.` : `Supported: ${names.join(', ')}.`)
  }

  const base = { line: slot.line, addr: slot.addr, source: slot.body, def, pseudo }

  switch (def.kind) {
    case 'rtype': {
      expectCount(ops, 3, def.syntax, def.name)
      const rd = parseReg(ops[0], 'rd (destination)')
      const rs1 = parseReg(ops[1], 'rs1 (first source)')
      if (parseNumber(ops[2]) !== null) {
        const n = parseNumber(ops[2])!
        const iname = def.name + 'i'
        const hint = def.name === 'sub'
          ? `There is no subi. To subtract a constant, add its negative: addi ${ops[0]}, ${ops[1]}, ${-n}`
          : iname in isa.instructions
            ? `To use a constant, write: ${iname} ${ops[0]}, ${ops[1]}, ${ops[2]}`
            : `There is no ${iname} in this processor. Load the constant into a register first.`
        throw new AsmError(`${def.name} takes three registers, but the last operand is the number ${ops[2]}.`, hint)
      }
      const rs2 = parseReg(ops[2], 'rs2 (second source)')
      return { ...base, rd, rs1, rs2, code: encodeR(def.funct7!, rs2, rs1, def.funct3!, rd, def.opcode), canonical: `${def.name} ${regName(rd)}, ${regName(rs1)}, ${regName(rs2)}` }
    }
    case 'ialu': {
      expectCount(ops, 3, def.syntax, def.name)
      const rd = parseReg(ops[0], 'rd (destination)')
      const rs1 = parseReg(ops[1], 'rs1 (source)')
      if (def.shamt) {
        const sh = parseShamt(ops[2])
        return { ...base, rd, rs1, imm: sh, code: encodeI((def.funct7! << 5) | sh, rs1, def.funct3!, rd, def.opcode), canonical: `${def.name} ${regName(rd)}, ${regName(rs1)}, ${sh}` }
      }
      const imm = parseImm12(ops[2], 'Immediate')
      return { ...base, rd, rs1, imm, code: encodeI(imm, rs1, def.funct3!, rd, def.opcode), canonical: `${def.name} ${regName(rd)}, ${regName(rs1)}, ${imm}` }
    }
    case 'load': {
      expectCount(ops, 2, def.syntax, def.name)
      const rd = parseReg(ops[0], 'rd (destination)')
      const { imm, rs1 } = parseMem(ops[1])
      return { ...base, rd, rs1, imm, code: encodeI(imm, rs1, def.funct3!, rd, def.opcode), canonical: `lw ${regName(rd)}, ${imm}(${regName(rs1)})` }
    }
    case 'store': {
      expectCount(ops, 2, def.syntax, def.name)
      const rs2 = parseReg(ops[0], 'rs2 (the value to store)')
      const { imm, rs1 } = parseMem(ops[1])
      return { ...base, rs1, rs2, imm, code: encodeS(imm, rs2, rs1, def.funct3!, def.opcode), canonical: `sw ${regName(rs2)}, ${imm}(${regName(rs1)})` }
    }
    case 'branch': {
      expectCount(ops, 3, def.syntax, def.name)
      const rs1 = parseReg(ops[0], 'rs1')
      const rs2 = parseReg(ops[1], 'rs2')
      const t = resolveTarget(ops[2], slot.addr, labels, -4096, 4092, '13-bit branch')
      return { ...base, rs1, rs2, imm: t.offset, targetLabel: t.targetLabel, targetAddr: t.targetAddr, code: encodeB(t.offset, rs2, rs1, def.funct3!, def.opcode), canonical: `${def.name} ${regName(rs1)}, ${regName(rs2)}, ${t.targetLabel ?? t.offset}` }
    }
    case 'jal': {
      if (ops.length === 1) ops = ['ra', ops[0]]
      expectCount(ops, 2, def.syntax, def.name)
      const rd = parseReg(ops[0], 'rd (link register)')
      const t = resolveTarget(ops[1], slot.addr, labels, -1048576, 1048572, '21-bit jump')
      return { ...base, rd, imm: t.offset, targetLabel: t.targetLabel, targetAddr: t.targetAddr, code: encodeJ(t.offset, rd, def.opcode), canonical: `jal ${regName(rd)}, ${t.targetLabel ?? t.offset}` }
    }
    case 'jalr': {
      let rd: number, rs1: number, imm: number
      if (ops.length === 1) {
        // jalr rs  ==  jalr ra, 0(rs)
        rd = 1
        rs1 = parseReg(ops[0], 'rs1 (jump address)')
        imm = 0
      } else if (ops.length === 2) {
        rd = parseReg(ops[0], 'rd (link register)')
        const mem = parseMem(ops[1])
        rs1 = mem.rs1
        imm = mem.imm
      } else {
        expectCount(ops, 3, 'jalr rd, imm(rs1)   or   jalr rd, rs1, imm', 'jalr')
        rd = parseReg(ops[0], 'rd (link register)')
        rs1 = parseReg(ops[1], 'rs1 (jump address)')
        imm = parseImm12(ops[2], 'Offset')
      }
      return { ...base, rd, rs1, imm, code: encodeI(imm, rs1, def.funct3!, rd, def.opcode), canonical: `jalr ${regName(rd)}, ${imm}(${regName(rs1)})` }
    }
    case 'lui':
    case 'auipc': {
      expectCount(ops, 2, def.syntax, def.name)
      const rd = parseReg(ops[0], 'rd (destination)')
      const imm = parseUpper(ops[1])
      return { ...base, rd, imm, code: encodeU(imm, rd, def.opcode), canonical: `${def.name} ${regName(rd)}, ${hexU(imm)}` }
    }
  }
}

export function assemble(source: string, base = PROGRAM_BASE, isa: Isa = BASE_ISA): AssembleResult {
  const rawLines = source.replace(/\r/g, '').split('\n')
  const lines: LineResult[] = []
  const slots: (Slot | null)[] = []
  const labels: Record<string, number> = {}
  let addr = base

  // Pass 1: find labels and give every instruction an address.
  rawLines.forEach((raw, idx) => {
    const res: LineResult = { line: idx + 1, raw, kind: 'empty' }
    let body = raw.replace(/(#|\/\/|;).*$/, '').trim()
    const lm = /^([^\s:]+)\s*:(.*)$/.exec(body)
    if (lm) {
      const name = lm[1]
      body = lm[2].trim()
      if (!LABEL_RE.test(name)) {
        res.kind = 'error'
        res.error = { message: `"${name}" is not a valid label name.`, hint: 'Labels start with a letter or underscore and contain letters, digits and underscores.' }
      } else if (name.toLowerCase() in REG_LOOKUP || name.toLowerCase() in isa.instructions) {
        res.kind = 'error'
        res.error = { message: `"${name}" cannot be used as a label because it is a register or instruction name.` }
      } else if (name in labels) {
        res.kind = 'error'
        res.error = { message: `Label "${name}" is defined more than once.`, hint: 'Each label name can mark only one place in the program.' }
      } else {
        labels[name] = addr
        res.label = name
        res.kind = 'label'
      }
    }
    if (res.kind !== 'error' && body !== '') {
      slots.push({ line: idx + 1, body, addr })
      addr += 4
    } else {
      slots.push(null)
    }
    lines.push(res)
  })

  // Pass 2: encode.
  const program: Assembled[] = []
  const end = addr
  slots.forEach((slot, idx) => {
    if (!slot) return
    const res = lines[idx]
    try {
      const a = assembleOne(slot, labels, isa)
      res.kind = 'instr'
      res.instr = a
      if (a.pseudo) res.note = `${a.pseudo} is a pseudo-instruction — the assembler turns it into: ${a.canonical}`
      if (a.targetAddr !== undefined && (a.targetAddr < base || a.targetAddr >= end)) {
        res.note = `The target 0x${a.targetAddr.toString(16).toUpperCase()} is outside the program, so execution stops if this ${a.def.kind === 'jal' ? 'jump' : 'branch'} is taken.`
      }
      program.push(a)
    } catch (e) {
      res.kind = 'error'
      if (e instanceof AsmError) res.error = { message: e.message, hint: e.hint }
      else res.error = { message: 'Could not understand this line.' }
    }
  })

  const errorCount = lines.filter(l => l.kind === 'error').length
  return { lines, program, labels, ok: errorCount === 0 && program.length > 0, errorCount }
}

// ---------- field breakdown (for the encoding walkthrough) ----------

export type FieldKey = 'op' | 'rd' | 'funct3' | 'rs1' | 'rs2' | 'funct7' | 'imm'

export interface Field {
  key: FieldKey
  label: string
  hi: number
  lo: number
  bits: string
  /** Human-readable meaning of the value, e.g. "x9" or "51". */
  value: string
}

export const bitsOf = (code: number, hi: number, lo: number) =>
  u32(code).toString(2).padStart(32, '0').slice(31 - hi, 32 - lo)

export function fieldsOf(a: Assembled): Field[] {
  const c = a.code
  const f = (key: FieldKey, label: string, hi: number, lo: number, value: string): Field => ({ key, label, hi, lo, bits: bitsOf(c, hi, lo), value })
  const op = f('op', 'op', 6, 0, String(a.def.opcode))
  const f3 = () => f('funct3', 'funct3', 14, 12, String(a.def.funct3))
  const rd = () => f('rd', 'rd', 11, 7, 'x' + a.rd)
  const rs1 = () => f('rs1', 'rs1', 19, 15, 'x' + a.rs1)
  const rs2 = () => f('rs2', 'rs2', 24, 20, 'x' + a.rs2)
  switch (a.def.fmt) {
    case 'R': return [f('funct7', 'funct7', 31, 25, String(a.def.funct7)), rs2(), rs1(), f3(), rd(), op]
    case 'I':
      if (a.def.shamt) return [f('funct7', 'funct7', 31, 25, String(a.def.funct7)), f('imm', 'shamt', 24, 20, String(a.imm)), rs1(), f3(), rd(), op]
      return [f('imm', 'imm[11:0]', 31, 20, String(a.imm)), rs1(), f3(), rd(), op]
    case 'S': return [f('imm', 'imm[11:5]', 31, 25, ''), rs2(), rs1(), f3(), f('imm', 'imm[4:0]', 11, 7, ''), op]
    case 'B': return [f('imm', 'imm[12]', 31, 31, ''), f('imm', 'imm[10:5]', 30, 25, ''), rs2(), rs1(), f3(), f('imm', 'imm[4:1]', 11, 8, ''), f('imm', 'imm[11]', 7, 7, ''), op]
    case 'U': return [f('imm', 'imm[31:12]', 31, 12, '0x' + (a.imm ?? 0).toString(16).toUpperCase()), rd(), op]
    case 'J': return [f('imm', 'imm[20]', 31, 31, ''), f('imm', 'imm[10:1]', 30, 21, ''), f('imm', 'imm[11]', 20, 20, ''), f('imm', 'imm[19:12]', 19, 12, ''), rd(), op]
  }
}

export interface ImmChunk { immHi: number; immLo: number; instrHi: number; instrLo: number }

export interface ImmInfo {
  width: number
  /** Number of the lowest bit in `bits` (12 for U-type, whose field is imm[31:12]). */
  offset: number
  value: number
  /** Two's complement bits, MSB first, `width` characters long. */
  bits: string
  chunks: ImmChunk[]
  /** True for B and J: bit 0 is always 0 and is not stored. */
  implicitZero: boolean
  /** True when the value is unsigned (shift amounts and U-type upper immediates). */
  unsigned: boolean
  min: number
  max: number
}

export function immInfo(a: Assembled): ImmInfo | null {
  if (a.imm === undefined) return null
  const mk = (width: number, chunks: ImmChunk[], implicitZero: boolean, offset = 0, unsigned = false): ImmInfo => {
    const mask = 2 ** width
    const bits = (((a.imm! % mask) + mask) % mask).toString(2).padStart(width, '0')
    const min = unsigned ? 0 : -(2 ** (width - 1))
    const max = unsigned ? mask - 1 : -min - (implicitZero ? 2 : 1)
    return { width, offset, value: a.imm!, bits, chunks, implicitZero, unsigned, min, max }
  }
  if (a.def.shamt) return mk(5, [{ immHi: 4, immLo: 0, instrHi: 24, instrLo: 20 }], false, 0, true)
  switch (a.def.fmt) {
    case 'I': return mk(12, [{ immHi: 11, immLo: 0, instrHi: 31, instrLo: 20 }], false)
    case 'S': return mk(12, [{ immHi: 11, immLo: 5, instrHi: 31, instrLo: 25 }, { immHi: 4, immLo: 0, instrHi: 11, instrLo: 7 }], false)
    case 'B': return mk(13, [
      { immHi: 12, immLo: 12, instrHi: 31, instrLo: 31 },
      { immHi: 11, immLo: 11, instrHi: 7, instrLo: 7 },
      { immHi: 10, immLo: 5, instrHi: 30, instrLo: 25 },
      { immHi: 4, immLo: 1, instrHi: 11, instrLo: 8 },
    ], true)
    case 'U': return mk(20, [{ immHi: 31, immLo: 12, instrHi: 31, instrLo: 12 }], false, 12, true)
    case 'J': return mk(21, [
      { immHi: 20, immLo: 20, instrHi: 31, instrLo: 31 },
      { immHi: 19, immLo: 12, instrHi: 19, instrLo: 12 },
      { immHi: 11, immLo: 11, instrHi: 20, instrLo: 20 },
      { immHi: 10, immLo: 1, instrHi: 30, instrLo: 21 },
    ], true)
    default: return null
  }
}

/** The bits of one chunk, taken from `info.bits`. */
export const chunkBits = (info: ImmInfo, c: ImmChunk) =>
  info.bits.slice(info.width - 1 - (c.immHi - info.offset), info.width - (c.immLo - info.offset))

export const hex32 = (n: number) => '0x' + u32(n).toString(16).toUpperCase().padStart(8, '0')
export const bin = (n: number, width: number) => u32(n).toString(2).padStart(width, '0').slice(-width)
