import { useCallback, useEffect, useMemo, useState } from 'react'
import { PROGRAM_BASE, assemble, parseNumber } from '../lib/riscv.ts'
import type { InitialState } from '../lib/cpu.ts'
import type { Example, InitMem, InitReg } from '../lib/examples.ts'
import { MC_PROFILE } from '../lib/profiles.ts'
import { STATES, STATE_ORDER, TC_MULTI, TC_SINGLE, codeClashes, mcReset } from '../lib/multicycle.ts'
import { hex } from '../lib/format.ts'
import type { Theme } from '../lib/theme.ts'
import { SingleCycleHelp, WriteStage } from '../components/WriteStage.tsx'
import { EncodeStage } from '../components/EncodeStage.tsx'
import { McRun } from '../components/mc/McRun.tsx'
import type { McRunState } from '../components/mc/McRun.tsx'
import { HelpDrawer, HelpSection, ToolHeader, useHelp } from '../components/ui.tsx'

type Stage = 'write' | 'encode' | 'run'
interface Saved { source: string; regs: InitReg[]; mem: InitMem[] }

function load(key: string): Partial<Saved> {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as Partial<Saved>) : {}
  } catch {
    return {}
  }
}

const STAGES: { id: Stage; n: number; label: string; sub: string }[] = [
  { id: 'write', n: 1, label: 'Write', sub: 'assembly' },
  { id: 'encode', n: 2, label: 'Encode', sub: 'machine code' },
  { id: 'run', n: 3, label: 'Run', sub: 'cycle by cycle' },
]

interface Props { theme: Theme; toggleTheme: () => void; onHome: () => void }

export default function Multicycle({ theme, toggleTheme, onHome }: Props) {
  const profile = MC_PROFILE
  const saved = useMemo(() => load(profile.storeKey), [profile.storeKey])
  const ex0 = profile.examples[0]
  const [stage, setStage] = useState<Stage>('write')
  const [source, setSource] = useState(saved.source ?? ex0.source)
  const [regs, setRegs] = useState<InitReg[]>(saved.regs ?? ex0.regs)
  const [mem, setMem] = useState<InitMem[]>(saved.mem ?? ex0.mem)
  const [encIndex, setEncIndex] = useState(0)
  const [help, setHelp] = useHelp()
  const closeHelp = useCallback(() => setHelp(false), [setHelp])

  const asm = useMemo(() => assemble(source, PROGRAM_BASE, profile.isa), [source, profile.isa])

  const init = useMemo<InitialState>(() => {
    const out: InitialState = { regs: {}, mem: {} }
    for (const r of regs) {
      const v = parseNumber(r.value)
      if (v !== null) out.regs[r.reg] = v
    }
    for (const m of mem) {
      const a = parseNumber(m.addr)
      const v = parseNumber(m.value)
      if (a !== null && v !== null && a >= 0) out.mem[a] = v
    }
    return out
  }, [regs, mem])

  const initial = useMemo(() => mcReset(PROGRAM_BASE, init, asm.program), [init, asm.program])
  const clashes = useMemo(() => codeClashes(init, asm.program), [init, asm.program])
  const [rs, setRs] = useState<McRunState>({ m: initial, history: [], log: [], phase: 0 })

  // Any change to the program or the starting values restarts the run.
  const runKey = useMemo(() => asm.program.map(p => p.code).join(',') + '|' + JSON.stringify(init), [asm.program, init])
  useEffect(() => {
    setRs({ m: initial, history: [], log: [], phase: 0 })
    setEncIndex(0)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runKey])

  useEffect(() => {
    try {
      localStorage.setItem(profile.storeKey, JSON.stringify({ source, regs, mem } satisfies Saved))
    } catch {
      /* storage unavailable — nothing to do */
    }
  }, [source, regs, mem, profile.storeKey])

  const go = (s: Stage) => {
    if (s !== 'write' && !asm.ok) return
    setStage(s)
    window.scrollTo({ top: 0 })
  }
  const loadExample = (e: Example) => { setSource(e.source); setRegs(e.regs); setMem(e.mem) }
  const current = !asm.ok && stage !== 'write' ? 'write' : stage

  return (
    <div className="app">
      <ToolHeader title={profile.title} onHome={onHome} theme={theme} toggleTheme={toggleTheme} onHelp={() => setHelp(true)}>
        <nav className="stepper" aria-label="Stages">
          {STAGES.map((s, i) => {
            const locked = s.id !== 'write' && !asm.ok
            return (
              <div key={s.id} className="stepper-item">
                {i > 0 && <span className="stepper-line" aria-hidden />}
                <button className={`stepper-btn ${current === s.id ? 'is-current' : ''}`} disabled={locked} onClick={() => go(s.id)} title={locked ? 'Fix the program first' : undefined} aria-current={current === s.id ? 'step' : undefined}>
                  <span className="stepper-n">{s.n}</span>
                  <span className="stepper-l">{s.label}</span>
                  <span className="stepper-s">{s.sub}</span>
                </button>
              </div>
            )
          })}
        </nav>
      </ToolHeader>
      <HelpDrawer open={help} onClose={closeHelp} title={`Help — ${profile.title}`}>
        <MulticycleHelp />
        <SingleCycleHelp profile={profile} />
      </HelpDrawer>

      <main key={current} className="page">
        {current === 'write' && (
          <>
            <WriteStage profile={profile} source={source} setSource={setSource} asm={asm} regs={regs} setRegs={setRegs} mem={mem} setMem={setMem} loadExample={loadExample} onNext={() => go('encode')} onHelp={() => setHelp(true)} />
            {clashes.length > 0 && (
              <div className="narrow"><div className="note note--skip mc-clash">Starting value{clashes.length > 1 ? 's' : ''} at {clashes.map(hex).join(', ')} {clashes.length > 1 ? 'are' : 'is'} where the program is stored. Instructions and data share one memory, so the program wins: {clashes.length > 1 ? 'those values are' : 'that value is'} replaced by the instruction.</div></div>
            )}
          </>
        )}
        {current === 'encode' && (
          <EncodeStage program={asm.program} index={Math.min(encIndex, asm.program.length - 1)} setIndex={setEncIndex} onBack={() => go('write')} onRun={() => go('run')} />
        )}
        {current === 'run' && (
          <McRun program={asm.program} initial={initial} rs={rs} setRs={setRs} onEdit={() => go('write')} onEncode={i => { setEncIndex(Math.max(i, 0)); go('encode') }} />
        )}
      </main>
    </div>
  )
}

function MulticycleHelp() {
  return (
    <>
      <HelpSection title="How the multicycle processor works">
        <p className="card-p">Each instruction is split into short steps, and each step uses at most one slow unit — the memory, the register file or the ALU. One step is one clock cycle, and one state of the <b>Main FSM</b> (book section 7.4, Figure 7.45).</p>
        <table className="mini mc-help-states">
          <thead><tr><th>State</th><th>Does</th></tr></thead>
          <tbody>
            {STATE_ORDER.map(s => <tr key={s}><td><b>S{STATES[s].num}</b> {s}</td><td><code>{STATES[s].rt}</code></td></tr>)}
          </tbody>
        </table>
        <ul className="fine">
          <li><b>Cycles per instruction:</b> beq 3 · R-type, I-type ALU, jal, sw 4 · lw 5.</li>
          <li><b>Cycle time</b> (Equation 7.4, Table 7.7): t<sub>pcq</sub> + t<sub>dec</sub> + 2t<sub>mux</sub> + max(t<sub>ALU</sub>, t<sub>mem</sub>) + t<sub>setup</sub> = {TC_MULTI} ps, against {TC_SINGLE} ps for single-cycle.</li>
          <li>The book's table prints MemWrite as "Mem[ALUOut] ← rd"; the stored value is really rs2 (the WriteData register).</li>
        </ul>
      </HelpSection>
      <HelpSection title="Reading the Run page">
        <ul className="fine">
          <li>Every clock cycle is shown in two steps: <b>during the cycle</b> (which wires the state uses, and what the control signals select) and the <b>clock edge</b> (which registers capture a new value).</li>
          <li>The strip above the drawing lists the states this instruction goes through. The <b>Main FSM</b> card shows the same thing on the state diagram.</li>
          <li>Register boxes in the drawing show what they hold. At the clock edge, the ones whose new value is used later pulse; the others are written too, but nobody reads them.</li>
          <li>The <b>Memory</b> panel holds your instructions <i>and</i> your data — it is one memory.</li>
        </ul>
      </HelpSection>
    </>
  )
}
