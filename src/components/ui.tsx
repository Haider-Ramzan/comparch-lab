/**
 * Shared interface pieces, so every tool looks and behaves the same:
 *  - ToolHeader   one header layout: back to tools · mode controls · help + theme
 *  - HelpDrawer   reference material on demand (progressive disclosure) — `?` opens, Esc closes
 *  - ExampleMenu  one compact menu instead of a row of example buttons
 *  - Fold         a collapsible section whose closed state still summarises what is inside
 */
import type { ReactNode } from 'react'
import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Theme } from '../lib/theme.ts'
import { BrandMark } from './BrandMark.tsx'

/** True while the help drawer is open; page-level keyboard shortcuts should pause. */
export const drawerOpen = () => document.body.classList.contains('has-drawer')

/** Is the user typing somewhere (so single-key shortcuts must not fire)? */
export const isTyping = (t: EventTarget | null) => {
  const el = t as HTMLElement | null
  return !!el && (/INPUT|TEXTAREA|SELECT/.test(el.tagName) || el.isContentEditable)
}

/** Help drawer state plus the `?` shortcut. */
export function useHelp(): [boolean, (v: boolean) => void] {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === '?' && !isTyping(e.target) && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); setOpen(o => !o) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  return [open, setOpen]
}

interface HeaderProps {
  title: string
  onHome: () => void
  theme: Theme
  toggleTheme: () => void
  onHelp?: () => void
  children?: ReactNode
}

export function ToolHeader({ title, onHome, theme, toggleTheme, onHelp, children }: HeaderProps) {
  return (
    <header className="top">
      <button className="brand brand--link" onClick={onHome} title="Back to all tools">
        <BrandMark />
        <span className="brand-text">
          <span className="brand-back">← All tools</span>
          <span className="brand-name">{title}</span>
        </span>
      </button>
      <div className="top-mid">{children}</div>
      <div className="top-actions">
        {onHelp && (
          <button className="btn btn--ghost btn--sm" onClick={onHelp} aria-keyshortcuts="?" title="Reference and shortcuts (press ?)">
            <span className="help-q" aria-hidden>?</span><span className="hide-sm">Help</span>
          </button>
        )}
        <button className="btn btn--ghost btn--sm" onClick={toggleTheme} aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}>
          <span aria-hidden>{theme === 'dark' ? '☀' : '☾'}</span><span className="hide-sm">{theme === 'dark' ? 'Light' : 'Dark'}</span>
        </button>
      </div>
    </header>
  )
}

interface DrawerProps { open: boolean; onClose: () => void; title: string; children: ReactNode }

export function HelpDrawer({ open, onClose, title, children }: DrawerProps) {
  const panel = useRef<HTMLDivElement>(null)
  const id = useId()
  useEffect(() => {
    if (!open) return
    const before = document.activeElement as HTMLElement | null
    document.body.classList.add('has-drawer')
    panel.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); onClose(); return }
      if (e.key !== 'Tab' || !panel.current) return
      // keep keyboard focus inside the drawer while it is open
      const f = panel.current.querySelectorAll<HTMLElement>('button, [href], summary, input, select, textarea, [tabindex]:not([tabindex="-1"])')
      if (!f.length) return
      const first = f[0], last = f[f.length - 1]
      if (e.shiftKey && (document.activeElement === first || document.activeElement === panel.current)) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.classList.remove('has-drawer')
      before?.focus?.()
    }
  }, [open, onClose])
  if (!open) return null
  return createPortal(
    <div className="drawer-wrap">
      <div className="drawer-scrim" onClick={onClose} />
      <div className="drawer" role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1} ref={panel}>
        <div className="drawer-head">
          <h2 id={id}>{title}</h2>
          <button className="btn btn--ghost btn--sm" onClick={onClose} aria-label="Close help">Close <kbd>Esc</kbd></button>
        </div>
        <div className="drawer-body">{children}</div>
      </div>
    </div>,
    document.body,
  )
}

/** A titled block inside the help drawer. */
export function HelpSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="hs">
      <h3 className="hs-t">{title}</h3>
      {children}
    </section>
  )
}

/** Keyboard shortcut list for the help drawer. */
export function Keys({ rows }: { rows: [string[], string][] }) {
  return (
    <table className="keys">
      <tbody>
        {rows.map(([k, what]) => (
          <tr key={what}><td>{k.map((x, i) => <span key={x}>{i > 0 && <span className="dim"> or </span>}<kbd>{x}</kbd></span>)}</td><td>{what}</td></tr>
        ))}
      </tbody>
    </table>
  )
}

export function ExampleMenu({ items, onPick, label = 'Load an example' }: { items: { title: string; blurb?: string }[]; onPick: (i: number) => void; label?: string }) {
  return (
    <label className="exm">
      <span className="sr-only">{label}</span>
      <select
        value=""
        onChange={e => { const i = Number(e.target.value); if (e.target.value !== '' && !Number.isNaN(i)) onPick(i) }}
      >
        <option value="" disabled>{label}…</option>
        {items.map((x, i) => <option key={x.title} value={i} title={x.blurb}>{x.title}</option>)}
      </select>
    </label>
  )
}

/** A section that folds away. When closed, `summary` still shows the current values. */
export function Fold({ title, summary, children, defaultOpen = false, invalid = false }: { title: string; summary?: ReactNode; children: ReactNode; defaultOpen?: boolean; invalid?: boolean }) {
  return (
    <details className={`fold card ${invalid ? 'is-invalid' : ''}`} open={defaultOpen || invalid || undefined}>
      <summary>
        <span className="fold-chev" aria-hidden>▸</span>
        <span className="fold-t">{title}</span>
        {summary && <span className="fold-s">{summary}</span>}
        <span className="fold-edit" aria-hidden>Edit</span>
      </summary>
      <div className="fold-body">{children}</div>
    </details>
  )
}
