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
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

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

function wordReadings(paths) {
  const proc = shq(paths.proc)
  return `v=$(one "$(dumpsys power | grep -o 'mWakefulness=[A-Za-z]*')")
case $v in none|many) ;; *=Awake) v=on ;; *=Asleep|*=Dozing|*=Dreaming) v=off ;; *) v=odd ;; esac
say wake1 $v
v=$(one "$(dumpsys window policy | grep -o 'interactiveState=[A-Z_]*')")
case $v in none|many) ;; *=INTERACTIVE_STATE_AWAKE) v=on ;; *=INTERACTIVE_STATE_SLEEP|*=INTERACTIVE_STATE_WAKING|*=INTERACTIVE_STATE_GOING_TO_SLEEP) v=off ;; *) v=odd ;; esac
say wake2 $v
v=$(one "$(dumpsys display | grep -o 'mScreenState=[A-Z_]*' | sort -u)")
case $v in none|many) ;; *=ON) v=on ;; *=OFF|*=DOZE|*=DOZE_SUSPEND|*=ON_SUSPEND) v=off ;; *) v=odd ;; esac
say wake3 $v
v=$(one "$(dumpsys window policy | grep -o ' showing=[a-z]*')")
case $v in none|many) ;; *=true) v=locked ;; *=false) v=open ;; *) v=odd ;; esac
say lock1 $v
v=$(one "$(dumpsys activity activities | grep -o 'mKeyguardShowing=[a-z]*')")
case $v in none|many) ;; *=true) v=locked ;; *=false) v=open ;; *) v=odd ;; esac
say lock2 $v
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
