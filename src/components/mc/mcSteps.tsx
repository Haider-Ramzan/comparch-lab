// Explanations for each clock cycle of the multicycle processor, with the real values filled in.
// Every cycle is shown twice: "during the cycle" (what the FSM state makes the datapath compute) and
// "clock edge" (what the registers capture at the end of it).

import type { ReactNode } from 'react'
import type { FsmOut, McCycle, McStateName, McWrite } from '../../lib/multicycle.ts'
import { FSM_SIGNALS, OP, OP_NAME, STATES } from '../../lib/multicycle.ts'
import { ALU_DECODER, ALU_OPS } from '../../lib/cpu.ts'
import { bitsOf, hex32 } from '../../lib/riscv.ts'
import { compact, hex, signed } from '../../lib/format.ts'
import { Note, V, W } from '../steps.tsx'

export interface InstrInfo {
  /** Assembly text of the instruction this cycle belongs to. */
  text: string
  addr: number
  word: number
  op: number
  path: McStateName[]
  /** 1-based position of this cycle within the instruction. */
  nth: number
  /** True when the store address holds one of the program's instructions. */
  storeHitsCode: boolean
}

export interface Explained {
  title: string
  tagline: string
  body: ReactNode
}

const X = ({ n }: { n: number }) => <V>x{n}</V>
const S = (s: McStateName) => `S${STATES[s].num} ${s}`
const IMM_NAME: Record<string, string> = { '00': 'I-type', '01': 'S-type', '10': 'B-type', '11': 'J-type' }
const OPB = (op: number) => op.toString(2).padStart(7, '0')

const MEANING: Record<keyof FsmOut, Record<string, string>> = {
  AdrSrc: { 0: 'Adr = PC', 1: 'Adr = Result' },
  IRWrite: { 1: 'IR and OldPC load at the edge', 0: 'IR and OldPC hold their values' },
  ALUSrcA: { '00': 'SrcA = PC', '01': 'SrcA = OldPC', 10: 'SrcA = A' },
  ALUSrcB: { '00': 'SrcB = WriteData', '01': 'SrcB = ImmExt', 10: 'SrcB = 4' },
  ALUOp: { '00': 'add', '01': 'subtract', 10: 'funct3 / funct7 decide' },
  ResultSrc: { '00': 'Result = ALUOut', '01': 'Result = Data', 10: 'Result = ALUResult' },
  PCUpdate: { 1: 'PC loads Result', 0: '' },
  Branch: { 1: 'PC loads Result if Zero', 0: '' },
  RegWrite: { 1: 'rd ← Result at the edge', 0: '' },
  MemWrite: { 1: 'Mem[Adr] ← WriteData at the edge', 0: '' },
}

/** The Main FSM's outputs in this state, as the book lists them, plus the decoders' outputs. */
function CtrlTable({ c }: { c: McCycle }) {
  const listed = STATES[c.state].listed
  const aluRow = c.aluRowIndex === null ? null : ALU_DECODER[c.aluRowIndex]
  return (
    <table className="mini sigs mc-sigs">
      <tbody>
        {FSM_SIGNALS.map(k => {
          const isListed = listed[k] !== undefined
          const val = c.ctrl[k]
          return (
            <tr key={k} className={isListed ? 'is-on' : 'is-off'}>
              <td><span className="sig">{k}</span></td>
              <td><code>{val}</code></td>
              <td className="dim">{isListed ? MEANING[k][val] : val.includes('x') ? "don't care" : 'not asserted'}</td>
            </tr>
          )
        })}
        <tr className="is-derived"><td><span className="sig">ImmSrc</span></td><td><code>{c.ImmSrc}</code></td><td className="dim">Instr Decoder, from op{c.ImmSrc !== 'xx' ? ` (${IMM_NAME[c.ImmSrc]})` : ''}</td></tr>
        <tr className="is-derived"><td><span className="sig">ALUControl</span></td><td><code>{c.ALUControl}</code></td><td className="dim">ALU Decoder{c.ctrl.ALUOp === 'xx' ? ' (ALUOp is don\'t care)' : aluRow ? `: ${ALU_OPS[aluRow.ALUControl]?.name}` : ''}</td></tr>
        <tr className="is-derived"><td><span className="sig">PCWrite</span></td><td><code>{c.PCWrite}</code></td><td className="dim">PCUpdate + Branch · Zero</td></tr>
      </tbody>
    </table>
  )
}

const Eq = ({ l, children }: { l: ReactNode; children: ReactNode }) => (
  <div className="eq"><div><span className="eq-l">{l}</span>{children}</div></div>
)

function nextLine(c: McCycle, info: InstrInfo): ReactNode {
  if (!c.next) return null
  if (c.next === 'Fetch') return <p className="mc-next">This is the last state of <code>{info.text.split(' ')[0]}</code>: it finishes in <b>{info.path.length} cycles</b>. Next: <b>S0 Fetch</b> for the following instruction.</p>
  if (c.state === 'Decode') return <p className="mc-next">Next state: <b>{S(c.next)}</b>, because op = <code>{OPB(c.op)}</code> ({OP_NAME[c.op]}).</p>
  if (c.state === 'MemAdr') return <p className="mc-next">Next state: <b>{S(c.next)}</b>, because this is a{c.op === OP.lw ? ' load (lw)' : ' store (sw)'}.</p>
  return <p className="mc-next">Next state: <b>{S(c.next)}</b>.</p>
}

// ------------------------------------------------------------------------------------------- during

export function explainCycle(c: McCycle, info: InstrInfo): Explained {
  const name = info.text.split(' ')[0]
  const op = c.op
  const isBeq = op === OP.beq, isJal = op === OP.jal, isLw = op === OP.lw, isSw = op === OP.sw
  const aluName = ALU_OPS[c.ALUControl]?.name ?? 'add'
  const sym = ALU_OPS[c.ALUControl]?.symbol ?? '+'
  const tail = (extra?: ReactNode) => (
    <>
      {extra}
      <h4>Control signals in {S(c.state)}</h4>
      <CtrlTable c={c} />
      {nextLine(c, info)}
    </>
  )
  const head = `cycle ${info.nth} of ${info.path.length} · ${STATES[c.state].rt}`

  switch (c.state) {
    case 'Fetch':
      return {
        title: S('Fetch'), tagline: head,
        body: (
          <>
            <p className="mc-lead">Every instruction starts here. The FSM is a <b>Moore machine</b>: its outputs depend only on the state, so they are the same for every instruction — the processor doesn't know yet what it is fetching.</p>
            <p><b>Job 1 — fetch.</b> <W>AdrSrc = 0</W>, so the memory address is the PC, <V>{hex(c.before.pc)}</V>. The memory reads the word stored there:</p>
            <Eq l="ReadData"><V>{hex32(c.readData)}</V> <span className="dim">= <code>{info.text}</code></span></Eq>
            <p><W>IRWrite = 1</W>, so at the clock edge the <b>instruction register</b> captures it, and <b>OldPC</b> captures the PC. OldPC keeps this instruction's address, because PC will already have moved on.</p>
            <p><b>Job 2 — PC + 4, at the same time.</b> <W>ALUSrcA = 00</W> (SrcA = PC) and <W>ALUSrcB = 10</W> (SrcB = 4), <W>ALUOp = 00</W> (add):</p>
            <Eq l="ALUResult"><V>{hex(c.srcA)}</V> + 4 = <V>{hex(c.aluResult)}</V></Eq>
            <p><W>ResultSrc = 10</W> sends ALUResult <i>straight</i> to Result — not through ALUOut, which would be a cycle late. <W>PCUpdate = 1</W> makes PCWrite = 1, so the PC loads <V>{hex(c.result)}</V> at the edge.</p>
            {tail(<Note kind="key">The ALU would sit idle while the memory is busy, so the book uses it to compute PC + 4 here. That saves a whole extra state (Figures 7.35 and 7.36).</Note>)}
          </>
        ),
      }

    case 'Decode': {
      const target = c.aluResult
      return {
        title: S('Decode'), tagline: head,
        body: (
          <>
            <p className="mc-lead">The instruction is now in IR: <code>{info.text}</code>. Its bit fields are wired straight to the hardware, so three things happen at once.</p>
            <p><b>1 · Decode.</b> The Main FSM looks at op = <code>{OPB(op)}</code>{OP_NAME[op] ? <> — <b>{OP_NAME[op]}</b></> : ' — an opcode it does not know'}. The Instruction Decoder turns op into <W>ImmSrc = {c.ImmSrc}</W>{c.ImmSrc !== 'xx' ? ` (${IMM_NAME[c.ImmSrc]} immediate)` : ' (no immediate)'}.</p>
            <p><b>2 · Read registers.</b> A1 = Instr[19:15] = <X n={c.rs1} />, so RD1 = <V>{compact(c.rd1)}</V>; A2 = Instr[24:20] = <X n={c.rs2} />, so RD2 = <V>{compact(c.rd2)}</V>. At the edge they go into registers <b>A</b> and <b>WriteData</b>.
              {isJal && <> (jal has immediate bits there — the values are read anyway and never used.)</>}
              {(isLw || op === OP.itype) && <> ({name} only needs rs1: Instr[24:20] is part of its immediate, so WriteData is never used.)</>}
            </p>
            <p><b>3 · A possible branch target.</b> <W>ALUSrcA = 01</W> picks OldPC (PC already holds PC + 4), <W>ALUSrcB = 01</W> picks ImmExt = <V>{signed(c.immExt)}</V>:</p>
            <Eq l="ALUResult"><V>{hex(c.srcA)}</V> + {signed(c.immExt)} = <V>{hex(target)}</V></Eq>
            {isBeq && <p>This <b>is</b> beq's branch target. It goes into ALUOut and waits there: in the next state the ALU will compare the registers, and if they are equal the PC takes this address.</p>}
            {isJal && <p>This <b>is</b> jal's jump target (ImmSrc = 11 builds the J-type offset). It waits in ALUOut for the JAL state.</p>}
            {!isBeq && !isJal && c.next && <p>{name} has no use for it — the target is computed for every instruction because the ALU is free, and it is simply overwritten in the next state.</p>}
            {!c.next && <Note kind="skip">The Main FSM in Figure 7.45 has arcs out of Decode only for lw, sw, R-type, I-type ALU, jal and beq. op = <code>{OPB(op)}</code> is none of them, so the processor has no next state and stops here.</Note>}
            {tail(<Note kind="key">The ALU is otherwise idle in Decode, so the book computes the branch target here, before it even knows the instruction is a branch. That is why beq needs only 3 cycles (Figure 7.41).</Note>)}
          </>
        ),
      }
    }

    case 'MemAdr':
      return {
        title: S('MemAdr'), tagline: head,
        body: (
          <>
            <p className="mc-lead">{isLw ? 'lw' : 'sw'} needs the memory address rs1 + imm.</p>
            <p><W>ALUSrcA = 10</W> picks register <b>A</b>, which captured <X n={c.rs1} /> = <V>{compact(c.srcA)}</V> at the end of Decode. <W>ALUSrcB = 01</W> picks ImmExt = <V>{signed(c.immExt)}</V> — {isSw ? <>an <b>S-type</b> immediate (ImmSrc = 01): sw splits it across Instr[31:25] and Instr[11:7], because Instr[11:7] would be rd and sw has no rd</> : <>an <b>I-type</b> immediate (ImmSrc = 00), Instr[31:20]</>}. <W>ALUOp = 00</W> means add:</p>
            <Eq l="ALUResult"><V>{hex(c.srcA)}</V> + {signed(c.immExt)} = <V>{hex(c.aluResult)}</V></Eq>
            <p>At the edge the address goes into <b>ALUOut</b>, ready for the next state.</p>
            {(c.aluResult & 3) !== 0 && <Note kind="skip">The address is not a multiple of 4. This memory works in whole words and ignores the low two bits, so it uses <V>{hex(c.aluResult & ~3)}</V>.</Note>}
            {tail()}
          </>
        ),
      }

    case 'MemRead':
      return {
        title: S('MemRead'), tagline: head,
        body: (
          <>
            <p className="mc-lead">Now the <b>same memory</b> that held the instruction reads the data.</p>
            <p><W>ResultSrc = 00</W> puts ALUOut = <V>{hex(c.before.aluOut)}</V> on Result, and <W>AdrSrc = 1</W> makes Result the memory address. (In Figure 7.27 the Adr mux's input 1 is wired to Result, so this is how ALUOut reaches it.)</p>
            <Eq l="ReadData">mem[<V>{hex(c.adr & ~3)}</V>] = <V>{compact(c.readData)}</V></Eq>
            <p>At the edge the <b>Data</b> register captures it. IRWrite is 0, so the IR still holds <code>{info.text}</code> even though the memory output changed.</p>
            {tail(<Note kind="key">This is why one memory is enough: the instruction was read in Fetch, the data is read now, in a different cycle.</Note>)}
          </>
        ),
      }

    case 'MemWB':
      return {
        title: S('MemWB'), tagline: head,
        body: (
          <>
            <p className="mc-lead">Write the loaded word into rd.</p>
            <p><W>ResultSrc = 01</W> picks the Data register: Result = <V>{compact(c.result)}</V>. The register file's write port is wired permanently — A3 = Instr[11:7] = <X n={c.rd} />, WD3 = Result — and <W>RegWrite = 1</W> enables it.</p>
            <Eq l={<>x{c.rd}</>}>← <V>{compact(c.result)}</V> at the clock edge</Eq>
            {c.rd === 0 && <Note kind="skip">rd is x0, which is hard-wired to 0. The write is ignored.</Note>}
            {tail()}
          </>
        ),
      }

    case 'MemWrite':
      return {
        title: S('MemWrite'), tagline: head,
        body: (
          <>
            <p className="mc-lead">Store rs2 at the address computed in MemAdr.</p>
            <p><W>ResultSrc = 00</W> and <W>AdrSrc = 1</W> route ALUOut = <V>{hex(c.before.aluOut)}</V> to the memory address. The memory's WD input is wired to the <b>WriteData</b> register, which captured <X n={c.rs2} /> = <V>{compact(c.before.writeData)}</V> back in Decode. <W>MemWrite = 1</W>:</p>
            <Eq l={<>mem[{hex(c.adr & ~3)}]</>}>← <V>{compact(c.before.writeData)}</V> at the clock edge</Eq>
            {info.storeHitsCode && <Note kind="skip">That address holds one of your program's instructions. Instructions and data share one memory, so this store <b>overwrites the program</b> — when the PC gets there, the new word is what will be fetched.</Note>}
            {tail(<Note>The book's table under Figure 7.45 prints this state as "Mem[ALUOut] ← rd". The value really comes from rs2 (the WriteData register), as the book's text says — sw has no rd.</Note>)}
          </>
        ),
      }

    case 'ExecuteR':
    case 'ExecuteI': {
      const isR = c.state === 'ExecuteR'
      const aluRow = c.aluRowIndex === null ? null : ALU_DECODER[c.aluRowIndex]
      return {
        title: S(c.state), tagline: head,
        body: (
          <>
            <p className="mc-lead">Do the arithmetic of <code>{info.text}</code>.</p>
            <p><W>ALUSrcA = 10</W>: SrcA = A = <X n={c.rs1} /> = <V>{compact(c.srcA)}</V>. <W>ALUSrcB = {isR ? '00' : '01'}</W>: SrcB = {isR ? <>WriteData = <X n={c.rs2} /> = <V>{compact(c.srcB)}</V></> : <>ImmExt = <V>{signed(c.immExt)}</V> (I-type, ImmSrc = 00)</>}.</p>
            <p><W>ALUOp = 10</W> hands the choice to the <b>ALU Decoder</b>: funct3 = <code>{bitsOf(c.instr, 14, 12)}</code>, op₅ = {c.op5}, funct7₅ = {c.funct7b5} → <W>ALUControl = {c.ALUControl}</W> ({aluRow ? aluRow.instr : aluName}).</p>
            <Eq l="ALUResult">{compact(c.srcA)} {sym} {compact(c.srcB)} = <V>{compact(c.aluResult)}</V></Eq>
            {!isR && c.funct3 === 0 && c.funct7b5 === 1 && <Note>Instr[30] is 1 here because the immediate is negative. The ALU Decoder only treats it as "subtract" when op₅ is also 1 (R-type), so addi still adds.</Note>}
            <p>At the edge the result goes into <b>ALUOut</b>; the next state writes it to the register file.</p>
            {tail()}
          </>
        ),
      }
    }

    case 'ALUWB':
      return {
        title: S('ALUWB'), tagline: head,
        body: (
          <>
            <p className="mc-lead">{isJal ? 'Save the return address in rd.' : 'Write the result into rd.'}</p>
            <p><W>ResultSrc = 00</W> picks ALUOut = <V>{isJal ? hex(c.result) : compact(c.result)}</V>{isJal ? <> — the return address computed in the JAL state</> : <>, computed in the previous state</>}. With A3 = <X n={c.rd} /> and <W>RegWrite = 1</W>:</p>
            <Eq l={<>x{c.rd}</>}>← <V>{isJal ? hex(c.result) : compact(c.result)}</V> at the clock edge</Eq>
            {c.rd === 0 && <Note kind="skip">rd is x0, which is hard-wired to 0. The write is ignored{isJal ? ' — this is how j (jal x0, …) jumps without saving a return address' : ''}.</Note>}
            {tail(<Note>ALUWB is shared: R-type, I-type ALU and jal all end here, because they all just write ALUOut to rd.</Note>)}
          </>
        ),
      }

    case 'BEQ': {
      const taken = c.zero === 1
      return {
        title: S('BEQ'), tagline: head,
        body: (
          <>
            <p className="mc-lead">Compare rs1 and rs2, and branch if they are equal.</p>
            <p><W>ALUSrcA = 10</W>, <W>ALUSrcB = 00</W> pick A = <X n={c.rs1} /> = <V>{compact(c.srcA)}</V> and WriteData = <X n={c.rs2} /> = <V>{compact(c.srcB)}</V>. <W>ALUOp = 01</W> means subtract:</p>
            <Eq l="ALUResult">{compact(c.srcA)} − {compact(c.srcB)} = <V>{compact(c.aluResult)}</V>, so <W>Zero = {c.zero}</W></Eq>
            <p>Meanwhile <W>ResultSrc = 00</W> puts ALUOut on Result — it still holds the target computed in Decode, <V>{hex(c.result)}</V> — and Result is wired to the PC's input. <W>Branch = 1</W>, so:</p>
            <Eq l="PCWrite">Branch · Zero = 1 · {c.zero} = <V>{c.PCWrite}</V></Eq>
            <p>{taken ? <>The registers are equal: at the edge the PC loads <V>{hex(c.result)}</V>. <b>Branch taken.</b></> : <>Not equal: the PC is not written and keeps <V>{hex(c.before.pc)}</V> — Fetch already set it to PC + 4. <b>Branch not taken.</b></>}</p>
            {tail(<Note>ALUOut is overwritten with rs1 − rs2 at the same edge, but the target has already been used by then — registers only change at the edge.</Note>)}
          </>
        ),
      }
    }

    case 'JAL':
      return {
        title: S('JAL'), tagline: head,
        body: (
          <>
            <p className="mc-lead">Jump, and work out the return address.</p>
            <p><b>Jump.</b> <W>ResultSrc = 00</W> puts ALUOut — the jump target from Decode, <V>{hex(c.result)}</V> — on Result. <W>PCUpdate = 1</W>, so the PC loads it at the edge.</p>
            <p><b>Return address, at the same time.</b> <W>ALUSrcA = 01</W> (OldPC = <V>{hex(c.srcA)}</V>) and <W>ALUSrcB = 10</W> (4):</p>
            <Eq l="ALUResult"><V>{hex(c.srcA)}</V> + 4 = <V>{hex(c.aluResult)}</V></Eq>
            <p>It goes into ALUOut at the edge, and ALUWB writes it to rd in the next cycle.</p>
            {tail(<Note kind="key">Why OldPC + 4 and not PC? The PC already holds OldPC + 4 (from Fetch), so PC + 4 would be one instruction too far — and the PC is being overwritten with the target anyway.</Note>)}
          </>
        ),
      }
  }
}

// ------------------------------------------------------------------------------------------- edge

const REG_LABEL: Record<McWrite['target'], string> = { PC: 'PC', IR: 'IR', OldPC: 'OldPC', A: 'A', WriteData: 'WriteData', ALUOut: 'ALUOut', Data: 'Data', reg: '', mem: '' }

function why(w: McWrite, c: McCycle): string {
  const op = c.op
  switch (w.target) {
    case 'PC': return c.state === 'Fetch' ? 'the address of the next instruction' : c.state === 'BEQ' ? 'branch taken: the target' : 'the jump target'
    case 'IR': return 'the instruction stays here for all of its cycles'
    case 'OldPC': return 'this instruction\'s own address, for targets and the return address'
    case 'A': return op === OP.jal ? 'not used by jal' : 'rs1, for the next state'
    case 'WriteData': return op === OP.sw ? 'rs2 — the value sw will store' : op === OP.rtype || op === OP.beq ? 'rs2, for the next state' : 'not used by this instruction'
    case 'ALUOut':
      if (c.state === 'Decode') return op === OP.beq ? 'the branch target, used in BEQ' : op === OP.jal ? 'the jump target, used in JAL' : 'a possible target — not needed, overwritten next cycle'
      if (c.state === 'MemAdr') return `the address ${op === OP.lw ? 'MemRead' : 'MemWrite'} will use`
      if (c.state === 'JAL') return 'the return address ALUWB will write to rd'
      return 'the result ALUWB will write to rd'
    case 'Data': return 'the loaded word, for MemWB'
    case 'reg': return 'rd'
    case 'mem': return 'the stored word'
  }
}

function usedLater(w: McWrite, c: McCycle): boolean {
  if (!w.matters) return false
  if (c.state !== 'Decode') return true
  if (w.target === 'A') return c.op !== OP.jal
  if (w.target === 'WriteData') return c.op === OP.sw || c.op === OP.rtype || c.op === OP.beq
  if (w.target === 'ALUOut') return c.op === OP.beq || c.op === OP.jal
  return true
}

export function explainEdge(c: McCycle, info: InstrInfo): Explained {
  const useful = c.writes.filter(w => usedLater(w, c))
  const rest = c.writes.filter(w => !usedLater(w, c))
  const fmt = (w: McWrite, v: number) => (w.target === 'IR' ? hex32(v) : w.target === 'PC' || w.target === 'OldPC' ? hex(v) : compact(v))
  const name = (w: McWrite) => (w.target === 'reg' ? `x${w.reg}` : w.target === 'mem' ? `mem[${hex(w.addr!)}]` : REG_LABEL[w.target])
  const done = c.next === 'Fetch'

  return {
    title: `Clock edge — end of ${S(c.state)}`,
    tagline: done ? `${info.text.split(' ')[0]} complete in ${info.path.length} cycles` : `the FSM moves to ${c.next ? S(c.next) : '—'}`,
    body: (
      <>
        <p className="mc-lead">On the rising edge, every register captures its input at once. Nothing else changes in between — that is what lets each state use the values the previous state left behind.</p>
        <h4>Written, and used later</h4>
        {useful.length === 0 && <p className="dim">Nothing that is needed later.</p>}
        <div className="mc-writes">
          {useful.map((w, i) => (
            <div key={i} className="mc-w is-used">
              <span className="mc-w-n">{name(w)}</span>
              <span className="mc-w-v"><span className="dim">{fmt(w, w.old)}</span> → <b>{fmt(w, w.value)}</b></span>
              <span className="mc-w-why">{why(w, c)}</span>
            </div>
          ))}
        </div>
        {rest.length > 0 && (
          <>
            <h4>Also written, never used</h4>
            <p className="mc-rest">{rest.map((w, i) => <span key={i}><b>{name(w)}</b> ← {fmt(w, w.value)}{i < rest.length - 1 ? ' · ' : ''}</span>)}</p>
            <p className="dim mc-small">A, WriteData, ALUOut and Data have <b>no enable</b>: they load on every edge. Whatever they capture here is simply never read.</p>
          </>
        )}
        <h4>Held</h4>
        <ul className="mc-held">
          {c.ctrl.IRWrite !== '1' && <li>IR and OldPC keep their values — IRWrite = 0.</li>}
          {!c.PCWrite && <li>The PC keeps <V>{hex(c.before.pc)}</V> — PCWrite = 0{c.state === 'BEQ' ? ' (branch not taken)' : ''}.</li>}
          {c.ctrl.RegWrite !== '1' && <li>The register file is not written — RegWrite = 0.</li>}
          {c.ctrl.MemWrite !== '1' && <li>Memory is not written — MemWrite = 0.</li>}
        </ul>
        {done
          ? <Note kind="key"><code>{info.text}</code> took <b>{info.path.length} cycles</b>: {info.path.map(s => `S${STATES[s].num}`).join(' → ')}. The FSM returns to <b>S0 Fetch</b>.</Note>
          : c.next && <Note>The FSM's state register now holds <b>{S(c.next)}</b>. Its outputs change, and the next cycle begins.</Note>}
      </>
    ),
  }
}
