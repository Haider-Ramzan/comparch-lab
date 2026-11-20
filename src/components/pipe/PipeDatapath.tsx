import type { ReactNode } from 'react'
import type { PipeCycle, PipeMachine, StageName, Tag } from '../../lib/pipeline.ts'
import { STAGE_TITLE } from '../../lib/pipeline.ts'
import { compact } from '../../lib/format.ts'

/**
 * The pipelined processor of Figure 7.61, with the instruction in each stage drawn in its own colour.
 * Coordinates are in a 1300 × 700 view box. Pipeline registers sit at x = 268 (D), 598 (E), 898 (M), 1098 (W).
 */

type Pt = [number, number]
export const instrColor = (t: Tag | null) => (t && t.inProgram ? `var(--i${t.seq % 5})` : null)

interface Props {
  s: PipeMachine
  c: PipeCycle
  /** Short assembly text for an instruction, by tag. */
  label: (t: Tag) => string
}

const REG = { D: 268, E: 598, M: 898, W: 1098 } as const
const REG_W = 14, REG_TOP = 78, REG_BOT = 592

export function PipeDatapath({ s, c, label }: Props) {
  const st = c.stages
  const col = (k: StageName) => instrColor(st[k])
  const h = c.hazard

  // ---------- wire helper: coloured with the stage's instruction when `on`
  const W = (pts: Pt[], stage: StageName, on = true, title?: string, ctrl = false) => {
    const color = on ? col(stage) : null
    return (
      <g className={`pw ${color ? 'is-on' : ''} ${ctrl ? 'pw--ctrl' : ''}`} style={color ? ({ ['--ic' as string]: color }) : undefined}>
        {title && <title>{title}</title>}
        <polyline points={pts.map(p => p.join(',')).join(' ')} />
      </g>
    )
  }
  const Dot = ({ x, y, stage, on = true }: { x: number; y: number; stage: StageName; on?: boolean }) => {
    const color = on ? col(stage) : null
    return <circle className={`pdot ${color ? 'is-on' : ''}`} style={color ? ({ ['--ic' as string]: color }) : undefined} cx={x} cy={y} r={3} />
  }
  const Val = ({ x, y, v, stage, anchor = 'start', on = true }: { x: number; y: number; v: number; stage: StageName; anchor?: 'start' | 'middle' | 'end'; on?: boolean }) => {
    const color = on ? col(stage) : null
    if (!color) return null
    return <text className="pval" x={x} y={y} textAnchor={anchor} style={{ ['--ic' as string]: color }}>{compact(v >>> 0)}</text>
  }
  // hazard-unit signal wire: blue and labelled when asserted
  const H = (pts: Pt[], name: string, v: number, lx: number, ly: number, anchor: 'start' | 'end' = 'start') => (
    <g className={`phz ${v ? 'is-on' : ''}`}>
      <title>{`${name} = ${v.toString(2).padStart(name.startsWith('Forward') ? 2 : 1, '0')}`}</title>
      <polyline points={pts.map(p => p.join(',')).join(' ')} />
      <text x={lx} y={ly} textAnchor={anchor}>{name} <tspan className="phz-v">{v.toString(2).padStart(name.startsWith('Forward') ? 2 : 1, '0')}</tspan></text>
    </g>
  )
  const Box = ({ x, y, w, h: hh, stage, on = true, children, title }: { x: number; y: number; w: number; h: number; stage: StageName; on?: boolean; children?: ReactNode; title?: string }) => {
    const color = on ? col(stage) : null
    return (
      <g className={`pbox ${color ? 'is-on' : ''}`} style={color ? ({ ['--ic' as string]: color }) : undefined}>
        {title && <title>{title}</title>}
        <rect x={x} y={y} width={w} height={hh} rx={4} />
        {children}
      </g>
    )
  }
  const Mux = ({ x, y, n, stage, sel, on = true, labels }: { x: number; y: number; n: number; stage: StageName; sel: number; on?: boolean; labels: string[] }) => {
    const hh = 20 * n + 20, color = on ? col(stage) : null
    return (
      <g className={`pbox ${color ? 'is-on' : ''}`} style={color ? ({ ['--ic' as string]: color }) : undefined}>
        <polygon points={`${x},${y} ${x + 24},${y + 8} ${x + 24},${y + hh - 8} ${x},${y + hh}`} />
        {labels.map((l, i) => <text key={i} className="pport" x={x + 3} y={y + 14 + i * 20 + 3}>{l}</text>)}
        {color && <line className="mux-sel" x1={x + 2} y1={y + 10 + sel * 20} x2={x + 22} y2={y + hh / 2} />}
      </g>
    )
  }

  // ---------- what is in use
  const realF = !!col('F'), realE = !!col('E'), realM = !!col('M'), realW = !!col('W')
  const eCtrl = s.e.ctrl
  const usesMem = s.m.MemWriteM === 1 || s.m.ResultSrcM === 1
  const fwdM = h.ForwardAE === 2 || h.ForwardBE === 2
  const fwdW = h.ForwardAE === 1 || h.ForwardBE === 1
  const ctlD = c.ctrlD

  // control band rows
  const ROWS = [
    { name: 'RegWrite', y: 108, d: ctlD.RegWrite, e: eCtrl.RegWrite, m: s.m.RegWriteM, w: s.w.RegWriteW, w1: 1, to: 'W' },
    { name: 'ResultSrc', y: 122, d: ctlD.ResultSrc, e: eCtrl.ResultSrc, m: s.m.ResultSrcM, w: s.w.ResultSrcW, w1: 2, to: 'W' },
    { name: 'MemWrite', y: 136, d: ctlD.MemWrite, e: eCtrl.MemWrite, m: s.m.MemWriteM, w: 0, w1: 1, to: 'M' },
    { name: 'Jump', y: 150, d: ctlD.Jump, e: eCtrl.Jump, m: 0, w: 0, w1: 1, to: 'E' },
    { name: 'Branch', y: 164, d: ctlD.Branch, e: eCtrl.Branch, m: 0, w: 0, w1: 1, to: 'E' },
    { name: 'ALUControl', y: 178, d: ctlD.ALUControl, e: eCtrl.ALUControl, m: 0, w: 0, w1: 3, to: 'E' },
    { name: 'ALUSrc', y: 192, d: ctlD.ALUSrc, e: eCtrl.ALUSrc, m: 0, w: 0, w1: 1, to: 'E' },
  ] as const
  const bin = (v: number, n: number) => v.toString(2).padStart(n, '0')

  const stageChip = (k: StageName, x: number, w: number) => {
    const t = st[k]
    const color = col(k)
    const stalled = (k === 'F' && h.StallF) || (k === 'D' && h.StallD)
    const flushed = c.flushed.some(f => t && f.seq === t.seq)
    return (
      <g className={`pchip ${color ? 'is-on' : ''}`} style={color ? ({ ['--ic' as string]: color }) : undefined}>
        <rect x={x} y={6} width={w} height={40} rx={8} />
        <text className="pchip-s" x={x + 10} y={21}>{STAGE_TITLE[k]}{stalled ? ' · stalled' : ''}{flushed ? ' · flushed at the edge' : ''}</text>
        <text className="pchip-i" x={x + 10} y={38}>{t && t.inProgram ? label(t) : k === 'F' ? 'nothing to fetch (past the end)' : 'bubble (nop)'}</text>
      </g>
    )
  }

  return (
    <svg className="pipe-svg" viewBox="0 0 1300 700" role="img" aria-label={`Pipeline in cycle ${c.cycle}: ${(['F', 'D', 'E', 'M', 'W'] as StageName[]).map(k => `${STAGE_TITLE[k]} ${st[k]?.inProgram ? label(st[k]!) : 'empty'}`).join('; ')}`}>
      {/* stage headers */}
      {stageChip('F', 6, 252)}
      {stageChip('D', 286, 306)}
      {stageChip('E', 616, 276)}
      {stageChip('M', 916, 176)}
      {stageChip('W', 1116, 178)}

      {/* ---------------- top rails: PCSrcE back to the PC mux, RegWriteW back to the register file */}
      {W([[880, 159], [890, 159], [890, 56], [36, 56], [36, 244]], 'E', realE, `PCSrcE = ${c.PCSrcE}`, true)}
      <text className={`pctl ${c.PCSrcE ? 'is-hot' : ''}`} x={600} y={52} textAnchor="middle">PCSrcE {c.PCSrcE}</text>
      {W([[1112, 108], [1232, 108], [1232, 70], [455, 70], [455, 260]], 'W', realW, `RegWriteW = ${s.w.RegWriteW}`, true)}

      {/* ---------------- Fetch */}
      <Mux x={24} y={244} n={2} stage="F" sel={c.PCSrcE} labels={['0', '1']} on={realF || !!c.PCSrcE} />
      {W([[48, 283], [70, 283]], 'F', true, `PCF' = ${compact(c.PCFnext)}`)}
      <Box x={70} y={253} w={40} h={60} stage="F" title={`PC = ${compact(c.PCF)}`}><text className="ptitle" x={90} y={287} textAnchor="middle">PC</text><polyline className="pclk" points="76,313 82,306 88,313" /></Box>
      <Val x={90} y={248} v={c.PCF} stage="F" anchor="middle" />
      {W([[110, 283], [140, 283]], 'F')}
      <Dot x={125} y={283} stage="F" />
      <Box x={140} y={243} w={100} h={100} stage="F" title={`Instruction memory: InstrF = ${compact(c.InstrF)}`}>
        <text className="ptitle" x={190} y={300} textAnchor="middle">Instruction</text><text className="ptitle" x={190} y={314} textAnchor="middle">Memory</text>
      </Box>
      {W([[240, 283], [268, 283]], 'F', true, `InstrF = ${compact(c.InstrF)}`)}
      <Val x={190} y={334} v={c.InstrF} stage="F" anchor="middle" />
      {W([[125, 283], [125, 435], [150, 435]], 'F')}
      {W([[125, 410], [268, 410]], 'F', true, `PCF = ${compact(c.PCF)}`)}
      <Dot x={125} y={410} stage="F" />
      <Box x={150} y={420} w={50} h={70} stage="F" title={`PCPlus4F = ${compact(c.PCPlus4F)}`}><text className="pplus" x={178} y={461} textAnchor="middle">+</text></Box>
      <text className="pconst" x={128} y={479} textAnchor="end">4</text>
      {W([[132, 475], [150, 475]], 'F')}
      {W([[200, 455], [230, 455], [230, 575], [268, 575]], 'F', true, `PCPlus4F = ${compact(c.PCPlus4F)}`)}
      {W([[230, 520], [12, 520], [12, 263], [24, 263]], 'F', !c.PCSrcE, 'PCPlus4F → PC mux input 0')}
      <Dot x={230} y={520} stage="F" on={!c.PCSrcE} />
      {W([[790, 485], [810, 485], [810, 624], [4, 624], [4, 283 + 0], [4, 283], [24, 283]], 'E', !!c.PCSrcE, `PCTargetE = ${compact(c.PCTargetE)}`)}

      {/* ---------------- Decode */}
      {W([[282, 283], [300, 283]], 'D')}
      {W([[300, 120], [300, 550]], 'D', true, `InstrD = ${compact(c.InstrD)}`)}
      {[[130, '6:0 op'], [150, '14:12 funct3'], [170, '30 funct7₅']].map(([y, t]) => (
        <g key={String(y)}>{W([[300, y as number], [330, y as number]], 'D')}<text className="pport" x={303} y={(y as number) - 3}>{(t as string).split(' ')[0]}</text></g>
      ))}
      <Box x={330} y={96} w={110} h={110} stage="D" title={`Control unit: ${c.rowD ?? 'no instruction'}`}>
        <text className="ptitle ptitle--ctrl" x={385} y={150} textAnchor="middle">Control</text><text className="ptitle ptitle--ctrl" x={385} y={164} textAnchor="middle">Unit</text>
      </Box>
      {/* ImmSrc goes round the register file to the Extend unit */}
      {W([[342, 206], [342, 470], [360, 470]], 'D', true, `ImmSrcD = ${bin(ctlD.ImmSrc, 2)}`, true)}
      <text className="pctl" x={346} y={222}>ImmSrcD {bin(ctlD.ImmSrc, 2)}</text>
      {W([[300, 280], [360, 280]], 'D', true, `A1 = Rs1D = x${c.Rs1D}`)}
      {W([[300, 310], [360, 310]], 'D', true, `A2 = Rs2D = x${c.Rs2D}`)}
      <text className="pport" x={303} y={277}>19:15</text><text className="pport" x={303} y={307}>24:20</text>
      <Box x={360} y={260} w={110} h={140} stage="D" title={`Register file: RD1 = x${c.Rs1D} = ${compact(c.RD1)}, RD2 = x${c.Rs2D} = ${compact(c.RD2)}`}>
        <text className="pport" x={364} y={284}>A1 x{c.Rs1D}</text><text className="pport" x={364} y={314}>A2 x{c.Rs2D}</text>
        <text className="pport" x={364} y={354}>A3</text><text className="pport" x={364} y={384}>WD3</text>
        <text className="pport" x={466} y={294} textAnchor="end">RD1</text><text className="pport" x={466} y={364} textAnchor="end">RD2</text>
        <text className="pport" x={448} y={274} textAnchor="end">WE3</text>
        <text className="ptitle" x={415} y={336} textAnchor="middle">Register</text><text className="ptitle" x={415} y={350} textAnchor="middle">File</text>
      </Box>
      {W([[470, 290], [598, 290]], 'D', true, `RD1 = ${compact(c.RD1)}`)}
      <Val x={478} y={285} v={c.RD1} stage="D" />
      {W([[470, 360], [598, 360]], 'D', true, `RD2 = ${compact(c.RD2)}`)}
      <Val x={478} y={355} v={c.RD2} stage="D" />
      {W([[300, 460], [360, 460]], 'D')}
      <text className="pport" x={303} y={457}>31:7</text>
      <Box x={360} y={440} w={110} h={44} stage="D" title={`ImmExtD = ${compact(c.ImmExtD)}`}><text className="ptitle" x={415} y={467} textAnchor="middle">Extend</text></Box>
      {W([[470, 460], [598, 460]], 'D', true, `ImmExtD = ${compact(c.ImmExtD)}`)}
      <Val x={478} y={455} v={c.ImmExtD} stage="D" />
      {W([[282, 410], [598, 410]], 'D', true, 'PCD')}
      {W([[300, 520], [598, 520]], 'D', true, `Rs1D = x${c.Rs1D}`)}
      {W([[300, 535], [598, 535]], 'D', true, `Rs2D = x${c.Rs2D}`)}
      {W([[300, 550], [598, 550]], 'D', true, `RdD = x${c.RdD}`)}
      <text className="pport" x={480} y={517}>Rs1D x{c.Rs1D}</text><text className="pport" x={480} y={532}>Rs2D x{c.Rs2D}</text><text className="pport" x={480} y={547}>RdD x{c.RdD}</text>
      {W([[282, 575], [598, 575]], 'D', true, 'PCPlus4D')}
      {/* feedback from Writeback into the register file */}
      {W([[1112, 550], [1215, 550], [1215, 602], [335, 602], [335, 350], [360, 350]], 'W', !!s.w.RegWriteW, `RdW = x${s.w.RdW}`)}
      {W([[1186, 360], [1200, 360], [1200, 612], [345, 612], [345, 380], [360, 380]], 'W', !!s.w.RegWriteW, `ResultW = ${compact(c.ResultW)}`)}

      {/* ---------------- control band (signals travel with the instruction) */}
      {ROWS.map(r => {
        const endE = r.to === 'E' ? (r.name === 'ALUControl' ? 790 : r.name === 'ALUSrc' ? 725 : r.name === 'Jump' ? 855 : 815) : REG.M
        return (
          <g key={r.name}>
            {W([[440, r.y], [REG.E, r.y]], 'D', true, `${r.name}D = ${bin(r.d, r.w1)}`, true)}
            {r.name === 'ALUControl' || r.name === 'ALUSrc'
              ? W([[REG.E + REG_W, r.y], [endE, r.y], [endE, r.name === 'ALUControl' ? 280 : 361]], 'E', true, `${r.name}E = ${bin(r.e, r.w1)}`, true)
              : W([[REG.E + REG_W, r.y], [endE, r.y]], 'E', true, `${r.name}E = ${bin(r.e, r.w1)}`, true)}
            {(r.to === 'M' || r.to === 'W') && (r.name === 'MemWrite'
              ? W([[REG.M + REG_W, r.y], [1030, r.y], [1030, 280]], 'M', true, `MemWriteM = ${r.m}`, true)
              : W([[REG.M + REG_W, r.y], [REG.W, r.y]], 'M', true, `${r.name}M = ${bin(r.m, r.w1)}`, true))}
            {r.name === 'ResultSrc' && W([[REG.W + REG_W, r.y], [1162, r.y], [1162, 310]], 'W', true, `ResultSrcW = ${bin(r.w, 2)}`, true)}
            <text className="pctl" x={446} y={r.y - 3}>{r.name}D <tspan className="pctl-v">{bin(r.d, r.w1)}</tspan></text>
            <text className="pctl" x={REG.E + REG_W + 4} y={r.y - 3}>{r.name}E <tspan className="pctl-v">{bin(r.e, r.w1)}</tspan></text>
            {(r.to === 'M' || r.to === 'W') && <text className="pctl" x={REG.M + REG_W + 4} y={r.y - 3}>{r.name}M <tspan className="pctl-v">{bin(r.m, r.w1)}</tspan></text>}
            {r.to === 'W' && <text className="pctl" x={REG.W + REG_W + 4} y={r.y - 3}>{r.name}W <tspan className="pctl-v">{bin(r.w, r.w1)}</tspan></text>}
          </g>
        )
      })}

      {/* ---------------- Execute */}
      <Mux x={640} y={270} n={3} stage="E" sel={h.ForwardAE} labels={['00', '01', '10']} on={realE} />
      <Mux x={670} y={340} n={3} stage="E" sel={h.ForwardBE} labels={['00', '01', '10']} on={realE} />
      {W([[612, 290], [626, 290], [626, 284], [640, 284]], 'E', h.ForwardAE === 0, `RD1E = ${compact(s.e.RD1E)}`)}
      {W([[612, 360], [656, 360], [656, 354], [670, 354]], 'E', h.ForwardBE === 0, `RD2E = ${compact(s.e.RD2E)}`)}
      {/* ResultW forwarded (input 01) */}
      {W([[618, 612], [618, 374]], 'W', fwdW, 'ResultW forwarded to Execute')}
      {W([[618, 374], [618, 304], [640, 304]], 'W', h.ForwardAE === 1, 'ResultW → SrcA mux input 01')}
      <Dot x={618} y={612} stage="W" on={fwdW} />
      {W([[618, 374], [670, 374]], 'W', h.ForwardBE === 1, 'ResultW → SrcB mux input 01')}
      <Dot x={618} y={374} stage="W" on={fwdW} />
      {/* ALUResultM forwarded (input 10) */}
      {W([[925, 340], [925, 245], [632, 245], [632, 324], [640, 324]], 'M', h.ForwardAE === 2, 'ALUResultM → SrcA mux input 10')}
      {W([[632, 324], [632, 394], [670, 394]], 'M', h.ForwardBE === 2, 'ALUResultM → SrcB mux input 10')}
      <Dot x={632} y={324} stage="M" on={fwdM} />
      {W([[664, 304], [750, 304]], 'E', true, `SrcAE = ${compact(c.SrcAE)}`)}
      <Val x={698} y={299} v={c.SrcAE} stage="E" />
      {W([[694, 374], [715, 374]], 'E', !eCtrl.ALUSrc, `WriteDataE = ${compact(c.WriteDataE)}`)}
      {W([[705, 374], [705, 440], [REG.M, 440]], 'E', true, `WriteDataE = ${compact(c.WriteDataE)}`)}
      <Dot x={705} y={374} stage="E" />
      <Val x={712} y={436} v={c.WriteDataE} stage="E" />
      <Mux x={715} y={361} n={2} stage="E" sel={eCtrl.ALUSrc} labels={['0', '1']} on={realE} />
      {W([[612, 460], [700, 460], [700, 401], [715, 401]], 'E', !!eCtrl.ALUSrc, `ImmExtE = ${compact(s.e.ImmExtE)}`)}
      {W([[700, 460], [700, 505], [740, 505]], 'E', true)}
      <Dot x={700} y={460} stage="E" />
      {W([[739, 391], [750, 391]], 'E', true, `SrcBE = ${compact(c.SrcBE)}`)}
      <Box x={750} y={270} w={50} h={140} stage="E" title={`ALU: ${compact(c.SrcAE)} op ${compact(c.SrcBE)} = ${compact(c.ALUResultE)}`}>
        <text className="ptitle" x={775} y={344} textAnchor="middle">ALU</text>
      </Box>
      {W([[800, 340], [REG.M, 340]], 'E', true, `ALUResultE = ${compact(c.ALUResultE)}`)}
      <Val x={806} y={335} v={c.ALUResultE} stage="E" />
      {/* Zero → AND (Branch) → OR (Jump) → PCSrcE */}
      {W([[800, 290], [808, 290], [808, 180], [815, 180]], 'E', !!eCtrl.Branch, `ZeroE = ${c.ZeroE}`, true)}
      <text className="pport" x={803} y={286}>Zero</text>
      <g className={`pbox ${realE ? 'is-on' : ''}`} style={realE ? ({ ['--ic' as string]: col('E') }) : undefined}>
        <path d="M815,160 h14 a12,12 0 0 1 0,24 h-14 z" />
        <path d="M850,142 q6,9 0,20 q22,0 30,-10 q-8,-10 -30,-10 z" />
      </g>
      {W([[841, 172], [846, 172], [846, 157], [852, 157]], 'E', true, 'BranchE AND ZeroE', true)}
      {W([[REG.E + REG_W, 150], [855, 150]], 'E', true, undefined, true)}
      {W([[612, 410], [690, 410], [690, 470], [740, 470]], 'E', true, `PCE = ${compact(s.e.PCE)}`)}
      <Box x={740} y={455} w={50} h={60} stage="E" on={realE} title={`PCTargetE = PCE + ImmExtE = ${compact(c.PCTargetE)}`}><text className="pplus" x={768} y={491} textAnchor="middle">+</text></Box>
      <Val x={794} y={480} v={c.PCTargetE} stage="E" on={!!(eCtrl.Branch || eCtrl.Jump)} />
      {W([[612, 550], [REG.M, 550]], 'E', true, `RdE = x${s.e.RdE}`)}
      {W([[612, 575], [REG.M, 575]], 'E', true, 'PCPlus4E')}
      <text className="pport" x={616} y={547}>RdE x{s.e.RdE}</text>

      {/* ---------------- Memory */}
      {W([[912, 340], [950, 340]], 'M', usesMem, `ALUResultM = ${compact(s.m.ALUResultM)}`)}
      {W([[925, 340], [925, 420], [REG.W, 420]], 'M', true, `ALUResultM = ${compact(s.m.ALUResultM)}`)}
      <Dot x={925} y={340} stage="M" />
      <Val x={914} y={335} v={s.m.ALUResultM} stage="M" />
      {W([[912, 440], [935, 440], [935, 380], [950, 380]], 'M', !!s.m.MemWriteM, `WriteDataM = ${compact(s.m.WriteDataM)}`)}
      <Box x={950} y={280} w={100} h={120} stage="M" on={realM && usesMem} title={`Data memory: ReadDataM = ${compact(c.ReadDataM)}`}>
        <text className="pport" x={954} y={344}>A</text><text className="pport" x={954} y={384}>WD</text><text className="pport" x={1046} y={344} textAnchor="end">RD</text>
        <text className="pport" x={1030} y={294} textAnchor="middle">WE</text>
        <text className="ptitle" x={1000} y={360} textAnchor="middle">Data</text><text className="ptitle" x={1000} y={374} textAnchor="middle">Memory</text>
      </Box>
      {W([[1050, 340], [REG.W, 340]], 'M', s.m.ResultSrcM === 1, `ReadDataM = ${compact(c.ReadDataM)}`)}
      <Val x={1053} y={335} v={c.ReadDataM} stage="M" on={s.m.ResultSrcM === 1} />
      {W([[912, 550], [REG.W, 550]], 'M', true, `RdM = x${s.m.RdM}`)}
      {W([[912, 575], [REG.W, 575]], 'M', true, 'PCPlus4M')}
      <text className="pport" x={916} y={547}>RdM x{s.m.RdM}</text>

      {/* ---------------- Writeback */}
      <Mux x={1150} y={310} n={3} stage="W" sel={s.w.ResultSrcW} labels={['00', '01', '10']} on={realW} />
      {W([[1112, 420], [1130, 420], [1130, 330], [1150, 330]], 'W', s.w.ResultSrcW === 0, `ALUResultW = ${compact(s.w.ALUResultW)}`)}
      {W([[1112, 340], [1140, 340], [1140, 350], [1150, 350]], 'W', s.w.ResultSrcW === 1, `ReadDataW = ${compact(s.w.ReadDataW)}`)}
      {W([[1112, 575], [1120, 575], [1120, 370], [1150, 370]], 'W', s.w.ResultSrcW === 2, `PCPlus4W = ${compact(s.w.PCPlus4W)}`)}
      {W([[1174, 350], [1186, 350], [1186, 360]], 'W', true, `ResultW = ${compact(c.ResultW)}`)}
      <Val x={1180} y={345} v={c.ResultW} stage="W" />
      <text className="pport" x={1116} y={547}>RdW x{s.w.RdW}</text>

      {/* ---------------- pipeline registers */}
      {(['D', 'E', 'M', 'W'] as const).map(k => {
        const x = REG[k]
        const left: StageName = k === 'D' ? 'F' : k === 'E' ? 'D' : k === 'M' ? 'E' : 'M'
        const held = (k === 'D' && h.StallD) ? 'hold' : (k === 'D' && h.FlushD) || (k === 'E' && h.FlushE) ? 'clear' : ''
        return (
          <g key={k} className={`preg ${held ? 'is-' + held : ''}`}>
            <title>{`${k === 'D' ? 'IF/ID' : k === 'E' ? 'ID/EX' : k === 'M' ? 'EX/MEM' : 'MEM/WB'} pipeline register${held === 'hold' ? ': holds its value at this edge (stall)' : held === 'clear' ? ': cleared at this edge (bubble)' : ''}`}</title>
            <rect x={x} y={REG_TOP} width={REG_W} height={REG_BOT - REG_TOP} rx={2} />
            <polyline className="pclk" points={`${x + 2},${REG_BOT} ${x + 7},${REG_BOT - 7} ${x + 12},${REG_BOT}`} />
            {held && <text className="preg-tag" x={x + 7} y={REG_TOP - 4} textAnchor="middle">{held === 'hold' ? 'EN=0' : 'CLR'}</text>}
            <title>{left}</title>
          </g>
        )
      })}

      {/* ---------------- Hazard Unit */}
      <g className="phu">
        <rect x={250} y={640} width={850} height={50} rx={8} />
        <text className="phu-t" x={675} y={686} textAnchor="middle">Hazard Unit</text>
        <text className="phu-in" x={330} y={656}>Rs1D x{c.Rs1D} · Rs2D x{c.Rs2D}</text>
        <text className="phu-in" x={720} y={656}>Rs1E x{s.e.Rs1E} · Rs2E x{s.e.Rs2E} · RdE x{s.e.RdE} · ResultSrcE₀ {eCtrl.ResultSrc & 1} · PCSrcE {c.PCSrcE}</text>
        <text className="phu-in" x={720} y={670}>RdM x{s.m.RdM} · RegWriteM {s.m.RegWriteM} · RdW x{s.w.RdW} · RegWriteW {s.w.RegWriteW}</text>
      </g>
      {H([[250, 665], [90, 665], [90, 313]], 'StallF', h.StallF, 94, 334)}
      {H([[272, 640], [272, REG_BOT]], 'StallD', h.StallD, 256, 630, 'end')}
      {H([[280, 640], [280, REG_BOT]], 'FlushD', h.FlushD, 286, 630)}
      {H([[605, 640], [605, REG_BOT]], 'FlushE', h.FlushE, 611, 630)}
      {H([[652, 640], [652, 330]], 'ForwardAE', h.ForwardAE, 647, 500, 'end')}
      {H([[682, 640], [682, 400]], 'ForwardBE', h.ForwardBE, 687, 535)}
    </svg>
  )
}
