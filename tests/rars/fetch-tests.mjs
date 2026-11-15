// Downloads RARS's test programs (MIT / BSD licensed) from GitHub into tests/rars/cache/.
// Run with:  npm run test:rars:fetch
// Only the integer tests are fetched; the floating-point ones need an FPU this simulator does not have.
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const BASE = 'https://raw.githubusercontent.com/TheThirdOne/rars/master/test'
const here = dirname(fileURLToPath(import.meta.url))
const out = join(here, 'cache')

const top = ['Test.java', 'jalr.s', 'loop.s', 'memory.s', 'success.s', 'selfmod.s', 'exception.s', 'csr.s', 'unicode.s', 'unicode_fail.s']
const riscv = ['LICENSE', 'readme.txt', ...['add', 'addi', 'and', 'andi', 'div', 'divu', 'lui', 'mul', 'mulh', 'mulhsu', 'mulhu', 'or', 'ori', 'rem', 'remu', 'simple', 'sll', 'slli', 'slt', 'slti', 'sltiu', 'sltu', 'sra', 'srai', 'srl', 'srli', 'sub', 'xor', 'xori'].map(n => n + '.s')]

mkdirSync(join(out, 'riscv-tests'), { recursive: true })
let ok = 0
for (const [dir, names] of [['', top], ['riscv-tests', riscv]]) {
  for (const n of names) {
    const url = `${BASE}/${dir ? dir + '/' : ''}${n}`
    const res = await fetch(url)
    if (!res.ok) { console.error(`FAILED ${url}: ${res.status}`); continue }
    writeFileSync(join(out, dir, n), await res.text())
    ok++
  }
}
console.log(`Downloaded ${ok} files into ${out}`)
