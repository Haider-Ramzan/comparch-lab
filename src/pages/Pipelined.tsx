import { useCallback, useMemo, useState } from 'react'
import { PROGRAM_BASE, assemble, parseNumber } from '../lib/riscv.ts'
import type { InitialState } from '../lib/cpu.ts'
import type { Example, InitMem, InitReg } from '../lib/examples.ts'
import { PIPE_PROFILE } from '../lib/profiles.ts'
import { CPI_BOOK, CPI_SLIDES, STAGE_TIMES, TC_MULTI, TC_PIPE, TC_SINGLE, pipeReset, programOf } from '../lib/pipeline.ts'
import { SingleCycleHelp, WriteStage } from '../components/WriteStage.tsx'
import { EncodeStage } from '../components/EncodeStage.tsx'
import { PipeRun } from '../components/pipe/PipeRun.tsx'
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
  { id: 'run', n: 3, label: 'Run', sub: 'five at a time' },
]

interface Props { onHome: () => void }

export default function Pipelined({ onHome }: Props) {
  const profile = PIPE_PROFILE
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
    for (const r of regs) { const v = parseNumber(r.value); if (v !== null) out.regs[r.reg] = v }
    for (const m of mem) { const a = parseNumber(m.addr), v = parseNumber(m.value); if (a !== null && v !== null && a >= 0) out.mem[a] = v }
    return out
  }, [regs, mem])
  const prog = useMemo(() => programOf(asm.program, PROGRAM_BASE), [asm.program])
  const initial = useMemo(() => pipeReset(PROGRAM_BASE, init), [init])

  const persist = (s: Partial<Saved>) => {
    try { localStorage.setItem(profile.storeKey, JSON.stringify({ source, regs, mem, ...s } satisfies Saved)) } catch { /* storage unavailable */ }
  }
  const setSourceP = (v: string) => { setSource(v); persist({ source: v }) }
  const setRegsP = (v: InitReg[]) => { setRegs(v); persist({ regs: v }) }
  const setMemP = (v: InitMem[]) => { setMem(v); persist({ mem: v }) }

  const go = (s: Stage) => {
    if (s !== 'write' && !asm.ok) return
    setStage(s)
    window.scrollTo({ top: 0 })
  }
  const loadExample = (e: Example) => { setSource(e.source); setRegs(e.regs); setMem(e.mem); persist({ source: e.source, regs: e.regs, mem: e.mem }) }
  const current = !asm.ok && stage !== 'write' ? 'write' : stage

  return (
    <div className="app">
      <ToolHeader title={profile.title} onHome={onHome} onHelp={() => setHelp(true)}>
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
        <PipelinedHelp />
        <SingleCycleHelp profile={profile} />
      </HelpDrawer>

      <main key={current} className="page">
        {current === 'write' && (
          <WriteStage profile={profile} source={source} setSource={setSourceP} asm={asm} regs={regs} setRegs={setRegsP} mem={mem} setMem={setMemP} loadExample={loadExample} onNext={() => go('encode')} onHelp={() => setHelp(true)} />
        )}
        {current === 'encode' && (
          <EncodeStage program={asm.program} index={Math.min(encIndex, asm.program.length - 1)} setIndex={setEncIndex} onBack={() => go('write')} onRun={() => go('run')} />
        )}
        {current === 'run' && (
          <PipeRun key={asm.program.map(p => p.code).join(',') + JSON.stringify(init)} program={asm.program} prog={prog} initial={initial} onEdit={() => go('write')} />
        )}
      </main>
    </div>
  )
}

function PipelinedHelp() {
  return (
    <>
      <HelpSection title="How the pipelined processor works">
        <p className="card-p">The single-cycle datapath is cut into five stages with a pipeline register between each pair (book section 7.5, Figure 7.61). Every cycle, each stage works on a different instruction, so up to five are in flight and, ideally, one finishes every cycle.</p>
        <ul className="fine">
          <li><b>Fetch</b> reads the instruction · <b>Decode</b> reads registers and makes the control signals · <b>Execute</b> uses the ALU (and decides branches) · <b>Memory</b> reads or writes data memory · <b>Writeback</b> writes the register file.</li>
          <li>The register file is written in the <b>first half</b> of a cycle (falling edge) and read in the <b>second half</b>, so Writeback and Decode can share it in one cycle.</li>
        </ul>
      </HelpSection>
      <HelpSection title="Hazards and the Hazard Unit">
        <ul className="fine">
          <li><b>Forwarding</b>: if Rs1E (or Rs2E) equals RdM and RegWriteM = 1 (and is not x0), ForwardAE (ForwardBE) = 10 and the ALU takes ALUResultM. Otherwise, if it equals RdW and RegWriteW = 1, it is 01 and the ALU takes ResultW. Otherwise 00: the register file value.</li>
          <li><b>Load stall</b>: lwStall = ResultSrcE₀ AND (Rs1D = RdE OR Rs2D = RdE). Then StallF = StallD = 1 (the PC and IF/ID hold) and FlushE = 1 (a bubble enters Execute). A loaded value can only be forwarded from Writeback, one cycle later.</li>
          <li><b>Branches and jumps</b> are decided in Execute: PCSrcE = (BranchE AND ZeroE) OR JumpE. The processor guesses "not taken"; when PCSrcE = 1, FlushD = FlushE = 1 throw away the two instructions fetched behind it.</li>
          <li>The Hazard Unit compares register <i>fields</i>, not whether an instruction really uses them, exactly as in the book. Rarely, that causes a stall that is not needed (the explanation says so when it happens).</li>
        </ul>
      </HelpSection>
      <HelpSection title="Performance">
        <ul className="fine">
          <li><b>Cycle time</b> (Equation 7.5, Table 7.7): max(Fetch {STAGE_TIMES.Fetch}, Decode {STAGE_TIMES.Decode}, Execute {STAGE_TIMES.Execute}, Memory {STAGE_TIMES.Memory}, Writeback {STAGE_TIMES.Writeback}) = <b>{TC_PIPE} ps</b>. Execute is the slowest: forwarding, the ALU and the branch decision.</li>
          <li><b>CPI</b> (Example 7.9): loads 1.4 (40% stall), branches 2 (50% taken), jumps 3, everything else 1 → <b>{CPI_BOOK.toFixed(2)}</b>. The lecture slides count jumps as branches (13% branches, no jumps) and get <b>{CPI_SLIDES.toFixed(2)}</b>.</li>
          <li><b>100 billion instructions</b> (Example 7.10): {(100e9 * CPI_BOOK * TC_PIPE * 1e-12).toFixed(0)} s pipelined (the slides: {(100e9 * CPI_SLIDES * TC_PIPE * 1e-12).toFixed(0)} s) against 75 s single-cycle ({TC_SINGLE} ps) and 155 s multicycle ({TC_MULTI} ps).</li>
        </ul>
      </HelpSection>
      <HelpSection title="Reading the Run page">
        <ul className="fine">
          <li>Each instruction has its own colour. The drawing shows which instruction is in each stage; the <b>pipeline diagram</b> below shows the whole history, like the book's figures.</li>
          <li>One click is one clock cycle. The panel on the right explains every stage, every Hazard Unit decision with its equation, and what the clock edge does.</li>
          <li>Hazard signals turn blue when asserted. A pipeline register marked <b>EN=0</b> holds its value (stall); <b>CLR</b> means it is cleared to a bubble (flush).</li>
        </ul>
      </HelpSection>
    </>
  )
}
