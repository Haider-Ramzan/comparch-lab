import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Theme } from '../lib/theme.ts'
import { assembleProgram, LAYOUT_PRESETS } from '../lib/asm/assembler.ts'
import type { RegStyle } from '../lib/asm/decode.ts'
import { decode } from '../lib/asm/decode.ts'
import { fieldsFor, formatReal, invalidReason, listingToSource, parseWords, reconstruct } from '../lib/asm/translate.ts'
import { ASM_EXAMPLES } from '../lib/asm/examples.ts'
import { hex32, parseNumber } from '../lib/riscv.ts'
import { ExampleMenu, HelpDrawer, HelpSection, Keys, ToolHeader, useHelp } from '../components/ui.tsx'
import { BitGrid } from '../components/BitGrid.tsx'
import { AsmEditor } from '../components/asm/AsmEditor.tsx'
import { Anatomy } from '../components/translator/Anatomy.tsx'
import type { Direction } from '../components/translator/Anatomy.tsx'

interface Props { theme: Theme; toggleTheme: () => void; onHome: () => void }

const STORE = 'comparch-translator-v1'
interface Saved { direction: Direction; asmSrc: string; hexSrc: string; base: string; style: RegStyle; usePseudo: boolean }
function load(): Partial<Saved> {
  try { return JSON.parse(localStorage.getItem(STORE) ?? '{}') as Partial<Saved> } catch { return {} }
}

const hx = (v: number) => '0x' + (v >>> 0).toString(16).toUpperCase().padStart(8, '0')
const wordsOf = (src: string) => assembleProgram(src, LAYOUT_PRESETS.rars.layout).text.map(w => hex32(w.code)).join('\n')

const ENC_EXAMPLES: { title: string; src: string }[] = [
  { title: 'One of each format', src: 'add  t0, t1, t2        # R-type\naddi a0, zero, -5      # I-type\nsw   ra, 12(sp)        # S-type\nbeq  t0, t1, done      # B-type\nlui  s0, 0x12345       # U-type\njal  ra, done          # J-type\ndone: ret' },
  { title: 'Pseudo-instructions', src: 'start: li   t0, 0x12345678   # becomes lui + addi\n       li   t1, -1\n       mv   a1, t0\n       not  a2, a1\n       la   a0, start          # becomes auipc + addi\n       call start              # becomes auipc + jalr\n       j    start' },
  { title: 'Textbook program', src: 'L7: lw  x6, -4(x9)\n    sw  x6, 8(x9)\n    or  x4, x5, x6\n    beq x4, x4, L7' },
  { title: 'Loads, stores, M', src: 'lb   t0, -1(a0)\nlhu  t1, 2(a0)\nsb   t0, 0(a1)\nsh   t1, 6(a1)\nmul  a0, a1, a2\ndivu t0, t1, t2\nremu s1, s2, s3' },
]

const DEC_EXAMPLES: { title: string; words: () => string; base?: string }[] = [
  { title: 'Textbook program', words: () => '0xFFC4A303\n0x0064A423\n0x0062E233\n0xFE420AE3', base: '0x00001000' },
  { title: 'Hello world (RARS)', words: () => wordsOf(ASM_EXAMPLES[0].source), base: '0x00400000' },
  { title: 'Factorial (RARS)', words: () => wordsOf(ASM_EXAMPLES[2].source), base: '0x00400000' },
  { title: 'Not instructions', words: () => '0x00004501\n0x00052007\n0x34011073\n0x0004B503\n0x42000033\n0x00000000\n0xFFFFFFFF', base: '0x00000000' },
]

function WordEditor({ src, setSrc, base, style }: { src: string; setSrc: (s: string) => void; base: number; style: RegStyle }) {
  const ta = useRef<HTMLTextAreaElement>(null)
  const lines = useMemo(() => parseWords(src), [src])
  let addr = base
  const info = lines.map(l => {
    if (l.word === undefined) return { ...l, addr: undefined as number | undefined, text: l.error ? 'error' : '' }
    const a = addr
    addr = (addr + 4) >>> 0
    const d = decode(l.word)
    return { ...l, addr: a, text: d.valid ? formatReal(d, style, a) : 'not an instruction', valid: d.valid }
  })
  return (
    <div className="editor editor--words" onClick={() => ta.current?.focus()}>
      <div className="ed-gutter" aria-hidden>
        {info.map(l => (
          <div key={l.line} className={`ed-g ${l.error ? 'is-error' : l.word !== undefined ? 'is-instr' : ''}`}>
            <span className="ed-n">{l.line}</span>
            <span className="ed-mark">{l.error ? '✕' : l.word !== undefined ? ('valid' in l && l.valid ? '✓' : '?') : ''}</span>
          </div>
        ))}
      </div>
      <div className="ed-main">
        <div className="ed-under" aria-hidden>{info.map(l => <div key={l.line} className={`ed-row ${l.error ? 'is-error' : ''}`} />)}</div>
        <textarea ref={ta} value={src} onChange={e => setSrc(e.target.value)} rows={Math.max(info.length, 12)} spellCheck={false} wrap="off" aria-label="Machine code words" placeholder={'0x00500513\n0x00A00893\n0x00000073'} />
      </div>
      <div className="ed-code" aria-hidden>
        {info.map(l => (
          <div key={l.line} className={`ed-c ${l.error ? 'is-error' : ''} ${'valid' in l && l.valid === false ? 'is-bad' : ''}`}>
            {l.addr !== undefined && <span className="ed-addr">{hx(l.addr)}</span>}{l.text}
          </div>
        ))}
      </div>
    </div>
  )
}

export default function Translator({ theme, toggleTheme, onHome }: Props) {
  const saved = useMemo(load, [])
  const [direction, setDirection] = useState<Direction>(saved.direction ?? 'decode')
  const [asmSrc, setAsmSrc] = useState(saved.asmSrc ?? ENC_EXAMPLES[0].src)
  const [hexSrc, setHexSrc] = useState(saved.hexSrc ?? DEC_EXAMPLES[0].words())
  const [baseStr, setBaseStr] = useState(saved.base ?? '0x00001000')
  const [style, setStyle] = useState<RegStyle>(saved.style ?? 'x')
  const [usePseudo, setUsePseudo] = useState(saved.usePseudo ?? true)
  const [sel, setSel] = useState(0)
  const [copied, setCopied] = useState('')
  const [help, setHelp] = useHelp()
  const closeHelp = useCallback(() => setHelp(false), [setHelp])

  useEffect(() => {
    try { localStorage.setItem(STORE, JSON.stringify({ direction, asmSrc, hexSrc, base: baseStr, style, usePseudo } satisfies Saved)) } catch { /* ignore */ }
  }, [direction, asmSrc, hexSrc, baseStr, style, usePseudo])

  const baseNum = parseNumber(baseStr)
  const baseBad = baseNum === null || baseNum < 0 || baseNum > 0xffffffff || baseNum % 4 !== 0
  const base = baseBad ? 0 : baseNum >>> 0

  // ---- assembly -> machine code
  const program = useMemo(() => assembleProgram(asmSrc, { textBase: base, dataBase: (base + 0x01000000) >>> 0, stackPointer: 0x7ffffff0, globalPointer: 0 }), [asmSrc, base])
  const encErrors = program.lines.filter(l => l.kind === 'error')

  // ---- machine code -> assembly
  const parsed = useMemo(() => parseWords(hexSrc), [hexSrc])
  const words = useMemo(() => parsed.filter(l => l.word !== undefined).map(l => l.word!), [parsed])
  const decErrors = parsed.filter(l => l.error)
  const listing = useMemo(() => reconstruct(words, base, style, usePseudo), [words, base, style, usePseudo])

  const rows = direction === 'encode' ? program.text.length : words.length
  useEffect(() => { if (sel >= rows) setSel(0) }, [rows, sel])
  const selIdx = Math.min(sel, Math.max(0, rows - 1))

  const rowProps = (i: number, on: boolean) => ({
    tabIndex: on ? 0 : -1,
    'aria-current': on ? ('true' as const) : undefined,
    onClick: () => setSel(i),
    onKeyDown: (e: React.KeyboardEvent<HTMLTableRowElement>) => {
      const body = e.currentTarget.closest('tbody')
      const go = (j: number) => { e.preventDefault(); const n = Math.max(0, Math.min(rows - 1, j)); setSel(n); requestAnimationFrame(() => body?.querySelectorAll<HTMLElement>('tr[tabindex]')[n]?.focus()) }
      if (e.key === 'ArrowDown') go(i + 1)
      else if (e.key === 'ArrowUp') go(i - 1)
      else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); document.querySelector<HTMLElement>('.anat')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }
    },
  })
  const swap = () => {
    if (direction === 'encode') { setHexSrc(program.text.map(w => hex32(w.code)).join('\n')); setDirection('decode') }
    else { setAsmSrc(listingToSource(listing)); setDirection('encode') }
    setSel(0)
  }
  const copy = (what: string, text: string) => {
    navigator.clipboard?.writeText(text).then(() => { setCopied(what); setTimeout(() => setCopied(''), 1400) }).catch(() => {})
  }

  return (
    <div className="app tr-app">
      <ToolHeader title="Machine Code Translator" onHome={onHome} theme={theme} toggleTheme={toggleTheme} onHelp={() => setHelp(true)}>
        <div className="seg seg--big" role="tablist" aria-label="Direction">
          <button role="tab" aria-selected={direction === 'encode'} className={direction === 'encode' ? 'is-on' : ''} onClick={() => { setDirection('encode'); setSel(0) }}>Assembly <span aria-hidden>→</span><span className="sr-only">to</span> Machine code</button>
          <button role="tab" aria-selected={direction === 'decode'} className={direction === 'decode' ? 'is-on' : ''} onClick={() => { setDirection('decode'); setSel(0) }}>Machine code <span aria-hidden>→</span><span className="sr-only">to</span> Assembly</button>
        </div>
      </ToolHeader>
      <HelpDrawer open={help} onClose={closeHelp} title="Help — Machine Code Translator">
        <TranslatorHelp />
      </HelpDrawer>

      <main className="page">
        <div className="stage">
          <div className="stage-head">
            <div>
              <h1>{direction === 'encode' ? 'Encode assembly' : 'Decode machine code'}</h1>
              <p className="lede">{direction === 'encode' ? 'Type instructions on the left; click any result to see how its bits were chosen.' : 'Paste one word per line; click any result to see how it was read.'}</p>
            </div>
          </div>

          <div className="tr-grid">
            <section className="card">
              <div className="card-head">
                <h2>{direction === 'encode' ? 'Assembly' : 'Machine code'}</h2>
                {direction === 'encode'
                  ? <ExampleMenu key="enc" items={ENC_EXAMPLES} onPick={i => { setAsmSrc(ENC_EXAMPLES[i].src); setSel(0) }} />
                  : <ExampleMenu key="dec" items={DEC_EXAMPLES} onPick={i => { const e = DEC_EXAMPLES[i]; setHexSrc(e.words()); if (e.base) setBaseStr(e.base); setSel(0) }} />}
              </div>
              {direction === 'encode'
                ? <AsmEditor source={asmSrc} setSource={s => { setAsmSrc(s); setSel(0) }} program={program} onRun={() => {}} />
                : <WordEditor src={hexSrc} setSrc={s => { setHexSrc(s); setSel(0) }} base={base} style={style} />}
              <div className="tr-opts">
                <label className="lf">
                  <span className="lf-l">Address of the first instruction</span>
                  <input className={baseBad ? 'is-bad' : ''} value={baseStr} onChange={e => setBaseStr(e.target.value)} spellCheck={false} aria-invalid={baseBad} />
                  {baseBad && <span className="lf-err">A multiple of 4, e.g. 0x00400000.</span>}
                </label>
                <div className="lf">
                  <span className="lf-l">Register names</span>
                  <div className="seg" role="group" aria-label="Register names">
                    <button className={style === 'x' ? 'is-on' : ''} onClick={() => setStyle('x')}>x5</button>
                    <button className={style === 'abi' ? 'is-on' : ''} onClick={() => setStyle('abi')}>t0</button>
                  </div>
                </div>
                {direction === 'decode' && (
                  <label className="tr-check"><input type="checkbox" checked={usePseudo} onChange={e => setUsePseudo(e.target.checked)} /> Show pseudo-instructions (li, mv, j, ret…)</label>
                )}
              </div>
              <div className="diag">
                {(direction === 'encode' ? encErrors.map(l => ({ line: l.line, msg: l.error!.message, hint: l.error!.hint })) : decErrors.map(l => ({ line: l.line, msg: l.error!, hint: undefined as string | undefined })))
                  .map(e => (
                    <div key={e.line} className="diag-item diag-item--err">
                      <div className="diag-line">Line {e.line}</div>
                      <div><div className="diag-msg">{e.msg}</div>{e.hint && <div className="diag-hint">{e.hint}</div>}</div>
                    </div>
                  ))}
                {direction === 'encode' && program.dataEnd > program.layout.dataBase && <div className="diag-item diag-item--note"><div className="diag-line">Note</div><div className="diag-msg">.data is assembled but not shown — this page translates instructions.</div></div>}
              </div>
            </section>

            <section className="card tr-out">
              <div className="card-head">
                <h2>{direction === 'encode' ? 'Machine code' : 'Assembly'}</h2>
                <div className="ex-row">
                  <button className="btn btn--ghost btn--sm" onClick={swap} disabled={rows === 0} title="Send this result to the other direction">⇄ {direction === 'encode' ? 'Decode these words' : 'Re-assemble'}</button>
                  {direction === 'encode'
                    ? <button className="btn btn--ghost btn--sm" disabled={!program.text.length} onClick={() => copy('hex', program.text.map(w => hex32(w.code)).join('\n'))}>{copied === 'hex' ? 'Copied ✓' : 'Copy all hex'}</button>
                    : <button className="btn btn--ghost btn--sm" disabled={!words.length} onClick={() => copy('asm', listingToSource(listing))}>{copied === 'asm' ? 'Copied ✓' : 'Copy program'}</button>}
                </div>
              </div>
              {rows === 0 ? <p className="card-p">{direction === 'encode' ? 'Type an instruction on the left.' : 'Paste machine words on the left.'}</p> : (
                <div className="tr-scroll">
                  <table className="tr-table">
                    <caption className="sr-only">Click a row to explain it step by step</caption>
                    <thead><tr><th>Address</th><th>Machine code</th><th>Fields</th><th>{direction === 'encode' ? 'Instruction' : 'Assembly'}</th></tr></thead>
                    <tbody>
                      {direction === 'encode'
                        ? program.text.map((w, i) => (
                          <tr key={w.addr} className={i === selIdx ? 'is-current' : ''} {...rowProps(i, i === selIdx)}>
                            <td className="tr-addr">{hx(w.addr)}</td>
                            <td className="tr-hex">{hex32(w.code)}</td>
                            <td className="tr-bits"><BitGrid fields={fieldsFor(w.code, decode(w.code))} size="sm" /></td>
                            <td className="tr-asm">{formatReal(decode(w.code), style, w.addr)}{w.pseudo && <span className="tr-from">{w.part === 0 ? `from ${w.pseudo}` : '↳'}</span>}</td>
                          </tr>
                        ))
                        : (() => {
                          let i = -1
                          return listing.map((l, k) => {
                            if (l.label) return <tr key={'l' + k} className="tr-label"><td colSpan={4}>{l.text}</td></tr>
                            i++
                            const idx = i
                            const d = decode(l.word!)
                            return (
                              <tr key={l.addr} className={`${idx === selIdx ? 'is-current' : ''} ${l.valid ? '' : 'is-bad'}`} {...rowProps(idx, idx === selIdx)}>
                                <td className="tr-addr">{hx(l.addr!)}</td>
                                <td className="tr-hex">{hex32(l.word!)}</td>
                                <td className="tr-bits"><BitGrid fields={fieldsFor(l.word!, d)} size="sm" /></td>
                                <td className="tr-asm">
                                  {l.valid ? l.text : <span className="tr-invalid" title={invalidReason(l.word!)}>not an instruction</span>}
                                  {l.comment && <span className="tr-from">{l.comment}</span>}
                                </td>
                              </tr>
                            )
                          })
                        })()}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>

          {rows > 0 && (direction === 'encode' ? (() => {
            const w = program.text[selIdx]
            return <Anatomy key={'e' + w.addr} word={w.code} addr={w.addr} direction="encode" style={style} source={{ line: w.line, text: w.source, pseudo: w.pseudo, part: w.part, parts: w.parts }} />
          })() : <Anatomy key={'d' + selIdx} word={words[selIdx]} addr={(base + 4 * selIdx) >>> 0} direction="decode" style={style} />)}
        </div>
      </main>
    </div>
  )
}

function TranslatorHelp() {
  return (
    <>
      <HelpSection title="What you can paste">
        <p className="card-p">One word per line, as hex — <code>0x00500513</code> or <code>00500513</code> — or as 32 binary digits (spaces and <code>_</code> are allowed). Text after <code>#</code> is ignored, and a line like <code>0x00400000: 0x00500513</code> uses the part after the colon.</p>
        <p className="card-p">In the other direction you can type any RV32IM instruction, labels and pseudo-instructions. <code>.data</code> is accepted but not shown.</p>
      </HelpSection>
      <HelpSection title="Reading the result">
        <ul className="fine">
          <li><b>Labels:</b> a branch or jump target inside the block is named <code>L1</code>, <code>L2</code>… in address order. Targets outside it stay as byte offsets.</li>
          <li><b>Pseudo-instructions:</b> with the box ticked, words like <code>addi x0, x0, 0</code> are shown as <code>nop</code>, with the real instruction beside them.</li>
          <li><b>Address of the first instruction:</b> sets where the block sits in memory, so branch targets come out as real addresses.</li>
          <li><b>Not an instruction:</b> click the row to see why — a compressed (16-bit) instruction, floating point, a CSR instruction, a 64-bit-only instruction, or a funct3/funct7 combination no instruction uses.</li>
          <li><b>⇄</b> sends the result to the other direction, so you can check the round trip.</li>
        </ul>
      </HelpSection>
      <HelpSection title="Keyboard">
        <Keys rows={[
          [['?'], 'Open or close this help'],
          [['Esc'], 'Close this help'],
          [['↑', '↓'], 'Move through the result rows (after clicking or tabbing into the table)'],
          [['Enter'], 'Jump to the step-by-step explanation of the row'],
        ]} />
      </HelpSection>
    </>
  )
}
