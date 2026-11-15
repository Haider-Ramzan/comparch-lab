export interface AsmExample { id: string; title: string; blurb: string; source: string; input?: string }

export const ASM_EXAMPLES: AsmExample[] = [
  {
    id: 'hello',
    title: 'Hello, world',
    blurb: 'A string in .data, printed with ecall',
    source: `# Print a message, then exit.
.data
msg:    .asciz "Hello, RISC-V!\\n"

.text
main:
        la   a0, msg          # a0 = address of the string
        li   a7, 4            # system call 4 = PrintString
        ecall

        li   a7, 10           # system call 10 = Exit
        ecall
`,
  },
  {
    id: 'array',
    title: 'Sum an array',
    blurb: 'Loop over .word values with lw',
    source: `# Add up the numbers in an array and print the total.
.data
array:  .word 12, -5, 30, 7, 100
count:  .word 5

.text
main:
        la   t0, array        # t0 = pointer to the current element
        lw   t1, count        # t1 = how many are left (global load)
        li   t2, 0            # t2 = running total

loop:   beqz t1, done
        lw   t3, 0(t0)        # load one element
        add  t2, t2, t3
        addi t0, t0, 4        # next word is 4 bytes further
        addi t1, t1, -1
        j    loop

done:   mv   a0, t2
        li   a7, 1            # PrintInt
        ecall
        li   a7, 10
        ecall
`,
  },
  {
    id: 'factorial',
    title: 'Recursive factorial',
    blurb: 'Watch stack frames grow and shrink',
    source: `# factorial(n) with real stack frames. Watch the Stack panel.
.text
main:
        li   a0, 5
        call factorial        # a0 = 5! = 120
        li   a7, 1            # PrintInt
        ecall
        li   a7, 10
        ecall

# int factorial(int n)
factorial:
        addi sp, sp, -16      # make a stack frame (16 bytes)
        sw   ra, 12(sp)       # save the return address
        sw   a0, 8(sp)        # save n

        li   t0, 1
        ble  a0, t0, base     # if n <= 1, the answer is 1

        addi a0, a0, -1
        call factorial        # a0 = factorial(n - 1)
        lw   t1, 8(sp)        # restore n
        mul  a0, a0, t1       # a0 = n * factorial(n - 1)
        j    leave

base:   li   a0, 1
leave:  lw   ra, 12(sp)       # restore the return address
        addi sp, sp, 16       # pop the frame
        ret
`,
  },
  {
    id: 'endian',
    title: 'Little endian',
    blurb: 'See which byte is stored first',
    source: `# How is 0x12345678 laid out in memory?
.data
value:  .word 0x12345678

.text
main:
        la   s0, value
        lbu  t0, 0(s0)        # lowest address  -> 0x78 (least significant byte)
        lbu  t1, 1(s0)        # -> 0x56
        lbu  t2, 2(s0)        # -> 0x34
        lbu  t3, 3(s0)        # highest address -> 0x12 (most significant byte)

        li   t4, 0xAB
        sb   t4, 0(s0)        # overwrite only the lowest byte
        lw   a0, 0(s0)        # the word is now 0x123456AB
        li   a7, 34           # PrintIntHex
        ecall

        lh   a1, 2(s0)        # signed half-word 0x1234
        li   a7, 10
        ecall
`,
  },
  {
    id: 'input',
    title: 'Read input',
    blurb: 'ReadInt from the input box',
    input: '7 35',
    source: `# Read two numbers from the Input box and print their sum and product.
.data
plus:   .asciz " + "
times:  .asciz "\\nproduct = "
eq:     .asciz " = "

.text
main:
        li   a7, 5            # ReadInt -> a0
        ecall
        mv   s0, a0
        li   a7, 5            # ReadInt -> a0
        ecall
        mv   s1, a0

        mv   a0, s0
        li   a7, 1
        ecall
        la   a0, plus
        li   a7, 4
        ecall
        mv   a0, s1
        li   a7, 1
        ecall
        la   a0, eq
        li   a7, 4
        ecall
        add  a0, s0, s1
        li   a7, 1
        ecall

        la   a0, times
        li   a7, 4
        ecall
        mul  a0, s0, s1
        li   a7, 1
        ecall

        li   a7, 10
        ecall
`,
  },
  {
    id: 'string',
    title: 'Uppercase a string',
    blurb: 'Bytes, lbu/sb and characters',
    source: `# Convert a string to upper case in place, then print it.
.data
text:   .asciz "risc-v is fun"

.text
main:
        la   t0, text
next:   lbu  t1, 0(t0)        # load one character
        beqz t1, print        # 0 marks the end of the string
        li   t2, 'a'
        blt  t1, t2, skip     # below 'a': not lower case
        li   t2, 'z'
        bgt  t1, t2, skip     # above 'z': not lower case
        addi t1, t1, -32      # 'a' - 'A' = 32
        sb   t1, 0(t0)        # store it back
skip:   addi t0, t0, 1
        j    next

print:  la   a0, text
        li   a7, 4
        ecall
        li   a7, 10
        ecall
`,
  },
]
