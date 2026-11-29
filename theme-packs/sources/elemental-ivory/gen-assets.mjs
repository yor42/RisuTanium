// Elemental Ivory own assets, drawn procedurally from a fixed seed (no traced or copied art).
// Encoder: Node's built-in zlib (deflateSync) plus a hand-written PNG chunk writer (IHDR/IDAT/IEND, CRC-32), RGBA 8-bit, filter 0.
// Writes: <out>/images/starfield.png (256x256 tileable, transparent ground), <out>/images/corner-tl.png and corner-br.png (48x48 gold bracket),
// and <out>/chat-starfield.css.txt (the seeded radial-gradient star layers chat.css uses, since chat surfaces refuse url()).
// Usage: node gen-assets.mjs <out dir>   (seed fixed below; same output every run)
import { deflateSync } from 'node:zlib'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const SEED = 0x4e1f5
const OUT = process.argv[2]
if (!OUT) throw new Error('usage: node gen-assets.mjs <out dir>')

function mulberry32(a) {
    return () => {
        a |= 0; a = (a + 0x6d2b79f5) | 0
        let t = Math.imul(a ^ (a >>> 15), 1 | a)
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
}

const CRC = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0 })
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
function chunk(type, data) {
    const t = Buffer.from(type, 'ascii'), len = Buffer.alloc(4), crc = Buffer.alloc(4)
    len.writeUInt32BE(data.length); crc.writeUInt32BE(crc32(Buffer.concat([t, data])))
    return Buffer.concat([len, t, data, crc])
}
function png(w, h, rgba) {
    const raw = Buffer.alloc((w * 4 + 1) * h)
    for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; Buffer.from(rgba.buffer, y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1) }
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))])
}
// source-over blend of a straight-alpha colour into a straight-alpha RGBA buffer
function blend(buf, w, h, x, y, [r, g, b], a, wrap) {
    if (wrap) { x = ((x % w) + w) % w; y = ((y % h) + h) % h } else if (x < 0 || y < 0 || x >= w || y >= h) return
    if (a <= 0) return
    const i = (y * w + x) * 4, da = buf[i + 3] / 255, oa = a + da * (1 - a)
    for (const [k, c] of [[0, r], [1, g], [2, b]]) buf[i + k] = Math.round((c * a + buf[i + k] * da * (1 - a)) / oa)
    buf[i + 3] = Math.round(oa * 255)
}

const IVORY = [236, 229, 216], GOLD = [220, 184, 102], PALE = [232, 213, 166], GLINT = [159, 216, 230]
const rnd = mulberry32(SEED)

// ---- starfield: 256x256, wraps at every edge so it tiles without a seam
{
    const S = 256, buf = new Uint8Array(S * S * 4)
    for (let n = 0; n < 150; n++) {
        const x = Math.floor(rnd() * S), y = Math.floor(rnd() * S), big = rnd() < 0.14, col = rnd() < 0.3 ? GOLD : IVORY
        const a = big ? 0.55 + rnd() * 0.3 : 0.25 + rnd() * 0.45
        blend(buf, S, S, x, y, col, a, true)
        if (big) for (const [dx, dy] of [[1, 0], [0, 1], [1, 1]]) blend(buf, S, S, x + dx, y + dy, col, a * 0.7, true)
    }
    // four glints: a soft four-point cross with a bright core
    for (let n = 0; n < 4; n++) {
        const x = Math.floor(rnd() * S), y = Math.floor(rnd() * S), col = n === 0 ? GLINT : PALE
        blend(buf, S, S, x, y, col, 0.95, true)
        for (let d = 1; d <= 4; d++) {
            const a = 0.6 * (1 - d / 5)
            for (const [dx, dy] of [[d, 0], [-d, 0], [0, d], [0, -d]]) blend(buf, S, S, x + dx, y + dy, col, a, true)
        }
        for (const [dx, dy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) blend(buf, S, S, x + dx, y + dy, col, 0.25, true)
    }
    mkdirSync(join(OUT, 'images'), { recursive: true })
    writeFileSync(join(OUT, 'images', 'starfield.png'), png(S, S, buf))
}

// ---- corner bracket: 48x48, an L of two tapering gold arms meeting at a small lozenge; drawn at 4x and box-filtered for anti-aliasing
function corner(flip) {
    const S = 48, SS = 4, W = S * SS, cov = new Float32Array(W * W)
    const inset = 4 * SS, len = 40 * SS
    for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
        let on = false
        // arms: 1.5 px at the vertex, tapering to 0.5 px at the far end
        const along = (u) => (u - inset) / (len - inset)
        if (x >= inset && x <= len) { const t = 1.5 - along(x) * 1.0; on ||= Math.abs(y - inset) <= (t * SS) / 2 }
        if (y >= inset && y <= len) { const t = 1.5 - along(y) * 1.0; on ||= Math.abs(x - inset) <= (t * SS) / 2 }
        // the lozenge on the vertex (half-diagonal 3.5 px) and a dot at each arm's end
        on ||= Math.abs(x - inset) + Math.abs(y - inset) <= 3.5 * SS
        on ||= Math.hypot(x - (len + 2 * SS), y - inset) <= 1.1 * SS || Math.hypot(x - inset, y - (len + 2 * SS)) <= 1.1 * SS
        if (on) cov[y * W + x] = 1
    }
    const buf = new Uint8Array(S * S * 4)
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        let s = 0
        for (let j = 0; j < SS; j++) for (let i = 0; i < SS; i++) s += cov[(y * SS + j) * W + x * SS + i]
        const a = s / (SS * SS)
        const tx = flip ? S - 1 - x : x, ty = flip ? S - 1 - y : y, k = (ty * S + tx) * 4
        buf[k] = GOLD[0]; buf[k + 1] = GOLD[1]; buf[k + 2] = GOLD[2]; buf[k + 3] = Math.round(a * 255)
    }
    return png(S, S, buf)
}
writeFileSync(join(OUT, 'images', 'corner-tl.png'), corner(false))
writeFileSync(join(OUT, 'images', 'corner-br.png'), corner(true))

// ---- chat starfield as CSS: three tile sizes with co-prime periods, a few dots each; a dot is one radial-gradient layer
{
    const r2 = mulberry32(SEED ^ 0x5a5a)
    const layers = [], sizes = []
    for (const [tile, count] of [[211, 6], [157, 5], [293, 6]]) {
        for (let n = 0; n < count; n++) {
            const x = Math.floor(r2() * tile), y = Math.floor(r2() * tile), gold = r2() < 0.3, big = r2() < 0.2
            const a = (big ? 0.7 : 0.4 + r2() * 0.3).toFixed(2), rad = big ? 2.5 : 1.5
            const c = gold ? `rgb(220 184 102 / ${a})` : `rgb(236 229 216 / ${a})`
            layers.push(`radial-gradient(${rad}px ${rad}px at ${x}px ${y}px, ${c}, rgb(236 229 216 / 0))`)
            sizes.push(`${tile}px ${tile}px`)
        }
    }
    writeFileSync(join(OUT, 'chat-starfield.css.txt'), `background-image: ${layers.join(', ')};\nbackground-size: ${sizes.join(', ')};\n`)
}
process.stdout.write('ok\n')
