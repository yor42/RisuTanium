// @vitest-environment jsdom

/**
 * The assistant editor's emotion images (#2385, T20): the method choice, the add form and the removal. NB = new behaviour,
 * proven by scratch mutants.
 *
 * REAL: the manager screens, the assistant store (the pick stand-in calls the real setter with a key-form key), the pick
 * module and the name check. MOCKED: `stores.svelte` (a `$state` `DBState`), the chooser, the image engine's pick, the file
 * URL and the still-frame draw.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

const h = vi.hoisted(() => ({
    choose: vi.fn(async (): Promise<File | null> => null),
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
vi.mock('../../UI/ModelList.svelte', () => ({ default: (_anchor: unknown) => {} }))
vi.mock('src/ts/util', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/util')>()),
    selectSingleFileObject: () => h.choose(),
}))
vi.mock('src/ts/globalApi.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/globalApi.svelte')>()),
    getFileSrc: async (key: string) => `data:image/png;base64,${btoa(key)}`,
}))
vi.mock('../../Utility/assistantImageStill', () => ({ drawStillFrame: h.draw }))
vi.mock('src/ts/process/utility/assistants/assistantImages', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/process/utility/assistants/assistantImages')>()),
    pickAssistantStateImage: (...args: unknown[]) => h.pickState(...args),
}))

import { language } from 'src/lang'
import { resetBackHandlersForTests } from 'src/ts/backHandlers'
import { closeManager, openManager } from 'src/ts/manager/managerOpen'
import { findAssistant, MAX_ASSISTANT_STATE_IMAGES } from 'src/ts/process/utility/assistants/assistantModel'
import { resetAssistantDeleteSteps } from 'src/ts/process/utility/assistants/assistantLifecycle'
import { createAssistant, setAssistantStateImage } from 'src/ts/process/utility/assistants/assistantStore'
import { resetConversationWriter, setConversationHooks } from 'src/ts/process/utility/conversations/conversationStore'
import { newUtilityConversation, utilitySelection } from 'src/ts/process/utility/utilityConversation.svelte'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { DBState, settingsOpen } from 'src/ts/stores.svelte'
import { studioOpen } from 'src/ts/studio/studioOpen'
import { utilityOpen } from '../../Utility/utilityGate'
import ManagerCover from '../ManagerCover.svelte'

const text = language.utility.manager.images
const key = `assets/${'e'.repeat(64)}.png`

const mounted: Array<{ instance: object, target: HTMLElement }> = []

class ResizeObserverStub {
    observe() {}
    unobserve() {}
    disconnect() {}
}

type Db = { utilityAssistants: Array<Record<string, unknown>>, connections?: unknown[] }
const db = () => DBState.db as unknown as Db

const byId = <T extends HTMLElement = HTMLElement>(root: ParentNode, testId: string) => root.querySelector<T>(`[data-testid="${testId}"]`)
const rowOf = (root: ParentNode, name: string) => root.querySelector<HTMLElement>(`[data-testid="manager-assistant-image-row"][data-state-name="${name}"]`)
const select = (root: ParentNode) => byId<HTMLSelectElement>(root, 'manager-assistant-emotion-method')!
const nameField = (root: ParentNode) => byId<HTMLInputElement>(root, 'manager-assistant-emotion-name')!
const addButton = (root: ParentNode) => byId<HTMLButtonElement>(root, 'manager-assistant-emotion-add')!
const tick = async () => {
    for (let round = 0; round < 6; round++) {
        await Promise.resolve()
        flushSync()
    }
}

async function openEditor(before?: (id: string) => void): Promise<{ root: HTMLElement, id: string }> {
    const made = createAssistant({ presetId: 'p1', name: 'Alpha' })
    expect(made.ok).toBe(true)
    const id = (made as { id: string }).id
    before?.(id)
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push({ instance: mount(ManagerCover, { target, props: {} }), target })
    flushSync()
    expect(openManager({ tab: 'assistants', focusAssistantId: id })).toBe(true)
    await vi.waitFor(() => expect(byId(target, 'manager-assistant-detail')).not.toBeNull(), { timeout: 5000 })
    flushSync()
    return { root: target, id }
}

async function choose(root: ParentNode, method: string): Promise<void> {
    const control = select(root)
    control.value = method
    control.dispatchEvent(new Event('change', { bubbles: true }))
    await tick()
}

async function typeName(root: ParentNode, value: string): Promise<void> {
    const field = nameField(root)
    field.value = value
    field.dispatchEvent(new Event('input', { bubbles: true }))
    await tick()
}

async function press(element: HTMLElement): Promise<void> {
    element.click()
    await tick()
}

async function enter(root: ParentNode, isComposing = false): Promise<void> {
    nameField(root).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, isComposing }))
    await tick()
}

beforeAll(async () => {
    await import('../ManagerScreen.svelte')
    // The assistant editor's Voice section imports this on mount and nothing awaits it; still loading at teardown, it fails the run.
    await import('src/ts/process/utility/speech/voiceUiEntry')
}, 120_000)

beforeEach(async () => {
    vi.stubGlobal('ResizeObserver', ResizeObserverStub)
    DBState.db = {
        customAPIFormat: 0,
        useInstructPrompt: false,
        connections: [],
        taskPresets: [{ id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o' }],
    } as never
    localStorage.clear()
    h.choose.mockReset()
    h.choose.mockResolvedValue(null)
    h.pickState.mockReset()
    h.pickState.mockImplementation(async (id: string, name: string) => setAssistantStateImage(id, name, key))
    resetAssistantDeleteSteps()
    resetBackHandlersForTests()
    resetPageStorageModeForTests()
    setPageStorageMode({ kind: 'store2' })
    resetConversationWriter()
    setConversationHooks({ requestSaveNow: vi.fn(), fetchLogRedactor: () => (_field, value) => value })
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

const withFile = () => h.choose.mockResolvedValue(new File([new Uint8Array([1])], 'x.png', { type: 'image/png' }))
const sentence = (root: ParentNode) => byId(root, 'manager-assistant-emotion-method-help')?.textContent ?? null

describe('the method choice', () => {
    test('each choice is saved and has its own sentence; off removes it', async () => {
        const { root, id } = await openEditor()
        expect(select(root).value).toBe('off')
        expect(sentence(root)).toBeNull()

        for (const [method, help] of [['device', text.emotionDeviceHelp], ['model', text.emotionModelHelp], ['decision', text.emotionDecisionHelp]] as const) {
            await choose(root, method)
            expect(findAssistant(id)?.emotionMethod, method).toBe(method)
            expect(sentence(root), method).toBe(help)
            expect(select(root).getAttribute('aria-describedby')).toBe(byId(root, 'manager-assistant-emotion-method-help')!.id)
        }

        await choose(root, 'off')
        expect(Object.hasOwn(db().utilityAssistants[0], 'emotionMethod')).toBe(false)
        expect(sentence(root)).toBeNull()
    })

    test('an unknown stored value shows Off and stays stored', async () => {
        const { root } = await openEditor(() => { db().utilityAssistants[0].emotionMethod = 'later' })

        expect(select(root).value).toBe('off')
        expect(db().utilityAssistants[0].emotionMethod).toBe('later')
    })

    test('a method with no emotion image says one is needed, until there is one', async () => {
        const { root, id } = await openEditor()
        await choose(root, 'model')
        expect(byId(root, 'manager-assistant-emotion-needs-image')?.textContent).toBe(text.emotionNeedsImage)

        expect(setAssistantStateImage(id, 'joy', key).ok).toBe(true)
        await tick()
        expect(byId(root, 'manager-assistant-emotion-needs-image')).toBeNull()
    })

    test('the decision method says when no key is set, and only then', async () => {
        const { root } = await openEditor()
        await choose(root, 'decision')
        expect(byId(root, 'manager-assistant-emotion-no-key')?.textContent).toBe(language.emotionDecisionNoKey)

        db().connections = [{ id: 'c1', name: 'OR', provider: 'openrouter', key: 'SYN-key' }]
        await tick()
        expect(byId(root, 'manager-assistant-emotion-no-key')).toBeNull()
    })
})

describe('adding and removing an emotion image', () => {
    test('the cleaned name is stored, the field clears and the row appears after the status rows', async () => {
        withFile()
        const { root, id } = await openEditor()
        expect(addButton(root).disabled).toBe(true)

        await typeName(root, '  Very Happy  ')
        await press(addButton(root))
        await vi.waitFor(() => expect(findAssistant(id)?.states?.get('Very Happy')).toBe(key))
        await tick()

        expect(nameField(root).value).toBe('')
        const rows = Array.from(root.querySelectorAll('[data-testid="manager-assistant-image-row"]')).map((row) => row.getAttribute('data-state-name'))
        expect(rows.at(-1)).toBe('Very Happy')
        expect(byId(root, 'manager-assistant-emotion')!.contains(rowOf(root, 'Very Happy'))).toBe(true)
        expect(byId(root, 'manager-assistant-emotion')!.contains(rowOf(root, 'done'))).toBe(false)
    })

    test('Enter adds, but not while composing', async () => {
        withFile()
        const { root, id } = await openEditor()
        await typeName(root, 'joy')

        await enter(root, true)
        expect(h.choose).not.toHaveBeenCalled()

        await enter(root)
        await vi.waitFor(() => expect(findAssistant(id)?.states?.has('joy')).toBe(true))
    })

    test('a full list is said before the chooser opens', async () => {
        const { root } = await openEditor((id) => {
            for (let n = 0; n < MAX_ASSISTANT_STATE_IMAGES; n++) {
                expect(setAssistantStateImage(id, `mood ${n}`, key).ok).toBe(true)
            }
        })
        await typeName(root, 'joy')
        await press(addButton(root))

        expect(h.choose).not.toHaveBeenCalled()
        expect(byId(root, 'manager-assistant-emotion-error')?.textContent).toBe(text.stateLimit(MAX_ASSISTANT_STATE_IMAGES))
    })

    test('a cancelled chooser keeps the text and writes nothing', async () => {
        const { root, id } = await openEditor()
        await typeName(root, 'joy')
        await press(addButton(root))

        expect(h.choose).toHaveBeenCalledTimes(1)
        expect(nameField(root).value).toBe('joy')
        expect(findAssistant(id)?.states?.size).toBe(0)
        expect(byId(root, 'manager-assistant-emotion-error')).toBeNull()
    })

    test('a refused name and a refused image show in the form, linked to the field', async () => {
        const { root, id } = await openEditor()
        await typeName(root, 'DONE')
        await press(addButton(root))

        const error = () => byId(root, 'manager-assistant-emotion-error')
        expect(error()?.textContent).toBe(text.emotionNameStatus)
        expect(error()?.getAttribute('role')).toBe('alert')
        expect(nameField(root).getAttribute('aria-describedby')).toBe(error()!.id)
        expect(h.choose).not.toHaveBeenCalled()

        expect(setAssistantStateImage(id, 'Joy', key).ok).toBe(true)
        await typeName(root, 'joy')
        await press(addButton(root))
        expect(error()?.textContent).toBe(text.emotionNameTaken('Joy'))

        withFile()
        h.pickState.mockResolvedValue({ ok: false, reason: 'unsupported' })
        await typeName(root, 'calm')
        await press(addButton(root))
        await vi.waitFor(() => expect(error()?.textContent).toBe(text.unsupported))
        expect(nameField(root).value).toBe('calm')
    })

    test('removing an emotion row moves focus to the name field', async () => {
        const { root, id } = await openEditor((made) => { setAssistantStateImage(made, 'joy', key) })

        const remove = rowOf(root, 'joy')!.querySelector<HTMLButtonElement>('[data-testid="manager-assistant-image-remove"]')!
        remove.focus()
        await press(remove)

        expect(findAssistant(id)?.states?.has('joy')).toBe(false)
        await vi.waitFor(() => expect(document.activeElement).toBe(nameField(root)))
    })

    test('every control is labelled and at least 44 px high', async () => {
        const { root } = await openEditor()

        for (const control of [select(root), nameField(root)]) {
            expect(root.querySelector(`label[for="${control.id}"]`)?.textContent).toBeTruthy()
        }
        expect(addButton(root).textContent).toBe(text.emotionAdd)
        for (const control of [select(root), nameField(root), addButton(root)]) {
            expect(control.classList.contains('min-h-11')).toBe(true)
        }
        expect(nameField(root).getAttribute('maxlength')).toBe('64')
    })
})
