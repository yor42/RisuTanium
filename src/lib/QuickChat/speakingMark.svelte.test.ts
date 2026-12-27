// @vitest-environment jsdom

/**
 * The speaking mark (#2925) in both views: on the assistant's picture, or beside the title without one, still where motion is
 * off, and never changing the picture, its label or the run status. All are regression reproducers (the base has no mark).
 *
 * REAL: the layer, the Utility screen, the image component and the motion settings. MOCKED as in the layer's own test; the
 * reading is represented by `readAloudUi.speaking`, whose writer has its own tests.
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
vi.mock(import('src/ts/globalApi.svelte'), async (importOriginal) => ({ ...(await importOriginal()), downloadFile: vi.fn(), getFileSrc: async (key: string) => (key.includes('0'.repeat(64)) ? '' : `data:image/png;base64,${key.slice(7, 11)}`) }) as unknown as typeof import('src/ts/globalApi.svelte'))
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

import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { resetConversationWriter } from 'src/ts/process/utility/conversations/conversationStore'
import { newUtilityConversation, setUtilityAssistant, setUtilityMode, utilityConversation, utilitySelection } from 'src/ts/process/utility/utilityConversation.svelte'
import { DBState } from 'src/ts/stores.svelte'
import UtilityScreen from '../Utility/UtilityScreen.svelte'
import QuickChatCompact from './QuickChatCompact.svelte'
import { setLowPower, setReducedMotion } from 'src/ts/chatShell/motionPrefs.svelte'
import { readAloudUi, resetReadAloudForTests } from '../Utility/readAloudState.svelte'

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

const PRESET = { id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o', persona: 'Voice.' }
const IMAGE = `assets/${'7'.repeat(64)}.gif`
const BROKEN = `assets/${'0'.repeat(64)}.gif`

async function settle(): Promise<void> {
    for (let round = 0; round < 6; round++) {
        flushSync()
        await new Promise((resolve) => setTimeout(resolve, 0))
    }
}

const speak = async (moving: boolean, assistantId = 'a1') => {
    readAloudUi.speaking = { assistantId, moving }
    await settle()
}
const mark = (root: ParentNode) => root.querySelectorAll<HTMLElement>('[data-testid="speaking-mark"]')

const VIEWS = [
    { view: 'the Utility screen', mountView: openScreen, picture: 'utility-face' },
    { view: 'Quick Chat', mountView: open, picture: 'quick-chat-compact-chibi' },
]

beforeEach(async () => {
    Object.defineProperty(Element.prototype, 'animate', {
        configurable: true,
        value() {
            const animation = { onfinish: null as null | (() => void), cancel() { }, finish() { animation.onfinish?.() } }
            queueMicrotask(() => animation.onfinish?.())
            return animation
        },
    })
    setReducedMotion('off')
    setLowPower(false)
    resetReadAloudForTests()
    resetPageStorageModeForTests()
    resetConversationWriter()
    DBState.db = {
        hideAllImages: false,
        taskPresets: [PRESET],
        utilityWorkspaces: [],
        utilityAssistants: [],
        customAPIFormat: 0,
        useInstructPrompt: false,
        visibleModes: ['rp', 'hybrid', 'utility'],
        hideUnusedModes: false,
    } as never
    setPageStorageMode({ kind: 'store2' })
    utilityConversation.mode = 'utility'
    await newUtilityConversation(async () => true)
    utilitySelection.presetId = 'p1'
})

afterEach(async () => {
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
        target.remove()
    }
    resetReadAloudForTests()
    setReducedMotion('system')
    setLowPower(false)
    utilityConversation.mode = 'utility'
    resetPageStorageModeForTests()
})

function bind(record: Record<string, unknown>): void {
    DBState.db.utilityAssistants = [{ v: 1, id: 'a1', presetId: 'p1', name: 'Scribe', ...record }] as never
    setUtilityMode('hybrid')
    expect(setUtilityAssistant('a1')).toBe(true)
}

describe.each(VIEWS)('$view', ({ mountView, picture }) => {
    test('shows the mark on the picture, without changing the picture or its label', async () => {
        bind({ states: { idle: IMAGE } })
        const root = mountView()
        await settle()
        const face = () => root.querySelector<HTMLElement>(`[data-testid="${picture}"]`)!
        const label = () => face().querySelector('[role="img"]')?.getAttribute('aria-label')
        const source = () => face().querySelector('img')?.getAttribute('src')
        const before = [label(), source()]
        expect(mark(root)).toHaveLength(0)
        await speak(true)
        expect(mark(root)).toHaveLength(1)
        expect(face().contains(mark(root)[0])).toBe(true)
        expect(mark(root)[0].getAttribute('aria-hidden')).toBe('true')
        expect(mark(root)[0].textContent?.trim()).toBe('')
        expect([label(), source()]).toEqual(before)
        readAloudUi.speaking = null
        await settle()
        expect(mark(root)).toHaveLength(0)
    })

    test.each([['no picture', {}], ['a picture that cannot load', { states: { idle: BROKEN } }]])(
        'shows the mark beside the title with %s', async (_name, record) => {
            bind(record)
            const root = mountView()
            await settle()
            await speak(true)
            expect(mark(root)).toHaveLength(1)
            expect(mark(root)[0].previousElementSibling?.tagName).toBe('H1')
        })

    test('keeps the place beside the title while a reading is silent, and gives it up when the reading ends', async () => {
        bind({})
        const root = mountView()
        await settle()
        const place = () => root.querySelectorAll('[data-testid="speaking-mark-place"]')
        expect(place()).toHaveLength(0)
        readAloudUi.phase = 'playing'
        await settle()
        expect([mark(root).length, place().length]).toEqual([0, 1])
        await speak(true)
        expect([mark(root).length, place().length]).toEqual([1, 0])
        readAloudUi.speaking = null
        readAloudUi.phase = 'idle'
        await settle()
        expect([mark(root).length, place().length]).toEqual([0, 0])
    })

    test('shows the mark only for the assistant on screen', async () => {
        bind({ states: { idle: IMAGE } })
        const root = mountView()
        await settle()
        await speak(true, 'someone-else')
        expect(mark(root)).toHaveLength(0)
    })

    test.each([
        ['the switch is off', () => {}, false],
        ['motion is reduced', () => setReducedMotion('on'), true],
        ['low power is on', () => setLowPower(true), true],
    ])('keeps the mark still when %s', async (_name, arrange, moving) => {
        bind({ states: { idle: IMAGE } })
        const root = mountView()
        await settle()
        await speak(true)
        expect(mark(root)[0].dataset.moving).toBe('true')
        expect(mark(root)[0].querySelectorAll('.moving')).toHaveLength(3)
        arrange()
        await speak(moving)
        expect(mark(root)).toHaveLength(1)
        expect(mark(root)[0].dataset.moving).toBe('false')
        expect(mark(root)[0].querySelectorAll('.moving')).toHaveLength(0)
    })
})

test('Utility mode, which reads nothing aloud, shows no mark', async () => {
    bind({ states: { idle: IMAGE } })
    utilityConversation.mode = 'utility'
    for (const { mountView } of VIEWS) {
        const root = mountView()
        await settle()
        await speak(true)
        expect(mark(root)).toHaveLength(0)
    }
})
