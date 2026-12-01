// @vitest-environment node
// Run: pnpm vitest run Agents/Tools/save-gen/synth-bin-gen.assets.test.mjs   (name the file; never the whole save-gen folder)
// Checks the --assets / --asset-bytes options of synth-bin-gen.mjs (#1154 N1): the count and the size band of the additional
// assets, one file per seed, and that a run without the options is unchanged. Env SYNTH_BIN_GEN: another copy of the generator
// (it must sit in a folder whose parent chain reaches the repository's node_modules), for mutant runs.
import { describe, expect, test, afterAll } from 'vitest'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const generator = process.env.SYNTH_BIN_GEN ?? path.join(HERE, 'synth-bin-gen.mjs')
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'risu-synth-assets-'))
afterAll(() => fs.rmSync(scratch, { recursive: true, force: true }))

function run(args) {
    return spawnSync(process.execPath, [generator, ...args], { encoding: 'utf8', maxBuffer: 1 << 26 })
}

function dryRun(args) {
    const result = run([...args, '--dry-run'])
    expect(result.status, result.stderr).toBe(0)
    return JSON.parse(result.stdout)
}

/** The entries of a .bin as the container frames them: u32le name length, name, u32le data length, body. */
function entriesOf(file) {
    const buffer = fs.readFileSync(file)
    const entries = []
    let at = 0
    while (at < buffer.length) {
        const nameLength = buffer.readUInt32LE(at)
        const name = buffer.subarray(at + 4, at + 4 + nameLength).toString('utf8')
        const dataLength = buffer.readUInt32LE(at + 4 + nameLength)
        entries.push({ name, length: dataLength })
        at += 8 + nameLength + dataLength
    }
    expect(at).toBe(buffer.length)
    return entries
}

function make(name, args) {
    const out = path.join(scratch, name)
    const result = run(['--out', out, ...args])
    expect(result.status, result.stderr).toBe(0)
    return out
}

const sha = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex')

describe('--assets and --asset-bytes', () => {
    test('the additional assets are exactly N, each inside the byte band', () => {
        const plan = dryRun(['--scale', 'assets-only', '--assets', '60', '--asset-bytes', '2048-6144'])
        expect(plan.byKind.additional.count).toBe(60)
        expect(plan.byKind.additional.bytes).toBeGreaterThanOrEqual(60 * 2048)
        expect(plan.byKind.additional.bytes).toBeLessThanOrEqual(60 * 6144)
        const file = make('band.bin', ['--scale', 'assets-only', '--seed', '7', '--assets', '60', '--asset-bytes', '2048-6144'])
        const inBand = entriesOf(file).filter((entry) => entry.name !== 'database.risudat' && entry.length >= 2048 && entry.length <= 6144)
        // The 60 additional assets are in the band; the few other assets of the scale (avatars of 4 to 8 KiB, icons) may be too.
        expect(inBand.length).toBeGreaterThanOrEqual(60)
    })

    test('one number is a fixed size', () => {
        const file = make('fixed.bin', ['--scale', 'assets-only', '--assets', '25', '--asset-bytes', '3000'])
        expect(entriesOf(file).filter((entry) => entry.length === 3000).length).toBe(25)
    })

    test('one seed is one file, another seed is another', () => {
        const args = ['--scale', 'assets-only', '--assets', '30', '--asset-bytes', '2048-6144']
        const a = make('a.bin', ['--seed', '11', ...args])
        const b = make('b.bin', ['--seed', '11', ...args])
        const c = make('c.bin', ['--seed', '12', ...args])
        expect(sha(a)).toBe(sha(b))
        expect(sha(c)).not.toBe(sha(a))
    })

    test('a scale run without the options is what it was: the scale draws its own count and sizes', () => {
        const plain = dryRun(['--scale', 'small'])
        expect(plain.byKind.additional.count).toBe(1700)
        // The old draw reaches far above 6 KiB (88 percent of the sizes are 16 to 96 KiB).
        expect(plain.byKind.additional.bytes / 1700).toBeGreaterThan(20 * 1024)
        const counted = dryRun(['--scale', 'small', '--assets', '300'])
        expect(counted.byKind.additional.count).toBe(300)
    })

    test('a bad value is refused before anything is written', () => {
        for (const args of [['--assets', '0'], ['--assets', '1.5'], ['--assets', '-3'], ['--assets', '9999999'], ['--asset-bytes', '100'], ['--asset-bytes', '5000-4000'], ['--asset-bytes', 'x']]) {
            const result = run(['--scale', 'assets-only', '--dry-run', ...args])
            expect(result.status, args.join(' ')).not.toBe(0)
        }
    })
})
