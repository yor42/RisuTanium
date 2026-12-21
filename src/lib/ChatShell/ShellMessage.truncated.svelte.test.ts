// @vitest-environment jsdom
/**
 * The truncated note row of the shell message: shown on a finished reply whose generationInfo says it was cut off at the
 * token limit, hidden while the row streams. The module set is that of `ShellMessage.svelte.test.ts`.
 */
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
vi.mock('../../lang', () => ({ language: { messageInterrupted: 'Interrupted', messageReplyRunning: 'Still replying', truncated: 'Truncated', truncatedMessage: 'Cut off at the token limit' } }))

import ShellMessage from './ShellMessage.svelte'
import { DBState } from '../../ts/stores.svelte'

const mounted: Array<{ target: HTMLElement, app: ReturnType<typeof ShellMessage> }> = []
afterEach(async () => {
    for (const { target, app } of mounted.splice(0)) { await unmount(app); target.remove() }
    bodyCalls.mockClear()
    streamCalls.mockClear()
    startEditCalls.mockClear()
})

function show(message: Message, streaming: boolean, extra: { messageGenerationInfo?: Message['generationInfo'] } = {}) {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const app = mount(ShellMessage, { target, props: { idx: 1, chatId: message.chatId, name: 'Ari', message, streaming, ...extra } })
    mounted.push({ target, app })
    flushSync()
    return target
}


const noteOf = (target: HTMLElement) => target.querySelector('[data-part="chat-message-truncated"]')

describe('ShellMessage truncated note', () => {
    test('a finished reply cut off at the token limit shows the note with the full sentence', () => {
        const target = show({ role: 'char', data: 'Cut', chatId: 'm', generationInfo: { model: 'm', truncated: true, stopReason: 'length' } }, false)
        expect(noteOf(target)?.textContent).toBe('Cut off at the token limit')
        expect(noteOf(target)?.getAttribute('role')).toBe('note')
    })

    test('the note follows the generationInfo passed beside the message', () => {
        const target = show({ role: 'char', data: 'Cut', chatId: 'm' }, false, { messageGenerationInfo: { model: 'm', truncated: true } })
        expect(noteOf(target)).not.toBeNull()
    })

    test('the note is hidden while the row streams', () => {
        const target = show({ role: 'char', data: 'Cut', chatId: 'm', generationInfo: { model: 'm', truncated: true } }, true)
        expect(noteOf(target)).toBeNull()
    })

    test('a finished reply, or one with no recorded reason, shows no note', () => {
        expect(noteOf(show({ role: 'char', data: 'Done', chatId: 'a', generationInfo: { model: 'm', truncated: false, stopReason: 'stop' } }, false))).toBeNull()
        expect(noteOf(show({ role: 'char', data: 'Old', chatId: 'b', generationInfo: { model: 'm' } }, false))).toBeNull()
        expect(noteOf(show({ role: 'char', data: 'Plain', chatId: 'c' }, false))).toBeNull()
    })
})
