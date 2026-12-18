// @vitest-environment jsdom

/**
 * #1266 S4: the Utility screen's compaction controls and notes. (R) = regression reproducer.
 *
 * REAL: the screen, the conversation engine, the run registry and the page-mode store. MOCKED: the model request (a script
 * tells a summary request from the main one), the model context window, the tokenizer (one token per character), the
 * desktop-transport probe, the confirm dialog (`alertConfirm`), `downloadFile`, `DBState`.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

const h = vi.hoisted(() => ({
    request: vi.fn(),
    limit: vi.fn(),
    confirm: vi.fn(async (_message: string, _options?: { signal?: AbortSignal }) => false),
    summary: undefined as unknown as () => Promise<unknown>,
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
vi.mock(import('src/ts/characterCards'), () => ({
    hubURL: 'https://hub.test',
    getRisuHub: vi.fn(async () => ({ ok: true, cards: [], additionalHTML: '' })),
}) as unknown as typeof import('src/ts/characterCards'))
vi.mock('../UI/Realm/RealmMain.svelte', () => ({
    default: (_target: unknown) => ({ destroy: () => {} }),
}))
vi.mock('../UI/ModelList.svelte', () => ({
    default: (_anchor: unknown) => {},
}))
vi.mock(import('src/ts/globalApi.svelte'), async (importOriginal) => ({
    ...(await importOriginal()),
    getVersionString: vi.fn(() => 'test-version'),
    openURL: vi.fn(),
    downloadFile: vi.fn(),
}) as unknown as typeof import('src/ts/globalApi.svelte'))
vi.mock('src/ts/storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/storage/tauriByteTransport')>()),
    isDesktopTransport: () => true,
}))
vi.mock('src/ts/process/request/request', () => ({ requestChatDataMain: h.request }))
vi.mock('src/ts/alert', () => ({ alertConfirm: h.confirm }))
vi.mock('src/ts/tokenizer', () => ({ tokenizeNum: async (text: string) => new Array<number>(text.length).fill(0) }))
vi.mock('src/ts/model/modelData/modelDataService.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/model/modelData/modelDataService.svelte')>()),
    getModelContextLimit: h.limit,
}))
vi.mock('src/ts/model/modellist', async () => {
    const types = await import('src/ts/model/types')
    return {
        LLMFormat: types.LLMFormat,
        getModelInfo: (id: string) => ({ id, format: types.LLMFormat.OpenAICompatible }),
        isResolvedModelId: () => true,
    }
})

import { language } from 'src/lang'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { newUtilityConversation, utilityConversation, utilitySelection } from 'src/ts/process/utility/utilityConversation.svelte'
import { DBState } from 'src/ts/stores.svelte'
import UtilityScreen from './UtilityScreen.svelte'

const mounted: Array<{ instance: object, target: HTMLElement }> = []

function open(): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const instance = mount(UtilityScreen, { target, props: {} })
    mounted.push({ instance, target })
    flushSync()
    return target
}

function byId<T extends HTMLElement>(root: HTMLElement, testId: string): T {
    const found = root.querySelector<T>(`[data-testid="${testId}"]`)
    if (!found) {
        throw new Error(`no element ${testId}`)
    }
    return found
}

const has = (root: HTMLElement, testId: string) => root.querySelector(`[data-testid="${testId}"]`) !== null

async function send(root: HTMLElement, text: string) {
    const input = byId<HTMLTextAreaElement>(root, 'utility-input')
    input.value = text
    input.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    const button = Array.from(root.querySelectorAll('button')).find((candidate) => candidate.textContent?.trim() === language.utility.send)!
    button.click()
    flushSync()
    await vi.waitFor(() => expect(utilityConversation.runId === null && !utilityConversation.preparing).toBe(true))
    flushSync()
}

/** Two exchanges of 200-character turns, typed through the screen, with no window known so nothing is summarized. */
async function twoExchanges(root: HTMLElement) {
    await send(root, `one${'x'.repeat(197)}`)
    await send(root, `two${'x'.repeat(197)}`)
}

beforeEach(async () => {
    h.request.mockReset()
    h.limit.mockReset()
    h.limit.mockReturnValue(undefined)
    h.confirm.mockReset()
    h.confirm.mockResolvedValue(false)
    h.summary = async () => ({ type: 'success', result: 'SUMMARY' })
    h.request.mockImplementation((arg: { formated: Array<{ content: string }> }) => (
        arg.formated[0]?.content.startsWith('Summarize the conversation') === true ? h.summary() : Promise.resolve({ type: 'success', result: 'r'.repeat(200) })
    ))
    resetPageStorageModeForTests()
    DBState.db = {
        hideRealm: true,
        realmDirectOpen: false,
        hideAllImages: false,
        customAPIFormat: 0,
        useInstructPrompt: false,
        taskPresets: [{ id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o' }],
        utilityWorkspaces: [],
    } as never
    setPageStorageMode({ kind: 'store2' })
    await newUtilityConversation(async () => true)
    utilitySelection.presetId = 'p1'
})

afterEach(async () => {
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
        target.remove()
    }
    resetPageStorageModeForTests()
})

describe('Compact now', () => {
    test('the button is absent before the first turn, then enabled with four turns; clicking it shows the boundary note right after the covered turn', async () => {
        const root = open()
        expect(has(root, 'utility-compact-now')).toBe(false)
        await twoExchanges(root)
        const button = byId<HTMLButtonElement>(root, 'utility-compact-now')
        expect(button.disabled).toBe(false)
        expect(button.textContent?.trim()).toBe(language.utility.compactNow)
        expect(has(root, 'utility-compaction-note')).toBe(false)

        button.click()
        await vi.waitFor(() => expect(utilityConversation.compaction).not.toBeNull())
        flushSync()

        const note = byId(root, 'utility-compaction-note')
        expect(note.textContent).toBe(language.utility.compactionBoundary)
        // Two exchanges: the summary covers the first exchange; the note follows the first assistant reply.
        const turnCards = Array.from(byId(root, 'utility-turns').children)
        expect(turnCards.indexOf(note)).toBe(2)
        expect(turnCards[1].textContent).toContain('r'.repeat(200))
        expect(byId<HTMLButtonElement>(root, 'utility-compact-now').disabled).toBe(true)
    })

    test('without a chosen preset the button is disabled and the reason is shown', async () => {
        const root = open()
        await twoExchanges(root)
        utilitySelection.presetId = ''
        flushSync()

        expect(byId<HTMLButtonElement>(root, 'utility-compact-now').disabled).toBe(true)
        expect(byId(root, 'utility-compact-reason').textContent).toBe(language.utility.compactNeedsPreset)
        expect(has(root, 'utility-compact-no-auto')).toBe(false)
    })

    test('with fewer than four turns the button is disabled with no preset reason', async () => {
        const root = open()
        await send(root, 'hello')

        expect(byId<HTMLButtonElement>(root, 'utility-compact-now').disabled).toBe(true)
        expect(has(root, 'utility-compact-reason')).toBe(false)
    })
})

describe('the context window note', () => {
    test('a chosen preset whose window is unknown shows the no-automatic-summary note; a known one does not', async () => {
        const root = open()
        expect(byId(root, 'utility-compact-no-auto').textContent).toBe(language.utility.compactNoAuto)

        h.limit.mockReturnValue(128_000)
        await send(root, 'hello')
        flushSync()

        expect(has(root, 'utility-compact-no-auto')).toBe(false)
    })
})

describe('run notes', () => {
    test('a failed automatic summary shows the failed note and the reply still arrives', async () => {
        const root = open()
        await twoExchanges(root)
        h.limit.mockReturnValue(1000)
        h.summary = async () => ({ type: 'fail', result: 'no' })

        await send(root, 'three')

        expect(byId(root, 'utility-compaction-failed').textContent).toBe(language.utility.compactionFailed)
        expect(has(root, 'utility-compaction-too-long')).toBe(false)
        expect(utilityConversation.turns.at(-1)).toMatchObject({ state: 'done' })
    })

    test('a prompt still over the window shows the too-long note', async () => {
        const root = open()
        h.limit.mockReturnValue(1000)

        await send(root, 'z'.repeat(2000))

        expect(byId(root, 'utility-compaction-too-long').textContent).toBe(language.utility.compactionTooLong)
        expect(has(root, 'utility-compaction-failed')).toBe(false)
    })

    test('a failed summary on a prompt still over the window shows both notes (MC-7206)', async () => {
        const root = open()
        await twoExchanges(root)
        h.limit.mockReturnValue(800)
        h.summary = async () => ({ type: 'fail', result: 'no' })

        await send(root, 'three')

        expect(byId(root, 'utility-compaction-failed').textContent).toBe(language.utility.compactionFailed)
        expect(byId(root, 'utility-compaction-too-long').textContent).toBe(language.utility.compactionTooLong)
    })

    test('the summarizing line is shown while a summary request is in flight', async () => {
        const root = open()
        await twoExchanges(root)
        let release: () => void = () => {}
        h.summary = async () => {
            await new Promise<void>((resolve) => { release = resolve })
            return { type: 'success', result: 'SUMMARY' }
        }
        byId<HTMLButtonElement>(root, 'utility-compact-now').click()
        await vi.waitFor(() => expect(utilityConversation.compacting).toBe(true))
        flushSync()

        expect(byId(root, 'utility-compacting').textContent).toBe(language.utility.compacting)
        release()
        await vi.waitFor(() => expect(utilityConversation.compacting).toBe(false))
        flushSync()
        expect(has(root, 'utility-compacting')).toBe(false)
    })
})
