import { describe, expect, it } from 'vitest'
import { splitIntoShards } from './testShards.mjs'
import { timingsFromLogs } from './updateTestTimings.mjs'

const paths = Array.from({ length: 40 }, (_, i) => `src/f${i}.test.ts`)

describe('splitIntoShards', () => {
  it('puts every file in exactly one shard, timed or not', () => {
    const shards = splitIntoShards(paths, 6, { 'src/f3.test.ts': 200, 'src/gone.test.ts': 90 })
    expect(shards).toHaveLength(6)
    expect(shards.flat().sort()).toEqual([...paths].sort())
  })

  it('does not depend on the order the files were found in', () => {
    const timings = { 'src/f1.test.ts': 30, 'src/f2.test.ts': 30 }
    expect(splitIntoShards([...paths].reverse(), 6, timings)).toEqual(splitIntoShards(paths, 6, timings))
  })

  it('spreads the slow files over different shards', () => {
    const timings = { 'src/f0.test.ts': 100, 'src/f1.test.ts': 100, 'src/f2.test.ts': 100 }
    const slowPerShard = splitIntoShards(paths, 3, timings).map((shard) => shard.filter((path) => path in timings).length)
    expect(slowPerShard).toEqual([1, 1, 1])
  })
})

describe('timingsFromLogs', () => {
  const log = (scale) =>
    [
      ` 2026-01-01T00:00:00Z  \x1b[32m✓\x1b[39m src/slow.test.ts \x1b[2m(2 tests)\x1b[22m ${20000 * scale}ms`,
      ' ✓ src/quick.test.ts (1 test) 12ms',
      ` Duration  60s (transform 1s, setup ${0.76 * scale}s, import 1s, tests 20s, environment 1s)`,
    ].join('\n')

  it('keeps slow files only, scaled to the speed of the runner', () => {
    expect(timingsFromLogs([log(1)])).toEqual({ 'src/slow.test.ts': 20 })
    expect(timingsFromLogs([log(2)])).toEqual({ 'src/slow.test.ts': 20 })
  })

  it('refuses a log without a summary', () => {
    expect(() => timingsFromLogs([' ✓ src/a.test.ts (1 test) 5ms'])).toThrow()
  })
})
