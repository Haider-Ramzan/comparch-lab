import assert from 'node:assert/strict'
import { assembleProgram, LAYOUT_PRESETS } from '../src/lib/asm/assembler.ts'
import { Simulator } from '../src/lib/asm/sim.ts'
import { decode } from '../src/lib/asm/decode.ts'
import { ASM_EXAMPLES } from '../src/lib/asm/examples.ts'
import { hex32 } from '../src/lib/riscv.ts'

const RARS = LAYOUT_PRESETS.rars.layout
const asm = (src: string, layout = RARS) => assembleProgram(src, layout)
const codes = (src: string) => {
  const p = asm(src)
  assert.ok(p.ok, src + ' -> ' + JSON.stringify(p.lines.filter(l => l.error).map(l => [l.line, l.error])))
  return p.text.map(w => hex32(w.code))
}
const err = (src: string) => {
  const e = asm(src).lines.find(l => l.error)
  assert.ok(e, 'expected an error for: ' + src)
  return e!.error!
}
function run(src: string, input = '', layout = RARS) {
  const p = asm(src, layout)
  assert.ok(p.ok, JSON.stringify(p.lines.filter(l => l.error).map(l => [l.line, l.raw, l.error])))
  const sim = new Simulator(p)
  sim.input = input
  sim.run()
  return sim
}

// ---- encodings (known values from RARS / GNU as)
assert.deepEqual(codes('.data\nmsg: .asciz "hi"\n.text\nla a0, msg'), ['0x0FC10517', '0x00050513'])
assert.deepEqual(codes('li a7, 10'), ['0x00A00893'])
assert.deepEqual(codes('ecall\nebreak'), ['0x00000073', '0x00100073'])
assert.deepEqual(codes('li t0, 0x12345678'), ['0x123452B7', '0x67828293'])
assert.deepEqual(codes('li t0, -1'), ['0xFFF00293'])
assert.deepEqual(codes('li t0, 0x80000000'), ['0x800002B7'])
assert.deepEqual(codes('li t0, 0x12345FFF'), ['0x123462B7', '0xFFF28293'])
assert.deepEqual(codes('mul a0, a0, t1'), ['0x02650533'])
assert.deepEqual(codes('ret'), ['0x00008067'])
assert.deepEqual(codes('lw x7, -6(x19)'), ['0xFFA9A383'])
assert.deepEqual(codes('sw x7, -6(x19)'), ['0xFE79AD23'])
assert.deepEqual(codes('L7: lw x6, -4(x9)\nsw x6, 8(x9)\nor x4, x5, x6\nbeq x4, x4, L7'), ['0xFFC4A303', '0x0064A423', '0x0062E233', '0xFE420AE3'])
assert.deepEqual(codes('lui s5, 0x8CDEF'), ['0x8CDEFAB7'])
assert.deepEqual(codes('nop\nmv a0, a1\nnot t0, t1\nneg t0, t1'), ['0x00000013', '0x00058513', '0xFFF34293', '0x406002B3'])
assert.deepEqual(codes('lw a0, 0(sp)\nlw a0, (sp)'), ['0x00012503', '0x00012503'])
assert.deepEqual(codes("li a0, 'A'"), ['0x04100513'])
assert.deepEqual(codes('.equ N, 40\naddi a0, zero, N+2'), ['0x02A00513'])

// pseudo branches / jumps resolve to the right real instruction
let p = asm('top: bgt t0, t1, top\nble t0, t1, top\nbeqz a0, top\nbgtz a0, top\nj top\njal top\ncall top\ntail top')
assert.ok(p.ok)
assert.deepEqual(p.text.map(w => w.basic), [
  'blt x6, x5, 0', 'bge x6, x5, -4', 'beq x10, x0, -8', 'blt x0, x10, -12', 'jal x0, -16', 'jal x1, -20',
  'auipc x1, 0x0', 'jalr x1, -24(x1)', 'auipc x6, 0x0', 'jalr x0, -32(x6)',
])
assert.equal(p.text.filter(w => w.pseudo === 'call').length, 2)

// ---- data directives: alignment and little-endian bytes
p = asm('.data\na: .byte 1\nb: .word 0x12345678\nc: .half -2\nd: .ascii "AB"\ne:\n  .word 7\n.text\nnop')
assert.ok(p.ok)
assert.equal(p.labels.a.addr, 0x10010000)
assert.equal(p.labels.b.addr, 0x10010004)                       // .word is aligned to 4
assert.deepEqual([0, 1, 2, 3].map(i => p.data.get(0x10010004 + i)), [0x78, 0x56, 0x34, 0x12])
assert.deepEqual([p.data.get(0x10010008), p.data.get(0x10010009)], [0xFE, 0xFF])
assert.equal(p.labels.e.addr, 0x1001000C)                       // label on its own line follows the alignment
assert.equal(p.data.get(0x1001000C), 7)
p = asm('.data\nx: .word y\ny: .word x\n.text\nnop')             // labels as data values
assert.equal(p.data.get(0x10010000), 0x04)

// ---- errors
assert.match(err('addi a0, a0, 5000').message, /out of range/)
assert.match(err('add a0, a1, 5').hint!, /addi a0, a1, 5/)
assert.match(err('foo a0').message, /not a RISC-V instruction/)
assert.match(err('beq a0, a1, nowhere').message, /not defined/)
assert.match(err('li a0, label\nlabel: nop').hint!, /la a0, label/)
assert.match(err('.data\nadd a0, a0, a0').message, /\.data section/)
assert.match(err('.word 5').message, /\.text section/)
assert.match(err('x: nop\nx: nop').message, /defined twice/)
assert.match(err('csrrw a0, 0, a1').message, /cannot run it/)
assert.match(err('csrr a0, mcause').hint!, /not included/)
assert.match(err('mret').hint!, /6\.6\.2/)
assert.match(err('slli a0, a0, 40').message, /out of range/)
assert.match(err('.data\ns: .asciz "\\u37"\n.text\nnop').message, /four hex digits/)

// ---- RARS compatibility (found by running RARS's own test suite)
assert.deepEqual(codes('addi x30, x1, 0xfffff800'), codes('addi x30, x1, -2048'))   // 12-bit immediate written as a 32-bit pattern
assert.deepEqual(codes('lw a0, 0xfffffffc(sp)'), codes('lw a0, -4(sp)'))
p = asm('.data\ns: .string "\\u00a9 \\u2605"\n.text\nnop')
assert.deepEqual([0, 1, 2, 3, 4, 5].map(i => p.data.get(0x10010000 + i)), [0xC2, 0xA9, 0x20, 0xE2, 0x98, 0x85])   // stored as UTF-8
assert.equal(run('.data\nm: .string "\\u00a9 ok"\n.text\nla a0, m\nli a7, 4\necall\nli a7, 10\necall').console, '\u00a9 ok')
assert.equal(run('.data\nm: .ascii "hey!"\n.text\nli a0, 1\nla a1, m\nli a2, 3\nli a7, 64\necall\nli a7, 10\necall').console, 'hey')
// code copied into .data runs: instructions are just bytes in memory
assert.deepEqual(run('.text\nmain: la t0, f\nla t1, buf\nlw t2, 0(t0)\nsw t2, 0(t1)\nlw t2, 4(t0)\nsw t2, 4(t1)\nli a0, 5\njalr ra, 0(t1)\nli a7, 93\necall\nf: addi a0, a0, 37\nret\n.data\nbuf: .space 8').status, { kind: 'exited', code: 42, how: 'The program called Exit2 (a7 = 93) with code 42.' })
assert.match(err('sw a0, 4\n').hint!, /0\(sp\)|offset\(base\)/)

// ---- decoder round trip on every example
for (const ex of ASM_EXAMPLES) {
  const prog = asm(ex.source)
  assert.ok(prog.ok, ex.id + JSON.stringify(prog.lines.filter(l => l.error).map(l => [l.line, l.error])))
  for (const w of prog.text) assert.ok(decode(w.code).valid, ex.id + ' ' + w.basic)
}

// ---- run the examples
assert.equal(run(ASM_EXAMPLES[0].source).console, 'Hello, RISC-V!\n')
assert.equal(run(ASM_EXAMPLES[1].source).console, '144')
let sim = run(ASM_EXAMPLES[2].source)
assert.equal(sim.console, '120')
assert.equal(sim.regs[2], RARS.stackPointer)                   // stack is balanced again
assert.ok(sim.stackLow <= RARS.stackPointer - 16 * 5)          // five frames were pushed
sim = run(ASM_EXAMPLES[3].source)
assert.equal(sim.console, '0x123456AB')
assert.deepEqual([5, 6, 7, 28].map(r => sim.regs[r]), [0x78, 0x56, 0x34, 0x12])
assert.equal(sim.regs[11], 0x1234)
assert.equal(run(ASM_EXAMPLES[4].source, '7 35').console, '7 + 35 = 42\nproduct = 245')
assert.equal(run(ASM_EXAMPLES[5].source).console, 'RISC-V IS FUN')
for (const ex of ASM_EXAMPLES) assert.equal(run(ex.source, ex.input ?? '').status.kind, 'exited', ex.id)

// same programs under the other layouts
for (const key of ['venus', 'compact'] as const) {
  assert.equal(run(ASM_EXAMPLES[2].source, '', LAYOUT_PRESETS[key].layout).console, '120')
  assert.equal(run(ASM_EXAMPLES[0].source, '', LAYOUT_PRESETS[key].layout).console, 'Hello, RISC-V!\n')
}

// ---- step back restores everything
sim = new Simulator(asm(ASM_EXAMPLES[2].source))
const snap = () => JSON.stringify([sim.pc, sim.regs, sim.console, [...Array(96)].map((_, i) => sim.mem.readByte(RARS.stackPointer - 96 + i))])
const states = [snap()]
while (!sim.done) { sim.step(); states.push(snap()) }
for (let i = states.length - 2; i >= 0; i--) { assert.ok(sim.undo()); assert.equal(snap(), states[i], 'undo step ' + i) }

// ---- semantics of edge cases
sim = run('li a0, -7\nli a1, 2\ndiv t0, a0, a1\nrem t1, a0, a1\ndivu t2, a0, a1\ndiv t3, a0, zero\nrem t4, a0, zero\nli a2, 0x80000000\nli a3, -1\ndiv t5, a2, a3\nmulh t6, a2, a2\nsrai s2, a2, 31\nsrli s3, a2, 31\nsltiu s4, zero, 1\nli a7, 10\necall')
assert.deepEqual([5, 6, 7, 28, 29, 30, 31, 18, 19, 20].map(r => sim.regs[r] | 0), [-3, -1, 0x7FFFFFFC, -1, -7, -2147483648, 0x40000000, -1, 1, 1])
sim = run('li a0, 0x10010001\nlw a1, 0(a0)')
assert.equal(sim.status.kind, 'error')                         // misaligned word load
sim = run('main: addi a0, zero, 3\nret')
assert.equal(sim.status.kind, 'exited')                        // main returning ends the program
sim = run('nop\nebreak\nli a0, 1')
assert.equal(sim.status.kind, 'paused')

console.log('all assembler tests passed')
