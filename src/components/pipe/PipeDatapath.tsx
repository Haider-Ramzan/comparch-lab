import type { ReactNode } from 'react'
import type { PipeCycle, PipeMachine, StageName, Tag } from '../../lib/pipeline.ts'
import { STAGE_TITLE } from '../../lib/pipeline.ts'
import { compact } from '../../lib/format.ts'

/**
 * The pipelined processor with full hazard handling, drawn after the course's figure (Figure 7.61 as it
 * appears in the lecture slides): Control Unit beside the register file, Extend below it, the Branch /
 * Zero / Jump gates at the top with PCSrcE running back to the PC mux, and the Hazard Unit along the
 * bottom with every input and output as a vertical line.
 *
 * Data wires take the colour of the instruction in their stage (when it uses them); control wires are blue.
 * View box 1040 × 660. Pipeline registers: IF/ID x = 195, ID/EX 498, EX/MEM 745, MEM/WB 900.
 */

type Pt = [number, number]
export const instrColor = (t: Tag | null) => (t && t.inProgram ? `var(--i${t.seq % 5})` : null)

interface Props {
  s: PipeMachine
  c: PipeCycle
  /** Short assembly text for an instruction, by tag. */
  label: (t: Tag) => string
}

const REG = { D: 195, E: 498, M: 745, W: 900 } as const
const RW = 15
const bin = (v: number, n: number) => v.toString(2).padStart(n, '0')
const poly = (p: Pt[]) => p.map(q => q.join(',')).join(' ')

export function PipeDatapath({ s, c, label }: Props) {
  const st = c.stages
  const col = (k: StageName) => instrColor(st[k])
  const h = c.hazard
  const e = s.e, m = s.m, w = s.w

  // ---------- drawing helpers
  /** A data wire, in the colour of its stage's instruction when `on`. */
  const D = (pts: Pt[], stage: StageName, on = true, title?: string) => {
    const color = on ? col(stage) : null
    return (
      <g className={`pw ${color ? 'is-on' : ''}`} style={color ? ({ ['--ic' as string]: color }) : undefined}>
        {title && <title>{title}</title>}
        <polyline points={poly(pts)} />
      </g>
    )
  }
  /** A control wire: blue, bold when its stage holds an instruction and the value is not 0. */
  const C = (pts: Pt[], stage: StageName, v: number, title: string) => (
    <g className={`pcw ${col(stage) && v ? 'is-on' : ''}`}>
      <title>{title}</title>
      <polyline points={poly(pts)} />
    </g>
  )
  const Dot = ({ x, y, stage, on = true }: { x: number; y: number; stage: StageName; on?: boolean }) => {
    const color = on ? col(stage) : null
    return <circle className={`pdot ${color ? 'is-on' : ''}`} style={color ? ({ ['--ic' as string]: color }) : undefined} cx={x} cy={y} r={2.6} />
  }
  /** A signal name as in the figure, with its value after it while the stage is busy. */
  const N = ({ x, y, name, stage, v, anchor = 'start', on = true, reg }: { x: number; y: number; name: string; stage: StageName; v?: number; anchor?: 'start' | 'middle' | 'end'; on?: boolean; reg?: boolean }) => {
    const color = on ? col(stage) : null
    return (
      <text className="pname" x={x} y={y} textAnchor={anchor}>
        {name}
        {color && v !== undefined && <tspan className="pval" style={{ ['--ic' as string]: color }}> {reg ? `x${v}` : compact(v >>> 0)}</tspan>}
      </text>
    )
  }
  /** A control signal name with its value. */
  const CN = ({ x, y, name, sub, v, n, stage }: { x: number; y: number; name: string; sub?: string; v: number; n: number; stage: StageName }) => (
    <text className="pctl" x={x} y={y}>
      {name}{sub && <tspan className="psub" dy={2}>{sub}</tspan>}
      <tspan className={`pctl-v ${col(stage) ? '' : 'is-off'}`} dy={sub ? -2 : 0}> {bin(v, n)}</tspan>
    </text>
  )
  const Part = ({ stage, on = true, title, children }: { stage: StageName; on?: boolean; title?: string; children: ReactNode }) => {
    const color = on ? col(stage) : null
    return (
      <g className={`pbox ${color ? 'is-on' : ''}`} style={color ? ({ ['--ic' as string]: color }) : undefined}>
        {title && <title>{title}</title>}
        {children}
      </g>
    )
  }
  const Mux = ({ x, y, n, stage, sel, on = true, labels, title }: { x: number; y: number; n: number; stage: StageName; sel: number; on?: boolean; labels: string[]; title: string }) => {
    const hh = n === 2 ? 32 : 36
    const step = n === 2 ? 14 : 10
    const color = on ? col(stage) : null
    return (
      <g className={`pbox ${color ? 'is-on' : ''}`} style={color ? ({ ['--ic' as string]: color }) : undefined}>
        <title>{title}</title>
        <polygon points={`${x},${y} ${x + 17},${y + 6} ${x + 17},${y + hh - 6} ${x},${y + hh}`} />
        {labels.map((l, i) => <text key={i} className="pport" x={x + 2.5} y={y + 10 + i * step}>{l}</text>)}
        {color && <line className="mux-sel" x1={x + 2} y1={y + 7 + sel * step} x2={x + 15} y2={y + hh / 2} />}
      </g>
    )
  }
  /** Clock triangle and "CLK" above a clocked element. */
  const Clk = ({ x, y }: { x: number; y: number }) => (
    <g className="pclkg"><text x={x} y={y - 9} textAnchor="middle">CLK</text><polyline points={`${x - 5},${y} ${x},${y + 6} ${x + 5},${y}`} /></g>
  )
  /** Hazard Unit line (input or output), blue and bold when the output is asserted. */
  const HZ = (pts: Pt[], name: string, v: number, out: boolean, lx: number) => (
    <g className={`phz ${out ? 'is-out' : 'is-in'} ${out && v ? 'is-on' : ''}`}>
      <title>{`${name} = ${name.startsWith('Forward') ? bin(v, 2) : v}`}</title>
      <polyline points={poly(pts)} />
      {out && <text transform={`translate(${lx} 600) rotate(-90)`}>{name} <tspan className="phz-v">{name.startsWith('Forward') ? bin(v, 2) : v}</tspan></text>}
    </g>
  )

  // ---------- what is in use
  const realF = !!col('F'), realE = !!col('E'), realM = !!col('M'), realW = !!col('W')
  const usesMem = m.MemWriteM === 1 || m.ResultSrcM === 1
  const fwdM = h.ForwardAE === 2 || h.ForwardBE === 2
  const fwdW = h.ForwardAE === 1 || h.ForwardBE === 1
  const ctlD = c.ctrlD
  const branchOrJump = !!(e.ctrl.Branch || e.ctrl.Jump)

  // control band rows (y positions as in the figure)
  const rows = [
    { name: 'RegWrite', y: 78, n: 1, d: ctlD.RegWrite, e: e.ctrl.RegWrite, m: m.RegWriteM, w: w.RegWriteW },
    { name: 'ResultSrc', sub: '1:0', y: 95, n: 2, d: ctlD.ResultSrc, e: e.ctrl.ResultSrc, m: m.ResultSrcM, w: w.ResultSrcW },
    { name: 'MemWrite', y: 112, n: 1, d: ctlD.MemWrite, e: e.ctrl.MemWrite, m: m.MemWriteM },
    { name: 'Jump', y: 128, n: 1, d: ctlD.Jump, e: e.ctrl.Jump },
    { name: 'Branch', y: 145, n: 1, d: ctlD.Branch, e: e.ctrl.Branch },
    { name: 'ALUControl', sub: '2:0', y: 161, n: 3, d: ctlD.ALUControl, e: e.ctrl.ALUControl },
    { name: 'ALUSrc', y: 178, n: 1, d: ctlD.ALUSrc, e: e.ctrl.ALUSrc },
  ]

  return (
    <svg className="pipe-svg" viewBox="0 0 1040 660" role="img" aria-label={`Pipelined datapath in cycle ${c.cycle}: ${(['F', 'D', 'E', 'M', 'W'] as StageName[]).map(k => `${STAGE_TITLE[k]} ${st[k]?.inProgram ? label(st[k]!) : 'empty'}`).join('; ')}`}>
      {/* ================= top: Branch / Zero / Jump → PCSrcE, and RegWriteW back to the register file */}
      {C([[588, 35], [45, 35], [45, 241]], 'E', c.PCSrcE, `PCSrcE = ${c.PCSrcE}`)}
      <text className={`pctl ${c.PCSrcE ? 'is-hot' : ''}`} x={540} y={31}>PCSrcE <tspan className="pctl-v">{c.PCSrcE}</tspan></text>
      <g className={`pbox ${realE ? 'is-on' : ''}`} style={realE ? ({ ['--ic' as string]: col('E') }) : undefined}>
        <title>{`PCSrcE = (BranchE AND ZeroE) OR JumpE = (${e.ctrl.Branch} AND ${c.ZeroE}) OR ${e.ctrl.Jump} = ${c.PCSrcE}`}</title>
        <path d="M635,26 h-12 a9,9 0 0 0 0,18 h12 z" />
        <path d="M608,24 q-6,11 0,22 q-14,0 -20,-11 q6,-11 20,-11 z" />
      </g>
      {C([[614, 35], [605, 35]], 'E', e.ctrl.Branch & c.ZeroE, 'BranchE AND ZeroE')}
      {C([[REG.E + RW, 145], [648, 145], [648, 40], [635, 40]], 'E', e.ctrl.Branch, `BranchE = ${e.ctrl.Branch}`)}
      {C([[REG.E + RW, 128], [611, 128], [611, 42], [606, 42]], 'E', e.ctrl.Jump, `JumpE = ${e.ctrl.Jump}`)}
      {D([[738, 242], [741, 242], [741, 30], [635, 30]], 'E', !!e.ctrl.Branch, `ZeroE = ${c.ZeroE}`)}
      <N x={700} y={26} name="ZeroE" stage="E" v={c.ZeroE} on={!!e.ctrl.Branch} />
      {C([[REG.W + RW, 78], [1025, 78], [1025, 12], [340, 12], [340, 215], [300, 215], [300, 230]], 'W', w.RegWriteW, `RegWriteW = ${w.RegWriteW}`)}

      {/* ================= Fetch */}
      <Mux x={38} y={238} n={2} stage="F" sel={c.PCSrcE} labels={['0', '1']} on={realF || !!c.PCSrcE} title={`PC mux: PCF' = ${c.PCSrcE ? 'PCTargetE' : 'PCPlus4F'} = ${compact(c.PCFnext)}`} />
      {D([[55, 254], [80, 254]], 'F', true, `PCF' = ${compact(c.PCFnext)}`)}
      <Clk x={88} y={240} />
      <Part stage="F" title={`PC register = ${compact(c.PCF)}`}><rect x={80} y={240} width={16} height={36} rx={1} /></Part>
      <text className="pport" x={88} y={272} textAnchor="middle">EN</text>
      <circle className="pbubble" cx={88} cy={279} r={3} />
      <N x={60} y={250} name="PCF'" stage="F" />
      {D([[96, 258], [120, 258]], 'F', true, `PCF = ${compact(c.PCF)}`)}
      <N x={99} y={253} name="PCF" stage="F" v={c.PCF} />
      <Dot x={108} y={258} stage="F" />
      <Part stage="F" title={`Instruction memory: InstrF = ${compact(c.InstrF)}`}>
        <rect x={120} y={245} width={65} height={85} />
        <text className="pport" x={124} y={262}>A</text><text className="pport" x={181} y={262} textAnchor="end">RD</text>
        <text className="ptitle" x={152} y={290} textAnchor="middle">Instruction</text><text className="ptitle" x={152} y={302} textAnchor="middle">Memory</text>
      </Part>
      {D([[185, 258], [REG.D, 258]], 'F', true, `InstrF = ${compact(c.InstrF)}`)}
      {D([[108, 258], [108, 349], [REG.D, 349]], 'F', true, `PCF = ${compact(c.PCF)}`)}
      {D([[108, 370], [130, 370]], 'F')}
      <Dot x={108} y={349} stage="F" />
      <Part stage="F" title={`PCPlus4F = PCF + 4 = ${compact(c.PCPlus4F)}`}>
        <polygon points="130,358 165,370 165,392 130,404 130,386 136,381 130,376" />
        <text className="pplus" x={152} y={386} textAnchor="middle">+</text>
      </Part>
      <text className="pconst" x={118} y={396} textAnchor="end">4</text>
      {D([[121, 392], [130, 392]], 'F')}
      {D([[165, 381], [178, 381], [178, 455], [REG.D, 455]], 'F', true, `PCPlus4F = ${compact(c.PCPlus4F)}`)}
      {D([[178, 455], [178, 462], [30, 462], [30, 249], [38, 249]], 'F', !c.PCSrcE, 'PCPlus4F → PC mux input 0')}
      <Dot x={178} y={455} stage="F" on={!c.PCSrcE} />
      <N x={36} y={476} name="PCPlus4F" stage="F" v={c.PCPlus4F} />
      {D([[700, 353], [725, 353], [725, 487], [20, 487], [20, 263], [38, 263]], 'E', !!c.PCSrcE, `PCTargetE = ${compact(c.PCTargetE)}`)}
      <N x={660} y={483} name="PCTargetE" stage="E" v={c.PCTargetE} on={branchOrJump} />

      {/* ================= Decode */}
      {D([[REG.D + RW, 258], [262, 258]], 'D', true, `InstrD = ${compact(c.InstrD)}`)}
      <N x={225} y={253} name="InstrD" stage="D" />
      {D([[262, 148], [262, 425]], 'D')}
      {([[155, '6:0'], [170, '14:12'], [187, '30']] as const).map(([y, t]) => <g key={y}>{D([[262, y], [285, y]], 'D')}<text className="pport" x={264} y={y - 2}>{t}</text></g>)}
      <Part stage="D" title={`Control unit: ${c.rowD ?? 'no instruction (all signals 0)'}`}>
        <rect x={285} y={68} width={45} height={138} rx={8} />
        <text className="ptitle ptitle--ctrl" x={307} y={85} textAnchor="middle">Control</text><text className="ptitle ptitle--ctrl" x={307} y={97} textAnchor="middle">Unit</text>
        <text className="pport" x={288} y={158}>op</text><text className="pport" x={288} y={173}>funct3</text><text className="pport" x={288} y={190}>funct7₅</text>
      </Part>
      {/* ImmSrcD round the register file down to Extend */}
      {C([[330, 195], [408, 195], [408, 340], [335, 340], [335, 413]], 'D', ctlD.ImmSrc || 1, `ImmSrcD = ${bin(ctlD.ImmSrc, 2)}`)}
      <CN x={337} y={192} name="ImmSrcD" sub="1:0" v={ctlD.ImmSrc} n={2} stage="D" />
      {D([[262, 250], [285, 250]], 'D', true, `A1 = Rs1D = x${c.Rs1D}`)}
      {D([[262, 282], [285, 282]], 'D', true, `A2 = Rs2D = x${c.Rs2D}`)}
      <text className="pport" x={264} y={247}>19:15</text><text className="pport" x={264} y={279}>24:20</text>
      <Clk x={300} y={230} />
      <Part stage="D" title={`Register file: RD1 = x${c.Rs1D} = ${compact(c.RD1)}, RD2 = x${c.Rs2D} = ${compact(c.RD2)}`}>
        <rect x={285} y={230} width={115} height={100} />
        <text className="pport" x={312} y={242}>WE3</text>
        <text className="pport" x={289} y={253}>A1</text><text className="pport" x={289} y={285}>A2</text><text className="pport" x={289} y={301}>A3</text><text className="pport" x={289} y={318}>WD3</text>
        <text className="pport" x={396} y={253} textAnchor="end">RD1</text><text className="pport" x={396} y={285} textAnchor="end">RD2</text>
        <text className="ptitle" x={360} y={312} textAnchor="middle">Register</text><text className="ptitle" x={360} y={324} textAnchor="middle">File</text>
      </Part>
      {D([[400, 250], [REG.E, 250]], 'D', true, `RD1 = ${compact(c.RD1)}`)}
      {D([[400, 282], [REG.E, 282]], 'D', true, `RD2 = ${compact(c.RD2)}`)}
      <N x={412} y={246} name="RD1" stage="D" v={c.RD1} />
      <N x={412} y={278} name="RD2" stage="D" v={c.RD2} />
      {D([[REG.D + RW, 349], [REG.E, 349]], 'D', true, 'PCD')}
      <N x={410} y={345} name="PCD" stage="D" v={s.d.PCD} />
      {D([[262, 358], [REG.E, 358]], 'D', true, `Rs1D = x${c.Rs1D}`)}
      {D([[262, 374], [REG.E, 374]], 'D', true, `Rs2D = x${c.Rs2D}`)}
      {D([[262, 390], [REG.E, 390]], 'D', true, `RdD = x${c.RdD}`)}
      <text className="pport" x={264} y={355}>19:15</text><text className="pport" x={264} y={371}>24:20</text><text className="pport" x={264} y={387}>11:7</text>
      <N x={450} y={355} name="Rs1D" stage="D" v={c.Rs1D} reg />
      <N x={455} y={371} name="Rs2D" stage="D" v={c.Rs2D} reg />
      <N x={455} y={387} name="RdD" stage="D" v={c.RdD} reg />
      {D([[262, 425], [285, 425]], 'D')}
      <text className="pport" x={264} y={422}>31:7</text>
      <Part stage="D" title={`Extend: ExtImmD = ${compact(c.ImmExtD)}`}>
        <polygon points="285,420 380,406 380,440 285,440" />
        <text className="ptitle" x={335} y={433} textAnchor="middle">Extend</text>
      </Part>
      {D([[380, 422], [REG.E, 422]], 'D', true, `ExtImmD = ${compact(c.ImmExtD)}`)}
      <N x={410} y={418} name="ExtImmD" stage="D" v={c.ImmExtD} />
      {D([[REG.D + RW, 455], [REG.E, 455]], 'D', true, 'PCPlus4D')}
      <N x={410} y={451} name="PCPlus4D" stage="D" v={s.d.PCPlus4D} />
      {/* Writeback feedback: RdW → A3, ResultW → WD3 */}
      {D([[REG.W + RW, 390], [935, 390], [935, 545], [240, 545], [240, 298], [285, 298]], 'W', !!w.RegWriteW, `RdW = x${w.RdW}`)}
      {D([[1000, 268], [1012, 268], [1012, 535], [230, 535], [230, 315], [285, 315]], 'W', !!w.RegWriteW, `ResultW = ${compact(c.ResultW)}`)}

      {/* ================= control band */}
      {rows.map(r => (
        <g key={r.name}>
          {C([[330, r.y], [REG.E, r.y]], 'D', r.d, `${r.name}D = ${bin(r.d, r.n)}`)}
          <CN x={337} y={r.y - 3} name={`${r.name}D`} sub={r.sub} v={r.d} n={r.n} stage="D" />
          <CN x={REG.E + RW + 4} y={r.y - 3} name={`${r.name}E`} sub={r.sub} v={r.e} n={r.n} stage="E" />
          {r.m !== undefined && <>
            {r.name === 'MemWrite'
              ? <>{C([[REG.E + RW, r.y], [REG.M, r.y]], 'E', r.e, `${r.name}E = ${r.e}`)}{C([[REG.M + RW, r.y], [870, r.y], [870, 225]], 'M', r.m, `MemWriteM = ${r.m}`)}</>
              : <>{C([[REG.E + RW, r.y], [REG.M, r.y]], 'E', r.e, `${r.name}E = ${bin(r.e, r.n)}`)}{C([[REG.M + RW, r.y], [REG.W, r.y]], 'M', r.m, `${r.name}M = ${bin(r.m, r.n)}`)}</>}
            <CN x={REG.M + RW + 4} y={r.y - 3} name={`${r.name}M`} sub={r.sub} v={r.m} n={r.n} stage="M" />
          </>}
          {r.w !== undefined && <CN x={REG.W + RW + 4} y={r.y - 3} name={`${r.name}W`} sub={r.sub} v={r.w} n={r.n} stage="W" />}
        </g>
      ))}
      {C([[REG.W + RW, 95], [992, 95], [992, 251]], 'W', w.ResultSrcW || (realW ? 1 : 0), `ResultSrcW = ${bin(w.ResultSrcW, 2)}`)}
      {C([[REG.E + RW, 161], [720, 161], [720, 240]], 'E', realE ? 1 : 0, `ALUControlE = ${bin(e.ctrl.ALUControl, 3)}`)}
      {C([[REG.E + RW, 178], [661, 178], [661, 276]], 'E', e.ctrl.ALUSrc, `ALUSrcE = ${e.ctrl.ALUSrc}`)}
      <text className="pport" x={693} y={106}>0</text>

      {/* ================= Execute */}
      <Mux x={595} y={238} n={3} stage="E" sel={h.ForwardAE} labels={['00', '01', '10']} on={realE} title={`SrcA forwarding mux: ForwardAE = ${bin(h.ForwardAE, 2)}`} />
      <Mux x={612} y={274} n={3} stage="E" sel={h.ForwardBE} labels={['00', '01', '10']} on={realE} title={`SrcB forwarding mux: ForwardBE = ${bin(h.ForwardBE, 2)}`} />
      {D([[REG.E + RW, 250], [580, 250], [580, 245], [595, 245]], 'E', h.ForwardAE === 0, `RD1E = ${compact(e.RD1E)}`)}
      <N x={518} y={246} name="RD1E" stage="E" v={e.RD1E} on={h.ForwardAE === 0} />
      {D([[REG.E + RW, 282], [612, 282]], 'E', h.ForwardBE === 0, `RD2E = ${compact(e.RD2E)}`)}
      <N x={518} y={278} name="RD2E" stage="E" v={e.RD2E} on={h.ForwardBE === 0} />
      {/* ResultW forwarded (input 01) */}
      {D([[588, 535], [588, 291]], 'W', fwdW, 'ResultW forwarded into Execute')}
      {D([[588, 291], [612, 291]], 'W', h.ForwardBE === 1, 'ResultW → SrcB forwarding mux input 01')}
      {D([[588, 291], [588, 255], [595, 255]], 'W', h.ForwardAE === 1, 'ResultW → SrcA forwarding mux input 01')}
      <Dot x={588} y={535} stage="W" on={fwdW} />
      {/* ALUResultM forwarded (input 10) */}
      {D([[790, 268], [790, 520], [580, 520], [580, 301]], 'M', fwdM, 'ALUResultM forwarded into Execute')}
      {D([[580, 301], [612, 301]], 'M', h.ForwardBE === 2, 'ALUResultM → SrcB forwarding mux input 10')}
      {D([[580, 301], [580, 265], [595, 265]], 'M', h.ForwardAE === 2, 'ALUResultM → SrcA forwarding mux input 10')}
      {D([[612, 256], [700, 256]], 'E', true, `SrcAE = ${compact(c.SrcAE)}`)}
      <N x={665} y={251} name="SrcAE" stage="E" v={c.SrcAE} />
      {D([[629, 292], [652, 292]], 'E', !e.ctrl.ALUSrc, `WriteDataE = ${compact(c.WriteDataE)}`)}
      {D([[640, 292], [640, 312], [REG.M, 312]], 'E', true, `WriteDataE = ${compact(c.WriteDataE)}`)}
      <Dot x={640} y={292} stage="E" />
      <N x={672} y={308} name="WriteDataE" stage="E" v={c.WriteDataE} />
      <Mux x={652} y={276} n={2} stage="E" sel={e.ctrl.ALUSrc} labels={['0', '1']} on={realE} title={`ALUSrc mux: SrcBE = ${e.ctrl.ALUSrc ? 'ExtImmE' : 'WriteDataE'}`} />
      {D([[669, 292], [700, 290]], 'E', true, `SrcBE = ${compact(c.SrcBE)}`)}
      <N x={672} y={287} name="SrcBE" stage="E" v={c.SrcBE} />
      <Part stage="E" title={`ALU: ${compact(c.SrcAE)} op ${compact(c.SrcBE)} = ${compact(c.ALUResultE)}`}>
        <polygon points="700,236 738,250 738,290 700,304 700,278 708,270 700,262" />
        <text className="ptitle" x={724} y={274} textAnchor="middle" transform="rotate(-90 724 270)">ALU</text>
      </Part>
      {D([[738, 268], [REG.M, 268]], 'E', true, `ALUResultE = ${compact(c.ALUResultE)}`)}
      {/* PCTarget adder */}
      {D([[REG.E + RW, 349], [660, 349]], 'E', branchOrJump, `PCE = ${compact(e.PCE)}`)}
      <N x={518} y={345} name="PCE" stage="E" v={e.PCE} on={branchOrJump} />
      {D([[REG.E + RW, 422], [645, 422], [645, 299], [652, 299]], 'E', !!e.ctrl.ALUSrc, `ExtImmE = ${compact(e.ImmExtE)}`)}
      {D([[645, 368], [660, 368]], 'E', branchOrJump)}
      <Dot x={645} y={368} stage="E" />
      <N x={518} y={418} name="ExtImmE" stage="E" v={e.ImmExtE} />
      <Part stage="E" on={realE && branchOrJump} title={`PCTargetE = PCE + ExtImmE = ${compact(c.PCTargetE)}`}>
        <polygon points="660,326 700,340 700,366 660,380 660,360 667,353 660,346" />
        <text className="pplus" x={684} y={358} textAnchor="middle">+</text>
      </Part>
      {D([[REG.E + RW, 358], [530, 358]], 'E', true, `Rs1E = x${e.Rs1E}`)}
      {D([[REG.E + RW, 374], [545, 374]], 'E', true, `Rs2E = x${e.Rs2E}`)}
      {D([[REG.E + RW, 390], [REG.M, 390]], 'E', true, `RdE = x${e.RdE}`)}
      <N x={517} y={355} name="Rs1E" stage="E" v={e.Rs1E} reg />
      <N x={517} y={371} name="Rs2E" stage="E" v={e.Rs2E} reg />
      <N x={517} y={387} name="RdE" stage="E" v={e.RdE} reg />
      {D([[REG.E + RW, 455], [REG.M, 455]], 'E', true, 'PCPlus4E')}
      <N x={662} y={451} name="PCPlus4E" stage="E" v={e.PCPlus4E} />

      {/* ================= Memory */}
      {D([[REG.M + RW, 268], [825, 268]], 'M', usesMem, `ALUResultM = ${compact(m.ALUResultM)}`)}
      <N x={765} y={263} name="ALUResultM" stage="M" v={m.ALUResultM} />
      <Dot x={790} y={268} stage="M" />
      {D([[790, 268], [790, 207], [REG.W, 207]], 'M', true, `ALUResultM = ${compact(m.ALUResultM)}`)}
      {D([[REG.M + RW, 312], [825, 312]], 'M', !!m.MemWriteM, `WriteDataM = ${compact(m.WriteDataM)}`)}
      <N x={765} y={308} name="WriteDataM" stage="M" v={m.WriteDataM} on={!!m.MemWriteM} />
      <Clk x={850} y={225} />
      <Part stage="M" on={realM && usesMem} title={`Data memory: ReadDataM = ${compact(c.ReadDataM)}`}>
        <rect x={825} y={225} width={70} height={105} />
        <text className="pport" x={868} y={238}>WE</text>
        <text className="pport" x={829} y={271}>A</text><text className="pport" x={829} y={315}>WD</text><text className="pport" x={891} y={271} textAnchor="end">RD</text>
        <text className="ptitle" x={860} y={290} textAnchor="middle">Data</text><text className="ptitle" x={860} y={302} textAnchor="middle">Memory</text>
      </Part>
      {D([[895, 268], [REG.W, 268]], 'M', m.ResultSrcM === 1, `ReadDataM = ${compact(c.ReadDataM)}`)}
      {D([[REG.M + RW, 390], [REG.W, 390]], 'M', true, `RdM = x${m.RdM}`)}
      <N x={765} y={387} name="RdM" stage="M" v={m.RdM} reg />
      {D([[REG.M + RW, 455], [REG.W, 455]], 'M', true, 'PCPlus4M')}
      <N x={765} y={451} name="PCPlus4M" stage="M" v={m.PCPlus4M} />

      {/* ================= Writeback */}
      <Mux x={985} y={248} n={3} stage="W" sel={w.ResultSrcW} labels={['00', '01', '10']} on={realW} title={`Result mux: ResultSrcW = ${bin(w.ResultSrcW, 2)}`} />
      {D([[REG.W + RW, 207], [970, 207], [970, 256], [985, 256]], 'W', w.ResultSrcW === 0, `ALUResultW = ${compact(w.ALUResultW)}`)}
      {D([[REG.W + RW, 266], [985, 266]], 'W', w.ResultSrcW === 1, `ReadDataW = ${compact(w.ReadDataW)}`)}
      <N x={920} y={262} name="ReadDataW" stage="W" v={w.ReadDataW} on={w.ResultSrcW === 1} />
      {D([[REG.W + RW, 455], [960, 455], [960, 276], [985, 276]], 'W', w.ResultSrcW === 2, `PCPlus4W = ${compact(w.PCPlus4W)}`)}
      <N x={940} y={470} name="PCPlus4W" stage="W" v={w.PCPlus4W} on={w.ResultSrcW === 2} />
      <N x={920} y={387} name="RdW" stage="W" v={w.RdW} reg />
      <N x={1008} y={528} name="ResultW" stage="W" v={c.ResultW} anchor="end" />

      {/* ================= pipeline registers */}
      {([['D', 230, 470], ['E', 230, 470], ['M', 215, 470], ['W', 200, 470]] as const).map(([k, top, bot]) => {
        const x = REG[k]
        const held = k === 'D' && h.StallD ? 'hold' : (k === 'D' && h.FlushD) || (k === 'E' && h.FlushE) ? 'clear' : ''
        return (
          <g key={k} className={`preg ${held ? 'is-' + held : ''}`}>
            <title>{`${k === 'D' ? 'IF/ID' : k === 'E' ? 'ID/EX' : k === 'M' ? 'EX/MEM' : 'MEM/WB'} pipeline register${held === 'hold' ? ': EN = 0, it keeps its value at this edge (stall)' : held === 'clear' ? ': CLR = 1, it is cleared to a bubble at this edge (flush)' : ''}`}</title>
            <rect x={x} y={top} width={RW} height={bot - top} />
            <Clk x={x + RW / 2} y={top} />
            {k === 'D' && <><text className="pport preg-pin" x={x + 3} y={bot - 3} transform={`rotate(-90 ${x + 4} ${bot - 4})`}>EN</text><circle className="pbubble" cx={x + 3} cy={bot + 3} r={3} /><text className="pport preg-pin" x={x + 13} y={bot - 3} transform={`rotate(-90 ${x + 12} ${bot - 4})`}>CLR</text></>}
            {k === 'E' && <text className="pport preg-pin" x={x + 10} y={bot - 3} transform={`rotate(-90 ${x + 10} ${bot - 4})`}>CLR</text>}
          </g>
        )
      })}

      {/* ================= Hazard Unit */}
      <g className="phu">
        <title>Hazard Unit: forwarding, load stalls and branch flushes</title>
        <rect x={65} y={605} width={920} height={42} rx={14} />
        <text className="phu-t" x={525} y={631} textAnchor="middle">Hazard Unit</text>
      </g>
      {/* outputs */}
      {HZ([[88, 605], [88, 282]], 'StallF', h.StallF, true, 85)}
      {HZ([[198, 605], [198, 476]], 'StallD', h.StallD, true, 195)}
      {HZ([[208, 605], [208, 470]], 'FlushD', h.FlushD, true, 218)}
      {HZ([[507, 605], [507, 470]], 'FlushE', h.FlushE, true, 517)}
      {HZ([[600, 605], [600, 272]], 'ForwardAE', h.ForwardAE, true, 597)}
      {HZ([[621, 605], [621, 308]], 'ForwardBE', h.ForwardBE, true, 631)}
      {/* inputs */}
      {HZ([[425, 358], [425, 605]], 'Rs1D', c.Rs1D, false, 0)}
      {HZ([[440, 374], [440, 605]], 'Rs2D', c.Rs2D, false, 0)}
      {HZ([[530, 358], [530, 605]], 'Rs1E', e.Rs1E, false, 0)}
      {HZ([[545, 374], [545, 605]], 'Rs2E', e.Rs2E, false, 0)}
      {HZ([[558, 390], [558, 605]], 'RdE', e.RdE, false, 0)}
      {HZ([[695, 95], [695, 605]], 'ResultSrcE0', e.ctrl.ResultSrc & 1, false, 0)}
      {HZ([[45, 35], [45, 30], [8, 30], [8, 626], [65, 626]], 'PCSrcE', c.PCSrcE, false, 0)}
      {HZ([[810, 78], [810, 605]], 'RegWriteM', m.RegWriteM, false, 0)}
      {HZ([[820, 390], [820, 605]], 'RdM', m.RdM, false, 0)}
      {HZ([[935, 545], [935, 605]], 'RdW', w.RdW, false, 0)}
      {HZ([[950, 78], [950, 605]], 'RegWriteW', w.RegWriteW, false, 0)}
    </svg>
  )
}
