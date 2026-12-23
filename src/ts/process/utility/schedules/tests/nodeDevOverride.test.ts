// @vitest-environment jsdom
/**
 * The Node schedule development override: the reader of the page key, the gate that holds its answer, the readers that consult
 * the gate (only in a build made with the variable), and the build-output check that keeps the module out of a release bundle.
 * Every row guards a new rule and is falsified by a named mutant of the reader, the gate, the checker or a source file.
 */
import { spawnSync } from 'node:child_process'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

// The suite runs from the repository root, as every vitest run of this repository does.
const REPO_ROOT = process.cwd()
const SRC_ROOT = join(REPO_ROOT, 'src')

// The two markers `util/checkReleaseDist.mjs` scans for. No source file but the override module may hold them.
const KEY = 'risu-dev-node-schedules'
const MODULE_MARKER = 'nodeDevOverride.ts'
const VARIABLE = 'VITE_RISU_NODE_SCHEDULE_OVERRIDE'

const env = vi.hoisted(() => ({ kind: 'node' as 'node' | 'tauri', isNodeServer: true }))

vi.mock('src/ts/storage/store/appStore', () => ({
    AppStoreUnavailableError: class AppStoreUnavailableError extends Error { },
    getAppStore: async () => ({}),
    getAppStoreKind: async () => env.kind,
}))
vi.mock('src/ts/platform', () => ({
    get isNodeServer() { return env.isNodeServer },
    isTauri: false,
}))
vi.mock('../../../../platform', () => ({
    get isNodeServer() { return env.isNodeServer },
    isTauri: false,
}))
vi.mock('../../../../storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../storage/tauriByteTransport')>()),
    isDesktopTransport: () => false,
    isAndroidTransport: () => false,
}))
vi.mock('../../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
vi.mock('../../../../globalApi.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../globalApi.svelte')>()),
    afterNextSaveCommit: vi.fn(),
    getCommittedSaveMarkCount: vi.fn(() => 0),
    getSaveMarkCount: vi.fn(() => 0),
    isSavingStopped: vi.fn(() => false),
    onSavingStopped: vi.fn(() => () => {}),
    requestSaveNow: vi.fn(),
}))
vi.mock('../../../../studio/edit/saveAck.svelte', () => ({ ACK_BOUND_MS: 30_000, ACK_CEILING_MS: 120_000 }))
vi.mock('../../../request/request', () => ({ requestChatDataMain: vi.fn(), requestChatData: vi.fn() }))

function storageWith(value: string | null): void {
    const items = new Map<string, string>()
    if (value !== null) {
        items.set(KEY, value)
    }
    vi.stubGlobal('localStorage', { getItem: (key: string) => items.get(key) ?? null })
}

beforeEach(() => {
    env.kind = 'node'
    env.isNodeServer = true
    // `utilityAvailable` reads the server flag from the global rather than from the platform module.
    vi.stubGlobal('__NODE__', true)
})

afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    vi.resetModules()
})

describe('T4a-10: the reader answers true only for the value 1', () => {
    test('1 is on; 0, true, an empty value, a padded value and a missing key are off', async () => {
        const { nodeDevOverrideOn } = await import('../nodeDevOverride')
        storageWith('1')
        expect(nodeDevOverrideOn()).toBe(true)
        for (const value of ['0', 'true', '', ' 1', '1 ', 'on', 'yes']) {
            storageWith(value)
            expect(nodeDevOverrideOn(), JSON.stringify(value)).toBe(false)
        }
        storageWith(null)
        expect(nodeDevOverrideOn()).toBe(false)
    })

    test('a throwing or missing localStorage reads as off, and the reader never writes the key', async () => {
        const { nodeDevOverrideOn } = await import('../nodeDevOverride')
        vi.stubGlobal('localStorage', { getItem: () => { throw new Error('storage blocked') } })
        expect(nodeDevOverrideOn()).toBe(false)
        vi.stubGlobal('localStorage', undefined)
        expect(nodeDevOverrideOn()).toBe(false)
        const writes: string[] = []
        vi.stubGlobal('localStorage', { getItem: () => '1', setItem: (key: string) => { writes.push(key) }, removeItem: (key: string) => { writes.push(key) } })
        expect(nodeDevOverrideOn()).toBe(true)
        expect(writes).toEqual([])
    })
})

describe('T4a-10b: the readers consult the gate only in a build made with the variable (MC-14540)', () => {
    async function readers() {
        const gate = await import('../nodeDevGate')
        const state = await import('../scheduleStateNode')
        const commands = await import('../runCommands')
        const { utilityAvailable } = await import('../../utilityAvailable')
        const { setPageStorageMode } = await import('../../../../storage/pageStorageMode')
        setPageStorageMode({ kind: 'store2' })
        return { gate, state, commands, utilityAvailable }
    }

    test('with the variable set and the key on, all three readers open once the gate has loaded', async () => {
        vi.stubEnv(VARIABLE, '1')
        storageWith('1')
        const { gate, state, commands, utilityAvailable } = await readers()
        expect(state.nodeCommandsOpen()).toBe(false)
        expect(utilityAvailable()).toBe(false)
        await gate.loadNodeDevGate()
        expect(state.nodeCommandsOpen()).toBe(true)
        expect(utilityAvailable()).toBe(true)
        expect(await commands.runsSupported()).toBe(true)
    })

    test('runsSupported loads the gate itself, and a Node page that is not store2 stays refused', async () => {
        vi.stubEnv(VARIABLE, '1')
        storageWith('1')
        const { commands } = await readers()
        expect(await commands.runsSupported()).toBe(true)
        const { setPageStorageMode } = await import('../../../../storage/pageStorageMode')
        setPageStorageMode({ kind: 'read-only', reason: 'too-new', source: 'main' } as never)
        expect(await commands.runsSupported()).toBe(false)
    })

    test('with the variable unset and the key on, every reader stays closed and the override module is never read', async () => {
        vi.stubEnv(VARIABLE, undefined)
        const getItem = vi.fn((_key: string): string | null => '1')
        vi.stubGlobal('localStorage', { getItem })
        const { gate, state, commands, utilityAvailable } = await readers()
        await gate.loadNodeDevGate()
        expect(state.nodeCommandsOpen()).toBe(false)
        expect(utilityAvailable()).toBe(false)
        expect(await commands.runsSupported()).toBe(false)
        expect(await state.openNodeBackend('command')).toBe('unsupported')
        expect(getItem).not.toHaveBeenCalledWith(KEY)
    })

    test('with the variable set and the key off, every reader stays closed', async () => {
        vi.stubEnv(VARIABLE, '1')
        storageWith(null)
        const { gate, state, commands, utilityAvailable } = await readers()
        await gate.loadNodeDevGate()
        expect(state.nodeCommandsOpen()).toBe(false)
        expect(utilityAvailable()).toBe(false)
        expect(await commands.runsSupported()).toBe(false)
    })

    test('the test seam still wins over the gate, and a Tauri page is supported without it', async () => {
        vi.stubEnv(VARIABLE, '1')
        storageWith('1')
        const { gate, state, commands } = await readers()
        await gate.loadNodeDevGate()
        state.setNodeCommandsOpenForTests(false)
        expect(state.nodeCommandsOpen()).toBe(false)
        state.setNodeCommandsOpenForTests(null)
        expect(state.nodeCommandsOpen()).toBe(true)
        vi.unstubAllEnvs()
        gate.resetNodeDevGateForTests()
        env.kind = 'tauri'
        expect(await commands.runsSupported()).toBe(true)
    })

    test('a Node page without the server platform flag keeps Utility closed even with the gate on', async () => {
        vi.stubEnv(VARIABLE, '1')
        storageWith('1')
        env.isNodeServer = false
        vi.stubGlobal('__NODE__', false)
        const { gate, utilityAvailable } = await readers()
        await gate.loadNodeDevGate()
        expect(utilityAvailable()).toBe(false)
    })
})

describe('the build output check fails a bundle that holds the override', () => {
    const script = join(REPO_ROOT, 'util', 'checkReleaseDist.mjs')

    async function run(files: Record<string, string>, args: string[] = []): Promise<{ status: number | null, stdout: string }> {
        const dir = await mkdtemp(join(tmpdir(), 'risu-override-dist-'))
        try {
            for (const [name, text] of Object.entries(files)) {
                await writeFile(join(dir, name), text)
            }
            const out = spawnSync(process.execPath, [script, ...args, dir], { encoding: 'utf8' })
            return { status: out.status, stdout: out.stdout }
        } finally {
            await rm(dir, { recursive: true, force: true })
        }
    }

    test('T4a-8a: the key in a script or a map, and the module path in a map or a script, fail both modes', async () => {
        const cases: Record<string, string>[] = [
            { 'a.js': `localStorage.getItem('${KEY}')` },
            { 'a.js.map': `{"sourcesContent":["localStorage.getItem('${KEY}')"]}` },
            { 'b.js.map': `{"sources":["../src/ts/process/utility/schedules/${MODULE_MARKER}"]}` },
            { 'c.js': `//#region src/ts/process/utility/schedules/${MODULE_MARKER}` },
        ]
        for (const files of cases) {
            for (const args of [[], ['--fault-only']]) {
                const found = await run(files, args)
                expect(found.status, JSON.stringify([files, args])).toBe(1)
            }
        }
    })

    test('T4a-8a: a map that holds only the reader text (the gate branch and the extensionless import) passes', async () => {
        const reader = `if (import.meta.env.${VARIABLE} === '1') { loading ??= import('./nodeDevOverride') }`
        const found = await run({ 'gate.js.map': JSON.stringify({ sourcesContent: [reader], sources: ['../src/ts/process/utility/schedules/nodeDevGate.ts'] }) })
        expect(found.status).toBe(0)
        expect((await run({ 'x.js': 'console.log("clean")' })).status).toBe(0)
    })

    test('T4a-8a: the checker marker is the key the override module holds, and the module path marker names that file', async () => {
        const checker = await readFile(script, 'utf8')
        const module = await readFile(join(SRC_ROOT, 'ts', 'process', 'utility', 'schedules', 'nodeDevOverride.ts'), 'utf8')
        expect(checker).toContain(`'${KEY}'`)
        expect(checker).toContain(`'${MODULE_MARKER}'`)
        expect(module).toContain(`'${KEY}'`)
    })
})

describe('T4a-8b: no non-test source but the override module holds a marker', () => {
    const srcRoot = SRC_ROOT
    const TEXT_EXTENSIONS = /\.(ts|js|mjs|cjs|svelte|json|css|html)$/
    const TEST_FILE = /\.(test|spec)\./

    async function walk(dir: string): Promise<string[]> {
        const found: string[] = []
        for (const entry of await readdir(dir, { withFileTypes: true })) {
            const path = join(dir, entry.name)
            if (entry.isDirectory()) {
                if (entry.name !== 'tests') {
                    found.push(...await walk(path))
                }
            } else if (TEXT_EXTENSIONS.test(entry.name) && !TEST_FILE.test(entry.name)) {
                found.push(path)
            }
        }
        return found
    }

    test('the walk finds the override module and its readers, and only the module holds either marker', async () => {
        const files = await walk(srcRoot)
        const names = files.map((file) => relative(srcRoot, file).replaceAll('\\', '/'))
        for (const expected of [
            'ts/process/utility/schedules/nodeDevOverride.ts',
            'ts/process/utility/schedules/nodeDevGate.ts',
            'ts/process/utility/schedules/scheduleStateNode.ts',
            'ts/process/utility/schedules/runCommands.ts',
            'ts/process/utility/utilityAvailable.ts',
            'ts/process/utility/schedules/runnerPage.ts',
            'main.ts',
        ]) {
            expect(names).toContain(expected)
        }
        const holders: string[] = []
        for (const [index, file] of files.entries()) {
            const text = await readFile(file, 'utf8')
            if (text.includes(KEY) || text.includes(MODULE_MARKER)) {
                holders.push(names[index])
            }
        }
        expect(holders).toEqual(['ts/process/utility/schedules/nodeDevOverride.ts'])
    }, 120_000)
})
