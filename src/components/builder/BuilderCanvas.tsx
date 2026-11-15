import { useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react'
import type { Ref } from 'react'
import type { Comp, CycleResult, Design, PortDef, PortRef, Wire } from '../../lib/builder.ts'
import { ALU_OPS, PALETTE, addComp, compById, connect, findPort, isCore, isLocked, portPos, portsOf, sizeOf, wireFits } from '../../lib/builder.ts'

export type Sel = { type: 'comp'; id: string } | { type: 'wire'; id: string } | null
export interface CanvasApi { fit: () => void; zoom: (f: number) => void; center: () => [number, number] }

interface Props {
  d: Design
  /** Apply a change. `snapshot` = push the current design on the undo stack first. */
  setD: (d: Design, snapshot?: boolean) => void
  sel: Sel
  setSel: (s: Sel) => void
  /** In run mode parts can still be moved, but not added, deleted or rewired. */
  mode: 'build' | 'run'
  run: CycleResult | null
  showValues: boolean
  onError: (msg: string) => void
  apiRef?: Ref<CanvasApi>
}

type Pt = [number, number]
const GRID = 10
const snap = (v: number) => Math.round(v / GRID) * GRID

export function fmtVal(v: number, width: number): string {
  if (width >= 32) return '0x' + (v >>> 0).toString(16).toUpperCase().padStart(8, '0')
  if (width > 5) return '0x' + v.toString(16).toUpperCase()
  return v.toString(2).padStart(width, '0')
}

/**
 * Orthogonal route from an output (always on the right) to an input on the left or the top.
 * `mid` moves the vertical segment, `lane` makes the wire run along a horizontal lane (under or over parts).
 * `slot` spreads the last vertical of wires coming back into the same part.
 */
export function route(a: Pt, b: Pt, side: PortDef['side'], mid?: number, lane?: number, slot = 0): { pts: Pt[]; drag: { axis: 'x' | 'y'; seg: number } | null } {
  const [x1, y1] = a, [x2, y2] = b
  if (side === 'top') {
    if (mid === undefined && y2 - y1 >= 14 && x2 > x1 + 8) return { pts: [a, [x2, y1], b], drag: null }
    const xm = mid ?? x1 + 14
    return { pts: [a, [xm, y1], [xm, y2 - 14], [x2, y2 - 14], b], drag: { axis: 'x', seg: 1 } }
  }
  const back = x2 - x1 < 16 && !(y1 === y2 && x2 > x1)
  if (!back && lane === undefined) {
    const xm = Math.max(x1 + 8, Math.min(x2 - 8, mid ?? Math.round((x1 + x2) / 2)))
    if (y1 === y2 && mid === undefined) return { pts: [a, b], drag: null }
    return { pts: [a, [xm, y1], [xm, y2], b], drag: { axis: 'x', seg: 1 } }
  }
  // along a lane: out to the right, along the lane, and in from the left
  const ln = lane ?? (Math.abs(y2 - y1) > 60 ? Math.round((y1 + y2) / 2) : Math.max(y1, y2) + 40)
  const xa = x1 + 12, xb = x2 - 12 - slot * 6
  return { pts: [a, [xa, y1], [xa, ln], [xb, ln], [xb, y2], b], drag: { axis: 'y', seg: 2 } }
}

const poly = (p: Pt[]) => p.map(q => q.join(',')).join(' ')

function CompBody({ c, d, run }: { c: Comp; d: Design; run: CycleResult | null }) {
  const { w, h } = sizeOf(c, d)
  const { x, y } = c
  const val = (p: string) => run?.out.get(`${c.id}.${p}`)
  const inv = (p: string) => run?.inp.get(`${c.id}.${p}`)
  switch (c.kind) {
    case 'mux': {
      const n = c.n ?? 2
      const s = inv('s')
      return <>
        <polygon className="shape" points={`${x},${y} ${x + w},${y + 12} ${x + w},${y + h - 12} ${x},${y + h}`} />
        {run && s !== undefined && s < n && <line className="mux-sel" x1={x + 3} y1={y + 26 + s * 26} x2={x + w - 3} y2={y + h / 2} />}
      </>
    }
    case 'alu': case 'adder': {
      const pts = [[0, 0], [w, h * 0.28], [w, h * 0.72], [0, h], [0, h * 0.6], [w * 0.24, h * 0.5], [0, h * 0.4]].map(([px, py]) => `${x + px},${y + py}`).join(' ')
      const op = c.kind === 'alu' && run ? ALU_OPS[inv('ctrl') ?? -1] : undefined
      return <>
        <polygon className="shape" points={pts} />
        {c.kind === 'adder' ? <text className="t-plus" x={x + w * 0.62} y={y + h / 2 + 7} textAnchor="middle">+</text>
          : <text className="bd-alu" x={x + w * 0.6} y={y + h / 2 + 4} textAnchor="middle">ALU</text>}
        {op && <text className="t-op" x={x + w * 0.6} y={y + h / 2 + 18} textAnchor="middle">{op === 'set less than' ? 'slt' : op === 'subtract' ? 'sub' : op}</text>}
      </>
    }
    case 'const':
      return <><rect className="shape" x={x} y={y} width={w} height={h} rx={4} /><text className="bd-const" x={x + w / 2 - 4} y={y + 17} textAnchor="middle">{c.width && c.width < 32 ? ((c.value ?? 0) & ((1 << c.width) - 1)).toString(2).padStart(c.width, '0') : c.value ?? 0}</text></>
    case 'and': return <path className="shape" d={`M${x},${y} H${x + w - 18} A18,18 0 0 1 ${x + w - 18},${y + h} H${x} Z`} />
    case 'or': return <path className="shape" d={`M${x},${y} Q${x + 10},${y + h / 2} ${x},${y + h} Q${x + w * 0.6},${y + h} ${x + w},${y + h / 2} Q${x + w * 0.6},${y} ${x},${y} Z`} />
    case 'not': return <><polygon className="shape" points={`${x},${y} ${x + w - 8},${y + h / 2} ${x},${y + h}`} /><circle className="shape" cx={x + w - 4} cy={y + h / 2} r={4} /></>
    default: {
      const title = c.kind === 'cu' ? 'Control Unit' : c.kind === 'pc' ? '' : c.name
      const clocked = c.kind === 'pc' || c.kind === 'rf' || c.kind === 'dmem'
      return <>
        <rect className={`shape ${c.kind === 'cu' ? 'shape--ctrl' : ''}`} x={x} y={y} width={w} height={h} rx={c.kind === 'cu' ? 10 : 4} />
        {clocked && <polyline className="clk" points={`${x + 6},${y + h} ${x + 12},${y + h - 7} ${x + 18},${y + h}`} />}
        {title && <text className={`bd-title ${c.kind === 'cu' ? 'bd-title--ctrl' : ''}`} x={x + w / 2} y={c.kind === 'fields' ? y + h + 14 : y + (c.kind === 'cu' ? h - 10 : h - 10)} textAnchor="middle">{title}</text>}
        {c.kind === 'pc' && <text className="t-rval" x={x + w / 2} y={y + h / 2 + 18} textAnchor="middle">{run ? '' : ''}</text>}
        {c.kind === 'pc' && run && <text className="bd-small" x={x + w / 2} y={y - 6} textAnchor="middle">{fmtVal(val('pc') ?? 0, 32)}</text>}
      </>
    }
  }
}

export function BuilderCanvas({ d, setD, sel, setSel, mode, run, showValues, onError, apiRef }: Props) {
  const svg = useRef<SVGSVGElement>(null)
  const [view, setView] = useState({ tx: 20, ty: 20, k: 1 })
  const viewRef = useRef(view)
  viewRef.current = view
  const [temp, setTemp] = useState<{ from: Pt; to: Pt } | null>(null)
  const [hoverPort, setHoverPort] = useState<string | null>(null)
  const drag = useRef<
    | { t: 'comp'; id: string; dx: number; dy: number; moved: boolean; snap: boolean }
    | { t: 'pan'; sx: number; sy: number; tx: number; ty: number; moved: boolean }
    | { t: 'wire'; from: PortRef }
    | { t: 'mid'; id: string; axis: 'x' | 'y'; moved: boolean }
    | null
  >(null)
  const dRef = useRef(d)
  dRef.current = d

  const toCanvas = (cx: number, cy: number): Pt => {
    const r = svg.current!.getBoundingClientRect()
    const v = viewRef.current
    return [(cx - r.left - v.tx) / v.k, (cy - r.top - v.ty) / v.k]
  }

  const fit = useCallback(() => {
    const el = svg.current
    if (!el) return
    const dd = dRef.current
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    for (const c of dd.comps) { const s = sizeOf(c, dd); x0 = Math.min(x0, c.x); y0 = Math.min(y0, c.y); x1 = Math.max(x1, c.x + s.w); y1 = Math.max(y1, c.y + s.h) }
    if (!Number.isFinite(x0)) return
    x0 -= 30; y0 -= 30; x1 += 30; y1 += 40
    const r = el.getBoundingClientRect()
    const k = Math.max(0.3, Math.min(1.6, Math.min(r.width / (x1 - x0), r.height / (y1 - y0))))
    setView({ k, tx: (r.width - (x1 - x0) * k) / 2 - x0 * k, ty: (r.height - (y1 - y0) * k) / 2 - y0 * k })
  }, [])

  const zoomAt = useCallback((f: number, cx?: number, cy?: number) => {
    const el = svg.current
    if (!el) return
    const r = el.getBoundingClientRect()
    const px = cx ?? r.left + r.width / 2, py = cy ?? r.top + r.height / 2
    setView(v => {
      const k = Math.max(0.3, Math.min(2.5, v.k * f))
      const ox = px - r.left, oy = py - r.top
      return { k, tx: ox - (ox - v.tx) * (k / v.k), ty: oy - (oy - v.ty) * (k / v.k) }
    })
  }, [])

  useImperativeHandle(apiRef, () => ({
    fit, zoom: (f: number) => zoomAt(f),
    center: () => { const r = svg.current!.getBoundingClientRect(); return toCanvas(r.left + r.width / 2, r.top + r.height / 2) },
  }))

  useEffect(() => { const t = setTimeout(fit, 30); return () => clearTimeout(t) }, [fit])

  // wheel zoom needs a non-passive listener
  useEffect(() => {
    const el = svg.current
    if (!el) return
    const onWheel = (e: WheelEvent) => { e.preventDefault(); zoomAt(e.deltaY < 0 ? 1.12 : 1 / 1.12, e.clientX, e.clientY) }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [zoomAt])

  const portAt = (cx: number, cy: number): PortRef | null => {
    const el = document.elementFromPoint(cx, cy) as Element | null
    const key = el?.closest('[data-port]')?.getAttribute('data-port')
    if (!key) return null
    const [c, p] = key.split('|')
    return { c, p }
  }

  const onDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return
    const target = e.target as Element
    const portEl = target.closest('[data-port]')
    const compEl = target.closest('[data-comp]')
    const wireEl = target.closest('[data-wire]')
    svg.current!.setPointerCapture(e.pointerId)
    if (portEl && mode === 'build') {
      const [c, p] = portEl.getAttribute('data-port')!.split('|')
      const comp = compById(d, c)!
      const pd = findPort(comp, p, d)!
      drag.current = { t: 'wire', from: { c, p } }
      const pos = portPos(comp, pd, d)
      setTemp({ from: pos, to: pos })
      return
    }
    if (compEl) {
      const id = compEl.getAttribute('data-comp')!
      const c = compById(d, id)!
      const [px, py] = toCanvas(e.clientX, e.clientY)
      drag.current = { t: 'comp', id, dx: px - c.x, dy: py - c.y, moved: false, snap: false }
      setSel({ type: 'comp', id })
      return
    }
    if (wireEl) {
      const id = wireEl.getAttribute('data-wire')!
      const axis = wireEl.getAttribute('data-axis') as 'x' | 'y' | null
      setSel({ type: 'wire', id })
      if (axis) drag.current = { t: 'mid', id, axis, moved: false }
      return
    }
    drag.current = { t: 'pan', sx: e.clientX, sy: e.clientY, tx: view.tx, ty: view.ty, moved: false }
  }

  const onMove = (e: React.PointerEvent) => {
    const g = drag.current
    if (!g) {
      const p = portAt(e.clientX, e.clientY)
      const k = p ? `${p.c}|${p.p}` : null
      if (k !== hoverPort) setHoverPort(k)
      return
    }
    const [px, py] = toCanvas(e.clientX, e.clientY)
    if (g.t === 'pan') {
      if (Math.abs(e.clientX - g.sx) + Math.abs(e.clientY - g.sy) > 3) g.moved = true
      setView(v => ({ ...v, tx: g.tx + e.clientX - g.sx, ty: g.ty + e.clientY - g.sy }))
    } else if (g.t === 'comp') {
      const c = compById(dRef.current, g.id)
      if (!c) return
      const nx = snap(px - g.dx), ny = snap(py - g.dy)
      if (nx === c.x && ny === c.y) return
      setD({ ...dRef.current, comps: dRef.current.comps.map(x => (x.id === g.id ? { ...x, x: nx, y: ny } : x)) }, !g.moved)
      g.moved = true
    } else if (g.t === 'wire') {
      setTemp(t => (t ? { ...t, to: [px, py] } : t))
      const p = portAt(e.clientX, e.clientY)
      setHoverPort(p ? `${p.c}|${p.p}` : null)
    } else if (g.t === 'mid') {
      const v = snap(g.axis === 'x' ? px : py)
      const w = dRef.current.wires.find(x => x.id === g.id)
      if (!w || (g.axis === 'x' ? w.mid : w.lane) === v) return
      setD({ ...dRef.current, wires: dRef.current.wires.map(x => (x.id === g.id ? (g.axis === 'x' ? { ...x, mid: v } : { ...x, lane: v }) : x)) }, !g.moved)
      g.moved = true
    }
  }

  const onUp = (e: React.PointerEvent) => {
    const g = drag.current
    drag.current = null
    try { svg.current?.releasePointerCapture(e.pointerId) } catch { /* ignore */ }
    if (!g) return
    if (g.t === 'pan' && !g.moved) setSel(null)
    if (g.t === 'wire') {
      setTemp(null)
      const to = portAt(e.clientX, e.clientY)
      if (!to || (to.c === g.from.c && to.p === g.from.p)) return
      const r = connect(d, g.from, to)
      if (r.ok) { setD(r.design, true); const nw = r.design.wires[r.design.wires.length - 1]; setSel({ type: 'wire', id: nw.id }) }
      else onError(r.why)
    }
  }

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault()
    if (mode !== 'build') return
    const key = e.dataTransfer.getData('text/plain')
    const item = PALETTE.find(p => p.key === key)
    if (!item) return
    const [px, py] = toCanvas(e.clientX, e.clientY)
    const r = addComp(d, item.make(), snap(px - 20), snap(py - 20))
    setD(r.design, true)
    setSel({ type: 'comp', id: r.id })
  }

  // ---------- drawing
  const wireLook = (w: Wire) => {
    const a = compById(d, w.from.c), b = compById(d, w.to.c)
    if (!a || !b) return null
    const pa = findPort(a, w.from.p, d), pb = findPort(b, w.to.p, d)
    if (!pa || !pb) return null
    const r = route(portPos(a, pa, d), portPos(b, pb, d), pb.side, w.mid, w.lane, pb.side === 'left' ? Math.round(pb.at / 26) % 3 : 0)
    return { ...r, pa, pb, ctrl: a.kind === 'cu' || pb.side === 'top', bad: !wireFits(d, w) }
  }

  return (
    <svg
      ref={svg}
      className={`bd-svg ${mode === 'run' ? 'is-run' : ''}`}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerLeave={() => setHoverPort(null)}
      onDragOver={e => { if (mode === 'build') e.preventDefault() }}
      onDrop={onDrop}
      role="application"
      aria-label="Datapath canvas: drag parts to move them, drag from a port to another port to wire them"
    >
      <defs>
        <pattern id="bd-grid" width={GRID * 2} height={GRID * 2} patternUnits="userSpaceOnUse" patternTransform={`translate(${view.tx} ${view.ty}) scale(${view.k})`}>
          <circle cx={1} cy={1} r={0.9} className="bd-gridpt" />
        </pattern>
      </defs>
      <rect className="bd-bg" x={0} y={0} width="100%" height="100%" fill="url(#bd-grid)" />
      <g transform={`translate(${view.tx} ${view.ty}) scale(${view.k})`}>
        {/* wires */}
        {d.wires.map(w => {
          const L = wireLook(w)
          if (!L) return null
          const on = sel?.type === 'wire' && sel.id === w.id
          const v = run?.out.get(`${w.from.c}.${w.from.p}`)
          const segAxis = L.drag && !isLocked(w) ? L.drag.axis : null
          return (
            <g key={w.id} className={`bd-wire ${L.ctrl ? 'is-ctrl' : ''} ${on ? 'is-sel' : ''} ${L.bad ? 'is-bad' : ''} ${run && v ? 'has-1' : ''}`}>
              <title>{`${compById(d, w.from.c)?.name} ${L.pa.label || w.from.p} → ${compById(d, w.to.c)?.name} ${L.pb.label || w.to.p} · ${L.pa.width} bit${L.pa.width > 1 ? 's' : ''}${v !== undefined ? ` = ${fmtVal(v, L.pa.width)}` : ''}${L.bad ? '\nWidths differ: this wire is ignored' : ''}${segAxis ? '\nDrag the middle segment to move it' : ''}`}</title>
              <polyline className="bd-wire-hit" points={poly(L.pts)} data-wire={w.id} />
              {segAxis && L.drag && <line className="bd-wire-hit bd-wire-seg" x1={L.pts[L.drag.seg][0]} y1={L.pts[L.drag.seg][1]} x2={L.pts[L.drag.seg + 1][0]} y2={L.pts[L.drag.seg + 1][1]} data-wire={w.id} data-axis={segAxis} />}
              <polyline className="bd-wire-line" points={poly(L.pts)} />
              {showValues && v !== undefined && (() => {
                const [bx, by] = L.pts[L.pts.length - 1]
                return L.pb.side === 'top'
                  ? <text className="bd-wval" x={bx + 4} y={by - 5}>{fmtVal(v, L.pa.width)}</text>
                  : <text className="bd-wval" x={bx - 6} y={by - 4} textAnchor="end">{fmtVal(v, L.pa.width)}</text>
              })()}
            </g>
          )
        })}

        {/* parts */}
        {d.comps.map(c => {
          const on = sel?.type === 'comp' && sel.id === c.id
          const { w, h } = sizeOf(c, d)
          const ports = portsOf(c, d)
          const showName = !['pc', 'imem', 'rf', 'dmem', 'cu', 'fields', 'ext', 'alu'].includes(c.kind) || c.kind === 'alu' && !isCore(c)
          return (
            <g key={c.id} className={`comp bd-comp ${on ? 'is-sel' : ''} ${isCore(c) ? 'is-core' : ''}`} data-comp={c.id}>
              <title>{`${c.name}${isCore(c) ? ' · necessary part: it cannot be removed and its inputs stay connected' : ''}`}</title>
              <CompBody c={c} d={d} run={run} />
              {c.kind === 'pc' && <text className="bd-title" x={c.x + w / 2} y={c.y + h / 2 + 4} textAnchor="middle">PC</text>}
              {showName && c.kind !== 'const' && <text className="bd-name" x={c.x + w / 2} y={c.y - 6} textAnchor="middle">{c.name}</text>}
              {ports.map(p => {
                const [px, py] = portPos(c, p, d)
                const k = `${c.id}|${p.id}`
                const lx = p.outside ? px + 7 : p.side === 'left' ? px + 6 : p.side === 'right' ? px - 6 : px
                const ly = p.outside ? py - 5 : p.side === 'top' ? py + 12 : py + 3.5
                const anchor = p.outside ? 'start' : p.side === 'left' ? 'start' : p.side === 'right' ? 'end' : 'middle'
                const open = p.dir === 'in' && !d.wires.some(wi => wi.to.c === c.id && wi.to.p === p.id)
                return (
                  <g key={p.id}>
                    {p.label && <text className={`bd-port-l ${c.kind === 'cu' && p.dir === 'out' ? 'is-ctrl' : ''}`} x={lx} y={ly} textAnchor={anchor}>{p.label}</text>}
                    <circle className={`bd-port ${p.dir === 'in' ? 'is-in' : 'is-out'} ${open ? 'is-open' : ''} ${hoverPort === k ? 'is-hover' : ''}`} cx={px} cy={py} r={4.2} data-port={k}>
                      <title>{`${c.name} · ${p.dir === 'in' ? 'input' : 'output'} ${p.label || p.id} · ${p.width} bit${p.width > 1 ? 's' : ''}${open ? ' · not connected' : ''}${mode === 'build' ? '\nDrag from here to another port to connect' : ''}`}</title>
                    </circle>
                  </g>
                )
              })}
            </g>
          )
        })}
        {temp && <line className="bd-temp" x1={temp.from[0]} y1={temp.from[1]} x2={temp.to[0]} y2={temp.to[1]} />}
      </g>
    </svg>
  )
}
