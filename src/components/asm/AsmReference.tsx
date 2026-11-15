import { useState } from 'react'
import { ECALLS } from '../../lib/asm/sim.ts'

type Tab = 'instr' | 'pseudo' | 'dir' | 'ecall'

const GROUPS: { title: string; rows: [string, string][] }[] = [
  { title: 'Arithmetic and logic (R-type)', rows: [
    ['add rd, rs1, rs2', 'rd = rs1 + rs2'], ['sub rd, rs1, rs2', 'rd = rs1 − rs2'],
    ['and / or / xor rd, rs1, rs2', 'bitwise'], ['sll / srl / sra rd, rs1, rs2', 'shift by rs2[4:0]'],
    ['slt rd, rs1, rs2', 'rd = rs1 < rs2 (signed)'], ['sltu rd, rs1, rs2', 'rd = rs1 < rs2 (unsigned)'],
  ] },
  { title: 'Immediate (I-type)', rows: [
    ['addi rd, rs1, imm', 'rd = rs1 + imm (−2048…2047)'], ['andi / ori / xori rd, rs1, imm', 'bitwise with imm'],
    ['slti / sltiu rd, rs1, imm', 'set if less than imm'], ['slli / srli / srai rd, rs1, shamt', 'shift by 0…31'],
  ] },
  { title: 'Loads and stores', rows: [
    ['lw / lh / lb rd, imm(rs1)', 'load word / half / byte (sign-extended)'], ['lhu / lbu rd, imm(rs1)', 'load half / byte (zero-extended)'],
    ['sw / sh / sb rs2, imm(rs1)', 'store word / half / byte'],
  ] },
  { title: 'Branches and jumps', rows: [
    ['beq / bne rs1, rs2, label', 'equal / not equal'], ['blt / bge rs1, rs2, label', 'signed compare'],
    ['bltu / bgeu rs1, rs2, label', 'unsigned compare'], ['jal rd, label', 'rd = PC+4; jump'], ['jalr rd, imm(rs1)', 'rd = PC+4; PC = rs1+imm'],
  ] },
  { title: 'Upper immediates', rows: [['lui rd, imm20', 'rd = imm20 << 12'], ['auipc rd, imm20', 'rd = PC + (imm20 << 12)']] },
  { title: 'Multiply and divide (M extension)', rows: [
    ['mul rd, rs1, rs2', 'low 32 bits of the product'], ['mulh / mulhu / mulhsu', 'high 32 bits (signed / unsigned / mixed)'],
    ['div / divu rd, rs1, rs2', 'quotient (x/0 = −1)'], ['rem / remu rd, rs1, rs2', 'remainder (x%0 = x)'],
  ] },
  { title: 'System', rows: [['ecall', 'system call — number in a7'], ['ebreak', 'pause the simulator here'], ['fence', 'memory ordering (no effect here)']] },
]

const PSEUDO: [string, string][] = [
  ['nop', 'addi x0, x0, 0'], ['li rd, constant', 'addi, or lui + addi for big values'], ['la rd, label', 'auipc + addi'],
  ['mv rd, rs', 'addi rd, rs, 0'], ['not rd, rs', 'xori rd, rs, -1'], ['neg rd, rs', 'sub rd, x0, rs'],
  ['seqz / snez rd, rs', 'sltiu rd, rs, 1  /  sltu rd, x0, rs'], ['sltz / sgtz rd, rs', 'slt with x0'],
  ['beqz / bnez rs, label', 'beq / bne with x0'], ['bltz / bgez / blez / bgtz rs, label', 'compare with x0'],
  ['bgt / ble / bgtu / bleu a, b, label', 'blt / bge with operands swapped'],
  ['j label', 'jal x0, label'], ['jal label', 'jal ra, label'], ['jr rs', 'jalr x0, 0(rs)'], ['jalr rs', 'jalr ra, 0(rs)'], ['ret', 'jalr x0, 0(ra)'],
  ['call label', 'auipc ra + jalr ra'], ['tail label', 'auipc t1 + jalr x0'],
  ['lw rd, label', 'auipc rd + lw (also lb, lh, lbu, lhu)'], ['sw rs, label, rt', 'auipc rt + sw (also sb, sh)'],
]

const DIRECTIVES: [string, string][] = [
  ['.text', 'following lines are code'], ['.data', 'following lines are data'],
  ['.word v, …', '32-bit values (aligned to 4); labels allowed'], ['.half v, …', '16-bit values (aligned to 2)'], ['.byte v, …', '8-bit values'],
  ['.ascii "text"', 'characters, no terminator'], ['.asciz "text"', 'characters + a 0 byte (also .string)'],
  ['.space n', 'n zero bytes (also .zero)'], ['.align n', 'align to 2ⁿ bytes'], ['.equ NAME, value', 'a named constant (also .eqv, .set)'],
  ['.globl name', 'accepted, no effect'],
  ['%hi(x) / %lo(x)', 'upper 20 / lower 12 bits of x, for lui / addi'],
  ["'A', '\\n'", 'character literals'], ['# comment', 'to the end of the line'],
]

export function AsmReference() {
  const [tab, setTab] = useState<Tab>('instr')
  return (
    <div>
      <div className="seg seg--wide" role="tablist" aria-label="Reference topic">
        {([['instr', 'Instructions'], ['pseudo', 'Pseudo'], ['dir', 'Directives'], ['ecall', 'System calls']] as [Tab, string][]).map(([k, t]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'is-on' : ''} onClick={() => setTab(k)}>{t}</button>
        ))}
      </div>
      <div className="ref-wrap ref-asm" role="tabpanel">
        {tab === 'instr' && GROUPS.map(g => (
          <div key={g.title} className="ref-g">
            <div className="ref-gt">{g.title}</div>
            <table className="ref"><tbody>{g.rows.map(([a, b]) => <tr key={a}><td><code>{a}</code></td><td className="ref-m">{b}</td></tr>)}</tbody></table>
          </div>
        ))}
        {tab === 'pseudo' && (
          <>
            <p className="card-p">Pseudo-instructions are shortcuts. The assembler replaces each one with one or two real instructions — you can see them in the Execute view.</p>
            <table className="ref"><tbody>{PSEUDO.map(([a, b]) => <tr key={a}><td><code>{a}</code></td><td className="ref-m">{b}</td></tr>)}</tbody></table>
          </>
        )}
        {tab === 'dir' && <table className="ref"><tbody>{DIRECTIVES.map(([a, b]) => <tr key={a}><td><code>{a}</code></td><td className="ref-m">{b}</td></tr>)}</tbody></table>}
        {tab === 'ecall' && (
          <>
            <p className="card-p">Put the call number in <code>a7</code>, arguments in <code>a0</code>/<code>a1</code>, then run <code>ecall</code>. Numbers follow the RARS simulator.</p>
            <table className="ref"><tbody>{ECALLS.map(e => <tr key={e.a7}><td><code>{e.a7}</code></td><td><b>{e.name}</b><div className="ref-m">{e.args} — {e.does}</div></td></tr>)}</tbody></table>
          </>
        )}
      </div>
    </div>
  )
}
