import { u32 } from './riscv.ts'

/** 0x1000 — hex without leading zeros (used for addresses). */
export const hex = (v: number) => '0x' + u32(v).toString(16).toUpperCase()

/** Short form for wire badges: small numbers in decimal, everything else in hex. */
export function compact(v: number): string {
  const s = v | 0
  if (s >= -1024 && s <= 1024) return String(s).replace('-', '−')
  return hex(v)
}

export const signed = (v: number) => String(v | 0).replace('-', '−')

/** 1111 1111 1100 … groups of four from the right. */
export function nibbles(bits: string): string {
  const out: string[] = []
  for (let end = bits.length; end > 0; end -= 4) out.unshift(bits.slice(Math.max(0, end - 4), end))
  return out.join(' ')
}
