// Full RV32IM two-pass assembler with .text/.data sections, directives and pseudo-instructions.
//
// Pass 1: split lines, record labels and constants, give every statement an address and a size.
// Pass 2: resolve operands and labels, expand pseudo-instructions, encode, lay out data bytes.

import { ABI_NAMES, AsmError, encodeB, encodeI, encodeJ, encodeR, encodeS, encodeU, parseNumber, u32 } from '../riscv.ts'
import { decode, disasm } from './decode.ts'

// ---------------------------------------------------------------- layout

export interface Layout {
  textBase: number
  dataBase: number
  /** Initial stack pointer (sp, x2). The stack grows down from here. */
  stackPointer: number
  /** Initial global pointer (gp, x3). */
  globalPointer: number
}

export const LAYOUT_PRESETS: Record<'rars' | 'venus' | 'compact', { name: string; desc: string; layout: Layout }> = {
  rars: { name: 'RARS / MARS', desc: 'The layout used by the RARS simulator.', layout: { textBase: 0x00400000, dataBase: 0x10010000, stackPointer: 0x7fffeffc, globalPointer: 0x10008000 } },
  venus: { name: 'Venus', desc: 'The layout used by the Venus web simulator.', layout: { textBase: 0x00000000, dataBase: 0x10000000, stackPointer: 0x7ffffff0, globalPointer: 0x10000000 } },
  compact: { name: 'Compact', desc: 'Small addresses that are easy to read.', layout: { textBase: 0x00000000, dataBase: 0x00002000, stackPointer: 0x00004000, globalPointer: 0x00002000 } },
}

// ---------------------------------------------------------------- tables

type OpType = 'R' | 'I' | 'SH' | 'L' | 'S' | 'B' | 'J' | 'JR' | 'U' | 'SYS'

interface OpDef { t: OpType; op: number; f3?: number; f7?: number; code?: number }

const R = (f3: number, f7: number): OpDef => ({ t: 'R', op: 0x33, f3, f7 })
const I = (f3: number): OpDef => ({ t: 'I', op: 0x13, f3 })

export const REAL_OPS: Record<string, OpDef> = {
  add: R(0, 0), sub: R(0, 0x20), sll: R(1, 0), slt: R(2, 0), sltu: R(3, 0), xor: R(4, 0), srl: R(5, 0), sra: R(5, 0x20), or: R(6, 0), and: R(7, 0),
  mul: R(0, 1), mulh: R(1, 1), mulhsu: R(2, 1), mulhu: R(3, 1), div: R(4, 1), divu: R(5, 1), rem: R(6, 1), remu: R(7, 1),
  addi: I(0), slti: I(2), sltiu: I(3), xori: I(4), ori: I(6), andi: I(7),
  slli: { t: 'SH', op: 0x13, f3: 1, f7: 0 }, srli: { t: 'SH', op: 0x13, f3: 5, f7: 0 }, srai: { t: 'SH', op: 0x13, f3: 5, f7: 0x20 },
  lb: { t: 'L', op: 0x03, f3: 0 }, lh: { t: 'L', op: 0x03, f3: 1 }, lw: { t: 'L', op: 0x03, f3: 2 }, lbu: { t: 'L', op: 0x03, f3: 4 }, lhu: { t: 'L', op: 0x03, f3: 5 },
  sb: { t: 'S', op: 0x23, f3: 0 }, sh: { t: 'S', op: 0x23, f3: 1 }, sw: { t: 'S', op: 0x23, f3: 2 },
  beq: { t: 'B', op: 0x63, f3: 0 }, bne: { t: 'B', op: 0x63, f3: 1 }, blt: { t: 'B', op: 0x63, f3: 4 }, bge: { t: 'B', op: 0x63, f3: 5 }, bltu: { t: 'B', op: 0x63, f3: 6 }, bgeu: { t: 'B', op: 0x63, f3: 7 },
  jal: { t: 'J', op: 0x6f }, jalr: { t: 'JR', op: 0x67, f3: 0 },
  lui: { t: 'U', op: 0x37 }, auipc: { t: 'U', op: 0x17 },
  ecall: { t: 'SYS', op: 0x73, code: 0x00000073 }, ebreak: { t: 'SYS', op: 0x73, code: 0x00100073 }, fence: { t: 'SYS', op: 0x0f, code: 0x0ff0000f },
}

export const PSEUDO_OPS = [
  'nop', 'li', 'la', 'mv', 'not', 'neg', 'seqz', 'snez', 'sltz', 'sgtz',
  'beqz', 'bnez', 'blez', 'bgez', 'bltz', 'bgtz', 'bgt', 'ble', 'bgtu', 'bleu',
  'j', 'jr', 'ret', 'call', 'tail',
]

const NO_CSR = 'Control and status registers (CSRs) and exceptions are not included in this simulator (textbook section 6.6.2).'
const NO_TRAP = 'Exceptions and trap handlers (mtvec, mepc, mcause, mret) are not included in this simulator (textbook section 6.6.2).'
const NO_FP = 'Floating-point instructions (F/D extensions) are not included — this simulator has no floating-point registers.'

const NOT_SUPPORTED: Record<string, string> = {
  ...Object.fromEntries(['csrrw', 'csrrs', 'csrrc', 'csrrwi', 'csrrsi', 'csrrci', 'csrr', 'csrw', 'csrs', 'csrc', 'csrwi', 'csrsi', 'csrci', 'rdcycle', 'rdtime', 'rdinstret'].map(n => [n, NO_CSR])),
  ...Object.fromEntries(['mret', 'sret', 'uret', 'wfi', 'sfence.vma'].map(n => [n, NO_TRAP])),
  ...Object.fromEntries(['flw', 'fsw', 'fld', 'fsd', 'fadd.s', 'fsub.s', 'fmul.s', 'fdiv.s', 'fadd.d', 'fmv.s', 'fcvt.w.s', 'fcvt.s.w'].map(n => [n, NO_FP])),
}

const SECTION_DIRECTIVES: Record<string, 'text' | 'data'> = { '.text': 'text', '.data': 'data', '.rodata': 'data', '.bss': 'data', '.sdata': 'data' }
const IGNORED_DIRECTIVES = new Set(['.globl', '.global', '.type', '.size', '.file', '.option', '.ident', '.local', '.weak', '.extern', '.attribute', '.p2align'])
const DATA_DIRECTIVES = new Set(['.word', '.half', '.short', '.byte', '.ascii', '.asciz', '.string', '.space', '.zero', '.align', '.balign', '.dword'])

const REG_LOOKUP: Record<string, number> = (() => {
  const m: Record<string, number> = { fp: 8 }
  ABI_NAMES.forEach((n, i) => { m[n] = i; m['x' + i] = i })
  return m
})()

// ---------------------------------------------------------------- results

export interface TextWord {
  addr: number
  code: number
  line: number
  /** Disassembled real instruction, e.g. "addi x5, x0, 12". */
  basic: string
  /** The source text of the line (without comment). */
  source: string
  /** The pseudo-instruction this word came from, if any. */
  pseudo?: string
  part: number
  parts: number
}

export interface Label { name: string; addr: number; section: 'text' | 'data'; line: number }

export interface LineInfo {
  line: number
  raw: string
  kind: 'empty' | 'label' | 'instr' | 'data' | 'directive' | 'error'
  section: 'text' | 'data'
  addr?: number
  /** Number of bytes this line produced. */
  size?: number
  words?: TextWord[]
  dataBytes?: number[]
  error?: { message: string; hint?: string }
  note?: string
}

export interface Program {
  ok: boolean
  layout: Layout
  lines: LineInfo[]
  text: TextWord[]
  textEnd: number
  data: Map<number, number>
  dataEnd: number
  labels: Record<string, Label>
  constants: Record<string, number>
  /** Address where execution starts: `main` if defined in .text, else the first instruction. */
  entry: number
  errorCount: number
}

// ---------------------------------------------------------------- text helpers

/** Remove a # comment, ignoring # inside string and character literals. */
export function stripComment(line: string): string {
  let q: string | null = null
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (q) {
      if (ch === '\\') { i++; continue }
      if (ch === q) q = null
    } else if (ch === '"' || ch === '\'') {
      q = ch
    } else if (ch === '#' || (ch === '/' && line[i + 1] === '/')) {
      return line.slice(0, i)
    }
  }
  return line
}

/** Split operands on commas that are outside quotes and brackets. */
function splitOps(s: string): string[] {
  const out: string[] = []
  let cur = ''
  let depth = 0
  let q: string | null = null
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    if (q) {
      cur += ch
      if (ch === '\\') { cur += s[++i] ?? ''; continue }
      if (ch === q) q = null
      continue
    }
    if (ch === '"' || ch === '\'') { q = ch; cur += ch; continue }
    if (ch === '(') depth++
    if (ch === ')') depth--
    if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; continue }
    cur += ch
  }
  if (cur.trim() !== '' || out.length) out.push(cur.trim())
  if (out.some(o => o === '')) throw new AsmError('There is an extra or misplaced comma.', 'Separate operands with exactly one comma each.')
  return out
}

const ESC: Record<string, number> = { n: 10, t: 9, r: 13, '0': 0, '\\': 92, '"': 34, '\'': 39, a: 7, b: 8, f: 12, v: 11 }

const utf8 = (s: string) => [...new TextEncoder().encode(s)]

function parseString(tok: string): number[] {
  const t = tok.trim()
  if (!/^".*"$/s.test(t) || t.length < 2) throw new AsmError(`Expected a string in double quotes, but got ${t}.`, 'Write strings like "Hello\\n".')
  const body = t.slice(1, -1)
  const bytes: number[] = []
  for (let i = 0; i < body.length; i++) {
    const ch = body[i]
    if (ch === '\\') {
      const e = body[++i]
      if (e === undefined) throw new AsmError('A string cannot end with a single backslash.')
      if (e === 'x') {
        const hx = body.slice(i + 1, i + 3)
        if (!/^[0-9a-f]{2}$/i.test(hx)) throw new AsmError('\\x must be followed by two hex digits.')
        bytes.push(parseInt(hx, 16))
        i += 2
      } else if (e === 'u') {
        const hx = body.slice(i + 1, i + 5)
        if (!/^[0-9a-f]{4}$/i.test(hx)) throw new AsmError('\\u must be followed by exactly four hex digits, e.g. \\u2605.')
        bytes.push(...utf8(String.fromCodePoint(parseInt(hx, 16))))
        i += 4
      } else if (e in ESC) bytes.push(ESC[e])
      else throw new AsmError(`Unknown escape sequence \\${e}.`, 'Supported: \\n \\t \\r \\0 \\\\ \\" \\\' \\xHH \\uHHHH')
    } else {
      // Non-ASCII characters are stored as UTF-8, several bytes each.
      const cp = body.codePointAt(i)!
      const chStr = String.fromCodePoint(cp)
      bytes.push(...utf8(chStr))
      i += chStr.length - 1
    }
  }
  return bytes
}

function parseChar(tok: string): number | null {
  const m = /^'(\\x[0-9a-fA-F]{2}|\\.|[^\\'])'$/.exec(tok.trim())
  if (!m) return null
  const b = m[1]
  if (b.startsWith('\\x')) return parseInt(b.slice(2), 16)
  if (b.startsWith('\\')) {
    if (!(b[1] in ESC)) throw new AsmError(`Unknown escape sequence ${b}.`)
    return ESC[b[1]]
  }
  return b.codePointAt(0)!
}

// ---------------------------------------------------------------- expressions

interface EvalCtx {
  constants: Record<string, number>
  labels: Record<string, Label> | null
}

const sext12 = (v: number) => (v << 20) >> 20
export const hiPart = (v: number) => ((u32(v) + 0x800) >>> 12) & 0xfffff
export const loPart = (v: number) => sext12(u32(v) & 0xfff)

class NeedsLabel extends Error {}

/** Evaluate number | 'c' | constant | label | %hi(e) | %lo(e), joined by + and -. */
function evalExpr(tok: string, ctx: EvalCtx): number {
  const src = tok.trim()
  if (src === '') throw new AsmError('Missing value.')
  const re = /\s*(?:(%hi|%lo)\(([^()]*)\)|('(?:\\x[0-9a-fA-F]{2}|\\.|[^\\'])')|(0x[0-9a-fA-F_]+|0b[01_]+|\d[\d_]*)|([A-Za-z_.$][\w.$]*)|([+-]))/y
  let pos = 0
  let total = 0
  let sign = 1
  let expectTerm = true
  let sawTerm = false
  while (pos < src.length) {
    re.lastIndex = pos
    const m = re.exec(src)
    if (!m) throw new AsmError(`"${src}" is not a valid value.`, 'Use a number (12, -4, 0x1F, 0b101), a character (\'A\'), a constant from .equ, or a label.')
    pos = re.lastIndex
    if (m[6]) {
      if (!expectTerm) { sign = m[6] === '-' ? -1 : 1; expectTerm = true; continue }
      if (m[6] === '-') sign = -sign
      continue
    }
    if (!expectTerm) throw new AsmError(`"${src}" is not a valid value.`, 'Join terms with + or -, for example label+4.')
    let v: number
    if (m[1]) {
      const inner = evalExpr(m[2], ctx)
      v = m[1] === '%hi' ? hiPart(inner) : loPart(inner)
    } else if (m[3]) {
      v = parseChar(m[3])!
    } else if (m[4]) {
      v = parseNumber(m[4])!
    } else {
      const name = m[5]
      if (name in ctx.constants) v = ctx.constants[name]
      else if (name.toLowerCase() in REG_LOOKUP) throw new AsmError(`Expected a number, but got the register ${name}.`)
      else if (!ctx.labels) throw new NeedsLabel(name)
      else if (name in ctx.labels) v = ctx.labels[name].addr
      else {
        const close = Object.keys(ctx.labels).find(k => k.toLowerCase() === name.toLowerCase())
        throw new AsmError(`"${name}" is not defined.`, close ? `Labels are case-sensitive — did you mean "${close}"?` : 'Define it as a label (name:) or a constant (.equ name, value).')
      }
    }
    total += sign * v
    sign = 1
    expectTerm = false
    sawTerm = true
  }
  if (!sawTerm || expectTerm) throw new AsmError(`"${src}" is not a complete value.`)
  return total
}

function regNum(tok: string, role: string): number {
  const t = tok.trim().toLowerCase()
  if (t === '') throw new AsmError(`Missing register for ${role}.`)
  if (t in REG_LOOKUP) return REG_LOOKUP[t]
  const m = /^x(\d+)$/.exec(t)
  if (m) throw new AsmError(`x${m[1]} does not exist.`, 'RISC-V has 32 registers: x0 to x31.')
  if (parseNumber(t) !== null) throw new AsmError(`Expected a register for ${role}, but got the number ${tok.trim()}.`, 'Registers are written x0–x31, or names like t0, s1, a0, sp.')
  throw new AsmError(`"${tok.trim()}" is not a register (needed for ${role}).`, 'Use x0–x31 or ABI names like zero, ra, sp, gp, t0–t6, s0–s11, a0–a7.')
}

const isReg = (tok: string) => tok.trim().toLowerCase() in REG_LOOKUP

/** RARS (and GNU as) accept a 12-bit immediate written as its 32-bit pattern: 0xFFFFF800 means -2048. */
function imm12(v: number): number {
  return v >= 0x80000000 && v <= 0xffffffff ? v - 0x100000000 : v
}

function checkRange(v: number, lo: number, hi: number, what: string, hint?: string) {
  if (!Number.isInteger(v) || v < lo || v > hi) throw new AsmError(`${what} ${v} is out of range (${lo} to ${hi}).`, hint)
}

const IMM12_HINT = 'A 12-bit immediate holds −2048 to 2047. For bigger constants use li, which builds the value with lui + addi.'

/** Parse "imm(rs)", "(rs)" or "%lo(sym)(rs)". */
function parseMem(tok: string, ctx: EvalCtx): { imm: number; rs1: number } | null {
  const m = /^(.*)\(\s*([A-Za-z][\w]*)\s*\)$/.exec(tok.trim())
  if (!m || !isReg(m[2])) return null
  const imm = m[1].trim() === '' ? 0 : imm12(evalExpr(m[1], ctx))
  checkRange(imm, -2048, 2047, 'Offset', IMM12_HINT)
  return { imm, rs1: regNum(m[2], 'the base address') }
}

// ---------------------------------------------------------------- statements

interface Stmt {
  line: number
  section: 'text' | 'data'
  addr: number
  size: number
  mnemonic: string
  ops: string[]
  body: string
}

interface Real { name: string; rd?: number; rs1?: number; rs2?: number; imm?: number; target?: number }

const fits12 = (v: number) => v >= -2048 && v <= 2047

/** How many real instructions `li` needs for a constant. */
function liCount(v: number): number {
  if (fits12(v)) return 1
  return (u32(v) & 0xfff) === 0 && hiPart(v) === (u32(v) >>> 12) ? 1 : 2
}

/** Number of real instructions a text statement expands to (pass 1). */
function sizeOf(mn: string, ops: string[], constants: Record<string, number>): number {
  switch (mn) {
    case 'li': {
      if (ops.length !== 2) return 1
      try {
        return liCount(evalExpr(ops[1], { constants, labels: null }))
      } catch (e) {
        if (e instanceof NeedsLabel) throw new AsmError(`li needs a constant, but "${e.message}" is a label.`, `To load the address of a label, use la: la ${ops[0]}, ${e.message}`)
        throw e
      }
    }
    case 'la': case 'call': case 'tail': return 2
    case 'lb': case 'lh': case 'lw': case 'lbu': case 'lhu':
      return ops.length === 2 && !/\(\s*[A-Za-z]\w*\s*\)\s*$/.test(ops[1]) && parseNumber(ops[1]) === null ? 2 : 1
    case 'sb': case 'sh': case 'sw':
      return ops.length === 3 ? 2 : 1
    default: return 1
  }
}

function expect(ops: string[], n: number, syntax: string) {
  if (ops.length !== n) {
    if (ops.length === 1 && n > 1 && /\s/.test(ops[0])) throw new AsmError(`This needs ${n} operands separated by commas.`, `Write it as: ${syntax}`)
    throw new AsmError(`Expected ${n} operand${n === 1 ? '' : 's'}, but got ${ops.length}.`, `Write it as: ${syntax}`)
  }
}

function target(tok: string, pc: number, ctx: EvalCtx): number {
  const t = tok.trim()
  const n = parseNumber(t)
  if (n !== null) return u32(pc + n)
  return u32(evalExpr(t, ctx))
}

/** Turn one statement into real instructions. `pc` is the address of the first one. */
function expand(mn: string, ops: string[], pc: number, ctx: EvalCtx): Real[] {
  const pcrel = (sym: string, at: number) => {
    const off = u32(evalExpr(sym, ctx) - at) | 0
    return { hi: hiPart(off), lo: loPart(off) }
  }
  switch (mn) {
    // ---- pseudo-instructions
    case 'nop': expect(ops, 0, 'nop'); return [{ name: 'addi', rd: 0, rs1: 0, imm: 0 }]
    case 'li': {
      expect(ops, 2, 'li rd, constant')
      const rd = regNum(ops[0], 'rd')
      const v = evalExpr(ops[1], ctx)
      checkRange(v, -(2 ** 31), 2 ** 32 - 1, 'Constant', 'li loads a 32-bit value: −2147483648 to 4294967295.')
      if (fits12(v)) return [{ name: 'addi', rd, rs1: 0, imm: v }]
      const hi = hiPart(v)
      const lo = loPart(v)
      return liCount(v) === 1 ? [{ name: 'lui', rd, imm: hi }] : [{ name: 'lui', rd, imm: hi }, { name: 'addi', rd, rs1: rd, imm: lo }]
    }
    case 'la': {
      expect(ops, 2, 'la rd, label')
      const rd = regNum(ops[0], 'rd')
      const { hi, lo } = pcrel(ops[1], pc)
      return [{ name: 'auipc', rd, imm: hi }, { name: 'addi', rd, rs1: rd, imm: lo }]
    }
    case 'mv': expect(ops, 2, 'mv rd, rs'); return [{ name: 'addi', rd: regNum(ops[0], 'rd'), rs1: regNum(ops[1], 'rs'), imm: 0 }]
    case 'not': expect(ops, 2, 'not rd, rs'); return [{ name: 'xori', rd: regNum(ops[0], 'rd'), rs1: regNum(ops[1], 'rs'), imm: -1 }]
    case 'neg': expect(ops, 2, 'neg rd, rs'); return [{ name: 'sub', rd: regNum(ops[0], 'rd'), rs1: 0, rs2: regNum(ops[1], 'rs') }]
    case 'seqz': expect(ops, 2, 'seqz rd, rs'); return [{ name: 'sltiu', rd: regNum(ops[0], 'rd'), rs1: regNum(ops[1], 'rs'), imm: 1 }]
    case 'snez': expect(ops, 2, 'snez rd, rs'); return [{ name: 'sltu', rd: regNum(ops[0], 'rd'), rs1: 0, rs2: regNum(ops[1], 'rs') }]
    case 'sltz': expect(ops, 2, 'sltz rd, rs'); return [{ name: 'slt', rd: regNum(ops[0], 'rd'), rs1: regNum(ops[1], 'rs'), rs2: 0 }]
    case 'sgtz': expect(ops, 2, 'sgtz rd, rs'); return [{ name: 'slt', rd: regNum(ops[0], 'rd'), rs1: 0, rs2: regNum(ops[1], 'rs') }]
    case 'beqz': case 'bnez': case 'bgez': case 'bltz': {
      expect(ops, 2, `${mn} rs, label`)
      const rs = regNum(ops[0], 'rs')
      const name = { beqz: 'beq', bnez: 'bne', bgez: 'bge', bltz: 'blt' }[mn]!
      return [{ name, rs1: rs, rs2: 0, target: target(ops[1], pc, ctx) }]
    }
    case 'blez': case 'bgtz': {
      expect(ops, 2, `${mn} rs, label`)
      const rs = regNum(ops[0], 'rs')
      return [{ name: mn === 'blez' ? 'bge' : 'blt', rs1: 0, rs2: rs, target: target(ops[1], pc, ctx) }]
    }
    case 'bgt': case 'ble': case 'bgtu': case 'bleu': {
      expect(ops, 3, `${mn} rs1, rs2, label`)
      const name = { bgt: 'blt', ble: 'bge', bgtu: 'bltu', bleu: 'bgeu' }[mn]!
      return [{ name, rs1: regNum(ops[1], 'rs2'), rs2: regNum(ops[0], 'rs1'), target: target(ops[2], pc, ctx) }]
    }
    case 'j': expect(ops, 1, 'j label'); return [{ name: 'jal', rd: 0, target: target(ops[0], pc, ctx) }]
    case 'jr': expect(ops, 1, 'jr rs'); return [{ name: 'jalr', rd: 0, rs1: regNum(ops[0], 'rs'), imm: 0 }]
    case 'ret': expect(ops, 0, 'ret'); return [{ name: 'jalr', rd: 0, rs1: 1, imm: 0 }]
    case 'call': case 'tail': {
      expect(ops, 1, `${mn} label`)
      const { hi, lo } = pcrel(ops[0], pc)
      const tmp = mn === 'call' ? 1 : 6
      return [{ name: 'auipc', rd: tmp, imm: hi }, { name: 'jalr', rd: mn === 'call' ? 1 : 0, rs1: tmp, imm: lo }]
    }
  }

  const def = REAL_OPS[mn]
  if (!def) throw new AsmError('unknown')
  switch (def.t) {
    case 'R':
      expect(ops, 3, `${mn} rd, rs1, rs2`)
      if (!isReg(ops[2]) && /^[-+]?\d|^0x/i.test(ops[2].trim())) {
        const iname = mn + 'i'
        const hint = mn === 'sub' ? `There is no subi. Add the negative instead: addi ${ops[0]}, ${ops[1]}, ${-(parseNumber(ops[2]) ?? 0)}` : iname in REAL_OPS ? `To use a constant, write: ${iname} ${ops[0]}, ${ops[1]}, ${ops[2]}` : `There is no ${iname}. Load the constant into a register first with li.`
        throw new AsmError(`${mn} takes three registers, but the last operand is a number.`, hint)
      }
      return [{ name: mn, rd: regNum(ops[0], 'rd'), rs1: regNum(ops[1], 'rs1'), rs2: regNum(ops[2], 'rs2') }]
    case 'I': {
      expect(ops, 3, `${mn} rd, rs1, imm`)
      const rd = regNum(ops[0], 'rd')
      const rs1 = regNum(ops[1], 'rs1')
      if (isReg(ops[2])) throw new AsmError(`${mn} takes a constant as its last operand, not a register.`, `Use the register form: ${mn.slice(0, -1)} ${ops.join(', ')}`)
      const imm = imm12(evalExpr(ops[2], ctx))
      checkRange(imm, -2048, 2047, 'Immediate', IMM12_HINT)
      return [{ name: mn, rd, rs1, imm }]
    }
    case 'SH': {
      expect(ops, 3, `${mn} rd, rs1, shamt`)
      const imm = evalExpr(ops[2], ctx)
      checkRange(imm, 0, 31, 'Shift amount', 'A shift amount is 0 to 31 (5 bits).')
      return [{ name: mn, rd: regNum(ops[0], 'rd'), rs1: regNum(ops[1], 'rs1'), imm }]
    }
    case 'L': {
      expect(ops, 2, `${mn} rd, offset(rs1)`)
      const rd = regNum(ops[0], 'rd')
      const mem = parseMem(ops[1], ctx)
      if (mem) return [{ name: mn, rd, rs1: mem.rs1, imm: mem.imm }]
      if (parseNumber(ops[1]) !== null) throw new AsmError(`"${ops[1]}" is not a memory operand.`, `Write offset(base), for example ${mn} ${ops[0]}, ${ops[1]}(sp).`)
      // global load: lw rd, label  ->  auipc rd, hi ; lw rd, lo(rd)
      const { hi, lo } = pcrel(ops[1], pc)
      return [{ name: 'auipc', rd, imm: hi }, { name: mn, rd, rs1: rd, imm: lo }]
    }
    case 'S': {
      if (ops.length === 3) {
        // global store: sw rs, label, rt  ->  auipc rt, hi ; sw rs, lo(rt)
        const rs2 = regNum(ops[0], 'rs2 (the value)')
        const rt = regNum(ops[2], 'the temporary register')
        const { hi, lo } = pcrel(ops[1], pc)
        return [{ name: 'auipc', rd: rt, imm: hi }, { name: mn, rs1: rt, rs2, imm: lo }]
      }
      expect(ops, 2, `${mn} rs2, offset(rs1)`)
      const rs2 = regNum(ops[0], 'rs2 (the value to store)')
      const mem = parseMem(ops[1], ctx)
      if (!mem) throw new AsmError(`"${ops[1]}" is not a memory operand.`, `Write offset(base), for example ${mn} ${ops[0]}, 0(sp). To store to a label, give a temporary register: ${mn} ${ops[0]}, ${ops[1]}, t0`)
      return [{ name: mn, rs1: mem.rs1, rs2, imm: mem.imm }]
    }
    case 'B':
      expect(ops, 3, `${mn} rs1, rs2, label`)
      return [{ name: mn, rs1: regNum(ops[0], 'rs1'), rs2: regNum(ops[1], 'rs2'), target: target(ops[2], pc, ctx) }]
    case 'J':
      if (ops.length === 1) return [{ name: 'jal', rd: 1, target: target(ops[0], pc, ctx) }]
      expect(ops, 2, 'jal rd, label')
      return [{ name: 'jal', rd: regNum(ops[0], 'rd'), target: target(ops[1], pc, ctx) }]
    case 'JR': {
      if (ops.length === 1) return [{ name: 'jalr', rd: 1, rs1: regNum(ops[0], 'rs1'), imm: 0 }]
      if (ops.length === 2) {
        const rd = regNum(ops[0], 'rd')
        const mem = parseMem(ops[1], ctx)
        if (mem) return [{ name: 'jalr', rd, rs1: mem.rs1, imm: mem.imm }]
        return [{ name: 'jalr', rd, rs1: regNum(ops[1], 'rs1'), imm: 0 }]
      }
      expect(ops, 3, 'jalr rd, offset(rs1)')
      const imm = imm12(evalExpr(ops[2], ctx))
      checkRange(imm, -2048, 2047, 'Offset', IMM12_HINT)
      return [{ name: 'jalr', rd: regNum(ops[0], 'rd'), rs1: regNum(ops[1], 'rs1'), imm }]
    }
    case 'U': {
      expect(ops, 2, `${mn} rd, imm20`)
      const imm = evalExpr(ops[1], ctx)
      checkRange(imm, -0x80000, 0xfffff, 'Upper immediate', `${mn} takes a 20-bit value (0 to 0xFFFFF). It ends up in bits 31:12 of the register.`)
      return [{ name: mn, rd: regNum(ops[0], 'rd'), imm: imm & 0xfffff }]
    }
    case 'SYS':
      if (mn === 'fence') return [{ name: 'fence' }]
      expect(ops, 0, mn)
      return [{ name: mn }]
  }
}

function encodeReal(r: Real, pc: number): number {
  const d = REAL_OPS[r.name]
  switch (d.t) {
    case 'R': return encodeR(d.f7!, r.rs2!, r.rs1!, d.f3!, r.rd!, d.op)
    case 'I': case 'L': case 'JR': return encodeI(r.imm!, r.rs1!, d.f3!, r.rd!, d.op)
    case 'SH': return encodeI((d.f7! << 5) | r.imm!, r.rs1!, d.f3!, r.rd!, d.op)
    case 'S': return encodeS(r.imm!, r.rs2!, r.rs1!, d.f3!, d.op)
    case 'U': return encodeU(r.imm!, r.rd!, d.op)
    case 'SYS': return d.code!
    case 'B': {
      const off = (r.target! - pc) | 0
      if (off % 4 !== 0) throw new AsmError(`The branch target is ${off} bytes away, which is not a multiple of 4.`, 'Every instruction is 4 bytes long, so branches move in steps of 4.')
      checkRange(off, -4096, 4094, 'Branch offset', 'A branch can reach about ±4 KiB. For farther targets, branch over a j instruction.')
      return encodeB(off, r.rs2!, r.rs1!, d.f3!, d.op)
    }
    case 'J': {
      const off = (r.target! - pc) | 0
      if (off % 4 !== 0) throw new AsmError(`The jump target is ${off} bytes away, which is not a multiple of 4.`)
      checkRange(off, -1048576, 1048574, 'Jump offset', 'jal can reach about ±1 MiB. For farther targets use call (auipc + jalr).')
      return encodeJ(off, r.rd!, d.op)
    }
  }
}

// ---------------------------------------------------------------- assemble

export function assembleProgram(source: string, layout: Layout): Program {
  const rawLines = source.replace(/\r/g, '').split('\n')
  const lines: LineInfo[] = []
  const stmts: (Stmt | null)[] = []
  const labels: Record<string, Label> = {}
  const constants: Record<string, number> = {}
  let section: 'text' | 'data' = 'text'
  const pcs = { text: u32(layout.textBase), data: u32(layout.dataBase) }

  const align = (sec: 'text' | 'data', n: number) => { pcs[sec] = u32(Math.ceil(pcs[sec] / n) * n) }
  // Data labels wait for the next data directive, so they point at its (aligned) start.
  let pending: { label: Label; info: LineInfo }[] = []

  // ---------------- pass 1
  rawLines.forEach((raw, idx) => {
    const info: LineInfo = { line: idx + 1, raw, kind: 'empty', section }
    lines.push(info)
    stmts.push(null)
    try {
      let body = stripComment(raw).trim()
      // labels (several allowed)
      for (;;) {
        const m = /^([A-Za-z_.$][\w.$]*)\s*:(?!:)/.exec(body)
        if (!m || body.startsWith('.') && !/^\.[\w.$]+\s*:/.test(body)) break
        const name = m[1]
        if (name.toLowerCase() in REG_LOOKUP) throw new AsmError(`"${name}" is a register name and cannot be a label.`)
        if (name in REAL_OPS || PSEUDO_OPS.includes(name)) throw new AsmError(`"${name}" is an instruction name and cannot be a label.`)
        if (name in labels) throw new AsmError(`Label "${name}" is defined twice (first on line ${labels[name].line}).`, 'Each label can mark only one place.')
        // a label at the start of a .word etc. sits after that directive's alignment
        const rest = body.slice(m[0].length).trim()
        const dm = /^(\.\w+)/.exec(rest)
        if (section === 'data' && dm && (dm[1] === '.word' || dm[1] === '.dword')) align('data', 4)
        if (section === 'data' && dm && (dm[1] === '.half' || dm[1] === '.short')) align('data', 2)
        labels[name] = { name, addr: pcs[section], section, line: idx + 1 }
        if (section === 'data') pending.push({ label: labels[name], info })
        info.kind = 'label'
        info.addr = pcs[section]
        body = rest
      }
      if (body === '') return
      const mm = /^(\S+)\s*(.*)$/.exec(body)!
      const mn = mm[1].toLowerCase()
      const rest = mm[2]

      if (mn.startsWith('.')) {
        // ---- directives
        if (mn in SECTION_DIRECTIVES) { section = SECTION_DIRECTIVES[mn]; info.section = section; info.kind = 'directive'; pending = []; return }
        if (mn === '.section') {
          const s = rest.trim().split(/[\s,]/)[0]
          if (!(s in SECTION_DIRECTIVES)) throw new AsmError(`Unknown section ${s}.`, 'Use .text or .data.')
          section = SECTION_DIRECTIVES[s]; info.section = section; info.kind = 'directive'; return
        }
        if (IGNORED_DIRECTIVES.has(mn)) { info.kind = 'directive'; info.note = `${mn} is accepted but has no effect here.`; return }
        if (mn === '.equ' || mn === '.eqv' || mn === '.set') {
          const ops = splitOps(rest)
          expect(ops, 2, `${mn} NAME, value`)
          const name = ops[0]
          if (!/^[A-Za-z_][\w]*$/.test(name)) throw new AsmError(`"${name}" is not a valid constant name.`)
          try {
            constants[name] = evalExpr(ops[1], { constants, labels: null })
          } catch (e) {
            if (e instanceof NeedsLabel) throw new AsmError(`${mn} needs a constant value, but "${e.message}" is not defined yet.`, 'Define constants before using them, and do not use labels in .equ.')
            throw e
          }
          info.kind = 'directive'
          info.note = `${name} = ${constants[name]}`
          return
        }
        if (!DATA_DIRECTIVES.has(mn)) throw new AsmError(`Unknown directive ${mn}.`, 'Supported: .text .data .word .half .byte .ascii .asciz .string .space .align .equ')
        if (section === 'text') throw new AsmError(`${mn} puts data into memory, but this line is in the .text section.`, 'Put data after a .data line, and code after a .text line.')
        info.section = 'data'
        const ops = rest.trim() === '' ? [] : splitOps(rest)
        let size = 0
        switch (mn) {
          case '.word': align('data', 4); size = 4 * ops.length; break
          case '.dword': throw new AsmError('.dword is for 64-bit values, which RV32 does not have.', 'Use two .word values instead.')
          case '.half': case '.short': align('data', 2); size = 2 * ops.length; break
          case '.byte': size = ops.length; break
          case '.ascii': size = ops.reduce((n, o) => n + parseString(o).length, 0); break
          case '.asciz': case '.string': size = ops.reduce((n, o) => n + parseString(o).length + 1, 0); break
          case '.space': case '.zero': {
            expect(ops, 1, `${mn} bytes`)
            size = evalExpr(ops[0], { constants, labels: null })
            checkRange(size, 0, 1 << 20, 'Size')
            break
          }
          case '.align': case '.balign': {
            expect(ops, 1, `${mn} n`)
            const n = evalExpr(ops[0], { constants, labels: null })
            if (mn === '.align') { checkRange(n, 0, 12, '.align'); align('data', 2 ** n) }
            else { if (n <= 0 || (n & (n - 1)) !== 0) throw new AsmError('.balign needs a power of two.'); align('data', n) }
            info.kind = 'directive'
            info.addr = pcs.data
            return
          }
        }
        if (ops.length === 0) throw new AsmError(`${mn} needs at least one value.`)
        for (const p of pending) { p.label.addr = pcs.data; if (p.info !== info) p.info.addr = pcs.data }
        pending = []
        stmts[idx] = { line: idx + 1, section: 'data', addr: pcs.data, size, mnemonic: mn, ops, body }
        info.kind = 'data'
        info.addr = pcs.data
        info.size = size
        pcs.data = u32(pcs.data + size)
        return
      }

      // ---- instructions
      if (section === 'data') throw new AsmError('This looks like an instruction, but it is in the .data section.', 'Put code after a .text line.')
      if (mn in NOT_SUPPORTED) throw new AsmError(`${mn} is a real RISC-V instruction, but this simulator cannot run it.`, NOT_SUPPORTED[mn])
      if (!(mn in REAL_OPS) && !PSEUDO_OPS.includes(mn)) {
        const all = [...Object.keys(REAL_OPS), ...PSEUDO_OPS]
        const close = all.find(n => n.startsWith(mn.slice(0, 2)) && Math.abs(n.length - mn.length) <= 1)
        throw new AsmError(`"${mm[1]}" is not a RISC-V instruction.`, close ? `Did you mean ${close}?` : 'See the reference panel for every supported instruction.')
      }
      if (mn.includes(',')) throw new AsmError(`"${mm[1]}" is not an instruction.`, 'Do not put a comma after the instruction name.')
      const ops = rest.trim() === '' ? [] : splitOps(rest)
      const n = sizeOf(mn, ops, constants)
      stmts[idx] = { line: idx + 1, section: 'text', addr: pcs.text, size: n * 4, mnemonic: mn, ops, body }
      info.kind = 'instr'
      info.section = 'text'
      info.addr = pcs.text
      info.size = n * 4
      pcs.text = u32(pcs.text + n * 4)
    } catch (e) {
      info.kind = 'error'
      info.error = e instanceof AsmError ? { message: e.message, hint: e.hint } : { message: 'Could not understand this line.' }
    }
  })

  // ---------------- pass 2
  const ctx: EvalCtx = { constants, labels }
  const text: TextWord[] = []
  const data = new Map<number, number>()
  const putBytes = (addr: number, bytes: number[]) => bytes.forEach((b, i) => data.set(u32(addr + i), b & 0xff))

  stmts.forEach((st, idx) => {
    if (!st) return
    const info = lines[idx]
    try {
      if (st.section === 'text') {
        const reals = expand(st.mnemonic, st.ops, st.addr, ctx)
        if (reals.length * 4 !== st.size) throw new AsmError('Internal size mismatch.')
        const isPseudo = !(st.mnemonic in REAL_OPS) || reals.length > 1 || reals[0].name !== st.mnemonic
        info.words = reals.map((r, i) => {
          const pc = u32(st.addr + 4 * i)
          const code = encodeReal(r, pc)
          return { addr: pc, code, line: st.line, basic: disasm(decode(code)), source: st.body, pseudo: isPseudo ? st.mnemonic : undefined, part: i, parts: reals.length }
        })
        text.push(...info.words)
        if (isPseudo) info.note = `${st.mnemonic} is a pseudo-instruction. It becomes: ${info.words.map(w => w.basic).join('  ;  ')}`
      } else {
        const bytes: number[] = []
        const val = (o: string) => evalExpr(o, ctx)
        switch (st.mnemonic) {
          case '.word':
            for (const o of st.ops) {
              const v = val(o)
              checkRange(v, -(2 ** 31), 2 ** 32 - 1, '.word value')
              const x = u32(v)
              bytes.push(x & 0xff, (x >>> 8) & 0xff, (x >>> 16) & 0xff, x >>> 24)
            }
            break
          case '.half': case '.short':
            for (const o of st.ops) {
              const v = val(o)
              checkRange(v, -32768, 65535, '.half value', 'A half-word is 16 bits: −32768 to 65535.')
              bytes.push(v & 0xff, (v >> 8) & 0xff)
            }
            break
          case '.byte':
            for (const o of st.ops) {
              const v = val(o)
              checkRange(v, -128, 255, '.byte value', 'A byte is 8 bits: −128 to 255.')
              bytes.push(v & 0xff)
            }
            break
          case '.ascii': for (const o of st.ops) bytes.push(...parseString(o)); break
          case '.asciz': case '.string': for (const o of st.ops) bytes.push(...parseString(o), 0); break
          case '.space': case '.zero': for (let i = 0; i < st.size; i++) bytes.push(0); break
        }
        putBytes(st.addr, bytes)
        info.dataBytes = bytes
      }
    } catch (e) {
      info.kind = 'error'
      info.words = undefined
      info.error = e instanceof AsmError && e.message !== 'unknown' ? { message: e.message, hint: e.hint } : { message: 'Could not understand this line.' }
    }
  })

  // layout sanity checks (reported on the first line of the offending section)
  const textEnd = pcs.text
  const dataEnd = pcs.data
  const overlap = (a0: number, a1: number, b0: number, b1: number) => a0 < b1 && b0 < a1
  if (text.length && dataEnd > layout.dataBase && overlap(layout.textBase, textEnd, layout.dataBase, dataEnd)) {
    const first = lines.find(l => l.kind === 'instr')
    if (first && first.kind !== 'error') { first.kind = 'error'; first.error = { message: 'The .text and .data sections overlap in memory.', hint: 'Move the data base address further away in the Memory layout settings.' } }
  }

  const errorCount = lines.filter(l => l.kind === 'error').length
  const main = labels.main && labels.main.section === 'text' ? labels.main.addr : undefined
  return {
    ok: errorCount === 0 && text.length > 0,
    layout, lines, text, textEnd, data, dataEnd, labels, constants,
    entry: main ?? u32(layout.textBase),
    errorCount,
  }
}
