// Deterministic synthetic fixture for the #1011 Slice 0 copy-probe device rows (N5, f, c).
// Writes fixture.bin and fixture.manifest.json into --out. Plain node, no dependencies.
// The bytes come from a seeded xorshift128 generator, so one (seed, size) pair always yields the
// same file and the same manifest. Nothing is read from a user store; the data is synthetic.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, openSync, writeSync, closeSync, writeFileSync, realpathSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { endianness } from 'node:os'
import { fileURLToPath } from 'node:url'

const CHUNK = 4 * 1024 * 1024
const MIB = 1024 * 1024
// One cycle of the range sizes, repeated until about RANGE_TARGET bytes are covered.
const SIZES = [4096, 65536, 512 * 1024, MIB, 4 * MIB, 4 * MIB + 1, 8 * MIB, 16 * MIB, 32 * MIB]
const RANGE_TARGET = 1024 * MIB
const DEFAULT_SIZE_MIB = 1536
const DEFAULT_SEED = 1011

const USAGE = `Usage: node diag1011-fixture.mjs --out <absolute dir> [--size-mib N] [--seed N]

  --out DIR       absolute directory to write fixture.bin and fixture.manifest.json into.
                  Refused when it lies inside the repository. Created when missing.
  --size-mib N    fixture size in MiB (default ${DEFAULT_SIZE_MIB}).
  --seed N        generator seed, a positive integer below 2^32 (default ${DEFAULT_SEED}).

The manifest is {size, seed, fileSha256, ranges:[{offset,len,sha256}]}. The ranges are
non-overlapping, cycle the sizes 4 KiB, 64 KiB, 512 KiB, 1 MiB, 4 MiB, 4 MiB+1, 8 MiB, 16 MiB,
32 MiB, and cover about 1 GiB (fewer when the file is smaller).`

function fail(message) {
  console.error(`error: ${message}`)
  process.exit(1)
}

function parseArgs(argv) {
  const args = { out: null, sizeMib: DEFAULT_SIZE_MIB, seed: DEFAULT_SEED }
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i]
    if (flag === '--help' || flag === '-h') {
      console.log(USAGE)
      process.exit(0)
    }
    const value = argv[i + 1]
    if (flag === '--out') args.out = value
    else if (flag === '--size-mib') args.sizeMib = Number(value)
    else if (flag === '--seed') args.seed = Number(value)
    else fail(`unknown argument ${flag}\n${USAGE}`)
    i++
  }
  return args
}

// The repository root is the nearest ancestor of this script holding a .git entry (a directory,
// or a file in a worktree).
function repoRoot() {
  let dir = dirname(fileURLToPath(import.meta.url))
  for (;;) {
    if (existsSync(join(dir, '.git'))) return dir
    const parent = dirname(dir)
    if (parent === dir) return null
    dir = parent
  }
}

function isInside(child, parent) {
  const rel = relative(parent, child)
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

// The range plan: contiguous from offset 0, in cycle order, until the target or the file end.
export function planRanges(size) {
  const ranges = []
  let offset = 0
  let covered = 0
  for (let i = 0; covered < RANGE_TARGET; i++) {
    const len = SIZES[i % SIZES.length]
    if (offset + len > size) break
    ranges.push({ offset, len })
    offset += len
    covered += len
  }
  return ranges
}

// xorshift128 over 32-bit words; the seed spreads into the four state words with splitmix-style mixing.
function makeGenerator(seed) {
  let s = seed >>> 0
  const next = () => {
    s = (s + 0x9e3779b9) >>> 0
    let z = s
    z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0
    z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0
    return (z ^ (z >>> 16)) >>> 0
  }
  let x = next() || 1
  let y = next()
  let z = next()
  let w = next()
  return (words) => {
    for (let i = 0; i < words.length; i++) {
      const t = (x ^ (x << 11)) >>> 0
      x = y
      y = z
      z = w
      w = (w ^ (w >>> 19) ^ t ^ (t >>> 8)) >>> 0
      words[i] = w
    }
  }
}

function main() {
  if (endianness() !== 'LE') fail('a little-endian host is required so the bytes are reproducible')
  const args = parseArgs(process.argv.slice(2))
  if (!args.out) fail(`--out is required\n${USAGE}`)
  if (!isAbsolute(args.out)) fail('--out must be an absolute path')
  if (!Number.isInteger(args.sizeMib) || args.sizeMib < 1) fail('--size-mib must be a positive integer')
  if (!Number.isInteger(args.seed) || args.seed < 1 || args.seed > 0xffffffff) fail('--seed must be an integer in 1..4294967295')
  const out = resolve(args.out)
  const root = repoRoot()
  if (root) {
    const rootReal = realpathSync(root)
    // Check the longest existing prefix of the target so a link into the repo is caught too.
    let probe = out
    while (!existsSync(probe)) probe = dirname(probe)
    const probeReal = realpathSync(probe)
    const targetReal = join(probeReal, relative(probe, out))
    if (isInside(out, root) || isInside(targetReal, rootReal)) {
      fail(`--out ${out} lies inside the repository ${root}; choose a directory outside it`)
    }
  }
  mkdirSync(out, { recursive: true })

  const size = args.sizeMib * MIB
  const ranges = planRanges(size).map((r) => ({ ...r, hash: createHash('sha256') }))
  const whole = createHash('sha256')
  const fill = makeGenerator(args.seed)
  const words = new Uint32Array(CHUNK / 4)
  const bytes = Buffer.from(words.buffer)
  const fd = openSync(join(out, 'fixture.bin'), 'w')
  try {
    let pos = 0
    let first = 0
    while (pos < size) {
      const n = Math.min(CHUNK, size - pos)
      fill(words)
      const chunk = bytes.subarray(0, n)
      writeSync(fd, chunk, 0, n)
      whole.update(chunk)
      // Ranges are sorted and non-overlapping, so the first unfinished range is the only start.
      while (first < ranges.length && ranges[first].offset + ranges[first].len <= pos) first++
      for (let i = first; i < ranges.length && ranges[i].offset < pos + n; i++) {
        const from = Math.max(ranges[i].offset, pos)
        const to = Math.min(ranges[i].offset + ranges[i].len, pos + n)
        ranges[i].hash.update(chunk.subarray(from - pos, to - pos))
      }
      pos += n
    }
  } finally {
    closeSync(fd)
  }
  const manifest = {
    size,
    seed: args.seed,
    fileSha256: whole.digest('hex'),
    ranges: ranges.map((r) => ({ offset: r.offset, len: r.len, sha256: r.hash.digest('hex') })),
  }
  writeFileSync(join(out, 'fixture.manifest.json'), JSON.stringify(manifest) + '\n')
  console.log(`wrote ${join(out, 'fixture.bin')} (${size} bytes), ${manifest.ranges.length} ranges, fileSha256 ${manifest.fileSha256}`)
}

main()
