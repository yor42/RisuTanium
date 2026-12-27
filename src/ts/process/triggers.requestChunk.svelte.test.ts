// @vitest-environment node

/**
 * The trigger runner over a request chunk that cannot load: the real `runTrigger` (`./triggers.ts`) against `DBState.db`
 * with the same stand-ins as `triggerOriginWrites.svelte.test.ts`, and the request caller rebuilt over an injected loader.
 * A load failure reaches each model effect as the request's own failure shape: `runLLM` writes 'Error: ' and the message,
 * `v2RunLLM` writes 'null', and one alert goes out for the attempt.
 */
import { describe, test, expect, vi, beforeAll, beforeEach } from 'vitest'
import { createChunkLoader, type ChunkLoader } from '../chunkLoader'
import { writable, get } from 'svelte/store'
import type { character, Chat, Database } from '../storage/database.svelte'
import type { triggerscript, triggerEffect } from './triggers'

//#region module mocks

vi.mock(import('../parser/parser.svelte'), () => ({
    hasher: vi.fn((s: string) => s),
    // Identity pass-through: none of this suite's fixtures rely on CBS
    // substitution, only on the literal effect fields, so the real (heavy)
    // CBS engine is not needed to exercise the writer.
    risuChatParser: vi.fn((text: string) => text ?? ''),
}) as unknown as typeof import('../parser/parser.svelte'))

vi.mock(import('../stores.svelte'), () => {
    const state = $state({ db: {} as any })
    return {
        DBState: state,
        selectedCharID: writable(-1),
        ReloadChatPointer: writable({} as Record<number, number>),
        ReloadGUIPointer: writable(0),
        CurrentTriggerIdStore: writable(null),
        HideIconStore: writable(false),
        moduleBackgroundEmbedding: writable(''),
    } as unknown as typeof import('../stores.svelte')
})

vi.mock(import('../alert'), () => ({
    alertError: vi.fn(),
    alertInput: vi.fn(async () => ''),
    alertNormal: vi.fn(),
    alertSelect: vi.fn(async () => ''),
    alertConfirm: vi.fn(async () => true),
}) as unknown as typeof import('../alert'))

vi.mock(import('../globalApi.svelte'), () => ({
    fetchNative: vi.fn(),
    readImage: vi.fn(),
    forageStorage: {
        keys: vi.fn(async () => []),
        getItem: vi.fn(async () => null),
        setItem: vi.fn(async () => {}),
    },
}) as unknown as typeof import('../globalApi.svelte'))

vi.mock(import('../tokenizer'), () => ({
    tokenize: vi.fn(async () => 1),
}) as unknown as typeof import('../tokenizer'))

vi.mock(import('src/ts/platform'), () => ({
    isTauri: false,
    isNodeServer: false,
}) as unknown as typeof import('src/ts/platform'))

vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: vi.fn(async () => null),
            setItem: vi.fn(async () => {}),
            removeItem: vi.fn(async () => {}),
        }),
    },
}))

vi.mock('@tauri-apps/plugin-fs', () => ({
    writeFile: vi.fn(),
    exists: vi.fn(async () => false),
    mkdir: vi.fn(),
    readFile: vi.fn(),
    BaseDirectory: { AppData: 0 },
}))

const processMultiCommandMock = vi.hoisted(() => vi.fn(async () => {}))

vi.mock(import('../util'), () => ({
    asBuffer: vi.fn(),
    getPersonaPrompt: vi.fn(() => ''),
    getUserIcon: vi.fn(() => ''),
    getUserName: vi.fn(() => 'User'),
    checkPersonaBinded: vi.fn(() => false),
    // Real-shaped: mirrors util.ts's own parseKeyValue exactly (a "key=value"
    // per-line parse), needed for runTrigger's defaultVariables handling.
    parseKeyValue: (template: string) => {
        if (!template) return []
        const kv: [string, string][] = []
        for (const line of template.split('\n')) {
            const [key, value] = line.split('=')
            if (key && value) kv.push([key, value])
        }
        return kv
    },
    // Real (not faked): a genuine setTimeout-based wait. Since a caller of an
    // async function runs synchronously up to its first await regardless of
    // that await's duration, a concurrent mutation performed by test code
    // immediately after starting (not yet awaiting) `runTrigger()` always
    // lands truly "during" a `v2Wait`, even at 0ms.
    sleep: (ms: number) => new Promise((res) => setTimeout(res, ms)),
}) as unknown as typeof import('../util'))

vi.mock(import('./command'), () => ({
    processMultiCommand: processMultiCommandMock,
}) as unknown as typeof import('./command'))

vi.mock(import('./files/inlays'), () => ({
    getInlayAsset: vi.fn(),
    writeInlayImage: vi.fn(async () => 'inlay-id'),
}) as unknown as typeof import('./files/inlays'))

vi.mock(import('./lorebook.svelte'), () => ({
    loadLoreBookV3Prompt: vi.fn(async () => ({ actives: [] })),
}) as unknown as typeof import('./lorebook.svelte'))

vi.mock(import('./memory/hypamemory'), () => ({
    HypaProcesser: class {
        async addText() {}
        async similaritySearch() { return [] }
    },
}) as unknown as typeof import('./memory/hypamemory'))

vi.mock(import('./request/request'), () => ({
    requestChatData: vi.fn(async () => ({ type: 'fail', result: 'not used' })),
}) as unknown as typeof import('./request/request'))

// The real chunk module with the request caller rebuilt over an injected loader, so a load failure can be driven.
const h = vi.hoisted(() => ({
    alerts: [] as unknown[],
    loader: null as unknown as ChunkLoader<{ requestChatData: unknown }>,
}))
vi.mock('./sendChunk', async (importOriginal) => {
    const real = await importOriginal<typeof import('./sendChunk')>()
    const call = real.createRequestCaller(
        { peek: () => h.loader.peek(), load: (report) => h.loader.load(report) } as never,
        (error) => { h.alerts.push(error) },
    )
    return { ...real, requestChatDataLazy: call }
})

vi.mock(import('./stableDiff'), () => ({
    generateAIImage: vi.fn(async () => null),
}) as unknown as typeof import('./stableDiff'))

// Real-shaped re-implementations reading/writing through the SAME mocked
// `DBState`/`selectedCharID` above -- mirrors database.svelte.ts's own
// getCurrentCharacter/getCurrentChat/setCurrentCharacter/setCurrentChat
// exactly, which is what lets this suite drive the real selection-based
// accessors faithfully without loading the real (heavy) database.svelte.ts.
vi.mock(import('../storage/database.svelte'), async () => {
    const stores = await import('../stores.svelte')
    const DBState = stores.DBState as unknown as { db: any }
    const selectedCharID = stores.selectedCharID
    const getCurrentCharacter = () => {
        DBState.db.characters ??= []
        return DBState.db.characters[get(selectedCharID)]
    }
    const getCurrentChat = () => {
        const char = getCurrentCharacter()
        return char?.chats?.[char.chatPage]
    }
    return {
        presetTemplate: {},
        getDatabase: vi.fn(() => DBState.db),
        setDatabase: vi.fn((d: unknown) => { DBState.db = d }),
        getCurrentCharacter: vi.fn(getCurrentCharacter),
        getCurrentChat: vi.fn(getCurrentChat),
        setCurrentCharacter: vi.fn((char: unknown) => {
            DBState.db.characters ??= []
            DBState.db.characters[get(selectedCharID)] = char
        }),
        setCurrentChat: vi.fn((chat: unknown) => {
            const char = getCurrentCharacter()
            char.chats[char.chatPage] = chat
        }),
    } as unknown as typeof import('../storage/database.svelte')
})

// A lightweight stand-in, NOT a faithful mirror of modules.ts's own
// getModuleTriggers(): it reproduces the same stamp shape
// (`t.lowLevelAccess = module.lowLevelAccess; return t`), matching what
// `tests/modulesTriggerStamping.svelte.test.ts` checks against the REAL
// getModuleTriggers() (with its own characterCards/interchangeability/
// rpack_js/media import graph). This file has no test of its own for that
// stamping: runTrigger calls getModuleTriggers() on every run here, but none
// of this suite's fixtures ever populate a module trigger, so the stand-in
// always returns []. getModuleLorebooks is unused by this suite's fixtures
// (no module lorebook entries) and returns [] to match.
vi.mock(import('./modules'), async () => {
    const stores = await import('../stores.svelte')
    const DBState = stores.DBState as unknown as { db: any }
    return {
        getModuleLorebooks: vi.fn(() => []),
        getModuleTriggers: vi.fn(() => {
            const modules = DBState.db.modules ?? []
            let triggers: any[] = []
            for (const module of modules) {
                if (!module) continue
                if (module.trigger) {
                    triggers = triggers.concat(module.trigger.map((t: any) => {
                        t.lowLevelAccess = module.lowLevelAccess
                        return t
                    }))
                }
            }
            return triggers
        }),
    } as unknown as typeof import('./modules')
})

//#endregion

let runTrigger: typeof import('./triggers').runTrigger
let DBState: { db: any }
let selectedCharID: ReturnType<typeof writable<number>>
let beginWork: typeof import('./chatOrigin').beginWork

beforeAll(async () => {
    runTrigger = (await import('./triggers')).runTrigger
    const stores = await import('../stores.svelte')
    DBState = stores.DBState as unknown as { db: any }
    selectedCharID = stores.selectedCharID as never
    beginWork = (await import('./chatOrigin')).beginWork
})

function effect(type: string, fields: Record<string, unknown> = {}): triggerEffect {
    return { type, indent: 0, ...fields } as unknown as triggerEffect
}

function makeChat(id: string): Chat {
    return { id, message: [], scriptstate: {}, note: '', localLore: [] } as unknown as Chat
}

function makeCharacter(chaId: string, triggers: triggerscript[]): character {
    return {
        chaId, name: chaId, type: 'character', chatPage: 0, chats: [makeChat(`${chaId}-chat-0`)],
        triggerscript: triggers, globalLore: [], desc: '', replaceGlobalNote: '', firstMessage: 'hello',
        backgroundHTML: '', lowLevelAccess: true,
    } as unknown as character
}

function installDb(characters: character[]) {
    DBState.db = {
        characters, modules: [], botPresets: [], templateDefaultVariables: '', personas: [], selectedPersona: 0,
    } as unknown as Database
    selectedCharID.set(0)
}

beforeEach(() => {
    h.alerts.length = 0
})

describe('model effects over a request chunk that fails to load', () => {
    test('runLLM and v2RunLLM write their failure results with one alert per attempt, and the next run succeeds', async () => {
        let attempts = 0
        const requestChatData = vi.fn(async () => ({ type: 'success' as const, result: 'reply' }))
        h.loader = createChunkLoader(async () => {
            attempts++
            if (attempts <= 2) throw new Error('chunk failed')
            return { requestChatData }
        })
        const trigger = {
            comment: 't', type: 'manual', conditions: [], lowLevelAccess: true,
            effect: [
                { type: 'runLLM', value: 'prompt', inputVar: 'one' },
                effect('v2RunLLM', { value: 'prompt', valueType: 'value', model: 'model', outputVar: 'two' }),
            ],
        } as unknown as triggerscript
        const char = makeCharacter('char-a', [trigger])
        installDb([char])
        const run = async () => {
            const chat = DBState.db.characters[0].chats[0]
            const handle = beginWork(DBState.db.characters[0], chat)
            try {
                await runTrigger(DBState.db.characters[0], 'manual', { chat, manualName: 't', origin: handle!.origin } as never)
            } finally { handle!.end() }
            return DBState.db.characters[0].chats[0].scriptstate as Record<string, string>
        }

        const failed = await run()

        expect(failed['$one']).toBe('Error: chunk failed')
        expect(failed['$two']).toBe('null')
        expect(h.alerts).toHaveLength(2)
        expect(requestChatData).not.toHaveBeenCalled()

        const retried = await run()

        expect(retried['$one']).toBe('reply')
        expect(retried['$two']).toBe('reply')
        expect(h.alerts).toHaveLength(2)
    })

    test('runLLM, runAxLLM and v2RunLLM ask for the chat\'s tools', async () => {
        const requestChatData = vi.fn(async (_arg: { chatTools?: boolean }, _mode: string) => ({ type: 'success' as const, result: 'reply' }))
        h.loader = createChunkLoader(async () => ({ requestChatData }))
        const trigger = {
            comment: 't', type: 'manual', conditions: [], lowLevelAccess: true,
            effect: [
                { type: 'runLLM', value: 'prompt', inputVar: 'one' },
                { type: 'runAxLLM', value: 'prompt', inputVar: 'two' },
                effect('v2RunLLM', { value: 'prompt', valueType: 'value', model: 'submodel', outputVar: 'three' }),
            ],
        } as unknown as triggerscript
        installDb([makeCharacter('char-a', [trigger])])
        const chat = DBState.db.characters[0].chats[0]
        const handle = beginWork(DBState.db.characters[0], chat)
        try {
            await runTrigger(DBState.db.characters[0], 'manual', { chat, manualName: 't', origin: handle!.origin } as never)
        } finally { handle!.end() }

        expect(requestChatData.mock.calls.map(([arg, mode]) => [mode, arg.chatTools])).toEqual([
            ['model', true], ['otherAx', true], ['submodel', true],
        ])
    })
})
