// The negative cache: which refusal kinds are remembered, how a key is formed, the LRU bound, the reset, and silence.
// REAL: engine.ts (attempt, cache, host), loader.ts and the dispatcher. MOCKED: the SDK, which calls the real host
// captured at init, the database and the stores.
import type { RCBSHost } from '@panpka/rapidcbs'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { HostArgs } from '../host'
import { CACHEABLE_KINDS, type RefusalKind } from '../refusal'
import { cacheKey, cacheSize, clearCache, fnv1a53, isCached, remember } from '../negativeCache'

type Host = RCBSHost<HostArgs>

const h = vi.hoisted(() => {
    const chat = { id: 'chat1', fmIndex: -1, note: '', message: [{ role: 'user', data: 'hi' }], scriptstate: {} }
    const char = {
        type: 'character',
        chaId: 'c1',
        name: 'Chara',
        firstMessage: 'Hello',
        alternateGreetings: [] as string[],
        chatPage: 0,
        chats: [chat],
        defaultVariables: '',
    }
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

const display = (extra: Record<string, unknown> = {}) => ({ chara: 'Chara', chatID: -1, rmVar: true, visualize: true, engineGroup: 'display' as const, cbsConditions: {}, ...extra })
const displayScript = () => ({ chara: 'Chara', chatID: -1, visualize: undefined, engineGroup: 'display' as const, cbsConditions: {} })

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
    const engine = await import('../engine')
    const cache = await import('../negativeCache')
    expect(loader.rcbsLoaderState()).toBe('ready')
    return { parser, loader, engine, cache }
}

const host = () => h.host as Host

// Makes the next engine attempt call into the real host the way the engine would.
function viaHost(run: (host: Host, args: HostArgs) => void): void {
    h.parse.mockImplementation((_text, args) => {
        run(host(), args as HostArgs)
        return 'OUT'
    })
}

beforeEach(() => {
    h.parse.mockReset()
    h.parse.mockImplementation(() => 'OUT')
    h.drop.mockClear()
    h.drop.mockImplementation(() => true)
    h.db.useExperimental = true
    h.db.rapidCbsEngine = true
})

afterEach(() => {
    vi.restoreAllMocks()
    clearCache()
})

describe('T15 the cache unit', () => {
    // Regression reproducer: storing a kind outside the list (M14, M16) would keep a template on the fork for a reason
    // that can change between two parses.
    test.each([
        ['engine', true], ['unsupported', true], ['write-not-allowed', true], ['kept-tag', true],
        ['host-text', false], ['date-family', false], ['re-entry', false], ['no-chat', false],
    ] as [RefusalKind, boolean][])('remember(%s) is stored: %s', (kind, stored) => {
        clearCache()
        remember('k', kind)
        expect(isCached('k')).toBe(stored)
        expect(cacheSize()).toBe(stored ? 1 : 0)
        expect(CACHEABLE_KINDS.has(kind)).toBe(stored)
    })

    test('the key separates group, flags, text, length and owner', () => {
        const base = cacheKey('display', '10', 'abc', 'c1')
        expect(cacheKey('prompt', '10', 'abc', 'c1')).not.toBe(base)
        expect(cacheKey('display', '01', 'abc', 'c1')).not.toBe(base)
        expect(cacheKey('display', '10', 'abd', 'c1')).not.toBe(base)
        expect(cacheKey('display', '10', 'abc', 'c2')).not.toBe(base)
        expect(cacheKey('display', '10', 'abc', 'c1')).toBe(base)
        expect(fnv1a53('abc')).not.toBe(fnv1a53('abd'))
        expect(Number.isSafeInteger(fnv1a53('x'.repeat(5000)))).toBe(true)
    })

    test('the 257th entry evicts the least recently used one', () => {
        clearCache()
        for (let i = 0; i < 256; i++) remember(`k${i}`, 'kept-tag')
        expect(cacheSize()).toBe(256)
        expect(isCached('k0')).toBe(true)
        remember('k256', 'kept-tag')
        expect(cacheSize()).toBe(256)
        expect(isCached('k1')).toBe(false)
        expect(isCached('k0')).toBe(true)
        expect(isCached('k256')).toBe(true)
    })
})

describe('T15 cached and uncached refusals through the engine', () => {
    test.each([
        ['an engine error', () => viaHost(() => { throw new Error('engine') })],
        ['an unsupported key', () => viaHost((hostApi, args) => { hostApi.getText('triggerId', args) })],
        ['a write', () => viaHost((hostApi, args) => { hostApi.setChatVar('k', 'v', args) })],
        ['a kept tag in the output', () => h.parse.mockImplementation(() => 'x {{getvar::k}} y')],
    ])('%s is remembered: the second parse of the text makes no attempt', async (_name, arrange) => {
        const { parser, engine, cache } = await ready()
        arrange()

        parser.risuChatParser('{{user}}', display())
        expect(h.parse).toHaveBeenCalledTimes(1)
        expect(cache.cacheSize()).toBe(1)
        expect(engine.lastAttempt()?.ok).toBe(false)

        parser.risuChatParser('{{user}}', display())
        expect(h.parse).toHaveBeenCalledTimes(1)
        expect(engine.lastAttempt()).toBeUndefined()
    })

    test.each([
        ['a literal date in the template', '{{date::YYYY}}', () => undefined, 'host-text'],
        ['a date-family evaluation', '{{user}}', () => viaHost((hostApi, args) => { hostApi.utcOffset!(0, args) }), 'date-family'],
        ['host text holding a comment', '{{user}}', () => viaHost((hostApi, args) => {
            h.chat.scriptstate = { $k: '{{// c}}' }
            hostApi.getChatVar('k', args)
        }), 'host-text'],
    ])('%s is not remembered: the text is evaluated again', async (_name, text, arrange, kind) => {
        const { parser, engine, cache } = await ready()
        arrange()

        parser.risuChatParser(text, display())
        expect(engine.lastAttempt()).toMatchObject({ ok: false, kind })
        expect(cache.cacheSize()).toBe(0)

        parser.risuChatParser(text, display())
        expect(engine.lastAttempt()).toMatchObject({ ok: false, kind })
        expect(cache.cacheSize()).toBe(0)
    })

    test('a re-entrant parse abandons the outer attempt, renders as the fork does, and is not remembered', async () => {
        const { parser, engine, cache } = await ready()
        h.parse.mockImplementation(() => {
            expect(parser.risuChatParser('{{user}}', display())).toBe('Alice')
            return 'OUT'
        })

        expect(parser.risuChatParser('{{char}}', display())).toBe('Chara')
        expect(engine.lastAttempt()).toMatchObject({ ok: false, kind: 're-entry', stage: 'engine' })
        expect(cache.cacheSize()).toBe(0)
    })

    // Regression reproducer for the cap: 257 distinct refusals keep 256 entries and drop the oldest.
    test('the cache holds 256 entries: the 257th refusal evicts the first, which is attempted again', async () => {
        const { parser, cache } = await ready()
        viaHost((hostApi, args) => { hostApi.getText('triggerId', args) })

        for (let i = 0; i <= 256; i++) parser.risuChatParser(`{{user}}${i}`, display())
        expect(h.parse).toHaveBeenCalledTimes(257)
        expect(cache.cacheSize()).toBe(256)

        parser.risuChatParser('{{user}}256', display())
        expect(h.parse).toHaveBeenCalledTimes(257)
        parser.risuChatParser('{{user}}0', display())
        expect(h.parse).toHaveBeenCalledTimes(258)
    })

    test('a toggle clears the cache', async () => {
        const { parser, loader, cache } = await ready()
        h.parse.mockImplementation(() => '{{getvar::k}}')
        parser.risuChatParser('{{user}}', display())
        expect(cache.cacheSize()).toBe(1)

        loader.sync(OFF)
        expect(cache.cacheSize()).toBe(0)
    })

    test('refusals and errors make no console call', async () => {
        const { parser } = await ready()
        const spies = (['log', 'warn', 'error', 'info', 'debug'] as const).map((name) => vi.spyOn(console, name).mockImplementation(() => undefined))
        h.parse.mockImplementation(() => { throw new Error('engine') })
        parser.risuChatParser('{{user}}', display())
        h.parse.mockImplementation(() => '{{getvar::k}}')
        parser.risuChatParser('{{user}}2', display())
        parser.risuChatParser('{{date::YYYY}}', display())
        for (const spy of spies) expect(spy).not.toHaveBeenCalled()
    })
})

describe('T15-nc a no-chat refusal is never remembered', () => {
    // Regression reproducer: typing the refusal `unsupported` would cache it, and the second parse, which has a chat,
    // would then be answered from the cache and never reach the engine.
    test('refused with no chat, cacheSize unchanged; the same text with a chat attempts the engine', async () => {
        const { parser, engine, cache } = await ready()
        const text = '{{lastmessageid}}'
        viaHost((hostApi, args) => { hostApi.getListLen('messages', args) })
        const subject = (chat: object | undefined) => ({ resolve: () => ({ owner: h.char, chat }), mark: () => undefined })

        parser.risuChatParser(text, display({ subject: subject(undefined) }))
        expect(engine.lastAttempt()).toMatchObject({ ok: false, kind: 'no-chat', stage: 'evaluation' })
        expect(cache.cacheSize()).toBe(0)
        expect(h.parse).toHaveBeenCalledTimes(1)

        parser.risuChatParser(text, display({ subject: subject(h.chat) }))
        expect(h.parse).toHaveBeenCalledTimes(2)
        expect(engine.lastAttempt()).toMatchObject({ ok: true })
    })

    test('the fork output of the refused parse is the fork`s own (empty for a missing chat)', async () => {
        const { parser } = await ready()
        viaHost((hostApi, args) => { hostApi.getListLen('messages', args) })
        const subject = { resolve: () => ({ owner: h.char, chat: undefined }), mark: () => undefined }
        expect(parser.risuChatParser('{{lastmessageid}}', display({ subject }))).toBe('')
    })
})

describe('T15-flags the key carries the rmVar and runVar bits', () => {
    // Regression reproducer: a key without the bits lets a display-script refusal answer the display parse.
    test('kept-tag under display-script options does not answer the same text under display options', async () => {
        const { parser, engine } = await ready()
        h.parse.mockImplementation(() => '{{getvar::k}}')

        parser.risuChatParser('{{user}}', displayScript())
        expect(h.parse).toHaveBeenCalledTimes(1)
        parser.risuChatParser('{{user}}', displayScript())
        expect(h.parse).toHaveBeenCalledTimes(1)

        parser.risuChatParser('{{user}}', display())
        expect(h.parse).toHaveBeenCalledTimes(2)
        expect(engine.lastAttempt()).toMatchObject({ ok: false, kind: 'kept-tag', stage: 'backstop' })
    })
})

describe('T15-host a host-origin error is an engine error and is remembered', () => {
    test('a TypeError from a store read inside the attempt is kind engine and cached', async () => {
        const { parser, engine, cache } = await ready()
        let reads = 0
        const subject = {
            resolve: () => {
                if (++reads > 1) throw new TypeError('store gone')
                return { owner: h.char, chat: h.chat }
            },
            mark: () => undefined,
        }
        viaHost((hostApi, args) => { hostApi.getText('mainPrompt', args) })

        parser.risuChatParser('{{blank}}', display({ subject }))
        expect(engine.lastAttempt()).toMatchObject({ ok: false, kind: 'engine', stage: 'engine' })
        expect(cache.cacheSize()).toBe(1)
        const calls = h.parse.mock.calls.length
        parser.risuChatParser('{{blank}}', display({ subject }))
        expect(h.parse.mock.calls.length).toBe(calls)
    })
})
