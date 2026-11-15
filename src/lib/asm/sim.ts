// RV32IM instruction-set simulator with little-endian, byte-addressed memory,
// RARS-style environment calls, breakpoints and unlimited step-back.

import { u32 } from '../riscv.ts'
import type { Program, TextWord } from './assembler.ts'
import type { Decoded } from './decode.ts'
import { decode, disasm } from './decode.ts'

// ---------------------------------------------------------------- memory

const PAGE = 4096

export class Memory {
  private pages = new Map<number, Uint8Array>()

  readByte(addr: number): number {
    const a = u32(addr)
    const p = this.pages.get(Math.floor(a / PAGE))
    return p ? p[a % PAGE] : 0
  }

  writeByte(addr: number, v: number) {
    const a = u32(addr)
    const k = Math.floor(a / PAGE)
    let p = this.pages.get(k)
    if (!p) { p = new Uint8Array(PAGE); this.pages.set(k, p) }
    p[a % PAGE] = v & 0xff
  }

  /** Little endian: the lowest address holds the least significant byte. */
  read(addr: number, size: 1 | 2 | 4): number {
    let v = 0
    for (let i = size - 1; i >= 0; i--) v = v * 256 + this.readByte(addr + i)
    return v
  }

  write(addr: number, size: 1 | 2 | 4, value: number) {
    const x = u32(value)
    for (let i = 0; i < size; i++) this.writeByte(addr + i, (x >>> (8 * i)) & 0xff)
  }

  /** True if anything was ever written in this page. */
  hasPage(addr: number) { return this.pages.has(Math.floor(u32(addr) / PAGE)) }
}

// ---------------------------------------------------------------- environment calls

export interface EcallDef { a7: number; name: string; args: string; does: string }

export const ECALLS: EcallDef[] = [
  { a7: 1, name: 'PrintInt', args: 'a0 = integer', does: 'Print a0 as a signed decimal number.' },
  { a7: 4, name: 'PrintString', args: 'a0 = address', does: 'Print the zero-terminated string at a0.' },
  { a7: 5, name: 'ReadInt', args: '—', does: 'Read an integer from the input box into a0.' },
  { a7: 8, name: 'ReadString', args: 'a0 = buffer, a1 = size', does: 'Read one line of input (at most a1 − 1 characters) into the buffer, zero-terminated.' },
  { a7: 10, name: 'Exit', args: '—', does: 'Stop the program.' },
  { a7: 11, name: 'PrintChar', args: 'a0 = character', does: 'Print the low byte of a0 as a character.' },
  { a7: 12, name: 'ReadChar', args: '—', does: 'Read one character from the input box into a0.' },
  { a7: 34, name: 'PrintIntHex', args: 'a0 = integer', does: 'Print a0 as 8 hex digits, e.g. 0x0000002A.' },
  { a7: 35, name: 'PrintIntBinary', args: 'a0 = integer', does: 'Print a0 as 32 binary digits.' },
  { a7: 36, name: 'PrintIntUnsigned', args: 'a0 = integer', does: 'Print a0 as an unsigned decimal number.' },
  { a7: 64, name: 'Write', args: 'a0 = 1 (stdout), a1 = buffer, a2 = length', does: 'Print a2 bytes from the buffer (UTF-8). Returns the count in a0.' },
  { a7: 93, name: 'Exit2', args: 'a0 = exit code', does: 'Stop the program with exit code a0.' },
]

// ---------------------------------------------------------------- simulator

export type Status =
  | { kind: 'ready' }
  | { kind: 'paused'; reason: 'step' | 'breakpoint' | 'ebreak' | 'limit' }
  | { kind: 'exited'; code: number; how: string }
  | { kind: 'error'; message: string; hint?: string }

export interface Effect {
  pc: number
  word: TextWord | null
  basic: string
  regWrite?: { reg: number; old: number; value: number }
  memWrite?: { addr: number; size: number; old: number; value: number }
  memRead?: { addr: number; size: number; value: number }
  output?: string
  jumped?: { from: number; to: number }
}

interface Undo {
  pc: number
  reg?: [number, number]
  bytes: [number, number][]
  consoleLen: number
  inputPos: number
  status: Status
}

const MAX_HISTORY = 200000

export class Simulator {
  pc = 0
  regs = new Array<number>(32).fill(0)
  mem = new Memory()
  console = ''
  input = ''
  inputPos = 0
  status: Status = { kind: 'ready' }
  steps = 0
  last: Effect | null = null
  breakpoints = new Set<number>()
  /** Lowest address the stack pointer has reached (for the stack view). */
  stackLow = 0
  readonly byAddr: Map<number, TextWord>
  readonly program: Program
  private history: Undo[] = []

  constructor(program: Program) {
    this.program = program
    this.byAddr = new Map(program.text.map(w => [w.addr, w]))
    this.reset()
  }

  reset() {
    const p = this.program
    this.mem = new Memory()
    for (const w of p.text) this.mem.write(w.addr, 4, w.code)
    for (const [a, b] of p.data) this.mem.writeByte(a, b)
    this.regs = new Array<number>(32).fill(0)
    this.regs[2] = u32(p.layout.stackPointer)
    this.regs[3] = u32(p.layout.globalPointer)
    this.pc = p.entry
    this.console = ''
    this.inputPos = 0
    this.status = { kind: 'ready' }
    this.steps = 0
    this.last = null
    this.history = []
    this.stackLow = this.regs[2]
  }

  get canUndo() { return this.history.length > 0 }
  get done() { return this.status.kind === 'exited' || this.status.kind === 'error' }
  get textRange() { return [this.program.layout.textBase, this.program.textEnd] as const }

  // ---- one instruction
  step(): Effect | null {
    if (this.done) return null
    const undo: Undo = { pc: this.pc, bytes: [], consoleLen: this.console.length, inputPos: this.inputPos, status: this.status }
    const pc = this.pc
    const [t0, t1] = this.textRange
    if (pc % 4 !== 0) return this.fail(undo, `The PC (0x${pc.toString(16)}) is not a multiple of 4.`, 'Instructions are 4 bytes and must start at a multiple of 4.')
    const code = this.mem.read(pc, 4)
    if ((pc < t0 || pc >= t1) && code === 0) {
      if (pc === t1) return this.exit(undo, 0, 'The program ran past its last instruction.')
      if (pc === 0 && this.program.labels.main) return this.exit(undo, this.regs[10] | 0, 'main returned (jumped to ra = 0).')
      return this.fail(undo, `The PC jumped to 0x${pc.toString(16).toUpperCase()}, where there is no code.`, 'Check jump targets and the value in ra before ret.')
    }
    const d = decode(code)
    const word = this.byAddr.get(pc) ?? null
    if (!d.valid) return this.fail(undo, `The word at 0x${pc.toString(16).toUpperCase()} (0x${code.toString(16).padStart(8, '0')}) is not a valid instruction.`, 'Did the program overwrite its own code?')

    const eff: Effect = { pc, word, basic: disasm(d) }
    let next = u32(pc + 4)
    const x = this.regs
    const rs1 = x[d.rs1]
    const rs2 = x[d.rs2]
    const s1 = rs1 | 0
    const s2 = rs2 | 0
    let rdVal: number | null = null

    const load = (size: 1 | 2 | 4, signed: boolean): number | null => {
      const addr = u32(rs1 + d.imm)
      if (addr % size !== 0) { this.fail(undo, `${d.name} at address 0x${addr.toString(16).toUpperCase()} is not aligned.`, `A ${size === 4 ? 'word' : 'half-word'} must start at a multiple of ${size}.`); return null }
      let v = this.mem.read(addr, size)
      if (signed && size < 4) v = (v << (32 - 8 * size)) >> (32 - 8 * size)
      eff.memRead = { addr, size, value: u32(v) }
      return u32(v)
    }
    const store = (size: 1 | 2 | 4): boolean => {
      const addr = u32(rs1 + d.imm)
      if (addr % size !== 0) { this.fail(undo, `${d.name} at address 0x${addr.toString(16).toUpperCase()} is not aligned.`, `A ${size === 4 ? 'word' : 'half-word'} must start at a multiple of ${size}.`); return false }
      const old = this.mem.read(addr, size)
      for (let i = 0; i < size; i++) undo.bytes.push([u32(addr + i), this.mem.readByte(addr + i)])
      const value = size === 4 ? u32(rs2) : rs2 & (size === 2 ? 0xffff : 0xff)
      this.mem.write(addr, size, value)
      eff.memWrite = { addr, size, old, value }
      return true
    }

    switch (d.name) {
      case 'add': rdVal = rs1 + rs2; break
      case 'sub': rdVal = rs1 - rs2; break
      case 'sll': rdVal = rs1 << (rs2 & 31); break
      case 'slt': rdVal = s1 < s2 ? 1 : 0; break
      case 'sltu': rdVal = rs1 < rs2 ? 1 : 0; break
      case 'xor': rdVal = rs1 ^ rs2; break
      case 'srl': rdVal = rs1 >>> (rs2 & 31); break
      case 'sra': rdVal = s1 >> (rs2 & 31); break
      case 'or': rdVal = rs1 | rs2; break
      case 'and': rdVal = rs1 & rs2; break
      case 'mul': rdVal = Math.imul(s1, s2); break
      case 'mulh': rdVal = Number((BigInt(s1) * BigInt(s2)) >> 32n & 0xffffffffn); break
      case 'mulhsu': rdVal = Number((BigInt(s1) * BigInt(rs2)) >> 32n & 0xffffffffn); break
      case 'mulhu': rdVal = Number((BigInt(rs1) * BigInt(rs2)) >> 32n & 0xffffffffn); break
      // RISC-V never traps on division: x/0 gives -1 (all ones) and remainder x.
      case 'div': rdVal = s2 === 0 ? -1 : s1 === -2147483648 && s2 === -1 ? s1 : Number(BigInt(s1) / BigInt(s2)); break
      case 'divu': rdVal = rs2 === 0 ? 0xffffffff : Number(BigInt(rs1) / BigInt(rs2)); break
      case 'rem': rdVal = s2 === 0 ? s1 : s1 === -2147483648 && s2 === -1 ? 0 : Number(BigInt(s1) % BigInt(s2)); break
      case 'remu': rdVal = rs2 === 0 ? rs1 : Number(BigInt(rs1) % BigInt(rs2)); break
      case 'addi': rdVal = rs1 + d.imm; break
      case 'slti': rdVal = s1 < d.imm ? 1 : 0; break
      case 'sltiu': rdVal = rs1 < u32(d.imm) ? 1 : 0; break
      case 'xori': rdVal = rs1 ^ d.imm; break
      case 'ori': rdVal = rs1 | d.imm; break
      case 'andi': rdVal = rs1 & d.imm; break
      case 'slli': rdVal = rs1 << d.imm; break
      case 'srli': rdVal = rs1 >>> d.imm; break
      case 'srai': rdVal = s1 >> d.imm; break
      case 'lb': rdVal = load(1, true); if (rdVal === null) return this.last; break
      case 'lh': rdVal = load(2, true); if (rdVal === null) return this.last; break
      case 'lw': rdVal = load(4, false); if (rdVal === null) return this.last; break
      case 'lbu': rdVal = load(1, false); if (rdVal === null) return this.last; break
      case 'lhu': rdVal = load(2, false); if (rdVal === null) return this.last; break
      case 'sb': if (!store(1)) return this.last; break
      case 'sh': if (!store(2)) return this.last; break
      case 'sw': if (!store(4)) return this.last; break
      case 'beq': if (rs1 === rs2) next = u32(pc + d.imm); break
      case 'bne': if (rs1 !== rs2) next = u32(pc + d.imm); break
      case 'blt': if (s1 < s2) next = u32(pc + d.imm); break
      case 'bge': if (s1 >= s2) next = u32(pc + d.imm); break
      case 'bltu': if (rs1 < rs2) next = u32(pc + d.imm); break
      case 'bgeu': if (rs1 >= rs2) next = u32(pc + d.imm); break
      case 'jal': rdVal = pc + 4; next = u32(pc + d.imm); break
      case 'jalr': rdVal = pc + 4; next = u32((rs1 + d.imm) & ~1); break
      case 'lui': rdVal = d.imm << 12; break
      case 'auipc': rdVal = pc + (d.imm << 12); break
      case 'fence': break
      case 'ebreak':
        this.commit(undo, eff, d, null, next)
        this.status = { kind: 'paused', reason: 'ebreak' }
        return eff
      case 'ecall': {
        const r = this.ecall(undo, eff)
        if (r === 'stop') return this.last
        break
      }
    }
    this.commit(undo, eff, d, rdVal, next)
    return eff
  }

  private commit(undo: Undo, eff: Effect, d: Decoded, rdVal: number | null, next: number) {
    if (rdVal !== null && d.rd !== 0) {
      const old = this.regs[d.rd]
      undo.reg = [d.rd, old]
      this.regs[d.rd] = u32(rdVal)
      eff.regWrite = { reg: d.rd, old, value: this.regs[d.rd] }
      if (d.rd === 2 && this.regs[2] < this.stackLow) this.stackLow = this.regs[2]
    }
    if (next !== u32(eff.pc + 4)) eff.jumped = { from: eff.pc, to: next }
    this.pc = next
    this.steps++
    if (this.status.kind === 'ready' || this.status.kind === 'paused') this.status = { kind: 'paused', reason: 'step' }
    this.pushUndo(undo)
    this.last = eff
  }

  private pushUndo(u: Undo) {
    this.history.push(u)
    if (this.history.length > MAX_HISTORY) this.history.shift()
  }

  private fail(undo: Undo, message: string, hint?: string): Effect | null {
    this.pushUndo(undo)
    this.status = { kind: 'error', message, hint }
    return this.last
  }

  private exit(undo: Undo, code: number, how: string): Effect | null {
    this.pushUndo(undo)
    this.status = { kind: 'exited', code, how }
    return this.last
  }

  private out(s: string, eff: Effect) {
    this.console += s
    eff.output = (eff.output ?? '') + s
  }

  private readToken(): string | null {
    const rest = this.input.slice(this.inputPos)
    const m = /^\s*(\S+)/.exec(rest)
    if (!m) return null
    this.inputPos += m[0].length
    return m[1]
  }

  private ecall(undo: Undo, eff: Effect): 'ok' | 'stop' {
    const a7 = this.regs[17]
    const a0 = this.regs[10]
    const setA0 = (v: number) => {
      undo.reg = [10, this.regs[10]]
      eff.regWrite = { reg: 10, old: this.regs[10], value: u32(v) }
      this.regs[10] = u32(v)
    }
    switch (a7) {
      case 1: this.out(String(a0 | 0), eff); break
      case 4: {
        const bytes: number[] = []
        for (let a = a0, n = 0; n < 100000; a++, n++) {
          const b = this.mem.readByte(a)
          if (b === 0) break
          bytes.push(b)
        }
        this.out(new TextDecoder().decode(new Uint8Array(bytes)), eff)
        break
      }
      case 64: {
        // Write(fd = a0, buffer = a1, length = a2): stdout (1) and stderr (2) both go to the console.
        const len = Math.max(0, Math.min(this.regs[12] | 0, 100000))
        const bytes = Array.from({ length: len }, (_, i) => this.mem.readByte(this.regs[11] + i))
        if (a0 === 1 || a0 === 2) this.out(new TextDecoder().decode(new Uint8Array(bytes)), eff)
        setA0(a0 === 1 || a0 === 2 ? len : -1)
        break
      }
      case 5: {
        const t = this.readToken()
        if (t === null || !/^[+-]?\d+$/.test(t)) {
          this.fail(undo, t === null ? 'ReadInt: the program wants a number, but the input box has no more input.' : `ReadInt: "${t}" is not an integer.`, 'Type the input in the Input box (one value per line or separated by spaces), then Reset and run again.')
          return 'stop'
        }
        setA0(parseInt(t, 10))
        break
      }
      case 8: {
        const size = this.regs[11] | 0
        const rest = this.input.slice(this.inputPos)
        const nl = rest.indexOf('\n')
        const lineText = nl === -1 ? rest : rest.slice(0, nl)
        this.inputPos += nl === -1 ? rest.length : nl + 1
        const s = lineText.slice(0, Math.max(0, size - 1))
        const bytes = [...s].map(c => c.charCodeAt(0) & 0xff)
        if (size > 0) bytes.push(0)
        bytes.forEach((b, i) => { undo.bytes.push([u32(a0 + i), this.mem.readByte(a0 + i)]); this.mem.writeByte(a0 + i, b) })
        if (bytes.length) eff.memWrite = { addr: a0, size: bytes.length, old: 0, value: 0 }
        break
      }
      case 10: this.commitEcallExit(undo, eff, 0, 'The program called Exit (a7 = 10).'); return 'stop'
      case 11: this.out(String.fromCharCode(a0 & 0xff), eff); break
      case 12: {
        if (this.inputPos >= this.input.length) {
          this.fail(undo, 'ReadChar: the input box has no more input.', 'Type the input in the Input box, then Reset and run again.')
          return 'stop'
        }
        setA0(this.input.charCodeAt(this.inputPos++) & 0xff)
        break
      }
      case 34: this.out('0x' + a0.toString(16).toUpperCase().padStart(8, '0'), eff); break
      case 35: this.out(a0.toString(2).padStart(32, '0'), eff); break
      case 36: this.out(String(a0), eff); break
      case 93: this.commitEcallExit(undo, eff, a0 | 0, `The program called Exit2 (a7 = 93) with code ${a0 | 0}.`); return 'stop'
      case 17: this.commitEcallExit(undo, eff, a0 | 0, `The program exited with code ${a0 | 0}.`); return 'stop'
      default:
        this.fail(undo, `ecall with a7 = ${a7 | 0} is not a known system call.`, 'See the system call table in the reference panel.')
        return 'stop'
    }
    return 'ok'
  }

  private commitEcallExit(undo: Undo, eff: Effect, code: number, how: string) {
    this.pc = u32(eff.pc + 4)
    this.steps++
    this.last = eff
    this.pushUndo(undo)
    this.status = { kind: 'exited', code, how }
  }

  undo(): boolean {
    const u = this.history.pop()
    if (!u) return false
    this.pc = u.pc
    if (u.reg) this.regs[u.reg[0]] = u.reg[1]
    for (let i = u.bytes.length - 1; i >= 0; i--) this.mem.writeByte(u.bytes[i][0], u.bytes[i][1])
    this.console = this.console.slice(0, u.consoleLen)
    this.inputPos = u.inputPos
    this.status = u.status.kind === 'ready' && this.history.length > 0 ? { kind: 'paused', reason: 'step' } : u.status
    if (this.steps > 0) this.steps--
    this.last = null
    return true
  }

  /** Run until exit, error, breakpoint, ebreak, or `limit` instructions. */
  run(limit = 500000): number {
    let n = 0
    if (this.done) return 0
    // Starting on a breakpoint: execute it first so Run makes progress.
    do {
      const before = this.status
      this.step()
      n++
      if (this.done || (this.status.kind === 'paused' && this.status.reason === 'ebreak' && before !== this.status)) break
      if (this.breakpoints.has(this.pc)) { this.status = { kind: 'paused', reason: 'breakpoint' }; break }
      if (n >= limit) { this.status = { kind: 'paused', reason: 'limit' }; break }
    } while (true)
    return n
  }
}
