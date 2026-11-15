import type { ReactNode } from 'react'
import { useMemo } from 'react'
import type { Route } from '../App.tsx'
import type { Theme } from '../lib/theme.ts'
import { assemble, fieldsOf, hex32 } from '../lib/riscv.ts'
import { BitGrid } from '../components/BitGrid.tsx'
import { BrandMark } from '../components/BrandMark.tsx'

interface Props {
  theme: Theme
  toggleTheme: () => void
  navigate: (r: Route) => void
}

interface Tool {
  id: string
  title: string
  subtitle?: string
  chapter: string
  /** One or two short sentences: what you do with it. */
  desc: string
  icon: ReactNode
  route?: Route
}

const S = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round' } as const

const Icon = ({ children }: { children: ReactNode }) => (
  <svg viewBox="0 0 48 48" width="44" height="44" aria-hidden>{children}</svg>
)

const ICONS = {
  assembler: (
    <Icon>
      <rect x="7" y="9" width="34" height="30" rx="4" {...S} />
      <path d="M13 17h10M13 23h16M13 29h8" {...S} />
      <path d="M33 27l3 3-3 3" {...S} />
    </Icon>
  ),
  translator: (
    <Icon>
      <path d="M8 17h28l-5-5M40 31H12l5 5" {...S} />
      <text x="9" y="13" fontSize="7" fontFamily="var(--mono)" fill="currentColor">add</text>
      <text x="22" y="43" fontSize="7" fontFamily="var(--mono)" fill="currentColor">0x33</text>
    </Icon>
  ),
  base: (
    <Icon>
      <rect x="6" y="18" width="8" height="12" rx="1.5" {...S} />
      <rect x="18" y="14" width="11" height="20" rx="1.5" {...S} />
      <path d="M33 13l9 5v12l-9 5v-9l2-2-2-2z" {...S} />
      <path d="M14 24h4M29 24h4" {...S} />
    </Icon>
  ),
  extended: (
    <Icon>
      <rect x="6" y="18" width="8" height="12" rx="1.5" {...S} />
      <rect x="18" y="14" width="11" height="20" rx="1.5" {...S} />
      <path d="M14 24h4M29 24h5" {...S} />
      <circle cx="39" cy="24" r="6" {...S} />
      <path d="M39 21v6M36 24h6" {...S} />
    </Icon>
  ),
  multicycle: (
    <Icon>
      <circle cx="24" cy="24" r="15" {...S} />
      <path d="M24 9v4M39 24h-4M24 39v-4M9 24h4" {...S} />
      <path d="M24 24l6-6" {...S} />
      <circle cx="24" cy="24" r="1.8" fill="currentColor" />
    </Icon>
  ),
  pipeline: (
    <Icon>
      <rect x="5" y="10" width="16" height="6" rx="2" {...S} />
      <rect x="13" y="21" width="16" height="6" rx="2" {...S} />
      <rect x="21" y="32" width="16" height="6" rx="2" {...S} />
      <path d="M33 10h10M37 21h6" {...S} strokeDasharray="2 3" />
    </Icon>
  ),
  adder: (
    <Icon>
      <rect x="5" y="16" width="10" height="16" rx="2" {...S} />
      <rect x="19" y="16" width="10" height="16" rx="2" {...S} />
      <rect x="33" y="16" width="10" height="16" rx="2" {...S} />
      <path d="M43 38H5M15 38V32M29 38V32" {...S} />
      <path d="M8 24h4M22 24h4M36 24h4M38 22v4" {...S} />
    </Icon>
  ),
  builder: (
    <Icon>
      <rect x="6" y="8" width="12" height="10" rx="2" {...S} />
      <rect x="30" y="8" width="12" height="10" rx="2" {...S} />
      <rect x="18" y="30" width="12" height="10" rx="2" {...S} />
      <path d="M18 13h12M12 18v7h12v5M36 18v7H24" {...S} />
      <circle cx="24" cy="25" r="1.8" fill="currentColor" />
    </Icon>
  ),
}

// Ready tools first, in the order a course meets them on the page (processor first, as the hero suggests).
const READY: Tool[] = [
  {
    id: 'single-base', title: 'Single-Cycle Processor', subtitle: 'Base', chapter: 'Ch. 7', icon: ICONS.base, route: 'single-cycle',
    desc: 'The textbook datapath. Write a program, see its machine code, then trace every wire and control signal through one clock cycle.',
  },
  {
    id: 'single-ext', title: 'Single-Cycle Processor', subtitle: 'Extended', chapter: 'Ch. 7', icon: ICONS.extended, route: 'single-cycle-extended',
    desc: 'Adds lui, auipc, jalr, shifts and all six branches, and highlights exactly which hardware each one needs.',
  },
  {
    id: 'multicycle', title: 'Multicycle Processor', chapter: 'Ch. 7', icon: ICONS.multicycle, route: 'multicycle',
    desc: 'Watch one instruction take 3 to 5 clock cycles: the control FSM steps through Fetch, Decode and the rest, with one memory and one ALU.',
  },
  {
    id: 'assembler', title: 'RISC-V Assembler', chapter: 'Ch. 6', icon: ICONS.assembler, route: 'assembler',
    desc: 'Full programs with .data, labels and system calls. Step through them and inspect registers, memory and the stack.',
  },
  {
    id: 'translator', title: 'Machine Code Translator', chapter: 'Ch. 6', icon: ICONS.translator, route: 'translator',
    desc: 'Assembly to machine code and back again, with every bit explained step by step.',
  },
  {
    id: 'cla', title: 'Carry-Lookahead Adder', chapter: 'Ch. 5', icon: ICONS.adder, route: 'adder',
    desc: 'Pick N bits and block size k, even when k does not divide N. Watch the carries race and find the fastest block size.',
  },
  {
    id: 'datapath', title: 'Datapath Builder', chapter: 'Ch. 7', icon: ICONS.builder, route: 'builder',
    desc: 'Drag and drop your own single-cycle processor: start from the textbook one, add muxes, ALUs and adders, change what each opcode does, and run machine code on it.',
  },
]

const SOON: Tool[] = [
  { id: 'pipeline', title: 'Pipelined Processor', chapter: 'Ch. 7', icon: ICONS.pipeline, desc: 'Five instructions in flight, with forwarding, stalls and flushes.' },
]

function ToolCard({ tool, navigate }: { tool: Tool; navigate: (r: Route) => void }) {
  return (
    <a className="tc" href={`#/${tool.route}`} onClick={e => { e.preventDefault(); navigate(tool.route!) }}>
      <div className="tc-top">
        <span className="tc-icon">{tool.icon}</span>
        <span className="tc-ch">{tool.chapter}</span>
      </div>
      <h3 className="tc-title">
        {tool.title}
        {tool.subtitle && <span className="tc-sub">{tool.subtitle}</span>}
      </h3>
      <p className="tc-desc">{tool.desc}</p>
      <span className="tc-go">Open <span aria-hidden>→</span></span>
    </a>
  )
}

export default function Home({ theme, toggleTheme, navigate }: Props) {
  const demo = useMemo(() => assemble('add x1, x2, x3').program[0], [])

  return (
    <div className="app home">
      <header className="top top--home">
        <div className="brand">
          <BrandMark />
          <span className="brand-name">CompArch Lab</span>
        </div>
        <div />
        <div className="top-actions">
          <button className="btn btn--ghost btn--sm" onClick={toggleTheme} aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}>
            <span aria-hidden>{theme === 'dark' ? '☀' : '☾'}</span><span className="hide-sm">{theme === 'dark' ? 'Light' : 'Dark'}</span>
          </button>
        </div>
      </header>

      <main className="page home-page">
        <section className="hero">
          <div className="hero-copy">
            <div className="eyebrow">Computer architecture · RISC-V</div>
            <h1 className="hero-title">See how a processor works by watching one run.</h1>
            <p className="hero-lede">
              Interactive tools that follow Harris &amp; Harris, <i>Digital Design and Computer Architecture (RISC-V Edition)</i>.
            </p>
            <div className="hero-cta">
              <button className="btn btn--primary btn--lg" onClick={() => navigate('single-cycle')}>
                Start with the single-cycle processor <span aria-hidden>→</span>
              </button>
            </div>
          </div>

          <div className="hero-demo card" aria-label="Example: add x1, x2, x3 encoded as machine code">
            <div className="hd-row">
              <span className="hd-label">Assembly</span>
              <code className="hd-asm">add x1, x2, x3</code>
            </div>
            <div className="hd-arrow" aria-hidden>↓</div>
            <BitGrid fields={fieldsOf(demo)} showMeaning />
            <div className="hd-arrow" aria-hidden>↓</div>
            <div className="hd-row">
              <span className="hd-label">Machine code</span>
              <span className="hd-hex">{hex32(demo.code)}</span>
            </div>
          </div>
        </section>

        <section className="tool-section" aria-labelledby="sec-ready">
          <div className="ts-head">
            <h2 id="sec-ready">Tools</h2>
            <p>Every tool checks what you type as you type, and has a <kbd>?</kbd> help panel with the full reference.</p>
          </div>
          <div className="tool-grid">
            {READY.map(t => <ToolCard key={t.id} tool={t} navigate={navigate} />)}
          </div>
        </section>

        <section className="tool-section soon" aria-labelledby="sec-soon">
          <div className="ts-head">
            <h2 id="sec-soon">Coming next</h2>
          </div>
          <ul className="soon-list">
            {SOON.map(t => (
              <li key={t.id} className="soon-item">
                <span className="soon-icon">{t.icon}</span>
                <span>
                  <span className="soon-t">{t.title} <span className="soon-ch">{t.chapter}</span></span>
                  <span className="soon-d">{t.desc}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>

        <footer className="home-foot">
          Built for learning. Encodings, control signals and datapaths follow the conventions of Harris &amp; Harris (2021).
        </footer>
      </main>
    </div>
  )
}
