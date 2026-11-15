import type { ReactNode } from 'react'
import type { AdderResult, Sig } from '../../lib/cla.ts'

/** How a wire or gate should look at the current moment of the timeline. */
export interface Look {
  /** Has the signal settled (its worst-case arrival time has passed)? */
  settled: boolean
  v: 0 | 1
  crit: boolean
}

export function lookOf(r: AdderResult, id: string, time: number, onPath: Set<string> | null): Look {
  const s = r.sigs.get(id) as Sig
  return { settled: s.t <= time, v: s.v, crit: !!onPath && onPath.has(id) }
}

export const wireCls = (l: Look) => `aw ${l.settled ? (l.v ? 'aw-1' : 'aw-0') : 'aw-q'} ${l.crit ? 'aw-crit' : ''}`
export const valText = (l: Look) => (l.settled ? String(l.v) : '?')

/** A polyline wire through the given points. */
export function Wire({ pts, look, title }: { pts: [number, number][]; look: Look; title?: string }) {
  return (
    <polyline className={wireCls(look)} points={pts.map(p => p.join(',')).join(' ')} fill="none">
      {title && <title>{title}</title>}
    </polyline>
  )
}

type Dir = 'left' | 'right' | 'down'
const tf = (x: number, y: number, dir: Dir) =>
  dir === 'right' ? `translate(${x} ${y})` : dir === 'left' ? `translate(${x} ${y}) scale(-1 1)` : `translate(${x} ${y}) rotate(90)`

/**
 * Gate symbols, drawn pointing right around (0,0) and then turned.
 * Size: 40 wide (inputs at x = −20, output at x = +20), h tall.
 */
export function Gate({ kind, x, y, dir, look, h = 28, title, children }: { kind: 'and' | 'or'; x: number; y: number; dir: Dir; look: Look; h?: number; title?: string; children?: ReactNode }) {
  const r = h / 2
  const d = kind === 'and'
    ? `M-20,${-r} H${20 - 14} A14,${r} 0 0 1 ${20 - 14},${r} H-20 Z`
    : `M-20,${-r} Q-11,0 -20,${r} Q8,${r} 20,0 Q8,${-r} -20,${-r} Z`
  return (
    <g className={`agate ${look.settled ? 'is-settled' : ''} ${look.crit ? 'is-crit' : ''}`} transform={tf(x, y, dir)}>
      <path d={d} />
      {title && <title>{title}</title>}
      {children}
    </g>
  )
}

/** Full adder, the textbook's notched trapezoid, pointing down. Inputs on top, S at the bottom, carries on the sides. */
export function FullAdder({ x, y, look, w = 40, title }: { x: number; y: number; look: Look; w?: number; title?: string }) {
  const hw = w / 2
  const pts = [[-hw, 0], [-4, 0], [0, 5], [4, 0], [hw, 0], [hw * 0.6, 26], [-hw * 0.6, 26]].map(p => `${x + p[0]},${y + p[1]}`).join(' ')
  return (
    <g className={`afa ${look.settled ? 'is-settled' : ''} ${look.crit ? 'is-crit' : ''}`}>
      <polygon points={pts} />
      <text x={x} y={y + 18} textAnchor="middle" className="afa-plus">+</text>
      {title && <title>{title}</title>}
    </g>
  )
}

/** Small "name = value" net label used instead of long wires, as in Figure 5.6(b). */
export function Net({ x, y, name, look, anchor = 'start', sub }: { x: number; y: number; name: string; sub?: string; look: Look; anchor?: 'start' | 'end' | 'middle' }) {
  return (
    <text x={x} y={y} textAnchor={anchor} dominantBaseline="middle" className="anet">
      {name}{sub !== undefined && <tspan className="anet-sub" dy="3">{sub}</tspan>}
      <tspan className={`anet-v ${look.settled ? (look.v ? 'is-1' : 'is-0') : 'is-q'}`} dy={sub !== undefined ? -3 : 0}> {valText(look)}</tspan>
    </text>
  )
}

export const ps = (t: number) => `${t.toLocaleString()} ps`
