// gen-paper-fibre.mjs: generates images/paper-fibre.png, the Scratch White paper texture (#803).
// Own work: nothing is copied or downloaded. A deterministic PRNG (mulberry32, SEED) draws a 256 x 256 tile that repeats
// seamlessly: a soft periodic mottle, short curved fibres and a few specks, all wrapped modulo the tile size. The tile is
// one fibre colour at 16 alpha levels (indexed PNG, bit depth 4, palette + tRNS), so it only ever darkens the paper by at
// most MAX_ALPHA. Same seed, same bytes: the script prints the size and SHA-256, and a second run must print the same.
// Usage: node gen-paper-fibre.mjs <output.png>
import { createHash } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { crc32, deflateSync } from 'node:zlib'

export const SEED = 654803
const SIZE = 256
const LEVELS = 16
/** The darkest texel: the fibre colour at this alpha over the paper. */
const MAX_ALPHA = 0.1
/** Cheap-paper fibre: a warm graphite grey, so the grain reads as pulp, not as dirt. */
const FIBRE_RGB = [94, 90, 82]

function mulberry32(seed) {
    let a = seed >>> 0
    return () => {
        a = (a + 0x6d2b79f5) >>> 0
        let t = a
        t = Math.imul(t ^ (t >>> 15), t | 1)
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
}
const rand = mulberry32(SEED)
const field = new Float64Array(SIZE * SIZE)
const wrap = (v) => ((v % SIZE) + SIZE) % SIZE

// 1. Mottle: periodic value noise (lattice periods divide the tile, so the edges meet), two octaves, smoothstep interpolation.
function periodicNoise(cells) {
    const lattice = Array.from({ length: cells * cells }, () => rand())
    const at = (i, j) => lattice[((j % cells) + cells) % cells * cells + (((i % cells) + cells) % cells)]
    const step = SIZE / cells
    const out = new Float64Array(SIZE * SIZE)
    for (let y = 0; y < SIZE; y++) {
        for (let x = 0; x < SIZE; x++) {
            const gx = x / step, gy = y / step
            const i = Math.floor(gx), j = Math.floor(gy)
            const fx = gx - i, fy = gy - j
            const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy)
            const top = at(i, j) * (1 - sx) + at(i + 1, j) * sx
            const bottom = at(i, j + 1) * (1 - sx) + at(i + 1, j + 1) * sx
            out[y * SIZE + x] = top * (1 - sy) + bottom * sy
        }
    }
    return out
}
const coarse = periodicNoise(8)
const fine = periodicNoise(16)
for (let k = 0; k < field.length; k++) field[k] = Math.max(0, (coarse[k] * 0.65 + fine[k] * 0.35) - 0.45) * 0.3

// 2. Fibres: short, slightly curved strokes, mostly along the machine direction (horizontal within +-35 degrees).
function splat(x, y, amount) {
    const x0 = Math.floor(x), y0 = Math.floor(y)
    const fx = x - x0, fy = y - y0
    const w = [[(1 - fx) * (1 - fy), 0, 0], [fx * (1 - fy), 1, 0], [(1 - fx) * fy, 0, 1], [fx * fy, 1, 1]]
    for (const [weight, dx, dy] of w) {
        const k = wrap(y0 + dy) * SIZE + wrap(x0 + dx)
        field[k] += amount * weight
    }
}
const FIBRES = 320
for (let n = 0; n < FIBRES; n++) {
    let x = rand() * SIZE, y = rand() * SIZE
    let angle = (rand() - 0.5) * (70 * Math.PI / 180) + (rand() < 0.5 ? 0 : Math.PI)
    const length = 6 + rand() * 24
    const bend = (rand() - 0.5) * 0.015
    const strength = 0.25 + rand() * 0.4
    for (let s = 0; s < length; s += 0.5) {
        const taper = Math.sin(Math.PI * (s / length))
        splat(x, y, strength * taper * 0.5)
        x += Math.cos(angle) * 0.5
        y += Math.sin(angle) * 0.5
        angle += bend
    }
}

// 3. Specks: a few tiny dark points of pulp.
const SPECKS = 260
for (let n = 0; n < SPECKS; n++) splat(rand() * SIZE, rand() * SIZE, 0.35 + rand() * 0.5)

// Quantise to the 16 palette levels.
const index = new Uint8Array(SIZE * SIZE)
for (let k = 0; k < field.length; k++) index[k] = Math.min(LEVELS - 1, Math.round(Math.min(1, field[k]) * (LEVELS - 1)))

// PNG: colour type 3 (palette), bit depth 4, one tRNS alpha per level; per-row filter chosen by minimum absolute sum.
function chunk(type, data) {
    const head = Buffer.alloc(8)
    head.writeUInt32BE(data.length, 0)
    head.write(type, 4, 'latin1')
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type, 'latin1'), data])) >>> 0, 0)
    return Buffer.concat([head, data, crc])
}
const rowBytes = SIZE / 2
const packed = []
for (let y = 0; y < SIZE; y++) {
    const row = Buffer.alloc(rowBytes)
    for (let x = 0; x < SIZE; x += 2) row[x / 2] = (index[y * SIZE + x] << 4) | index[y * SIZE + x + 1]
    packed.push(row)
}
const paeth = (a, b, c) => {
    const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c)
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : c
}
const filtered = []
for (let y = 0; y < SIZE; y++) {
    const cur = packed[y], prev = y > 0 ? packed[y - 1] : Buffer.alloc(rowBytes)
    let best = null, bestSum = Infinity
    for (let type = 0; type < 5; type++) {
        const out = Buffer.alloc(rowBytes + 1)
        out[0] = type
        let sum = 0
        for (let i = 0; i < rowBytes; i++) {
            const a = i > 0 ? cur[i - 1] : 0, b = prev[i], c = i > 0 ? prev[i - 1] : 0
            const pred = type === 0 ? 0 : type === 1 ? a : type === 2 ? b : type === 3 ? (a + b) >> 1 : paeth(a, b, c)
            const v = (cur[i] - pred) & 0xff
            out[i + 1] = v
            sum += v < 128 ? v : 256 - v
        }
        if (sum < bestSum) { bestSum = sum; best = out }
    }
    filtered.push(best)
}
const ihdr = Buffer.alloc(13)
ihdr.writeUInt32BE(SIZE, 0); ihdr.writeUInt32BE(SIZE, 4)
ihdr[8] = 4; ihdr[9] = 3; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0
const plte = Buffer.alloc(LEVELS * 3)
const trns = Buffer.alloc(LEVELS)
for (let i = 0; i < LEVELS; i++) {
    plte[i * 3] = FIBRE_RGB[0]; plte[i * 3 + 1] = FIBRE_RGB[1]; plte[i * 3 + 2] = FIBRE_RGB[2]
    trns[i] = Math.round((i / (LEVELS - 1)) * MAX_ALPHA * 255)
}
const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('PLTE', plte), chunk('tRNS', trns),
    chunk('IDAT', deflateSync(Buffer.concat(filtered), { level: 9, memLevel: 9 })),
    chunk('IEND', Buffer.alloc(0)),
])

const out = process.argv[2]
if (!out) throw new Error('usage: node gen-paper-fibre.mjs <output.png>')
writeFileSync(out, png)
const histogram = new Array(LEVELS).fill(0)
for (const v of index) histogram[v]++
console.log(`seed ${SEED}; ${SIZE}x${SIZE}; ${LEVELS} levels; max alpha ${MAX_ALPHA} (tRNS max ${trns[LEVELS - 1]}); fibre rgb(${FIBRE_RGB.join(' ')})`)
console.log(`level histogram: ${histogram.join(' ')}`)
console.log(`mean alpha: ${(index.reduce((s, v) => s + trns[v], 0) / index.length / 255).toFixed(4)}`)
console.log(`size: ${png.length} bytes`)
console.log(`sha256: ${createHash('sha256').update(png).digest('hex')}`)
