import { useEffect, useRef } from 'react'
import type { PipeCycle, StageName, Tag } from '../../lib/pipeline.ts'
import { STAGE_TITLE } from '../../lib/pipeline.ts'
import { instrColor } from './PipeDatapath.tsx'

/**
 * The book's abstract pipeline diagram (Figures 7.48–7.59): one row per instruction in fetch order,
 * one column per clock cycle, the stage it is in written in each cell.
 */
interface Props {
  cycles: PipeCycle[]
  /** Index of the cycle on screen. */
  current: number
  label: (t: Tag) => string
  onPick: (index: number) => void
}

interface Cell { k: StageName; stall: boolean; flushed: boolean; fwd: string }

/** How many cycles the diagram shows at once (a long loop would otherwise make thousands of cells). */
const WINDOW = 24

export function PipeDiagram({ cycles, current, label, onPick }: Props) {
  const wrap = useRef<HTMLDivElement>(null)
  const first = Math.max(0, current - WINDOW + 1)
  const shown = cycles.slice(first, current + 1)
  // rows: every program instruction that was fetched, in fetch order
  const rows = new Map<number, { t: Tag; cells: Map<number, Cell>; flushedAt: number | null }>()
  shown.forEach((c, j) => {
    const i = first + j
    for (const k of ['F', 'D', 'E', 'M', 'W'] as StageName[]) {
      const t = c.stages[k]
      if (!t || !t.inProgram) continue
      if (!rows.has(t.seq)) rows.set(t.seq, { t, cells: new Map(), flushedAt: null })
      const fwd = k === 'E' ? [c.hazard.ForwardAE, c.hazard.ForwardBE].map(f => (f === 2 ? 'M' : f === 1 ? 'W' : '')).filter(Boolean).join('') : ''
      rows.get(t.seq)!.cells.set(i, { k, stall: (k === 'F' && !!c.hazard.StallF) || (k === 'D' && !!c.hazard.StallD), flushed: c.flushed.some(f => f.seq === t.seq), fwd })
    }
    for (const f of c.flushed) { const row = rows.get(f.seq); if (row) row.flushedAt = i }
  })
  const list = [...rows.values()].sort((a, b) => a.t.seq - b.t.seq)

  useEffect(() => {
    const el = wrap.current?.querySelector('.pd-col.is-now')
    el?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [current])

  if (!list.length) return <p className="card-p">Nothing has been fetched yet.</p>
  return (
    <>
    {first > 0 && <p className="pd-range">Showing cycles {first + 1}–{current + 1} (the last {WINDOW}). Go back to see earlier ones.</p>}
    <div className="pd-wrap" ref={wrap}>
      <table className="pd">
        <thead>
          <tr>
            <th className="pd-instr">Instruction</th>
            {shown.map((c, j) => (
              <th key={j} className={`pd-col ${first + j === current ? 'is-now' : ''}`}>
                <button onClick={() => onPick(first + j)} title={`Go to cycle ${c.cycle}`}>{c.cycle}</button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {list.map(row => {
            const color = instrColor(row.t)!
            return (
              <tr key={row.t.seq} className={row.flushedAt !== null ? 'is-flushed' : ''}>
                <th className="pd-instr" style={{ ['--ic' as string]: color }}>
                  <span className="pd-dot" aria-hidden /><code>{label(row.t)}</code>
                  {row.flushedAt !== null && <span className="pd-tag">flushed</span>}
                </th>
                {shown.map((_, j) => {
                  const i = first + j
                  const cell = row.cells.get(i)
                  if (!cell) return <td key={i} className={i === current ? 'is-now' : ''} />
                  return (
                    <td key={i} className={`pd-cell ${i === current ? 'is-now' : ''} ${cell.stall ? 'is-stall' : ''} ${cell.flushed ? 'is-x' : ''}`} style={{ ['--ic' as string]: color }}
                      title={`${STAGE_TITLE[cell.k]}${cell.stall ? ' (stalled)' : ''}${cell.flushed ? ' — flushed at the end of this cycle' : ''}${cell.fwd ? ` — operand forwarded from ${cell.fwd.split('').map(x => (x === 'M' ? 'Memory' : 'Writeback')).join(' and ')}` : ''}`}>
                      {cell.k}{cell.fwd && <sup className="pd-fwd">←{cell.fwd}</sup>}{cell.flushed && <span className="pd-x" aria-hidden>✕</span>}
                    </td>
                  )
                })}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
    </>
  )
}
