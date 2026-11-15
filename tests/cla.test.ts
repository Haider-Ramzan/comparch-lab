// Carry-lookahead adder: partitioning, gate-level correctness, timing against the textbook, and
// properties of the critical path.  Run: node --experimental-strip-types tests/cla.test.ts
import type { AdderConfig, Bit, ShortAt } from '../src/lib/cla.ts'
import { delayOf, describePath, evaluate, gateCount, maskN, parseOperand, partition, rippleDelay, textbook } from '../src/lib/cla.ts'

let fails = 0
const js = (v: unknown) => JSON.stringify(v, (_, x) => (typeof x === 'bigint' ? `${x}n` : x))
const eq = (got: unknown, want: unknown, what: string) => {
  if (js(got) !== js(want)) { fails++; console.log(`FAIL ${what}\n  got  ${js(got)}\n  want ${js(want)}`) }
}
const ok = (c: boolean, what: string) => { if (!c) { fails++; console.log(`FAIL ${what}`) } }

// deterministic random numbers
let seed = 20261114
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff }
const rint = (lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1))
const rbig = (n: number) => { let v = 0n; for (let i = 0; i < n; i++) if (rnd() < 0.5) v |= 1n << BigInt(i); return v }

const cfgOf = (n: number, k: number, shortAt: ShortAt = 'msb', tGate = 100, tFA = 300): AdderConfig => ({ n, k, shortAt, tGate, tFA })

// ---------------------------------------------------------------- partition
eq(partition(31, 4).map(b => b.size), [4, 4, 4, 4, 4, 4, 4, 3], '31 bits / 4: the last (MSB) block has 3 bits')
eq(partition(31, 4, 'lsb').map(b => b.size), [3, 4, 4, 4, 4, 4, 4, 4], '31 bits / 4 with the short block at the LSB end')
eq(partition(32, 4).map(b => [b.lo, b.hi]), [[0, 3], [4, 7], [8, 11], [12, 15], [16, 19], [20, 23], [24, 27], [28, 31]], '32 bits / 4: bit ranges')
eq(partition(8, 20).map(b => b.size), [8], 'k larger than n is one block')
eq(partition(5, 1).length, 5, 'k = 1: one block per bit')
for (let t = 0; t < 300; t++) {
  const n = rint(1, 64), k = rint(1, n), s: ShortAt = rnd() < 0.5 ? 'msb' : 'lsb'
  const p = partition(n, k, s)
  ok(p.reduce((a, b) => a + b.size, 0) === n && p.every((b, i) => b.lo === (i ? p[i - 1].hi + 1 : 0) && b.size >= 1 && b.size <= k), `partition covers ${n} bits exactly (k=${k}, ${s})`)
  ok(p.filter(b => b.size !== k).length <= 1, `at most one short block (n=${n}, k=${k})`)
}

// ---------------------------------------------------------------- the gates add correctly
let adds = 0
for (let t = 0; t < 3000; t++) {
  const n = rint(1, 64), k = rint(1, n), s: ShortAt = rnd() < 0.5 ? 'msb' : 'lsb'
  const a = rbig(n), b = rbig(n), cin = (rnd() < 0.5 ? 0 : 1) as Bit
  const r = evaluate(cfgOf(n, k, s), a, b, cin)
  const want = a + b + BigInt(cin)
  const got = r.sum | (BigInt(r.cout) << BigInt(n))
  if (got !== want) { fails++; console.log(`FAIL add n=${n} k=${k} ${s}: ${a} + ${b} + ${cin} = ${got}, want ${want}`); break }
  // every block's lookahead carry equals the carry its own ripple adder produces
  for (const bs of r.bsig) {
    const ripple = r.sigs.get(`c${bs.block.hi + 1}`)!.v
    if (r.sigs.get(bs.cout)!.v !== ripple) { fails++; console.log(`FAIL lookahead carry of block ${bs.block.index} (n=${n}, k=${k})`); break }
  }
  adds++
}
// worst cases
for (const n of [1, 7, 31, 32, 64]) {
  const all = maskN(n)
  for (const [a, b, c] of [[all, 0n, 1], [all, all, 1], [all, all, 0], [0n, 0n, 0]] as [bigint, bigint, Bit][]) {
    const r = evaluate(cfgOf(n, 4), a, b, c)
    eq(r.sum | (BigInt(r.cout) << BigInt(n)), a + b + BigInt(c), `edge case n=${n} ${a}+${b}+${c}`)
  }
}

// ---------------------------------------------------------------- timing
// Example 5.1: 32 bits, 4-bit blocks, 100 ps gates, 300 ps full adders
const ex = cfgOf(32, 4)
eq(rippleDelay(ex), 9600, 'Example 5.1: ripple-carry 9.6 ns')
eq(textbook(ex).total, 3300, 'Example 5.1: Eq. 5.6 gives 3.3 ns')
eq([textbook(ex).tpg, textbook(ex).tpgBlock, textbook(ex).tAndOr], [100, 600, 200], 'Example 5.1: t_pg, t_pg_block, t_AND_OR')
eq(delayOf(ex), 3300, 'the drawn circuit, timed as in the book, takes 3.3 ns like Eq. 5.6')
eq(delayOf(cfgOf(32, 32)), 9600, 'one block is a ripple-carry adder')
eq(delayOf(cfgOf(32, 1)), 6600, 'k = 1: 100 + 31 × 200 + 300')
eq(textbook(cfgOf(32, 1)).total, 6600, 'k = 1, Eq. 5.6')
// uneven: 32 bits, 5-bit blocks — the second-to-last block finishes last
const t5 = textbook(cfgOf(32, 5))
eq([t5.uniform, t5.endBlock, t5.total], [false, 5, 3400], '32/5: the estimate is decided by block 5, not the short last block')
eq(delayOf(cfgOf(32, 5)), 3400, '32/5 circuit')
eq(evaluate(cfgOf(32, 5), 0n, 0n, 0).last, 's29', '32/5: the critical path ends at S29, in block 5')

let checked = 0
const p_has = (path: string[], id: string) => path.includes(id)
for (let n = 1; n <= 64; n++) for (let k = 1; k <= n; k++) for (const s of ['msb', 'lsb'] as ShortAt[]) {
  const c = cfgOf(n, k, s)
  const r = evaluate(c, 0n, 0n, 0)
  const est = textbook(c)
  checked++
  // timed the book's way, the circuit takes exactly the (generalised) Eq. 5.6 delay
  if (est.total !== r.delay) { fails++; console.log(`FAIL circuit ${r.delay} vs Eq. 5.6 ${est.total}: n=${n} k=${k} ${s}`) }
  // every block the carry passes through costs an AND and an OR gate, block 0 included
  for (const bs of r.bsig) if (p_has(r.path, bs.cout) && !p_has(r.path, bs.pc)) { fails++; console.log(`FAIL block ${bs.block.index} carry counted with its OR gate only: n=${n} k=${k} ${s}`); break }
  // for uniform blocks the generalised form is exactly Eq. 5.6
  if (n % k === 0 && n / k > 1) {
    const eq56 = 100 + 2 * (k - 1) * 100 + (n / k - 1) * 200 + k * 300
    if (est.total !== eq56) { fails++; console.log(`FAIL Eq. 5.6 n=${n} k=${k}: ${est.total} vs ${eq56}`) }
  }
  // the critical path: starts at an input, arrival times rise, ends at the latest output
  const p = r.path
  const S = (id: string) => r.sigs.get(id)!
  if (S(p[0]).kind !== 'input' || p[p.length - 1] !== r.last || S(r.last).t !== r.delay) { fails++; console.log(`FAIL path ends n=${n} k=${k}`) }
  for (let i = 1; i < p.length; i++) if (!(S(p[i]).t > S(p[i - 1]).t)) { fails++; console.log(`FAIL path not rising n=${n} k=${k} at ${p[i]}`); break }
  // the described stages add up to the delay
  const segs = describePath(r)
  const total = segs.reduce((a, g) => a + (g.to - g.from), 0)
  if (total !== r.delay || segs[segs.length - 1].to !== r.delay) { fails++; console.log(`FAIL path segments n=${n} k=${k}: ${total} vs ${r.delay}`) }
  // timing does not depend on the numbers
  if (n <= 16 && k <= 4) {
    const r2 = evaluate(c, rbig(n), rbig(n), 1)
    if (r2.delay !== r.delay) { fails++; console.log(`FAIL timing depends on data n=${n} k=${k}`) }
  }
}

// short block at the LSB end: the carry waits for block 1's G chain, not the short block 0's
const tl = textbook(cfgOf(32, 24, 'lsb'))
eq([tl.endBlock, tl.perBlock[1].from, tl.total], [1, 0, 8900], '32/24 LSB: blocks 8 + 24, block 0 G ready early')
const tl2 = textbook(cfgOf(31, 4, 'lsb'))
eq([tl2.perBlock[7].from, tl2.perBlock[7].stages, tl2.total], [0, 7, 3100], '31/4 LSB: a block 1 bit short saves exactly one AND/OR stage, so blocks 0 and 1 tie')
eq(delayOf(cfgOf(31, 4, 'lsb')), 3100, '31/4 LSB circuit')

// any gate and full-adder delays: the circuit is slower than the equation only when the final Cout,
// which Eq. 5.6 does not count, finishes after the last sum bit
let delaysChecked = 0
for (let t = 0; t < 2000; t++) {
  const n = rint(1, 64), k = rint(1, n), s: ShortAt = rnd() < 0.5 ? 'msb' : 'lsb'
  const c = cfgOf(n, k, s, rint(1, 40) * 10, rint(1, 80) * 10)
  const r = evaluate(c, 0n, 0n, 0)
  const est = textbook(c).total
  if (est < r.delay && !r.last.includes('cout')) { fails++; console.log(`FAIL circuit slower than Eq. 5.6 without Cout last: ${js(c)} ${est} < ${r.delay} (${r.last})`) }
  if (n % k === 0 && n / k > 1 && est !== c.tGate + 2 * (k - 1) * c.tGate + (n / k - 1) * 2 * c.tGate + k * c.tFA) { fails++; console.log(`FAIL Eq. 5.6 with ${js(c)}`) }
  delaysChecked++
}

// ---------------------------------------------------------------- hardware
const g = gateCount(ex)
eq([g.pg, g.gchain, g.ptree, g.cout, g.lookahead, g.total, g.ripple], [64, 48, 24, 16, 152, 312, 160], '32/4 gate count')

// ---------------------------------------------------------------- operands
eq(parseOperand('-1', 8), 255n, '-1 is all ones')
eq(parseOperand('0b101', 8), 5n, 'binary')
eq(parseOperand('0x1FF', 8), null, 'too big for 8 bits')
eq(parseOperand('-129', 8), null, 'too negative for 8 bits')
eq(parseOperand('1_000', 16), 1000n, 'underscores')
eq(parseOperand('12a', 16), null, 'junk')

if (fails) { console.log(`${fails} cla test(s) failed`); process.exit(1) }
console.log(`all adder tests passed (${adds} random additions, ${checked} configurations timed, ${delaysChecked} with other gate delays)`)
