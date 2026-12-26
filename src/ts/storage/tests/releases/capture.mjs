// Writes <version>.json.gz beside this script: the Node server files (server/node/*.cjs) and the page's wire client of
// one published release, read from git without checking anything out.
//
//   node src/ts/storage/tests/releases/capture.mjs <version> <full commit> [<version>=<full commit> ...]
//
// The trailing arguments name other published releases that the capture stands for; each must hold identical files, or
// nothing is written. When a published release changes any of these files, capture it here and add its pin to the list
// of releases in nodeLiveServer.test.ts. The same input gives identical bytes.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'

const REPO_ROOT = fileURLToPath(new URL('../../../../../', import.meta.url))
const SERVER_DIRECTORY = 'server/node/'
// The page's side of the wire. `keyRules.ts` takes one constant from `tauriAtomicWrite.ts`.
const CLIENT_FILES = [
    'src/ts/storage/store/contract.ts',
    'src/ts/storage/store/errors.ts',
    'src/ts/storage/store/guards.ts',
    'src/ts/storage/store/keyRules.ts',
    'src/ts/storage/store/nodeHttpStore.ts',
    'src/ts/storage/tauriAtomicWrite.ts',
]
const FULL_HASH = /^[0-9a-f]{40}$/

function git(...args) {
    return execFileSync('git', ['-C', REPO_ROOT, ...args], { maxBuffer: 256 * 1024 * 1024 })
}

function requireFullHash(commit) {
    if (!FULL_HASH.test(commit)) {
        throw new Error(`${commit} is not a full commit hash. Tag names and short hashes are not accepted.`)
    }
}

/** The captured files of `commit`, keyed by repository path in sorted order. */
function filesOf(commit) {
    requireFullHash(commit)
    const server = git('ls-tree', '--name-only', commit, SERVER_DIRECTORY).toString('utf8').split('\n').filter((path) => path.endsWith('.cjs'))
    const files = {}
    for (const path of [...server, ...CLIENT_FILES].sort()) {
        const bytes = git('show', `${commit}:${path}`)
        const text = bytes.toString('utf8')
        if (!Buffer.from(text, 'utf8').equals(bytes)) {
            throw new Error(`${path} at ${commit} is not UTF-8 text.`)
        }
        files[path] = text
    }
    return files
}

function digestOf(files) {
    const hash = createHash('sha256')
    for (const path of Object.keys(files).sort()) {
        hash.update(`${path}\0${files[path]}\0`)
    }
    return hash.digest('hex')
}

const [version, commit, ...others] = process.argv.slice(2)
if (version === undefined || commit === undefined || !/^\d+\.\d+\.\d+$/.test(version)) {
    console.error('usage: node capture.mjs <version> <full commit> [<version>=<full commit> ...]')
    process.exit(64)
}

const files = filesOf(commit)
const sameServerAs = others.map((argument) => {
    const [otherVersion, otherCommit] = argument.split('=')
    if (digestOf(filesOf(otherCommit ?? '')) !== digestOf(files)) {
        throw new Error(`${otherVersion} does not hold the same files as ${version}; capture it on its own.`)
    }
    return otherVersion
}).sort()

const compressed = gzipSync(Buffer.from(JSON.stringify({ commit, files, sameServerAs, version }), 'utf8'), { level: 9 })
// The gzip header's modification time and operating system are fixed, so the same input gives the same bytes anywhere.
compressed.fill(0, 4, 8)
compressed[9] = 255
writeFileSync(new URL(`./${version}.json.gz`, import.meta.url), compressed)
console.log(`${version}.json.gz: ${Object.keys(files).length} files, sha256 of contents ${digestOf(files)}`)
