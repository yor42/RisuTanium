// @vitest-environment jsdom

/**
 * The Utility header's assistant image: the Hybrid face follows the run status, Utility mode shows the icon only and still,
 * an unbound screen and a key with no source show nothing. NEW BEHAVIOR: every case is a diagnostic proven by a scratch
 * mutant, not a regression reproducer.
 *
 * REAL: the screen, the image component, the claim list, the status function and the conversation state. MOCKED: the model
 * request, the desktop-transport probe, the confirm dialog, `DBState`, `getFileSrc` (one data URL per key, `''` for a key
 * with no source) and the still-frame seam.
 */
import { flushSync, mount, tick, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

const h = vi.hoisted(() => ({
    request: vi.fn(),
    confirm: vi.fn(async (_message: string) => true),
    draw: vi.fn(async (_src: string, _canvas: HTMLCanvasElement, _box: number, _signal: AbortSignal): Promise<boolean> => true),
}))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock(import('src/ts/globalApi.svelte'), async (importOriginal) => ({
    ...(await importOriginal()),
    downloadFile: vi.fn(),
    getFileSrc: async (key: string) => (key.includes('0'.repeat(64)) ? '' : `data:image/png;base64,${key.slice(7, 11)}`),
}) as unknown as typeof import('src/ts/globalApi.svelte'))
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
vi.mock('./assistantImageStill', () => ({ drawStillFrame: h.draw }))

import { language } from 'src/lang'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { resetConversationWriter } from 'src/ts/process/utility/conversations/conversationStore'
import { newUtilityConversation, setUtilityAssistant, setUtilityMode, utilityConversation } from 'src/ts/process/utility/utilityConversation.svelte'
import { resetBackHandlersForTests } from 'src/ts/backHandlers'
import { DBState } from 'src/ts/stores.svelte'
import { utilityOpen } from './utilityGate'
import UtilityScreen from './UtilityScreen.svelte'

const key = (tag: string, ext = 'gif') => `assets/${tag.repeat(64).slice(0, 64)}.${ext}`
const IDLE = key('1')
const THINK = key('2')
const WAIT = key('3')
const ICON = key('4')
const NONE = key('0')
const mounted: Array<{ instance: object, target: HTMLElement }> = []

async function settle(): Promise<void> {
    for (let round = 0; round < 4; round++) {
        flushSync()
        await tick()
        await Promise.resolve()
    }
}

async function open(): Promise<HTMLElement> {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push({ instance: mount(UtilityScreen as never, { target, props: {} }), target })
    await settle()
    return target
}

function useAssistant(record: Record<string, unknown>): void {
    DBState.db.utilityAssistants = [{ v: 1, id: 'a1', presetId: 'p1', name: 'Scribe', ...record }] as never
}

const face = (root: HTMLElement) => root.querySelector<HTMLElement>('[data-testid="utility-face"]')
const icon = (root: HTMLElement) => root.querySelector<HTMLElement>('[data-testid="utility-icon"]')
const shown = (node: HTMLElement | null) => node !== null && !node.classList.contains('hidden')

beforeEach(async () => {
    h.request.mockReset()
    h.draw.mockClear()
    // jsdom has no Web Animations: a transition ends at once.
    Object.defineProperty(Element.prototype, 'animate', {
        configurable: true,
        value() {
            const animation = { onfinish: null as null | (() => void), cancel() { }, finish() { animation.onfinish?.() } }
            queueMicrotask(() => animation.onfinish?.())
            return animation
        },
    })
    resetBackHandlersForTests()
    resetPageStorageModeForTests()
    resetConversationWriter()
    DBState.db = {
        hideAllImages: false,
        hideRealm: true,
        taskPresets: [{ id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o', persona: 'Voice.' }],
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
    utilityOpen.set(true)
})

afterEach(async () => {
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
        target.remove()
    }
    utilityConversation.activity = null
    utilityConversation.runId = null
    utilityConversation.preparing = false
    utilityConversation.mode = 'utility'
    resetBackHandlersForTests()
    resetPageStorageModeForTests()
    utilityOpen.set(false)
})

describe('the Hybrid face', () => {
    test('shows the image of the run status and changes with it', async () => {
        useAssistant({ states: { idle: IDLE, thinking: THINK, 'waiting-approval': WAIT } })
        setUtilityMode('hybrid')
        expect(setUtilityAssistant('a1')).toBe(true)
        const root = await open()
        expect(shown(face(root))).toBe(true)
        expect(face(root)!.querySelector('img')?.getAttribute('src')).toContain('1111')
        expect(face(root)!.querySelector('[role="img"]')?.getAttribute('aria-label')).toBe(language.utility.manager.images.status.idle)

        utilityConversation.runId = 'run-1'
        await settle()
        expect(face(root)!.querySelector('img')?.getAttribute('src')).toContain('2222')
        expect(face(root)!.querySelector('[role="img"]')?.getAttribute('aria-label')).toBe(language.utility.manager.images.status.thinking)

        utilityConversation.activity = { owner: 'o', waiting: 1, tools: 0 }
        await settle()
        expect(face(root)!.querySelector('img')?.getAttribute('src')).toContain('3333')
        expect(face(root)!.querySelector('[role="img"]')?.getAttribute('aria-label')).toBe(language.utility.manager.images.status.waitingApproval)

        utilityConversation.runId = null
        utilityConversation.activity = null
        await settle()
        expect(face(root)!.querySelector('img')?.getAttribute('src')).toContain('1111')
    })

    test('a key with no readable source hides the face', async () => {
        useAssistant({ states: { idle: NONE } })
        setUtilityMode('hybrid')
        setUtilityAssistant('a1')
        const root = await open()
        expect(shown(face(root))).toBe(false)
        expect(root.querySelector('[data-testid="utility-header"] img, [data-testid="utility-header"] canvas')).toBeNull()
    })

    test('an assistant with no image shows nothing', async () => {
        useAssistant({})
        setUtilityMode('hybrid')
        setUtilityAssistant('a1')
        const root = await open()
        expect(face(root)).toBeNull()
        expect(icon(root)).toBeNull()
    })
})

describe('Utility mode and no assistant', () => {
    test('Utility mode shows the icon as a still, never the status image', async () => {
        useAssistant({ icon: ICON, states: { idle: IDLE } })
        setUtilityMode('hybrid')
        expect(setUtilityAssistant('a1')).toBe(true)
        utilityConversation.mode = 'utility'
        const root = await open()
        expect(face(root)).toBeNull()
        expect(shown(icon(root))).toBe(true)
        expect(icon(root)!.querySelector('img')).toBeNull()
        expect(icon(root)!.querySelector('canvas')).not.toBeNull()
        expect(h.draw).toHaveBeenCalled()
        expect(icon(root)!.querySelector('[role="img"]')?.getAttribute('aria-label')).toBe('Scribe')
    })

    test('an unbound screen shows nothing', async () => {
        useAssistant({ icon: ICON, states: { idle: IDLE } })
        setUtilityMode('hybrid')
        const root = await open()
        expect(face(root)).toBeNull()
        expect(icon(root)).toBeNull()
    })
})
