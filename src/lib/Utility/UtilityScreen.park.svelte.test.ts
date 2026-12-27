// @vitest-environment jsdom

/**
 * The Utility screen on a page that cannot save (#2235). (R) = regression reproducer for the rule it names, (G) =
 * compatibility guard. REAL: the screen, the conversation engine, the run registry and the local-drafts registry. MOCKED:
 * the model request, the desktop-transport probe, the save loop's two state readers, the confirm dialog and toast, and
 * `DBState` (a `$state` object, as the page holds it).
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'
import type { Database } from 'src/ts/storage/database.svelte'

const h = vi.hoisted(() => ({
    request: vi.fn(),
    toast: vi.fn(),
    parked: false,
    stopped: false,
}))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({
        db: { hideRealm: true, realmDirectOpen: false, hideAllImages: false } as unknown as Database,
    })
    return {
        DBState: state,
        selIdState: { selId: -1 },
        OpenRealmStore: writable(false),
        RealmInitialOpenChar: writable(null),
        alertStore: writable({ type: 'none', msg: '' }),
    } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock('src/ts/storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/storage/tauriByteTransport')>()),
    isDesktopTransport: () => true,
}))
vi.mock('src/ts/storage/store2/saveLoop', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/storage/store2/saveLoop')>()),
    isSaveLoopParked: () => h.parked,
    isSaveLoopStopped: () => h.stopped,
}))
vi.mock('src/ts/process/request/request', () => ({ requestChatDataMain: h.request }))
vi.mock('src/ts/alert', () => ({ alertConfirm: vi.fn(async () => true), alertToast: h.toast }))
vi.mock('src/ts/model/modellist', async () => {
    const types = await import('src/ts/model/types')
    return {
        LLMFormat: types.LLMFormat,
        getModelInfo: (id: string) => ({ id, format: types.LLMFormat.OpenAICompatible }),
        isResolvedModelId: () => true,
    }
})
vi.mock('../UI/ModelList.svelte', () => ({ default: (_anchor: unknown) => {} }))

import { language } from 'src/lang'
import { hasLocalDrafts, hasMessageEditorDrafts, resetLocalDraftsForTest } from 'src/ts/localDrafts'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { newUtilityConversation, sendUtility, utilityConversation, utilitySelection } from 'src/ts/process/utility/utilityConversation.svelte'
import { DBState } from 'src/ts/stores.svelte'
import { UPSTREAM_AGREEMENT_KEY, resetUpstreamAgreementForTests } from 'src/ts/upstreamAgreement'
import UtilityScreen from './UtilityScreen.svelte'
import { utilityOpen } from './utilityGate'

const mounted: Array<{ instance: object, target: HTMLElement }> = []

function open(): { root: HTMLElement, close: () => Promise<void> } {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const instance = mount(UtilityScreen, { target, props: {} })
    mounted.push({ instance, target })
    flushSync()
    return {
        root: target,
        close: async () => {
            const index = mounted.findIndex((item) => item.instance === instance)
            mounted.splice(index, 1)
            await unmount(instance as never)
            target.remove()
        },
    }
}

const GOOD = { id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o' }

function byId<T extends HTMLElement>(root: HTMLElement, testId: string): T {
    const found = root.querySelector<T>(`[data-testid="${testId}"]`)
    if (!found) {
        throw new Error(`no element ${testId}`)
    }
    return found
}

function type(root: HTMLElement, text: string): HTMLTextAreaElement {
    const input = byId<HTMLTextAreaElement>(root, 'utility-input')
    input.value = text
    input.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    return input
}

function pressSend(root: HTMLElement): void {
    const button = Array.from(root.querySelectorAll('button')).find((item) => item.textContent?.trim() === language.utility.send)
    if (!button) {
        throw new Error('no Send button')
    }
    button.click()
    flushSync()
}

const settle = async () => {
    for (let round = 0; round < 10; round++) {
        await Promise.resolve()
    }
    flushSync()
}
const notices = (root: HTMLElement) => Array.from(root.querySelectorAll('[role="status"]')).map((item) => item.textContent ?? '')

const PARKED = 'This tab cannot save. Copy what you want to keep, then reload.'
const STOPPED = 'This tab has stopped saving. Copy what you want to keep.'
const FAILED = 'This tab can no longer save, so the reply was stopped.'

beforeEach(async () => {
    h.parked = false
    h.stopped = false
    h.request.mockReset()
    h.request.mockResolvedValue({ type: 'success', result: 'reply' })
    h.toast.mockReset()
    localStorage.setItem(UPSTREAM_AGREEMENT_KEY, 'accepted')
    resetUpstreamAgreementForTests()
    resetPageStorageModeForTests()
    resetLocalDraftsForTest()
    DBState.db = {
        hideRealm: true,
        realmDirectOpen: false,
        hideAllImages: false,
        taskPresets: [GOOD],
        customAPIFormat: 0,
        useInstructPrompt: false,
    } as never
    setPageStorageMode({ kind: 'store2' })
    await newUtilityConversation(async () => true)
    utilitySelection.presetId = 'p1'
    utilityOpen.set(false)
})

afterEach(async () => {
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
        target.remove()
    }
    localStorage.removeItem(UPSTREAM_AGREEMENT_KEY)
    resetUpstreamAgreementForTests()
    resetPageStorageModeForTests()
    resetLocalDraftsForTest()
})

describe('T1: the input is a local draft while it holds text', () => {
    test('(R) typing registers a composer-kind draft, not a message-editor draft, and clearing, sending and closing unregister it', async () => {
        const screen = open()
        expect(hasLocalDrafts()).toBe(false)

        type(screen.root, 'unsent words')
        expect(hasLocalDrafts()).toBe(true)
        expect(hasMessageEditorDrafts()).toBe(false)

        type(screen.root, '')
        expect(hasLocalDrafts()).toBe(false)

        type(screen.root, 'send me')
        expect(hasLocalDrafts()).toBe(true)
        pressSend(screen.root)
        await settle()
        expect(byId<HTMLTextAreaElement>(screen.root, 'utility-input').value).toBe('')
        expect(hasLocalDrafts()).toBe(false)

        type(screen.root, 'left behind')
        expect(hasLocalDrafts()).toBe(true)
        await screen.close()
        expect(hasLocalDrafts()).toBe(false)
    })
})

describe('T6/T6b: Send on a page that cannot save', () => {
    test('(R) T6 a parked page keeps the typed text, shows the parked notice and sends nothing', async () => {
        h.parked = true
        const screen = open()
        type(screen.root, 'keep me')

        pressSend(screen.root)
        await settle()

        expect(byId<HTMLTextAreaElement>(screen.root, 'utility-input').value).toBe('keep me')
        expect(notices(screen.root)).toContain(PARKED)
        expect(h.request).not.toHaveBeenCalled()
        expect(hasLocalDrafts()).toBe(true)
    })

    test('(R) T6b a stopped page shows the stopped notice, with no reload advice', async () => {
        h.stopped = true
        const screen = open()
        type(screen.root, 'keep me')

        pressSend(screen.root)
        await settle()

        expect(byId<HTMLTextAreaElement>(screen.root, 'utility-input').value).toBe('keep me')
        expect(notices(screen.root)).toContain(STOPPED)
        expect(h.request).not.toHaveBeenCalled()
    })

    test('(R) T14 the notice stays while typing; when the park clears the next Send clears it and runs', async () => {
        h.parked = true
        const screen = open()
        type(screen.root, 'keep me')
        pressSend(screen.root)
        await settle()
        expect(notices(screen.root)).toContain(PARKED)

        type(screen.root, 'keep me more')
        expect(notices(screen.root)).toContain(PARKED)
        h.parked = false
        pressSend(screen.root)
        // A send without a workspace first reads the user's list of skills and servers from the store.
        await vi.waitFor(() => expect(h.request).toHaveBeenCalledTimes(1))
        await settle()

        expect(h.request).toHaveBeenCalledTimes(1)
        expect(notices(screen.root)).not.toContain(PARKED)
    })

    test('(R) a parked /compact keeps the text and toasts the same refusal', async () => {
        await sendUtility('p1', 'one')
        await sendUtility('p1', 'two')
        h.request.mockClear()
        h.parked = true
        const screen = open()
        type(screen.root, '/compact')

        pressSend(screen.root)
        await settle()

        expect(byId<HTMLTextAreaElement>(screen.root, 'utility-input').value).toBe('/compact')
        expect(h.toast).toHaveBeenCalledWith(PARKED)
        expect(h.request).not.toHaveBeenCalled()
    })
})

describe('T7s: a run ended by a page that cannot save', () => {
    test('(R) the turn shows the failure under its own prefix', async () => {
        h.request.mockImplementation(async (arg: { toolLoop?: { budget?: () => Promise<string> } }) => {
            h.parked = true
            await arg.toolLoop?.budget?.()
            return { type: 'success', result: 'reply' }
        })
        const screen = open()
        type(screen.root, 'go')

        pressSend(screen.root)
        await settle()
        await settle()

        expect(utilityConversation.turns.at(-1)?.state).toBe('failed')
        expect(byId(screen.root, 'utility-turn-error').textContent).toBe(`${language.utility.failedPrefix} ${FAILED}`)
    })
})
