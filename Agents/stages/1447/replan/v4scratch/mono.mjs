// grid check of the monotonicity property of the v4 linear rule (class computed inside after the heap check)
const MiB = 1024 * 1024
const align64k = (x) => Math.ceil(x / 65536) * 65536
const blockClass = (n) => (n < 4096 ? n : 2 ** (32 - Math.clz32(n - 1)))
const refuse = (b, n) => align64k(Math.max(b + blockClass(n) + MiB, b * 1.2)) > 128 * MiB
const bs = []; for (let m = 16; m <= 128; m++) bs.push(m * MiB)
const ns = [64, 4096, 5000, MiB, 8 * MiB + 1, 16 * MiB + 1]
let pairs = 0, bad = 0, refused = 0
for (const b of bs) for (const n of ns) { if (!refuse(b, n)) continue; refused++
  for (const b2 of bs) for (const n2 of ns) if (b2 >= b && n2 >= n) { pairs++; if (!refuse(b2, n2)) bad++ } }
console.log(`grid ${bs.length}x${ns.length}, refused cells ${refused}, implied pairs checked ${pairs}, violations ${bad}`)
