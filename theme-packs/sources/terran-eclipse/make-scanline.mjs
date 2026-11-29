// Writes a 4x4 RGBA PNG: three transparent rows, then one row of white at alpha 10/255. Own asset, generated here; no input image.
import { writeFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'

const W = 4, H = 4
const raw = Buffer.alloc(H * (1 + W * 4))
for (let y = 0; y < H; y++) {
    raw[y * (1 + W * 4)] = 0 // filter: none
    for (let x = 0; x < W; x++) {
        const o = y * (1 + W * 4) + 1 + x * 4
        raw[o] = 255; raw[o + 1] = 255; raw[o + 2] = 255
        raw[o + 3] = y === H - 1 ? 10 : 0
    }
}
const table = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0 })
const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = table[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length)
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data])
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(td))
    return Buffer.concat([len, td, c])
}
const ihdr = Buffer.alloc(13)
ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))])
writeFileSync(process.argv[2], png)
console.log(`wrote ${png.length} bytes`)
