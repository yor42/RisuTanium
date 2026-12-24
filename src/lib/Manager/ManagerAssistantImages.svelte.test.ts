// @vitest-environment jsdom

/**
 * The assistant editor's icon tile and status-image list (#2354 S2): pick, replace, clear, refusals under the right row, the
 * source line of every row and the busy rules. All are diagnostic tests of new components.
 *
 * REAL: the manager screens, the assistant store (the pick stand-ins call the real setters with key-form keys), the pick module
 * and the reason mapper, the playback claims. MOCKED: `stores.svelte` (a `$state` `DBState`), the chooser, the image engine's
 * pick (its prepare/save steps need a decoder), the file URL and the still-frame draw.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

const h = vi.hoisted(() => ({
    choose: vi.fn(async (): Promise<File | null> => null),
    pickIcon: vi.fn(),
    pickState: vi.fn(),
    draw: vi.fn(async () => true),
}))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    const popUpEditorStore = $state({ open: false, value: '', mode: 'default', language: 'markdown' })
    return { popUpEditorStore, disableHighlight: writable(true), DBState: state, settingsOpen: writable(false), alertStore: writable({ type: 'none', msg: '' }), selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock('src/ts/storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/storage/tauriByteTransport')>()),
    isDesktopTransport: () => true,
}))
vi.mock('src/ts/alert', () => ({ alertConfirm: vi.fn(async () => true), alertError: vi.fn() }))
vi.mock('../UI/ModelList.svelte', () => ({ default: (_anchor: unknown) => {} }))
vi.mock('src/ts/util', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/util')>()),
    selectSingleFileObject: () => h.choose(),
}))
vi.mock('src/ts/globalApi.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/globalApi.svelte')>()),
    getFileSrc: async (key: string) => `data:image/png;base64,${btoa(key)}`,
}))
vi.mock('../Utility/assistantImageStill', () => ({ drawStillFrame: h.draw }))
vi.mock('src/ts/process/utility/assistants/assistantImages', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/process/utility/assistants/assistantImages')>()),
    pickAssistantIcon: (...args: unknown[]) => h.pickIcon(...args),
    pickAssistantStateImage: (...args: unknown[]) => h.pickState(...args),
}))

import { language } from 'src/lang'
import { resetBackHandlersForTests } from 'src/ts/backHandlers'
import { assistantImagePickText } from 'src/ts/manager/assistantImageText'
import { closeManager, openManager } from 'src/ts/manager/managerOpen'
import { busyKinds } from 'src/ts/process/memory/busyActions'
import { findAssistant } from 'src/ts/process/utility/assistants/assistantModel'
import { resetAssistantDeleteSteps } from 'src/ts/process/utility/assistants/assistantLifecycle'
import { createAssistant, setAssistantIcon, setAssistantStateImage } from 'src/ts/process/utility/assistants/assistantStore'
import { resetConversationWriter, setConversationHooks } from 'src/ts/process/utility/conversations/conversationStore'
import { newUtilityConversation, utilitySelection } from 'src/ts/process/utility/utilityConversation.svelte'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { DBState, settingsOpen } from 'src/ts/stores.svelte'
import { studioOpen } from 'src/ts/studio/studioOpen'
import { utilityOpen } from '../Utility/utilityGate'
import ManagerCover from './ManagerCover.svelte'

const text = language.utility.manager.images
const hex = (digit: string) => digit.repeat(64)
const iconKey = `assets/${hex('a')}.png`
const defaultKey = `assets/${hex('b')}.gif`
const thinkingKey = `assets/${hex('c')}.webp`

const mounted: Array<{ instance: object, target: HTMLElement }> = []

class ResizeObserverStub {
    observe() {}
    unobserve() {}
    disconnect() {}
}

type Db = { taskPresets: Array<Record<string, unknown>>, utilityAssistants?: unknown[] }
const db = () => DBState.db as unknown as Db

const byId = (root: ParentNode, testId: string) => root.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
const rowOf = (root: ParentNode, name: string) => root.querySelector<HTMLElement>(`[data-testid="manager-assistant-image-row"][data-state-name="${name}"]`)!
const within = (row: HTMLElement, testId: string) => row.querySelector<HTMLButtonElement>(`[data-testid="${testId}"]`)
const sourceLine = (row: HTMLElement) => row.querySelector('[data-testid="manager-assistant-image-source"]')?.textContent ?? null
const tick = async () => {
    for (let round = 0; round < 6; round++) {
        await Promise.resolve()
        flushSync()
    }
}

async function openEditor(): Promise<{ root: HTMLElement, id: string }> {
    const made = createAssistant({ presetId: 'p1', name: 'Alpha' })
    expect(made.ok).toBe(true)
    const id = (made as { id: string }).id
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push({ instance: mount(ManagerCover, { target, props: {} }), target })
    flushSync()
    expect(openManager({ tab: 'assistants', focusAssistantId: id })).toBe(true)
    await vi.waitFor(() => expect(byId(target, 'manager-assistant-detail')).not.toBeNull(), { timeout: 5000 })
    flushSync()
    return { root: target, id }
}

async function click(element: HTMLElement | null | undefined): Promise<void> {
    expect(element).toBeTruthy()
    element!.click()
    await tick()
}

const file = () => new File([new Uint8Array([1])], 'x.png', { type: 'image/png' })

beforeAll(async () => {
    await import('./ManagerScreen.svelte')
    // The assistant editor's Voice section imports this on mount and nothing awaits it; still loading at teardown, it fails the run.
    await import('src/ts/process/utility/speech/voiceUiEntry')
}, 120_000)

beforeEach(async () => {
    vi.stubGlobal('ResizeObserver', ResizeObserverStub)
    DBState.db = {
        customAPIFormat: 0,
        useInstructPrompt: false,
        taskPresets: [{ id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o' }],
    } as never
    localStorage.clear()
    h.choose.mockReset()
    h.choose.mockResolvedValue(null)
    h.pickIcon.mockReset()
    h.pickState.mockReset()
    h.draw.mockClear()
    resetAssistantDeleteSteps()
    resetBackHandlersForTests()
    resetPageStorageModeForTests()
    setPageStorageMode({ kind: 'store2' })
    resetConversationWriter()
    setConversationHooks({ requestSaveNow: vi.fn(), fetchLogRedactor: () => (_field, text) => text })
    settingsOpen.set(false)
    studioOpen.set(false)
    utilityOpen.set(false)
    closeManager()
    utilitySelection.presetId = 'p1'
    await newUtilityConversation(async () => true)
})

afterEach(async () => {
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
        target.remove()
    }
    closeManager()
    resetAssistantDeleteSteps()
    resetBackHandlersForTests()
    resetPageStorageModeForTests()
    setConversationHooks(null)
    resetConversationWriter()
    utilityOpen.set(false)
    localStorage.clear()
    vi.unstubAllGlobals()
})

describe('icon tile', () => {
    test('an empty tile offers Choose icon; a pick that succeeds shows the icon with Change icon and Remove', async () => {
        const { root, id } = await openEditor()
        const tile = byId(root, 'manager-assistant-icon-pick') as HTMLButtonElement
        expect(tile.getAttribute('aria-label')).toBe(text.chooseIcon)
        expect(byId(root, 'manager-assistant-icon-remove')).toBeNull()

        h.choose.mockResolvedValue(file())
        h.pickIcon.mockImplementation(async () => setAssistantIcon(id, iconKey))
        await click(tile)

        expect(findAssistant(id)?.icon).toBe(iconKey)
        expect(byId(root, 'manager-assistant-icon-pick')!.getAttribute('aria-label')).toBe(text.changeIcon)
        expect(byId(root, 'manager-assistant-icon-remove')).not.toBeNull()
        expect(busyKinds()).toEqual([])
    })

    test('Remove clears the icon', async () => {
        const { root, id } = await openEditor()
        expect(setAssistantIcon(id, iconKey).ok).toBe(true)
        flushSync()

        await click(byId(root, 'manager-assistant-icon-remove'))

        expect(findAssistant(id)?.icon).toBe('')
        expect(byId(root, 'manager-assistant-icon-pick')!.getAttribute('aria-label')).toBe(text.chooseIcon)
    })

    test('a refused icon pick shows its text under the tile, and the next pick clears it', async () => {
        const { root } = await openEditor()
        h.choose.mockResolvedValue(file())
        h.pickIcon.mockResolvedValue({ ok: false, reason: 'unsupported' })

        await click(byId(root, 'manager-assistant-icon-pick'))
        expect(byId(root, 'manager-assistant-icon-notice')?.textContent).toBe(text.unsupported)
        expect(byId(root, 'manager-assistant-icon-notice')!.getAttribute('role')).toBe('alert')

        h.choose.mockResolvedValue(null)
        await click(byId(root, 'manager-assistant-icon-pick'))
        expect(byId(root, 'manager-assistant-icon-notice')).toBeNull()
    })

    test('an unreadable icon disables the tile, shows its line and offers no Remove', async () => {
        const { root, id } = await openEditor()
        ;(db().utilityAssistants![0] as { icon?: unknown }).icon = 42
        flushSync()

        expect((byId(root, 'manager-assistant-icon-pick') as HTMLButtonElement).disabled).toBe(true)
        expect(byId(root, 'manager-assistant-icon-unreadable')?.textContent).toBe(text.iconUnreadable)
        expect(byId(root, 'manager-assistant-icon-remove')).toBeNull()
        expect(findAssistant(id)?.icon).toBeNull()
    })
})

describe('status image rows', () => {
    test('seven fixed rows in order, each empty slot says there is no image', async () => {
        const { root } = await openEditor()
        const rows = Array.from(root.querySelectorAll<HTMLElement>('[data-testid="manager-assistant-image-row"]'))

        expect(rows.map((row) => row.dataset.stateName)).toEqual(['default', 'idle', 'thinking', 'working', 'waiting-approval', 'error', 'done'])
        for (const row of rows) {
            expect(sourceLine(row)).toBe(text.noImage)
            expect(within(row, 'manager-assistant-image-pick')!.textContent?.trim()).toBe(text.chooseImage)
            expect(within(row, 'manager-assistant-image-remove')).toBeNull()
        }
    })

    test('default-set source lines: the default image is the fallback before the icon, an own image has no line and offers Remove', async () => {
        const { root, id } = await openEditor()
        expect(setAssistantIcon(id, iconKey).ok).toBe(true)
        expect(setAssistantStateImage(id, 'default', defaultKey).ok).toBe(true)
        expect(setAssistantStateImage(id, 'thinking', thinkingKey).ok).toBe(true)
        flushSync()

        expect(sourceLine(rowOf(root, 'idle'))).toBe(text.usesDefault)
        expect(sourceLine(rowOf(root, 'thinking'))).toBeNull()
        expect(sourceLine(rowOf(root, 'default'))).toBeNull()
        expect(within(rowOf(root, 'thinking'), 'manager-assistant-image-pick')!.textContent?.trim()).toBe(text.changeImage)
    })

    test('icon-only: every row uses the icon, and Remove is shown only on an own image', async () => {
        const { root, id } = await openEditor()
        expect(setAssistantIcon(id, iconKey).ok).toBe(true)
        expect(setAssistantStateImage(id, 'error', thinkingKey).ok).toBe(true)
        flushSync()

        expect(sourceLine(rowOf(root, 'idle'))).toBe(text.usesIcon)
        expect(sourceLine(rowOf(root, 'default'))).toBe(text.usesIcon)
        const removable = Array.from(root.querySelectorAll<HTMLElement>('[data-testid="manager-assistant-image-row"]'))
            .filter((row) => within(row, 'manager-assistant-image-remove') !== null)
        expect(removable.map((row) => row.dataset.stateName)).toEqual(['error'])
    })

    test('an extra stored name shows as a row labelled as stored, after the fixed rows', async () => {
        const { root, id } = await openEditor()
        expect(setAssistantStateImage(id, 'celebrating', thinkingKey).ok).toBe(true)
        flushSync()

        const rows = Array.from(root.querySelectorAll<HTMLElement>('[data-testid="manager-assistant-image-row"]'))
        expect(rows).toHaveLength(8)
        expect(rows[7].dataset.stateName).toBe('celebrating')
        expect(rows[7].textContent).toContain('celebrating')
    })

    test('a pick into a row stores it there; Remove writes null', async () => {
        const { root, id } = await openEditor()
        h.choose.mockResolvedValue(file())
        h.pickState.mockImplementation(async (_id: string, name: string) => setAssistantStateImage(id, name, defaultKey))

        await click(within(rowOf(root, 'idle'), 'manager-assistant-image-pick'))
        expect(h.pickState.mock.calls[0][1]).toBe('idle')
        expect(findAssistant(id)?.states?.get('idle')).toBe(defaultKey)

        await click(within(rowOf(root, 'idle'), 'manager-assistant-image-remove'))
        expect(findAssistant(id)?.states?.has('idle')).toBe(false)
    })

    test('a refusal shows under the row that refused, and only there', async () => {
        const { root } = await openEditor()
        h.choose.mockResolvedValue(file())
        h.pickState.mockResolvedValue({ ok: false, reason: 'animated-too-large' })

        await click(within(rowOf(root, 'working'), 'manager-assistant-image-pick'))

        const notices = Array.from(root.querySelectorAll<HTMLElement>('[data-testid="manager-assistant-image-notice"]'))
        expect(notices).toHaveLength(1)
        expect(rowOf(root, 'working').contains(notices[0])).toBe(true)
        expect(notices[0].textContent).toBe(assistantImagePickText('animated-too-large'))
        expect(notices[0].textContent).toBe(text.animatedTooLarge)
    })

    test('a cancelled chooser changes nothing and leaves nothing busy', async () => {
        const { root, id } = await openEditor()
        let seenBusy: string[] | null = null
        h.choose.mockImplementation(async () => {
            seenBusy = busyKinds()
            return null
        })

        await click(within(rowOf(root, 'idle'), 'manager-assistant-image-pick'))

        expect(seenBusy).toEqual([])
        expect(busyKinds()).toEqual([])
        expect(h.pickState).not.toHaveBeenCalled()
        expect(findAssistant(id)?.states?.size ?? 0).toBe(0)
        expect(within(rowOf(root, 'idle'), 'manager-assistant-image-pick')!.disabled).toBe(false)
    })

    test('while a pick runs it is busy and every other pick and Remove is disabled', async () => {
        const { root, id } = await openEditor()
        expect(setAssistantStateImage(id, 'done', thinkingKey).ok).toBe(true)
        flushSync()
        let release: (value: { ok: false, reason: 'undecodable' }) => void = () => {}
        h.choose.mockResolvedValue(file())
        h.pickState.mockImplementation(() => new Promise((resolve) => { release = resolve }))

        within(rowOf(root, 'idle'), 'manager-assistant-image-pick')!.click()
        await tick()

        expect(busyKinds()).toEqual(['imageAdd'])
        expect(within(rowOf(root, 'thinking'), 'manager-assistant-image-pick')!.disabled).toBe(true)
        expect(within(rowOf(root, 'done'), 'manager-assistant-image-remove')!.disabled).toBe(true)
        expect((byId(root, 'manager-assistant-icon-pick') as HTMLButtonElement).disabled).toBe(true)
        expect(rowOf(root, 'idle').querySelector('[aria-busy="true"]')).not.toBeNull()

        release({ ok: false, reason: 'undecodable' })
        await tick()

        expect(busyKinds()).toEqual([])
        expect(within(rowOf(root, 'thinking'), 'manager-assistant-image-pick')!.disabled).toBe(false)
        expect(rowOf(root, 'idle').textContent).toContain(text.undecodable)
    })

    test('an unreadable states value shows its line and no rows or actions', async () => {
        const { root } = await openEditor()
        ;(db().utilityAssistants![0] as { states?: unknown }).states = []
        flushSync()

        expect(byId(root, 'manager-assistant-states-unreadable')?.textContent).toBe(text.statesUnreadable)
        expect(root.querySelectorAll('[data-testid="manager-assistant-image-row"]')).toHaveLength(0)
        expect(byId(root, 'manager-assistant-image-pick')).toBeNull()
    })
})

describe('preview playback', () => {
    test('focusing a row button makes its preview the live claim, and leaving gives it up', async () => {
        const { root, id } = await openEditor()
        expect(setAssistantStateImage(id, 'idle', defaultKey).ok).toBe(true)
        await tick()
        const row = rowOf(root, 'idle')
        expect(row.querySelector('img')).toBeNull()

        within(row, 'manager-assistant-image-pick')!.focus()
        row.querySelector('[role="presentation"]')!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
        await tick()
        expect(row.querySelector('img')).not.toBeNull()

        row.querySelector('[role="presentation"]')!.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
        await tick()
        expect(row.querySelector('img')).toBeNull()
    })
})

