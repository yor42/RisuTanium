// @vitest-environment node
/**
 * util/rapidcbsSource.mjs and the committed RapidCBS source archive in third_party/rapidcbs. S1..S5 read the committed
 * files and change one thing per leg; S6 composes from a throwaway git repository in a temp folder.
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { unzipSync } from 'fflate'
import { afterAll, describe, expect, test } from 'vitest'
import { archiveName, composeSource, gitTreeSha, lockedCrates, verifySource } from './rapidcbsSource.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const folder = path.join(root, 'third_party', 'rapidcbs')
const pin = JSON.parse(readFileSync(path.join(folder, 'source.json'), 'utf8'))
const archive = readFileSync(path.join(folder, archiveName(pin.version)))
const entries: Record<string, Uint8Array> = unzipSync(archive)
const TOP = `rapidcbs-${pin.version}-source`
const UPSTREAM = `${TOP}/rapidcbs/`
const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
const textOf = (bytes: Uint8Array) => Buffer.from(bytes).toString('utf8')
const lockText = textOf(entries[`${UPSTREAM}Cargo.lock`])
const NINE = ['memchr 2.8.4', 'proc-macro2 1.0.107', 'quote 1.0.47', 'rustc-hash 2.1.5', 'ryu-js 1.0.4', 'syn 3.0.10', 'thiserror 2.0.21', 'thiserror-impl 2.0.21', 'unicode-ident 1.0.27']

const made: string[] = []
afterAll(() => {
    for (const dir of made) rmSync(dir, { recursive: true, force: true })
})

describe('the committed archive', () => {
    test('S1 has the pinned length and SHA-256, for the version package.json pins', () => {
        const manifest = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'))
        expect(pin.version).toBe(manifest.dependencies['@panpka/rapidcbs'])
        expect(archive.length).toBe(pin.length)
        expect(sha256(archive)).toBe(pin.sha256)
    })

    test('S2 verifies against its commit, version and lock', () => {
        expect(verifySource(pin, entries)).toEqual([])
    })
})

describe('S3 verifySource names each single change', () => {
    const changed = (edit: (copy: Record<string, Uint8Array>) => void, over: Record<string, string> = {}) => {
        const copy = { ...entries }
        edit(copy)
        return verifySource({ ...pin, ...over }, copy)
    }
    const lib = `${UPSTREAM}src/lib.rs`
    const flipped = (bytes: Uint8Array) => {
        const out = Uint8Array.from(bytes)
        out[0] ^= 0x01
        return out
    }
    const oneByte = (copy: Record<string, Uint8Array>) => {
        copy[lib] = flipped(copy[lib])
    }

    test('an upstream file changed, converted to CRLF, removed or added: tree', () => {
        expect(changed(oneByte)).toEqual(['tree'])
        expect(changed((copy) => { copy[lib] = Buffer.from(textOf(copy[lib]).replace(/\n/g, '\r\n'), 'utf8') })).toEqual(['tree'])
        expect(changed((copy) => { delete copy[lib] })).toEqual(['tree'])
        expect(changed((copy) => { copy[`${UPSTREAM}src/added.rs`] = Buffer.from('x\n') })).toEqual(['tree'])
    })

    test('the same edit with the tree line recomputed to match: commit', () => {
        const copy = { ...entries }
        oneByte(copy)
        const upstream = Object.fromEntries(Object.entries(copy).filter(([name]) => name.startsWith(UPSTREAM)).map(([name, bytes]) => [name.slice(UPSTREAM.length), bytes]))
        const commitObject = String(pin.commitObject).replace(/^tree [0-9a-f]{40}/, `tree ${gitTreeSha(upstream)}`)

        expect(commitObject).not.toBe(pin.commitObject)
        expect(verifySource({ ...pin, commitObject }, copy)).toEqual(['commit'])
    })

    // The README names the committed version, so the entries rule fails along with the version rule.
    test('another version than the source declares: version (and entries)', () => {
        expect(changed(() => {}, { version: '0.3.3' })).toEqual(['version', 'entries'])
    })

    test('a crate changed, missing or extra: crates', () => {
        const crate = `${TOP}/crates/memchr-2.8.4.crate`
        expect(entries[crate]).toBeDefined()
        expect(changed((copy) => { copy[crate] = flipped(copy[crate]) })).toEqual(['crates'])
        expect(changed((copy) => { delete copy[crate] })).toEqual(['crates'])
        expect(changed((copy) => { copy[`${TOP}/crates/extra-1.0.0.crate`] = Buffer.from('x') })).toEqual(['crates'])
    })

    test('anything else in the archive, or a README that does not name the version and commit: entries', () => {
        const readme = `${TOP}/README.txt`
        const without = (word: string) => (copy: Record<string, Uint8Array>) => {
            copy[readme] = Buffer.from(textOf(copy[readme]).replaceAll(word, '?'), 'utf8')
        }
        expect(changed((copy) => { copy[`${TOP}/extra.txt`] = Buffer.from('x') })).toEqual(['entries'])
        expect(changed((copy) => { copy['stray.txt'] = Buffer.from('x') })).toEqual(['entries'])
        expect(changed((copy) => { copy['other/rapidcbs/Cargo.toml'] = Buffer.from('x') })).toEqual(['entries'])
        expect(changed((copy) => { delete copy[readme] })).toEqual(['entries'])
        expect(changed(without(pin.version))).toEqual(['entries'])
        expect(changed(without(pin.commit))).toEqual(['entries'])
    })
})

describe('the locked crates', () => {
    test('S4 the crates compiled into the wasm, with the four that the workspace names marked direct', () => {
        const crates = lockedCrates(lockText)
        expect(crates.map((item) => `${item.name} ${item.version}`)).toEqual(NINE)
        expect(crates.filter((item) => item.direct).map((item) => item.name)).toEqual(['memchr', 'rustc-hash', 'ryu-js', 'thiserror'])
        for (const other of ['serde_json', 'libfuzzer-sys']) {
            expect(lockText).toContain(`name = "${other}"`)
            expect(crates.map((item) => item.name)).not.toContain(other)
        }
    })

    test('S5 the notice names every direct crate with its locked version', () => {
        const notice = readFileSync(path.join(root, 'THIRD_PARTY_NOTICES.md'), 'utf8')
        const direct = lockedCrates(lockText).filter((item) => item.direct)
        expect(direct).toHaveLength(4)
        for (const item of direct) {
            expect(notice).toContain(`${item.name} ${item.version} (`)
        }
    })
})

describe('S6 composing from a clone', () => {
    const crateBytes = Buffer.from('synthetic crate bytes')
    const files: Record<string, string> = {
        'Cargo.toml': '[workspace.package]\nversion = "9.9.9"\n',
        'Cargo.lock': [
            '[[package]]\nname = "risu-sdk"\nversion = "0.0.0"\ndependencies = [\n "pka-rapidcbs",\n]\n',
            '[[package]]\nname = "pka-rapidcbs"\nversion = "9.9.9"\ndependencies = [\n "tiny",\n]\n',
            `[[package]]\nname = "tiny"\nversion = "1.0.0"\nsource = "registry+https://example.invalid/index"\nchecksum = "${sha256(crateBytes)}"\n`,
        ].join('\n'),
        'pkgs/risu-sdk/package.json': '{ "version": "9.9.9" }\n',
    }

    function clone(): { repo: string, commit: string, cratesDir: string, outDir: string } {
        const dir = mkdtempSync(path.join(os.tmpdir(), 'risu2862-compose-'))
        made.push(dir)
        const repo = path.join(dir, 'repo')
        const cratesDir = path.join(dir, 'crates')
        const hooks = path.join(dir, 'no-hooks')
        for (const made of [repo, cratesDir, hooks]) mkdirSync(made)
        writeFileSync(path.join(cratesDir, 'tiny-1.0.0.crate'), crateBytes)
        for (const [name, body] of Object.entries(files)) {
            mkdirSync(path.dirname(path.join(repo, name)), { recursive: true })
            writeFileSync(path.join(repo, name), body)
        }
        const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')))
        const git = (...args: string[]) => execFileSync('git', ['-C', repo, '-c', 'core.autocrlf=false', '-c', `core.hooksPath=${hooks}`, '-c', 'commit.gpgsign=false', '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { env, encoding: 'utf8' })
        git('init', '--quiet')
        git('add', '--all')
        git('commit', '--quiet', '-m', 'fixture')
        return { repo, commit: git('rev-parse', 'HEAD').trim(), cratesDir, outDir: path.join(dir, 'out') }
    }

    const rustc = 'rustc 1.2.3 (synthetic)'

    test('a matching version writes the archive and a pin that describes it', () => {
        const fixture = clone()
        const written = composeSource({ ...fixture, rustc, version: '9.9.9' })

        const bytes = readFileSync(path.join(fixture.outDir, 'rapidcbs-9.9.9-source.zip'))
        const stored = JSON.parse(readFileSync(path.join(fixture.outDir, 'source.json'), 'utf8'))
        expect(stored).toEqual(written)
        expect(stored).toMatchObject({ version: '9.9.9', commit: fixture.commit, length: bytes.length, sha256: sha256(bytes) })
        expect(verifySource(stored, unzipSync(bytes))).toEqual([])
    })

    test('a version that the commit does not declare throws the version code and writes nothing', () => {
        const fixture = clone()
        let codes: unknown
        try {
            composeSource({ ...fixture, rustc, version: '9.9.8' })
        } catch (error) {
            codes = (error as { codes?: unknown }).codes
        }

        expect(codes).toEqual(['version'])
        expect(existsSync(fixture.outDir)).toBe(false)
    })
})
