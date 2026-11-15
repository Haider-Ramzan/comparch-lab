import type { Field } from '../lib/riscv.ts'

export type Reveal = 'outline' | 'filled'

interface Props {
  fields: Field[]
  /** How much of each field to show. Defaults to everything filled. */
  reveal?: (f: Field, index: number) => Reveal
  /** Extra class per field (used to tint immediate chunks). */
  tint?: (f: Field, index: number) => string
  /** Fields that were filled in by the current step (pop animation). */
  fresh?: (f: Field, index: number) => boolean
  size?: 'sm' | 'lg'
  showMeaning?: boolean
}

const range = (f: Field) => (f.hi === f.lo ? String(f.hi) : `${f.hi}:${f.lo}`)

export function BitGrid({ fields, reveal, tint, fresh, size = 'lg', showMeaning = false }: Props) {
  return (
    <div className={`bitgrid bitgrid--${size}`}>
      {fields.map((f, i) => {
        const r = reveal ? reveal(f, i) : 'filled'
        return (
          <div
            key={`${f.label}-${f.hi}`}
            className={`bf f-${f.key} is-${r} ${tint ? tint(f, i) : ''} ${fresh && fresh(f, i) ? 'is-fresh' : ''}`}
            style={{ flexGrow: f.bits.length, flexBasis: 0 }}
          >
            <div className="bf-label" title={f.label}>{f.bits.length === 1 ? f.label.replace('imm', '') : f.label}</div>
            <div className="bf-cells">
              {f.bits.split('').map((bit, j) => (
                <span key={j} className="bit" style={{ animationDelay: `${j * 25}ms` }}>{r === 'filled' ? bit : ''}</span>
              ))}
            </div>
            <div className="bf-range">{range(f)}</div>
            {showMeaning && <div className="bf-meaning">{r === 'filled' ? f.value : ''}</div>}
          </div>
        )
      })}
    </div>
  )
}
