// Fails when the built script Worker does not load the glue the app ships.
// Usage: node util/checkScriptWorkerDist.mjs [--glue <file>] [directory]
// Defaults: directory `dist`, glue `node_modules/wasmoon/dist/glue.wasm`, both against the current directory.
//
// Invariants, each printed as one line and never with file contents:
// (a) exactly one script Worker chunk (`script.worker-<hash>.js`, found by entry name anywhere under the directory);
// (b) that chunk names exactly one distinct built glue asset (`glue-<hash>.wasm`);
// (c) exactly one file with that name exists in the build, and its SHA-256 equals the installed glue file's;
// (d) the chunk builds no Blob URL.
// Exit codes: 0 pass, 1 a check failed, 2 missing directory, missing glue file or an unknown option.
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, join } from 'node:path'

const WORKER_CHUNK = /^script\.worker-[^./\\]+\.js$/
const GLUE_NAME = /glue-[A-Za-z0-9_-]+\.wasm/g

let root = 'dist'
let gluePath = join('node_modules', 'wasmoon', 'dist', 'glue.wasm')
const args = process.argv.slice(2)
for (let index = 0; index < args.length; index++) {
    const arg = args[index]
    if (arg === '--glue') {
        index++
        if (index >= args.length) {
            console.error('checkScriptWorkerDist: --glue needs a file.')
            process.exit(2)
        }
        gluePath = args[index]
    } else if (arg.startsWith('--')) {
        console.error(`checkScriptWorkerDist: unknown option "${arg}".`)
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

function isFile(path) {
    try {
        return statSync(path).isFile()
    } catch {
        return false
    }
}

let isDirectory = false
try {
    isDirectory = statSync(root).isDirectory()
} catch {
    // Reported below with the other missing-build case.
}
if (!isDirectory) {
    console.error(`checkScriptWorkerDist: "${root}" is not a directory; run the build first.`)
    process.exit(2)
}
if (!isFile(gluePath)) {
    console.error(`checkScriptWorkerDist: the glue file "${gluePath}" is missing.`)
    process.exit(2)
}

const sha256 = (path) => createHash('sha256').update(readFileSync(path)).digest('hex')
let failed = false
const report = (id, ok, text) => {
    console.log(`checkScriptWorkerDist (${id}) ${ok ? 'ok' : 'FAILED'}: ${text}`)
    if (!ok) {
        failed = true
    }
}

const files = listFiles(root)
const chunks = files.filter((file) => WORKER_CHUNK.test(basename(file)))
report('a', chunks.length === 1, `${chunks.length} script worker chunk(s), expected 1`)

if (chunks.length === 1) {
    const text = readFileSync(chunks[0], 'utf8')
    const names = [...new Set(text.match(GLUE_NAME) ?? [])]
    report('b', names.length === 1, `${names.length} distinct glue asset name(s) in the chunk, expected 1`)
    if (names.length === 1) {
        const holders = files.filter((file) => basename(file) === names[0])
        report('c', holders.length === 1, `${holders.length} file(s) named like the glue asset, expected 1`)
        if (holders.length === 1) {
            report('c', sha256(holders[0]) === sha256(gluePath), 'the glue asset has the bytes of the installed glue file')
        }
    }
    report('d', !text.includes('createObjectURL'), 'the chunk builds no Blob URL')
}

process.exit(failed ? 1 : 0)
