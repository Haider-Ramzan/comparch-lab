// Machine code translator: parse machine words, explain them field by field, spot pseudo-instructions,
// explain invalid words, and rebuild a readable program (with labels) from a list of words.

import type { Field, ImmChunk, ImmInfo } from '../riscv.ts'
import { ABI_NAMES, bitsOf, u32 } from '../riscv.ts'
import type { Decoded, RegStyle } from './decode.ts'
import { decode } from './decode.ts'
import { REAL_OPS } from './assembler.ts'

// ---------------------------------------------------------------- opcode and instruction tables

export interface OpcodeInfo { op: number; fmt: 'R' | 'I' | 'S' | 'B' | 'U' | 'J'; family: string }

export const OPCODES: OpcodeInfo[] = [
  { op: 0x33, fmt: 'R', family: 'register–register arithmetic (and multiply/divide)' },
  { op: 0x13, fmt: 'I', family: 'arithmetic with an immediate (and shifts)' },
  { op: 0x03, fmt: 'I', family: 'loads' },
  { op: 0x23, fmt: 'S', family: 'stores' },
  { op: 0x63, fmt: 'B', family: 'conditional branches' },
  { op: 0x6f, fmt: 'J', family: 'jal — jump and link' },
  { op: 0x67, fmt: 'I', family: 'jalr — jump and link register' },
  { op: 0x37, fmt: 'U', family: 'lui — load upper immediate' },
  { op: 0x17, fmt: 'U', family: 'auipc — add upper immediate to PC' },
  { op: 0x73, fmt: 'I', family: 'system — ecall, ebreak' },
  { op: 0x0f, fmt: 'I', family: 'fence — memory ordering' },
]
export const OPCODE_BY_VALUE = new Map(OPCODES.map(o => [o.op, o]))

export const MEANING: Record<string, string> = {
  add: 'rd = rs1 + rs2', sub: 'rd = rs1 − rs2', sll: 'rd = rs1 << rs2[4:0]', slt: 'rd = (rs1 < rs2) signed', sltu: 'rd = (rs1 < rs2) unsigned',
  xor: 'rd = rs1 ^ rs2', srl: 'rd = rs1 >> rs2[4:0] (zero fill)', sra: 'rd = rs1 >> rs2[4:0] (sign fill)', or: 'rd = rs1 | rs2', and: 'rd = rs1 & rs2',
  mul: 'rd = low 32 bits of rs1 × rs2', mulh: 'rd = high 32 bits of rs1 × rs2 (signed × signed)', mulhsu: 'rd = high 32 bits (signed × unsigned)', mulhu: 'rd = high 32 bits (unsigned × unsigned)',
  div: 'rd = rs1 ÷ rs2 (signed)', divu: 'rd = rs1 ÷ rs2 (unsigned)', rem: 'rd = rs1 mod rs2 (signed)', remu: 'rd = rs1 mod rs2 (unsigned)',
  addi: 'rd = rs1 + imm', slti: 'rd = (rs1 < imm) signed', sltiu: 'rd = (rs1 < imm) unsigned', xori: 'rd = rs1 ^ imm', ori: 'rd = rs1 | imm', andi: 'rd = rs1 & imm',
  slli: 'rd = rs1 << shamt', srli: 'rd = rs1 >> shamt (zero fill)', srai: 'rd = rs1 >> shamt (sign fill)',
  lb: 'rd = sign-extended byte at rs1 + imm', lh: 'rd = sign-extended half-word at rs1 + imm', lw: 'rd = word at rs1 + imm', lbu: 'rd = zero-extended byte at rs1 + imm', lhu: 'rd = zero-extended half-word at rs1 + imm',
  sb: 'byte at rs1 + imm = rs2', sh: 'half-word at rs1 + imm = rs2', sw: 'word at rs1 + imm = rs2',
  beq: 'if rs1 = rs2, PC = PC + offset', bne: 'if rs1 ≠ rs2, PC = PC + offset', blt: 'if rs1 < rs2 (signed), PC = PC + offset', bge: 'if rs1 ≥ rs2 (signed), PC = PC + offset',
  bltu: 'if rs1 < rs2 (unsigned), PC = PC + offset', bgeu: 'if rs1 ≥ rs2 (unsigned), PC = PC + offset',
  jal: 'rd = PC + 4; PC = PC + offset', jalr: 'rd = PC + 4; PC = (rs1 + imm) with bit 0 cleared',
  lui: 'rd = imm << 12', auipc: 'rd = PC + (imm << 12)',
  ecall: 'ask the environment (OS / simulator) for a service', ebreak: 'stop for the debugger', fence: 'order memory accesses',
}

/** Real instructions grouped by opcode, with their funct3 / funct7 (for the "find the instruction" step). */
export function instructionsFor(op: number): { name: string; f3?: number; f7?: number }[] {
  const out = Object.entries(REAL_OPS).filter(([, d]) => d.op === op).map(([name, d]) => ({ name, f3: d.f3, f7: d.t === 'R' || d.t === 'SH' ? d.f7 : undefined }))
  if (op === 0x73) return [{ name: 'ecall' }, { name: 'ebreak' }]
  return out
}

// ---------------------------------------------------------------- parsing machine words

export interface WordLine { line: number; raw: string; word?: number; error?: string }

/** One word per line: hex (with or without 0x, 1–8 digits) or 32 binary digits. Spaces and _ are ignored; "addr: word" uses the part after the colon. */
export function parseWords(text: string): WordLine[] {
  return text.replace(/\r/g, '').split('\n').map((raw, i) => {
    const res: WordLine = { line: i + 1, raw }
    let t = raw.replace(/(#|\/\/).*$/, '')
    if (t.includes(':')) t = t.slice(t.lastIndexOf(':') + 1)
    t = t.replace(/[\s_,]/g, '')
    if (t === '') return res
    if (/^0b[01]+$/i.test(t)) t = t.slice(2)
    if (/^[01]{32}$/.test(t)) { res.word = parseInt(t, 2) >>> 0; return res }
    if (/^0b?[01]+$/i.test(raw.trim()) && t.length !== 32) { res.error = `A binary word needs exactly 32 bits; this has ${t.length}.`; return res }
    const h = t.replace(/^0x/i, '')
    if (/^[0-9a-f]{1,8}$/i.test(h)) { res.word = parseInt(h, 16) >>> 0; return res }
    if (/^[0-9a-f]+$/i.test(h)) { res.error = `"${raw.trim()}" has ${h.length} hex digits — a 32-bit word has at most 8.`; return res }
    res.error = `"${raw.trim()}" is not a machine word. Write 8 hex digits (0x00500513) or 32 binary digits.`
    return res
  })
}

// ---------------------------------------------------------------- invalid words

export function invalidReason(word: number): string {
  const w = u32(word)
  if ((w & 3) !== 3) return 'The two lowest bits are not 11, so this is a 16-bit compressed instruction (C extension) or not an instruction at all. RV32IM instructions always end in 11.'
  const op = w & 0x7f
  const f3 = (w >>> 12) & 7
  const f7 = w >>> 25
  const opb = op.toString(2).padStart(7, '0')
  if ([0x07, 0x27, 0x43, 0x47, 0x4b, 0x4f, 0x53].includes(op)) return `Opcode ${opb} belongs to the floating-point extensions (F/D), which RV32IM does not include.`
  if (op === 0x2f) return `Opcode ${opb} is for atomic instructions (A extension), which RV32IM does not include.`
  if (op === 0x73) return w >>> 20 > 1 || f3 !== 0 ? `Opcode ${opb} with funct3 = ${f3.toString(2).padStart(3, '0')} is a CSR or privileged instruction (csrrw, mret, …). CSRs and exceptions are not included here.` : 'Opcode 1110011 with these fields is not ecall or ebreak.'
  if (op === 0x1b || op === 0x3b) return `Opcode ${opb} is for 64-bit "word" instructions (addiw, addw, …) — RV64 only.`
  const info = OPCODE_BY_VALUE.get(op)
  if (!info) return `Opcode ${opb} (${op}) is not used by any RV32IM instruction.`
  const f3b = f3.toString(2).padStart(3, '0')
  if (op === 0x03 && (f3 === 3 || f3 === 6)) return `funct3 = ${f3b} with the load opcode is ${f3 === 3 ? 'ld' : 'lwu'}, a 64-bit (RV64) load.`
  if (op === 0x23 && f3 === 3) return 'funct3 = 011 with the store opcode is sd, a 64-bit (RV64) store.'
  if (op === 0x33) return `No RV32IM instruction has opcode 0110011 with funct3 = ${f3b} and funct7 = ${f7.toString(2).padStart(7, '0')}. Only funct7 = 0000000, 0100000 (sub, sra) and 0000001 (multiply/divide) exist.`
  if (op === 0x13) return `With funct3 = ${f3b}, the top 7 bits must be ${f3 === 1 ? '0000000' : '0000000 (srli) or 0100000 (srai)'}, but they are ${f7.toString(2).padStart(7, '0')}.`
  return `No RV32IM instruction has opcode ${opb} with funct3 = ${f3b}.`
}

// ---------------------------------------------------------------- fields and immediates

export function fieldsFor(word: number, d: Decoded): Field[] {
  const f = (key: Field['key'], label: string, hi: number, lo: number, value: string): Field => ({ key, label, hi, lo, bits: bitsOf(word, hi, lo), value })
  const op = f('op', 'op', 6, 0, String(word & 0x7f))
  const rd = f('rd', 'rd', 11, 7, 'x' + ((word >>> 7) & 31))
  const f3 = f('funct3', 'funct3', 14, 12, String((word >>> 12) & 7))
  const rs1 = f('rs1', 'rs1', 19, 15, 'x' + ((word >>> 15) & 31))
  const rs2 = f('rs2', 'rs2', 24, 20, 'x' + ((word >>> 20) & 31))
  const fmt = d.valid ? d.fmt : OPCODE_BY_VALUE.get(word & 0x7f)?.fmt
  if (d.valid && d.fmt === 'SYS') {
    if (d.name === 'fence') return [f('imm', 'fm | pred | succ', 31, 20, ''), rs1, f3, rd, op]
    return [f('funct7', 'funct12', 31, 20, d.name === 'ecall' ? '0' : '1'), rs1, f3, rd, op]
  }
  if (d.valid && ['slli', 'srli', 'srai'].includes(d.name)) return [f('funct7', 'funct7', 31, 25, String(word >>> 25)), f('imm', 'shamt', 24, 20, String(d.imm)), rs1, f3, rd, op]
  switch (fmt) {
    case 'R': return [f('funct7', 'funct7', 31, 25, String(word >>> 25)), rs2, rs1, f3, rd, op]
    case 'I': return [f('imm', 'imm[11:0]', 31, 20, d.valid ? String(d.imm) : ''), rs1, f3, rd, op]
    case 'S': return [f('imm', 'imm[11:5]', 31, 25, ''), rs2, rs1, f3, f('imm', 'imm[4:0]', 11, 7, ''), op]
    case 'B': return [f('imm', 'imm[12]', 31, 31, ''), f('imm', 'imm[10:5]', 30, 25, ''), rs2, rs1, f3, f('imm', 'imm[4:1]', 11, 8, ''), f('imm', 'imm[11]', 7, 7, ''), op]
    case 'U': return [f('imm', 'imm[31:12]', 31, 12, d.valid ? '0x' + d.imm.toString(16).toUpperCase() : ''), rd, op]
    case 'J': return [f('imm', 'imm[20]', 31, 31, ''), f('imm', 'imm[10:1]', 30, 21, ''), f('imm', 'imm[11]', 20, 20, ''), f('imm', 'imm[19:12]', 19, 12, ''), rd, op]
    default: return [f('imm', 'rest of the word', 31, 7, ''), op]
  }
}

export function immInfoFor(d: Decoded): ImmInfo | null {
  if (!d.valid || d.fmt === 'R' || d.fmt === 'SYS') return null
  const mk = (width: number, chunks: ImmChunk[], implicitZero: boolean, offset = 0, unsigned = false): ImmInfo => {
    const mask = 2 ** width
    const v = d.imm
    const bits = (((v % mask) + mask) % mask).toString(2).padStart(width, '0')
    const min = unsigned ? 0 : -(2 ** (width - 1))
    return { width, offset, value: v, bits, chunks, implicitZero, unsigned, min, max: unsigned ? mask - 1 : -min - (implicitZero ? 2 : 1) }
  }
  if (['slli', 'srli', 'srai'].includes(d.name)) return mk(5, [{ immHi: 4, immLo: 0, instrHi: 24, instrLo: 20 }], false, 0, true)
  switch (d.fmt) {
    case 'I': return mk(12, [{ immHi: 11, immLo: 0, instrHi: 31, instrLo: 20 }], false)
    case 'S': return mk(12, [{ immHi: 11, immLo: 5, instrHi: 31, instrLo: 25 }, { immHi: 4, immLo: 0, instrHi: 11, instrLo: 7 }], false)
    case 'B': return mk(13, [{ immHi: 12, immLo: 12, instrHi: 31, instrLo: 31 }, { immHi: 11, immLo: 11, instrHi: 7, instrLo: 7 }, { immHi: 10, immLo: 5, instrHi: 30, instrLo: 25 }, { immHi: 4, immLo: 1, instrHi: 11, instrLo: 8 }], true)
    case 'U': return mk(20, [{ immHi: 31, immLo: 12, instrHi: 31, instrLo: 12 }], false, 12, true)
    case 'J': return mk(21, [{ immHi: 20, immLo: 20, instrHi: 31, instrLo: 31 }, { immHi: 19, immLo: 12, instrHi: 19, instrLo: 12 }, { immHi: 11, immLo: 11, instrHi: 20, instrLo: 20 }, { immHi: 10, immLo: 1, instrHi: 30, instrLo: 21 }], true)
  }
}

// ---------------------------------------------------------------- formatting, pseudo-instructions, programs

const reg = (n: number, style: RegStyle) => (style === 'abi' ? ABI_NAMES[n] : 'x' + n)
const hx = (v: number) => '0x' + u32(v).toString(16).toUpperCase()

/** Branch or jump target address, or null. */
export function targetOf(d: Decoded, addr: number): number | null {
  return d.valid && (d.fmt === 'B' || d.name === 'jal') ? u32(addr + d.imm) : null
}

type LabelFn = (target: number) => string | null

function tgt(d: Decoded, addr: number, label?: LabelFn): string {
  const t = targetOf(d, addr)!
  return label?.(t) ?? String(d.imm)
}

/** The real instruction as text; branches and jumps use labels when `label` names the target. */
export function formatReal(d: Decoded, style: RegStyle, addr: number, label?: LabelFn): string {
  if (!d.valid) return '(not an instruction)'
  const r = (n: number) => reg(n, style)
  switch (d.fmt) {
    case 'R': return `${d.name} ${r(d.rd)}, ${r(d.rs1)}, ${r(d.rs2)}`
    case 'I':
      if (['lb', 'lh', 'lw', 'lbu', 'lhu', 'jalr'].includes(d.name)) return `${d.name} ${r(d.rd)}, ${d.imm}(${r(d.rs1)})`
      return `${d.name} ${r(d.rd)}, ${r(d.rs1)}, ${d.imm}`
    case 'S': return `${d.name} ${r(d.rs2)}, ${d.imm}(${r(d.rs1)})`
    case 'B': return `${d.name} ${r(d.rs1)}, ${r(d.rs2)}, ${tgt(d, addr, label)}`
    case 'U': return `${d.name} ${r(d.rd)}, ${hx(d.imm)}`
    case 'J': return `jal ${r(d.rd)}, ${tgt(d, addr, label)}`
    default: return d.name
  }
}

/** The common pseudo-instruction this real instruction is, if any (one instruction only). */
export function pseudoOf(d: Decoded, style: RegStyle, addr: number, label?: LabelFn): string | null {
  if (!d.valid) return null
  const r = (n: number) => reg(n, style)
  const { name, rd, rs1, rs2, imm } = d
  switch (name) {
    case 'addi':
      if (rd === 0 && rs1 === 0 && imm === 0) return 'nop'
      if (rs1 === 0) return `li ${r(rd)}, ${imm}`
      if (imm === 0) return `mv ${r(rd)}, ${r(rs1)}`
      return null
    case 'xori': return imm === -1 ? `not ${r(rd)}, ${r(rs1)}` : null
    case 'sub': return rs1 === 0 ? `neg ${r(rd)}, ${r(rs2)}` : null
    case 'sltiu': return imm === 1 ? `seqz ${r(rd)}, ${r(rs1)}` : null
    case 'sltu': return rs1 === 0 ? `snez ${r(rd)}, ${r(rs2)}` : null
    case 'slt': return rs2 === 0 ? `sltz ${r(rd)}, ${r(rs1)}` : rs1 === 0 ? `sgtz ${r(rd)}, ${r(rs2)}` : null
    case 'beq': return rs2 === 0 ? `beqz ${r(rs1)}, ${tgt(d, addr, label)}` : null
    case 'bne': return rs2 === 0 ? `bnez ${r(rs1)}, ${tgt(d, addr, label)}` : null
    case 'blt': return rs2 === 0 ? `bltz ${r(rs1)}, ${tgt(d, addr, label)}` : rs1 === 0 ? `bgtz ${r(rs2)}, ${tgt(d, addr, label)}` : null
    case 'bge': return rs2 === 0 ? `bgez ${r(rs1)}, ${tgt(d, addr, label)}` : rs1 === 0 ? `blez ${r(rs2)}, ${tgt(d, addr, label)}` : null
    case 'jal': return rd === 0 ? `j ${tgt(d, addr, label)}` : rd === 1 ? `jal ${tgt(d, addr, label)}` : null
    case 'jalr':
      if (imm !== 0) return null
      if (rd === 0 && rs1 === 1) return 'ret'
      if (rd === 0) return `jr ${r(rs1)}`
      if (rd === 1) return `jalr ${r(rs1)}`
      return null
    default: return null
  }
}

export interface ListingLine { addr?: number; word?: number; label?: string; text: string; comment?: string; valid?: boolean }

/** Rebuild a program from consecutive words: labels for targets inside the block, optional pseudo-instructions. */
export function reconstruct(words: number[], base: number, style: RegStyle, usePseudo: boolean): ListingLine[] {
  const end = u32(base + 4 * words.length)
  const decoded = words.map(w => decode(w))
  const targets = new Set<number>()
  decoded.forEach((d, i) => {
    const t = targetOf(d, u32(base + 4 * i))
    if (t !== null && t >= base && t < end && (t - base) % 4 === 0) targets.add(t)
  })
  const names = new Map([...targets].sort((a, b) => a - b).map((t, i) => [t, `L${i + 1}`]))
  const label: LabelFn = t => names.get(t) ?? null
  const out: ListingLine[] = []
  decoded.forEach((d, i) => {
    const addr = u32(base + 4 * i)
    if (names.has(addr)) out.push({ label: names.get(addr), text: `${names.get(addr)}:` })
    if (!d.valid) {
      out.push({ addr, word: words[i], text: `# ${hx(words[i])} is not an RV32IM instruction`, valid: false })
      return
    }
    const real = formatReal(d, style, addr, label)
    const ps = usePseudo ? pseudoOf(d, style, addr, label) : null
    const t = targetOf(d, addr)
    const comment = t !== null && !names.has(t) ? `→ ${hx(t)}` : undefined
    out.push({ addr, word: words[i], text: ps ?? real, comment: ps ? real + (comment ? `  ${comment}` : '') : comment, valid: true })
  })
  return out
}

/** Listing as assembler source (labels, instructions, comments). */
export function listingToSource(lines: ListingLine[]): string {
  return lines.map(l => (l.label ? l.text : `        ${l.text}${l.comment ? `    # ${l.comment}` : ''}`)).join('\n')
}
