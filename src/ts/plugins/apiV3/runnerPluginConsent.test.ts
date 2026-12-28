/**
 * The file of the plugins allowed on the server: what each shape of it allows, what a press writes and refuses, what the
 * runner answers from its one load, and the restore clear. Synthetic data over a fake byte store.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore, StoreCondition } from 'src/ts/storage/store/contract'
import { StoreVersionConflictError } from 'src/ts/storage/store/errors'
import { createMemoryByteStore, type MemoryByteStore } from '../../process/files/tests/memoryByteStore'

const rig = vi.hoisted(() => ({ store: null as unknown, runner: false, noStore: false }))

vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return {
        AppStoreUnavailableError,
        getAppStore: async (): Promise<ByteStore> => {
            if (rig.noStore) {
                throw new AppStoreUnavailableError()
            }
            return rig.store as ByteStore
        },
    }
})
vi.mock('src/ts/process/utility/schedules/runnerPage', () => ({ isRunnerPage: () => rig.runner }))

import {
    RUNNER_PLUGINS_KEY, allowRunnerPlugin, clearRunnerPluginsForRestore, loadRunnerPlugins, readRunnerPlugins, removeRunnerPlugin,
    resetRunnerPluginsForTests, runnerPluginChanges, runnerPluginEdits, runnerPluginHas, runnerPluginsChanged,
} from './runnerPluginConsent.svelte'

const HASH = 'a'.repeat(64)
const OTHER = 'b'.repeat(64)
const GRANT = { name: 'Alpha', permissions: ['provider', 'db'] as const, edits: true }

let store: MemoryByteStore

const put = (text: string): void => { store.files.set(RUNNER_PLUGINS_KEY, new TextEncoder().encode(text)) }
const stored = (): string => new TextDecoder().decode(store.files.get(RUNNER_PLUGINS_KEY))
const file = (plugins: Record<string, unknown>, v: unknown = 1): string => JSON.stringify({ v, plugins })
const entry = { name: 'Alpha', at: 1, permissions: ['provider'], edits: false }

async function allowedHashes(): Promise<string[]> {
    const read = await readRunnerPlugins()
    return read.kind === 'ok' || read.kind === 'absent' ? [...read.plugins.keys()] : []
}

beforeEach(() => {
    store = createMemoryByteStore()
    rig.store = store
    rig.runner = false
    rig.noStore = false
    resetRunnerPluginsForTests()
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

describe('reading the file', () => {
    test('an absent file allows nothing', async () => {
        expect(await readRunnerPlugins()).toEqual({ kind: 'absent', plugins: new Map() })
    })

    test.each([
        ['text that is not JSON', 'nope', 'damaged'],
        ['another shape', '[1]', 'damaged'],
        ['plugins that is no object', '{"v":1,"plugins":[]}', 'damaged'],
        ['a later version', file({ [HASH]: entry }, 2), 'newer'],
    ])('%s is %s and allows nothing', async (_label, text, kind) => {
        put(text)

        expect(await readRunnerPlugins()).toEqual({ kind })
        await loadRunnerPlugins()
        expect(runnerPluginHas(HASH, 'provider')).toBe(false)
    })

    test('malformed entries, keys that are no hash and unknown permissions are left out', async () => {
        put(`{"v":1,"plugins":{"${HASH}":${JSON.stringify({ ...entry, permissions: ['provider', 'root', 'provider'], edits: 'yes' })},"${OTHER}":{"name":1,"at":1,"permissions":[]},"short":${JSON.stringify(entry)},"__proto__":${JSON.stringify(entry)}}}`)

        const read = await readRunnerPlugins()

        expect(read).toEqual({ kind: 'ok', plugins: new Map([[HASH, { name: 'Alpha', at: 1, permissions: ['provider'], edits: false }]]) })
    })

    test('a read that throws is failed', async () => {
        store.failRead = () => new Error('offline')

        expect(await readRunnerPlugins()).toEqual({ kind: 'failed' })
    })
})

describe('a press', () => {
    test('writes the entry and bumps the change counter, and Remove takes it out', async () => {
        const before = runnerPluginChanges()

        expect(await allowRunnerPlugin(HASH, GRANT)).toBe('saved')

        expect(runnerPluginChanges()).toBeGreaterThan(before)
        expect(JSON.parse(stored())).toMatchObject({ v: 1, plugins: { [HASH]: { name: 'Alpha', permissions: ['provider', 'db'], edits: true } } })
        expect(await removeRunnerPlugin(HASH)).toBe('saved')
        expect(await allowedHashes()).toEqual([])
    })

    test.each([['damaged', 'nope'], ['newer', file({}, 3)]])('on a %s file answers unreadable and leaves the bytes', async (_label, text) => {
        put(text)

        expect(await allowRunnerPlugin(HASH, GRANT)).toBe('unreadable')
        expect(await removeRunnerPlugin(HASH)).toBe('unreadable')

        expect(stored()).toBe(text)
        expect(store.writes).toEqual([])
    })

    test('a failed write and a failed read answer failed and allow nothing', async () => {
        store.failWrite = () => new Error('full')
        expect(await allowRunnerPlugin(HASH, GRANT)).toBe('failed')
        store.failWrite = null
        store.failRead = () => new Error('offline')
        expect(await allowRunnerPlugin(HASH, GRANT)).toBe('failed')
        store.failRead = null
        expect(await allowedHashes()).toEqual([])
    })

    test('a key that is no script hash is not stored', async () => {
        expect(await allowRunnerPlugin('abc', GRANT)).toBe('failed')
        expect(store.writes).toEqual([])
    })

    test('removing what is not there writes no file', async () => {
        expect(await removeRunnerPlugin(HASH)).toBe('saved')
        expect(store.files.has(RUNNER_PLUGINS_KEY)).toBe(false)
    })

    test('the runner page can neither allow nor remove', async () => {
        put(file({ [HASH]: entry }))
        rig.runner = true

        expect(await allowRunnerPlugin(OTHER, GRANT)).toBe('refused')
        expect(await removeRunnerPlugin(HASH)).toBe('refused')

        expect(store.writes).toEqual([])
    })

    test('a write that loses to another page is made again over its file, three times at most', async () => {
        let version = 1
        let conflicts = 1
        const attempts: StoreCondition[] = []
        rig.store = {
            ...store,
            capabilities: { conditionalWrites: true },
            read: async (key: string) => ({ bytes: (await store.read(key)).bytes, version }),
            write: async (key: string, bytes: Uint8Array, condition: StoreCondition) => {
                attempts.push(condition)
                if (conflicts > 0) {
                    conflicts--
                    version++
                    put(file({ [OTHER]: entry }))
                    throw new StoreVersionConflictError(key, version)
                }
                return await store.write(key, bytes, 'unconditional')
            },
        }

        expect(await allowRunnerPlugin(HASH, GRANT)).toBe('saved')

        expect((await allowedHashes()).sort()).toEqual([HASH, OTHER].sort())
        expect(attempts).toEqual([{ ifVersion: 1 }, { ifVersion: 2 }])
        attempts.length = 0
        conflicts = 99
        expect(await allowRunnerPlugin(HASH, GRANT)).toBe('failed')
        expect(attempts).toHaveLength(3)
    })
})

describe("the runner's answers", () => {
    test('false before the load, then only what the loaded file grants', async () => {
        put(file({ [HASH]: { ...entry, permissions: ['provider'], edits: true } }))
        expect(runnerPluginHas(HASH, 'provider')).toBe(false)
        expect(runnerPluginEdits(HASH)).toBe(false)

        await loadRunnerPlugins()

        expect(runnerPluginHas(HASH, 'provider')).toBe(true)
        expect(runnerPluginHas(HASH, 'db')).toBe(false)
        expect(runnerPluginHas(OTHER, 'provider')).toBe(false)
        expect(runnerPluginEdits(HASH)).toBe(true)
        expect(runnerPluginEdits(OTHER)).toBe(false)
    })

    test('a later change to the file changes no answer until the next load', async () => {
        put(file({ [HASH]: entry }))
        await loadRunnerPlugins()

        put(file({}))

        expect(runnerPluginHas(HASH, 'provider')).toBe(true)
    })

    test('changed compares the bytes now with those loaded, and is null when they cannot be read', async () => {
        put(file({ [HASH]: entry }))
        await loadRunnerPlugins()
        expect(await runnerPluginsChanged()).toBe(false)
        put(file({}))
        expect(await runnerPluginsChanged()).toBe(true)
        store.files.delete(RUNNER_PLUGINS_KEY)
        expect(await runnerPluginsChanged()).toBe(true)
        store.failRead = () => new Error('offline')
        expect(await runnerPluginsChanged()).toBeNull()
    })

    test('an absent file that stays absent is unchanged, and one that appears is a change', async () => {
        await loadRunnerPlugins()
        expect(await runnerPluginsChanged()).toBe(false)
        put(file({ [HASH]: entry }))
        expect(await runnerPluginsChanged()).toBe(true)
    })

    test('a load that failed allows nothing and counts as changed once a read works', async () => {
        put(file({ [HASH]: entry }))
        store.failRead = () => new Error('offline')
        await expect(loadRunnerPlugins()).resolves.toBeUndefined()
        expect(runnerPluginHas(HASH, 'provider')).toBe(false)
        expect(await runnerPluginsChanged()).toBeNull()

        store.failRead = null

        expect(await runnerPluginsChanged()).toBe(true)
    })
})

describe('the restore clear', () => {
    test.each([['valid', file({ [HASH]: entry })], ['damaged', 'nope'], ['newer', file({ [HASH]: entry }, 9)]])('empties a %s file', async (_label, text) => {
        put(text)

        const cleared = await clearRunnerPluginsForRestore()

        expect(cleared.ok).toBe(true)
        expect(JSON.parse(stored())).toEqual({ v: 1, plugins: {} })
    })

    test('creates no file where there is none', async () => {
        expect((await clearRunnerPluginsForRestore()).ok).toBe(true)
        expect(store.writes).toEqual([])
    })

    test('refuses a press from this moment until release', async () => {
        const cleared = clearRunnerPluginsForRestore()
        expect(await allowRunnerPlugin(HASH, GRANT)).toBe('refused')
        expect(await readRunnerPlugins()).toEqual({ kind: 'refused' })
        const result = await cleared

        if (result.ok) {
            result.release()
        }

        expect(await allowRunnerPlugin(HASH, GRANT)).toBe('saved')
    })

    test('a press that has not written yet writes nothing', async () => {
        const press = allowRunnerPlugin(HASH, GRANT)
        const cleared = clearRunnerPluginsForRestore()

        expect(await press).toBe('refused')
        expect((await cleared).ok).toBe(true)
        expect(store.writes).toEqual([])
    })

    test('a write already under way is emptied after it lands', async () => {
        let release: () => void = () => {}
        const held = new Promise<void>((resolve) => { release = resolve })
        let started = false
        rig.store = {
            ...store,
            write: async (key: string, bytes: Uint8Array, condition: StoreCondition) => {
                if (!started) {
                    started = true
                    await held
                }
                return await store.write(key, bytes, condition)
            },
        }
        const press = allowRunnerPlugin(HASH, GRANT)
        await vi.waitFor(() => expect(started).toBe(true))
        const cleared = clearRunnerPluginsForRestore()
        await new Promise<void>((resolve) => setTimeout(resolve, 20))

        release()

        expect(await press).toBe('saved')
        expect((await cleared).ok).toBe(true)
        expect(JSON.parse(stored())).toEqual({ v: 1, plugins: {} })
    })

    test('a failed clear answers ok:false and lifts the seal', async () => {
        put(file({ [HASH]: entry }))
        store.failWrite = () => new Error('disk full')

        expect(await clearRunnerPluginsForRestore()).toEqual({ ok: false, detail: 'disk full' })

        store.failWrite = null
        expect(await allowRunnerPlugin(OTHER, GRANT)).toBe('saved')
    })

    test('a page with no store holds no file', async () => {
        rig.noStore = true

        expect((await clearRunnerPluginsForRestore()).ok).toBe(true)
    })
})
