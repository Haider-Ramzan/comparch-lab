import { useRef, useState } from 'react'
import { ps } from './gates.tsx'

export interface DelayPoint { k: number; delay: number }

interface Props {
  points: DelayPoint[]
  /** Ripple-carry delay N·t_FA, drawn as a dashed reference line. */
  ripple: number
  current: number
  onPick: (k: number) => void
}

const W = 640, H = 250
const M = { l: 58, r: 104, t: 14, b: 38 }

function niceMax(v: number) {
  const step = 10 ** Math.floor(Math.log10(Math.max(v, 1)))
  for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * step >= v) return m * step
  return 10 * step
}

/** Delay of the carry-lookahead adder (Eq. 5.6) against block size, with ripple-carry as a reference line. */
export function DelayChart({ points, ripple, current, onPick }: Props) {
  const [hover, setHover] = useState<number | null>(null)
  const [table, setTable] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const n = points.length
  const ymax = niceMax(Math.max(ripple, ...points.map(p => p.delay)))
  const x = (k: number) => M.l + (n === 1 ? (W - M.l - M.r) / 2 : ((k - 1) / (n - 1)) * (W - M.l - M.r))
  const y = (v: number) => H - M.b - (v / ymax) * (H - M.t - M.b)
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.k).toFixed(1)},${y(p.delay).toFixed(1)}`).join(' ')
  const best = points.reduce((a, p) => (p.delay < a.delay ? p : a), points[0])
  const yTicks = [0, 0.25, 0.5, 0.75, 1].map(f => f * ymax)
  const xStep = n <= 12 ? 1 : n <= 24 ? 2 : n <= 40 ? 4 : 8
  const xTicks = points.filter(p => p.k === 1 || p.k % xStep === 0).map(p => p.k)
  const cur = points[current - 1]
  const hp = hover !== null ? points[hover - 1] : null

  const kFromEvent = (clientX: number) => {
    const svg = box.current?.querySelector('svg')
    if (!svg) return null
    const r = svg.getBoundingClientRect()
    const sx = ((clientX - r.left) / r.width) * W
    const k = Math.round(((sx - M.l) / (W - M.l - M.r)) * (n - 1)) + 1
    return Math.max(1, Math.min(n, k))
  }

  return (
    <div className="dchart" ref={box}>
      <div className="dchart-head">
        <p className="dchart-legend">Delay from Eq. 5.6 for every block size. The dashed line is a ripple-carry adder.</p>
        <button className="btn btn--ghost btn--sm" onClick={() => setTable(t => !t)} aria-pressed={table}>{table ? 'Show chart' : 'Show as table'}</button>
      </div>

      {table ? (
        <div className="dchart-table">
          <table className="mini">
            <thead><tr><th>Block size k</th><th>Delay (Eq. 5.6)</th><th>vs ripple-carry</th><th /></tr></thead>
            <tbody>
              {points.map(p => (
                <tr key={p.k} className={p.k === current ? 'is-current' : ''}>
                  <td>{p.k}</td><td>{ps(p.delay)}</td><td>{(ripple / p.delay).toFixed(1)}× faster</td>
                  <td>{p.k === best.k && <span className="tag">fastest</span>} <button className="link" onClick={() => onPick(p.k)}>use</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="dchart-plot">
          <svg viewBox={`0 0 ${W} ${H}`} role="img" tabIndex={0}
            aria-label={`Adder delay for block sizes 1 to ${n}. Fastest is k = ${best.k} at ${ps(best.delay)}. Ripple-carry takes ${ps(ripple)}. Use the left and right arrow keys to explore and Enter to choose.`}
            onMouseMove={e => setHover(kFromEvent(e.clientX))}
            onMouseLeave={() => setHover(null)}
            onClick={e => { const k = kFromEvent(e.clientX); if (k) onPick(k) }}
            onKeyDown={e => {
              const h = hover ?? current
              if (e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); setHover(Math.min(n, h + 1)) }
              if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); setHover(Math.max(1, h - 1)) }
              if (e.key === 'Enter') { e.preventDefault(); onPick(h) }
            }}
            onBlur={() => setHover(null)}>
            {/* grid + axes */}
            {yTicks.map(v => (
              <g key={v}>
                <line x1={M.l} x2={W - M.r} y1={y(v)} y2={y(v)} className="dc-grid" />
                <text x={M.l - 8} y={y(v)} className="dc-tick" textAnchor="end" dominantBaseline="middle">{v >= 1000 ? `${(v / 1000).toLocaleString()} ns` : `${v} ps`}</text>
              </g>
            ))}
            {xTicks.map(k => <text key={k} x={x(k)} y={H - M.b + 16} className="dc-tick" textAnchor="middle">{k}</text>)}
            <text x={(M.l + W - M.r) / 2} y={H - 4} className="dc-axis" textAnchor="middle">block size k (bits)</text>

            {/* current choice */}
            <line x1={x(current)} x2={x(current)} y1={M.t} y2={H - M.b} className="dc-cur" />

            {/* ripple-carry reference */}
            <line x1={M.l} x2={W - M.r} y1={y(ripple)} y2={y(ripple)} className="dc-ref" />
            <text x={W - M.r + 8} y={y(ripple)} className="dc-end dc-end--ref" dominantBaseline="middle">ripple-carry</text>

            <path d={line} className="dc-line dc-line--exact" />

            {/* fastest */}
            <circle cx={x(best.k)} cy={y(best.delay)} r={5} className="dc-dot dc-dot--exact" />
            <text x={x(best.k)} y={y(best.delay) + 18} className="dc-note" textAnchor="middle">fastest: k = {best.k}</text>

            {/* the chosen k */}
            <circle cx={x(cur.k)} cy={y(cur.delay)} r={5} className="dc-dot dc-dot--exact" />
            <text x={x(cur.k)} y={H - M.b - 6} className="dc-note" textAnchor={x(cur.k) > W - M.r - 40 ? 'end' : 'start'} dx={x(cur.k) > W - M.r - 40 ? -6 : 6}>your k = {cur.k}</text>

            {/* hover crosshair */}
            {hp && (
              <g pointerEvents="none">
                <line x1={x(hp.k)} x2={x(hp.k)} y1={M.t} y2={H - M.b} className="dc-hair" />
                <circle cx={x(hp.k)} cy={y(hp.delay)} r={4.5} className="dc-dot dc-dot--exact" />
              </g>
            )}
            <rect x={M.l - 10} y={M.t} width={W - M.l - M.r + 20} height={H - M.t - M.b} fill="transparent" style={{ cursor: 'pointer' }} />
          </svg>
          {hp && (
            <div className="dc-tip" style={{ left: `${(x(hp.k) / W) * 100}%` }} role="status">
              <b>k = {hp.k}</b>
              <span>{ps(hp.delay)} · {(ripple / hp.delay).toFixed(1)}× faster than ripple-carry</span>
              <span className="dim">{hp.k === current ? 'your current choice' : 'click to use this size'}</span>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
