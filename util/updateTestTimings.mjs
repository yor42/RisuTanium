// Rewrites util/testTimings.json from CI unit-test job logs. Needed only when the shards drift apart: a stale or missing
// entry costs balance, never coverage.
//
//   gh api --allow-escape-sequences repos/yor42/RisuTanium/actions/jobs/<shard job id>/logs > shard1.log   (each shard)
//   node util/updateTestTimings.mjs shard1.log shard2.log ...
import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

// Files faster than this are left out: they weigh little and listing them would churn the file.
const MIN_SECONDS = 10
// Setup seconds per file on a fast runner. Runners differ by half again, so each log is scaled to this before averaging.
const REFERENCE_SETUP_SECONDS = 0.38

const ANSI = /\x1b\[[0-9;]*m/g
const FILE_LINE = /(?:✓|❯|×) (\S+\.(?:test|spec)\.\S+) \(\d+ tests?[^)]*\)(?: (\d+)ms)?\s*$/
const SETUP_TOTAL = /Duration\s+[\d.]+m?s \(.*?setup ([\d.]+)(m?s)/

export function timingsFromLogs(logs) {
  const seen = new Map()
  for (const text of logs) {
    const lines = text.replace(ANSI, '').split(/\r?\n/)
    const files = new Map()
    for (const line of lines) {
      const match = FILE_LINE.exec(line)
      if (match) files.set(match[1], Number(match[2] ?? 0) / 1000)
    }
    const setup = lines.map((line) => SETUP_TOTAL.exec(line)).find(Boolean)
    if (!setup || files.size === 0) throw new Error('a log has no file durations or no vitest summary line')
    const speed = (Number(setup[1]) / (setup[2] === 'ms' ? 1000 : 1) / files.size) / REFERENCE_SETUP_SECONDS
    for (const [file, seconds] of files) seen.set(file, [...(seen.get(file) ?? []), seconds / speed])
  }
  const timings = {}
  for (const file of [...seen.keys()].sort()) {
    const values = seen.get(file)
    const mean = values.reduce((sum, value) => sum + value, 0) / values.length
    if (mean >= MIN_SECONDS) timings[file] = Math.round(mean)
  }
  return timings
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const timings = timingsFromLogs(process.argv.slice(2).map((path) => readFileSync(path, 'utf8')))
  writeFileSync(new URL('./testTimings.json', import.meta.url), `${JSON.stringify(timings, null, 2)}\n`)
  console.log(`wrote ${Object.keys(timings).length} entries`)
}
