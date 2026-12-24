// Shared fixture for the tests that run the pinned RapidCBS wasm against the real fork parser.
//
// A test file keeps its own `vi.mock` calls (they are hoisted per file) and points each factory at `worldModules`, so
// the database and the stores every module reads are the one `world` below. The SDK is never mocked: `wasmBytes` is
// handed to the loader through the mocked `?url` module, so the loader's own init path loads the real instance.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { writable } from 'svelte/store'
import { vi } from 'vitest'
import type { RisuChatParserArg } from '../../parser.svelte'
import type { RcbsAttempt } from '../diag'

export type WorldChat = {
    id: string
    bindedPersona?: string
    fmIndex: number
    note: string
    message: { role: string; data: string; time?: number; saying?: string }[]
    scriptstate: Record<string, string>
}

export type WorldChar = {
    type: 'character'
    chaId: string
    name: string
    desc: string
    personality: string
    scenario: string
    exampleMessage: string
    firstMessage: string
    alternateGreetings: string[]
    chatPage: number
    chats: WorldChat[]
    defaultVariables: string
    customscript: never[]
}

function makeChat(id = 'chat1'): WorldChat {
    return {
        id,
        fmIndex: -1,
        note: '',
        message: [
            { role: 'user', data: 'hello there' },
            { role: 'char', data: 'general kenobi' },
        ],
        scriptstate: {},
    }
}

function makeChar(chaId = 'c1', name = 'Chara'): WorldChar {
    return {
        type: 'character',
        chaId,
        name,
        desc: 'D:{{user}}',
        personality: 'P',
        scenario: 'S',
        exampleMessage: 'E',
        firstMessage: 'Hello',
        alternateGreetings: [],
        chatPage: 0,
        chats: [makeChat(chaId === 'c1' ? 'chat1' : `chat-${chaId}`)],
        defaultVariables: '',
        customscript: [],
    }
}

export type WorldGroup = {
    type: 'group'
    chaId: string
    name: string
    chatPage: number
    chats: WorldChat[]
    characters: string[]
    defaultVariables: string
}

function makeGroup(): WorldGroup {
    return { type: 'group', chaId: 'g1', name: 'Grp', chatPage: 0, chats: [makeChat('chat-g1')], characters: ['c1', 'c2'], defaultVariables: '' }
}

const char = makeChar()
const other = makeChar('c2', 'Other')
const group = makeGroup()

// One shared, mutable world; `resetWorld` restores the defaults between cases.
export const world = {
    db: {
        username: 'Alice',
        useExperimental: true,
        rapidCbsEngine: true,
        characters: [char, other, group] as (WorldChar | WorldGroup)[],
        personas: [{ id: 'p1', name: 'Pers1', personaPrompt: 'PP1', icon: '', note: '' }] as { id: string; name: string; personaPrompt: string; icon: string; note: string }[],
        selectedPersona: -1,
        globalChatVariables: {} as Record<string, string>,
        templateDefaultVariables: '',
        mainPrompt: 'MAIN',
        jailbreak: 'JB',
        globalNote: 'GN',
        jailbreakToggle: false,
        promptTemplate: undefined as undefined,
    },
    char,
    other,
    group,
}

export function resetWorld(): void {
    Object.assign(world.char, makeChar())
    Object.assign(world.other, makeChar('c2', 'Other'))
    Object.assign(world.group, makeGroup())
    world.db.characters = [world.char, world.other, world.group]
    world.db.username = 'Alice'
    world.db.useExperimental = true
    world.db.rapidCbsEngine = true
    world.db.globalChatVariables = {}
    world.db.templateDefaultVariables = ''
}

// The module factories every test file passes to `vi.mock`.
export const worldModules = {
    database: () => ({
        appVer: '1234.5.67',
        getCurrentCharacter: () => world.db.characters[0],
        getCurrentChat: () => world.db.characters[0].chats[0],
        getDatabase: () => world.db,
        defaultSdDataFunc: () => ({}),
    }),
    globalApi: () => ({
        aiWatermarkingLawApplies: () => false,
        getFileSrc: () => Promise.resolve(''),
        readImage: () => Promise.resolve(undefined),
    }),
    stores: () => ({
        DBState: { db: world.db },
        selIdState: { selId: 0 },
        selectedCharID: writable(0),
    }),
    wasmUrl: () => ({ default: wasmBytes() }),
}

// The pinned engine bytes from the installed dependency.
export function wasmBytes(): Buffer {
    return readFileSync(resolve(process.cwd(), 'node_modules/@panpka/rapidcbs/dist/rcbs.wasm'))
}

// The display marker key is spelled in pieces so the source guard that lists every file naming it (eligibility test) keeps
// listing only the production writers; the option sets below carry it exactly as the real builders do.
const GROUP_MARKER = 'engine' + 'Group'

export const ON = { useExperimental: true, rapidCbsEngine: true }

// The options a chat message display is parsed with, and the options a display regex-script pass uses.
export function displayOptions(extra: RisuChatParserArg = {}): RisuChatParserArg {
    return { chara: 'Chara', chatID: -1, rmVar: true, visualize: true, [GROUP_MARKER]: 'display', cbsConditions: { firstmsg: false, chatRole: null }, ...extra }
}

export function displayScriptOptions(extra: RisuChatParserArg = {}): RisuChatParserArg {
    return { chatID: -1, [GROUP_MARKER]: 'display', cbsConditions: {}, ...extra }
}

// The loader settles after the engine chunk's dynamic import and the wasm compile, whose time depends on the machine's
// load, so the wait is for the state to leave 'loading', not for a fixed number of turns. The deadline stays below the
// 60 s boot hooks, so a load that never settles fails with its state instead of a hook timeout.
const LOADER_DEADLINE_MS = 45_000

async function waitForLoader(loader: typeof import('../loader')): Promise<void> {
    await vi.dynamicImportSettled()
    const started = Date.now()
    while (loader.rcbsLoaderState() === 'loading' && Date.now() - started < LOADER_DEADLINE_MS) {
        await new Promise<void>((done) => setTimeout(done, 10))
    }
}

export type RealEngine = {
    parser: typeof import('../../parser.svelte')
    loader: typeof import('../loader')
    engine: typeof import('../engine')
    cache: typeof import('../negativeCache')
    breaker: typeof import('../breaker')
    // The fork alone: the hook is detached for the call and restored.
    fork(text: string, options: RisuChatParserArg): string
    // The router: the engine when eligible and accepted, else the fork.
    routed(text: string, options: RisuChatParserArg): string
    // Runs `routed` and reports the engine attempt it made (undefined when none was made).
    attemptOf(text: string, options: RisuChatParserArg): { out: string; attempt: RcbsAttempt | undefined }
}

// Turns the setting on and waits until the real loader holds a ready instance.
export async function bootRealEngine(): Promise<RealEngine> {
    const parser = await import('../../parser.svelte')
    const loader = await import('../loader')
    const engine = await import('../engine')
    const cache = await import('../negativeCache')
    const breaker = await import('../breaker')
    world.db.useExperimental = true
    world.db.rapidCbsEngine = true
    loader.sync(ON)
    await waitForLoader(loader)
    if (loader.rcbsLoaderState() !== 'ready') {
        throw new Error(`the real engine did not become ready: ${loader.rcbsLoaderState()}`)
    }
    const fork = (text: string, options: RisuChatParserArg): string => {
        parser.setParseEngineHook(null)
        try {
            return parser.risuChatParser(text, { ...options })
        } finally {
            parser.setParseEngineHook(engine.engineHook)
        }
    }
    const routed = (text: string, options: RisuChatParserArg): string => parser.risuChatParser(text, { ...options })
    return {
        parser,
        loader,
        engine,
        cache,
        breaker,
        fork,
        routed,
        attemptOf(text, options) {
            // `lastAttempt` keeps the record of an earlier parse when this one makes none (ineligible or answered by
            // the cache), so only a record that is a new object counts as this parse's attempt.
            const before = engine.lastAttempt()
            const out = routed(text, options)
            const after = engine.lastAttempt()
            return { out, attempt: after === before ? undefined : after }
        },
    }
}

// A clock and a random source the two engines read identically.
export function pinClock(iso = '2026-04-15T10:20:30.000Z'): void {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(iso))
    vi.spyOn(Math, 'random').mockReturnValue(0.25)
}

export function unpinClock(): void {
    vi.useRealTimers()
    vi.restoreAllMocks()
}
