export interface InitReg { reg: number; value: string }
export interface InitMem { addr: string; value: string }

export interface Example {
  id: string
  title: string
  blurb: string
  source: string
  regs: InitReg[]
  mem: InitMem[]
}

export const EXAMPLES: Example[] = [
  {
    id: 'textbook',
    title: 'Textbook program',
    blurb: 'lw, sw, or and beq — one of each main type',
    source: [
      'L7: lw  x6, -4(x9)     # x6 = memory[x9 - 4]',
      '    sw  x6, 8(x9)      # memory[x9 + 8] = x6',
      '    or  x4, x5, x6     # x4 = x5 | x6',
      '    beq x4, x4, L7     # always equal, so go back to L7',
    ].join('\n'),
    regs: [{ reg: 5, value: '6' }, { reg: 9, value: '0x2004' }],
    mem: [{ addr: '0x2000', value: '10' }],
  },
  {
    id: 'arith',
    title: 'Arithmetic',
    blurb: 'addi with a negative number, then add, sub, and, slt',
    source: [
      'addi x5, x0, 12       # x5 = 12',
      'addi x6, x0, -5       # x6 = -5',
      'add  x7, x5, x6       # x7 = 12 + (-5)',
      'sub  x8, x5, x6       # x8 = 12 - (-5)',
      'and  x9, x5, x7       # x9 = 12 & 7',
      'slt  x10, x6, x5      # x10 = (-5 < 12) ? 1 : 0',
    ].join('\n'),
    regs: [],
    mem: [],
  },
  {
    id: 'loop',
    title: 'Countdown loop',
    blurb: 'beq taken and not taken, plus a backward jal',
    source: [
      '      addi x5, x0, 2      # counter = 2',
      '      addi x6, x0, 0      # sum = 0',
      'loop: beq  x5, x0, done   # leave when counter == 0',
      '      add  x6, x6, x5     # sum = sum + counter',
      '      addi x5, x5, -1     # counter = counter - 1',
      '      jal  x0, loop       # jump back (x0 throws the link away)',
      'done: sw   x6, 0(x9)      # save the sum to memory',
    ].join('\n'),
    regs: [{ reg: 9, value: '0x2000' }],
    mem: [],
  },
  {
    id: 'single',
    title: 'Just one line',
    blurb: 'The simplest start: a single add',
    source: 'add x1, x2, x3',
    regs: [{ reg: 2, value: '7' }, { reg: 3, value: '5' }],
    mem: [],
  },
]

/** Examples for the multicycle processor (same instructions as the base single-cycle one). */
export const MC_EXAMPLES: Example[] = [
  {
    id: 'mc-lw',
    title: 'One lw, cycle by cycle',
    blurb: 'The book\'s 5-cycle walk-through: Fetch, Decode, MemAdr, MemRead, MemWB',
    source: 'lw x6, 8(x9)          # x6 = memory[x9 + 8]',
    regs: [{ reg: 9, value: '0x2000' }],
    mem: [{ addr: '0x2008', value: '42' }],
  },
  {
    id: 'mc-each',
    title: 'One of each',
    blurb: 'addi, sw, lw, add, beq (not taken), jal — 3, 4 and 5-cycle instructions',
    source: [
      '      addi x5, x0, 7      # x5 = 7               (4 cycles)',
      '      sw   x5, 0(x9)      # memory[x9] = x5      (4 cycles)',
      '      lw   x6, 0(x9)      # x6 = memory[x9]      (5 cycles)',
      '      add  x7, x5, x6     # x7 = 14              (4 cycles)',
      '      beq  x7, x0, done   # not equal: no branch (3 cycles)',
      '      jal  x1, done       # jump, x1 = return    (4 cycles)',
      '      addi x8, x0, 1      # skipped by the jal',
      'done: or   x10, x7, x6    # x10 = 14 | 7          (4 cycles)',
    ].join('\n'),
    regs: [{ reg: 9, value: '0x2000' }],
    mem: [],
  },
  {
    id: 'mc-textbook',
    title: 'Textbook program',
    blurb: 'lw, sw, or and beq from the book — loops back to the start forever',
    source: [
      'L7: lw  x6, -4(x9)     # x6 = memory[x9 - 4]',
      '    sw  x6, 8(x9)      # memory[x9 + 8] = x6',
      '    or  x4, x5, x6     # x4 = x5 | x6',
      '    beq x4, x4, L7     # always equal, so go back to L7',
    ].join('\n'),
    regs: [{ reg: 5, value: '6' }, { reg: 9, value: '0x2004' }],
    mem: [{ addr: '0x2000', value: '10' }],
  },
  {
    id: 'mc-loop',
    title: 'Countdown loop',
    blurb: 'beq taken and not taken, and a backward jal',
    source: [
      '      addi x5, x0, 2      # counter = 2',
      '      addi x6, x0, 0      # sum = 0',
      'loop: beq  x5, x0, done   # leave when counter == 0',
      '      add  x6, x6, x5     # sum = sum + counter',
      '      addi x5, x5, -1     # counter = counter - 1',
      '      jal  x0, loop       # jump back (x0 throws the link away)',
      'done: sw   x6, 0(x9)      # save the sum to memory',
    ].join('\n'),
    regs: [{ reg: 9, value: '0x2000' }],
    mem: [],
  },
  {
    id: 'mc-shared',
    title: 'One memory: code is data',
    blurb: 'lw reads an instruction as data, sw writes it over the next one',
    source: [
      'lw   x5, 12(x9)      # x9 = 0x1000: read the instruction at 0x100C as data',
      'sw   x5, 8(x9)       # write it over the instruction at 0x1008',
      'addi x6, x0, 1       # replaced before it runs!',
      'addi x7, x0, 99      # this is the instruction that was copied',
    ].join('\n'),
    regs: [{ reg: 9, value: '0x1000' }],
    mem: [],
  },
  {
    id: 'mc-arith',
    title: 'Arithmetic',
    blurb: 'addi with a negative number, then add, sub, and, slt',
    source: [
      'addi x5, x0, 12       # x5 = 12',
      'addi x6, x0, -5       # x6 = -5',
      'add  x7, x5, x6       # x7 = 12 + (-5)',
      'sub  x8, x5, x6       # x8 = 12 - (-5)',
      'and  x9, x5, x7       # x9 = 12 & 7',
      'slt  x10, x6, x5      # x10 = (-5 < 12) ? 1 : 0',
    ].join('\n'),
    regs: [],
    mem: [],
  },
]

export const EXT_EXAMPLES: Example[] = [
  {
    id: 'new',
    title: 'New instructions',
    blurb: 'lui, auipc, shifts, xor and sltu',
    source: [
      'lui   x5, 0x12345       # x5 = 0x12345000',
      'addi  x5, x5, 0x678     # x5 = 0x12345678',
      'auipc x6, 0             # x6 = address of this instruction',
      'slli  x7, x5, 4         # shift left by 4',
      'srai  x8, x10, 4        # arithmetic shift keeps the sign',
      'srli  x9, x10, 4        # logical shift fills with zeros',
      'xor   x11, x5, x7',
      'sltu  x12, x5, x10      # unsigned: is 0x12345678 < 0xFFFFFF00 ?',
    ].join('\n'),
    regs: [{ reg: 10, value: '-256' }],
    mem: [],
  },
  {
    id: 'branches',
    title: 'Signed vs unsigned',
    blurb: 'blt and bltu disagree about -1',
    source: [
      '        addi x5, x0, -1       # x5 = -1 = 0xFFFFFFFF',
      '        addi x6, x0, 1        # x6 = 1',
      '        blt  x5, x6, signed   # signed: -1 < 1, taken',
      '        addi x7, x0, 99       # skipped',
      'signed: bltu x5, x6, wrong    # unsigned: 0xFFFFFFFF < 1? not taken',
      '        bne  x5, x6, done     # different, taken',
      'wrong:  addi x7, x0, 1        # skipped',
      'done:   bge  x6, x5, end      # 1 >= -1, taken',
      '        addi x7, x0, 2        # skipped',
      'end:    sw   x7, 0(x9)        # x7 is still 0',
    ].join('\n'),
    regs: [{ reg: 9, value: '0x2000' }],
    mem: [],
  },
  {
    id: 'call',
    title: 'Function call',
    blurb: 'jal to call, jalr to return',
    source: [
      '        addi a0, x0, 21       # argument',
      '        jal  ra, double       # call: ra = return address',
      '        sw   a0, 0(s1)        # store the result',
      '        jal  x0, end          # skip over the function',
      'double: add  a0, a0, a0       # a0 = a0 * 2',
      '        jalr x0, 0(ra)        # return to the caller',
      'end:    nop',
    ].join('\n'),
    regs: [{ reg: 9, value: '0x2000' }],
    mem: [],
  },
  EXAMPLES[0],
]

/** Pipelined processor: the book's hazard programs (section 7.5, Figures 7.48–7.59) and a loop that has all of them. */
export const PIPE_EXAMPLES: Example[] = [
  {
    id: 'pipe-nohazard',
    title: 'No hazards: one instruction per cycle',
    blurb: 'Figure 7.48 — independent instructions, the pipeline full and never waiting',
    source: [
      'lw  s2, 40(s0)      # each instruction uses different registers,',
      'add s3, s9, s10     # so none waits for another',
      'sub s4, t1, s8',
      'and s5, s11, t0',
      'sw  s6, 20(s1)',
      'or  t2, t3, t4',
    ].join('\n'),
    regs: [{ reg: 8, value: '0x2000' }, { reg: 9, value: '0x2100' }, { reg: 25, value: '5' }, { reg: 26, value: '6' }],
    mem: [{ addr: '0x2028', value: '42' }],
  },
  {
    id: 'pipe-forward',
    title: 'Forwarding',
    blurb: 'Figure 7.54 — s8 forwarded from the Memory stage, then from Writeback, then read from the register file',
    source: [
      'add s8, s4, s5      # writes s8',
      'sub s2, s8, s3      # needs s8 one cycle later: forwarded from Memory',
      'or  s9, t6, s8      # two cycles later: forwarded from Writeback',
      'and s7, s8, t2      # three cycles later: s8 is already in the register file',
    ].join('\n'),
    regs: [{ reg: 20, value: '10' }, { reg: 21, value: '5' }, { reg: 19, value: '1' }, { reg: 31, value: '0x30' }, { reg: 7, value: '0xff' }],
    mem: [],
  },
  {
    id: 'pipe-nops',
    title: 'nops instead of forwarding',
    blurb: 'Figure 7.53 — the software fix: two nops, so s8 is in the register file before anyone reads it',
    source: [
      'add s8, s4, s5',
      'nop                 # nop = addi x0, x0, 0',
      'nop',
      'sub s2, s8, s3      # s8 written in the first half of this cycle, read in the second',
      'or  s9, t6, s8',
    ].join('\n'),
    regs: [{ reg: 20, value: '10' }, { reg: 21, value: '5' }, { reg: 19, value: '1' }, { reg: 31, value: '0x30' }],
    mem: [],
  },
  {
    id: 'pipe-lwstall',
    title: 'Load stall',
    blurb: 'Figures 7.56–7.57 — and needs s7 right after lw loads it: one stall, then forwarding from Writeback',
    source: [
      'lw  s7, 40(s5)      # s7 is only known after the Memory stage',
      'and s8, s7, t3      # needs s7 at once: stall one cycle',
      'or  t2, s6, s7      # reads s7 from the register file',
      'sub s3, s7, s2',
    ].join('\n'),
    regs: [{ reg: 21, value: '0x2000' }, { reg: 28, value: '0xf0' }, { reg: 22, value: '1' }, { reg: 18, value: '2' }],
    mem: [{ addr: '0x2028', value: '0x3c' }],
  },
  {
    id: 'pipe-branch',
    title: 'Taken branch: flush',
    blurb: 'Figure 7.59 — beq is decided in Execute; the two instructions fetched behind it are flushed',
    source: [
      '    beq s1, s2, L1  # s1 = s2, so the branch is taken (decided in Execute)',
      '    sub s8, t1, s3  # fetched anyway (predicted not taken), then flushed',
      '    or  s9, t6, s5  # fetched anyway, then flushed',
      '    and t0, t1, t2  # never fetched',
      '    slt t3, t4, t5',
      'L1: add s7, s3, s4  # the branch target',
    ].join('\n'),
    regs: [{ reg: 9, value: '4' }, { reg: 18, value: '4' }, { reg: 19, value: '3' }, { reg: 20, value: '2' }],
    mem: [],
  },
  {
    id: 'pipe-loop',
    title: 'A loop with every hazard',
    blurb: 'Load-use stalls, forwarding, a not-taken and a taken beq, and jal — CPI above 1',
    source: [
      '      addi s0, x0, 3      # loop counter',
      '      addi s1, x0, 0      # sum',
      'loop: lw   t0, 0(s2)      # load a value',
      '      add  s1, s1, t0     # uses t0 at once: load stall',
      '      addi s0, s0, -1     # forwarding feeds the beq',
      '      beq  s0, x0, done   # taken only on the last pass',
      '      jal  x0, loop       # every jump flushes two instructions',
      'done: sw   s1, 4(s2)      # store the sum',
    ].join('\n'),
    regs: [{ reg: 18, value: '0x2000' }],
    mem: [{ addr: '0x2000', value: '5' }],
  },
]
