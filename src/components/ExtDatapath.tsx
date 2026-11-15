import { useRef, useState } from 'react'
import { hex32 } from '../lib/riscv.ts'
import type { ExtSignals } from '../lib/cpuExt.ts'
import { EXT_ALU_OPS } from '../lib/cpuExt.ts'
import type { ExtWireDef, ExtWireId } from '../lib/datapathExt.ts'
import { EXT_BADGES, EXT_JUNCTIONS, EXT_WIRES } from '../lib/datapathExt.ts'
import type { DiagramProps, WireState } from '../lib/machine.ts'
import { compact } from '../lib/format.ts'

const RANK: Record<WireState, number> = { idle: 0, ignored: 1, done: 2, active: 3 }
const poly = (p: [number, number][]) => p.map(q => q.join(',')).join(' ')

function arrow(pts: [number, number][]): string {
  const [x2, y2] = pts[pts.length - 1]
  const [x1, y1] = pts[pts.length - 2]
  const len = Math.hypot(x2 - x1, y2 - y1) || 1
  const dx = (x2 - x1) / len
  const dy = (y2 - y1) / len
  const bx = x2 - dx * 8
  const by = y2 - dy * 8
  return `${x2},${y2} ${bx - dy * 4},${by + dx * 4} ${bx + dy * 4},${by - dx * 4}`
}

const CTRL_LABELS: { id: ExtWireId; x: number; y: number; short: string }[] = [
  { id: 'c_pcsrc', x: 512, y: 30, short: 'PCSrc' },
  { id: 'c_resultsrc', x: 497, y: 53, short: 'ResultSrc' },
  { id: 'c_memwrite', x: 497, y: 76, short: 'MemWrite' },
  { id: 'c_alucontrol', x: 497, y: 99, short: 'ALUControl' },
  { id: 'c_alusrc', x: 497, y: 122, short: 'ALUSrc' },
  { id: 'c_immsrc', x: 497, y: 145, short: 'ImmSrc' },
  { id: 'c_regwrite', x: 497, y: 168, short: 'RegWrite' },
]

const PC_IN = [305, 330, 355]
const RES_IN = [335, 360, 385, 410, 435]

/** Small "what changed" tags shown when showNew is on. */
const NEW_TAGS: { x: number; y: number; text: string; anchor?: 'start' | 'middle' | 'end' }[] = [
  { x: 80, y: 284, text: '3-input', anchor: 'middle' },
  { x: 1120, y: 470, text: '5-input', anchor: 'middle' },
  { x: 688, y: 455, text: 'ALU: 10 ops + flags', anchor: 'middle' },
  { x: 455, y: 214, text: 'branch logic', anchor: 'middle' },
  { x: 500, y: 568, text: '+ U-type', anchor: 'middle' },
]

export function ExtDatapath({ s, states, comps, flash, showNew = false }: DiagramProps<ExtSignals>) {
  const wrap = useRef<HTMLDivElement>(null)
  const [tip, setTip] = useState<{ w: ExtWireDef; x: number; y: number } | null>(null)

  const st = (id: ExtWireId): WireState => states[id] ?? 'idle'
  const on = (id: ExtWireId) => st(id) === 'active' || st(id) === 'done'
  const best = (ids: ExtWireId[]) => ids.reduce<WireState>((acc, id) => (RANK[st(id)] > RANK[acc] ? st(id) : acc), 'idle')
  const isNewComp = (id: string) => showNew && ['pcmux', 'resmux', 'alu', 'ctrl', 'ext'].includes(id)
  const cc = (id: string) => `comp ${comps.has(id) ? 'is-active' : ''} ${flash.has(id) ? 'is-flash' : ''} ${isNewComp(id) ? 'is-new' : ''}`

  const sorted = [...EXT_WIRES].sort((a, b) => RANK[st(a.id)] - RANK[st(b.id)])

  const move = (w: ExtWireDef) => (e: React.MouseEvent) => {
    const r = wrap.current?.getBoundingClientRect()
    if (!r) return
    setTip({ w, x: e.clientX - r.left, y: e.clientY - r.top })
  }

  const ctrlVal = (id: ExtWireId) => (s && st(id) !== 'idle' ? EXT_WIRES.find(w => w.id === id)!.value(s) : null)
  const aluOp = s && on('c_alucontrol') && !s.ALUControl.includes('x') ? EXT_ALU_OPS[s.ALUControl] : null

  const pcSel = s && on('c_pcsrc') ? parseInt(s.PCSrc, 2) : null
  const bSel = s && on('c_alusrc') && on('srcb') ? Number(s.ALUSrc) : null
  const rSel = s && on('c_resultsrc') && on('result') && !s.ResultSrc.includes('x') ? parseInt(s.ResultSrc, 2) : null

  return (
    <div className={`dp ${showNew ? 'dp--shownew' : ''}`} ref={wrap} onMouseLeave={() => setTip(null)}>
      <svg viewBox="8 0 1168 704" role="img" aria-label="Extended single-cycle RISC-V datapath">
        {/* ---------- wires ---------- */}
        <g className="wires">
          {showNew && EXT_WIRES.filter(w => w.isNew).map(w => (
            <polyline key={'n-' + w.id} className="wire-newglow" points={poly(w.pts)} />
          ))}
          {sorted.map(w => (
            <g key={w.id} className={`wire ${w.control ? 'wire--ctrl' : 'wire--data'} is-${st(w.id)}`}>
              <polyline className="wire-line" points={poly(w.pts)} />
              {st(w.id) === 'active' && <polyline className="wire-flow" points={poly(w.pts)} />}
              {w.id !== 'four' && <polygon className="wire-arrow" points={arrow(w.pts)} />}
            </g>
          ))}
          {EXT_JUNCTIONS.map((j, i) => {
            const b = best(j.wires)
            return <circle key={i} className={`junction is-${b}`} cx={j.x} cy={j.y} r={b === 'idle' || b === 'ignored' ? 3 : 3.6} />
          })}
        </g>

        {/* ---------- components ---------- */}
        <g className={cc('pcmux')}>
          <title>PC mux (3 inputs) — next PC: PC + 4 (00), PCTarget (01) or ALUResult for jalr (10)</title>
          <polygon className="shape" points="70,290 90,300 90,360 70,370" />
          {pcSel !== null && <line className="mux-sel" x1={70} y1={PC_IN[pcSel]} x2={90} y2={330} />}
          <text className="t-port t-port--xs" x={72} y={308}>00</text>
          <text className="t-port t-port--xs" x={72} y={333}>01</text>
          <text className="t-port t-port--xs" x={72} y={358}>10</text>
        </g>

        <g className={cc('pc')}>
          <title>PC register — holds the address of the current instruction. Updates on the clock edge.</title>
          <rect className="shape" x={140} y={295} width={26} height={70} rx={3} />
          <polyline className="clk" points="147,295 153,303 159,295" />
          <text className="t-clk" x={153} y={289} textAnchor="middle">CLK</text>
          <text className="t-name" x={153} y={338} textAnchor="middle">PC</text>
        </g>

        <g className={cc('im')}>
          <title>Instruction Memory — give it an address, it returns the 32-bit instruction stored there</title>
          <rect className="shape" x={225} y={285} width={90} height={145} rx={5} />
          <text className="t-port" x={232} y={334}>A</text>
          <text className="t-port" x={308} y={334} textAnchor="end">RD</text>
          <text className="t-name" x={270} y={368} textAnchor="middle">Instruction</text>
          <text className="t-name" x={270} y={383} textAnchor="middle">Memory</text>
          {s && on('instr') && (
            <g className="readout">
              <rect x={229} y={399} width={82} height={19} rx={4} />
              <text x={270} y={412.5} textAnchor="middle">{hex32(s.instr)}</text>
            </g>
          )}
        </g>

        <g className={cc('ctrl')}>
          <title>Control Unit — main decoder, ALU decoder and branch logic. Turns op, funct3, funct7 and the flags into control signals.</title>
          <rect className="shape shape--ctrl" x={420} y={20} width={70} height={180} rx={16} />
          <text className="t-name t-name--ctrl" x={455} y={46} textAnchor="middle">Control</text>
          <text className="t-name t-name--ctrl" x={455} y={61} textAnchor="middle">Unit</text>
          <text className="t-port" x={426} y={99}>op</text>
          <text className="t-port" x={426} y={124}>funct3</text>
          <text className="t-port" x={426} y={149}>funct7₅</text>
          <text className="t-port" x={426} y={179}>Flags</text>
        </g>

        <g className={cc('rf')}>
          <title>Register File — 32 registers. Two read ports (A1→RD1, A2→RD2) and one write port (A3, WD3, WE3).</title>
          <rect className="shape" x={430} y={285} width={140} height={145} rx={5} />
          <polyline className="clk" points="441,285 447,293 453,285" />
          <text className="t-clk" x={447} y={279} textAnchor="middle">CLK</text>
          <text className="t-port" x={520} y={300} textAnchor="middle">WE3</text>
          <text className="t-port" x={437} y={334}>A1</text>
          <text className="t-port" x={437} y={379}>A2</text>
          <text className="t-port" x={437} y={402}>A3</text>
          <text className="t-port" x={437} y={422}>WD3</text>
          <text className="t-port" x={563} y={334} textAnchor="end">RD1</text>
          <text className="t-port" x={563} y={379} textAnchor="end">RD2</text>
          <text className="t-name" x={506} y={358} textAnchor="middle">Register File</text>
          {s && on('i_a1') && <text className="t-val f-rs1" x={455} y={334}>x{s.a1}</text>}
          {s && on('i_a2') && <text className="t-val f-rs2" x={455} y={379}>x{s.a2}</text>}
          {s && on('i_a3') && <text className="t-val f-rd" x={455} y={402}>x{s.a3}</text>}
          {s && on('result') && <text className="t-val t-val--data" x={466} y={422}>{compact(s.result)}</text>}
        </g>

        <g className={cc('ext')}>
          <title>Extend — rebuilds the immediate (I, S, B, J or U layout) and extends it to 32 bits</title>
          <polygon className="shape" points="430,512 570,500 570,550 430,538" />
          <text className="t-name" x={500} y={530} textAnchor="middle">Extend</text>
        </g>

        <g className={cc('srcbmux')}>
          <title>SrcB mux — the ALU's second input: register RD2 (0) or the immediate (1)</title>
          <polygon className="shape" points="665,360 685,370 685,410 665,420" />
          {bSel !== null && <line className="mux-sel" x1={665} y1={bSel ? 405 : 375} x2={685} y2={390} />}
          <text className="t-port" x={671} y={378}>0</text>
          <text className="t-port" x={671} y={408}>1</text>
        </g>

        <g className={cc('alu')}>
          <title>ALU — 10 operations chosen by the 4-bit ALUControl; also outputs the N, Z, C, V flags</title>
          <polygon className="shape" points="740,300 800,330 800,390 740,420 740,372 752,360 740,348" />
          <text className="t-name" x={776} y={356} textAnchor="middle">ALU</text>
          {aluOp && <text className="t-op" x={776} y={372} textAnchor="middle">{aluOp.short}</text>}
        </g>

        <g className={cc('dm')}>
          <title>Data Memory — reads the word at address A; writes WD there on the clock edge if WE = 1</title>
          <rect className="shape" x={915} y={285} width={90} height={145} rx={5} />
          <polyline className="clk" points="926,285 932,293 938,285" />
          <text className="t-clk" x={932} y={279} textAnchor="middle">CLK</text>
          <text className="t-port" x={975} y={300} textAnchor="middle">WE</text>
          <text className="t-port" x={922} y={364}>A</text>
          <text className="t-port" x={998} y={364} textAnchor="end">RD</text>
          <text className="t-port" x={922} y={419}>WD</text>
          <text className="t-name" x={960} y={330} textAnchor="middle">Data</text>
          <text className="t-name" x={960} y={345} textAnchor="middle">Memory</text>
        </g>

        <g className={cc('resmux')}>
          <title>Result mux (5 inputs) — ALUResult 000, ReadData 001, PC + 4 010, PCTarget 011, ImmExt 100</title>
          <polygon className="shape" points="1110,320 1130,330 1130,440 1110,450" />
          {rSel !== null && <line className="mux-sel" x1={1110} y1={RES_IN[rSel]} x2={1130} y2={385} />}
          {['000', '001', '010', '011', '100'].map((t, i) => (
            <text key={t} className="t-port t-port--xxs" x={1111.5} y={RES_IN[i] + 2.5}>{t}</text>
          ))}
        </g>

        <g className={cc('addt')}>
          <title>Target adder — PC + ImmExt: the destination of a branch or jal, and the auipc result</title>
          <polygon className="shape" points="740,455 800,480 800,520 740,545 740,508 750,500 740,492" />
          <text className="t-plus" x={776} y={507} textAnchor="middle">+</text>
        </g>

        <g className={cc('add4')}>
          <title>+4 adder — the address of the next instruction in order</title>
          <polygon className="shape" points="245,530 300,555 300,595 245,620 245,583 255,575 245,567" />
          <text className="t-plus" x={279} y={582} textAnchor="middle">+</text>
          <text className="t-const" x={219} y={604} textAnchor="end">4</text>
        </g>

        {/* ---------- static labels ---------- */}
        <g className="labels">
          <text x={115} y={322} textAnchor="middle">PCNext</text>
          <text x={343} y={322} textAnchor="middle">Instr</text>
          <text x={708} y={323} textAnchor="middle">SrcA</text>
          <text x={712} y={383} textAnchor="middle">SrcB</text>
          <text x={806} y={376}>ALUResult</text>
          <text x={1012} y={352}>ReadData</text>
          <text x={690} y={434}>WriteData</text>
          <text x={578} y={518}>ImmExt</text>
          <text x={838} y={493}>PCTarget</text>
          <text x={337} y={568}>PCPlus4</text>
          <text x={1152} y={603} textAnchor="end">Result</text>
          <text className={`lbl-zero ${on('flags') ? 'is-on' : ''}`} x={831} y={336}>{s && on('flags') ? `NZCV = ${s.flags.n}${s.flags.z}${s.flags.c}${s.flags.v}` : 'Flags'}</text>
          <g className="bitlbl">
            <text x={377} y={91}>6:0</text>
            <text x={377} y={116}>14:12</text>
            <text x={377} y={141}>30</text>
            <text x={377} y={326}>19:15</text>
            <text x={377} y={371}>24:20</text>
            <text x={377} y={394}>11:7</text>
            <text x={377} y={521}>31:7</text>
          </g>
          {CTRL_LABELS.map(l => {
            const v = ctrlVal(l.id)
            return (
              <text key={l.id} className={`lbl-ctrl is-${st(l.id)}`} x={l.x} y={l.y}>
                {l.short}{v !== null && <tspan className="lbl-ctrl-v"> = {v}</tspan>}
              </text>
            )
          })}
        </g>

        {showNew && (
          <g className="newtags">
            {NEW_TAGS.map(t => {
              const w = t.text.length * 6.2 + 14
              const x0 = t.anchor === 'middle' ? t.x - w / 2 : t.anchor === 'end' ? t.x - w : t.x
              return (
                <g key={t.text}>
                  <rect x={x0} y={t.y - 10} width={w} height={16} rx={8} />
                  <text x={x0 + w / 2} y={t.y + 1.5} textAnchor="middle">{t.text}</text>
                </g>
              )
            })}
          </g>
        )}

        {/* ---------- value badges ---------- */}
        <g className="badges">
          {s && EXT_BADGES.map(b => {
            const state = best(b.wires)
            if (state !== 'active' && state !== 'done') return null
            const text = b.text(s)
            const w = text.length * 7.6 + 10
            return (
              <g key={b.id} className={`badge is-${state}`} transform={`translate(${b.x},${b.y})`}>
                <rect x={-w / 2} y={-9} width={w} height={18} rx={5} />
                <text y={4.2} textAnchor="middle">{text}</text>
              </g>
            )
          })}
        </g>

        {/* ---------- hover targets ---------- */}
        <g className="hits">
          {EXT_WIRES.map(w => (
            <polyline key={w.id} points={poly(w.pts)} onMouseMove={move(w)} onMouseLeave={() => setTip(null)} />
          ))}
        </g>
      </svg>

      {tip && (
        <div className={`tip ${tip.w.control ? 'tip--ctrl' : ''}`} style={{ left: Math.min(tip.x + 14, (wrap.current?.clientWidth ?? 600) - 290), top: tip.y + 16 }}>
          <div className="tip-name">{tip.w.name}</div>
          <div className="tip-desc">{tip.w.desc}</div>
          {s && st(tip.w.id) === 'idle' && <div className="tip-state">Not reached yet in this walkthrough.</div>}
          {s && st(tip.w.id) === 'ignored' && <div className="tip-state">Carries a value, but this instruction ignores it.</div>}
          {s && on(tip.w.id) && <div className="tip-val">{tip.w.value(s)}</div>}
        </div>
      )}
    </div>
  )
}
