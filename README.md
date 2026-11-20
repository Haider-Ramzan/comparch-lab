# CompArch Lab

Interactive computer-architecture tools built on **RISC-V**, following
Harris & Harris, *Digital Design and Computer Architecture — RISC-V Edition* (2021).

Write assembly, watch it become machine code, and trace every signal through the hardware —
one step at a time, with every value explained.

**Use it online: [comparch-lab.vercel.app](https://comparch-lab.vercel.app)** (nothing to install).

| | Tool | Status |
|---|---|---|
| 01 | **Single-Cycle Processor — Base** · the textbook datapath | ✅ Available |
| 02 | **Single-Cycle Processor — Extended** · adds lui, auipc, jalr, shifts and all branches | ✅ Available |
| 03 | **Multicycle Processor** · the book's FSM-controlled processor, cycle by cycle | ✅ Available |
| 04 | **Pipelined Processor** · five instructions in flight, with forwarding, stalls and flushes | ✅ Available |
| 05 | **RISC-V Assembler & Simulator** · full RV32IM with memory, stack and system calls | ✅ Available |
| 06 | **Machine Code Translator** · assembly ↔ machine code, every bit explained | ✅ Available |
| 07 | **Carry-Lookahead Adder** · any width and block size, gate-level, timed | ✅ Available |
| 08 | **Datapath Builder** · drag and drop your own single-cycle processor and run machine code on it | ✅ Available |

<p align="center">
  <img src="docs/screenshots/home.png" alt="CompArch Lab home page with all the tools" width="900">
</p>

| Single-cycle processor | Multicycle processor |
|---|---|
| ![Single-cycle datapath during a load word, with the data memory step explained](docs/screenshots/single-cycle.png) | ![Multicycle datapath at the end of the Decode state, with the clock edge explained](docs/screenshots/multicycle.png) |
| **Pipelined processor** | **Pipelined processor: pipeline diagram** |
| ![Pipelined datapath in cycle 4, forwarding s8 from the Memory stage](docs/screenshots/pipelined.png) | ![Pipeline diagram of a loop with load stalls, forwarding and flushes](docs/screenshots/pipelined-diagram.png) |
| **Datapath Builder** | **Datapath Builder: running machine code** |
| ![Drag-and-drop datapath builder showing the textbook processor](docs/screenshots/datapath-builder.png) | ![Datapath builder running a program, with values on every wire](docs/screenshots/datapath-builder-run.png) |
| **Carry-lookahead adder** | **RISC-V assembler & simulator** |
| ![Carry-lookahead adder with block timing](docs/screenshots/adder.png) | ![Full RISC-V assembler with registers, memory and the stack](docs/screenshots/assembler.png) |

---

## Contents

1. [Quick start](#quick-start)
2. [Single-Cycle Processor — Base](#1-single-cycle-processor--base)
3. [Single-Cycle Processor — Extended](#2-single-cycle-processor--extended)
4. [RISC-V Assembler & Simulator](#3-risc-v-assembler--simulator)
5. [Machine Code Translator](#4-machine-code-translator)
6. [Carry-Lookahead Adder](#5-carry-lookahead-adder)
7. [Multicycle Processor](#6-multicycle-processor)
8. [Pipelined Processor](#7-pipelined-processor)
9. [Datapath Builder](#8-datapath-builder)
10. [Concepts the tools teach (with diagrams)](#concepts-the-tools-teach)
11. [Testing](#testing)
12. [What is not supported](#what-is-not-supported)
13. [Licence, credits and disclaimer](#licence-credits-and-disclaimer)

For how the code works inside, see **[developer.md](developer.md)**.

---

## Quick start

**Get the code:**

```bash
git clone https://github.com/Haider-Ramzan/comparch-lab.git
cd comparch-lab
```

**Windows:** double-click **`start.bat`**. It checks for Node.js, installs dependencies the first time,
starts the app and opens your browser.

**Any system:**

```bash
npm install      # first time only
npm run dev      # then open http://localhost:5173
```

| Command | What it does |
|---|---|
| `npm run dev` | start the app at http://localhost:5173 |
| `npm run build` | type-check and build a static site into `dist/` (host it anywhere; it uses hash routes) |
| `npm run preview` | serve the built site locally |
| `npm test` | run every automatic test suite (see [Testing](#testing)) |

Requires **Node.js 20 or newer** (developed on Node 24). Everything runs in the browser; there is no
server-side code and nothing is sent anywhere. Your programs are saved in the browser's local storage.

### Finding your way around

Every tool page is laid out the same way, so once you know one you know them all:

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ ← All tools        ①  Write ── ② Encode ── ③ Run               (?) Help  ☀ │   ← same header everywhere
├──────────────────────────────────────────────────────────────────────────────┤
│ Write RISC-V assembly                                                        │
│ ┌ PROGRAM ───────────────────────────────────── [ Load an example… ▾ ] ┐     │
│ │ editor, checked line by line                                          │     │
│ │ You can use  R add sub …  I addi …           Syntax & not supported  │     │
│ │ ✓ 4 instructions — all valid               [ Convert to machine code → ]│   ← one main action
│ └───────────────────────────────────────────────────────────────────────┘     │
│ ▸ STARTING VALUES   x5 = 6 · x9 = 0x2004                            Edit     │   ← folded, but shows its values
└──────────────────────────────────────────────────────────────────────────────┘
```

- **The middle of the header** holds the page's modes: the steps of a processor, Edit / Execute in
  the assembler, or the direction in the translator.
- **Help (or the `?` key)** opens a side panel with everything you might need to look up: the
  instruction reference, what is not supported, system calls, directives and the keyboard shortcuts.
  `Esc` closes it. It is kept out of the way so the page itself stays focused on your program.
- **Examples** are in one *Load an example…* menu above each editor.
- **Settings you rarely change** — starting register/memory values, the assembler's memory layout —
  are folded into a single line that still shows their current values. Click it to edit. It opens by
  itself if something in it is invalid.
- **Keyboard:** `Ctrl + Enter` in an editor moves on to the next stage; `←` `→` step on the Encode,
  Run and Execute pages (`Space` too on Run); `↑` `↓` move through the translator's results.
- Values that are still **zero** are drawn quieter than the rest, so the registers and memory words
  your program actually changed stand out.

---

## 1. Single-Cycle Processor — Base

The single-cycle RISC-V processor from chapter 7 of the textbook, exactly as drawn there.

It runs: `add sub and or slt` · `addi andi ori slti` · `lw` · `sw` · `beq` · `jal`.

The page has three stages:

```mermaid
flowchart LR
    W["<b>1 · Write</b><br/>type assembly,<br/>checked line by line"] --> E["<b>2 · Encode</b><br/>assembly → 32 bits,<br/>field by field"] --> R["<b>3 · Run</b><br/>10 steps per instruction<br/>through the datapath"]
```

**Write.** Every line is checked as you type. Errors explain what is wrong and how to fix it
(*"Immediate 5000 does not fit in 12 bits"*, *"There is no subi — use addi x1, x2, -5"*).
Real RISC-V instructions that this circuit cannot run are rejected with the hardware reason —
for example *jalr needs PC = rs1 + imm, but ALUResult has no wire back to the PC mux*.
You can set starting register and memory values. Programs start at address `0x1000`.

**Encode.** For each instruction: recognise the format → fill in op/funct3/funct7 →
turn registers into 5-bit numbers → encode the immediate (with two's complement working,
the PC-relative offset calculation, the dropped bit 0 of branch/jump offsets, and where each
immediate piece goes) → read off the hex.

**Run.** Every instruction is shown in ten steps, on a live drawing of the datapath:

| # | Step | What you see |
|---|---|---|
| 1 | Fetch | PC → Instruction Memory → Instr |
| 2 | Split | which bits of Instr go to the control unit, register file and Extend unit |
| 3 | Control | main decoder and ALU decoder, with their truth tables |
| 4 | Registers | RD1 and RD2 read from the register file |
| 5 | Extend | the immediate rebuilt from its pieces and sign-extended |
| 6 | ALU | SrcB mux choice, the operation, ALUResult and Zero |
| 7 | Memory | data memory read, or a write prepared |
| 8 | Result | the Result mux choice going back to WD3 |
| 9 | Next PC | PC + 4 vs PCTarget, and `PCSrc = (Branch AND Zero) OR Jump` |
| 10 | Clock edge | PC, register file and memory update together |

Active wires glow and carry value labels; wires the instruction ignores are dotted; hover any wire
for its name, meaning and value. Step with **← →** or **Space**, auto-play, or jump to any step.

---

## 2. Single-Cycle Processor — Extended

The same processor with the hardware the base version is missing. It runs **30 instructions** —
all of RV32I except byte/half-word memory access and system instructions:

`add sub sll slt sltu xor srl sra or and` · `addi slti sltiu xori ori andi slli srli srai` ·
`lw sw` · `beq bne blt bge bltu bgeu` · `jal jalr` · `lui auipc`

Five pieces of hardware change. Press **Show what's new** on the Run page to highlight them.

| Change | Why it is needed |
|---|---|
| **ALU:** 10 operations, 4-bit ALUControl, outputs the **N Z C V** flags | xor, shifts, sltu; flags let every comparison be decided |
| **Branch logic** in the control unit | `funct3` picks a condition on the flags (table below) |
| **PC mux: 3 inputs** — adds ALUResult | `jalr` jumps to `rs1 + imm` (function returns) |
| **Result mux: 5 inputs** — adds PCTarget and ImmExt | `auipc` writes `PC + (imm << 12)`; `lui` writes the immediate |
| **Extend unit: U-type mode** (ImmSrc is 3 bits) | `lui` and `auipc` |

How the branch logic turns flags into a decision (the ALU computes `rs1 − rs2`):

| Branch | Taken when | Meaning |
|---|---|---|
| `beq` | `Z` | the difference is zero |
| `bne` | `NOT Z` | the difference is not zero |
| `blt` | `N XOR V` | the true signed result is negative (V corrects N on overflow) |
| `bge` | `NOT (N XOR V)` | the true signed result is not negative |
| `bltu` | `NOT C` | a borrow was needed |
| `bgeu` | `C` | no borrow was needed |

---

## 3. RISC-V Assembler & Simulator

A complete assembler and simulator for learning, compatible with the
[RARS](https://github.com/TheThirdOne/rars) simulator's conventions.

### What it accepts

- **Instructions:** all of RV32I and the M extension (`mul mulh mulhsu mulhu div divu rem remu`), plus `ecall`, `ebreak`, `fence`.
- **Pseudo-instructions:** `nop li la mv not neg seqz snez sltz sgtz beqz bnez blez bgez bltz bgtz bgt ble bgtu bleu j jal jr jalr ret call tail`, and global loads/stores (`lw rd, label`, `sw rs, label, rt`).
  `li` with any 32-bit constant becomes `lui + addi`; `la`, `call` and `tail` become `auipc + …`.
- **Directives:** `.text .data .word .half .byte .ascii .asciz/.string .space/.zero .align .balign .equ/.eqv/.set`
  (`.globl` and similar are accepted and ignored).
- **Values:** decimal, hex, binary, character literals (`'A'`, `'\n'`), `.equ` constants, labels,
  `label+4`, and `%hi(x)` / `%lo(x)`. Strings may contain UTF-8 and `\uXXXX` escapes.

Every line is checked as you type, with the address and machine code shown beside it.

### Memory layout

You choose where everything lives. Three presets, or type your own addresses:

| Preset | `.text` | `.data` | initial `sp` | initial `gp` |
|---|---|---|---|---|
| **RARS / MARS** (default) | `0x00400000` | `0x10010000` | `0x7FFFEFFC` | `0x10008000` |
| **Venus** | `0x00000000` | `0x10000000` | `0x7FFFFFF0` | `0x10000000` |
| **Compact** | `0x00000000` | `0x00002000` | `0x00004000` | `0x00002000` |

With the RARS preset, memory looks like this:

```
 0xFFFFFFFF ┌──────────────────────────┐
            │                          │
 0x7FFFEFFC ├──────────────────────────┤ ◄── sp starts here
            │  stack                   │
            │    ↓  grows downward     │
            │                          │
            │  (free)                  │
            │                          │
            │    ↑  (heap would grow)  │
 0x10010000 ├──────────────────────────┤ ◄── .data: your .word, .asciz, …
            │  global data             │
 0x10008000 │  ← gp points here        │
            │                          │
 0x00400000 ├──────────────────────────┤ ◄── .text: your instructions
            │  code                    │
 0x00000000 └──────────────────────────┘
```

Execution starts at the label `main` if there is one, otherwise at the first instruction.

### Running a program

- **Run** until the program exits, hits a breakpoint or `ebreak`, or errors.
- **Step** one instruction, and **Back** to undo it — unlimited, all the way to the start.
- **Breakpoints:** click the ● next to any instruction.
- After every step a strip says exactly what changed, e.g.
  `x5 (t0): 0x00000000 → 0x0000000C` or
  `wrote 4 bytes at 0x7FFFEFC4: 02 00 00 00 (lowest byte first — little endian)`.

### What you can look at

| Panel | Shows |
|---|---|
| **Text segment** | address · machine code · real instruction · your source line (pseudo-instructions show each part) |
| **Registers** | `pc` and `x0`–`x31` with ABI names, as hex / signed / unsigned; click a value to open memory there |
| **Memory** | words or bytes (+ ASCII); jump to `.data`, `.text`, `sp`, `gp` or any address; labels marked; last write and read highlighted |
| **Stack** | two views — a **vertical stack** and a **memory layout** (see below) |
| **Console** | program output; the **Input** box under it feeds `ReadInt`, `ReadString`, `ReadChar` — type values there before pressing Run |

### System calls

Put the call number in `a7`, arguments in `a0`/`a1`/`a2`, then `ecall`. Numbers follow RARS.

| `a7` | Name | Does |
|---|---|---|
| 1 | PrintInt | print `a0` as a signed integer |
| 4 | PrintString | print the zero-terminated string at `a0` |
| 5 | ReadInt | read an integer from the Input box into `a0` |
| 8 | ReadString | read a line into the buffer at `a0` (size `a1`) |
| 10 | Exit | stop |
| 11 | PrintChar | print the low byte of `a0` |
| 12 | ReadChar | read one character into `a0` |
| 34 | PrintIntHex | print `a0` as `0x` + 8 hex digits |
| 35 | PrintIntBinary | print `a0` as 32 binary digits |
| 36 | PrintIntUnsigned | print `a0` as an unsigned integer |
| 64 | Write | print `a2` bytes from `a1` (fd `a0` = 1) |
| 93 | Exit2 | stop with exit code `a0` |

### Example programs

Hello world · Sum an array · Recursive factorial (watch the stack) · Little endian ·
Read input · Uppercase a string.

---

## 4. Machine Code Translator

Translate in **both directions**, for every RV32IM instruction, and see how each bit is decided.

```mermaid
flowchart LR
    A["Assembly<br/><code>beq x4, x4, L1</code>"] -- "encode<br/>(full assembler)" --> M["Machine code<br/><code>0xFE420AE3</code>"]
    M -- "decode<br/>+ labels, pseudo-instructions" --> A
```

**Assembly → machine code.** Type any number of lines — labels and pseudo-instructions work, because
this uses the full assembler. Each resulting word is listed with its address, hex, coloured bit fields
and the real instruction (a pseudo-instruction like `li t0, 0x12345678` shows both words it becomes).

**Machine code → assembly.** Paste one word per line — hex (`0x00500513` or `00500513`) or 32 binary
digits; text after `#` is ignored and `address: word` lines work. The page:

- decodes every word, with `x5` or `t0`-style register names;
- **rebuilds the program**: branch and jump targets inside the block become labels (`L1:`), and
  common pseudo-instructions are recognised (`nop li mv not neg seqz snez sltz sgtz beqz bnez bltz
  bgez blez bgtz j jal jr jalr ret`), with the real instruction shown beside them;
- **explains invalid words** — a 16-bit compressed instruction, floating point, a CSR instruction,
  a 64-bit-only instruction, or an impossible funct3/funct7 combination.

Set the **address of the first instruction** so branch targets come out as real addresses.
**⇄** sends the result to the other direction, so you can round-trip.

**Click any row** for a step-by-step anatomy of that word:

| Decoding a word | Encoding an instruction |
|---|---|
| 1 · Write it in binary (hex digit → 4 bits) | 1 · Recognise the format |
| 2 · Read the opcode (bits 6:0 → format, from the opcode table) | 2 · Fill in the operation bits (op, funct3, funct7) |
| 3 · Find the exact instruction (funct3 / funct7 table) | 3 · Turn registers into 5-bit numbers |
| 4 · Read the registers | 4 · Encode the immediate (two's complement, pieces) |
| 5 · Rebuild the immediate (pieces back in place, missing bit 0, sign) | 5 · Read off the machine code |
| 6 · Write the assembly (and the pseudo-instruction, if any) | |

For example, decoding `0xFE420AE3` at `0x100C` puts `Instr[31]`, `Instr[7]`, `Instr[30:25]` and
`Instr[11:8]` back into `imm[12]`, `imm[11]`, `imm[10:5]` and `imm[4:1]`, adds the missing 0 bit,
reads `1 1111 1111 0100` as −12, and finds the target `0x100C − 12 = 0x1000`.

---

## 5. Carry-Lookahead Adder

The carry-lookahead adder from textbook section 5.2.1 (Figure 5.6), built gate by gate for **any width
N (1–64) and any block size k** — including sizes that do not divide evenly.

```
  A, B ─┬──────────────┬──────────────┬──────────────┐
        ▼              ▼              ▼              ▼
 Cout ◄─[ block 3 ]◄C11─[ block 2 ]◄C7──[ block 1 ]◄C3──[ block 0 ]◄── Cin
        ▼              ▼              ▼              ▼
       S15:12         S11:8          S7:4           S3:0

  each block:  G_i = A_i·B_i   P_i = A_i + B_i                      (column generate / propagate)
               G_3:0 = G3 + P3(G2 + P2(G1 + P1·G0))                 (Eq. 5.3 — AND/OR staircase)
               P_3:0 = P3·P2·P1·P0                                   (Eq. 5.4)
               Cout  = G_3:0 + P_3:0·Cin                             (Eq. 5.5 — one AND + one OR)
               plus a short ripple-carry adder for the sums
```

**Choose the design.** Set N and k with the sliders. When k does not divide N, the remainder becomes
one shorter block — e.g. N = 31, k = 4 gives seven 4-bit blocks and one 3-bit block — and you choose
whether it sits at the **MSB** or **LSB** end.

**Add two numbers.** Type A and B (decimal, `0x` hex, `0b` binary; negatives in two's complement) and
Cin. The whole-adder view writes A, B and the sum above and below their columns, like adding on paper,
with every block's G, P and carries shown. The result is checked against A + B + Cin.

**Look inside a block.** Click a block (or *Inside a block*) for its gate-level drawing in the
textbook's layout: the full adders on top, the column G/P gates (which Figure 5.6 leaves out "for
brevity"), the G staircase, the P AND gate and the C<sub>out</sub> logic, with every wire's value.

**Watch the carries.** *Play the carries* (or `Space`) sweeps time from 0: each wire turns from dashed
to its final value at the moment it is guaranteed to have settled, so you see the block G signals
appear together, the carry jump block to block, and the last block's sums ripple in. `←` `→` step one
gate delay. *Critical path* highlights the slowest path; *Arrival times* labels every gate.

**How fast is it?** The page compares, for your N, k and gate delays (default 100 ps per 2-input gate
and 300 ps per full adder, as in Example 5.1):

| | 32 bits, k = 4 |
|---|---|
| Ripple-carry, N·t<sub>FA</sub> (Eq. 5.1) | 9,600 ps |
| Carry-lookahead, Eq. 5.6 | **3,300 ps** |

The circuit is timed **the book's way**: each block's carry out is one AND-OR stage
(t<sub>AND_OR</sub> = 2 gates) that starts once the block's G and P are ready (t<sub>pg</sub> +
t<sub>pg_block</sub>) and its carry in has arrived. The AND and the OR are counted separately in every
block, block 0 included, so the drawing, the critical path and Eq. 5.6 always give the same number.
The critical path is listed stage by stage (column G/P → block 0's G → carry through blocks 0–6 → the
last block's 4 full adders).

A chart plots the delay for **every** block size, marks the fastest (k = 3 for 32 bits) and lets you
click a point to use it. It also shows something Eq. 5.6 hides: with **uneven blocks** the slowest
path may end in the *second-to-last* block. For N = 32, k = 5 the 2-bit last block finishes early, but
block 5 still ripples through 5 full adders — so the page applies Eq. 5.6's terms to every block and
takes the largest. Each block uses its own G-chain length: with the short block at the **LSB** end
(e.g. 32 / 24 → 8 + 24 bits) block 0's G is ready early, and if block 1's longer G chain is slower the
carry waits for that instead.

The hardware cost is counted in 2-input gates (a full adder = 5): 312 for 32 bits with k = 4, against
160 for a ripple-carry adder.

---

## 6. Multicycle Processor

The multicycle processor from the textbook (section 7.4, Figures 7.27, 7.28 and 7.45). It runs the
**same 13 instructions** as the base single-cycle processor, but splits each one into short steps:
one clock cycle per step, and each step uses at most one slow unit (memory, register file or ALU).

**Write → Encode → Run**, as on the single-cycle pages. The Write and Encode pages are shared; the
Run page is new.

**What you can write** (exactly the instructions the book's FSM has states for):
`add sub and or slt` · `addi andi ori slti` · `lw sw` · `beq` · `jal`, plus the shortcuts
`nop mv li j beqz`. Anything else is refused with the hardware reason — for example `jalr`: the Main
FSM has no state for its opcode, so after Decode the controller has nowhere to go.

### The hardware (Figure 7.27)

| | Single-cycle | Multicycle |
|---|---|---|
| Memory | instruction memory + data memory | **one** Instr / Data memory; the Adr mux picks PC or Result |
| Adders | ALU + PC + 4 adder + target adder | **only the ALU**: it also does PC + 4 (Fetch), the branch target (Decode) and jal's return address (JAL) |
| Registers between steps | none | **IR, OldPC** (load when IRWrite = 1) · **A, WriteData, ALUOut, Data** (load on every edge) |
| Control | combinational Main Decoder | **Main FSM** (Moore machine) + the same ALU Decoder + an Instruction Decoder for ImmSrc |
| PC update | every cycle | only when PCWrite = PCUpdate OR (Branch AND Zero) |

Mux encodings: `ALUSrcA` 00 PC · 01 OldPC · 10 A — `ALUSrcB` 00 WriteData · 01 ImmExt · 10 4 —
`ResultSrc` 00 ALUOut · 01 Data · 10 ALUResult — `AdrSrc` 0 PC · 1 Result.

### The Main FSM (Figure 7.45)

```mermaid
stateDiagram-v2
    [*] --> Fetch: Reset
    Fetch --> Decode
    Decode --> MemAdr: lw or sw
    Decode --> ExecuteR: R-type
    Decode --> ExecuteI: I-type ALU
    Decode --> JAL: jal
    Decode --> BEQ: beq
    MemAdr --> MemRead: lw
    MemAdr --> MemWrite: sw
    MemRead --> MemWB
    ExecuteR --> ALUWB
    ExecuteI --> ALUWB
    JAL --> ALUWB
    MemWB --> Fetch
    MemWrite --> Fetch
    ALUWB --> Fetch
    BEQ --> Fetch
```

| State | Signals (enables only when 1) | Does |
|---|---|---|
| S0 Fetch | AdrSrc=0, IRWrite, ALUSrcA=00, ALUSrcB=10, ALUOp=00, ResultSrc=10, PCUpdate | Instr ← Mem[PC]; PC ← PC + 4 |
| S1 Decode | ALUSrcA=01, ALUSrcB=01, ALUOp=00 | ALUOut ← OldPC + imm (a possible branch target) |
| S2 MemAdr | ALUSrcA=10, ALUSrcB=01, ALUOp=00 | ALUOut ← rs1 + imm |
| S3 MemRead | ResultSrc=00, AdrSrc=1 | Data ← Mem[ALUOut] |
| S4 MemWB | ResultSrc=01, RegWrite | rd ← Data |
| S5 MemWrite | ResultSrc=00, AdrSrc=1, MemWrite | Mem[ALUOut] ← rs2 |
| S6 ExecuteR | ALUSrcA=10, ALUSrcB=00, ALUOp=10 | ALUOut ← rs1 op rs2 |
| S7 ALUWB | ResultSrc=00, RegWrite | rd ← ALUOut |
| S8 ExecuteI | ALUSrcA=10, ALUSrcB=01, ALUOp=10 | ALUOut ← rs1 op imm |
| S9 JAL | ALUSrcA=01, ALUSrcB=10, ALUOp=00, ResultSrc=00, PCUpdate | PC ← ALUOut; ALUOut ← OldPC + 4 |
| S10 BEQ | ALUSrcA=10, ALUSrcB=00, ALUOp=01, ResultSrc=00, Branch | rs1 − rs2; if Zero, PC ← ALUOut |

Cycles per instruction: **beq 3 · R-type, I-type ALU, jal, sw 4 · lw 5.**

The book's table under Figure 7.45 prints MemWrite as "Mem[ALUOut] ← rd". The value stored is rs2 (the
WriteData register), as the book's own text says; the page points this out.

### The Run page

Every clock cycle is shown in **two steps**:

1. **During the cycle** — the wires this state uses light up (the flows of Figures 7.32–7.44), the
   muxes show which input they pass, the control unit shows the current state, and the explanation
   walks through the cycle with your program's real values, plus a table of all ten FSM outputs
   (listed ones highlighted, the rest marked *don't care* or *not asserted*).
2. **Clock edge** — which registers capture a new value, with old → new. Registers whose new value is
   used later pulse; A, WriteData, ALUOut and Data are written on *every* edge (no enable), so when
   their new value is never read they are drawn dashed and listed separately.

Around the drawing: a strip with the states this instruction goes through; the **Main FSM** diagram
with the current state, the arc just taken and the arc about to be taken (hover a state for its
outputs); a **cycles so far** card with CPI and cycles per instruction type; the registers; and one
**Memory** panel holding the program *and* the data — a store to a code address overwrites the
program, and the panel shows it.

When the program finishes, the page compares it with the single-cycle processor using the book's
delays (Table 7.7): cycles × 375 ps (Equation 7.4) against instructions × 750 ps (Example 7.4).
Like the book's Example 7.8 (155 s against 75 s), the multicycle processor usually comes out slower:
the 200 ps memory step sets the clock, and every step pays t<sub>pcq</sub> + t<sub>setup</sub> = 90 ps.

**Examples:** one lw cycle by cycle (the book's walk-through) · one of each type (3, 4 and 5 cycles) ·
the textbook program · a countdown loop · *one memory: code is data* (lw reads an instruction, sw
writes it over the next one, which then runs) · arithmetic.

## 7. Pipelined Processor

The book's pipelined processor (section 7.5, Figure 7.61; lecture slides 52–87). It runs the same 13
instructions as the base single-cycle processor, but splits the datapath into five stages so that up to
five instructions are in flight at once. Open it from the home page or at `#/pipelined`.

```mermaid
flowchart LR
    F["Fetch<br/>instruction memory"] --> RD[IF/ID] --> D["Decode<br/>register file, control"] --> RE[ID/EX] --> E["Execute<br/>ALU, branch decision"] --> RM[EX/MEM] --> M["Memory<br/>data memory"] --> RW[MEM/WB] --> W["Writeback<br/>register file"]
    H{{"Hazard Unit"}} -. "StallF, StallD, FlushD, FlushE" .-> RD
    H -. "ForwardAE, ForwardBE" .-> E
```

### Slides or book?

Both describe **the same hardware** (Figure 7.61) and the same Hazard Unit equations, so the tool follows
them exactly. The only difference is the worked performance example: the book (Example 7.9) has 11%
branches and 2% jumps and gets **CPI 1.25 → 44 s**; the slides count jumps as branches (13% branches)
and get **CPI 1.23 → 43 s**. The help panel shows both.

### The Hazard Unit (Figure 7.61, slide 80)

| Signal | Equation | Effect |
|---|---|---|
| ForwardAE | 10 if Rs1E = RdM and RegWriteM (Rs1E ≠ 0); else 01 if Rs1E = RdW and RegWriteW (Rs1E ≠ 0); else 00 | SrcA takes ALUResultM, ResultW or the register file value |
| ForwardBE | the same with Rs2E | the same for SrcB / WriteData |
| lwStall | ResultSrcE₀ AND (Rs1D = RdE OR Rs2D = RdE) | a load in Execute is followed by an instruction that needs its result |
| StallF, StallD | lwStall | the PC and IF/ID hold their values |
| FlushD | PCSrcE | a taken branch or jal clears the instruction in Decode |
| FlushE | lwStall OR PCSrcE | a bubble enters Execute |

Branches and jumps are decided in Execute (PCSrcE = BranchE·ZeroE + JumpE); the processor predicts *not
taken*, so a taken branch or a jal costs two cycles. The register file is written in the first half of
a cycle and read in the second, so Writeback and Decode can share a register in the same cycle.

### The Run page

- **The datapath of Figure 7.61** with every instruction in its own colour. The header shows what each
  stage holds; control signals travel along the top band with the instruction; forwarding paths, the
  stall enables (EN = 0) and clears (CLR) light up when they are used.
- **The pipeline diagram**, like Figures 7.48–7.59: one row per instruction, one column per cycle.
  Stalled cycles are hatched, flushed instructions are struck through, and **←M** / **←W** marks an
  operand forwarded from the Memory / Writeback stage. Click a cycle to go there.
- **What happens this cycle**: one explanation per stage with the real values, every Hazard Unit
  decision with its equation filled in, and what the clock edge does.
- **So far**: cycles, CPI (with and without the 4 cycles to fill the pipeline), stalls, flushes and
  forwards, and the same instructions timed on the single-cycle (750 ps), multicycle (375 ps) and
  pipelined (350 ps, Equation 7.5) processors.

**Examples:** no hazards (Figure 7.48) · forwarding (Figure 7.54) · nops instead of forwarding
(Figure 7.53) · load stall (Figures 7.56–7.57) · taken branch and flush (Figure 7.59) · a loop with every
hazard.

---

## 8. Datapath Builder

Build your own single-cycle processor by drag and drop. Open it from the home page or at `#/builder`.
It starts as the textbook's processor (Figure 7.12 with jal) with the book's control tables, and you
can change all of it.

```mermaid
flowchart LR
    D["Datapath tab<br/>move parts, wire ports,<br/>add muxes, adders, ALUs, gates"] --> R
    C["Control unit tab<br/>opcode → control bits,<br/>new signals, ALU decoder"] --> R
    R["Run tab<br/>machine code in,<br/>cycle by cycle, registers and memory out"]
```

### Datapath tab

- **Move** any part by dragging it; drag the empty canvas to pan, scroll to zoom, *Fit* to see it all.
- **Wire** by dragging from one port (the small circles) to another. Widths must match (a 32-bit output
  cannot drive a 1-bit select). A wire dropped on an input that already has one **replaces** it.
- **Add** 2:1, 3:1 and 4:1 muxes, adders, ALUs, constants, and AND / OR / NOT gates from the palette
  (drag them onto the canvas or click). Mux width and constant value are set in the inspector.
- **Delete** the selected part or wire with <kbd>Del</kbd>. Undo and redo with <kbd>Ctrl Z</kbd> / <kbd>Ctrl Y</kbd>.
- Drag the middle segment of a wire to tidy its route.

**Necessary parts.** The PC, instruction memory, instruction fields, register file, extend unit, ALU,
data memory and control unit cannot be removed, and their inputs always stay connected. A part that
drives one of their inputs cannot be deleted until that input is wired to something else. The wires
PC → instruction memory → instruction fields → control unit (op, funct3, funct7₅) are fixed.

### Control unit tab

- **Main decoder**: one row per instruction: opcode (and, optionally, a funct3 pattern) → every control
  signal. Change any bit, add rows for new opcodes, use `x` for don't care. The first matching row is
  used; an instruction with no row gets 0 on every signal.
- **Control signals**: the book's eight (RegWrite, ImmSrc, ALUSrc, MemWrite, ResultSrc, Branch, ALUOp,
  Jump) plus any you add. A new signal becomes a new output of the control unit on the canvas.
- **ALU decoder**: ALUOp, funct3, op₅, funct7₅ → ALUControl, first match wins (Table 7.2).
- PCSrc = Branch · Zero + Jump, as in the book.

### Run tab

Paste machine code (one word per line, hex or binary, loaded at 0x00001000), load an example, or
assemble RV32I assembly into machine code. Optional starting values: `x9 = 0x2000`,
`mem[0x2004] = 42`. Then step cycle by cycle (← →) or run to the end. The canvas shows the value on
every wire; the side panel shows the registers and data memory; *This cycle* lists the control signals
and what the clock edge writes. The run ends when the PC leaves the program.

### Example: add `bne`

1. Control unit: add a 1-bit signal `BranchNE`; set the beq row's funct3 to `000`; add a row `bne`
   (op `1100011`, funct3 `001`) with beq's bits but Branch 0 and BranchNE 1.
2. Datapath: add NOT, AND and OR gates. ALU Zero → NOT → AND ← BranchNE; AND and PCSrc → OR;
   OR → the PCSrc mux select.
3. Run: assemble a loop that uses `bne`. It loops the right number of times.

---

## Concepts the tools teach

### Instruction formats

All RISC-V instructions are 32 bits. The opcode is always in bits 6:0, and `rd`, `rs1`, `rs2`
and `funct3` never move, so the hardware can wire them up before it knows the format.

```
          31        25 24    20 19    15 14  12 11          7 6       0
 R-type │   funct7    │  rs2   │  rs1   │funct3│     rd      │ opcode  │
 I-type │       imm[11:0]      │  rs1   │funct3│     rd      │ opcode  │
 S-type │  imm[11:5]  │  rs2   │  rs1   │funct3│  imm[4:0]   │ opcode  │
 B-type │imm[12|10:5] │  rs2   │  rs1   │funct3│ imm[4:1|11] │ opcode  │
 U-type │              imm[31:12]              │     rd      │ opcode  │
 J-type │        imm[20|10:1|11|19:12]         │     rd      │ opcode  │
```

Branch and jump offsets are always even, so bit 0 is **not stored** — that "extra bit" doubles
their reach. The sign bit of every immediate is always `Instr[31]`.

### The single-cycle datapath

```mermaid
flowchart LR
    PC[PC] --> IM[Instruction<br/>Memory]
    IM -- "Instr[6:0], [14:12], [30]" --> CU[Control<br/>Unit]
    IM -- "rs1, rs2, rd" --> RF[Register<br/>File]
    IM -- "Instr[31:7]" --> EXT[Extend]
    RF -- RD1 --> ALU
    RF -- RD2 --> MB{{SrcB mux}}
    EXT -- ImmExt --> MB
    MB --> ALU
    ALU -- ALUResult --> DM[Data<br/>Memory]
    RF -- RD2 / WriteData --> DM
    ALU --> RM{{Result mux}}
    DM -- ReadData --> RM
    PC --> P4["+4"] --> RM
    RM -- Result --> RF
    PC --> PT["+ ImmExt"] --> PM{{PC mux}}
    P4 --> PM
    PM -- PCNext --> PC
    ALU -- Zero --> CU
    CU -.->|control signals| MB & ALU & DM & RM & PM & EXT & RF
```

Everything between two rising clock edges is combinational. Only three things change **at** the
edge: the PC, the register file (if `RegWrite`) and data memory (if `MemWrite`). That is why the
tools save the clock edge for the last step.

### The stack

The stack is ordinary memory that `sp` points into. It **grows toward lower addresses**: a function
makes room with `addi sp, sp, -16` and gives it back with `addi sp, sp, 16`.

This is what the **Vertical stack** view shows while the factorial example is three calls deep
(RARS layout, each call saves `ra` and `n` in a 16-byte frame):

```
   higher addresses ↑
 ┌────────────┬────────────┬───────────────────────────────┐
 │ 0x7FFFEFFC │            │ ◄── initial sp (top of stack) │
 ├────────────┼────────────┼───────────────────────────────┤
 │ 0x7FFFEFF8 │ 0x0040000C │ ra   → back to main           │  frame of
 │ 0x7FFFEFF4 │ 0x00000005 │ n = 5                         │  factorial(5)
 │ 0x7FFFEFF0 │ 0x00000000 │                               │
 │ 0x7FFFEFEC │ 0x00000000 │                               │
 ├────────────┼────────────┼───────────────────────────────┤
 │ 0x7FFFEFE8 │ 0x0040003C │ ra   → inside factorial(5)    │  frame of
 │ 0x7FFFEFE4 │ 0x00000004 │ n = 4                         │  factorial(4)
 │ 0x7FFFEFE0 │ 0x00000000 │                               │
 │ 0x7FFFEFDC │ 0x00000000 │                               │
 ├────────────┼────────────┼───────────────────────────────┤
 │ 0x7FFFEFD8 │ 0x0040003C │ ra   → inside factorial(4)    │  frame of
 │ 0x7FFFEFD4 │ 0x00000003 │ n = 3                         │  factorial(3)
 │ 0x7FFFEFD0 │ 0x00000000 │                               │
 │ 0x7FFFEFCC │ 0x00000000 │ ◄── sp                        │
 ├────────────┼────────────┼───────────────────────────────┤
 │ 0x7FFFEFC8 │            │ free (below sp)               │
   lower addresses ↓   the stack grows this way
```

The **Memory layout** view shows the same words the way memory is usually listed — addresses
increasing down the page — with each word split into its four bytes.

### Little endian

RISC-V stores the **least significant byte at the lowest address**. The word `0x12345678` stored at
`0x10010000` occupies four bytes like this:

```
   address     0x10010000  0x10010001  0x10010002  0x10010003
             ┌───────────┬───────────┬───────────┬───────────┐
   byte      │    78     │    56     │    34     │    12     │
             └───────────┴───────────┴───────────┴───────────┘
                   ▲                                   ▲
           least significant                    most significant
```

So `lbu t0, 0(s0)` reads `0x78`, and `sb` to offset 0 changes only the lowest byte
(the *Little endian* example program does exactly this). The Memory panel's **Bytes** view and the
stack's **Memory layout** view both make the order visible.

---

## Testing

Run `npm test` for the full automatic suite (about 10 seconds). Every check compares against
something independent — known machine code from RARS and the textbook, a second implementation
written separately, or RARS's own test programs.

| Suite | What it checks | Size |
|---|---|---|
| `logic.test.ts` | base assembler and processor: textbook encodings, error messages, the textbook program, control signals | hand-written cases |
| `ext.test.ts` | extended assembler and processor: new encodings, every branch condition on signed/unsigned edge cases, function calls | hand-written cases |
| `asm.test.ts` | full assembler and simulator: RARS/GNU encodings, pseudo-instructions, directives, little-endian data, all example programs under every layout, step-back, arithmetic edge cases | hand-written cases |
| `translate.test.ts` | translator: word parsing, invalid-word explanations, pseudo-instruction recognition, labels, and a round trip — random words → rebuilt program → assembler → the same words | 6,000 round-trip programs |
| `cla.test.ts` | carry-lookahead adder: partitions, gate-level sums against BigInt, every block's lookahead carry against its ripple carry, Example 5.1's numbers, and that the circuit's timing equals Eq. 5.6 with an AND + OR gate counted in every block | 3,000 additions · 4,160 timed designs · 2,000 with other delays |
| `pipeline.test.ts` | pipelined processor: the book's hazard scenarios cycle by cycle (Figures 7.48, 7.54, 7.56–7.57, 7.59), jal, the raw-field stall, Equation 7.5 and Examples 7.9–7.10, and random hazard-heavy programs against the single-cycle model with an exact cycle count | 800 random programs |
| `multicycle.test.ts` | multicycle processor: every FSM state's outputs against Figure 7.45, the next-state arcs, the lw walk-through cycle by cycle, beq taken / not taken, jal, Examples 7.7 and 7.8, and random programs against the single-cycle model | 600 random programs |
| `builder.test.ts` | datapath builder: the starting design equals the single-cycle model on random programs and the base examples; necessary parts and their inputs are protected; width checks; replacing wires; removing parts and signals; adding bne with a new signal and gates; combinational loops; parsing machine code and starting values | 500 random programs |
| `fuzz.test.ts` | randomized cross-checks (see below) | ~165,000 checks per run |
| `rars/run.ts` | RARS's own test programs (`npm run test:rars`) | 36 programs |
| `e2e/ui-stress.mts` | the two processor pages driven in a real browser (`npm run test:ui`) | random programs |
| `e2e/rars-ui.mjs` | RARS's programs run through the assembler page (`npm run test:ui:rars`) | 36 programs |

```mermaid
flowchart LR
    G[random instructions<br/>and programs] --> A1[base assembler]
    G --> A2[extended assembler]
    G --> A3[full assembler]
    G --> RE[reference encoder<br/>bit strings]
    A1 & A2 & A3 -- "same 32 bits?" --- RE
    G --> SIM[simulator]
    G --> RI[reference interpreter<br/>BigInt]
    SIM -- "same registers & memory<br/>after every step?" --- RI
    G --> DP1[base datapath model]
    G --> DP2[extended datapath model]
    DP1 & DP2 -- "same PC, registers & memory<br/>after every cycle?" --- SIM
```

### Results

| Test | Result |
|---|---|
| Hand-written suites | all pass |
| Adder | 3,000 random additions (N 1–64, any k, both short-block positions) are exact; Example 5.1 gives 9.6 ns and 3.3 ns; on all 4,160 designs (every N ≤ 64, every k, both positions) the circuit's delay equals Eq. 5.6; the critical path always rises and adds up to the delay |
| Pipelined | 800 random programs with many dependencies (10,536 instructions, 15,659 cycles: 259 load stalls, 1,863 instructions flushed, 1,857 operands forwarded) end with **the same registers and memory** as the single-cycle model, and every run takes exactly instructions + 4 + load stalls + 2 per taken branch or jump; 350 ps, CPI 1.25 and 44 s reproduce Examples 7.9 and 7.10 |
| Multicycle | 600 random programs (7,175 instructions, 28,692 cycles) end with **the same registers, memory and PC** as the single-cycle model, and every instruction takes the book's cycle count (3 / 4 / 5); CPI 4.14, 375 ps and 155 s reproduce Examples 7.7 and 7.8 |
| Datapath builder | the starting design gives **the same PC, registers and memory** as the single-cycle model after 500 random programs (≈6,000 instructions) and the base examples; a processor extended with `bne` (new control signal, three gates) runs a bne loop correctly |
| Translator round trip | 6,000 random programs (both register styles, with and without pseudo-instructions) decode to text that reassembles to **exactly the same words** |
| Fuzz, default run | 25,000 encodings · ~10,500 random words decoded · ~17,300 simulator steps · ~46,700 base-datapath cycles · ~66,800 extended-datapath cycles — **all agree** |
| Fuzz, 5× size on 4 extra seeds | 500,000 encodings · ~211,000 decoded words · ~350,000 simulator steps · **~2.35 million datapath cycles** — **all agree** |
| RARS test programs | **36 of 38 pass** (all 29 official riscv-tests integer programs, plus loops, memory, jalr, self-modifying code, Unicode, and an expected-error test). The other 2, `csr.s` and `exception.s`, need control/status registers and trap handling, which are not implemented yet (see below). |
| Browser stress test | 30 random programs, 531 instructions, 5,310 datapath steps and 2,645 encoding steps clicked through — final registers and cycle counts match the model, **no page errors** |

Running RARS's programs found three real gaps, all fixed: 12-bit immediates written as a 32-bit
pattern (`addi x1, x0, 0xFFFFF800`), running code copied into `.data`, and UTF-8 strings with the
`Write` system call. Details are in [developer.md](developer.md#testing).

---

## What is not supported

| Feature | Notes |
|---|---|
| **CSRs and exceptions** (`csrrw`, `mtvec`, `mepc`, `mret`, …) | Covered in the textbook, section 6.6.2. Not implemented yet — this is why 2 of RARS's 38 tests do not pass. |
| Floating point (F/D extensions) | no FPU |
| Compressed instructions (C extension) | branch/jump offsets must be multiples of 4 |
| Base processor: anything beyond its 13 instructions | by design — the page explains which hardware is missing |
| Extended processor: byte/half-word loads and stores | its data memory is word-only |
| Pipelined processor: anything beyond its 13 instructions | as in the book — Figure 7.61 has the single-cycle control unit and ALU |
| Multicycle processor: anything beyond its 13 instructions | as in the book — Figure 7.45 has no states for them; the page explains why |

---

## Licence, credits and disclaimer

### Licence

The code of CompArch Lab is released under the **[MIT licence](LICENSE)**: you may use, copy, modify
and share it, including in your own projects, as long as the copyright notice and licence text stay
with it.

### Disclaimer

CompArch Lab is an **independent educational project**. It is **not affiliated with, sponsored by or
endorsed by** Sarah L. Harris, David Harris, Morgan Kaufmann or Elsevier. The textbook is cited so that
readers can follow along; the book itself is not included. Every diagram is drawn by this project and
every explanation is written in its own words. The only material taken from the book is one short,
credited example program (the "Textbook program" example).
To study the material properly, use a copy of the book.

RISC-V is a trademark of RISC-V International, used here only to describe the instruction set the
tools implement. The software is provided "as is", without warranty of any kind (see the licence).

### Credits


- The processor designs, control encodings and conventions follow **Sarah L. Harris & David Harris,
  *Digital Design and Computer Architecture, RISC-V Edition* (Morgan Kaufmann, 2021).**
  The extended processor's extra hardware is this project's own design in the book's style.
- The assembler's system-call numbers and default memory layout follow **RARS**
  (MIT licence). RARS's test programs (MIT licence; the riscv-tests suite is BSD licensed) are **not
  included** in this project — `npm run test:rars:fetch` downloads them when you want to run them.
- Built with React (MIT licence), TypeScript and Vite. Fonts: IBM Plex Sans and IBM Plex Mono
  (SIL Open Font License 1.1), bundled through Fontsource.
