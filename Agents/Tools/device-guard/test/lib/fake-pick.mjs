// Stand-in adb for the adbg pick suites (ADBG_FAKE_ADB_SCRIPT). It answers the guard's pick device command by running the guard's own grep
// needles as JS RegExps over a fixture, and prints exactly what the device shell would print for the statements the guard builds.
// Knobs (environment, all optional):
//   FAKE_CALLS        file that receives every call as one JSON array per line (required)
//   FAKE_PIDS         {"<package>": pid}: a missing package makes pidof exit 1
//   FAKE_ADJ          {"<pid>": adj}: a missing pid reads 900
//   FAKE_ADJ_AFTER    {"dump": n, "adj": {...}}: from the n-th dump call on, FAKE_ADJ is replaced by adj
//   FAKE_PROBE_SEQ    [adj|null, ...]: one entry per picker-probe call (the last repeats); null prints no picker line
//   FAKE_DUMP         fixture path for every dump; FAKE_DUMP_SEQ ["path", ...] gives one fixture per dump call (the last repeats)
//   FAKE_DUMP_EXIT    exit of every uiautomator dump (default 0); FAKE_DUMP_EXIT_SEQ [n, ...] per dump call (the last repeats)
//   FAKE_DUMP_SLEEP_MS  {"<dump index from 1>": ms}: a delay inside that dump call
//   FAKE_RM_FAILED_DUMP n: the n-th dump call prints ADBG-RM-FAILED
//   FAKE_GREP_ERROR   key: that key answers status 2 (FAKE_GREP_ERROR_DUMP n limits it to the n-th dump call)
//   FAKE_DROP_B       key: that key's status is computed as usual but its ADBG-B and ADBG-X lines are not printed (a protocol fault)
//   FAKE_LOG_BREAK    {"dump": n, "path": file}: during the n-th dump call, replace the guard log with a directory (every later log write fails)
//   FAKE_LOG_BREAK_TAP {"tap": n, "path": file}: during the n-th input tap call, replace the guard log with a directory (the guard's write of that tap's exit line fails)
//   FAKE_TAP_EXIT     [n, ...]: the exit code of each `input tap` in order (default 0)
//   FAKE_LOG_INJECT   {"dump": n, "path": file, "line": text}: during the n-th dump call, append one line to the guard log
// A statement or pattern outside the subset the guard uses prints FAKE-UNSUPPORTED and exits 2, so no case passes on a mis-emulated command.
import { appendFileSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
const a = process.argv.slice(2)
appendFileSync(process.env.FAKE_CALLS, JSON.stringify(a) + '\n')
const calls = readFileSync(process.env.FAKE_CALLS, 'utf8').split('\n').filter((l) => l)
const j = a.slice(2).join(' ')
const env = (name, fallback) => (process.env[name] === undefined ? fallback : JSON.parse(process.env[name]))
const dumpIndex = calls.filter((l) => l.includes('uiautomator dump')).length
const pick = (seq, n) => seq[Math.min(n, seq.length) - 1]
const unsupported = () => { process.stdout.write('FAKE-UNSUPPORTED\n'); process.exit(2) }
const pids = env('FAKE_PIDS', {})
let adj = env('FAKE_ADJ', {})
const after = env('FAKE_ADJ_AFTER', null)
if (after && dumpIndex >= after.dump) adj = after.adj
let m
if ((m = j.match(/^shell pidof (\S+)$/))) {
  if (pids[m[1]] === undefined) process.exit(1)
  process.stdout.write(String(pids[m[1]]))
} else if ((m = j.match(/^shell cat \/proc\/(\d+)\/oom_score_adj$/))) {
  process.stdout.write(String(adj[m[1]] ?? 900))
} else if (a[2] === 'shell' && /^for p in \$\(pidof /.test(a[3] ?? '')) {
  const probeIndex = calls.filter((l) => l.includes('for p in $(pidof')).length
  const seq = env('FAKE_PROBE_SEQ', [null])
  const v = pick(seq, probeIndex)
  process.stdout.write((v === null ? '' : `ADBG-PICKER 5151 ${v}\n`) + 'ADBG-PROBE-END\n')
} else if (a[2] === 'shell' && a[3] === 'input' && a[4] === 'tap') {
  const tapIndex = calls.filter((l) => l.includes('"input","tap"')).length
  const breakTap = env('FAKE_LOG_BREAK_TAP', null)
  if (breakTap && breakTap.tap === tapIndex) { rmSync(breakTap.path); mkdirSync(breakTap.path) }
  process.exit(Number(env('FAKE_TAP_EXIT', [0])[tapIndex - 1] ?? 0))
} else if (a[2] === 'shell' && /^uiautomator dump /.test(a[3] ?? '') && a[3].includes('ADBG-DUMP')) {
  const sleeps = env('FAKE_DUMP_SLEEP_MS', {})
  if (sleeps[String(dumpIndex)]) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, sleeps[String(dumpIndex)])
  const inject = env('FAKE_LOG_INJECT', null)
  if (inject && inject.dump === dumpIndex) appendFileSync(inject.path, inject.line + '\n')
  const breakLog = env('FAKE_LOG_BREAK', null)
  if (breakLog && breakLog.dump === dumpIndex) { rmSync(breakLog.path); mkdirSync(breakLog.path) }
  const exitSeq = env('FAKE_DUMP_EXIT_SEQ', null)
  const ex = exitSeq ? pick(exitSeq, dumpIndex) : Number(process.env.FAKE_DUMP_EXIT ?? '0')
  const fixtures = env('FAKE_DUMP_SEQ', null)
  const fixture = fixtures ? pick(fixtures, dumpIndex) : process.env.FAKE_DUMP
  const script = a[3]
  const head = script.match(/^uiautomator dump (\S+) >\/dev\/null 2>&1; d=\$\?; if \[ \$d -eq 0 \]; then (.*); fi; rm -f \S+; \[ -e \S+ \] && echo ADBG-RM-FAILED; echo ADBG-DUMP=\$d$/)
  if (!head) unsupported()
  const P = "((?:[^']|'\\\\'')*)"
  const D = '\\S+'
  const legacy = `grep -o '${P}' ${D} 2>/dev/null \\| head -n 2 \\| grep -o 'bounds="\\[\\^"\\]\\*"'`
  const stmt = new RegExp([
    `if grep -q '${P}' ${D} 2>/dev/null; then grep -o '${P}' ${D} 2>/dev/null \\| head -n 2 \\| grep -o 'bounds="\\[\\^"\\]\\*"'; else echo ADBG-NO-SAVE-FIELD; fi`,
    legacy,
    `grep -q '${P}' ${D}; echo "ADBG-G ([a-z0-9]+) \\$\\?"`,
    `L=\\$\\(grep -o '${P}' ${D}\\); echo "ADBG-G ([a-z0-9]+) \\$\\?"; printf '%s\\\\n' "\\$L" \\| sed '(.*?)'`,
  ].map((x) => `(?:${x})`).join('|'), 'g')
  // BRE subset: \. \[ \] [^>]* [^"]* [0-9]* [123] [a-z.]* and '\'' for a quote; any other special character is unsupported.
  const toRe = (p) => {
    const q = p.replace(/'\\''/g, "'")
    const rest = q.replace(/\[\^>\]|\[\^"\]|\[0-9\]|\[123\]|\[a-z\.\]|\\\.|\\\[|\\\]|\*/g, '')
    if (!/^[A-Za-z0-9_:\/="\- ,<>'&;\u0080-￿]*$/.test(rest)) unsupported()
    return new RegExp(q, 'g')
  }
  const xml = readFileSync(fixture, 'utf8')
  const hits = (p) => xml.match(toRe(p)) ?? []
  const grepError = process.env.FAKE_GREP_ERROR
  const errorHere = (key) => grepError === key && (process.env.FAKE_GREP_ERROR_DUMP === undefined || Number(process.env.FAKE_GREP_ERROR_DUMP) === dumpIndex)
  const bounds = (h) => h.match(/bounds="[^"]*"/)[0]
  let out = ''
  if (ex === 0) {
    const body = head[2]
    let consumed = 0
    for (const s of body.matchAll(stmt)) {
      consumed += s[0].length
      if (s[1] !== undefined) {
        // save-proof form: the proof grep decides between the bounds grep and the marker
        if (!toRe(s[1]).test(xml)) out += 'ADBG-NO-SAVE-FIELD\n'
        else for (const h of hits(s[2]).slice(0, 2)) out += bounds(h) + '\n'
      } else if (s[3] !== undefined) {
        for (const h of hits(s[3]).slice(0, 2)) out += bounds(h) + '\n'
      } else if (s[4] !== undefined) {
        out += `ADBG-G ${s[5]} ${errorHere(s[5]) ? 2 : toRe(s[4]).test(xml) ? 0 : 1}\n`
      } else {
        const key = s[7]
        const found = errorHere(key) ? [] : hits(s[6])
        out += `ADBG-G ${key} ${errorHere(key) ? 2 : found.length ? 0 : 1}\n`
        if (!found.length) out += '\n'
        for (const h of process.env.FAKE_DROP_B === key ? [] : found) {
          if (s[8] === 's/.*\\(bounds="[^"]*"\\)$/ADBG-B ' + key + ' \\1/') out += `ADBG-B ${key} ${h.match(/bounds="[^"]*"/g).pop()}\n`
          else if (s[8] === 's/^text="\\(.*\\)" resource-id="[^"]*"$/ADBG-X ' + key + ' \\1/') out += `ADBG-X ${key} ${h.match(/^text="(.*)" resource-id="[^"]*"$/)[1]}\n`
          else unsupported()
        }
      }
    }
    // Everything between the matched statements must be a separator.
    if (body.replace(stmt, '').replace(/[; ]/g, '') !== '') unsupported()
  }
  if (Number(process.env.FAKE_RM_FAILED_DUMP ?? '0') === dumpIndex) out += 'ADBG-RM-FAILED\n'
  process.stdout.write(out + 'ADBG-DUMP=' + ex + '\n')
}
process.exit(0)
