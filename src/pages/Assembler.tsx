import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Theme } from '../lib/theme.ts'
import type { Layout } from '../lib/asm/assembler.ts'
import { LAYOUT_PRESETS, assembleProgram } from '../lib/asm/assembler.ts'
import { Simulator } from '../lib/asm/sim.ts'
import { ASM_EXAMPLES } from '../lib/asm/examples.ts'
import type { AsmExample } from '../lib/asm/examples.ts'
import { ExampleMenu, Fold, HelpDrawer, HelpSection, Keys, ToolHeader, drawerOpen, useHelp } from '../components/ui.tsx'
import { AsmEditor } from '../components/asm/AsmEditor.tsx'
import { AsmReference } from '../components/asm/AsmReference.tsx'
import type { LayoutFields, LayoutKey } from '../components/asm/LayoutCard.tsx'
import { LayoutCard, parseLayout, toFields } from '../components/asm/LayoutCard.tsx'
import type { NumFmt } from '../components/asm/panels.tsx'
import { LastStep, MemoryPanel, Registers, StackPanel, TextSegment } from '../components/asm/panels.tsx'

interface Props { theme: Theme; toggleTheme: () => void; onHome: () => void }

const STORE = 'comparch-asm-v1'

interface Saved { source: string; layoutKey: LayoutKey; fields: LayoutFields; input: string; fmt: NumFmt }

function load(): Partial<Saved> {
  try { return JSON.parse(localStorage.getItem(STORE) ?? '{}') as Partial<Saved> } catch { return {} }
}

const hx = (v: number) => '0x' + (v >>> 0).toString(16).toUpperCase().padStart(8, '0')

export default function Assembler({ theme, toggleTheme, onHome }: Props) {
  const saved = useMemo(load, [])
  const [source, setSource] = useState(saved.source ?? ASM_EXAMPLES[0].source)
  const [layoutKey, setLayoutKey] = useState<LayoutKey>(saved.layoutKey ?? 'rars')
  const [fields, setFields] = useState<LayoutFields>(saved.fields ?? toFields(LAYOUT_PRESETS.rars.layout))
  const [input, setInput] = useState(saved.input ?? '')
  const [fmt, setFmt] = useState<NumFmt>(saved.fmt ?? 'hex')
  const [mode, setMode] = useState<'edit' | 'run'>('edit')
  const [, setTick] = useState(0)
  const refresh = useCallback(() => setTick(t => t + 1), [])
  const simRef = useRef<Simulator | null>(null)
  const [memBase, setMemBase] = useState(0)
  const [help, setHelp] = useHelp()
  const closeHelp = useCallback(() => setHelp(false), [setHelp])

  const { layout, errors: layoutErrors } = useMemo(() => parseLayout(fields), [fields])
  const lastGood = useRef<Layout>(layout ?? LAYOUT_PRESETS.rars.layout)
  if (layout) lastGood.current = layout
  const program = useMemo(() => assembleProgram(source, lastGood.current), [source, layout]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    try { localStorage.setItem(STORE, JSON.stringify({ source, layoutKey, fields, input, fmt } satisfies Saved)) } catch { /* ignore */ }
  }, [source, layoutKey, fields, input, fmt])

  const errors = program.lines.filter(l => l.kind === 'error')
  const notes = program.lines.filter(l => l.note && l.kind !== 'error' && l.kind !== 'instr')
  const canRun = program.ok && !!layout

  const startRun = () => {
    if (!canRun) return
    const old = simRef.current
    const sim = new Simulator(program)
    sim.input = input
    // keep breakpoints on lines that still exist at the same address
    if (old) for (const a of old.breakpoints) if (sim.byAddr.has(a)) sim.breakpoints.add(a)
    simRef.current = sim
    setMemBase(program.dataEnd > program.layout.dataBase ? program.layout.dataBase : program.layout.textBase)
    setMode('run')
    window.scrollTo({ top: 0 })
  }

  const sim = simRef.current
  const act = (f: (s: Simulator) => void) => () => { if (sim) { f(sim); refresh() } }
  const doStep = act(s => s.step())
  const doBack = act(s => s.undo())
  const doRun = act(s => s.run())
  const doReset = act(s => { s.reset(); s.input = input })

  useEffect(() => {
    if (mode !== 'run') return
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t && /INPUT|TEXTAREA|SELECT/.test(t.tagName)) return
      if (drawerOpen()) return
      if (e.key === 'ArrowRight') { e.preventDefault(); doStep() }
      if (e.key === 'ArrowLeft') { e.preventDefault(); doBack() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const loadExample = (e: AsmExample) => {
    setSource(e.source)
    if (e.input !== undefined) setInput(e.input)
  }

  const status = sim?.status
  const statusText = !status ? '' : status.kind === 'ready' ? 'Ready' : status.kind === 'paused'
    ? { step: `Paused at ${hx(sim!.pc)}`, breakpoint: `Breakpoint at ${hx(sim!.pc)}`, ebreak: `ebreak at ${hx(sim!.pc - 4)}`, limit: 'Paused after 500,000 instructions — is there an infinite loop?' }[status.reason]
    : status.kind === 'exited' ? `Finished — exit code ${status.code}` : 'Error'

  return (
    <div className="app asm-app">
      <ToolHeader title="RISC-V Assembler" onHome={onHome} theme={theme} toggleTheme={toggleTheme} onHelp={() => setHelp(true)}>
        <nav className="stepper" aria-label="Mode">
          <div className="stepper-item">
            <button className={`stepper-btn ${mode === 'edit' ? 'is-current' : ''}`} aria-current={mode === 'edit' ? 'step' : undefined} onClick={() => setMode('edit')}>
              <span className="stepper-n">1</span><span className="stepper-l">Edit</span><span className="stepper-s">write &amp; assemble</span>
            </button>
          </div>
          <div className="stepper-item">
            <span className="stepper-line" aria-hidden />
            <button className={`stepper-btn ${mode === 'run' ? 'is-current' : ''}`} aria-current={mode === 'run' ? 'step' : undefined} disabled={!canRun} onClick={startRun} title={canRun ? undefined : 'Fix the errors first'}>
              <span className="stepper-n">2</span><span className="stepper-l">Execute</span><span className="stepper-s">step, run, inspect</span>
            </button>
          </div>
        </nav>
      </ToolHeader>
      <HelpDrawer open={help} onClose={closeHelp} title="Help — RISC-V Assembler">
        <AssemblerHelp />
      </HelpDrawer>

      <main key={mode} className="page">
        {mode === 'edit' || !sim ? (
          <div className="stage narrow">
            <div className="stage-head">
              <div>
                <h1>Write your program</h1>
                <p className="lede">Use <code>.data</code> and <code>.text</code>, labels, directives and pseudo-instructions. It is checked as you type.</p>
              </div>
            </div>

            <section className="card editor-card">
              <div className="card-head">
                <h2>Program</h2>
                <ExampleMenu items={ASM_EXAMPLES} onPick={i => loadExample(ASM_EXAMPLES[i])} />
              </div>
              <AsmEditor source={source} setSource={setSource} program={program} onRun={startRun} />
              <div className="supported">
                <span className="supported-l">All of RV32IM, its pseudo-instructions and RARS system calls.</span>
                <button className="link" onClick={() => setHelp(true)}>Reference</button>
              </div>
              <div className="diag" aria-live="polite">
                {errors.map(l => (
                  <div key={l.line} className="diag-item diag-item--err">
                    <div className="diag-line">Line {l.line}</div>
                    <div>
                      <div className="diag-msg">{l.error!.message}</div>
                      {l.error!.hint && <div className="diag-hint">{l.error!.hint}</div>}
                    </div>
                  </div>
                ))}
                {notes.slice(0, 6).map(l => (
                  <div key={l.line} className="diag-item diag-item--note">
                    <div className="diag-line">Line {l.line}</div>
                    <div className="diag-msg">{l.note}</div>
                  </div>
                ))}
              </div>
              <div className="cta-row">
                <div className={`status ${canRun ? 'status--ok' : errors.length ? 'status--err' : ''}`}>
                  {canRun
                    ? <>✓ {program.text.length} instruction{program.text.length === 1 ? '' : 's'}, {program.dataEnd - program.layout.dataBase} bytes of data</>
                    : errors.length ? <>✕ {errors.length} line{errors.length === 1 ? '' : 's'} to fix</>
                      : !layout ? <>✕ Fix the memory layout addresses</> : <>Write at least one instruction</>}
                </div>
                <button className="btn btn--primary btn--lg" disabled={!canRun} onClick={startRun} aria-keyshortcuts="Control+Enter" title="Ctrl + Enter">Assemble &amp; run <span aria-hidden>→</span></button>
              </div>
            </section>

            <Fold
              title="Memory layout"
              invalid={!layout}
              summary={<code className="fold-code">{layoutKey === 'custom' ? 'Custom' : LAYOUT_PRESETS[layoutKey].name} · .text {fields.textBase} · .data {fields.dataBase} · sp {fields.stackPointer}</code>}
            >
              <LayoutCard
                layoutKey={layoutKey}
                fields={fields}
                errors={layoutErrors}
                program={layout ? program : null}
                choosePreset={k => { setLayoutKey(k); setFields(toFields(LAYOUT_PRESETS[k].layout)) }}
                setField={(k, v) => { setLayoutKey('custom'); setFields(f => ({ ...f, [k]: v })) }}
              />
            </Fold>
          </div>
        ) : (
          <div className="stage asm-run">
            <div className="asm-toolbar card">
              <div className="tb-btns">
                <button className="btn btn--primary" onClick={doRun} disabled={sim.done} title="Run until exit, error or breakpoint">▶ Run</button>
                <button className="btn" onClick={doStep} disabled={sim.done} title="Execute one instruction (→)">Step ▷</button>
                <button className="btn" onClick={doBack} disabled={!sim.canUndo} title="Undo one instruction (←)">◁ Back</button>
                <button className="btn btn--ghost" onClick={doReset} disabled={sim.steps === 0 && sim.status.kind === 'ready'}>↺ Reset</button>
              </div>
              <div className={`tb-status tb-status--${sim.status.kind}`}>{statusText}</div>
              <div className="tb-meta">{sim.steps.toLocaleString()} instruction{sim.steps === 1 ? '' : 's'} executed · ← → to step</div>
              <button className="btn btn--ghost btn--sm" onClick={() => setMode('edit')}>← Edit program</button>
            </div>
            {sim.status.kind === 'error' && (
              <div className="diag-item diag-item--err run-err">
                <div className="diag-line">Error</div>
                <div><div className="diag-msg">{sim.status.message}</div>{sim.status.hint && <div className="diag-hint">{sim.status.hint}</div>}</div>
              </div>
            )}
            <LastStep eff={sim.last} sim={sim} fmt={fmt} />

            <div className="asm-grid">
              <div className="asm-col">
                <TextSegment sim={sim} onToggle={a => { if (sim.breakpoints.has(a)) sim.breakpoints.delete(a); else sim.breakpoints.add(a); refresh() }} />
                <section className="card console-card">
                  <div className="card-head"><h2>Console</h2></div>
                  <pre className="console" aria-live="polite">{sim.console}{sim.status.kind === 'exited' && <span className="console-sys">{(sim.console && !sim.console.endsWith('\n') ? '\n' : '') + `— ${sim.status.how} Exit code ${sim.status.code}.`}</span>}{sim.status.kind === 'error' && <span className="console-err">{(sim.console && !sim.console.endsWith('\n') ? '\n' : '') + '— ' + sim.status.message}</span>}{!sim.console && sim.status.kind !== 'exited' && sim.status.kind !== 'error' && <span className="dim">Output from PrintInt, PrintString… appears here.</span>}</pre>
                  <label className="console-in">
                    <span>Input</span>
                    <input value={input} onChange={e => { setInput(e.target.value); sim.input = e.target.value }} placeholder="values for ReadInt / ReadString" spellCheck={false} />
                  </label>
                </section>
                <MemoryPanel sim={sim} base={memBase} setBase={setMemBase} fmt={fmt} />
              </div>
              <div className="asm-col">
                <Registers sim={sim} fmt={fmt} setFmt={setFmt} onGoto={a => setMemBase(a)} />
                <StackPanel sim={sim} fmt={fmt} />
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  )
}

function AssemblerHelp() {
  return (
    <>
      <HelpSection title="Reference">
        <AsmReference />
      </HelpSection>
      <HelpSection title="Program input">
        <p className="card-p">Programs that call ReadInt, ReadString or ReadChar read from the <b>Input</b> box under the console on the Execute page. Type the values there before pressing Run, separated by spaces or new lines.</p>
      </HelpSection>
      <HelpSection title="Not included">
        <p className="card-p">These parts of RISC-V are not part of this simulator. If you type one of their instructions, the checker says so.</p>
        <details className="ns">
          <summary><b>CSRs and exceptions</b> — <code>csrr</code>, <code>csrw</code>, <code>csrrw</code>, <code>mret</code></summary>
          <p>Control and status registers (<code>mtvec</code>, <code>mepc</code>, <code>mcause</code>, <code>mscratch</code>) and exception handling — traps, interrupts and exception handlers, as in textbook section 6.6.2. A misaligned load or a bad instruction stops the program with an error message instead of jumping to a handler.</p>
        </details>
        <details className="ns">
          <summary><b>Floating point</b> — <code>flw</code>, <code>fadd.s</code>, …</summary>
          <p>The F and D extensions need separate floating-point registers, which this simulator does not have.</p>
        </details>
        <details className="ns">
          <summary><b>Compressed instructions</b> — the C extension</summary>
          <p>Every instruction is 32 bits, so branch and jump offsets must be multiples of 4.</p>
        </details>
      </HelpSection>
      <HelpSection title="Keyboard">
        <Keys rows={KEYS} />
      </HelpSection>
    </>
  )
}

const KEYS: [string[], string][] = [
  [['Ctrl + Enter'], 'Assemble and go to Execute (in the editor)'],
  [['→'], 'Execute one instruction'],
  [['←'], 'Undo one instruction'],
  [['?'], 'Open or close this help'],
  [['Esc'], 'Close this help'],
]
