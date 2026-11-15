import assert from 'node:assert/strict'
import { decode } from '../src/lib/asm/decode.ts'
import { assembleProgram } from '../src/lib/asm/assembler.ts'
import { fieldsFor, immInfoFor, invalidReason, listingToSource, parseWords, pseudoOf, reconstruct, formatReal } from '../src/lib/asm/translate.ts'
import { chunkBits, hex32 } from '../src/lib/riscv.ts'

// ---- parsing words
const pw = parseWords('0x00500513\n00500513\n500513\n0000 0000 0101 0000 0000 0101 0001 0011\n0b00000000010100000000010100010011\n0x00400000: 0x00500513  # comment\n\nhello\n0x123456789\n0b1010')
assert.deepEqual(pw.slice(0, 6).map(l => l.word), [0x00500513, 0x00500513, 0x00500513, 0x00500513, 0x00500513, 0x00500513])
assert.equal(pw[6].word, undefined); assert.equal(pw[6].error, undefined)          // blank line
assert.match(pw[7].error!, /not a machine word/)
assert.match(pw[8].error!, /at most 8/)
assert.match(pw[9].error!, /exactly 32 bits/)

// ---- invalid words are explained
assert.match(invalidReason(0x00004501), /compressed/)                 // c.li
assert.match(invalidReason(0x00052007), /floating-point/)             // flw
assert.match(invalidReason(0x34011073), /CSR/)                        // csrrw
assert.match(invalidReason(0x0004b503), /RV64/)                       // ld
assert.match(invalidReason(0x0000001b), /RV64/)                       // addiw
assert.match(invalidReason(0x42000033), /funct7/)                     // add with a bad funct7
assert.match(invalidReason(0x40001013), /0000000/)                    // slli with funct7 set
assert.equal(decode(0x42000033).valid, false)

// ---- pseudo-instructions are recognised
const P = (src: string) => { const d = decode(assembleProgram(src, { textBase: 0, dataBase: 0x100000, stackPointer: 0, globalPointer: 0 }).text[0].code); return pseudoOf(d, 'abi', 0) }
assert.equal(P('addi x0, x0, 0'), 'nop')
assert.equal(P('addi a0, x0, 42'), 'li a0, 42')
assert.equal(P('addi a0, a1, 0'), 'mv a0, a1')
assert.equal(P('jalr x0, 0(ra)'), 'ret')
assert.equal(P('jal x0, 8'), 'j 8')
assert.equal(P('beq t0, x0, -4'), 'beqz t0, -4')
assert.equal(P('blt x0, t0, 4'), 'bgtz t0, 4')
assert.equal(P('xori t0, t1, -1'), 'not t0, t1')
assert.equal(P('sub t0, x0, t1'), 'neg t0, t1')
assert.equal(P('add t0, t1, t2'), null)

// ---- fields always cover all 32 bits; immediate chunks agree with the word
for (const w of [0x00500513, 0xFFC4A303, 0x0064A423, 0xFE420AE3, 0x8CDEFAB7, 0x7F8A60EF, 0x4082D413, 0x00000073, 0x00100073, 0x0FF0000F, 0x42000033, 0xFFFFFFFF, 0x00000000]) {
  const d = decode(w)
  const fs = fieldsFor(w, d)
  assert.equal(fs.map(f => f.bits).join(''), w.toString(2).padStart(32, '0'), hex32(w))
  const info = immInfoFor(d)
  if (info) for (const c of info.chunks) assert.equal(chunkBits(info, c), w.toString(2).padStart(32, '0').slice(31 - c.instrHi, 32 - c.instrLo), hex32(w))
}

// ---- reconstruct: labels for targets inside the block
const words = [0xFFC4A303, 0x0064A423, 0x0062E233, 0xFE420AE3] // textbook program, beq back to the start
let lst = reconstruct(words, 0x1000, 'x', false)
assert.deepEqual(lst.map(l => l.text), ['L1:', 'lw x6, -4(x9)', 'sw x6, 8(x9)', 'or x4, x5, x6', 'beq x4, x4, L1'])
lst = reconstruct([0x00008067, 0x00000013, 0xFE000EE3], 0x400000, 'abi', true)
assert.deepEqual(lst.map(l => l.text), ['ret', 'L1:', 'nop', 'beqz zero, L1'])
assert.equal(formatReal(decode(0x00000463), 'x', 0x100), 'beq x0, x0, 8')

// ---- round trip property: random valid words -> program text -> assembler -> the same words
let seed = 99
const R = () => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return seed / 4294967296 }
const OPS = [0x33, 0x13, 0x03, 0x23, 0x63, 0x6f, 0x67, 0x37, 0x17]
let checked = 0
for (let n = 0; n < 1500; n++) {
  const len = 1 + Math.floor(R() * 10)
  const ws: number[] = []
  while (ws.length < len) {
    let w = ((Math.floor(R() * 4294967296) & ~0x7f) | OPS[Math.floor(R() * OPS.length)]) >>> 0
    let d = decode(w)
    if (!d.valid) continue
    // keep some branches/jumps pointing inside the block so labels get exercised
    if ((d.fmt === 'B' || d.name === 'jal') && R() < 0.6) {
      const off = 4 * (Math.floor(R() * len) - ws.length)
      if (d.fmt === 'B') w = assembleProgram(`${d.name} x${d.rs1}, x${d.rs2}, ${off}`, { textBase: 0, dataBase: 0x100000, stackPointer: 0, globalPointer: 0 }).text[0].code
      else w = assembleProgram(`jal x${d.rd}, ${off}`, { textBase: 0, dataBase: 0x100000, stackPointer: 0, globalPointer: 0 }).text[0].code
      d = decode(w)
    }
    if ((d.fmt === 'B' || d.fmt === 'J') && d.imm % 4 !== 0) continue
    ws.push(w)
  }
  for (const style of ['x', 'abi'] as const) {
    for (const ps of [false, true]) {
      const base = 0x00400000
      const src = listingToSource(reconstruct(ws, base, style, ps))
      const p = assembleProgram(src, { textBase: base, dataBase: 0x10010000, stackPointer: 0x7fffeffc, globalPointer: 0x10008000 })
      assert.ok(p.ok, `could not reassemble:\n${src}\n${JSON.stringify(p.lines.find(l => l.error))}`)
      assert.deepEqual(p.text.map(t => hex32(t.code)), ws.map(hex32), `round trip mismatch:\n${src}`)
      checked++
    }
  }
}

console.log(`all translator tests passed (${checked} round-trip programs)`)
