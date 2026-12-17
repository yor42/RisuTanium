// @vitest-environment jsdom
/**
 * #2170 (regression reproducer): the composer field's height includes its border. A border-box field sized to scrollHeight alone is
 * one border short of its content, so it overflows permanently and shows a scrollbar thumb at its right edge.
 * REAL: ShellComposer. MOCKED: stores, process modules, language, Suggestion. jsdom does no layout, so scrollHeight, offsetParent
 * and the border come from stubs that model a laid-out field.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, test, vi } from 'vitest'
import * as drafts from '../../ts/process/composerDrafts.svelte'
import { resetLocalDraftsForTest } from '../../ts/localDrafts'


const LONG_NAME = 'N'.repeat(60)
const state = $state({ db: {
    characters: [{ chaId: 'c', name: 'Character', chatPage: 0, chats: [{ id: 'chat', message: [], bindedPersona: '' }] }],
    personas: [{ id: 'p1', name: 'Ann' }, { id: 'p2', name: 'Bea' }, { id: 'p3', name: LONG_NAME }],
    selectedPersona: 0,
    sendWithEnter: true, useAutoTranslateInput: false, translator: '', username: 'Ann', longPressToPopupEditor: false,
    useAutoSuggestions: false, subModel: '', autoSuggestClean: false,
} })
const selection = $state({ selId: 0 })
const popup = $state({ value: '', mode: '', language: '', open: false })

vi.mock('../../ts/stores.svelte', () => ({ DBState: state, selIdState: selection, popUpEditorStore: popup }))
vi.mock('../../ts/process/index.svelte', async () => {
    const { writable } = await import('svelte/store')
    return { doingChat: writable(false), chatProcessStage: writable(0) }
})
vi.mock('../../ts/process/composerActions.svelte', () => ({ sendMain: vi.fn(async () => {}), abortChat: vi.fn(), stopComposerWorkIn: vi.fn(), isComposerBusy: () => false, isComposerBusyIn: () => false, isComposerLocked: () => false, isComposerLockedIn: () => false, reroll: vi.fn(), updateInputTransateMessage: vi.fn() }))
vi.mock('../../ts/process/chatOrigin', () => ({ beginWork: vi.fn(), originOf: (owner: { chaId: string }, chat: { id: string }) => ({ chaId: owner.chaId, chatId: chat.id }) }))
vi.mock('../../ts/chatShell/stopDelete.svelte', () => ({ isStopDeletePending: () => false }))
vi.mock('../../ts/process/files/multisend', () => ({ postChatFile: vi.fn(async () => []) }))
vi.mock('../../ts/parser/parser.svelte', () => ({ hasher: (value: string) => value, risuChatParser: (value: string) => value, assetRegex: /{{asset:[^}]+}}/g }))
vi.mock('../../ts/parser/chatML', () => ({ parseChatML: () => [] }))
vi.mock('../ChatScreens/Suggestion.svelte', () => ({ default: () => ({}) }))
vi.mock('../ChatScreens/AssetInput.svelte', () => ({ default: () => ({}) }))
vi.mock('../../lang', () => ({ language: {
    chatShellMessage: 'Message', chatShellMoreActions: 'More actions', chatShellChoosePersona: 'Choose persona',
    asPersona: (name: string) => `as ${name}`, chatShellStop: 'Stop', chatShellSend: 'Send', chatShellSendWaitsForDelete: 'Waiting for the reply to be deleted…',
    chatShellRemoveAttachment: 'Remove attachment', enterKey: 'Enter key', enterMessageForTranslateToEnglish: 'Enter a message to translate',
    chatShellStickers: 'Stickers', chatShellOnThisDevice: 'On this device',
    chatShellEnterAutomatic: 'Automatic', chatShellEnterSend: 'Send', chatShellEnterNewline: 'New line', postFile: 'Post File',
} }))

let app: ReturnType<typeof mount> | null = null
let target: HTMLElement | null = null
afterEach(async () => {
    if (app) await unmount(app)
    target?.remove()
    app = null; target = null
    resetLocalDraftsForTest()
    drafts.resetComposerDraftsForTests()
    state.db.characters[0].chats[0].bindedPersona = ''
    state.db.useAutoSuggestions = false
    state.db.useAutoTranslateInput = false
    state.db.translator = ''
})

async function show(): Promise<HTMLElement> {
    const { default: ShellComposer } = await import('./ShellComposer.svelte')
    target = document.createElement('div')
    document.body.appendChild(target)
    app = mount(ShellComposer, { target, props: { onplus: vi.fn(), onpersona: vi.fn(), personaexpanded: false } })
    flushSync()
    return target
}

describe('ShellComposer auto-grow', () => {
    test('#2170: the fitted height adds the field border to the content height', async () => {
        vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockReturnValue(document.body)
        vi.spyOn(HTMLTextAreaElement.prototype, 'scrollHeight', 'get').mockReturnValue(44)
        const origComputed = window.getComputedStyle.bind(window)
        vi.spyOn(window, 'getComputedStyle').mockImplementation((element: Element, pseudo?: string | null) => {
            const style = origComputed(element, pseudo)
            if (element.getAttribute('data-part') !== 'chat-composer-input') return style
            return new Proxy(style, { get: (base, key) => key === 'borderTopWidth' || key === 'borderBottomWidth' ? '1px' : Reflect.get(base, key) })
        })
        try {
            const node = await show()
            const field = node.querySelector<HTMLTextAreaElement>('[data-part="chat-composer-input"]')!
            state.db.username = 'Ann'
            flushSync()
            expect(field.style.height).toBe('46px')
        } finally {
            vi.restoreAllMocks()
        }
    })
})
