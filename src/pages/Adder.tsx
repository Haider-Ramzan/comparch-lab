import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Theme } from '../lib/theme.ts'
import type { AdderConfig, Bit, ShortAt } from '../lib/cla.ts'
import { MAX_N, delayOf, describePath, evaluate, gateCount, maskN, parseOperand, rippleDelay, textbook } from '../lib/cla.ts'
import { ExampleMenu, Fold, HelpDrawer, HelpSection, Keys, ToolHeader, drawerOpen, isTyping, useHelp } from '../components/ui.tsx'
import { Overview } from '../components/adder/Overview.tsx'
import { BlockView, MAX_DETAIL } from '../components/adder/BlockView.tsx'
import { DelayChart } from '../components/adder/DelayChart.tsx'

interface Props { theme: Theme; toggleTheme: () => void; onHome: () => void }

const STORE = 'comparch-adder-v1'
interface Saved { n: number; k: number; shortAt: ShortAt; tGate: number; tFA: number; a: string; b: string; cin: Bit; crit: boolean; times: boolean }
function load(): Partial<Saved> {
  try { return JSON.parse(localStorage.getItem(STORE) ?? '{}') as Partial<Saved> } catch { return {} }
}

const clampInt = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(Number.isFinite(v) ? v : lo)))
const hexOf = (v: bigint, n: number) => '0x' + v.toString(16).toUpperCase().padStart(Math.ceil(n / 4), '0')
const randBig = (n: number) => { let v = 0n; for (let i = 0; i < n; i++) if (Math.random() < 0.5) v |= 1n << BigInt(i); return v }
const pattern = (n: number, startOne: boolean) => { let v = 0n; for (let i = 0; i < n; i++) if ((i % 2 === 0) === startOne) v |= 1n << BigInt(i); return v }

export default function Adder({ theme, toggleTheme, onHome }: Props) {
  const saved = useMemo(load, [])
  const [n, setNRaw] = useState(clampInt(saved.n ?? 32, 1, MAX_N))
  const [k, setKRaw] = useState(clampInt(saved.k ?? 4, 1, saved.n ?? 32))
  const [shortAt, setShortAt] = useState<ShortAt>(saved.shortAt ?? 'msb')
  const [tGate, setTGate] = useState(saved.tGate ?? 100)
  const [tFA, setTFA] = useState(saved.tFA ?? 300)
  const [aStr, setA] = useState(saved.a ?? '0x12345678')
  const [bStr, setB] = useState(saved.b ?? '0x9ABCDEF0')
  const [cin, setCin] = useState<Bit>(saved.cin ?? 0)
  const [crit, setCrit] = useState(saved.crit ?? true)
  const [times, setTimes] = useState(saved.times ?? false)
  const [view, setView] = useState<'whole' | 'block'>('whole')
  const [blockSel, setBlockSel] = useState(0)
  const [time, setTime] = useState<number | null>(null) // null = the end (everything settled)
  const [playing, setPlaying] = useState(false)
  const [help, setHelp] = useHelp()
  const closeHelp = useCallback(() => setHelp(false), [setHelp])

  useEffect(() => {
    try { localStorage.setItem(STORE, JSON.stringify({ n, k, shortAt, tGate, tFA, a: aStr, b: bStr, cin, crit, times } satisfies Saved)) } catch { /* ignore */ }
  }, [n, k, shortAt, tGate, tFA, aStr, bStr, cin, crit, times])

  const setN = (v: number) => {
    const nn = clampInt(v, 1, MAX_N)
    setNRaw(nn)
    setKRaw(kk => Math.min(kk, nn))
    // keep the operands valid: anything that no longer fits is cut down to the new width
    for (const [s, set] of [[aStr, setA], [bStr, setB]] as const) if (parseOperand(s, nn) === null) {
      const old = parseOperand(s, MAX_N)
      set(hexOf((old ?? 0n) & maskN(nn), nn))
    }
  }
  const setK = (v: number) => setKRaw(clampInt(v, 1, n))

  const tG = Math.max(1, tGate || 1), tF = Math.max(1, tFA || 1)
  const cfg: AdderConfig = useMemo(() => ({ n, k: Math.min(k, n), shortAt, tGate: tG, tFA: tF }), [n, k, shortAt, tG, tF])
  const a = parseOperand(aStr, n)
  const b = parseOperand(bStr, n)
  const r = useMemo(() => evaluate(cfg, a ?? 0n, b ?? 0n, cin), [cfg, a, b, cin])
  const est = useMemo(() => textbook(cfg), [cfg])
  const gates = useMemo(() => gateCount(cfg), [cfg])
  const ripple = rippleDelay(cfg)
  const path = useMemo(() => describePath(r), [r])
  const curve = useMemo(() => Array.from({ length: n }, (_, i) => {
    const c = { ...cfg, k: i + 1 }
    return { k: i + 1, delay: delayOf(c) }
  }), [cfg, n])

  const blocks = r.blocks
  const endTerm = est.perBlock[est.endBlock]
  const sel = Math.min(blockSel, blocks.length - 1)
  const now = time === null ? r.delay : Math.min(time, r.delay)

  // reset the timeline when the circuit changes
  useEffect(() => { setTime(null); setPlaying(false) }, [cfg])

  // play: sweep the time from 0 to the end
  const raf = useRef(0)
  useEffect(() => {
    if (!playing) return
    const dur = Math.max(2500, Math.min(12000, (r.delay / tG) * 160))
    const start = performance.now() - ((time ?? 0) >= r.delay ? 0 : (time ?? 0)) / r.delay * dur
    const tick = (t: number) => {
      const f = (t - start) / dur
      if (f >= 1) { setTime(null); setPlaying(false); return }
      setTime(Math.round(f * r.delay))
      raf.current = requestAnimationFrame(tick)
    }
    raf.current = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, r.delay, tG])

  const togglePlay = () => {
    if (playing) { setPlaying(false); return }
    if (time === null || time >= r.delay) setTime(0)
    setPlaying(true)
  }
  const stepTime = (d: number) => { setPlaying(false); setTime(t => { const v = Math.max(0, Math.min(r.delay, (t ?? r.delay) + d)); return v >= r.delay ? null : v }) }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target) || drawerOpen()) return
      const tag = (e.target as HTMLElement | null)?.tagName
      if (e.key === ' ' && !/BUTTON|SUMMARY|A/.test(tag ?? '') && !(e.target as HTMLElement)?.getAttribute?.('role')) { e.preventDefault(); togglePlay() }
      if (e.key === 'ArrowRight') { e.preventDefault(); stepTime(tG) }
      if (e.key === 'ArrowLeft') { e.preventDefault(); stepTime(-tG) }
      if (e.key === 'Home') { setPlaying(false); setTime(0) }
      if (e.key === 'End') { setPlaying(false); setTime(null) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const openBlock = (j: number) => { setBlockSel(j); setView('block') }

  const examples = [
    { title: 'Textbook: 32 bits, 4-bit blocks', blurb: 'Figure 5.6 and Example 5.1', run: () => { setN(32); setKRaw(4); setTGate(100); setTFA(300); setA('0x12345678'); setB('0x9ABCDEF0'); setCin(0) } },
    { title: 'Uneven: 31 bits, 4-bit blocks', blurb: 'The last block has 3 bits', run: () => { setN(31); setKRaw(4); setShortAt('msb'); setA(hexOf(randBig(31), 31)); setB(hexOf(randBig(31), 31)); setCin(0) } },
    { title: 'A carry that runs the whole length', blurb: 'All ones + 0 with a carry in: every block propagates', run: () => { setA(hexOf(maskN(n), n)); setB('0'); setCin(1) } },
    { title: 'Every column generates', blurb: 'All ones + all ones', run: () => { setA(hexOf(maskN(n), n)); setB(hexOf(maskN(n), n)); setCin(0) } },
    { title: 'No carries at all', blurb: '0101… + 1010…: every column propagates, none generates', run: () => { setA(hexOf(pattern(n, true), n)); setB(hexOf(pattern(n, false), n)); setCin(0) } },
    { title: 'Random numbers', run: () => { setA(hexOf(randBig(n), n)); setB(hexOf(randBig(n), n)); setCin(Math.random() < 0.5 ? 0 : 1) } },
  ]

  const full = Math.floor(n / Math.min(k, n)), rem = n % Math.min(k, n)
  const partText = rem === 0
    ? `${full} block${full === 1 ? '' : 's'} of ${Math.min(k, n)} bit${k === 1 ? '' : 's'}`
    : `${full + 1} blocks: ${full} × ${k} bits + 1 × ${rem} bit${rem === 1 ? '' : 's'}`
  const expected = ((a ?? 0n) + (b ?? 0n) + BigInt(cin))
  const okSum = (r.sum | (BigInt(r.cout) << BigInt(n))) === expected
  const speedup = ripple / r.delay
  const sl = (x: number) => x.toLocaleString()

  return (
    <div className="app adder-app">
      <ToolHeader title="Carry-Lookahead Adder" onHome={onHome} theme={theme} toggleTheme={toggleTheme} onHelp={() => setHelp(true)}>
        <div className="seg seg--big" role="tablist" aria-label="View">
          <button role="tab" aria-selected={view === 'whole'} className={view === 'whole' ? 'is-on' : ''} onClick={() => setView('whole')}>Whole adder</button>
          <button role="tab" aria-selected={view === 'block'} className={view === 'block' ? 'is-on' : ''} onClick={() => setView('block')}>Inside a block</button>
        </div>
      </ToolHeader>
      <HelpDrawer open={help} onClose={closeHelp} title="Help — Carry-Lookahead Adder">
        <AdderHelp />
      </HelpDrawer>

      <main className="page">
        <div className="stage adder">
          <div className="stage-head">
            <div>
              <h1>Build a carry-lookahead adder</h1>
              <p className="lede">Choose the width and the block size, then watch the carries race through the blocks.</p>
            </div>
          </div>

          {/* ---------- design + numbers */}
          <section className="card ad-design">
            <div className="ad-grid">
              <label className="ad-field">
                <span className="lf-l">Width N</span>
                <span className="ad-num">
                  <input type="number" min={1} max={MAX_N} value={n} onChange={e => setN(Number(e.target.value))} aria-label="Width N in bits" />
                  <input type="range" min={1} max={MAX_N} value={n} onChange={e => setN(Number(e.target.value))} aria-label="Width N slider" />
                </span>
              </label>
              <label className="ad-field">
                <span className="lf-l">Block size k</span>
                <span className="ad-num">
                  <input type="number" min={1} max={n} value={Math.min(k, n)} onChange={e => setK(Number(e.target.value))} aria-label="Block size k in bits" />
                  <input type="range" min={1} max={n} value={Math.min(k, n)} onChange={e => setK(Number(e.target.value))} aria-label="Block size k slider" />
                </span>
              </label>
              <div className="ad-field">
                <span className="lf-l">Shorter block goes at</span>
                <div className="seg" role="group" aria-label="Where the shorter block goes">
                  <button disabled={rem === 0} className={shortAt === 'msb' ? 'is-on' : ''} aria-pressed={shortAt === 'msb'} onClick={() => setShortAt('msb')}>MSB end</button>
                  <button disabled={rem === 0} className={shortAt === 'lsb' ? 'is-on' : ''} aria-pressed={shortAt === 'lsb'} onClick={() => setShortAt('lsb')}>LSB end</button>
                </div>
              </div>
              <div className="ad-part" aria-live="polite">
                <b>{partText}</b>
                {rem !== 0 && <span className="dim"> · the {rem}-bit block is block {shortAt === 'msb' ? full : 0} (bits {shortAt === 'msb' ? `${n - 1}:${n - rem}` : `${rem - 1}:0`})</span>}
                {rem === 0 && blocks.length === 1 && <span className="dim"> · one block is just a ripple-carry adder</span>}
              </div>
            </div>

            <div className="ad-nums">
              <label className="ad-op">
                <span className="lf-l">A</span>
                <input className={a === null ? 'is-bad' : ''} value={aStr} onChange={e => setA(e.target.value)} spellCheck={false} aria-invalid={a === null} aria-label="Operand A" />
              </label>
              <span className="ad-plus" aria-hidden>+</span>
              <label className="ad-op">
                <span className="lf-l">B</span>
                <input className={b === null ? 'is-bad' : ''} value={bStr} onChange={e => setB(e.target.value)} spellCheck={false} aria-invalid={b === null} aria-label="Operand B" />
              </label>
              <span className="ad-plus" aria-hidden>+</span>
              <div className="ad-field">
                <span className="lf-l">Cin</span>
                <div className="seg" role="group" aria-label="Carry in">
                  <button className={cin === 0 ? 'is-on' : ''} aria-pressed={cin === 0} onClick={() => setCin(0)}>0</button>
                  <button className={cin === 1 ? 'is-on' : ''} aria-pressed={cin === 1} onClick={() => setCin(1)}>1</button>
                </div>
              </div>
              <ExampleMenu items={examples} onPick={i => examples[i].run()} label="Try an example" />
            </div>
            {(a === null || b === null) && <div className="lf-err ad-err">Enter a number that fits in {n} bits: decimal (negative numbers use two's complement), 0x hex or 0b binary. The diagram uses 0 until then.</div>}
            <div className="ad-result">
              <code>{hexOf(a ?? 0n, n)} + {hexOf(b ?? 0n, n)} + {cin}</code>
              <span aria-hidden>=</span>
              <code className="ad-sum">{hexOf(r.sum, n)}</code>
              <span>C<sub>out</sub> = <b>{r.cout}</b></span>
              <span className={okSum ? 'ad-ok' : 'ad-bad'}>{okSum ? '✓ matches A + B + Cin' : '✕ does not match'}</span>
              <span className="dim ad-dec">{(a ?? 0n).toString()} + {(b ?? 0n).toString()} + {cin} = {expected.toString()}</span>
            </div>
          </section>

          <Fold title="Gate delays" summary={<span className="fold-code">2-input gate {sl(tG)} ps · full adder {sl(tF)} ps{tG === 100 && tF === 300 ? ' (as in Example 5.1)' : ''}</span>}>
            <div className="ad-delays">
              <label className="lf"><span className="lf-l">AND / OR gate, t<sub>gate</sub> (ps)</span><input type="number" min={1} value={tGate} onChange={e => setTGate(Math.max(1, Number(e.target.value)))} /></label>
              <label className="lf"><span className="lf-l">Full adder, t<sub>FA</sub> (ps)</span><input type="number" min={1} value={tFA} onChange={e => setTFA(Math.max(1, Number(e.target.value)))} /></label>
              <button className="btn btn--ghost btn--sm" onClick={() => { setTGate(100); setTFA(300) }} disabled={tGate === 100 && tFA === 300}>Use the textbook values</button>
            </div>
          </Fold>

          {/* ---------- circuit */}
          <section className="card ad-circuit">
            <div className="card-head">
              <h2>{view === 'whole' ? `Whole adder · ${n} bits` : `Block ${sel} · bits ${blocks[sel].hi}:${blocks[sel].lo}`}</h2>
              <div className="ex-row">
                {view === 'block' && (
                  <span className="ad-bpick">
                    <button className="icon-btn icon-btn--nav" onClick={() => setBlockSel(Math.min(blocks.length - 1, sel + 1))} disabled={sel >= blocks.length - 1} aria-label="More significant block">←</button>
                    <select value={sel} onChange={e => setBlockSel(Number(e.target.value))} aria-label="Block">
                      {blocks.map(bb => <option key={bb.index} value={bb.index}>Block {bb.index} · bits {bb.hi}:{bb.lo}</option>)}
                    </select>
                    <button className="icon-btn icon-btn--nav" onClick={() => setBlockSel(Math.max(0, sel - 1))} disabled={sel <= 0} aria-label="Less significant block">→</button>
                  </span>
                )}
                <button className={`btn btn--ghost btn--sm ${crit ? 'is-on' : ''}`} aria-pressed={crit} onClick={() => setCrit(c => !c)}>Critical path</button>
                <button className={`btn btn--ghost btn--sm ${times ? 'is-on' : ''}`} aria-pressed={times} onClick={() => setTimes(t => !t)}>Arrival times</button>
              </div>
            </div>

            <div className="ad-scroll">
              {view === 'whole'
                ? <Overview r={r} time={now} showCrit={crit} showTimes={times} onOpen={openBlock} />
                : blocks[sel].size > MAX_DETAIL
                  ? <p className="card-p">This block has {blocks[sel].size} bits. The gate-level drawing is shown for blocks of up to {MAX_DETAIL} bits — pick a smaller block size to look inside.</p>
                  : <BlockView r={r} block={sel} time={now} showCrit={crit} showTimes={times} />}
            </div>

            <div className="ad-legend">
              <span><i className="lg lg--active" />settled at 1</span>
              <span><i className="lg lg--done ad-lg0" />settled at 0</span>
              <span><i className="lg lg--idle" />not settled yet</span>
              {crit && <span><i className="lg ad-lgcrit" />critical path</span>}
              <span className="legend-hint">{view === 'whole' ? 'Click a block to see its gates' : 'Hover a gate for its value and arrival time'}</span>
            </div>

            <div className="ad-timeline">
              <button className="btn btn--primary btn--sm" onClick={togglePlay} aria-keyshortcuts="Space">{playing ? '❚❚ Pause' : time !== null && time < r.delay ? '▶ Resume' : '▶ Play the carries'}</button>
              <input type="range" min={0} max={r.delay} step={Math.max(1, Math.round(tG / 10))} value={now} onChange={e => { setPlaying(false); const v = Number(e.target.value); setTime(v >= r.delay ? null : v) }} aria-label="Time" aria-valuetext={`${now} picoseconds`} />
              <span className="ad-t"><b>t = {sl(now)} ps</b> <span className="dim">of {sl(r.delay)} ps</span></span>
            </div>
          </section>

          {/* ---------- timing */}
          <section className="card ad-timing">
            <div className="card-head"><h2>How fast is it?</h2></div>
            <div className="ad-tiles">
              <div className="tile">
                <div className="tile-l">Ripple-carry adder</div>
                <div className="tile-v">{sl(ripple)} ps</div>
                <div className="tile-d">N × t<sub>FA</sub> = {n} × {sl(tF)} ps (Eq. 5.1)</div>
              </div>
              <div className="tile tile--main">
                <div className="tile-l">This carry-lookahead adder</div>
                <div className="tile-v">{sl(r.delay)} ps</div>
                <div className="tile-d">{speedup >= 1.005 ? `${speedup.toFixed(1)}× faster than ripple-carry` : speedup <= 0.995 ? `${(1 / speedup).toFixed(1)}× slower than ripple-carry` : 'the same as ripple-carry'} · {est.applies ? (est.uniform ? 'Equation 5.6' : 'Equation 5.6, applied to each block') : 'one block: N × t_FA'}</div>
              </div>
              <div className="tile">
                <div className="tile-l">Hardware</div>
                <div className="tile-v">{sl(gates.total)} gates</div>
                <div className="tile-d">2-input gate equivalents · ripple-carry: {sl(gates.ripple)}</div>
              </div>
            </div>

            <div className="ad-cols">
              <div>
                <h3 className="ad-h3">The textbook's equation</h3>
                {est.applies ? (
                  <div className="eq ad-eq">
                    {est.uniform
                      ? <div>t<sub>CLA</sub> = t<sub>pg</sub> + t<sub>pg_block</sub> + (N/k − 1) t<sub>AND_OR</sub> + k t<sub>FA</sub></div>
                      : <div>t<sub>CLA</sub> = max over blocks j of [ t<sub>pg</sub> + t<sub>pg_block</sub> + (stages to j) · t<sub>AND_OR</sub> + k<sub>j</sub> t<sub>FA</sub> ]</div>}
                    {est.uniform ? (
                      <div>= {sl(est.tpg)} + {sl(est.tpgBlock)} + ({n}/{k} − 1) × {sl(est.tAndOr)} + {k} × {sl(tF)} = <b>{sl(est.total)} ps</b></div>
                    ) : est.endBlock === 0 ? (
                      <div>largest for block 0, which ripples from C<sub>in</sub> straight away: {endTerm.block.size} × {sl(tF)} = <b>{sl(est.total)} ps</b></div>
                    ) : (
                      <div>
                        largest for block j = {est.endBlock} (k<sub>j</sub> = {endTerm.block.size}), its carry waiting on block {endTerm.from}'s G:{' '}
                        {sl(est.tpg)} + {sl(endTerm.tpgBlock)} + {endTerm.stages} × {sl(est.tAndOr)} + {endTerm.block.size} × {sl(tF)} = <b>{sl(est.total)} ps</b>
                      </div>
                    )}
                    <div className="eq-sub">t<sub>pg</sub> = 1 gate · t<sub>pg_block</sub> = 2(k − 1) gates for {est.uniform ? 'the' : 'that block\'s'} G chain · t<sub>AND_OR</sub> = 2 gates</div>
                  </div>
                ) : (
                  <p className="card-p">With a single block there is no lookahead between blocks: the sum ripples through all {n} full adders, so the delay is N × t<sub>FA</sub>.</p>
                )}
                {est.applies && !est.uniform && est.endBlock > 0 && est.endBlock !== blocks.length - 1 && (
                  <div className="note note--key">With the short block at the MSB end, the <b>second-to-last block</b> finishes last: it still has to ripple through {est.perBlock[est.endBlock].block.size} full adders after its carry arrives. Eq. 5.6 as printed assumes the last block is the slowest, so here it is applied to every block and the largest is taken.</div>
                )}
                {est.applies && !est.uniform && endTerm.from > 0 && (
                  <div className="note note--key">With the short block at the LSB end, block 0's G is ready early, so the carry has to wait for <b>block {endTerm.from}'s</b> longer G chain. The AND/OR stages before that are hidden and not counted.</div>
                )}
                {est.total < r.delay && (
                  <p className="card-p ad-why">The adder takes {sl(r.delay - est.total)} ps <b>longer</b> than the equation here. The full adders are fast compared with the gates, so the final C<sub>out</sub> (one more AND/OR stage) finishes after the last sum bit, and Eq. 5.6 counts only the sum bits.</p>
                )}

                <h3 className="ad-h3">The critical path</h3>
                <ol className="ad-path">
                  {path.map((p, i) => (
                    <li key={i}>
                      <span className="ad-path-t">{p.title}</span>
                      <span className="ad-path-d">{p.detail}</span>
                      <span className="ad-path-ps">+{sl(p.to - p.from)} ps <span className="dim">→ {sl(p.to)}</span></span>
                    </li>
                  ))}
                </ol>
              </div>
              <div>
                <h3 className="ad-h3">Delay for every block size, N = {n}</h3>
                <DelayChart points={curve} ripple={ripple} current={Math.min(k, n)} onPick={kk => setK(kk)} />
                <p className="card-p ad-why">Small blocks make the carry pass through many AND/OR stages; large blocks make the last ripple long. k = N is a single block — a ripple-carry adder.</p>
              </div>
            </div>
          </section>
        </div>
      </main>
    </div>
  )
}

function AdderHelp() {
  return (
    <>
      <HelpSection title="How a carry-lookahead adder works">
        <p className="card-p">A ripple-carry adder is slow because each column waits for the carry from the column before it. A carry-lookahead adder (textbook section 5.2.1) splits the adder into blocks and works out each block's carry out as soon as its carry in arrives.</p>
        <ul className="fine">
          <li><b>Column generate</b> G<sub>i</sub> = A<sub>i</sub> B<sub>i</sub>: column i makes a carry by itself.</li>
          <li><b>Column propagate</b> P<sub>i</sub> = A<sub>i</sub> + B<sub>i</sub>: column i passes a carry in on.</li>
          <li><b>Block generate</b> (Eq. 5.3) G<sub>3:0</sub> = G<sub>3</sub> + P<sub>3</sub>(G<sub>2</sub> + P<sub>2</sub>(G<sub>1</sub> + P<sub>1</sub>G<sub>0</sub>)) — the staircase of AND/OR gates.</li>
          <li><b>Block propagate</b> (Eq. 5.4) P<sub>3:0</sub> = P<sub>3</sub>P<sub>2</sub>P<sub>1</sub>P<sub>0</sub>.</li>
          <li><b>Carry out</b> (Eq. 5.5) C<sub>out</sub> = G<sub>block</sub> + P<sub>block</sub> C<sub>in</sub> — one AND and one OR gate.</li>
          <li>Inside each block, a short ripple-carry adder still makes the sums. Its last carry out is not used; the block's carry out comes from the lookahead logic.</li>
        </ul>
      </HelpSection>
      <HelpSection title="Delay">
        <p className="card-p">Equation 5.6: t<sub>CLA</sub> = t<sub>pg</sub> + t<sub>pg_block</sub> + (N/k − 1) t<sub>AND_OR</sub> + k t<sub>FA</sub>. In Example 5.1 (2-input gates 100 ps, full adder 300 ps, N = 32, k = 4) this gives 3.3 ns against 9.6 ns for ripple-carry.</p>
        <ul className="fine">
          <li><b>Timing follows the book.</b> Every input arrives at time 0, each 2-input gate takes t<sub>gate</sub>, each full adder t<sub>FA</sub>. A block's carry out is one AND-OR stage, t<sub>AND_OR</sub> = 2 gates, that starts when the block's G and P are ready (t<sub>pg</sub> + t<sub>pg_block</sub>) and its carry in has arrived. That counts the AND and the OR separately in every block, block 0 included, so the drawing's delay is exactly Eq. 5.6.</li>
          <li>The delay does not depend on the numbers you add: it is the worst case. The colours show when each wire is guaranteed to have its final value.</li>
          <li><b>Uneven blocks.</b> When k does not divide N, one block is shorter. Put it at the MSB end and the last ripple is shorter — but the block before it may then finish last. Try N = 32, k = 5.</li>
          <li>Hardware is counted in 2-input gates; a full adder counts as 5 (2 XOR, 2 AND, 1 OR).</li>
        </ul>
      </HelpSection>
      <HelpSection title="Numbers">
        <p className="card-p">Type A and B as decimal, hex (<code>0x…</code>) or binary (<code>0b…</code>). Negative decimal numbers are stored in two's complement. If you make N smaller, the numbers are cut down to the new width.</p>
      </HelpSection>
      <HelpSection title="Keyboard">
        <Keys rows={[
          [['Space'], 'Play or pause the carries'],
          [['→', '←'], 'Move the time forward or back by one gate delay'],
          [['Home', 'End'], 'Jump to the start or the end'],
          [['Enter'], 'Open the focused block (whole-adder view)'],
          [['?'], 'Open or close this help'],
          [['Esc'], 'Close this help'],
        ]} />
      </HelpSection>
    </>
  )
}
