/**
 * Carry-lookahead adder (Harris & Harris, section 5.2.1, Figure 5.6), built as a real gate netlist.
 *
 *   column i:   G_i = A_i & B_i          P_i = A_i | B_i                      (one 2-input gate each)
 *   block i:j:  G_i:j = G_i + P_i (G_i-1 + P_i-1 ( … G_j))                     (Eq. 5.3, an AND/OR chain)
 *               P_i:j = P_i P_i-1 … P_j                                        (Eq. 5.4, a tree of 2-input ANDs)
 *               C_i   = G_i:j + P_i:j C_j-1                                    (Eq. 5.5, one AND + one OR)
 *   inside each block a ripple-carry adder of full adders makes the sums.
 *
 * Timing follows the book (Eq. 5.6): a block's carry-out is one AND-OR stage, t_AND_OR = 2 gates, that
 * starts once the block's lookahead signals G and P are ready (t_pg + t_pg_block) and its carry-in has
 * arrived. So the AND gate P·C_in is timed from the later of G, P and C_in, in every block, block 0
 * included, and the circuit's delay is exactly Eq. 5.6 (generalised to uneven blocks by textbook()).
 *
 * Every signal carries its logic value for the numbers being added and its worst-case arrival time
 * (static timing: each 2-input gate costs tGate, each full adder tFA, inputs arrive at 0). `from` points
 * at the input that arrived last, so the critical path can be traced back from any output.
 */

export type Bit = 0 | 1
export type ShortAt = 'msb' | 'lsb'

export interface AdderConfig {
  n: number
  k: number
  /** Where the shorter block goes when k does not divide n. */
  shortAt: ShortAt
  tGate: number
  tFA: number
}

export interface Block {
  index: number
  lo: number
  hi: number
  size: number
}

export type SigKind = 'input' | 'and' | 'or' | 'fa' | 'andtree' | 'wire'
/** Which part of the circuit a signal belongs to — used to group the critical path. */
export type SigPart = 'input' | 'pg' | 'gchain' | 'ptree' | 'cout' | 'fa'

export interface Sig {
  id: string
  v: Bit
  t: number
  kind: SigKind
  part: SigPart
  block: number // -1 for adder inputs
  /** The input that arrived last (ties: the first listed input). */
  from?: string
}

export interface BlockSignals {
  block: Block
  cin: string
  /** chain[m] for m = 1 … size-1: the AND (P · G_prev) and OR (G + AND) for column lo+m. */
  chain: { and: string; or: string }[]
  G: string
  P: string
  /** AND(P, Cin) */
  pc: string
  cout: string
}

export interface AdderResult {
  cfg: AdderConfig
  blocks: Block[]
  sigs: Map<string, Sig>
  bsig: BlockSignals[]
  sum: bigint
  cout: Bit
  /** Latest arrival over every sum bit and Cout. */
  delay: number
  /** Output with the latest arrival (end of the critical path). */
  last: string
  /** Signal ids from an input to `last`. */
  path: string[]
}

export const MAX_N = 64

/** Split n bits into blocks of k; the remainder block sits at the MSB or LSB end. Block 0 is the LSB block. */
export function partition(n: number, k: number, shortAt: ShortAt = 'msb'): Block[] {
  const kk = Math.max(1, Math.min(k, n))
  const full = Math.floor(n / kk)
  const rem = n % kk
  const sizes: number[] = Array(full).fill(kk)
  if (rem) { if (shortAt === 'msb') sizes.push(rem); else sizes.unshift(rem) }
  let lo = 0
  return sizes.map((size, index) => { const b = { index, lo, hi: lo + size - 1, size }; lo += size; return b })
}

const bitOf = (x: bigint, i: number): Bit => (((x >> BigInt(i)) & 1n) === 1n ? 1 : 0)
export const maskN = (n: number) => (1n << BigInt(n)) - 1n

export function evaluate(cfg: AdderConfig, a: bigint, b: bigint, cin: Bit): AdderResult {
  const { n, tGate, tFA } = cfg
  const blocks = partition(n, cfg.k, cfg.shortAt)
  const sigs = new Map<string, Sig>()
  const get = (id: string) => sigs.get(id)!
  const put = (s: Sig) => { sigs.set(s.id, s); return s.id }
  const latest = (ins: string[]) => ins.reduce((best, id) => (get(id).t > get(best).t ? id : best), ins[0])
  const gate = (id: string, kind: 'and' | 'or', part: SigPart, block: number, ins: string[]) => {
    const vs = ins.map(i => get(i).v)
    const v: Bit = kind === 'and' ? (vs.every(x => x === 1) ? 1 : 0) : (vs.some(x => x === 1) ? 1 : 0)
    const from = latest(ins)
    return put({ id, v, t: get(from).t + tGate, kind, part, block, from })
  }

  put({ id: 'cin', v: cin, t: 0, kind: 'input', part: 'input', block: -1 })
  for (let i = 0; i < n; i++) {
    put({ id: `a${i}`, v: bitOf(a, i), t: 0, kind: 'input', part: 'input', block: -1 })
    put({ id: `b${i}`, v: bitOf(b, i), t: 0, kind: 'input', part: 'input', block: -1 })
  }

  const bsig: BlockSignals[] = []
  let carry = 'cin'
  for (const blk of blocks) {
    const j = blk.index
    // column generate / propagate
    for (let i = blk.lo; i <= blk.hi; i++) {
      gate(`g${i}`, 'and', 'pg', j, [`a${i}`, `b${i}`])
      gate(`p${i}`, 'or', 'pg', j, [`a${i}`, `b${i}`])
    }
    // block generate: AND/OR chain from the least significant column up (Eq. 5.3)
    const chain: { and: string; or: string }[] = []
    let G = `g${blk.lo}`
    for (let m = 1; m < blk.size; m++) {
      const i = blk.lo + m
      const and = gate(`B${j}.and${m}`, 'and', 'gchain', j, [G, `p${i}`])
      const or = gate(`B${j}.or${m}`, 'or', 'gchain', j, [and, `g${i}`])
      chain.push({ and, or })
      G = or
    }
    // block propagate: AND of every column, as a balanced tree of 2-input gates (Eq. 5.4)
    let P = `p${blk.lo}`
    if (blk.size > 1) {
      const ins = Array.from({ length: blk.size }, (_, m) => `p${blk.lo + m}`)
      const from = latest(ins)
      const levels = Math.ceil(Math.log2(blk.size))
      P = put({ id: `B${j}.P`, v: ins.every(x => get(x).v === 1) ? 1 : 0, t: get(from).t + levels * tGate, kind: 'andtree', part: 'ptree', block: j, from })
    }
    // carry out (Eq. 5.5), timed the book's way: the AND-OR stage starts when G, P and C_in are all
    // ready, so the AND gate waits for G even if P and C_in are earlier (ties go to G)
    const pcFrom = latest([G, P, carry])
    const pc = put({ id: `B${j}.pc`, v: get(P).v && get(carry).v ? 1 : 0, t: get(pcFrom).t + tGate, kind: 'and', part: 'cout', block: j, from: pcFrom })
    const cout = gate(`B${j}.cout`, 'or', 'cout', j, [G, pc])
    // ripple-carry adder inside the block makes the sums
    let c = carry
    for (let i = blk.lo; i <= blk.hi; i++) {
      const ins = [c, `a${i}`, `b${i}`]
      const s = get(`a${i}`).v + get(`b${i}`).v + get(c).v
      const from = latest(ins)
      const t = get(from).t + tFA
      put({ id: `s${i}`, v: (s & 1) as Bit, t, kind: 'fa', part: 'fa', block: j, from })
      put({ id: `c${i + 1}`, v: (s >> 1) as Bit, t, kind: 'fa', part: 'fa', block: j, from })
      c = `c${i + 1}`
    }
    bsig.push({ block: blk, cin: carry, chain, G, P, pc, cout })
    carry = cout
  }

  let sum = 0n
  for (let i = 0; i < n; i++) if (get(`s${i}`).v) sum |= 1n << BigInt(i)
  const outs = [...Array.from({ length: n }, (_, i) => `s${i}`), carry]
  // latest output; on a tie prefer the most significant sum bit
  let last = outs[0]
  for (const o of outs) if (get(o).t >= get(last).t) last = o
  const path: string[] = []
  for (let id: string | undefined = last; id; id = get(id).from) path.unshift(id)

  return { cfg, blocks, sigs, bsig, sum, cout: get(carry).v, delay: get(last).t, last, path }
}

/** Arrival times only (the circuit's timing does not depend on the numbers). */
export const delayOf = (cfg: AdderConfig) => evaluate(cfg, 0n, 0n, 0).delay

// ------------------------------------------------------------------ textbook formula

export interface TextbookEstimate {
  /** false when Eq. 5.6 does not describe the circuit (a single block is just a ripple-carry adder). */
  applies: boolean
  /** k divides N, so Eq. 5.6 is used exactly as printed. */
  uniform: boolean
  tpg: number
  tpgBlock: number
  tAndOr: number
  kMax: number
  /**
   * For each block j: the estimate if the critical path ends in block j's ripple-carry adder.
   * `from` is the block whose G chain the carry waits for, `tpgBlock` that chain's delay, and `stages`
   * the AND/OR stages from there to block j.
   */
  perBlock: { block: Block; from: number; tpgBlock: number; stages: number; total: number }[]
  /** Block whose term is largest (for uniform blocks, always the last one). */
  endBlock: number
  total: number
}

/**
 * Equation 5.6:  t_CLA = t_pg + t_pg_block + (N/k − 1) t_AND_OR + k t_FA
 * with t_pg = one gate, t_pg_block = 2(k−1) gates (the G chain) and t_AND_OR = 2 gates, as in Example 5.1.
 *
 * The equation assumes the critical path ends in the last block. With uneven blocks that is not always
 * true: if the last block is short, the block before it may finish later. So the same terms are applied
 * to every block j — the carry reaches block j after j AND/OR stages, then ripples through its k_j full
 * adders — and the largest wins. Each block's own G chain is used (2(k_i − 1) gates): if the LSB block
 * is short its G is ready early, and the carry waits for block 1's G instead. For uniform blocks this is
 * exactly Eq. 5.6.
 *
 * Like the textbook, this counts the sum bits only. If full adders are faster than an AND/OR stage, the
 * final C_out (one more AND/OR) can finish after the last sum bit; the estimate does not count that.
 */
export function textbook(cfg: AdderConfig): TextbookEstimate {
  const blocks = partition(cfg.n, cfg.k, cfg.shortAt)
  const kMax = Math.max(...blocks.map(b => b.size))
  const tpg = cfg.tGate
  const tpgBlock = 2 * (kMax - 1) * cfg.tGate
  const tAndOr = 2 * cfg.tGate
  const gReady = (b: Block) => tpg + 2 * (b.size - 1) * cfg.tGate
  const perBlock = blocks.map(block => {
    const j = block.index
    // block 0's adders start from Cin straight away
    if (j === 0) return { block, from: 0, tpgBlock: 0, stages: 0, total: block.size * cfg.tFA }
    // later blocks wait for the lookahead carry: it leaves block i once G_i is ready, then takes one
    // AND/OR stage per block. The slowest source block i decides (ties: the lowest block, most stages).
    let from = 0, carry = -1
    for (let i = 0; i < j; i++) {
      const t = gReady(blocks[i]) + (j - i) * tAndOr
      if (t > carry) { carry = t; from = i }
    }
    return { block, from, tpgBlock: 2 * (blocks[from].size - 1) * cfg.tGate, stages: j - from, total: carry + block.size * cfg.tFA }
  })
  let endBlock = 0
  perBlock.forEach((p, i) => { if (p.total >= perBlock[endBlock].total) endBlock = i })
  return {
    applies: blocks.length > 1,
    uniform: cfg.n % Math.min(cfg.k, cfg.n) === 0,
    tpg, tpgBlock, tAndOr, kMax, perBlock, endBlock,
    total: perBlock[endBlock].total,
  }
}

export const rippleDelay = (cfg: AdderConfig) => cfg.n * cfg.tFA

// ------------------------------------------------------------------ hardware cost

export interface GateCount {
  pg: number
  gchain: number
  ptree: number
  cout: number
  lookahead: number
  fullAdders: number
  /** 2-input gate equivalents: lookahead + 5 per full adder (2 XOR, 2 AND, 1 OR). */
  total: number
  ripple: number
}

export function gateCount(cfg: AdderConfig): GateCount {
  const blocks = partition(cfg.n, cfg.k, cfg.shortAt)
  const pg = 2 * cfg.n
  const gchain = blocks.reduce((s, b) => s + 2 * (b.size - 1), 0)
  const ptree = blocks.reduce((s, b) => s + (b.size - 1), 0)
  const cout = 2 * blocks.length
  const lookahead = pg + gchain + ptree + cout
  return { pg, gchain, ptree, cout, lookahead, fullAdders: cfg.n, total: lookahead + 5 * cfg.n, ripple: 5 * cfg.n }
}

// ------------------------------------------------------------------ critical path, in words

export interface PathSegment {
  title: string
  detail: string
  from: number
  to: number
}

const blockName = (b: Block) => `block ${b.index} (bits ${b.hi}:${b.lo})`

/** Group the critical path into a few readable stages. */
export function describePath(r: AdderResult): PathSegment[] {
  const segs: PathSegment[] = []
  const S = (id: string) => r.sigs.get(id)!
  let i = 0
  const ids = r.path
  // skip the input itself
  if (ids.length && S(ids[0]).kind === 'input') i = 1
  const startT = (k: number) => (k > 0 ? S(ids[k - 1]).t : 0)
  while (i < ids.length) {
    const s = S(ids[i])
    const blk = r.blocks[s.block]
    let j = i
    if (s.part === 'cout') {
      // run of carry logic, possibly across many blocks
      while (j + 1 < ids.length && S(ids[j + 1]).part === 'cout') j++
      const first = r.blocks[S(ids[i]).block], lastB = r.blocks[S(ids[j]).block]
      const per = new Map<number, number>()
      for (let q = i; q <= j; q++) per.set(S(ids[q]).block, (per.get(S(ids[q]).block) ?? 0) + 1)
      const parts: string[] = []
      const entries = [...per]
      for (let q = 0; q < entries.length; ) {
        let e = q
        while (e + 1 < entries.length && entries[e + 1][1] === entries[q][1]) e++
        const who = e === q ? `block ${entries[q][0]}` : `blocks ${entries[q][0]}–${entries[e][0]}`
        parts.push(`${who}: AND + OR gate${e === q ? '' : ' each'}`)
        q = e + 1
      }
      const title = first.index === lastB.index ? `Carry out of ${blockName(first)}` : `Carry through blocks ${first.index}–${lastB.index}`
      const detail = parts.join(' · ')
      segs.push({ title, detail, from: startT(i), to: S(ids[j]).t })
    } else {
      while (j + 1 < ids.length && S(ids[j + 1]).part === s.part && S(ids[j + 1]).block === s.block) j++
      const n = j - i + 1
      const title = s.part === 'pg' ? `Column generate / propagate` : s.part === 'gchain' ? `Block generate G of ${blockName(blk)}` : s.part === 'ptree' ? `Block propagate P of ${blockName(blk)}` : `Ripple through ${blockName(blk)}`
      const detail = s.part === 'pg' ? `one AND or OR gate (${ids[i].startsWith('g') ? 'G' : 'P'}${ids[i].slice(1)})`
        : s.part === 'gchain' ? `${n} gates of the AND/OR chain (Eq. 5.3)`
          : s.part === 'ptree' ? `a tree of AND gates, ${Math.ceil(Math.log2(blk.size))} deep`
            : `${n} full adder${n === 1 ? '' : 's'}, ending at S${ids[j].slice(1)}`
      segs.push({ title, detail, from: startT(i), to: S(ids[j]).t })
    }
    i = j + 1
  }
  return segs
}

/** Parse a number for an n-bit input: decimal (negative = two's complement), 0x hex or 0b binary. */
export function parseOperand(text: string, n: number): bigint | null {
  const t = text.trim().replace(/_/g, '')
  if (!t) return null
  try {
    let v: bigint
    if (/^-?0x[0-9a-f]+$/i.test(t) || /^-?0b[01]+$/i.test(t) || /^-?\d+$/.test(t)) {
      const neg = t.startsWith('-')
      v = BigInt(neg ? t.slice(1) : t)
      if (neg) v = -v
    } else return null
    const max = maskN(n)
    if (v > max || v < -(1n << BigInt(n - 1))) return null
    return v & max
  } catch {
    return null
  }
}
