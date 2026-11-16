import { useRef } from 'react'
import type { AssembleResult } from '../lib/riscv.ts'
import { hex32, parseNumber } from '../lib/riscv.ts'
import type { Example, InitMem, InitReg } from '../lib/examples.ts'
import type { IsaProfile } from '../lib/profiles.ts'
import { ExampleMenu, Fold, HelpSection, Keys } from './ui.tsx'

interface Props {
  profile: IsaProfile
  source: string
  setSource: (s: string) => void
  asm: AssembleResult
  regs: InitReg[]
  setRegs: (r: InitReg[]) => void
  mem: InitMem[]
  setMem: (m: InitMem[]) => void
  loadExample: (e: Example) => void
  onNext: () => void
  onHelp: () => void
}

const FMT_NAME: Record<string, string> = { R: 'R-type', I: 'I-type', S: 'S-type', B: 'B-type', U: 'U-type', J: 'J-type' }
const FMT_ORDER = ['R', 'I', 'S', 'B', 'U', 'J']

const sortedDefs = (profile: IsaProfile) =>
  Object.values(profile.isa.instructions).sort((x, y) => FMT_ORDER.indexOf(x.fmt) - FMT_ORDER.indexOf(y.fmt))

/** Supported mnemonics grouped by format — a one-glance reminder that stays out of the way. */
function Supported({ profile, onHelp }: { profile: IsaProfile; onHelp: () => void }) {
  const byFmt = new Map<string, string[]>()
  for (const d of sortedDefs(profile)) byFmt.set(d.fmt, [...(byFmt.get(d.fmt) ?? []), d.name])
  return (
    <div className="supported">
      <span className="supported-l">You can use</span>
      {[...byFmt].map(([f, names]) => (
        <span key={f} className="supported-g">
          <span className={`tag tag--${f}`}>{f}</span>
          <span className="supported-n">{names.join(' ')}</span>
        </span>
      ))}
      <button className="link" onClick={onHelp}>Syntax &amp; what's not supported</button>
    </div>
  )
}

export function WriteStage({ profile, source, setSource, asm, regs, setRegs, mem, setMem, loadExample, onNext, onHelp }: Props) {
  const ta = useRef<HTMLTextAreaElement>(null)
  const lines = asm.lines
  const errors = lines.filter(l => l.kind === 'error')
  const notes = lines.filter(l => l.kind === 'instr' && l.note)
  const empty = asm.program.length === 0 && errors.length === 0

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Tab') {
      e.preventDefault()
      const el = e.currentTarget
      const { selectionStart: a, selectionEnd: b } = el
      const next = source.slice(0, a) + '    ' + source.slice(b)
      setSource(next)
      requestAnimationFrame(() => { el.selectionStart = el.selectionEnd = a + 4 })
    }
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && asm.ok) onNext()
  }

  const usedRegs = new Set(regs.map(r => r.reg))
  const addReg = () => {
    let n = 1
    while (usedRegs.has(n) && n < 31) n++
    setRegs([...regs, { reg: n, value: '0' }])
  }

  const startSummary = [
    ...regs.filter(r => parseNumber(r.value) !== null).map(r => `x${r.reg} = ${r.value}`),
    ...mem.filter(m => parseNumber(m.addr) !== null && parseNumber(m.value) !== null).map(m => `mem[${m.addr}] = ${m.value}`),
  ]
  const startBad = regs.some(r => parseNumber(r.value) === null) || mem.some(m => { const a = parseNumber(m.addr); return a === null || a < 0 || a % 4 !== 0 || parseNumber(m.value) === null })

  return (
    <div className="stage write narrow">
      <div className="stage-head">
        <div>
          <h1>Write RISC-V assembly</h1>
          <p className="lede">One instruction per line. Each line is checked as you type.</p>
        </div>
      </div>

      {profile.banner ? (
        <div className="infobar">
          <span className="infobar-dot" aria-hidden />
          <span>{profile.banner}</span>
          <button className="link" onClick={onHelp}>How it differs</button>
        </div>
      ) : profile.whatsNew && (
        <div className="infobar">
          <span className="infobar-dot" aria-hidden />
          <span>This is the <b>extended</b> datapath: {profile.whatsNew.length} pieces of hardware are added to the base processor.</span>
          <button className="link" onClick={onHelp}>See what's new</button>
        </div>
      )}

      <section className="card editor-card">
        <div className="card-head">
          <h2>Program</h2>
          <ExampleMenu items={profile.examples} onPick={i => loadExample(profile.examples[i])} />
        </div>

        <div className="editor" onClick={() => ta.current?.focus()}>
          <div className="ed-gutter" aria-hidden>
            {lines.map(l => (
              <div key={l.line} className={`ed-g is-${l.kind}`}>
                <span className="ed-n">{l.line}</span>
                <span className="ed-mark">{l.kind === 'error' ? '✕' : l.kind === 'instr' ? '✓' : ''}</span>
              </div>
            ))}
          </div>
          <div className="ed-main">
            <div className="ed-under" aria-hidden>
              {lines.map(l => <div key={l.line} className={`ed-row is-${l.kind}`} />)}
            </div>
            <textarea
              ref={ta}
              value={source}
              onChange={e => setSource(e.target.value)}
              onKeyDown={onKeyDown}
              rows={Math.max(lines.length, 8)}
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              wrap="off"
              aria-label="RISC-V assembly program"
              aria-describedby="write-status"
              placeholder="add x1, x2, x3"
            />
          </div>
          <div className="ed-code" aria-hidden>
            {lines.map(l => (
              <div key={l.line} className={`ed-c is-${l.kind}`}>
                {l.instr ? <><span className="ed-addr">{'0x' + l.instr.addr.toString(16).toUpperCase()}</span>{hex32(l.instr.code)}</> : l.kind === 'error' ? 'error' : ''}
              </div>
            ))}
          </div>
        </div>

        <Supported profile={profile} onHelp={onHelp} />

        <div className="diag" aria-live="polite">
          {empty && <div className="diag-empty">Start by typing an instruction, for example <code>add x1, x2, x3</code> — or pick an example above.</div>}
          {errors.map(l => (
            <div key={l.line} className="diag-item diag-item--err">
              <div className="diag-line">Line {l.line}</div>
              <div>
                <div className="diag-msg">{l.error!.message}</div>
                {l.error!.hint && <div className="diag-hint">{l.error!.hint}</div>}
              </div>
            </div>
          ))}
          {notes.map(l => (
            <div key={l.line} className="diag-item diag-item--note">
              <div className="diag-line">Line {l.line}</div>
              <div className="diag-msg">{l.note}</div>
            </div>
          ))}
        </div>

        <div className="cta-row">
          <div id="write-status" className={`status ${asm.ok ? 'status--ok' : errors.length ? 'status--err' : ''}`}>
            {asm.ok && <>✓ {asm.program.length} instruction{asm.program.length === 1 ? '' : 's'} — all valid</>}
            {!asm.ok && errors.length > 0 && <>✕ {errors.length} line{errors.length === 1 ? '' : 's'} to fix before continuing</>}
            {empty && <>Nothing to convert yet</>}
          </div>
          <button className="btn btn--primary btn--lg" disabled={!asm.ok} onClick={onNext} aria-keyshortcuts="Control+Enter" title="Ctrl + Enter">
            Convert to machine code <span aria-hidden>→</span>
          </button>
        </div>
      </section>

      <Fold
        title="Starting values"
        invalid={startBad}
        summary={startSummary.length ? <code className="fold-code">{startSummary.join(' · ')}</code> : <span className="dim">all registers and memory start at 0</span>}
      >
        <p className="card-p">Everything starts at 0 unless you set it here. The program is placed at address <code>0x1000</code>.{profile.memNote ? ` ${profile.memNote}` : ''}</p>
        <div className="init-cols">
          <div>
            <div className="init-title">Registers</div>
            {regs.map((r, i) => {
              const bad = parseNumber(r.value) === null
              return (
                <div key={i} className="init-row">
                  <select value={r.reg} onChange={e => setRegs(regs.map((x, j) => (j === i ? { ...x, reg: Number(e.target.value) } : x)))} aria-label="Register">
                    {Array.from({ length: 31 }, (_, k) => k + 1).map(n => <option key={n} value={n} disabled={usedRegs.has(n) && n !== r.reg}>x{n}</option>)}
                  </select>
                  <span className="init-eq">=</span>
                  <input className={bad ? 'is-bad' : ''} value={r.value} onChange={e => setRegs(regs.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} aria-label={`Value of x${r.reg}`} aria-invalid={bad} spellCheck={false} />
                  <button className="icon-btn" onClick={() => setRegs(regs.filter((_, j) => j !== i))} aria-label={`Remove x${r.reg}`}>×</button>
                </div>
              )
            })}
            <button className="btn btn--ghost btn--sm" onClick={addReg} disabled={regs.length >= 31}>+ Set a register</button>
          </div>
          <div>
            <div className="init-title">{profile.memTitle ?? 'Data memory (32-bit words)'}</div>
            {mem.map((m, i) => {
              const badA = parseNumber(m.addr) === null || parseNumber(m.addr)! < 0 || parseNumber(m.addr)! % 4 !== 0
              const badV = parseNumber(m.value) === null
              return (
                <div key={i} className="init-row">
                  <span className="init-pre">mem[</span>
                  <input className={badA ? 'is-bad' : ''} value={m.addr} onChange={e => setMem(mem.map((x, j) => (j === i ? { ...x, addr: e.target.value } : x)))} aria-label="Memory address" aria-invalid={badA} spellCheck={false} title={badA ? 'Address must be a multiple of 4' : undefined} />
                  <span className="init-pre">]</span>
                  <span className="init-eq">=</span>
                  <input className={badV ? 'is-bad' : ''} value={m.value} onChange={e => setMem(mem.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} aria-label="Memory value" aria-invalid={badV} spellCheck={false} />
                  <button className="icon-btn" onClick={() => setMem(mem.filter((_, j) => j !== i))} aria-label="Remove memory word">×</button>
                </div>
              )
            })}
            <button className="btn btn--ghost btn--sm" onClick={() => setMem([...mem, { addr: '0x2000', value: '0' }])}>+ Set a memory word</button>
          </div>
        </div>
      </Fold>
    </div>
  )
}

/** Everything that used to sit beside the editor, now in the help drawer. */
export function SingleCycleHelp({ profile }: { profile: IsaProfile }) {
  const defs = sortedDefs(profile)
  return (
    <>
      {profile.whatsNew && (
        <HelpSection title={profile.newTitle ?? 'New in this datapath'}>
          <p className="card-p">Compared with the base single-cycle processor, these pieces of hardware change:</p>
          <ol className="wn">
            {profile.whatsNew.map(w => <li key={w.title}><b>{w.title}</b><span>{w.detail}</span></li>)}
          </ol>
          {'machine' in profile && <p className="card-p">On the Run page, <b>Show what's new</b> highlights every added mux and signal.</p>}
        </HelpSection>
      )}
      <HelpSection title="What you can write">
        <table className="ref">
          <tbody>
            {defs.map(d => (
              <tr key={d.name}>
                <td><code>{d.syntax}</code></td>
                <td className="ref-m">{d.meaning}</td>
                <td><span className={`tag tag--${d.fmt}`}>{FMT_NAME[d.fmt]}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
        <ul className="fine">
          <li><b>Registers:</b> <code>x0</code>–<code>x31</code>, or names like <code>zero</code>, <code>ra</code>, <code>sp</code>, <code>t0</code>, <code>s1</code>, <code>a0</code>. <code>x0</code> is always 0.</li>
          <li><b>Numbers:</b> decimal <code>-12</code>, hex <code>0x1F</code> or binary <code>0b101</code>. Immediates are 12 bits: −2048 to 2047.</li>
          <li><b>Labels:</b> write <code>loop:</code> before an instruction, then use <code>loop</code> in a branch or <code>jal</code>. A plain number there is a byte offset from that instruction.</li>
          <li><b>Shortcuts:</b> {[...profile.isa.pseudos].map((p, i, all) => <span key={p}><code>{p}</code>{i < all.length - 2 ? ', ' : i === all.length - 2 ? ' and ' : ''}</span>)} are accepted and turned into the real instruction.</li>
          <li><b>Comments:</b> anything after <code>#</code>.</li>
        </ul>
      </HelpSection>
      <HelpSection title="Not supported by this datapath">
        <p className="card-p">These are real RISC-V instructions, but this circuit has no hardware for them. If you type one, the checker tells you why.</p>
        {profile.notSupported.map(n => (
          <details key={n.what} className="ns">
            <summary><code>{n.what}</code></summary>
            <p>{n.why}</p>
          </details>
        ))}
      </HelpSection>
      <HelpSection title="Keyboard">
        <Keys rows={[
          [['Ctrl + Enter'], 'Convert to machine code (in the editor)'],
          [['→'], 'Next step (Encode and Run pages)'],
          [['←'], 'Previous step'],
          [['Space'], 'Next step (Run page)'],
          [['?'], 'Open or close this help'],
          [['Esc'], 'Close this help'],
        ]} />
      </HelpSection>
    </>
  )
}
