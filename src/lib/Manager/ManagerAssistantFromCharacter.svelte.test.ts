// @vitest-environment jsdom

/**
 * Create an assistant from a character, as the manager mounts it (#2366 UI stage): the two-way start, the source step (library, a
 * card file, archived characters), the preview (parts, icon, status images, names, checks), the create and its results, the Back
 * steps and the grid request. The RR rows drive existing entry points (New assistant, the manager request), so on the base before
 * this stage they fail at a missing element or label, never at an import.
 *
 * REAL: the cover, the screen, the assistants views, the new components, the nav, the draft rules, the assistant store and the
 * create engine (`createAssistantFromCharacter`), the Back stack. MOCKED: `stores.svelte` (a `$state` `DBState`), the desktop-transport
 * probe, the model request, the confirm dialog, the file URL and the still draw, the image preparation (it needs a decoder) and
 * the engine's save, the card reader and the import batch (a stand-in that runs the one item), the file chooser, the cold reader and
 * restore (spied), and `checkCharacterImage` (a spy). Stubs come from `stubFromEntry`, the real producer.
 */
import { flushSync, mount, unmount } from 'svelte'
import { get, writable } from 'svelte/store'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { character, Database } from 'src/ts/storage/database.svelte'
import type { ShardEntry } from 'src/ts/storage/store2/format'

type Check = { ok: true } | { ok: false, reason: string }

const h = vi.hoisted(() => ({
    request: vi.fn(),
    fetch: vi.fn(),
    choose: vi.fn(async (): Promise<File | null> => null),
    importFile: vi.fn(),
    readCold: vi.fn(),
    restore: vi.fn(),
    check: vi.fn(),
    checkSignals: [] as AbortSignal[],
    createCalls: [] as Array<{ selection: { presetId: string, name: string, persona: string, icon: string | null, states: Array<{ name: string, key: string }> }, signal: AbortSignal }>,
    createGate: null as Promise<void> | null,
    createOverride: null as null | (() => unknown),
    missing: new Set<string>(),
    saved: [] as string[],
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
vi.mock('src/ts/process/request/request', () => ({ requestChatDataMain: h.request }))
vi.mock('src/ts/alert', () => ({ alertConfirm: vi.fn(async () => true), alertError: vi.fn() }))
vi.mock('../UI/ModelList.svelte', () => ({ default: (_anchor: unknown) => {} }))
vi.mock('src/ts/util', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/util')>()),
    selectSingleFileObject: () => h.choose(),
}))
vi.mock('src/ts/characterCards', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/characterCards')>()),
    importCharacterFile: (...args: unknown[]) => h.importFile(...args),
}))
vi.mock('src/ts/importBatch', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/importBatch')>()),
    runImportBatch: async (items: Array<{ run: (progress: object) => Promise<unknown> }>) => {
        const outcome = await items[0].run({})
        return { imported: 0, skipped: 0, declined: 0, notImported: 0, notes: [], own: outcome, message: null }
    },
}))
vi.mock('src/ts/globalApi.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/globalApi.svelte')>()),
    getFileSrc: async (key: string) => `data:image/png;base64,${btoa(key)}`,
}))
vi.mock('../Utility/assistantImageStill', () => ({ drawStillFrame: vi.fn(async () => true) }))
vi.mock('src/ts/process/utility/assistants/assistantImages', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/process/utility/assistants/assistantImages')>()),
    prepareAssistantImage: async () => ({ ok: true, bytes: new Uint8Array([9]), ext: 'png' }),
}))
vi.mock('src/ts/process/utility/assistants/assistantSnapshotCreate', async (importOriginal) => {
    const actual = await importOriginal<typeof import('src/ts/process/utility/assistants/assistantSnapshotCreate')>()
    const deps = {
        load: async (key: string) => (h.missing.has(key) ? null : new Uint8Array([1, 2, 3])),
        image: {
            save: async () => {
                const saved = `assets/${(h.saved.length + 1).toString(16).padStart(64, '0')}.png`
                h.saved.push(saved)
                return saved
            },
        },
    } as unknown as Parameters<typeof actual.createAssistantFromCharacter>[2]
    return {
        ...actual,
        checkCharacterImage: async (key: string, slot: string, signal: AbortSignal) => {
            h.checkSignals.push(signal)
            return h.check(key, slot, signal)
        },
        createAssistantFromCharacter: async (selection: (typeof h.createCalls)[number]['selection'], signal: AbortSignal) => {
            h.createCalls.push({ selection, signal })
            if (h.createGate !== null) {
                await h.createGate
            }
            if (h.createOverride !== null) {
                return h.createOverride()
            }
            return actual.createAssistantFromCharacter(selection, signal, deps)
        },
    }
})
vi.mock('src/ts/process/coldCharacterRestore', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/process/coldCharacterRestore')>()),
    readColdCharacterCopy: (...args: unknown[]) => h.readCold(...args),
    restoreColdCharacter: (...args: unknown[]) => h.restore(...args),
}))

import { language } from 'src/lang'
import { dispatchBack, resetBackHandlersForTests } from 'src/ts/backHandlers'
import { closeManager, managerOpen, openManager } from 'src/ts/manager/managerOpen'
import { namedRestoreFailureText } from 'src/ts/process/coldRestoreText'
import { resetAssistantDeleteSteps } from 'src/ts/process/utility/assistants/assistantLifecycle'
import { liveAssistants } from 'src/ts/process/utility/assistants/assistantModel'
import { resetConversationWriter, setConversationHooks } from 'src/ts/process/utility/conversations/conversationStore'
import { newUtilityConversation, utilitySelection } from 'src/ts/process/utility/utilityConversation.svelte'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { stubFromEntry } from 'src/ts/storage/store2/codec/stub'
import { DBState, settingsOpen } from 'src/ts/stores.svelte'
import { studioOpen } from 'src/ts/studio/studioOpen'
import { utilityOpen } from '../Utility/utilityGate'
import ManagerCover from './ManagerCover.svelte'

const text = language.utility.manager
const fc = text.fromCharacter

const mounted: Array<{ instance: object, target: HTMLElement }> = []

class ResizeObserverStub {
    observe() {}
    unobserve() {}
    disconnect() {}
}

type Db = { taskPresets: Array<Record<string, unknown>>, utilityAssistants?: unknown[], characters: character[] }
const db = () => DBState.db as unknown as Db

/** An asset key by number: every candidate has its own, so a check names exactly one image. */
const key = (n: number, ext = 'png') => `assets/${n.toString(16).padStart(64, '0')}.${ext}`

function makeChar(chaId: string, extra: Record<string, unknown> = {}): character {
    return { chaId, name: `Name ${chaId}`, type: 'character', desc: '', personality: '', scenario: '', systemPrompt: '', creatorNotes: '', image: '', emotionImages: [], additionalAssets: [], chats: [], ...extra } as unknown as character
}

/** A stub as the real producer makes it, from a shard entry. */
function makeStub(chaId: string, extra: Partial<ShardEntry> = {}): character {
    const entry = { u: `unit-${chaId}`, type: 'character', name: `Archived ${chaId}`, image: key(900), chaId, creatorNotes: '', chatPage: 0, firstMsgIndex: 0, tags: [], creator: '', chats: [{}], ...extra } as unknown as ShardEntry
    return stubFromEntry(entry) as unknown as character
}

/** The full character a cold read returns, filled as an import fills it. */
function makeCopy(chaId: string, extra: Record<string, unknown> = {}): character {
    return makeChar(chaId, { name: `Archived ${chaId}`, desc: 'Archived description', personality: 'Archived personality', image: key(901), emotionImages: [['calm', key(902)]], ...extra })
}

function emotions(count: number, start = 100): Array<[string, string]> {
    return Array.from({ length: count }, (_, index) => [`emo${index}`, key(start + index)] as [string, string])
}

function seed(characters: character[] = []): void {
    DBState.db = {
        customAPIFormat: 0,
        useInstructPrompt: false,
        taskPresets: [
            { id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o', persona: 'Voice.' },
            { id: 'p2', name: 'Plain', instructions: 'Plain.', model: 'gpt4o' },
        ],
        characters,
    } as never
}

const byId = (root: ParentNode, testId: string) => root.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
const allById = (root: ParentNode, testId: string) => Array.from(root.querySelectorAll<HTMLElement>(`[data-testid="${testId}"]`))
const button = (root: ParentNode, label: string) => Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find((candidate) => candidate.textContent?.trim() === label)
const tick = async () => {
    for (let round = 0; round < 8; round++) {
        await Promise.resolve()
        flushSync()
    }
}
async function click(element: HTMLElement | null | undefined): Promise<void> {
    expect(element).toBeTruthy()
    element!.click()
    flushSync()
    await tick()
}

function mountCover(): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push({ instance: mount(ManagerCover, { target, props: {} }), target })
    flushSync()
    return target
}

async function openAssistants(request: Parameters<typeof openManager>[0] = {}): Promise<HTMLElement> {
    const root = mountCover()
    expect(openManager({ tab: 'assistants', ...request })).toBe(true)
    await vi.waitFor(() => expect(byId(root, 'manager-assistants')).not.toBeNull(), { timeout: 5000 })
    await tick()
    return root
}

async function openSource(): Promise<HTMLElement> {
    const root = await openAssistants()
    await click(button(root, text.assistantNew))
    await click(button(root, fc.startCharacter))
    return root
}

const rowOf = (root: ParentNode, chaId: string) => root.querySelector<HTMLButtonElement>(`[data-testid="manager-assistant-source-row"][data-chaid="${chaId}"]`)
const rows = (root: ParentNode) => allById(root, 'manager-assistant-source-row') as HTMLButtonElement[]
const candidates = (root: ParentNode) => allById(root, 'manager-assistant-candidate')
const box = (element: ParentNode) => element.querySelector<HTMLInputElement>('input[type="checkbox"]')!
const nameInput = (element: ParentNode) => element.querySelector<HTMLInputElement>('[data-testid="manager-assistant-candidate-name"]')!
const partOf = (root: ParentNode, name: string) => root.querySelector<HTMLElement>(`[data-testid="manager-assistant-part"][data-part-name="${name}"]`)!
const statusText = (root: ParentNode) => byId(root, 'manager-assistant-source-status')?.textContent?.trim() ?? ''
const countText = (root: ParentNode) => byId(root, 'manager-assistant-preview-count')?.textContent?.trim()

async function pick(root: ParentNode, chaId: string): Promise<void> {
    await click(rowOf(root, chaId))
}

async function openPreview(character: character): Promise<HTMLElement> {
    db().characters.push(character)
    const root = await openSource()
    await pick(root, character.chaId)
    expect(byId(root, 'manager-assistant-preview')).not.toBeNull()
    return root
}

async function choosePreset(root: ParentNode, id: string): Promise<void> {
    const select = byId(root, 'manager-assistant-create-preset') as HTMLSelectElement
    select.value = id
    select.dispatchEvent(new Event('change', { bubbles: true }))
    await tick()
}

async function createNow(root: ParentNode, presetId = 'p1'): Promise<void> {
    await choosePreset(root, presetId)
    await click(button(root, text.assistantCreate))
    await vi.waitFor(() => expect(byId(root, 'manager-assistant-detail')).not.toBeNull(), { timeout: 5000 })
    await tick()
}

function deferred<T>(): { promise: Promise<T>, resolve: (value: T) => void } {
    let resolve!: (value: T) => void
    const promise = new Promise<T>((done) => { resolve = done })
    return { promise, resolve }
}

beforeAll(async () => {
    await import('./ManagerScreen.svelte')
    // The assistant editor's Voice section imports this on mount and nothing awaits it; still loading at teardown, it fails the run.
    await import('src/ts/process/utility/speech/voiceUiEntry')
}, 120_000)

beforeEach(async () => {
    vi.stubGlobal('ResizeObserver', ResizeObserverStub)
    vi.stubGlobal('fetch', h.fetch)
    seed()
    localStorage.clear()
    for (const spy of [h.request, h.fetch, h.importFile, h.readCold, h.restore, h.check, h.choose]) {
        spy.mockReset()
    }
    h.check.mockImplementation(async (): Promise<Check> => ({ ok: true }))
    h.choose.mockResolvedValue(null)
    h.checkSignals.length = 0
    h.createCalls.length = 0
    h.createGate = null
    h.createOverride = null
    h.missing.clear()
    h.saved.length = 0
    resetAssistantDeleteSteps()
    resetBackHandlersForTests()
    resetPageStorageModeForTests()
    setPageStorageMode({ kind: 'store2' })
    resetConversationWriter()
    setConversationHooks({ requestSaveNow: vi.fn(), fetchLogRedactor: () => (_field, line) => line })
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

describe('the start and the source step', () => {
    test('T1 (RR): New assistant shows the two-way start; Blank shows the unchanged form; From a character shows the source step', async () => {
        const root = await openAssistants()
        await click(button(root, text.assistantNew))

        expect(byId(root, 'manager-assistant-start')).not.toBeNull()
        expect(byId(root, 'manager-assistant-create')).toBeNull()
        expect(button(root, fc.startBlank)).toBeTruthy()
        expect(button(root, fc.startCharacter)).toBeTruthy()

        await click(button(root, fc.startBlank))
        expect(byId(root, 'manager-assistant-create')).not.toBeNull()
        expect(byId(root, 'manager-assistant-create-preset')).not.toBeNull()
        expect(root.querySelector('[data-part="manager-assistant-create-title"]')?.textContent).toBe(text.assistantCreateTitle)

        expect(dispatchBack()).toBe(true)
        flushSync()
        expect(byId(root, 'manager-assistant-start')).not.toBeNull()
        await click(button(root, fc.startCharacter))
        expect(byId(root, 'manager-assistant-source')).not.toBeNull()
    })

    test('T2 (RR): the list holds live, archived and private characters, not a group or a trashed one, and the search filters it', async () => {
        db().characters.push(
            makeChar('live', { name: 'Alice' }),
            makeStub('stub'),
            makeChar('priv', { name: 'Private Pete', license: 'private' }),
            makeChar('grp', { name: 'A group', type: 'group' }),
            makeChar('gone', { name: 'In trash', trashTime: 5 }),
        )
        const root = await openSource()

        expect(rows(root).map((row) => row.dataset.chaid)).toEqual(['live', 'stub', 'priv'])
        expect(rowOf(root, 'stub')?.textContent).toContain('Archived stub')

        const search = byId(root, 'manager-assistant-source-search') as HTMLInputElement
        search.value = 'pete'
        search.dispatchEvent(new Event('input', { bubbles: true }))
        await tick()
        expect(rows(root).map((row) => row.dataset.chaid)).toEqual(['priv'])

        search.value = 'zzz'
        search.dispatchEvent(new Event('input', { bubbles: true }))
        await tick()
        expect(rows(root)).toHaveLength(0)
        expect(byId(root, 'manager-assistant-source-empty')?.textContent).toBe(fc.sourceNoMatch)
    })

    test('T2 (RR): an empty library says so, and the list shows 30 rows with Show more for the rest', async () => {
        let root = await openSource()
        expect(byId(root, 'manager-assistant-source-empty')?.textContent).toBe(fc.sourceEmpty)
        await unmount(mounted.pop()!.instance as never)

        db().characters.push(...Array.from({ length: 35 }, (_, index) => makeChar(`c${String(index).padStart(2, '0')}`, { name: `Char ${String(index).padStart(2, '0')}` })))
        closeManager()
        root = await openSource()
        expect(rows(root)).toHaveLength(30)
        await click(button(root, fc.sourceShowMore(5)))
        expect(rows(root)).toHaveLength(35)
    })
})

describe('the preview', () => {
    test('T3 (RR): the defaults, and macro text shows and reaches the record literally', async () => {
        const root = await openPreview(makeChar('c1', {
            name: 'Ann',
            desc: '{{char}} <b>x</b>',
            personality: 'Kind',
            scenario: 'Hidden scenario',
            image: key(7),
            emotionImages: [...emotions(17), ['broken', 'not a key']],
            additionalAssets: [['asset a', key(300), 'png'], ['asset b', key(301), 'png']],
        }))

        expect(byId(root, 'manager-assistant-preview')?.querySelector('b')).toBeNull()
        const description = partOf(root, 'description').querySelector('textarea') as HTMLTextAreaElement
        expect(description.value).toBe('{{char}} <b>x</b>')
        expect(partOf(root, 'personality').querySelector('textarea')).not.toBeNull()
        expect(partOf(root, 'scenario').querySelector('textarea')).toBeNull()
        expect(box(partOf(root, 'scenario')).checked).toBe(false)
        expect(box(partOf(root, 'description')).checked).toBe(true)

        const tiles = candidates(root)
        expect(tiles).toHaveLength(20)
        expect(countText(root)).toBe(fc.statesCount(16, 16))
        expect(tiles.filter((tile) => tile.dataset.picked === 'true').map((tile) => tile.dataset.origin)).toEqual(Array(16).fill('emotion'))
        expect(tiles.filter((tile) => tile.dataset.origin === 'asset').every((tile) => tile.dataset.picked === 'false')).toBe(true)
        await vi.waitFor(() => expect(allById(root, 'manager-assistant-candidate-status').map((chip) => chip.textContent)).toEqual([fc.willSkip(fc.skip.badKey)]))

        await createNow(root)
        const [made] = liveAssistants()
        expect(made.persona).toBe('{{char}} <b>x</b>\n\nKind')
        expect(made.name).toBe('Ann')
    })

    test('T3 (RR): a broken emotion key shows its static skip mark and cannot be selected', async () => {
        const root = await openPreview(makeChar('c1', { emotionImages: [['ok', key(1)], ['broken', 'not a key']] }))
        const tiles = candidates(root)
        expect(tiles[1].querySelector('[data-testid="manager-assistant-candidate-status"]')?.textContent).toBe(fc.willSkip(fc.skip.badKey))
        expect(box(tiles[1]).disabled).toBe(true)
        expect(countText(root)).toBe(fc.statesCount(1, 16))
    })

    test('T4 (RR): edits to parts, the name, the icon and the selection reach the record exactly', async () => {
        const root = await openPreview(makeChar('c1', {
            name: 'Ann', desc: 'Original description', personality: 'Original personality', scenario: 'Scenario text', image: key(7),
            emotionImages: [['happy', key(1)], ['sad', key(2)]],
            additionalAssets: [['asset a', key(300), 'png']],
        }))

        const description = partOf(root, 'description').querySelector('textarea') as HTMLTextAreaElement
        description.value = 'Edited description'
        description.dispatchEvent(new Event('input', { bubbles: true }))
        await click(box(partOf(root, 'personality')))
        await click(box(partOf(root, 'scenario')))
        const name = byId(root, 'manager-assistant-preview-name') as HTMLInputElement
        name.value = 'Renamed'
        name.dispatchEvent(new Event('input', { bubbles: true }))
        const tiles = candidates(root)
        nameInput(tiles[0]).value = '  Joy  '
        nameInput(tiles[0]).dispatchEvent(new Event('input', { bubbles: true }))
        await click(box(tiles[1]))
        await click(box(tiles[2]))
        await tick()

        await createNow(root)

        const [made] = liveAssistants()
        expect(made.name).toBe('Renamed')
        expect(made.persona).toBe('Edited description\n\nScenario text')
        expect(made.icon).toBe(h.saved[0])
        expect([...made.states!.keys()]).toEqual(['Joy', 'asset a'])
        expect(h.createCalls[0].selection.states.map((state) => state.key)).toEqual([key(1), key(300)])
    })

    test('T4 (RR): with the portrait off no icon is made', async () => {
        const root = await openPreview(makeChar('c1', { image: key(7) }))
        await click(box(byId(root, 'manager-assistant-preview')!.querySelector('section')!))
        await createNow(root)
        expect(liveAssistants()[0].icon).toBe('')
        expect(h.createCalls[0].selection.icon).toBeNull()
    })

    test('T5 (RR): at most 16 can be selected, names are normalized, and an empty, unusable or duplicate name blocks Create', async () => {
        const root = await openPreview(makeChar('c1', { emotionImages: emotions(20) }))
        await choosePreset(root, 'p1')
        const create = () => button(root, text.assistantCreate)!

        expect(countText(root)).toBe(fc.statesCount(16, 16))
        const tiles = candidates(root)
        expect(tiles[16].dataset.picked).toBe('false')
        expect(box(tiles[16]).disabled).toBe(true)
        await click(box(tiles[0]))
        expect(countText(root)).toBe(fc.statesCount(15, 16))
        expect(box(tiles[16]).disabled).toBe(false)
        await click(box(tiles[16]))
        expect(countText(root)).toBe(fc.statesCount(16, 16))

        nameInput(tiles[1]).value = '   '
        nameInput(tiles[1]).dispatchEvent(new Event('input', { bubbles: true }))
        await tick()
        expect(tiles[1].querySelector('[data-testid="manager-assistant-candidate-problem"]')?.textContent).toBe(fc.stateNameEmpty)
        expect(create().disabled).toBe(true)

        nameInput(tiles[1]).value = '\u0001'
        nameInput(tiles[1]).dispatchEvent(new Event('input', { bubbles: true }))
        await tick()
        expect(tiles[1].querySelector('[data-testid="manager-assistant-candidate-problem"]')?.textContent).toBe(fc.stateNameUnusable)
        expect(create().disabled).toBe(true)

        nameInput(tiles[1]).value = nameInput(tiles[2]).value
        nameInput(tiles[1]).dispatchEvent(new Event('input', { bubbles: true }))
        await tick()
        expect(tiles[1].querySelector('[data-testid="manager-assistant-candidate-problem"]')?.textContent).toBe(fc.stateNameDuplicate)
        expect(create().disabled).toBe(true)

        nameInput(tiles[1]).value = '  Fresh  '
        nameInput(tiles[1]).dispatchEvent(new Event('input', { bubbles: true }))
        await tick()
        expect(create().disabled).toBe(false)
        await click(create())
        await vi.waitFor(() => expect(h.createCalls).toHaveLength(1))
        expect(h.createCalls[0].selection.states[0].name).toBe('Fresh')
        expect(h.createCalls[0].selection.states).toHaveLength(16)
    })

    test('T6 (RR): image checks run only for the portrait and the selected images, once each', async () => {
        const root = await openPreview(makeChar('c1', {
            image: key(7),
            emotionImages: emotions(18),
            additionalAssets: [['asset a', key(300), 'png']],
        }))
        await vi.waitFor(() => expect(h.check).toHaveBeenCalledTimes(17))
        const checked = h.check.mock.calls.map((call) => call[0] as string)
        expect(new Set(checked)).toEqual(new Set([key(7), ...emotions(16).map(([, value]) => value)]))

        // The selection is full, so the asset cannot be turned on yet; room is made, then it is checked once and never again.
        const asset = candidates(root)[18]
        expect(box(asset).disabled).toBe(true)
        await click(box(candidates(root)[0]))
        await click(box(asset))
        await vi.waitFor(() => expect(h.check.mock.calls.filter((call) => call[0] === key(300))).toHaveLength(1))
        await click(box(asset))
        await click(box(asset))
        await tick()
        expect(h.check.mock.calls.filter((call) => call[0] === key(300))).toHaveLength(1)
        expect(h.check).toHaveBeenCalledTimes(18)
    })

    test('T6 (RR): leaving the preview aborts the check that is running, and no further check starts', async () => {
        const gate = deferred<Check>()
        h.check.mockImplementation(() => gate.promise)
        const root = await openPreview(makeChar('c1', { image: key(7), emotionImages: emotions(3) }))
        await vi.waitFor(() => expect(h.check).toHaveBeenCalledTimes(1))
        const signal = h.checkSignals[0]
        expect(signal.aborted).toBe(false)
        expect(byId(root, 'manager-assistant-portrait-status')?.textContent).toBe(fc.checking)

        expect(dispatchBack()).toBe(true)
        flushSync()
        expect(signal.aborted).toBe(true)
        gate.resolve({ ok: true })
        await tick()
        expect(h.check).toHaveBeenCalledTimes(1)
    })

    test('T6 (RR): a failed check marks the image as will be skipped with its reason', async () => {
        h.check.mockImplementation(async (checked: string): Promise<Check> => (checked === key(2) ? { ok: false, reason: 'unsupported' } : { ok: true }))
        const root = await openPreview(makeChar('c1', { emotionImages: [['a', key(1)], ['b', key(2)]] }))
        await vi.waitFor(() => expect(candidates(root)[1].querySelector('[data-testid="manager-assistant-candidate-status"]')?.textContent).toBe(fc.willSkip(fc.skip.unsupported)))
        expect(candidates(root)[0].querySelector('[data-testid="manager-assistant-candidate-status"]')).toBeNull()
    })
})

describe('creating', () => {
    test('T7 (RR): an assistant made with everything opens its detail with no notice; one with a missing image shows what was skipped', async () => {
        let root = await openPreview(makeChar('c1', { emotionImages: [['a', key(1)]] }))
        await createNow(root)
        expect(byId(root, 'manager-assistant-created-notice')).toBeNull()
        expect(h.saved).toHaveLength(1)

        await unmount(mounted.pop()!.instance as never)
        closeManager()
        h.missing.add(key(2))
        h.missing.add(key(7))
        db().characters.length = 0
        root = await openPreview(makeChar('c2', { image: key(7), emotionImages: [['gone', key(2)], ['here', key(3)]] }))
        await createNow(root)

        const notice = byId(root, 'manager-assistant-created-notice')!
        expect(notice.textContent).toContain(fc.createdSkipped(2))
        expect(notice.textContent).toContain(fc.skippedItem(fc.skippedIcon, fc.skip.missing))
        expect(notice.textContent).toContain(fc.skippedItem('gone', fc.skip.missing))
        expect(notice.textContent).not.toContain('here')
        expect(notice.compareDocumentPosition(byId(root, 'manager-assistant-detail')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
        await click(byId(root, 'manager-assistant-created-notice-dismiss'))
        expect(byId(root, 'manager-assistant-created-notice')).toBeNull()
    })

    test('T8 (RR): each refusal shows its own text and an aborted create shows none', async () => {
        const root = await openPreview(makeChar('c1', { emotionImages: [['a', key(1)]] }))
        await choosePreset(root, 'p1')
        const notice = () => byId(root, 'manager-assistant-preview-notice')?.textContent ?? null
        const refusals: Array<[string, string | null]> = [
            ['container', text.refusalContainer],
            ['preset-gone', text.refusalPresetGone],
            ['state-limit', text.images.stateLimit(16)],
            ['bad-name', fc.refusalBadName],
            ['bad-key', fc.refusalSaveFailed],
            ['save-failed', fc.refusalSaveFailed],
            ['aborted', null],
        ]
        for (const [reason, expected] of refusals) {
            h.createOverride = () => ({ ok: false, reason })
            await click(button(root, text.assistantCreate))
            await vi.waitFor(() => expect(notice()).toBe(expected))
            if (expected === null) {
                expect(byId(root, 'manager-assistant-preview-notice')).toBeNull()
            }
            // The next attempt clears the last refusal.
            h.createOverride = () => ({ ok: false, reason: 'aborted' })
            await click(button(root, text.assistantCreate))
            await vi.waitFor(() => expect(notice()).toBeNull())
        }
        expect(byId(root, 'manager-assistant-preview')).not.toBeNull()
    })

    test('T8 (RR): with the assistant limit reached the refusal shows before Create is pressed, and Create is off', async () => {
        db().utilityAssistants = Array.from({ length: 100 }, (_, index) => ({ v: 1, id: `a${index}`, presetId: 'p1' }))
        const root = await openPreview(makeChar('c1'))
        await choosePreset(root, 'p1')
        expect(byId(root, 'manager-assistant-preview-notice')?.textContent).toBe(text.refusalLimit(100, 0))
        expect(button(root, text.assistantCreate)!.disabled).toBe(true)
        expect(h.createCalls).toHaveLength(0)
    })

    test('T9 (RR): a double tap creates once, and Cancel while it runs aborts it: no record, no notice', async () => {
        const gate = deferred<void>()
        h.createGate = gate.promise
        const root = await openPreview(makeChar('c1', { emotionImages: [['a', key(1)]] }))
        await choosePreset(root, 'p1')
        const create = button(root, text.assistantCreate)!
        create.click()
        create.click()
        flushSync()
        await tick()
        expect(h.createCalls).toHaveLength(1)

        await click(button(root, language.cancel))
        expect(h.createCalls[0].signal.aborted).toBe(true)
        gate.resolve()
        await tick()
        expect(liveAssistants()).toHaveLength(0)
        expect(byId(root, 'manager-assistant-detail')).toBeNull()
        expect(byId(root, 'manager-assistant-created-notice')).toBeNull()
        expect(byId(root, 'manager-assistant-source')).not.toBeNull()
    })

    test('T9 (RR): Back while it runs aborts it the same way', async () => {
        const gate = deferred<void>()
        h.createGate = gate.promise
        const root = await openPreview(makeChar('c1'))
        await choosePreset(root, 'p1')
        await click(button(root, text.assistantCreate))
        expect(h.createCalls).toHaveLength(1)

        expect(dispatchBack()).toBe(true)
        flushSync()
        expect(h.createCalls[0].signal.aborted).toBe(true)
        gate.resolve()
        await tick()
        expect(liveAssistants()).toHaveLength(0)
    })

    test('T10 (RR): two creates from one character give two assistants with distinct ids, and the record keeps no link to the character', async () => {
        const character = makeChar('source-qz', { name: 'Ann', desc: 'Same' })
        let root = await openPreview(character)
        await createNow(root)
        await click(root.querySelector('[data-testid="manager-back"]') as HTMLElement)
        await click(button(root, text.assistantNew))
        await click(button(root, fc.startCharacter))
        await pick(root, 'source-qz')
        await createNow(root)

        const made = liveAssistants()
        expect(made).toHaveLength(2)
        expect(new Set(made.map((view) => view.id)).size).toBe(2)
        expect(Object.keys(made[0].raw as object).sort()).toEqual(expect.arrayContaining(['id', 'presetId']))
        expect(JSON.stringify(made.map((view) => view.raw))).not.toContain('source-qz')
        root = mounted[0].target
    })
})

describe('Back and the New preset round trip', () => {
    test('T12 (RR): the New preset round trip keeps the draft and selects the new preset', async () => {
        const root = await openPreview(makeChar('c1', { name: 'Ann', desc: 'Original' }))
        const name = byId(root, 'manager-assistant-preview-name') as HTMLInputElement
        name.value = 'Edited name'
        name.dispatchEvent(new Event('input', { bubbles: true }))
        const description = partOf(root, 'description').querySelector('textarea') as HTMLTextAreaElement
        description.value = 'Edited text'
        description.dispatchEvent(new Event('input', { bubbles: true }))
        await tick()

        await click(button(root, text.assistantNewPreset))
        expect(byId(root, 'manager-preset-editor')).not.toBeNull()
        expect(db().taskPresets).toHaveLength(3)
        const created = db().taskPresets[2].id as string

        expect(dispatchBack()).toBe(true)
        flushSync()
        await tick()

        expect(byId(root, 'manager-assistant-preview')).not.toBeNull()
        expect((byId(root, 'manager-assistant-preview-name') as HTMLInputElement).value).toBe('Edited name')
        expect((partOf(root, 'description').querySelector('textarea') as HTMLTextAreaElement).value).toBe('Edited text')
        expect((byId(root, 'manager-assistant-create-preset') as HTMLSelectElement).value).toBe(created)
    })

    test('T12 (RR): a switch to the presets tab and back keeps the draft', async () => {
        const root = await openPreview(makeChar('c1', { name: 'Ann' }))
        const name = byId(root, 'manager-assistant-preview-name') as HTMLInputElement
        name.value = 'Kept'
        name.dispatchEvent(new Event('input', { bubbles: true }))
        await tick()

        await click(byId(root, 'manager-tab-presets'))
        await click(byId(root, 'manager-tab-assistants'))

        expect((byId(root, 'manager-assistant-preview-name') as HTMLInputElement).value).toBe('Kept')
    })

    test('T13 (RR): Back steps preview, source, start, list, then closes the manager; the header Back does the same', async () => {
        const root = await openPreview(makeChar('c1'))

        for (const expected of ['manager-assistant-source', 'manager-assistant-start', 'manager-assistant-list']) {
            expect(dispatchBack()).toBe(true)
            flushSync()
            await tick()
            expect(byId(root, expected)).not.toBeNull()
        }
        expect(get(managerOpen)).toBe(true)

        await click(button(root, text.assistantNew))
        await click(button(root, fc.startCharacter))
        await pick(root, 'c1')
        for (const expected of ['manager-assistant-source', 'manager-assistant-start', 'manager-assistant-list']) {
            await click(byId(root, 'manager-back'))
            expect(byId(root, expected)).not.toBeNull()
        }
        expect(dispatchBack()).toBe(true)
        flushSync()
        expect(get(managerOpen)).toBe(false)
    })

    test('T15 (RR): a request for a live character opens its preview, and Back goes straight to the list', async () => {
        db().characters.push(makeChar('c1', { name: 'Ann', desc: 'From grid' }))
        const root = await openAssistants({ fromCharacterId: 'c1' })

        expect(byId(root, 'manager-assistant-preview')).not.toBeNull()
        expect((byId(root, 'manager-assistant-preview-name') as HTMLInputElement).value).toBe('Ann')
        expect(h.readCold).not.toHaveBeenCalled()
        expect(dispatchBack()).toBe(true)
        flushSync()
        await tick()
        expect(byId(root, 'manager-assistant-list')).not.toBeNull()
        expect(dispatchBack()).toBe(true)
        flushSync()
        expect(get(managerOpen)).toBe(false)
    })

    test('T15 (RR): a request for an unknown character opens the source step with the gone text, and the request alone asks for the assistants tab', async () => {
        db().characters.push(makeChar('c1'))
        const root = mountCover()
        expect(openManager({ fromCharacterId: 'missing' })).toBe(true)
        await vi.waitFor(() => expect(byId(root, 'manager-assistant-source')).not.toBeNull(), { timeout: 5000 })
        await tick()
        expect(byId(root, 'manager-assistant-source-message')?.textContent).toBe(fc.sourceGone)
        expect(rows(root)).toHaveLength(1)
    })

    test('T15 (RR): an archived request that was abandoned is not read again when the source step is opened later', async () => {
        db().characters.push(makeStub('s1'))
        const gate = deferred<unknown>()
        h.readCold.mockImplementation(() => gate.promise)
        const root = await openAssistants({ fromCharacterId: 's1' })
        expect(h.readCold).toHaveBeenCalledTimes(1)

        expect(dispatchBack()).toBe(true)
        flushSync()
        gate.resolve({ status: 'ok', character: makeCopy('s1') })
        await tick()
        await click(button(root, fc.startCharacter))

        expect(byId(root, 'manager-assistant-source')).not.toBeNull()
        expect(h.readCold).toHaveBeenCalledTimes(1)
        expect(statusText(root)).toBe('')
        expect(byId(root, 'manager-assistant-preview')).toBeNull()
    })

    test('T15 (RR): a request for an archived character shows the reading state, then the preview from the copy; Back goes to the list', async () => {
        const stub = makeStub('s1')
        db().characters.push(stub)
        const gate = deferred<unknown>()
        h.readCold.mockImplementation(() => gate.promise)
        const root = await openAssistants({ fromCharacterId: 's1' })

        expect(statusText(root)).toBe(fc.sourceReading('Archived s1'))
        expect(byId(root, 'manager-assistant-preview')).toBeNull()
        gate.resolve({ status: 'ok', character: makeCopy('s1') })
        await vi.waitFor(() => expect(byId(root, 'manager-assistant-preview')).not.toBeNull())
        expect((byId(root, 'manager-assistant-preview-name') as HTMLInputElement).value).toBe('Archived s1')

        expect(dispatchBack()).toBe(true)
        flushSync()
        await tick()
        expect(byId(root, 'manager-assistant-list')).not.toBeNull()
        expect(h.restore).not.toHaveBeenCalled()
    })
})

describe('a card file', () => {
    const cardCharacter = () => makeChar('card', { name: 'Card Ann', desc: 'From the card', emotionImages: [['calm', key(5)]] })

    test('T11 (RR): a card file gives a preview and leaves the library as it was', async () => {
        db().characters.push(makeChar('c1'))
        const library = db().characters
        const before = [...library]
        h.choose.mockResolvedValue(new File([new Uint8Array([1])], 'ann.png'))
        h.importFile.mockResolvedValue({ kind: 'imported', index: null, character: cardCharacter(), carriage: { format: 'old' } })
        const root = await openSource()

        await click(button(root, fc.importCard))
        await vi.waitFor(() => expect(byId(root, 'manager-assistant-preview')).not.toBeNull())

        expect((byId(root, 'manager-assistant-preview-name') as HTMLInputElement).value).toBe('Card Ann')
        expect(h.importFile.mock.calls[0][0]).toMatchObject({ name: 'ann.png', returnCharacter: true })
        expect(db().characters).toBe(library)
        expect(db().characters).toEqual(before)
    })

    test('T11 (RR): a refused, declined or cancelled read stays on the source step with the rows enabled', async () => {
        db().characters.push(makeChar('c1'))
        const root = await openSource()

        h.choose.mockResolvedValue(new File([new Uint8Array([1])], 'x.png'))
        for (const outcome of [{ kind: 'refused', reason: 'No.' }, { kind: 'declined' }, { kind: 'imported', index: 1 }]) {
            h.importFile.mockResolvedValue(outcome)
            await click(button(root, fc.importCard))
            expect(byId(root, 'manager-assistant-source')).not.toBeNull()
            expect(byId(root, 'manager-assistant-preview')).toBeNull()
            await vi.waitFor(() => expect(button(root, fc.importCard)!.disabled).toBe(false))
            expect(rowOf(root, 'c1')!.disabled).toBe(false)
        }
        h.choose.mockResolvedValue(null)
        await click(button(root, fc.importCard))
        expect(byId(root, 'manager-assistant-source')).not.toBeNull()
    })

    test('T11 (RR): a late result after Back is ignored', async () => {
        const gate = deferred<unknown>()
        h.choose.mockResolvedValue(new File([new Uint8Array([1])], 'x.png'))
        h.importFile.mockImplementation(() => gate.promise)
        const root = await openSource()
        await click(button(root, fc.importCard))
        expect(button(root, fc.importCard)!.disabled).toBe(true)

        expect(dispatchBack()).toBe(true)
        flushSync()
        gate.resolve({ kind: 'imported', index: null, character: cardCharacter(), carriage: { format: 'old' } })
        await tick()
        await tick()

        expect(byId(root, 'manager-assistant-preview')).toBeNull()
        expect(byId(root, 'manager-assistant-start')).not.toBeNull()
    })
})

describe('archived and private sources', () => {
    test('T21 (RR): picking an archived character shows the reading state, then the preview from the copy; the stub and the library are untouched and a create succeeds', async () => {
        const stub = makeStub('s1')
        const live = makeChar('c1')
        db().characters.push(stub, live)
        const library = db().characters
        const slot = library[0]
        const stubJson = JSON.stringify(slot)
        const gate = deferred<unknown>()
        h.readCold.mockImplementation(() => gate.promise)
        const root = await openSource()

        await pick(root, 's1')
        expect(statusText(root)).toBe(fc.sourceReading('Archived s1'))
        expect(rowOf(root, 's1')!.getAttribute('aria-busy')).toBe('true')
        expect(rowOf(root, 'c1')!.disabled).toBe(true)
        expect(button(root, fc.importCard)!.disabled).toBe(true)
        expect(h.readCold).toHaveBeenCalledTimes(1)
        expect(h.readCold.mock.calls[0][0]).toBe(slot)

        gate.resolve({ status: 'ok', character: makeCopy('s1', { desc: 'Archived description' }) })
        await vi.waitFor(() => expect(byId(root, 'manager-assistant-preview')).not.toBeNull())
        expect((byId(root, 'manager-assistant-preview-name') as HTMLInputElement).value).toBe('Archived s1')
        expect((partOf(root, 'description').querySelector('textarea') as HTMLTextAreaElement).value).toBe('Archived description')
        expect(candidates(root)).toHaveLength(1)
        expect(nameInput(candidates(root)[0]).value).toBe('calm')

        expect(db().characters).toBe(library)
        expect(db().characters).toHaveLength(2)
        expect(db().characters[0]).toBe(slot)
        expect(JSON.stringify(slot)).toBe(stubJson)
        expect(stub.coldstorage).toBe('unit-s1')
        expect(h.restore).not.toHaveBeenCalled()

        await createNow(root)
        expect(liveAssistants()).toHaveLength(1)
        expect(liveAssistants()[0].persona).toBe('Archived description\n\nArchived personality')
        expect(db().characters[0]).toBe(slot)
        expect(h.restore).not.toHaveBeenCalled()
    })

    test.each([
        ['missing', { status: 'missing' }, 'missing'],
        ['mismatch', { status: 'mismatch' }, 'mismatch'],
        ['unreadable with no kind', { status: 'unreadable', error: new Error('x') }, 'unreadable'],
        ['unavailable', { status: 'unreadable', error: new Error('x'), kind: 'unavailable' }, 'unavailable'],
        ['damaged', { status: 'unreadable', error: new Error('x'), kind: 'damaged' }, 'damaged'],
    ] as const)('T22 (RR): a %s read stays on the source step with the named failure text, the rows come back on, and a retry works', async (_label, outcome, reason) => {
        const stub = makeStub('s1')
        db().characters.push(stub, makeChar('c1'))
        const stubJson = JSON.stringify(db().characters[0])
        h.readCold.mockResolvedValueOnce(outcome)
        const root = await openSource()

        await pick(root, 's1')

        expect(byId(root, 'manager-assistant-source-message')?.textContent).toBe(namedRestoreFailureText('Archived s1', reason))
        expect(byId(root, 'manager-assistant-preview')).toBeNull()
        expect(statusText(root)).toBe('')
        expect(rowOf(root, 'c1')!.disabled).toBe(false)
        expect(rowOf(root, 's1')!.disabled).toBe(false)
        expect(button(root, fc.importCard)!.disabled).toBe(false)
        expect(JSON.stringify(db().characters[0])).toBe(stubJson)

        h.readCold.mockResolvedValueOnce({ status: 'ok', character: makeCopy('s1') })
        await pick(root, 's1')
        await vi.waitFor(() => expect(byId(root, 'manager-assistant-preview')).not.toBeNull())
        expect(byId(root, 'manager-assistant-source-message')).toBeNull()
    })

    test('T23 (RR): a private character, live or archived, creates an assistant with no skip text', async () => {
        db().characters.push(makeChar('priv', { name: 'Private Pete', desc: 'Secret', license: 'private' }), makeStub('s1'))
        h.readCold.mockResolvedValue({ status: 'ok', character: makeCopy('s1', { license: 'private', desc: 'Archived secret' }) })
        let root = await openSource()
        await pick(root, 'priv')
        await createNow(root)
        expect(liveAssistants()[0].persona).toBe('Secret')
        expect(byId(root, 'manager-assistant-created-notice')).toBeNull()

        await click(byId(root, 'manager-back'))
        await click(button(root, text.assistantNew))
        await click(button(root, fc.startCharacter))
        await pick(root, 's1')
        await createNow(root)
        expect(liveAssistants()).toHaveLength(2)
        expect(liveAssistants()[1].persona).toBe('Archived secret\n\nArchived personality')
        expect(byId(root, 'manager-assistant-created-notice')).toBeNull()
        root = mounted[0].target
    })

    test('T24 (RR): Back while an archived read is pending returns to the start; the late result opens no preview and sets no message', async () => {
        const gate = deferred<unknown>()
        db().characters.push(makeStub('s1'))
        h.readCold.mockImplementation(() => gate.promise)
        const root = await openSource()
        await pick(root, 's1')
        expect(statusText(root)).not.toBe('')

        expect(dispatchBack()).toBe(true)
        flushSync()
        await tick()
        expect(byId(root, 'manager-assistant-start')).not.toBeNull()

        gate.resolve({ status: 'ok', character: makeCopy('s1') })
        await tick()
        await tick()
        expect(byId(root, 'manager-assistant-preview')).toBeNull()
        expect(byId(root, 'manager-assistant-start')).not.toBeNull()
        await click(button(root, fc.startCharacter))
        expect(byId(root, 'manager-assistant-source-message')).toBeNull()
        expect(rowOf(root, 's1')!.disabled).toBe(false)
    })

    test('T24 (RR): a result that arrives after the source view was unmounted by a tab switch opens no preview', async () => {
        const gate = deferred<unknown>()
        db().characters.push(makeStub('s1'))
        h.readCold.mockImplementation(() => gate.promise)
        const root = await openSource()
        await pick(root, 's1')

        await click(byId(root, 'manager-tab-presets'))
        gate.resolve({ status: 'ok', character: makeCopy('s1') })
        await tick()
        await click(byId(root, 'manager-tab-assistants'))

        expect(byId(root, 'manager-assistant-source')).not.toBeNull()
        expect(byId(root, 'manager-assistant-preview')).toBeNull()
        expect(statusText(root)).toBe('')
        expect(rowOf(root, 's1')!.disabled).toBe(false)
    })
})

describe('no request leaves the page', () => {
    test('T16 (RR): the library, card, archived and create flows make no fetch and no model request', async () => {
        db().characters.push(makeChar('c1', { desc: 'a', image: key(7), emotionImages: [['a', key(1)]] }), makeStub('s1'))
        h.readCold.mockResolvedValue({ status: 'ok', character: makeCopy('s1') })
        h.choose.mockResolvedValue(new File([new Uint8Array([1])], 'x.png'))
        h.importFile.mockResolvedValue({ kind: 'imported', index: null, character: makeChar('card'), carriage: { format: 'old' } })
        const root = await openSource()

        await pick(root, 'c1')
        await createNow(root)
        await click(byId(root, 'manager-back'))
        await click(button(root, text.assistantNew))
        await click(button(root, fc.startCharacter))
        await pick(root, 's1')
        await click(byId(root, 'manager-back'))
        await click(button(root, fc.importCard))
        await vi.waitFor(() => expect(byId(root, 'manager-assistant-preview')).not.toBeNull())

        expect(h.fetch).not.toHaveBeenCalled()
        expect(h.request).not.toHaveBeenCalled()
        expect(liveAssistants()).toHaveLength(1)
    })
})
