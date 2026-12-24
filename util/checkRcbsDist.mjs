// Fails when the build does not ship the pinned RapidCBS wasm the way the app expects.
// Usage: node util/checkRcbsDist.mjs [--pin <file>] [directory]
// Defaults: directory `dist` against the current directory; pin src/ts/parser/rcbs/pin.json beside this repository's util folder.
//
// Checks, each printed as one line and never with file contents:
// (a) exactly one `rcbs-<hash>.wasm` asset in the build;
// (c) its SHA-256 equals the pinned one (the message also gives both byte lengths);
// (e) exactly one script file names the asset and no html file does;
// (g) no script or html file inlines the wasm, as a data URL or as its base64 text;
// (l) RAPIDCBS-LICENSE.txt sits in the build root and is the GPL-3.0 text, byte for byte;
// (n) THIRD_PARTY_NOTICES.md sits in the build root with the package name, the pinned version, the licence, the source URL,
//     the licence file's name and the source archive's name.
// A failed (a) skips (c), (e) and (g). A pass needs all six checks to run and pass.
// Exit codes: 0 pass, 1 a check failed or did not run, 2 missing directory, missing or malformed pin, or an unknown option.
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const WASM_NAME = /^rcbs-[A-Za-z0-9_-]+\.wasm$/
const TOTAL = 6
const LICENSE_FILE = 'RAPIDCBS-LICENSE.txt'
// Identifies the GPL-3.0 text, not a RapidCBS version.
const LICENSE_SHA256 = '3972dc9744f6499f0f9b2dbf76696f2ae7ad8af9b23dde66d6af86c9dfb36986'

let root = 'dist'
let pinPath = fileURLToPath(new URL('../src/ts/parser/rcbs/pin.json', import.meta.url))
const args = process.argv.slice(2)
for (let index = 0; index < args.length; index++) {
    const arg = args[index]
    if (arg === '--pin') {
        index++
        if (index >= args.length) {
            console.error('checkRcbsDist: --pin needs a file.')
            process.exit(2)
        }
        pinPath = args[index]
    } else if (arg.startsWith('--')) {
        console.error(`checkRcbsDist: unknown option "${arg}".`)
        process.exit(2)
    } else {
        root = arg
    }
}

function listFiles(dir) {
    const files = []
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name)
        if (entry.isDirectory()) {
            files.push(...listFiles(path))
        } else if (entry.isFile()) {
            files.push(path)
        }
    }
    return files
}

let isDirectory = false
try {
    isDirectory = statSync(root).isDirectory()
} catch {
    // Reported below.
}
if (!isDirectory) {
    console.error(`checkRcbsDist: "${root}" is not a directory; run the build first.`)
    process.exit(2)
}

let pin
try {
    pin = JSON.parse(readFileSync(pinPath, 'utf8'))
} catch {
    console.error(`checkRcbsDist: the pin file "${pinPath}" is missing or is not JSON.`)
    process.exit(2)
}
if (
    pin === null ||
    typeof pin !== 'object' ||
    typeof pin.version !== 'string' ||
    !/^\d+\.\d+\.\d+$/.test(pin.version) ||
    typeof pin.wasmSha256 !== 'string' ||
    !/^[0-9a-f]{64}$/.test(pin.wasmSha256) ||
    !Number.isInteger(pin.wasmLength) ||
    pin.wasmLength <= 0
) {
    console.error(`checkRcbsDist: the pin file "${pinPath}" has no valid version, wasmSha256 and wasmLength.`)
    process.exit(2)
}

let ran = 0
let failed = 0
const report = (id, ok, text) => {
    ran++
    if (!ok) {
        failed++
    }
    console.log(`checkRcbsDist (${id}) ${ok ? 'ok' : 'FAILED'}: ${text}`)
}

const files = listFiles(root)
const scripts = files.filter((file) => /\.(js|mjs)$/.test(file))
const inlineCandidates = files.filter((file) => /\.(js|mjs|html)$/.test(file))
const pages = files.filter((file) => /\.html$/.test(file))
const holders = (list, name) => list.filter((file) => readFileSync(file, 'utf8').includes(name))

const wasmFiles = files.filter((file) => WASM_NAME.test(basename(file)))
report('a', wasmFiles.length === 1, `${wasmFiles.length} rcbs wasm asset(s), expected 1`)

if (wasmFiles.length === 1) {
    const wasmName = basename(wasmFiles[0])
    const bytes = readFileSync(wasmFiles[0])
    const hash = createHash('sha256').update(bytes).digest('hex')
    report('c', hash === pin.wasmSha256, `the wasm asset has ${bytes.length} bytes, the pin ${pin.wasmLength}; ${hash === pin.wasmSha256 ? 'the hashes agree' : 'the hashes differ'}`)

    const namingScripts = holders(scripts, wasmName)
    const namingPages = holders(pages, wasmName)
    const oneChunk = namingScripts.length === 1 && namingPages.length === 0
    report('e', oneChunk, `${namingScripts.length} script file(s) and ${namingPages.length} html file(s) name the wasm asset, expected 1 and 0`)

    // Any whole-file base64 inline of the wasm starts with this prefix of its encoding.
    const prefix = bytes.toString('base64').slice(0, Math.min(64, 4 * Math.floor(bytes.length / 3)))
    const inlining = inlineCandidates.filter((file) => {
        const text = readFileSync(file, 'utf8')
        return text.includes('data:application/wasm') || text.includes(prefix)
    })
    report('g', inlining.length === 0, `${inlining.length} script or html file(s) inline the wasm, expected 0`)
}

let license = null
try {
    license = readFileSync(join(root, LICENSE_FILE))
} catch {
    // Reported below.
}
const licenseOk = license !== null && createHash('sha256').update(license).digest('hex') === LICENSE_SHA256
report('l', licenseOk, license === null ? `${LICENSE_FILE} is missing from the build root` : `${LICENSE_FILE} ${licenseOk ? 'is' : 'differs from'} the GPL-3.0 text`)

let notices = null
try {
    notices = readFileSync(join(root, 'THIRD_PARTY_NOTICES.md'), 'utf8')
} catch {
    // Reported below.
}
const required = ['@panpka/rapidcbs', pin.version, 'GPL-3.0-or-later', 'https://github.com/panpka/rapidcbs', LICENSE_FILE, `rapidcbs-${pin.version}-source.zip`]
const missing = notices === null ? required : required.filter((text) => !notices.includes(text))
report('n', notices !== null && missing.length === 0, notices === null ? 'THIRD_PARTY_NOTICES.md is missing from the build root' : `${missing.length} required notice string(s) missing`)

console.log(`checkRcbsDist: ${ran} of ${TOTAL} checks run, ${failed} failed`)
process.exit(failed === 0 && ran === TOTAL ? 0 : 1)
