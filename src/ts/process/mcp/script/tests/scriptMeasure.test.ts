// @vitest-environment node
import { spawnSync } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { readFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { installScriptMeasure } from '../scriptMeasure'

const SRC = fileURLToPath(new URL('../../../../../', import.meta.url))
const SCRIPT_FOLDER = fileURLToPath(new URL('..', import.meta.url))
const CHECK = fileURLToPath(new URL('../../../../../../util/checkReleaseDist.mjs', import.meta.url))

class FakeWorker {
    static instances: FakeWorker[] = []
    onmessage: ((event: { data: unknown }) => void) | null = null
    onerror: (() => void) | null = null
    onmessageerror: (() => void) | null = null
    terminated = 0
    constructor(public url: URL, public options: unknown) {
        FakeWorker.instances.push(this)
    }
    postMessage(): void {}
    terminate(): void {
        this.terminated++
    }
    emit(data: unknown): void {
        this.onmessage?.({ data })
    }
}

afterEach(() => {
    vi.unstubAllGlobals()
    FakeWorker.instances = []
})

function walk(dir: string, out: string[] = []): string[] {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name)
        if (entry.isDirectory()) {
            walk(path, out)
        } else if (/\.(ts|svelte|js)$/.test(entry.name)) {
            out.push(path)
        }
    }
    return out
}

describe('A12 the measurement entry', () => {
    test('installing defines the global and constructs no Worker', () => {
        const spy = vi.fn()
        vi.stubGlobal('Worker', spy)
        const target: { __risuScriptMeasure?: { run: unknown } } = {}
        installScriptMeasure(target)
        expect(typeof target.__risuScriptMeasure?.run).toBe('function')
        expect(spy).not.toHaveBeenCalled()
    })

    test('the only caller outside the script folder is maintenance.ts, inside its MEASURE block', () => {
        const callers = walk(SRC)
            .filter((path) => !path.startsWith(SCRIPT_FOLDER) && /\binstallScriptMeasure\b/.test(readFileSync(path, 'utf8')))
            .map((path) => relative(SRC, path).replaceAll('\\', '/'))
        expect(callers).toEqual(['ts/storage/store2/maintenance.ts'])
        const text = readFileSync(join(SRC, 'ts/storage/store2/maintenance.ts'), 'utf8')
        const call = text.indexOf('installScriptMeasure()')
        const block = text.lastIndexOf('if (MEASURE', call)
        expect(block).toBeGreaterThan(-1)
        const between = text.slice(block, call)
        expect((between.match(/\{/g) ?? []).length - (between.match(/\}/g) ?? []).length).toBeGreaterThanOrEqual(1)
    })

    test('no non-test source names a measurement Worker', () => {
        const named = walk(SRC)
            .filter((path) => /scriptMeasure\.worker/.test(readFileSync(path, 'utf8')))
            .map((path) => relative(SCRIPT_FOLDER, path).replaceAll('\\', '/'))
            .filter((path) => !path.startsWith('tests/'))
        expect(named).toEqual([])
    })

    test('run drives the production Worker and reports its times', async () => {
        vi.stubGlobal('Worker', FakeWorker)
        const handle = installScriptMeasure({})
        const running = handle.run('return 2+2')
        await vi.waitFor(() => expect(FakeWorker.instances).toHaveLength(1))
        expect(FakeWorker.instances[0].url.pathname.endsWith('script.worker.ts')).toBe(true)
        FakeWorker.instances[0].emit({ type: 'done', text: '4', cut: false })
        const report = await running
        expect(report.result).toEqual({ kind: 'ok', text: '4', cut: false })
        expect(report.t1).toBeGreaterThanOrEqual(report.t0)
        expect(FakeWorker.instances[0].terminated).toBe(1)
    })

    test('a Worker that cannot be built ends the call as unavailable, never as a fallback', async () => {
        vi.stubGlobal('Worker', class {
            constructor() {
                throw new Error('no worker')
            }
        })
        const handle = installScriptMeasure({})
        expect((await handle.run('return 1')).result).toEqual({ kind: 'refused', reason: 'unavailable' })
    })
})

describe('A12 the release build check names the marker', () => {
    async function runCheck(source: string): Promise<number | null> {
        const dir = await mkdtemp(join(tmpdir(), 'risu-dist-check-'))
        try {
            await writeFile(join(dir, 'index.js'), source)
            return spawnSync(process.execPath, [CHECK, dir], { encoding: 'utf8' }).status
        } finally {
            await rm(dir, { recursive: true, force: true })
        }
    }

    test.each(['__risuScriptMeasure'])('a build holding %s fails', async (marker) => {
        expect(await runCheck(`window.${marker.replaceAll('-', '_')} = '${marker}'`)).toBe(1)
    })

    test('a build without it passes', async () => {
        expect(await runCheck('window.ok = 1')).toBe(0)
    })
})
