// @vitest-environment jsdom

/**
 * The question of `pluginBootAsk.ts`: when it asks, what it names, what Turn off changes, and what an unreadable or
 * newer record does to the page's guard. The real `alert.ts` and `alertPrompts.ts` run over a plain `writable`
 * standing in for `alertStore`; a prompt is answered the way `AlertComp.svelte` does, by writing `{ type: 'none',
 * msg: <answer> }` after the prompt's answer guard. The byte store is a fake whose reads and writes are counted.
 * `pluginBootAsk.alertComp.svelte.test.ts` renders the buttons. Every case here is a guard for the new module.
 */
import { get, writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { alertData } from '../alert'
import type { ByteStore } from '../storage/store/contract'

const h = vi.hoisted(() => ({
    store: null as unknown,
    kind: 'tauri' as 'tauri' | 'node',
    plugins: [] as Record<string, unknown>[],
    markBootWrite: vi.fn(),
}))

vi.mock(import('../stores.svelte'), () => ({
    alertStore: writable({ type: 'none', msg: '' }),
}) as unknown as typeof import('../stores.svelte'))

vi.mock(import('../storage/database.svelte'), () => ({
    getDatabase: vi.fn(() => ({ plugins: h.plugins }) as unknown),
}) as unknown as typeof import('../storage/database.svelte'))

vi.mock(import('../platform'), () => ({
    isTauri: false,
    isNodeServer: false,
}) as unknown as typeof import('../platform'))

vi.mock('../storage/store/appStore', () => ({
    getAppStore: async () => h.store,
    getAppStoreKind: async () => h.kind,
}))

vi.mock('../bootWindow', () => ({
    markBootWrite: h.markBootWrite,
}))

import { language } from '../../lang'
import { fillLang } from '../../lang/fill'
import { alertStore } from '../stores.svelte'
import { resetAlertPromptsForTests } from '../alertPrompts'
import { resetPageStorageModeForTests, setPageStorageMode } from '../storage/pageStorageMode'
import { askAboutPluginsFromLastStart, READ_WAIT_MS } from './pluginBootAsk'
import { PLUGIN_BOOT_RECORD_KEY, recordPluginsStarting, resetPluginBootGuardForTests } from './pluginBootGuard'

const store = alertStore as unknown as ReturnType<typeof writable<alertData>>

function makeStore(options: { bytes?: Uint8Array | null, readHangs?: boolean, readThrows?: boolean } = {}) {
    const items = new Map<string, Uint8Array>()
    if (options.bytes) items.set(PLUGIN_BOOT_RECORD_KEY, options.bytes)
    const calls = { reads: 0, writes: 0, items }
    h.store = {
        capabilities: { conditionalWrites: false },
        async read() {
            calls.reads += 1
            if (options.readThrows === true) throw new Error('read failed')
            if (options.readHangs === true) return new Promise<never>(() => {})
            return { bytes: items.get(PLUGIN_BOOT_RECORD_KEY) ?? null, version: null }
        },
        async write(key: string, bytes: Uint8Array) {
            calls.writes += 1
            items.set(key, bytes)
            return { version: null }
        },
    } as unknown as ByteStore
    return calls
}

const record = (value: unknown) => new TextEncoder().encode(JSON.stringify(value))
const names = (...list: string[]) => record({ v: 1, loading: list })

function v3(name: string, extra: Record<string, unknown> = {}) {
    return { name, version: '3.0', enabled: true, ...extra }
}

/** Answers every select alert with `answer` after the prompt's answer guard; returns what was shown. */
function answerSelects(answer: string) {
    const shown: alertData[] = []
    const unsubscribe = store.subscribe((value) => {
        if (value.type !== 'select') return
        shown.push(value)
        setTimeout(() => store.set({ type: 'none', msg: answer }), 500)
    })
    return { shown, stop: unsubscribe }
}

beforeEach(() => {
    h.kind = 'tauri'
    h.plugins = []
    h.markBootWrite.mockReset()
    setPageStorageMode({ kind: 'store2' })
    vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    resetPluginBootGuardForTests()
    resetPageStorageModeForTests()
    resetAlertPromptsForTests()
    store.set({ type: 'none', msg: '' })
})

describe('when no question is asked', () => {
    test('S8b: a read that hangs ends within the read wait with no question and a guard that stays off', async () => {
        vi.useFakeTimers()
        const calls = makeStore({ readHangs: true })
        h.plugins = [v3('A')]
        let done = false
        void askAboutPluginsFromLastStart().then(() => { done = true })

        await vi.advanceTimersByTimeAsync(READ_WAIT_MS)

        expect(done).toBe(true)
        expect(get(store).type).toBe('none')
        await recordPluginsStarting(['A'])
        expect(calls.writes).toBe(0)
    })

    test('S8b: a read that throws gives no question, no throw and no later write', async () => {
        const calls = makeStore({ readThrows: true })
        h.plugins = [v3('A')]

        await expect(askAboutPluginsFromLastStart()).resolves.toBeUndefined()

        expect(get(store).type).toBe('none')
        await recordPluginsStarting(['A'])
        expect(calls.writes).toBe(0)
    })

    test('S8: a read-only page reads nothing and asks nothing', async () => {
        const calls = makeStore({ bytes: names('A') })
        h.plugins = [v3('A')]
        setPageStorageMode({ kind: 'read-only', reason: 'too-new', source: 'tree' })

        await askAboutPluginsFromLastStart()

        expect(calls.reads).toBe(0)
        expect(get(store).type).toBe('none')
    })

    test('S8: a page whose mode is not decided reads nothing', async () => {
        const calls = makeStore({ bytes: names('A') })
        resetPageStorageModeForTests()

        await askAboutPluginsFromLastStart()

        expect(calls.reads).toBe(0)
    })

    test('S8: a Node store is not read and nothing is asked', async () => {
        const calls = makeStore({ bytes: names('A') })
        h.kind = 'node'
        h.plugins = [v3('A')]

        await askAboutPluginsFromLastStart()

        expect(calls.reads).toBe(0)
        expect(get(store).type).toBe('none')
    })

    test('S7: a garbled record gives no question and the next load overwrites it', async () => {
        const calls = makeStore({ bytes: new TextEncoder().encode('{not json') })
        h.plugins = [v3('A')]

        await askAboutPluginsFromLastStart()
        expect(get(store).type).toBe('none')
        await recordPluginsStarting(['A'])

        expect(calls.writes).toBe(1)
    })

    test('S7: a record of a newer version gives no question and is never written over this page', async () => {
        const planted = record({ v: 2, loading: ['A'], extra: true })
        const calls = makeStore({ bytes: planted })
        h.plugins = [v3('A')]

        await askAboutPluginsFromLastStart()
        expect(get(store).type).toBe('none')
        await recordPluginsStarting(['X'])

        expect(calls.writes).toBe(0)
        expect(Array.from(calls.items.get(PLUGIN_BOOT_RECORD_KEY) ?? [])).toEqual(Array.from(planted))
    })

    test('S6: a record naming only disabled, removed, V2 or V2.1 plugins gives no question', async () => {
        makeStore({ bytes: names('Off', 'Gone', 'Old', 'Old21') })
        h.plugins = [v3('Off', { enabled: false }), v3('Old', { version: 2 }), v3('Old21', { version: '2.1' })]

        await askAboutPluginsFromLastStart()

        expect(get(store).type).toBe('none')
        expect(h.markBootWrite).not.toHaveBeenCalled()
    })

    test('S6: an absent record gives no question, and the next load writes (control for the unreadable cases)', async () => {
        const calls = makeStore({ bytes: null })
        h.plugins = [v3('A')]

        await askAboutPluginsFromLastStart()
        expect(get(store).type).toBe('none')
        await recordPluginsStarting(['A'])

        expect(calls.writes).toBe(1)
    })
})

describe('the question', () => {
    test('S14: one match uses the singular text and several use the plural text', async () => {
        makeStore({ bytes: names('P') })
        h.plugins = [v3('P'), v3('Q')]
        const one = answerSelects('1')
        await askAboutPluginsFromLastStart()
        one.stop()

        makeStore({ bytes: names('P', 'Q') })
        const many = answerSelects('1')
        await askAboutPluginsFromLastStart()
        many.stop()

        expect(one.shown[0].msg).toBe(`__DISPLAY__${fillLang(language.pluginsPage.bootLoadAskOne, { name: 'P' })}||Turn off||Keep on`)
        expect(many.shown[0].msg).toBe(`__DISPLAY__${fillLang(language.pluginsPage.bootLoadAskMany, { names: 'P, Q' })}||Turn off||Keep on`)
    })

    test('the question names a plugin by its display name and cancels to Keep on', async () => {
        makeStore({ bytes: names('internal-name') })
        h.plugins = [v3('internal-name', { displayName: 'Nice Name' })]
        const prompts = answerSelects('1')

        await askAboutPluginsFromLastStart()
        prompts.stop()

        expect(prompts.shown[0].msg).toContain('"Nice Name"')
        expect(prompts.shown[0].msg).not.toContain('internal-name')
        expect(prompts.shown[0].cancelAnswer).toBe('1')
    })

    test('I5: Turn off switches off only the matched enabled V3 plugins and is marked once for the save', async () => {
        makeStore({ bytes: names('P', 'Off', 'Old') })
        const matched = v3('P')
        const bystander = v3('Q')
        const disabled = v3('Off', { enabled: false })
        const old = v3('Old', { version: 2 })
        h.plugins = [matched, bystander, disabled, old]
        const prompts = answerSelects('0')

        await askAboutPluginsFromLastStart()
        prompts.stop()

        expect(matched.enabled).toBe(false)
        expect(bystander.enabled).toBe(true)
        expect(disabled.enabled).toBe(false)
        expect(old.enabled).toBe(true)
        expect(h.markBootWrite).toHaveBeenCalledTimes(1)
    })

    test('S5: Keep on changes nothing', async () => {
        makeStore({ bytes: names('P') })
        const plugin = v3('P')
        h.plugins = [plugin]
        const prompts = answerSelects('1')

        await askAboutPluginsFromLastStart()
        prompts.stop()

        expect(plugin.enabled).toBe(true)
        expect(h.markBootWrite).not.toHaveBeenCalled()
    })

    test('S11: pipes in a plugin name cannot add or shift a button', async () => {
        makeStore({ bytes: names('x||y') })
        h.plugins = [v3('x||y')]
        const prompts = answerSelects('1')

        await askAboutPluginsFromLastStart()
        prompts.stop()

        const parts = prompts.shown[0].msg.substring('__DISPLAY__'.length).split('||')
        expect(parts).toHaveLength(3)
        expect(parts.slice(1)).toEqual(['Turn off', 'Keep on'])
    })

    test('S11: a pipe at the end of the filled text cannot join the separator', async () => {
        const original = language.pluginsPage.bootLoadAskOne
        language.pluginsPage.bootLoadAskOne = 'Closed: {name}'
        try {
            makeStore({ bytes: names('a|') })
            h.plugins = [v3('a|')]
            const prompts = answerSelects('1')

            await askAboutPluginsFromLastStart()
            prompts.stop()

            const parts = prompts.shown[0].msg.substring('__DISPLAY__'.length).split('||')
            expect(parts).toHaveLength(3)
            expect(parts.slice(1)).toEqual(['Turn off', 'Keep on'])
        } finally {
            language.pluginsPage.bootLoadAskOne = original
        }
    })
})

describe('the record key', () => {
    test('the ask reads the key the guard writes', async () => {
        const reads: string[] = []
        h.store = {
            capabilities: { conditionalWrites: false },
            async read(key: string) {
                reads.push(key)
                return { bytes: null, version: null }
            },
            async write() { return { version: null } },
        } as unknown as ByteStore

        await askAboutPluginsFromLastStart()

        expect(reads).toEqual([PLUGIN_BOOT_RECORD_KEY])
    })
})
