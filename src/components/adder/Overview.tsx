import type { AdderResult } from '../../lib/cla.ts'
import { FullAdder, Wire, lookOf, ps, valText } from './gates.tsx'

interface Props {
  r: AdderResult
  time: number
  showCrit: boolean
  showTimes: boolean
  onOpen: (block: number) => void
}

/**
 * The whole adder, as in Figure 5.6(a): blocks from the most significant (left) to the least
 * significant (right), carries flowing right to left. A and B sit above their columns and the sum
 * below, like adding on paper.
 */
export function Overview({ r, time, showCrit, showTimes, onOpen }: Props) {
  const n = r.cfg.n
  const BW = n > 40 ? 22 : n > 24 ? 23 : 34
  const PADX = 8
  const GAP = 46
  const LM = 84
  const RM = 56
  const widths = r.blocks.map(b => b.size * BW + 2 * PADX)
  const W = LM + RM + widths.reduce((s, w) => s + w, 0) + GAP * (r.blocks.length - 1)
  const right: number[] = []
  let xr = W - RM
  for (let j = 0; j < r.blocks.length; j++) { right[j] = xr; xr -= widths[j] + GAP }
  const left = (j: number) => right[j] - widths[j]
  const colX = (i: number) => { const b = r.blocks.find(bb => i >= bb.lo && i <= bb.hi)!; return right[b.index] - PADX - (i - b.lo + 0.5) * BW }

  const onPath = showCrit ? new Set(r.path) : null
  const L = (id: string) => lookOf(r, id, time, onPath)
  const sig = (id: string) => r.sigs.get(id)!

  const yIdx = 16, yA = 36, yB = 54
  const boxT = 68, faT = 92, faH = 26, laT = 136, laH = 32, boxB = 182
  const yCarry = laT + laH / 2
  const yS = 204
  const H = yS + 20

  const tip = (id: string, name: string) => { const s = sig(id); return `${name} = ${s.v} · settles at ${ps(s.t)}` }

  return (
    <svg className="adder-svg" viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label={`${n}-bit carry-lookahead adder with ${r.blocks.length} blocks`}>
      {/* row labels */}
      <text x={LM - 34} y={yA} className="ov-rowl" dominantBaseline="middle">A</text>
      <text x={LM - 34} y={yB} className="ov-rowl" dominantBaseline="middle">B</text>
      <text x={LM - 34} y={yS} className="ov-rowl" dominantBaseline="middle">S</text>

      {/* inputs and sums per column */}
      {Array.from({ length: n }, (_, i) => {
        const x = colX(i)
        const a = L(`a${i}`), b = L(`b${i}`), s = L(`s${i}`)
        const sCrit = onPath?.has(`s${i}`)
        return (
          <g key={i}>
            <text x={x} y={yIdx} className="ov-idx" textAnchor="middle">{i}</text>
            <text x={x} y={yA} className={`ov-bit ${a.v ? 'is-1' : ''} ${onPath?.has(`a${i}`) ? 'is-crit' : ''}`} textAnchor="middle" dominantBaseline="middle">{a.v}</text>
            <text x={x} y={yB} className={`ov-bit ${b.v ? 'is-1' : ''}`} textAnchor="middle" dominantBaseline="middle">{b.v}</text>
            <text x={x} y={yS} className={`ov-bit ov-sum ${s.settled ? (s.v ? 'is-1' : '') : 'is-q'} ${sCrit ? 'is-crit' : ''}`} textAnchor="middle" dominantBaseline="middle">
              {valText(s)}
              <title>{tip(`s${i}`, `S${i}`)}</title>
            </text>
          </g>
        )
      })}

      {/* carry in */}
      <Wire pts={[[W - RM + 40, yCarry], [right[0], yCarry]]} look={L('cin')} title={tip('cin', 'Cin')} />
      <text x={W - 4} y={yCarry - 10} className="ov-clabel" textAnchor="end">C<tspan dy="3" className="anet-sub">in</tspan><tspan dy="-3"> {valText(L('cin'))}</tspan></text>

      {r.bsig.map(bs => {
        const j = bs.block.index
        const b = bs.block
        const x0 = left(j), x1 = right[j]
        const cin = L(bs.cin)
        const cout = L(bs.cout)
        const laCrit = !!onPath && [bs.G, bs.P, bs.pc, bs.cout, ...bs.chain.flatMap(c => [c.and, c.or])].some(id => onPath.has(id))
        const G = L(bs.G), P = L(bs.P)
        const narrow = widths[j] < 96
        const isLast = j === r.blocks.length - 1
        return (
          <g key={j}>
            {/* the block */}
            <g className={`ov-block ${laCrit ? 'is-crit' : ''}`} role="button" tabIndex={0} aria-label={`Block ${j}, bits ${b.hi} to ${b.lo}. Open its gates.`}
              onClick={() => onOpen(j)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(j) } }}>
              <rect x={x0} y={boxT} width={x1 - x0} height={boxB - boxT} rx={10} className="ov-box" />
              <text x={(x0 + x1) / 2} y={boxT + 13} textAnchor="middle" className="ov-btitle">{narrow ? `B${j}` : `Block ${j} · ${b.hi}:${b.lo}`}</text>
              {/* full adders, rippling right to left */}
              {Array.from({ length: b.size }, (_, m) => {
                const i = b.lo + m
                const x = colX(i)
                const cIn = m === 0 ? bs.cin : `c${i}`
                const fa = L(`s${i}`)
                const faCrit = !!onPath && (onPath.has(`s${i}`) || onPath.has(`c${i + 1}`))
                return (
                  <g key={i}>
                    {m > 0 && <Wire pts={[[x + BW - (BW - 6) * 0.42, faT + faH / 2], [x + (BW - 6) * 0.42, faT + faH / 2]]} look={{ ...L(cIn), crit: !!onPath && onPath.has(cIn) && (onPath.has(`s${i}`) || onPath.has(`c${i + 1}`)) }} />}
                    <FullAdder x={x} y={faT} w={BW - 6} look={{ ...fa, crit: faCrit }} title={`Full adder ${i}: S${i} = ${sig(`s${i}`).v}, settles at ${ps(sig(`s${i}`).t)}`} />
                  </g>
                )
              })}
              {/* carry into the block's adders comes from the block carry-in */}
              <Wire pts={[[x1, yCarry], [x1 - 4, yCarry], [x1 - 4, faT + faH / 2], [colX(b.lo) + (BW - 6) * 0.42, faT + faH / 2]]} look={{ ...cin, crit: !!onPath && onPath.has(bs.cin) && onPath.has(`s${b.lo}`) || (!!onPath && onPath.has(bs.cin) && b.size > 1 && onPath.has(`c${b.lo + 1}`)) }} />
              {/* lookahead logic */}
              <rect x={x0 + 5} y={laT} width={x1 - x0 - 10} height={laH} rx={6} className={`ov-la ${laCrit ? 'is-crit' : ''}`} />
              {narrow ? (
                <>
                  <text x={(x0 + x1) / 2} y={laT + 12} textAnchor="middle" className="ov-gp">G<tspan className={`anet-v ${G.settled ? (G.v ? 'is-1' : 'is-0') : 'is-q'}`}>{valText(G)}</tspan></text>
                  <text x={(x0 + x1) / 2} y={laT + 26} textAnchor="middle" className="ov-gp">P<tspan className={`anet-v ${P.settled ? (P.v ? 'is-1' : 'is-0') : 'is-q'}`}>{valText(P)}</tspan></text>
                </>
              ) : (
                <text x={(x0 + x1) / 2} y={laT + laH / 2} textAnchor="middle" dominantBaseline="middle" className="ov-gp">
                  G<tspan className="anet-sub" dy="3">{b.hi}:{b.lo}</tspan><tspan dy="-3" className={`anet-v ${G.settled ? (G.v ? 'is-1' : 'is-0') : 'is-q'}`}> {valText(G)}</tspan>
                  <tspan dx="10">P</tspan><tspan className="anet-sub" dy="3">{b.hi}:{b.lo}</tspan><tspan dy="-3" className={`anet-v ${P.settled ? (P.v ? 'is-1' : 'is-0') : 'is-q'}`}> {valText(P)}</tspan>
                  <title>{`G${b.hi}:${b.lo} = ${G.v} (settles at ${ps(sig(bs.G).t)}), P${b.hi}:${b.lo} = ${P.v} (settles at ${ps(sig(bs.P).t)})`}</title>
                </text>
              )}
              {showTimes && <text x={(x0 + x1) / 2} y={boxB - 4} textAnchor="middle" className="ov-time">{narrow ? sig(bs.cout).t : `C out at ${ps(sig(bs.cout).t)}`}</text>}
            </g>

            {/* carry out to the next block (or Cout) */}
            <Wire pts={[[x0, yCarry], [isLast ? 14 : right[j + 1], yCarry]]} look={cout} title={tip(bs.cout, `C${b.hi}`)} />
            <text x={isLast ? 14 : (x0 + right[j + 1]) / 2} y={yCarry - 10} textAnchor={isLast ? 'start' : 'middle'} className={`ov-clabel ${cout.crit ? 'is-crit' : ''}`}>
              {isLast ? <>C<tspan dy="3" className="anet-sub">out</tspan><tspan dy="-3"> {valText(cout)}</tspan></> : <>C<tspan dy="3" className="anet-sub">{b.hi}</tspan><tspan dy="-3" className={`anet-v ${cout.settled ? (cout.v ? 'is-1' : 'is-0') : 'is-q'}`}> {valText(cout)}</tspan></>}
            </text>
          </g>
        )
      })}
    </svg>
  )
}
