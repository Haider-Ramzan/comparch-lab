import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Assembled } from '../../lib/riscv.ts'
import { hex32 } from '../../lib/riscv.ts'
import type { PipeCycle, PipeMachine, Program, Tag } from '../../lib/pipeline.ts'
import { STAGE_ORDER, STAGE_TITLE, TC_MULTI, TC_PIPE, TC_SINGLE, multicycleCycles, pipeCycle, pipeDone, statsOf } from '../../lib/pipeline.ts'
import { decode, disasm } from '../../lib/asm/decode.ts'
import { compact } from '../../lib/format.ts'
import { drawerOpen, isTyping } from '../ui.tsx'
import { PipeDatapath, instrColor } from './PipeDatapath.tsx'
import { PipeDiagram } from './PipeDiagram.tsx'
import { Chip, explain } from './pipeSteps.tsx'

interface Props {
  program: Assembled[]
  prog: Program
  initial: PipeMachine
  onEdit: () => void
}

interface RunState { ms: PipeMachine[]; cs: PipeCycle[]; pos: number }
const MAX_RUN = 2000

export function PipeRun({ program, prog, initial, onEdit }: Props) {
  const start = useCallback((): RunState => ({ ms: [initial], cs: pipeDone(initial, prog) ? [] : [pipeCycle(initial, prog)], pos: 0 }), [initial, prog])
  const [rs, setRs] = useState<RunState>(start)
  const [playing, setPlaying] = useState(false)
  const [paused, setPaused] = useState(false)
  useEffect(() => { setRs(start()); setPlaying(false); setPaused(false) }, [start])

  const byAddr = useMemo(() => new Map(program.map(p => [p.addr, p])), [program])
  const label = useCallback((t: Tag) => {
    const p = byAddr.get(t.pc)
    if (p && (p.code >>> 0) === (t.instr >>> 0)) return p.source.trim().replace(/\s+/g, ' ') // the text as written, with your register names
    const d = decode(t.instr)
    return d.valid ? disasm(d) : `.word ${hex32(t.instr)}`
  }, [byAddr])

  const { ms, cs, pos } = rs
  const s = ms[pos]
  const c: PipeCycle | undefined = cs[pos]
  const finished = !c

  const step = (r: RunState): RunState | null => {
    if (r.pos >= r.cs.length) return null
    const np = r.pos + 1
    if (np < r.ms.length) return { ...r, pos: np }
    const m2 = r.cs[r.pos].after
    return { ms: [...r.ms, m2], cs: pipeDone(m2, prog) ? r.cs : [...r.cs, pipeCycle(m2, prog)], pos: np }
  }
  const next = () => { const n = step(rs); if (n) setRs(n); else setPlaying(false) }
  const back = () => { setPlaying(false); setRs(r => ({ ...r, pos: Math.max(0, r.pos - 1) })) }
  const restart = () => { setPlaying(false); setPaused(false); setRs(r => ({ ...r, pos: 0 })) }
  const runToEnd = () => {
    setPlaying(false)
    let r: RunState = rs, n = 0
    // extend in place for speed
    const ms2 = rs.ms.slice(0, rs.pos + 1), cs2 = rs.cs.slice(0, rs.pos + 1)
    r = { ms: ms2, cs: cs2, pos: rs.pos }
    while (r.pos < r.cs.length && n < MAX_RUN) {
      const m2 = r.cs[r.pos].after
      r.ms.push(m2)
      if (!pipeDone(m2, prog)) r.cs.push(pipeCycle(m2, prog))
      r.pos++; n++
    }
    setPaused(r.pos < r.cs.length)
    setRs({ ...r })
  }

  useEffect(() => {
    if (!playing) return
    const t = setInterval(() => setRs(r => { const n = step(r); if (!n) { setPlaying(false); return r } return n }), 750)
    return () => clearInterval(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target) || drawerOpen()) return
      if (e.key === 'ArrowRight') { e.preventDefault(); next() }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); back() }
      else if (e.key === ' ' && !(e.target as HTMLElement)?.closest?.('button')) { e.preventDefault(); setPlaying(p => !p) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const done = cs.slice(0, pos)
  const stats = statsOf(done)
  const ex = c ? explain(c, s, label) : null
  const prev = pos > 0 ? ms[pos - 1] : null

  // timing comparison over the instructions finished so far
  const retiredTags = done.map(x => x.retired).filter((t): t is Tag => !!t && t.inProgram)
  const multiCycles = retiredTags.reduce((a, t) => a + multicycleCycles(t.instr), 0)
  // cycles that are neither instructions, the fill, nor load stalls: the 2-cycle branch penalties
  const lost = Math.max(0, stats.cycles - stats.retired - 4 - stats.stalls)

  return (
    <div className="stage pp-run">
      <div className="card pp-bar">
        <div className="pp-bar-l">
          <span className="pp-cycle">{finished ? 'Done' : `Cycle ${c.cycle}`}</span>
          <div className="pp-stagechips">
            {c && STAGE_ORDER.map(k => (
              <span key={k} className="pp-sc"><span className="pp-sc-k">{k}</span><Chip t={c.stages[k]?.inProgram ? c.stages[k] : null} label={label} /></span>
            ))}
            {finished && <span className="dim">All {stats.retired} instructions have left the pipeline after {stats.cycles} cycles.</span>}
          </div>
        </div>
        <div className="ex-row pp-ctrls">
          <button className="btn btn--ghost btn--sm" onClick={onEdit}>← Edit program</button>
          <button className="btn btn--ghost btn--sm" onClick={restart} disabled={pos === 0}>⟲ Restart</button>
          <button className="btn btn--ghost btn--sm" onClick={back} disabled={pos === 0} aria-keyshortcuts="ArrowLeft">← Back</button>
          <button className="btn btn--primary btn--sm" onClick={next} disabled={finished} aria-keyshortcuts="ArrowRight">Next cycle →</button>
          <button className="btn btn--ghost btn--sm" onClick={() => setPlaying(p => !p)} disabled={finished} aria-keyshortcuts="Space">{playing ? '❚❚ Pause' : '▶ Auto'}</button>
          <button className="btn btn--ghost btn--sm" onClick={runToEnd} disabled={finished}>Run to the end</button>
        </div>
        {paused && !finished && <p className="note note--skip pp-paused">Paused after {MAX_RUN} more cycles. If the program loops forever it never ends; press Run to the end to keep going.</p>}
      </div>

      {c && (
        <section className="card pp-dp">
          <PipeDatapath s={s} c={c} label={label} />
          <div className="pp-legend">
            <span>Each instruction has its own colour, in the drawing and in the diagram below.</span>
            <span><i className="pp-lg pp-lg--idle" />not used / bubble</span>
            <span><i className="pp-lg pp-lg--hz" />hazard signal asserted</span>
            <span className="legend-hint">Hover any wire or part for its value</span>
          </div>
        </section>
      )}

      <div className="pp-cols">
        <div className="pp-left">
          <section className="card">
            <div className="card-head"><h2>Pipeline diagram</h2><span className="dim pp-sub">like Figures 7.48–7.59 · click a cycle to go there</span></div>
            <PipeDiagram cycles={cs.length > pos ? cs : [...cs]} current={finished ? pos - 1 : pos} label={label} onPick={i => { setPlaying(false); setRs(r => ({ ...r, pos: i })) }} />
            <p className="card-p pp-key"><b>F D E M W</b>: the stage in that cycle · <span className="pp-k-stall">stalled</span> · <span className="pp-k-x">✕ flushed</span> · <b>←M</b> / <b>←W</b>: an operand was forwarded from the Memory / Writeback stage.</p>
          </section>

          <section className="card pp-stats">
            <div className="card-head"><h2>So far</h2></div>
            <div className="pp-tiles">
              <div className="tile"><div className="tile-l">Cycles</div><div className="tile-v">{stats.cycles}</div><div className="tile-d">{stats.retired} instruction{stats.retired === 1 ? '' : 's'} finished</div></div>
              <div className="tile"><div className="tile-l">CPI</div><div className="tile-v">{stats.retired ? (stats.cycles / stats.retired).toFixed(2) : '—'}</div><div className="tile-d">{stats.retired > 0 && stats.cycles > 4 ? `${((stats.cycles - 4) / stats.retired).toFixed(2)} without the 4 cycles to fill the pipeline` : 'ideal: 1'}</div></div>
              <div className="tile"><div className="tile-l">Hazards</div><div className="tile-v pp-hz">{stats.stalls}<small> stall{stats.stalls === 1 ? '' : 's'}</small> · {stats.flushes}<small> flushed</small></div><div className="tile-d">{stats.forwards} operand{stats.forwards === 1 ? '' : 's'} forwarded</div></div>
            </div>
            {stats.retired > 0 && (
              <table className="mini pp-cmp">
                <thead><tr><th>Same instructions on</th><th>Cycles</th><th>Clock</th><th>Time</th></tr></thead>
                <tbody>
                  <tr><td>Single-cycle</td><td>{stats.retired}</td><td>{TC_SINGLE} ps</td><td>{(stats.retired * TC_SINGLE).toLocaleString()} ps</td></tr>
                  <tr><td>Multicycle</td><td>{multiCycles}</td><td>{TC_MULTI} ps</td><td>{(multiCycles * TC_MULTI).toLocaleString()} ps</td></tr>
                  <tr className="is-current"><td><b>Pipelined</b></td><td>{stats.cycles}</td><td>{TC_PIPE} ps</td><td><b>{(stats.cycles * TC_PIPE).toLocaleString()} ps</b></td></tr>
                </tbody>
              </table>
            )}
            <p className="card-p pp-tiny">Clock periods from Table 7.7: Equation 7.3 (single-cycle), 7.4 (multicycle) and 7.5 (pipelined, set by the Execute stage). Short programs pay the 4 cycles to fill the pipeline; long ones approach the CPI.</p>
          </section>
        </div>

        <aside className="card pp-explain">
          {ex && c ? (
            <>
              <div className="card-head"><h2>Cycle {c.cycle}</h2><span className="dim pp-sub">what each stage does</span></div>
              <ol className="pp-stages">
                {ex.stages.map(x => (
                  <li key={x.k} style={instrColor(x.t) ? ({ ['--ic' as string]: instrColor(x.t) }) : undefined} className={instrColor(x.t) ? '' : 'is-empty'}>
                    <span className="pp-st-k">{STAGE_TITLE[x.k]}</span>
                    <span className="pp-st-b">{x.body}{x.note && <span className="pp-st-n">{x.note}</span>}</span>
                  </li>
                ))}
              </ol>
              <h3 className="cla-h3">Hazard Unit</h3>
              <ul className="pp-hlist">{ex.hazards.map((x, i) => <li key={i}>{x}</li>)}</ul>
              <h3 className="cla-h3">At the clock edge</h3>
              <ul className="fine pp-edge">{ex.edge.map((x, i) => <li key={i}>{x}</li>)}</ul>
            </>
          ) : (
            <>
              <div className="card-head"><h2>Finished</h2></div>
              <p className="card-p">The last instruction left Writeback in cycle {stats.cycles}. {stats.retired} instructions took {stats.cycles} cycles: {stats.retired} + 4 to fill the pipeline{stats.stalls ? ` + ${stats.stalls} for load stall${stats.stalls === 1 ? '' : 's'}` : ''}{lost ? ` + ${lost} lost to taken branches and jumps (2 each)` : ''}.</p>
              <p className="card-p">Use <b>← Back</b> or click a cycle in the diagram to look at any moment again.</p>
            </>
          )}
        </aside>
      </div>

      <div className="pp-state">
        <section className="card">
          <div className="card-head"><h2>Registers</h2><span className="dim pp-sub">{finished ? 'final values' : 'at the start of this cycle'}</span></div>
          <div className="pp-regs">
            {s.regs.map((val, i) => {
              const written = c?.regWrite?.reg === i
              return (
                <div key={i} className={`pp-reg ${val !== initial.regs[i] ? 'is-set' : ''} ${written ? 'is-new' : ''}`} title={written ? `written in this cycle: ${compact(c!.regWrite!.value)}` : undefined}>
                  <span>x{i}</span><code>{compact(val)}</code>
                </div>
              )
            })}
          </div>
        </section>
        <section className="card">
          <div className="card-head"><h2>Data memory</h2></div>
          {(() => {
            const addrs = [...new Set([...Object.keys(initial.mem), ...Object.keys(s.mem)].map(Number))].sort((a, b) => a - b)
            if (!addrs.length) return <p className="card-p">Empty. Stores will show up here.</p>
            return (
              <table className="mini pp-mem">
                <tbody>
                  {addrs.map(a => (
                    <tr key={a} className={c?.memWrite?.addr === a ? 'is-current' : prev && (prev.mem[a] ?? 0) !== (s.mem[a] ?? 0) ? 'is-current' : ''}>
                      <td><code>{hex32(a)}</code></td><td><code>{hex32(s.mem[a] ?? 0)}</code></td><td className="dim">{(s.mem[a] ?? 0) | 0}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          })()}
        </section>
      </div>
    </div>
  )
}
