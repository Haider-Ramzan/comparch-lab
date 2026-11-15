import { useEffect, useMemo, useState } from 'react'
import type { Field, ImmInfo } from '../../lib/riscv.ts'
import { ABI_NAMES, bin, bitsOf, chunkBits, hex32 } from '../../lib/riscv.ts'
import type { RegStyle } from '../../lib/asm/decode.ts'
import { decode } from '../../lib/asm/decode.ts'
import { MEANING, OPCODES, OPCODE_BY_VALUE, fieldsFor, formatReal, immInfoFor, instructionsFor, invalidReason, pseudoOf, targetOf } from '../../lib/asm/translate.ts'
import { nibbles, signed } from '../../lib/format.ts'
import { BitGrid } from '../BitGrid.tsx'
import type { Reveal } from '../BitGrid.tsx'

export type Direction = 'encode' | 'decode'

interface Props {
  word: number
  addr: number
  direction: Direction
  style: RegStyle
  /** Encode direction: the source line this word came from. */
  source?: { line: number; text: string; pseudo?: string; part: number; parts: number }
}

type StepKey = 'binary' | 'opcode' | 'instr' | 'regs' | 'imm' | 'asm' | 'why' | 'format' | 'fixed' | 'hex'

const TITLES: Record<StepKey, string> = {
  binary: 'Write it in binary', opcode: 'Read the opcode', instr: 'Find the exact instruction', regs: 'Read the registers',
  imm: 'Rebuild the immediate', asm: 'Write the assembly', why: 'Why it is not an instruction',
  format: 'Recognise the format', fixed: 'Fill in the operation bits', hex: 'Read off the machine code',
}

const CHUNK = ['c0', 'c1', 'c2', 'c3']
const FMT_NAME: Record<string, string> = { R: 'R-type', I: 'I-type', S: 'S-type', B: 'B-type', U: 'U-type', J: 'J-type', SYS: 'I-type (system)' }
const hx = (v: number) => '0x' + (v >>> 0).toString(16).toUpperCase()

function ImmBits({ info, showZero = true }: { info: ImmInfo; showZero?: boolean }) {
  const chunkOf = (b: number) => info.chunks.findIndex(c => b <= c.immHi && b >= c.immLo)
  return (
    <div className="immbits">
      {info.bits.split('').map((bit, i) => {
        const idx = info.width - 1 - i + info.offset
        const ch = chunkOf(idx)
        if (ch < 0 && !showZero) return null
        return (
          <div key={idx} className={`ib ${ch >= 0 ? CHUNK[ch] : 'ib--drop'}`}>
            <span className="ib-i">{idx}</span>
            <span className="ib-b">{bit}</span>
          </div>
        )
      })}
    </div>
  )
}

export function Anatomy({ word, addr, direction, style, source }: Props) {
  const d = useMemo(() => decode(word), [word])
  const fields = useMemo(() => fieldsFor(word, d), [word, d])
  const info = useMemo(() => immInfoFor(d), [d])
  const hasImm = !!info
  const steps: StepKey[] = useMemo(() => {
    if (direction === 'decode') return d.valid ? ['binary', 'opcode', 'instr', 'regs', ...(hasImm ? ['imm' as const] : []), 'asm'] : ['binary', 'opcode', 'why']
    return ['format', 'fixed', 'regs', ...(hasImm ? ['imm' as const] : []), 'hex']
  }, [direction, d.valid, hasImm])
  const [step, setStep] = useState(0)
  useEffect(() => { setStep(0) }, [word, direction])
  const key = steps[Math.min(step, steps.length - 1)]
  const title = (k: StepKey) => (k === 'imm' && direction === 'encode' ? 'Encode the immediate' : TITLES[k])
  const last = step >= steps.length - 1

  const op = word & 0x7f
  const opInfo = OPCODE_BY_VALUE.get(op)
  const r = (n: number) => (style === 'abi' ? ABI_NAMES[n] : 'x' + n)
  const real = formatReal(d, style, addr)
  const pseudo = pseudoOf(d, style, addr)
  const target = targetOf(d, addr)
  const wordBits = word.toString(2).padStart(32, '0')

  // which fields this instruction really uses
  const usesRd = d.valid && !['S', 'B'].includes(d.fmt) && d.fmt !== 'SYS'
  const usesRs1 = d.valid && !['U', 'J'].includes(d.fmt) && d.fmt !== 'SYS'
  const usesRs2 = d.valid && ['R', 'S', 'B'].includes(d.fmt)
  const regRows: { role: string; n: number; why: string }[] = []
  if (usesRd) regRows.push({ role: 'rd', n: d.rd, why: d.name === 'jal' || d.name === 'jalr' ? 'gets the return address (PC + 4)' : 'destination' })
  if (usesRs1) regRows.push({ role: 'rs1', n: d.rs1, why: ['lb', 'lh', 'lw', 'lbu', 'lhu', 'sb', 'sh', 'sw'].includes(d.name) ? 'base address' : d.name === 'jalr' ? 'holds the jump address' : 'first source' })
  if (usesRs2) regRows.push({ role: 'rs2', n: d.rs2, why: d.fmt === 'S' ? 'the value to store' : 'second source' })

  // field emphasis per step
  const focus: Record<StepKey, Field['key'][] | null> = {
    binary: null, hex: null, asm: null, why: null, format: null,
    opcode: ['op'], instr: ['op', 'funct3', 'funct7'], fixed: ['op', 'funct3', 'funct7'], regs: ['rd', 'rs1', 'rs2'], imm: ['imm'],
  }
  const tint = (f: Field) => {
    const fk = focus[key]
    let cls = fk && !fk.includes(f.key) ? 'is-dim' : ''
    if (f.key === 'imm' && info && (key === 'imm' || key === 'asm' || key === 'hex')) {
      const ch = info.chunks.findIndex(c => c.instrHi === f.hi)
      if (ch >= 0) cls += ' ' + CHUNK[ch]
    }
    return cls
  }
  const reached = (k: StepKey) => steps.indexOf(k) !== -1 && step >= steps.indexOf(k)
  const reveal = (f: Field): Reveal => {
    if (direction === 'decode') return 'filled'
    if (f.key === 'op' || f.key === 'funct3' || f.key === 'funct7') return reached('fixed') ? 'filled' : 'outline'
    if (f.key === 'rd' || f.key === 'rs1' || f.key === 'rs2') return reached('regs') || (!hasImm && reached('hex')) ? 'filled' : 'outline'
    return reached('imm') ? 'filled' : 'outline'
  }

  const copy = () => { navigator.clipboard?.writeText(hex32(word)).catch(() => {}) }

  return (
    <section className="card enc-card anat">
      <div className="enc-top">
        <div className="enc-instr">
          <span className={`tag tag--${d.valid ? d.fmt : 'X'}`}>{d.valid ? FMT_NAME[d.fmt] : 'invalid'}</span>
          <code className="enc-asm">{direction === 'decode' ? hex32(word) : (source?.text ?? real)}</code>
          <span className="enc-at">{direction === 'decode' ? <>at {hx(addr)}{d.valid ? <> → <code>{real}</code></> : null}</> : <>→ <code>{hex32(word)}</code> at {hx(addr)}</>}</span>
        </div>
        {direction === 'encode' && source?.pseudo && (
          <div className="note note--info">
            <code>{source.pseudo}</code> is a pseudo-instruction{source.parts > 1 ? ` that becomes ${source.parts} real instructions` : ''}. This is part {source.part + 1}{source.parts > 1 ? ` of ${source.parts}` : ''}: <code>{real}</code>.
          </div>
        )}
        <div className="pills">
          {steps.map((k, i) => (
            <button key={k} className={`pill ${i === step ? 'is-current' : i < step ? 'is-done' : ''}`} onClick={() => setStep(i)}>
              <span className="pill-n">{i + 1}</span>{title(k)}
            </button>
          ))}
        </div>
      </div>

      <div className="enc-grid-wrap">
        <BitGrid fields={fields} reveal={reveal} tint={tint} showMeaning={direction === 'decode' || reached('regs')} fresh={f => direction === 'encode' && ((key === 'fixed' && ['op', 'funct3', 'funct7'].includes(f.key)) || (key === 'regs' && ['rd', 'rs1', 'rs2'].includes(f.key)) || (key === 'imm' && f.key === 'imm'))} />
        {(key === 'binary' || key === 'hex') && (
          <div className="nib-row">
            {Array.from({ length: 8 }, (_, i) => wordBits.slice(i * 4, i * 4 + 4)).map((nb, i) => (
              <div key={i} className="nib" style={{ animationDelay: `${i * 50}ms` }}>
                {key === 'binary' ? <><span className="nib-h">{parseInt(nb, 2).toString(16).toUpperCase()}</span><span className="nib-b">{nb}</span></> : <><span className="nib-b">{nb}</span><span className="nib-h">{parseInt(nb, 2).toString(16).toUpperCase()}</span></>}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="enc-body" key={`${word}-${direction}-${key}`}>
        <h3><span className="enc-n">{step + 1}</span>{title(key)}</h3>

        {/* ------------------------------------------------ decode direction */}
        {key === 'binary' && (
          <>
            <p>Each hex digit is exactly 4 bits, so <code>{hex32(word)}</code> becomes 32 bits by writing every digit in binary:</p>
            <div className="eq"><div className="eq-bits">{nibbles(wordBits)}</div></div>
            <p>Bit 31 is on the left and bit 0 on the right. The coloured boxes show where each field would be — but the hardware does not know the format yet. It starts with the opcode.</p>
          </>
        )}

        {key === 'opcode' && (
          <>
            <p>The opcode is always in <b>bits 6:0</b>: <code>{bin(op, 7)}</code> = {op}.</p>
            <table className="mini">
              <thead><tr><th>Opcode</th><th>Format</th><th>Used for</th></tr></thead>
              <tbody>
                {OPCODES.map(o => (
                  <tr key={o.op} className={o.op === op ? 'is-current' : ''}>
                    <td><code>{bin(o.op, 7)}</code> <span className="dim">({o.op})</span></td><td>{o.fmt}-type</td><td>{o.family}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {opInfo
              ? <p>So this is <b>{opInfo.fmt}-type</b>: {opInfo.family}. That tells us how to cut up the other 25 bits.</p>
              : <div className="note note--key">No row matches. {invalidReason(word)}</div>}
          </>
        )}

        {key === 'why' && (
          <>
            <div className="note note--key">{invalidReason(word)}</div>
            <p>A processor that only implements RV32IM would raise an <b>illegal instruction</b> exception if it tried to run this word. It could still be valid <i>data</i> — memory does not know whether a word is an instruction or a number.</p>
          </>
        )}

        {key === 'instr' && (
          <>
            {d.fmt === 'U' || d.fmt === 'J' ? (
              <p>{d.fmt}-type instructions have no funct3 or funct7 — the opcode alone identifies <b>{d.name}</b>, which leaves 20 bits for the immediate.</p>
            ) : (
              <>
                <p>
                  Several instructions share opcode {op}. <b>funct3</b> = <code>{bitsOf(word, 14, 12)}</code>
                  {d.fmt === 'R' || ['slli', 'srli', 'srai'].includes(d.name) ? <> and <b>funct7</b> = <code>{bitsOf(word, 31, 25)}</code></> : null}
                  {d.fmt === 'SYS' && d.name !== 'fence' ? <> and bits 31:20 = <code>{bitsOf(word, 31, 20)}</code></> : null} pick one:
                </p>
                <table className="mini">
                  <thead><tr><th>Instruction</th><th>funct3</th>{d.fmt === 'R' || op === 0x13 ? <th>funct7</th> : null}<th>Meaning</th></tr></thead>
                  <tbody>
                    {instructionsFor(op).map(i => (
                      <tr key={i.name} className={i.name === d.name ? 'is-current' : ''}>
                        <td><code>{i.name}</code></td>
                        <td><code>{i.f3 !== undefined ? bin(i.f3, 3) : '000'}</code></td>
                        {d.fmt === 'R' || op === 0x13 ? <td><code>{i.f7 !== undefined ? bin(i.f7, 7) : '—'}</code></td> : null}
                        <td className="dim">{MEANING[i.name]}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
            <p>It is <b>{d.name}</b>: {MEANING[d.name]}.</p>
          </>
        )}

        {(key === 'regs') && (
          <>
            <p>A register number is 5 bits (0–31). {direction === 'decode' ? 'Each register field is read as a binary number:' : 'Each register is written as its number in binary:'}</p>
            {regRows.length ? (
              <table className="mini">
                <thead><tr><th>Field</th><th>Bits</th><th>5 bits</th><th>Register</th><th>Role</th></tr></thead>
                <tbody>
                  {regRows.map(x => (
                    <tr key={x.role}>
                      <td><span className={`chip f-${x.role}`}>{x.role}</span></td>
                      <td>{x.role === 'rd' ? '11:7' : x.role === 'rs1' ? '19:15' : '24:20'}</td>
                      <td><code>{bin(x.n, 5)}</code></td>
                      <td><code>x{x.n}</code> <span className="dim">({ABI_NAMES[x.n]})</span></td>
                      <td>{x.why}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : <p className="dim">{d.name} has no register operands.</p>}
            {d.valid && (d.fmt === 'S' || d.fmt === 'B') && <div className="note note--info">There is no rd, so bits 11:7 hold immediate bits.</div>}
            {d.valid && d.fmt === 'I' && !['slli', 'srli', 'srai'].includes(d.name) && <div className="note note--info">There is no rs2, so bits 24:20 are part of the 12-bit immediate.</div>}
            {d.valid && (d.fmt === 'U' || d.fmt === 'J') && <div className="note note--info">Only rd is used; bits 31:12 are all immediate.</div>}
            {d.fmt === 'S' && <div className="note note--key">In <code>{d.name} rs2, offset(rs1)</code> the register written <b>first</b> is rs2 — the value — and the one in brackets is rs1.</div>}
          </>
        )}

        {key === 'imm' && info && (
          <>
            {direction === 'decode' ? (
              <>
                <p>{info.chunks.length === 1 ? 'The immediate bits are one block:' : 'The immediate is scattered. Put each piece back in its place:'}</p>
                <div className="chunks">
                  {info.chunks.map((c, i) => (
                    <div key={i} className={`chunk ${CHUNK[i]}`}>
                      <span>Instr[{c.instrHi === c.instrLo ? c.instrHi : `${c.instrHi}:${c.instrLo}`}]</span>
                      <code>{chunkBits(info, c)}</code>
                      <span className="chunk-arrow">→</span>
                      <span>imm[{c.immHi === c.immLo ? c.immHi : `${c.immHi}:${c.immLo}`}]</span>
                    </div>
                  ))}
                </div>
                <ImmBits info={info} />
                {info.implicitZero && <div className="note note--key"><b>Add the missing bit 0:</b> it is always 0 (offsets are even), so it was never stored.</div>}
                {d.fmt === 'U' ? (
                  <div className="eq"><div><span className="eq-l">imm</span>0x{info.value.toString(16).toUpperCase()} &lt;&lt; 12 = <span className="v">{hex32(info.value * 4096)}</span></div></div>
                ) : info.unsigned ? (
                  <p>A shift amount is unsigned: <span className="v">{info.value}</span>. The top 7 bits (<code>{bitsOf(word, 31, 25)}</code>) are funct7, not part of the number.</p>
                ) : (
                  <>
                    <p>The leftmost bit (Instr[31] = {bitsOf(word, 31, 31)}) is the <b>sign bit</b> of this {info.width}-bit two's complement number{info.value < 0 ? ', so it is negative' : ''}:</p>
                    <div className="eq">
                      <div><span className="eq-l">bits</span>{nibbles(info.bits)}</div>
                      {info.value < 0 && <div><span className="eq-l">value</span>{nibbles(info.bits)} − 2<sup>{info.width}</sup> = <span className="v">{signed(info.value)}</span></div>}
                      {info.value >= 0 && <div><span className="eq-l">value</span><span className="v">{info.value}</span></div>}
                    </div>
                    {target !== null && <p>It is a byte offset from this instruction: {hx(addr)} {info.value < 0 ? '−' : '+'} {Math.abs(info.value)} = <span className="v">{hx(target)}</span> ({Math.abs(info.value) / 4} instruction{Math.abs(info.value) === 4 ? '' : 's'} {info.value < 0 ? 'back' : 'forward'}).</p>}
                  </>
                )}
              </>
            ) : (
              <>
                {d.fmt === 'U' ? (
                  <p>The upper immediate <span className="v">0x{info.value.toString(16).toUpperCase()}</span> is stored as 20 bits; the register will get it shifted left by 12 (= {hex32(info.value * 4096)}).</p>
                ) : info.unsigned ? (
                  <p>The shift amount <span className="v">{info.value}</span> is stored as an unsigned 5-bit number.</p>
                ) : (
                  <>
                    <p>{target !== null ? <>The offset to {hx(target)} is {hx(target)} − {hx(addr)} = <span className="v">{signed(info.value)}</span> bytes.</> : <>The immediate is <span className="v">{signed(info.value)}</span>.</>} As a {info.width}-bit two's complement number:</p>
                    <div className="eq"><div><span className="eq-l">bits</span>{nibbles(info.bits)}</div></div>
                  </>
                )}
                <ImmBits info={info} />
                {info.implicitZero && <div className="note note--key"><b>The extra bit:</b> bit 0 is always 0 and is not stored — that doubles the reach of the offset.</div>}
                <div className="chunks">
                  {info.chunks.map((c, i) => (
                    <div key={i} className={`chunk ${CHUNK[i]}`}>
                      <span>imm[{c.immHi === c.immLo ? c.immHi : `${c.immHi}:${c.immLo}`}]</span>
                      <code>{chunkBits(info, c)}</code>
                      <span className="chunk-arrow">→</span>
                      <span>Instr[{c.instrHi === c.instrLo ? c.instrHi : `${c.instrHi}:${c.instrLo}`}]</span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </>
        )}

        {key === 'asm' && (
          <>
            <div className="final"><span className="final-asm">{real}</span></div>
            <p><b>{d.name}</b>: {MEANING[d.name]}.</p>
            {pseudo && <div className="note note--info">The assembler also accepts the pseudo-instruction <code>{pseudo}</code>, which means exactly this.</div>}
            {target !== null && <p>The target is {hx(target)}. When a whole program is decoded, targets inside it become labels.</p>}
          </>
        )}

        {/* ------------------------------------------------ encode direction */}
        {key === 'format' && (
          <>
            <p><code>{d.name}</code> means <b>{MEANING[d.name]}</b>. It is a <b>{FMT_NAME[d.fmt]}</b> instruction.</p>
            {regRows.length > 0 && (
              <table className="mini">
                <tbody>
                  {regRows.map(x => <tr key={x.role}><td><span className={`chip f-${x.role}`}>{x.role}</span></td><td><code>{r(x.n)}</code></td><td>{x.why}</td></tr>)}
                  {info && <tr><td><span className="chip f-imm">{info.unsigned && d.fmt !== 'U' ? 'shamt' : 'imm'}</span></td><td><code>{d.fmt === 'U' ? hx(info.value) : signed(info.value)}</code></td><td>{target !== null ? `offset to ${hx(target)}` : d.fmt === 'U' ? 'upper 20 bits' : 'constant / offset'}</td></tr>}
                </tbody>
              </table>
            )}
            <p>The row above shows the {FMT_NAME[d.fmt]} layout. Now fill it in.</p>
          </>
        )}

        {key === 'fixed' && (
          <>
            <p>These bits say <b>which instruction</b> this is:</p>
            <table className="mini">
              <tbody>
                <tr><td><span className="chip f-op">op</span></td><td><code>{bin(op, 7)}</code></td><td>{opInfo?.family}</td></tr>
                {!['U', 'J'].includes(d.fmt) && <tr><td><span className="chip f-funct3">funct3</span></td><td><code>{bitsOf(word, 14, 12)}</code></td><td>selects {d.name} among opcode {op}</td></tr>}
                {(d.fmt === 'R' || ['slli', 'srli', 'srai'].includes(d.name)) && <tr><td><span className="chip f-funct7">funct7</span></td><td><code>{bitsOf(word, 31, 25)}</code></td><td>{word >>> 30 & 1 ? 'the 1 in bit 30 marks sub / sra' : word >>> 25 === 1 ? '0000001 marks multiply / divide' : 'the normal version'}</td></tr>}
                {d.fmt === 'SYS' && d.name !== 'fence' && <tr><td><span className="chip f-funct7">funct12</span></td><td><code>{bitsOf(word, 31, 20)}</code></td><td>{d.name === 'ecall' ? '0 = ecall' : '1 = ebreak'}</td></tr>}
              </tbody>
            </table>
          </>
        )}

        {key === 'hex' && (
          <>
            <p>Group the 32 bits into fours; each group is one hex digit.</p>
            <div className="final"><span className="final-hex">{hex32(word)}</span><button className="btn btn--ghost btn--sm" onClick={copy}>Copy</button></div>
            {source && <p className="dim">From line {source.line}: <code>{source.text}</code></p>}
          </>
        )}
      </div>

      <div className="nav-row">
        <button className="btn btn--ghost" onClick={() => setStep(Math.max(0, step - 1))} disabled={step === 0}>← Back</button>
        <span className="nav-hint" />
        {!last && <button className="btn btn--primary" onClick={() => setStep(step + 1)}>Next: {title(steps[step + 1])} →</button>}
      </div>
    </section>
  )
}
