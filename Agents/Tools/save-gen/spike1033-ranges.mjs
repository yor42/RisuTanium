// DIAG-1033 (claude/1033-spike only, throwaway). Scans a generated .bin (entries of: u32 LE name length, name,
// u32 LE data length, body) and prints {entries, assetEntries, totalBytes, ranges:[{offset,len}]}: the first 4000
// entries whose body is 60 to 120 KiB, offset = the body's offset.
//   node Agents/Tools/save-gen/spike1033-ranges.mjs <file.bin> > ranges.json
import fs from 'node:fs'

const KIB = 1024
const LIMIT = 4000
const file = process.argv[2]
if (!file) {
  console.error('usage: spike1033-ranges.mjs <file.bin>')
  process.exit(2)
}

const fd = fs.openSync(file, 'r')
const size = fs.fstatSync(fd).size
const small = Buffer.alloc(4)
const nameBuf = Buffer.alloc(65536)
let pos = 0
let entries = 0
let assetEntries = 0
const ranges = []

const readAt = (buf, length, at) => {
  const n = fs.readSync(fd, buf, 0, length, at)
  if (n !== length) throw new Error(`short read at ${at}: wanted ${length}, got ${n}`)
}

try {
  while (pos < size) {
    readAt(small, 4, pos)
    const nameLen = small.readUInt32LE(0)
    if (nameLen > nameBuf.length) throw new Error(`name of ${nameLen} bytes at ${pos}`)
    readAt(nameBuf, nameLen, pos + 4)
    const name = nameBuf.toString('utf8', 0, nameLen)
    readAt(small, 4, pos + 4 + nameLen)
    const dataLen = small.readUInt32LE(0)
    const bodyOffset = pos + 4 + nameLen + 4
    if (bodyOffset + dataLen > size) throw new Error(`entry at ${pos} runs past the end`)
    entries++
    const isAsset = !name.startsWith('coldstorage_') && name !== 'database.risudat'
    if (isAsset) {
      assetEntries++
      if (ranges.length < LIMIT && dataLen >= 60 * KIB && dataLen <= 120 * KIB) {
        ranges.push({ offset: bodyOffset, len: dataLen })
      }
    }
    pos = bodyOffset + dataLen
  }
} finally {
  fs.closeSync(fd)
}

const totalBytes = ranges.reduce((sum, r) => sum + r.len, 0)
console.log(JSON.stringify({ entries, assetEntries, fileBytes: size, totalBytes, ranges }))
