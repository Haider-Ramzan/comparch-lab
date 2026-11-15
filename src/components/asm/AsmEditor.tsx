import { useRef } from 'react'
import type { Program } from '../../lib/asm/assembler.ts'
import { hex32 } from '../../lib/riscv.ts'

interface Props {
  source: string
  setSource: (s: string) => void
  program: Program
  onRun: () => void
}

const hx = (v: number) => '0x' + v.toString(16).toUpperCase().padStart(8, '0')
const byteStr = (b: number[]) => b.slice(0, 4).map(x => x.toString(16).toUpperCase().padStart(2, '0')).join(' ') + (b.length > 4 ? ' …' : '')

export function AsmEditor({ source, setSource, program, onRun }: Props) {
  const ta = useRef<HTMLTextAreaElement>(null)
  const lines = program.lines

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Tab') {
      e.preventDefault()
      const el = e.currentTarget
      const { selectionStart: a, selectionEnd: b } = el
      setSource(source.slice(0, a) + '        ' + source.slice(b))
      requestAnimationFrame(() => { el.selectionStart = el.selectionEnd = a + 8 })
    }
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && program.ok) { e.preventDefault(); onRun() }
  }

  return (
    <div className="editor editor--asm" onClick={() => ta.current?.focus()}>
      <div className="ed-gutter" aria-hidden>
        {lines.map(l => (
          <div key={l.line} className={`ed-g is-${l.kind === 'data' ? 'instr' : l.kind}`}>
            <span className="ed-n">{l.line}</span>
            <span className="ed-mark">{l.kind === 'error' ? '✕' : l.kind === 'instr' || l.kind === 'data' ? '✓' : ''}</span>
          </div>
        ))}
      </div>
      <div className="ed-main">
        <div className="ed-under" aria-hidden>
          {lines.map(l => <div key={l.line} className={`ed-row is-${l.kind}`} />)}
        </div>
        <textarea
          ref={ta}
          value={source}
          onChange={e => setSource(e.target.value)}
          onKeyDown={onKeyDown}
          rows={Math.max(lines.length, 18)}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          wrap="off"
          aria-label="RISC-V assembly program"
          placeholder={'.text\nmain:\n        li a0, 42'}
        />
      </div>
      <div className="ed-code" aria-hidden>
        {lines.map(l => (
          <div key={l.line} className={`ed-c is-${l.kind}`}>
            {l.kind === 'instr' && l.words ? (
              <>
                <span className="ed-addr">{hx(l.words[0].addr)}</span>
                {hex32(l.words[0].code)}
                {l.words.length > 1 && <span className="ed-more" title={l.words.map(w => `${hex32(w.code)}  ${w.basic}`).join('\n')}>+{l.words.length - 1}</span>}
              </>
            ) : l.kind === 'data' && l.dataBytes ? (
              <><span className="ed-addr">{hx(l.addr!)}</span><span className="ed-bytes">{byteStr(l.dataBytes)}</span></>
            ) : l.kind === 'label' && l.addr !== undefined ? (
              <span className="ed-addr">{hx(l.addr)}</span>
            ) : l.kind === 'error' ? 'error' : ''}
          </div>
        ))}
      </div>
    </div>
  )
}
