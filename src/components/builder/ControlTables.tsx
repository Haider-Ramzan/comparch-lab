import { useState } from 'react'
import type { AluRow, Design, MainRow } from '../../lib/builder.ts'
import { ALU_OPS, BOOK_ALU, BOOK_MAIN, BOOK_SIGNALS, INTERNAL, addSignal, bitsOk, removeSignal } from '../../lib/builder.ts'

interface Props {
  d: Design
  setD: (d: Design, snapshot?: boolean) => void
  onError: (msg: string) => void
  /** Main decoder row used by the current cycle on the Run tab, if any. */
  activeMain?: number | null
  activeAlu?: number | null
}

/** A bit-pattern cell: accepts only 0, 1 (and x when allowed) of the right length. */
function BitCell({ value, width, allowX = true, onChange, label }: { value: string; width: number; allowX?: boolean; onChange: (v: string) => void; label: string }) {
  const [draft, setDraft] = useState<string | null>(null)
  const text = draft ?? value
  const good = bitsOk(text, width, allowX)
  return (
    <input
      className={`bd-bit ${good ? '' : 'is-bad'}`}
      value={text}
      size={Math.max(2, width)}
      maxLength={width}
      spellCheck={false}
      aria-label={label}
      aria-invalid={!good}
      title={good ? undefined : `${width} character${width > 1 ? 's' : ''} of 0, 1${allowX ? ' or x (don\'t care)' : ''}`}
      onChange={e => {
        const v = e.target.value.toLowerCase().replace(allowX ? /[^01x]/g : /[^01]/g, '')
        setDraft(v)
        if (bitsOk(v, width, allowX)) onChange(v)
      }}
      onBlur={() => setDraft(null)}
    />
  )
}

export function ControlTables({ d, setD, onError, activeMain, activeAlu }: Props) {
  const [newName, setNewName] = useState('')
  const [newWidth, setNewWidth] = useState(1)

  const setMain = (i: number, r: Partial<MainRow>) => setD({ ...d, main: d.main.map((x, j) => (j === i ? { ...x, ...r } : x)) }, true)
  const setVal = (i: number, sig: string, v: string) => setMain(i, { values: { ...d.main[i].values, [sig]: v } })
  const setAlu = (i: number, r: Partial<AluRow>) => setD({ ...d, alu: d.alu.map((x, j) => (j === i ? { ...x, ...r } : x)) }, true)
  const moveAlu = (i: number, by: number) => {
    const j = i + by
    if (j < 0 || j >= d.alu.length) return
    const alu = d.alu.slice(); [alu[i], alu[j]] = [alu[j], alu[i]]
    setD({ ...d, alu }, true)
  }
  const addRow = () => setD({ ...d, main: [...d.main, { name: 'new', op: '0000000', funct3: 'xxx', values: Object.fromEntries(d.signals.map(s => [s.name, '0'.repeat(s.width)])) }] }, true)
  const addAlu = () => setD({ ...d, alu: [...d.alu, { aluop: 'xx', funct3: 'xxx', op5: 'x', f75: 'x', ctrl: '000', note: '' }] }, true)
  const addSig = () => {
    const r = addSignal(d, newName, newWidth)
    if (!r.ok) { onError(r.why); return }
    setD(r.design, true); setNewName('')
  }
  const delSig = (name: string) => { const r = removeSignal(d, name); if (r.ok) setD(r.design, true); else onError(r.why) }
  const resetTables = () => setD({ ...d, signals: [...BOOK_SIGNALS.map(s => ({ ...s })), ...d.signals.filter(s => !s.book)], main: BOOK_MAIN.map(r => ({ ...r, values: { ...r.values, ...Object.fromEntries(d.signals.filter(s => !s.book).map(s => [s.name, '0'.repeat(s.width)])) } })), alu: BOOK_ALU.map(r => ({ ...r })) }, true)
  const dupOp = (i: number) => d.main.findIndex((r, j) => j < i && r.op === d.main[i].op && r.funct3 === d.main[i].funct3) >= 0

  return (
    <div className="bd-tables">
      <section className="card">
        <div className="card-head">
          <h2>Main decoder</h2>
          <div className="ex-row">
            <button className="btn btn--ghost btn--sm" onClick={addRow}>+ Add instruction</button>
            <button className="btn btn--ghost btn--sm" onClick={resetTables}>Reset to the book's tables</button>
          </div>
        </div>
        <p className="card-p">Each row says what the control signals are for one opcode (Table 7.3, plus jal). The first row that matches the instruction's op and funct3 is used; an instruction that matches no row gets 0 on every signal. <b>x</b> is a don't care (driven as 0).</p>
        <div className="bd-tblwrap">
          <table className="mini bd-tbl">
            <thead>
              <tr>
                <th>Instruction</th><th>op</th><th>funct3</th>
                {d.signals.map(s => <th key={s.name} className={INTERNAL.has(s.name) ? 'is-int' : ''} title={INTERNAL.has(s.name) ? 'Used inside the control unit' : `${s.width}-bit output of the control unit`}>{s.name}{s.book ? '' : ' ✦'}</th>)}
                <th aria-label="Remove" />
              </tr>
            </thead>
            <tbody>
              {d.main.map((r, i) => (
                <tr key={i} className={`${activeMain === i ? 'is-current' : ''} ${dupOp(i) ? 'is-ignored' : ''}`}>
                  <td><input className="bd-name-in" value={r.name} onChange={e => setMain(i, { name: e.target.value })} aria-label={`Name of row ${i + 1}`} /></td>
                  <td><BitCell value={r.op} width={7} allowX={false} onChange={v => setMain(i, { op: v })} label={`Opcode of ${r.name}`} /> <span className="dim bd-dec">{parseInt(r.op, 2)}</span></td>
                  <td><BitCell value={r.funct3} width={3} onChange={v => setMain(i, { funct3: v })} label={`funct3 of ${r.name}`} /></td>
                  {d.signals.map(s => <td key={s.name}><BitCell value={r.values[s.name] ?? '0'.repeat(s.width)} width={s.width} onChange={v => setVal(i, s.name, v)} label={`${s.name} for ${r.name}`} /></td>)}
                  <td><button className="icon-btn" onClick={() => setD({ ...d, main: d.main.filter((_, j) => j !== i) }, true)} aria-label={`Remove ${r.name}`} title="Remove this row">✕</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {d.main.some((_, i) => dupOp(i)) && <p className="note note--skip bd-note">A greyed row matches the same op and funct3 as a row above it, so it is never used.</p>}
      </section>

      <div className="bd-cols2">
        <section className="card">
          <div className="card-head"><h2>Control signals</h2></div>
          <p className="card-p">Every signal except ALUOp, Branch and Jump is an output of the control unit on the canvas. Add your own to drive the parts you add, for example the select of a new mux.</p>
          <ul className="bd-sigs">
            {d.signals.map(s => (
              <li key={s.name}>
                <code>{s.name}</code> <span className="dim">{s.width} bit{s.width > 1 ? 's' : ''}{INTERNAL.has(s.name) ? ' · inside the control unit' : ''}{s.book ? ' · book' : ''}</span>
                {!s.book && <button className="link" onClick={() => delSig(s.name)}>remove</button>}
              </li>
            ))}
            <li><code>ALUControl</code> <span className="dim">3 bits · from the ALU decoder</span></li>
            <li><code>PCSrc</code> <span className="dim">1 bit · Branch · Zero + Jump</span></li>
          </ul>
          <div className="bd-addsig">
            <input value={newName} onChange={e => setNewName(e.target.value)} placeholder="New signal name" aria-label="New signal name" onKeyDown={e => { if (e.key === 'Enter') addSig() }} />
            <select value={newWidth} onChange={e => setNewWidth(Number(e.target.value))} aria-label="Width">
              {[1, 2, 3, 4, 5].map(w => <option key={w} value={w}>{w} bit{w > 1 ? 's' : ''}</option>)}
            </select>
            <button className="btn btn--primary btn--sm" onClick={addSig} disabled={!newName.trim()}>Add signal</button>
          </div>
          <p className="card-p bd-tiny">PCSrc = Branch · Zero + Jump is fixed, as in the book. For another branch condition (bne, for example), add a signal and combine it with Zero using gates on the canvas; the help explains how.</p>
        </section>

        <section className="card">
          <div className="card-head">
            <h2>ALU decoder</h2>
            <button className="btn btn--ghost btn--sm" onClick={addAlu}>+ Add row</button>
          </div>
          <p className="card-p">Turns ALUOp (from the main decoder), funct3, op₅ and funct7₅ into ALUControl (Table 7.2). The first matching row wins, so order matters: sub comes before add.</p>
          <div className="bd-tblwrap">
            <table className="mini bd-tbl">
              <thead><tr><th>ALUOp</th><th>funct3</th><th>op₅</th><th>funct7₅</th><th>ALUControl</th><th>Note</th><th aria-label="Order" /></tr></thead>
              <tbody>
                {d.alu.map((r, i) => (
                  <tr key={i} className={activeAlu === i ? 'is-current' : ''}>
                    <td><BitCell value={r.aluop} width={2} onChange={v => setAlu(i, { aluop: v })} label={`ALUOp of row ${i + 1}`} /></td>
                    <td><BitCell value={r.funct3} width={3} onChange={v => setAlu(i, { funct3: v })} label={`funct3 of row ${i + 1}`} /></td>
                    <td><BitCell value={r.op5} width={1} onChange={v => setAlu(i, { op5: v })} label={`op5 of row ${i + 1}`} /></td>
                    <td><BitCell value={r.f75} width={1} onChange={v => setAlu(i, { f75: v })} label={`funct7 bit 5 of row ${i + 1}`} /></td>
                    <td><BitCell value={r.ctrl} width={3} allowX={false} onChange={v => setAlu(i, { ctrl: v })} label={`ALUControl of row ${i + 1}`} /> <span className="dim bd-dec">{ALU_OPS[parseInt(r.ctrl, 2)] ?? '— gives 0'}</span></td>
                    <td><input className="bd-name-in bd-note-in" value={r.note} onChange={e => setAlu(i, { note: e.target.value })} aria-label={`Note for row ${i + 1}`} /></td>
                    <td className="bd-order">
                      <button className="icon-btn" onClick={() => moveAlu(i, -1)} disabled={i === 0} aria-label="Move up">↑</button>
                      <button className="icon-btn" onClick={() => moveAlu(i, 1)} disabled={i === d.alu.length - 1} aria-label="Move down">↓</button>
                      <button className="icon-btn" onClick={() => setD({ ...d, alu: d.alu.filter((_, j) => j !== i) }, true)} aria-label="Remove row">✕</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="card-p bd-tiny">The ALU (Figure 5.18) does 000 add · 001 subtract · 010 and · 011 or · 101 set less than; the other codes give 0. No matching row gives 000.</p>
        </section>
      </div>
    </div>
  )
}
