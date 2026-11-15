// The pieces every processor model plugs into the shared Run stage.

import type { ComponentType, ReactNode } from 'react'
import type { Assembled, Kind } from './riscv.ts'
import type { Commit, CommitInput, CpuState } from './cpu.ts'

export type WireState = 'idle' | 'ignored' | 'done' | 'active'

/** Signals every model exposes, used by the Run stage itself. */
export interface CoreSignals extends CommitInput {
  kind: Kind
  pc: number
  instr: number
  a1: number
  a2: number
  a3: number
}

export interface Step {
  key: string
  title: string
  tagline: string
  wires: string[]
  comps: string[]
  body: ReactNode
}

export interface DiagramProps<S> {
  s: S | null
  states: Record<string, WireState>
  comps: Set<string>
  /** Components that latch a new value on the clock edge (pulse animation). */
  flash: Set<string>
  /** Outline the hardware that is new compared with the base processor. */
  showNew?: boolean
}

export interface Machine<S extends CoreSignals> {
  evaluate: (state: CpuState, a: Assembled) => S
  buildSteps: (a: Assembled, s: S, c: Commit, next: Assembled | undefined) => Step[]
  Diagram: ComponentType<DiagramProps<S>>
  wireIds: string[]
  used: Partial<Record<Kind, Set<string>>>
  /** True when the diagram can highlight hardware added over the base processor. */
  hasNew?: boolean
}
