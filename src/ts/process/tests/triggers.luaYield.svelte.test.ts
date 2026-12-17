// @vitest-environment node

/**
 * The REAL `runTrigger` between the `triggerlua` runs of one pass: once the budget has elapsed the pass gives the
 * event loop a turn before the next run, never before the first, never in display or request, never on a hidden page.
 * `runScripted` is a recording stand-in (T7 calls through to real Lua); `yieldToEventLoop` is a recording stand-in
 * whose body a test can fill; time is the `performance.now` spy.
 */
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { writable, get } from 'svelte/store'
import type { character, Chat } from '../../storage/database.svelte'
import type { triggerscript } from '../triggers'

type RunScriptedFn = typeof import('../scriptings').runScripted
type RunArg = Parameters<RunScriptedFn>[1]
type RunResult = Awaited<ReturnType<RunScriptedFn>>

const hooks = vi.hoisted(() => ({
    clock: { now: 0 },
    // One entry per run (its code) and one `Y` per yield, in the order they happened.
    log: [] as string[],
    runMs: 0,
    runBody: null as null | ((code: string, arg: RunArg) => Promise<void> | void),
    yieldBody: null as null | (() => Promise<void> | void),
    realRun: false,
    realYield: false,
    onParse: null as null | (() => void),
    runCalls: [] as { code: string, arg: RunArg }[],
}))

vi.mock(import('../../parser/parser.svelte'), () => ({
    hasher: vi.fn((s: string) => s),
    risuChatParser: vi.fn((text: string) => {
        hooks.onParse?.()
        return text ?? ''
    }),
}) as unknown as typeof import('../../parser/parser.svelte'))

vi.mock(import('../../stores.svelte'), () => {
    const state = $state({ db: {} as Record<string, unknown> })
    return {
        DBState: state,
        selectedCharID: writable(-1),
        ReloadChatPointer: writable({} as Record<number, number>),
        ReloadGUIPointer: writable(0),
        CurrentTriggerIdStore: writable(null),
        HideIconStore: writable(false),
        moduleBackgroundEmbedding: writable(''),
    } as unknown as typeof import('../../stores.svelte')
})

vi.mock(import('../../alert'), () => ({
    alertError: vi.fn(),
    alertInput: vi.fn(async () => ''),
    alertNormal: vi.fn(),
    alertSelect: vi.fn(async () => ''),
    alertConfirm: vi.fn(async () => true),
}) as unknown as typeof import('../../alert'))

vi.mock(import('../../globalApi.svelte'), () => ({
    fetchNative: vi.fn(),
    readImage: vi.fn(),
    forageStorage: {
        keys: vi.fn(async () => []),
        getItem: vi.fn(async () => null),
        setItem: vi.fn(async () => {}),
    },
}) as unknown as typeof import('../../globalApi.svelte'))

vi.mock(import('../../tokenizer'), () => ({
    tokenize: vi.fn(async () => 1),
}) as unknown as typeof import('../../tokenizer'))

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

vi.mock(import('../../util'), () => ({
    asBuffer: vi.fn(),
    getPersonaPrompt: vi.fn(() => ''),
    getUserIcon: vi.fn(() => ''),
    getUserName: vi.fn(() => 'User'),
    checkPersonaBinded: vi.fn(() => false),
    parseKeyValue: () => [] as [string, string][],
    sleep: (ms: number) => new Promise((res) => setTimeout(res, ms)),
}) as unknown as typeof import('../../util'))

vi.mock(import('../command'), () => ({
    processMultiCommand: vi.fn(async () => {}),
}) as unknown as typeof import('../command'))

vi.mock(import('../files/inlays'), () => ({
    getInlayAsset: vi.fn(),
    writeInlayImage: vi.fn(async () => 'inlay-id'),
}) as unknown as typeof import('../files/inlays'))

vi.mock(import('../lorebook.svelte'), () => ({
    loadLoreBookV3Prompt: vi.fn(async () => ({ actives: [] })),
}) as unknown as typeof import('../lorebook.svelte'))

vi.mock(import('../memory/hypamemory'), () => ({
    HypaProcesser: class {
        async addText() {}
        async similaritySearch() { return [] }
    },
}) as unknown as typeof import('../memory/hypamemory'))

vi.mock(import('../request/request'), () => ({
    requestChatData: vi.fn(async () => ({ type: 'fail', result: 'not used' })),
}) as unknown as typeof import('../request/request'))

vi.mock(import('../stableDiff'), () => ({
    generateAIImage: vi.fn(async () => null),
}) as unknown as typeof import('../stableDiff'))

vi.mock(import('../../storage/database.svelte'), async () => {
    const stores = await import('../../stores.svelte')
    const DBState = stores.DBState as unknown as { db: { characters?: character[] } }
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
        setDatabase: vi.fn((d: unknown) => { DBState.db = d as typeof DBState.db }),
        getCurrentCharacter: vi.fn(getCurrentCharacter),
        getCurrentChat: vi.fn(getCurrentChat),
        setCurrentCharacter: vi.fn(),
        setCurrentChat: vi.fn(),
    } as unknown as typeof import('../../storage/database.svelte')
})

vi.mock(import('../modules'), () => ({
    getModuleLorebooks: vi.fn(() => []),
    getModuleTriggers: vi.fn(() => []),
}) as unknown as typeof import('../modules'))

// Only the yield is replaced; the real budget keeps deciding when it is called.
vi.mock(import('../../storage/saveYield'), async (importOriginal) => {
    const actual = await importOriginal()
    return {
        ...actual,
        yieldToEventLoop: vi.fn(async () => {
            hooks.log.push('Y')
            await hooks.yieldBody?.()
            if (hooks.realYield) {
                await actual.yieldToEventLoop()
            }
        }),
    }
})

vi.mock(import('../scriptings'), async (importOriginal) => {
    const actual = await importOriginal()
    return {
        ...actual,
        runScripted: vi.fn(async (code: string, arg: RunArg) => {
            hooks.log.push(code)
            hooks.runCalls.push({ code, arg })
            hooks.clock.now += hooks.runMs
            if (hooks.realRun) {
                return actual.runScripted(code, arg)
            }
            await hooks.runBody?.(code, arg)
            return { stopSending: false, chat: arg.chat as Chat, res: undefined } as RunResult
        }),
    }
})

vi.setConfig({ testTimeout: 20000 })

let runTrigger: typeof import('../triggers').runTrigger
let yieldToEventLoop: typeof import('../../storage/saveYield').yieldToEventLoop
let DBState: { db: { characters?: character[] } & Record<string, unknown> }
let selectedCharID: ReturnType<typeof writable<number>>
let jsonLua = ''

beforeEach(async () => {
    if (!jsonLua) {
        jsonLua = await readFile(resolve(process.cwd(), 'public/lua/json.lua'), 'utf8')
    }
    hooks.clock.now = 0
    hooks.log.length = 0
    hooks.runCalls.length = 0
    hooks.runMs = 0
    hooks.runBody = null
    hooks.yieldBody = null
    hooks.realRun = false
    hooks.realYield = false
    hooks.onParse = null
    vi.spyOn(console, 'log').mockImplementation(() => undefined)
    vi.spyOn(performance, 'now').mockImplementation(() => hooks.clock.now)
    runTrigger = (await import('../triggers')).runTrigger
    yieldToEventLoop = (await import('../../storage/saveYield')).yieldToEventLoop
    vi.mocked(yieldToEventLoop).mockClear()
    const stores = await import('../../stores.svelte')
    DBState = stores.DBState as unknown as typeof DBState
    selectedCharID = stores.selectedCharID as never
})

afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
})

function luaTrigger(code: string, extra: Partial<triggerscript> = {}): triggerscript {
    return {
        comment: 'go',
        type: 'input',
        conditions: [],
        effect: [{ type: 'triggerlua', code }],
        ...extra,
    } as unknown as triggerscript
}

// A trigger with no `triggerlua` effect; its parser call is where a test moves the clock before the first Lua run.
function slowSystemPromptTrigger(): triggerscript {
    return {
        comment: 'slow',
        type: 'input',
        conditions: [],
        effect: [{ type: 'systemprompt', value: 'x', location: 'start' }],
    } as unknown as triggerscript
}

function fixture(triggers: triggerscript[]) {
    const chat = { id: 'chat-0', message: [], scriptstate: {}, note: '', localLore: [] } as unknown as Chat
    const char = {
        chaId: 'char-yield',
        name: 'char-yield',
        type: 'character',
        chatPage: 0,
        chats: [chat],
        triggerscript: triggers,
        globalLore: [],
        lowLevelAccess: false,
    } as unknown as character
    DBState.db = {
        characters: [char],
        modules: [],
        botPresets: [],
        templateDefaultVariables: '',
        personas: [],
        selectedPersona: 0,
    }
    selectedCharID.set(0)
    return { char, chat, origin: { chaId: 'char-yield', chatId: 'chat-0' } }
}

function live(): character {
    return DBState.db.characters![0]
}

function liveChat(): Chat {
    return live().chats[0]
}

function chainBody(code: string, arg: RunArg): void {
    const k = Number(code.slice('run'.length))
    const previous = k === 1 ? '' : arg.getVar!('v' + (k - 1))
    arg.setVar!('v' + k, previous + k)
}

function fourCopies(): triggerscript[] {
    return [1, 2, 3, 4].map((k) => luaTrigger('run' + k))
}

const RUNS_WITH_YIELDS = ['run1', 'Y', 'run2', 'Y', 'run3', 'Y', 'run4']

describe('triggerlua yield between the runs of one pass', () => {
    // Compatibility guard: passes with and without the yield.
    test.each(['input', 'start', 'output', 'manual'] as const)('T1 %s: order, arguments and results of four copies', async (mode) => {
        const { char, chat, origin } = fixture(fourCopies())
        hooks.runMs = 200
        hooks.runBody = chainBody

        await runTrigger(char, mode, { chat, origin, ...(mode === 'manual' ? { manualName: 'go' } : {}) })

        expect(hooks.runCalls.map((c) => c.code)).toEqual(['run1', 'run2', 'run3', 'run4'])
        for (const call of hooks.runCalls) {
            expect(call.arg.mode).toBe(mode === 'manual' ? 'go' : mode)
            expect(call.arg.lowLevelAccess).toBe(false)
            expect(call.arg.origin).toEqual(origin)
            expect(call.arg.liveScripts).toBe(4)
        }
        expect(liveChat().scriptstate?.$v4).toBe('1234')
    })

    // Regression reproducer: the pre-fix pass runs the four copies back to back.
    test('T2 a yield sits between two runs once the budget elapsed, none before the first or after the last', async () => {
        const { char, chat, origin } = fixture([slowSystemPromptTrigger(), ...fourCopies()])
        // The clock moves before the first Lua run, so a budget created earlier would already be due at run 1.
        hooks.onParse = () => { hooks.clock.now += 200 }
        hooks.runMs = 200
        hooks.runBody = chainBody

        await runTrigger(char, 'input', { chat, origin })

        expect(hooks.log).toEqual(RUNS_WITH_YIELDS)
        expect(vi.mocked(yieldToEventLoop)).toHaveBeenCalledTimes(3)
        expect(liveChat().scriptstate?.$v4).toBe('1234')
    })

    // The 30 ms case is a regression reproducer; the 5 ms case is a compatibility guard that passes before and after.
    test.each([
        { runMs: 30, expected: ['run1', 'run2', 'Y', 'run3', 'run4'] },
        { runMs: 5, expected: ['run1', 'run2', 'run3', 'run4'] },
    ])('T2b runs of $runMs ms yield only once 50 ms have passed', async ({ runMs, expected }) => {
        const { char, chat, origin } = fixture(fourCopies())
        hooks.runMs = runMs
        hooks.runBody = chainBody

        await runTrigger(char, 'input', { chat, origin })

        expect(hooks.log).toEqual(expected)
        expect(liveChat().scriptstate?.$v4).toBe('1234')
    })

    // Diagnostic: documents the window a same-chat writer gets while the pass yields.
    test('T3 a writer inside the yield is seen by the next run, and both writes survive', async () => {
        const { char, chat, origin } = fixture(fourCopies().slice(0, 3))
        hooks.runMs = 200
        let written = false
        hooks.yieldBody = () => {
            if (written) {
                return
            }
            written = true
            liveChat().message.push({ role: 'char', data: 'W' } as Chat['message'][number])
            liveChat().scriptstate!.$w = '1'
            hooks.log.push('writer')
        }
        const seen: { length: number, w: string }[] = []
        hooks.runBody = (code, arg) => {
            seen.push({ length: arg.chat!.message.length, w: arg.getVar!('w') })
            chainBody(code, arg)
        }

        await runTrigger(char, 'input', { chat, origin })

        expect(hooks.log.slice(0, 4)).toEqual(['run1', 'Y', 'writer', 'run2'])
        expect(seen[0]).toEqual({ length: 0, w: 'null' })
        expect(seen[1]).toEqual({ length: 1, w: '1' })
        expect(liveChat().scriptstate?.$v1).toBe('1')
        expect(liveChat().scriptstate?.$w).toBe('1')
    })

    // Regression reproducer: abort between runs.
    test('T4 an abort inside the yield ends the pass before the next run', async () => {
        const { char, chat, origin } = fixture(fourCopies())
        hooks.runMs = 200
        hooks.runBody = chainBody
        const controller = new AbortController()
        hooks.yieldBody = () => { controller.abort() }

        await runTrigger(char, 'input', { chat, origin, signal: controller.signal })

        expect(hooks.log).toEqual(['run1', 'Y'])
        expect(liveChat().scriptstate?.$v1).toBe('1')
        expect(liveChat().scriptstate?.$v2).toBeUndefined()
    })

    // Compatibility guard: display and request never run `triggerlua`, so nothing yields.
    test('T5 display and request passes run no Lua and yield nothing', async () => {
        const { char, chat, origin } = fixture(fourCopies())
        hooks.clock.now = 0
        // Every clock read advances past the budget, so a budget created in either mode would be due at once.
        vi.mocked(performance.now).mockImplementation(() => (hooks.clock.now += 200))

        await runTrigger(char, 'display', { chat, displayMode: true, displayData: 'd' })
        await runTrigger(char, 'request', { chat, origin, displayMode: true, displayData: '[]' })

        expect(hooks.runCalls).toHaveLength(0)
        expect(vi.mocked(yieldToEventLoop)).toHaveBeenCalledTimes(0)
        expect(hooks.log).toEqual([])
    })

    // The hidden case passes before the fix too; after it, it is what proves the page check.
    test('T6 a hidden page runs the whole chain without yielding, a visible page yields', async () => {
        const { char, chat, origin } = fixture(fourCopies())
        hooks.runMs = 200
        hooks.runBody = chainBody
        vi.stubGlobal('document', { visibilityState: 'hidden' })

        await runTrigger(char, 'input', { chat, origin })

        expect(hooks.log).toEqual(['run1', 'run2', 'run3', 'run4'])
        expect(vi.mocked(yieldToEventLoop)).toHaveBeenCalledTimes(0)
        expect(liveChat().scriptstate?.$v4).toBe('1234')

        vi.stubGlobal('document', { visibilityState: 'visible' })
        hooks.log.length = 0

        await runTrigger(char, 'input', { chat, origin })

        expect(hooks.log).toEqual(RUNS_WITH_YIELDS)
    })

    // Regression reproducer for the placement: conditions and the run see the state after the yield.
    test('T8 triggers gated on the chat are decided on the state after the yield', async () => {
        const gate = (extra: Partial<triggerscript>, code: string) => luaTrigger(code, extra)
        const { char, chat, origin } = fixture([
            luaTrigger('run1'),
            gate({ conditions: [{ type: 'chatindex', value: '1', operator: '=' }] as never }, 'runB'),
            gate({ conditions: [{ type: 'exists', value: 'WRITER', type2: 'loose', depth: 5 }] as never }, 'runC'),
            gate({ conditions: [{ type: 'chatindex', value: '0', operator: '=' }] as never }, 'runD'),
        ])
        hooks.runBody = (code) => {
            if (code === 'run1') {
                hooks.clock.now += 200
            }
        }
        const before = liveChat()
        hooks.yieldBody = () => {
            const owner = live()
            const previous = owner.chats[0]
            owner.chats[0] = {
                ...previous,
                message: [...previous.message, { role: 'char', data: 'WRITER' } as Chat['message'][number]],
            }
            hooks.log.push('writer')
        }

        await runTrigger(char, 'input', { chat, origin })

        expect(hooks.log).toEqual(['run1', 'Y', 'writer', 'runB', 'runC'])
        const replacement = liveChat()
        expect(replacement).not.toBe(before)
        for (const call of hooks.runCalls.slice(1)) {
            expect(call.arg.chat).toBe(replacement)
        }
    })

    // Regression reproducer for the yield count and order guard for $seq: real Lua over the real yield, four distinct appending scripts.
    test('T7 four real Lua scripts append in order with every yield taken', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => new Response(jsonLua, { status: 200 })))
        const script = (k: number) =>
            `function onInput(id) setChatVar(id, 'seq', getChatVar(id, 'seq') .. '${k}') end -- T7 ${k}`
        const { char, chat, origin } = fixture([1, 2, 3, 4].map((k) => luaTrigger(script(k))))
        hooks.realRun = true
        hooks.realYield = true
        hooks.runMs = 200

        await runTrigger(char, 'input', { chat, origin })

        expect(vi.mocked(yieldToEventLoop)).toHaveBeenCalledTimes(3)
        expect(liveChat().scriptstate?.$seq).toBe('null1234')
    })
})
