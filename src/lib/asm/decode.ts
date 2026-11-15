// RV32IM decoder / disassembler. The simulator executes from these decoded fields,
// so the encoder and decoder check each other.

import { ABI_NAMES, u32 } from '../riscv.ts'

export type DFmt = 'R' | 'I' | 'S' | 'B' | 'U' | 'J' | 'SYS'

export interface Decoded {
  valid: boolean
  name: string
  fmt: DFmt
  rd: number
  rs1: number
  rs2: number
  /** Sign-extended immediate. U-type: the 20-bit field (not shifted). Shifts: shamt. */
  imm: number
}

const sext = (v: number, bits: number) => (v << (32 - bits)) >> (32 - bits)

const R0 = ['add', 'sll', 'slt', 'sltu', 'xor', 'srl', 'or', 'and']
const RM = ['mul', 'mulh', 'mulhsu', 'mulhu', 'div', 'divu', 'rem', 'remu']
const IA: Record<number, string> = { 0: 'addi', 2: 'slti', 3: 'sltiu', 4: 'xori', 6: 'ori', 7: 'andi' }
const LD: Record<number, string> = { 0: 'lb', 1: 'lh', 2: 'lw', 4: 'lbu', 5: 'lhu' }
const ST: Record<number, string> = { 0: 'sb', 1: 'sh', 2: 'sw' }
const BR: Record<number, string> = { 0: 'beq', 1: 'bne', 4: 'blt', 5: 'bge', 6: 'bltu', 7: 'bgeu' }

export function decode(word: number): Decoded {
  const w = u32(word)
  const op = w & 0x7f
  const rd = (w >>> 7) & 31
  const f3 = (w >>> 12) & 7
  const rs1 = (w >>> 15) & 31
  const rs2 = (w >>> 20) & 31
  const f7 = w >>> 25
  const bad: Decoded = { valid: false, name: 'unknown', fmt: 'SYS', rd, rs1, rs2, imm: 0 }
  const iImm = sext(w >>> 20, 12)
  switch (op) {
    case 0x33: {
      const name = f7 === 0 ? R0[f3] : f7 === 0x20 ? (f3 === 0 ? 'sub' : f3 === 5 ? 'sra' : '') : f7 === 1 ? RM[f3] : ''
      return name ? { valid: true, name, fmt: 'R', rd, rs1, rs2, imm: 0 } : bad
    }
    case 0x13: {
      if (f3 === 1) return f7 === 0 ? { valid: true, name: 'slli', fmt: 'I', rd, rs1, rs2: 0, imm: rs2 } : bad
      if (f3 === 5) {
        if (f7 === 0) return { valid: true, name: 'srli', fmt: 'I', rd, rs1, rs2: 0, imm: rs2 }
        if (f7 === 0x20) return { valid: true, name: 'srai', fmt: 'I', rd, rs1, rs2: 0, imm: rs2 }
        return bad
      }
      return { valid: true, name: IA[f3], fmt: 'I', rd, rs1, rs2: 0, imm: iImm }
    }
    case 0x03: return LD[f3] ? { valid: true, name: LD[f3], fmt: 'I', rd, rs1, rs2: 0, imm: iImm } : bad
    case 0x23: return ST[f3] ? { valid: true, name: ST[f3], fmt: 'S', rd: 0, rs1, rs2, imm: sext(((w >>> 25) << 5) | rd, 12) } : bad
    case 0x63: {
      if (!BR[f3]) return bad
      const imm = sext((((w >>> 31) & 1) << 12) | (((w >>> 7) & 1) << 11) | (((w >>> 25) & 0x3f) << 5) | (((w >>> 8) & 0xf) << 1), 13)
      return { valid: true, name: BR[f3], fmt: 'B', rd: 0, rs1, rs2, imm }
    }
    case 0x6f: {
      const imm = sext((((w >>> 31) & 1) << 20) | (((w >>> 12) & 0xff) << 12) | (((w >>> 20) & 1) << 11) | (((w >>> 21) & 0x3ff) << 1), 21)
      return { valid: true, name: 'jal', fmt: 'J', rd, rs1: 0, rs2: 0, imm }
    }
    case 0x67: return f3 === 0 ? { valid: true, name: 'jalr', fmt: 'I', rd, rs1, rs2: 0, imm: iImm } : bad
    case 0x37: return { valid: true, name: 'lui', fmt: 'U', rd, rs1: 0, rs2: 0, imm: w >>> 12 }
    case 0x17: return { valid: true, name: 'auipc', fmt: 'U', rd, rs1: 0, rs2: 0, imm: w >>> 12 }
    case 0x73:
      if (w === 0x00000073) return { valid: true, name: 'ecall', fmt: 'SYS', rd: 0, rs1: 0, rs2: 0, imm: 0 }
      if (w === 0x00100073) return { valid: true, name: 'ebreak', fmt: 'SYS', rd: 0, rs1: 0, rs2: 0, imm: 0 }
      return bad
    case 0x0f: return { valid: true, name: 'fence', fmt: 'SYS', rd: 0, rs1: 0, rs2: 0, imm: 0 }
    default: return bad
  }
}

export type RegStyle = 'x' | 'abi'

export function disasm(d: Decoded, style: RegStyle = 'x'): string {
  if (!d.valid) return '(not an instruction)'
  const r = (n: number) => (style === 'abi' ? ABI_NAMES[n] : 'x' + n)
  const hx = (v: number) => '0x' + v.toString(16).toUpperCase()
  switch (d.fmt) {
    case 'R': return `${d.name} ${r(d.rd)}, ${r(d.rs1)}, ${r(d.rs2)}`
    case 'I':
      if (['lb', 'lh', 'lw', 'lbu', 'lhu'].includes(d.name) || d.name === 'jalr') return `${d.name} ${r(d.rd)}, ${d.imm}(${r(d.rs1)})`
      return `${d.name} ${r(d.rd)}, ${r(d.rs1)}, ${d.imm}`
    case 'S': return `${d.name} ${r(d.rs2)}, ${d.imm}(${r(d.rs1)})`
    case 'B': return `${d.name} ${r(d.rs1)}, ${r(d.rs2)}, ${d.imm}`
    case 'U': return `${d.name} ${r(d.rd)}, ${hx(d.imm)}`
    case 'J': return `jal ${r(d.rd)}, ${d.imm}`
    default: return d.name
  }
}
