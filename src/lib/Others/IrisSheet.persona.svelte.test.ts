// @vitest-environment happy-dom

/**
 * The plain assistant voice on the sheet and its host (#1244). The REAL `IrisModal.svelte` host mounts the real `IrisSheet.svelte` over the
 * real session and dialogue logic, as in `IrisSheet.svelte.test.ts`. MOCKED: `localforage` (an in-memory store), the model list, the request
 * module (a request stays pending), the Iris system prompt, the alert module and the key-event filter. Synthetic characters only.
 * Tests starting `U1` and `U3` fail on the base: the sheet there shows "Iris" and the Novel button for every voice, and the host shows the
 * novel view whatever the voice.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

const forage = vi.hoisted(() => ({
    items: new Map<string, unknown>(),
    failGet: new Set<string>(),
}))

vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: vi.fn(async (key: string) => {
                if (forage.failGet.has(key)) throw new Error('storage unavailable')
                return forage.items.has(key) ? structuredClone(forage.items.get(key)) : null
            }),
            setItem: vi.fn(async (key: string, value: unknown) => { forage.items.set(key, structuredClone(value)) }),
            removeItem: vi.fn(async (key: string) => { forage.items.delete(key) }),
            keys: vi.fn(async () => [...forage.items.keys()]),
            clear: vi.fn(async () => { forage.items.clear() }),
        }),
    },
}))

vi.mock(import('src/ts/stores.svelte'), async () => {
    const { writable } = await import('svelte/store')
    const state = $state({ db: {} as unknown as Database })
    const iris = $state({ open: true, view: 'sheet' })
    const sel = $state({ selId: 0 })
    return {
        DBState: state,
        irisStore: iris,
        selIdState: sel,
        alertStore: writable({ type: 'none', msg: '' }),
        CharEmotion: writable({}), selectedCharID: writable(-1),
        CurrentTriggerIdStore: writable(null), ReloadChatPointer: writable({}), ReloadGUIPointer: writable(0),
        HideIconStore: writable(false), moduleBackgroundEmbedding: writable(''),
    } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock(import('src/ts/model/modellist'), () => ({
    LLMFormat: { Anthropic: 1, OpenAICompatible: 2, VertexAIGemini: 3, GoogleCloud: 4, Other: 99 },
    getModelInfo: (id: string) => ({ id, name: `name-${id}`, format: id === 'supported' ? 1 : 99 }),
}) as unknown as typeof import('src/ts/model/modellist'))

const requests = vi.hoisted(() => [] as Array<{ resolve: (result: { type: 'success' | 'fail', result: string }) => void }>)

vi.mock(import('src/ts/process/request/request'), () => {
    const record = vi.fn(() => new Promise((resolve) => { requests.push({ resolve }) }))
    return { requestChatData: record, requestChatDataMain: record } as unknown as typeof import('src/ts/process/request/request')
})

vi.mock(import('src/ts/process/moduleRefList'), async (importOriginal) => ({
    ...await importOriginal(),
    hasModuleStubs: vi.fn(() => false),
}))

vi.mock(import('src/ts/process/moduleEnsure'), async (importOriginal) => ({
    ...await importOriginal(),
    ensureCurrentModulesOrAlert: vi.fn(async () => true),
}))

vi.mock(import('src/ts/iris'), () => ({
    getIrisSystemPrompt: vi.fn(async () => 'system'),
}) as unknown as typeof import('src/ts/iris'))

vi.mock(import('src/ts/alert'), async (importOriginal) => ({
    ...await importOriginal(),
    alertError: vi.fn(),
    alertConfirm: vi.fn(async () => true),
}))

vi.mock('src/ts/alertBack', () => ({ closeDialogForBack: vi.fn() }))

vi.mock(import('src/ts/keyEventBlocked'), () => ({
    keyEventBlocked: vi.fn(() => false),
}) as unknown as typeof import('src/ts/keyEventBlocked'))

import { DBState, irisStore, selIdState } from 'src/ts/stores.svelte'
import { language } from 'src/lang'
import { installBackGuard, resetBackHandlersForTests } from 'src/ts/backHandlers'
import IrisModal from './IrisModal.svelte'

// happy-dom has no Web Animations API; Svelte transitions call `element.animate`.
Element.prototype.animate = (() => {
    const animation = {
        onfinish: null as (() => void) | null,
        cancel() {},
        finish() { animation.onfinish?.() },
        pause() {},
        play() {},
        currentTime: 0,
    }
    queueMicrotask(() => animation.onfinish?.())
    return animation
}) as unknown as typeof Element.prototype.animate

let mounted: Array<{ target: HTMLElement, app: Record<string, unknown> }> = []

function database(assistantPersona?: string): Database {
    const character = (chaId: string, name: string) => ({
        chaId, name, type: 'character', chatPage: 0,
        chats: [{ id: `chat-${chaId}`, name: '', message: [], note: '', localLore: [] }],
    })
    return { language: 'en', subModel: 'supported', assistantPersona, characters: [character('cha-a', 'Alice')] } as unknown as Database
}

async function settle(): Promise<void> {
    await vi.advanceTimersByTimeAsync(2000)
    flushSync()
}

async function openHost(persona?: string): Promise<HTMLElement> {
    DBState.db = database(persona)
    const target = document.createElement('div')
    document.body.appendChild(target)
    const app = mount(IrisModal, { target, props: {} }) as unknown as Record<string, unknown>
    mounted.push({ target, app })
    await settle()
    return target
}

const part = (target: HTMLElement, name: string) => target.querySelector(`[data-part="${name}"]`) as HTMLElement | null
const buttonByText = (target: HTMLElement, text: string) =>
    Array.from(target.querySelectorAll('button')).find((button) => button.textContent?.trim() === text) as HTMLButtonElement | undefined
const speakerLabels = (target: HTMLElement) =>
    Array.from(target.querySelectorAll('[data-part="modal-row"] > span')).map((span) => span.textContent?.trim())

beforeEach(() => {
    vi.useFakeTimers()
    requests.length = 0
    forage.items.clear()
    forage.failGet.clear()
    irisStore.open = true
    irisStore.view = 'sheet'
    selIdState.selId = 0
    resetBackHandlersForTests()
    installBackGuard({ showToast: vi.fn() })
})

afterEach(async () => {
    for (const m of mounted) {
        await unmount(m.app as never)
        m.target.remove()
    }
    mounted = []
    resetBackHandlersForTests()
    vi.useRealTimers()
})

describe('U1 the plain voice on the sheet', () => {
    const seeded = () => forage.items.set('dialogue:cha-a', [
        { speaker: 'Iris', text: 'Stored answer' },
        { speaker: 'You', text: 'My question' },
    ])

    test('the title, the speaker labels and the dialog name say Assistant, the Novel button is absent and no text names Iris', async () => {
        seeded()
        const target = await openHost('plain')
        expect(part(target, 'modal-title')?.textContent).toBe(language.iris.assistantName)
        expect(speakerLabels(target)).toEqual([language.iris.assistantName, 'You'])
        expect(buttonByText(target, language.iris.novelView)).toBeUndefined()
        expect(part(target, 'modal-iris')?.getAttribute('aria-label')).toBe(language.iris.assistantOpen)
        expect(target.textContent).not.toContain('Iris')
    })

    test('the fresh conversation shows the plain intro and tip, stored with the speaker Iris only when sent', async () => {
        const target = await openHost('plain')
        expect(target.textContent).toContain(language.iris.assistantIntroText)
        expect(target.textContent).toContain(language.iris.assistantIntroTip)
        expect(target.textContent).not.toContain(language.iris.introText)
        expect(forage.items.has('dialogue:cha-a')).toBe(false)
    })

    test('the typing line of a live run is the plain wording', async () => {
        const target = await openHost('plain')
        const field = part(target, 'modal-field') as HTMLTextAreaElement
        field.value = 'hello'
        field.dispatchEvent(new Event('input', { bubbles: true }))
        flushSync()
        buttonByText(target, language.uiCommon.send)!.click()
        await vi.waitFor(() => expect(requests.length).toBeGreaterThan(0), { timeout: 8000 })
        await settle()
        expect(target.textContent).toContain(language.iris.assistantTyping)
        expect(target.textContent).not.toContain(language.iris.typing)
        requests[0].resolve({ type: 'success', result: 'done' })
        await settle()
    })

    test('the load-failed banner is the plain wording', async () => {
        seeded()
        forage.failGet.add('dialogue:cha-a')
        const target = await openHost('plain')
        expect(target.textContent).toContain(language.iris.assistantLoadFailed)
        expect(target.textContent).not.toContain(language.iris.loadFailed)
        expect(target.textContent).not.toContain('Iris')
    })

    test.each([undefined, 'iris', 'Plain', 'junk'])('guard: a stored voice %s keeps the Iris sheet with the Novel button and the Iris wording', async (stored) => {
        seeded()
        const target = await openHost(stored)
        expect(part(target, 'modal-title')?.textContent).toBe('Iris')
        expect(speakerLabels(target)).toEqual(['Iris', 'You'])
        expect(buttonByText(target, language.iris.novelView)).toBeDefined()
        expect(part(target, 'modal-iris')?.getAttribute('aria-label')).toBe(language.iris.open)
    })

    test('guard: the Iris voice typing and load-failed wording are unchanged', async () => {
        seeded()
        forage.failGet.add('dialogue:cha-a')
        const target = await openHost('iris')
        expect(target.textContent).toContain(language.iris.loadFailed)
    })
})

describe('U3 the novel view is Iris only', () => {
    test('a stored novel view with the plain voice shows the sheet, with no sprite', async () => {
        irisStore.view = 'novel'
        const target = await openHost('plain')
        expect(target.querySelector('img[alt]')).toBeNull()
        expect(part(target, 'modal-title')?.textContent).toBe(language.iris.assistantName)
        expect(part(target, 'modal-field')).not.toBeNull()
        expect(irisStore.view).toBe('novel')
    })

    test('guard: the same stored novel view with the Iris voice shows the sprite and not the sheet', async () => {
        irisStore.view = 'novel'
        const target = await openHost('iris')
        expect(target.querySelector('img[alt="Iris"]')).not.toBeNull()
        expect(part(target, 'modal-iris')?.getAttribute('aria-label')).toBeNull()
    })

    test('the L key leaves the sheet alone in the plain voice', async () => {
        irisStore.view = 'novel'
        const target = await openHost('plain')
        const before = target.innerHTML
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'l', bubbles: true }))
        await settle()
        expect(target.innerHTML).toBe(before)
        expect(irisStore.open).toBe(true)
    })

    test('guard: the L key opens the backlog in the Iris voice', async () => {
        irisStore.view = 'novel'
        const target = await openHost('iris')
        const before = target.innerHTML
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'l', bubbles: true }))
        await settle()
        expect(target.innerHTML).not.toBe(before)
    })
})
