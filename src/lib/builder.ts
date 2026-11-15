/**
 * Datapath Builder — a drag-and-drop single-cycle processor.
 *
 * A design is a set of components, wires between their ports, and the control unit's tables.
 * It starts as the textbook's single-cycle processor (Harris & Harris Figure 7.12 plus jal), with the
 * book's main decoder and ALU decoder. The student can move everything, add muxes, adders, ALUs,
 * constants and gates, rewire, add control signals and change what each opcode produces.
 *
 * The necessary parts (PC, instruction memory, instruction fields, register file, extend unit, ALU,
 * data memory, control unit) cannot be deleted, and their inputs are always connected: a new wire
 * dropped on such an input replaces the old one, but it can never be left empty.
 *
 * Simulation: every cycle, outputs are evaluated on demand from the state (PC, registers, memory);
 * at the clock edge the PC, register file and data memory take their new values.
 */

export type Kind = 'pc' | 'imem' | 'fields' | 'rf' | 'ext' | 'alu' | 'dmem' | 'cu' | 'mux' | 'adder' | 'const' | 'and' | 'or' | 'not'

export interface Comp {
  id: string
  kind: Kind
  x: number
  y: number
  /** Name shown on the drawing (added parts get one automatically). */
  name: string
  /** mux: number of data inputs (2–4) */
  n?: number
  /** mux and const: data width in bits */
  width?: number
  /** const: value */
  value?: number
}

export interface PortRef { c: string; p: string }
export interface Wire {
  id: string; from: PortRef; to: PortRef
  /** x of the vertical segment, if the user moved it */
  mid?: number
  /** y of a horizontal lane the wire runs along (below or above parts), if set */
  lane?: number
}

/** A column of the main decoder: one control signal. */
export interface Signal { name: string; width: number; book: boolean }
/** A main decoder row. `op` is 7 bits, `funct3` a 3-bit pattern (x = any). Values may contain x (don't care, driven as 0). */
export interface MainRow { name: string; op: string; funct3: string; values: Record<string, string> }
/** An ALU decoder row; the first matching row wins. */
export interface AluRow { aluop: string; funct3: string; op5: string; f75: string; ctrl: string; note: string }

export interface Design { comps: Comp[]; wires: Wire[]; signals: Signal[]; main: MainRow[]; alu: AluRow[] }

export type Side = 'left' | 'right' | 'top' | 'bottom'
export interface PortDef { id: string; dir: 'in' | 'out'; side: Side; /** position along the side, in canvas units from the top / left */ at: number; width: number; label: string; /** draw the label outside the part */ outside?: boolean }

/* ------------------------------------------------------------------ the parts */

export const CORE_IDS = ['pc', 'imem', 'fields', 'rf', 'ext', 'alu', 'dmem', 'cu'] as const
export const isCore = (c: Comp | string) => (CORE_IDS as readonly string[]).includes(typeof c === 'string' ? c : c.id)

/** Signals the control unit keeps inside (the book's ALUOp, Branch and Jump feed the ALU decoder and the PCSrc logic). */
export const INTERNAL = new Set(['ALUOp', 'Branch', 'Jump'])

export const ALU_OPS: Record<number, string> = { 0b000: 'add', 0b001: 'subtract', 0b010: 'and', 0b011: 'or', 0b101: 'set less than' }

/** Which signals the control unit puts out (one port each). */
export function cuOutputs(d: Pick<Design, 'signals'>): { name: string; width: number }[] {
  const outs = d.signals.filter(s => !INTERNAL.has(s.name)).map(s => ({ name: s.name, width: s.width }))
  // PCSrc and ALUControl come from the control unit's own logic
  const at = outs.findIndex(s => s.name === 'ALUSrc')
  outs.splice(at < 0 ? outs.length : at + 1, 0, { name: 'ALUControl', width: 3 })
  outs.push({ name: 'PCSrc', width: 1 })
  return outs
}

export const selWidth = (n: number) => Math.max(1, Math.ceil(Math.log2(n)))

export interface Size { w: number; h: number }
export function sizeOf(c: Comp, d: Pick<Design, 'signals'>): Size {
  switch (c.kind) {
    case 'pc': return { w: 50, h: 60 }
    case 'imem': return { w: 110, h: 120 }
    case 'fields': return { w: 96, h: 200 }
    case 'rf': return { w: 140, h: 140 }
    case 'ext': return { w: 96, h: 50 }
    case 'alu': return { w: 64, h: 120 }
    case 'dmem': return { w: 130, h: 130 }
    case 'cu': return { w: 140, h: Math.max(150, 30 + cuOutputs(d).length * 22) }
    case 'mux': return { w: 30, h: 26 + (c.n ?? 2) * 26 }
    case 'adder': return { w: 54, h: 80 }
    case 'const': return { w: 70, h: 26 }
    case 'and': case 'or': return { w: 44, h: 36 }
    case 'not': return { w: 36, h: 26 }
  }
}

export function portsOf(c: Comp, d: Pick<Design, 'signals'>): PortDef[] {
  const { w, h } = sizeOf(c, d)
  const P = (id: string, dir: 'in' | 'out', side: Side, at: number, width: number, label = id): PortDef => ({ id, dir, side, at, width, label })
  switch (c.kind) {
    case 'pc': return [P('next', 'in', 'left', 30, 32, ''), P('pc', 'out', 'right', 30, 32, '')]
    case 'imem': return [P('a', 'in', 'left', 40, 32, 'A'), P('rd', 'out', 'right', 40, 32, 'RD')]
    case 'fields': return [
      P('instr', 'in', 'left', 40, 32, ''),
      P('op', 'out', 'right', 20, 7, '6:0 op'), P('f3', 'out', 'right', 44, 3, '14:12 f3'), P('f75', 'out', 'right', 68, 1, '30 f7₅'),
      P('rs1', 'out', 'right', 96, 5, '19:15 rs1'), P('rs2', 'out', 'right', 120, 5, '24:20 rs2'), P('rd', 'out', 'right', 144, 5, '11:7 rd'),
      P('imm', 'out', 'right', 176, 25, '31:7 imm'),
    ]
    case 'rf': return [
      P('a1', 'in', 'left', 28, 5, 'A1'), P('a2', 'in', 'left', 52, 5, 'A2'), P('a3', 'in', 'left', 76, 5, 'A3'), P('wd3', 'in', 'left', 112, 32, 'WD3'),
      P('we3', 'in', 'top', 110, 1, 'WE3'), P('rd1', 'out', 'right', 40, 32, 'RD1'), P('rd2', 'out', 'right', 96, 32, 'RD2'),
    ]
    case 'ext': return [P('imm', 'in', 'left', 25, 25, ''), P('src', 'in', 'top', 80, 2, ''), P('out', 'out', 'right', 25, 32, '')]
    case 'alu': return [
      P('a', 'in', 'left', 28, 32, ''), P('b', 'in', 'left', 97, 32, ''), P('ctrl', 'in', 'top', 40, 3, ''),
      { ...P('zero', 'out', 'right', 36, 1, 'Zero'), outside: true }, { ...P('y', 'out', 'right', 60, 32, 'Result'), outside: true },
    ]
    case 'dmem': return [P('a', 'in', 'left', 40, 32, 'A'), P('wd', 'in', 'left', 96, 32, 'WD'), P('we', 'in', 'top', 100, 1, 'WE'), P('rd', 'out', 'right', 40, 32, 'RD')]
    case 'cu': return [
      P('op', 'in', 'left', 30, 7, 'op'), P('f3', 'in', 'left', 54, 3, 'funct3'), P('f75', 'in', 'left', 78, 1, 'funct7₅'), P('zero', 'in', 'left', 110, 1, 'Zero'),
      ...cuOutputs(d).map((s, i) => P(s.name, 'out', 'right', 24 + i * 22, s.width, s.name)),
    ]
    case 'mux': {
      const n = c.n ?? 2, wd = c.width ?? 32
      return [
        ...Array.from({ length: n }, (_, i) => P(`d${i}`, 'in', 'left', 26 + i * 26, wd, String(i))),
        P('s', 'in', 'top', w / 2, selWidth(n), ''),
        P('y', 'out', 'right', h / 2, wd, ''),
      ]
    }
    case 'adder': return [P('a', 'in', 'left', 20, 32, ''), P('b', 'in', 'left', 60, 32, ''), P('y', 'out', 'right', 40, 32, '')]
    case 'const': return [P('y', 'out', 'right', 13, c.width ?? 32, '')]
    case 'and': case 'or': return [P('a', 'in', 'left', 10, 1, ''), P('b', 'in', 'left', 26, 1, ''), P('y', 'out', 'right', 18, 1, '')]
    case 'not': return [P('a', 'in', 'left', 13, 1, ''), P('y', 'out', 'right', 13, 1, '')]
  }
}

export function portPos(c: Comp, p: PortDef, d: Pick<Design, 'signals'>): [number, number] {
  const { w, h } = sizeOf(c, d)
  switch (p.side) {
    case 'left': return [c.x, c.y + p.at]
    case 'right': return [c.x + w, c.y + p.at]
    case 'top': return [c.x + p.at, c.y]
    case 'bottom': return [c.x + p.at, c.y + h]
  }
}

export const findPort = (c: Comp, id: string, d: Pick<Design, 'signals'>) => portsOf(c, d).find(p => p.id === id)

/** What the palette can add. */
export const PALETTE: { key: string; title: string; make: () => Omit<Comp, 'id' | 'x' | 'y' | 'name'> }[] = [
  { key: 'mux2', title: '2:1 mux', make: () => ({ kind: 'mux', n: 2, width: 32 }) },
  { key: 'mux3', title: '3:1 mux', make: () => ({ kind: 'mux', n: 3, width: 32 }) },
  { key: 'mux4', title: '4:1 mux', make: () => ({ kind: 'mux', n: 4, width: 32 }) },
  { key: 'adder', title: 'Adder', make: () => ({ kind: 'adder' }) },
  { key: 'alu', title: 'ALU', make: () => ({ kind: 'alu' }) },
  { key: 'const', title: 'Constant', make: () => ({ kind: 'const', value: 4, width: 32 }) },
  { key: 'and', title: 'AND gate', make: () => ({ kind: 'and' }) },
  { key: 'or', title: 'OR gate', make: () => ({ kind: 'or' }) },
  { key: 'not', title: 'NOT gate', make: () => ({ kind: 'not' }) },
]

export const KIND_NAME: Record<Kind, string> = {
  pc: 'PC register', imem: 'Instruction memory', fields: 'Instruction fields', rf: 'Register file', ext: 'Extend unit', alu: 'ALU',
  dmem: 'Data memory', cu: 'Control unit', mux: 'Multiplexer', adder: 'Adder', const: 'Constant', and: 'AND gate', or: 'OR gate', not: 'NOT gate',
}

/* ------------------------------------------------------------------ the textbook processor */

export const BOOK_SIGNALS: Signal[] = [
  { name: 'RegWrite', width: 1, book: true },
  { name: 'ImmSrc', width: 2, book: true },
  { name: 'ALUSrc', width: 1, book: true },
  { name: 'MemWrite', width: 1, book: true },
  { name: 'ResultSrc', width: 2, book: true },
  { name: 'Branch', width: 1, book: true },
  { name: 'ALUOp', width: 2, book: true },
  { name: 'Jump', width: 1, book: true },
]

const row = (name: string, op: number, v: string[]): MainRow => ({
  name, op: op.toString(2).padStart(7, '0'), funct3: 'xxx',
  values: Object.fromEntries(BOOK_SIGNALS.map((s, i) => [s.name, v[i]])),
})

/** Harris & Harris Table 7.3 (with jal, Table 7.5): RegWrite ImmSrc ALUSrc MemWrite ResultSrc Branch ALUOp Jump. */
export const BOOK_MAIN: MainRow[] = [
  row('lw', 3, ['1', '00', '1', '0', '01', '0', '00', '0']),
  row('sw', 35, ['0', '01', '1', '1', 'xx', '0', '00', '0']),
  row('R-type', 51, ['1', 'xx', '0', '0', '00', '0', '10', '0']),
  row('beq', 99, ['0', '10', '0', '0', 'xx', '1', '01', '0']),
  row('I-type ALU', 19, ['1', '00', '1', '0', '00', '0', '10', '0']),
  row('jal', 111, ['1', '11', 'x', '0', '10', '0', 'xx', '1']),
]

/** Harris & Harris Table 7.2, as first-match rows (sub must come before add). */
export const BOOK_ALU: AluRow[] = [
  { aluop: '00', funct3: 'xxx', op5: 'x', f75: 'x', ctrl: '000', note: 'lw, sw: add' },
  { aluop: '01', funct3: 'xxx', op5: 'x', f75: 'x', ctrl: '001', note: 'beq: subtract' },
  { aluop: '10', funct3: '000', op5: '1', f75: '1', ctrl: '001', note: 'sub' },
  { aluop: '10', funct3: '000', op5: 'x', f75: 'x', ctrl: '000', note: 'add, addi' },
  { aluop: '10', funct3: '010', op5: 'x', f75: 'x', ctrl: '101', note: 'slt, slti' },
  { aluop: '10', funct3: '110', op5: 'x', f75: 'x', ctrl: '011', note: 'or, ori' },
  { aluop: '10', funct3: '111', op5: 'x', f75: 'x', ctrl: '010', note: 'and, andi' },
]

export function bookDesign(): Design {
  const C = (id: string, kind: Kind, x: number, y: number, name: string, extra: Partial<Comp> = {}): Comp => ({ id, kind, x, y, name, ...extra })
  const comps: Comp[] = [
    C('pcmux', 'mux', 20, 244, 'PCSrc mux', { n: 2, width: 32 }),
    C('pc', 'pc', 80, 253, 'PC'),
    C('imem', 'imem', 170, 243, 'Instruction Memory'),
    C('fields', 'fields', 320, 243, 'Instr'),
    C('cu', 'cu', 440, 20, 'Control Unit'),
    C('rf', 'rf', 520, 311, 'Register File'),
    C('ext', 'ext', 520, 490, 'Extend'),
    C('srcbmux', 'mux', 690, 381, 'ALUSrc mux', { n: 2, width: 32 }),
    C('alu', 'alu', 750, 323, 'ALU'),
    C('dmem', 'dmem', 870, 240, 'Data Memory'),
    C('resmux', 'mux', 1040, 380, 'Result mux', { n: 3, width: 32 }),
    C('four', 'const', 80, 587, '4', { value: 4, width: 32 }),
    C('pcplus4', 'adder', 170, 540, 'PCPlus4'),
    C('pctarget', 'adder', 720, 630, 'PCTarget'),
  ]
  let k = 0
  const W = (fc: string, fp: string, tc: string, tp: string, r: { mid?: number; lane?: number } = {}): Wire => ({ id: `w${k++}`, from: { c: fc, p: fp }, to: { c: tc, p: tp }, ...r })
  const wires: Wire[] = [
    W('pcmux', 'y', 'pc', 'next'),
    W('pc', 'pc', 'imem', 'a'),
    W('imem', 'rd', 'fields', 'instr'),
    W('fields', 'op', 'cu', 'op', { mid: 422 }),
    W('fields', 'f3', 'cu', 'f3', { mid: 428 }),
    W('fields', 'f75', 'cu', 'f75', { mid: 434 }),
    W('fields', 'rs1', 'rf', 'a1'),
    W('fields', 'rs2', 'rf', 'a2'),
    W('fields', 'rd', 'rf', 'a3'),
    W('fields', 'imm', 'ext', 'imm', { mid: 468 }),
    W('rf', 'rd1', 'alu', 'a'),
    W('rf', 'rd2', 'srcbmux', 'd0'),
    W('ext', 'out', 'srcbmux', 'd1', { mid: 650 }),
    W('srcbmux', 'y', 'alu', 'b'),
    W('alu', 'y', 'dmem', 'a', { mid: 840 }),
    W('rf', 'rd2', 'dmem', 'wd', { lane: 480 }),
    W('alu', 'zero', 'cu', 'zero', { lane: 216 }),
    W('alu', 'y', 'resmux', 'd0', { mid: 1014 }),
    W('dmem', 'rd', 'resmux', 'd1', { mid: 1026 }),
    W('pcplus4', 'y', 'resmux', 'd2', { mid: 1032 }),
    W('resmux', 'y', 'rf', 'wd3', { lane: 464 }),
    W('pc', 'pc', 'pcplus4', 'a', { mid: 150 }),
    W('four', 'y', 'pcplus4', 'b'),
    W('pcplus4', 'y', 'pcmux', 'd0', { lane: 470 }),
    W('pctarget', 'y', 'pcmux', 'd1', { lane: 720 }),
    W('pc', 'pc', 'pctarget', 'a', { mid: 150 }),
    W('ext', 'out', 'pctarget', 'b', { mid: 650 }),
    W('cu', 'RegWrite', 'rf', 'we3'),
    W('cu', 'ImmSrc', 'ext', 'src', { mid: 680 }),
    W('cu', 'ALUSrc', 'srcbmux', 's'),
    W('cu', 'ALUControl', 'alu', 'ctrl'),
    W('cu', 'MemWrite', 'dmem', 'we'),
    W('cu', 'ResultSrc', 'resmux', 's'),
    W('cu', 'PCSrc', 'pcmux', 's'),
  ]
  return { comps, wires, signals: BOOK_SIGNALS.map(s => ({ ...s })), main: BOOK_MAIN.map(r => ({ ...r, values: { ...r.values } })), alu: BOOK_ALU.map(r => ({ ...r })) }
}

/** Wires that tie the fixed parts together and can never be moved to another source. */
export const LOCKED = new Set(['pc.pc>imem.a', 'imem.rd>fields.instr', 'fields.op>cu.op', 'fields.f3>cu.f3', 'fields.f75>cu.f75'])
export const wireKey = (w: Wire) => `${w.from.c}.${w.from.p}>${w.to.c}.${w.to.p}`
export const isLocked = (w: Wire) => LOCKED.has(wireKey(w))

/* ------------------------------------------------------------------ editing rules */

export const compById = (d: Design, id: string) => d.comps.find(c => c.id === id)
export const wireInto = (d: Design, r: PortRef) => d.wires.find(w => w.to.c === r.c && w.to.p === r.p)

export type EditResult = { ok: true; design: Design } | { ok: false; why: string }

export function connect(d: Design, a: PortRef, b: PortRef): EditResult {
  const ca = compById(d, a.c), cb = compById(d, b.c)
  if (!ca || !cb) return { ok: false, why: 'That part no longer exists.' }
  const pa = findPort(ca, a.p, d), pb = findPort(cb, b.p, d)
  if (!pa || !pb) return { ok: false, why: 'That port no longer exists.' }
  if (pa.dir === pb.dir) return { ok: false, why: pa.dir === 'in' ? 'Both ends are inputs. A wire goes from an output to an input.' : 'Both ends are outputs. A wire goes from an output to an input.' }
  const [from, to, pf, pt] = pa.dir === 'out' ? [a, b, pa, pb] : [b, a, pb, pa]
  if (from.c === to.c && ca.kind !== 'rf' && ca.kind !== 'dmem') return { ok: false, why: 'A part cannot feed its own input directly.' }
  if (pf.width !== pt.width) return { ok: false, why: `Widths differ: the output is ${pf.width} bit${pf.width > 1 ? 's' : ''}, the input is ${pt.width} bit${pt.width > 1 ? 's' : ''}.` }
  const old = wireInto(d, to)
  if (old && isLocked(old)) return { ok: false, why: 'This connection is fixed: the processor cannot work without it.' }
  if (old && old.from.c === from.c && old.from.p === from.p) return { ok: false, why: 'These two ports are already connected.' }
  const wires = d.wires.filter(w => w !== old)
  const id = `w${Math.max(-1, ...d.wires.map(w => Number(w.id.slice(1)) || 0)) + 1}`
  wires.push({ id, from, to })
  return { ok: true, design: { ...d, wires } }
}

export function removeWire(d: Design, id: string): EditResult {
  const w = d.wires.find(x => x.id === id)
  if (!w) return { ok: false, why: 'That wire no longer exists.' }
  if (isLocked(w)) return { ok: false, why: 'This connection is fixed: the processor cannot work without it.' }
  if (isCore(w.to.c)) return { ok: false, why: `${compById(d, w.to.c)?.name}'s inputs must always be connected. To change it, drag a different wire onto that input; it replaces this one.` }
  return { ok: true, design: { ...d, wires: d.wires.filter(x => x !== w) } }
}

export function removeComp(d: Design, id: string): EditResult {
  const c = compById(d, id)
  if (!c) return { ok: false, why: 'That part no longer exists.' }
  if (isCore(c)) return { ok: false, why: `The ${KIND_NAME[c.kind].toLowerCase()} is a necessary part and cannot be removed.` }
  const feedsCore = d.wires.find(w => w.from.c === id && isCore(w.to.c))
  if (feedsCore) {
    const t = compById(d, feedsCore.to.c)!
    const port = findPort(t, feedsCore.to.p, d)
    return { ok: false, why: `${c.name} drives ${t.name} (${port?.label || feedsCore.to.p}), which must always be connected. Connect that input to something else first.` }
  }
  return { ok: true, design: { ...d, comps: d.comps.filter(x => x !== c), wires: d.wires.filter(w => w.from.c !== id && w.to.c !== id) } }
}

export function addComp(d: Design, base: Omit<Comp, 'id' | 'x' | 'y' | 'name'>, x: number, y: number): { design: Design; id: string } {
  const prefix = base.kind === 'mux' ? 'mux' : base.kind
  let i = 1
  while (d.comps.some(c => c.id === `${prefix}${i}`)) i++
  const id = `${prefix}${i}`
  const name = base.kind === 'mux' ? `Mux ${i}` : base.kind === 'const' ? String(base.value ?? 0) : `${KIND_NAME[base.kind]} ${i}`
  return { design: { ...d, comps: [...d.comps, { ...base, id, x: Math.round(x), y: Math.round(y), name }] }, id }
}

/** The free spot nearest to (x, y) for a part of the given kind, so new parts do not land on old ones. */
export function freeSpot(d: Design, base: Omit<Comp, 'id' | 'x' | 'y' | 'name'>, x: number, y: number): [number, number] {
  const probe = { ...base, id: '_', x: 0, y: 0, name: '' } as Comp
  const { w, h } = sizeOf(probe, d)
  const M = 24
  const clear = (px: number, py: number) => d.comps.every(c => {
    const s = sizeOf(c, d)
    return px + w + M <= c.x || c.x + s.w + M <= px || py + h + M <= c.y || c.y + s.h + M <= py
  })
  const g = (v: number) => Math.round(v / 10) * 10
  for (let r = 0; r <= 1200; r += 20) {
    for (let a = 0; a < 16; a++) {
      const px = g(x + r * Math.cos((a / 16) * 2 * Math.PI)), py = g(y + r * Math.sin((a / 16) * 2 * Math.PI))
      if (clear(px, py)) return [px, py]
      if (r === 0) break
    }
  }
  return [g(x), g(y)]
}

/**
 * Change a part's settings. Wires to ports that disappear or change width are removed, but the change is
 * refused if that would disconnect an input of a necessary part.
 */
export function updateComp(d: Design, id: string, patch: Partial<Comp>): EditResult {
  const c = compById(d, id)
  if (!c) return { ok: false, why: 'That part no longer exists.' }
  const clean: Partial<Comp> = { ...patch }
  if (clean.n !== undefined) clean.n = Math.max(2, Math.min(4, Math.round(clean.n) || 2))
  if (clean.width !== undefined && !WIDTH_CHOICES.includes(clean.width)) clean.width = 32
  if (clean.value !== undefined) clean.value = Math.max(0, Math.min(0xffffffff, Math.floor(Number(clean.value) || 0)))
  delete clean.id; delete clean.kind
  // settings only exist on the parts that have them
  if (c.kind !== 'mux') delete clean.n
  if (c.kind !== 'mux' && c.kind !== 'const') delete clean.width
  if (c.kind !== 'const') delete clean.value
  if (clean.name !== undefined) clean.name = String(clean.name).slice(0, 40)
  if (clean.x !== undefined) clean.x = Math.round(Number(clean.x) || 0)
  if (clean.y !== undefined) clean.y = Math.round(Number(clean.y) || 0)
  const nd = { ...d, comps: d.comps.map(x => (x.id === id ? { ...x, ...clean } : x)) }
  const broken = nd.wires.find(w => isCore(w.to.c) && !wireFits(nd, w))
  if (broken) {
    const t = compById(nd, broken.to.c)!
    return { ok: false, why: `${c.name} drives ${t.name} (${findPort(t, broken.to.p, nd)?.label || broken.to.p}), which must always be connected, and this change would not fit that input any more. Rewire that input first.` }
  }
  return { ok: true, design: { ...nd, wires: nd.wires.filter(w => wireFits(nd, w)) } }
}

export const WIDTH_CHOICES = [1, 2, 3, 5, 32]

export function wireFits(d: Design, w: Wire): boolean {
  const ca = compById(d, w.from.c), cb = compById(d, w.to.c)
  if (!ca || !cb) return false
  const pa = findPort(ca, w.from.p, d), pb = findPort(cb, w.to.p, d)
  return !!pa && !!pb && pa.width === pb.width
}

/* ------------------------------------------------------------------ control tables */

export const bitsOk = (s: string, w: number, x = true) => new RegExp(`^[01${x ? 'x' : ''}]{${w}}$`).test(s)
export const matches = (pattern: string, value: number, w: number) => {
  const b = value.toString(2).padStart(w, '0')
  return [...pattern].every((ch, i) => ch === 'x' || ch === b[i])
}
export const bitsVal = (s: string) => parseInt((s || '0').replace(/x/g, '0'), 2) || 0

export function addSignal(d: Design, name: string, width: number): EditResult {
  const n = name.trim()
  if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(n)) return { ok: false, why: 'Use a name that starts with a letter, with letters, digits or _.' }
  if (d.signals.some(s => s.name.toLowerCase() === n.toLowerCase()) || ['alucontrol', 'pcsrc'].includes(n.toLowerCase())) return { ok: false, why: `There is already a signal called ${n}.` }
  if (['op', 'f3', 'f75', 'zero', 'funct3', 'funct7'].includes(n.toLowerCase())) return { ok: false, why: `${n} is the name of a control unit input. Choose another name.` }
  if (n.length > 16) return { ok: false, why: 'Use at most 16 characters.' }
  if (!(width >= 1 && width <= 5)) return { ok: false, why: 'Width must be 1 to 5 bits.' }
  return {
    ok: true,
    design: { ...d, signals: [...d.signals, { name: n, width, book: false }], main: d.main.map(r => ({ ...r, values: { ...r.values, [n]: '0'.repeat(width) } })) },
  }
}

export function removeSignal(d: Design, name: string): EditResult {
  const s = d.signals.find(x => x.name === name)
  if (!s) return { ok: false, why: 'No such signal.' }
  if (s.book) return { ok: false, why: `${name} is one of the book's control signals and cannot be removed.` }
  const used = d.wires.find(w => w.from.c === 'cu' && w.from.p === name && isCore(w.to.c))
  if (used) return { ok: false, why: `${name} drives ${compById(d, used.to.c)?.name}, which must always be connected. Rewire that input first.` }
  return {
    ok: true,
    design: {
      ...d,
      signals: d.signals.filter(x => x !== s),
      main: d.main.map(r => { const v = { ...r.values }; delete v[name]; return { ...r, values: v } }),
      wires: d.wires.filter(w => !(w.from.c === 'cu' && w.from.p === name)),
    },
  }
}

/* ------------------------------------------------------------------ simulation */

export interface MachineState { pc: number; regs: number[]; mem: Map<number, number> }
export interface Program { base: number; words: number[] }

const u32 = (x: number) => x >>> 0
const mask = (w: number) => (w >= 32 ? 0xffffffff : (1 << w) - 1)
const sext = (v: number, bits: number) => (v << (32 - bits)) >> (32 - bits)
/** The word-aligned address, always as an unsigned number (so 0xFFFFFFFC is not stored as −4). */
export const wordAddr = (a: number) => (a & ~3) >>> 0

export function extendImm(imm25: number, src: number): number {
  const i = u32(imm25 << 7) // put the 25 bits back at Instr[31:7]
  switch (src & 3) {
    case 0: return u32(sext(i >>> 20, 12))
    case 1: return u32(sext(((i >>> 25) << 5) | ((i >>> 7) & 0x1f), 12))
    case 2: return u32(sext((((i >>> 31) & 1) << 12) | (((i >>> 7) & 1) << 11) | (((i >>> 25) & 0x3f) << 5) | (((i >>> 8) & 0xf) << 1), 13))
    default: return u32(sext((((i >>> 31) & 1) << 20) | (((i >>> 12) & 0xff) << 12) | (((i >>> 20) & 1) << 11) | (((i >>> 21) & 0x3ff) << 1), 21))
  }
}

export function aluCompute(a: number, b: number, ctrl: number): number {
  switch (ctrl) {
    case 0b000: return u32(a + b)
    case 0b001: return u32(a - b)
    case 0b010: return u32(a & b)
    case 0b011: return u32(a | b)
    case 0b101: return (a | 0) < (b | 0) ? 1 : 0
    default: return 0
  }
}

export interface CuInfo { mainRow: number | null; aluRow: number | null; values: Record<string, number>; raw: Record<string, string> }

export function controlUnit(d: Design, op: number, f3: number, f75: number, zero: number): CuInfo {
  const mainRow = d.main.findIndex(r => r.op === op.toString(2).padStart(7, '0') && matches(r.funct3, f3, 3))
  const raw: Record<string, string> = {}
  const values: Record<string, number> = {}
  for (const s of d.signals) {
    raw[s.name] = mainRow >= 0 ? (d.main[mainRow].values[s.name] ?? '0'.repeat(s.width)) : '0'.repeat(s.width)
    values[s.name] = bitsVal(raw[s.name]) & mask(s.width)
  }
  const op5 = (op >> 5) & 1
  const aluRow = d.alu.findIndex(r => matches(r.aluop, values.ALUOp ?? 0, 2) && matches(r.funct3, f3, 3) && matches(r.op5, op5, 1) && matches(r.f75, f75, 1))
  raw.ALUControl = aluRow >= 0 ? d.alu[aluRow].ctrl : '000'
  values.ALUControl = bitsVal(raw.ALUControl) & 7
  values.PCSrc = ((values.Branch ?? 0) & zero) | (values.Jump ?? 0)
  raw.PCSrc = String(values.PCSrc)
  return { mainRow: mainRow >= 0 ? mainRow : null, aluRow: aluRow >= 0 ? aluRow : null, values, raw }
}

export interface CycleResult {
  /** Value on every output port: key `comp.port`. */
  out: Map<string, number>
  /** Value seen at every input port (0 when unconnected). */
  inp: Map<string, number>
  cu: CuInfo
  instr: number
  next: MachineState
  regWrite: { reg: number; value: number } | null
  memWrite: { addr: number; value: number } | null
  /** Problems found while evaluating (combinational loop, unconnected inputs that were read). */
  problems: string[]
}

export class LoopError extends Error {}

export function cycle(d: Design, st: MachineState, prog: Program): CycleResult {
  const byId = new Map(d.comps.map(c => [c.id, c]))
  const into = new Map(d.wires.filter(w => wireFits(d, w)).map(w => [`${w.to.c}.${w.to.p}`, w]))
  const out = new Map<string, number>()
  const inp = new Map<string, number>()
  const visiting = new Set<string>()
  const problems: string[] = []
  const unconnected = new Set<string>()
  let cuInfo: CuInfo | null = null

  const fetch = (addr: number) => {
    const i = (addr - prog.base) / 4
    return Number.isInteger(i) && i >= 0 && i < prog.words.length ? prog.words[i] : 0
  }

  const input = (c: Comp, p: string): number => {
    const key = `${c.id}.${p}`
    if (inp.has(key)) return inp.get(key)!
    const w = into.get(key)
    let v = 0
    if (w) v = output(byId.get(w.from.c)!, w.from.p)
    else unconnected.add(key)
    inp.set(key, v)
    return v
  }

  // the decoders only need op, funct3 and funct7₅; Zero is read only by the PCSrc logic
  const cu = (c: Comp) => {
    if (!cuInfo) cuInfo = controlUnit(d, input(c, 'op'), input(c, 'f3'), input(c, 'f75'), 0)
    return cuInfo
  }

  function output(c: Comp, p: string): number {
    const key = `${c.id}.${p}`
    if (out.has(key)) return out.get(key)!
    if (visiting.has(key)) throw new LoopError(`Combinational loop through ${c.name}: its output feeds back into its own input without passing through the PC, register file or memory.`)
    visiting.add(key)
    const I = (q: string) => input(c, q)
    let v = 0
    switch (c.kind) {
      case 'pc': v = st.pc; break
      case 'imem': v = fetch(I('a')); break
      case 'fields': {
        const x = I('instr')
        v = p === 'op' ? x & 0x7f : p === 'f3' ? (x >>> 12) & 7 : p === 'f75' ? (x >>> 30) & 1 : p === 'rs1' ? (x >>> 15) & 31 : p === 'rs2' ? (x >>> 20) & 31 : p === 'rd' ? (x >>> 7) & 31 : x >>> 7
        break
      }
      case 'rf': { const a = I(p === 'rd1' ? 'a1' : 'a2'); v = a === 0 ? 0 : st.regs[a]; break }
      case 'ext': v = extendImm(I('imm'), I('src')); break
      case 'alu': {
        const r = aluCompute(I('a'), I('b'), I('ctrl'))
        v = p === 'zero' ? (r === 0 ? 1 : 0) : r
        break
      }
      case 'dmem': v = st.mem.get(wordAddr(I('a'))) ?? 0; break
      case 'cu': {
        const info = cu(c)
        if (p === 'PCSrc') {
          info.values.PCSrc = ((info.values.Branch ?? 0) & I('zero')) | (info.values.Jump ?? 0)
          info.raw.PCSrc = String(info.values.PCSrc)
        }
        v = info.values[p] ?? 0
        break
      }
      case 'mux': { const s = I('s'); v = s < (c.n ?? 2) ? I(`d${s}`) : 0; break }
      case 'adder': v = u32(I('a') + I('b')); break
      case 'const': v = (c.value ?? 0) & mask(c.width ?? 32); break
      case 'and': v = I('a') & I('b') & 1; break
      case 'or': v = (I('a') | I('b')) & 1; break
      case 'not': v = (I('a') ^ 1) & 1; break
    }
    const pd = findPort(c, p, d)
    v = u32(v) & mask(pd?.width ?? 32)
    if ((pd?.width ?? 32) >= 32) v = u32(v)
    visiting.delete(key)
    out.set(key, v)
    return v
  }

  // evaluate everything (so the drawing can show every wire), then the clock edge
  for (const c of d.comps) {
    for (const p of portsOf(c, d)) {
      if (p.dir === 'out') output(c, p.id)
      else input(c, p.id)
    }
  }
  const get = (id: string, p: string) => input(byId.get(id)!, p)
  const regs = st.regs.slice()
  const mem = new Map(st.mem)
  let regWrite: CycleResult['regWrite'] = null
  let memWrite: CycleResult['memWrite'] = null
  if (get('rf', 'we3')) {
    const a3 = get('rf', 'a3')
    if (a3 !== 0) { regs[a3] = get('rf', 'wd3'); regWrite = { reg: a3, value: regs[a3] } }
  }
  if (get('dmem', 'we')) {
    const addr = wordAddr(get('dmem', 'a'))
    mem.set(addr, get('dmem', 'wd'))
    memWrite = { addr, value: get('dmem', 'wd') }
  }
  for (const k of unconnected) {
    const [cid, pid] = k.split('.')
    const c = byId.get(cid)!
    problems.push(`${c.name}: input ${findPort(c, pid, d)?.label || pid} is not connected, so it reads 0.`)
  }
  const info = cuInfo ?? controlUnit(d, 0, 0, 0, 0)
  return { out, inp, cu: info, instr: fetch(st.pc), next: { pc: get('pc', 'next'), regs, mem }, regWrite, memWrite, problems }
}

export function initialState(prog: Program, regs: Record<number, number>, mem: Record<number, number>): MachineState {
  const r = new Array<number>(32).fill(0)
  for (const [k, v] of Object.entries(regs)) { const i = Number(k); if (i > 0 && i < 32) r[i] = u32(v) }
  const m = new Map<number, number>()
  for (const [k, v] of Object.entries(mem)) m.set(wordAddr(Number(k)), u32(v))
  return { pc: prog.base, regs: r, mem: m }
}

export const inProgram = (prog: Program, pc: number) => pc >= prog.base && pc < prog.base + 4 * prog.words.length && (pc - prog.base) % 4 === 0

/* ------------------------------------------------------------------ parsing the machine code and setup boxes */

export interface ParsedCode { words: number[]; errors: { line: number; msg: string }[] }

/** One word per line: hex (0x optional) or 32-bit binary; `#` or `//` starts a comment. */
export function parseMachineCode(text: string): ParsedCode {
  const words: number[] = []
  const errors: ParsedCode['errors'] = []
  text.replace(/\r/g, '').split('\n').forEach((raw, i) => {
    const t = raw.replace(/(#|\/\/).*$/, '').trim().replace(/_/g, '')
    if (!t) return
    if (/^[01]{32}$/.test(t)) words.push(parseInt(t, 2) >>> 0)
    else if (/^(0x)?[0-9a-f]{1,8}$/i.test(t)) words.push(parseInt(t.replace(/^0x/i, ''), 16) >>> 0)
    else errors.push({ line: i + 1, msg: `"${t}" is not a 32-bit word. Write it as hex (0x00500093) or as 32 binary digits.` })
  })
  return { words, errors }
}

export interface ParsedSetup { regs: Record<number, number>; mem: Record<number, number>; errors: { line: number; msg: string }[] }

/** Lines like `x9 = 0x2000` or `mem[0x2000] = 42`. */
export function parseSetup(text: string): ParsedSetup {
  const regs: Record<number, number> = {}
  const mem: Record<number, number> = {}
  const errors: ParsedSetup['errors'] = []
  const num = (s: string) => {
    const t = s.trim()
    if (/^-?\d+$/.test(t)) return Number(t) >>> 0
    if (/^0x[0-9a-f]+$/i.test(t)) return parseInt(t, 16) >>> 0
    if (/^0b[01]+$/i.test(t)) return parseInt(t.slice(2), 2) >>> 0
    return null
  }
  text.replace(/\r/g, '').split('\n').forEach((raw, i) => {
    const t = raw.replace(/(#|\/\/).*$/, '').trim()
    if (!t) return
    let m = /^x(\d{1,2})\s*=\s*(\S+)$/i.exec(t)
    if (m && Number(m[1]) >= 1 && Number(m[1]) <= 31 && num(m[2]) !== null) { regs[Number(m[1])] = num(m[2])!; return }
    m = /^mem\s*\[\s*(\S+?)\s*\]\s*=\s*(\S+)$/i.exec(t)
    if (m && num(m[1]) !== null && num(m[2]) !== null) { mem[wordAddr(num(m[1])!)] = num(m[2])!; return }
    errors.push({ line: i + 1, msg: `Write "x5 = 10" or "mem[0x2000] = 42".` })
  })
  return { regs, mem, errors }
}

/* ------------------------------------------------------------------ validation */

/** Everything that affects what the processor computes (not positions, names or wire routes). */
export function logicKey(d: Design): string {
  return JSON.stringify([
    d.comps.map(c => [c.id, c.kind, c.n, c.width, c.value]),
    d.wires.map(w => [w.from.c, w.from.p, w.to.c, w.to.p]),
    d.signals, d.main, d.alu,
  ])
}

/** A combinational loop, if evaluating the design finds one. */
export function loopIssue(d: Design): string | null {
  try { cycle(d, { pc: 0, regs: new Array<number>(32).fill(0), mem: new Map() }, { base: 0, words: [0] }); return null } catch (e) { return e instanceof LoopError ? e.message : String(e) }
}

const CORE_KIND: Record<string, Kind> = { pc: 'pc', imem: 'imem', fields: 'fields', rf: 'rf', ext: 'ext', alu: 'alu', dmem: 'dmem', cu: 'cu' }
const KINDS: Kind[] = ['pc', 'imem', 'fields', 'rf', 'ext', 'alu', 'dmem', 'cu', 'mux', 'adder', 'const', 'and', 'or', 'not']

/**
 * Check a design read from storage and repair what can be repaired (bad wires, bad table cells).
 * Returns null when the necessary parts or their connections are not intact, so the caller starts from the book.
 */
export function sanitizeDesign(raw: unknown): Design | null {
  try {
    const r = raw as Design
    if (!r || !Array.isArray(r.comps) || !Array.isArray(r.wires) || !Array.isArray(r.signals) || !Array.isArray(r.main) || !Array.isArray(r.alu)) return null
    const fin = (v: unknown) => typeof v === 'number' && Number.isFinite(v)
    const ids = new Set<string>()
    const comps: Comp[] = []
    for (const c of r.comps) {
      if (!c || typeof c.id !== 'string' || !KINDS.includes(c.kind) || !fin(c.x) || !fin(c.y) || ids.has(c.id)) return null
      const single = Object.values(CORE_KIND).includes(c.kind) && c.kind !== 'alu'
      if (single && CORE_KIND[c.id] !== c.kind) return null // a second PC, register file, … is not allowed
      ids.add(c.id)
      const out: Comp = { id: c.id, kind: c.kind, x: Math.round(c.x), y: Math.round(c.y), name: typeof c.name === 'string' ? c.name.slice(0, 40) : c.id }
      if (c.kind === 'mux') { out.n = fin(c.n) ? Math.max(2, Math.min(4, Math.round(c.n!))) : 2; out.width = WIDTH_CHOICES.includes(c.width!) ? c.width : 32 }
      if (c.kind === 'const') { out.value = fin(c.value) ? Math.max(0, Math.min(0xffffffff, Math.floor(c.value!))) : 0; out.width = WIDTH_CHOICES.includes(c.width!) ? c.width : 32 }
      comps.push(out)
    }
    for (const [id, kind] of Object.entries(CORE_KIND)) if (comps.find(c => c.id === id)?.kind !== kind) return null

    const names = new Set<string>()
    const signals: Signal[] = []
    for (const s of r.signals) {
      if (!s || typeof s.name !== 'string' || !/^[A-Za-z][A-Za-z0-9_]*$/.test(s.name) || names.has(s.name.toLowerCase()) || !(s.width >= 1 && s.width <= 5)) return null
      names.add(s.name.toLowerCase())
      const book = BOOK_SIGNALS.find(b => b.name === s.name)
      if (book && book.width !== s.width) return null
      signals.push({ name: s.name, width: s.width, book: !!book })
    }
    if (!BOOK_SIGNALS.every(b => signals.some(s => s.name === b.name))) return null
    if (signals.some(s => !s.book && ['alucontrol', 'pcsrc', 'op', 'f3', 'f75', 'zero'].includes(s.name.toLowerCase()))) return null

    const str = (v: unknown, fallback: string) => (typeof v === 'string' ? v : fallback)
    const main: MainRow[] = r.main.filter(m => m && typeof m === 'object').map(m => ({
      name: str(m.name, '').slice(0, 40),
      op: bitsOk(str(m.op, ''), 7, false) ? m.op : '0000000',
      funct3: bitsOk(str(m.funct3, ''), 3) ? m.funct3 : 'xxx',
      values: Object.fromEntries(signals.map(s => { const v = m.values?.[s.name]; return [s.name, typeof v === 'string' && bitsOk(v, s.width) ? v : '0'.repeat(s.width)] })),
    }))
    const alu: AluRow[] = r.alu.filter(a => a && bitsOk(str(a.aluop, ''), 2) && bitsOk(str(a.funct3, ''), 3) && bitsOk(str(a.op5, ''), 1) && bitsOk(str(a.f75, ''), 1) && bitsOk(str(a.ctrl, ''), 3, false))
      .map(a => ({ aluop: a.aluop, funct3: a.funct3, op5: a.op5, f75: a.f75, ctrl: a.ctrl, note: str(a.note, '').slice(0, 60) }))

    const d: Design = { comps, wires: [], signals, main, alu }
    const taken = new Set<string>()
    let k = 0
    for (const w of r.wires) {
      if (!w || !w.from || !w.to || typeof w.from.c !== 'string' || typeof w.from.p !== 'string' || typeof w.to.c !== 'string' || typeof w.to.p !== 'string') continue
      const cand: Wire = { id: `w${k}`, from: { c: w.from.c, p: w.from.p }, to: { c: w.to.c, p: w.to.p } }
      if (fin(w.mid)) cand.mid = w.mid
      if (fin(w.lane)) cand.lane = w.lane
      const a = compById(d, cand.from.c), b = compById(d, cand.to.c)
      if (!a || !b || findPort(a, cand.from.p, d)?.dir !== 'out' || findPort(b, cand.to.p, d)?.dir !== 'in' || !wireFits(d, cand)) continue
      const key = `${cand.to.c}.${cand.to.p}`
      if (taken.has(key)) continue
      taken.add(key); d.wires.push(cand); k++
    }
    if (![...LOCKED].every(lk => d.wires.some(w => wireKey(w) === lk))) return null
    for (const id of CORE_IDS) for (const p of portsOf(compById(d, id)!, d)) if (p.dir === 'in' && !taken.has(`${id}.${p.id}`)) return null
    return d
  } catch { return null }
}

export function designIssues(d: Design): string[] {
  const issues: string[] = []
  for (const w of d.wires) if (!wireFits(d, w)) {
    const a = compById(d, w.from.c), b = compById(d, w.to.c)
    issues.push(`The wire from ${a?.name ?? w.from.c} to ${b?.name ?? w.to.c} (${w.to.p}) connects different widths and is ignored.`)
  }
  for (const c of d.comps) for (const p of portsOf(c, d)) {
    if (p.dir === 'in' && !wireInto(d, { c: c.id, p: p.id })) issues.push(`${c.name}: input ${p.label || p.id} is not connected (reads 0).`)
  }
  const seen = new Map<string, number>()
  d.main.forEach((r, i) => {
    if (!bitsOk(r.op, 7, false)) issues.push(`Main decoder row ${i + 1} (${r.name}): the opcode must be 7 bits of 0 and 1.`)
    const k = `${r.op}/${r.funct3}`
    if (seen.has(k)) issues.push(`Main decoder rows ${seen.get(k)! + 1} and ${i + 1} match the same instructions; only the first one is used.`)
    seen.set(k, i)
  })
  return issues
}
