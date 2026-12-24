// The source archive of the GPL-licensed RapidCBS wasm, third_party/rapidcbs/rapidcbs-<version>-source.zip, and its pin
// source.json: composing both from an upstream clone, and checking an archive's entries against its commit and lock.
//
//   node util/rapidcbsSource.mjs --repo <clone> --commit <40-hex> --crates <folder of .crate files> --rustc <text>
//
// Run once per RapidCBS version bump. The version is the exact @panpka/rapidcbs dependency in package.json, never an
// argument, so a commit of another version is refused. It reads git objects and the given crate files only: no network,
// and no upstream code runs. Files are read as blobs, so no checkout line-ending conversion reaches the archive.
//
// Archive layout, under one top folder rapidcbs-<version>-source/: README.txt, rapidcbs/ (the commit's files) and
// crates/ (the crates compiled into the wasm, as crates.io serves them). The composed bytes need not be reproducible:
// source.json pins the committed ones by length and SHA-256.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { unzipSync, zipSync } from 'fflate'

const here = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(here, '..')
const OUT_DIR = path.join(ROOT, 'third_party', 'rapidcbs')
const PACKAGE = '@panpka/rapidcbs'
/** The workspace member whose build produces the shipped wasm, and the library it wraps. */
const WASM_MEMBERS = ['risu-sdk', 'pka-rapidcbs']
const HEX40 = /^[0-9a-f]{40}$/

export const archiveName = version => `rapidcbs-${version}-source.zip`

const gitSha = (type, bytes) => createHash('sha1').update(`${type} ${bytes.length}\0`).update(bytes).digest('hex')
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')

/** The git tree id of regular (mode 100644) files, given as { 'dir/name': bytes }. */
export function gitTreeSha(files) {
    const tree = new Map()
    for (const [file, bytes] of Object.entries(files)) {
        const parts = file.split('/')
        const name = parts.pop()
        let node = tree
        for (const part of parts) {
            if (!(node.get(part) instanceof Map)) node.set(part, new Map())
            node = node.get(part)
        }
        node.set(name, bytes)
    }
    const hashOf = node => {
        // Git orders a folder as if its name ended with a slash.
        const entries = [...node].map(([name, value]) => ({ name, value, key: Buffer.from(value instanceof Map ? `${name}/` : name) }))
        entries.sort((a, b) => Buffer.compare(a.key, b.key))
        const parts = entries.flatMap(({ name, value }) => {
            const folder = value instanceof Map
            const id = folder ? hashOf(value) : gitSha('blob', value)
            return [Buffer.from(`${folder ? '40000' : '100644'} ${name}\0`), Buffer.from(id, 'hex')]
        })
        return gitSha('tree', Buffer.concat(parts))
    }
    return hashOf(tree)
}

function parsePackages(lockText) {
    return lockText.split(/^\[\[package\]\]\s*$/m).slice(1).map(block => {
        const field = key => new RegExp(`^${key} = "([^"]*)"`, 'm').exec(block)?.[1]
        const list = /^dependencies = \[([^\]]*)\]/m.exec(block)?.[1] ?? ''
        return {
            name: field('name'),
            version: field('version'),
            source: field('source'),
            checksum: field('checksum'),
            dependencies: [...list.matchAll(/"([^"]+)"/g)].map(match => match[1]),
        }
    })
}

/**
 * Every registry crate reachable from risu-sdk in a Cargo.lock, sorted by name: { name, version, checksum, direct }.
 * `direct` marks a crate that risu-sdk or pka-rapidcbs names itself.
 */
export function lockedCrates(lockText) {
    const packages = parsePackages(lockText)
    const find = spec => {
        const [name, version] = spec.split(' ')
        const found = packages.filter(item => item.name === name && (version === undefined || item.version === version))
        if (found.length !== 1) throw new Error(`Cargo.lock does not name exactly one package for "${spec}".`)
        return found[0]
    }
    const start = find(WASM_MEMBERS[0])
    const seen = new Set([start])
    const direct = new Set()
    const queue = [start]
    while (queue.length > 0) {
        const current = queue.shift()
        for (const spec of current.dependencies) {
            const next = find(spec)
            if (WASM_MEMBERS.includes(current.name)) direct.add(next)
            if (!seen.has(next)) {
                seen.add(next)
                queue.push(next)
            }
        }
    }
    return [...seen]
        .filter(item => item.source?.startsWith('registry+'))
        .map(item => ({ name: item.name, version: item.version, checksum: item.checksum, direct: direct.has(item) }))
        .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
}

const textOf = bytes => (bytes === undefined ? '' : Buffer.from(bytes).toString('utf8'))

function declaresVersion(upstream, version) {
    const crate = /^\[workspace\.package\][^[]*?^version\s*=\s*"([^"]+)"/m.exec(textOf(upstream['Cargo.toml']))?.[1]
    let sdk
    try {
        sdk = JSON.parse(textOf(upstream['pkgs/risu-sdk/package.json'])).version
    } catch {
        sdk = undefined
    }
    return crate === version && sdk === version
}

function cratesMatch(lockText, held) {
    let locked
    try {
        locked = lockedCrates(lockText)
    } catch {
        return false
    }
    const expected = new Map(locked.map(item => [`${item.name}-${item.version}.crate`, item.checksum]))
    const names = Object.keys(held)
    return names.length === expected.size && names.every(name => expected.get(name) === sha256(held[name]))
}

/**
 * Problem codes of an unzipped archive ({ path: bytes }) against the pin; empty when it holds what it claims:
 * `commit` (commitObject is not the commit), `tree` (rapidcbs/ is not that commit's tree), `version` (the archived
 * source declares another version), `crates` (crates/ is not the locked set), `entries` (anything else is wrong).
 */
export function verifySource({ version, commit, commitObject }, entries) {
    const codes = []
    if (gitSha('commit', Buffer.from(commitObject, 'utf8')) !== commit) codes.push('commit')

    const names = Object.keys(entries)
    const tops = new Set(names.map(name => name.split('/')[0]))
    const wanted = `rapidcbs-${version}-source`
    const top = tops.has(wanted) ? wanted : (names.find(name => name.includes('/'))?.split('/')[0] ?? wanted)
    const upstream = {}
    const crates = {}
    let readme
    let strays = tops.size !== 1 || top !== wanted
    for (const name of names) {
        const inside = name.startsWith(`${top}/`) ? name.slice(top.length + 1) : null
        if (inside === 'README.txt') readme = textOf(entries[name])
        else if (inside?.startsWith('rapidcbs/')) upstream[inside.slice('rapidcbs/'.length)] = entries[name]
        else if (inside?.startsWith('crates/')) crates[inside.slice('crates/'.length)] = entries[name]
        else strays = true
    }

    if (gitTreeSha(upstream) !== /^tree ([0-9a-f]{40})\n/.exec(commitObject)?.[1]) codes.push('tree')
    if (!declaresVersion(upstream, version)) codes.push('version')
    if (!cratesMatch(textOf(upstream['Cargo.lock']), crates)) codes.push('crates')
    if (strays || readme === undefined || !readme.includes(version) || !readme.includes(commit)) codes.push('entries')
    return codes
}

function readmeText({ version, commit, rustc, toolchain, crates }) {
    return `RapidCBS ${version}: the source of the wasm that RisuTanium ships

This is the source of the npm package ${PACKAGE} ${version} (GPL-3.0-or-later), whose rcbs.wasm and JavaScript
glue ship unmodified in RisuTanium.

Folders
  rapidcbs/  every file of commit ${commit}
             of https://github.com/panpka/rapidcbs, unmodified. Its LICENSE.txt is the license.
  crates/    the Rust crates compiled into the wasm, and the crates used to build those, as crates.io serves them.
             Each file's SHA-256 is its checksum in rapidcbs/Cargo.lock. Their license files are inside them.
               ${crates.map(item => `${item.name} ${item.version}`).join('\n               ')}

Building the wasm
  The shipped wasm records this compiler: ${rustc}
  With that toolchain and the wasm32-unknown-unknown target, inside rapidcbs/:
    cargo +${toolchain} build --locked --package risu-sdk --release --target wasm32-unknown-unknown
  .cargo/config.toml turns on the simd128 target feature. Cargo downloads the locked crates from crates.io when it
  builds; crates/ holds the same files. Byte-identical output is not claimed.

Building the JavaScript glue
  These are upstream's commands, not tested here:
    npm --prefix pkgs/risu-sdk install
    npm --prefix pkgs/risu-sdk run build

Not included
  The Rust standard library, the crates of upstream's fuzz and xtask tools, and the npm development dependencies.
`
}

function git(repo, args) {
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')))
    return execFileSync('git', ['-C', repo, ...args], { env: { ...env, GIT_NO_REPLACE_OBJECTS: '1' }, maxBuffer: 64 * 1024 * 1024 })
}

/** The files of a commit as { path: blob bytes }. Anything but a regular non-executable file is refused. */
function commitFiles(repo, commit) {
    const files = {}
    for (const record of git(repo, ['ls-tree', '-r', '-z', commit]).toString('utf8').split('\0').filter(Boolean)) {
        const tab = record.indexOf('\t')
        const [mode, , id] = record.slice(0, tab).split(' ')
        if (mode !== '100644') throw new Error(`the commit holds a file of mode ${mode}; only 100644 is supported.`)
        files[record.slice(tab + 1)] = git(repo, ['cat-file', 'blob', id])
    }
    return files
}

/**
 * Writes the archive and source.json into outDir, only after the composed archive verifies. A failed check throws with
 * the problem codes in `codes` and writes nothing.
 */
export function composeSource({ repo, commit, cratesDir, rustc, version, outDir }) {
    if (!HEX40.test(commit ?? '')) throw new Error('the commit must be a 40-digit lower-case hex id.')
    const toolchain = /^rustc (\d+\.\d+\.\d+)\b/.exec(rustc ?? '')?.[1]
    if (toolchain === undefined) throw new Error('the compiler text must start with "rustc <version>".')
    const commitObject = git(repo, ['cat-file', 'commit', commit]).toString('utf8')
    const files = commitFiles(repo, commit)
    if (files['Cargo.lock'] === undefined) throw new Error('the commit has no Cargo.lock.')
    const crates = lockedCrates(textOf(files['Cargo.lock']))

    const top = `rapidcbs-${version}-source`
    const entries = { [`${top}/README.txt`]: Buffer.from(readmeText({ version, commit, rustc, toolchain, crates }), 'utf8') }
    for (const [name, bytes] of Object.entries(files)) entries[`${top}/rapidcbs/${name}`] = bytes
    for (const item of crates) {
        const name = `${item.name}-${item.version}.crate`
        entries[`${top}/crates/${name}`] = readFileSync(path.join(cratesDir, name))
    }

    const bytes = zipSync(entries)
    const pin = { version, commit, commitObject, sha256: sha256(bytes), length: bytes.length }
    const codes = verifySource(pin, unzipSync(bytes))
    if (codes.length > 0) throw Object.assign(new Error(`the composed archive fails: ${codes.join(', ')}.`), { codes })

    mkdirSync(outDir, { recursive: true })
    writeFileSync(path.join(outDir, archiveName(version)), bytes)
    writeFileSync(path.join(outDir, 'source.json'), `${JSON.stringify(pin, null, 4)}\n`)
    return pin
}

function main(argv) {
    const options = {}
    for (let index = 0; index < argv.length; index += 2) {
        const key = /^--(repo|commit|crates|rustc)$/.exec(argv[index])?.[1]
        if (key === undefined || argv[index + 1] === undefined) return null
        options[key] = argv[index + 1]
    }
    if (!options.repo || !options.commit || !options.crates || !options.rustc) return null
    const version = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')).dependencies?.[PACKAGE]
    if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`package.json does not pin ${PACKAGE} exactly.`)
    return composeSource({ repo: options.repo, commit: options.commit, cratesDir: options.crates, rustc: options.rustc, version, outDir: OUT_DIR })
}

function isDirectRun() {
    if (!process.argv[1]) return false
    try {
        const same = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b)
        return same(realpathSync.native(path.resolve(process.argv[1])), realpathSync.native(fileURLToPath(import.meta.url)))
    } catch {
        return false
    }
}

if (isDirectRun()) {
    try {
        const pin = main(process.argv.slice(2))
        if (pin === null) {
            console.error('usage: rapidcbsSource.mjs --repo <clone> --commit <sha> --crates <dir> --rustc <text>')
            process.exitCode = 2
        } else {
            console.log(`wrote ${archiveName(pin.version)} (${pin.length} bytes, sha256 ${pin.sha256}) and source.json`)
        }
    } catch (error) {
        console.error(`rapidcbsSource: ${error instanceof Error ? error.message : 'unexpected failure'}`)
        process.exitCode = 1
    }
}
