// @vitest-environment node
/**
 * util/checkRcbsDist.mjs, run as a child process on synthetic dist folders shaped like Vite's output. The script runs with
 * a temp directory as cwd, so it can neither read node_modules nor resolve the default pin from the cwd by accident.
 * Each failing leg changes one thing and asserts the check that failed.
 */
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import { afterEach, describe, expect, test } from 'vitest'
import pin from '../src/ts/parser/rcbs/pin.json'

const here = path.dirname(fileURLToPath(import.meta.url))
const SCRIPT = path.join(here, 'checkRcbsDist.mjs')
const WASM = 'assets/rcbs-AbC_1.wasm'
const ENGINE = 'assets/engine-x.js'
const BYTES = Buffer.from('synthetic wasm bytes 0123456789')
const NOTICES = 'Notices for @panpka/rapidcbs 9.9.9, GPL-3.0-or-later, https://github.com/panpka/rapidcbs\n'
    + 'License text: RAPIDCBS-LICENSE.txt. Source: rapidcbs-9.9.9-source.zip\n'
const LICENSE_NAME = 'RAPIDCBS-LICENSE.txt'
// The GPL text as published in the installed package.
const LICENSE_BYTES = readFileSync(path.join(here, '..', 'node_modules', '@panpka', 'rapidcbs', 'LICENSE.txt'))

const made: string[] = []

function scratch(): string {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'rcbs-dist-'))
    made.push(dir)
    return dir
}

function sha(bytes: Buffer): string {
    return createHash('sha256').update(bytes).digest('hex')
}

function writePin(dir: string, fields: Record<string, unknown> = {}): string {
    const file = path.join(dir, 'pin.json')
    writeFileSync(file, JSON.stringify({ version: '9.9.9', wasmSha256: sha(BYTES), wasmLength: BYTES.length, ...fields }))
    return file
}

function fixture(): { dir: string, cwd: string, pinFile: string } {
    const cwd = scratch()
    const dir = path.join(cwd, 'dist')
    mkdirSync(path.join(dir, 'assets'), { recursive: true })
    writeFileSync(path.join(dir, WASM), BYTES)
    writeFileSync(path.join(dir, ENGINE), 'const u = "/assets/rcbs-AbC_1.wasm";\n')
    writeFileSync(path.join(dir, 'assets/index-y.js'), 'console.log(1);\n')
    writeFileSync(path.join(dir, 'index.html'), '<script type="module" src="/assets/index-y.js"></script>\n')
    writeFileSync(path.join(dir, 'THIRD_PARTY_NOTICES.md'), NOTICES)
    writeFileSync(path.join(dir, LICENSE_NAME), LICENSE_BYTES)
    return { dir, cwd, pinFile: writePin(cwd) }
}

function run(cwd: string, args: string[]): { status: number | null, out: string } {
    const result = spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: 'utf8' })
    return { status: result.status, out: `${result.stdout}${result.stderr}` }
}

afterEach(() => {
    for (const dir of made.splice(0)) {
        rmSync(dir, { recursive: true, force: true })
    }
})

describe('checkRcbsDist', () => {
    test('T10a the passing fixture exits 0 with six ok lines and a full summary', () => {
        const { dir, cwd, pinFile } = fixture()

        const { status, out } = run(cwd, ['--pin', pinFile, dir])

        expect(status).toBe(0)
        for (const id of ['a', 'c', 'e', 'g', 'l', 'n']) {
            expect(out).toContain(`(${id}) ok`)
        }
        expect(out).toContain('6 of 6 checks run, 0 failed')
    })

    test('T10b one flipped wasm byte fails (c) even when node_modules holds the same flipped bytes', () => {
        const { dir, cwd, pinFile } = fixture()
        const flipped = Buffer.from(BYTES)
        flipped[flipped.length - 1] ^= 0xff
        writeFileSync(path.join(dir, WASM), flipped)
        const decoy = path.join(cwd, 'node_modules', '@panpka', 'rapidcbs', 'dist')
        mkdirSync(decoy, { recursive: true })
        writeFileSync(path.join(decoy, 'rcbs.wasm'), flipped)

        const { status, out } = run(cwd, ['--pin', pinFile, dir])

        expect(status).toBe(1)
        expect(out).toContain('(c) FAILED')
    })

    test('T10d no wasm fails (a) and runs only (a), (l) and (n)', () => {
        const { dir, cwd, pinFile } = fixture()
        rmSync(path.join(dir, WASM))

        const { status, out } = run(cwd, ['--pin', pinFile, dir])

        expect(status).toBe(1)
        expect(out).toContain('(a) FAILED')
        expect(out).toContain('3 of 6 checks run, 1 failed')
    })

    test('T10e a second wasm asset with the same bytes fails (a)', () => {
        const { dir, cwd, pinFile } = fixture()
        writeFileSync(path.join(dir, 'assets/rcbs-Z.wasm'), BYTES)

        const { status, out } = run(cwd, ['--pin', pinFile, dir])

        expect(status).toBe(1)
        expect(out).toContain('(a) FAILED')
    })

    test('T10f the basename also in another script fails (e)', () => {
        const { dir, cwd, pinFile } = fixture()
        writeFileSync(path.join(dir, 'assets/index-y.js'), 'const u = "/assets/rcbs-AbC_1.wasm";\n')

        const { status, out } = run(cwd, ['--pin', pinFile, dir])

        expect(status).toBe(1)
        expect(out).toContain('(e) FAILED')
    })

    test('T10f2 the asset named in html fails (e)', () => {
        const { dir, cwd, pinFile } = fixture()
        writeFileSync(path.join(dir, 'index.html'), '<link rel="preload" href="/assets/rcbs-AbC_1.wasm">\n')

        const { status, out } = run(cwd, ['--pin', pinFile, dir])

        expect(status).toBe(1)
        expect(out).toContain('(e) FAILED')
    })

    test('T10f3 no script naming the asset fails (e)', () => {
        const { dir, cwd, pinFile } = fixture()
        writeFileSync(path.join(dir, ENGINE), 'const u = 1;\n')

        const { status, out } = run(cwd, ['--pin', pinFile, dir])

        expect(status).toBe(1)
        expect(out).toContain('(e) FAILED')
    })

    // Compatibility guard: passes before and after; maps are never scanned, so a sourcemap build cannot turn red.
    test('T10g the basename only in a source map passes', () => {
        const { dir, cwd, pinFile } = fixture()
        writeFileSync(path.join(dir, 'assets/index-y.js.map'), '{"names":["rcbs-AbC_1.wasm"]}')

        expect(run(cwd, ['--pin', pinFile, dir]).status).toBe(0)
    })

    // Regression reproducer: the pre-fix (g) looked only for a Blob URL in the engine chunk, so an inlined wasm passed.
    test('T10h2 a script that inlines the wasm as a data URL fails (g)', () => {
        const { dir, cwd, pinFile } = fixture()
        writeFileSync(path.join(dir, 'assets/index-y.js'), `const w = "data:application/wasm;base64,${BYTES.toString('base64')}";\n`)

        const { status, out } = run(cwd, ['--pin', pinFile, dir])

        expect(status).toBe(1)
        expect(out).toContain('(g) FAILED')
        expect(out).toContain('1 script or html file(s) inline the wasm, expected 0')
    })

    // Regression reproducer: a bare base64 copy of the whole wasm, with no data URL, in an html file.
    test('T10h3 the wasm as bare base64 text in an html file fails (g)', () => {
        const { dir, cwd, pinFile } = fixture()
        writeFileSync(path.join(dir, 'index.html'), `<script type="module" src="/assets/index-y.js"></script><script>const w = "${BYTES.toString('base64')}"</script>\n`)

        const { status, out } = run(cwd, ['--pin', pinFile, dir])

        expect(status).toBe(1)
        expect(out).toContain('(g) FAILED')
    })

    // Compatibility guard: an unrelated base64 blob and the media type without `data:` are not an inline of the wasm.
    test('T10h4 an unrelated base64 blob and a bare application/wasm string pass', () => {
        const { dir, cwd, pinFile } = fixture()
        writeFileSync(path.join(dir, 'assets/index-y.js'), `const t = "application/wasm"; const b = "${Buffer.from('some other bytes, not the wasm at all').toString('base64')}";\n`)

        expect(run(cwd, ['--pin', pinFile, dir]).status).toBe(0)
    })

    // Regression reproducer: the pre-fix (f) failed a build whose entry html names the chunk that holds the wasm URL.
    test('T10j2 the html naming the script that names the wasm passes', () => {
        const { dir, cwd, pinFile } = fixture()
        writeFileSync(path.join(dir, 'index.html'), '<link rel="modulepreload" href="/assets/engine-x.js"><script type="module" src="/assets/engine-x.js"></script>\n')

        const { status, out } = run(cwd, ['--pin', pinFile, dir])

        expect(out).toContain('6 of 6 checks run, 0 failed')
        expect(status).toBe(0)
    })

    test('T10k missing notices, a missing version and a missing licence each fail (n)', () => {
        const { dir, cwd, pinFile } = fixture()
        const notices = path.join(dir, 'THIRD_PARTY_NOTICES.md')
        const variants: Array<string | null> = [
            null,
            NOTICES.replaceAll('9.9.9', '1.0.0'),
            NOTICES.replace('GPL-3.0-or-later', 'GPL'),
            NOTICES.replace('RAPIDCBS-LICENSE.txt', 'the license file'),
            NOTICES.replace('rapidcbs-9.9.9-source.zip', 'the source archive'),
        ]
        for (const variant of variants) {
            if (variant === null) {
                rmSync(notices)
            } else {
                writeFileSync(notices, variant)
            }

            const { status, out } = run(cwd, ['--pin', pinFile, dir])

            expect(status).toBe(1)
            expect(out).toContain('(n) FAILED')
        }
    })

    // Regression reproducer: the pre-fix check did not ask for the licence text.
    test('L1 a build without the licence file fails (l)', () => {
        const { dir, cwd, pinFile } = fixture()
        rmSync(path.join(dir, LICENSE_NAME))

        const { status, out } = run(cwd, ['--pin', pinFile, dir])

        expect(status).toBe(1)
        expect(out).toContain('(l) FAILED: RAPIDCBS-LICENSE.txt is missing from the build root')
    })

    // Regression reproducer: the text is compared byte for byte, so a changed or converted copy is not accepted.
    test('L2 a licence with one byte changed, or converted to CRLF, fails (l)', () => {
        const flipped = Buffer.from(LICENSE_BYTES)
        flipped[100] ^= 0x01
        const crlf = Buffer.from(LICENSE_BYTES.toString('utf8').replace(/\r?\n/g, '\r\n'), 'utf8')
        expect(crlf.equals(LICENSE_BYTES)).toBe(false)
        for (const changed of [flipped, crlf]) {
            const { dir, cwd, pinFile } = fixture()
            writeFileSync(path.join(dir, LICENSE_NAME), changed)

            const { status, out } = run(cwd, ['--pin', pinFile, dir])

            expect(status).toBe(1)
            expect(out).toContain('(l) FAILED: RAPIDCBS-LICENSE.txt differs from the GPL-3.0 text')
        }
    })

    test('T10l bad invocations and bad pins exit 2 without ok or FAILED lines', () => {
        const { dir, cwd } = fixture()
        const badPin = (name: string, text: string): string => {
            const file = path.join(cwd, name)
            writeFileSync(file, text)
            return file
        }
        const cases: string[][] = [
            [path.join(cwd, 'missing-dir')],
            ['--nope', dir],
            ['--pin', path.join(cwd, 'missing-pin.json'), dir],
            ['--pin', badPin('notjson.json', 'not json'), dir],
            ['--pin', writePinCopy(cwd, 'short.json', { wasmSha256: sha(BYTES).slice(1) }), dir],
            ['--pin', writePinCopy(cwd, 'string-length.json', { wasmLength: String(BYTES.length) }), dir],
        ]
        for (const args of cases) {
            const { status, out } = run(cwd, args)

            expect(status).toBe(2)
            expect(out).not.toMatch(/\) (ok|FAILED)/)
        }
    })

    // Compatibility guard: JSON parsing is line-ending neutral; passes before and after.
    test('T10m a pin written with CRLF exits 0', () => {
        const { dir, cwd } = fixture()
        const file = path.join(cwd, 'crlf-pin.json')
        writeFileSync(file, JSON.stringify({ version: '9.9.9', wasmSha256: sha(BYTES), wasmLength: BYTES.length }, null, 4).replace(/\n/g, '\r\n'))

        expect(run(cwd, ['--pin', file, dir]).status).toBe(0)
    })

    // Compatibility guard: passes before and after.
    test('T10n no output line contains a string planted in the wasm, the chunk or the notices', () => {
        const { dir, cwd } = fixture()
        const planted = 'PLANTED-DISTINCT-STRING'
        const bytes = Buffer.from(`${BYTES.toString()}${planted}`)
        writeFileSync(path.join(dir, WASM), bytes)
        writeFileSync(path.join(dir, ENGINE), `const u = "/assets/rcbs-AbC_1.wasm"; const p = "${planted}";\n`)
        writeFileSync(path.join(dir, 'THIRD_PARTY_NOTICES.md'), `${NOTICES}${planted}\n`)
        const pinFile = writePin(cwd, { wasmSha256: sha(bytes), wasmLength: bytes.length })

        const { out } = run(cwd, ['--pin', pinFile, dir])

        expect(out).not.toContain(planted)
    })

    // Compatibility guard: the default pin is resolved from the script's own location, never the cwd.
    test('T11d the default pin accepts a build holding the installed wasm', () => {
        const cwd = scratch()
        const dir = path.join(cwd, 'dist')
        mkdirSync(path.join(dir, 'assets'), { recursive: true })
        const installed = createRequire(import.meta.url).resolve('@panpka/rapidcbs/rcbs.wasm')
        copyFileSync(installed, path.join(dir, WASM))
        writeFileSync(path.join(dir, ENGINE), 'const u = "/assets/rcbs-AbC_1.wasm";\n')
        writeFileSync(path.join(dir, 'index.html'), '<script type="module" src="/assets/index-y.js"></script>\n')
        writeFileSync(path.join(dir, 'THIRD_PARTY_NOTICES.md'), `@panpka/rapidcbs ${pin.version} GPL-3.0-or-later https://github.com/panpka/rapidcbs RAPIDCBS-LICENSE.txt rapidcbs-${pin.version}-source.zip\n`)
        writeFileSync(path.join(dir, LICENSE_NAME), LICENSE_BYTES)

        const { status, out } = run(cwd, [dir])

        expect(out).toContain('6 of 6 checks run, 0 failed')
        expect(status).toBe(0)
        expect(readFileSync(path.join(dir, WASM)).length).toBe(pin.wasmLength)
    })
})

function writePinCopy(dir: string, name: string, fields: Record<string, unknown>): string {
    const file = path.join(dir, name)
    writeFileSync(file, JSON.stringify({ version: '9.9.9', wasmSha256: sha(BYTES), wasmLength: BYTES.length, ...fields }))
    return file
}
