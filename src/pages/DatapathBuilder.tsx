import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Theme } from '../lib/theme.ts'
import type { Comp, CycleResult, Design, MachineState, Program } from '../lib/builder.ts'
import {
  ALU_OPS, KIND_NAME, LoopError, PALETTE, addComp, freeSpot, bookDesign, compById, cycle, designIssues, findPort, inProgram, initialState,
  isCore, isLocked, logicKey, loopIssue, parseMachineCode, parseSetup, portsOf, removeComp, removeWire, sanitizeDesign, selWidth, updateComp, wireInto,
} from '../lib/builder.ts'
import { HelpDrawer, HelpSection, Keys, ToolHeader, drawerOpen, isTyping, useHelp, ExampleMenu, Fold } from '../components/ui.tsx'
import type { CanvasApi, Sel } from '../components/builder/BuilderCanvas.tsx'
import { BuilderCanvas, fmtVal } from '../components/builder/BuilderCanvas.tsx'
import { ControlTables } from '../components/builder/ControlTables.tsx'
import { BASE_ISA, PROGRAM_BASE, assemble, hex32 } from '../lib/riscv.ts'
import { assembleProgram } from '../lib/asm/assembler.ts'
import { decode, disasm } from '../lib/asm/decode.ts'
import { EXAMPLES } from '../lib/examples.ts'

interface Props { theme: Theme; toggleTheme: () => void; onHome: () => void }
type Tab = 'build' | 'control' | 'run'

const STORE = 'comparch-builder-v1'
interface Saved { design: Design; code: string; setup: string }

const DEFAULT_CODE = `# One instruction per line, as hex or 32 binary digits.
0x00500093  # addi x1, x0, 5
0x00300113  # addi x2, x0, 3
0x002081B3  # add  x3, x1, x2
0x40208233  # sub  x4, x1, x2
0x0041A023  # sw   x4, 0(x3)
0x0001A283  # lw   x5, 0(x3)
0x00528463  # beq  x5, x5, 8
0x06300313  # addi x6, x0, 99   (skipped)
0x008003EF  # jal  x7, 8
0x00100413  # addi x8, x0, 1    (skipped)`

function load(): Saved {
  const fallback: Saved = { design: bookDesign(), code: DEFAULT_CODE, setup: '' }
  try {
    const s = JSON.parse(localStorage.getItem(STORE) ?? 'null') as Saved | null
    const design = sanitizeDesign(s?.design)
    if (!s || !design) return fallback
    return { design, code: typeof s.code === 'string' ? s.code : DEFAULT_CODE, setup: typeof s.setup === 'string' ? s.setup : '' }
  } catch { return fallback }
}

/** The base examples as machine code, with the assembly as comments. */
const CODE_EXAMPLES = EXAMPLES.slice(0, 4).flatMap(ex => {
  const asm = assemble(ex.source, PROGRAM_BASE, BASE_ISA)
  if (!asm.ok) return []
  return [{
    title: ex.title,
    blurb: ex.blurb,
    code: asm.program.map(p => `${hex32(p.code)}  # ${p.canonical}`).join('\n'),
    setup: [...ex.regs.map(r => `x${r.reg} = ${r.value}`), ...ex.mem.map(m => `mem[${m.addr}] = ${m.value}`)].join('\n'),
  }]
})

const MAX_CYCLES = 2000

export default function DatapathBuilder({ theme, toggleTheme, onHome }: Props) {
  const saved = useMemo(load, [])
  const [d, setDRaw] = useState<Design>(saved.design)
  const [past, setPast] = useState<Design[]>([])
  const [future, setFuture] = useState<Design[]>([])
  const [tab, setTab] = useState<Tab>('build')
  const [sel, setSel] = useState<Sel>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [code, setCode] = useState(saved.code)
  const [setup, setSetup] = useState(saved.setup)
  const [asmText, setAsmText] = useState('')
  const [asmErr, setAsmErr] = useState<string | null>(null)
  const [showValues, setShowValues] = useState(true)
  const [help, setHelp] = useHelp()
  const closeHelp = useCallback(() => setHelp(false), [setHelp])
  const canvas = useRef<CanvasApi>(null)

  useEffect(() => {
    try { localStorage.setItem(STORE, JSON.stringify({ design: d, code, setup } satisfies Saved)) } catch { /* ignore */ }
  }, [d, code, setup])

  const dNow = useRef(d)
  dNow.current = d
  const setD = useCallback((nd: Design, snapshot = true) => {
    if (snapshot) { const cur = dNow.current; setPast(p => [...p.slice(-80), cur]); setFuture([]) }
    dNow.current = nd
    setDRaw(nd)
  }, [])
  const undo = () => { if (!past.length) return; setFuture(f => [d, ...f]); setDRaw(past[past.length - 1]); setPast(p => p.slice(0, -1)) }
  const redo = () => { if (!future.length) return; setPast(p => [...p, d]); setDRaw(future[0]); setFuture(f => f.slice(1)) }

  useEffect(() => { if (!msg) return; const t = setTimeout(() => setMsg(null), 5000); return () => clearTimeout(t) }, [msg])

  // ---------- run state
  const parsed = useMemo(() => parseMachineCode(code), [code])
  const parsedSetup = useMemo(() => parseSetup(setup), [setup])
  const prog: Program = useMemo(() => ({ base: PROGRAM_BASE, words: parsed.words }), [parsed])
  const start = useMemo(() => initialState(prog, parsedSetup.regs, parsedSetup.mem), [prog, parsedSetup])
  const [hist, setHist] = useState<{ st: MachineState[]; res: CycleResult[]; err: string | null; paused?: boolean }>({ st: [start], res: [], err: null })
  const [pos, setPos] = useState(0)
  // a change to the design, the program or the setup starts the run again
  // (moving parts or wires does not: only what the processor computes)
  const logic = useMemo(() => logicKey(d), [d])
  useEffect(() => { setHist({ st: [start], res: [], err: null }); setPos(0) }, [logic, start]) // eslint-disable-line react-hooks/exhaustive-deps

  const evalAt = useCallback((st: MachineState): { r: CycleResult | null; err: string | null } => {
    try { return { r: cycle(d, st, prog), err: null } } catch (e) { return { r: null, err: e instanceof LoopError ? e.message : String(e) } }
  }, [d, prog])

  const cur = hist.st[pos]
  const curRes = useMemo(() => (pos < hist.res.length ? { r: hist.res[pos], err: null } : evalAt(cur)), [pos, hist, cur, evalAt])
  const done = !inProgram(prog, cur.pc)
  const cycleNo = pos

  const stepFwd = () => {
    if (done || curRes.err || !curRes.r) return
    const r = curRes.r
    setHist(h => {
      const st = h.st.slice(0, pos + 1), res = h.res.slice(0, pos)
      res.push(r); st.push(r.next)
      return { st, res, err: null }
    })
    setPos(p => p + 1)
  }
  const stepBack = () => setPos(p => Math.max(0, p - 1))
  const runAll = () => {
    const st = hist.st.slice(0, pos + 1), res = hist.res.slice(0, pos)
    let s = st[st.length - 1], err: string | null = null
    let n = 0
    while (inProgram(prog, s.pc) && n < MAX_CYCLES) {
      const e = evalAt(s)
      if (!e.r) { err = e.err; break }
      res.push(e.r); s = e.r.next; st.push(s); n++
    }
    setHist({ st, res, err, paused: !err && inProgram(prog, s.pc) }); setPos(st.length - 1)
  }
  const resetRun = () => setPos(0)

  // ---------- selection actions
  const selComp = sel?.type === 'comp' ? compById(d, sel.id) : undefined
  const selWire = sel?.type === 'wire' ? d.wires.find(w => w.id === sel.id) : undefined
  const deleteSel = () => {
    if (tab !== 'build') return
    if (selComp) { const r = removeComp(d, selComp.id); if (r.ok) { setD(r.design); setSel(null) } else setMsg(r.why) }
    else if (selWire) { const r = removeWire(d, selWire.id); if (r.ok) { setD(r.design); setSel(null) } else setMsg(r.why) }
  }
  const addFromPalette = (key: string) => {
    const item = PALETTE.find(p => p.key === key)!
    const [cx, cy] = canvas.current?.center() ?? [400, 300]
    const [x, y] = freeSpot(d, item.make(), cx - 20, cy - 20)
    const r = addComp(d, item.make(), x, y)
    setD(r.design); setSel({ type: 'comp', id: r.id })
  }

  // ---------- keyboard
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target) || drawerOpen()) return
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return }
      if ((e.key === 'Delete' || e.key === 'Backspace') && tab === 'build') { e.preventDefault(); deleteSel(); return }
      if (e.key === 'Escape') setSel(null)
      if (tab === 'run') {
        if (e.key === 'ArrowRight') { e.preventDefault(); stepFwd() }
        if (e.key === 'ArrowLeft') { e.preventDefault(); stepBack() }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const issues = useMemo(() => { const l = loopIssue(d); return [...(l ? [l] : []), ...designIssues(d)] }, [logic]) // eslint-disable-line react-hooks/exhaustive-deps
  const resetAll = () => { setD(bookDesign()); setSel(null); setTimeout(() => canvas.current?.fit(), 30) }

  const assembleInto = () => {
    const p = assembleProgram(asmText, { textBase: PROGRAM_BASE, dataBase: 0x2000, stackPointer: 0x4000, globalPointer: 0x2000 })
    if (!p.ok) { const l = p.lines.find(x => x.error); setAsmErr(`Line ${l?.line}: ${l?.error?.message}`); return }
    setAsmErr(null)
    setCode(p.text.map(t => `${hex32(t.code)}  # ${t.basic}`).join('\n'))
  }

  const r = curRes.r
  const instr = r?.instr ?? 0
  const dec = decode(instr)
  const mainName = r && r.cu.mainRow !== null ? d.main[r.cu.mainRow].name : null

  const canvasEl = (
    <div className="bd-canvaswrap">
      <BuilderCanvas d={d} setD={setD} sel={sel} setSel={setSel} mode={tab === 'run' ? 'run' : 'build'} run={tab === 'run' ? r : null} showValues={tab === 'run' && showValues} onError={setMsg} apiRef={canvas} />
      <div className="bd-zoom">
        <button className="icon-btn" onClick={() => canvas.current?.zoom(1.2)} aria-label="Zoom in">+</button>
        <button className="icon-btn" onClick={() => canvas.current?.zoom(1 / 1.2)} aria-label="Zoom out">−</button>
        <button className="btn btn--ghost btn--sm" onClick={() => canvas.current?.fit()}>Fit</button>
      </div>
      {msg && <div className="bd-toast" role="status"><span>{msg}</span><button className="icon-btn" onClick={() => setMsg(null)} aria-label="Dismiss">✕</button></div>}
    </div>
  )

  return (
    <div className="app bd-app">
      <ToolHeader title="Datapath Builder" onHome={onHome} theme={theme} toggleTheme={toggleTheme} onHelp={() => setHelp(true)}>
        <div className="seg seg--big" role="tablist" aria-label="View">
          {([['build', 'Datapath'], ['control', 'Control unit'], ['run', 'Run']] as const).map(([k, t]) => (
            <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'is-on' : ''} onClick={() => setTab(k)}>{t}</button>
          ))}
        </div>
      </ToolHeader>
      <HelpDrawer open={help} onClose={closeHelp} title="Help — Datapath Builder"><BuilderHelp /></HelpDrawer>

      <main className="page bd-page">
        {tab === 'build' && (
          <div className="bd-build">
            <aside className="card bd-palette">
              <h2 className="bd-h">Add a part</h2>
              <p className="bd-tiny dim">Drag onto the canvas, or click.</p>
              <div className="bd-pal">
                {PALETTE.map(p => (
                  <button key={p.key} className="bd-pal-item" draggable onDragStart={e => { e.dataTransfer.setData('text/plain', p.key); e.dataTransfer.effectAllowed = 'copy' }} onClick={() => addFromPalette(p.key)}>
                    <PalIcon k={p.key} />{p.title}
                  </button>
                ))}
              </div>
              <div className="bd-undo">
                <button className="btn btn--ghost btn--sm" onClick={undo} disabled={!past.length} title="Ctrl+Z">↶ Undo</button>
                <button className="btn btn--ghost btn--sm" onClick={redo} disabled={!future.length} title="Ctrl+Y">↷ Redo</button>
              </div>
              <button className="btn btn--ghost btn--sm bd-reset" onClick={resetAll}>Start again from the book's processor</button>
            </aside>
            {canvasEl}
            <aside className="card bd-inspect">
              <Inspector d={d} setD={setD} comp={selComp} wire={selWire} onDelete={deleteSel} issues={issues} onError={setMsg} />
            </aside>
          </div>
        )}

        {tab === 'control' && <ControlTables d={d} setD={setD} onError={setMsg} />}

        {tab === 'run' && (
          <div className="bd-run">
            <aside className="bd-runside">
              <section className="card">
                <div className="card-head"><h2>Machine code</h2><ExampleMenu items={CODE_EXAMPLES} onPick={i => { setCode(CODE_EXAMPLES[i].code); setSetup(CODE_EXAMPLES[i].setup) }} label="Load an example" /></div>
                <textarea className="bd-code" value={code} onChange={e => setCode(e.target.value)} spellCheck={false} rows={10} aria-label="Machine code, one word per line" />
                <p className="bd-tiny dim">Loaded at {hex32(PROGRAM_BASE)}, one word every 4 bytes · {parsed.words.length} word{parsed.words.length === 1 ? '' : 's'}</p>
                {parsed.errors.map(e => <p key={e.line} className="lf-err">Line {e.line}: {e.msg}</p>)}
                <Fold title="Write assembly instead">
                  <textarea className="bd-code" value={asmText} onChange={e => setAsmText(e.target.value)} spellCheck={false} rows={5} placeholder={'addi x1, x0, 5\nbne x1, x0, -4'} aria-label="Assembly" />
                  <button className="btn btn--ghost btn--sm" onClick={assembleInto} disabled={!asmText.trim()}>Assemble into machine code</button>
                  {asmErr && <p className="lf-err">{asmErr}</p>}
                  <p className="bd-tiny dim">Any RV32I instruction assembles, even ones your processor does not handle yet. Add them in the Control unit tab.</p>
                </Fold>
                <Fold title="Starting values">
                  <textarea className="bd-code" value={setup} onChange={e => setSetup(e.target.value)} spellCheck={false} rows={4} placeholder={'x9 = 0x2000\nmem[0x2004] = 42'} aria-label="Starting registers and memory" />
                  {parsedSetup.errors.map(e => <p key={e.line} className="lf-err">Line {e.line}: {e.msg}</p>)}
                </Fold>
              </section>
              <RegsMem st={cur} prev={pos > 0 ? hist.st[pos - 1] : null} start={start} r={r} />
            </aside>
            <div className="bd-runmain">
              <div className="card bd-runbar">
                <div className="ex-row">
                  <button className="btn btn--ghost btn--sm" onClick={resetRun} disabled={pos === 0}>⟲ Reset</button>
                  <button className="btn btn--ghost btn--sm" onClick={stepBack} disabled={pos === 0} aria-keyshortcuts="ArrowLeft">← Back</button>
                  <button className="btn btn--primary btn--sm" onClick={stepFwd} disabled={done || !!curRes.err} aria-keyshortcuts="ArrowRight">Next cycle →</button>
                  <button className="btn btn--ghost btn--sm" onClick={runAll} disabled={done || !!curRes.err}>Run to the end</button>
                  <label className="bd-check"><input type="checkbox" checked={showValues} onChange={e => setShowValues(e.target.checked)} /> Values on wires</label>
                </div>
                <div className="bd-now">
                  <span className="dim">Cycle {cycleNo}</span>
                  <span>PC <code>{hex32(cur.pc)}</code></span>
                  {done ? (
                    <span className="ad-ok">{pos === 0 && !parsed.words.length ? 'No program loaded' : `Finished after ${cycleNo} cycle${cycleNo === 1 ? '' : 's'}: PC ${hex32(cur.pc)} is ${cur.pc % 4 ? 'not a multiple of 4' : 'outside the program'}`}</span>
                  ) : (
                    <>
                      <span><code>{hex32(instr)}</code> <b>{dec.valid ? disasm(dec) : '(not an RV32I instruction)'}</b></span>
                      <span className={mainName ? 'dim' : 'ad-bad'}>{mainName ? `main decoder row: ${mainName}` : 'no main decoder row for this opcode: every control signal is 0'}</span>
                    </>
                  )}
                  {hist.paused && pos === hist.st.length - 1 && !done && <span className="ad-bad">Paused after {MAX_CYCLES} more cycles. If the program loops forever it never ends; press Run to the end to keep going.</span>}
                </div>
                {(curRes.err || hist.err) && <p className="lf-err">{curRes.err ?? hist.err}</p>}
              </div>
              {canvasEl}
              {r && !done && <ThisCycle r={r} d={d} />}
            </div>
          </div>
        )}
      </main>
    </div>
  )
}

/* ------------------------------------------------------------------ pieces */

function PalIcon({ k }: { k: string }) {
  const s = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.4 }
  return (
    <svg className="bd-pal-ic" viewBox="0 0 24 24" aria-hidden>
      {k.startsWith('mux') && <polygon points="7,3 17,7 17,17 7,21" {...s} />}
      {(k === 'adder' || k === 'alu') && <polygon points="5,2 19,8 19,16 5,22 5,14 9,12 5,10" {...s} />}
      {k === 'adder' && <path d="M12 9v6M9 12h6" {...s} />}
      {k === 'const' && <><rect x="3" y="7" width="18" height="10" rx="2" {...s} /><path d="M9 10v4M12 10v4" {...s} /></>}
      {k === 'and' && <path d="M5 5h7a7 7 0 0 1 0 14H5z" {...s} />}
      {k === 'or' && <path d="M5 5q4 7 0 14q9 0 14-7q-5-7-14-7z" {...s} />}
      {k === 'not' && <><polygon points="5,5 16,12 5,19" {...s} /><circle cx="18.5" cy="12" r="2" {...s} /></>}
    </svg>
  )
}

function Inspector({ d, setD, comp, wire, onDelete, issues, onError }: { d: Design; setD: (d: Design, s?: boolean) => void; comp?: Comp; wire?: Design['wires'][number]; onDelete: () => void; issues: string[]; onError: (m: string) => void }) {
  const change = (id: string, patch: Partial<Comp>, snapshot = true) => { const r = updateComp(d, id, patch); if (r.ok) setD(r.design, snapshot); else onError(r.why) }
  if (comp) {
    const core = isCore(comp)
    const ports = portsOf(comp, d)
    return (
      <>
        <h2 className="bd-h">{KIND_NAME[comp.kind]}</h2>
        {core ? <p className="note bd-note">A <b>necessary part</b>: it cannot be removed, and its inputs always stay connected. To change an input, drag a new wire onto it; it replaces the old one.</p> : (
          <label className="lf"><span className="lf-l">Name</span><input value={comp.name} maxLength={40} onChange={e => change(comp.id, { name: e.target.value }, false)} /></label>
        )}
        {comp.kind === 'mux' && (
          <div className="bd-params">
            <div className="ad-field"><span className="lf-l">Data inputs</span>
              <div className="seg" role="group" aria-label="Number of inputs">{[2, 3, 4].map(n => <button key={n} className={(comp.n ?? 2) === n ? 'is-on' : ''} onClick={() => change(comp.id, { n })}>{n}</button>)}</div>
            </div>
            <div className="ad-field"><span className="lf-l">Width</span>
              <div className="seg" role="group" aria-label="Data width">{[1, 2, 3, 5, 32].map(w => <button key={w} className={(comp.width ?? 32) === w ? 'is-on' : ''} onClick={() => change(comp.id, { width: w })}>{w}</button>)}</div>
            </div>
            <p className="bd-tiny dim">Select: {selWidth(comp.n ?? 2)} bit{selWidth(comp.n ?? 2) > 1 ? 's' : ''}. Give it a control signal from the control unit (add one in the Control unit tab).</p>
          </div>
        )}
        {comp.kind === 'const' && (
          <div className="bd-params">
            <label className="lf"><span className="lf-l">Value</span><input type="number" min={0} max={4294967295} value={comp.value ?? 0} onChange={e => { const v = Math.max(0, Math.min(0xffffffff, Math.floor(Number(e.target.value) || 0))); change(comp.id, { value: v, name: String(v) }, false) }} /></label>
            <div className="ad-field"><span className="lf-l">Width</span>
              <div className="seg" role="group" aria-label="Width">{[1, 2, 3, 5, 32].map(w => <button key={w} className={(comp.width ?? 32) === w ? 'is-on' : ''} onClick={() => change(comp.id, { width: w })}>{w}</button>)}</div>
            </div>
          </div>
        )}
        <h3 className="ad-h3">Connections</h3>
        <ul className="bd-conns">
          {ports.map(p => {
            const inW = p.dir === 'in' ? wireInto(d, { c: comp.id, p: p.id }) : undefined
            const outs = p.dir === 'out' ? d.wires.filter(w => w.from.c === comp.id && w.from.p === p.id) : []
            const nm = (id: string, pid: string) => { const c = compById(d, id); return `${c?.name ?? id} ${c ? (findPort(c, pid, d)?.label || pid) : pid}` }
            return (
              <li key={p.id}>
                <span className="bd-conn-p">{p.dir === 'in' ? '→' : '←'} <b>{p.label || p.id}</b> <span className="dim">{p.width}b</span></span>
                <span className="bd-conn-t">{p.dir === 'in' ? (inW ? `from ${nm(inW.from.c, inW.from.p)}` : <span className="ad-bad">not connected</span>) : (outs.length ? outs.map(w => nm(w.to.c, w.to.p)).join(', ') : <span className="dim">unused</span>)}</span>
              </li>
            )
          })}
        </ul>
        {!core && <button className="btn btn--ghost btn--sm bd-del" onClick={onDelete}>Delete part <kbd>Del</kbd></button>}
      </>
    )
  }
  if (wire) {
    const a = compById(d, wire.from.c), b = compById(d, wire.to.c)
    const pa = a && findPort(a, wire.from.p, d), pb = b && findPort(b, wire.to.p, d)
    const locked = isLocked(wire), toCore = !!b && isCore(b)
    return (
      <>
        <h2 className="bd-h">Wire</h2>
        <p className="card-p">From <b>{a?.name}</b> {pa?.label || wire.from.p} to <b>{b?.name}</b> {pb?.label || wire.to.p} · {pa?.width} bit{(pa?.width ?? 1) > 1 ? 's' : ''}</p>
        {locked ? <p className="note bd-note">This connection is fixed: the processor cannot work without it.</p>
          : toCore ? <p className="note bd-note">It feeds a necessary part, so it cannot be deleted. Drag a different wire onto {pb?.label || wire.to.p} to replace it.</p>
            : <button className="btn btn--ghost btn--sm bd-del" onClick={onDelete}>Delete wire <kbd>Del</kbd></button>}
        {(wire.mid !== undefined || wire.lane !== undefined) && <button className="link" onClick={() => setD({ ...d, wires: d.wires.map(w => (w.id === wire.id ? { ...w, mid: undefined, lane: undefined } : w)) })}>Reset the route</button>}
      </>
    )
  }
  return (
    <>
      <h2 className="bd-h">How to build</h2>
      <ul className="fine bd-how">
        <li><b>Move</b> a part by dragging it. Drag the empty canvas to pan; scroll to zoom.</li>
        <li><b>Wire</b>: drag from a port (the small circles) to another port. A wire dropped on an input that already has one replaces it.</li>
        <li><b>Add</b> muxes, adders, ALUs, constants and gates from the left.</li>
        <li><b>Delete</b> the selected part or wire with <kbd>Del</kbd>. The book's necessary parts stay.</li>
        <li>Drag the middle segment of a wire to tidy its route.</li>
        <li>New control signals and opcodes: <b>Control unit</b> tab. Try it out: <b>Run</b> tab.</li>
      </ul>
      <h3 className="ad-h3">Check</h3>
      {issues.length ? <ul className="fine bd-issues">{issues.slice(0, 12).map((x, i) => <li key={i}>{x}</li>)}</ul> : <p className="ad-ok bd-tiny">✓ Every input is connected and every wire's widths match.</p>}
    </>
  )
}

function ThisCycle({ r, d }: { r: CycleResult; d: Design }) {
  const ctrl = Object.entries(r.cu.raw).filter(([k]) => k !== 'ALUOp' || true)
  return (
    <section className="card bd-cycle">
      <div className="card-head"><h2>This cycle</h2></div>
      <div className="bd-cyclegrid">
        <div>
          <h3 className="ad-h3">Control signals</h3>
          <div className="bd-sigchips">
            {ctrl.map(([k, v]) => <span key={k} className={`bd-sigchip ${/1/.test(v) ? 'is-1' : ''}`} title={d.signals.find(s => s.name === k)?.book === false ? 'your signal' : undefined}>{k} <code>{v}</code></span>)}
          </div>
          <p className="bd-tiny dim">ALUControl {r.cu.raw.ALUControl} = {ALU_OPS[r.cu.values.ALUControl] ?? 'no operation (0)'}{r.cu.aluRow === null ? ' · no ALU decoder row matched' : ''}</p>
        </div>
        <div>
          <h3 className="ad-h3">At the clock edge</h3>
          <ul className="fine bd-edge">
            <li>PC ← <code>{hex32(r.next.pc)}</code></li>
            <li>{r.regWrite ? <>x{r.regWrite.reg} ← <code>{hex32(r.regWrite.value)}</code> ({r.regWrite.value | 0})</> : <span className="dim">no register written</span>}</li>
            <li>{r.memWrite ? <>mem[<code>{hex32(r.memWrite.addr)}</code>] ← <code>{hex32(r.memWrite.value)}</code></> : <span className="dim">no memory write</span>}</li>
          </ul>
          {r.problems.length > 0 && <ul className="fine bd-issues">{r.problems.slice(0, 6).map((p, i) => <li key={i}>{p}</li>)}</ul>}
        </div>
      </div>
    </section>
  )
}

function RegsMem({ st, prev, start, r }: { st: MachineState; prev: MachineState | null; start: MachineState; r: CycleResult | null }) {
  void r
  const memRows = [...new Set([...start.mem.keys(), ...st.mem.keys()])].sort((a, b) => a - b)
  return (
    <>
      <section className="card">
        <div className="card-head"><h2>Registers</h2><span className="dim bd-tiny">changed since the start are marked</span></div>
        <div className="bd-regs">
          {st.regs.map((v, i) => (
            <div key={i} className={`bd-reg ${v !== start.regs[i] ? 'is-set' : ''} ${prev && v !== prev.regs[i] ? 'is-new' : ''}`}>
              <span className="bd-reg-n">x{i}</span><code>{v === 0 ? '0' : fmtVal(v, 32)}</code>
            </div>
          ))}
        </div>
      </section>
      <section className="card">
        <div className="card-head"><h2>Data memory</h2></div>
        {memRows.length === 0 ? <p className="card-p">Empty. Stores will show up here.</p> : (
          <table className="mini bd-mem">
            <tbody>
              {memRows.map(a => (
                <tr key={a} className={prev && (st.mem.get(a) ?? 0) !== (prev.mem.get(a) ?? 0) ? 'is-current' : ''}>
                  <td><code>{hex32(a)}</code></td><td><code>{hex32(st.mem.get(a) ?? 0)}</code></td><td className="dim">{(st.mem.get(a) ?? 0) | 0}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  )
}

function BuilderHelp() {
  return (
    <>
      <HelpSection title="What this is">
        <p className="card-p">A single-cycle RISC-V processor you can rebuild. It starts as the textbook's datapath (Figure 7.12 with jal) and its control unit (Tables 7.2, 7.3 and 7.5). Change the wiring, add parts, change what each opcode does, then run machine code on your processor.</p>
      </HelpSection>
      <HelpSection title="Necessary parts">
        <ul className="fine">
          <li>The PC, instruction memory, instruction fields, register file, extend unit, ALU, data memory and control unit are always there and cannot be deleted.</li>
          <li>Their inputs are always connected. To change one, drag a new wire onto it: the new wire replaces the old one. A part that drives one of these inputs cannot be deleted until that input is wired to something else.</li>
          <li>The wires PC → instruction memory → instruction fields → control unit (op, funct3, funct7₅) are fixed.</li>
        </ul>
      </HelpSection>
      <HelpSection title="Control unit">
        <ul className="fine">
          <li><b>Main decoder</b>: one row per instruction: opcode (and optionally funct3) → the value of every control signal. Add rows for new opcodes, change any bit, use x for don't care.</li>
          <li><b>New signals</b> become new outputs of the control unit on the canvas, for example the select of a mux you added.</li>
          <li><b>ALU decoder</b>: ALUOp, funct3, op₅, funct7₅ → ALUControl; the first matching row wins.</li>
          <li><b>PCSrc</b> = Branch · Zero + Jump, as in the book.</li>
        </ul>
      </HelpSection>
      <HelpSection title="Example: add bne">
        <ol className="fine">
          <li>Control unit tab: add a 1-bit signal <code>BranchNE</code>. Set the beq row's funct3 to <code>000</code>. Add a row <code>bne</code>: op <code>1100011</code>, funct3 <code>001</code>, the same bits as beq but Branch 0 and BranchNE 1.</li>
          <li>Datapath tab: add a NOT, an AND and an OR gate. Wire ALU Zero → NOT → AND; BranchNE → AND; AND and the control unit's PCSrc → OR; OR → the PCSrc mux select (it replaces the old wire).</li>
          <li>Run tab: assemble a loop with <code>bne</code> and run it.</li>
        </ol>
      </HelpSection>
      <HelpSection title="Running">
        <ul className="fine">
          <li>Machine code is one 32-bit word per line (hex or binary), loaded at 0x00001000. The run ends when the PC leaves the program.</li>
          <li>Each cycle evaluates every wire from the PC, registers and memory, then the clock edge writes the PC, the register file (if WE3) and the data memory (if WE).</li>
          <li>Unconnected inputs of added parts read 0. A loop with no register in it (a part feeding itself through others) is reported and stops the run.</li>
        </ul>
      </HelpSection>
      <HelpSection title="Keyboard">
        <Keys rows={[
          [['Del'], 'Delete the selected part or wire'],
          [['Ctrl Z', 'Ctrl Y'], 'Undo, redo'],
          [['→', '←'], 'Next or previous cycle (Run tab)'],
          [['Esc'], 'Clear the selection, close this help'],
          [['?'], 'Open or close this help'],
        ]} />
      </HelpSection>
    </>
  )
}
