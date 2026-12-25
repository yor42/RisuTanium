// @vitest-environment jsdom

/**
 * A plugin reload while a send waits in the composer: on an edit handler, on the input trigger, or on anything before
 * the message is appended. Drives the real composer actions, `sendCharacterMessage`,
 * `processScript`, work registry and composer drafts, with handlers that are callbacks of a real `SandboxHost` whose
 * page never answers.
 *
 * A reload is what `loadV3Plugins` does to a running plugin: it raises the counter, removes the registrations and
 * terminates the host. A Stop does the last two only.
 *
 * R = regression reproducer, G = guard.
 */
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { writable } from 'svelte/store'
import type { Database } from '../../storage/database.svelte'

//#region module mocks

const plugin = vi.hoisted(() => ({
    editdisplay: new Set<unknown>(),
    editoutput: new Set<unknown>(),
    editprocess: new Set<unknown>(),
    editinput: new Set<unknown>(),
    chatOutput: new Set<unknown>(),
}))

vi.mock('localforage', () => ({
    default: { createInstance: () => ({ getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}), removeItem: vi.fn(async () => {}) }) },
}))
vi.mock(import('../../stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(0),
        CharEmotion: writable({}),
    } as unknown as typeof import('../../stores.svelte')
})
vi.mock(import('../../storage/database.svelte'), async () => {
    const stores = await import('../../stores.svelte')
    const state = stores.DBState as unknown as { db: { characters?: Array<{ chatPage: number, chats?: unknown[] }> } }
    const getCurrentCharacter = () => state.db.characters?.[0]
    return {
        getDatabase: vi.fn(() => state.db),
        getCurrentCharacter: vi.fn(getCurrentCharacter),
        getCurrentChat: vi.fn(() => getCurrentCharacter()?.chats?.[0]),
    } as unknown as typeof import('../../storage/database.svelte')
})
vi.mock(import('../../process/index.svelte'), () => ({
    doingChat: writable(false),
    sendChat: vi.fn(async () => true),
}) as unknown as typeof import('../../process/index.svelte'))
vi.mock(import('../../util'), () => ({ sleep: vi.fn(async () => {}), selectSingleFile: vi.fn() }) as unknown as typeof import('../../util'))
vi.mock(import('../../alert'), () => ({ alertError: vi.fn(), alertNormal: vi.fn() }) as unknown as typeof import('../../alert'))
vi.mock(import('../../process/prereroll'), () => ({ addRerolls: vi.fn() }) as unknown as typeof import('../../process/prereroll'))
vi.mock(import('../../process/command'), () => ({ processMultiCommand: vi.fn(async () => false) }) as unknown as typeof import('../../process/command'))
vi.mock(import('../../translator/translator'), () => ({
    isExpTranslator: vi.fn(() => false),
    translate: vi.fn(async () => ''),
}) as unknown as typeof import('../../translator/translator'))
vi.mock(import('../../process/coldstorageData'), () => ({ isColdChat: vi.fn(() => false) }) as unknown as typeof import('../../process/coldstorageData'))
vi.mock('../../globalApi.svelte', () => ({ downloadFile: vi.fn() }))
vi.mock('../../parser/parser.svelte', () => ({
    assetRegex: /{{(raw|path|img|image|video|audio|bgm|bgmloop|emotion|asset|video-img|source)::(.+?)}}/g,
    risuChatParser: (data: string) => data,
}))
vi.mock('../../process/modules', () => ({ getModuleAssets: () => [], getModuleRegexScripts: () => [] }))
vi.mock('../../process/memory/hypamemory', () => ({ HypaProcesser: class {} }))
vi.mock('../../process/scriptings', () => ({ runLuaEditTrigger: async (_char: unknown, _mode: string, data: string) => data }))
vi.mock('../../process/triggers', () => ({ runTrigger: vi.fn(async () => null) }))
vi.mock('../plugins.svelte', () => ({ pluginV2: plugin }))
//#endregion

import { SandboxHost } from '../apiV3/factory'
import { notePluginReload, PluginsReloadedError, sendBlockedByReload } from '../pluginReload'
import { send, sendContinue, resetComposerActionsForTests, type ComposerActionsSource } from '../../process/composerActions.svelte'
import * as composerDrafts from '../../process/composerDrafts.svelte'
import { processScript, processScriptFull } from '../../process/scripts'
import { sendChat } from '../../process/index.svelte'
import { runTrigger } from '../../process/triggers'
import { processMultiCommand } from '../../process/command'
import { DBState } from '../../stores.svelte'
import type { EditFunction } from '../plugins.svelte'
import { language } from 'src/lang'

// jsdom has no iframe `sandbox` token list; `SandboxHost.run` only adds tokens to it.
if (!('sandbox' in HTMLIFrameElement.prototype)) {
    Object.defineProperty(HTMLIFrameElement.prototype, 'sandbox', {
        configurable: true,
        get() { return { add() {} } },
    })
}

const source: ComposerActionsSource = { closeMenu: () => {} }
const chat = () => DBState.db.characters[0].chats[0]
const draftKey = { chaId: 'char-1', chatId: 'chat-1' }

beforeEach(() => {
    globalThis.safeStructuredClone = structuredClone
    // jsdom lacks it, and the host tests each posted value against it.
    vi.stubGlobal('ImageBitmap', class {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.mocked(sendChat).mockClear()
    for (const set of Object.values(plugin)) set.clear()
    resetComposerActionsForTests()
    DBState.db = {
        presetRegex: [],
        characters: [{ chaId: 'char-1', type: 'character', name: 'c', chatPage: 0, customscript: [], triggerscript: [], chats: [{ id: 'chat-1', message: [], scriptstate: {}, note: '', localLore: [] }] }],
    } as unknown as Database
})

afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    document.body.innerHTML = ''
})

/** A plugin page that never answers, with the edit handler it handed over. */
async function handler() {
    let kept: EditFunction | undefined
    const host = new SandboxHost({ keep: (callback: EditFunction) => { kept = callback } })
    const container = document.createElement('div')
    document.body.appendChild(container)
    host.run(container, '')
    const win = (container.querySelector('iframe') as HTMLIFrameElement).contentWindow as Window
    const posted: { type?: string }[] = []
    vi.spyOn(win, 'postMessage').mockImplementation(((message: { type?: string }) => {
        posted.push(message)
    }) as unknown as typeof win.postMessage)
    const event = new MessageEvent('message', { data: { type: 'CALL_ROOT', method: 'keep', reqId: 'r1', args: [{ __type: 'CALLBACK_REF', id: 'edit' }] } })
    Object.defineProperty(event, 'source', { value: win })
    window.dispatchEvent(event)
    await vi.waitFor(() => expect(kept).toBeDefined())
    const waiting = () => vi.waitFor(() => expect(posted.some((message) => message.type === 'INVOKE_CALLBACK')).toBe(true))
    return { host, run: kept!, waiting }
}

/** What a plugin change does: the counter rises, the registrations go, the page is torn down. */
function reload(host: SandboxHost) {
    notePluginReload()
    for (const set of Object.values(plugin)) set.clear()
    host.terminate()
}

describe('a reload while a send waits on an edit handler', () => {
    test('R10: editinput: the text goes back to the composer and nothing is appended', async () => {
        const page = await handler()
        plugin.editinput.add(page.run)
        composerDrafts.putBack(draftKey, { messageInput: 'what I typed', messageInputTranslate: '', fileInput: [] })

        const sending = send(source)
        const failed = expect(sending).rejects.toThrow(language.pluginsPage.reloadEndedSend)
        await page.waiting()
        reload(page.host)

        await failed
        expect(chat().message).toEqual([])
        expect(composerDrafts.peek(draftKey).messageInput).toBe('what I typed')
        expect(sendChat).not.toHaveBeenCalled()
    })

    test('R10: editprocess: the request edit ends with the reload error', async () => {
        const page = await handler()
        plugin.editprocess.add(page.run)

        const passing = processScript(DBState.db.characters[0], 'prompt text', 'editprocess')
        const failed = expect(passing).rejects.toBeInstanceOf(PluginsReloadedError)
        await page.waiting()
        reload(page.host)

        await failed
    })

    test('R12: editoutput: the reply is kept', async () => {
        const page = await handler()
        plugin.editoutput.add(page.run)

        const passing = processScriptFull(DBState.db.characters[0], 'the reply', 'editoutput')
        await page.waiting()
        reload(page.host)

        await expect(passing).resolves.toMatchObject({ data: 'the reply' })
    })

    test('G: a Stop of the awaited plugin sends the typed text', async () => {
        const page = await handler()
        plugin.editinput.add(page.run)
        composerDrafts.putBack(draftKey, { messageInput: 'what I typed', messageInputTranslate: '', fileInput: [] })

        const sending = send(source)
        await page.waiting()
        page.host.terminate()

        await sending
        expect(chat().message.map((message) => message.data)).toEqual(['what I typed'])
        expect(composerDrafts.peek(draftKey).messageInput).toBe('')
    })
})

describe('a reload before the message is appended', () => {
    const typed = { messageInput: 'what I typed', messageInputTranslate: 'translated', fileInput: ['file-1'] }

    test('R22: during the input trigger: the text and the files go back and nothing is appended', async () => {
        composerDrafts.putBack(draftKey, { ...typed, fileInput: [...typed.fileInput] })
        let open: () => void = () => {}
        const closed = new Promise<void>((resolve) => { open = resolve })
        let entered = false
        vi.mocked(runTrigger).mockImplementationOnce(async () => {
            entered = true
            await closed
            return null
        })

        const sending = send(source)
        const failed = expect(sending).rejects.toThrow(language.pluginsPage.reloadEndedSend)
        await vi.waitFor(() => expect(entered).toBe(true))
        notePluginReload()
        open()

        await failed
        expect(chat().message).toEqual([])
        expect(composerDrafts.peek(draftKey)).toMatchObject(typed)
        expect(sendChat).not.toHaveBeenCalled()
    })

    test('R22: a group: the text goes back and nothing is appended', async () => {
        ;(DBState.db.characters[0] as unknown as { type: string }).type = 'group'
        composerDrafts.putBack(draftKey, { messageInput: '/not a command', messageInputTranslate: '', fileInput: [] })
        vi.mocked(processMultiCommand).mockImplementationOnce(async () => {
            notePluginReload()
            return false
        })

        await expect(send(source)).rejects.toThrow(language.pluginsPage.reloadEndedSend)

        expect(chat().message).toEqual([])
        expect(composerDrafts.peek(draftKey).messageInput).toBe('/not a command')
        expect(sendChat).not.toHaveBeenCalled()
    })

    test('G: a command line that sends no message is not turned into an error', async () => {
        composerDrafts.putBack(draftKey, { messageInput: '/handled', messageInputTranslate: '', fileInput: [] })
        vi.mocked(processMultiCommand).mockImplementationOnce(async () => {
            notePluginReload()
            return ''
        })

        await send(source)

        expect(chat().message).toEqual([])
        expect(composerDrafts.peek(draftKey).messageInput).toBe('')
        expect(sendChat).not.toHaveBeenCalled()
    })

    test('G: a message sent after the reload is appended and handed on unblocked', async () => {
        notePluginReload()
        composerDrafts.putBack(draftKey, { messageInput: 'later', messageInputTranslate: '', fileInput: [] })

        await send(source)

        expect(chat().message.map((message) => message.data)).toEqual(['later'])
        expect(sendBlockedByReload(vi.mocked(sendChat).mock.calls[0][1]!.signal)).toBe(false)
    })

    test('R22: a Continue that started before the reload is handed on blocked', async () => {
        chat().message.push({ role: 'char', data: 'reply' })
        let blocked: boolean | undefined
        vi.mocked(sendChat).mockImplementationOnce(async (_index, arg) => {
            // The unit of the real `sendChat` inherits the start of the caller's signal; see the reply suite.
            blocked = sendBlockedByReload(arg!.signal)
            return true
        })

        await sendContinue({ ...source, refuseGeneration: () => { notePluginReload(); return false } })

        expect(blocked).toBe(true)
    })
})
