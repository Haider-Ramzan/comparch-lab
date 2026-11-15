import { useRef, useState } from 'react'
import type { McCycle, McMachine } from '../../lib/multicycle.ts'
import { STATES } from '../../lib/multicycle.ts'
import { ALU_OPS } from '../../lib/cpu.ts'
import type { McCompId, McWireDef, McWireId } from '../../lib/datapathMc.ts'
import { MC_JUNCTIONS, MC_WIRES } from '../../lib/datapathMc.ts'
import type { WireState } from '../../lib/machine.ts'
import { compact, hex } from '../../lib/format.ts'
import { hex32 } from '../../lib/riscv.ts'

interface Props {
  c: McCycle | null
  states: Record<string, WireState>
  comps: Set<string>
  /** Storage elements that latch a value that matters at this clock edge. */
  flash: Set<string>
  /** Storage elements written at this edge whose new value is never used. */
  quiet: Set<string>
  /** Register contents to show inside the boxes (before or after the edge). */
  shown: McMachine | null
  edge: boolean
}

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

/** Control-signal labels, placed next to the hardware they steer. */
const CTRL_LABELS: { id: McWireId; x: number; y: number; anchor?: 'start' | 'end' | 'middle' }[] = [
  { id: 'c_pcwrite', x: 80, y: 33 },
  { id: 'c_adrsrc', x: 141, y: 53 },
  { id: 'c_memwrite', x: 236, y: 73 },
  { id: 'c_irwrite', x: 340, y: 93, anchor: 'end' },
  { id: 'c_irwrite2', x: 626, y: 205 },
  { id: 'c_regwrite', x: 496, y: 215 },
  { id: 'c_immsrc', x: 578, y: 462 },
  { id: 'c_alusrca', x: 698, y: 230, anchor: 'end' },
  { id: 'c_alusrcb', x: 698, y: 368, anchor: 'end' },
  { id: 'c_alucontrol', x: 790, y: 497, anchor: 'middle' },
  { id: 'c_resultsrc', x: 964, y: 120, anchor: 'end' },
]

/** A clocked register drawn as a box with its name and current contents inside. */
function Reg({ id, x, y, w = 56, h, name, value, en, cc, title, small }: {
  id: McCompId; x: number; y: number; w?: number; h: number; name: string; value: string | null; en?: boolean; cc: (id: McCompId) => string; title: string; small?: boolean
}) {
  return (
    <g className={cc(id)}>
      <title>{title}</title>
      <rect className="shape" x={x} y={y} width={w} height={h} rx={3} />
      <polyline className="clk" points={`${x + 4},${y + h} ${x + 9},${y + h - 6} ${x + 14},${y + h}`} />
      {en && <text className="t-en" x={x + w / 2} y={y + 9} textAnchor="middle">EN</text>}
      <text className="t-rname" x={x + w / 2} y={y + (en ? 20 : 13)} textAnchor="middle">{name}</text>
      {value !== null && <text className={`t-rval ${small ? 't-rval--sm' : ''}`} x={x + w / 2} y={y + h / 2 + (en ? 12 : 8)} textAnchor="middle">{value}</text>}
    </g>
  )
}

export function McDatapath({ c, states, comps, flash, quiet, shown, edge }: Props) {
  const wrap = useRef<HTMLDivElement>(null)
  const [tip, setTip] = useState<{ w: McWireDef; x: number; y: number } | null>(null)

  const st = (id: McWireId): WireState => states[id] ?? 'idle'
  const on = (id: McWireId) => st(id) === 'active' || st(id) === 'done'
  const best = (ids: McWireId[]) => ids.reduce<WireState>((acc, id) => (RANK[st(id)] > RANK[acc] ? st(id) : acc), 'idle')
  const cc = (id: McCompId) => `comp ${comps.has(id) ? 'is-active' : ''} ${flash.has(id) ? 'is-flash' : ''} ${quiet.has(id) ? 'is-quiet' : ''}`
  const sorted = [...MC_WIRES].sort((a, b) => RANK[st(a.id)] - RANK[st(b.id)])

  const move = (w: McWireDef) => (e: React.MouseEvent) => {
    const r = wrap.current?.getBoundingClientRect()
    if (!r) return
    setTip({ w, x: e.clientX - r.left, y: e.clientY - r.top })
  }

  const ctrlVal = (id: McWireId) => (c && st(id) !== 'idle' ? MC_WIRES.find(w => w.id === id)!.value(c) : null)
  const aluOp = c && on('c_alucontrol') ? ALU_OPS[c.ALUControl] : null
  const sel = (bits: string | undefined, wire: McWireId) => (c && bits !== undefined && on(wire) && !bits.includes('x') ? parseInt(bits, 2) : null)
  const aSel = sel(c?.ctrl.ALUSrcA, 'srca')
  const bSel = sel(c?.ctrl.ALUSrcB, 'srcb')
  const rSel = sel(c?.ctrl.ResultSrc, 'result')
  const adrSel = sel(c?.ctrl.AdrSrc, 'adr')
  const m = shown
  const v = (n: number) => compact(n)

  const badges: { id: string; wires: McWireId[]; x: number; y: number; text: string }[] = c ? [
    { id: 'pc', wires: ['pc_srca', 'pc_old', 'pc_adr'], x: 200, y: 250, text: hex(c.before.pc) },
    { id: 'srca', wires: ['srca'], x: 740, y: 309, text: v(c.srcA) },
    { id: 'srcb', wires: ['srcb'], x: 740, y: 434, text: v(c.srcB) },
    { id: 'immext', wires: ['immext'], x: 616, y: 520, text: v(c.immExt) },
    { id: 'alur', wires: ['alu_out', 'alu_res'], x: 840, y: 425, text: v(c.aluResult) },
    { id: 'data', wires: ['data_res'], x: 760, y: 570, text: v(c.before.data) },
    { id: 'result', wires: ['result', 'res_wd3', 'res_adr', 'res_pc'], x: 988, y: 520, text: v(c.result) },
    { id: 'wd', wires: ['wd_mem'], x: 280, y: 610, text: v(c.before.writeData) },
  ] : []

  return (
    <div className="dp" ref={wrap} onMouseLeave={() => setTip(null)}>
      <svg viewBox="0 0 1020 670" role="img" aria-label="Multicycle RISC-V processor: datapath and control unit (Figure 7.27)">
        {/* ---------- wires ---------- */}
        <g className="wires">
          {sorted.map(w => (
            <g key={w.id} className={`wire ${w.control ? 'wire--ctrl' : 'wire--data'} is-${st(w.id)}`}>
              <polyline className="wire-line" points={poly(w.pts)} />
              {st(w.id) === 'active' && <polyline className="wire-flow" points={poly(w.pts)} />}
              {w.id !== 'four' && <polygon className="wire-arrow" points={arrow(w.pts)} />}
            </g>
          ))}
          {MC_JUNCTIONS.map((j, i) => {
            const s = best(j.wires)
            return <circle key={i} className={`junction is-${s}`} cx={j.x} cy={j.y} r={s === 'idle' || s === 'ignored' ? 3 : 3.6} />
          })}
        </g>

        {/* ---------- control unit (Figure 7.28) ---------- */}
        <g className={cc('ctrl')}>
          <title>Control Unit — the Main FSM, the ALU Decoder and the Instruction Decoder (Figure 7.28)</title>
          <rect className="shape shape--ctrl" x={400} y={18} width={450} height={157} rx={14} />
          <text className="t-name t-name--ctrl" x={412} y={34}>Control Unit</text>
          <rect className="sub" x={412} y={42} width={228} height={121} rx={8} />
          <text className="sub-t" x={420} y={56}>Main FSM</text>
          {c ? (
            <>
              <text className="fsm-big" x={526} y={98} textAnchor="middle">S{c.def.num}: {c.state}</text>
              <text className="fsm-rt" x={526} y={118} textAnchor="middle">
                {STATES[c.state].rt.split('; ').map((part, i) => <tspan key={i} x={526} dy={i ? 13 : 0}>{part}</tspan>)}
              </text>
              {edge && c.next && <text className="fsm-next" x={526} y={152} textAnchor="middle">next → S{STATES[c.next].num}: {c.next}</text>}
            </>
          ) : <text className="fsm-rt" x={526} y={104} textAnchor="middle">stopped</text>}
          <rect className="sub" x={652} y={42} width={88} height={52} rx={8} />
          <text className="sub-t" x={660} y={56}>Instr Decoder</text>
          <text className="sub-v" x={660} y={76}>op → ImmSrc</text>
          {c && <text className="sub-v sub-v--on" x={660} y={89}>ImmSrc = {c.ImmSrc}</text>}
          <rect className="sub" x={752} y={42} width={86} height={52} rx={8} />
          <text className="sub-t" x={760} y={56}>PCWrite</text>
          <text className="sub-v" x={760} y={74}>PCUpdate +</text>
          <text className="sub-v" x={760} y={86}>Branch · Zero</text>
          <rect className="sub" x={652} y={104} width={186} height={59} rx={8} />
          <text className="sub-t" x={660} y={118}>ALU Decoder</text>
          <text className="sub-v" x={660} y={136}>ALUOp, funct3, funct7₅, op₅</text>
          {c && <text className="sub-v sub-v--on" x={660} y={153}>ALUOp {c.ctrl.ALUOp} → ALUControl {c.ALUControl}</text>}
          <text className="t-port" x={404} y={129}>op</text>
          <text className="t-port" x={404} y={149}>funct3</text>
          <text className="t-port" x={404} y={169}>funct7₅</text>
          <text className="t-port" x={830} y={170} textAnchor="end">Zero</text>
        </g>

        {/* ---------- PC ---------- */}
        <Reg id="pc" x={52} y={335} w={44} h={70} name="PC" value={m ? hex(m.pc) : null} en cc={cc} title="PC — the address of the next instruction to fetch. Loads Result when PCWrite = 1." />

        {/* ---------- address mux ---------- */}
        <g className={cc('adrmux')}>
          <title>Adr mux — the memory address: PC (0) or Result (1)</title>
          <polygon className="shape" points="125,335 145,345 145,405 125,415" />
          {adrSel !== null && <line className="mux-sel" x1={125} y1={adrSel ? 400 : 350} x2={145} y2={375} />}
          <text className="t-port" x={130} y={354}>0</text>
          <text className="t-port" x={130} y={404}>1</text>
        </g>

        {/* ---------- memory ---------- */}
        <g className={cc('mem')}>
          <title>Instr / Data Memory — one memory for both. Reads the word at A; writes WD there on the clock edge when WE = 1.</title>
          <rect className="shape" x={175} y={305} width={110} height={165} rx={5} />
          <text className="t-port" x={230} y={320} textAnchor="middle">WE</text>
          <text className="t-port" x={181} y={379}>A</text>
          <text className="t-port" x={279} y={379} textAnchor="end">RD</text>
          <text className="t-port" x={181} y={444}>WD</text>
          <text className="t-name" x={230} y={343} textAnchor="middle">Instr / Data</text>
          <text className="t-name" x={230} y={358} textAnchor="middle">Memory</text>
          {c && on('adr') && (
            <g className="readout">
              <rect x={181} y={398} width={98} height={34} rx={4} />
              <text x={230} y={411} textAnchor="middle">[{hex(c.adr & ~3)}]</text>
              <text x={230} y={426} textAnchor="middle">{st('c_memwrite') !== 'idle' && c.ctrl.MemWrite === '1' ? `← ${hex32(c.before.writeData)}` : hex32(c.readData)}</text>
            </g>
          )}
        </g>

        {/* ---------- IR and Data ---------- */}
        <Reg id="ir" x={318} y={305} h={70} name="IR (Instr)" value={m ? hex32(m.ir).slice(2) : null} en small cc={cc} title="Instruction register — holds the instruction for all of its cycles. Loads ReadData when IRWrite = 1." />
        <Reg id="datareg" x={318} y={410} h={60} name="Data" value={m ? v(m.data) : null} cc={cc} title="Data — the word read from memory, captured on every clock edge (no enable)." />

        {/* ---------- register file ---------- */}
        <g className={cc('rf')}>
          <title>Register File — two read ports (A1 → RD1, A2 → RD2) and one write port (A3, WD3, written when WE3 = RegWrite = 1)</title>
          <rect className="shape" x={420} y={305} width={140} height={150} rx={5} />
          <text className="t-port" x={490} y={320} textAnchor="middle">WE3</text>
          <text className="t-port" x={426} y={344}>A1</text>
          <text className="t-port" x={426} y={394}>A2</text>
          <text className="t-port" x={426} y={416}>A3</text>
          <text className="t-port" x={426} y={441}>WD3</text>
          <text className="t-port" x={554} y={344} textAnchor="end">RD1</text>
          <text className="t-port" x={554} y={394} textAnchor="end">RD2</text>
          <text className="t-name" x={490} y={370} textAnchor="middle">Register File</text>
          {c && on('i_a1') && <text className="t-val f-rs1" x={446} y={344}>x{c.rs1}</text>}
          {c && on('i_a2') && <text className="t-val f-rs2" x={446} y={394}>x{c.rs2}</text>}
          {c && on('i_a3') && <text className="t-val f-rd" x={446} y={416}>x{c.rd}</text>}
          {c && on('rd1') && <text className="t-val t-val--data" x={528} y={344} textAnchor="end">{v(c.rd1)}</text>}
          {c && on('rd2') && <text className="t-val t-val--data" x={528} y={394} textAnchor="end">{v(c.rd2)}</text>}
          {c && on('res_wd3') && <text className="t-val t-val--data" x={458} y={441}>{v(c.result)}</text>}
        </g>

        <g className={cc('ext')}>
          <title>Extend — rebuilds the immediate (layout chosen by ImmSrc) and sign-extends it to 32 bits</title>
          <polygon className="shape" points="420,492 560,480 560,530 420,518" />
          <text className="t-name" x={490} y={510} textAnchor="middle">Extend</text>
        </g>

        {/* ---------- OldPC, A, WriteData ---------- */}
        <Reg id="oldpc" x={592} y={275} h={40} name="OldPC" value={m ? hex(m.oldPC) : null} en cc={cc} title="OldPC — the PC of the current instruction, saved in Fetch (enabled by IRWrite)." />
        <Reg id="areg" x={592} y={322} h={36} name="A" value={m ? v(m.a) : null} cc={cc} title="A — RD1 (rs1), captured on every clock edge." />
        <Reg id="wdreg" x={592} y={372} h={36} name="WriteData" value={m ? v(m.writeData) : null} cc={cc} title="WriteData — RD2 (rs2), captured on every clock edge." />

        {/* ---------- SrcA / SrcB muxes ---------- */}
        <g className={cc('srcamux')}>
          <title>SrcA mux — PC (00), OldPC (01) or A (10)</title>
          <polygon className="shape" points="700,232 720,242 720,348 700,358" />
          {aSel !== null && <line className="mux-sel" x1={700} y1={[250, 295, 340][aSel] ?? 250} x2={720} y2={295} />}
          <text className="t-port t-port--xs" x={703} y={253}>00</text>
          <text className="t-port t-port--xs" x={703} y={298}>01</text>
          <text className="t-port t-port--xs" x={703} y={343}>10</text>
        </g>
        <g className={cc('srcbmux')}>
          <title>SrcB mux — WriteData (00), ImmExt (01) or 4 (10)</title>
          <polygon className="shape" points="700,372 720,382 720,458 700,468" />
          {bSel !== null && <line className="mux-sel" x1={700} y1={[390, 420, 450][bSel] ?? 390} x2={720} y2={420} />}
          <text className="t-port t-port--xs" x={703} y={393}>00</text>
          <text className="t-port t-port--xs" x={703} y={423}>01</text>
          <text className="t-port t-port--xs" x={703} y={453}>10</text>
        </g>

        <g className={cc('alu')}>
          <title>ALU — the only adder: add, subtract, AND, OR or set-less-than, chosen by ALUControl</title>
          <polygon className="shape" points="760,265 820,295 820,445 760,475 760,382 772,370 760,358" />
          <text className="t-name" x={796} y={366} textAnchor="middle">ALU</text>
          {aluOp && <text className="t-op" x={796} y={382} textAnchor="middle">{aluOp.name === 'set less than' ? 'slt' : aluOp.name === 'subtract' ? 'sub' : aluOp.name}</text>}
        </g>

        <Reg id="aluout" x={860} y={350} h={40} name="ALUOut" value={m ? v(m.aluOut) : null} cc={cc} title="ALUOut — the ALU result, captured on every clock edge (no enable)." />

        <g className={cc('resmux')}>
          <title>Result mux — ALUOut (00), Data (01) or ALUResult (10)</title>
          <polygon className="shape" points="960,352 980,362 980,438 960,448" />
          {rSel !== null && <line className="mux-sel" x1={960} y1={[370, 400, 430][rSel] ?? 370} x2={980} y2={400} />}
          <text className="t-port t-port--xs" x={963} y={373}>00</text>
          <text className="t-port t-port--xs" x={963} y={403}>01</text>
          <text className="t-port t-port--xs" x={963} y={433}>10</text>
        </g>

        {/* ---------- static labels ---------- */}
        <g className="labels">
          <text x={150} y={369}>Adr</text>
          <text x={304} y={400}>ReadData</text>
          <text x={740} y={287} textAnchor="middle">SrcA</text>
          <text x={740} y={412} textAnchor="middle">SrcB</text>
          <text x={578} y={498}>ImmExt</text>
          <text x={846} y={472}>ALUResult</text>
          <text x={998} y={642} textAnchor="end">Result</text>
          <text x={36} y={642}>PCNext</text>
          <text x={200} y={603}>WriteData</text>
          <text className="t-const" x={678} y={455} textAnchor="end">4</text>
          <text className={`lbl-zero ${on('zero') ? 'is-on' : ''}`} x={842} y={250}>{c && on('zero') ? `Zero = ${c.zero}` : 'Zero'}</text>
          <g className="bitlbl">
            <text x={388} y={121} textAnchor="end">6:0</text>
            <text x={388} y={141} textAnchor="end">14:12</text>
            <text x={388} y={161} textAnchor="end">30</text>
            <text x={396} y={335}>19:15</text>
            <text x={396} y={385}>24:20</text>
            <text x={396} y={408}>11:7</text>
            <text x={396} y={499}>31:7</text>
          </g>
          {CTRL_LABELS.map(l => {
            const w = MC_WIRES.find(x => x.id === l.id)!
            const val = ctrlVal(l.id)
            return (
              <text key={l.id} className={`lbl-ctrl is-${st(l.id)}`} x={l.x} y={l.y} textAnchor={l.anchor ?? 'start'}>
                {w.name}{val !== null && <tspan className="lbl-ctrl-v"> = {val}</tspan>}
              </text>
            )
          })}
        </g>

        {/* ---------- value badges ---------- */}
        <g className="badges badges--sm">
          {badges.map(bd => {
            const s = best(bd.wires)
            if (s !== 'active' && s !== 'done') return null
            const w = bd.text.length * 6.9 + 10
            return (
              <g key={bd.id} className={`badge is-${s}`} transform={`translate(${bd.x},${bd.y})`}>
                <rect x={-w / 2} y={-8.5} width={w} height={17} rx={5} />
                <text y={4} textAnchor="middle">{bd.text}</text>
              </g>
            )
          })}
        </g>

        {/* ---------- hover targets ---------- */}
        <g className="hits">
          {MC_WIRES.map(w => <polyline key={w.id} points={poly(w.pts)} onMouseMove={move(w)} onMouseLeave={() => setTip(null)} />)}
        </g>
      </svg>

      {tip && (
        <div className={`tip ${tip.w.control ? 'tip--ctrl' : ''}`} style={{ left: Math.min(tip.x + 14, (wrap.current?.clientWidth ?? 600) - 290), top: tip.y + 16 }}>
          <div className="tip-name">{tip.w.name}</div>
          <div className="tip-desc">{tip.w.desc}</div>
          {c && st(tip.w.id) === 'idle' && <div className="tip-state">Not used in this state{tip.w.control ? '' : ` — it still carries ${tip.w.value(c).split('  ')[0]}`}.</div>}
          {c && on(tip.w.id) && <div className="tip-val">{tip.w.value(c)}</div>}
        </div>
      )}
    </div>
  )
}
