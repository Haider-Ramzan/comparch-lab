import type { Layout, Program } from '../../lib/asm/assembler.ts'
import { LAYOUT_PRESETS } from '../../lib/asm/assembler.ts'
import { parseNumber } from '../../lib/riscv.ts'

export type LayoutKey = keyof typeof LAYOUT_PRESETS | 'custom'
export type LayoutFields = Record<keyof Layout, string>

export const toFields = (l: Layout): LayoutFields => ({
  textBase: hx(l.textBase), dataBase: hx(l.dataBase), stackPointer: hx(l.stackPointer), globalPointer: hx(l.globalPointer),
})

function hx(v: number) { return '0x' + (v >>> 0).toString(16).toUpperCase().padStart(8, '0') }

const FIELDS: { key: keyof Layout; label: string; reg?: string; help: string }[] = [
  { key: 'textBase', label: '.text starts at', help: 'Address of the first instruction.' },
  { key: 'dataBase', label: '.data starts at', help: 'Address of the first byte of .data.' },
  { key: 'stackPointer', label: 'Stack pointer', reg: 'sp (x2)', help: 'Initial value of sp. The stack grows down from here.' },
  { key: 'globalPointer', label: 'Global pointer', reg: 'gp (x3)', help: 'Initial value of gp.' },
]

/** Parse and check the four layout fields. Returns the layout or per-field errors. */
export function parseLayout(f: LayoutFields): { layout: Layout | null; errors: Partial<Record<keyof Layout, string>> } {
  const errors: Partial<Record<keyof Layout, string>> = {}
  const out: Partial<Layout> = {}
  for (const { key } of FIELDS) {
    const v = parseNumber(f[key])
    if (v === null || v < 0 || v > 0xffffffff) errors[key] = 'Enter an address from 0x00000000 to 0xFFFFFFFF.'
    else if (v % 4 !== 0) errors[key] = 'Must be a multiple of 4 (word aligned).'
    else out[key] = v >>> 0
  }
  return { layout: Object.keys(errors).length ? null : (out as Layout), errors }
}

interface Props {
  layoutKey: LayoutKey
  fields: LayoutFields
  errors: Partial<Record<keyof Layout, string>>
  program: Program | null
  choosePreset: (k: keyof typeof LAYOUT_PRESETS) => void
  setField: (k: keyof Layout, v: string) => void
}

export function LayoutCard({ layoutKey, fields, errors, program, choosePreset, setField }: Props) {
  const l = program?.layout
  const textSize = program ? program.textEnd - program.layout.textBase : 0
  const dataSize = program ? program.dataEnd - program.layout.dataBase : 0

  const segs = l ? [
    { key: 'stack', name: 'Stack', addr: l.stackPointer, detail: `sp starts here and grows ↓`, cls: 'mm-stack' },
    { key: 'data', name: '.data', addr: l.dataBase, detail: `${dataSize} byte${dataSize === 1 ? '' : 's'} of data`, cls: 'mm-data' },
    { key: 'text', name: '.text', addr: l.textBase, detail: `${textSize / 4} instruction${textSize === 4 ? '' : 's'} (${textSize} bytes)`, cls: 'mm-text' },
  ].sort((a, b) => b.addr - a.addr) : []

  return (
    <div className="layout-cols">
      <div>
      <div className="preset-row" role="group" aria-label="Layout presets">
        {(Object.keys(LAYOUT_PRESETS) as (keyof typeof LAYOUT_PRESETS)[]).map(k => (
          <button key={k} className={`chipbtn ${layoutKey === k ? 'is-on' : ''}`} aria-pressed={layoutKey === k} onClick={() => choosePreset(k)} title={LAYOUT_PRESETS[k].desc}>{LAYOUT_PRESETS[k].name}</button>
        ))}
        <span className={`chipbtn chipbtn--static ${layoutKey === 'custom' ? 'is-on' : ''}`}>Custom</span>
      </div>
      <div className="lf-grid">
        {FIELDS.map(f => (
          <label key={f.key} className="lf">
            <span className="lf-l">{f.label}{f.reg && <span className="lf-reg">{f.reg}</span>}</span>
            <input className={errors[f.key] ? 'is-bad' : ''} value={fields[f.key]} onChange={e => setField(f.key, e.target.value)} spellCheck={false} title={errors[f.key] ?? f.help} aria-invalid={!!errors[f.key]} />
            {errors[f.key] && <span className="lf-err">{errors[f.key]}</span>}
          </label>
        ))}
      </div>
      <p className="card-p fine-p">Execution starts at the label <code>main</code> if there is one, otherwise at the first instruction. Memory is <b>little endian</b> and byte-addressed.</p>
      </div>

      {l && (
        <div className="memmap" aria-label="Memory map">
          <div className="mmap-edge">0xFFFFFFFF</div>
          {segs.map((s, i) => (
            <div key={s.key}>
              {i > 0 && <div className="mmap-gap">free</div>}
              <div className={`mmap-seg ${s.cls}`}>
                <span className="mmap-name">{s.name}</span>
                <span className="mmap-detail">{s.detail}</span>
                <code className="mmap-addr">{hx(s.addr)}</code>
              </div>
            </div>
          ))}
          <div className="mmap-gap">free</div>
          <div className="mmap-edge">0x00000000</div>
        </div>
      )}
    </div>
  )
}
