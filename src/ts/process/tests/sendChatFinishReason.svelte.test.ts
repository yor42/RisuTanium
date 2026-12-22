/**
 * The finish reason of a reply reaches the stored reply (`generationInfo.stopReason` and `truncated`) and never becomes
 * a reroll candidate.
 *
 * Drives the REAL, unmocked `sendChat` (`../index.svelte`) against a real `$state` database, with the mocks of
 * `sendChatStreamLatest.svelte.test.ts` (copied: each suite mocks its own graph). The streaming producer has the real
 * shape of the OpenAI-compatible chain: a chunk holds the generation keys and `__finish_reason`, behind the real
 * `settleUsage` pass-through. `addRerolls` is a recorder: the values it is given are exactly what would be stored as
 * `chat.alt` candidates.
 */
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { writable } from 'svelte/store'
import type { Database, Chat, Message } from '../../storage/database.svelte'
// Installs the real `globalThis.safeStructuredClone`, the same way `src/main.ts` does (`import "./ts/polyfill"`).
import '../../polyfill'

//#region module mocks

const requestChatDataMock = vi.hoisted(() => vi.fn())
const processScriptFullMock = vi.hoisted(() => vi.fn())
const addRerollsMock = vi.hoisted(() => vi.fn())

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

vi.mock(import('../../platform'), () => ({
    isTauri: false,
    isNodeServer: false,
}) as unknown as typeof import('../../platform'))

vi.mock(import('../../storage/database.svelte'), () => ({
    changeToPreset: vi.fn(),
    setCurrentChat: vi.fn(),
    getDatabase: vi.fn(() => { throw new Error('no live database in tests') }),
    presetTemplate: { name: 'test-preset' },
}) as unknown as typeof import('../../storage/database.svelte'))

vi.mock(import('../../stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        CharEmotion: writable({}),
        selectedCharID: writable(-1),
    } as unknown as typeof import('../../stores.svelte')
})

vi.mock(import('../../tokenizer'), () => ({
    ChatTokenizer: class {
        constructor(_extra: number, _mode: string) {}
        async tokenizeChat(_chat: unknown) { return 1 }
    },
    tokenize: vi.fn(async () => 1),
    tokenizeNum: vi.fn(async () => [] as number[]),
}) as unknown as typeof import('../../tokenizer'))

vi.mock(import('../../alert'), () => ({
    alertError: vi.fn(),
    alertToast: vi.fn(),
}) as unknown as typeof import('../../alert'))

vi.mock(import('../../parser/chatML'), () => ({
    parseChatML: vi.fn(() => []),
}) as unknown as typeof import('../../parser/chatML'))

vi.mock(import('../lorebook.svelte'), () => ({
    loadLoreBookV3Prompt: vi.fn(async () => ({ actives: [] })),
}) as unknown as typeof import('../lorebook.svelte'))

vi.mock(import('../../util'), async () => {
    const stores = await import('../../stores.svelte')
    const state = stores.DBState as unknown as { db: { characters: Array<{ chaId?: string, type?: string }> } }
    return {
        findCharacterbyId: (id: string) => {
            for (const candidate of state.db.characters) {
                if (candidate.type !== 'group' && candidate.chaId === id) {
                    return candidate
                }
            }
            return {
                name: 'Unknown Character',
                chaId: globalThis.crypto.randomUUID(),
                type: 'character',
                bias: [],
                desc: '',
                chats: [],
                utilityBot: false,
                inlayViewScreen: false,
                additionalAssets: [],
                emotionImages: [],
                reloadKeys: 0,
            }
        },
        getAuthorNoteDefaultText: vi.fn(() => ''),
        getPersonaPrompt: vi.fn(() => ''),
        getUserName: vi.fn(() => 'User'),
        isLastCharPunctuation: vi.fn(() => true),
        trimUntilPunctuation: vi.fn((s: string) => s),
        parseToggleSyntax: vi.fn(() => []),
        prebuiltAssetCommand: vi.fn(() => ''),
    } as unknown as typeof import('../../util')
})

vi.mock(import('../request/request'), () => ({
    requestChatData: requestChatDataMock,
}) as unknown as typeof import('../request/request'))

vi.mock(import('../stableDiff'), () => ({
    stableDiff: vi.fn(),
}) as unknown as typeof import('../stableDiff'))

vi.mock(import('../scripts'), () => ({
    processScript: vi.fn(async (_char: unknown, text: string) => text),
    processScriptFull: processScriptFullMock,
    risuChatParser: vi.fn((text: string) => text ?? ''),
}) as unknown as typeof import('../scripts'))

vi.mock(import('../exampleMessages'), () => ({
    exampleMessage: vi.fn(() => []),
}) as unknown as typeof import('../exampleMessages'))

vi.mock(import('../tts'), () => ({
    sayTTS: vi.fn(),
}) as unknown as typeof import('../tts'))

vi.mock(import('../memory/supaMemory'), () => ({
    supaMemory: vi.fn(),
}) as unknown as typeof import('../memory/supaMemory'))

vi.mock(import('../group'), () => ({
    groupOrder: vi.fn((order: unknown) => order),
}) as unknown as typeof import('../group'))

vi.mock(import('../triggers'), () => ({
    runTrigger: vi.fn(async () => undefined),
}) as unknown as typeof import('../triggers'))

vi.mock(import('../memory/hypamemory'), () => ({
    HypaProcesser: class {},
}) as unknown as typeof import('../memory/hypamemory'))

vi.mock(import('../embedding/addinfo'), () => ({
    additionalInformations: vi.fn(async () => ''),
}) as unknown as typeof import('../embedding/addinfo'))

vi.mock(import('../files/inlays'), () => ({
    getInlayAsset: vi.fn(),
}) as unknown as typeof import('../files/inlays'))

vi.mock(import('../models/modelString'), () => ({
    getGenerationModelString: vi.fn(() => undefined),
}) as unknown as typeof import('../models/modelString'))

vi.mock(import('../inlayScreen'), () => ({
    runInlayScreen: vi.fn((_char: unknown, text: string) => ({ text, promise: undefined })),
}) as unknown as typeof import('../inlayScreen'))

vi.mock(import('../prereroll'), () => ({
    addRerolls: addRerollsMock,
}) as unknown as typeof import('../prereroll'))

vi.mock(import('../transformers'), () => ({
    runImageEmbedding: vi.fn(),
}) as unknown as typeof import('../transformers'))

vi.mock(import('../memory/hanuraiMemory'), () => ({
    hanuraiMemory: vi.fn(),
}) as unknown as typeof import('../memory/hanuraiMemory'))

vi.mock(import('../memory/hypav2'), () => ({
    hypaMemoryV2: vi.fn(),
}) as unknown as typeof import('../memory/hypav2'))

vi.mock(import('../scriptings'), () => ({
    runLuaEditTrigger: vi.fn(async (_char: unknown, _type: string, formated: unknown) => formated),
}) as unknown as typeof import('../scriptings'))

vi.mock(import('../../model/modellist'), () => ({
    getModelInfo: vi.fn(() => ({ flags: [] })),
    LLMFlags: {},
}) as unknown as typeof import('../../model/modellist'))

vi.mock(import('../memory/hypav3'), () => ({
    hypaMemoryV3: vi.fn(),
}) as unknown as typeof import('../memory/hypav3'))

vi.mock(import('../modules'), () => ({
    getModuleAssets: vi.fn(() => []),
    getModuleToggles: vi.fn(() => ''),
}) as unknown as typeof import('../modules'))

vi.mock(import('../../globalApi.svelte'), () => ({
    readImage: vi.fn(),
    forageStorage: {
        keys: vi.fn(async () => []),
        getItem: vi.fn(async () => null),
        setItem: vi.fn(async () => {}),
    },
}) as unknown as typeof import('../../globalApi.svelte'))

vi.mock(import('../../plugins/plugins.svelte'), () => ({
    pluginV2: { chatOutput: new Set() },
}) as unknown as typeof import('../../plugins/plugins.svelte'))

//#endregion

import { sendChat, setStreamFlushObserverForTests } from '../index.svelte'
import { DBState, selectedCharID } from '../../stores.svelte'
import { activeStreamChars, resetActiveStreamsForTest } from '../activeStreams'
import { settleUsage } from '../../usage/usageCapture'
import { createUsageMeter } from '../../usage/usageMeter'
import type { StreamResponseChunk } from '../request/request'
import { clearRunningSends } from './activeUnits.test-helpers'

//#region fixtures

type CharacterFixture = Database['characters'][number]

function msg(role: 'user' | 'char', data: string): Message {
    return { role, data, time: 1 } as unknown as Message
}

function makeChat(id: string, message: Message[]): Chat {
    return { id, note: '', name: '', localLore: [], fmIndex: -1, message } as unknown as Chat
}

function makeCharacter(chaId: string, chats: Chat[]): CharacterFixture {
    return {
        chaId,
        name: chaId,
        type: 'character',
        chatPage: 0,
        firstMessage: 'Hello!',
        alternateGreetings: [],
        desc: `${chaId} description`,
        bias: [],
        replaceGlobalNote: undefined,
        systemPrompt: undefined,
        utilityBot: false,
        inlayViewScreen: false,
        viewScreen: undefined,
        depth_prompt: undefined,
        reloadKeys: 0,
        supaMemory: false,
        chats,
    } as unknown as CharacterFixture
}

function installDb(characters: CharacterFixture[]): void {
    DBState.db = {
        formatversion: 5,
        botPresetsId: 0,
        botPresets: [],
        modules: [],
        loadouts: [],
        plugins: [],
        pluginCustomStorage: {},
        characterOrder: characters.map((c) => c.chaId),
        characters,
        statics: { messages: 0 },
        aiModel: 'gpt-3.5-turbo',
        maxContext: 999999,
        maxResponse: 500,
        bias: [],
        mainPrompt: '',
        globalNote: '',
        jailbreakToggle: false,
        chainOfThought: false,
        personaPrompt: false,
        promptPreprocess: false,
        additionalPrompt: '',
        descriptionPrefix: '',
        formatingOrder: ['main', 'description', 'personaPrompt', 'chats', 'lastChat', 'jailbreak', 'lorebook', 'globalNote', 'authorNote'],
        promptTemplate: undefined,
        promptInfoInsideChat: false,
        autoContinueMinTokens: 0,
        autoContinueChat: false,
        igpPrompt: '',
        notification: false,
        removeIncompleteResponse: false,
        streamingDisplayOptimizationMode: 'off',
        ttsAutoSpeech: false,
        presetChain: '',
        outputImageModal: false,
        rememberToolUsage: false,
        supaModelType: 'none',
        hypav2: false,
        hypaV3: false,
        hanuraiEnable: false,
        inlayErrorResponse: false,
    } as unknown as Database
}

/** One character with one chat, selected. */
function installOneCharacterWorld(): void {
    installDb([makeCharacter('char-0', [makeChat('chat-origin', [msg('user', 'q0')])])])
    selectedCharID.set(0)
}

function originChat(): Chat {
    return DBState.db.characters.find((c) => c.chaId === 'char-0')!.chats.find((c) => c.id === 'chat-origin')!
}

async function settle(): Promise<void> {
    await new Promise<void>((res) => setTimeout(res, 0))
}

async function until(condition: () => boolean, what: string): Promise<void> {
    for (let i = 0; i < 200; i++) {
        if (condition()) {
            return
        }
        await settle()
    }
    throw new Error(`timed out waiting for: ${what}`)
}

/** Microtask drain only: no macrotask runs. */
async function drain(count = 60): Promise<void> {
    for (let i = 0; i < count; i++) {
        await Promise.resolve()
    }
}

/** Each chunk is the whole reply so far. */
function cumulative(count: number): string[] {
    const words = Array.from({ length: count }, (_, i) => `w${i + 1}`)
    return words.map((_, i) => words.slice(0, i + 1).join(' '))
}

/**
 * The producer of a request module: eager (the controller is captured and enqueued to without checking `desiredSize`,
 * a fresh object per snapshot), behind the real `settleUsage` pass-through, which is what the send reads.
 */
function eagerProducer(): {
    result: ReadableStream<StreamResponseChunk>
    push(text: string, extra?: StreamResponseChunk): void
    close(): void
    error(reason: unknown): void
    cancelCount(): number
} {
    let controller: ReadableStreamDefaultController<StreamResponseChunk> | undefined
    let cancels = 0
    const inner = new ReadableStream<StreamResponseChunk>({
        start(c) { controller = c },
        cancel() { cancels += 1 },
    })
    const arg = { usageMeter: createUsageMeter(), aiModel: 'm', formated: [] }
    const wrapped = settleUsage(arg, 'model', { type: 'streaming', result: inner })
    if (wrapped.type !== 'streaming') {
        throw new Error('settleUsage did not wrap the stream')
    }
    return {
        result: wrapped.result,
        push(text, extra) { try { controller?.enqueue({ '0': text, ...extra }) } catch { /* the reader cancelled it */ } },
        close() { try { controller?.close() } catch { /* the reader cancelled it */ } },
        error(reason) { try { controller?.error(reason) } catch { /* the reader cancelled it */ } },
        cancelCount: () => cancels,
    }
}

/**
 * Records the text of every 'editoutput' pass and writes `[text]`. The first pass runs `onFirst` (synchronously, before it
 * returns) and then waits for `gate`, which models a plugin round trip or a long script.
 */
function recordPasses(hooks: { onFirst?: () => void, gate?: Promise<void> } = {}): string[] {
    const inputs: string[] = []
    processScriptFullMock.mockImplementation(async (_char: unknown, text: string, type: string) => {
        if (type !== 'editoutput') {
            return { data: text, emoChanged: false }
        }
        inputs.push(text)
        if (inputs.length === 1) {
            hooks.onFirst?.()
            if (hooks.gate) {
                await hooks.gate
            }
        }
        return { data: `[${text}]`, emoChanged: false }
    })
    return inputs
}

function manualGate(): { gate: Promise<void>, release(): void } {
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => { release = resolve })
    return { gate, release: () => release() }
}

/** What the observer saw at each write of the reply: its stored text and the hidden keep-alive read. */
function observeWrites(): { writes: Array<{ stored: string, hidden: number | null }>, stop(): void } {
    const writes: Array<{ stored: string, hidden: number | null }> = []
    setStreamFlushObserverForTests(() => {
        writes.push({ stored: originChat().message.at(-1)?.data ?? '', hidden: activeStreamChars('char-0', true) })
    })
    return { writes, stop: () => setStreamFlushObserverForTests(null) }
}

async function startStreamingSend(source: ReturnType<typeof eagerProducer>, arg: Parameters<typeof sendChat>[1] = {}): Promise<{ sent: Promise<unknown> }> {
    requestChatDataMock.mockResolvedValueOnce({ type: 'streaming', result: source.result })
    const outcome = sendChat(-1, arg).catch((error: unknown) => error)
    await until(() => originChat().message.at(-1)?.role === 'char', 'the reply placeholder')
    return { sent: outcome }
}

beforeEach(() => {
    requestChatDataMock.mockReset()
    requestChatDataMock.mockResolvedValue({ type: 'success', result: 'unexpected request.' })
    processScriptFullMock.mockReset()
    processScriptFullMock.mockImplementation(async (_char: unknown, text: string) => ({ data: text, emoChanged: false }))
    addRerollsMock.mockReset()
    clearRunningSends()
    resetActiveStreamsForTest()
})

afterEach(() => {
    selectedCharID.set(-1)
    setStreamFlushObserverForTests(null)
})

//#endregion

const replyInfo = () => originChat().message.at(-1)?.generationInfo as { stopReason?: string, truncated?: boolean } | undefined
const rerollValues = () => addRerollsMock.mock.calls.map((call) => call[1] as string[])

async function streamOnce(...snapshots: Array<[string, StreamResponseChunk?]>): Promise<unknown> {
    installOneCharacterWorld()
    const source = eagerProducer()
    const { sent } = await startStreamingSend(source)
    for (const [text, extra] of snapshots) {
        source.push(text, extra)
        await settle()
    }
    source.close()
    return await sent
}

describe('regression reproducers: the finish reason of a streamed reply', () => {
    // Pre-fix base: no field is stored, and the reason string is handed to addRerolls as a second candidate.
    test('R4 a length reason marks the reply truncated and is no reroll candidate', async () => {
        expect(await streamOnce(['Hel'], ['Hello', { __finish_reason: 'length' }])).toBe(true)

        expect(originChat().message.at(-1)?.data).toBe('Hello')
        expect(replyInfo()?.stopReason).toBe('length')
        expect(replyInfo()?.truncated).toBe(true)
        expect(rerollValues().every((values) => values.length === 1 && values[0] === 'Hello')).toBe(true)
    })

    test('R4 a stop reason is stored and does not mark the reply truncated', async () => {
        expect(await streamOnce(['Hello', { __finish_reason: 'stop' }])).toBe(true)

        expect(replyInfo()?.stopReason).toBe('stop')
        expect(replyInfo()?.truncated).toBe(false)
        expect(rerollValues().every((values) => values.length === 1)).toBe(true)
    })

    test('R4 several generations stay exactly the reroll candidates, whatever the reason', async () => {
        expect(await streamOnce(['one', { '1': 'two', __finish_reason: 'length' }])).toBe(true)

        expect(rerollValues()).toEqual([['one', 'two']])
        expect(replyInfo()?.truncated).toBe(true)
    })

    test('guard: a stream without a reason leaves both fields out', async () => {
        expect(await streamOnce(['Hello'])).toBe(true)

        expect(replyInfo()).toBeDefined()
        expect(replyInfo() && 'stopReason' in replyInfo()!).toBe(false)
        expect(replyInfo() && 'truncated' in replyInfo()!).toBe(false)
    })

    // A continue stores the new send's generationInfo over the reply's, so a natural finish clears the badge.
    test('R4 a continue that finishes naturally clears the truncated mark', async () => {
        installDb([makeCharacter('char-0', [makeChat('chat-origin', [
            msg('user', 'q0'),
            { role: 'char', data: 'Cut', time: 2, chatId: 'reply-1', generationInfo: { stopReason: 'length', truncated: true } } as unknown as Message,
        ])])])
        selectedCharID.set(0)
        const source = eagerProducer()
        requestChatDataMock.mockResolvedValueOnce({ type: 'streaming', result: source.result })
        const sent = sendChat(-1, { continue: true }).catch((error: unknown) => error)
        await until(() => requestChatDataMock.mock.calls.length > 0, 'the request')
        source.push(' off', { __finish_reason: 'stop' })
        await settle()
        source.close()
        expect(await sent).toBe(true)

        expect(replyInfo()?.stopReason).toBe('stop')
        expect(replyInfo()?.truncated).toBe(false)
    })
})

describe('a streamed continue of a message without generation info', () => {
    function installInfolessReply(): void {
        installDb([makeCharacter('char-0', [makeChat('chat-origin', [
            msg('user', 'q0'),
            { role: 'char', data: 'Cut', time: 2, chatId: 'reply-1' } as unknown as Message,
        ])])])
        selectedCharID.set(0)
    }

    test('it ends with the send generation info and the stop reason', async () => {
        installInfolessReply()
        const source = eagerProducer()
        requestChatDataMock.mockResolvedValueOnce({ type: 'streaming', result: source.result })
        const sent = sendChat(-1, { continue: true }).catch((error: unknown) => error)
        await until(() => requestChatDataMock.mock.calls.length > 0, 'the request')
        source.push(' off', { __finish_reason: 'length' })
        await settle()
        source.close()
        expect(await sent).toBe(true)

        const info = originChat().message.at(-1)?.generationInfo
        expect(info).toBeDefined()
        expect(info).toMatchObject({ generationId: expect.any(String), stopReason: 'length', truncated: true })
        expect(info).toHaveProperty('inputTokens')
    })

    test('a continue that is stopped before the write leaves the message without generation info', async () => {
        installInfolessReply()
        const source = eagerProducer()
        const stop = new AbortController()
        requestChatDataMock.mockResolvedValueOnce({ type: 'streaming', result: source.result })
        const sent = sendChat(-1, { continue: true, signal: stop.signal }).catch((error: unknown) => error)
        await until(() => requestChatDataMock.mock.calls.length > 0, 'the request')
        source.push(' off')
        await settle()
        stop.abort()
        source.close()
        await sent

        expect(originChat().message.at(-1)?.generationInfo).toBeUndefined()
    })

    test('guard: a send that is not a continue still writes its generation info on the pushed reply, as before', async () => {
        expect(await streamOnce(['Hello', { __finish_reason: 'stop' }])).toBe(true)
        expect(replyInfo()).toMatchObject({ stopReason: 'stop', truncated: false })
        expect(replyInfo()).toHaveProperty('generationId')
    })
})

describe('regression reproducers: the finish reason of a non-streamed reply', () => {
    test('R5 a success that carries finishReason stores the same two fields', async () => {
        installOneCharacterWorld()
        requestChatDataMock.mockResolvedValueOnce({ type: 'success', result: 'Hello', finishReason: 'length' })

        expect(await sendChat(-1)).toBe(true)

        expect(originChat().message.at(-1)?.data).toBe('Hello')
        expect(replyInfo()?.stopReason).toBe('length')
        expect(replyInfo()?.truncated).toBe(true)
    })

    test('guard: a success without finishReason leaves both fields out', async () => {
        installOneCharacterWorld()
        requestChatDataMock.mockResolvedValueOnce({ type: 'success', result: 'Hello' })

        expect(await sendChat(-1)).toBe(true)

        expect(replyInfo() && 'stopReason' in replyInfo()!).toBe(false)
    })
})
