import { useEffect, useMemo, useRef, useState } from 'react'
import type { Program } from '../../lib/asm/assembler.ts'
import type { Effect, Simulator } from '../../lib/asm/sim.ts'
import { ABI_NAMES, hex32, parseNumber, u32 } from '../../lib/riscv.ts'

export type NumFmt = 'hex' | 'dec' | 'udec'

export const fmtNum = (v: number, f: NumFmt) => (f === 'hex' ? hex32(v) : f === 'dec' ? String(v | 0) : String(u32(v)))
const hx = (v: number) => '0x' + u32(v).toString(16).toUpperCase().padStart(8, '0')
const b2 = (v: number) => v.toString(16).toUpperCase().padStart(2, '0')

export function labelMap(p: Program): Map<number, string[]> {
  const m = new Map<number, string[]>()
  for (const l of Object.values(p.labels)) m.set(l.addr, [...(m.get(l.addr) ?? []), l.name])
  return m
}

function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map(([k, t]) => <button key={k} className={value === k ? 'is-on' : ''} aria-pressed={value === k} onClick={() => onChange(k)}>{t}</button>)}
    </div>
  )
}

// ---------------------------------------------------------------- text segment

export function TextSegment({ sim, onToggle }: { sim: Simulator; onToggle: (addr: number) => void }) {
  const p = sim.program
  const cur = useRef<HTMLTableRowElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const labels = useMemo(() => labelMap(p), [p])
  useEffect(() => {
    const row = cur.current
    const b = box.current
    if (!row || !b) return
    const top = row.offsetTop - b.offsetTop
    if (top < b.scrollTop + 30 || top > b.scrollTop + b.clientHeight - 60) b.scrollTo({ top: Math.max(0, top - b.clientHeight / 3), behavior: 'smooth' })
  }, [sim.pc, sim.steps])
  return (
    <section className="card ts-card">
      <div className="card-head">
        <h2>Text segment</h2>
        <span className="card-sub">click ● to set a breakpoint</span>
      </div>
      <div className="ts-scroll" ref={box}>
        <table className="ts">
          <thead><tr><th aria-label="Breakpoint" /><th>Address</th><th>Code</th><th>Basic</th><th>Source</th></tr></thead>
          <tbody>
            {p.text.map(w => {
              const isCur = w.addr === sim.pc && !sim.done
              const bp = sim.breakpoints.has(w.addr)
              const lbl = labels.get(w.addr)
              return (
                <tr key={w.addr} ref={isCur ? cur : undefined} className={`${isCur ? 'is-current' : ''} ${bp ? 'is-bp' : ''}`}>
                  <td><button className={`bp ${bp ? 'is-on' : ''}`} onClick={() => onToggle(w.addr)} aria-label={`${bp ? 'Remove' : 'Set'} breakpoint at ${hx(w.addr)}`}>●</button></td>
                  <td className="ts-addr">{hx(w.addr)}</td>
                  <td className="ts-code">{hex32(w.code)}</td>
                  <td className="ts-basic">{w.basic}</td>
                  <td className="ts-src">
                    {w.part === 0 ? (
                      <>
                        <span className="ts-ln">{w.line}</span>
                        {lbl && <span className="ts-lbl">{lbl.join(', ')}:</span>}
                        <span>{w.source}</span>
                      </>
                    ) : <span className="ts-cont">↳ part {w.part + 1} of {w.pseudo}</span>}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}

// ---------------------------------------------------------------- last step

export function LastStep({ eff, sim, fmt }: { eff: Effect | null; sim: Simulator; fmt: NumFmt }) {
  const labels = useMemo(() => labelMap(sim.program), [sim.program])
  if (!eff) {
    const w = sim.byAddr.get(sim.pc)
    return (
      <div className="last last--idle">
        {sim.done ? <span>Program stopped.</span>
          : w ? <span>Next: <code>{w.basic}</code> <span className="dim">from line {w.line}: {w.source}</span></span>
            : <span>Press Step to run one instruction.</span>}
      </div>
    )
  }
  const r = (n: number) => `x${n} (${ABI_NAMES[n]})`
  const w = eff.word
  return (
    <div className="last">
      <div className="last-main">
        <span className="last-k">Executed</span>
        <code>{eff.basic}</code>
        {w && <span className="dim">line {w.line}: {w.source}{w.parts > 1 ? ` — part ${w.part + 1} of ${w.parts}` : ''}</span>}
      </div>
      <div className="last-fx">
        {eff.regWrite && <span className="fx fx--reg">{r(eff.regWrite.reg)}: {fmtNum(eff.regWrite.old, fmt)} → <b>{fmtNum(eff.regWrite.value, fmt)}</b></span>}
        {eff.memRead && <span className="fx fx--read">read {eff.memRead.size} byte{eff.memRead.size > 1 ? 's' : ''} at {hx(eff.memRead.addr)} → {fmtNum(eff.memRead.value, fmt)}</span>}
        {eff.memWrite && eff.memWrite.size <= 4 && (
          <span className="fx fx--write">
            wrote {eff.memWrite.size} byte{eff.memWrite.size > 1 ? 's' : ''} at {hx(eff.memWrite.addr)}:{' '}
            {Array.from({ length: eff.memWrite.size }, (_, i) => b2((eff.memWrite!.value >>> (8 * i)) & 0xff)).join(' ')}
            {eff.memWrite.size > 1 && <span className="dim"> (lowest byte first — little endian)</span>}
          </span>
        )}
        {eff.memWrite && eff.memWrite.size > 4 && <span className="fx fx--write">wrote {eff.memWrite.size} bytes starting at {hx(eff.memWrite.addr)}</span>}
        {eff.jumped && <span className="fx fx--jump">jumped to {hx(eff.jumped.to)}{labels.get(eff.jumped.to) ? ` (${labels.get(eff.jumped.to)!.join(', ')})` : ''}</span>}
        {eff.output !== undefined && <span className="fx fx--out">printed “{eff.output.replace(/\n/g, '\\n')}”</span>}
        {!eff.regWrite && !eff.memWrite && !eff.jumped && eff.output === undefined && !eff.memRead && <span className="fx">no register or memory changed</span>}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- registers

export function Registers({ sim, fmt, setFmt, onGoto }: { sim: Simulator; fmt: NumFmt; setFmt: (f: NumFmt) => void; onGoto: (addr: number) => void }) {
  const changed = sim.last?.regWrite?.reg
  return (
    <section className="card regs-card">
      <div className="card-head">
        <h2>Registers</h2>
        <Seg label="Number format" value={fmt} onChange={setFmt} options={[['hex', 'Hex'], ['dec', 'Signed'], ['udec', 'Unsigned']]} />
      </div>
      <div className="rg-pc"><span className="rg-n">pc</span><span className="rg-a">program counter</span><span className="rg-v">{hx(sim.pc)}</span></div>
      <div className="rg-list">
        {sim.regs.map((v, i) => (
          <div key={i} className={`rg ${changed === i ? 'is-changed' : ''} ${v !== 0 ? 'is-set' : ''}`}>
            <span className="rg-n">x{i}</span>
            <span className="rg-a">{ABI_NAMES[i]}</span>
            <button className="rg-v" title={`Show memory at ${hx(v)}`} onClick={() => onGoto(v)}>{fmtNum(v, fmt)}</button>
          </div>
        ))}
      </div>
      <p className="card-p fine-p">Click a value to open memory at that address.</p>
    </section>
  )
}

// ---------------------------------------------------------------- memory

type MemMode = 'words' | 'bytes'

export function MemoryPanel({ sim, base, setBase, fmt }: { sim: Simulator; base: number; setBase: (a: number) => void; fmt: NumFmt }) {
  const p = sim.program
  const [mode, setMode] = useState<MemMode>('words')
  const [goto, setGoto] = useState('')
  const labels = useMemo(() => labelMap(p), [p])
  const ROWS = 16
  const start = u32(base & ~15)
  const w = sim.last?.memWrite
  const rd = sim.last?.memRead
  const inRange = (a: number, r?: { addr: number; size: number }) => !!r && a >= r.addr && a < r.addr + r.size
  const ptr = (a: number) => {
    const t: string[] = []
    if (a === sim.regs[2]) t.push('sp')
    if (a === sim.regs[3]) t.push('gp')
    if (a === sim.pc) t.push('pc')
    return t
  }
  const regions: [string, number][] = [['.data', p.layout.dataBase], ['.text', p.layout.textBase], ['sp', u32((sim.regs[2] & ~15) - 64)], ['gp', p.layout.globalPointer]]
  const go = () => {
    const v = parseNumber(goto)
    if (v !== null && v >= 0) setBase(u32(v))
  }
  // A live little-endian example: the last written word, or the first non-zero word on screen.
  let ex: number | null = null
  if (w && w.size === 4) ex = w.addr
  else for (let a = start; a < start + ROWS * 16; a += 4) if (sim.mem.read(a, 4) > 0xff) { ex = a; break }

  return (
    <section className="card mem-card">
      <div className="card-head">
        <h2>Memory</h2>
        <Seg label="View" value={mode} onChange={setMode} options={[['words', 'Words'], ['bytes', 'Bytes']]} />
      </div>
      <div className="mem-bar">
        {regions.map(([n, a]) => <button key={n} className="chipbtn" onClick={() => setBase(a)}>{n}</button>)}
        <form className="mem-go" onSubmit={e => { e.preventDefault(); go() }}>
          <input value={goto} onChange={e => setGoto(e.target.value)} placeholder="0x10010000" aria-label="Go to address" spellCheck={false} />
          <button className="btn btn--ghost btn--sm" type="submit">Go</button>
        </form>
        <span className="mem-nav">
          <button className="icon-btn icon-btn--nav" onClick={() => setBase(u32(start - ROWS * 16))} aria-label="Previous 256 bytes">↑</button>
          <button className="icon-btn icon-btn--nav" onClick={() => setBase(u32(start + ROWS * 16))} aria-label="Next 256 bytes">↓</button>
        </span>
      </div>
      <div className="mem-scroll">
        <table className={`mem mem--${mode}`}>
          <thead>
            <tr>
              <th>Address</th>
              {mode === 'words' ? ['+0', '+4', '+8', '+C'].map(h => <th key={h}>{h}</th>) : Array.from({ length: 16 }, (_, i) => <th key={i}>{i.toString(16).toUpperCase()}</th>)}
              {mode === 'bytes' && <th>ASCII</th>}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: ROWS }, (_, r) => {
              const row = u32(start + r * 16)
              const rowPtr = [0, 4, 8, 12].flatMap(o => ptr(u32(row + o)))
              return (
                <tr key={row}>
                  <td className="mem-addr">{hx(row)}{rowPtr.length > 0 && <span className="mem-ptr">{rowPtr.join(' ')}</span>}</td>
                  {mode === 'words'
                    ? [0, 4, 8, 12].map(o => {
                      const a = u32(row + o)
                      const v = sim.mem.read(a, 4)
                      const bytes = [0, 1, 2, 3].map(i => b2(sim.mem.readByte(a + i)))
                      const isW = [0, 1, 2, 3].some(i => inRange(a + i, w))
                      const isR = [0, 1, 2, 3].some(i => inRange(a + i, rd))
                      const lbl = labels.get(a)
                      const pt = ptr(a)
                      return (
                        <td key={o} className={`mem-w ${isW ? 'is-write' : ''} ${isR ? 'is-read' : ''} ${v === 0 ? 'is-zero' : ''} ${pt.length ? 'is-ptr' : ''}`}
                          title={`${hx(a)}: ${hex32(v)} = ${v | 0}\nbytes at +0 +1 +2 +3: ${bytes.join(' ')}${lbl ? `\nlabel: ${lbl.join(', ')}` : ''}`}>
                          {fmt === 'hex' ? hex32(v) : fmtNum(v, fmt)}
                          {lbl && <span className="mem-lbl">{lbl[0]}</span>}
                        </td>
                      )
                    })
                    : Array.from({ length: 16 }, (_, i) => {
                      const a = u32(row + i)
                      const v = sim.mem.readByte(a)
                      return <td key={i} className={`mem-b ${inRange(a, w) ? 'is-write' : ''} ${inRange(a, rd) ? 'is-read' : ''} ${v === 0 ? 'is-zero' : ''} ${labels.has(a) ? 'has-lbl' : ''}`} title={`${hx(a)} = ${v}${labels.get(a) ? ` (${labels.get(a)!.join(', ')})` : ''}`}>{b2(v)}</td>
                    })}
                  {mode === 'bytes' && (
                    <td className="mem-ascii">
                      {Array.from({ length: 16 }, (_, i) => {
                        const v = sim.mem.readByte(row + i)
                        return v >= 32 && v < 127 ? String.fromCharCode(v) : '·'
                      }).join('')}
                    </td>
                  )}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <div className="le-note">
        <b>Little endian:</b> a word's lowest address holds its least significant byte.
        {ex !== null && (() => {
          const v = sim.mem.read(ex, 4)
          return <> Here, the word {hex32(v)} at {hx(ex)} is stored as <code>{[0, 1, 2, 3].map(i => b2(sim.mem.readByte(ex! + i))).join(' ')}</code> at {hx(ex)}…{hx(ex + 3).slice(-1)}.</>
        })()}
        {mode === 'words' && <> Switch to <b>Bytes</b> to see the order.</>}
      </div>
    </section>
  )
}

// ---------------------------------------------------------------- stack

type StackMode = 'vertical' | 'layout'

export function StackPanel({ sim, fmt }: { sim: Simulator; fmt: NumFmt }) {
  const [mode, setMode] = useState<StackMode>('vertical')
  const p = sim.program
  const top = u32(p.layout.stackPointer)
  const sp = sim.regs[2]
  const fp = sim.regs[8]
  const labels = useMemo(() => labelMap(p), [p])
  const low = Math.min(sp, sim.stackLow)
  // words from just below the initial sp down to a few free words under the lowest sp
  let hi = u32(top - 4)
  let lo = u32((low & ~3) - 16)
  if (sp > top || low > top) { hi = u32((sp & ~3) + 16); lo = u32((sp & ~3) - 16) }
  const MAX = 48
  if ((hi - lo) / 4 + 1 > MAX) { hi = u32(Math.min(hi, (sp & ~3) + 4 * (MAX - 8))); lo = u32(hi - 4 * (MAX - 1)) }
  const addrs: number[] = []
  for (let a = hi; a >= lo && addrs.length < MAX; a = u32(a - 4)) addrs.push(a)
  const w = sim.last?.memWrite
  const written = (a: number) => !!w && a < w.addr + w.size && w.addr < a + 4
  const textNote = (v: number) => {
    const word = sim.byAddr.get(v)
    if (word) return `return address? → line ${word.line}`
    const l = labels.get(v)
    return l ? `address of ${l[0]}` : ''
  }
  const tags = (a: number) => {
    const t: string[] = []
    if (a === sp) t.push('sp')
    if (a === fp && fp !== 0 && fp !== sp) t.push('fp (s0)')
    return t
  }
  const used = top - sp
  const rows = mode === 'vertical' ? addrs : [...addrs].reverse()

  return (
    <section className="card stack-card">
      <div className="card-head">
        <h2>Stack</h2>
        <Seg label="Stack view" value={mode} onChange={setMode} options={[['vertical', 'Vertical stack'], ['layout', 'Memory layout']]} />
      </div>
      <div className="stk-sum">
        <span>sp = <code>{hx(sp)}</code></span>
        <span>initial sp = <code>{hx(top)}</code></span>
        <span>in use: <b>{used >= 0 ? `${used} bytes (${used / 4} words)` : '—'}</b></span>
      </div>

      {mode === 'vertical' ? (
        <div className="stk">
          <div className="stk-edge">higher addresses ↑ <span className="dim">· initial sp {hx(top)} (top of the stack)</span></div>
          {rows.map(a => {
            const v = sim.mem.read(a, 4)
            const inUse = a >= sp && a < top
            const t = tags(a)
            return (
              <div key={a} className={`stk-row ${inUse ? 'is-used' : 'is-free'} ${written(a) ? 'is-write' : ''} ${t.includes('sp') ? 'is-sp' : ''}`}>
                <span className="stk-addr">{hx(a)}</span>
                <span className="stk-val">{fmtNum(v, fmt)}</span>
                <span className="stk-note">{inUse && v !== 0 ? textNote(v) : ''}</span>
                <span className="stk-tags">{t.map(x => <span key={x} className="stk-tag">← {x}</span>)}</span>
              </div>
            )
          })}
          <div className="stk-edge stk-edge--low">lower addresses ↓ <span className="dim">· the stack grows this way (addi sp, sp, −n)</span></div>
        </div>
      ) : (
        <div className="stk stk--layout">
          <div className="stk-hdr"><span>Address</span><span>+0</span><span>+1</span><span>+2</span><span>+3</span><span>word</span><span /></div>
          {rows.map(a => {
            const v = sim.mem.read(a, 4)
            const inUse = a >= sp && a < top
            const t = tags(a)
            return (
              <div key={a} className={`stk-lrow ${inUse ? 'is-used' : 'is-free'} ${written(a) ? 'is-write' : ''} ${t.includes('sp') ? 'is-sp' : ''}`}>
                <span className="stk-addr">{hx(a)}</span>
                {[0, 1, 2, 3].map(i => <span key={i} className="stk-byte">{b2(sim.mem.readByte(a + i))}</span>)}
                <span className="stk-val">{fmtNum(v, fmt)}</span>
                <span className="stk-tags">{t.map(x => <span key={x} className="stk-tag">← {x}</span>)}</span>
              </div>
            )
          })}
          <p className="card-p fine-p">Addresses go <b>down the page</b> like ordinary memory. Each word's bytes are shown in address order, so you can see the little-endian layout: the least significant byte comes first.</p>
        </div>
      )}
    </section>
  )
}
