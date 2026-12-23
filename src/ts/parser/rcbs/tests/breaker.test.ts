// The breaker: three engine errors within ten minutes trip the engine path, and a re-toggle resets the count.
// REAL: breaker.ts, engine.ts, loader.ts, the dispatcher and the host. MOCKED: the SDK, the database and the stores. Only
// `Date` is faked, so the loader's own timers still run.
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { noteEngineError, resetBreaker } from '../breaker'

const h = vi.hoisted(() => {
    const chat = { id: 'chat1', fmIndex: -1, note: '', message: [], scriptstate: {} }
    const char = { type: 'character', chaId: 'c1', name: 'Chara', chatPage: 0, chats: [chat], defaultVariables: '' }
    const db = {
        username: 'Alice',
        useExperimental: true,
        rapidCbsEngine: true,
        characters: [char],
        globalChatVariables: {},
        templateDefaultVariables: '',
    }
    return {
        db,
        chat,
        char,
        host: undefined as unknown,
        parse: vi.fn((_text: string, _args?: object): string => 'OUT'),
        drop: vi.fn(() => true),
    }
})

vi.mock('@panpka/rapidcbs', () => ({
    initPanpkaRcbs: (_source: unknown, host: unknown) => {
        h.host = host
        return Promise.resolve()
    },
    dropPanpkaRcbs: h.drop,
    rcbsChatParser: h.parse,
}))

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

const ON = { useExperimental: true, rapidCbsEngine: true }
const OFF = { useExperimental: true, rapidCbsEngine: false }
const T0 = new Date('2026-04-10T12:00:00Z').getTime()
const WINDOW = 600_000

const display = (extra: Record<string, unknown> = {}) => ({ chara: 'Chara', chatID: -1, rmVar: true, visualize: true, engineGroup: 'display' as const, cbsConditions: {}, ...extra })

async function flush(): Promise<void> {
    await vi.dynamicImportSettled()
    for (let turn = 0; turn < 3; turn++) {
        await new Promise<void>((done) => setTimeout(done, 0))
    }
}

async function ready() {
    vi.resetModules()
    const parser = await import('../../parser.svelte')
    const loader = await import('../loader')
    loader.sync(ON)
    await flush()
    expect(loader.rcbsLoaderState()).toBe('ready')
    return { parser, loader }
}

const failing = () => h.parse.mockImplementation(() => {
    throw new Error('engine')
})

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(T0)
    h.parse.mockReset()
    h.parse.mockImplementation(() => 'OUT')
    h.drop.mockClear()
    h.drop.mockImplementation(() => true)
    h.db.useExperimental = true
    h.db.rapidCbsEngine = true
    resetBreaker()
})

afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
})

describe('T16 the breaker unit', () => {
    test('the third error inside the window trips; the window edge is inclusive', () => {
        expect(noteEngineError(T0)).toBe(false)
        expect(noteEngineError(T0 + 1)).toBe(false)
        expect(noteEngineError(T0 + WINDOW)).toBe(true)
    })

    test('an error older than the window no longer counts', () => {
        expect(noteEngineError(T0)).toBe(false)
        expect(noteEngineError(T0 + 1)).toBe(false)
        expect(noteEngineError(T0 + WINDOW + 2)).toBe(false)
        expect(noteEngineError(T0 + WINDOW + 3)).toBe(false)
        expect(noteEngineError(T0 + WINDOW + 4)).toBe(true)
    })

    test('resetBreaker forgets the count', () => {
        noteEngineError(T0)
        noteEngineError(T0 + 1)
        resetBreaker()
        expect(noteEngineError(T0 + 2)).toBe(false)
    })
})

describe('T16 the breaker through the engine', () => {
    // Regression reproducer: without a trip the fourth dispatch would still reach the engine.
    test('three errors in ten minutes trip it, one of them from the host; the fourth dispatch takes the fork with no hook', async () => {
        const { parser, loader } = await ready()
        let reads = 0
        const subject = {
            resolve: () => {
                if (++reads > 1) throw new TypeError('store gone')
                return { owner: h.char, chat: h.chat }
            },
            mark: () => undefined,
        }

        failing()
        expect(parser.risuChatParser('{{user}}1', display())).toBe('Alice1')
        h.parse.mockImplementation((_text, args) => {
            (h.host as { getText(key: string, args: object): unknown }).getText('mainPrompt', args as object)
            return 'OUT'
        })
        expect(parser.risuChatParser('{{user}}2', display({ subject }))).toBeDefined()
        expect(loader.rcbsLoaderState()).toBe('ready')
        failing()
        expect(parser.risuChatParser('{{user}}3', display())).toBe('Alice3')

        expect(loader.rcbsLoaderState()).toBe('tripped')
        expect(parser.hasParseEngineHook()).toBe(false)
        h.parse.mockClear()
        expect(parser.risuChatParser('{{user}}4', display())).toBe('Alice4')
        expect(h.parse).not.toHaveBeenCalled()
    })

    test('two errors, then more than ten minutes, then one error: no trip', async () => {
        const { parser, loader } = await ready()
        failing()
        parser.risuChatParser('{{user}}1', display())
        parser.risuChatParser('{{user}}2', display())

        vi.setSystemTime(T0 + WINDOW + 1)
        parser.risuChatParser('{{user}}3', display())

        expect(loader.rcbsLoaderState()).toBe('ready')
        expect(parser.hasParseEngineHook()).toBe(true)
    })

    // Regression reproducer: a count that survives a toggle trips on the first error after the user turns the engine
    // off and on again.
    test('a re-toggle resets the count, and a trip clears with it', async () => {
        const { parser, loader } = await ready()
        failing()
        parser.risuChatParser('{{user}}1', display())
        parser.risuChatParser('{{user}}2', display())

        loader.sync(OFF)
        loader.sync(ON)
        await flush()
        expect(loader.rcbsLoaderState()).toBe('ready')
        parser.risuChatParser('{{user}}3', display())
        expect(loader.rcbsLoaderState()).toBe('ready')

        parser.risuChatParser('{{user}}4', display())
        parser.risuChatParser('{{user}}5', display())
        expect(loader.rcbsLoaderState()).toBe('tripped')

        loader.sync(OFF)
        loader.sync(ON)
        await flush()
        expect(loader.rcbsLoaderState()).toBe('ready')
        expect(parser.hasParseEngineHook()).toBe(true)
    })
})
