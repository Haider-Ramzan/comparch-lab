import { useEffect, useMemo, useRef, useState } from 'react'
import type { Assembled } from '../../lib/riscv.ts'
import { fieldsOf, hex32 } from '../../lib/riscv.ts'
import type { McMachine, McStateName } from '../../lib/multicycle.ts'
import { OP_NAME, STATES, TC_MULTI, TC_SINGLE, cycle, pathFor } from '../../lib/multicycle.ts'
import type { WireState } from '../../lib/machine.ts'
import { MC_COMPS, MC_FLOW, MC_WIRE_IDS, WRITE_COMP } from '../../lib/datapathMc.ts'
import { decode, disasm } from '../../lib/asm/decode.ts'
import { compact, hex } from '../../lib/format.ts'
import { BitGrid } from '../BitGrid.tsx'
import { drawerOpen } from '../ui.tsx'
import { McDatapath } from './McDatapath.tsx'
import { McFsm } from './McFsm.tsx'
import type { InstrInfo } from './mcSteps.tsx'
import { explainCycle, explainEdge } from './mcSteps.tsx'

export interface McLog { state: McStateName; op: number; ends: boolean }

export interface McRunState {
  m: McMachine
  history: McMachine[]
  log: McLog[]
  /** 0: during the cycle, 1: the clock edge at its end. */
  phase: 0 | 1
}

interface Props {
  program: Assembled[]
  initial: McMachine
  rs: McRunState
  setRs: (rs: McRunState) => void
  onEdit: () => void
  onEncode: (index: number) => void
}

const IDLE = Object.fromEntries(MC_WIRE_IDS.map(id => [id, 'idle'])) as Record<string, WireState>
const NONE = new Set<string>()

export function McRun({ program, initial, rs, setRs, onEdit, onEncode }: Props) {
  const { m, history, log, phase } = rs
  const byAddr = useMemo(() => new Map(program.map(p => [p.addr, p])), [program])
  const finished = m.state === 'Fetch' && !byAddr.has(m.pc)
  const c = useMemo(() => (finished ? null : cycle(m)), [m, finished])
  const stuck = !!c && c.next === null
  const [playing, setPlaying] = useState(false)

  // ----- which instruction this cycle belongs to
  const info: InstrInfo | null = useMemo(() => {
    if (!c) return null
    const fetching = c.state === 'Fetch'
    const word = fetching ? c.readData : c.instr
    const addr = fetching ? m.pc : m.oldPC
    const p = byAddr.get(addr)
    const text = p && (p.code >>> 0) === word ? p.canonical : (() => { const d = decode(word); return d.valid ? disasm(d) : `.word ${hex32(word)}` })()
    const op = word & 0x7f
    const path = pathFor(op)
    const storeHitsCode = c.state === 'MemWrite' && byAddr.has(c.adr & ~3)
    return { text, addr, word, op, path, nth: Math.max(1, path.indexOf(c.state) + 1), storeHitsCode }
  }, [c, m, byAddr])

  const explained = c && info ? (phase === 0 ? explainCycle(c, info) : explainEdge(c, info)) : null

  // ----- stepping
  const advance = (s: McRunState): McRunState | null => {
    const fin = s.m.state === 'Fetch' && !byAddr.has(s.m.pc)
    if (fin) return null
    const cy = cycle(s.m)
    if (cy.next === null) return null
    if (s.phase === 0) return { ...s, phase: 1 }
    return { m: cy.after, history: [...s.history, s.m], log: [...s.log, { state: cy.state, op: cy.op, ends: cy.next === 'Fetch' }], phase: 0 }
  }
  const next = () => { const n = advance(rs); if (n) setRs(n); else setPlaying(false) }
  const prev = () => {
    if (phase === 1) setRs({ ...rs, phase: 0 })
    else if (history.length) setRs({ m: history[history.length - 1], history: history.slice(0, -1), log: log.slice(0, -1), phase: 1 })
  }
  const skipCycle = () => {
    let s: McRunState | null = rs
    for (let i = 0; i < 2 && s; i++) { const n = advance(s); if (!n) break; s = n; if (s.phase === 0) break }
    if (s) setRs(s)
  }
  const finishInstr = () => {
    let s: McRunState = rs
    for (let i = 0; i < 20; i++) {
      const n = advance(s)
      if (!n) break
      s = n
      if (s.phase === 0 && s.m.state === 'Fetch') break
    }
    setRs(s)
  }
  const reset = () => { setPlaying(false); setRs({ m: initial, history: [], log: [], phase: 0 }) }

  const nextRef = useRef(next)
  const prevRef = useRef(prev)
  nextRef.current = next
  prevRef.current = prev
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t && /INPUT|TEXTAREA|SELECT|BUTTON|SUMMARY/.test(t.tagName) && e.key === ' ') return
      if (t && /INPUT|TEXTAREA|SELECT/.test(t.tagName)) return
      if (drawerOpen()) return
      if (e.key === 'ArrowRight' || e.key === ' ') { e.preventDefault(); nextRef.current() }
      if (e.key === 'ArrowLeft') { e.preventDefault(); prevRef.current() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  useEffect(() => {
    if (!playing) return
    if (finished || stuck) { setPlaying(false); return }
    const id = setTimeout(() => nextRef.current(), phase === 0 ? 1900 : 1100)
    return () => clearTimeout(id)
  }, [playing, finished, stuck, phase, m])

  // ----- what the diagram shows
  const states = useMemo(() => {
    if (!c) return IDLE
    const out = { ...IDLE }
    for (const id of MC_FLOW[c.state]) out[id] = phase === 0 ? 'active' : 'done'
    return out
  }, [c, phase])
  const comps = useMemo(() => new Set<string>(c && phase === 0 ? MC_COMPS[c.state] : []), [c, phase])
  const usedWrites = useMemo(() => {
    if (!c) return { flash: NONE, quiet: NONE }
    const decodeUse = (t: string) => c.state !== 'Decode' || (t === 'A' ? c.op !== 0b1101111 : t === 'WriteData' ? [0b0100011, 0b0110011, 0b1100011].includes(c.op) : t === 'ALUOut' ? [0b1100011, 0b1101111].includes(c.op) : true)
    const flash = new Set<string>(), quiet = new Set<string>()
    for (const w of c.writes) (w.matters && decodeUse(w.target) ? flash : quiet).add(WRITE_COMP[w.target])
    for (const id of flash) quiet.delete(id)
    return { flash, quiet }
  }, [c])
  const edge = phase === 1 && !!c
  const shown = edge && c ? c.after : m

  // ----- statistics
  const stats = useMemo(() => {
    let instrs = 0
    const byType: Record<string, { n: number; cycles: number }> = {}
    let run = 0
    for (const l of log) {
      run++
      if (l.ends) {
        instrs++
        const k = OP_NAME[l.op] ?? '?'
        byType[k] = byType[k] ?? { n: 0, cycles: 0 }
        byType[k].n++
        byType[k].cycles += run
        run = 0
      }
    }
    return { cycles: log.length, instrs, byType }
  }, [log])

  const changedRegs = new Set(edge && c ? c.writes.filter(w => w.target === 'reg').map(w => w.reg!) : [])
  const readRegs = new Set(c && phase === 0 && c.state === 'Decode' ? [c.rs1, c.rs2] : [])
  const memRows = useMemo(() => Object.keys(shown.mem).map(Number).sort((a, b) => a - b), [shown.mem])
  const curIndex = info ? program.findIndex(p => p.addr === info.addr) : -1
  const accessAddr = c && (c.state === 'Fetch' || c.state === 'MemRead' || c.state === 'MemWrite') ? c.adr & ~3 : null
  const memChanged = edge && c ? c.writes.find(w => w.target === 'mem')?.addr ?? null : null

  return (
    <div className="stage run mc-run">
      <div className="run-bar">
        <button className="btn btn--ghost btn--sm" onClick={onEdit}>← Edit program</button>
        {c && info ? (
          <div className="now">
            <span className="now-cycle">Cycle {history.length + 1}</span>
            <span className="now-state">S{STATES[c.state].num} · {c.state}</span>
            <span className="now-pc">{c.state === 'Fetch' ? 'fetching from' : 'instruction at'} {hex(info.addr)}</span>
            <code className="now-asm">{info.text}</code>
            {c.state !== 'Fetch' && curIndex >= 0 && (program[curIndex].code >>> 0) === info.word && <div className="now-bits"><BitGrid fields={fieldsOf(program[curIndex])} size="sm" /></div>}
            {curIndex >= 0 && <button className="now-hex" title="See how this instruction was encoded" onClick={() => onEncode(curIndex)}>{hex32(info.word)}</button>}
          </div>
        ) : (
          <div className="now"><span className="now-cycle">{finished ? 'Finished' : 'Stopped'}</span><span className="now-pc">PC {hex(m.pc)}</span><span className="now-asm now-asm--none">{finished ? 'no instruction at this address' : 'the FSM has no state for this opcode'}</span></div>
        )}
        <button className="btn btn--ghost btn--sm" onClick={reset} disabled={history.length === 0 && phase === 0}>↺ Restart</button>
      </div>

      <div className="run-main">
        <div className="run-left">
          {c && info && (
            <ol className="mc-path" aria-label="States of this instruction">
              {info.path.map((s, i) => {
                const cur = s === c.state
                const done = i < info.nth - 1
                return (
                  <li key={s} className={`mc-step ${cur ? 'is-current' : done ? 'is-done' : ''}`}>
                    <span className="mc-step-n">S{STATES[s].num}</span>
                    <span className="mc-step-t">{s}</span>
                    {cur && <span className="mc-step-ph">{phase === 0 ? 'during the cycle' : 'clock edge'}</span>}
                  </li>
                )
              })}
              <li className="mc-path-note">{OP_NAME[info.op] ?? 'unknown opcode'} · {info.path.length} cycles</li>
            </ol>
          )}

          <div className={`card dp-card ${edge ? 'is-clock' : ''}`}>
            <McDatapath c={c} states={states} comps={comps} flash={edge ? usedWrites.flash : NONE} quiet={edge ? usedWrites.quiet : NONE} shown={shown} edge={edge} />
            <div className="legend">
              <span><i className="lg lg--active" />used in this state</span>
              <span><i className="lg lg--ctrl" />control signal</span>
              <span><i className="lg lg--done" />{edge ? 'captured at this edge' : 'computed'}</span>
              <span><i className="lg lg--idle" />not used in this state</span>
              <span className="legend-hint">Hover any wire to see its value</span>
            </div>
          </div>

          <div className="mc-row">
            <section className="card mc-fsm-card">
              <div className="card-head"><h2>Main FSM</h2><span className="card-sub">Figure 7.45 · hover a state for its outputs</span></div>
              <McFsm current={c ? c.state : null} prev={log.length && phase === 0 && c ? log[log.length - 1].state : null} next={edge && c ? c.next : null} path={info?.path ?? []} />
            </section>
            <section className="card mc-perf">
              <div className="card-head"><h2>Cycles so far</h2></div>
              <div className="mc-perf-big">
                <div><b>{stats.cycles}</b><span>cycles</span></div>
                <div><b>{stats.instrs}</b><span>instructions done</span></div>
                <div><b>{stats.instrs ? (stats.cycles / stats.instrs).toFixed(2) : '—'}</b><span>CPI so far</span></div>
              </div>
              {Object.keys(stats.byType).length > 0 && (
                <table className="mini mc-types">
                  <thead><tr><th>Type</th><th>Count</th><th>Cycles each</th></tr></thead>
                  <tbody>
                    {Object.entries(stats.byType).map(([k, v]) => <tr key={k}><td>{k}</td><td>{v.n}</td><td>{v.cycles / v.n}</td></tr>)}
                  </tbody>
                </table>
              )}
              {stats.instrs > 0 && (
                <p className="mc-perf-cmp">With the book's delays (Table 7.7): <b>{stats.cycles} × {TC_MULTI} ps = {(stats.cycles * TC_MULTI).toLocaleString()} ps</b> multicycle, against {stats.instrs} × {TC_SINGLE} ps = {(stats.instrs * TC_SINGLE).toLocaleString()} ps single-cycle.</p>
              )}
            </section>
          </div>

          <div className="mc-row mc-row--state">
            <section className="card st-regs">
              <div className="card-head"><h2>Registers</h2><span className="card-sub">{edge ? 'after the clock edge' : 'during the cycle'}</span></div>
              <div className="regs">
                {shown.regs.map((val, i) => (
                  <div key={i} className={`reg ${val !== 0 ? 'is-set' : ''} ${changedRegs.has(i) ? 'is-changed' : readRegs.has(i) ? 'is-read' : ''}`} title={`x${i} = ${hex32(val)} (${val | 0})`}>
                    <span className="reg-n">x{i}</span>
                    <span className="reg-v">{compact(val)}</span>
                  </div>
                ))}
              </div>
            </section>
            <section className="card st-mem mc-mem">
              <div className="card-head"><h2>Memory</h2><span className="card-sub">instructions and data share it</span></div>
              {memRows.map(a => {
                const p = byAddr.get(a)
                const word = shown.mem[a]
                const isCode = !!p
                const overwritten = isCode && (p.code >>> 0) !== word
                return (
                  <div key={a} className={`mcm ${isCode ? 'is-code' : 'is-data'} ${a === accessAddr ? 'is-access' : ''} ${a === memChanged ? 'is-changed' : ''} ${isCode && a === (c?.state === 'Fetch' ? m.pc : info?.addr) ? 'is-current' : ''}`} title={hex32(word)}>
                    <span className="mcm-a">{hex(a)}</span>
                    <span className="mcm-v">{isCode ? hex32(word) : compact(word)}</span>
                    <span className="mcm-t">{isCode ? (overwritten ? 'overwritten!' : <button className="pr-hex" onClick={() => onEncode(program.indexOf(p))}>{p.canonical}</button>) : 'data'}</span>
                  </div>
                )
              })}
            </section>
          </div>
        </div>

        <aside className="card explain">
          {c && info && explained ? (
            <>
              <div className="ex-head">
                <div className="ex-count">Cycle {history.length + 1} · {phase === 0 ? 'during the cycle' : 'clock edge'}</div>
                <h2>{explained.title}</h2>
                <div className="ex-tag">{explained.tagline}</div>
              </div>
              <div className="ex-body" key={`${history.length}-${phase}`}>{explained.body}</div>
              <div className="ex-nav">
                <button className="btn btn--ghost" onClick={prev} disabled={phase === 0 && history.length === 0}>← Back</button>
                <button className={`btn btn--ghost ${playing ? 'is-on' : ''}`} onClick={() => setPlaying(!playing)} disabled={stuck} title="Advance automatically">{playing ? '❚❚ Pause' : '▶ Auto'}</button>
                <button className="btn btn--primary" onClick={next} disabled={stuck}>{stuck ? 'Stopped' : phase === 0 ? 'Clock edge →' : c.next === 'Fetch' ? 'Next instruction →' : 'Next cycle →'}</button>
              </div>
              <div className="ex-foot">
                <span>← → or Space to step</span>
                <span className="ex-foot-links">
                  {!stuck && <button className="link" onClick={skipCycle}>Skip to next cycle</button>}
                  {!stuck && <button className="link" onClick={finishInstr}>Finish this instruction</button>}
                </span>
              </div>
            </>
          ) : (
            <>
              <div className="ex-head">
                <div className="ex-count">Done</div>
                <h2>Program finished</h2>
                <div className="ex-tag">{stats.instrs} instruction{stats.instrs === 1 ? '' : 's'} in {stats.cycles} cycles{stats.instrs ? ` — CPI ${(stats.cycles / stats.instrs).toFixed(2)}` : ''}</div>
              </div>
              <div className="ex-body">
                <p>The FSM is back in Fetch, but the PC is <span className="v">{hex(m.pc)}</span> and there is no instruction of your program there, so the run stops.</p>
                {stats.instrs > 0 && (
                  <>
                    <h4>Multicycle vs single-cycle</h4>
                    <p>Each instruction took 3, 4 or 5 short cycles instead of one long one. With the book's delays (Table 7.7, Equation 7.4):</p>
                    <div className="eq">
                      <div><span className="eq-l">multicycle</span>{stats.cycles} cycles × {TC_MULTI} ps = <b>{(stats.cycles * TC_MULTI).toLocaleString()} ps</b></div>
                      <div><span className="eq-l">single-cycle</span>{stats.instrs} cycles × {TC_SINGLE} ps = <b>{(stats.instrs * TC_SINGLE).toLocaleString()} ps</b></div>
                    </div>
                    <p>{stats.cycles * TC_MULTI > stats.instrs * TC_SINGLE ? 'The multicycle processor is slower here' : 'The multicycle processor is faster here'}, as in the book's Example 7.8 (155 s against 75 s). Splitting lw into 5 steps did not make the cycle 5 times shorter: the memory step alone takes 200 ps, and every step pays the register overhead t<sub>pcq</sub> + t<sub>setup</sub> = 90 ps again. Its real advantage is cost — one memory and one adder.</p>
                  </>
                )}
              </div>
              <div className="ex-nav">
                <button className="btn btn--ghost" onClick={prev} disabled={history.length === 0}>← Back</button>
                <button className="btn btn--ghost" onClick={onEdit}>Edit program</button>
                <button className="btn btn--primary" onClick={reset}>↺ Run again</button>
              </div>
            </>
          )}
        </aside>
      </div>
    </div>
  )
}
