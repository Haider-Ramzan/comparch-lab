import type { ReactNode } from 'react'
import type { PipeCycle, PipeMachine, StageName, Tag } from '../../lib/pipeline.ts'
import { STAGE_TITLE } from '../../lib/pipeline.ts'
import { ALU_OPS } from '../../lib/cpu.ts'
import { compact, hex } from '../../lib/format.ts'
import { instrColor } from './PipeDatapath.tsx'

const op = (instr: number) => instr & 0x7f
/** Does the instruction really read rs1 / rs2? (The book's hazard unit does not ask; it compares the bit fields.) */
export const usesRs1 = (instr: number) => [0x33, 0x13, 0x03, 0x23, 0x63].includes(op(instr))
export const usesRs2 = (instr: number) => [0x33, 0x23, 0x63].includes(op(instr))
const kind = (instr: number) => ({ 0x33: 'R', 0x13: 'I', 0x03: 'lw', 0x23: 'sw', 0x63: 'beq', 0x6f: 'jal' } as Record<number, string>)[op(instr)] ?? '?'

export function Chip({ t, label }: { t: Tag | null; label: (t: Tag) => string }) {
  const c = instrColor(t)
  if (!t || !c) return <span className="pp-chip is-empty">bubble</span>
  return <span className="pp-chip" style={{ ['--ic' as string]: c }}><code>{label(t)}</code></span>
}

const v = (x: number) => <code>{compact(x >>> 0)}</code>
const r = (n: number) => <code>x{n}</code>

export interface Explained {
  stages: { k: StageName; t: Tag | null; body: ReactNode; note?: ReactNode }[]
  hazards: ReactNode[]
  edge: ReactNode[]
}

export function explain(c: PipeCycle, s: PipeMachine, label: (t: Tag) => string): Explained {
  const h = c.hazard
  const st = c.stages
  const L = (t: Tag | null) => <Chip t={t} label={label} />
  const out: Explained = { stages: [], hazards: [], edge: [] }

  // ---------- Fetch
  {
    const t = st.F
    let body: ReactNode
    if (t?.inProgram) body = <>Reads the instruction at {v(c.PCF)}: {L(t)}. The adder makes PCPlus4F = {v(c.PCPlus4F)}.</>
    else body = <>The PC ({v(c.PCF)}) is past the end of the program, so nothing is fetched (the memory gives 0, which decodes as a bubble).</>
    let note: ReactNode
    if (h.StallF) note = <>Stalled: the PC keeps {v(c.PCF)}, so the same instruction is fetched again next cycle.</>
    else if (h.FlushD && t?.inProgram) note = <>Fetched for nothing: the branch in Execute is taken, so FlushD clears it at the clock edge.</>
    out.stages.push({ k: 'F', t, body, note })
  }

  // ---------- Decode
  {
    const t = st.D
    let body: ReactNode, note: ReactNode
    if (!t?.inProgram) body = <>Empty: a bubble. The cleared register holds instruction 0, so the control unit puts out all zeros.</>
    else {
      const reads: ReactNode[] = []
      if (usesRs1(c.InstrD)) reads.push(<span key="1">{r(c.Rs1D)} = {v(c.RD1)}</span>)
      if (usesRs2(c.InstrD)) reads.push(<span key="2">{r(c.Rs2D)} = {v(c.RD2)}</span>)
      body = <>The control unit decodes {L(t)} (main decoder row: <b>{c.rowD ?? '—'}</b>){reads.length ? <>; the register file reads {reads.reduce<ReactNode[]>((a, x, i) => (i ? [...a, ' and ', x] : [x]), [])}</> : null}{kind(c.InstrD) !== 'R' && kind(c.InstrD) !== '?' ? <>; the immediate is {v(c.ImmExtD)}</> : null}.</>
      const raw = c.readAfterWrite.filter(x => (x.reg === c.Rs1D && usesRs1(c.InstrD)) || (x.reg === c.Rs2D && usesRs2(c.InstrD)))
      if (raw.length) note = <>{raw.map(x => <span key={x.reg}>{r(x.reg)} </span>)}was written by Writeback in the first half of this cycle, so Decode already reads the new value — no forwarding needed.</>
      if (h.StallD) note = <>Stalled: it needs the result of the <code>lw</code> in Execute, which is only ready after the Memory stage. It stays here for one more cycle.</>
      else if (h.FlushE && c.PCSrcE) note = <>Discarded at the clock edge (FlushE): it came after a taken branch.</>
    }
    out.stages.push({ k: 'D', t, body, note })
  }

  // ---------- Execute
  {
    const t = st.E, e = s.e
    let body: ReactNode, note: ReactNode
    if (!t?.inProgram) body = <>A bubble: no operation.</>
    else {
      const src = (f: number, reg: number, rf: number) => f === 2
        ? <>{r(reg)} forwarded from the Memory stage ({L(st.M)}): {v(s.m.ALUResultM)}</>
        : f === 1 ? <>{r(reg)} forwarded from the Writeback stage ({L(st.W)}): {v(c.ResultW)}</>
          : <>{r(reg)} from the register file: {v(rf)}</>
      const k = kind(t.instr)
      const opn = ALU_OPS[e.ctrl.ALUControl.toString(2).padStart(3, '0')]?.name ?? 'add'
      if (k === 'jal') {
        body = <>{L(t)}: Jump = 1, so PCSrcE = 1 and the next PC is PCTargetE = PCE + imm = {v(c.PCTargetE)}. It will write PC + 4 = {v(e.PCPlus4E)} to {r(e.RdE)} in Writeback.</>
      } else {
        body = <>{L(t)}: the ALU does <b>{opn}</b> with SrcA = {src(c.hazard.ForwardAE, e.Rs1E, e.RD1E)} and SrcB = {e.ctrl.ALUSrc ? <>the immediate {v(e.ImmExtE)}</> : src(c.hazard.ForwardBE, e.Rs2E, e.RD2E)}, giving {v(c.ALUResultE)}.</>
        if (k === 'beq') note = c.ZeroE
          ? <>The operands are equal (Zero = 1), so the branch is <b>taken</b>: PCSrcE = 1, the next PC is PCTargetE = {v(c.PCTargetE)}.</>
          : <>The operands differ (Zero = 0), so the branch is not taken — the guess "not taken" was right and nothing is lost.</>
        if (k === 'sw') note = <>The value to store is {src(c.hazard.ForwardBE, e.Rs2E, e.RD2E)}; it travels on as WriteDataM.</>
        if (k === 'lw' || k === 'sw') body = <>{body} That is the memory address.</>
      }
    }
    out.stages.push({ k: 'E', t, body, note })
  }

  // ---------- Memory
  {
    const t = st.M, m = s.m
    let body: ReactNode
    if (!t?.inProgram) body = <>A bubble: no memory access.</>
    else if (m.ResultSrcM === 1) body = <>{L(t)} reads memory at {v(m.ALUResultM & ~3)}: ReadDataM = {v(c.ReadDataM)}.</>
    else if (m.MemWriteM) body = <>{L(t)} writes {v(m.WriteDataM)} to memory at {v(m.ALUResultM & ~3)} (at the clock edge).</>
    else body = <>{L(t)} does not use memory; ALUResultM = {v(m.ALUResultM)} passes through.</>
    out.stages.push({ k: 'M', t, body })
  }

  // ---------- Writeback
  {
    const t = st.W, w = s.w
    let body: ReactNode
    if (!t?.inProgram) body = <>A bubble: nothing to write.</>
    else if (w.RegWriteW && w.RdW !== 0) body = <>{L(t)} writes {r(w.RdW)} ← {v(c.ResultW)} ({w.ResultSrcW === 1 ? 'from memory' : w.ResultSrcW === 2 ? 'PC + 4' : 'the ALU result'}) in the <b>first half</b> of the cycle, on the falling clock edge. It is finished.</>
    else if (w.RegWriteW) body = <>{L(t)} would write {r(0)}, which always stays 0. It is finished.</>
    else body = <>{L(t)} has nothing to write (RegWriteW = 0). It is finished.</>
    out.stages.push({ k: 'W', t, body })
  }

  // ---------- Hazard unit
  const e = s.e
  const fwdLine = (name: string, f: number, rs: number, src: 'A' | 'B') => {
    if (!st.E?.inProgram) return null
    const used = src === 'A' ? usesRs1(st.E.instr) : usesRs2(st.E.instr) && !e.ctrl.ALUSrc
    if (f === 2) return <><b>{name} = 10</b>: Rs{src === 'A' ? 1 : 2}E ({r(rs)}) = RdM and RegWriteM = 1, so the value comes from ALUResultM — the {L(st.M)} that is one stage ahead.</>
    if (f === 1) return <><b>{name} = 01</b>: Rs{src === 'A' ? 1 : 2}E ({r(rs)}) = RdW and RegWriteW = 1 (and not RdM), so the value comes from ResultW — the {L(st.W)} in Writeback.</>
    return used ? <>{name} = 00: {r(rs)} is not being written by the instructions in Memory or Writeback, so the register file value is up to date.</> : null
  }
  const fa = fwdLine('ForwardAE', h.ForwardAE, e.Rs1E, 'A'); if (fa) out.hazards.push(fa)
  const fb = fwdLine('ForwardBE', h.ForwardBE, e.Rs2E, 'B'); if (fb) out.hazards.push(fb)
  if (h.lwStall) {
    const which = [c.Rs1D === e.RdE ? 'Rs1D' : null, c.Rs2D === e.RdE ? 'Rs2D' : null].filter(Boolean).join(' and ')
    const real = (c.Rs1D === e.RdE && usesRs1(c.InstrD)) || (c.Rs2D === e.RdE && usesRs2(c.InstrD))
    out.hazards.push(<><b>lwStall = 1</b>: ResultSrcE₀ = 1 (a <code>lw</code> is in Execute) and {which} = RdE ({r(e.RdE)}). The loaded value only exists at the end of the Memory stage — too late to forward into Execute next cycle. So <b>StallF = StallD = 1</b> (the PC and IF/ID hold) and <b>FlushE = 1</b> (a bubble enters Execute).{!real && <> The instruction in Decode does not actually read {r(e.RdE)} here: the book's Hazard Unit only compares bit fields, so this stall costs a cycle without being needed.</>}</>)
  }
  if (c.PCSrcE) {
    const gone = c.flushed.filter(t => t.inProgram)
    out.hazards.push(<><b>PCSrcE = 1</b>: the {st.E?.inProgram && kind(st.E.instr) === 'jal' ? 'jump' : 'branch is taken'}, so <b>FlushD = FlushE = 1</b>. The processor had guessed "not taken" and already fetched {gone.length ? <>{gone.map((t, i) => <span key={t.seq}>{i ? ' and ' : ''}{L(t)}</span>)}</> : 'nothing useful'}; {gone.length ? 'those are' : 'the slots are'} cleared into bubbles. That is the 2-cycle branch misprediction penalty.</>)
  }
  if (!out.hazards.length) out.hazards.push(<>No hazards this cycle: no forwarding, no stall, no flush.</>)

  // ---------- clock edge
  out.edge.push(h.StallF ? <>PC keeps {v(c.PCF)} (StallF).</> : <>PC ← {v(c.PCFnext)}{c.PCSrcE ? ' (the branch target)' : ''}.</>)
  out.edge.push(h.FlushD ? <>IF/ID is cleared (FlushD): Decode gets a bubble.</> : h.StallD ? <>IF/ID holds (StallD): {L(st.D)} stays in Decode.</> : st.F?.inProgram ? <>{L(st.F)} moves into Decode.</> : <>IF/ID gets the empty word past the program.</>)
  out.edge.push(h.FlushE ? <>ID/EX is cleared (FlushE): a bubble moves into Execute{h.lwStall ? ' while the stalled instruction waits' : ''}.</> : st.D?.inProgram ? <>{L(st.D)} moves into Execute with its control signals.</> : <>A bubble moves into Execute.</>)
  if (st.E?.inProgram) out.edge.push(<>{L(st.E)} moves into Memory.</>)
  if (st.M?.inProgram) out.edge.push(<>{L(st.M)} moves into Writeback.</>)
  if (c.memWrite) out.edge.push(<>Data memory: mem[{v(c.memWrite.addr)}] ← {v(c.memWrite.value)}.</>)
  if (st.W?.inProgram) out.edge.push(<>{L(st.W)} has left the pipeline.</>)
  return out
}

export { hex, STAGE_TITLE }
