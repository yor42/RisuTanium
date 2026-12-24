// @vitest-environment happy-dom

/**
 * T20: the writer sites that pass the chat they wrote to, so a narrowed encode reads that chat and carries the others
 * (`markCharacterForSave(chaId, chat)`, `RunSubject.mark('chat')`). A site that drops the chat argument still saves, but
 * names the whole character: every row below fails when its site passes no chat.
 *
 * Labels: D-unit for a row that pins the new argument (it fails on the base only because the argument was never passed);
 * guard for a WHOLE row (a member mark, an unscoped mark) that must keep naming the whole character.
 * - chatVar: the four chat-variable writers mark the subject with `'chat'`.
 * - command: `/send` and `/sendas` mark the chat they pushed to, through the real run subject.
 * - scripts: a regex script's inject action marks the chat it wrote to.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { RunSubject } from '../../process/chatOrigin'

const marks = vi.hoisted(() => ({ calls: [] as Array<{ chaId: unknown, chat: unknown }> }))
const dbBox = vi.hoisted(() => ({ db: { characters: [] as unknown[], globalChatVariables: {} as Record<string, string> } }))

vi.mock(import('../characterSaveMarks'), async (importOriginal) => {
    const original = await importOriginal()
    return {
        ...original,
        markCharacterForSave: (chaId: unknown, chat?: object) => { marks.calls.push({ chaId, chat }) },
    }
})

vi.mock(import('../../alert'), () => ({
    alertInput: vi.fn(),
    alertMd: vi.fn(),
    alertNormal: vi.fn(),
    alertSelect: vi.fn(),
    alertError: vi.fn(),
    alertToast: vi.fn(),
}) as unknown as typeof import('../../alert'))

vi.mock(import('../../process/tts'), () => ({
    sayTTS: vi.fn(),
}) as unknown as typeof import('../../process/tts'))

vi.mock(import('../../parser/parser.svelte'), () => ({
    risuChatParser: vi.fn((text: string) => text),
}) as unknown as typeof import('../../parser/parser.svelte'))

vi.mock(import('../../process/index.svelte'), () => ({
    doingChat: { subscribe: (run: (value: boolean) => void) => { run(false); return () => {} } },
    sendChat: vi.fn(),
}) as unknown as typeof import('../../process/index.svelte'))

vi.mock(import('../../process/lorebook.svelte'), () => ({
    loadLoreBookV3Prompt: vi.fn(),
}) as unknown as typeof import('../../process/lorebook.svelte'))

vi.mock(import('../../process/triggers'), () => ({
    runTrigger: vi.fn(),
}) as unknown as typeof import('../../process/triggers'))

vi.mock(import('../../process/generationOwnership.svelte'), () => ({
    isComposerWindowOpen: vi.fn(() => false),
    composerWindowFor: vi.fn(() => false),
}) as unknown as typeof import('../../process/generationOwnership.svelte'))

vi.mock(import('../../stores.svelte'), () => ({
    get DBState() { return dbBox },
    selectedCharID: { subscribe: (run: (value: number) => void) => { run(0); return () => {} } },
}) as unknown as typeof import('../../stores.svelte'))

vi.mock(import('../database.svelte'), () => ({
    getDatabase: vi.fn(() => dbBox.db),
    getCurrentCharacter: vi.fn(() => dbBox.db.characters[0]),
    getCurrentChat: vi.fn(),
    setDatabase: vi.fn(),
}) as unknown as typeof import('../database.svelte'))

vi.mock(import('../../globalApi.svelte'), () => ({
    downloadFile: vi.fn(),
    readImage: vi.fn(),
    getSaveMarkCount: vi.fn(() => 7),
    forageStorage: { keys: vi.fn(async () => []), getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}) },
}) as unknown as typeof import('../../globalApi.svelte'))

const pushed = vi.hoisted(() => ({ calls: [] as Array<{ generationId: unknown, chaId: unknown, count: unknown }> }))

vi.mock(import('../../nativeReply/pageState'), async (importOriginal) => {
    const original = await importOriginal()
    return {
        ...original,
        noteReplyPushed: (generationId: unknown, chaId: unknown, count: unknown) => { pushed.calls.push({ generationId, chaId, count }) },
    }
})

vi.mock(import('../../process/memory/hypamemory'), () => ({
    HypaProcesser: class {},
}) as unknown as typeof import('../../process/memory/hypamemory'))

vi.mock(import('../../process/scriptings'), () => ({
    runLuaEditTrigger: vi.fn(async (_char: unknown, _type: string, data: unknown) => data),
}) as unknown as typeof import('../../process/scriptings'))

vi.mock(import('../../plugins/plugins.svelte'), () => ({
    pluginV2: { editdisplay: new Set(), editprocess: new Set(), editoutput: new Set(), editinput: new Set() },
}) as unknown as typeof import('../../plugins/plugins.svelte'))

vi.mock(import('../../process/modules'), () => ({
    getModuleAssets: vi.fn(() => []),
    getModuleRegexScripts: vi.fn(() => []),
}) as unknown as typeof import('../../process/modules'))
import { processMultiCommand } from '../../process/command'
import { postChatFile } from '../../process/files/multisend'
import { processScriptFull } from '../../process/scripts'
import { removeLocallyHandledGlobalChatVar, setChatVar, setGlobalChatVar, setGLChatVar } from '../../parser/chatVar.svelte'

interface ChatFixture {
    id: string
    message: Array<{ role: string, data: string }>
    scriptstate: Record<string, string>
    GLGlobalVariables?: Record<string, string>
    useLocallySetGlobalVariables?: boolean
}

function install(): { chat: ChatFixture, other: ChatFixture } {
    const chat: ChatFixture = { id: 'chat-a', message: [], scriptstate: {} }
    const other: ChatFixture = { id: 'chat-b', message: [], scriptstate: {} }
    dbBox.db = {
        characters: [{ chaId: 'char-a', name: 'Alpha', type: 'character', chatPage: 0, chats: [chat, other], characters: [] }],
        globalChatVariables: {},
    }
    return { chat, other }
}

/** A subject that resolves to `chat` and records what each `mark` was given. */
function subjectOf(chat: ChatFixture): { subject: RunSubject, scopes: Array<'chat' | undefined> } {
    const scopes: Array<'chat' | undefined> = []
    const subject = {
        origin: { chaId: 'char-a', chatId: chat.id },
        resolve: () => ({ chat, owner: dbBox.db.characters[0], member: dbBox.db.characters[0] }),
        mark: (scope?: 'chat') => { scopes.push(scope) },
    } as unknown as RunSubject
    return { subject, scopes }
}

beforeEach(() => {
    marks.calls.length = 0
    pushed.calls.length = 0
})

describe('T20 chatVar: the four chat-variable writers mark the subject with the chat scope', () => {
    test('setChatVar', () => {
        const { chat } = install()
        const { subject, scopes } = subjectOf(chat)
        expect(setChatVar('k', 'v', subject)).toBe(true)
        expect(scopes).toEqual(['chat'])
    })

    test('setGLChatVar', () => {
        const { chat } = install()
        const { subject, scopes } = subjectOf(chat)
        setGLChatVar('k', 'v', subject)
        expect(scopes).toEqual(['chat'])
    })

    test('setGlobalChatVar on a chat that holds a local value deletes it and marks the chat', () => {
        const { chat } = install()
        chat.GLGlobalVariables = { k: 'local' }
        const { subject, scopes } = subjectOf(chat)
        setGlobalChatVar('k', 'v', subject)
        expect(scopes).toEqual(['chat'])
    })

    test('removeLocallyHandledGlobalChatVar', () => {
        const { chat } = install()
        chat.GLGlobalVariables = { k: 'local' }
        const { subject, scopes } = subjectOf(chat)
        expect(removeLocallyHandledGlobalChatVar('k', subject)).toBe(true)
        expect(scopes).toEqual(['chat'])
    })
})

describe('T20 command: /send and /sendas name the chat they pushed to, through the real run subject', () => {
    test('/send names the origin chat, and only it', async () => {
        const { chat, other } = install()
        await processMultiCommand('/send hello there', { origin: { chaId: 'char-a', chatId: 'chat-a' } })
        expect(chat.message.map(one => one.data)).toEqual(['hello there'])
        const named = marks.calls.filter(call => call.chat !== undefined)
        expect(named.length).toBeGreaterThanOrEqual(1)
        expect(named.every(call => call.chat === chat)).toBe(true)
        expect(named.some(call => call.chat === other)).toBe(false)
    })

    test('/sendas names the origin chat', async () => {
        const { chat } = install()
        await processMultiCommand('/sendas name=Bob hi', { origin: { chaId: 'char-a', chatId: 'chat-a' } })
        expect(chat.message.length).toBe(1)
        expect(marks.calls.some(call => call.chat === chat)).toBe(true)
    })
})

describe('T20 scripts: a regex script\'s inject action marks the chat it wrote to', () => {
    test('the inject write names the subject\'s chat', async () => {
        const { chat } = install()
        chat.message.push({ role: 'char', data: 'foo bar' })
        const character = dbBox.db.characters[0] as Record<string, unknown>
        character.customscript = [{ comment: 'inject', in: 'foo', out: '@@inject', type: 'editoutput', ableFlag: true, flag: 'g' }]
        const { subject, scopes } = subjectOf(chat)
        await processScriptFull(character as never, 'foo bar', 'editoutput', 0, {}, undefined, subject, { message: chat.message[0] as never, index: 0 })
        expect(scopes).toEqual(['chat'])
    })
})

describe('T20 multisend: a .po job names the chat each entry was posted into', () => {
    test('the entry\'s mark carries the job\'s own chat, and only it', async () => {
        const { chat, other } = install()
        const file = new TextEncoder().encode('msgid "hello"\nmsgstr ""\n\n')
        await postChatFile({ name: 'a.po', data: file }, { chaId: 'char-a', chatId: 'chat-a' } as never)
        expect(chat.message.map(one => one.data)).toEqual(['hello'])
        const named = marks.calls.filter(call => call.chat !== undefined)
        expect(named.length).toBeGreaterThanOrEqual(1)
        expect(named.every(call => call.chat === chat)).toBe(true)
        expect(named.some(call => call.chat === other)).toBe(false)
    })
})

describe('T20 index.svelte: the send settle and the native-reply push name the chat they wrote to', () => {
    async function actualIndex() {
        return await vi.importActual<typeof import('../../process/index.svelte')>('../../process/index.svelte')
    }

    test('settleSendChatCall names the hinted chat for the owner and no chat for the member', async () => {
        const { chat } = install()
        const { settleSendChatCall } = await actualIndex()
        const entry = {
            releaseSpeaker: vi.fn(),
            handle: { end: vi.fn() },
            context: { origin: { chaId: 'char-a', memberChaId: 'char-m' }, hint: { chat } },
        }
        settleSendChatCall(entry as unknown as Parameters<typeof settleSendChatCall>[0])
        expect(marks.calls).toEqual([{ chaId: 'char-a', chat }, { chaId: 'char-m', chat: undefined }])
    })

    test('markNativeReplyPush marks the pushed chat, then notes the push with the count read after the mark', async () => {
        const { chat } = install()
        const { markNativeReplyPush } = await actualIndex()
        markNativeReplyPush({ chaId: 'char-a' } as Parameters<typeof markNativeReplyPush>[0], chat as unknown as Parameters<typeof markNativeReplyPush>[1], 'gen-1')
        expect(marks.calls).toEqual([{ chaId: 'char-a', chat }])
        expect(pushed.calls).toEqual([{ generationId: 'gen-1', chaId: 'char-a', count: 7 }])
    })
})