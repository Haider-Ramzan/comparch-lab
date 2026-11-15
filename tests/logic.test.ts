import assert from 'node:assert/strict'
import { assemble, hex32, immInfo, fieldsOf } from '../src/lib/riscv.ts'
import { evaluate, commit, makeState, extend } from '../src/lib/cpu.ts'

const enc = (src: string) => {
  const r = assemble(src)
  assert.ok(r.ok, src + ' -> ' + JSON.stringify(r.lines.filter(l => l.error).map(l => l.error)))
  return r.program.map(p => hex32(p.code))
}
const err = (src: string) => {
  const r = assemble(src)
  const e = r.lines.find(l => l.error)
  assert.ok(e, 'expected an error for: ' + src)
  return e!.error!
}

// Encodings from the Harris & Harris slides
assert.deepEqual(enc('add s2, s3, s4'), ['0x01498933'])
assert.deepEqual(enc('sub t0, t1, t2'), ['0x407302B3'])
assert.deepEqual(enc('addi s0, s1, 12'), ['0x00C48413'])
assert.deepEqual(enc('addi s2, t1, -14'), ['0xFF230913'])
assert.deepEqual(enc('lw t2, -6(s3)'), ['0xFFA9A383'])
assert.deepEqual(enc('sw t2, -6(s3)'), ['0xFE79AD23'])
assert.deepEqual(enc('beq s0, t5, 16'), ['0x01E40863'])
assert.deepEqual(enc('addi x5, x6, -33'), ['0xFDF30293'])
assert.deepEqual(enc('L7: lw x6, -4(x9)\nsw x6, 8(x9)\nor x4, x5, x6\nbeq x4, x4, L7'),
  ['0xFFC4A303', '0x0064A423', '0x0062E233', '0xFE420AE3'])
assert.deepEqual(enc('and x5, x6, x7'), ['0x007372B3'])
assert.deepEqual(enc('slt x5, x6, x7'), ['0x007322B3'])
// jal with 0xA67F8 offset -> 0x7F8A60EF
assert.deepEqual(enc('jal ra, 0xA67F8'), ['0x7F8A60EF'])
// pseudo
assert.deepEqual(enc('j 8'), enc('jal x0, 8'))
assert.deepEqual(enc('nop'), ['0x00000013'])
assert.deepEqual(enc('mv a0, a1'), enc('addi x10, x11, 0'))
// labels, comments, forward refs
const p = assemble('  addi x5, x0, 3 # c\nloop: beq x5, x0, done\n addi x5, x5, -1\n jal x0, loop\ndone:\n sw x5, 0(x0)')
assert.ok(p.ok)
assert.equal(p.program[1].imm, 12)
assert.equal(p.program[3].imm, -8)
assert.equal(p.labels.done, 0x1010)

// Errors
assert.match(err('add x1, x2').message, /needs 3 operands/)
assert.match(err('add x1, x2, x32').message, /x32 does not exist/)
assert.match(err('addi x1, x2, 5000').message, /does not fit in 12 bits/)
assert.match(err('addi x1, x2, 0xFFC').hint!, /-4/)
assert.match(err('jalr x1, x2, 0').message, /cannot execute/)
assert.match(err('lui x1, 5').message, /cannot execute/)
assert.match(err('bne x1, x2, 8').message, /cannot execute/)
assert.match(err('beq x1, x2, nowhere').message, /not defined/)
assert.match(err('beq x1, x2, 6').message, /multiple of 4/)
assert.match(err('foo x1').message, /not an instruction/)
assert.match(err('add x1, x2, 5').hint!, /addi x1, x2, 5/)
assert.match(err('sub x1, x2, 5').hint!, /addi x1, x2, -5/)
assert.match(err('lw x1, x2').message, /not a memory operand/)
assert.match(err('add x1,, x2').message, /comma/)
assert.match(err('a: nop\na: nop').message, /more than once/)
assert.match(err('add x1 x2 x3').message, /separated by commas/)

// Immediate info round trip through the Extend unit
for (const src of ['addi x1, x2, -33', 'sw x7, -6(x19)', 'beq x1, x2, -12', 'beq x1, x2, 4092', 'jal x1, 0xA67F8', 'jal x1, -1048576', 'lw x1, 2047(x2)']) {
  const a = assemble(src).program[0]
  const immSrc = { I: 0, S: 1, B: 2, J: 3, R: 0 }[a.def.fmt]
  assert.equal(extend(a.code, immSrc) | 0, a.imm, src)
  const info = immInfo(a)!
  // rebuild instruction bits from chunks and compare with the encoded word
  const word = a.code.toString(2).padStart(32, '0')
  for (const c of info.chunks) {
    const fromImm = info.bits.slice(info.width - 1 - c.immHi, info.width - c.immLo)
    const inInstr = word.slice(31 - c.instrHi, 32 - c.instrLo)
    assert.equal(fromImm, inInstr, src + JSON.stringify(c))
  }
  assert.equal(fieldsOf(a).reduce((n, f) => n + f.bits.length, 0), 32)
  assert.equal(fieldsOf(a).map(f => f.bits).join(''), word)
}

// Run the textbook program
const prog = assemble('L7: lw x6, -4(x9)\nsw x6, 8(x9)\nor x4, x5, x6\nbeq x4, x4, L7').program
let st = makeState(0x1000, { regs: { 5: 6, 9: 0x2004 }, mem: { 0x2000: 10 } })
let s = evaluate(st, prog[0])
assert.equal(s.aluResult, 0x2000); assert.equal(s.readData, 10); assert.equal(s.result, 10); assert.equal(s.ALUControl, '000')
st = commit(st, s).state
assert.equal(st.regs[6], 10); assert.equal(st.pc, 0x1004)
s = evaluate(st, prog[1]); assert.equal(s.aluResult, 0x200c); assert.equal(s.MemWrite, '1')
st = commit(st, s).state; assert.equal(st.mem[0x200c], 10)
s = evaluate(st, prog[2]); assert.equal(s.ALUControl, '011'); assert.equal(s.result, 14)
st = commit(st, s).state; assert.equal(st.regs[4], 14)
s = evaluate(st, prog[3]); assert.equal(s.zero, 1); assert.equal(s.PCSrc, 1); assert.equal(s.pcTarget, 0x1000); assert.equal(s.ALUControl, '001')
st = commit(st, s).state; assert.equal(st.pc, 0x1000)

// addi with negative imm must add, not subtract (op5 check); sub must subtract
const t2 = assemble('addi x5, x6, -33\nsub x7, x6, x5\nslt x8, x5, x6\njal x1, 8\nslti x9, x6, -1').program
st = makeState(0x1000, { regs: { 6: 100 }, mem: {} })
s = evaluate(st, t2[0]); assert.equal(s.ALUControl, '000'); assert.equal(s.result, 67); st = commit(st, s).state
s = evaluate(st, t2[1]); assert.equal(s.ALUControl, '001'); assert.equal(s.result, 33); st = commit(st, s).state
s = evaluate(st, t2[2]); assert.equal(s.ALUControl, '101'); assert.equal(s.result, 1); st = commit(st, s).state
s = evaluate(st, t2[3]); assert.equal(s.result, 0x1010); assert.equal(s.pcNext, 0x1014); assert.equal(s.PCSrc, 1)
const c = commit(st, s); assert.equal(c.state.regs[1], 0x1010)
s = evaluate(st, t2[4]); assert.equal(s.result, 0)
// x0 stays 0
st = makeState(0x1000, { regs: {}, mem: {} })
const z = assemble('addi x0, x0, 5').program[0]
const cz = commit(st, evaluate(st, z)); assert.equal(cz.state.regs[0], 0); assert.equal(cz.wroteX0, true)

console.log('all logic tests passed')
