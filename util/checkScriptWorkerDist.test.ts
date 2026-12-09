// @vitest-environment node
/**
 * util/checkScriptWorkerDist.mjs: the check of the built script Worker, run on synthetic dist folders. The passing fixture
 * has one worker chunk named like Vite's output, naming one glue asset that holds the installed glue file's bytes. Each
 * failing leg changes one thing and asserts that the output names the check that failed, so it cannot pass by failing
 * at another check.
 */
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, test } from 'vitest'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')
const SCRIPT = path.join(here, 'checkScriptWorkerDist.mjs')
const REAL_GLUE = path.join(root, 'node_modules', 'wasmoon', 'dist', 'glue.wasm')
const CHUNK = 'assets/script.worker-AbC_1.js'
const GLUE = 'assets/glue-Dlydm7r2.wasm'

const made: string[] = []

function fixture(): string {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'script-worker-dist-'))
    made.push(dir)
    mkdirSync(path.join(dir, 'assets'), { recursive: true })
    writeFileSync(path.join(dir, CHUNK), 'const u = "/assets/glue-Dlydm7r2.wasm";\n')
    copyFileSync(REAL_GLUE, path.join(dir, GLUE))
    return dir
}

function run(args: string[]): { status: number | null, out: string } {
    const result = spawnSync(process.execPath, [SCRIPT, ...args], { cwd: root, encoding: 'utf8' })
    return { status: result.status, out: `${result.stdout}${result.stderr}` }
}

afterEach(() => {
    for (const dir of made.splice(0)) {
        rmSync(dir, { recursive: true, force: true })
    }
})

describe('checkScriptWorkerDist', () => {
    test('1 the passing fixture exits 0 with the default glue file', () => {
        const dir = fixture()

        const { status, out } = run([dir])

        expect(status).toBe(0)
        expect(out).toContain('(a) ok')
        expect(out).toContain('(b) ok')
        expect(out).toContain('(c) ok')
        expect(out).toContain('(d) ok')
    })

    test('2 an unpkg literal in the chunk is not asserted', () => {
        const dir = fixture()
        writeFileSync(path.join(dir, CHUNK), 'const u = "/assets/glue-Dlydm7r2.wasm"; const l = "https://unpkg.com/wasmoon/dist/glue.wasm";\n')

        expect(run([dir]).status).toBe(0)
    })

    test('3 one changed asset byte fails the hash check (c)', () => {
        const dir = fixture()
        const bytes = readFileSync(path.join(dir, GLUE))
        bytes[bytes.length - 1] ^= 0xff
        writeFileSync(path.join(dir, GLUE), bytes)

        const { status, out } = run([dir])

        expect(status).toBe(1)
        expect(out).toContain('(c) FAILED')
    })

    test('4 a missing asset fails check (c)', () => {
        const dir = fixture()
        rmSync(path.join(dir, GLUE))

        const { status, out } = run([dir])

        expect(status).toBe(1)
        expect(out).toContain('(c) FAILED')
    })

    test('5 a Blob URL in the chunk fails check (d)', () => {
        const dir = fixture()
        writeFileSync(path.join(dir, CHUNK), 'const u = "/assets/glue-Dlydm7r2.wasm"; URL.createObjectURL(new Blob([]));\n')

        const { status, out } = run([dir])

        expect(status).toBe(1)
        expect(out).toContain('(d) FAILED')
    })

    test('6 no worker chunk fails check (a)', () => {
        const dir = fixture()
        rmSync(path.join(dir, CHUNK))

        const { status, out } = run([dir])

        expect(status).toBe(1)
        expect(out).toContain('(a) FAILED')
    })

    test('7 two worker chunks fail check (a)', () => {
        const dir = fixture()
        writeFileSync(path.join(dir, 'assets/script.worker-Other9.js'), 'const u = "/assets/glue-Dlydm7r2.wasm";\n')

        const { status, out } = run([dir])

        expect(status).toBe(1)
        expect(out).toContain('(a) FAILED')
    })

    test('8 only a worker chunk of another entry fails check (a)', () => {
        const dir = fixture()
        rmSync(path.join(dir, CHUNK))
        writeFileSync(path.join(dir, 'assets/other.worker-x.js'), 'const u = "/assets/glue-Dlydm7r2.wasm";\n')

        const { status, out } = run([dir])

        expect(status).toBe(1)
        expect(out).toContain('(a) FAILED')
    })

    test('9 two glue names in the chunk fail check (b)', () => {
        const dir = fixture()
        writeFileSync(path.join(dir, CHUNK), 'const u = "/assets/glue-Dlydm7r2.wasm"; const v = "/assets/glue-Other123.wasm";\n')
        copyFileSync(REAL_GLUE, path.join(dir, 'assets/glue-Other123.wasm'))

        const { status, out } = run([dir])

        expect(status).toBe(1)
        expect(out).toContain('(b) FAILED')
    })

    test('10 no glue name in the chunk fails check (b)', () => {
        const dir = fixture()
        writeFileSync(path.join(dir, CHUNK), 'const u = "glue.wasm";\n')

        const { status, out } = run([dir])

        expect(status).toBe(1)
        expect(out).toContain('(b) FAILED')
    })

    test('11 only a source map of the worker chunk fails check (a)', () => {
        const dir = fixture()
        rmSync(path.join(dir, CHUNK))
        writeFileSync(path.join(dir, 'assets/script.worker-x.js.map'), '{}')

        const { status, out } = run([dir])

        expect(status).toBe(1)
        expect(out).toContain('(a) FAILED')
    })

    test('12 a missing directory exits 2', () => {
        const { status } = run([path.join(os.tmpdir(), 'script-worker-dist-missing-folder')])

        expect(status).toBe(2)
    })

    test('13 an unknown option exits 2', () => {
        const dir = fixture()

        expect(run(['--nope', dir]).status).toBe(2)
    })

    test('14 --glue names another glue file whose bytes the asset holds', () => {
        const dir = fixture()
        const synthetic = path.join(dir, 'synthetic-glue.bin')
        writeFileSync(synthetic, 'synthetic glue bytes')
        writeFileSync(path.join(dir, GLUE), 'synthetic glue bytes')

        expect(run(['--glue', synthetic, dir]).status).toBe(0)
    })
})
