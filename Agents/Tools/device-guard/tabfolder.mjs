// tabfolder.mjs - the `tabfolder measure` verb of adbg.mjs (#2928, layer A): a read-only measuring tool for the folder checks on one personal
// tablet, rehearsed on the two spare Note 9s. adbg.mjs loads this file inside the tabfolder dispatch only, so no other verb depends on it.
//
//   node adbg.mjs tabfolder measure <begin|prepare|read|stop-app|finish> --serial <exact> --log <file> --lease <id> --token <token>
//     [--screen <word>]           `read` only, required there
//     [--expect-sha256 <64 hex>]  `prepare` only, required there
//
// Rules this file holds:
//   - No text from a screen leaves the device. The device prints only `TF <key> <word or number or hash>` lines, plus, on a dump screen, a
//     layout in which every value that is not provably a layout value was replaced by one class letter before it left the device.
//   - The serial alone picks a row of the frozen table. No option, variable, file or log can choose or change a row, a package or a path.
//   - The host accepts a reply only when every line is one it knows; otherwise it saves and prints nothing and logs only the byte count.
//   - adb error text, device script text and the token are never printed or logged.
//   - The steps send no key, touch, intent or setting. In shared storage they write one marker file with a random name made on the device.
//
// Exit codes: 0 done; 2 usage; 4 folder, model, toolbox or redactor self-test failed, or adb failed; 85 a file could not be removed, or
// `finish` could not reach the device; 87 hold missing or foreign, `prepare` missing, or an undo is still owed (the tablet lock also ends
// after 60 minutes; a Note 9 hold follows its lease); 88 (raised by adbg.mjs) the Wi-Fi window record of a Note 9 cannot be read, or, on any
// row, the lease controller cannot be loaded; 90 device output not understood; 93 wrong thing in front, or a screen reader is on, with no
// dump taken and nothing stopped; 95 and 97 serial refused.
// Tests: test/tabfolder-m0.test.mjs.
//
// The other steps (`STEP_NAMES`) are layer B, the checks inside that one folder. Their rules and exit codes are at the layer B part below; the
// rules above hold for `measure` only. Tests: test/tabfolder.test.mjs.
import { spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const APP = 'io.github.yor42.risutanium.measure'
export const ACT = 'io.github.yor42.risutanium.MainActivity'
export const APP_LABEL = 'RisuTanium Measure'
export const FOLDER = 'RisuSafSelftest'

const deepFreeze = (o) => { for (const v of Object.values(o)) if (v !== null && typeof v === 'object') deepFreeze(v); return Object.freeze(o) }

export const PATHS = deepFreeze({
  dir: `/sdcard/${FOLDER}`,
  real: `/storage/emulated/0/${FOLDER}`,
  // Layer B keeps its ownership record and its debt here; M0 only looks whether a debt exists.
  priv: '/data/local/tmp/adbg-tf',
  m0: '/data/local/tmp/adbg-tf-m0',
  proc: '/proc',
})

export const ROWS = deepFreeze({
  R54WA00L3WH: { model: 'SM-X916N', hold: 'pc-lock' },
  '29f3cde9193f7ece': { model: 'SM-N960N', hold: 'note9' },
  '2ac80128013f7ece': { model: 'SM-N960N', hold: 'note9' },
})
const EMULATOR = 'emulator-5580'
export const rowFor = (serial) => Object.hasOwn(ROWS, serial) ? ROWS[serial] : null
export function checkSerial(serial, die) {
  if (rowFor(serial) !== null) return
  die(serial === EMULATOR ? 97 : 95, `tabfolder refuses serial ${serial}: only the exact serials of its own table run it`)
}

export const WORD_SCREENS = Object.freeze(['dark', 'locked', 'home', 'shade', 'app', 'popup', 'split'])
export const DUMP_SCREENS = Object.freeze(['import-as-is', 'save-as-is', 'tree', 'allow', 'import-again', 'save-again', 'import-after-pick', 'save-after-pick'])
// On these a focus that reads `other` is expected: the screen is off, locked or covered by the panel.
const OTHER_IS_EXPECTED = new Set(['dark', 'locked', 'shade'])

const PICKERS = Object.freeze({
  'com.google.android.documentsui': 'gdocs',
  'com.android.documentsui': 'adocs',
  'com.sec.android.app.myfiles': 'myfiles',
  android: 'chooser',
  'com.android.intentresolver': 'chooser',
})
export const DUMP_PACKAGES = Object.freeze([...Object.keys(PICKERS), 'com.google.android.permissioncontroller', 'com.android.permissioncontroller', APP])
export const ATTR_NAMES = Object.freeze(['index', 'text', 'resource-id', 'class', 'package', 'content-desc', 'hint', 'checkable', 'checked', 'clickable',
  'enabled', 'focusable', 'focused', 'scrollable', 'long-clickable', 'password', 'selected', 'visible-to-user', 'bounds', 'drawing-order',
  'display-id', 'rotation', 'NAF'])
const NUMBER_ATTRS = Object.freeze(['index', 'rotation', 'drawing-order', 'display-id'])
const TEXT_ATTRS = Object.freeze(['text', 'content-desc', 'hint'])

export const SELFTEST_MARKER = '0123456789abcdef-m0.txt'
export const TOOL_COUNT = 14

// ---- device script parts ----
// One single-quoted shell word holding the text exactly.
const shq = (s) => `'${s.replace(/'/g, `'\\''`)}'`
const sha256 = (data) => createHash('sha256').update(data).digest('hex')
const HEX16 = '[0-9a-f]'.repeat(16)

// Pass 1 of the redaction, one tag per record. A value stays only when it matches its own rule; anything else becomes one class letter.
// A structure the program does not know ends it with a non-zero status, and then nothing of the dump leaves the device.
const REDACT_AWK = String.raw`function letter(v,   c, f, l) {
  if (v == "") return "E"
  if (v == FN) return "F"
  if (v == MK) return "N"
  if (v == LB) return "L"
  if (v ~ /^local-[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]\.(bin|rtb)$/) return "S"
  if (index(v, MK)) return "K"
  c = tolower(v); f = index(c, tolower(FN)); l = index(v, LB)
  if (f && l) return "B"
  if (f) return "C"
  if (l) return "M"
  return "T"
}
function listed(p) { return !index(p, "|") && index(PK, "|" p "|") }
function stop() { bad = 1; exit 3 }
BEGIN { RS = "<"; ORS = ""; split(NAMES, names, " "); for (i in names) known[names[i]] = 1 }
NR == 1 { if ($0 != "") stop(); next }
done { stop() }
NR == 2 && /^\?xml / {
  s = $0; sub(/[\r\n]+$/, "", s)
  if (s !~ /^\?xml version=['"]1\.0['"] encoding=['"]UTF-8['"] standalone=['"]yes['"] \?>$/) stop()
  print "<" s "\n"; next
}
/^\/node>$/ { if (open < 1) stop(); open--; print "</node>\n"; next }
/^\/hierarchy>[\r\n]*$/ { if (!hier || open) stop(); print "</hierarchy>\n"; done = 1; next }
{
  s = $0
  if (s ~ /^node /) { t = "node"; s = substr(s, 5); if (!hier) stop() }
  else if (s ~ /^hierarchy[ >]/) { t = "hierarchy"; s = substr(s, 10); if (hier) stop(); hier = 1 }
  else stop()
  o = "<" t; pk = 0
  while (match(s, /^ [A-Za-z][A-Za-z-]*=/)) {
    a = substr(s, 2, RLENGTH - 2); s = substr(s, RLENGTH + 1); q = substr(s, 1, 1)
    if (q != "\"" && q != "\047") stop()
    s = substr(s, 2); e = index(s, q); if (!e) stop()
    v = substr(s, 1, e - 1); s = substr(s, e + 1)
    if (!(a in known)) a = "x-attr"
    k = 0
    if (a == "package") { pk++; if (!listed(v)) stop(); k = 1 }
    else if (a == "class") { if (v ~ /^(android|androidx|com\.android|com\.google\.android|com\.samsung|com\.sec)\.[A-Za-z0-9_.$]+$/ && length(v) <= 120) k = 1 }
    else if (a == "resource-id") { p = index(v, ":id/"); if (p && listed(substr(v, 1, p - 1)) && substr(v, p + 4) ~ /^[A-Za-z0-9_]+$/ && length(v) <= 120) k = 1 }
    else if (a == "bounds") { if (v ~ /^\[-?[0-9]+,-?[0-9]+\]\[-?[0-9]+,-?[0-9]+\]$/ && length(v) <= 40) k = 1 }
    else if (a == "index" || a == "rotation" || a == "drawing-order" || a == "display-id") { if (v ~ /^[0-9]+$/ && length(v) <= 6) k = 1 }
    else if (a != "text" && a != "content-desc" && a != "hint") { if (v == "true" || v == "false") k = 1 }
    if (!k) v = letter(v)
    o = o " " a "=" q v q
  }
  if (s != ">" && s != " />" && s != "/>") stop()
  if (t == "node") { if (pk != 1) stop(); if (s == ">") open++ }
  else if (s != ">") stop()
  print o s "\n"
}
END { if (bad) exit 3; if (!done || open) exit 4 }`

// Pass 2, a second program: the closed grammar of a redacted line. It knows nothing of how pass 1 works.
function lineGrammar() {
  const quoted = (value) => `("(${value})"|'(${value})')`
  const dots = (s) => s.replace(/\./g, '\\.')
  const letter = '[EFCNKLMBST]'
  const attr = (names, value) => `(${names.join('|')})=${quoted(value)}`
  const flags = ATTR_NAMES.filter((n) => !['package', 'class', 'resource-id', 'bounds', ...NUMBER_ATTRS, ...TEXT_ATTRS].includes(n))
  const pkgs = DUMP_PACKAGES.map(dots).join('|')
  const attrs = [
    attr(TEXT_ATTRS, letter),
    attr(['package'], pkgs),
    attr(['class'], `${letter}|(android|androidx|com\\.android|com\\.google\\.android|com\\.samsung|com\\.sec)\\.[A-Za-z0-9_.$]+`),
    attr(['resource-id'], `${letter}|(${pkgs}):id/[A-Za-z0-9_]+`),
    attr(['bounds'], `${letter}|\\[-?[0-9]+,-?[0-9]+\\]\\[-?[0-9]+,-?[0-9]+\\]`),
    attr(NUMBER_ATTRS, `${letter}|[0-9]+`),
    attr([...flags, 'x-attr'], `${letter}|true|false`),
  ].join('|')
  return [
    `^<\\?xml version=['"]1\\.0['"] encoding=['"]UTF-8['"] standalone=['"]yes['"] \\?>$`,
    `^<hierarchy( (${attrs}))*>$`,
    `^<node( (${attrs}))*( ?/)?>$`,
    `^</(node|hierarchy)>$`,
  ].join('|')
}

// A dump of invented text that holds every trap the redactor must survive; the device result is compared with one constant hash.
export function selfTestDump() {
  const head = `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0">`
  const node = (attrs, tail = ' />') => `<node ${attrs}${tail}`
  const body = node(`index="0" text="Tom &amp; &quot;J&quot; > ${FOLDER}" resource-id="bare-id" class="evil.Name" package="android" content-desc="${APP_LABEL}" x-secret="NAME" hint="local-12345678.bin" bounds="[0,0][10,10]"`, '>')
    + node(`text='say "hi"' resource-id="com.foreign:id/a" class="android.widget.TextView" package="${APP}" checkable="yes"`)
    + node(`text="${SELFTEST_MARKER}" content-desc="a ${SELFTEST_MARKER} b" hint="${APP_LABEL} ${FOLDER.toLowerCase()}" package="com.android.documentsui" NAF="true"`)
    + '</node>'
  // Korean text and two bytes that are no UTF-8, inside one attribute.
  const korean = Buffer.concat([Buffer.from('<node text="'), Buffer.from([0xed, 0x95, 0x9c, 0xea, 0xb8, 0x80, 0xff, 0xfe]), Buffer.from('" package="android" />')])
  return Buffer.concat([Buffer.from(head + body), korean, Buffer.from('</hierarchy>')])
}
export const SELFTEST_SHA256 = '30fc7915771cd01a1b7d9417c968d2ea9cb8af78452cd6087ed12985f00b6824'

// Pass 1 as one device command; `marker` is a shell word holding the marker name.
export const redactCommand = (input, output, marker) => `LC_ALL=C awk -v FN=${shq(FOLDER)} -v MK=${marker} -v LB=${shq(APP_LABEL)} -v PK=${shq(`|${DUMP_PACKAGES.join('|')}|`)} -v NAMES=${shq(ATTR_NAMES.join(' '))} ${shq(REDACT_AWK)} ${input} > ${output}`

const header = () => `exec 2>/dev/null
umask 077
LC_ALL=C; export LC_ALL
NL='
'
OUT=''
say() { OUT="\${OUT}TF $1 $2\${NL}"; }
finish_out() { printf '%s' "$OUT"; echo 'TF end'; }
`

const modelCheck = (row) => `if [ "$(getprop ro.product.model)" = ${shq(row.model)} ]; then say model ok; else say model other; finish_out; exit 0; fi
`

// An interrupted run can leave a dump file, so every script after `prepare` removes both before anything else. `then` runs after a failure.
const leftover = (paths, then = 'finish_out; exit 0; ') => {
  const files = ['raw.xml', 'red.xml'].map((name) => `${shq(paths.m0)}/${name}`)
  return `rm -f ${files.join(' ')}
if ${files.map((f) => `[ -e ${f} ]`).join(' || ')}; then say rm failed; ${then}fi
`
}

// The hold of a `prepare` that ran to its end. Nothing is read from the screen without it.
const holdCheck = (paths, hold) => `if [ -f ${shq(paths.m0)}/ready ] && [ "$(cat ${shq(paths.m0)}/ready)" = ${shq(hold)} ]; then say hold ok; else say hold other; finish_out; exit 0; fi
`

// Sets mk, mh and mhold from the marker record; rec is none, bad or ok. The name is used on the device only.
const recordRead = (paths) => `rec=none; mk=''; mh=''; mhold=''
if [ -f ${shq(paths.m0)}/marker ]; then
  rec=bad; read -r mk mh mhold < ${shq(paths.m0)}/marker
  case $mk in ${HEX16}-m0.txt) case $mh in *[!0-9a-f]*|'') ;; *) rec=ok ;; esac ;; esac
fi
`

const folderFns = (paths) => {
  const d = shq(paths.dir)
  return `proof() {
  if [ -h ${d} ]; then echo link; elif [ ! -e ${d} ]; then echo missing; elif [ ! -d ${d} ]; then echo file
  elif [ ! -r ${d} ] || [ "$(cd ${d} && pwd -P)" != ${shq(paths.real)} ]; then echo path; else echo ok; fi
}
entries() {
  n=0
  for f in ${d}/* ${d}/.[!.]* ${d}/..?*; do
    if [ -e "$f" ] || [ -h "$f" ]; then n=$((n+1)); fi
  done
  echo $n
}
sum() { s=$(sha256sum "$1"); echo "\${s%% *}"; }
`
}

// Removes the recorded marker only when it is still the file that was recorded.
const markerClear = (paths) => `clear_marker() {
  if [ $rec = none ]; then echo none; return; fi
  if [ $rec = bad ]; then echo badrec; return; fi
  w=$(proof)
  if [ $w = missing ]; then echo gone; return; fi
  if [ $w != ok ]; then echo folder; return; fi
  f=${shq(paths.dir)}/$mk
  if [ ! -e "$f" ] && [ ! -h "$f" ]; then echo gone; return; fi
  if [ -f "$f" ] && [ ! -h "$f" ] && [ "$(sum "$f")" = "$mh" ]; then
    rm -f "$f"
    if [ -e "$f" ]; then echo failed; else echo removed; fi
  else echo changed; fi
}
`

export function probeScript(row, paths) {
  const debt = `${shq(paths.priv)}/debt`
  return header() + leftover(paths)
    + `if [ -e ${debt} ] || [ -h ${debt} ]; then say debt yes; else say debt no; fi
`
    + modelCheck(row)
    + `p=$(pm path ${APP})
case $p in
  '') say build absent ;;
  *"$NL"*) say build split ;;
  package:*/base.apk)
    s=$(sha256sum "\${p#package:}"); h=\${s%% *}
    case $h in *[!0-9a-f]*|'') say build absent ;; *) say build "$h" ;; esac ;;
  *) say build split ;;
esac
finish_out
`
}

// One result per primitive the later commands rely on. Check 7 compares the match itself, so it needs `grep -a`: without it the device's
// grep answers a file with invalid bytes with a notice instead of the match. The socket count needs only the number of matches.
function toolboxScript(paths) {
  const m = shq(paths.m0)
  const bytes = Buffer.from([0x61, 0x22, 0xed, 0x95, 0x9c, 0xff, 0xfe, 0x22, 0x62, 0x0a]).toString('base64')
  return `t() { if [ "$2" = "$3" ]; then say tool$1 ok; else say tool$1 bad; TOOLS=bad; fi; }
TOOLS=ok
T=${m}/fx
printf '%s\\n' 'x x' > $T
t 1 "$(grep -o 'x' $T | wc -l | tr -d ' ')" 2
grep -q x $T; a=$?; grep -q zz $T; b=$?; grep -q x $T.none; c=$?
t 2 "$a$b$c" 012
printf '%s\\n' 'resource-id="a.b:id/c" bounds="[1,2][3,4]"' > $T
t 3 "$(grep -o 'resource-id="a\\.b:id/c" bounds="\\[[0-9]*,[0-9]*\\]' $T)" 'resource-id="a.b:id/c" bounds="[1,2]'
t 4 "$(sed 's/.*\\(bounds="[^"]*"\\)$/B \\1/' $T)" 'B bounds="[1,2][3,4]"'
printf '%s\\n' 'text="q" resource-id="r"' > $T
t 5 "$(sed 's/^text="\\(.*\\)" resource-id="[^"]*"$/X \\1/' $T)" 'X q'
printf '%s\\n' "text='A \\"b\\"' z" > $T
t 6 "$(grep -o "text='[^']*'" $T)" "text='A \\"b\\"'"
echo ${bytes} | base64 -d > $T
t 7 "$(grep -a -o '"[^"]*"' $T | wc -c | tr -d ' ')" 8
printf '%s' 'a<b<c' > $T
t 8 "$(awk 'BEGIN{RS="<"}{n++}END{print n}' $T)" 3
t 9 "$(sh -c 'trap "echo a" EXIT; exit 0')" a
t 10 "$(sh -c 'trap "echo b" EXIT; trap "exit 5" TERM; kill -TERM $$; echo no')" b
case $(umask) in *077) t 11 y y ;; *) t 11 n y ;; esac
timeout 5 sh -c 'exit 7'
t 12 "$?" 7
printf 'abc' > $T
t 13 "$(stat -c %s $T)" 3
t 14 "$(echo YWJj | base64 -d)" abc
rm -f $T
`
}

// The redactor proves itself on the invented dump before anything else is trusted to it.
function selfTestScript(paths) {
  const src = `${shq(paths.m0)}/st.xml`
  const out = `${shq(paths.m0)}/st.red`
  return `echo ${shq(selfTestDump().toString('base64'))} | base64 -d > ${src}
${redactCommand(src, out, shq(SELFTEST_MARKER))}
st=$(sha256sum < ${out}); st=\${st%% *}
rm -f ${src} ${out}
if [ "$st" = ${SELFTEST_SHA256} ]; then say self ok; else say self bad; finish_out; exit 0; fi
`
}

export function setupScript(row, paths, hold, content) {
  const m = shq(paths.m0)
  return header()
    + modelCheck(row)
    + folderFns(paths)
    + recordRead(paths)
    + markerClear(paths)
    + `old=$(clear_marker); say old $old
case $old in failed|folder) finish_out; exit 0 ;; esac
rm -rf ${m}
if [ -e ${m} ] || [ -h ${m} ] || ! mkdir ${m}; then say priv failed; finish_out; exit 0; fi
say priv ok
`
    + toolboxScript(paths)
    + `if [ $TOOLS != ok ]; then finish_out; exit 0; fi
`
    + selfTestScript(paths)
    + `w=$(proof); say folder $w
if [ $w != ok ]; then finish_out; exit 0; fi
say left $(entries)
mk=$(head -c 8 /dev/urandom | od -An -tx1 | tr -d ' \\n')-m0.txt
word=bad
case $mk in ${HEX16}-m0.txt)
  f=${shq(paths.dir)}/$mk
  if [ ! -e "$f" ] && [ ! -h "$f" ]; then
    printf '%s %s %s\\n' "$mk" ${sha256(content)} ${shq(hold)} > ${m}/marker
    set -C
    printf '%s' ${shq(content)} > "$f"
    set +C
    if [ "$(sum "$f")" = ${sha256(content)} ]; then word=ok; printf '%s' ${shq(hold)} > ${m}/ready; fi
  fi ;;
esac
say marker $word
finish_out
`
}

// Readings. Every filter runs on the device and only a word or a number is kept.
function readingFns() {
  const pickerCase = Object.keys(PICKERS).join('|')
  return `one() { if [ -z "$1" ]; then echo none; else case $1 in *"$NL"*) echo many ;; *) printf '%s' "$1" ;; esac; fi; }
split_focus() {
  X=$(printf '%s\\n' "$1" | sed -n "$2")
  U=\${X%% *}; P=\${X#* }
  case $P in */*) P=\${P%%/*} ;; *) P='' ;; esac
  case $P in *' '*) P='' ;; esac
  [ "$U" = u0 ] || P=''
}
focus_word() {
  v=$(one "$1"); case $v in none|many) echo $v; return ;; esac
  split_focus "$1" "$2"
  if [ -z "$X" ]; then echo odd; return; fi
  case $P in
    '') echo other ;;
    ${APP}) echo app ;;
    ${pickerCase}) echo picker ;;
    *) if [ "$P" = "$HP" ]; then echo home; else echo other; fi ;;
  esac
}
picker_word() {
  v=$(one "$1"); case $v in none|many) echo none; return ;; esac
  split_focus "$1" "$2"
  case $P in
${Object.entries(PICKERS).map(([p, w]) => `    ${p}) echo ${w} ;;`).join('\n')}
    *) echo none ;;
  esac
}
S1='s/^ *mCurrentFocus=Window{[0-9a-f]* \\(u[0-9]*\\) \\(.*\\)}$/\\1 \\2/p'
S3='s/^ *topResumedActivity=ActivityRecord{[0-9a-f]* \\(u[0-9]*\\) \\([^ ]*\\) .*}$/\\1 \\2/p'
read_c1() { C1=$(dumpsys window displays | grep 'mCurrentFocus='); }
read_c2() { C2=$(dumpsys window | grep 'mCurrentFocus='); }
home_pkg() {
  h=$(cmd package resolve-activity --brief -a android.intent.action.MAIN -c android.intent.category.HOME | tail -n 1)
  case $h in *' '*|'') HP='' ;; */*) HP=\${h%%/*} ;; *) HP='' ;; esac
}
reader_word() {
  case $(settings get secure touch_exploration_enabled) in 1) echo on ;; 0|null) echo off ;; *) echo odd ;; esac
}
cnt() { grep -o "$1" | wc -l | tr -d ' '; }
a11y() {
  s=$(settings get secure enabled_accessibility_services)
  case $s in ''|null) n=0 ;; *) n=$(printf '%s\\n' "$s" | tr ':' '\\n' | grep -c .) ;; esac
  say a11ys$1 $n
  say a11yd$1 $(dumpsys accessibility | cnt 'Service\\[label=')
}
`
}

// R3 candidates 1 and 2 only. At least one reads `picker`, and no readable word of the other says otherwise. It sets G, C1 and C2 in the
// caller's own shell.
function gateFn() {
  return `gate() {
  home_pkg; read_c1; read_c2
  g1=$(focus_word "$C1" "$S1"); g2=$(focus_word "$C2" "$S1")
  case "$g1 $g2" in
    *app*|*home*|*other*) G=front ;;
    *picker*) G=open ;;
    *) G=unread ;;
  esac
}
`
}

// The measured readings, shared with layer B's ready check: what was measured is what runs.
const WAKE2 = `v=$(one "$(dumpsys window policy | grep -o 'interactiveState=[A-Z_]*')")
case $v in none|many) ;; *=INTERACTIVE_STATE_AWAKE) v=on ;; *=INTERACTIVE_STATE_SLEEP|*=INTERACTIVE_STATE_WAKING|*=INTERACTIVE_STATE_GOING_TO_SLEEP) v=off ;; *) v=odd ;; esac
`
const LOCK1 = `v=$(one "$(dumpsys window policy | grep -o ' showing=[a-z]*')")
case $v in none|many) ;; *=true) v=locked ;; *=false) v=open ;; *) v=odd ;; esac
`
const LOCK2 = `v=$(one "$(dumpsys activity activities | grep -o 'mKeyguardShowing=[a-z]*')")
case $v in none|many) ;; *=true) v=locked ;; *=false) v=open ;; *) v=odd ;; esac
`

function wordReadings(paths) {
  const proc = shq(paths.proc)
  return `v=$(one "$(dumpsys power | grep -o 'mWakefulness=[A-Za-z]*')")
case $v in none|many) ;; *=Awake) v=on ;; *=Asleep|*=Dozing|*=Dreaming) v=off ;; *) v=odd ;; esac
say wake1 $v
${WAKE2}say wake2 $v
v=$(one "$(dumpsys display | grep -o 'mScreenState=[A-Z_]*' | sort -u)")
case $v in none|many) ;; *=ON) v=on ;; *=OFF|*=DOZE|*=DOZE_SUSPEND|*=ON_SUSPEND) v=off ;; *) v=odd ;; esac
say wake3 $v
${LOCK1}say lock1 $v
${LOCK2}say lock2 $v
v=$(one "$(dumpsys trust | grep '(current)' | grep -o 'deviceLocked=[01]')")
case $v in none|many) ;; *=1) v=locked ;; *=0) v=open ;; *) v=odd ;; esac
say lock3 $v
home_pkg
if [ -n "$HP" ]; then say homeres ok; else say homeres none; fi
read_c1; read_c2
C3=$(dumpsys activity activities | grep 'topResumedActivity=')
say focus1 $(focus_word "$C1" "$S1")
say focus2 $(focus_word "$C2" "$S1")
say focus3 $(focus_word "$C3" "$S3")
say pick1 $(picker_word "$C1" "$S1")
say pick2 $(picker_word "$C2" "$S1")
say wins1 $(dumpsys window visible-apps | cnt 'Window #')
say wins2 $(dumpsys window windows | awk '/^ *Window #[0-9]/{if(a&&b)n++;a=0;b=0} /ty=BASE_APPLICATION/{a=1} /isOnScreen=true/{b=1} END{if(a&&b)n++;print n+0}')
say wins3 $(dumpsys activity activities | cnt 'mVisibleRequested=true')
say wins4 $(cmd activity stack list | cnt 'visible=true')
say reader $(reader_word)
a11y 0
np=0; ns=0
for n in $(pidof ${APP}); do
  case $n in *[!0-9]*) continue ;; esac
  c=$(tr '\\0' '\\n' < ${proc}/$n/cmdline | head -n 1)
  [ "$c" = ${APP} ] || continue
  np=$((np+1))
  ns=$((ns+$(grep -o "@webview_devtools_remote_$n\\$" ${proc}/net/unix | wc -l)))
done
say procs $np
say socks $ns
`
}

export function readScript(row, paths, screen, hold) {
  const m = shq(paths.m0)
  const raw = `${m}/raw.xml`
  const red = `${m}/red.xml`
  const dumping = DUMP_SCREENS.includes(screen)
  // The traps come first: whatever ends the command, neither dump file stays. A handler without `exit` would let the script go on.
  const traps = (dumping ? `trap 'rm -f ${paths.m0}/raw.xml ${paths.m0}/red.xml' EXIT
trap 'exit 90' HUP INT TERM PIPE
` : '') + leftover(paths)
  let script = header() + traps + holdCheck(paths, hold) + modelCheck(row)
  if (dumping) script += selfTestScript(paths) + recordRead(paths) + `if [ $rec != ok ]; then say hold other; finish_out; exit 0; fi
`
  script += readingFns() + wordReadings(paths)
  if (!dumping) return `${script}finish_out
`
  return script + gateFn() + `first=no; [ -e ${m}/a11y ] || first=yes
got=none
for i in 1 2 3; do
  r=$(reader_word)
  case $r in on) say gate reader; got=shut; break ;; odd) say gate odd; got=shut; break ;; esac
  gate
  if [ $G != open ]; then say gate $G; got=shut; break; fi
  timeout 20 uiautomator dump ${raw} >/dev/null
  if [ $? -eq 0 ] && [ -s ${raw} ]; then got=ok; break; fi
  rm -f ${raw}
done
if [ $got != shut ]; then say gate open; fi
if [ $got != ok ]; then
  rm -f ${raw}
  if [ -e ${raw} ]; then say rm failed; fi
  if [ $got = none ]; then say dump failed; else say dump none; fi
  finish_out; exit 0
fi
${redactCommand(raw, red, '"$mk"')} || exit 90
rm -f ${raw}
if [ -e ${raw} ]; then say rm failed; finish_out; exit 0; fi
bad=$(grep -E -v -c ${shq(lineGrammar())} ${red}); s=$?
[ "$bad" = 0 ] && [ $s -eq 1 ] || exit 90
if [ $first = yes ]; then sleep 1; a11y 1; sleep 9; a11y 10; : > ${m}/a11y; fi
say dump ok
n=$(($(wc -l < ${red})+0))
printf '%s' "$OUT"
cat ${red}
rm -f ${red}
if [ -e ${red} ]; then echo 'TF rm failed'; fi
echo "TF dumplines $n"
echo 'TF end'
`
}

// Stops the test app from one of two fronts only: the test app itself or a known picker. At least one of R3 candidates 1 and 2 names that
// front and the other names nothing else readable; any other front sends nothing and answers `gate`. After the stop both candidates are read
// again: `still` when one names the front it started from, `closed` when one is readable and none does, `unknown` when neither is.
export function stopScript(row, paths, hold) {
  return header() + leftover(paths) + holdCheck(paths, hold) + modelCheck(row) + readingFns() + gateFn()
    + `gate
case "$g1 $g2" in
  *home*|*other*|*app*picker*|*picker*app*) st=no ;;
  *app*) st=app ;;
  *picker*) st=picker ;;
  *) st=no ;;
esac
if [ $st = no ]; then say gate $G; finish_out; exit 0; fi
say front_before $st
am force-stop ${APP} >/dev/null
sleep 2
gate
say focus1_after $g1
say focus2_after $g2
case "$g1 $g2" in
  *$st*) say stop still ;;
  *app*|*picker*|*home*|*other*) say stop closed ;;
  *) say stop unknown ;;
esac
finish_out
`
}

export function finishScript(row, paths) {
  const m = shq(paths.m0)
  // A failed removal does not keep `finish` from removing the marker.
  return header() + leftover(paths, '') + modelCheck(row) + folderFns(paths) + recordRead(paths) + markerClear(paths)
    + `word=$(clear_marker); say marker $word
[ "$(proof)" = ok ] && say left $(entries)
case $word in
  failed|folder)
    rm -f ${m}/raw.xml ${m}/red.xml ${m}/st.xml ${m}/st.red ${m}/fx
    say priv kept ;;
  *)
    rm -rf ${m}
    if [ -e ${m} ] || [ -h ${m} ]; then say priv failed; else say priv removed; fi ;;
esac
finish_out
`
}

// ---- host side: a closed reply ----
const NUM = /^\d{1,6}$/
const HASH = /^[0-9a-f]{64}$/
const words = (...w) => new RegExp(`^(${w.join('|')})$`)
const OKBAD = words('ok', 'bad')
const WAKE = words('on', 'off', 'none', 'many', 'odd')
const LOCK = words('open', 'locked', 'none', 'many', 'odd')
const FOCUS = words('app', 'picker', 'home', 'other', 'none', 'many', 'odd')
const PICK = words('gdocs', 'adocs', 'myfiles', 'chooser', 'none')
const GATE = words('open', 'reader', 'odd', 'front', 'unread')

const READ_KEYS = {
  hold: words('ok', 'other'), model: words('ok', 'other'),
  wake1: WAKE, wake2: WAKE, wake3: WAKE, lock1: LOCK, lock2: LOCK, lock3: LOCK,
  homeres: words('ok', 'none'), focus1: FOCUS, focus2: FOCUS, focus3: FOCUS, pick1: PICK, pick2: PICK,
  wins1: NUM, wins2: NUM, wins3: NUM, wins4: NUM, reader: words('on', 'off', 'odd'), a11ys0: NUM, a11yd0: NUM, procs: NUM, socks: NUM,
}
const AFTER_KEYS = { a11ys1: NUM, a11yd1: NUM, a11ys10: NUM, a11yd10: NUM }
const toolKeys = Object.fromEntries(Array.from({ length: TOOL_COUNT }, (_, i) => [`tool${i + 1}`, OKBAD]))

export function replySpec(kind, screen) {
  const rm = words('failed')
  if (kind === 'probe') return { need: { debt: words('yes', 'no'), model: words('ok', 'other'), build: new RegExp(`${HASH.source}|^(split|absent)$`) }, may: { rm } }
  if (kind === 'setup') {
    return { need: { model: words('ok', 'other'), old: words('none', 'removed', 'changed', 'gone', 'failed', 'folder', 'badrec'), priv: words('ok', 'failed'), ...toolKeys, self: OKBAD, folder: words('ok', 'missing', 'file', 'link', 'path'), left: NUM, marker: OKBAD }, may: {} }
  }
  if (kind === 'stop') return { need: { hold: words('ok', 'other'), model: words('ok', 'other') }, may: { rm, gate: words('front', 'unread'), front_before: words('app', 'picker'), stop: words('closed', 'still', 'unknown'), focus1_after: FOCUS, focus2_after: FOCUS } }
  if (kind === 'finish') return { need: { model: words('ok', 'other'), marker: words('none', 'removed', 'gone', 'changed', 'failed', 'folder', 'badrec'), priv: words('removed', 'kept', 'failed') }, may: { rm, left: NUM } }
  if (!DUMP_SCREENS.includes(screen)) return { need: READ_KEYS, may: { rm } }
  return { need: { ...READ_KEYS, self: OKBAD, gate: GATE, dump: words('ok', 'failed', 'none') }, may: { ...AFTER_KEYS, rm, dumplines: NUM }, dump: true }
}

// Words that end a command early: the other keys are then absent on purpose.
function stopCode(kind, got) {
  if (got.get('hold') === 'other') return 87
  if (got.get('rm') === 'failed') return 85
  if (got.get('model') === 'other') return 4
  if (kind === 'setup') {
    if (got.get('old') === 'failed') return 85
    if (got.get('old') === 'folder' || got.get('priv') === 'failed') return 4
    if ([...got].some(([k, v]) => k.startsWith('tool') && v === 'bad')) return 4
    if (got.has('folder') && got.get('folder') !== 'ok') return 4
  }
  if (got.get('self') === 'bad') return 4
  return 0
}

// null when any line is unknown, repeated, out of place or missing; else {got, dumpLines, stop}.
export function parseReply(text, kind, screen) {
  const spec = replySpec(kind, screen)
  const lines = text.split('\n').map((l) => l.endsWith('\r') ? l.slice(0, -1) : l)
  if (lines.pop() !== '' || lines.pop() !== 'TF end') return null
  const got = new Map()
  const dumpLines = []
  let after = false
  for (const line of lines) {
    if (line.startsWith('<')) {
      if (spec.dump !== true || after) return null
      dumpLines.push(line)
      continue
    }
    const m = line.match(/^TF ([a-z0-9_]+) ([A-Za-z0-9]+)$/)
    if (m === null) return null
    const [, key, value] = m
    const rule = Object.hasOwn(spec.need, key) ? spec.need[key] : Object.hasOwn(spec.may, key) ? spec.may[key] : null
    if (rule === null || got.has(key) || !rule.test(value)) return null
    if (dumpLines.length > 0) { if (key !== 'dumplines' && key !== 'rm') return null; after = true }
    got.set(key, value)
  }
  const stop = stopCode(kind, got)
  if (stop === 0 && Object.keys(spec.need).some((k) => !got.has(k))) return null
  // `stop-app` answers with a refusal or with all of what a sent stop reports, never a mix.
  if (stop === 0 && kind === 'stop' && ['front_before', 'stop', 'focus1_after', 'focus2_after'].filter((k) => got.has(k)).length !== (got.has('gate') ? 0 : 4)) return null
  return { got, dumpLines, stop }
}

// The host's own check of every redacted line, written apart from the device's two passes.
const HOST_CLASS = /^(android|androidx|com\.android|com\.google\.android|com\.samsung|com\.sec)\.[A-Za-z0-9_.$]+$/
function hostValueOk(name, value) {
  if (name === 'package') return DUMP_PACKAGES.includes(value)
  if (/^[EFCNKLMBST]$/.test(value)) return true
  if (TEXT_ATTRS.includes(name)) return false
  if (name === 'class') return HOST_CLASS.test(value)
  if (name === 'resource-id') {
    const at = value.indexOf(':id/')
    return at > 0 && DUMP_PACKAGES.includes(value.slice(0, at)) && /^[A-Za-z0-9_]+$/.test(value.slice(at + 4))
  }
  if (name === 'bounds') return /^\[-?\d+,-?\d+\]\[-?\d+,-?\d+\]$/.test(value)
  if (NUMBER_ATTRS.includes(name)) return /^\d+$/.test(value)
  return value === 'true' || value === 'false'
}
const HOST_ATTR = /^ ([A-Za-z-]+)=(?:"([^"]*)"|'([^']*)')/
export function parseDump(lines) {
  let depth = 0, seenRoot = false, closed = false
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (closed || !/^[\x20-\x7e]+$/.test(line)) return false
    if (i === 0 && /^<\?xml version=['"]1\.0['"] encoding=['"]UTF-8['"] standalone=['"]yes['"] \?>$/.test(line)) continue
    if (line === '</node>') { if (depth < 1) return false; depth--; continue }
    if (line === '</hierarchy>') { if (!seenRoot || depth !== 0) return false; closed = true; continue }
    const tag = line.startsWith('<node ') ? 'node' : line.startsWith('<hierarchy') ? 'hierarchy' : null
    if (tag === null) return false
    let rest = line.slice(tag.length + 1)
    let packages = 0, m
    while ((m = rest.match(HOST_ATTR)) !== null) {
      const name = m[1], value = m[2] ?? m[3]
      if (name !== 'x-attr' && !ATTR_NAMES.includes(name)) return false
      if (!hostValueOk(name, value)) return false
      if (name === 'package') packages++
      rest = rest.slice(m[0].length)
    }
    if (tag === 'hierarchy') {
      if (seenRoot || rest !== '>') return false
      seenRoot = true
    } else {
      if (!seenRoot || packages !== 1 || !['>', ' />', '/>'].includes(rest)) return false
      if (rest === '>') depth++
    }
  }
  return closed
}

// ---- the verb ----
const STEPS = Object.freeze(['begin', 'prepare', 'read', 'stop-app', 'finish'])
const OPTIONS = Object.freeze(['--serial', '--log', '--lease', '--token', '--screen', '--expect-sha256'])
const LEASE_RE = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,95}$/
const TOKEN_RE = /^[A-Za-z0-9-]{16,128}$/
const LOCK_MAX_MS = 3600000
const LOCK_LINE = /^tabfolder-m0 #2928 (\S+) ([0-9a-f]{64}) (\S+)\n$/

// Refusals name the option, never a value: a value could be the token.
function grammar(opts, sep, die) {
  if (sep >= 0) die(2, 'tabfolder takes no adb arguments after --')
  if (opts[0] !== 'measure' || !STEPS.includes(opts[1])) die(2, `tabfolder takes: measure <${STEPS.join('|')}>`)
  const step = opts[1]
  const given = new Map()
  for (let i = 2; i < opts.length; i += 2) {
    const k = opts[i], v = opts[i + 1]
    if (!OPTIONS.includes(k) || given.has(k) || v === undefined || v.startsWith('--')) die(2, `tabfolder: unexpected, repeated or valueless option (allowed, each once with a value: ${OPTIONS.join(' ')})`)
    given.set(k, v)
  }
  const lease = given.get('--lease'), token = given.get('--token')
  if (lease === undefined || !LEASE_RE.test(lease)) die(2, 'tabfolder needs --lease <request id>')
  if (token === undefined || !TOKEN_RE.test(token) || token === lease) die(2, 'tabfolder needs --token <16-128 letters, digits or dashes>')
  const screen = given.get('--screen') ?? null
  if (step === 'read' ? !(WORD_SCREENS.includes(screen) || DUMP_SCREENS.includes(screen)) : screen !== null) die(2, `--screen belongs to read and names one of: ${[...WORD_SCREENS, ...DUMP_SCREENS].join(' ')}`)
  const expect = given.get('--expect-sha256')?.toLowerCase() ?? null
  if (step === 'prepare' ? !(expect !== null && HASH.test(expect)) : expect !== null) die(2, '--expect-sha256 <64 hex> belongs to prepare and is required there')
  return { step, lease, token, screen, expect }
}

const lockPath = () => join(tmpdir(), 'risu-b715', 'device-tabs9.lock')
function createLock(lease, token, die) {
  const path = lockPath()
  const content = `tabfolder-m0 #2928 ${lease} ${sha256(token)} ${new Date().toISOString()}\n`
  try {
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, content, { flag: 'wx' })
  } catch { die(87, `the tablet is held: ${path} exists or cannot be created; nothing was touched`) }
}
// The lock's text when it is this hold's own, else null.
function ownLock(lease, token) {
  try {
    if (!lstatSync(lockPath()).isFile()) return null
    const text = readFileSync(lockPath(), 'utf8')
    const m = text.match(LOCK_LINE)
    return m !== null && m[1] === lease && m[2] === sha256(token) ? { text, time: Date.parse(m[3]) } : null
  } catch { return null }
}
function releaseLock(lease, token) {
  if (ownLock(lease, token) === null) return
  try { unlinkSync(lockPath()) } catch { console.error(`adbg: the hold file ${lockPath()} could not be removed`) }
}

// Why the lease of this request does not hold this device for `pool`, or null when it does.
function leaseRefusal(controller, pool, serial, lease, token) {
  try {
    const grant = controller.ctl.leaseGrant({ root: controller.root, request: lease, token })
    // The controller keeps device serials in lower case; `serial` has already matched the table exactly.
    return grant.pool === pool && grant.serial === serial.toLowerCase() ? null : `the lease does not hold ${serial} in pool ${pool}`
  } catch { return `no live ${pool} lease of this request and token` }
}
// The pool the live lease must belong to, or null when this row needs no lease. The policy decides; the caller cannot.
function leasePool(row, controller, die) {
  if (controller === null) die(87, 'the lease state is not available')
  if (row.hold === 'note9') return 'note9'
  let policy
  try { policy = controller.ctl.loadPolicy(controller.root) } catch { die(87, 'the lease policy cannot be read') }
  return policy.devicePool?.pools?.tabs9 === undefined ? null : 'tabs9'
}

// ctx: {opts, sep, serial, log, logLine, die, spawnAdb, controller}. `controller` is {ctl, root} of the lease controller, or null.
export async function run(ctx) {
  const { opts, sep, serial, log, logLine, die, spawnAdb, controller } = ctx
  const row = rowFor(serial)
  if (row === null) checkSerial(serial, die)
  // Every step but `measure` is layer B's, below.
  if (STEP_NAMES.includes(opts[0])) return runStep(ctx)
  const { step, lease, token, screen, expect } = grammar(opts, sep, die)
  const label = `TABFOLDER measure ${step} request=${lease} screen=${screen ?? '-'}`
  const tail = (got) => [...got].map(([k, v]) => ` ${k}=${v}`).join('')
  // Words reach the log and stdout only through here.
  const done = (code, got = new Map(), extra = '') => {
    logLine(`${label} exit=${code}${tail(got)}${extra}`)
    console.log(`tabfolder measure ${step} screen=${screen ?? '-'} exit=${code}${tail(got)}${extra}`)
    process.exit(code)
  }

  // ---- hold ----
  const pool = leasePool(row, controller, die)
  const leaseWhy = pool === null ? null : leaseRefusal(controller, pool, serial, lease, token)
  let holdText = `${lease}\n${sha256(token)}`
  if (row.hold === 'pc-lock') {
    if (step === 'begin') {
      if (leaseWhy !== null) die(87, `tabfolder refused: ${leaseWhy}`)
      createLock(lease, token, die)
      done(0)
    }
    const lock = ownLock(lease, token)
    if (lock === null) die(87, 'tabfolder refused: this request and token hold no lock on the tablet; run measure begin')
    // `finish` still ends an old hold: it only removes recorded files.
    const age = Date.now() - lock.time
    if (step !== 'finish' && !(age >= -60000 && age <= LOCK_MAX_MS)) die(87, 'tabfolder refused: the hold is older than 60 minutes; run measure finish, then begin again')
    if (leaseWhy !== null) {
      // Without the lease the device is not touched; `finish` still gives its own lock back.
      if (step === 'finish') { releaseLock(lease, token); done(85, new Map(), ' reached=no') }
      die(87, `tabfolder refused: ${leaseWhy}`)
    }
    holdText = lock.text
  } else {
    if (leaseWhy !== null) die(87, `tabfolder refused: ${leaseWhy}`)
    if (step === 'begin') done(0)
  }
  const hold = sha256(holdText).slice(0, 32)

  // ---- device ----
  const end = (code, got, extra) => {
    if (step === 'finish' && row.hold === 'pc-lock') releaseLock(lease, token)
    done(code, got, extra)
  }
  const send = (script, kind) => {
    logLine(`${label} intent script=${sha256(script).slice(0, 12)}`)
    const r = spawnAdb(['-s', serial, 'shell', script], { windowsHide: true, timeout: 240000, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024 })
    const out = r.stdout ?? Buffer.alloc(0)
    if (r.error !== undefined || r.status !== 0) {
      const code = step === 'finish' ? 85 : r.status === 90 ? 90 : 4
      end(code, new Map(), ` stderr_bytes=${r.stderr?.length ?? 0}`)
    }
    const reply = parseReply(out.toString('utf8'), kind, screen)
    if (reply === null) end(90, new Map(), ` bytes=${out.length}`)
    return reply
  }

  if (step === 'prepare') {
    const probe = send(probeScript(row, PATHS), 'probe')
    if (probe.got.get('debt') === 'yes') end(87, probe.got)
    if (probe.stop !== 0) end(probe.stop, probe.got)
    if (probe.got.get('build') !== expect) end(4, probe.got)
    const content = `tabfolder-m0 marker ${hold}\n`
    const setup = send(setupScript(row, PATHS, hold, content), 'setup')
    const got = new Map([...probe.got, ...setup.got])
    if (setup.stop !== 0) end(setup.stop, got)
    end(setup.got.get('marker') === 'ok' ? 0 : 4, got)
  }

  if (step === 'stop-app') {
    const reply = send(stopScript(row, PATHS, hold), 'stop')
    if (reply.stop !== 0) end(reply.stop, reply.got)
    end(reply.got.has('gate') ? 93 : 0, reply.got)
  }

  if (step === 'finish') {
    const reply = send(finishScript(row, PATHS), 'finish')
    if (reply.stop !== 0) end(reply.stop, reply.got)
    const clean = ['none', 'removed', 'gone'].includes(reply.got.get('marker')) && reply.got.get('priv') === 'removed'
    end(clean ? 0 : 85, reply.got)
  }

  const dumping = DUMP_SCREENS.includes(screen)
  const file = join(dirname(log), `m0-${screen}.xml`)
  if (dumping && existsSync(file)) die(2, `m0-${screen}.xml already exists in the run folder; a saved dump is never overwritten`)
  const reply = send(readScript(row, PATHS, screen, hold), 'read')
  const { got, dumpLines } = reply
  if (reply.stop !== 0) end(reply.stop, got)
  if (!dumping) {
    const other = got.get('focus1') === 'other' || got.get('focus2') === 'other'
    end(other && !OTHER_IS_EXPECTED.has(screen) ? 93 : 0, got)
  }
  const gate = got.get('gate')
  if (gate === 'odd' || gate === 'unread') end(90)
  if (gate !== 'open') end(93, got)
  if (got.get('dump') !== 'ok') end(got.get('dump') === 'failed' ? 4 : 90, got.get('dump') === 'failed' ? got : new Map())
  if (got.get('dumplines') !== String(dumpLines.length) || !parseDump(dumpLines)) end(90)
  const content = dumpLines.join('')
  try { writeFileSync(file, content, { flag: 'wx' }) } catch { end(4, got, ' saved=no') }
  end(0, got, ` saved=m0-${screen}.xml sha256=${sha256(content)}`)
}

// ==== layer B: checks inside one test folder ====
// Rules of this part:
//   - One step table, one state table, one sender, one abort stop. A check is made only because a cell or a part asks for it.
//   - The host presses and judges only what it proved in the same guard process; an unmeasured or unreadable value refuses.
//   - No step takes a package, path, port, coordinate, selector or script. Device file names are made by the guard or validated whole.
//   - Every file command in the test folder carries the folder proof in the same device command.
//   - Past the step's time limit nothing is sent but the clean-up, the forward removal and, while the lease is live, the abort stop with the
//     front readings that belong to it. Every earlier command and page message is bounded by the time left.

export const COUNT_KEY = `saf:${'0'.repeat(32)}`
export const FOLDER_KEY = 'saf:5ea86fa2eca156aedfa695bef9a83432'
export const TEST_CERT = '4db4a438535bab61732c454f6d7de3678418a78d3322752264cf9694359082bc'
export const STEP_NAMES = Object.freeze(['start', 'install', 'put', 'import', 'save', 'grant', 'get', 'rm', 'workspace', 'check', 'end'])
const MACHINE_STEPS = Object.freeze(['import', 'save', 'grant'])
const CLEAR_WORDS = Object.freeze(['app', 'home', 'other'])
const FRONT_WORDS = Object.freeze(['home', 'app', 'picker', 'other', 'unread'])

const stepRow = (cells) => ({ lease: 0, debt: 'refused', reset: 'refused', opening: ['home', 'app'], stop: 'none', open: 'none', page: 'none', install: 'none', dump: 'none', tap: 'none', reader: 'none', folder: 'yes', foreign: 'none', orientation: 'none', binding: 'none', forward: 'none', ...cells })
const pickerStep = (lease) => stepRow({ lease, opening: ['app'], page: ['app'], dump: ['picker'], tap: ['picker'], reader: 'on', foreign: '94', orientation: 'landscape', binding: 'yes', forward: 'yes' })

// `lease` is both the least remaining lease time and the step's time limit, in seconds. `binding` is the check that the page is the test
// app's; `forward` is the removal of the port forward.
export const RULES = deepFreeze({
  table: {
    start: stepRow({ lease: 120, debt: 'allowed', reset: 'allowed', stop: ['home', 'app'], open: ['home'], page: ['app'], foreign: '94', binding: 'yes', forward: 'yes' }),
    install: stepRow({ lease: 300, install: ['home', 'app'], folder: 'none' }),
    put: stepRow({ lease: 120, foreign: '94' }),
    import: pickerStep(240),
    save: pickerStep(240),
    grant: pickerStep(150),
    get: stepRow({ lease: 120 }),
    rm: stepRow({ lease: 60 }),
    workspace: stepRow({ lease: 240, opening: ['app'], page: ['app'], foreign: '94', binding: 'yes', forward: 'yes' }),
    check: stepRow({ lease: 60, opening: ['app'], folder: 'none', binding: 'yes', forward: 'yes' }),
    end: stepRow({ lease: 120, stop: ['home', 'app'], forward: 'remove' }),
  },
  // In the order of the refusal words.
  ready: ['awake', 'lockset', 'showing', 'keyguard', 'front', 'windows3', 'windows4'],
  lease: ['live', 'pool', 'member', 'ports', 'time-left', 'reset', 'lock'],
  folder: ['directory', 'link', 'resolved'],
  // When a failed `import`, `save` or `grant` closes the test app. `moves` is the whole list of changes of state.
  state: {
    stop: { idle: false, sent: true, seen: true, asked: false, closed: false },
    moves: [
      { from: ['idle'], on: 'open', to: 'sent', steps: ['import'] },
      { from: ['idle'], on: 'open', to: 'sent', steps: ['save'] },
      { from: ['idle'], on: 'open', to: 'sent', steps: ['grant'] },
      { from: ['asked'], on: 'continue', to: 'sent', steps: ['save'] },
      { from: ['sent'], on: 'picker', to: 'seen', steps: ['import', 'save', 'grant'] },
      { from: ['asked'], on: 'picker', to: 'seen', steps: ['save'] },
      { from: ['sent'], on: 'after-question', to: 'asked', steps: ['save'] },
      { from: ['seen'], on: 'app', to: 'closed', steps: ['import'] },
      { from: ['seen'], on: 'app', to: 'closed', steps: ['save'] },
      { from: ['sent', 'seen'], on: 'after-folder', to: 'closed', steps: ['grant'] },
      { from: ['sent', 'seen'], on: 'after-cancelled', to: 'closed', steps: ['grant'] },
    ],
  },
})

// An empty or unknown cell stops the guard: there is no default.
export function checkRules(rules) {
  const bad = (what) => { throw new Error(`tabfolder: the table is not complete: ${what}`) }
  const fronts = (v) => Array.isArray(v) && v.length > 0 && v.every((f) => FRONT_WORDS.includes(f))
  const allowed = {
    lease: (v) => Number.isInteger(v) && v > 0,
    debt: (v) => v === 'allowed' || v === 'refused', reset: (v) => v === 'allowed' || v === 'refused',
    opening: fronts,
    stop: (v) => v === 'none' || fronts(v), open: (v) => v === 'none' || fronts(v), page: (v) => v === 'none' || fronts(v),
    install: (v) => v === 'none' || fronts(v), dump: (v) => v === 'none' || fronts(v), tap: (v) => v === 'none' || fronts(v),
    reader: (v) => v === 'on' || v === 'none', folder: (v) => v === 'yes' || v === 'none', foreign: (v) => v === '94' || v === 'none',
    orientation: (v) => v === 'landscape' || v === 'none', binding: (v) => v === 'yes' || v === 'none',
    forward: (v) => v === 'yes' || v === 'remove' || v === 'none',
  }
  for (const step of STEP_NAMES) {
    const row = rules.table[step]
    if (row === undefined) bad(`no row for ${step}`)
    for (const key of Object.keys(allowed)) if (!allowed[key](row[key])) bad(`${step} ${key}`)
    for (const key of Object.keys(row)) if (!Object.hasOwn(allowed, key)) bad(`${step} has an unknown cell ${key}`)
  }
  for (const key of Object.keys(rules.table)) if (!STEP_NAMES.includes(key)) bad(`a row for the unknown step ${key}`)
  for (const list of ['ready', 'lease', 'folder']) if (!Array.isArray(rules[list]) || rules[list].length === 0) bad(`${list} parts`)
  for (const state of ['idle', 'sent', 'seen', 'asked', 'closed']) if (typeof rules.state.stop[state] !== 'boolean') bad(`state ${state}`)
  if (!Array.isArray(rules.state.moves) || rules.state.moves.length === 0) bad('no moves')
}
checkRules(RULES)

// The measured values of each device row. No row takes a value from another; a step refuses when its own value is missing.
export const MEASURED = deepFreeze({
  R54WA00L3WH: { pool: 'tabs9', ports: [6400, 6409], picker: 'com.google.android.documentsui', pickerWord: 'gdocs', windows: ['windows3', 'windows4'], size: [2960, 1848], orientation: 'landscape', needles: 'tablet', homeWaitMs: 5000, lock: true },
  '29f3cde9193f7ece': { pool: 'note9', ports: [6270, 6309], picker: 'com.android.documentsui', pickerWord: 'adocs', windows: ['windows4'], size: [1080, 2094], orientation: 'portrait', needles: 'note9', homeWaitMs: 5000, lock: false },
  '2ac80128013f7ece': { pool: 'note9', ports: [6310, 6329], picker: 'com.android.documentsui', pickerWord: 'adocs', windows: ['windows4'], size: [1080, 2094], orientation: 'portrait', needles: 'note9', homeWaitMs: 5000, lock: false },
})
const PICKER_VALUES = ['picker', 'pickerWord', 'size', 'orientation', 'needles']

// ---- the state table at work ----
export class ProgrammingError extends Error {}
export const newMachine = (step) => ({ step, state: 'idle', question: false, folder: false, cancelled: false })
// `event` is 'open', 'continue', 'question', 'folder', 'cancelled' or 'front:<word>'. Only an opening press or call, and Continue, can be
// an unlisted move; a front reading that no row names changes nothing.
export function advance(table, machine, event) {
  if (event === 'question') { machine.question = true; return }
  if (event === 'folder' || event === 'cancelled') { machine[event] = true; return }
  const listed = (on) => table.moves.find((m) => m.on === on && m.steps.includes(machine.step) && m.from.includes(machine.state))
  if (event === 'open' || event === 'continue') {
    const move = listed(event)
    if (move === undefined) throw new ProgrammingError(`${event} in state ${machine.state}`)
    machine.state = move.to
    machine.question = false
    return
  }
  const word = event.slice('front:'.length)
  const clear = CLEAR_WORDS.includes(word)
  const holds = [['picker', word === 'picker'], ['app', word === 'app'], ['after-question', machine.question && clear], ['after-folder', machine.folder && clear], ['after-cancelled', machine.cancelled && clear]]
  machine.question = false
  for (const [on, true_] of holds) {
    const move = true_ ? listed(on) : undefined
    if (move !== undefined) { machine.state = move.to; return }
  }
}

// ---- device script parts ----
const READY_WORDS = Object.freeze({ dark: 'dark', lockset: 'lock-set', unreadlockset: 'unread lock-set', locked: 'locked', front: 'front', windows: 'windows', unread: 'unread', reader: 'screen-reader' })
const readyPart = (part, row) => {
  const unread = 'say no unread; return 1'
  const lock = (text) => `${text}case $v in open) ;; locked) say no locked; return 1 ;; *) ${unread} ;; esac\n`
  const windows = (read) => `v=$(${read})\ncase $v in 1) ;; 0) ${unread} ;; *) say no windows; return 1 ;; esac\n`
  if (part === 'awake') return `${WAKE2}case $v in on) ;; off) say no dark; return 1 ;; *) ${unread} ;; esac\n`
  if (part === 'lockset') return `v=$(cmd lock_settings get-disabled)\ncase $v in true) ;; false) say no lockset; return 1 ;; *) say no unreadlockset; return 1 ;; esac\n`
  if (part === 'showing') return lock(LOCK1)
  if (part === 'keyguard') return lock(LOCK2)
  if (part === 'front') return `home_pkg; read_c1
f=$(focus_word "$C1" "$S1")
case $f in none|many|odd) f=unread ;; esac
say front $f
case " $1 " in *" $f "*) ;; *) [ $f = unread ] && { ${unread}; }; say no front; return 1 ;; esac
if [ $f = picker ] && [ "$(picker_word "$C1" "$S1")" != ${row.pickerWord} ]; then case " $1 " in *" other "*) ;; *) say no front; return 1 ;; esac; fi
`
  if (!row.windows.includes(part)) return ''
  return part === 'windows3' ? windows(`dumpsys activity activities | cnt 'mVisibleRequested=true'`) : windows(`cmd activity stack list | cnt 'visible=true'`)
}

const folderProofFn = (parts, paths) => {
  const d = shq(paths.dir)
  let tests = ''
  if (parts.includes('link')) tests += `  if [ -h ${d} ]; then echo link; return; fi\n`
  if (parts.includes('directory')) tests += `  if [ ! -e ${d} ]; then echo missing; return; fi\n  if [ ! -d ${d} ]; then echo file; return; fi\n`
  if (parts.includes('resolved')) tests += `  if [ ! -r ${d} ] || [ "$(cd ${d} && pwd -P)" != ${shq(paths.real)} ]; then echo path; return; fi\n`
  return `proof() {\n${tests}  echo ok\n}\nfolder_ok() { w=$(proof); say folder $w; [ $w = ok ]; }\n`
}

// The ownership record and the own-file commands. A record line is `<name> <hash or pending> <lease>`; `a` and `b` are `<name> dir <lease>`.
const recordFns = (paths, lease) => {
  const own = shq(`${paths.priv}/owned`)
  const d = shq(paths.dir)
  return `sum() { s=$(sha256sum "$1"); echo "\${s%% *}"; }
mkpriv() { [ -d ${shq(paths.priv)} ] || mkdir -m 700 ${shq(paths.priv)}; }
# Succeeds only when the record reads back.
rec_set() {
  mkpriv
  { [ -f ${own} ] && grep -v "^$1 " ${own}; printf '%s %s %s\\n' "$1" "$2" ${shq(lease)}; } > ${own}.new
  mv ${own}.new ${own}
  [ "$(rec_get "$1")" = "$2" ]
}
rec_del() { if [ -f ${own} ]; then grep -v "^$1 " ${own} > ${own}.new; mv ${own}.new ${own}; fi; }
rec_get() {
  n=none
  if [ -f ${own} ]; then while read -r a b c; do [ "$a" = "$1" ] && n=$b; done < ${own}; fi
  echo "$n"
}
is_random() { case $1 in ${HEX16}-*) return 0 ;; *) return 1 ;; esac; }
is_shape() {
  case $1 in
    local-[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9].bin|local-[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9].rtb) return 0 ;;
    ${HEX16}-*.bin|${HEX16}-*.rtb|${HEX16}-*.txt) s=\${1#?????????????????}; s=\${s%.*}; case $s in ''|-*|*[!a-z0-9-]*) return 1 ;; esac; [ \${#s} -le 40 ] ;;
    *) return 1 ;;
  esac
}
is_own() {
  f=${d}/$1
  is_shape "$1" && [ -f "$f" ] && [ ! -h "$f" ] || return 1
  case $2 in none|dir) return 1 ;; pending) is_random "$1" ;; *) [ "$(sum "$f")" = "$2" ] ;; esac
}
own_rm() { case $1 in */*|.*|'') return ;; esac; if is_own "$1" "$2"; then rm -f ${d}/"$1"; fi; }
foreign() {
  n=0
  for f in ${d}/* ${d}/.[!.]* ${d}/..?*; do
    { [ -e "$f" ] || [ -h "$f" ]; } || continue
    nm=\${f##*/}
    case $nm in a|b) if [ -d "$f" ] && [ ! -h "$f" ]; then continue; fi ;; esac
    is_own "$nm" "$(rec_get "$nm")" || n=$((n+1))
  done
  echo $n
}
own_rm_all() {
  if [ -f ${own} ]; then
    while read -r rn rh rl; do [ "$rh" = dir ] || own_rm "$rn" "$rh"; done < ${own}
    : > ${own}.new
    while read -r rn rh rl; do
      if [ -e ${d}/"$rn" ] || [ -h ${d}/"$rn" ]; then printf '%s %s %s\\n' "$rn" "$rh" "$rl" >> ${own}.new; fi
    done < ${own}
    mv ${own}.new ${own}
  fi
}
# Recorded files that are still there; the two folders of the self-test stay by design.
kept() {
  n=0
  if [ -f ${own} ]; then
    while read -r rn rh rl; do
      [ "$rh" = dir ] && continue
      if [ -e ${d}/"$rn" ] || [ -h ${d}/"$rn" ]; then n=$((n+1)); fi
    done < ${own}
  fi
  echo $n
}
`
}

// ---- needles of the picker proofs ----
const BOUNDS = String.raw`bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"`
const EDIT = String.raw`resource-id="android:id/title" class="android\.widget\.EditText"`
const reDots = (s) => s.replace(/[.]/g, '\\.')
// Probes of one screen. `file` names the dump or one of its two subtrees; `want` is 'yes', 'no' or the exact number of matches.
// `saf` holds the Note 9 needles of the plain `pick` verb.
export function screenProbes(serial, screen, names, saf) {
  const row = MEASURED[serial]
  const P = reDots(row.picker)
  const tail = `[^>]*${BOUNDS}`
  const out = []
  const g = (key, pat, want, file = 'raw') => out.push({ key, kind: 'g', pat, file, want })
  const b = (key, pat, want, file = 'raw') => out.push({ key, kind: 'b', pat, file, want })
  const button = `resource-id="android:id/button1" class="android\\.widget\\.Button" package="${P}"${tail}`
  // From the start of the node: text inside a name is escaped there, so it cannot open one.
  const title = (text) => `<node index="[0-9]*" text="${reDots(text)}" resource-id="android:id/title" class="android\\.widget\\.TextView" package="${P}"`
  // A container of a needle: a second one, even an empty one, leaves the screen unproved.
  const box = (key, id) => b(key, `resource-id="${P}:id/${id}"${tail}`, 1)
  if (screen !== 'allow') {
    g('at', `resource-id="${P}:id/alertTitle"`, 'no')
    g('bp', `resource-id="${P}:id/buttonPanel"`, 'no')
    g('size', String.raw`<hierarchy rotation="[0-9]*"><node [^>]*bounds="\[0,0\]\[` + `${row.size[0]},${row.size[1]}` + String.raw`\]"`, 'yes')
    box('cdl', 'dir_list')
    box(row.needles === 'tablet' ? 'chb' : 'cdb', row.needles === 'tablet' ? 'horizontal_breadcrumb' : 'dropdown_breadcrumb')
    if (screen === 'save' || screen === 'tree') box('csv', 'container_save')
    if (row.needles === 'tablet') {
      const crumb = `resource-id="${P}:id/breadcrumb_text" class="android\\.widget\\.TextView" package="${P}"`
      b('bt', `${crumb}${tail}`, 2)
      b('arr', `resource-id="${P}:id/breadcrumb_arrow" class="[^"]*" package="${P}"${tail}`, 1)
      g('hb', `resource-id="${P}:id/horizontal_breadcrumb"[^>]*><node [^>]*><node [^>]*resource-id="${P}:id/breadcrumb_text"`, 'yes')
      g('nxt', `resource-id="${P}:id/breadcrumb_text"[^>]*/><node [^>]*resource-id="${P}:id/breadcrumb_arrow"`, 'yes')
      g('last', `text="${FOLDER}" ${crumb}[^>]*/></node></node>`, 'yes')
    } else g('t1', saf.t1(FOLDER), 'yes')
    b('mk', `${title(names.marker)}${tail}`, 1, 'list')
    b('mkall', `${title(names.marker)}${tail}`, 1)
  }
  if (screen === 'file') {
    const row_ = `${title(names.row)}[^>]* enabled="true"${tail}`
    b('row', row_, 1, 'list')
    b('rowall', `${title(names.row)}${tail}`, 1)
    g('et', 'class="android\\.widget\\.EditText"', 'no')
    g('b1', 'resource-id="android:id/button1"', 'no')
  }
  if (screen === 'save') {
    b('et', `${EDIT}${tail}`, 1)
    b('nm', `text="${reDots(names.row)}" ${EDIT}${tail}`, 1)
    b('use', button, 1, 'save')
    b('b1', button, 1)
  }
  if (screen === 'tree') {
    g('et', 'class="android\\.widget\\.EditText"', 'no')
    b('use', button, 1, 'save')
    b('b1', button, 1)
    if (row.needles === 'note9') for (const key of ['tb', 'tq', 'tr']) b(key, saf[key](FOLDER), 'any')
  }
  if (screen === 'allow') {
    g('bc', `resource-id="${P}:id/dropdown_breadcrumb"`, 'no')
    g('hc', `resource-id="${P}:id/horizontal_breadcrumb"`, 'no')
    g('ct', `resource-id="${P}:id/breadcrumb_text"`, 'no')
    g('cs', `resource-id="${P}:id/container_save"`, 'no')
    g('et', 'class="android\\.widget\\.EditText"', 'no')
    if (row.needles === 'tablet') {
      g('title', `text="[^"]*${APP_LABEL}[^"]*" resource-id="${P}:id/alertTitle"`, 'yes')
      g('md', `text="[^"]*${FOLDER}[^"]*" resource-id="android:id/message"`, 'either')
      g('ms', `text='\\''[^'\\'']*${FOLDER}[^'\\'']*'\\'' resource-id="android:id/message"`, 'either')
      b('ab', `resource-id="${P}:id/buttonPanel"[^>]*><node [^>]*><node [^>]*resource-id="android:id/button2"[^>]*/><node [^>]*${button}`, 1)
    } else {
      g('title', saf.at, 'yes')
      g('md', saf.ms, 'yes')
      b('ab', saf.ab, 1)
    }
    box('cbp', 'buttonPanel')
  }
  return out
}
// The proved bounds to press, or null when any proof fails. An absent needle needs grep status exactly 1.
export function judgeProbes(spec, parsed) {
  if (parsed.bad) return null
  let either = 0, eitherAsked = false, tree = 0, treeAsked = false
  for (const k of spec) {
    const status = parsed.status[k.key]
    const found = parsed.bounds[k.key] ?? []
    if (status !== 0 && status !== 1) return null
    if (k.want === 'yes' && status !== 0) return null
    if (k.want === 'no' && status !== 1) return null
    if (typeof k.want === 'number' && found.length !== k.want) return null
    if (k.want === 'either') { eitherAsked = true; if (status === 0) either++ }
    if (k.want === 'any') { treeAsked = true; tree += found.length }
  }
  if ((eitherAsked && either < 1) || (treeAsked && tree !== 1)) return null
  const target = ['row', 'use', 'ab'].map((key) => parsed.bounds[key]).find((v) => v !== undefined && v.length === 1)
  const q = target?.[0]
  return q !== undefined && q.r > q.l && q.b > q.t ? { x: Math.floor((q.l + q.r) / 2), y: Math.floor((q.t + q.b) / 2) } : null
}
// The subtree of the one container with this id, as one line.
const subtreeAwk = (id, input, output) => `LC_ALL=C awk -v ID=${shq(`resource-id="${id}"`)} 'BEGIN { RS = "<"; ORS = "" }
d == 0 && /^node / && index($0, ID) { print "<" $0; if ($0 !~ /\\/>$/) d = 1; next }
d > 0 && /^node / { print "<" $0; if ($0 !~ /\\/>$/) d++; next }
d > 0 && /^\\/node>/ { print "<" $0; d-- }' ${input} > ${output}
`

// ---- the page ----
// Runs inside the test app's page, so it names nothing outside itself. It presses only a closed list of targets, each found exactly
// once, visible and on top. A covered dialog (under `inert`) is not open.
export function pageAgent(req) {
  const all = (selector, root) => Array.from((root ?? document).querySelectorAll(selector))
  const open = (el) => el.closest('[inert]') === null
  const dialogs = all('[data-part="pattern-warn-root"][data-alert-root]').filter(open)
  const cards = all('[data-part="pattern-task-root"]').filter(open)
  const offers = all('[data-update-offer]')
  const actions = (d) => all('[data-part="pattern-warn-actions"]', d)
  const choices = (d) => all('[data-part="pattern-alert-choices"] > button', d)
  const kindOf = (d) => {
    const severity = d.getAttribute('data-pattern-severity')
    if (d.querySelector('[data-update-offer]') !== null) return 'offer'
    if (d.getAttribute('data-alert-kind') === 'wait') return 'wait'
    if (severity === 'danger') return 'error'
    if (severity === 'confirm' && actions(d).length === 0 && choices(d).length === 5) return 'reminder'
    if (severity === 'confirm') return 'question'
    if (severity === 'notice' && actions(d).length === 0 && all('.pattern-button', d).length === 1) return 'notice'
    return 'other'
  }
  const cardKind = (c) => {
    const state = c.getAttribute('data-task-state')
    if (state === 'running' || state === 'cancelling') return 'running'
    if (state === 'failed') return 'failed'
    const result = c.querySelector('[data-part="pattern-task-result"]')
    if (state === 'done' && result?.getAttribute('data-outcome') === 'done' && c.querySelector('[data-part="pattern-task-result-action"]') === null) return 'done'
    return 'other'
  }
  const sheets = all('[data-part="pattern-warn-primary"]').filter((el) => open(el) && el.closest('[data-part="pattern-task-root"]') === null && el.closest('[data-alert-root]') === null)
  const shownHere = (el) => {
    for (let e = el; e !== null; e = e.parentElement) if (window.getComputedStyle(e).display === 'none') return false
    return true
  }
  const homeParts = () => all('[data-part="home-greeting"], [data-part="home-mode-switch"], [data-part="home-empty-hero"]')
  const look = () => ({
    wide: window.innerWidth > window.innerHeight,
    // The app is up and Settings is closed: the main surface, which boot and first setup do not draw, or a piece of Home. An open
    // chat and a hidden Home count, so a step that only needs the app up is not stopped by them.
    home: (all('[data-chat-surface]').length > 0 || homeParts().length > 0) && all('[data-part="settings-shell"]').length === 0,
    // Home is on screen. The manager grid draws the empty Home's hero too, but outside the chat surface.
    homeShown: homeParts().some((el) => el.closest('[data-chat-surface]') !== null && shownHere(el)),
    // The data page is open: on a narrow screen its menu entry is then gone.
    rows: ['data.backup', 'data.restoreFile'].every((id) => all(`[data-setting-row="${id}"]`).length > 0),
    shell: all('[data-part="settings-shell"]').length > 0,
    mark: window.__tfMark === 1,
    dialogs: [...dialogs.map(kindOf), ...cards.map(cardKind)],
    leave: sheets.length > 0,
  })
  const only = (kind) => dialogs.filter((d) => kindOf(d) === kind)
  const within = (list, selector) => list.flatMap((d) => all(selector, d))
  const targets = {
    settings: () => all('[data-part="sidebar-settings"]'),
    menu: () => all('[data-part="home-menu-button"]'),
    'rail-menu': () => all('[data-rail-root] > button[aria-expanded]'),
    'rail-settings': () => all('button[data-part="rail-settings"], [data-part="rail-settings"] button'),
    'drawer-settings': () => all('[data-part="home-drawer-settings"]'),
    // The control that opens a closed sidebar. The classic arrow is drawn twice, so only what is rendered counts.
    'open-sidebar': () => all('[data-panel-handle], [data-part="chat-header-back"]').filter((el) => el.getBoundingClientRect().width > 0),
    'data-page': () => all('[data-part="settings-index-entry"][data-page="data"]'),
    'restore-row': () => all('[data-setting-row="data.restoreFile"] [data-part="settings-data-action"]'),
    'backup-row': () => all('[data-setting-row="data.backup"] [data-part="settings-data-action"]'),
    'format-bin': () => all('[data-part="settings-data-chooser-format"] input[value="bin"]'),
    'format-rtb': () => all('[data-part="settings-data-chooser-format"] input[value="rtb"]'),
    start: () => all('[data-part="settings-data-chooser-start"]'),
    continue: () => sheets,
    yes: () => (offers.length > 0 ? [] : within(only('question'), '[data-part="pattern-warn-actions"][data-count="2"] > button[data-variant="confirm"]')),
    'notice-ok': () => within(only('notice'), '.pattern-button'),
    later: () => within(only('offer'), '[data-update-offer] [data-part="pattern-warn-actions"] > button:not([data-variant])'),
    'remind-week': () => (dialogs.length === 1 && only('reminder').length === 1 ? choices(dialogs[0]).slice(-1) : []),
    'result-ok': () => cards.filter((c) => cardKind(c) === 'done').flatMap((c) => all('[data-part="pattern-task-result-ok"]', c)),
  }
  const press = (name) => {
    if (!Object.hasOwn(targets, name)) return 'nothing'
    const found = targets[name]()
    if (found.length !== 1) return 'nothing'
    const el = found[0]
    const r = el.getBoundingClientRect()
    if (!(r.width > 0 && r.height > 0 && r.left >= 0 && r.top >= 0 && r.right <= window.innerWidth && r.bottom <= window.innerHeight)) return 'nothing'
    if (window.getComputedStyle(el).visibility === 'hidden') return 'nothing'
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
    if (hit === null || (hit !== el && !el.contains(hit))) return 'nothing'
    el.click()
    return 'pressed'
  }
  const invoke = (cmd, args, options) => window.__TAURI_INTERNALS__.invoke(cmd, args, options)
  if (req.op === 'look') return look()
  if (req.op === 'press') return press(req.target)
  if (req.op === 'mark') { window.__tfMark = 1; return true }
  if (req.op === 'has-text') return look().homeShown && document.body.innerText.includes(req.text)
  if (req.op === 'pick-start') {
    window.__tfPick = { done: false }
    invoke('folder_pick').then(
      (r) => { window.__tfPick = { done: true, kind: r?.cancelled === true ? 'cancelled' : typeof r?.canon === 'string' ? 'folder' : 'error', canon: r?.canon ?? null } },
      () => { window.__tfPick = { done: true, kind: 'error', canon: null } })
    return true
  }
  if (req.op === 'pick-state') return window.__tfPick ?? { done: false }
  if (req.op === 'invoke') {
    return invoke(req.cmd, req.args, req.headers === undefined ? undefined : { headers: req.headers }).then(async (value) => {
      if (req.frame !== true) return { ok: true, value }
      // The reply of `folder_read_many`: a length, a JSON header and the file bytes. Only the first file's hash is used.
      const bytes = new Uint8Array(value)
      const length = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0, true)
      const header = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + length)))
      return { ok: true, value: { sha256: header.files?.[0]?.sha256 ?? null } }
    }, () => ({ ok: false }))
  }
  return null
}

// ---- the DevTools link ----
// Only `Runtime.evaluate` is sent. `connection: close` keeps no idle socket for the exit.
export const realNet = Object.freeze({
  async getJson(port, path, timeout = 5000) {
    const r = await fetch(`http://127.0.0.1:${port}${path}`, { redirect: 'error', signal: AbortSignal.timeout(timeout), headers: { connection: 'close' } })
    if (!r.ok) throw new Error(`HTTP ${r.status}`)
    return r.json()
  },
  async socket(url, timeout = 5000) {
    const ws = new WebSocket(url)
    const waiting = new Map()
    let next = 0
    ws.addEventListener('message', (e) => {
      let m
      try { m = JSON.parse(e.data) } catch { return }
      waiting.get(m.id)?.(m)
    })
    ws.addEventListener('close', () => { for (const done of waiting.values()) done(null) })
    await new Promise((done, fail) => {
      const timer = setTimeout(() => fail(new Error('connect timed out')), timeout)
      ws.addEventListener('open', () => { clearTimeout(timer); done() })
      ws.addEventListener('close', () => { clearTimeout(timer); fail(new Error('closed before it opened')) })
    })
    return {
      send: (method, params, bound = 30000) => new Promise((done) => {
        const id = ++next
        const timer = setTimeout(() => finish(null), bound)
        const finish = (m) => { clearTimeout(timer); waiting.delete(id); done(m) }
        waiting.set(id, finish)
        try { ws.send(JSON.stringify({ id, method, params })) } catch { finish(null) }
      }),
      // A process.exit while the socket is still closing, or right after it closed, aborts node on Windows: wait for the close (bounded)
      // and let the closed handle settle.
      close: async () => {
        if (ws.readyState < 3) {
          const gone = new Promise((done) => ws.addEventListener('close', done))
          ws.close()
          await Promise.race([gone, new Promise((done) => setTimeout(done, 1000))])
        }
        await new Promise((done) => setTimeout(done, 100))
      },
    }
  },
})

// ---- the PC's build tools ----
const realTools = () => {
  const sdk = process.env.ANDROID_HOME
  const base = sdk ? join(sdk, 'build-tools', '36.0.0') : null
  const aapt2 = base ? join(base, process.platform === 'win32' ? 'aapt2.exe' : 'aapt2') : null
  const signer = base ? join(base, 'lib', 'apksigner.jar') : null
  const java = process.env.JAVA_HOME ? join(process.env.JAVA_HOME, 'bin', process.platform === 'win32' ? 'java.exe' : 'java') : 'java'
  const out = (cmd, args) => {
    const r = spawnSync(cmd, args, { encoding: 'utf8', windowsHide: true, timeout: 60000 })
    return r.error !== undefined || r.status !== 0 ? null : r.stdout
  }
  return {
    ready: () => aapt2 !== null && existsSync(aapt2) && existsSync(signer) && out(java, ['-version']) !== null,
    badging: (apk) => out(aapt2, ['dump', 'badging', apk]),
    certs: (apk) => out(java, ['-jar', signer, 'verify', '--print-certs', apk]),
  }
}
export function apkPackage(badging) {
  const line = badging?.split('\n').find((l) => l.startsWith('package:'))
  if (line === undefined) return null
  const name = line.match(/ name='([^']*)'/)?.[1] ?? null
  const version = line.match(/ versionCode='(\d+)'/)?.[1] ?? null
  const label = badging.match(/^application-label:'([^']*)'/m)?.[1] ?? null
  return { name, label, version: version === null ? null : Number(version), split: /(^| )split='/m.test(badging) }
}
// The one signer's certificate hash, or null when there is not exactly one.
export function apkSigner(certs) {
  if (certs === null || certs === undefined) return null
  const lines = [...certs.matchAll(/^Signer #(\d+) certificate SHA-256 digest: ([0-9a-f]{64})\s*$/gm)]
  const numbers = new Set([...certs.matchAll(/^Signer #(\d+) /gm)].map((m) => m[1]))
  return lines.length === 1 && numbers.size === 1 && lines[0][1] === '1' ? lines[0][2] : null
}

// ---- the step runner ----
const NAME_RE = /^(?:[0-9a-f]{16}-[a-z0-9][a-z0-9-]{0,39}\.(?:bin|rtb|txt)|local-[0-9]{8}\.(?:bin|rtb))$/
const AS_RE = /^[a-z0-9][a-z0-9-]{0,39}\.(?:bin|rtb|txt)$/
const LOCAL_NAME_RE = /^local-[0-9]{8}\.(?:bin|rtb)$/
const MARK_RE = /^TF [0-9a-f]{8}$/
const KEY_NAME_RE = /(^|[\\/])(key\.txt|keystore\.properties|adbkey)$|\.(jks|keystore|p12)$/i
// A drive with no root (`C:x`) is read from that drive's own current folder, so its text does not say which file it is.
const DRIVE_ONLY_RE = /^[a-z]:(?![\\/])/i
const STEP_OPTIONS = Object.freeze({
  install: ['--src', '--expect-sha256'], put: ['--src', '--as'], import: ['--name'], save: ['--format'], get: ['--name'], rm: ['--name'], check: ['--mark'],
})
const MAX_PUT = 64 * 1024 * 1024
const PUSH_MS = 120000

class End extends Error {
  constructor(code, word = null, extra = {}) { super(`end ${code}`); this.code = code; this.word = word; this.extra = extra }
}

function stepGrammar(opts, sep, die) {
  if (sep >= 0) die(2, 'tabfolder takes no adb arguments after --')
  const step = opts[0]
  if (!STEP_NAMES.includes(step)) die(2, `tabfolder takes: ${STEP_NAMES.join('|')} or measure`)
  const names = ['--serial', '--log', '--lease', '--token', ...(STEP_OPTIONS[step] ?? [])]
  const given = new Map()
  for (let i = 1; i < opts.length; i += 2) {
    const k = opts[i], v = opts[i + 1]
    if (!names.includes(k) || given.has(k) || v === undefined || v.startsWith('--')) die(2, `tabfolder ${step}: unexpected, repeated or valueless option (allowed, each once with a value: ${names.join(' ')})`)
    given.set(k, v)
  }
  const lease = given.get('--lease'), token = given.get('--token')
  if (lease === undefined || !LEASE_RE.test(lease)) die(2, 'tabfolder needs --lease <request id>')
  if (token === undefined || !TOKEN_RE.test(token) || token === lease) die(2, 'tabfolder needs --token <16-128 letters, digits or dashes>')
  const need = (key, test, text) => {
    const v = given.get(key)
    if (v === undefined || !test(v)) die(2, `tabfolder ${step} needs ${key} ${text}`)
    return v
  }
  const args = {}
  if (step === 'install') { args.src = need('--src', () => true, '<apk>'); args.expect = need('--expect-sha256', (v) => HASH.test(v), '<64 hex>') }
  if (step === 'put') { args.src = need('--src', () => true, '<file in the run folder>'); args.as = need('--as', (v) => AS_RE.test(v), '<slug.bin|rtb|txt>') }
  if (step === 'import' || step === 'get' || step === 'rm') args.name = need('--name', (v) => NAME_RE.test(v), '<a name the guard made>')
  if (step === 'import' && !/\.(bin|rtb)$/.test(args.name)) die(2, 'tabfolder import needs a .bin or .rtb name')
  if (step === 'save') args.format = need('--format', (v) => v === 'bin' || v === 'rtb', 'bin|rtb')
  if (step === 'check') args.mark = need('--mark', (v) => MARK_RE.test(v), '"TF <8 hex>"')
  return { step, lease, token, args }
}

async function runStep(ctx) {
  const { opts, sep, serial, log, logLine, die, spawnAdb, controller } = ctx
  const { step, lease, token, args } = stepGrammar(opts, sep, die)
  const rules = ctx.rules ?? RULES
  const paths = PATHS
  const spec = rules.table[step]
  const row = (ctx.measured ?? MEASURED)[serial]
  const net = ctx.net ?? realNet
  const clock = ctx.now ?? Date.now
  const sleep = ctx.sleep ?? ((ms) => new Promise((done) => setTimeout(done, ms)))
  const random = ctx.random ?? (() => randomBytes(8).toString('hex'))
  const label = `TABFOLDER ${step} request=${lease}`
  const port = row?.ports[0]
  const started = clock()
  const deadline = started + spec.lease * 1000
  const machine = newMachine(step)
  let debt = 'unknown', debtWritten = false, grantPlace = 'drop', scratch = false, forwarded = false, link = null, laterPressed = false

  // ---- host and device commands ----
  // `late` marks an end that the step's time limit caused: a wait that meets one ends with its own code.
  const expired = (code, word) => Object.assign(new End(code, word), { late: true })
  // The bound of the next command or message, never more than the time left; past the limit there is none.
  const bounded = (timeout, code = 4, word = 'adb') => {
    const room = deadline - clock()
    if (!(room > 0)) throw expired(code, word)
    return Math.max(1, Math.min(timeout, Math.floor(room)))
  }
  // `exempt` is for the clean-up, the forward removal and the abort stop: they are sent past the limit too.
  const adb = (list, timeout = 60000, exempt = false) => {
    const bound = exempt ? timeout : bounded(timeout)
    logLine(`${label} intent adb=${list[0]}`)
    return spawnAdb(['-s', serial, ...list], { windowsHide: true, timeout: bound, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024 })
  }
  // Sends one device command and returns what it said. The script text, the token and adb's own words are never logged.
  const device = (body, { timeout = 60000, timedOut = null, probes = null, exempt = false } = {}) => {
    const script = header() + readingFns() + folderProofFn(rules.folder, paths) + recordFns(paths, lease)
      + `ready() {\n${rules.ready.map((part) => readyPart(part, row)).join('')}return 0\n}\n`
      + `reader_off() { v=$(reader_word); case $v in off) return 0 ;; on) say no reader ;; *) say no unread ;; esac; return 1; }\n`
      + `${body}\nfinish_out\n`
    logLine(`${label} intent script=${sha256(script).slice(0, 12)}`)
    const r = adb(['shell', script], timeout, exempt)
    if (r.error?.code === 'ETIMEDOUT' && timedOut !== null) throw timedOut
    if (r.error !== undefined || r.status !== 0) throw clock() >= deadline ? expired(4, 'adb') : new End(4, 'adb')
    const lines = (r.stdout ?? Buffer.alloc(0)).toString('utf8').split('\n').map((l) => l.replace(/\r$/, ''))
    if (lines.pop() !== '' || lines.pop() !== 'TF end') throw new End(90)
    const got = new Map(), probe = []
    for (const line of lines) {
      const m = line.match(/^TF ([a-z0-9]+) ([A-Za-z0-9]+)$/)
      if (m !== null && !got.has(m[1])) got.set(m[1], m[2])
      else if (probes !== null && (line === '' || line.startsWith('ADBG-'))) probe.push(line)
      else throw new End(90)
    }
    if (got.has('front') && MACHINE_STEPS.includes(step)) advance(rules.state, machine, `front:${got.get('front')}`)
    return { got, probe: probe.join('\n') }
  }
  const refusal = (got) => {
    const word = got.get('no')
    if (word === undefined) return null
    return Object.hasOwn(READY_WORDS, word) ? new End(93, READY_WORDS[word]) : new End(90)
  }
  const readyCall = (fronts, reader = false) => `ready ${shq(fronts.join(' '))}${reader && spec.reader === 'on' ? ' && reader_off' : ''}`
  // Runs `command` only when the ready check of `fronts` holds, in the same device command.
  const guarded = (fronts, command, { reader = false, ...more } = {}) => {
    const { got, probe } = device(`if ${readyCall(fronts, reader)}; then\n${command}\nfi`, more)
    const bad = refusal(got)
    if (bad !== null) throw bad
    return { got, probe }
  }
  // The only commands of the profile that stop, open or install the app or press the screen, each with its ready check in the same command.
  // A tap's free values are two integers and, for Save only, the export name, which must be a whole `local-*` name: that press goes out only
  // while the folder is proved and the name is still free, in the same device command.
  const send = (kind, front, x, y, exportName = null) => {
    if (exportName !== null && !LOCAL_NAME_RE.test(exportName)) throw new End(6, 'picker')
    const text = {
      stop: () => `am force-stop ${APP} >/dev/null`,
      open: () => `am start -n ${APP}/${ACT} >/dev/null`,
      // `--pkg` makes Android refuse an APK of any other package before it replaces anything, whatever the PC's tools said.
      install: () => `pm install -r --user 0 --pkg ${APP} ${paths.priv}/in.apk >/dev/null`,
      tap: () => {
        if (![x, y].every((n) => Number.isInteger(n) && n >= 0)) throw new End(6, 'picker')
        return `input tap ${x} ${y}`
      },
    }[kind]()
    const reader = kind === 'tap' && spec.reader === 'on' ? ' && reader_off' : ''
    let fixed = kind === 'install' ? `{ ${text}; say sent $?; }` : `${text} && say sent 0`
    if (exportName !== null) {
      const target = `${shq(paths.dir)}/${exportName}`
      fixed = `folder_ok && { { [ ! -e ${target} ] && [ ! -h ${target} ]; } || { say taken 1; false; }; } && ${fixed}`
    }
    const { got } = device(`ready ${shq(front.join(' '))}${reader} && ${fixed}`, kind === 'install' ? { timeout: PUSH_MS, timedOut: new End(85, 'install-open') } : {})
    const bad = refusal(got)
    if (bad !== null) throw bad
    if (exportName !== null) {
      if (got.get('folder') !== 'ok') throw new End(4, 'folder')
      if (got.has('taken')) throw new End(4, 'file')
    }
    if (!got.has('sent')) throw new End(4, 'adb')
  }
  // Read again right before the abort stop: with the lease over, the app may be another session's run.
  const leaseLive = () => {
    try {
      const grant = controller.ctl.leaseGrant({ root: controller.root, request: lease, token, now: clock() })
      return grant.pool === row.pool && grant.serial === serial.toLowerCase()
    } catch { return false }
  }
  // The one command with no check: it stops the test app whatever is in front, and only the state table leads here.
  const abortStop = () => {
    if (!leaseLive()) return false
    try {
      const { got } = device(`am force-stop ${APP} >/dev/null && say sent 0`, { exempt: true })
      return got.has('sent')
    } catch { return false }
  }
  const front = (exempt = false) => {
    const { got } = device(`home_pkg; read_c1\nf=$(focus_word "$C1" "$S1")\ncase $f in none|many|odd) f=unread ;; esac\nsay front $f`, { exempt })
    return got.get('front') ?? 'unread'
  }
  const folderDo = (command, more) => {
    const { got, probe } = device(`if folder_ok; then\n${command}\nfi`, more)
    if (got.get('folder') !== 'ok') throw new End(4, 'folder')
    return { got, probe }
  }
  const folderProof = () => {
    if (spec.folder !== 'yes') return
    folderDo(':')
  }
  const foreignCheck = () => {
    if (spec.foreign !== '94') return
    const { got } = spec.folder === 'yes' ? folderDo('say foreign $(foreign)') : device('say foreign $(foreign)')
    const n = got.get('foreign')
    if (!/^\d{1,6}$/.test(n ?? '')) throw new End(90)
    if (n !== '0') throw new End(94, null, { count: n })
  }
  const openingChecks = (fronts) => {
    const { got } = device(`if ${readyCall(fronts, true)}; then say ok 0; fi`)
    const bad = refusal(got)
    if (bad !== null) throw bad
    if (!got.has('ok')) throw new End(90)
  }
  const pageCheck = () => { if (spec.page !== 'none') guarded(spec.page, 'say ok 0') }
  const clean = () => {
    const files = ['raw.xml', 'list.xml', 'save.xml', 'in.apk', 'xfer'].map((n) => shq(`${paths.priv}/${n}`))
    const { got } = device(`rm -f ${files.join(' ')}\nif ${files.map((f) => `[ -e ${f} ]`).join(' || ')}; then say left 1; else say left 0; fi`, { exempt: true })
    return got.get('left') === '0'
  }
  const waitFor = async (code, word, probe, limit = deadline) => {
    for (;;) {
      let v
      try { v = await probe() } catch (e) {
        if (e instanceof End && e.late) throw new End(code, word)
        throw e
      }
      if (v) return v
      if (clock() >= limit) throw new End(code, word)
      await sleep(500)
    }
  }

  // ---- lease and debt ----
  const leaseCheck = () => {
    const parts = rules.lease
    if (controller === null) throw new End(88, 'lease-state')
    let grant = null
    try { grant = controller.ctl.leaseGrant({ root: controller.root, request: lease, token, now: clock() }) } catch (e) {
      const known = /^Request belongs to another holder|^Lease is not live/.test(String(e?.message))
      if (!known) throw new End(88, 'lease-state')
      if (parts.includes('live')) throw new End(87, 'lease')
    }
    if (grant !== null) {
      if (parts.includes('pool') && grant.pool !== row.pool) throw new End(87, 'lease')
      if (parts.includes('member') && grant.serial !== serial.toLowerCase()) throw new End(87, 'lease')
      if (parts.includes('ports') && !(grant.ports?.min === row.ports[0] && grant.ports?.max === row.ports[1])) throw new End(87, 'lease')
      if (parts.includes('time-left') && !(Date.parse(grant.expiresAt) - clock() >= spec.lease * 1000)) throw new End(87, 'time-left')
    }
    if (parts.includes('lock') && row.lock && existsSync(lockPath())) throw new End(87, 'lock')
    if (parts.includes('reset') && spec.reset === 'refused' && grant?.resetRequired === true) throw new End(87, 'reset-owed')
  }
  const debtPath = shq(`${paths.priv}/debt`)
  const readDebt = () => {
    const { got } = device(`if [ -e ${debtPath} ] || [ -h ${debtPath} ]; then say debt yes; else say debt no; fi`)
    debt = got.get('debt') === 'no' ? 'none' : 'owed'
    if (debt === 'owed' && spec.debt === 'refused') throw new End(87, 'debt')
  }

  // ---- the page ----
  const dropForward = () => { if (spec.forward !== 'none') adb(['forward', '--remove', `tcp:${port}`], 60000, true) }
  const processes = () => {
    const proc = shq(paths.proc)
    const { got } = device(`np=0
for n in $(pidof ${APP}); do
  case $n in *[!0-9]*) continue ;; esac
  c=$(tr '\\0' '\\n' < ${proc}/$n/cmdline | head -n 1)
  # A process whose name cannot be read counts as running, and is never the one connected to.
  if [ -z "$c" ]; then np=$((np+1)); continue; fi
  [ "$c" = ${APP} ] || continue
  np=$((np+1)); say pid$np $n
done
say procs $np`)
    return { count: Number(got.get('procs') ?? 'x'), pid: got.get('pid1') }
  }
  const connect = async () => {
    const { count, pid } = processes()
    if (count !== 1 || !/^\d{1,7}$/.test(pid ?? '')) throw new End(5)
    dropForward()
    if (adb(['forward', `tcp:${port}`, `localabstract:webview_devtools_remote_${pid}`]).status !== 0) throw new End(5)
    forwarded = true
    let version, list
    const versionBound = bounded(5000, 6, 'time')
    try { version = await net.getJson(port, '/json/version', versionBound) } catch { throw new End(5) }
    const listBound = bounded(5000, 6, 'time')
    try { list = await net.getJson(port, '/json', listBound) } catch { throw new End(5) }
    const pages = Array.isArray(list) ? list.filter((t) => t?.type === 'page') : []
    if (spec.binding === 'yes' && version?.['Android-Package'] !== APP) throw new End(96)
    const page = pages[0]
    if (spec.binding === 'yes' && (pages.length !== 1 || page.webSocketDebuggerUrl !== `ws://127.0.0.1:${port}/devtools/page/${page.id}`)) throw new End(96)
    const socketBound = bounded(5000, 6, 'time')
    try { link = await net.socket(page?.webSocketDebuggerUrl, socketBound) } catch { throw new End(5) }
  }
  const evaluate = async (req) => {
    const bound = bounded(30000, 6, 'time')
    const m = await link.send('Runtime.evaluate', { expression: `(${pageAgent})(/*tf*/${JSON.stringify(req)})`, returnByValue: true, awaitPromise: true, userGesture: true }, bound)
    if (m === null || m === undefined) throw clock() >= deadline ? expired(6, 'time') : new End(5)
    if (m.error !== undefined || m.result?.exceptionDetails !== undefined) throw new End(6, 'element')
    return m.result?.result?.value
  }
  const look = async () => {
    const v = await evaluate({ op: 'look' })
    const flags = ['wide', 'home', 'homeShown', 'rows', 'shell', 'mark', 'leave']
    if (!(v !== null && typeof v === 'object' && flags.every((k) => typeof v[k] === 'boolean') && Array.isArray(v.dialogs) && v.dialogs.every((d) => typeof d === 'string'))) throw new End(6, 'element')
    return v
  }
  const has = (v, kind) => v.dialogs.includes(kind)
  const failOnError = (v) => { if (has(v, 'error') || has(v, 'failed')) throw new End(6, 'app-error') }
  // One press: the front is checked right before, as its own command. `event` is recorded as the press leaves the PC.
  const press = async (target, event = null) => {
    pageCheck()
    if (event !== null) advance(rules.state, machine, event)
    return (await evaluate({ op: 'press', target })) === 'pressed'
  }
  const pressOr = async (target, word = 'element', event = null) => { if (!(await press(target, event))) throw new End(6, word) }
  // Every dialog press waits until the dialog has been open for a second: the app discards an earlier answer.
  const pressDialog = async (kind, target, word = 'element', event = null) => {
    await sleep(1000)
    const v = await look()
    if (kind !== 'leave' && !has(v, kind)) return false
    await pressOr(target, word, event)
    return true
  }
  const dialogGone = async (kind, word) => waitFor(6, word, async () => !has(await look(), kind), Math.min(deadline, clock() + 5000))
  // Answers what may be answered anywhere: a notice gets OK, the update offer and its reminder their two presses.
  const answerStanding = async (v) => {
    failOnError(v)
    if (has(v, 'offer')) {
      if (await pressDialog('offer', 'later', 'update-offer')) { laterPressed = true; await dialogGone('offer', 'update-offer') }
      return true
    }
    if (has(v, 'reminder')) {
      if (!laterPressed) throw new End(6, 'question')
      if (await pressDialog('reminder', 'remind-week', 'update-offer')) { laterPressed = false; await dialogGone('reminder', 'update-offer') }
      return true
    }
    if (has(v, 'notice')) {
      if (await pressDialog('notice', 'notice-ok')) await sleep(300)
      return true
    }
    return false
  }
  const question = (v) => has(v, 'question') || has(v, 'other')
  const waitHome = async () => {
    let settled = null
    await waitFor(6, 'time', async () => {
      const v = await look()
      settled = v
      if (await answerStanding(v)) return false
      if (question(v)) throw new End(6, 'question')
      return v.home && v.dialogs.length === 0
    }).catch((e) => {
      if (e instanceof End && e.word === 'time' && settled !== null && !settled.home && settled.dialogs.length === 0) throw new End(6, 'not-home')
      throw e
    })
  }
  // No dialog may be open when the guard presses its own row.
  const clearDialogs = async () => waitFor(6, 'time', async () => {
    const v = await look()
    if (await answerStanding(v)) return false
    if (question(v)) throw new End(6, 'question')
    return v.dialogs.length === 0
  })
  const openDataPage = async () => {
    await clearDialogs()
    let v = await look()
    if (!v.shell) {
      // The sidebar's entry: the new chat screen's sidebar has its own, the classic rail has it on itself or in its menu.
      const fromSidebar = async () => {
        if (await press('settings') || await press('rail-settings')) return true
        if (!(await press('rail-menu'))) return false
        await sleep(500)
        await pressOr('rail-settings')
        return true
      }
      // Home's menu on the phone layout, else the sidebar. A chat can have it closed, and on the phone layout starts so. Only
      // then may the opener be pressed: the new chat header's back closes a sidebar that is open.
      if (await press('menu')) { await sleep(500); await pressOr('drawer-settings') }
      else if (!(await fromSidebar())) {
        await pressOr('open-sidebar')
        await sleep(500)
        await waitFor(6, 'element', fromSidebar, Math.min(deadline, clock() + 10000))
      }
      await waitFor(6, 'element', async () => (await look()).shell, Math.min(deadline, clock() + 10000))
    }
    await sleep(500)
    if (!(await look()).rows) {
      await pressOr('data-page')
      await sleep(500)
    }
    await clearDialogs()
  }

  // ---- the picker ----
  const dump = (screen, names) => {
    const probes = screenProbes(serial, screen, names, ctx.saf)
    const file = { raw: shq(`${paths.priv}/raw.xml`), list: shq(`${paths.priv}/list.xml`), save: shq(`${paths.priv}/save.xml`) }
    const body = subtreeAwk(`${row.picker}:id/dir_list`, file.raw, file.list)
      + subtreeAwk(`${row.picker}:id/container_save`, file.raw, file.save)
      + `${probes.map((k) => ctx.probeStatement(k, file[k.file])).join('; ')}; rm -f ${file.list} ${file.save}`
    scratch = true
    const at = clock()
    const { probe } = guarded(spec.dump === 'none' ? FRONT_WORDS : spec.dump, `mkpriv\n${ctx.dumpWrap(file.raw, body)}`, { reader: true, probes: true, timeout: 60000 })
    if (probe.includes('ADBG-RM-FAILED')) throw new End(85, 'leftover')
    const target = probe.includes('ADBG-DUMP=0') ? judgeProbes(probes, ctx.parseProbe(probe, probes)) : null
    return { at, target }
  }
  // A file or folder screen that has just opened can still be filling: up to three looks, each with the ready check and the whole proof, and
  // nothing pressed in between. A front that is no longer the picker ends the step from the ready check.
  const openedDump = async (screen, names) => {
    let proof = dump(screen, names)
    for (let looks = 1; looks < 3 && proof.target === null && clock() + 2000 < deadline; looks++) {
      await sleep(2000)
      proof = dump(screen, names)
    }
    return proof
  }
  // A dump is good for ten seconds, by this PC's clock; a negative age fails too.
  const tap = (proof, exportName = null) => {
    if (proof.target === null) throw new End(6, 'picker')
    const age = clock() - proof.at
    if (!(age >= 0 && age <= 10000)) throw new End(6, 'picker')
    send('tap', spec.tap === 'none' ? FRONT_WORDS : spec.tap, proof.target.x, proof.target.y, exportName)
  }
  // Waits until the picker is in front; a question or an error in the app ends the wait.
  const pickerUp = () => waitFor(6, 'time', async () => {
    const word = front()
    if (word === 'picker') return true
    if (word === 'app') {
      const v = await look()
      failOnError(v)
      if (question(v)) { advance(rules.state, machine, 'question'); throw new End(6, 'question') }
    }
    return false
  })
  const pickerGone = () => waitFor(6, 'picker', async () => front() === 'app', Math.min(deadline, clock() + 15000))

  // ---- files ----
  const newName = (tail) => `${random()}-${tail}`
  // A record that does not read back ends the step: what it would name must not be made or counted as own.
  const record = (name, value) => {
    if (!device(`rec_set ${name} ${value} && say noted 0`).got.has('noted')) throw new End(4, 'file')
  }
  // Makes a new own file in the test folder from a text: recorded before it exists, hashed after.
  const writeMarker = () => {
    const name = newName('mk.txt')
    const content = 'tabfolder marker\n'
    const target = `${shq(paths.dir)}/${name}`
    const { got } = folderDo(`if [ ! -e ${target} ] && [ ! -h ${target} ] && rec_set ${name} pending; then\n  set -C; printf '%s' ${shq(content)} > ${target}; set +C\n`
      + `  if [ -f ${target} ] && [ "$(sum ${target})" = ${sha256(content)} ] && rec_set ${name} ${sha256(content)}; then say made 0; fi\nfi`)
    if (!got.has('made')) throw new End(4, 'file')
    return name
  }
  // Puts local bytes into the test folder under `name`; the tablet's own hash must equal the PC's.
  const putFile = (local, name, hash) => {
    const xfer = shq(`${paths.priv}/xfer`)
    const target = `${shq(paths.dir)}/${name}`
    recordPending(name)
    scratch = true
    if (adb(['push', local, `${paths.priv}/xfer`], PUSH_MS).status !== 0) throw new End(4, 'adb')
    const { got } = folderDo(`if [ ! -e ${target} ] && [ ! -h ${target} ]; then cp ${xfer} ${target}; fi\nrm -f ${xfer}\nsay sum $(sum ${target})`)
    if (got.get('sum') !== hash) throw new End(4, 'file')
    record(name, hash)
  }
  const recordPending = (name) => {
    const target = `${shq(paths.dir)}/${name}`
    const { got } = folderDo(`if [ ! -e ${target} ] && [ ! -h ${target} ]; then rec_set ${name} pending && say new 0; fi`)
    if (!got.has('new')) throw new End(4, 'file')
  }
  const ownFile = (name) => {
    const { got } = folderDo(`r=$(rec_get ${name})\nif is_own ${name} "$r"; then say rec $r; say size $(stat -c %s ${shq(paths.dir)}/${name}); fi`)
    const hash = got.get('rec')
    if (hash === undefined || !HASH.test(hash)) throw new End(4, 'file')
    return { hash, size: got.get('size') }
  }
  const removeOne = (name) => {
    const { got } = folderDo(`own_rm ${name} "$(rec_get ${name})"\nif [ -e ${shq(paths.dir)}/${name} ] || [ -h ${shq(paths.dir)}/${name} ]; then say gone 1; else say gone 0; rec_del ${name}; fi`)
    if (got.get('gone') !== '0') throw new End(4, 'file')
  }
  // True when a recorded file is still there after the removal.
  const removeAll = () => {
    const n = folderDo('own_rm_all\nsay kept $(kept)').got.get('kept')
    if (!/^\d{1,6}$/.test(n ?? '')) throw new End(90)
    return n !== '0'
  }

  // ---- steps ----
  const buildHash = () => {
    const { got } = device(`p=$(pm path ${APP})
case $p in
  '') say build absent ;;
  *"$NL"*) say build split ;;
  package:*/base.apk) say build $(sum "\${p#package:}") ;;
  *) say build split ;;
esac`)
    return got.get('build') ?? 'absent'
  }
  const modelOk = () => device(`if [ "$(getprop ro.product.model)" = ${shq(ROWS[serial].model)} ]; then say model ok; fi`).got.has('model')
  const stopped = () => processes().count === 0

  const steps = {
    async start() {
      scratch = true
      const dir = ctx.guardDir ?? dirname(fileURLToPath(import.meta.url))
      const digest = (file) => { try { return sha256(readFileSync(join(dir, file))).slice(0, 16) } catch { return 'unreadable' } }
      const from = /[\\/]\.claude[\\/]worktrees[\\/]/.test(dir) ? 'worktree' : 'main'
      logLine(`${label} guard=${from} adbg=${digest('adbg.mjs')} tabfolder=${digest('tabfolder.mjs')} control=${digest('../../../.claude/scripts/workflow-control.mjs')}`)
      if (!modelOk()) throw new End(4, 'model')
      const build = buildHash()
      logLine(`${label} build=${build}`)
      if (build === 'absent') throw new End(4, 'app-missing')
      send('stop', spec.stop === 'none' ? FRONT_WORDS : spec.stop)
      const until = clock() + row.homeWaitMs
      let gone = false
      for (;;) {
        gone = stopped()
        const home = front() === 'home'
        if (gone && home) break
        if (clock() >= until) {
          if (!gone) throw new End(85, debt === 'owed' ? 'owed' : 'app-running')
          throw new End(93, 'front')
        }
        await sleep(500)
      }
      send('open', spec.open === 'none' ? FRONT_WORDS : spec.open)
      await waitFor(5, null, async () => {
        try { await connect(); return true } catch (e) { if (e instanceof End && e.code === 5) return false; throw e }
      }, Math.min(deadline, clock() + 30000))
      if (debt === 'owed') await settle()
      await waitHome()
      folderProof()
      foreignCheck()
      // Leftovers go the same way as in `rm` and `end`; then the two folders the self-test keeps.
      if (removeAll()) throw new End(85, 'leftover')
      const made = folderDo(`for n in a b; do if [ ! -e ${shq(paths.dir)}/$n ] && [ ! -h ${shq(paths.dir)}/$n ]; then mkdir ${shq(paths.dir)}/$n; rec_set $n dir || { say norec 0; break; }; fi; done\nsay done 0`)
      if (made.got.has('norec')) throw new End(4, 'file')
      return settled ? 'undone' : 'done'
    },

    async install() {
      if (DRIVE_ONLY_RE.test(args.src)) throw new End(4, 'apk')
      const tools = ctx.tools ?? realTools()
      if (!tools.ready()) throw new End(88, 'tool')
      const installed = device(`p=$(pm path ${APP})
case $p in
  '') say base absent ;;
  *"$NL"*) say base split ;;
  package:*/base.apk) say base one ;;
  *) say base split ;;
esac`).got.get('base')
      if (installed === 'absent') throw new End(4, 'app-missing')
      if (installed !== 'one') throw new End(4, 'apk')
      const folder = mkdtempSync(join(tmpdir(), 'tabfolder-'))
      try {
        const copy = join(folder, 'new.apk'), old = join(folder, 'installed.apk')
        let data
        try {
          if (!lstatSync(args.src).isFile()) throw new End(4, 'apk')
          copyFileSync(args.src, copy)
          data = readFileSync(copy)
        } catch { throw new End(4, 'apk') }
        if (sha256(data) !== args.expect) throw new End(4, 'apk')
        const info = apkPackage(tools.badging(copy))
        const code = device(`say code $(dumpsys package ${APP} | grep -o 'versionCode=[0-9]*' | head -n 1 | sed 's/.*=//')`).got.get('code')
        if (info === null || info.name !== APP || info.split || info.label !== APP_LABEL || info.version === null || !/^\d+$/.test(code ?? '') || info.version < Number(code)) throw new End(4, 'apk')
        if (apkSigner(tools.certs(copy)) !== TEST_CERT) throw new End(4, 'apk')
        const where = device(`p=$(pm path ${APP})\nsay dir $(printf '%s' "\${p#package:}" | od -An -v -tx1 | tr -d ' \\n')`).got.get('dir')
        const remote = /^(?:[0-9a-f]{2})+$/.test(where ?? '') ? Buffer.from(where, 'hex').toString('utf8') : null
        if (remote === null || !/^\/data\/app\/[A-Za-z0-9_.~=/+-]+\/base\.apk$/.test(remote)) throw new End(4, 'apk')
        if (adb(['pull', remote, old], PUSH_MS).status !== 0) throw new End(4, 'apk')
        const theirs = apkSigner(tools.certs(old))
        rmSync(old, { force: true })
        if (theirs !== TEST_CERT) throw new End(4, 'apk')
        device('mkpriv')
        scratch = true
        if (adb(['push', copy, `${paths.priv}/in.apk`], PUSH_MS).status !== 0) throw new End(4, 'apk')
        const pushed = device(`say sum $(sum ${shq(`${paths.priv}/in.apk`)})`).got.get('sum')
        if (pushed !== args.expect) throw new End(4, 'apk')
        send('install', spec.install === 'none' ? FRONT_WORDS : spec.install)
        if (!clean()) throw new End(85, 'leftover')
        if (buildHash() !== args.expect) throw new End(4, 'build')
      } finally { rmSync(folder, { recursive: true, force: true }) }
      return 'done'
    },

    async put() {
      const src = args.src
      let data
      try {
        const stat = lstatSync(src)
        if (!stat.isFile() || stat.size > MAX_PUT || resolve(dirname(src)).toLowerCase() !== resolve(dirname(log)).toLowerCase()
          || DRIVE_ONLY_RE.test(src) || KEY_NAME_RE.test(basename(resolve(src))) || !/\.(bin|rtb|txt)$/.test(src)) throw new End(4, 'file')
        data = readFileSync(src)
      } catch { throw new End(4, 'file') }
      const name = newName(args.as)
      const hash = sha256(data)
      putFile(src, name, hash)
      out.name = name; out.size = String(data.length); out.sha256 = hash
      return 'done'
    },

    async get() {
      const { hash } = ownFile(args.name)
      const local = join(dirname(log), args.name)
      if (existsSync(local)) throw new End(4, 'file')
      const xfer = shq(`${paths.priv}/xfer`)
      scratch = true
      folderDo(`mkpriv\ncp ${shq(paths.dir)}/${args.name} ${xfer}\nsay done 0`)
      if (adb(['pull', `${paths.priv}/xfer`, local], PUSH_MS).status !== 0) throw new End(4, 'adb')
      let data
      try { data = readFileSync(local) } catch { throw new End(4, 'file') }
      if (sha256(data) !== hash) { rmSync(local, { force: true }); throw new End(4, 'file') }
      out.name = args.name; out.size = String(data.length); out.sha256 = hash
      return 'done'
    },

    async rm() {
      ownFile(args.name)
      removeOne(args.name)
      return 'done'
    },

    async end() {
      const kept = removeAll()
      scratch = true
      if (!clean()) throw new End(85, 'leftover')
      dropForward()
      send('stop', spec.stop === 'none' ? FRONT_WORDS : spec.stop)
      await waitFor(85, 'app-running', async () => stopped(), clock() + row.homeWaitMs)
      if (kept) throw new End(85, 'leftover')
      return 'done'
    },

    async check() {
      await connect()
      const v = await look()
      if (!v.homeShown) throw new End(6, 'not-home')
      const there = await evaluate({ op: 'has-text', text: args.mark })
      if (typeof there !== 'boolean') throw new End(6, 'element')
      return there ? 'present' : 'absent'
    },

    async import() {
      ownFile(args.name)
      await connect()
      await landscape()
      const marker = writeMarker()
      await openDataPage()
      await pressOr('restore-row')
      await answerQuestion(null)
      await answerQuestion('open')
      await pickerUp()
      const proof = await openedDump('file', { marker, row: args.name })
      await evaluate({ op: 'mark' })
      tap(proof)
      await pickerGone()
      let asked = 0
      await waitFor(6, 'time', async () => {
        const v = await look()
        if (!v.mark) return true
        failOnError(v)
        if (has(v, 'notice')) { await answerStanding(v); return false }
        if (question(v)) {
          if (!args.name.endsWith('.rtb') || asked > 0 || has(v, 'other')) throw new End(6, 'question')
          if (await pressDialog('question', 'yes')) { asked++; await dialogGone('question', 'question') }
        }
        return false
      })
      await waitHome()
      return 'done'
    },

    async save() {
      await connect()
      await landscape()
      const day = device(`say day $(date +%Y%m%d)`).got.get('day')
      if (!/^\d{8}$/.test(day ?? '')) throw new End(90)
      const name = `local-${day}.${args.format}`
      const target = `${shq(paths.dir)}/${name}`
      if (folderDo(`if [ -e ${target} ] || [ -h ${target} ]; then say there 1; fi`).got.has('there')) throw new End(4, 'file')
      const marker = writeMarker()
      await openDataPage()
      await pressOr('backup-row')
      await sleep(500)
      await pressOr(`format-${args.format}`)
      await pressOr('start', 'element', 'open')
      let continued = false
      await waitFor(6, 'time', async () => {
        const v = await look()
        failOnError(v)
        if (v.leave || question(v)) {
          advance(rules.state, machine, 'question')
          if (!v.leave || args.format !== 'bin' || continued || question(v)) throw new End(6, 'question')
          const word = front()
          if (machine.state !== 'asked') throw word === 'picker' ? new End(6, 'question') : new End(93, 'unread')
          await sleep(1000)
          await pressOr('continue', 'element', 'continue')
          continued = true
          await waitFor(6, 'element', async () => !(await look()).leave, Math.min(deadline, clock() + 5000))
          return false
        }
        return front() === 'picker'
      })
      const proof = await openedDump('save', { marker, row: name })
      recordPending(name)
      tap(proof, name)
      await pickerGone()
      await waitFor(6, 'time', async () => {
        const v = await look()
        failOnError(v)
        if (has(v, 'done')) { if (await pressDialog('done', 'result-ok')) await dialogGone('done', 'element'); return true }
        // With a card still running, a notice is answered and says nothing about the export.
        if (has(v, 'notice')) { await answerStanding(v); return !has(v, 'running') }
        if (question(v)) throw new End(6, 'question')
        return false
      })
      let last = null
      const size = await waitFor(4, 'file', async () => {
        const got = folderDo(`if [ -f ${target} ] && [ ! -h ${target} ]; then say size $(stat -c %s ${target}); fi`).got.get('size')
        if (got !== undefined && got !== '0' && got === last) return got
        last = got ?? null
        return false
      }, Math.min(deadline, clock() + 15000))
      const hash = folderDo(`say sum $(sum ${target})`).got.get('sum')
      if (!HASH.test(hash ?? '')) throw new End(4, 'file')
      record(name, hash)
      out.name = name; out.size = size; out.sha256 = hash
      return 'done'
    },

    async grant() {
      await connect()
      await landscape()
      const count = async () => {
        const r = await evaluate({ op: 'invoke', cmd: 'saf_measure_release', args: { canon: COUNT_KEY } })
        return r?.ok === true && Number.isInteger(r.value?.grants) && r.value.grants >= 0 ? r.value.grants : null
      }
      if ((await count()) === null) throw new End(88, 'count')
      const marker = writeMarker()
      // The debt is on the tablet before anything can grant an access.
      const record = `${lease} ${new Date(clock()).toISOString()}`
      let written = false
      try {
        written = device(`mkpriv\nprintf '%s\\n' ${shq(record)} > ${debtPath}\nif [ "$(cat ${debtPath})" = ${shq(record)} ]; then say written 0; fi`).got.has('written')
      } catch { written = false }
      if (!written) throw new End(4, 'debt-write')
      debt = 'owed'
      debtWritten = true
      grantPlace = 'drop'
      pageCheck()
      const dropped = await evaluate({ op: 'invoke', cmd: 'folder_forget_all' })
      if (dropped?.ok !== true || (await count()) !== 0) throw new End(85, 'owed')
      grantPlace = 'folder-screen'
      pageCheck()
      advance(rules.state, machine, 'open')
      await evaluate({ op: 'pick-start' })
      let answer = null
      const answered = async () => {
        const v = await evaluate({ op: 'pick-state' })
        if (v?.done !== true) return false
        answer = v
        if (v.kind === 'folder' || v.kind === 'cancelled') advance(rules.state, machine, v.kind)
        return true
      }
      await waitFor(6, 'time', async () => {
        if (front() === 'picker') return true
        if (await answered()) throw new End(6, 'picker')
        return false
      })
      const tree = await openedDump('tree', { marker })
      tap(tree)
      const usedAt = clock()
      grantPlace = 'allow-screen'
      // A new dump each try, at most fifteen seconds from the first press.
      let allow = null
      await waitFor(6, 'picker', async () => {
        const proof = dump('allow', {})
        if (proof.target !== null) { allow = proof; return true }
        return false
      }, usedAt + 15000)
      if (!(clock() - usedAt >= 0 && clock() - usedAt <= 15000)) throw new End(6, 'picker')
      tap(allow)
      grantPlace = 'reply'
      await waitFor(6, 'time', answered, Math.min(deadline, clock() + 40000))
      await pickerGone()
      if (answer.kind !== 'folder') throw new End(85, 'owed')
      grantPlace = 'key'
      if (answer.canon !== FOLDER_KEY) throw new End(85, 'owed')
      if ((await evaluate({ op: 'invoke', cmd: 'folder_check_root', args: { root: FOLDER_KEY } }))?.ok !== true) throw new End(85, 'owed')
      grantPlace = 'count'
      if ((await count()) !== 1) throw new End(85, 'owed')
      grantPlace = 'debt'
      if (!(await dropDebt())) throw new End(85, 'owed')
      debtWritten = false
      return 'done'
    },

    async workspace() {
      await connect()
      const invoke = async (cmd, more, write = false) => {
        if (write) pageCheck()
        const r = await evaluate({ op: 'invoke', cmd, ...more })
        if (r?.ok !== true) throw new End(4, 'workspace')
        return r.value
      }
      if ((await evaluate({ op: 'invoke', cmd: 'folder_check_root', args: { root: FOLDER_KEY } }))?.ok !== true) throw new End(88, 'folder-key')
      const exports = folderDo(`n=0\nif [ -f ${shq(`${paths.priv}/owned`)} ]; then while read -r rn rh rl; do case $rn in local-*) if [ -e ${shq(paths.dir)}/"$rn" ] || [ -h ${shq(paths.dir)}/"$rn" ]; then n=$((n+1)); fi ;; esac; done < ${shq(`${paths.priv}/owned`)}; fi\nsay exports $n`).got.get('exports')
      if (exports !== '0') throw new End(4, 'exports-present')
      const want = (v) => { if (!v) throw new End(4, 'workspace') }
      const outside = (name) => folderDo(`if [ -e ${shq(paths.dir)}/${name} ] || [ -h ${shq(paths.dir)}/${name} ]; then say sum $(sum ${shq(paths.dir)}/${name}); else say sum absent; fi`).got.get('sum')
      // 1. A file put from outside is readable by the app.
      const first = newName('wsa.txt')
      const text = 'tabfolder outside\n'
      const folder = mkdtempSync(join(tmpdir(), 'tabfolder-'))
      try {
        writeFileSync(join(folder, 'a.txt'), text)
        putFile(join(folder, 'a.txt'), first, sha256(text))
      } finally { rmSync(folder, { recursive: true, force: true }) }
      want((await invoke('folder_hash', { args: { root: FOLDER_KEY, rel: first } }))?.hash === sha256(text))
      const second = newName('wsb.txt')
      const write = async (content, pre) => {
        const tmpToken = random()
        const bytes = Buffer.from(content)
        const header = { root: FOLDER_KEY, rel: second, expectPreHash: pre, tmp: `.rt-${tmpToken}.tmp`, size: bytes.length }
        await invoke('folder_write', { args: { bodyBase64: bytes.toString('base64') }, headers: { 'x-risu-folder-args': encodeURIComponent(JSON.stringify(header)) } }, true)
        want(outside(second) === sha256(content))
        record(second, sha256(content))
      }
      // 2 to 4: create, read, replace.
      recordPending(second)
      await write('tabfolder first\n', 'absent')
      want((await invoke('folder_read_many', { args: { root: FOLDER_KEY, rels: [second], options: { perFile: 4096, total: 4096 } }, frame: true }))?.sha256 === sha256('tabfolder first\n'))
      await write('tabfolder second\n', sha256('tabfolder first\n'))
      // 5. Delete, proved from outside.
      await invoke('folder_delete', { args: { root: FOLDER_KEY, rel: second, expectPreHash: sha256('tabfolder second\n'), token: random() } }, true)
      want(outside(second) === 'absent')
      device(`rec_del ${second}`)
      // 6. The app's own self-test.
      pageCheck()
      want((await invoke('saf_selftest', { args: { canon: FOLDER_KEY } }))?.ok === true)
      return 'done'
    },
  }

  // ---- shared step parts ----
  let settled = false
  const out = {}
  const dropDebt = async () => device(`rm -f ${debtPath}\nif [ -e ${debtPath} ] || [ -h ${debtPath} ]; then say gone 1; else say gone 0; fi`).got.get('gone') === '0'
  // In the new process of `start`, before any dialog is touched. Only a count of exactly zero clears the debt.
  async function settle() {
    let count = null
    await waitFor(85, 'owed', async () => {
      pageCheck()
      const dropped = await evaluate({ op: 'invoke', cmd: 'folder_forget_all' }).catch(() => null)
      if (dropped?.ok !== true) return false
      const r = await evaluate({ op: 'invoke', cmd: 'saf_measure_release', args: { canon: COUNT_KEY } }).catch(() => null)
      count = r?.ok === true ? r.value?.grants : null
      return true
    }, Math.min(deadline, clock() + 20000))
    if (count !== 0 || !(await dropDebt())) throw new End(85, 'owed')
    debt = 'none'
    settled = true
  }
  const landscape = async () => {
    if (spec.orientation === 'none') return
    const wide = (await look()).wide
    if (wide !== (row.orientation === 'landscape')) throw new End(93, 'orientation')
  }
  // One of the two questions before the restore's picker.
  const answerQuestion = async (event) => {
    await waitFor(6, 'time', async () => {
      const v = await look()
      failOnError(v)
      if (has(v, 'notice')) { await answerStanding(v); return false }
      return has(v, 'question')
    }, Math.min(deadline, clock() + 15000))
    if (!(await pressDialog('question', 'yes', 'element', event))) throw new End(6, 'question')
    if (event === null) await sleep(600)
  }

  // ---- the run ----
  const need = ['model', 'pool', 'ports', ...(MACHINE_STEPS.includes(step) ? PICKER_VALUES : []), 'windows', 'homeWaitMs']
  let code = 0, word = null, extra = {}, after = null, broken = false
  try {
    const rowValues = { ...ROWS[serial], ...row }
    if (need.some((key) => rowValues[key] === undefined)) throw new End(88, 'closed')
    leaseCheck()
    readDebt()
    openingChecks(spec.opening)
    if (step !== 'start') { folderProof(); foreignCheck() }
    word = await steps[step]()
  } catch (e) {
    if (e instanceof End) { code = e.code; word = e.word; extra = e.extra }
    else { code = 1; word = null; broken = e instanceof ProgrammingError; logLine(`${label} guard-error ${e instanceof ProgrammingError ? e.message : e?.name}`) }
  }
  // ---- after a failure ----
  if (code !== 0 && MACHINE_STEPS.includes(step) && (machine.state !== 'idle' || broken)) {
    // One more reading of the front, then the state table decides. The reading belongs to the abort stop while the lease is live.
    try { front(leaseLive()) } catch { /* unreadable: the state stays as it is */ }
    if (rules.state.stop[machine.state] || broken) {
      if (abortStop()) {
        try { after = front(leaseLive()) } catch { after = 'unread' }
      }
    }
  }
  if (code !== 0 && debtWritten) {
    // Once the debt is written, every failure leaves it owed.
    code = 85; word = 'owed'; extra = { ...extra, place: grantPlace }
  }
  if (link !== null) { try { await link.close() } catch { /* the forward is removed below */ } }
  if (forwarded && spec.forward === 'yes') { try { dropForward() } catch { /* the next step removes it first */ } }
  if (scratch) {
    let tidy = false
    try { tidy = clean() } catch { tidy = false }
    if (!tidy && code === 0) { code = 85; word = 'leftover' }
  }
  const fields = [`exit=${code}`, word === null ? null : `word=${word}`]
  for (const [k, v] of Object.entries(extra)) fields.push(`${k}=${v}`)
  if (after !== null) fields.push(`after=${after}`)
  for (const [k, v] of Object.entries(out)) fields.push(`${k}=${v}`)
  if (step === 'start') fields.push(`debt=${debt === 'none' ? 'none' : 'owed'}`)
  const tail = fields.filter((f) => f !== null).join(' ')
  logLine(`${label} ${tail}`)
  ;(ctx.print ?? console.log)(`tabfolder ${step} ${tail}`)
  ;(ctx.exit ?? process.exit)(code)
}
