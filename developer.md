# Developer guide

How CompArch Lab is built, how each part works inside, and how it is tested.
For what the tools do from a student's point of view, see [README.md](README.md).

## Contents

1. [Running and commands](#1-running-and-commands)
2. [Architecture overview](#2-architecture-overview)
3. [Project layout](#3-project-layout)
4. [Routing, state and storage](#4-routing-state-and-storage)
5. [The single-cycle visualizer](#5-the-single-cycle-visualizer)
6. [The base and extended processor models](#6-the-base-and-extended-processor-models)
7. [The full assembler](#7-the-full-assembler)
8. [The decoder](#8-the-decoder)
9. [The simulator](#9-the-simulator)
10. [The assembler page](#10-the-assembler-page)
    - [10b. The machine code translator](#10b-the-machine-code-translator)
    - [10c. The carry-lookahead adder](#10c-the-carry-lookahead-adder)
    - [10d. The multicycle processor](#10d-the-multicycle-processor)
    - [10e. The datapath builder](#10e-the-datapath-builder)
    - [10f. The pipelined processor](#10f-the-pipelined-processor)
11. [Testing](#testing)
12. [Interface design (HCI)](#12-interface-design-hci)
13. [Styling and theming](#13-styling-and-theming)
14. [Extending the project](#14-extending-the-project)
15. [Known limitations](#15-known-limitations)

---

## 1. Running and commands

Requirements: **Node.js 20+** (developed on 24). Windows users can double-click **`start.bat`**.

| Command | What it does |
|---|---|
| `npm install` | install dependencies (first time) |
| `npm run dev` | dev server with live reload on http://localhost:5173 |
| `npm run build` | type-check (`tsc --noEmit`) then build a static site into `dist/` |
| `npm run preview` | serve `dist/` to check the production build |
| `npm test` | all automatic tests (~10 s) |
| `npm run test:rars:fetch` | download RARS's test programs into `tests/rars/cache/` |
| `npm run test:rars` | run them against the assembler + simulator |
| `npm run test:ui -- 15` | browser stress test of both processor pages (15 programs each) |
| `npm run test:ui:rars` | RARS's programs run through the assembler page in a browser |

The browser tests need `npm i -D puppeteer-core`, a running dev server, and a Chromium-based browser
(Edge by default; set `BROWSER=path\to\chrome.exe` to change it, `APP_URL` for another address).

`dist/` is a plain static site: routes live in the URL hash, so it works on any static host
(GitHub Pages, Netlify, a university server). It cannot be opened by double-clicking `index.html`,
because browsers block module scripts loaded from `file://`.

**Tech stack:** React 19, TypeScript (strict), Vite. No UI framework, no state library, no router
library — the app is small enough that hand-written CSS, `useState` and a hash router are clearer.
Only runtime dependencies: `react`, `react-dom`, and the IBM Plex fonts. All RISC-V logic is
written for this project (no external assembler or simulator).

---

## 2. Architecture overview

The code is split into **pure logic** (`src/lib`, no React, fully unit-tested in Node) and
**UI** (`src/pages`, `src/components`). Tests import the logic directly.

```mermaid
flowchart TB
    subgraph UI["UI — src/pages and src/components"]
        APP["App.tsx<br/>hash router"]
        HOME["Home.tsx<br/>tool cards"]
        SC["SingleCycle.tsx<br/>Write → Encode → Run"]
        ASMP["Assembler.tsx<br/>Edit ↔ Execute"]
        WS[WriteStage]
        ES[EncodeStage]
        RS[RunStage]
        DP["Datapath.tsx /<br/>ExtDatapath.tsx"]
        ST["steps.tsx /<br/>stepsExt.tsx"]
        AP["asm/ panels:<br/>editor, layout, reference,<br/>text, registers, memory, stack"]
    end
    subgraph LIB["Logic — src/lib"]
        PROF["profiles.ts<br/>base vs extended"]
        RV["riscv.ts<br/>processor-page assembler"]
        CPU["cpu.ts<br/>base model"]
        CPUX["cpuExt.ts<br/>extended model"]
        GEO["datapath.ts /<br/>datapathExt.ts<br/>wire geometry"]
        FA["asm/assembler.ts<br/>full assembler"]
        DEC["asm/decode.ts"]
        SIM["asm/sim.ts<br/>simulator"]
    end
    APP --> HOME & SC & ASMP
    SC --> WS & ES & RS
    SC --> PROF
    PROF --> RV & CPU & CPUX & GEO & DP & ST
    RS --> DP & ST
    ASMP --> AP
    ASMP --> FA & SIM
    SIM --> DEC
    FA --> DEC
    FA --> RV
```

`riscv.ts` holds the encoders and number parser shared by both assemblers.

---

## 3. Project layout

```
visualizer/
├─ start.bat                    one-click launcher (Windows)
├─ index.html                   page shell and favicon
├─ package.json / tsconfig.json / vite.config.ts
├─ README.md                    user guide
├─ developer.md                 this file
├─ docs/screenshots/            images used in README.md
├─ .gitignore                   node_modules, dist and downloaded RARS tests stay out of git
├─ vercel.json                  hosting: security headers, long caching for /assets, /tool → /#/tool redirects
├─ public/                      copied as-is into the site: robots.txt, og-image.png (link preview)
├─ src/
│  ├─ main.tsx                  entry: fonts, styles, <App/>
│  ├─ App.tsx                   hash router and page titles
│  ├─ styles.css                all styling (colour tokens on :root)
│  ├─ pages/
│  │  ├─ Home.tsx               landing page: ready tools + coming-next list
│  │  ├─ SingleCycle.tsx        single-cycle visualizer, driven by a Profile
│  │  ├─ Assembler.tsx          full assembler + simulator
│  │  ├─ Translator.tsx         machine code translator (both directions)
│  │  ├─ Adder.tsx              carry-lookahead adder builder
│  │  ├─ Multicycle.tsx         multicycle processor (Write → Encode → Run)
│  │  ├─ Pipelined.tsx          pipelined processor (Write → Encode → Run)
│  │  └─ DatapathBuilder.tsx    datapath builder (Datapath / Control unit / Run tabs)
│  ├─ lib/
│  │  ├─ riscv.ts               processor-page assembler: BASE_ISA / EXT_ISA / MC_ISA,
│  │  │                         encoders, field + immediate breakdown for the Encode page
│  │  ├─ cpu.ts                 base single-cycle model + shared commit()
│  │  ├─ cpuExt.ts              extended single-cycle model
│  │  ├─ machine.ts             Machine / Step / DiagramProps interfaces
│  │  ├─ profiles.ts            BASE_PROFILE, EXT_PROFILE and MC_PROFILE (an IsaProfile)
│  │  ├─ multicycle.ts          multicycle model: FSM table, cycle(), clock edge, Table 7.7 timing
│  │  ├─ datapathMc.ts          multicycle diagram: wires, junctions, per-state flows
│  │  ├─ pipeline.ts            pipelined model: pipeline registers, Hazard Unit, Eq. 7.5 timing
│  │  ├─ builder.ts             datapath builder: parts, ports, the book design, editing
│  │  │                         rules, control tables, cycle simulator, parsing
│  │  ├─ datapath.ts            base diagram: wires, junctions, used-wire sets, badges
│  │  ├─ datapathExt.ts         extended diagram (adds alu_pc, pct_r, immext_r, flags)
│  │  ├─ examples.ts            example programs for the processor pages
│  │  ├─ format.ts              hex / compact / signed number formatting
│  │  └─ asm/
│  │     ├─ assembler.ts        full two-pass RV32IM assembler + layout presets
│  │     ├─ decode.ts           decoder and disassembler
│  │     ├─ sim.ts              simulator: memory, execution, ecalls, undo
│  │     ├─ translate.ts        word parsing, invalid-word reasons, pseudo recognition,
│  │     │                      program reconstruction with labels
│  │     └─ examples.ts         example programs for the assembler page
│  └─ components/
│     ├─ ui.tsx                 shared header, help drawer, examples menu, folds
│     ├─ BrandMark.tsx, BitGrid.tsx
│     ├─ WriteStage.tsx, EncodeStage.tsx, RunStage.tsx
│     ├─ Datapath.tsx, ExtDatapath.tsx
│     ├─ steps.tsx, stepsExt.tsx
│     ├─ asm/                   AsmEditor, LayoutCard, AsmReference, panels.tsx
│     ├─ translator/            Anatomy.tsx (step-by-step encode / decode)
│     ├─ adder/                 Overview, BlockView, DelayChart, gates (SVG drawing)
│     ├─ mc/                    McRun, McDatapath, McFsm, mcSteps (multicycle Run page)
│     ├─ pipe/                  PipeRun, PipeDatapath, PipeDiagram, pipeSteps (pipelined Run page)
│     └─ builder/               BuilderCanvas (drag-and-drop SVG), ControlTables
└─ tests/
   ├─ logic.test.ts             base assembler + processor
   ├─ ext.test.ts               extended assembler + processor
   ├─ asm.test.ts               full assembler + simulator
   ├─ translate.test.ts         translator + round-trip property
   ├─ cla.test.ts               carry-lookahead adder: sums, timing = Eq. 5.6
   ├─ multicycle.test.ts        multicycle FSM, cycle counts, differential vs single-cycle
   ├─ pipeline.test.ts          book hazard scenarios, timing, differential vs single-cycle
   ├─ builder.test.ts           datapath builder: book design vs single-cycle, editing rules, bne
   ├─ fuzz.test.ts              randomized differential tests
   ├─ rars/fetch-tests.mjs      downloads RARS's test programs
   ├─ rars/run.ts               runs them with RARS's pass/fail rules
   ├─ e2e/ui-stress.mts         browser stress test of the processor pages
   └─ e2e/rars-ui.mjs           RARS's programs through the assembler page
```

---

## 4. Routing, state and storage

**Routes** are URL hashes, read in `App.tsx`:

| Hash | Page |
|---|---|
| `#/` | Home |
| `#/single-cycle` | `SingleCycle` with `BASE_PROFILE` |
| `#/single-cycle-extended` | `SingleCycle` with `EXT_PROFILE` |
| `#/assembler` | `Assembler` |
| `#/translator` | `Translator` |
| `#/adder` | `Adder` |
| `#/multicycle` | `Multicycle` |
| `#/pipelined` | `Pipelined` |
| `#/builder` | `DatapathBuilder` |

`SingleCycle` is mounted with `key={route}`, so switching processors gives a fresh component with that
processor's own saved program.

**Code splitting.** `App.tsx` loads the home page eagerly and every tool with `React.lazy`, so a
visitor downloads a tool's code only when they open it (first load ≈ 93 KB of JavaScript, gzipped).

**State** is plain React state in each page; there is no global store. The simulator on the assembler
page is a mutable class instance kept in a `useRef`; after each action the page bumps a counter to
re-render.

**Local storage** (all reads and writes are wrapped in `try/catch`, so the app works without it):

| Key | Contents |
|---|---|
| `riscv-visualizer-v1` | base processor: source, starting registers and memory |
| `riscv-visualizer-ext-v1` | extended processor: the same |
| `comparch-asm-v1` | assembler: source, layout, input, number format |
| `comparch-translator-v1` | translator: direction, both inputs, base address, register style, pseudo toggle |
| `comparch-pipelined-v1` | pipelined processor: source, starting registers and memory |
| `comparch-multicycle-v1` | multicycle processor: source, starting registers and memory |
| `comparch-adder-v1` | adder: N, k, short-block position, gate delays, A, B, Cin, critical-path and arrival-time toggles |
| `comparch-builder-v1` | datapath builder: the design (parts, wires, control signals, both decoder tables), machine code and starting values |
| `comparch-lab-show-new` | whether "Show what's new" is on |

---

## 5. The single-cycle visualizer

### 5.1 Profiles and machines

Both processors share one page. What differs is collected in a **`Profile`** (`lib/profiles.ts`):
the instruction set, examples, "not supported" notes, and a **`Machine`** — the processor model plus
its diagram.

```mermaid
classDiagram
    class Profile {
      id: base | extended
      title
      storeKey
      isa: Isa
      examples
      notSupported
      whatsNew?
      machine: Machine
    }
    class Machine~S~ {
      evaluate(state, instr) S
      buildSteps(instr, S, commit, next) Step[]
      Diagram: component
      wireIds: string[]
      used: kind → set of wire ids
      hasNew?
    }
    class Isa {
      instructions
      unsupported
      pseudos
    }
    class Step {
      key, title, tagline
      wires: string[]
      comps: string[]
      body: ReactNode
    }
    Profile --> Isa
    Profile --> Machine
    Machine --> Step
```

| | Base | Extended |
|---|---|---|
| ISA (`riscv.ts`) | `BASE_ISA` — 13 instructions | `EXT_ISA` — 30 instructions |
| `evaluate` | `cpu.ts` `evaluate` | `cpuExt.ts` `evaluateExt` |
| `buildSteps` | `steps.tsx` | `stepsExt.tsx` |
| `Diagram` | `Datapath.tsx` | `ExtDatapath.tsx` |
| geometry | `datapath.ts` | `datapathExt.ts` |

### 5.2 What happens on one step

`evaluate()` computes **every** signal of the datapath for one instruction at once (it is
combinational logic). `commit()` applies the clock edge. The ten teaching steps are only a way of
revealing those already-computed values in order.

```mermaid
sequenceDiagram
    participant U as Student
    participant R as RunStage
    participant M as Machine
    participant D as Diagram
    U->>R: press →
    R->>M: evaluate(cpu, instr)  (memoised per instruction)
    M-->>R: Signals (all wires, all control)
    R->>M: buildSteps(instr, signals, commit(cpu, signals))
    M-->>R: 10 Steps (wires, components, explanation)
    R->>R: wire states for step k
    R->>D: signals + wire states + active components
    D-->>U: glowing wires, value badges, mux selections
    Note over R: after step 10, cpu ← commit().state<br/>and the next instruction begins
```

### 5.3 Wire states

Each wire is in one of four states, worked out in `RunStage`:

| State | Rule | Drawn as |
|---|---|---|
| `active` | listed in the current step **and** used by this instruction kind | bright, animated flow, value badge |
| `done` | listed in an earlier step and used | dimmer colour, badge stays |
| `ignored` | listed in a step but **not** used by this kind (e.g. RD2 for `addi`) | dotted |
| `idle` | not reached yet | grey |

"Used by this kind" comes from the `USED` table in the geometry file (for example, an `lw` uses
`i_ext`, `immext_b`, `alu_a`, `readdata`, …). This is how the drawing can show, honestly, that the
hardware still produces a value on a wire even when nothing uses it.

### 5.4 Diagram geometry

Wires are polylines in SVG units (`viewBox` ≈ 1168 × 684 base, 704 extended). Each wire has an id,
points, a human name, a description and a `value(signals)` function used by the hover tooltip.
Junction dots, value-badge positions and control-signal labels are listed alongside. Component shapes
(muxes, ALU, memories, register file) are drawn directly in `Datapath.tsx` / `ExtDatapath.tsx`.

The extended diagram adds four wires and marks changed parts with `isNew` (shown by
"Show what's new"):

```
  alu_pc    ALUResult ──► PC mux input 10          (jalr)
  pct_r     PCTarget  ──► Result mux input 011     (auipc)
  immext_r  ImmExt    ──► Result mux input 100     (lui)
  flags     ALU N Z C V ──► control unit            (all branches)
```

### 5.5 The Write and Encode stages

The processor pages use the small assembler in **`riscv.ts`**: one instruction per line, labels,
a few pseudo-instructions, and an `Isa` that decides what is allowed. For real instructions the
hardware cannot run, `isa.unsupported[name]` holds the hardware explanation shown to the student.

The Encode page uses `fieldsOf()` (the coloured bit fields) and `immInfo()` (immediate width, two's
complement bits, and the *chunks* that map immediate bits to instruction bits — e.g. for B-type
`imm[12] → Instr[31]`, `imm[11] → Instr[7]`, `imm[10:5] → Instr[30:25]`, `imm[4:1] → Instr[11:8]`).
U-type uses `offset = 12` so its bits are labelled 31…12.

---

## 6. The base and extended processor models

### 6.1 Base processor (`cpu.ts`)

The single-cycle datapath from Harris & Harris chapter 7, including the `jal` extension from the lecture slides. Control is a main decoder plus an ALU decoder;
`'x'` means don't care.

**Main decoder**

| Instr | op | RegWrite | ImmSrc | ALUSrc | MemWrite | ResultSrc | Branch | ALUOp | Jump |
|---|---|---|---|---|---|---|---|---|---|
| lw | 3 | 1 | 00 | 1 | 0 | 01 | 0 | 00 | 0 |
| sw | 35 | 0 | 01 | 1 | 1 | xx | 0 | 00 | 0 |
| R-type | 51 | 1 | xx | 0 | 0 | 00 | 0 | 10 | 0 |
| beq | 99 | 0 | 10 | 0 | 0 | xx | 1 | 01 | 0 |
| I-type ALU | 19 | 1 | 00 | 1 | 0 | 00 | 0 | 10 | 0 |
| jal | 111 | 1 | 11 | x | 0 | 10 | 0 | xx | 1 |

**ALU decoder** (ALUControl: `000` add, `001` sub, `010` and, `011` or, `101` slt)

| ALUOp | funct3 | {op₅, funct7₅} | Instr | ALUControl |
|---|---|---|---|---|
| 00 | x | x | lw, sw | 000 |
| 01 | x | x | beq | 001 |
| 10 | 000 | 00, 01, 10 | add, addi | 000 |
| 10 | 000 | 11 | sub | 001 |
| 10 | 010 | x | slt, slti | 101 |
| 10 | 110 | x | or, ori | 011 |
| 10 | 111 | x | and, andi | 010 |

`PCSrc = (Branch AND Zero) OR Jump`. The `op₅` check matters: `addi` with a negative immediate has
`Instr[30] = 1`, and only `op₅ = 0` stops it from being decoded as `sub`.

**Extend unit:** `00` I `{20{I[31]}, I[31:20]}` · `01` S · `10` B (bit 0 = 0) · `11` J (bit 0 = 0).

### 6.2 Extended processor (`cpuExt.ts`)

```mermaid
flowchart LR
    subgraph CU["Control unit"]
        MD["Main decoder<br/>op → signals,<br/>Branch, Jump, Jalr"]
        AD["ALU decoder<br/>→ 4-bit ALUControl"]
        BL["Branch logic<br/>funct3 + NZCV → Taken"]
        PCL["PCSrc logic"]
    end
    ALU["ALU<br/>10 ops"] -- "N Z C V" --> BL
    MD --> PCL
    BL -- Taken --> PCL
    PCL -- "PCSrc (2 bits)" --> PCM{{"PC mux<br/>00 PC+4 · 01 PCTarget · 10 ALUResult"}}
```

**Main decoder** (ImmSrc `000` I · `001` S · `010` B · `011` J · `100` U;
ResultSrc `000` ALUResult · `001` ReadData · `010` PC+4 · `011` PCTarget · `100` ImmExt)

| Instr | op | RegWrite | ImmSrc | ALUSrc | MemWrite | ResultSrc | Branch | ALUOp | Jump | Jalr |
|---|---|---|---|---|---|---|---|---|---|---|
| lw | 3 | 1 | 000 | 1 | 0 | 001 | 0 | 00 | 0 | 0 |
| sw | 35 | 0 | 001 | 1 | 1 | xxx | 0 | 00 | 0 | 0 |
| R-type | 51 | 1 | xxx | 0 | 0 | 000 | 0 | 10 | 0 | 0 |
| B-type | 99 | 0 | 010 | 0 | 0 | xxx | 1 | 01 | 0 | 0 |
| I-type ALU | 19 | 1 | 000 | 1 | 0 | 000 | 0 | 10 | 0 | 0 |
| jal | 111 | 1 | 011 | x | 0 | 010 | 0 | xx | 1 | 0 |
| jalr | 103 | 1 | 000 | 1 | 0 | 010 | 0 | 00 | 0 | 1 |
| lui | 55 | 1 | 100 | x | 0 | 100 | 0 | xx | 0 | 0 |
| auipc | 23 | 1 | 100 | x | 0 | 011 | 0 | xx | 0 | 0 |

**ALU decoder** (ALUControl: `0000` add · `0001` sub · `0010` and · `0011` or · `0100` xor ·
`0101` slt · `0110` sltu · `0111` sll · `1000` srl · `1001` sra)

| ALUOp | funct3 | {op₅, funct7₅} | Instr | ALUControl |
|---|---|---|---|---|
| 00 | x | x | lw, sw, jalr | 0000 |
| 01 | x | x | all branches | 0001 |
| 10 | 000 | 00, 01, 10 / 11 | add, addi / sub | 0000 / 0001 |
| 10 | 001 | x | sll, slli | 0111 |
| 10 | 010 | x | slt, slti | 0101 |
| 10 | 011 | x | sltu, sltiu | 0110 |
| 10 | 100 | x | xor, xori | 0100 |
| 10 | 101 | x0 / x1 | srl, srli / sra, srai | 1000 / 1001 |
| 10 | 110 | x | or, ori | 0011 |
| 10 | 111 | x | and, andi | 0010 |

**Flags.** Subtraction is computed as `a + ~b + 1`, exactly like hardware, so `C = 1` means "no
borrow". `V` is set when the operands' signs make overflow possible and the result's sign is wrong.
Logical operations leave `C = V = 0`.

**PCSrc** = `10` if Jalr, else `01` if `(Branch AND Taken) OR Jump`, else `00`.
The jalr target is `ALUResult & ~1` (bit 0 cleared, as the spec requires).

**Shifts:** the Extend unit outputs all 12 bits of `Instr[31:20]` (funct7 included); the ALU uses only
`SrcB[4:0]` as the shift amount.

### 6.3 The clock edge (`commit`)

`commit(state, signals)` is shared by both models. It returns a new state (PC ← PCNext; `rd` ←
Result if `RegWrite` and `rd ≠ 0`; `mem[addr]` ← WriteData if `MemWrite`) plus a record of what
changed, which the last step's explanation uses. Data memory in these models is word-addressed
(`Record<address, word>`), with the low two address bits ignored.

---

## 7. The full assembler

`lib/asm/assembler.ts` — `assembleProgram(source, layout) → Program`.

### 7.1 Pipeline

```mermaid
flowchart TD
    S[source text] --> L["split into lines<br/>strip # comments (not inside strings)"]
    L --> P1["<b>Pass 1</b> — per line:<br/>• labels (several allowed)<br/>• section switch (.text / .data)<br/>• .equ constants<br/>• data directive → align, size<br/>• instruction → number of real instructions<br/>• give every statement an address"]
    P1 --> LT[(labels + constants)]
    P1 --> P2["<b>Pass 2</b> — per statement:<br/>• evaluate operands (labels now known)<br/>• expand pseudo-instructions<br/>• range-check and encode each real instruction<br/>• lay out data bytes (little endian)"]
    LT --> P2
    P2 --> OUT["Program:<br/>text words · data bytes · labels ·<br/>per-line info (address, code, errors, notes) · entry point"]
```

Errors never stop assembly: each line records its own error and hint, so the editor can mark every
bad line at once.

### 7.2 Sizes must be known in pass 1

Addresses depend on how many real instructions each line becomes, so pass 1 must decide the size of
every pseudo-instruction before labels are known:

| Statement | Real instructions |
|---|---|
| `li rd, c` with −2048 ≤ c ≤ 2047 | 1 (`addi`) |
| `li rd, c` whose low 12 bits are 0 | 1 (`lui`) |
| other `li` | 2 (`lui` + `addi`) |
| `la`, `call`, `tail` | 2 (`auipc` + …) |
| `lw rd, label` (no base register) | 2 (`auipc` + `lw`) |
| `sw rs, label, rt` | 2 (`auipc` + `sw`) |
| everything else | 1 |

That is why `li` must have a constant (labels go through `la`): its size would otherwise be unknown.
Pass 2 checks that the expansion matches the size from pass 1.

### 7.3 Splitting a 32-bit value: `%hi` / `%lo`

`addi` sign-extends its 12-bit immediate, so the upper part must be rounded:

```
  hi = (value + 0x800) >> 12        (20 bits, for lui / auipc)
  lo = value − (hi << 12)           (−2048 … 2047, for addi / lw / jalr)

  example: 0x12345FFF
     hi = 0x12346   (rounded up, because the low part is "negative")
     lo = −1
     lui t0, 0x12346      → t0 = 0x12346000
     addi t0, t0, -1      → t0 = 0x12345FFF  ✓
```

`la`, `call`, `tail` and global loads use the same split on the **PC-relative** offset
`label − address of the auipc`.

### 7.4 Data layout

- `.word` aligns to 4 and `.half` to 2 (like RARS). A label on its own line just before them is moved
  to the aligned address, so `arr:` followed by `.word 1, 2` on the next line points at the data and
  not at padding.
- Values are written little endian: `.word 0x12345678` → bytes `78 56 34 12`.
- Strings: escapes `\n \t \r \0 \\ \" \' \xHH \uHHHH`; non-ASCII characters are stored as UTF-8.

### 7.5 Immediates

Accepted forms: decimal, `0x…`, `0b…`, `'c'`, `.equ` names, labels, `%hi()`, `%lo()`, joined with `+`/`-`.
A 12-bit immediate may also be written as its 32-bit pattern (`0xFFFFF800` means −2048), as RARS and
GNU `as` allow. Branch and jump targets are labels or byte offsets, and must be multiples of 4
(there are no compressed instructions).

---

## 8. The decoder

`lib/asm/decode.ts` turns any 32-bit word into `{ valid, name, fmt, rd, rs1, rs2, imm }`, and
`disasm()` prints it (`addi x5, x0, 12`, `lw x6, -4(x9)`, `beq x4, x4, -12`, `lui x5, 0x12345`).

The simulator **executes from decoded memory words**, not from the assembler's output. So any encoder
bug shows up as a wrong instruction at run time, and the fuzz tests check that decoding every valid
word and reassembling its disassembly gives back the same bits.

---

## 9. The simulator

`lib/asm/sim.ts` — `class Simulator`.

### 9.1 Memory

```
  Memory = Map< page number , Uint8Array(4096) >        (pages created on first write)

  read(addr, size)  — little endian:   value = Σ byte[addr + i] << (8·i)
  write(addr, size, value)             byte[addr + i] = (value >> 8·i) & 0xFF

  unwritten memory reads as 0
```

`reset()` writes every text word and data byte into memory, sets `sp` and `gp` from the layout, and
sets PC to the entry point (`main`, or the first instruction).

### 9.2 One step

```mermaid
flowchart TD
    A[step] --> B{PC a multiple of 4?}
    B -- no --> ERR[error]
    B -- yes --> C["word = mem.read(PC, 4)"]
    C --> D{"outside .text and word == 0?"}
    D -- "PC = end of .text" --> EX1["exit: ran past the last instruction"]
    D -- "PC = 0 and main exists" --> EX2["exit: main returned"]
    D -- other --> ERR
    D -- "no: there is code here" --> E[decode]
    E --> F{valid?}
    F -- no --> ERR
    F -- yes --> G["execute: compute rd value, next PC,<br/>loads/stores (alignment checked), ecall"]
    G --> H["commit: write rd (not x0), PC ← next,<br/>record an undo entry and an Effect"]
```

Code may run from **anywhere** in memory (for example instructions copied into `.data`), because
instructions are just bytes — RARS's `selfmod.s` test relies on this. Only an empty word outside
`.text` stops the program.

**Arithmetic edge cases** follow the RISC-V spec: `div` by zero gives −1 and `rem` gives the dividend;
`−2³¹ / −1` gives `−2³¹`. `div`/`rem`/`mulh*` use `BigInt`, so there is no floating-point rounding.
Misaligned `lw`/`sw`/`lh`/`sh` stop with an error (as in RARS).

### 9.3 Undo (step back)

Before each step the simulator records what it is about to overwrite:

```
  Undo = { pc, reg: [index, old value]?, bytes: [address, old byte][], consoleLen, inputPos, status }
```

`undo()` restores those in reverse order. Up to 200,000 steps are kept. The tests step a whole
recursive program forward, then back to the start, and compare every register, the console and the
stack memory at each point.

### 9.4 Status

```mermaid
stateDiagram-v2
    [*] --> ready
    ready --> paused: step
    paused --> paused: step / breakpoint / ebreak
    paused --> exited: Exit, Exit2, ran past end, main returned
    paused --> error: bad instruction, misaligned access, bad PC, unknown ecall, missing input
    ready --> exited
    ready --> error
    exited --> paused: Back
    error --> paused: Back
    paused --> ready: Reset
```

`run(limit)` steps until exit, error, `ebreak`, a breakpoint, or 500,000 instructions (shown as
"is there an infinite loop?"). Starting on a breakpoint executes it first so Run always makes progress.

### 9.5 System calls

`ecall` reads `a7`. Output goes to `console`; input comes from the Input box text, consumed through
`inputPos` (ReadInt takes the next whitespace-separated token, ReadString the next line).
PrintString and Write decode bytes as UTF-8. See the table in the README.

---

## 10. The assembler page

`pages/Assembler.tsx` has two modes: **Edit** (editor, diagnostics, memory layout, input, reference)
and **Execute** (toolbar, last-step strip, text segment, console, memory, registers, stack).
The program is re-assembled on every keystroke (it is fast); a `Simulator` is created when you press
*Assemble & run*. Breakpoints survive re-assembly when their address still holds an instruction.

### The stack panel

The stack panel shows words from just below the **initial** `sp` down to a few free words under the
**lowest** `sp` the program has reached (`sim.stackLow`), capped at 48 rows around the current `sp`.

```
  Vertical stack (high addresses on top)        Memory layout (addresses increase downward)

  higher ↑   initial sp 0x7FFFEFFC              Address     +0 +1 +2 +3   word
  0x7FFFEFF8  0x0040000C  return → line 6       0x7FFFEFC8  00 00 00 00   0x00000000
  0x7FFFEFF4  0x00000005                        0x7FFFEFCC  00 00 00 00   0x00000000  ← sp
  …                                             …
  0x7FFFEFCC  0x00000000  ← sp                  0x7FFFEFF4  05 00 00 00   0x00000005
  0x7FFFEFC8  free                              0x7FFFEFF8  0C 00 40 00   0x0040000C
  lower ↓  grows this way
```

Rows at or above `sp` are shaded "in use"; values that are addresses of instructions are annotated
with the source line they return to; the word written by the last step is highlighted. The memory
layout view lists each word's bytes in address order, which shows the little-endian order directly.

### The memory panel

256 bytes at a time, as words (`+0 +4 +8 +C`) or bytes (`0 … F` + ASCII). Quick jumps go to `.data`,
`.text`, `sp` and `gp`; clicking a register value jumps to that address. The last write is filled in
orange, the last read tinted blue, and labels are shown under their first word. A note under the
table explains little endian using a real word currently on screen.

---

## 10b. The machine code translator

`pages/Translator.tsx`, `components/translator/Anatomy.tsx`, `lib/asm/translate.ts`.

```mermaid
flowchart LR
    subgraph ENC["Assembly → machine code"]
        S1[source] --> FA["assembleProgram()<br/>(full assembler)"] --> W1[text words]
    end
    subgraph DEC["Machine code → assembly"]
        T[text] --> PW["parseWords()"] --> W2[words]
        W2 --> D["decode()"]
        D --> RC["reconstruct()<br/>labels + pseudo"]
        RC --> L[listing]
        L --> LS["listingToSource()"]
    end
    W1 -- "⇄" --> T
    LS -- "⇄" --> S1
    W1 & W2 --> AN["Anatomy<br/>fieldsFor() · immInfoFor()<br/>invalidReason() · pseudoOf()"]
```

| Function | Does |
|---|---|
| `parseWords(text)` | one word per line: hex (1–8 digits, optional `0x`) or 32 binary digits; ignores spaces, `_`, `#` comments and an `address:` prefix; reports bad lines |
| `fieldsFor(word, d)` | the coloured fields for any word — valid or not (invalid words use their opcode's format, or "op + rest") |
| `immInfoFor(d)` | immediate width, bits and the chunk map (instruction bits ↔ immediate bits) |
| `invalidReason(word)` | why a word is not RV32IM: low bits ≠ `11` (compressed), F/D or A opcodes, CSR/privileged, RV64-only, unknown opcode, or a funct3/funct7 that no instruction uses |
| `formatReal(d, style, addr, label?)` | the real instruction as text, with labels for branch/jump targets |
| `pseudoOf(d, style, addr, label?)` | the single-instruction pseudo form, if any (`addi x0,x0,0` → `nop`, `jalr x0,0(ra)` → `ret`, `beq rs,x0` → `beqz`, …) |
| `reconstruct(words, base, style, pseudo)` | decodes a block, names every target that lands inside it `L1, L2, …` in address order, and returns listing lines |
| `listingToSource(listing)` | turns the listing back into assembler source (used by ⇄ and *Copy program*) |

**Why the round trip is exact.** Every pseudo-instruction `pseudoOf` produces is one the assembler
expands back to the *same* single real instruction, labels are placed only on aligned addresses inside
the block, and targets outside the block are written as byte offsets — which the assembler treats as
relative to the instruction, exactly like the encoding. `translate.test.ts` checks this on 6,000 random
programs.

**Anatomy.** One component explains a word in either direction. It shares the bit grid with the
processor pages; in decode mode all bits are shown and the fields in focus are highlighted, in encode mode
fields fill in as each step is reached. Invalid words get a three-step path ending in
"Why it is not an instruction".

---

## 10c. The carry-lookahead adder

`pages/Adder.tsx`, `components/adder/` (`Overview`, `BlockView`, `DelayChart`, `gates`), `lib/cla.ts`.

```mermaid
flowchart LR
    CFG["AdderConfig<br/>n, k, shortAt, tGate, tFA"] --> PART["partition()"]
    PART --> EV["evaluate(cfg, a, b, cin)"]
    EV --> SIGS["Map of Sig<br/>value · arrival t · from"]
    SIGS --> OV["Overview (Fig. 5.6a)"]
    SIGS --> BV["BlockView (Fig. 5.6b)"]
    SIGS --> PATH["path → describePath()"]
    CFG --> TB["textbook() — Eq. 5.6"]
    CFG --> GC["gateCount()"]
    CFG -- "k = 1 … n" --> CH["DelayChart"]
```

**One netlist, two jobs.** `evaluate` builds the adder from real 2-input gates and full adders.
Every signal (`Sig`) carries its logic value for the numbers being added **and** its worst-case arrival
time (static timing: inputs at 0, each gate `tGate`, each full adder `tFA`). `from` names the input
that arrived last, so the critical path is traced back from the latest output. Signal ids: `a3`,
`b3`, `g3`, `p3`, `s3`, `c4` (ripple carry), `B1.and2` / `B1.or2` (G staircase), `B1.P`,
`B1.pc` (P·Cin), `B1.cout`, `cin`.

| Part | Gates | Delay |
|---|---|---|
| column G<sub>i</sub>, P<sub>i</sub> | 1 AND, 1 OR | 1 gate |
| block G (Eq. 5.3) | for each column above the lowest: AND(G<sub>prev</sub>, P<sub>i</sub>), OR(G<sub>i</sub>, ·) | 2(k−1) gates |
| block P (Eq. 5.4) | balanced tree of 2-input ANDs | ⌈log₂k⌉ gates — never critical |
| C<sub>out</sub> (Eq. 5.5) | AND(P, C<sub>in</sub>), OR(G, ·) | t<sub>AND_OR</sub> = 2 gates, after G, P and C<sub>in</sub> are all ready |
| sums | ripple-carry adder per block; its last carry is unused | k · t<sub>FA</sub> |

**Timing model.** As in the book, a block's carry out is one AND-OR stage that starts when the block's
lookahead signals are ready (t<sub>pg</sub> + t<sub>pg_block</sub>) and its carry in has arrived: `B{j}.pc`
is timed from the latest of G, P and C<sub>in</sub> (ties go to G), not just from P and C<sub>in</sub>.
So the AND gate is never "already finished" when G arrives, and every block on the carry path costs
AND + OR, block 0 included. With this, `evaluate()`'s delay equals `textbook()` for every design at
the book's delays (checked on all 4,160).

**Equation.** `textbook()` uses t<sub>pg</sub> = 1 gate, t<sub>pg_block</sub> = 2(k−1) gates and
t<sub>AND_OR</sub> = 2 gates (Example 5.1). Eq. 5.6 assumes the critical path ends in the last block;
with uneven blocks that is false when the last block is short, so the same terms are evaluated for
every block j and the maximum is taken. Block j's carry waits on the slowest source block i < j:
`tpg + 2(k_i − 1)·tGate + (j − i)·tAndOr`, then `k_j·tFA` (block 0: `k_0·tFA`). Using each block's own
G chain matters when the LSB block is short: its G is ready early, so block 1's chain decides (ties go to
the lowest block). For uniform blocks this is exactly Eq. 5.6. Like the book it counts sum bits only:
with full adders faster than an AND/OR stage the final Cout can finish last, and the page says so when
the circuit is slower than the equation.

**Timeline.** The page keeps one `time`; a signal is drawn settled when `sig.t ≤ time`. Play sweeps
`time` with `requestAnimationFrame`; `Space`, `←`/`→` (one gate delay), `Home`/`End` drive it.

**Drawings.** `gates.tsx` draws AND/OR gates pointing right and turns them (`left` for the staircase,
`down` for the column gates), plus the textbook's notched full-adder symbol and net labels. Inputs to the
lookahead logic are net labels (G3, P3, …), as in Figure 5.6(b), so the staircase stays readable. The
gate-level view is drawn for blocks up to 16 bits.

`BlockView` is laid out to fit one screen for blocks up to 8 bits. Like the book, each staircase gate sits
half a gate lower than the one before (`GY = 16`): its output jogs up into the previous gate's lower
input. The P AND gate, with its own P<sub>i</sub> labels, sits in the empty space below the left end of
the staircase, and C<sub>out</sub> = G + P·C<sub>in</sub> is drawn with straight wires (the AND gate's upper
input lines up with P, the OR gate's lower input with the AND output). `yP` is worked out from the
lowest staircase gate above the P labels. `useFit` then scales the drawing to the width of its box and
the window height minus about 250 px (page header, card header, legend, timeline): at most 1.2×, at
least 0.75×. Bigger blocks scroll sideways instead. At 1366 × 768 an 8-bit block (974 × 474 before scaling)
fits with the timeline visible.

**Chart.** `DelayChart` plots the delay (Eq. 5.6) for k = 1 … N as one series, with ripple-carry as a
dashed reference line, a crosshair tooltip, click / arrow-key + Enter to choose k, and a table view. Its
colour (`--chart-1`) was checked with the dataviz palette validator against the page background.

---

## 10d. The multicycle processor

The book's multicycle processor (section 7.4). It reuses the Write and Encode stages and the base
assembler; the model, the drawing and the Run page are new.

```mermaid
flowchart LR
    P["Multicycle.tsx<br/>Write → Encode → Run"] --> WS[WriteStage]
    P --> ES[EncodeStage]
    P --> R[McRun]
    R --> M["multicycle.ts<br/>cycle(m)"]
    R --> D["McDatapath<br/>(geometry: datapathMc.ts)"]
    R --> F["McFsm<br/>Figure 7.45"]
    R --> X["mcSteps.tsx<br/>explainCycle / explainEdge"]
```

**Profiles.** `IsaProfile` holds what the Write page and the help drawer need (instruction set,
examples, "not supported" list, optional banner and memory wording). `Profile` extends it with a
single-cycle `Machine`. `MC_PROFILE` is an `IsaProfile`: `MC_ISA` has the base instructions and its own
`MC_UNSUPPORTED` reasons (no FSM state, 2-bit ImmSrc, Zero-only branch decision, …).

**Model (`multicycle.ts`).** `McMachine` = PC, registers, one word-addressed memory (program words are
loaded at reset), the six non-architectural registers and the FSM state. `cycle(m)` does one clock cycle:

1. `fsmOutputs(state)` — the outputs listed in Figure 7.45; unlisted enables are `0`, unlisted selects
   `x…` (the model drives don't-cares as 0 and the page labels them *don't care*).
2. The Instruction Decoder (`immSrcOf(op)`) and the ALU Decoder (same table as single-cycle).
3. The datapath, from register outputs only: SrcA/SrcB muxes → ALU; Result mux; Adr = PC or Result;
   ReadData = mem[Adr]; PCWrite = PCUpdate | Branch·Zero. Nothing is combinationally circular because
   every mux input is a register output.
4. `nextState(state, op)`; `null` when Decode sees an opcode the FSM has no arc for (the run stops).
5. The clock edge: `after` and a list of `writes` (target, old, value, `matters`). PC if PCWrite; IR and
   OldPC if IRWrite; A ← RD1, WriteData ← RD2, ALUOut ← ALUResult, Data ← ReadData on every edge;
   rd if RegWrite (not x0); mem[Adr] ← WriteData if MemWrite. `matters` comes from a per-state table
   (Decode's A / WriteData / ALUOut are refined by opcode on the page).

The cycle record also keeps `before` (the register outputs during the cycle), which the hover tooltips
use. `DELAYS`, `TC_MULTI` (Equation 7.4 = 375 ps) and `TC_SINGLE` (750 ps) hold Table 7.7's numbers.

**Run page (`McRun`).** State = current machine, history of machines, a log of `{state, op, ends}` per
cycle (for CPI), and `phase` (0 = during the cycle, 1 = clock edge). → goes phase 0 → 1 → next cycle;
← goes back the same way. *Skip to next cycle* and *Finish this instruction* call the same `advance`.
The run ends in Fetch when the PC is not one of the program's addresses. The instruction a cycle belongs
to is the word at PC in Fetch and the IR afterwards; if a store changed it, it is disassembled with
`asm/decode.ts`.

**Drawing (`McDatapath`, `datapathMc.ts`).** A 1020 × 670 view box laid out like Figure 7.27: control
unit on top (Main FSM with the current state, Instr Decoder, PCWrite logic, ALU Decoder), PC → Adr mux →
memory → IR / Data → register file / Extend → OldPC / A / WriteData → SrcA / SrcB muxes → ALU → ALUOut →
Result mux, and the Result bus back along the bottom to the PC, the Adr mux and WD3. Registers show
their contents inside the box (before the edge, or after it in phase 1). `MC_FLOW[state]` lists the wires
each state uses; in phase 0 they are `active`, in phase 1 `done`. At the edge, written registers whose
value matters get `is-flash`, the others `is-quiet` (dashed).

**FSM diagram (`McFsm`).** Fixed bubble positions; each arc is a polyline. Classes: current state,
next state (phase 1), states already visited by this instruction, and the arc just taken / about to be
taken. Returns to Fetch share two rails, so a rail lights up with any arc that uses it.

**Explanations (`mcSteps.tsx`).** `explainCycle` has one case per state and fills in real values (for
example Decode says whether the target it computes is used: only beq and jal use it). Each ends with
`CtrlTable` (all ten FSM outputs plus ImmSrc, ALUControl and PCWrite) and the next-state reason.
`explainEdge` lists the writes that are used later, the ones that are not, what is held, and — on the
last state — the instruction's cycle count.

## 10e. The datapath builder

`pages/DatapathBuilder.tsx`, `components/builder/` (`BuilderCanvas`, `ControlTables`), `lib/builder.ts`.

**Design.** `{ comps, wires, signals, main, alu }`. A `Comp` has an id, a kind (`pc imem fields rf ext alu
dmem cu mux adder const and or not`), a position, a name and settings (mux input count and width,
constant value and width). `portsOf(comp)` gives its ports (direction, side, position, width, label);
the control unit's outputs are generated from `signals` (minus the internal ALUOp, Branch and Jump)
plus ALUControl and PCSrc. A `Wire` joins an output to an input and may carry `mid` (x of its
vertical segment) or `lane` (y of a horizontal lane) for routing. `bookDesign()` is Figure 7.12 with
jal, laid out by hand so the book's wires do not cross parts, with `BOOK_MAIN` (Table 7.3 + jal) and
`BOOK_ALU` (Table 7.2 as first-match rows, sub before add).

**Editing rules** (all return `{ok, design}` or `{ok: false, why}`, shown as a toast):
`connect` (output ↔ input in either drag direction, same width, not into its own part, replaces the
existing wire on that input unless it is one of the `LOCKED` core wires); `removeWire` (not into a core
part); `removeComp` (not a core part, and not a part that feeds a core input); `addComp` and
`freeSpot` (the nearest free place, so new parts never land on others); `updateComp` (drops wires that
no longer fit, except into core inputs); `addSignal` / `removeSignal` (book signals stay).

**Simulation (`cycle`).** Demand-driven: `output(comp, port)` reads `input()` values recursively with
memoisation; a port met again while being evaluated throws `LoopError` (a combinational loop). The PC,
register file reads and data memory reads come from the state. The control unit looks up the first main
row matching op and funct3, then the first ALU row; only PCSrc reads Zero, so ALU → Zero → control →
ALUControl → ALU is not a loop. Unconnected inputs read 0 and are reported. After every port is
evaluated (so the canvas can show all values), the clock edge writes the PC, `rf[A3]` if WE3 and
A3 ≠ 0, and `mem[A & ~3]` if WE. The Run tab keeps the list of states for ← / →.

**Canvas (`BuilderCanvas`).** One SVG with a pan/zoom transform (wheel zoom uses a non-passive
listener). Pointer events: drag a part (snapped to 10), drag from a port to draw a temporary wire and
connect on release over another port (found with `elementFromPoint` and `data-port`), drag a wire's
middle segment to set `mid` or `lane`, drag the background to pan. Palette items use HTML5 drag and
drop. `route()` draws orthogonal wires: L-shaped into top inputs, H-V-H into left inputs, and along a
lane for backward wires, with the last vertical spread by input slot. The first move of a drag pushes
one undo snapshot.

---

## 10f. The pipelined processor

`pages/Pipelined.tsx`, `components/pipe/` (`PipeRun`, `PipeDatapath`, `PipeDiagram`, `pipeSteps`),
`lib/pipeline.ts`. It reuses the Write and Encode stages with `PIPE_PROFILE` (the base instruction set).

**Model (`pipeline.ts`).** `PipeMachine` = PC, registers, data memory, the four pipeline registers
(`d`, `e`, `m`, `w`, named after the stage they feed, as in the book) and a fetch counter. Each register
carries a `tag` (sequence number, PC, word, in-program) so the page knows which instruction is where;
`null` is a bubble. `pipeCycle(s, prog)` evaluates one cycle in this order:

1. **Writeback**: ResultW; the register file is written now (first half of the cycle).
2. **Decode**: control from `controlOf(InstrD)` (the single-cycle decoders; instruction 0 gives all
   zeros, which is what a cleared register decodes to), register reads *after* the write, ImmExtD.
3. **Execute**: ForwardAE/BE choose RD1E / ResultW / ALUResultM; ALU; PCTargetE; PCSrcE = BranchE·ZeroE + JumpE.
4. **Memory**: ReadDataM; a store is applied at the edge.
5. **Fetch**: InstrF (0 past the end of the program); PCF' = PCSrcE ? PCTargetE : PCPlus4F.
6. **Hazard Unit**: lwStall = ResultSrcE₀ · (Rs1D = RdE + Rs2D = RdE); StallF = StallD = lwStall;
   FlushD = PCSrcE; FlushE = lwStall + PCSrcE. The comparisons use the raw instruction fields, exactly as
   in the book, so an instruction whose immediate bits happen to match RdE can stall needlessly.
7. **Clock edge**: PC (unless StallF), IF/ID (cleared by FlushD, held by StallD), ID/EX (cleared by
   FlushE), EX/MEM, MEM/WB; the flushed tags and the retiring tag are recorded.

The run is over when the PC has left the program and no program instruction is in a pipeline register
(`pipeDone`). `statsOf` counts cycles, retired instructions, stalls, flushed instructions, taken
branches and forwards. `STAGE_TIMES` / `TC_PIPE` hold Equation 7.5 with Table 7.7 (Execute = 350 ps);
`CPI_BOOK` (1.25) and `CPI_SLIDES` (1.23) the two versions of the CPI example.

**Run page (`PipeRun`).** State = the list of machines, the list of cycles, and the position on screen;
the cycle for the last machine is computed as soon as it exists, so Back / Next / clicking the diagram
are lookups. *Run to the end* extends the lists in place and pauses after 2,000 cycles (for loops that
never end).

**Drawing (`PipeDatapath`).** Drawn after the course's figure (Figure 7.61 as it appears in the lecture
slides), in a 1040 × 660 view box: pipeline registers at x = 195 / 498 / 745 / 900 with CLK, EN and CLR
pins; the Control Unit as a tall box beside the register file with its signals (RegWrite … ALUSrc,
ImmSrc) running right along the top; Extend below the register file; the Branch / Zero / Jump gates at
the top with PCSrcE running back to the PC mux; signal names as in the figure (PCF, InstrD, RD1E,
ExtImmD / ExtImmE, PCPlus4F … PCPlus4W, PCTargetE, ResultW, …) followed by their value; and the Hazard
Unit along the bottom with every input and output as a vertical line. Data wires take the colour of the
instruction in their stage (`--i0` … `--i4`, by sequence number mod 5) when used; control wires are blue,
bold when their value is not 0; feedback wires take the colour of the stage they come from.

**Diagram (`PipeDiagram`).** Rows = program instructions in fetch order, columns = the last 24 cycles up
to the one on screen; cells show the stage letter, hatched when stalled, ✕ when flushed, with ←M / ←W
when an operand was forwarded.

**Explanations (`pipeSteps.tsx`).** `explain()` builds one item per stage, the Hazard Unit decisions
with their equations and values (noting when a stall was only caused by matching bit fields), and the
clock-edge effects.

---

## Testing

All automatic tests are plain Node scripts using `node:assert` and Node's built-in TypeScript type
stripping — no test framework is needed. They import `src/lib` directly.

### Test strategy

Every check compares against something **independent**, so a bug would have to be made identically in
two places to slip through:

```mermaid
flowchart LR
    subgraph REF["Independent references"]
        K["known machine code<br/>(RARS, GNU as, textbook slides)"]
        RE["reference encoder<br/>built from bit strings"]
        RI["reference interpreter<br/>BigInt semantics"]
        RT["RARS's own test programs<br/>(riscv-tests)"]
    end
    subgraph SUT["Code under test"]
        AS["3 assemblers"]
        DC[decoder]
        SM[simulator]
        DP["2 single-cycle<br/>datapath models"]
        UI["the pages in a<br/>real browser"]
    end
    K --> AS
    RE --> AS
    RE --> DC
    RI --> SM
    SM --> DP
    DP --> UI
    RT --> AS
    RT --> SM
```

### `logic.test.ts` — base assembler and processor

- Encodings from the Harris & Harris slides (`add s2, s3, s4` = `0x01498933`, `lw t2, -6(s3)` =
  `0xFFA9A383`, the textbook program `0xFFC4A303 0x0064A423 0x0062E233 0xFE420AE3`, …).
- Labels, comments and forward references; pseudo-instructions.
- Error messages for 16 kinds of mistakes (wrong operand count, x32, out-of-range immediates,
  unsupported instructions, undefined labels, misaligned offsets, missing commas, duplicate labels…).
- Immediate chunks reassemble to the encoded word; the Extend unit rebuilds every immediate.
- The textbook program run through the model, checking ALUResult, ReadData, Zero, PCTarget and
  control signals cycle by cycle; `addi` with a negative immediate still adds; writes to `x0` vanish.

### `ext.test.ts` — extended assembler and processor

- Known encodings (`lui x21, 0x8CDEF` = `0x8CDEFAB7`, `ret` = `0x00008067`, shifts, `bne`, `bgeu`, …).
- Errors specific to the extended set, including the exact `lui` + `addi` hint for large `li`.
- ALU flags for equal, less-than and overflow cases; shifts use only `SrcB[4:0]`.
- **Every branch** checked against JavaScript's own signed/unsigned comparison on edge cases
  (`5,5`, `1,2`, `−1,1`, `0x7FFFFFFF,−1`, `−2³¹,1`, …).
- Whole programs: the new-instructions example, function call and return, jalr bit-0 clearing.

### `asm.test.ts` — full assembler and simulator

- Encodings checked against RARS / GNU `as` (`la a0, msg` = `0x0FC10517 0x00050513`,
  `li t0, 0x12345FFF` = `0x123462B7 0xFFF28293`, `mul`, `ret`, …).
- Every pseudo-instruction expands to the right real instructions with the right offsets.
- Data directives: alignment, little-endian bytes, labels as data values, UTF-8 strings.
- Errors (out of range, wrong section, undefined labels, CSRs, …) with useful hints.
- All six example programs produce the exact expected output, under all three layout presets.
- Step back: a whole recursive program is stepped to the end and back, comparing PC, all registers,
  the console and 96 bytes of stack after every step.
- Arithmetic edge cases (division by zero, overflow, `mulh`, arithmetic shifts), misaligned access,
  `main` returning, `ebreak`.
- RARS compatibility: 32-bit-pattern immediates, UTF-8 output, `Write` (64), running code copied into `.data`.

### `translate.test.ts` — the translator

- `parseWords` accepts hex with and without `0x`, short hex, spaced binary, `0b…`, `address: word`
  lines and comments, and rejects too-long hex, wrong-length binary and junk with clear messages.
- `invalidReason` names the cause for a compressed instruction, `flw`, `csrrw`, `ld`, `addiw`, an `add`
  with a bad funct7 and an `slli` with funct7 set.
- `pseudoOf` recognises `nop li mv ret j beqz bgtz not neg`, and nothing for a plain `add`.
- Fields always cover all 32 bits; immediate chunks agree with the word.
- `reconstruct` labels the textbook program's backward branch and handles pseudo-instructions.
- **Round trip:** 1,500 random blocks of 1–10 valid words (many branches/jumps aimed inside the block),
  each rebuilt four ways (`x`/ABI names × pseudo on/off) → assembled → must give back exactly the same
  words: 6,000 programs.

### `cla.test.ts` — the carry-lookahead adder

- `partition` covers every bit exactly once with at most one short block (300 random designs), and puts
  the short block where asked (31 / 4 → seven 4-bit blocks + one 3-bit block).
- 3,000 random additions (N 1–64, any k, both positions, random Cin) equal A + B + Cin, and every
  block's lookahead carry equals the carry out of its own ripple adder. Edge cases: all ones + 0 + 1,
  all ones + all ones.
- Example 5.1: ripple 9,600 ps, Eq. 5.6 3,300 ps (t<sub>pg</sub> 100, t<sub>pg_block</sub> 600, t<sub>AND_OR</sub> 200),
  and the circuit also 3,300 ps; k = N is ripple-carry; k = 1 gives 6,600 ps both ways.
- 32 / 5: 3,400 ps, decided by block 5; the critical path ends at S29.
- 32 / 24 with the short block at the LSB end: 8,900 ps estimate. 31 / 4 LSB: blocks 0 and 1 tie (a block
  one bit short saves exactly one AND/OR stage), 3,100 ps.
- For all 4,160 designs (N ≤ 64, every k, both positions): the circuit's delay equals the equation, and no block on the carry path is
  counted with its OR gate only; uniform
  designs match Eq. 5.6 exactly; the critical path starts at an input, rises strictly, ends at the latest
  output, and its described stages add up to the delay; timing does not depend on the data.
- 2,000 random designs with other gate and full-adder delays: uniform ones still match Eq. 5.6, and the
  circuit is slower than the equation only when the final Cout is the last output.
- Gate count for 32 / 4 (152 lookahead gates, 312 total) and operand parsing.

### `pipeline.test.ts` — the pipelined processor

- **The book's scenarios, cycle by cycle:** Figure 7.48 (6 instructions in 10 cycles, no hazards);
  Figure 7.54 (ForwardAE = 10 in cycle 4, ForwardBE = 01 in cycle 5, s8 written and read in cycle 5);
  Figures 7.56–7.57 (lwStall in cycle 3 with StallF, StallD and FlushE; a bubble in Execute in cycle 4;
  forwarding from Writeback in cycle 5; 9 cycles); Figure 7.59 (beq taken in cycle 3, the next two
  instructions flushed, the target fetched in cycle 4). jal writes PC + 4 and flushes two.
- lwStall compares the raw fields; instruction 0 (a cleared register) decodes to all-zero controls.
- Equation 7.5 terms 290 / 300 / 350 / 290 / 260 ps, T<sub>c</sub> = 350 ps, CPI 1.25 (book) and 1.23 (slides), 44 s.
- **Differential:** 800 random programs over only 8 registers (so dependencies are everywhere) with
  loads, stores, forward branches and jumps give the same registers, data memory and instruction count
  as the single-cycle model, and the cycle count is exactly instructions + 4 + load stalls + 2 per
  taken branch or jump that lands inside the program.
- The base example programs give the same registers.

### `multicycle.test.ts` — the multicycle processor

- Every state's ten outputs match Figure 7.45 (unlisted enables 0, unlisted selects don't care); states
  are numbered S0 … S10; jalr has no arc out of Decode; the state paths of all six instruction types.
- Section 7.4.4: CPI 4.14 (Example 7.7), 375 ps (Equation 7.4), 750 ps, 155 s (Example 7.8).
- The book's lw walk-through cycle by cycle: PC, IR and OldPC after Fetch; A and ImmSrc after Decode;
  ALUOut after MemAdr; Adr and Data in MemRead; rd in MemWB.
- beq taken and not taken (target from Decode, PCWrite = Branch · Zero), jal (4 cycles, PC = target,
  ra = PC + 4), and an unknown opcode stopping in Decode.
- Starting data placed on top of the program is reported.
- **Differential:** 600 random programs (all 13 instructions, forward branches and jumps, loads and stores
  in a data area) run on the multicycle model and on the single-cycle model; registers, data memory, PC
  and instruction count must match, and every instruction must take exactly the cycles of its path.
- The four base example programs give the same registers as single-cycle.

### `builder.test.ts` — the datapath builder

- **Starting design = the textbook processor:** no design issues; 500 random programs (all base
  instructions, forward branches and jumps, loads and stores) give the same PC, registers, data memory
  and instruction count as the single-cycle model (`cpu.ts`); the base examples give the same registers.
- Editing rules: the register file cannot be removed; the Result mux cannot be removed while it feeds
  WD3; the PC input cannot be left empty; locked wires cannot be moved; width mismatch, unknown port and
  input-to-input are rejected; a new wire replaces the old one on a core input; added parts are removed
  with their wires; shrinking a mux drops the wire to its old input; signal names are checked; book
  signals cannot be removed.
- **Extension:** adding `BranchNE`, a bne row and NOT / AND / OR gates makes a bne loop run three times;
  the unedited design treats bne as beq.
- A loop through two adders is reported as a combinational loop.
- Parsing machine code (hex with or without 0x, binary, comments, bad lines) and starting values.
- **Fuzz:** 60 runs of 120 random edits each (connect any two ports, remove wires and parts, add parts,
  change settings with out-of-range values, add and remove signals, edit both tables, move wires). After
  every edit: all necessary parts exist, each of their inputs has exactly one fitting wire, the fixed
  wires exist, no input has two wires, and the design reloads from JSON as the same processor
  (`sanitizeDesign`, `logicKey`). Every fourth edit the design runs a random program: the simulator may
  only return or throw `LoopError`, and every port value must fit its width.
  Seeded and scalable like the main fuzz: `BUILDER_SEED=4 BUILDER_SCALE=5 node --experimental-strip-types tests/builder.test.ts`.
- **Damaged saved data:** junk, a missing or wrong-kind necessary part, a second PC, an unconnected PC
  input, a missing fixed wire or book signal are rejected (the page starts from the book design); bad
  wires, table cells and part settings are dropped or clamped.
- Odd programs: empty, endless loop, words that are not instructions, a store at the top of memory
  (addresses stay unsigned), a jump to before the program, jalr.

### `fuzz.test.ts` — randomized differential tests

Seeded (`FUZZ_SEED`, default `20261113`) and scalable (`FUZZ_SCALE`, default 1), so failures are
reproducible: `FUZZ_SEED=4 FUZZ_SCALE=5 node --experimental-strip-types tests/fuzz.test.ts`.

**1. Encoding.** 25,000 random instructions (all RV32IM, random registers, edge-case immediates,
random register naming and number formats). Each is assembled by the **full assembler** and, if it
belongs to their sets, by the **base and extended assemblers**; all must equal the **reference
encoder**, which builds words by concatenating bit strings straight from the format tables. The
decoder must recover every field, and the disassembly must reassemble to the same word.

**2. Decoding.** Random words with a real opcode; every valid one is disassembled and reassembled and
must come back bit-identical (except jump offsets that are not multiples of 4, which the assembler
rejects on purpose because there is no C extension).

**3. Simulator vs reference interpreter.** 3,000 random programs of 1–12 instructions, random register
values (edges and random), random bytes in a scratch area reached through `x31`. A separate
interpreter written with `BigInt` executes each instruction; after **every** step all 32 registers,
the PC and stored bytes must match.

**4. Datapaths vs simulator.** 2,500 random programs per processor, using only that processor's
instructions, with backward and forward branches (loops are allowed, capped at 60 cycles),
loads and stores through `x9`, and `jalr` through `x8`. Each program is assembled by both the
processor assembler and the full assembler (the machine code must be identical), then run on the
**datapath model** and the **simulator** side by side. After every cycle the PC, all registers and the
data words must match. Inside each cycle it also checks datapath invariants: ImmExt equals the
decoded immediate, `SrcA = register[Instr[19:15]]`, `PCPlus4 = PC + 4`, `PCTarget = PC + ImmExt`.

### `rars/run.ts` — RARS's own test programs

`npm run test:rars:fetch` downloads RARS's test programs (from `github.com/TheThirdOne/rars/test`);
`npm run test:rars` runs them with the rules from RARS's `Test.java`:

- a normal program must terminate normally with **exit code 42** and exactly the `#stdout:` text;
- a program marked `#error on lines: …` must fail to assemble on exactly those lines.

The riscv-tests programs set `gp` to the number of the sub-test before checking it, so a failure
reports which sub-test broke.

### `e2e/` — browser tests

- **`ui-stress.mts`** generates random programs (random starting values, forward branches so they
  end), types each one into a processor page, clicks every encoding step of every instruction,
  presses → through every datapath step to the end, and compares the final register panel and cycle
  count with the model. Any console error or exception fails the test.
- **`rars-ui.mjs`** pastes every RARS test program into the assembler page, clicks *Assemble & run*
  and *Run*, and checks the status line and console against RARS's rules.

### Results

| Test | Result |
|---|---|
| `logic`, `ext`, `asm`, `translate`, `cla`, `multicycle`, `pipeline`, `builder` | all pass (translator: 6,000 round-trip programs; adder: 3,000 additions, 4,160 timed designs; multicycle: 600 random programs, 7,175 instructions, 28,692 cycles, all matching single-cycle; pipelined: 800 random programs, 10,536 instructions, 15,659 cycles, all matching single-cycle with exact cycle counts; datapath builder: 500 random programs, 5,960 instructions, matching single-cycle) |
| `fuzz`, default | 25,000 encodings · ~10,500 decoded words · ~17,300 simulator steps · ~46,700 base cycles · ~66,800 extended cycles — all agree |
| `fuzz`, `FUZZ_SCALE=5`, seeds 1–4 | 500,000 encodings · ~211,000 decoded words · ~350,000 simulator steps · ~2.35 million datapath cycles — all agree |
| RARS programs | **36 / 38** — all 29 riscv-tests integer programs (add … xori, mul/div/rem families, shifts, slt family, lui), `jalr`, `loop`, `memory`, `success`, `selfmod`, `unicode`, `unicode_fail`. Not passing: `csr.s`, `exception.s` (CSRs and traps are not implemented); the runner lists them as skipped. |
| RARS programs through the UI | 36 / 36 of the supported ones |
| UI stress | 30 programs, 531 instructions, 5,310 datapath steps, 2,645 encoding steps — no mismatches, no page errors |

### What testing found

Bugs in the app, all fixed and now covered by regression tests:

| Found by | Problem | Fix |
|---|---|---|
| RARS riscv-tests (6 programs) | `addi x1, x0, 0xFFFFF800` rejected | 12-bit immediates may be written as a 32-bit pattern |
| RARS `selfmod.s` | code copied into `.data` would not run | fetch from any address that holds code |
| RARS `unicode.s` | non-ASCII strings rejected; no `Write` syscall | UTF-8 strings, `\uXXXX`, syscall 64 |
| review | a label that looks like hex (`beef`) was sized as a number | size check uses the real number parser |
| review | a data label on its own line pointed at alignment padding | pending labels move to the aligned address |
| review | `div`/`rem` used floating point, which can round wrongly near 2³¹ | `BigInt` division |

The other failures during development were mistakes in new test generators (for example expecting
the Extend unit to drop `srai`'s funct7 bits, or generating a `jalr` offset that does not fit in 12
bits); each was fixed in the test and is commented there.

---

## 12. Interface design (HCI)

The tools carry a lot of information, so the interface follows a few usability principles to keep
each screen focused without removing anything. Each principle maps to concrete code:

| Principle | What it means here | Where |
|---|---|---|
| **Progressive disclosure** | Reference material (instruction tables, not-supported lists, directives, system calls, shortcuts) lives in a Help drawer, not beside the editor. Rarely changed settings are folded. | `HelpDrawer`, `Fold` in `components/ui.tsx`; `SingleCycleHelp` in `WriteStage.tsx`; `AssemblerHelp`, `TranslatorHelp` in their pages |
| **Recognition over recall** | A quiet "You can use R add sub … I addi …" line under the processor editor; folded sections still show their current values; tooltips on values. | `Supported` in `WriteStage.tsx`; `Fold` `summary` |
| **Hick's law** (fewer visible choices) | One *Load an example…* menu instead of 4–6 buttons; one primary (amber) button per screen. | `ExampleMenu` |
| **Consistency** | One header for every tool: back · modes in the middle · Help on the right. Same Help, examples and fold patterns on every page. | `ToolHeader` |
| **Visual hierarchy / signal over noise** | Page titles say the task ("Decode machine code"), not the tool name again. Zero values use a quieter colour (`--zero`) so changed values pop out. Coming-soon tools are a compact list below the working ones. | `styles.css`, `Home.tsx` |
| **Error prevention and visibility** | Invalid input turns a fold red and opens it; status lines use ✓ / ✕ as well as colour; the Next stage stays disabled until the program is valid. | `Fold invalid`, `.status` |
| **Accessibility** | Secondary text meets WCAG AA (≥ 4.5 : 1); small buttons are ≥ 32 px tall; everything is reachable by keyboard (translator rows use roving focus with ↑ ↓ Enter); the drawer is a modal dialog that traps and restores focus; `aria-current`, `aria-live`, `aria-keyshortcuts` and labelled controls; `prefers-reduced-motion` respected. | `ui.tsx`, `Translator.tsx`, `styles.css` |

`ui.tsx` exports:

| Export | Does |
|---|---|
| `ToolHeader` | the shared header; children go in the middle |
| `useHelp()` | drawer open state plus the global `?` shortcut (ignored while typing) |
| `HelpDrawer`, `HelpSection`, `Keys` | the side panel (portal, `role="dialog"`, Esc / scrim to close, focus trap), titled blocks and a shortcut table |
| `drawerOpen()` | page-level arrow/space shortcuts check this and pause while the drawer is open |
| `ExampleMenu` | a native `<select>` that resets after each pick, so the same example can be reloaded |
| `Fold` | a `<details>` card whose closed summary shows the current values; forced open when `invalid` |

---

## 13. Styling and theming

**Class names and ad blockers.** Ad blockers hide elements whose class looks like an advert, for example
anything starting with `ad-`, `ads` or `banner`, or containing `sponsor`, `promo` or `advert`. Never use such
names: the adder page once used an `ad-` prefix and its whole diagram vanished for visitors with an ad
blocker. The adder's classes use `cla-`, and the one-line information bar is `.infobar`.

The app has one light colour scheme. All colours are CSS custom properties on `:root`. Main tokens:

| Token | Use |
|---|---|
| `--bg`, `--panel`, `--panel-2`, `--line`, `--text`, `--muted`, `--faint` | surfaces and text (`--faint` is AA-contrast: 4.7 : 1) |
| `--zero` | all-zero register / memory values, deliberately quieter |
| `--data` (amber) | data wires, values, primary buttons |
| `--ctrl` (blue) | control signals, "new" hardware |
| `--f-op`, `--f-rd`, `--f-funct3`, `--f-rs1`, `--f-rs2`, `--f-funct7`, `--f-imm` | instruction field colours (same everywhere) |
| `--ok`, `--err`, `--warn` | status |

Animations respect `prefers-reduced-motion`. Layouts collapse to one column under ~1000–1250 px.

---

## 14. Extending the project

### Add an instruction to a processor

1. `src/lib/riscv.ts`: add it to `INSTRUCTIONS` (base) or `EXT_INSTRUCTIONS` and remove it from that
   profile's unsupported list.
2. `src/lib/cpu.ts` / `cpuExt.ts`: decoder rows, and the ALU / extend functions if needed.
3. `src/lib/datapath*.ts` and the matching diagram: any new wire or mux, and the wires it uses in
   `USED` / `EXT_USED`.
4. `steps.tsx` / `stepsExt.tsx`: explanations for the new case.
5. A test in `logic.test.ts` / `ext.test.ts`; the fuzz test will pick it up automatically if it is in
   the profile's instruction set.

### Add a new tool page

1. Create `src/pages/MyTool.tsx` (copy the header from an existing page).
2. Add a route in `App.tsx` (`Route` type, `ROUTES`, `TITLES`, and the render switch).
3. Give its card in `Home.tsx` a `route`.

### Add an example program

`src/lib/examples.ts` (processor pages) or `src/lib/asm/examples.ts` (assembler).

---

## 15. Known limitations

- **CSRs and exceptions are not implemented** (`csrr`, `csrw`, `csrrw`, `mtvec`, `mepc`, `mcause`,
  `mret`, trap entry). They are part of the course — Harris & Harris section 6.6.2 — and are the reason
  2 of RARS's 38 tests do not pass. Adding them means a CSR file in the simulator, the CSR instructions
  in the assembler and decoder, trap entry for misaligned/illegal/faulting accesses, and a memory map
  that can fault (e.g. reading address 0).
- No floating point (F/D) and no compressed instructions (C).
- Memory is unprotected: every address is readable and writable (only misalignment and empty-code
  fetches stop a program).
- The processor pages' data memory is word-only.
