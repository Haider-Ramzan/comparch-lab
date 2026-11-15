import { useLayoutEffect, useRef, useState } from 'react'
import type { AdderResult } from '../../lib/cla.ts'
import { FullAdder, Gate, Net, Wire, lookOf, ps, valText } from './gates.tsx'

interface Props {
  r: AdderResult
  block: number
  time: number
  showCrit: boolean
  showTimes: boolean
}

export const MAX_DETAIL = 16

/**
 * Scale a W × H drawing to fit the space it is shown in: the width of its scrolling box and the height
 * of the window minus the page header and the card's header, legend and timeline. Up to 1.2× when there is room; never
 * below 0.75× (text stays readable — larger blocks scroll instead).
 */
function useFit(W: number, H: number) {
  const ref = useRef<SVGSVGElement>(null)
  const [scale, setScale] = useState(1)
  useLayoutEffect(() => {
    const box = ref.current?.parentElement
    if (!box) return
    const measure = () => {
      const cs = getComputedStyle(box)
      const availW = box.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)
      // the page's sticky header (~60 px) and the card's own header, legend and timeline (~190 px)
      const availH = Math.max(320, window.innerHeight - 250)
      const s = Math.min(1.2, availW / W, availH / H)
      setScale(Math.max(0.75, Math.floor(s * 100) / 100))
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(box)
    window.addEventListener('resize', measure)
    return () => { ro.disconnect(); window.removeEventListener('resize', measure) }
  }, [W, H])
  return { ref, scale }
}

/**
 * One CLA block at gate level, laid out like Figure 5.6(b):
 *   top    — the block's ripple-carry adder (full adders, carries right to left)
 *   middle — the column generate/propagate gates (left out of the textbook figure for brevity)
 *   below  — the G chain as a staircase of AND/OR gates, the P AND gate, and Cout = G + P·Cin
 * Inputs of the lookahead logic are net labels (G3, P3, …) exactly as in the book.
 */
export function BlockView({ r, block, time, showCrit, showTimes }: Props) {
  const bs = r.bsig[block]
  const b = bs.block
  const m = b.size
  const onPath = showCrit ? new Set(r.path) : null
  const L = (id: string) => lookOf(r, id, time, onPath)
  const sig = (id: string) => r.sigs.get(id)!
  const tip = (id: string, name: string) => `${name} = ${sig(id).v} · settles at ${ps(sig(id).t)}`
  const T = (id: string, x: number, y: number, anchor: 'start' | 'end' | 'middle' = 'start') =>
    showTimes ? <text x={x} y={y} className="bv-time" textAnchor={anchor}>{ps(sig(id).t)}</text> : null

  // --- columns (full adders and column G/P gates), right to left
  const CW = 84
  const LM = 96
  const xc = (i: number) => LM + (b.hi - i) * CW + CW / 2
  const colsW = m * CW

  // --- the G staircase (Eq. 5.3). As in Figure 5.6(b) each gate sits half a gate lower than the one
  // before, so the drawing grows by 16 px per gate instead of a full gate height.
  const chainGates = 2 * (m - 1)
  const GX = 48, GY = 16
  const stairX0 = LM + 84
  const yC0 = 226
  const yq = (q: number) => yC0 + q * GY
  const xq = (q: number) => stairX0 + q * GX
  const lastBack = chainGates > 0 ? xq(chainGates - 1) + 20 : stairX0
  const labelX = Math.max(LM + colsW + 30, lastBack + 40)

  // --- rows above the staircase
  const yIn = 18, yFA = 40, yS = 86
  const yPGin = 122, yPG = 152, yPGout = 186

  // --- carry out (Eq. 5.5) at the bottom left, and the P gate (Eq. 5.4) in the empty space below the
  // left end of the staircase. Its inputs are net labels next to the gate, like the staircase's.
  const hp = Math.max(28, m * 13)
  const xP = LM + 190
  const pReach = xP + 125 // right edge of the P labels, plus room for the staircase's time labels
  const qAbove = chainGates > 0 ? Math.min(chainGates - 1, Math.max(0, Math.floor((pReach - stairX0 + 30) / GX))) : -1
  const stairBottom = qAbove >= 0 ? yq(qAbove) + 18 + (qAbove === chainGates - 1 ? 14 : 0) : yC0 + 12
  const yP = Math.max(stairBottom + 18 + hp / 2, yC0 + 56)
  const xOr = LM + 6, xAnd = LM + 76
  const yCo = yP // OR gate: its lower input lines up with the AND gate's output
  const yA = yP + 8 // AND gate: its upper input lines up with P
  const H = Math.max(chainGates > 0 ? yq(chainGates - 1) + 30 : 0, yP + hp / 2 + 22, yP + 44) + 6
  const W = Math.max(labelX + 110, xP + 90)

  const fit = useFit(W, H)
  const Gname = (i: number) => ['G', String(i)] as const
  const chainOf = (i: number) => bs.chain[i - b.lo - 1] // for column i > lo

  // the gate that drives the bottom input of staircase gate q
  const qSig = (q: number) => {
    const i = b.hi - Math.floor(q / 2)
    return q % 2 === 0 ? chainOf(i).or : chainOf(i).and
  }

  return (
    <svg ref={fit.ref} className="adder-svg" viewBox={`0 0 ${W} ${H}`} width={Math.round(W * fit.scale)} height={Math.round(H * fit.scale)} role="img" aria-label={`Gates inside block ${block}, bits ${b.hi} to ${b.lo}`}>
      {/* ---------------- full adders */}
      <text x={10} y={yFA + 14} className="bv-sec">Sums</text>
      {Array.from({ length: m }, (_, k) => {
        const i = b.hi - k
        const x = xc(i)
        const cIn = i === b.lo ? bs.cin : `c${i}`
        const s = L(`s${i}`)
        return (
          <g key={'fa' + i}>
            <Net x={x - 5} y={yIn} name="B" sub={String(i)} look={L(`b${i}`)} anchor="end" />
            <Net x={x + 5} y={yIn} name="A" sub={String(i)} look={L(`a${i}`)} />
            <Wire pts={[[x - 12, yIn + 8], [x - 12, yFA]]} look={L(`b${i}`)} />
            <Wire pts={[[x + 12, yIn + 8], [x + 12, yFA]]} look={L(`a${i}`)} />
            <FullAdder x={x} y={yFA} look={s} title={tip(`s${i}`, `S${i}`)} />
            <Wire pts={[[x, yFA + 26], [x, yS - 10]]} look={s} />
            <Net x={x} y={yS} name="S" sub={String(i)} look={s} anchor="middle" />
            {T(`s${i}`, x, yS + 14, 'middle')}
            {/* carry into this adder from the right */}
            <Wire pts={[[i === b.lo ? labelX : x + CW - 16, yFA + 13], [x + 16, yFA + 13]]} look={L(cIn)} title={tip(cIn, i === b.lo ? 'Cin of the block' : `C${i - 1}`)} />
            {i !== b.lo && <text x={x + CW / 2} y={yFA + 8} className="bv-c" textAnchor="middle">C{i - 1}</text>}
          </g>
        )
      })}
      {/* last adder's carry out is not used: the block's Cout comes from the lookahead logic */}
      <Wire pts={[[xc(b.hi) - 16, yFA + 13], [xc(b.hi) - 40, yFA + 13]]} look={{ ...L(`c${b.hi + 1}`), crit: false }} />
      <text x={xc(b.hi) - 42} y={yFA + 13} className="bv-unused" textAnchor="end" dominantBaseline="middle">not used</text>
      <Net x={labelX + 4} y={yFA + 13} name="C" sub="in" look={L(bs.cin)} />

      {/* ---------------- column generate / propagate */}
      <text x={10} y={yPG + 4} className="bv-sec">Column G, P</text>
      {Array.from({ length: m }, (_, k) => {
        const i = b.hi - k
        const x = xc(i)
        const g = L(`g${i}`), p = L(`p${i}`)
        return (
          <g key={'pg' + i}>
            <text x={x} y={yPGin - 6} className="bv-in" textAnchor="middle">A<tspan className="anet-sub" dy="3">{i}</tspan><tspan dy="-3"> B</tspan><tspan className="anet-sub" dy="3">{i}</tspan></text>
            <Wire pts={[[x - 28, yPGin], [x - 28, yPG - 19]]} look={L(`a${i}`)} />
            <Wire pts={[[x - 12, yPGin], [x - 12, yPG - 19]]} look={L(`b${i}`)} />
            <Wire pts={[[x + 12, yPGin], [x + 12, yPG - 19]]} look={L(`a${i}`)} />
            <Wire pts={[[x + 28, yPGin], [x + 28, yPG - 19]]} look={L(`b${i}`)} />
            <Gate kind="and" x={x - 20} y={yPG} dir="down" h={24} look={g} title={tip(`g${i}`, `G${i} = A${i} AND B${i}`)} />
            <Gate kind="or" x={x + 20} y={yPG} dir="down" h={24} look={p} title={tip(`p${i}`, `P${i} = A${i} OR B${i}`)} />
            <Wire pts={[[x - 20, yPG + 20], [x - 20, yPGout - 10]]} look={g} />
            <Wire pts={[[x + 20, yPG + 20], [x + 20, yPGout - 10]]} look={p} />
            <Net x={x - 20} y={yPGout} name={Gname(i)[0]} sub={Gname(i)[1]} look={g} anchor="middle" />
            <Net x={x + 20} y={yPGout} name="P" sub={String(i)} look={p} anchor="middle" />
            {T(`g${i}`, x - 20, yPGout + 14, 'middle')}
          </g>
        )
      })}

      {/* ---------------- block generate: the staircase (Eq. 5.3) */}
      <text x={10} y={yC0 + 4} className="bv-sec">Block G</text>
      {chainGates === 0 && <Net x={stairX0} y={yC0} name={`G${b.hi}:${b.lo} = G${b.lo}`} look={L(bs.G)} />}
      {Array.from({ length: chainGates }, (_, q) => {
        const x = xq(q), y = yq(q)
        const id = qSig(q)
        const i = b.hi - Math.floor(q / 2)
        const isOr = q % 2 === 0
        const top = isOr ? `g${i}` : `p${i}`
        const bottom = q === chainGates - 1 ? `g${b.lo}` : qSig(q + 1)
        return (
          <g key={'q' + q}>
            {/* top input from its net label on the right */}
            <Wire pts={[[labelX, y - 8], [x + 18, y - 8]]} look={L(top)} />
            <Net x={labelX + 4} y={y - 8} name={isOr ? 'G' : 'P'} sub={String(i)} look={L(top)} />
            {/* bottom input */}
            {q === chainGates - 1
              ? <><Wire pts={[[labelX, y + 8], [x + 18, y + 8]]} look={L(bottom)} /><Net x={labelX + 4} y={y + 8} name="G" sub={String(b.lo)} look={L(bottom)} /></>
              : <Wire pts={[[xq(q + 1) - 20, yq(q + 1)], [x + 24, yq(q + 1)], [x + 24, y + 8], [x + 18, y + 8]]} look={L(bottom)} />}
            <Gate kind={isOr ? 'or' : 'and'} x={x} y={y} dir="left" look={L(id)} title={tip(id, isOr ? `G${i}:${b.lo} = G${i} + (…)` : `P${i} · G${i - 1}:${b.lo}`)} />
            {/* the first gate's output wire turns down to C_out right below it, so its time goes left of that wire */}
            {q === 0 ? T(id, xOr + 30, y + 14, 'end') : T(id, x - 24, y + 14, 'end')}
          </g>
        )
      })}
      {chainGates > 0 && <Net x={xq(0) - 24} y={yC0 - 14} name="G" sub={`${b.hi}:${b.lo}`} look={L(bs.G)} anchor="end" />}

      {/* ---------------- block propagate (Eq. 5.4) */}
      {m > 1 ? (
        <g>
          {Array.from({ length: m }, (_, k) => {
            const i = b.hi - k
            const y = yP - hp / 2 + 7 + k * ((hp - 14) / Math.max(1, m - 1))
            return (
              <g key={'pi' + i}>
                <Wire pts={[[xP + 38, y], [xP + 18, y]]} look={L(`p${i}`)} />
                <Net x={xP + 42} y={y} name="P" sub={String(i)} look={L(`p${i}`)} />
              </g>
            )
          })}
          <Gate kind="and" x={xP} y={yP} dir="left" h={hp} look={L(bs.P)} title={tip(bs.P, `P${b.hi}:${b.lo} — AND of all P${'ᵢ'}`)} />
          <Net x={xP - 24} y={yP - hp / 2 - 6} name="P" sub={`${b.hi}:${b.lo}`} look={L(bs.P)} anchor="end" />
          {T(bs.P, xP - 24, yP - hp / 2 + 8, 'end')}
        </g>
      ) : <Net x={xP - 16} y={yP} name={`P${b.hi}:${b.lo} = P${b.lo}`} look={L(bs.P)} />}

      {/* P → AND(P, Cin) → OR(G, P·Cin) = Cout */}
      <Wire pts={[[xP - 20, yP], [xAnd + 18, yP]]} look={L(bs.P)} />
      <Wire pts={[[xAnd + 46, yA + 8], [xAnd + 18, yA + 8]]} look={L(bs.cin)} />
      <Net x={xAnd + 50} y={yA + 8} name="C" sub="in" look={L(bs.cin)} />
      <Gate kind="and" x={xAnd} y={yA} dir="left" look={L(bs.pc)} title={tip(bs.pc, `P${b.hi}:${b.lo} · Cin`)} />
      {T(bs.pc, xAnd, yA + 26, 'middle')}

      <Wire pts={[[chainGates > 0 ? xq(0) - 20 : stairX0 - 4, yC0], [xOr + 34, yC0], [xOr + 34, yCo - 8], [xOr + 18, yCo - 8]]} look={L(bs.G)} />
      <Wire pts={[[xAnd - 20, yA], [xOr + 18, yCo + 8]]} look={L(bs.pc)} />
      <Gate kind="or" x={xOr} y={yCo} dir="left" look={L(bs.cout)} title={tip(bs.cout, `C${b.hi} = G + P·Cin`)} />
      <Wire pts={[[xOr - 20, yCo], [12, yCo]]} look={L(bs.cout)} />
      <text x={12} y={yCo - 10} className="anet">C<tspan className="anet-sub" dy="3">out</tspan><tspan dy="-3" className={`anet-v ${L(bs.cout).settled ? (L(bs.cout).v ? 'is-1' : 'is-0') : 'is-q'}`}> {valText(L(bs.cout))}</tspan></text>
      {T(bs.cout, 12, yCo + 16)}
      <text x={10} y={yCo + 34} className="bv-sec">Carry out</text>
    </svg>
  )
}
