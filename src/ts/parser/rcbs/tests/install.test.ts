// The engine hook's lifecycle: the hook exists only while the loader is `ready`, every hooked dispatch re-reads the
// setting first, and leaving `ready` (off or a breaker trip) removes it.
// REAL: loader.ts, engine.ts, the dispatcher and the fork. MOCKED: the SDK (no wasm), the database and the stores.
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

type Deferred = { promise: Promise<void>, resolve: () => void }

function deferred(): Deferred {
    let resolve!: () => void
    const promise = new Promise<void>((res) => {
        resolve = res
    })
    return { promise, resolve }
}

const h = vi.hoisted(() => {
    const db = {
        username: 'Alice',
        useExperimental: true,
        rapidCbsEngine: true,
        characters: [
            { name: 'Chara', chaId: 'c1', chatPage: 0, desc: 'D', chats: [{ message: [], scriptstate: {} }], defaultVariables: '' },
        ],
        globalChatVariables: {},
        templateDefaultVariables: '',
    }
    return {
        db,
        sdkImported: 0,
        init: undefined as Deferred | undefined,
        initCalls: 0,
        drop: vi.fn(() => true),
        parse: vi.fn((_text: string, _args?: object): string => 'ENGINE'),
    }
})

vi.mock('@panpka/rapidcbs', () => {
    h.sdkImported++
    return {
        initPanpkaRcbs: () => {
            h.initCalls++
            return h.init!.promise
        },
        dropPanpkaRcbs: h.drop,
        rcbsChatParser: h.parse,
    }
})

vi.mock(import('../../../storage/database.svelte'), () => ({
    appVer: '1234.5.67',
    getCurrentCharacter: () => h.db.characters[0],
    getCurrentChat: () => h.db.characters[0].chats[0],
    getDatabase: () => h.db,
}) as unknown as typeof import('../../../storage/database.svelte'))

vi.mock(import('../../../globalApi.svelte'), () => ({
    aiWatermarkingLawApplies: () => false,
    getFileSrc: () => Promise.resolve(''),
    readImage: () => Promise.resolve(undefined),
}))

vi.mock(import('../../../stores.svelte'), () => ({
    DBState: { db: h.db },
    selIdState: { selId: 0 },
    selectedCharID: writable(0),
}) as unknown as typeof import('../../../stores.svelte'))

const display = () => ({ chara: 'Chara', chatID: -1, rmVar: true, visualize: true, engineGroup: 'display' as const, cbsConditions: {} })

async function flush(): Promise<void> {
    await vi.dynamicImportSettled()
    for (let turn = 0; turn < 3; turn++) {
        await new Promise<void>((done) => setTimeout(done, 0))
    }
}

async function boot() {
    vi.resetModules()
    const parser = await import('../../parser.svelte')
    const loader = await import('../loader')
    return { parser, loader }
}

beforeEach(() => {
    h.db.useExperimental = true
    h.db.rapidCbsEngine = true
    h.sdkImported = 0
    h.initCalls = 0
    h.init = deferred()
    h.drop.mockClear()
    h.drop.mockImplementation(() => true)
    h.parse.mockReset()
    h.parse.mockImplementation(() => 'ENGINE')
})

afterEach(() => {
    vi.restoreAllMocks()
})

describe('engine hook install', () => {
    // Regression reproducer: the stub engine never installs a hook, so "installed after ready" fails on it, and a hook
    // installed at import time fails the "before ready" half.
    test('T9b not effective: no init call and no hook; the hook appears only after the init resolves', async () => {
        const { parser, loader } = await boot()
        for (const view of [undefined, null, {}, { useExperimental: true }, { useExperimental: true, rapidCbsEngine: false }]) {
            loader.sync(view)
        }
        await flush()
        // The SDK module is in the main graph; init is what the loader controls.
        expect(h.initCalls).toBe(0)
        expect(parser.hasParseEngineHook()).toBe(false)

        expect(loader.sync({ useExperimental: true, rapidCbsEngine: true })).toBe('loading')
        await flush()
        expect(h.initCalls).toBe(1)
        expect(parser.hasParseEngineHook()).toBe(false)

        h.init!.resolve()
        await flush()
        expect(loader.rcbsLoaderState()).toBe('ready')
        expect(parser.hasParseEngineHook()).toBe(true)
    })

    test('a ready engine serves a display parse and hands the SDK the fixed budget and compat mode', async () => {
        const { parser, loader } = await boot()
        loader.sync({ useExperimental: true, rapidCbsEngine: true })
        h.init!.resolve()
        await flush()

        expect(parser.risuChatParser('{{user}}', display())).toBe('ENGINE')
        expect(h.parse).toHaveBeenCalledTimes(1)
        const args = h.parse.mock.calls[0][1] as { compat: string, budget: { alloc: number } }
        expect(args.compat).toBe('compat')
        expect(args.budget).toEqual({ alloc: 67108864 })
    })

    // Regression reproducer: a hook that does not sync first keeps serving after the setting went off.
    test('turned off, the next display dispatch removes the hook, drops the engine and renders as the fork does', async () => {
        const { parser, loader } = await boot()
        loader.sync({ useExperimental: true, rapidCbsEngine: true })
        h.init!.resolve()
        await flush()
        expect(parser.hasParseEngineHook()).toBe(true)

        h.db.useExperimental = false
        expect(parser.risuChatParser('{{user}}', display())).toBe('Alice')
        expect(parser.hasParseEngineHook()).toBe(false)
        expect(h.drop).toHaveBeenCalled()
        expect(h.parse).not.toHaveBeenCalled()
        expect(loader.rcbsLoaderState()).toBe('off')
    })

    test('three engine errors trip the breaker, remove the hook, and every render equals the fork', async () => {
        const { parser, loader } = await boot()
        loader.sync({ useExperimental: true, rapidCbsEngine: true })
        h.init!.resolve()
        await flush()
        h.parse.mockImplementation(() => {
            throw new Error('engine')
        })

        expect(parser.risuChatParser('{{user}}1', display())).toBe('Alice1')
        expect(parser.risuChatParser('{{user}}2', display())).toBe('Alice2')
        expect(parser.hasParseEngineHook()).toBe(true)
        expect(parser.risuChatParser('{{user}}3', display())).toBe('Alice3')
        expect(loader.rcbsLoaderState()).toBe('tripped')
        expect(parser.hasParseEngineHook()).toBe(false)
        expect(h.drop).toHaveBeenCalled()
        h.parse.mockClear()
        expect(parser.risuChatParser('{{user}}4', display())).toBe('Alice4')
        expect(h.parse).not.toHaveBeenCalled()
    })

    test('a parse without the display marker never reaches the engine, even when ready', async () => {
        const { parser, loader } = await boot()
        loader.sync({ useExperimental: true, rapidCbsEngine: true })
        h.init!.resolve()
        await flush()

        expect(parser.risuChatParser('{{user}}', { chara: 'Chara' })).toBe('Alice')
        expect(h.parse).not.toHaveBeenCalled()
    })

    test('a non-string input with the engine ready throws as the fork does and never reaches the SDK', async () => {
        const { parser, loader } = await boot()
        loader.sync({ useExperimental: true, rapidCbsEngine: true })
        h.init!.resolve()
        await flush()

        expect(() => parser.risuChatParser(undefined as unknown as string, display())).toThrow()
        expect(h.parse).not.toHaveBeenCalled()
    })
})
