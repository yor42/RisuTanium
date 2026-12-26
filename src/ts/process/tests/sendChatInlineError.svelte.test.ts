/**
 * With the inline-error setting on, an error raised while a generation runs is
 * written into the chat. It goes into the reply that generation is producing
 * or continuing, and into a message of its own otherwise: a message that lies
 * before the generation's output (the base of a reroll, another group
 * member's reply) is never changed by it.
 *
 * Drives the REAL, unmocked `sendChat` (`../index.svelte`) against a real
 * `$state` database, with the same module mocks as
 * `sendChatGroupOrigin.svelte.test.ts` (copied, not shared: each suite mocks
 * its own graph). The request layer is a stand-in that fails, streams or
 * succeeds as the test queues it.
 *
 * Tests whose title starts with `guard:` pass with or without the rule that
 * keeps the error out of an earlier message: they pin behaviour that must be
 * preserved.
 */
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { writable } from 'svelte/store'
import type { Database, Chat, Message } from '../../storage/database.svelte'
import { language } from '../../../lang'
// Installs the real `globalThis.safeStructuredClone`, the same way
// `src/main.ts` does (`import "./ts/polyfill"`).
import '../../polyfill'

//#region module mocks

interface ChatOutputArg {
    char: { chaId?: string }
    chat: { id?: string }
    characterIndex: number
    chatIndex: number
    messageIndex: number
}

const requestChatDataMock = vi.hoisted(() => vi.fn())
const alertErrorMock = vi.hoisted(() => vi.fn())
const runTriggerMock = vi.hoisted(() => vi.fn())
const sayTTSMock = vi.hoisted(() => vi.fn())
const runInlayScreenMock = vi.hoisted(() => vi.fn())
const processScriptFullMock = vi.hoisted(() => vi.fn())
const hypaMemoryV3Mock = vi.hoisted(() => vi.fn())
const supaMemoryMock = vi.hoisted(() => vi.fn())
const isLastCharPunctuationMock = vi.hoisted(() => vi.fn())
const chatOutputListeners = vi.hoisted(() => new Set<(arg: ChatOutputArg) => unknown>())
const restoreColdCharacterMock = vi.hoisted(() => vi.fn())
const moduleGate = vi.hoisted(() => ({ stubs: false, ensure: vi.fn(async () => true) }))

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
    alertError: alertErrorMock,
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
        // Faithful to production: the live non-group character holding the
        // id, or a blank one with a fresh id.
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
        isLastCharPunctuation: isLastCharPunctuationMock,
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
    sayTTS: sayTTSMock,
}) as unknown as typeof import('../tts'))

vi.mock(import('../memory/supaMemory'), () => ({
    supaMemory: supaMemoryMock,
}) as unknown as typeof import('../memory/supaMemory'))

vi.mock(import('../group'), () => ({
    groupOrder: vi.fn((order: unknown) => order),
}) as unknown as typeof import('../group'))

vi.mock(import('../triggers'), () => ({
    runTrigger: runTriggerMock,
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
    runInlayScreen: runInlayScreenMock,
}) as unknown as typeof import('../inlayScreen'))

vi.mock(import('../prereroll'), async (importOriginal) => ({
    renameContinuedMessage: (await importOriginal()).renameContinuedMessage,
    addRerolls: vi.fn(),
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
    hypaMemoryV3: hypaMemoryV3Mock,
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
    pluginV2: { chatOutput: chatOutputListeners },
}) as unknown as typeof import('../../plugins/plugins.svelte'))

vi.mock(import('../../storage/characterSaveMarks'), () => ({
    markCharacterForSave: vi.fn(),
    installCharacterSaveMarks: vi.fn(),
    resetCharacterSaveMarksForTest: vi.fn(),
}) as unknown as typeof import('../../storage/characterSaveMarks'))

vi.mock('../coldMemberRestore', () => ({
    restoreColdCharacterByChaId: restoreColdCharacterMock,
}))

vi.mock(import('../moduleRefList'), async (importOriginal) => ({
    ...(await importOriginal()),
    hasModuleStubs: () => moduleGate.stubs,
}))

vi.mock(import('../moduleEnsure'), async (importOriginal) => ({
    ...(await importOriginal()),
    ensureModulesOrAlert: moduleGate.ensure,
}))

//#endregion

import { sendChat } from '../index.svelte'
import { STOPPED_PASS_GRACE_MS } from '../abortRace'
import { DBState, selectedCharID } from '../../stores.svelte'
import { hypaMemoryV2 } from '../memory/hypav2'
import { openMemorySettings } from '../memory/memorySettingsLink'
import { clearRunningSends } from './activeUnits.test-helpers'

//#region fixtures

type CharacterFixture = Database['characters'][number]

function msg(role: 'user' | 'char', data: string, extra: Record<string, unknown> = {}): Message {
    return { role, data, time: 1, ...extra } as unknown as Message
}

function makeChat(id: string, message: Message[]): Chat {
    return { id, note: '', name: '', localLore: [], fmIndex: -1, message } as unknown as Chat
}

function makeCharacter(chaId: string, chats: Chat[], extra: Record<string, unknown> = {}): CharacterFixture {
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
        ...extra,
    } as unknown as CharacterFixture
}

function makeGroup(chaId: string, memberIds: string[], chats: Chat[]): CharacterFixture {
    return {
        chaId,
        name: chaId,
        type: 'group',
        chatPage: 0,
        image: '',
        characters: [...memberIds],
        characterActive: memberIds.map(() => true),
        characterTalks: memberIds.map(() => 1),
        orderByOrder: true,
        reloadKeys: 0,
        supaMemory: false,
        chats,
    } as unknown as CharacterFixture
}

function installDb(characters: CharacterFixture[], overrides: Record<string, unknown> = {}): void {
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
        inlayErrorResponse: true,
        ...overrides,
    } as unknown as Database
}

/** One character with one chat holding `messages`, selected. */
function installSingleChat(messages: Message[], character: Record<string, unknown> = {}, overrides: Record<string, unknown> = {}): Chat {
    installDb([makeCharacter('char-0', [makeChat('chat-0', messages)], character)], overrides)
    selectedCharID.set(0)
    return DBState.db.characters[0].chats[0]
}

/** A group of three members, selected, with a chat holding `messages`. */
function installGroupChat(messages: Message[]): Chat {
    const memberIds = ['member-1', 'member-2', 'member-3']
    const members = memberIds.map((id) => makeCharacter(id, [makeChat(`${id}-chat`, [msg('user', `${id} own`)])]))
    installDb([makeGroup('group-1', memberIds, [makeChat('group-chat', messages)]), ...members])
    selectedCharID.set(0)
    return DBState.db.characters[0].chats[0]
}

const datas = (chat: Chat): string[] => chat.message.map((m) => m.data)

function streamOf(...chunks: string[]): ReadableStream<{ data: string }> {
    let i = 0
    return new ReadableStream<{ data: string }>({
        pull(controller) {
            if (i < chunks.length) {
                controller.enqueue({ data: chunks[i] })
                i++
            } else {
                controller.close()
            }
        },
    })
}

const queueFailure = (reason: string): void => { requestChatDataMock.mockResolvedValueOnce({ type: 'fail', result: reason }) }
const queueStream = (...chunks: string[]): void => { requestChatDataMock.mockResolvedValueOnce({ type: 'streaming', result: streamOf(...chunks) }) }
const queueReply = (text: string): void => { requestChatDataMock.mockResolvedValueOnce({ type: 'success', result: text }) }

/** A character whose reply is followed by a request for an emotion word. */
const emotionCharacter = { viewScreen: 'emotion', emotionImages: [['happy', 'happy-image']] }

function settled(call: () => Promise<boolean>): Promise<boolean | Error> {
    return call().then(
        (value) => value,
        (error: unknown) => (error instanceof Error ? error : new Error(String(error))),
    )
}

const errorBlock = (text: string): string => `\`\`\`risuerror\n${text}\n\`\`\``

beforeEach(() => {
    requestChatDataMock.mockReset()
    requestChatDataMock.mockResolvedValue({ type: 'success', result: 'unexpected request.' })
    alertErrorMock.mockReset()
    runTriggerMock.mockReset()
    runTriggerMock.mockResolvedValue(undefined)
    sayTTSMock.mockReset()
    runInlayScreenMock.mockReset()
    runInlayScreenMock.mockImplementation((_char: unknown, text: string) => ({ text, promise: undefined }))
    processScriptFullMock.mockReset()
    processScriptFullMock.mockImplementation(async (_char: unknown, text: string) => ({ data: text, emoChanged: false }))
    hypaMemoryV3Mock.mockReset()
    supaMemoryMock.mockReset()
    isLastCharPunctuationMock.mockReset()
    isLastCharPunctuationMock.mockReturnValue(true)
    chatOutputListeners.clear()
    restoreColdCharacterMock.mockReset()
    moduleGate.stubs = false
    moduleGate.ensure.mockReset()
    moduleGate.ensure.mockResolvedValue(true)
    clearRunningSends()
})

afterEach(() => {
    selectedCharID.set(-1)
})

//#endregion

describe('an inline error stays out of messages before the generation\'s own output', () => {
    test('a failed request on a chat that ends with an earlier char message adds the error as a message of its own', async () => {
        const chat = installSingleChat([msg('user', 'u0'), msg('char', 'c0')])
        queueFailure('boom')

        const result = await settled(() => sendChat())

        expect(result).toBe(false)
        expect(alertErrorMock).not.toHaveBeenCalled()
        expect(chat.message[1].data).toBe('c0')
        expect(chat.message.length).toBe(3)
        expect(chat.message[2].role).toBe('char')
        expect(chat.message[2].data).toBe(errorBlock('boom'))
    })

    test('an error raised before the generation exists adds a message of its own and throws nothing', async () => {
        const chat = installSingleChat([msg('user', 'u0'), msg('char', 'c0')], {}, { maxContext: 0 })

        const result = await settled(() => sendChat())

        expect(result).toBe(false)
        expect(requestChatDataMock).not.toHaveBeenCalled()
        expect(alertErrorMock).not.toHaveBeenCalled()
        expect(chat.message[1].data).toBe('c0')
        expect(chat.message.length).toBe(3)
        expect(chat.message[2].role).toBe('char')
        expect(chat.message[2].data).toContain(language.errors.toomuchtoken)
    })

    test('a failed turn of a group member adds a message of its own and leaves the previous member\'s reply unchanged', async () => {
        const chat = installGroupChat([msg('user', 'Hi'), msg('char', 'reply 1', { saying: 'member-1' })])
        queueFailure('boom')

        const result = await settled(() => sendChat(1))

        expect(result).toBe(false)
        expect(alertErrorMock).not.toHaveBeenCalled()
        expect(chat.message[1].data).toBe('reply 1')
        expect(chat.message.length).toBe(3)
        expect(chat.message[2].role).toBe('char')
        expect(chat.message[2].data).toBe(errorBlock('boom'))
    })

    test('an emotion error after an output trigger appended a message adds the error as a message of its own', async () => {
        const chat = installSingleChat([msg('user', 'u0')], emotionCharacter)
        queueReply('whole reply')
        queueFailure('emotion failed')
        runTriggerMock.mockImplementation(async (_char: unknown, type: string, arg: { chat: Chat }) => {
            if (type === 'output') {
                arg.chat.message.push(msg('char', 'trigger message'))
            }
            return undefined
        })

        const result = await settled(() => sendChat())

        expect(result).toBe(true)
        expect(datas(chat).slice(0, 3)).toEqual(['u0', 'whole reply', 'trigger message'])
        expect(chat.message.length).toBe(4)
        expect(chat.message[3].data).toBe(errorBlock('emotion failed'))
    })

    test('guard: a failed request on a chat that ends with a user message adds the error as a message of its own', async () => {
        const chat = installSingleChat([msg('char', 'c0'), msg('user', 'u0')])
        queueFailure('boom')

        const result = await settled(() => sendChat())

        expect(result).toBe(false)
        expect(chat.message.length).toBe(3)
        expect(chat.message[0].data).toBe('c0')
        expect(chat.message[2].role).toBe('char')
        expect(chat.message[2].data).toBe(errorBlock('boom'))
    })
})

describe('a HypaV2 error that names a setting is an alert with a link to it', () => {
    const v2Overrides = (inlayErrorResponse: boolean) => ({ hypav2: true, inlayErrorResponse })
    const v2Character = { supaMemory: true }

    test('with inline errors off, the summary-model error calls alertError with a link that opens the memory settings', async () => {
        const chat = installSingleChat([msg('user', 'u0')], v2Character, v2Overrides(false))
        vi.mocked(hypaMemoryV2).mockResolvedValueOnce({ error: 'X', errorSetting: 'summaryModel' } as Awaited<ReturnType<typeof hypaMemoryV2>>)

        const result = await settled(() => sendChat())

        expect(result).toBe(false)
        expect(alertErrorMock).toHaveBeenCalledTimes(1)
        const [message, options] = alertErrorMock.mock.calls[0]
        expect(message).toBe('X')
        expect(options.link.label).toBe(language.errors.openMemorySettings)
        expect(options.link.open).toBe(openMemorySettings)
        expect(options.reply).toEqual({ chat: `char-0: ${language.settingsPage.unnamed}` })
        expect(chat.message.length).toBe(1)
    })

    test('with inline errors on, the summary-model error is still the alert with the link and adds no message', async () => {
        const chat = installSingleChat([msg('user', 'u0')], v2Character, v2Overrides(true))
        vi.mocked(hypaMemoryV2).mockResolvedValueOnce({ error: 'X', errorSetting: 'summaryModel' } as Awaited<ReturnType<typeof hypaMemoryV2>>)

        const result = await settled(() => sendChat())

        expect(result).toBe(false)
        expect(alertErrorMock).toHaveBeenCalledTimes(1)
        expect(alertErrorMock.mock.calls[0][1].link.open).toBe(openMemorySettings)
        expect(chat.message.length).toBe(1)
    })

    test('guard: a HypaV2 error without a setting stays inline and calls no alert', async () => {
        const chat = installSingleChat([msg('user', 'u0')], v2Character, v2Overrides(true))
        vi.mocked(hypaMemoryV2).mockResolvedValueOnce({ error: 'Y' } as Awaited<ReturnType<typeof hypaMemoryV2>>)

        const result = await settled(() => sendChat())

        expect(result).toBe(false)
        expect(alertErrorMock).not.toHaveBeenCalled()
        expect(chat.message.length).toBe(2)
        expect(chat.message[1].data).toBe(errorBlock('Y'))
    })

    test('with inline errors off, a HypaV2 error without a setting calls alertError with no link and the failing chat\'s label', async () => {
        installSingleChat([msg('user', 'u0')], v2Character, v2Overrides(false))
        vi.mocked(hypaMemoryV2).mockResolvedValueOnce({ error: 'Y' } as Awaited<ReturnType<typeof hypaMemoryV2>>)

        await settled(() => sendChat())

        expect(alertErrorMock).toHaveBeenCalledTimes(1)
        expect(alertErrorMock.mock.calls[0][0]).toBe('Y')
        expect(alertErrorMock.mock.calls[0][1]).toEqual({ reply: { chat: `char-0: ${language.settingsPage.unnamed}` } })
    })

    test('the label names the failing unit\'s chat after the selection moved to another chat', async () => {
        installDb([
            makeCharacter('char-0', [makeChat('chat-0', [msg('user', 'u0')])], v2Character),
            makeCharacter('char-1', [makeChat('chat-1', [msg('user', 'u1')])]),
        ], v2Overrides(false))
        DBState.db.characters[0].chats[0].name = 'Chat 1'
        selectedCharID.set(0)
        vi.mocked(hypaMemoryV2).mockImplementationOnce(async () => {
            selectedCharID.set(1)
            return { error: 'Y' } as Awaited<ReturnType<typeof hypaMemoryV2>>
        })

        await settled(() => sendChat())

        expect(alertErrorMock).toHaveBeenCalledTimes(1)
        expect(alertErrorMock.mock.calls[0][1]).toEqual({ reply: { chat: 'char-0: Chat 1' } })
    })

    test('with inline errors on and the chat gone from the database, the alert carries the label from the send\'s hint', async () => {
        installSingleChat([msg('user', 'u0')], v2Character, v2Overrides(true))
        DBState.db.characters[0].chats[0].name = 'Chat 1'
        vi.mocked(hypaMemoryV2).mockImplementationOnce(async () => {
            DBState.db.characters[0].chats = []
            return { error: 'Y' } as Awaited<ReturnType<typeof hypaMemoryV2>>
        })

        await settled(() => sendChat())

        expect(alertErrorMock).toHaveBeenCalledTimes(1)
        expect(alertErrorMock.mock.calls[0][1]).toEqual({ reply: { chat: 'char-0: Chat 1' } })
    })
})

describe('a module that fails to load is a reply error', () => {
    test('E17b: the send runs the module check with asReply, through its own origin and hint, and a failed check ends the send', async () => {
        installSingleChat([msg('user', 'u0')])
        moduleGate.stubs = true
        moduleGate.ensure.mockResolvedValue(false)

        await settled(() => sendChat())

        expect(moduleGate.ensure).toHaveBeenCalledTimes(1)
        const args = moduleGate.ensure.mock.calls[0] as unknown as unknown[]
        expect(args[0]).toMatchObject({ chaId: 'char-0' })
        expect(args[3]).toEqual({ asReply: true })
        expect(requestChatDataMock).not.toHaveBeenCalled()
    })
})

describe('an inline error goes into the reply the generation is producing or continuing', () => {
    test('guard: an error after a streamed reply is appended to that reply', async () => {
        const chat = installSingleChat([msg('user', 'u0')], emotionCharacter)
        queueStream('streamed reply')
        queueFailure('emotion failed')

        const result = await settled(() => sendChat())

        expect(result).toBe(true)
        expect(chat.message.length).toBe(2)
        expect(chat.message[1].data).toBe(`streamed reply${'\n'}${errorBlock('emotion failed')}`)
    })

    test('guard: an error after a reply that arrived whole is appended to that reply', async () => {
        const chat = installSingleChat([msg('user', 'u0')], emotionCharacter)
        queueReply('whole reply')
        queueFailure('emotion failed')

        const result = await settled(() => sendChat())

        expect(result).toBe(true)
        expect(chat.message.length).toBe(2)
        expect(chat.message[1].data).toBe(`whole reply${'\n'}${errorBlock('emotion failed')}`)
    })

    test('guard: a Continue whose request fails appends the error to the continued reply', async () => {
        const chat = installSingleChat([msg('user', 'u0'), msg('char', 'c0')])
        queueFailure('boom')

        const result = await settled(() => sendChat(-1, { continue: true }))

        expect(result).toBe(false)
        expect(chat.message.length).toBe(2)
        expect(chat.message[1].data).toBe(`c0${'\n'}${errorBlock('boom')}`)
    })

    test('guard: a streaming Continue followed by an error appends the error to the continued reply', async () => {
        const chat = installSingleChat([msg('user', 'u0'), msg('char', 'c0')], emotionCharacter)
        queueStream(' and more')
        queueFailure('emotion failed')

        const result = await settled(() => sendChat(-1, { continue: true }))

        expect(result).toBe(true)
        expect(chat.message.length).toBe(2)
        expect(chat.message[1].data).toContain('c0 and more')
        expect(chat.message[1].data.endsWith(errorBlock('emotion failed'))).toBe(true)
    })

    test('guard: a non-streaming Continue followed by an error appends the error to the continued reply', async () => {
        const chat = installSingleChat([msg('user', 'u0'), msg('char', 'c0')], emotionCharacter)
        queueReply(' and more')
        queueFailure('emotion failed')

        const result = await settled(() => sendChat(-1, { continue: true }))

        expect(result).toBe(true)
        expect(chat.message.length).toBe(2)
        expect(chat.message[1].data).toContain('c0 and more')
        expect(chat.message[1].data.endsWith(errorBlock('emotion failed'))).toBe(true)
    })
})

/** A stream that delivers `chunks` and then fails. */
function streamThenFail(...chunks: string[]): ReadableStream<{ data: string }> {
    let i = 0
    return new ReadableStream<{ data: string }>({
        pull(controller) {
            if (i < chunks.length) {
                controller.enqueue({ data: chunks[i] })
                i++
            } else {
                controller.error(new Error('Overloaded'))
            }
        },
    }, { highWaterMark: 0 })
}

const queueFailingStream = (...chunks: string[]): void => { requestChatDataMock.mockResolvedValueOnce({ type: 'streaming', result: streamThenFail(...chunks) }) }

describe('a failed stream follows the setting that shows errors in the chat (S13)', () => {
    beforeEach(() => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
    })

    afterEach(() => {
        vi.mocked(console.error).mockRestore()
    })

    test.each([
        ['no chunk', [] as string[]],
        ['only an open thought', ['<Thoughts>\n']],
    ])('C2: %s: one new message, with the reply id, holding only the error, and no alert', async (_name, chunks) => {
        const chat = installSingleChat([msg('user', 'u0')])
        queueFailingStream(...chunks)

        expect(await settled(() => sendChat())).toBe(false)

        expect(datas(chat)).toEqual(['u0', `\n${errorBlock('Overloaded')}`])
        expect(chat.message[1].chatId).toBe(requestChatDataMock.mock.calls[0][0].chatId)
        expect(alertErrorMock).not.toHaveBeenCalled()
    })

    test('C3: with partial text the error joins the text', async () => {
        const chat = installSingleChat([msg('user', 'u0')])
        queueFailingStream('Partial')

        expect(await settled(() => sendChat())).toBe(false)

        expect(datas(chat)).toEqual(['u0', `Partial\n${errorBlock('Overloaded')}`])
        expect(alertErrorMock).not.toHaveBeenCalled()
    })

    test('C4: setting off, partial text: the text stays, one alert, and neither the output trigger nor the voice runs', async () => {
        const chat = installSingleChat([msg('user', 'u0')], {}, { inlayErrorResponse: false, ttsAutoSpeech: true })
        queueFailingStream('Partial')

        expect(await settled(() => sendChat())).toBe(false)

        expect(datas(chat)).toEqual(['u0', 'Partial'])
        expect(alertErrorMock).toHaveBeenCalledTimes(1)
        expect(runTriggerMock.mock.calls.filter((call) => call[1] === 'output')).toEqual([])
        expect(sayTTSMock).not.toHaveBeenCalled()
    })

    test('C5: a Continue with no chunk leaves the message byte-identical with the setting off', async () => {
        const chat = installSingleChat([msg('user', 'u0'), msg('char', 'c0')], {}, { inlayErrorResponse: false })
        queueFailingStream()

        expect(await settled(() => sendChat(-1, { continue: true }))).toBe(false)

        expect(datas(chat)).toEqual(['u0', 'c0'])
        expect(alertErrorMock).toHaveBeenCalledTimes(1)
    })

    test('C5: a Continue with no chunk joins the error to the continued message with the setting on', async () => {
        const chat = installSingleChat([msg('user', 'u0'), msg('char', 'c0')])
        queueFailingStream()

        expect(await settled(() => sendChat(-1, { continue: true }))).toBe(false)

        expect(datas(chat)).toEqual(['u0', `c0\n${errorBlock('Overloaded')}`])
    })

    test('C5: a Continue of a reply that is empty is never removed', async () => {
        const chat = installSingleChat([msg('user', 'u0'), msg('char', '')], {}, { inlayErrorResponse: false })
        queueFailingStream()

        expect(await settled(() => sendChat(-1, { continue: true }))).toBe(false)

        expect(datas(chat)).toEqual(['u0', ''])
    })
})

describe('a reply that failed after a tool ran keeps its text', () => {
    beforeEach(() => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
    })

    afterEach(() => {
        vi.mocked(console.error).mockRestore()
    })

    const queueFailedAfterTool = (): void => { requestChatDataMock.mockResolvedValueOnce({ type: 'fail', result: 'Overloaded', keptText: 'Before the tool' }) }

    test('T18: with the setting off the text is stored, one alert shows the message, and neither the output trigger nor the voice runs', async () => {
        const chat = installSingleChat([msg('user', 'u0')], {}, { inlayErrorResponse: false, ttsAutoSpeech: true })
        queueFailedAfterTool()

        expect(await settled(() => sendChat())).toBe(false)

        expect(datas(chat)).toEqual(['u0', 'Before the tool'])
        expect(alertErrorMock).toHaveBeenCalledTimes(1)
        expect(alertErrorMock.mock.calls[0][0]).toContain('Overloaded')
        expect(runTriggerMock.mock.calls.filter((call) => call[1] === 'output')).toEqual([])
        expect(sayTTSMock).not.toHaveBeenCalled()
    })

    test('T18: with the setting on the error joins the text and no alert shows', async () => {
        const chat = installSingleChat([msg('user', 'u0')])
        queueFailedAfterTool()

        expect(await settled(() => sendChat())).toBe(false)

        expect(datas(chat)).toEqual(['u0', `Before the tool\n${errorBlock('Overloaded')}`])
        expect(alertErrorMock).not.toHaveBeenCalled()
    })

    test('T18: a Continue puts the text after the continued reply', async () => {
        const chat = installSingleChat([msg('user', 'u0'), msg('char', 'c0 ')])
        queueFailedAfterTool()

        expect(await settled(() => sendChat(-1, { continue: true }))).toBe(false)

        expect(datas(chat)).toEqual(['u0', `c0 Before the tool\n${errorBlock('Overloaded')}`])
    })
})

describe('a stopped reply that wrote something before its Stop is stored', () => {
    const KEPT = { type: 'fail', result: 'Aborted', endsTurn: true, keptText: 'Before the tool' }
    const STOPPED = { type: 'fail', result: 'Aborted', endsTurn: true }
    const modes = ['off', 'balanced', 'strong'] as const

    /** The request answers `result` after the Stop reached it. */
    function stoppedRequest(controller: AbortController, result: Record<string, unknown>): void {
        requestChatDataMock.mockImplementationOnce(async () => {
            controller.abort()
            return result
        })
    }

    const outputTriggers = () => runTriggerMock.mock.calls.filter((call) => call[1] === 'output')

    function expectStopped(result: boolean | Error): void {
        expect(result).toBe(false)
        expect(alertErrorMock).not.toHaveBeenCalled()
        expect(outputTriggers()).toEqual([])
        expect(sayTTSMock).not.toHaveBeenCalled()
    }

    test.each(modes)('B-T12: display mode %s: the text is stored, without a mark, alert, output trigger or voice', async (mode) => {
        const chat = installSingleChat([msg('user', 'u0')], {}, { ttsAutoSpeech: true, streamingDisplayOptimizationMode: mode })
        const controller = new AbortController()
        stoppedRequest(controller, KEPT)

        expectStopped(await settled(() => sendChat(-1, { signal: controller.signal })))

        expect(datas(chat)).toEqual(['u0', 'Before the tool'])
        expect(chat.message[1].interrupted).toBeUndefined()
    })

    test('B-T12: a Continue puts the text after the continued reply', async () => {
        const chat = installSingleChat([msg('user', 'u0'), msg('char', 'c0 ')], {}, { ttsAutoSpeech: true })
        const controller = new AbortController()
        stoppedRequest(controller, KEPT)

        expectStopped(await settled(() => sendChat(-1, { continue: true, signal: controller.signal })))

        expect(datas(chat)).toEqual(['u0', 'c0 Before the tool'])
        expect(chat.message[1].interrupted).toBeUndefined()
    })

    test('guard: B-T13: a stopped request that wrote nothing adds no message', async () => {
        const chat = installSingleChat([msg('user', 'u0')])
        const controller = new AbortController()
        stoppedRequest(controller, STOPPED)

        expectStopped(await settled(() => sendChat(-1, { signal: controller.signal })))

        expect(datas(chat)).toEqual(['u0'])
    })

    test('guard: B-T13: a stopped Continue that wrote nothing leaves the reply unchanged', async () => {
        const chat = installSingleChat([msg('user', 'u0'), msg('char', 'c0 ')])
        const controller = new AbortController()
        stoppedRequest(controller, STOPPED)

        expectStopped(await settled(() => sendChat(-1, { continue: true, signal: controller.signal })))

        expect(datas(chat)).toEqual(['u0', 'c0 '])
    })

    test.each(modes)('guard: S-T6: display mode %s: a Stop on a stream that showed a mark stores it', async (mode) => {
        const chat = installSingleChat([msg('user', 'u0')], {}, { streamingDisplayOptimizationMode: mode })
        const controller = new AbortController()
        const shown = 'A\n\n<tool_call>m1</tool_call>'
        requestChatDataMock.mockResolvedValueOnce({
            type: 'streaming',
            result: new ReadableStream<{ data: string }>({ start(c) { c.enqueue({ data: 'A' }); c.enqueue({ data: shown }) } }),
        })

        const run = settled(() => sendChat(-1, { signal: controller.signal }))
        await new Promise((resolve) => setTimeout(resolve, 50))
        controller.abort()

        expect(await run).toBe(false)
        expect(datas(chat)).toEqual(['u0', shown])
        expect(chat.message[1].interrupted).toBeUndefined()
    })

    describe('when the output pass is abandoned at the stop deadline', () => {
        beforeEach(() => {
            vi.spyOn(console, 'warn').mockImplementation(() => {})
            vi.useFakeTimers()
        })

        afterEach(() => {
            vi.useRealTimers()
            vi.mocked(console.warn).mockRestore()
        })

        test.each(['off', 'balanced'] as const)('display mode %s: the raw text is written, so no empty message stays', async (mode) => {
            const chat = installSingleChat([msg('user', 'u0')], {}, { streamingDisplayOptimizationMode: mode })
            const controller = new AbortController()
            stoppedRequest(controller, KEPT)
            processScriptFullMock.mockImplementation(async (_char: unknown, text: string, pass: string) => {
                if (pass === 'editoutput') {
                    return new Promise(() => {})
                }
                return { data: text, emoChanged: false }
            })

            const run = settled(() => sendChat(-1, { signal: controller.signal }))
            for (let i = 0; i < 20; i++) {
                await vi.advanceTimersByTimeAsync(STOPPED_PASS_GRACE_MS / 10)
            }

            expect(await run).toBe(false)
            expect(datas(chat)).toEqual(['u0', 'Before the tool'])
            expect(chat.message[1].interrupted).toBeUndefined()
        })
    })
})
