// node release-absence.mjs <path-to-libalib.so> --expect release|measure
// Scans the bytes of a native library for the strings only a measurement build carries.
//   release: every measure marker must have ZERO hits and the production controls must be present.
//   measure: every measure marker must be present and the controls too.
// Exit 0 when the expectation holds, 1 when it does not, 2 on a usage error. One line per marker.
// Arm markers end in ';' so that no marker is a prefix of another: `h` is told from `hc`, `s` from `step1`.
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

/** Strings a release build must not contain (each is a bare substring, so a prefix of a longer arm marker also fails a release build). */
export const ABSENT_IN_RELEASE = [
  'put_status',
  'dirSync',
  'windowsClosed',
  'risu-measure-tmp',
  'risu-bakeoff-arm-step1',
  'risu-bakeoff-arm-step2',
  'risu-bakeoff-arm-h',
  'risu-bakeoff-arm-hc',
  'risu-bakeoff-arm-p',
  'risu-bakeoff-arm-s',
  'risu-measure-put-step1',
  'risu-measure-put-step2',
  'measure_bakeoff_run',
  'measure_put_step1',
  'measure_put_step2',
  'measure_stage_status',
  'measure_restore_log_write',
  'risu-e3',
]

/** What a measurement build must contain: as above, with the arm markers in their ';'-terminated form. */
export const PRESENT_IN_MEASURE = [
  'put_status',
  'dirSync',
  'windowsClosed',
  'risu-measure-tmp',
  'risu-bakeoff-arm-step1;',
  'risu-bakeoff-arm-step2;',
  'risu-bakeoff-arm-h;',
  'risu-bakeoff-arm-hc;',
  'risu-bakeoff-arm-p;',
  'risu-bakeoff-arm-s;',
  'risu-measure-put-step1',
  'risu-measure-put-step2',
  'measure_bakeoff_run',
  'measure_put_step1',
  'measure_put_step2',
  'measure_stage_status',
  'measure_restore_log_write',
  'risu-e3',
]

/** Production commands and JNI exports every Android build carries (the binary stage ships in release, #1709); they prove the scan reads a real library. */
export const CONTROLS = ['write_chunk', 'put_store2_units_b64', 'stage_commit_chunk', 'stage_commit_assets_batch', 'stage_commit_store2_units', 'NativeStreams_stageChunk', 'NativeStreams_stageAvailable']

/** Number of (possibly overlapping) occurrences of `needle` in `bytes`. */
export function countHits(bytes, needle) {
  const pattern = Buffer.from(needle, 'latin1')
  let hits = 0
  let at = bytes.indexOf(pattern)
  while (at !== -1) {
    hits++
    at = bytes.indexOf(pattern, at + 1)
  }
  return hits
}

/** Checks `bytes` against `expect` ('release' or 'measure'); returns { ok, lines }. */
export function scan(bytes, expect) {
  if (expect !== 'release' && expect !== 'measure') throw new Error(`--expect must be release or measure, got ${expect}`)
  const lines = []
  let ok = true
  const list = expect === 'release' ? ABSENT_IN_RELEASE : PRESENT_IN_MEASURE
  for (const marker of list) {
    const hits = countHits(bytes, marker)
    const good = expect === 'release' ? hits === 0 : hits > 0
    if (!good) ok = false
    lines.push(`${good ? 'PASS' : 'FAIL'} ${marker} hits=${hits} expected=${expect === 'release' ? 'absent' : 'present'}`)
  }
  for (const marker of CONTROLS) {
    const hits = countHits(bytes, marker)
    const good = hits > 0
    if (!good) ok = false
    lines.push(`${good ? 'PASS' : 'FAIL'} ${marker} hits=${hits} expected=present (control)`)
  }
  return { ok, lines }
}

function main(argv) {
  const file = argv.find((arg, at) => !arg.startsWith('--') && argv[at - 1] !== '--expect')
  const at = argv.indexOf('--expect')
  const expect = at === -1 ? undefined : argv[at + 1]
  if (!file || (expect !== 'release' && expect !== 'measure')) {
    console.error('usage: node release-absence.mjs <path-to-libalib.so> --expect release|measure')
    return 2
  }
  const { ok, lines } = scan(readFileSync(file), expect)
  for (const line of lines) console.log(line)
  console.log(ok ? `OK ${expect}` : `FAILED ${expect}`)
  return ok ? 0 : 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2))
}
