import assert from 'node:assert/strict'
import { assemble, hex32, immInfo, fieldsOf, chunkBits, EXT_ISA, PROGRAM_BASE } from '../src/lib/riscv.ts'
import { makeState, commit } from '../src/lib/cpu.ts'
import { evaluateExt, extendExt, aluExt } from '../src/lib/cpuExt.ts'

const asmx = (src: string) => assemble(src, PROGRAM_BASE, EXT_ISA)
const enc = (src: string) => {
  const r = asmx(src)
  assert.ok(r.ok, src + ' -> ' + JSON.stringify(r.lines.filter(l => l.error).map(l => l.error)))
  return r.program.map(p => hex32(p.code))
}
const err = (src: string) => {
  const e = asmx(src).lines.find(l => l.error)
  assert.ok(e, 'expected an error for: ' + src)
  return e!.error!
}

// Known encodings (H&H slides, GNU objdump)
assert.deepEqual(enc('lui x21, 0x8CDEF'), ['0x8CDEFAB7'])
assert.deepEqual(enc('ret'), ['0x00008067'])
assert.deepEqual(enc('jalr x0, 0(x1)'), ['0x00008067'])
assert.deepEqual(enc('jalr x0, x1, 0'), ['0x00008067'])
assert.deepEqual(enc('auipc x5, 0'), ['0x00000297'])
assert.deepEqual(enc('slli x5, x6, 4'), ['0x00431293'])
assert.deepEqual(enc('srai x8, x5, 8'), ['0x4082D413'])
assert.deepEqual(enc('xor x9, x5, x7'), ['0x0072C4B3'])
assert.deepEqual(enc('sltu x10, x5, x6'), ['0x0062B533'])
assert.deepEqual(enc('sra x5, x6, x7'), ['0x407352B3'])
assert.deepEqual(enc('bne x5, x6, 8'), ['0x00629463'])
assert.deepEqual(enc('bgeu x5, x6, -8'), ['0xFE62FCE3'])
assert.deepEqual(enc('add s2, s3, s4'), ['0x01498933'])        // base instructions still work
assert.deepEqual(enc('bgt x5, x6, 8'), enc('blt x6, x5, 8'))   // pseudo swaps operands
assert.deepEqual(enc('not x5, x6'), enc('xori x5, x6, -1'))

// Errors specific to the extended profile
assert.match(err('lb x1, 0(x2)').message, /cannot execute/)
assert.match(err('slli x1, x2, 32').message, /out of range/)
assert.match(err('lui x1, 0x100000').message, /20 bits/)
assert.match(err('li x5, 0x12345678').hint!, /lui x5, 0x12345 then addi x5, x5, 1656/)
assert.match(err('li x5, 0x12345FFF').hint!, /lui x5, 0x12346 then addi x5, x5, -1/)
assert.match(err('xor x1, x2, 5').hint!, /xori x1, x2, 5/)

// Immediate chunks agree with the encoded bits (incl. U-type offset and shamt)
for (const src of ['lui x1, 0xABCDE', 'auipc x2, 0x00001', 'slli x3, x4, 17', 'srai x3, x4, 31', 'jalr x1, -4(x5)', 'bltu x1, x2, -4096']) {
  const a = asmx(src).program[0]
  const info = immInfo(a)!
  const word = a.code.toString(2).padStart(32, '0')
  for (const c of info.chunks) assert.equal(chunkBits(info, c), word.slice(31 - c.instrHi, 32 - c.instrLo), src)
  assert.equal(fieldsOf(a).map(f => f.bits).join(''), word, src)
}

// Extend unit
assert.equal(extendExt(asmx('lui x1, 0xABCDE').program[0].code, 4), 0xABCDE000)
assert.equal(extendExt(asmx('srai x1, x2, 3').program[0].code, 0), 0x403)

// ALU flags
const f = (a: number, b: number, c: string) => aluExt(a, b, c).flags
assert.deepEqual(f(5, 5, '0001'), { n: 0, z: 1, c: 1, v: 0 })              // equal: Z, no borrow
assert.deepEqual(f(1, 2, '0001'), { n: 1, z: 0, c: 0, v: 0 })              // 1 < 2: borrow
assert.deepEqual(f(0x80000000, 1, '0001'), { n: 0, z: 0, c: 1, v: 1 })     // overflow
assert.equal(aluExt(0xFFFFFF00, 4, '1001').result, 0xFFFFFFF0)
assert.equal(aluExt(0xFFFFFF00, 4, '1000').result, 0x0FFFFFF0)
assert.equal(aluExt(1, 0x404, '0111').result, 16)                           // only SrcB[4:0] used

// Run whole programs to completion
function run(src: string, regs: Record<number, number> = {}, mem: Record<number, number> = {}, max = 200) {
  const prog = asmx(src).program
  const by = new Map(prog.map(p => [p.addr, p]))
  let st = makeState(PROGRAM_BASE, { regs, mem })
  let n = 0
  while (by.has(st.pc) && n++ < max) st = commit(st, evaluateExt(st, by.get(st.pc)!)).state
  return st
}

let st = run('lui x5, 0x12345\naddi x5, x5, 0x678\nauipc x6, 0\nslli x7, x5, 4\nsrai x8, x10, 4\nsrli x9, x10, 4\nxor x11, x5, x7\nsltu x12, x5, x10', { 10: -256 })
assert.equal(st.regs[5], 0x12345678)
assert.equal(st.regs[6], 0x1008)
assert.equal(st.regs[7], 0x23456780)
assert.equal(st.regs[8], 0xFFFFFFF0)
assert.equal(st.regs[9], 0x0FFFFFF0)
assert.equal(st.regs[11], (0x12345678 ^ 0x23456780) >>> 0)
assert.equal(st.regs[12], 1)

// branches: every condition, signed and unsigned
const cond = (op: string, a: number, b: number) => run(`${op} x1, x2, skip\naddi x3, x0, 1\nskip: nop`, { 1: a, 2: b }).regs[3] === 0
for (const [a, b] of [[5, 5], [1, 2], [2, 1], [-1, 1], [1, -1], [0x7fffffff, -1], [-2147483648, 1]]) {
  const sa = a | 0, sb = b | 0, ua = a >>> 0, ub = b >>> 0
  assert.equal(cond('beq', a, b), sa === sb, `beq ${a} ${b}`)
  assert.equal(cond('bne', a, b), sa !== sb, `bne ${a} ${b}`)
  assert.equal(cond('blt', a, b), sa < sb, `blt ${a} ${b}`)
  assert.equal(cond('bge', a, b), sa >= sb, `bge ${a} ${b}`)
  assert.equal(cond('bltu', a, b), ua < ub, `bltu ${a} ${b}`)
  assert.equal(cond('bgeu', a, b), ua >= ub, `bgeu ${a} ${b}`)
}

// function call and return
st = run('addi a0, x0, 21\njal ra, double\nsw a0, 0(s1)\njal x0, end\ndouble: add a0, a0, a0\njalr x0, 0(ra)\nend: nop', { 9: 0x2000 })
assert.equal(st.mem[0x2000], 42)
assert.equal(st.regs[1], 0x1008)

// jalr clears bit 0; control signals for the new kinds
let s = evaluateExt(makeState(0x1000, { regs: { 5: 0x1005 }, mem: {} }), asmx('jalr x1, 0(x5)').program[0])
assert.equal(s.PCSrc, '10'); assert.equal(s.pcNext, 0x1004); assert.equal(s.result, 0x1004)
s = evaluateExt(makeState(0x1000, { regs: {}, mem: {} }), asmx('lui x1, 1').program[0])
assert.equal(s.ResultSrc, '100'); assert.equal(s.result, 0x1000); assert.equal(s.PCSrc, '00')
s = evaluateExt(makeState(0x1000, { regs: {}, mem: {} }), asmx('auipc x1, 2').program[0])
assert.equal(s.ResultSrc, '011'); assert.equal(s.result, 0x3000)
// addi with a negative immediate must still add (op5 check)
s = evaluateExt(makeState(0x1000, { regs: { 6: 100 }, mem: {} }), asmx('addi x5, x6, -33').program[0])
assert.equal(s.ALUControl, '0000'); assert.equal(s.result, 67)

console.log('all extended tests passed')
