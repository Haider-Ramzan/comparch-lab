import { useEffect, useMemo, useState } from 'react'
import { drawerOpen } from './ui.tsx'
import type { Assembled, Field, ImmInfo } from '../lib/riscv.ts'
import { ABI_NAMES, bin, chunkBits, fieldsOf, hex32, immInfo } from '../lib/riscv.ts'
import { hex, nibbles, signed } from '../lib/format.ts'
import { BitGrid } from './BitGrid.tsx'
import type { Reveal } from './BitGrid.tsx'

interface Props {
  program: Assembled[]
  index: number
  setIndex: (i: number) => void
  onBack: () => void
  onRun: () => void
}

type StepKey = 'identify' | 'fixed' | 'regs' | 'imm' | 'hex'

const STEP_TITLE: Record<StepKey, string> = {
  identify: 'Recognise the format',
  fixed: 'Fill in the operation bits',
  regs: 'Turn registers into numbers',
  imm: 'Encode the immediate',
  hex: 'Read off the machine code',
}

const FMT_WHY: Record<string, string> = {
  rtype: 'It works on three registers: two sources and one destination. That is the Register-type format.',
  ialu: 'It works on one source register and a constant. An instruction with a 12-bit constant uses the Immediate-type format.',
  load: 'A load has a destination register, a base register and a 12-bit offset — the same shape as addi, so it is also Immediate-type.',
  store: 'A store has two source registers (the base address and the value) and no destination. That needs the Store-type format, where the offset is split in two.',
  branch: 'A branch compares two source registers and has no destination. That is the Branch-type format — like S-type, but the offset bits are arranged differently.',
  jal: 'A jump needs one destination register (for the return address) and a big offset. That is the Jump-type format with a 21-bit offset.',
  jalr: 'jalr has a destination (for the return address), a base register and a 12-bit offset — the same shape as a load, so it is Immediate-type, not Jump-type.',
  lui: 'lui only needs a destination register and a large constant. The Upper-immediate format spends 20 bits on the constant.',
  auipc: 'auipc only needs a destination register and a large constant to add to the PC. It uses the Upper-immediate format with 20 bits for the constant.',
}

const OP_SAYS: Record<string, string> = {
  rtype: 'register-to-register ALU operation',
  ialu: 'ALU operation with an immediate',
  load: 'load from memory',
  store: 'store to memory',
  branch: 'conditional branch',
  jal: 'jump and link',
  jalr: 'jump and link register',
  lui: 'load upper immediate',
  auipc: 'add upper immediate to PC',
}


const CHUNK_CLASS = ['c0', 'c1', 'c2', 'c3']

function stepsFor(a: Assembled): StepKey[] {
  return a.imm === undefined ? ['identify', 'fixed', 'regs', 'hex'] : ['identify', 'fixed', 'regs', 'imm', 'hex']
}

const isFixed = (f: Field) => f.key === 'op' || f.key === 'funct3' || f.key === 'funct7'
const isReg = (f: Field) => f.key === 'rd' || f.key === 'rs1' || f.key === 'rs2'

function ImmBits({ info }: { info: ImmInfo }) {
  const cells = info.bits.split('')
  const chunkOf = (bitIndex: number) => info.chunks.findIndex(c => bitIndex <= c.immHi && bitIndex >= c.immLo)
  return (
    <div className="immbits">
      {cells.map((bit, i) => {
        const idx = info.width - 1 - i + info.offset
        const ch = chunkOf(idx)
        return (
          <div key={idx} className={`ib ${ch >= 0 ? CHUNK_CLASS[ch] : 'ib--drop'}`}>
            <span className="ib-i">{idx}</span>
            <span className="ib-b">{bit}</span>
          </div>
        )
      })}
    </div>
  )
}

function TwosComplement({ info }: { info: ImmInfo }) {
  if (info.value >= 0 || info.unsigned) return null
  const pos = bin(-info.value, info.width)
  const inv = pos.split('').map(b => (b === '0' ? '1' : '0')).join('')
  return (
    <div className="twos">
      <div className="twos-t">How {signed(info.value)} becomes {info.width} bits (two's complement)</div>
      <div><span>+{-info.value} in binary</span><code>{nibbles(pos)}</code></div>
      <div><span>flip every bit</span><code>{nibbles(inv)}</code></div>
      <div><span>add 1</span><code className="twos-r">{nibbles(info.bits)}</code></div>
    </div>
  )
}

export function EncodeStage({ program, index, setIndex, onBack, onRun }: Props) {
  const a = program[Math.min(index, program.length - 1)]
  const steps = useMemo(() => stepsFor(a), [a])
  const [step, setStep] = useState(0)
  const [copied, setCopied] = useState(false)
  useEffect(() => { setStep(0); setCopied(false) }, [a])

  const key = steps[step]
  const fields = useMemo(() => fieldsOf(a), [a])
  const info = useMemo(() => immInfo(a), [a])
  const last = step === steps.length - 1
  const d = a.def

  const reached = (k: StepKey) => steps.indexOf(k) !== -1 && step >= steps.indexOf(k)
  const reveal = (f: Field): Reveal => {
    if (isFixed(f)) return reached('fixed') ? 'filled' : 'outline'
    if (isReg(f)) return reached('regs') ? 'filled' : 'outline'
    return reached('imm') ? 'filled' : 'outline'
  }
  const fresh = (f: Field) => (key === 'fixed' && isFixed(f)) || (key === 'regs' && isReg(f)) || (key === 'imm' && f.key === 'imm')
  const tint = (f: Field) => {
    if (f.key !== 'imm' || !info || !reached('imm')) return ''
    const ch = info.chunks.findIndex(c => c.instrHi === f.hi)
    return ch >= 0 ? CHUNK_CLASS[ch] : ''
  }

  const next = () => { if (!last) setStep(step + 1) }
  const prev = () => { if (step > 0) setStep(step - 1) }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t && /INPUT|TEXTAREA|SELECT/.test(t.tagName)) return
      if (drawerOpen()) return
      if (e.key === 'ArrowRight') { e.preventDefault(); setStep(s => Math.min(s + 1, steps.length - 1)) }
      if (e.key === 'ArrowLeft') { e.preventDefault(); setStep(s => Math.max(s - 1, 0)) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [steps.length])

  const regRows: { role: string; why: string; n: number }[] = []
  if (a.rd !== undefined) regRows.push({ role: 'rd', why: d.kind === 'jal' || d.kind === 'jalr' ? 'gets the return address' : 'destination', n: a.rd })
  if (a.rs1 !== undefined) regRows.push({ role: 'rs1', why: d.kind === 'load' || d.kind === 'store' ? 'base address (in the brackets)' : d.kind === 'jalr' ? 'holds the jump address (in the brackets)' : 'first source', n: a.rs1 })
  if (a.rs2 !== undefined) regRows.push({ role: 'rs2', why: d.kind === 'store' ? 'value to store (written first!)' : 'second source', n: a.rs2 })

  const word = a.code.toString(2).padStart(32, '0')
  const isRel = d.kind === 'branch' || d.kind === 'jal'

  const copy = () => {
    navigator.clipboard?.writeText(hex32(a.code)).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1400) }).catch(() => {})
  }

  return (
    <div className="stage encode">
      <div className="stage-head">
        <div>
          <h1>Assembly → machine code</h1>
          <p className="lede">Watch each part of the instruction become a group of the 32 bits the processor reads.</p>
        </div>
        <div className="head-actions">
          <button className="btn btn--ghost" onClick={onBack}>← Edit program</button>
          <button className="btn btn--primary" onClick={onRun}>Run on the datapath →</button>
        </div>
      </div>

      <div className="encode-grid">
        <aside className="card plist">
          <div className="card-head"><h2>Program</h2></div>
          {program.map((p, i) => (
            <button key={p.addr} className={`pl ${i === index ? 'is-current' : ''}`} onClick={() => setIndex(i)}>
              <span className="pl-addr">{hex(p.addr)}</span>
              <span className="pl-asm">{p.canonical}</span>
              <span className="pl-hex">{hex32(p.code)}</span>
            </button>
          ))}
          <p className="plist-hint">Pick any instruction to see how it is encoded.</p>
        </aside>

        <section className="card enc-card">
          <div className="enc-top">
            <div className="enc-instr">
              <span className={`tag tag--${d.fmt}`}>{d.fmt}-type</span>
              <code className="enc-asm">{a.canonical}</code>
              <span className="enc-at">at address {hex(a.addr)}</span>
            </div>
            <div className="pills">
              {steps.map((k, i) => (
                <button key={k} className={`pill ${i === step ? 'is-current' : i < step ? 'is-done' : ''}`} onClick={() => setStep(i)}>
                  <span className="pill-n">{i + 1}</span>{STEP_TITLE[k]}
                </button>
              ))}
            </div>
          </div>

          <div className="enc-grid-wrap">
            <BitGrid fields={fields} reveal={reveal} fresh={fresh} tint={tint} showMeaning />
            {key === 'hex' && (
              <div className="nib-row">
                {Array.from({ length: 8 }, (_, i) => word.slice(i * 4, i * 4 + 4)).map((nb, i) => (
                  <div key={i} className="nib" style={{ animationDelay: `${i * 60}ms` }}>
                    <span className="nib-b">{nb}</span>
                    <span className="nib-h">{parseInt(nb, 2).toString(16).toUpperCase()}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="enc-body" key={`${a.addr}-${key}`}>
            <h3><span className="enc-n">{step + 1}</span>{STEP_TITLE[key]}</h3>

            {key === 'identify' && (
              <>
                <p><code>{d.name}</code> means <b>{d.meaning}</b>. {FMT_WHY[d.kind]}</p>
                <p>The general shape is <code>{d.syntax}</code>. Matching that against what was written:</p>
                <table className="mini">
                  <tbody>
                    {regRows.map(r => <tr key={r.role}><td><span className={`chip f-${r.role}`}>{r.role}</span></td><td><code>x{r.n}</code></td><td>{r.why}</td></tr>)}
                    {a.imm !== undefined && <tr><td><span className="chip f-imm">{d.shamt ? 'shamt' : 'imm'}</span></td><td><code>{a.targetLabel ?? (d.fmt === 'U' ? '0x' + a.imm.toString(16).toUpperCase() : signed(a.imm))}</code></td><td>{isRel ? 'where to go (stored as a distance)' : d.shamt ? 'how many bit positions to shift' : d.fmt === 'U' ? 'the upper 20 bits of the value' : d.kind === 'ialu' ? 'the constant' : d.kind === 'jalr' ? 'offset added to rs1 to form the jump address' : 'offset from the base address'}</td></tr>}
                  </tbody>
                </table>
                <p>The row above shows where each field lives in the 32 bits of {d.fmt === 'I' || d.fmt === 'R' || d.fmt === 'S' ? 'an' : 'a'} {d.fmt}-type instruction. Bit 31 is on the left, bit 0 on the right. Now we fill it in.</p>
                {a.pseudo && <div className="note note--info"><code>{a.pseudo}</code> is a pseudo-instruction. The assembler rewrote it as the real instruction <code>{a.canonical}</code>, and that is what gets encoded.</div>}
              </>
            )}

            {key === 'fixed' && (
              <>
                <p>These bits say <b>which instruction</b> this is. They are the same for every <code>{d.name}</code>, so you simply look them up.</p>
                <table className="mini">
                  <tbody>
                    <tr><td><span className="chip f-op">op</span></td><td><code>{bin(d.opcode, 7)}</code></td><td>= {d.opcode}</td><td>{OP_SAYS[d.kind]}</td></tr>
                    {d.funct3 !== undefined && <tr><td><span className="chip f-funct3">funct3</span></td><td><code>{bin(d.funct3, 3)}</code></td><td>= {d.funct3}</td><td>{d.f3Desc}</td></tr>}
                    {d.funct7 !== undefined && <tr><td><span className="chip f-funct7">funct7</span></td><td><code>{bin(d.funct7, 7)}</code></td><td>= {d.funct7}</td><td>{d.name === 'sub' ? 'subtract — the single 1 (bit 30) is the only difference from add' : d.name === 'sra' || d.name === 'srai' ? 'arithmetic — the single 1 (bit 30) is the only difference from the logical shift' : 'the normal version (sub, sra and srai use 0100000)'}</td></tr>}
                  </tbody>
                </table>
                {d.kind === 'jal' && <div className="note note--info">jal has no funct3 or funct7. The opcode alone identifies it, which leaves 20 bits for the offset.</div>}
                {d.fmt === 'U' && <div className="note note--info">{d.name} has no funct3 or funct7. The opcode alone identifies it, which leaves 20 bits for the immediate.</div>}
                {d.shamt && <div className="note note--info">A shift amount only needs 5 bits (0–31), so the top 7 bits of the immediate field are free. {d.name} uses them for a funct7, exactly like the R-type {d.name.slice(0, 3)}.</div>}
                <div className="note note--info">The opcode is always in bits 6:0. Hardware can look there first, before it knows anything else about the instruction.</div>
              </>
            )}

            {key === 'regs' && (
              <>
                <p>There are 32 registers, so a register number needs exactly <b>5 bits</b>. Each register is written as its number in binary.</p>
                <table className="mini">
                  <thead><tr><th>Field</th><th>Register</th><th>Number</th><th>5 bits</th><th>Role</th></tr></thead>
                  <tbody>
                    {regRows.map(r => (
                      <tr key={r.role}>
                        <td><span className={`chip f-${r.role}`}>{r.role}</span></td>
                        <td><code>x{r.n}</code> <span className="dim">({ABI_NAMES[r.n]})</span></td>
                        <td>{r.n}</td>
                        <td><code>{bin(r.n, 5)}</code></td>
                        <td>{r.why}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {d.kind === 'store' && <div className="note note--key">Careful with <code>sw</code>: the register written <b>first</b> is rs2 (the value), and the one in brackets is rs1 (the base address).</div>}
                {(d.kind === 'store' || d.kind === 'branch') && <div className="note note--info">There is no rd here, so bits 11:7 are free — the immediate will use them.</div>}
                {(d.kind === 'ialu' || d.kind === 'load' || d.kind === 'jalr') && !d.shamt && <div className="note note--info">There is no rs2 here, so bits 24:20 are free — the immediate will use them.</div>}
                {d.fmt === 'U' && <div className="note note--info">Only rd is used. Bits 31:12 — where funct3, rs1 and rs2 normally go — all hold the immediate.</div>}
              </>
            )}

            {key === 'imm' && info && (
              <>
                {isRel ? (
                  a.targetLabel ? (
                    <>
                      <p>Branches and jumps do not store the target address. They store the <b>distance</b> to it, measured from this instruction's own address.</p>
                      <div className="eq">
                        <div><span className="eq-l">target</span><code>{a.targetLabel}</code> is at <span className="v">{hex(a.targetAddr!)}</span></div>
                        <div><span className="eq-l">this instr.</span>is at <span className="v">{hex(a.addr)}</span></div>
                        <div><span className="eq-l">offset</span>{hex(a.targetAddr!)} − {hex(a.addr)} = <span className="v">{signed(info.value)}</span> bytes{info.value !== 0 && <span className="dim"> ({Math.abs(info.value) / 4} instruction{Math.abs(info.value) === 4 ? '' : 's'} {info.value < 0 ? 'back' : 'forward'})</span>}</div>
                      </div>
                    </>
                  ) : (
                    <p>The offset is <span className="v">{signed(info.value)}</span> bytes from this instruction ({hex(a.addr)}), so the target is {hex(a.targetAddr!)}.</p>
                  )
                ) : d.fmt === 'U' ? (
                  <>
                    <p>The upper immediate is <span className="v">0x{info.value.toString(16).toUpperCase()}</span>, stored as <b>20 bits</b> (0 to 0xFFFFF).</p>
                    <div className="eq">
                      <div><span className="eq-l">stored</span>0x{info.value.toString(16).toUpperCase().padStart(5, '0')}</div>
                      <div><span className="eq-l">means</span>0x{info.value.toString(16).toUpperCase().padStart(5, '0')} &lt;&lt; 12 = <span className="v">{hex32(info.value * 4096)}</span></div>
                    </div>
                    <p>The low 12 bits of the value are always 0, so they are not stored. That is how a 32-bit value fits next to the opcode and rd.</p>
                  </>
                ) : d.shamt ? (
                  <p>The shift amount is <span className="v">{info.value}</span>, stored as an <b>unsigned 5-bit</b> number (0 to 31) — shifting a 32-bit register by 32 or more would make no sense.</p>
                ) : (
                  <p>The immediate is <span className="v">{signed(info.value)}</span>. It is stored as a <b>{info.width}-bit two's complement</b> number (range {signed(info.min)} to {info.max}).</p>
                )}
                {isRel && <p>The offset is a <b>{info.width}-bit two's complement</b> number (range {signed(info.min)} to {info.max}):</p>}
                <TwosComplement info={info} />
                <ImmBits info={info} />
                {info.implicitZero && (
                  <div className="note note--key">
                    <b>The extra bit:</b> the offset has {info.width} bits (imm[{info.width - 1}:0]), but only {info.width - 1} are stored. Bit 0 is always 0 because offsets are even, so storing it would be a waste — dropping it doubles the reach.
                  </div>
                )}
                <p>{info.chunks.length === 1 ? `The ${info.width} bits go into the instruction as one block:` : 'The bits are split into pieces, and each piece goes to its own place in the instruction:'}</p>
                <div className="chunks">
                  {info.chunks.map((c, i) => (
                    <div key={i} className={`chunk ${CHUNK_CLASS[i]}`}>
                      <span>imm[{c.immHi === c.immLo ? c.immHi : `${c.immHi}:${c.immLo}`}]</span>
                      <code>{chunkBits(info, c)}</code>
                      <span className="chunk-arrow">→</span>
                      <span>Instr[{c.instrHi === c.instrLo ? c.instrHi : `${c.instrHi}:${c.instrLo}`}]</span>
                    </div>
                  ))}
                </div>
                {info.chunks.length > 1 && (
                  <div className="note note--info">
                    <b>Why scrambled?</b> So the hardware stays simple. The sign bit is always Instr[31], and each immediate bit sits in the same instruction position across formats wherever possible{d.fmt === 'S' ? ' — and rs1, rs2 never have to move.' : '.'}
                  </div>
                )}
              </>
            )}

            {key === 'hex' && (
              <>
                <p>All 32 bits are in place. Group them in fours from the left — each group of 4 bits is one hex digit.</p>
                <div className="final">
                  <span className="final-hex">{hex32(a.code)}</span>
                  <button className="btn btn--ghost btn--sm" onClick={copy}>{copied ? 'Copied ✓' : 'Copy'}</button>
                </div>
                <p>This is exactly the word stored in instruction memory at address {hex(a.addr)}. It is all the processor ever sees of <code>{a.canonical}</code>.</p>
              </>
            )}
          </div>

          <div className="nav-row">
            <button className="btn btn--ghost" onClick={prev} disabled={step === 0}>← Back</button>
            <span className="nav-hint">Use ← → keys</span>
            {!last && <button className="btn btn--primary" onClick={next}>Next: {STEP_TITLE[steps[step + 1]]} →</button>}
            {last && index < program.length - 1 && <button className="btn btn--ghost" onClick={() => setIndex(index + 1)}>Encode the next instruction</button>}
            {last && <button className="btn btn--primary" onClick={onRun}>Run on the datapath →</button>}
          </div>
        </section>
      </div>
    </div>
  )
}
