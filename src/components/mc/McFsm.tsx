import type { McStateName } from '../../lib/multicycle.ts'
import { FSM_SIGNALS, STATES } from '../../lib/multicycle.ts'

interface Props {
  current: McStateName | null
  /** The state the FSM came from (its arc is drawn as "just taken"). */
  prev: McStateName | null
  /** At the clock edge: the state the FSM is about to enter. */
  next: McStateName | null
  /** States the current instruction passes through. */
  path: McStateName[]
}

const W = 96, H = 36
const POS: Record<McStateName, [number, number]> = {
  Fetch: [370, 30], Decode: [370, 96],
  MemAdr: [130, 172], ExecuteR: [255, 172], ExecuteI: [370, 172], JAL: [485, 172], BEQ: [610, 172],
  MemRead: [75, 244], MemWrite: [188, 244], ALUWB: [370, 244],
  MemWB: [75, 314],
}

interface Arc { from: McStateName; to: McStateName; pts: [number, number][]; label?: string; lx?: number; ly?: number }

const top = (s: McStateName): [number, number] => [POS[s][0], POS[s][1] - H / 2]
const bot = (s: McStateName): [number, number] => [POS[s][0], POS[s][1] + H / 2]

const ARCS: Arc[] = [
  { from: 'Fetch', to: 'Decode', pts: [bot('Fetch'), top('Decode')] },
  { from: 'Decode', to: 'MemAdr', pts: [[340, 114], top('MemAdr')], label: 'lw or sw', lx: 196, ly: 133 },
  { from: 'Decode', to: 'ExecuteR', pts: [[355, 114], top('ExecuteR')], label: 'R-type', lx: 268, ly: 140 },
  { from: 'Decode', to: 'ExecuteI', pts: [bot('Decode'), top('ExecuteI')], label: 'I-type', lx: 376, ly: 140 },
  { from: 'Decode', to: 'JAL', pts: [[385, 114], top('JAL')], label: 'jal', lx: 450, ly: 140 },
  { from: 'Decode', to: 'BEQ', pts: [[400, 114], top('BEQ')], label: 'beq', lx: 540, ly: 133 },
  { from: 'MemAdr', to: 'MemRead', pts: [[115, 190], top('MemRead')], label: 'lw', lx: 82, ly: 213 },
  { from: 'MemAdr', to: 'MemWrite', pts: [[145, 190], top('MemWrite')], label: 'sw', lx: 175, ly: 213 },
  { from: 'MemRead', to: 'MemWB', pts: [bot('MemRead'), top('MemWB')] },
  { from: 'ExecuteR', to: 'ALUWB', pts: [bot('ExecuteR'), [350, 226]] },
  { from: 'ExecuteI', to: 'ALUWB', pts: [bot('ExecuteI'), top('ALUWB')] },
  { from: 'JAL', to: 'ALUWB', pts: [bot('JAL'), [390, 226]] },
  { from: 'MemWB', to: 'Fetch', pts: [[27, 314], [12, 314], [12, 30], [322, 30]] },
  { from: 'MemWrite', to: 'Fetch', pts: [bot('MemWrite'), [188, 336], [708, 336], [708, 30], [418, 30]] },
  { from: 'ALUWB', to: 'Fetch', pts: [bot('ALUWB'), [370, 336]] },
  { from: 'BEQ', to: 'Fetch', pts: [[658, 172], [708, 172]] },
]

const poly = (p: [number, number][]) => p.map(q => q.join(',')).join(' ')
function head(pts: [number, number][]): string {
  const [x2, y2] = pts[pts.length - 1]
  const [x1, y1] = pts[pts.length - 2]
  const len = Math.hypot(x2 - x1, y2 - y1) || 1
  const dx = (x2 - x1) / len, dy = (y2 - y1) / len
  const bx = x2 - dx * 7, by = y2 - dy * 7
  return `${x2},${y2} ${bx - dy * 3.5},${by + dx * 3.5} ${bx + dy * 3.5},${by - dx * 3.5}`
}

/** The returns into Fetch share the rails, so they light up together with their own segment. */
const RAIL_SHARED: Partial<Record<string, string>> = { 'ALUWB>Fetch': 'MemWrite>Fetch', 'BEQ>Fetch': 'MemWrite>Fetch' }

function tooltip(s: McStateName): string {
  const d = STATES[s]
  const sigs = FSM_SIGNALS.filter(k => d.listed[k] !== undefined).map(k => `${k} = ${d.listed[k]}`)
  return `S${d.num}: ${d.name}\n${d.rt}\n\n${sigs.join('\n')}`
}

export function McFsm({ current, prev, next, path }: Props) {
  const key = (a: Arc) => `${a.from}>${a.to}`
  const taken = prev && current ? `${prev}>${current}` : null
  const coming = next && current ? `${current}>${next}` : null
  const arcState = (a: Arc) => {
    const k = key(a)
    if (k === coming || RAIL_SHARED[coming ?? ''] === k) return 'is-next'
    if (k === taken || RAIL_SHARED[taken ?? ''] === k) return 'is-taken'
    return path.includes(a.from) && path.includes(a.to) && !(a.to === 'Fetch' && path[path.length - 1] !== a.from) ? 'is-path' : ''
  }
  const visited = current ? path.slice(0, Math.max(0, path.indexOf(current))) : []

  return (
    <svg className="fsm" viewBox="0 0 720 344" role="img" aria-label={`Main FSM (Figure 7.45). Current state: ${current ?? 'none'}.`}>
      <g className="fsm-arcs">
        <text className="fsm-reset" x={258} y={20}>Reset</text>
        <polyline className="fsm-arc is-static" points={poly([[300, 24], [322, 30]])} />
        {ARCS.map(a => {
          const s = arcState(a)
          return (
            <g key={key(a)} className={`fsm-edge ${s}`}>
              <polyline className="fsm-arc" points={poly(a.pts)} />
              {(a.to !== 'Fetch' || a.from === 'MemWB' || a.from === 'MemWrite') && <polygon className="fsm-head" points={head(a.pts)} />}
              {a.label && <text className="fsm-lbl" x={a.lx} y={a.ly} textAnchor="middle">{a.label}</text>}
            </g>
          )
        })}
      </g>
      {(Object.keys(POS) as McStateName[]).map(s => {
        const [x, y] = POS[s]
        const cls = s === current ? 'is-current' : s === next ? 'is-next' : visited.includes(s) ? 'is-visited' : path.includes(s) ? 'is-path' : ''
        return (
          <g key={s} className={`fsm-node ${cls}`}>
            <title>{tooltip(s)}</title>
            <rect x={x - W / 2} y={y - H / 2} width={W} height={H} rx={18} />
            <text className="fsm-num" x={x} y={y - 3} textAnchor="middle">S{STATES[s].num}</text>
            <text className="fsm-name" x={x} y={y + 11} textAnchor="middle">{s}</text>
          </g>
        )
      })}
    </svg>
  )
}
