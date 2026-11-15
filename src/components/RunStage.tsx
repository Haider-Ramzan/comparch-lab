import { useEffect, useMemo, useRef, useState } from 'react'
import type { Assembled } from '../lib/riscv.ts'
import { fieldsOf, hex32 } from '../lib/riscv.ts'
import type { CpuState } from '../lib/cpu.ts'
import { commit } from '../lib/cpu.ts'
import type { Machine, WireState } from '../lib/machine.ts'
import { compact, hex } from '../lib/format.ts'
import { BitGrid } from './BitGrid.tsx'
import { drawerOpen } from './ui.tsx'

export interface RunState {
  cpu: CpuState
  history: CpuState[]
  step: number
}

interface Props {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  machine: Machine<any>
  program: Assembled[]
  initial: CpuState
  rs: RunState
  setRs: (rs: RunState) => void
  onEdit: () => void
  onEncode: (index: number) => void
}

const SHORT = ['Fetch', 'Split', 'Control', 'Registers', 'Extend', 'ALU', 'Memory', 'Result', 'Next PC', 'Clock']
const LAST = SHORT.length - 1
const NEW_KEY = 'comparch-lab-show-new'

export function RunStage({ machine, program, initial, rs, setRs, onEdit, onEncode }: Props) {
  const { cpu, history, step } = rs
  const IDLE = useMemo(() => Object.fromEntries(machine.wireIds.map(id => [id, 'idle'])) as Record<string, WireState>, [machine])
  const [showNew, setShowNew] = useState(() => {
    try { return localStorage.getItem(NEW_KEY) === '1' } catch { return false }
  })
  const toggleNew = () => {
    setShowNew(v => {
      try { localStorage.setItem(NEW_KEY, v ? '0' : '1') } catch { /* ignore */ }
      return !v
    })
  }
  const Diagram = machine.Diagram
  const byAddr = useMemo(() => new Map(program.map(p => [p.addr, p])), [program])
  const cur = byAddr.get(cpu.pc)
  const [playing, setPlaying] = useState(false)

  const model = useMemo(() => {
    if (!cur) return null
    const s = machine.evaluate(cpu, cur)
    const c = commit(cpu, s)
    return { s, c, steps: machine.buildSteps(cur, s, c, byAddr.get(s.pcNext)) }
  }, [cpu, cur, byAddr, machine])

  const next = () => {
    if (!model) return
    if (step < LAST) setRs({ ...rs, step: step + 1 })
    else setRs({ cpu: model.c.state, history: [...history, cpu], step: 0 })
  }
  const prev = () => {
    if (model && step > 0) setRs({ ...rs, step: step - 1 })
    else if (history.length) setRs({ cpu: history[history.length - 1], history: history.slice(0, -1), step: LAST })
  }
  const finishInstr = () => {
    if (!model) return
    if (step < LAST) setRs({ ...rs, step: LAST })
    else next()
  }
  const reset = () => { setPlaying(false); setRs({ cpu: initial, history: [], step: 0 }) }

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
    if (!cur) { setPlaying(false); return }
    const id = setTimeout(() => nextRef.current(), 2200)
    return () => clearTimeout(id)
  }, [playing, cur, step, cpu])

  // ----- what the diagram should show -----
  const stepDef = model ? model.steps[step] : null
  const states = useMemo(() => {
    if (!model || !cur) return IDLE
    const used = machine.used[cur.def.kind] ?? new Set<string>()
    const out = { ...IDLE }
    for (const id of machine.wireIds) {
      const now = model.steps[step].wires.includes(id)
      const before = model.steps.slice(0, step).some(st => st.wires.includes(id))
      if (now) out[id] = used.has(id) ? 'active' : 'ignored'
      else if (before) out[id] = used.has(id) ? 'done' : 'ignored'
    }
    return out
  }, [model, cur, step, IDLE, machine])

  const comps = useMemo(() => new Set<string>(stepDef ? stepDef.comps : []), [stepDef])
  const isClock = !!model && step === LAST
  const flash = isClock ? comps : new Set<string>()

  const shown = isClock && model ? model.c.state : cpu
  const used = cur ? machine.used[cur.def.kind] ?? null : null
  const s = model?.s
  const c = model?.c
  const memAddrs = Object.keys(shown.mem).map(Number).sort((a, b) => a - b)
  const cycle = history.length + 1
  const curIndex = cur ? program.indexOf(cur) : -1

  const regClass = (i: number) => {
    if (!s || !used || !c) return ''
    if (isClock && c.regWrite?.reg === i) return 'is-changed'
    const cls: string[] = []
    if (step >= 3 && ((used.has('i_a1') && s.a1 === i) || (used.has('i_a2') && s.a2 === i))) cls.push('is-read')
    if (step >= 7 && c.regWrite?.reg === i) cls.push('is-dest')
    return cls.join(' ')
  }
  const memClass = (addr: number) => {
    if (!s || !cur || !c) return ''
    if (isClock && c.memWrite?.addr === addr) return 'is-changed'
    if (step >= 6 && cur.def.kind === 'load' && s.memAddr === addr) return 'is-read'
    return ''
  }

  return (
    <div className="stage run">
      <div className="run-bar">
        <button className="btn btn--ghost btn--sm" onClick={onEdit}>← Edit program</button>
        {cur && s ? (
          <div className="now">
            <span className="now-cycle">Cycle {cycle}</span>
            <span className="now-pc">PC {hex(cpu.pc)}</span>
            <code className="now-asm">{cur.canonical}</code>
            <div className="now-bits"><BitGrid fields={fieldsOf(cur)} size="sm" /></div>
            <button className="now-hex" title="See how this instruction was encoded" onClick={() => onEncode(curIndex)}>{hex32(cur.code)}</button>
          </div>
        ) : (
          <div className="now"><span className="now-cycle">Finished</span><span className="now-pc">PC {hex(cpu.pc)}</span><span className="now-asm now-asm--none">no instruction at this address</span></div>
        )}
        <button className="btn btn--ghost btn--sm" onClick={reset} disabled={history.length === 0 && step === 0}>↺ Restart</button>
      </div>

      <div className="run-main">
        <div className="run-left">
          <ol className="timeline">
            {SHORT.map((t, i) => (
              <li key={t}>
                <button
                  className={`tl ${model && i === step ? 'is-current' : model && i < step ? 'is-done' : ''}`}
                  disabled={!model}
                  onClick={() => setRs({ ...rs, step: i })}
                >
                  <span className="tl-n">{i + 1}</span>
                  <span className="tl-t">{t}</span>
                </button>
              </li>
            ))}
          </ol>

          <div className={`card dp-card ${isClock ? 'is-clock' : ''}`}>
            <Diagram s={s ?? null} states={states} comps={comps} flash={flash} showNew={showNew} />
            <div className="legend">
              <span><i className="lg lg--active" />happening in this step</span>
              <span><i className="lg lg--ctrl" />control signal</span>
              <span><i className="lg lg--done" />already computed</span>
              <span><i className="lg lg--ignored" />ignored by this instruction</span>
              <span><i className="lg lg--idle" />not reached yet</span>
              {machine.hasNew && (
                <button className={`btn btn--ghost btn--sm newtoggle ${showNew ? 'is-on' : ''}`} onClick={toggleNew} aria-pressed={showNew}>
                  {showNew ? '✓ ' : ''}Show what's new
                </button>
              )}
              <span className="legend-hint">Hover any wire to see its value</span>
            </div>
          </div>

          <div className="state-row">
            <section className="card st-prog">
              <div className="card-head"><h2>Program</h2></div>
              {program.map((p, i) => (
                <div key={p.addr} className={`pr ${p === cur ? 'is-current' : ''}`}>
                  <span className="pr-ptr">{p === cur ? '▶' : ''}</span>
                  <span className="pr-addr">{hex(p.addr)}</span>
                  <span className="pr-asm">{p.canonical}</span>
                  <button className="pr-hex" title="See the encoding" onClick={() => onEncode(i)}>{hex32(p.code)}</button>
                </div>
              ))}
            </section>

            <section className="card st-regs">
              <div className="card-head">
                <h2>Registers</h2>
                <span className="card-sub">{isClock ? 'after the clock edge' : 'before the clock edge'}</span>
              </div>
              <div className="regs">
                {shown.regs.map((v, i) => (
                  <div key={i} className={`reg ${v !== 0 ? 'is-set' : ''} ${regClass(i)}`} title={`x${i} = ${hex32(v)} (${v | 0})`}>
                    <span className="reg-n">x{i}</span>
                    <span className="reg-v">{compact(v)}</span>
                  </div>
                ))}
              </div>
            </section>

            <section className="card st-mem">
              <div className="card-head"><h2>Data memory</h2></div>
              {memAddrs.length === 0 && <p className="card-p">Empty — every word reads as 0.</p>}
              {memAddrs.map(a => (
                <div key={a} className={`mm ${memClass(a)}`} title={hex32(shown.mem[a])}>
                  <span className="mm-a">{hex(a)}</span>
                  <span className="mm-v">{compact(shown.mem[a])}</span>
                </div>
              ))}
            </section>
          </div>
        </div>

        <aside className="card explain">
          {model && stepDef && cur ? (
            <>
              <div className="ex-head">
                <div className="ex-count">Step {step + 1} of {SHORT.length}</div>
                <h2>{stepDef.title}</h2>
                <div className="ex-tag">{stepDef.tagline}</div>
              </div>
              <div className="ex-body" key={`${cpu.pc}-${history.length}-${step}`}>{stepDef.body}</div>
              <div className="ex-nav">
                <button className="btn btn--ghost" onClick={prev} disabled={step === 0 && history.length === 0}>← Back</button>
                <button className={`btn btn--ghost ${playing ? 'is-on' : ''}`} onClick={() => setPlaying(!playing)} title="Advance automatically">{playing ? '❚❚ Pause' : '▶ Auto'}</button>
                <button className="btn btn--primary" onClick={next}>{step < LAST ? 'Next step →' : byAddr.has(model.s.pcNext) ? 'Next instruction →' : 'Finish →'}</button>
              </div>
              <div className="ex-foot">
                <span>← → or Space to step</span>
                {step < LAST && <button className="link" onClick={finishInstr}>Skip to the clock edge</button>}
              </div>
            </>
          ) : (
            <>
              <div className="ex-head">
                <div className="ex-count">Done</div>
                <h2>Program finished</h2>
                <div className="ex-tag">{history.length} instruction{history.length === 1 ? '' : 's'} executed — one clock cycle each</div>
              </div>
              <div className="ex-body">
                <p>The PC is now <span className="v">{hex(cpu.pc)}</span>, and there is no instruction stored at that address, so there is nothing left to run.</p>
                <p>Look at the <b>Registers</b> and <b>Data memory</b> panels to see the final values your program produced.</p>
                <div className="note note--info">A real processor never stops like this — it would keep fetching whatever bits are in memory. Real programs end by jumping back to the operating system.</div>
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
