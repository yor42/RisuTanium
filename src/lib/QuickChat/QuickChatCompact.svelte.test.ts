// @vitest-environment jsdom

/**
 * The Quick Chat compact layer: the composer keys, Send and Stop, plain-text turns, the held Utility questions, the slash
 * note, the shared draft and the part names it renders. NEW RULE rows are DESIGNED, NOT DEMONSTRATED against the
 * pre-change base: each is proven by a scratch mutant that removes the one rule. A `guard:` row passes with or without it.
 *
 * REAL: the layer, the Utility screen, the conversation engine and run registry. MOCKED: the model request, the
 * desktop-transport probe, the confirm dialog and `DBState` (a `$state` object, as the page holds it).
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

const h = vi.hoisted(() => ({
    request: vi.fn(),
    confirm: vi.fn(async (_message: string) => true),
}))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock(import('src/ts/globalApi.svelte'), async (importOriginal) => ({ ...(await importOriginal()), downloadFile: vi.fn(), getFileSrc: async (key: string) => `data:image/png;base64,${key.slice(7, 11)}` }) as unknown as typeof import('src/ts/globalApi.svelte'))
vi.mock('../Utility/assistantImageStill', () => ({ drawStillFrame: async () => true }))
vi.mock('src/ts/storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/storage/tauriByteTransport')>()),
    isDesktopTransport: () => true,
}))
vi.mock('src/ts/process/request/request', () => ({ requestChatDataMain: h.request }))
vi.mock('src/ts/alert', () => ({ alertConfirm: h.confirm }))
vi.mock('src/ts/model/modellist', async () => {
    const types = await import('src/ts/model/types')
    return { LLMFormat: types.LLMFormat, getModelInfo: (id: string) => ({ id, format: types.LLMFormat.OpenAICompatible }), isResolvedModelId: () => true }
})
vi.mock('../UI/ModelList.svelte', () => ({ default: (_anchor: unknown) => {} }))

import { language } from 'src/lang'
import { toolCallStartOf, type ToolLoopState } from 'src/ts/process/request/toolLoop'
import { TOOL_ROUND_KEY } from 'src/ts/process/request/finishReason'
import { assistantStatusLabel } from 'src/ts/manager/assistantImageText'
import { QUICK_CHAT_COMPACT_PARTS } from 'src/ts/themePack/areaParts'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { resetConversationWriter } from 'src/ts/process/utility/conversations/conversationStore'
import { newUtilityConversation, setUtilityAssistant, setUtilityMode, utilityConversation, utilitySelection } from 'src/ts/process/utility/utilityConversation.svelte'
import { heldUtilityPrompts } from 'src/ts/process/utility/utilityPromptHost'
import { DBState } from 'src/ts/stores.svelte'
import { hasLocalDrafts, resetLocalDraftsForTest } from 'src/ts/localDrafts'
import UtilityScreen from '../Utility/UtilityScreen.svelte'
import { utilityDraft } from '../Utility/utilityDraft.svelte'
import QuickChatCompact from './QuickChatCompact.svelte'

const mounted: Array<{ instance: object, target: HTMLElement }> = []
const onclose = vi.fn()
const onopenfull = vi.fn()

function open(): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const instance = mount(QuickChatCompact, { target, props: { onclose, onopenfull } })
    mounted.push({ instance, target })
    flushSync()
    return target
}

function openScreen(): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const instance = mount(UtilityScreen as never, { target, props: {} })
    mounted.push({ instance, target })
    flushSync()
    return target
}

const input = (root: HTMLElement) => root.querySelector<HTMLTextAreaElement>('[data-part="quick-chat-compact-input"]')!
const buttonWithText = (root: HTMLElement, text: string) => Array.from(root.querySelectorAll('button')).find((button) => button.textContent?.trim() === text)

function type(root: HTMLElement, text: string): void {
    const field = input(root)
    field.value = text
    field.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
}

function key(field: HTMLElement, init: KeyboardEventInit): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
    field.dispatchEvent(event)
    flushSync()
    return event
}

const IMAGE = `assets/${'7'.repeat(64)}.gif`
const PRESET = { id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o', persona: 'Voice.' }

beforeEach(async () => {
    h.request.mockReset()
    h.request.mockResolvedValue({ type: 'success', result: 'reply' })
    h.confirm.mockReset()
    h.confirm.mockResolvedValue(true)
    onclose.mockReset()
    onopenfull.mockReset()
    resetPageStorageModeForTests()
    resetConversationWriter()
    DBState.db = {
        hideAllImages: false,
        taskPresets: [PRESET],
        utilityWorkspaces: [],
        utilityAssistants: [{ v: 1, id: 'a1', presetId: 'p1', name: 'Scribe' }],
        customAPIFormat: 0,
        useInstructPrompt: false,
        visibleModes: ['rp', 'hybrid', 'utility'],
        hideUnusedModes: false,
    } as never
    setPageStorageMode({ kind: 'store2' })
    utilityConversation.mode = 'utility'
    await newUtilityConversation(async () => true)
    setUtilityMode('hybrid')
    utilitySelection.presetId = 'p1'
    utilityDraft.text = ''
    resetLocalDraftsForTest()
})

afterEach(async () => {
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
        target.remove()
    }
    utilityConversation.mode = 'utility'
    resetPageStorageModeForTests()
})

describe('the compact composer keys', () => {
    test('C1: Enter sends once; Shift+Enter, Ctrl+Enter, a composing Enter and keyCode 229 do not', async () => {
        const root = open()
        type(root, 'hello')
        for (const init of [{ shiftKey: true }, { ctrlKey: true }, { isComposing: true }, { keyCode: 229 }]) {
            const event = key(input(root), { key: 'Enter', ...init })
            expect(event.defaultPrevented, JSON.stringify(init)).toBe(false)
        }
        expect(h.request).not.toHaveBeenCalled()
        const event = key(input(root), { key: 'Enter' })
        expect(event.defaultPrevented).toBe(true)
        await vi.waitFor(() => expect(h.request).toHaveBeenCalledTimes(1))
        expect(utilityConversation.turns[0]).toMatchObject({ role: 'user', content: 'hello' })
        expect(utilityDraft.text).toBe('')
    })

    test('an empty draft is not sent', () => {
        const root = open()
        key(input(root), { key: 'Enter' })
        expect(h.request).not.toHaveBeenCalled()
    })

    test('C6: a slash line is not sent, stays in the field and shows the note', () => {
        const root = open()
        type(root, '/compact')
        key(input(root), { key: 'Enter' })
        expect(h.request).not.toHaveBeenCalled()
        expect(utilityDraft.text).toBe('/compact')
        expect(input(root).value).toBe('/compact')
        expect(root.querySelector('[data-testid="quick-chat-compact-notice"]')?.textContent).toBe(language.quickChatCommandsInFull)
    })

    test('a refused send keeps the typed text and shows the reason', async () => {
        const root = open()
        utilitySelection.presetId = 'gone'
        type(root, 'hello')
        key(input(root), { key: 'Enter' })
        await vi.waitFor(() => expect(root.querySelector('[data-testid="quick-chat-compact-notice"]')).not.toBeNull())
        expect(utilityDraft.text).toBe('hello')
    })
})

describe('Send, Stop and the turns', () => {
    test('C3: Stop shows while a run is live and ends that run', async () => {
        h.request.mockImplementation((_arg: unknown, _kind: string, signal: AbortSignal) => new Promise((resolve) => {
            signal.addEventListener('abort', () => resolve({ type: 'success', result: 'partial' }))
        }))
        const root = open()
        type(root, 'hello')
        expect(buttonWithText(root, language.utility.send)).toBeDefined()
        key(input(root), { key: 'Enter' })
        await vi.waitFor(() => expect(utilityConversation.runId).not.toBeNull())
        flushSync()
        expect(buttonWithText(root, language.utility.send)).toBeUndefined()
        buttonWithText(root, language.utility.stop)!.click()
        await vi.waitFor(() => expect(utilityConversation.runId).toBeNull())
        expect(utilityConversation.turns[utilityConversation.turns.length - 1].state).toBe('stopped')
    })

    test('C4: reply text is shown as text, never parsed; the assistant name is shown', () => {
        utilityConversation.turns = [
            { role: 'user', content: 'hi' },
            { role: 'assistant', content: '<b>x</b><img src=x onerror=alert(1)>', state: 'done' },
        ]
        expect(setUtilityAssistant('a1')).toBe(false)
        const root = open()
        const texts = Array.from(root.querySelectorAll('[data-testid="quick-chat-turn-text"]'))
        expect(texts[1].textContent).toBe('<b>x</b><img src=x onerror=alert(1)>')
        expect(texts[1].querySelector('b, img')).toBeNull()
        expect(root.querySelector('[data-testid="quick-chat-compact-assistant"]')?.textContent).toBe(language.utility.titleHybrid)
    })

    test('the bound assistant name is the heading', () => {
        expect(setUtilityAssistant('a1')).toBe(true)
        const root = open()
        expect(root.querySelector('[data-testid="quick-chat-compact-assistant"]')?.textContent).toBe('Scribe')
    })

    test('only the latest ten turns show', () => {
        utilityConversation.turns = Array.from({ length: 14 }, (_, i) => ({ role: i % 2 === 0 ? 'user' : 'assistant', content: `t${i}`, state: i % 2 === 0 ? undefined : 'done' }) as never)
        const root = open()
        const texts = Array.from(root.querySelectorAll('[data-testid="quick-chat-turn-text"]')).map((node) => node.textContent)
        expect(texts).toHaveLength(10)
        expect(texts[0]).toBe('t4')
        expect(texts[9]).toBe('t13')
    })

    test('the close and Open full chat controls call back', () => {
        const root = open()
        root.querySelector<HTMLButtonElement>('[data-testid="quick-chat-compact-close"]')!.click()
        buttonWithText(root, language.quickChatOpenFull)!.click()
        expect(onclose).toHaveBeenCalledTimes(1)
        expect(onopenfull).toHaveBeenCalledTimes(1)
    })
})

describe('the chibi', () => {
    async function openWithChibi(): Promise<HTMLElement> {
        DBState.db.utilityAssistants = [{ v: 1, id: 'a1', presetId: 'p1', name: 'Scribe', states: { idle: IMAGE } }] as never
        expect(setUtilityAssistant('a1')).toBe(true)
        const root = open()
        await vi.waitFor(() => expect(root.querySelector('[data-testid="quick-chat-compact-chibi"] img')).not.toBeNull())
        return root
    }

    test('A9: the chibi shows the status image, is not a control and takes no pointer events', async () => {
        const root = await openWithChibi()
        const chibi = root.querySelector<HTMLElement>('[data-testid="quick-chat-compact-chibi"]')!
        expect(chibi.getAttribute('data-part')).toBe('quick-chat-compact-chibi')
        expect(chibi.className).toContain('pointer-events-none')
        expect(chibi.tagName).not.toBe('BUTTON')
        expect(chibi.closest('button')).toBeNull()
        expect(chibi.querySelector('button, a, input')).toBeNull()
        expect(chibi.querySelector('[role="img"]')?.getAttribute('aria-label')).toBe(language.utility.manager.images.status.idle)
    })

    test('A9: the close button stays the header\'s last control, after the chibi, and keeps its 44 px target', async () => {
        const root = await openWithChibi()
        const header = root.querySelector<HTMLElement>('[data-testid="quick-chat-compact-header"]')!
        const close = root.querySelector<HTMLElement>('[data-testid="quick-chat-compact-close"]')!
        const chibi = root.querySelector<HTMLElement>('[data-testid="quick-chat-compact-chibi"]')!
        expect(chibi.compareDocumentPosition(close) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
        expect(chibi.contains(close)).toBe(false)
        expect(close.className).toContain('min-h-11')
        expect(close.className).toContain('min-w-11')
        const group = close.parentElement!
        expect(group.parentElement).toBe(header)
        expect(header.lastElementChild).toBe(group)
        expect(group.lastElementChild).toBe(close)
    })

    test('an assistant with no image has no chibi part', () => {
        const bare = open()
        expect(bare.querySelector('[data-part="quick-chat-compact-chibi"]')).toBeNull()
    })
})
describe('the layer itself', () => {
    test('C5: the Utility questions are held while the layer is mounted and released after', async () => {
        expect(heldUtilityPrompts()).toBeNull()
        const target = document.createElement('div')
        document.body.appendChild(target)
        const instance = mount(QuickChatCompact, { target, props: { onclose, onopenfull } })
        flushSync()
        expect(heldUtilityPrompts()).not.toBeNull()
        await unmount(instance)
        target.remove()
        expect(heldUtilityPrompts()).toBeNull()
    })

    test('guard: the root is a modal dialog that can take focus, and the rendered part names are the census', async () => {
        DBState.db.utilityAssistants = [{ v: 1, id: 'a1', presetId: 'p1', name: 'Scribe', states: { idle: IMAGE } }] as never
        expect(setUtilityAssistant('a1')).toBe(true)
        const root = open()
        await vi.waitFor(() => expect(root.querySelector('[data-part="quick-chat-compact-chibi"]')).not.toBeNull())
        const dialog = root.querySelector<HTMLElement>('[data-part="quick-chat-compact"]')!
        expect(dialog.getAttribute('role')).toBe('dialog')
        expect(dialog.getAttribute('aria-modal')).toBe('true')
        expect(dialog.getAttribute('tabindex')).toBe('-1')
        const parts = new Set(Array.from(root.querySelectorAll('[data-part]')).map((node) => node.getAttribute('data-part')!))
        expect(parts).toEqual(new Set(QUICK_CHAT_COMPACT_PARTS))
    })

    test('guard: the root takes the pattern layer z-index so chain sheets left open underneath do not cover it', () => {
        const root = open()
        const dialog = root.querySelector<HTMLElement>('[data-part="quick-chat-compact"]')!
        expect(dialog.style.zIndex).toBe('var(--pattern-z-layer)')
        expect(dialog.className).not.toMatch(/(^|\s)z-\d+(\s|$)/)
    })

    test('unsent text is a local draft while the layer holds any, and it is released when emptied or unmounted', async () => {
        const target = document.createElement('div')
        document.body.appendChild(target)
        const instance = mount(QuickChatCompact, { target, props: { onclose, onopenfull } })
        flushSync()
        expect(hasLocalDrafts()).toBe(false)
        type(target, 'unsent')
        expect(hasLocalDrafts()).toBe(true)
        type(target, '')
        expect(hasLocalDrafts()).toBe(false)
        type(target, 'again')
        expect(hasLocalDrafts()).toBe(true)
        await unmount(instance)
        target.remove()
        expect(hasLocalDrafts()).toBe(false)
    })
    test('C7: the compact and the full composer share one draft, and the full composer still inserts a newline on Enter', () => {
        const compact = open()
        type(compact, 'carried over')
        const full = openScreen()
        const field = full.querySelector<HTMLTextAreaElement>('[data-testid="utility-input"]')!
        expect(field.value).toBe('carried over')
        const event = key(field, { key: 'Enter' })
        expect(event.defaultPrevented).toBe(false)
        expect(h.request).not.toHaveBeenCalled()
    })
})

/** A streamed reply the test writes itself; `loop` is the request's tool loop. A marked chunk says a tool round is running. */
function writtenReply() {
    let controller!: ReadableStreamDefaultController<Record<string, string>>
    let loop: ToolLoopState | undefined
    const stream = new ReadableStream<Record<string, string>>({ start(c) { controller = c } })
    h.request.mockImplementation(async (arg: { toolLoop?: ToolLoopState }) => {
        loop = arg.toolLoop
        return { type: 'streaming', result: stream }
    })
    return {
        push: (content: string, marked = false) => controller.enqueue(marked ? { '0': content, [TOOL_ROUND_KEY]: '1' } : { '0': content }),
        close: () => controller.close(),
        loop: () => loop,
    }
}

describe('the tool line', () => {
    test('T34 (RR) Quick Chat: the line stands below the text while a tool is used and while the model is waited for', async () => {
        const reply = writtenReply()
        const root = open()
        type(root, 'go')
        key(input(root), { key: 'Enter' })
        const card = () => Array.from(root.querySelectorAll('[data-testid="quick-chat-turn-text"]')).at(-1)!.parentElement!.textContent ?? ''
        reply.push('Answer.')
        await vi.waitFor(() => expect(utilityConversation.turns.at(-1)?.content).toBe('Answer.'))
        flushSync()
        expect(card()).not.toContain(assistantStatusLabel('working'))
        expect(card()).not.toContain(language.utility.waiting)

        const endCall = toolCallStartOf(reply.loop())
        flushSync()
        expect(card()).toContain(assistantStatusLabel('working'))
        expect(card().indexOf(assistantStatusLabel('working'))).toBeGreaterThan(card().indexOf('Answer.'))

        endCall()
        reply.push('Answer.', true)
        await vi.waitFor(() => { flushSync(); expect(card()).toContain(language.utility.waiting) })
        expect(card()).not.toContain(assistantStatusLabel('working'))

        reply.push('Answer. More.')
        await vi.waitFor(() => { flushSync(); expect(card()).toContain('More.') })
        expect(card()).not.toContain(language.utility.waiting)
        expect(card()).not.toContain(assistantStatusLabel('working'))

        reply.close()
        await vi.waitFor(() => expect(utilityConversation.runId).toBeNull())
    })
})

describe('the tool line scrolls into view', () => {
    test('T43 (RR) a call that starts without new text keeps the list at its end', async () => {
        const reply = writtenReply()
        const root = open()
        type(root, 'go')
        key(input(root), { key: 'Enter' })
        reply.push('Answer.')
        await vi.waitFor(() => expect(utilityConversation.turns.at(-1)?.content).toBe('Answer.'))
        flushSync()
        const list = root.querySelector<HTMLElement>('[data-testid="quick-chat-compact-turns"]')!
        Object.defineProperty(list, 'scrollHeight', { configurable: true, get: () => 500 })
        Object.defineProperty(list, 'scrollTop', { configurable: true, writable: true, value: 0 })

        const endCall = toolCallStartOf(reply.loop())
        flushSync()
        expect(list.scrollTop).toBe(500)

        endCall()
        reply.close()
        await vi.waitFor(() => expect(utilityConversation.runId).toBeNull())
    })
})
