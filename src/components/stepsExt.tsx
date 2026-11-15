// The ten teaching steps for the extended single-cycle processor.

import type { ReactNode } from 'react'
import type { Assembled } from '../lib/riscv.ts'
import { bitsOf, hex32 } from '../lib/riscv.ts'
import type { Commit } from '../lib/cpu.ts'
import type { ExtSignals } from '../lib/cpuExt.ts'
import { BRANCH_RULES, EXT_ALU_DECODER, EXT_ALU_OPS, EXT_MAIN_DECODER } from '../lib/cpuExt.ts'
import type { Step } from '../lib/machine.ts'
import { compact, hex, nibbles, signed } from '../lib/format.ts'
import { Note, Sig, V, W } from './steps.tsx'

const X = ({ n }: { n: number }) => <span className="v">x{n}</span>

const IMM_TYPE: Record<string, string> = { '000': 'I-type', '001': 'S-type', '010': 'B-type', '011': 'J-type', '100': 'U-type' }
const RESULT_NAMES = ['ALUResult', 'ReadData', 'PCPlus4', 'PCTarget', 'ImmExt']

function extendPieces(s: ExtSignals): { label: string; bits: string; sign?: boolean; zero?: boolean }[] {
  const i = s.instr
  const sign = bitsOf(i, 31, 31)
  switch (s.ImmSrc) {
    case '000': return [{ label: '20 copies of Instr[31]', bits: sign, sign: true }, { label: 'Instr[31:20]', bits: bitsOf(i, 31, 20) }]
    case '001': return [{ label: '20 copies of Instr[31]', bits: sign, sign: true }, { label: 'Instr[31:25]', bits: bitsOf(i, 31, 25) }, { label: 'Instr[11:7]', bits: bitsOf(i, 11, 7) }]
    case '010': return [{ label: '20 copies of Instr[31]', bits: sign, sign: true }, { label: 'Instr[7]', bits: bitsOf(i, 7, 7) }, { label: 'Instr[30:25]', bits: bitsOf(i, 30, 25) }, { label: 'Instr[11:8]', bits: bitsOf(i, 11, 8) }, { label: 'always 0', bits: '0', zero: true }]
    case '011': return [{ label: '12 copies of Instr[31]', bits: sign, sign: true }, { label: 'Instr[19:12]', bits: bitsOf(i, 19, 12) }, { label: 'Instr[20]', bits: bitsOf(i, 20, 20) }, { label: 'Instr[30:21]', bits: bitsOf(i, 30, 21) }, { label: 'always 0', bits: '0', zero: true }]
    default: return [{ label: 'Instr[31:12]', bits: bitsOf(i, 31, 12) }, { label: '12 zeros', bits: '000000000000', zero: true }]
  }
}

function FlagTable({ s }: { s: ExtSignals }) {
  const f = s.flags
  const rows: [string, number, string][] = [
    ['N', f.n, 'Negative: bit 31 of the result'],
    ['Z', f.z, 'Zero: the result is 0'],
    ['C', f.c, 'Carry out of the adder (for a − b: 1 means no borrow)'],
    ['V', f.v, 'oVerflow: the signed result did not fit'],
  ]
  return (
    <table className="mini flags">
      <tbody>
        {rows.map(([n, v, m]) => (
          <tr key={n}><td><Sig>{n}</Sig></td><td><code>{v}</code></td><td>{m}</td></tr>
        ))}
      </tbody>
    </table>
  )
}

export function buildStepsExt(a: Assembled, s: ExtSignals, c: Commit, next: Assembled | undefined): Step[] {
  const k = s.kind
  const usesRs1 = ['rtype', 'ialu', 'load', 'store', 'branch', 'jalr'].includes(k)
  const usesRs2 = k === 'rtype' || k === 'store' || k === 'branch'
  const usesRd = ['rtype', 'ialu', 'load', 'jal', 'jalr', 'lui', 'auipc'].includes(k)
  const hasImm = k !== 'rtype'
  const usesF3 = !['jal', 'lui', 'auipc'].includes(k)
  const usesF7 = k === 'rtype' || (k === 'ialu' && s.funct3 === 0b101)
  const usesAlu = !['jal', 'lui', 'auipc'].includes(k)
  const isShift = ['0111', '1000', '1001'].includes(s.ALUControl)
  const aluOp = EXT_ALU_OPS[s.ALUControl]
  const aluRow = s.aluRowIndex === null ? null : EXT_ALU_DECODER[s.aluRowIndex]
  const name = a.def.name
  const rule = s.branchRule

  // ---------- 1. Fetch ----------
  const fetch: Step = {
    key: 'fetch', title: 'Fetch the instruction', tagline: 'PC → Instruction Memory → Instr',
    wires: ['pc_im', 'instr'], comps: ['pc', 'im'],
    body: (
      <>
        <p>The <b>PC</b> holds the address of the instruction to run: <V>{hex(s.pc)}</V>. The Instruction Memory returns the word stored there on <W>Instr</W>:</p>
        <div className="eq">
          <div><span className="eq-l">Instr</span><V>{hex32(s.instr)}</V></div>
          <div className="eq-bits">{nibbles(bitsOf(s.instr, 31, 0))}</div>
          <div className="eq-sub">the machine code for <code>{a.canonical}</code></div>
        </div>
        <Note kind="key">Everything that follows still happens within <b>one clock cycle</b>. The extended processor is still single-cycle — it just has more paths to choose from.</Note>
      </>
    ),
  }

  // ---------- 2. Split ----------
  const immNote = (field: string) => <>immediate bits here — {field}</>
  const rows: { bits: string; field: string; val: string; to: string; meaning: ReactNode; used: boolean }[] = [
    { bits: '6:0', field: 'op', val: bitsOf(s.instr, 6, 0), to: 'Control Unit', meaning: <>opcode {s.op}</>, used: true },
    { bits: '14:12', field: 'funct3', val: bitsOf(s.instr, 14, 12), to: 'Control Unit', meaning: usesF3 ? (k === 'branch' ? <>funct3 — picks the branch condition</> : <>funct3</>) : immNote('ignored'), used: usesF3 },
    { bits: '30', field: 'funct7', val: String(s.funct7b5), to: 'Control Unit', meaning: usesF7 ? <>funct7 bit 5{s.funct3 === 0b101 ? ' — picks arithmetic over logical shift' : ''}</> : <>ignored by this instruction</>, used: usesF7 },
    { bits: '19:15', field: 'rs1', val: bitsOf(s.instr, 19, 15), to: 'Register File A1', meaning: usesRs1 ? <>rs1 = x{s.a1}</> : immNote(`x${s.a1} is read, then ignored`), used: usesRs1 },
    { bits: '24:20', field: 'rs2', val: bitsOf(s.instr, 24, 20), to: 'Register File A2', meaning: usesRs2 ? <>rs2 = x{s.a2}</> : a.def.shamt ? <>shamt = {s.a2} (the shift amount)</> : immNote(`x${s.a2} is read, then ignored`), used: usesRs2 },
    { bits: '11:7', field: 'rd', val: bitsOf(s.instr, 11, 7), to: 'Register File A3', meaning: usesRd ? <>rd = x{s.a3}</> : immNote('harmless, RegWrite will be 0'), used: usesRd },
    { bits: '31:7', field: 'imm', val: '25 bits', to: 'Extend', meaning: hasImm ? <>the immediate is somewhere in here</> : <>no immediate in an R-type — ignored</>, used: hasImm },
  ]
  const split: Step = {
    key: 'split', title: 'Split the instruction', tagline: 'Slices of Instr fan out to their destinations',
    wires: ['i_op', 'i_f3', 'i_f7', 'i_a1', 'i_a2', 'i_a3', 'i_ext'], comps: ['ctrl', 'rf', 'ext'],
    body: (
      <>
        <p>Fixed slices of <W>Instr</W> are wired to fixed places and all arrive at the same time — the hardware does not know the instruction type yet.</p>
        <table className="mini">
          <thead><tr><th>Bits</th><th>Value</th><th>Goes to</th><th>For this {name}</th></tr></thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.bits} className={r.used ? '' : 'is-ignored'}>
                <td><span className={`chip f-${r.field}`}>{r.bits}</span></td>
                <td><code>{r.val}</code></td>
                <td>{r.to}</td>
                <td>{r.meaning}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {a.def.fmt === 'U' && <Note>A U-type instruction has only rd and a 20-bit immediate, so bits 31:12 — which also feed funct3, rs1 and rs2 — are all immediate bits.</Note>}
      </>
    ),
  }

  // ---------- 3. Control ----------
  const sigRows: { n: string; v: string; m: ReactNode }[] = [
    { n: 'RegWrite', v: s.RegWrite, m: s.RegWrite === '1' ? 'a register will be written at the end of the cycle' : 'no register is written' },
    { n: 'ImmSrc', v: s.ImmSrc, m: s.ImmSrc.includes('x') ? 'don\'t care — there is no immediate' : `Extend builds a ${IMM_TYPE[s.ImmSrc]} immediate` },
    { n: 'ALUSrc', v: s.ALUSrc, m: s.ALUSrc === 'x' ? 'don\'t care — the ALU is not used' : s.ALUSrc === '1' ? 'ALU second input = the immediate' : 'ALU second input = register rs2' },
    { n: 'MemWrite', v: s.MemWrite, m: s.MemWrite === '1' ? 'data memory will store a word' : 'data memory is not written' },
    { n: 'ResultSrc', v: s.ResultSrc, m: s.ResultSrc.includes('x') ? 'don\'t care — nothing is written to a register' : `Result = ${RESULT_NAMES[parseInt(s.ResultSrc, 2)]}` },
    { n: 'Branch', v: s.Branch, m: s.Branch === '1' ? 'a conditional branch — the branch logic decides' : 'not a conditional branch' },
    { n: 'Jump', v: s.Jump, m: s.Jump === '1' ? 'always jump to PCTarget' : 'not jal' },
    { n: 'Jalr', v: s.Jalr, m: s.Jalr === '1' ? 'always jump to ALUResult (rs1 + imm)' : 'not jalr' },
    { n: 'ALUOp', v: s.ALUOp, m: s.ALUOp === '00' ? 'ALU decoder: just add' : s.ALUOp === '01' ? 'ALU decoder: subtract (compare)' : s.ALUOp === '10' ? 'ALU decoder: look at funct3 / funct7' : 'don\'t care — the ALU is not used' },
  ]
  const control: Step = {
    key: 'control', title: 'Control unit decides', tagline: 'Main decoder, ALU decoder, branch logic',
    wires: ['c_regwrite', 'c_immsrc', 'c_alusrc', 'c_alucontrol', 'c_memwrite', 'c_resultsrc'], comps: ['ctrl'],
    body: (
      <>
        <p>The extended Control Unit has three parts. The first two work now; the third waits for the ALU.</p>
        <h4>1 · Main decoder</h4>
        <p>op = <V>{bitsOf(s.instr, 6, 0)}</V> ({s.op}) → this is <b>{s.row.label}</b>.</p>
        <table className="mini sigs">
          <tbody>
            {sigRows.map(r => (
              <tr key={r.n} className={r.v.includes('x') ? 'is-ignored' : ''}>
                <td><Sig>{r.n}</Sig></td><td><code>{r.v}</code></td><td>{r.m}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <h4>2 · ALU decoder</h4>
        {aluRow ? (
          <>
            <p>
              <Sig>ALUOp</Sig> = <code>{s.ALUOp}</code>
              {s.ALUOp === '10' && <>, funct3 = <code>{bitsOf(s.instr, 14, 12)}</code></>}
              {s.ALUOp === '10' && s.funct3 === 0 && <>, {'{'}op₅, funct7₅{'}'} = <code>{s.op5}{s.funct7b5}</code></>}
              {s.ALUOp === '10' && s.funct3 === 0b101 && <>, funct7₅ = <code>{s.funct7b5}</code></>}
              {' '}→ <Sig>ALUControl</Sig> = <V>{s.ALUControl}</V> (<b>{aluRow.opName}</b>).
            </p>
            {s.ALUOp === '10' && s.funct3 === 0b101 && <Note>srl and sra share funct3 = 101. funct7 bit 5 tells them apart — for srli/srai it sits inside the immediate field, which is why those two instructions keep a funct7 there.</Note>}
          </>
        ) : (
          <p><Sig>ALUOp</Sig> = <code>xx</code> → <Sig>ALUControl</Sig> is a don't care. {name} does not use the ALU.</p>
        )}
        <h4>3 · Branch logic</h4>
        {rule ? (
          <p>funct3 = <code>{bitsOf(s.instr, 14, 12)}</code> → <b>{rule.name}</b>: the branch is taken when <Sig>{rule.expr}</Sig>. The flags come from the ALU, so the answer arrives in step 6.</p>
        ) : (
          <p>Branch = 0, so the branch logic's output is not used.</p>
        )}
        <details className="tt">
          <summary>See the full main decoder truth table</summary>
          <table className="mini tt-table">
            <thead><tr><th>Instr</th><th>op</th><th>RegWrite</th><th>ImmSrc</th><th>ALUSrc</th><th>MemWrite</th><th>ResultSrc</th><th>Branch</th><th>ALUOp</th><th>Jump</th><th>Jalr</th></tr></thead>
            <tbody>
              {EXT_MAIN_DECODER.map(r => (
                <tr key={r.op} className={r.op === s.op ? 'is-current' : ''}>
                  <td>{r.label}</td><td>{r.op}</td><td>{r.RegWrite}</td><td>{r.ImmSrc}</td><td>{r.ALUSrc}</td><td>{r.MemWrite}</td><td>{r.ResultSrc}</td><td>{r.Branch}</td><td>{r.ALUOp}</td><td>{r.Jump}</td><td>{r.Jalr}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
        <details className="tt">
          <summary>See the full ALU decoder truth table</summary>
          <table className="mini tt-table">
            <thead><tr><th>ALUOp</th><th>funct3</th><th>{'{'}op₅, funct7₅{'}'}</th><th>Instr</th><th>ALUControl</th></tr></thead>
            <tbody>
              {EXT_ALU_DECODER.map((r, i) => (
                <tr key={i} className={i === s.aluRowIndex ? 'is-current' : ''}>
                  <td>{r.ALUOp}</td><td>{r.funct3}</td><td>{r.opf7}</td><td>{r.instr}</td><td>{r.ALUControl} ({r.opName})</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
        <details className="tt">
          <summary>See the branch logic table</summary>
          <table className="mini tt-table">
            <thead><tr><th>funct3</th><th>Instr</th><th>Taken when</th></tr></thead>
            <tbody>
              {BRANCH_RULES.map(r => (
                <tr key={r.funct3} className={rule?.funct3 === r.funct3 ? 'is-current' : ''}>
                  <td>{r.funct3.toString(2).padStart(3, '0')}</td><td>{r.name}</td><td>{r.expr}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      </>
    ),
  }

  // ---------- 4. Register read ----------
  const regRead: Step = {
    key: 'regread', title: 'Read the registers', tagline: 'A1, A2 → RD1, RD2',
    wires: ['rd1', 'rd2_b', 'rd2_wd'], comps: ['rf'],
    body: (
      <>
        <p>The register file reads two registers at once, with no clock needed.</p>
        <div className="eq">
          <div className={usesRs1 ? '' : 'is-ignored'}><span className="eq-l">A1 = {s.a1}</span> <W>RD1</W> = <X n={s.a1} /> = <V>{compact(s.rd1)}</V></div>
          <div className={usesRs2 ? '' : 'is-ignored'}><span className="eq-l">A2 = {s.a2}</span> <W>RD2</W> = <X n={s.a2} /> = <V>{compact(s.rd2)}</V></div>
        </div>
        {!usesRs1 && <Note kind="skip"><b>{name} reads no registers.</b> The A1 and A2 inputs are really immediate bits, so whatever comes out is ignored.</Note>}
        {k === 'rtype' && <p><W>RD2</W> is the second operand. It waits at input 0 of the SrcB mux.</p>}
        {k === 'branch' && <p><W>RD2</W> is the value to compare against. It waits at input 0 of the SrcB mux.</p>}
        {k === 'store' && <p><W>RD2</W> is the <b>value to store</b>. It travels on <W>WriteData</W> to the data memory.</p>}
        {k === 'jalr' && <p><W>RD1</W> holds the <b>base of the jump address</b> — for a function return, the return address saved in ra.</p>}
        {(k === 'ialu' || k === 'load' || k === 'jalr') && <Note kind="skip">RD2 is not needed: bits 24:20 belong to the immediate here, and ALUSrc = 1 will pick the immediate instead.</Note>}
      </>
    ),
  }

  // ---------- 5. Extend ----------
  const pieces = hasImm ? extendPieces(s) : []
  const extendStep: Step = {
    key: 'extend', title: 'Extend the immediate', tagline: 'ImmSrc → Extend → ImmExt',
    wires: ['c_immsrc', 'immext_b', 'immext_t', 'immext_r'], comps: ['ext'],
    body: hasImm ? (
      <>
        <p><Sig>ImmSrc</Sig> = <code>{s.ImmSrc}</code> tells the Extend unit to use the <b>{IMM_TYPE[s.ImmSrc]}</b> layout:</p>
        <div className="pieces">
          {pieces.map((p, i) => (
            <div key={i} className={`piece ${p.sign ? 'piece--sign' : ''} ${p.zero ? 'piece--zero' : ''}`}>
              <code>{p.sign ? `${p.bits}${p.bits}${p.bits}…` : p.bits}</code>
              <span>{p.label}</span>
            </div>
          ))}
        </div>
        <div className="eq"><div><span className="eq-l">ImmExt</span><V>{hex32(s.immExt)}</V> = <V>{signed(s.immExt)}</V></div></div>
        {s.ImmSrc === '100'
          ? <Note kind="key"><b>U-type is new.</b> The 20 bits go to the <i>top</i> of the word and the bottom 12 bits are zeros — no sign extension needed, because the immediate already fills bit 31.</Note>
          : <Note><b>Sign extension:</b> Instr[31] is {bitsOf(s.instr, 31, 31)}, so the upper bits are filled with {bitsOf(s.instr, 31, 31)}s.</Note>}
        {a.def.shamt && <Note>For a shift, ImmExt also contains the funct7 bits ({bitsOf(s.instr, 31, 25)}). That is harmless: the ALU only uses the lowest 5 bits of SrcB as the shift amount ({s.immExt & 31}).</Note>}
        <p>
          <W>ImmExt</W> now goes to three places: the SrcB mux, the PCTarget adder and — new — straight to the Result mux.{' '}
          {k === 'lui' ? <>For lui, the <b>Result mux</b> path is the one that matters.</>
            : k === 'auipc' || k === 'branch' || k === 'jal' ? <>For {name}, the <b>PCTarget adder</b> is the one that matters.</>
              : <>For {name}, the <b>SrcB mux</b> is the one that matters.</>}
        </p>
      </>
    ) : (
      <>
        <Note kind="skip"><b>Nothing to do here.</b> An R-type instruction has no immediate.</Note>
        <p><Sig>ImmSrc</Sig> is a don't care. <Sig>ALUSrc</Sig> = 0 means the ALU never looks at ImmExt.</p>
      </>
    ),
  }

  // ---------- 6. ALU ----------
  let aluEq: ReactNode = null
  if (usesAlu && aluOp) {
    if (s.ALUControl === '0101') aluEq = <div>({signed(s.srcA)} &lt; {signed(s.srcB)}) ? 1 : 0 = <V>{compact(s.aluResult)}</V></div>
    else if (s.ALUControl === '0110') aluEq = <div>({hex(s.srcA)} &lt; {hex(s.srcB)}, unsigned) ? 1 : 0 = <V>{compact(s.aluResult)}</V></div>
    else if (isShift) aluEq = <div>{hex32(s.srcA)} {aluOp.symbol} {s.srcB & 31} = <V>{hex32(s.aluResult)}</V></div>
    else if (['0010', '0011', '0100'].includes(s.ALUControl)) aluEq = <div>{hex32(s.srcA)} {aluOp.symbol} {hex32(s.srcB)} = <V>{hex32(s.aluResult)}</V></div>
    else aluEq = <div>{compact(s.srcA)} {aluOp.symbol} {(s.srcB | 0) < 0 ? `(${compact(s.srcB)})` : compact(s.srcB)} = <V>{compact(s.aluResult)}</V></div>
  }
  const aluMeaning: Partial<Record<string, ReactNode>> = {
    load: <>This is the <b>memory address</b> to read from.</>,
    store: <>This is the <b>memory address</b> to write to.</>,
    rtype: <>This is the answer that will be written into x{s.a3}.</>,
    ialu: <>This is the answer that will be written into x{s.a3}.</>,
    jalr: <>This is the <b>jump target</b>: rs1 + imm = {hex(s.aluResult)}{s.aluResult !== s.pcJump ? <> — bit 0 is cleared on the way to the PC, giving {hex(s.pcJump)}</> : null}.</>,
  }
  const aluStep: Step = {
    key: 'alu', title: 'ALU computes', tagline: 'SrcA, SrcB, ALUControl → ALUResult, Flags',
    wires: ['c_alusrc', 'c_alucontrol', 'rd1', 'srcb', 'alu_a', 'alu_r', 'alu_pc', 'flags', ...(s.ALUSrc === '1' ? ['immext_b'] : ['rd2_b'])],
    comps: ['srcbmux', 'alu'],
    body: usesAlu && aluOp ? (
      <>
        <p><W>SrcA</W> = <V>{compact(s.srcA)}</V>. <Sig>ALUSrc</Sig> = <code>{s.ALUSrc}</code>, so <W>SrcB</W> = {s.ALUSrc === '1' ? 'ImmExt' : 'RD2'} = <V>{compact(s.srcB)}</V>.</p>
        <p><Sig>ALUControl</Sig> = <code>{s.ALUControl}</code> → <b>{aluOp.name}</b>:</p>
        <div className="eq eq--big">{aluEq}<div className="eq-sub"><W>ALUResult</W> = {hex32(s.aluResult)}</div></div>
        {isShift && <Note>Only SrcB[4:0] = {s.srcB & 31} is used as the shift amount. {s.ALUControl === '1001' ? 'sra copies the sign bit into the vacated top bits.' : s.ALUControl === '1000' ? 'srl fills the vacated top bits with 0.' : 'sll fills the vacated low bits with 0.'}</Note>}
        {k === 'branch' && rule ? (
          <>
            <p>The branch compares by subtracting. The result itself is thrown away — the <b>flags</b> are what matter:</p>
            <FlagTable s={s} />
            <div className="eq eq--big">
              <div>{rule.name}: Taken = <Sig>{rule.expr}</Sig> = <V>{s.taken}</V></div>
              <div className="eq-sub">{s.taken ? `Taken, because ${rule.meaning}.` : `Not taken: it is not true that ${rule.meaning}.`}</div>
            </div>
            {(rule.name === 'blt' || rule.name === 'bge') && <Note>Why N XOR V and not just N? If the subtraction overflows (V = 1), the sign bit N is wrong, so it must be flipped.</Note>}
            {(rule.name === 'bltu' || rule.name === 'bgeu') && <Note>Unsigned comparisons ignore the sign bit. The adder computes rs1 + ~rs2 + 1; a carry out (C = 1) means no borrow was needed, so rs1 ≥ rs2 as unsigned numbers.</Note>}
          </>
        ) : (
          <>
            <p>{aluMeaning[k]}</p>
            <Note kind="skip">The flags (NZCV = {s.flags.n}{s.flags.z}{s.flags.c}{s.flags.v}) are produced anyway, but Branch = 0, so the branch logic ignores them.</Note>
          </>
        )}
      </>
    ) : (
      <>
        <Note kind="skip"><b>{name} does not use the ALU.</b> {k === 'jal' ? 'Its target comes from the PCTarget adder, and the value it writes is PC + 4.' : k === 'lui' ? 'ImmExt already is the answer — it goes straight to the Result mux.' : 'PC + ImmExt is computed by the PCTarget adder, which goes straight to the Result mux.'}</Note>
        <p><Sig>ALUSrc</Sig> and <Sig>ALUControl</Sig> are don't cares. The ALU still produces an output, but nothing selects it.</p>
      </>
    ),
  }

  // ---------- 7. Data memory ----------
  const memStep: Step = {
    key: 'memory', title: 'Data memory', tagline: k === 'load' ? 'Read a word' : k === 'store' ? 'Get ready to write a word' : 'Not used by this instruction',
    wires: ['alu_a', 'rd2_wd', 'c_memwrite', 'readdata'], comps: ['dm'],
    body: k === 'load' ? (
      <>
        <p><W>ALUResult</W> = <V>{hex(s.aluResult)}</V> is the address. <Sig>MemWrite</Sig> = 0, so the memory only reads:</p>
        <div className="eq eq--big"><div>mem[{hex(s.memAddr)}] = <V>{compact(s.readData)}</V></div><div className="eq-sub"><W>ReadData</W> = {hex32(s.readData)}</div></div>
        {s.memAddr !== s.aluResult && <Note>This memory stores whole words and ignores the bottom two address bits, so it reads from {hex(s.memAddr)}.</Note>}
      </>
    ) : k === 'store' ? (
      <>
        <div className="eq">
          <div><span className="eq-l">A</span><W>ALUResult</W> = <V>{hex(s.aluResult)}</V> — where to write</div>
          <div><span className="eq-l">WD</span><W>WriteData</W> = <V>{compact(s.writeData)}</V> — what to write</div>
        </div>
        <p><Sig>MemWrite</Sig> = <V>1</V> arms the write enable.</p>
        <Note kind="key">Nothing is stored yet — writing happens at the clock edge.</Note>
      </>
    ) : (
      <>
        <Note kind="skip"><b>{name} does not touch data memory.</b> MemWrite = 0.</Note>
        <p>The memory still reads at address ALUResult, but the Result mux will not select ReadData.</p>
      </>
    ),
  }

  // ---------- 8. Result ----------
  const rsrc = s.ResultSrc.includes('x') ? -1 : parseInt(s.ResultSrc, 2)
  const resWires = [['alu_r'], ['readdata'], ['pc_add4', 'four', 'pc4_res'], ['pc_tgt', 'immext_t', 'pct_r'], ['immext_r']][rsrc] ?? []
  const resValues = [compact(s.aluResult), compact(s.readData), hex(s.pcPlus4), hex(s.pcTarget), hex(s.immExt)]
  const resultStep: Step = {
    key: 'result', title: 'Choose the result', tagline: 'ResultSrc → Result → WD3',
    wires: ['c_resultsrc', 'c_regwrite', 'result', ...resWires],
    comps: rsrc === 2 ? ['resmux', 'add4', 'rf'] : rsrc === 3 ? ['resmux', 'addt', 'rf'] : ['resmux', 'rf'],
    body: usesRd ? (
      <>
        <p>The Result mux now has <b>five</b> inputs:</p>
        <table className="mini">
          <tbody>
            {RESULT_NAMES.map((n, i) => (
              <tr key={n} className={rsrc === i ? 'is-current' : 'is-ignored'}>
                <td><code>{i.toString(2).padStart(3, '0')}</code></td><td>{n}{i >= 3 && <span className="newpill">new</span>}</td><td><code>{resValues[i]}</code></td>
              </tr>
            ))}
          </tbody>
        </table>
        <p><Sig>ResultSrc</Sig> = <code>{s.ResultSrc}</code> → <W>Result</W> = <V>{rsrc >= 2 ? hex(s.result) : compact(s.result)}</V>.</p>
        {(k === 'jal' || k === 'jalr') && <Note kind="key">This is the <b>link</b>: {hex(s.pcPlus4)} is the address right after this {name} — where a later return will come back to.</Note>}
        {k === 'lui' && <Note kind="key"><b>That is all lui does:</b> it puts the 20-bit immediate in the upper bits of rd and zeros below. Follow it with addi to fill in the low 12 bits.</Note>}
        {k === 'auipc' && <Note kind="key">auipc reuses the PCTarget adder: PC + (imm &lt;&lt; 12) = {hex(s.pc)} + {hex(s.immExt)} = {hex(s.pcTarget)}. It builds addresses relative to where the code is.</Note>}
        <p><W>Result</W> goes to WD3. With <Sig>RegWrite</Sig> = 1, <X n={s.a3} /> is ready to be overwritten{s.a3 === 0 ? ' — but it is x0, which ignores writes' : ''}.</p>
      </>
    ) : (
      <>
        <Note kind="skip"><b>{name} does not write a register.</b> RegWrite = 0, so ResultSrc is a don't care.</Note>
      </>
    ),
  }

  // ---------- 9. Next PC ----------
  const pcName = ['PCPlus4', 'PCTarget', 'ALUResult'][parseInt(s.PCSrc, 2)]
  const pcStep: Step = {
    key: 'nextpc', title: 'Work out the next PC', tagline: 'Three candidates — PCSrc decides',
    wires: ['pc_add4', 'four', 'pc4_mux', 'pc_tgt', 'immext_t', 'pctarget', 'alu_pc', 'flags', 'c_pcsrc', 'pcnext'],
    comps: ['add4', 'addt', 'pcmux', 'ctrl'],
    body: (
      <>
        <p>The PC mux now has <b>three</b> inputs:</p>
        <table className="mini">
          <tbody>
            <tr className={s.PCSrc === '00' ? 'is-current' : 'is-ignored'}><td><code>00</code></td><td>PCPlus4</td><td><code>{hex(s.pcPlus4)}</code></td><td>next in order</td></tr>
            <tr className={s.PCSrc === '01' ? 'is-current' : 'is-ignored'}><td><code>01</code></td><td>PCTarget</td><td><code>{hex(s.pcTarget)}</code></td><td>taken branch, jal</td></tr>
            <tr className={s.PCSrc === '10' ? 'is-current' : 'is-ignored'}><td><code>10</code></td><td>ALUResult<span className="newpill">new</span></td><td><code>{hex(s.pcJump)}</code></td><td>jalr</td></tr>
          </tbody>
        </table>
        <div className="eq">
          <div><Sig>PCSrc</Sig> = 10 if Jalr</div>
          <div>{'      '}= 01 if (Branch AND Taken) OR Jump</div>
          <div>{'      '}= 00 otherwise</div>
        </div>
        <p>
          Here Jalr = {s.Jalr}, Branch = {s.Branch}{rule ? <>, Taken = {s.taken}</> : null}, Jump = {s.Jump} → <Sig>PCSrc</Sig> = <V>{s.PCSrc}</V>, so <W>PCNext</W> = {pcName} = <V>{hex(s.pcNext)}</V>.
        </p>
        {k === 'branch' && <Note>{s.taken ? `The ${name} condition held, so the branch is taken.` : `The ${name} condition did not hold, so execution continues with the next instruction.`}</Note>}
        {k === 'jalr' && <Note kind="key">This is the path the base processor was missing: the target comes from a <b>register</b>, so one jalr can return to whichever caller jumped here.</Note>}
      </>
    ),
  }

  // ---------- 10. Clock edge ----------
  const clock: Step = {
    key: 'clock', title: 'Clock edge — save the results', tagline: 'PC, registers and memory update together',
    wires: ['pcnext', ...(c.regWrite ? ['result', 'c_regwrite'] : []), ...(c.memWrite ? ['rd2_wd', 'alu_a', 'c_memwrite'] : [])],
    comps: ['pc', ...(c.regWrite ? ['rf'] : []), ...(c.memWrite ? ['dm'] : [])],
    body: (
      <>
        <p>The clock rises, and the three state elements capture their inputs:</p>
        <ul className="commit">
          <li className="is-on"><b>PC</b> ← PCNext<span className="commit-v">{hex(s.pc)} → <V>{hex(s.pcNext)}</V></span></li>
          <li className={c.regWrite ? 'is-on' : 'is-off'}>
            <b>Register file</b>{' '}
            {c.regWrite ? <>x{c.regWrite.reg} ← Result<span className="commit-v">{compact(c.regWrite.old)} → <V>{compact(c.regWrite.value)}</V></span></>
              : c.wroteX0 ? <span className="commit-v">write to x0 is discarded — x0 is always 0</span>
                : <span className="commit-v">no change (RegWrite = 0)</span>}
          </li>
          <li className={c.memWrite ? 'is-on' : 'is-off'}>
            <b>Data memory</b>{' '}
            {c.memWrite ? <>mem[{hex(c.memWrite.addr)}] ← WriteData<span className="commit-v">{compact(c.memWrite.old)} → <V>{compact(c.memWrite.value)}</V></span></>
              : <span className="commit-v">no change (MemWrite = 0)</span>}
          </li>
        </ul>
        <Note kind="key"><code>{a.canonical}</code> is finished — in exactly one clock cycle.</Note>
        <p>{next ? <>Next up, at {hex(s.pcNext)}: <code>{next.canonical}</code></> : <>There is no instruction at {hex(s.pcNext)}, so the program ends here.</>}</p>
      </>
    ),
  }

  return [fetch, split, control, regRead, extendStep, aluStep, memStep, resultStep, pcStep, clock]
}
