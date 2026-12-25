// @vitest-environment jsdom

/**
 * A send waiting on the `editinput` handler of a plugin whose host is terminated, which is what "Stop for this
 * session" does. Drives the real `sendCharacterMessage`, `processScript` and `chatOrigin`, with a handler made by a
 * real `SandboxHost` whose page never answers.
 *
 * R = regression reproducer: the send never finishes on the base.
 */
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { writable } from 'svelte/store'
import type { character, Chat } from '../../storage/database.svelte'

const h = vi.hoisted(() => ({ db: {} as Record<string, unknown> }))

vi.mock('../../stores.svelte', () => ({
    DBState: { get db() { return h.db } },
    CharEmotion: writable({}),
    selectedCharID: writable(0),
}))
vi.mock('../../storage/database.svelte', () => ({
    getDatabase: () => h.db,
    getCurrentCharacter: () => ({ type: 'simple' }),
    getCurrentChat: () => ({}),
}))
vi.mock('../../globalApi.svelte', () => ({ downloadFile: vi.fn() }))
vi.mock('../../alert', () => ({ alertError: vi.fn(), alertNormal: vi.fn() }))
vi.mock('../../util', () => ({ selectSingleFile: vi.fn() }))
vi.mock('../../parser/parser.svelte', () => ({
    assetRegex: /{{(raw|path|img|image|video|audio|bgm|bgmloop|emotion|asset|video-img|source)::(.+?)}}/g,
    risuChatParser: (data: string) => data,
}))
vi.mock('../../process/modules', () => ({
    getModuleAssets: () => [],
    getModuleRegexScripts: () => [],
}))
vi.mock('../../process/memory/hypamemory', () => ({ HypaProcesser: class {} }))
vi.mock('../../process/scriptings', () => ({
    runLuaEditTrigger: async (_char: unknown, _mode: string, data: string) => data,
}))
vi.mock('../../process/triggers', () => ({ runTrigger: vi.fn(async () => null) }))
vi.mock('../plugins.svelte', () => ({
    pluginV2: {
        editdisplay: new Set(),
        editoutput: new Set(),
        editprocess: new Set(),
        editinput: new Set(),
        chatOutput: new Set(),
    },
}))

import { SandboxHost } from '../apiV3/factory'
import { pluginV2 } from '../plugins.svelte'
import type { EditFunction } from '../plugins.svelte'
import { beginWork } from '../../process/chatOrigin'
import { sendCharacterMessage } from '../../process/sendCharacterMessage'

// jsdom has no iframe `sandbox` token list; `SandboxHost.run` only adds tokens to it.
if (!('sandbox' in HTMLIFrameElement.prototype)) {
    Object.defineProperty(HTMLIFrameElement.prototype, 'sandbox', {
        configurable: true,
        get() { return { add() {} } },
    })
}

beforeEach(() => {
    // jsdom lacks it, and the host tests each posted value against it.
    vi.stubGlobal('ImageBitmap', class {})
})

afterEach(() => {
    vi.unstubAllGlobals()
    pluginV2.editinput.clear()
    document.body.innerHTML = ''
    vi.restoreAllMocks()
})

describe('a send waiting on a stopped plugin', () => {
    test('R4: the message is appended with the text the user typed', async () => {
        let handler: EditFunction | undefined
        const host = new SandboxHost({ keep: (callback: EditFunction) => { handler = callback } })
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
        await vi.waitFor(() => expect(handler).toBeDefined())
        pluginV2.editinput.add(handler!)

        const chat = { id: 'chat-1', message: [] as { data: string }[], scriptstate: {}, note: '', localLore: [] }
        const char = { chaId: 'char-1', type: 'character', name: 'c', chatPage: 0, chats: [chat], customscript: [], triggerscript: [] }
        h.db = { characters: [char], presetRegex: [] }
        const workHandle = beginWork(char as unknown as character, chat as unknown as Chat)!

        const sending = sendCharacterMessage(workHandle, char as unknown as character, chat as unknown as Chat, 'what I typed', new AbortController().signal, () => {})
        await vi.waitFor(() => expect(posted.some((message) => message.type === 'INVOKE_CALLBACK')).toBe(true))
        expect(chat.message).toHaveLength(0)
        host.terminate()

        await expect(sending).resolves.toBe(true)
        workHandle.end()
        expect(chat.message.map((message) => message.data)).toEqual(['what I typed'])
    })
})
