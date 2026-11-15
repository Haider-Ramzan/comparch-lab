// Builds the ten teaching steps for one instruction, with the real values filled in.

import type { ReactNode } from 'react'
import type { Assembled } from '../lib/riscv.ts'
import { bitsOf, hex32 } from '../lib/riscv.ts'
import type { Commit, Signals } from '../lib/cpu.ts'
import { ALU_DECODER, ALU_OPS, MAIN_DECODER } from '../lib/cpu.ts'
import type { CompId, WireId } from '../lib/datapath.ts'
import { compact, hex, nibbles, signed } from '../lib/format.ts'

export interface Step {
  key: string
  title: string
  tagline: string
  wires: WireId[]
  comps: CompId[]
  body: ReactNode
}

export const V = ({ children }: { children: ReactNode }) => <span className="v">{children}</span>
export const Sig = ({ children }: { children: ReactNode }) => <span className="sig">{children}</span>
export const W = ({ children }: { children: ReactNode }) => <span className="w">{children}</span>
export const Note = ({ children, kind = 'info' }: { children: ReactNode; kind?: 'info' | 'skip' | 'key' }) => (
  <div className={`note note--${kind}`}>{children}</div>
)

const X = ({ n }: { n: number }) => <span className="v">x{n}</span>

const IMM_TYPE: Record<string, string> = { '00': 'I-type', '01': 'S-type', '10': 'B-type', '11': 'J-type' }

function extendPieces(s: Signals): { label: string; bits: string; sign?: boolean; zero?: boolean }[] {
  const i = s.instr
  const sign = bitsOf(i, 31, 31)
  switch (s.ImmSrc) {
    case '00': return [{ label: '20 copies of Instr[31]', bits: sign, sign: true }, { label: 'Instr[31:20]', bits: bitsOf(i, 31, 20) }]
    case '01': return [{ label: '20 copies of Instr[31]', bits: sign, sign: true }, { label: 'Instr[31:25]', bits: bitsOf(i, 31, 25) }, { label: 'Instr[11:7]', bits: bitsOf(i, 11, 7) }]
    case '10': return [{ label: '20 copies of Instr[31]', bits: sign, sign: true }, { label: 'Instr[7]', bits: bitsOf(i, 7, 7) }, { label: 'Instr[30:25]', bits: bitsOf(i, 30, 25) }, { label: 'Instr[11:8]', bits: bitsOf(i, 11, 8) }, { label: 'always 0', bits: '0', zero: true }]
    default: return [{ label: '12 copies of Instr[31]', bits: sign, sign: true }, { label: 'Instr[19:12]', bits: bitsOf(i, 19, 12) }, { label: 'Instr[20]', bits: bitsOf(i, 20, 20) }, { label: 'Instr[30:21]', bits: bitsOf(i, 30, 21) }, { label: 'always 0', bits: '0', zero: true }]
  }
}

export function buildSteps(a: Assembled, s: Signals, c: Commit, next: Assembled | undefined): Step[] {
  const k = s.kind
  const usesRs1 = k !== 'jal'
  const usesRs2 = k === 'rtype' || k === 'store' || k === 'branch'
  const usesRd = k === 'rtype' || k === 'ialu' || k === 'load' || k === 'jal'
  const hasImm = k !== 'rtype'
  const usesAlu = k !== 'jal'
  const aluOp = ALU_OPS[s.ALUControl]
  const aluRow = s.aluRowIndex === null ? null : ALU_DECODER[s.aluRowIndex]
  const name = a.def.name

  // ---------- 1. Fetch ----------
  const fetch: Step = {
    key: 'fetch', title: 'Fetch the instruction', tagline: 'PC → Instruction Memory → Instr',
    wires: ['pc_im', 'instr'], comps: ['pc', 'im'],
    body: (
      <>
        <p>The <b>PC</b> register holds the address of the instruction to run: <V>{hex(s.pc)}</V>.</p>
        <p>That address goes into the <b>A</b> input of the Instruction Memory, and the memory puts the 32-bit word stored there on <W>Instr</W>:</p>
        <div className="eq">
          <div><span className="eq-l">Instr</span><V>{hex32(s.instr)}</V></div>
          <div className="eq-bits">{nibbles(bitsOf(s.instr, 31, 0))}</div>
          <div className="eq-sub">the machine code for <code>{a.canonical}</code></div>
        </div>
        <Note>Reading is <b>combinational</b>: the output simply follows the address. No clock edge is needed.</Note>
        <Note kind="key">In the real circuit, every step you are about to see happens within <b>one clock cycle</b>, as signals ripple through the wires. We slow it down and follow the signals in order.</Note>
      </>
    ),
  }

  // ---------- 2. Split ----------
  const rows: { bits: string; field: string; val: string; to: string; meaning: ReactNode; used: boolean }[] = [
    { bits: '6:0', field: 'op', val: bitsOf(s.instr, 6, 0), to: 'Control Unit', meaning: <>opcode {s.op}</>, used: true },
    { bits: '14:12', field: 'funct3', val: bitsOf(s.instr, 14, 12), to: 'Control Unit', meaning: k === 'jal' ? <>immediate bits here — ignored</> : <>funct3</>, used: k !== 'jal' },
    { bits: '30', field: 'funct7', val: String(s.funct7b5), to: 'Control Unit', meaning: k === 'rtype' ? <>funct7 bit 5</> : <>an immediate bit here — ignored</>, used: k === 'rtype' },
    { bits: '19:15', field: 'rs1', val: bitsOf(s.instr, 19, 15), to: 'Register File A1', meaning: usesRs1 ? <>rs1 = x{s.a1}</> : <>immediate bits here — x{s.a1} is read, then ignored</>, used: usesRs1 },
    { bits: '24:20', field: 'rs2', val: bitsOf(s.instr, 24, 20), to: 'Register File A2', meaning: usesRs2 ? <>rs2 = x{s.a2}</> : <>immediate bits here — x{s.a2} is read, then ignored</>, used: usesRs2 },
    { bits: '11:7', field: 'rd', val: bitsOf(s.instr, 11, 7), to: 'Register File A3', meaning: usesRd ? <>rd = x{s.a3}</> : <>immediate bits here — harmless, RegWrite will be 0</>, used: usesRd },
    { bits: '31:7', field: 'imm', val: '25 bits', to: 'Extend', meaning: hasImm ? <>the immediate is somewhere in here</> : <>no immediate in an R-type — ignored</>, used: hasImm },
  ]
  const split: Step = {
    key: 'split', title: 'Split the instruction', tagline: 'Slices of Instr fan out to their destinations',
    wires: ['i_op', 'i_f3', 'i_f7', 'i_a1', 'i_a2', 'i_a3', 'i_ext'], comps: ['ctrl', 'rf', 'ext'],
    body: (
      <>
        <p><W>Instr</W> is 32 parallel wires. Fixed slices of it are wired to fixed places, and they all arrive <b>at the same time</b> — before the processor even knows what kind of instruction this is.</p>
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
        <Note>This is why the fields sit in the same position in every format: the wires never have to move.</Note>
      </>
    ),
  }

  // ---------- 3. Control ----------
  const sigMeaning: { n: string; v: string; m: ReactNode }[] = [
    { n: 'RegWrite', v: s.RegWrite, m: s.RegWrite === '1' ? 'a register will be written at the end of the cycle' : 'no register is written' },
    { n: 'ImmSrc', v: s.ImmSrc, m: s.ImmSrc === 'xx' ? 'don\'t care — there is no immediate' : `Extend builds an ${IMM_TYPE[s.ImmSrc]} immediate` },
    { n: 'ALUSrc', v: s.ALUSrc, m: s.ALUSrc === 'x' ? 'don\'t care — the ALU is not used' : s.ALUSrc === '1' ? 'ALU second input = the immediate' : 'ALU second input = register rs2' },
    { n: 'MemWrite', v: s.MemWrite, m: s.MemWrite === '1' ? 'data memory will store a word' : 'data memory is not written' },
    { n: 'ResultSrc', v: s.ResultSrc, m: s.ResultSrc === 'xx' ? 'don\'t care — nothing is written to a register' : s.ResultSrc === '00' ? 'Result = ALUResult' : s.ResultSrc === '01' ? 'Result = ReadData (from memory)' : 'Result = PC + 4 (return address)' },
    { n: 'Branch', v: s.Branch, m: s.Branch === '1' ? 'branch if the ALU says Zero' : 'not a conditional branch' },
    { n: 'Jump', v: s.Jump, m: s.Jump === '1' ? 'always jump' : 'not a jump' },
    { n: 'ALUOp', v: s.ALUOp, m: s.ALUOp === '00' ? 'ALU decoder: just add (address)' : s.ALUOp === '01' ? 'ALU decoder: subtract (compare)' : s.ALUOp === '10' ? 'ALU decoder: look at funct3 / funct7' : 'don\'t care — the ALU is not used' },
  ]
  const control: Step = {
    key: 'control', title: 'Control unit decides', tagline: 'Opcode in, control signals out',
    wires: ['c_regwrite', 'c_immsrc', 'c_alusrc', 'c_alucontrol', 'c_memwrite', 'c_resultsrc'], comps: ['ctrl'],
    body: (
      <>
        <p>The Control Unit is plain combinational logic with two parts.</p>
        <h4>1 · Main decoder</h4>
        <p>It looks only at <b>op</b> = <V>{bitsOf(s.instr, 6, 0)}</V> ({s.op}) → this is <b>{s.row.label}</b>.</p>
        <table className="mini sigs">
          <tbody>
            {sigMeaning.map(r => (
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
              {' '}→ <Sig>ALUControl</Sig> = <V>{s.ALUControl}</V> (<b>{aluRow.opName}</b>).
            </p>
            {s.ALUOp === '10' && s.funct3 === 0 && (
              <Note>add, sub and addi all have funct3 = 000. Only <code>11</code> means subtract: op₅ = 1 (a real R-type) <b>and</b> funct7₅ = 1. {k === 'ialu' && s.funct7b5 === 1 && <>Here funct7₅ is 1 only because the immediate is negative — op₅ = 0 stops that from being mistaken for sub.</>}</Note>
            )}
          </>
        ) : (
          <p><Sig>ALUOp</Sig> = <code>xx</code> → <Sig>ALUControl</Sig> is a don't care. jal does not need the ALU at all.</p>
        )}
        <Note><Sig>PCSrc</Sig> is not known yet — it depends on the ALU's Zero flag, so it comes later.</Note>
        <details className="tt">
          <summary>See the full main decoder truth table</summary>
          <table className="mini tt-table">
            <thead><tr><th>Instr</th><th>op</th><th>RegWrite</th><th>ImmSrc</th><th>ALUSrc</th><th>MemWrite</th><th>ResultSrc</th><th>Branch</th><th>ALUOp</th><th>Jump</th></tr></thead>
            <tbody>
              {MAIN_DECODER.map(r => (
                <tr key={r.op} className={r.op === s.op ? 'is-current' : ''}>
                  <td>{r.label}</td><td>{r.op}</td><td>{r.RegWrite}</td><td>{r.ImmSrc}</td><td>{r.ALUSrc}</td><td>{r.MemWrite}</td><td>{r.ResultSrc}</td><td>{r.Branch}</td><td>{r.ALUOp}</td><td>{r.Jump}</td>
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
              {ALU_DECODER.map((r, i) => (
                <tr key={i} className={i === s.aluRowIndex ? 'is-current' : ''}>
                  <td>{r.ALUOp}</td><td>{r.funct3}</td><td>{r.opf7}</td><td>{r.instr}</td><td>{r.ALUControl} ({r.opName})</td>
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
        <p>The register file reads two registers at once — again combinationally, no clock needed.</p>
        <div className="eq">
          <div className={usesRs1 ? '' : 'is-ignored'}><span className="eq-l">A1 = {s.a1}</span> <W>RD1</W> = value of <X n={s.a1} /> = <V>{compact(s.rd1)}</V></div>
          <div className={usesRs2 ? '' : 'is-ignored'}><span className="eq-l">A2 = {s.a2}</span> <W>RD2</W> = value of <X n={s.a2} /> = <V>{compact(s.rd2)}</V></div>
        </div>
        {k === 'jal' && <Note kind="skip"><b>jal reads no registers.</b> The A1 and A2 inputs are really immediate bits, so the register file reads x{s.a1} and x{s.a2} anyway. Nothing will use those values.</Note>}
        {usesRs1 && <p><W>RD1</W> goes straight to the ALU as <W>SrcA</W>.</p>}
        {k === 'rtype' && <p><W>RD2</W> is the second operand. It waits at input 0 of the SrcB mux.</p>}
        {k === 'branch' && <p><W>RD2</W> is the value to compare against. It waits at input 0 of the SrcB mux.</p>}
        {k === 'store' && <p><W>RD2</W> is the <b>value to store</b>. It travels on <W>WriteData</W> to the data memory's WD input.</p>}
        {(k === 'ialu' || k === 'load') && <Note kind="skip">RD2 is not needed: bits 24:20 are part of the immediate in an I-type, so whatever x{s.a2} holds is ignored (ALUSrc = 1 will pick the immediate instead).</Note>}
        {(s.a1 === 0 && usesRs1 || s.a2 === 0 && usesRs2) && <Note>x0 is hard-wired to 0. Reading it always gives 0.</Note>}
      </>
    ),
  }

  // ---------- 5. Extend ----------
  const pieces = hasImm ? extendPieces(s) : []
  const extendStep: Step = {
    key: 'extend', title: 'Extend the immediate', tagline: 'ImmSrc → Extend → ImmExt',
    wires: ['c_immsrc', 'immext_b', 'immext_t'], comps: ['ext'],
    body: hasImm ? (
      <>
        <p>The immediate bits are scattered inside the instruction. <Sig>ImmSrc</Sig> = <code>{s.ImmSrc}</code> tells the Extend unit to use the <b>{IMM_TYPE[s.ImmSrc]}</b> layout and build a full 32-bit number:</p>
        <div className="pieces">
          {pieces.map((p, i) => (
            <div key={i} className={`piece ${p.sign ? 'piece--sign' : ''} ${p.zero ? 'piece--zero' : ''}`}>
              <code>{p.sign ? `${p.bits}${p.bits}${p.bits}…` : p.bits}</code>
              <span>{p.label}</span>
            </div>
          ))}
        </div>
        <div className="eq">
          <div><span className="eq-l">ImmExt</span><V>{hex32(s.immExt)}</V> = <V>{signed(s.immExt)}</V></div>
        </div>
        <Note><b>Sign extension:</b> Instr[31] is always the sign bit. It is {bitsOf(s.instr, 31, 31)}, so the upper bits are filled with {bitsOf(s.instr, 31, 31)}s and the value stays {(s.immExt | 0) < 0 ? 'negative' : 'positive'} in 32 bits.</Note>
        {(k === 'branch' || k === 'jal') && <Note>Branch and jump offsets are always even, so bit 0 is not stored in the instruction. The Extend unit puts the 0 back.</Note>}
        <p>
          <W>ImmExt</W> is wired to two places: the SrcB mux and the PCTarget adder.{' '}
          {k === 'branch' || k === 'jal' ? <>For {name}, the <b>PCTarget adder</b> is the one that matters.</> : <>For {name}, the <b>SrcB mux</b> is the one that matters.</>}
        </p>
      </>
    ) : (
      <>
        <Note kind="skip"><b>Nothing to do here.</b> An R-type instruction has no immediate — both operands are registers.</Note>
        <p><Sig>ImmSrc</Sig> is a don't care (<code>xx</code>). The Extend unit still outputs <i>something</i> built from bits 31:7, but <Sig>ALUSrc</Sig> = 0 means the ALU never looks at it.</p>
      </>
    ),
  }

  // ---------- 6. ALU ----------
  const aluMeaning: Record<string, ReactNode> = {
    load: <>This is the <b>memory address</b> to read from: base register + offset.</>,
    store: <>This is the <b>memory address</b> to write to: base register + offset.</>,
    rtype: <>This is the answer that will be written into x{s.a3}.</>,
    ialu: <>This is the answer that will be written into x{s.a3}.</>,
    branch: <>beq compares by <b>subtracting</b>. The result itself is thrown away — only the Zero flag matters.</>,
  }
  const aluStep: Step = {
    key: 'alu', title: 'ALU computes', tagline: 'SrcA, SrcB, ALUControl → ALUResult, Zero',
    wires: ['c_alusrc', 'c_alucontrol', 'rd1', 'srcb', 'alu_a', 'alu_r', 'zero', ...(s.ALUSrc === '1' ? ['immext_b'] as WireId[] : ['rd2_b'] as WireId[])],
    comps: ['srcbmux', 'alu'],
    body: usesAlu && aluOp ? (
      <>
        <p><W>SrcA</W> = RD1 = <V>{compact(s.srcA)}</V>.</p>
        <p><Sig>ALUSrc</Sig> = <code>{s.ALUSrc}</code> → the SrcB mux picks {s.ALUSrc === '1' ? <>the immediate <W>ImmExt</W></> : <>the register value <W>RD2</W></>}, so <W>SrcB</W> = <V>{compact(s.srcB)}</V>.</p>
        <p><Sig>ALUControl</Sig> = <code>{s.ALUControl}</code> → the ALU performs <b>{aluOp.name}</b>:</p>
        <div className="eq eq--big">
          {s.ALUControl === '101'
            ? <div>({signed(s.srcA)} &lt; {signed(s.srcB)}) ? 1 : 0 = <V>{compact(s.aluResult)}</V></div>
            : <div>{compact(s.srcA)} {aluOp.symbol} {(s.srcB | 0) < 0 && s.ALUControl !== '010' && s.ALUControl !== '011' ? `(${compact(s.srcB)})` : compact(s.srcB)} = <V>{compact(s.aluResult)}</V></div>}
          <div className="eq-sub"><W>ALUResult</W> = {hex32(s.aluResult)}</div>
        </div>
        <p>{aluMeaning[k]}</p>
        {k === 'branch' ? (
          <Note kind="key"><W>Zero</W> = <V>{s.zero}</V> — the result is {s.zero ? 'exactly 0, so the two registers are equal' : 'not 0, so the two registers are different'}. Zero travels back to the Control Unit.</Note>
        ) : (
          <Note kind="skip"><W>Zero</W> = {s.zero}, but Branch = 0, so the Control Unit ignores it.</Note>
        )}
      </>
    ) : (
      <>
        <Note kind="skip"><b>jal does not use the ALU.</b> Its target is computed by the separate PCTarget adder, and the value it writes is PC + 4 from the other adder.</Note>
        <p><Sig>ALUSrc</Sig> and <Sig>ALUControl</Sig> are don't cares. The ALU still produces an output, but the Result mux will not select it.</p>
      </>
    ),
  }

  // ---------- 7. Data memory ----------
  const memStep: Step = {
    key: 'memory', title: 'Data memory', tagline: k === 'load' ? 'Read a word' : k === 'store' ? 'Get ready to write a word' : 'Not used by this instruction',
    wires: ['alu_a', 'rd2_wd', 'c_memwrite', 'readdata'], comps: ['dm'],
    body: k === 'load' ? (
      <>
        <p><W>ALUResult</W> = <V>{hex(s.aluResult)}</V> drives the memory's address input <b>A</b>.</p>
        <p><Sig>MemWrite</Sig> = 0, so the memory only reads. The word at that address appears on <b>RD</b>:</p>
        <div className="eq eq--big"><div>mem[{hex(s.memAddr)}] = <V>{compact(s.readData)}</V></div><div className="eq-sub"><W>ReadData</W> = {hex32(s.readData)}</div></div>
        {s.memAddr !== s.aluResult && <Note>The address is not a multiple of 4. This memory stores whole words and ignores the bottom two address bits, so it reads from {hex(s.memAddr)}.</Note>}
        <Note>Like the register file, data memory <b>reads</b> without waiting for the clock.</Note>
      </>
    ) : k === 'store' ? (
      <>
        <p>Two values arrive at the memory:</p>
        <div className="eq">
          <div><span className="eq-l">A</span><W>ALUResult</W> = <V>{hex(s.aluResult)}</V> — where to write</div>
          <div><span className="eq-l">WD</span><W>WriteData</W> = RD2 = <V>{compact(s.writeData)}</V> — what to write</div>
        </div>
        <p><Sig>MemWrite</Sig> = <V>1</V> arms the write enable (WE).</p>
        {s.memAddr !== s.aluResult && <Note>The address is not a multiple of 4. This memory stores whole words and ignores the bottom two address bits, so it writes to {hex(s.memAddr)}.</Note>}
        <Note kind="key">Nothing is stored yet! <b>Writing</b> happens only at the rising clock edge — the last step.</Note>
      </>
    ) : (
      <>
        <Note kind="skip"><b>{name} does not touch data memory.</b></Note>
        <p><Sig>MemWrite</Sig> = 0, so nothing can be written.</p>
        <p>The memory still reads whatever sits at address ALUResult and puts it on ReadData — hardware cannot "switch off". {s.ResultSrc === 'xx' ? 'Nobody uses it.' : <>The Result mux will simply not select it (<Sig>ResultSrc</Sig> ≠ 01).</>}</p>
      </>
    ),
  }

  // ---------- 8. Result ----------
  const resName = s.ResultSrc === '00' ? 'ALUResult' : s.ResultSrc === '01' ? 'ReadData' : 'PCPlus4'
  const resWires: WireId[] = s.ResultSrc === '00' ? ['alu_r'] : s.ResultSrc === '01' ? ['readdata'] : ['pc_add4', 'four', 'pc4_res']
  const resultStep: Step = {
    key: 'result', title: 'Choose the result', tagline: 'ResultSrc → Result → WD3',
    wires: ['c_resultsrc', 'c_regwrite', 'result', ...resWires],
    comps: s.ResultSrc === '10' ? ['resmux', 'add4', 'rf'] : ['resmux', 'rf'],
    body: usesRd ? (
      <>
        <p>The Result mux decides which value goes back to the register file:</p>
        <table className="mini">
          <tbody>
            <tr className={s.ResultSrc === '00' ? 'is-current' : 'is-ignored'}><td><code>00</code></td><td>ALUResult</td><td><code>{compact(s.aluResult)}</code></td></tr>
            <tr className={s.ResultSrc === '01' ? 'is-current' : 'is-ignored'}><td><code>01</code></td><td>ReadData</td><td><code>{compact(s.readData)}</code></td></tr>
            <tr className={s.ResultSrc === '10' ? 'is-current' : 'is-ignored'}><td><code>10</code></td><td>PCPlus4</td><td><code>{hex(s.pcPlus4)}</code></td></tr>
          </tbody>
        </table>
        <p><Sig>ResultSrc</Sig> = <code>{s.ResultSrc}</code> → <W>Result</W> = {resName} = <V>{s.ResultSrc === '10' ? hex(s.result) : compact(s.result)}</V>.</p>
        {k === 'jal' && <Note kind="key">This is the <b>link</b> in "jump and link": {hex(s.pc)} + 4 = {hex(s.pcPlus4)} is the address of the instruction right after the jal — the place to come back to.</Note>}
        <p><W>Result</W> loops back to the register file's <b>WD3</b> input. With <Sig>RegWrite</Sig> = 1 and A3 = {s.a3}, register <X n={s.a3} /> is ready to be overwritten.</p>
        {s.a3 === 0 && <Note>The destination is x0, which is hard-wired to 0, so the write will have no effect.</Note>}
        <Note kind="key">Not written yet — register writes also wait for the clock edge.</Note>
      </>
    ) : (
      <>
        <Note kind="skip"><b>{name} does not write a register.</b></Note>
        <p><Sig>RegWrite</Sig> = 0, so the register file ignores whatever is on WD3. That is why <Sig>ResultSrc</Sig> can be a don't care (<code>xx</code>).</p>
        <p>It is also why it does not matter that bits 11:7 (which feed A3) are immediate bits in {k === 'store' ? 'an S-type' : 'a B-type'} instruction.</p>
      </>
    ),
  }

  // ---------- 9. Next PC ----------
  const taken = s.PCSrc === 1
  const pcStep: Step = {
    key: 'nextpc', title: 'Work out the next PC', tagline: 'PCPlus4 or PCTarget? PCSrc decides',
    wires: ['pc_add4', 'four', 'pc4_mux', 'pc_tgt', 'immext_t', 'pctarget', 'zero', 'c_pcsrc', 'pcnext'],
    comps: ['add4', 'addt', 'pcmux', 'ctrl'],
    body: (
      <>
        <p>Two dedicated adders have been working in parallel the whole time:</p>
        <div className="eq">
          <div><span className="eq-l"><W>PCPlus4</W></span>{hex(s.pc)} + 4 = <V>{hex(s.pcPlus4)}</V></div>
          <div className={k === 'branch' || k === 'jal' ? '' : 'is-ignored'}><span className="eq-l"><W>PCTarget</W></span>{hex(s.pc)} + ({signed(s.immExt)}) = <V>{hex(s.pcTarget)}</V></div>
        </div>
        {k !== 'branch' && k !== 'jal' && <Note kind="skip">PCTarget is meaningless for {name} — it is just PC plus whatever the Extend unit produced. It will not be selected.</Note>}
        <p>The Control Unit now finishes its last signal:</p>
        <div className="eq eq--big">
          <div><Sig>PCSrc</Sig> = (Branch AND Zero) OR Jump</div>
          <div>= ({s.Branch} AND {s.zero}) OR {s.Jump} = <V>{s.PCSrc}</V></div>
        </div>
        <p>
          {k === 'branch' && taken && <>The registers were equal, so the <b>branch is taken</b>. </>}
          {k === 'branch' && !taken && <>The registers were different, so the <b>branch is not taken</b>. </>}
          {k === 'jal' && <>A jump is always taken. </>}
          The PC mux picks input {s.PCSrc}: <W>PCNext</W> = {taken ? 'PCTarget' : 'PCPlus4'} = <V>{hex(s.pcNext)}</V>.
        </p>
        {(k === 'branch' || k === 'jal') && <Note>The offset is measured from <b>this instruction's own address</b> ({hex(s.pc)}), not from PC + 4. That is why the target adder takes PC directly.</Note>}
      </>
    ),
  }

  // ---------- 10. Clock edge ----------
  const clock: Step = {
    key: 'clock', title: 'Clock edge — save the results', tagline: 'PC, registers and memory update together',
    wires: ['pcnext', ...(c.regWrite ? ['result', 'c_regwrite'] as WireId[] : []), ...(c.memWrite ? ['rd2_wd', 'alu_a', 'c_memwrite'] as WireId[] : [])],
    comps: ['pc', ...(c.regWrite ? ['rf'] as CompId[] : []), ...(c.memWrite ? ['dm'] as CompId[] : [])],
    body: (
      <>
        <p>All the signals have settled. Now the clock rises, and the three <b>state elements</b> capture what is waiting at their inputs:</p>
        <ul className="commit">
          <li className="is-on">
            <b>PC</b> ← PCNext
            <span className="commit-v">{hex(s.pc)} → <V>{hex(s.pcNext)}</V></span>
          </li>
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
