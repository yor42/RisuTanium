// @vitest-environment jsdom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import type { Message } from '../../ts/storage/database.svelte'

const bodyCalls = vi.fn()
const streamCalls = vi.fn()
const startEditCalls = vi.fn()
vi.mock('../ChatScreens/ChatBody.svelte', () => ({ default: (anchor: Comment) => {
    bodyCalls()
    const node = document.createElement('div')
    node.setAttribute('data-part', 'completed-body')
    anchor.before(node)
    return {}
} }))
vi.mock('./StreamingView.svelte', () => ({ default: (anchor: Comment) => {
    streamCalls()
    const node = document.createElement('div')
    node.setAttribute('data-part', 'streaming-body')
    anchor.before(node)
    return {}
} }))
vi.mock('../../ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    const DBState = $state({ db: {} })
    const selIdState = $state({ selId: 0 })
    return { DBState, selIdState, HideIconStore: writable(false) }
})
vi.mock('../ChatScreens/chatSurface.svelte', () => {
    const chatSurface = $state({ rebuildEpoch: 0, closeEpoch: 0 })
    return { chatSurface, isChatSurfaceInstalled: () => false }
})
vi.mock('../../ts/globalApi.svelte', () => ({ aiLawApplies: () => false }))
vi.mock('../../ts/storage/database.svelte', () => ({ getCurrentCharacter: () => null }))
vi.mock('../../ts/parser/parser.svelte', () => ({ ParseMarkdown: async (text: string) => text }))
vi.mock('../../ts/parser/chatML', () => ({}))
vi.mock('../../ts/process/moduleRefList', () => ({ hasModuleStubs: () => false }))
vi.mock('../../ts/process/moduleEnsure', () => ({ ensureCurrentModulesOrAlert: async () => true }))
vi.mock('../../ts/translator/translator', () => ({ getLLMCache: async () => null }))
vi.mock('../../ts/process/ttsModes', () => ({ isTTSVoiceMode: () => false }))
vi.mock('../../ts/process/scripts', () => ({ risuChatParser: (text: string) => text }))
vi.mock('../../ts/process/displayParseOptions', () => ({ buildDisplayParseOptions: () => ({}) }))
vi.mock('../../ts/caughtErrors', () => ({ recordCaughtError: vi.fn() }))
vi.mock('../../ts/alert', () => ({ alertError: vi.fn(), alertRequestData: vi.fn() }))
vi.mock('../../ts/process/messageActions.svelte', () => ({ handleButtonTriggerWithin: vi.fn(), handleFormTriggerWithin: vi.fn(), playMessageTTS: vi.fn() }))
vi.mock('../../ts/process/messageEditorController.svelte', () => ({ createMessageEditorController: () => ({
    editMode: false, editTranslationMode: false, translationViewControlsDisabled: false,
    translationEditControlDisabled: false, originalEditControlDisabled: false,
    startOriginalEdit: startEditCalls,
    dispose: () => {},
}) }))
vi.mock('../ChatScreens/PartialEditController.svelte', () => ({ default: () => ({}) }))
vi.mock('./MessageEditor.svelte', () => ({ default: () => ({}) }))
vi.mock('./TranslationEditor.svelte', () => ({ default: () => ({}) }))
vi.mock('../../ts/characters', () => ({ getCharImage: async () => null }))
vi.mock('../../ts/model/modellist', () => ({ getModelInfo: () => ({ shortName: 'model' }) }))
vi.mock('../../lang', () => ({ language: { messageInterrupted: 'Interrupted', messageReplyRunning: 'Still replying' } }))

import ShellMessage from './ShellMessage.svelte'
import { DBState } from '../../ts/stores.svelte'

const mounted: Array<{ target: HTMLElement, app: ReturnType<typeof ShellMessage> }> = []
afterEach(async () => {
    for (const { target, app } of mounted.splice(0)) { await unmount(app); target.remove() }
    bodyCalls.mockClear()
    streamCalls.mockClear()
    startEditCalls.mockClear()
})

function show(message: Message, streaming: boolean, extra: { replyRunning?: boolean, interrupted?: boolean } = {}) {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const app = mount(ShellMessage, { target, props: { idx: 1, chatId: message.chatId, name: 'Ari', message, streaming, ...extra } })
    mounted.push({ target, app })
    flushSync()
    return target
}

describe('ShellMessage minimal prose row', () => {
    test('completed message is a named article using the completed body', () => {
        const target = show({ role: 'char', data: 'Hello', chatId: 'm' }, false)
        const article = target.querySelector('article[data-part="chat-message"]')
        expect(article?.getAttribute('aria-labelledby')).toBe(article?.querySelector('[data-part="chat-message-meta"] span')?.id)
        expect(target.querySelector('[data-part="completed-body"]')).not.toBeNull()
        expect(streamCalls).not.toHaveBeenCalled()
    })

    test('streaming row uses the streaming view, then an interrupted completed row shows its note', () => {
        const target = show({ role: 'char', data: 'Partial', chatId: 'm', interrupted: true }, true)
        expect(target.querySelector('[data-part="streaming-body"]')).not.toBeNull()
        expect(bodyCalls).not.toHaveBeenCalled()
        expect(target.querySelector('[data-part="chat-message-interrupted"]')).toBeNull()
        const completed = show({ role: 'char', data: 'Partial', chatId: 'n', interrupted: true }, false)
        expect(completed.querySelector('[data-part="chat-message-interrupted"]')?.textContent).toContain('Interrupted')
        expect(completed.querySelector('[data-part="chat-message-interrupted"]')?.hasAttribute('data-kind')).toBe(false)
    })

    test('T24: a reply still running elsewhere shows the running note and not "Interrupted"', () => {
        const target = show({ role: 'char', data: 'Partial', chatId: 'm', interrupted: true }, false, { replyRunning: true, interrupted: false })
        const note = target.querySelector('[data-part="chat-message-interrupted"][data-kind="running"]')
        expect(note?.textContent).toBe('Still replying')
        expect(note?.getAttribute('role')).toBe('status')
        expect(target.textContent).not.toContain('Interrupted')
    })

    test('T24: the running note is absent while the row streams', () => {
        const target = show({ role: 'char', data: 'Partial', chatId: 'm', interrupted: true }, true, { replyRunning: true, interrupted: false })
        expect(target.querySelector('[data-kind="running"]')).toBeNull()
    })
})

describe('ShellMessage click to edit', () => {
    // The row reads the setting inside its click handler, so a flip after the row was built takes effect at the next
    // click. A Settings visit that changes only this setting relies on it: the rows are not rebuilt.
    test('C2 the setting is read at click time: a flip after mount changes the next click', () => {
        DBState.db.clickToEdit = false
        const target = show({ role: 'char', data: 'Hello', chatId: 'm' }, false)
        const body = target.querySelector<HTMLElement>('[data-part="chat-message-body"]')!
        body.click()
        expect(startEditCalls).not.toHaveBeenCalled()

        DBState.db.clickToEdit = true
        body.click()
        expect(startEditCalls).toHaveBeenCalledTimes(1)

        DBState.db.clickToEdit = false
        body.click()
        expect(startEditCalls).toHaveBeenCalledTimes(1)
    })
})
