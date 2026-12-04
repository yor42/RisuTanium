// @vitest-environment jsdom
/**
 * Expand all and Ctrl+Alt+O open the card headers in waves and mount card bodies in frame-paced batches through the real
 * form and history service: a list with more than one wave to open opens its first wave in the click and the others one
 * wave per frame, then the bodies mount, then the colour; an open card whose body has not mounted stays hidden and empty,
 * and moves, removals, adds, drags, outside list changes and unmounts leave every mounted body in place and no frame queued.
 * Each test names its class: reproducer (fails on the code before waves), guard (passes before and after).
 * MOCKED: the page store, the platform and plugin modules, the model data store and the two OpenRouter fetches; the
 * animation frame is a manual queue and the card and list rectangles are laid out by hand for the drag.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    marks: 0,
    selection: { selId: 0 },
    quick: { open: true },
}))

vi.mock('src/ts/globalApi.svelte', () => ({
    getSaveMarkCount: () => h.marks,
    getFileSrc: async (path: string, use: string) => `blob:${use}:${path}`,
    readImage: () => Promise.resolve(undefined),
    saveAsset: vi.fn(),
    downloadFile: vi.fn(),
    fetchNative: vi.fn(),
    globalFetch: vi.fn(),
    aiWatermarkingLawApplies: () => false,
}))
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    const state = $state({ db: {} as unknown })
    return {
        MobileGUI: writable(false),
        settingsOpen: writable(false),
        ReloadGUIPointer: writable(0),
        CharConfigSubMenu: writable(0),
        SettingsMenuIndex: writable(-1),
        botMakerMode: writable(false),
        sideBarStore: writable(false),
        frozenSaveKeysStore: writable([]),
        selectedCharID: writable(0),
        clearCharEmotionCache: vi.fn(),
        DBState: state,
        get selIdState() { return h.selection },
        get QuickSettings() { return h.quick },
    }
})
vi.mock('src/ts/chatShell/shellSwitch.svelte', () => ({ shellEligible: () => false }))
vi.mock('src/ts/alertPrompts', async (importOriginal) => ({ ...(await importOriginal<typeof import('src/ts/alertPrompts')>()), pageCovered: () => false }))
vi.mock('src/ts/horde/getModels', () => ({ getHordeModels: vi.fn(async () => []) }))
vi.mock('src/ts/model/modelData/modelDataStore', () => ({ startModelData: vi.fn(), refreshModelDataNow: vi.fn(), refreshAllNow: vi.fn(async () => {}) }))
vi.mock('src/ts/studio/longText/cbsCheck', async (importOriginal) => {
    const actual = await importOriginal<typeof import('src/ts/studio/longText/cbsCheck')>()
    return { ...actual, checkCbs: vi.fn(actual.checkCbs) }
})
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('src/ts/plugins/plugins.svelte', async () => {
    const { writable } = await import('svelte/store')
    return { customProviderStore: writable([]), pluginV2: { providerOptions: new Map(), providers: new Map() } }
})
vi.mock('src/ts/plugins/apiV3/v3.svelte', () => ({ customV3ProviderMetaStore: [] }))
vi.mock('src/ts/model/openrouter', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/model/openrouter')>()),
    getOpenRouterProviders: vi.fn(async () => []),
    getOpenRouterModels: vi.fn(async () => []),
}))

import { DBState } from 'src/ts/stores.svelte'
import { resetAddedModelsForTests } from 'src/ts/model/modelData/addedModels.svelte'
import { resetModelDataForTests } from 'src/ts/model/modelData/modelDataService.svelte'
import { createSaveAck, type SaveAck, type SaveAckDeps } from 'src/ts/studio/edit/saveAck.svelte'
import { presetOwnerKey } from 'src/ts/studio/edit/presetTarget'
import { templateAdd } from 'src/ts/studio/edit/promptTemplateOps'
import type { PromptTemplateEntry } from 'src/ts/studio/history/fieldAccess'
import { installFrameQueue, queuedFrameCount, runFrame, uninstallFrameQueue } from 'src/ts/tests/firstFrame.test-helpers'
import { presetNamed, seedPresetDb } from 'src/ts/studio/edit/tests/presetFixture.test-helpers'
import { setMacroIndexForTests } from 'src/ts/studio/longText/macroIndexService'
import { checkCbs } from 'src/ts/studio/longText/cbsCheck'
import { setLowPower } from 'src/ts/chatShell/motionPrefs.svelte'
import { createMacroIndex } from 'src/ts/studio/longText/macroIndex'
import { resetStudioScreenForTests, studioScreen } from 'src/ts/studio/studioScreen.svelte'
import { createOwnerHistoryService, type OwnerHistoryService } from '../../ts/studio/history/ownerHistory.svelte'
import { resetStudioHistoryAccessorForTests, setStudioHistoryServiceForTests, setStudioVisitAckForTests } from '../../ts/studio/history/studioHistoryService.svelte'
import { COALESCE_MS } from '../../ts/studio/history/historyModel'
import { createFakeClock, drainMicrotasks, type FakeClock } from '../../ts/studio/history/tests/historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from '../../ts/studio/history/tests/studioStoreDoubles'
import StudioPresetAdvancedForm from './StudioPresetAdvancedForm.svelte'
import { setLiveKeysBlockedReader } from '../../ts/keyEventBlocked'

const dbBag = (): Record<string, unknown> => DBState.db as unknown as Record<string, unknown>
const slotBag = (index: number): Record<string, unknown> => DBState.db.botPresets[index] as unknown as Record<string, unknown>

function makeAck(clock: FakeClock): SaveAck {
    const deps: SaveAckDeps = {
        getMarkCount: () => h.marks,
        getCommittedMarkCount: () => 0,
        afterNextCommit: () => {},
        requestSaveNow: () => {},
        getPeerSaveCount: () => 0,
        onStopped: () => () => {},
        isStopped: () => false,
        subscribeFailure: () => () => {},
        currentFailure: () => null,
        frozenKeys: () => new Set<string>(),
        isCharacterUnsavable: () => false,
        onPassStart: () => () => {},
        visible: () => true,
        onVisibilityChange: () => () => {},
        clock,
    }
    return createSaveAck(deps)
}

let service: OwnerHistoryService
let clock: FakeClock
let ids: string[]
let mounted: { app: ReturnType<typeof mount>; host: HTMLElement }[] = []

function makeService(): void {
    clock = createFakeClock()
    service = createOwnerHistoryService({
        store: createMemoryStudioStore(),
        claim: createClaimDouble(),
        clock,
        pageSession: 'p1',
        registerLeaveFlush: () => () => {},
    })
    setStudioHistoryServiceForTests(service)
    setStudioVisitAckForTests(makeAck(clock))
}

async function settle(): Promise<void> {
    await drainMicrotasks()
    flushSync()
    await drainMicrotasks()
    flushSync()
}

async function mountPreset(index: number): Promise<void> {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const app = mount(StudioPresetAdvancedForm, { target: host, props: { presetId: ids[index] } })
    mounted.push({ app, host })
    flushSync()
    await settle()
}

async function unmountAll(): Promise<void> {
    for (const entry of mounted.splice(0)) {
        await unmount(entry.app)
        entry.host.remove()
    }
}

function seed(): void {
    ids = seedPresetDb([presetNamed('A', 'a=A'), presetNamed('B', 'b=B')], 0, 'a=A')
    dbBag().showUnrecommended = false
    dbBag().aiModel = 'gpt4o'
    dbBag().subModel = 'gpt4o'
    dbBag().dynamicModelRegistry = true
    dbBag().customModels = []
    for (const index of [0, 1]) {
        Object.assign(slotBag(index), { aiModel: 'gpt4o', subModel: 'gpt4o' })
    }
}

const owner = (index: number) => presetOwnerKey(ids[index])
const part = (name: string): HTMLElement | null => document.querySelector<HTMLElement>(`[data-part="${name}"]`)
const parts = (name: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(`[data-part="${name}"]`)]
const picker = () => part('studio-preset-template-add') as HTMLSelectElement | null

async function click(element: HTMLElement | null | undefined): Promise<void> {
    if (!element) {
        throw new Error('missing element')
    }
    element.click()
    await settle()
}

async function pick(type: string): Promise<void> {
    const select = picker()!
    select.value = type
    select.dispatchEvent(new Event('change', { bubbles: true }))
    await settle()
}

beforeEach(() => {
    h.marks = 0
    resetStudioScreenForTests()
    studioScreen.visitId = 'v1'
    studioScreen.open = true
    localStorage.clear()
    resetModelDataForTests()
    resetAddedModelsForTests()
    seed()
    makeService()
    setMacroIndexForTests(createMacroIndex([{ name: 'char', aliases: [], summary: 'char', usage: null, docOnly: false, internalOnly: false, blockSyntax: false, deprecated: null }]))
})

afterEach(async () => {
    setMacroIndexForTests(null)
    await unmountAll()
    resetStudioHistoryAccessorForTests()
    resetStudioScreenForTests()
    resetModelDataForTests()
    resetAddedModelsForTests()
})

type Entry = Record<string, unknown>

const SIZE = 40
const SYNC = 1
const OPEN_WAVE = 16
const WAVES = Math.ceil(SIZE / OPEN_WAVE)
const CLOSED_PX = 56
const OPEN_PX = 200
const LIST_TOP = 100
const at = (local: number): number => LIST_TOP + local

// The items come from the real producer (`templateAdd`); each gets its own text so a move or a reorder changes the list.
function plainList(size: number): PromptTemplateEntry[] {
    let list: PromptTemplateEntry[] = []
    for (let index = 0; index < size; index++) {
        const result = templateAdd(list, 'plain')
        if (!result.ok) {
            throw new Error('templateAdd refused')
        }
        list = result.list
    }
    return list.map((entry, index) => ({ ...(entry as Entry), text: `item ${index}` }))
}

const live = (): Entry[] => dbBag().promptTemplate as Entry[]
const toggles = (): HTMLElement[] => parts('studio-preset-template-item-toggle')
const expanded = (): boolean[] => toggles().map((toggle) => toggle.getAttribute('aria-expanded') === 'true')
const cards = (): HTMLElement[] => parts('studio-preset-template-item')
const bodyOf = (index: number): HTMLElement => cards()[index].querySelector<HTMLElement>('[data-part="studio-preset-template-item-body"]')!
const typeSelect = (index: number): HTMLElement | null => bodyOf(index).querySelector<HTMLElement>('[data-part="studio-preset-template-type"]')
const mountedSet = (): number[] => cards().map((_, index) => index).filter((index) => typeSelect(index) !== null)
const range = (from: number, to: number): number[] => Array.from({ length: to - from }, (_, step) => from + step)
const expandButton = (): HTMLElement => part('studio-preset-template-expand-all')!
const label = (): string => expandButton().textContent?.trim() ?? ''
const handle = (index: number): HTMLElement => parts('studio-preset-template-drag-handle')[index]
const active = (): string => {
    const element = document.activeElement
    const card = element?.closest('[data-part="studio-preset-template-item"]')
    return `${element?.getAttribute('data-part') ?? element?.tagName ?? 'none'}@${card?.getAttribute('data-index') ?? '-'}`
}

async function fire(element: HTMLElement, event: Event): Promise<void> {
    element.dispatchEvent(event)
    await settle()
}
const altKey = (element: HTMLElement, key: string) => fire(element, new KeyboardEvent('keydown', { key, altKey: true, bubbles: true, cancelable: true }))
const ctrlAltO = () => fire(document.body, new KeyboardEvent('keydown', { key: 'o', ctrlKey: true, altKey: true, bubbles: true, cancelable: true }))

async function frame(): Promise<void> {
    runFrame()
    await settle()
}

// Frames needed to open every header after the click: the click opens the first wave.
const WAVE_FRAMES = WAVES - 1

// Runs frames until `done` or the bound; the bound is the number of frames the phases need at most (each frame does at
// least one step).
async function drain(bound: number, done: () => boolean): Promise<void> {
    for (let count = 0; count < bound && !done(); count++) {
        await frame()
    }
}

const openedSet = (): number[] => expanded().map((value, index) => (value ? index : -1)).filter((index) => index >= 0)

// The click, then one frame per remaining wave: every header is open and no body has mounted.
async function openHeaders(): Promise<void> {
    await click(expandButton())
    for (let count = 0; count < WAVE_FRAMES; count++) {
        await frame()
    }
}

// A wave frame mounts no body and no coloured field: the mounted and coloured sets are exactly the baseline, and every
// other open card has a hidden empty body.
function expectNoMount(baseline: number[], baselineColoured: number[]): void {
    expect(mountedSet()).toEqual(baseline)
    expect(overlayPositions()).toEqual(baselineColoured)
    for (const index of openedSet()) {
        if (!baseline.includes(index)) {
            expect(bodyOf(index).hidden).toBe(true)
            expect(bodyOf(index).childElementCount).toBe(0)
        }
    }
}

// Runs frames until every header is open, checking each wave frame mounts nothing; then returns.
async function runWavesChecked(baseline: number[], baselineColoured: number[]): Promise<void> {
    for (let count = 0; count < WAVES + 1 && openedSet().length < cards().length; count++) {
        await frame()
        expectNoMount(baseline, baselineColoured)
    }
    expect(openedSet()).toEqual(range(0, cards().length))
}

async function mountList(size: number): Promise<void> {
    dbBag().promptTemplate = plainList(size)
    await mountPreset(0)
}

function ptr(type: string, clientY: number): PointerEvent {
    return new PointerEvent(type, { pointerId: 1, isPrimary: true, button: 0, pointerType: 'mouse', clientY, bubbles: true, cancelable: true })
}

beforeEach(() => {
    installFrameQueue()
    document.body.style.overflowY = 'auto'
    const rectOf = (element: Element): { top: number; height: number } => {
        if (element === document.body) {
            return { top: 0, height: 2000 }
        }
        if (element.getAttribute('data-part') === 'studio-preset-template-list') {
            return { top: LIST_TOP, height: 0 }
        }
        if (element.getAttribute('data-part') === 'studio-preset-template-item') {
            return { top: 0, height: element.querySelector('[aria-expanded="true"]') !== null ? OPEN_PX : CLOSED_PX }
        }
        return { top: 0, height: 0 }
    }
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
        const { top, height } = rectOf(this)
        return { top, bottom: top + height, left: 0, right: 280, width: 280, height, x: 0, y: top, toJSON: () => ({}) }
    })
})

afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
    setLowPower(false)
    document.body.style.overflowY = ''
    uninstallFrameQueue()
    setLiveKeysBlockedReader(() => false)
})

describe('Expand all stages the card bodies over frames', () => {
    test('C1 [reproducer]: the header button opens the first wave of headers and mounts no body in its own task', async () => {
        await mountList(SIZE)
        expect(mountedSet()).toEqual([])
        await click(expandButton())
        expect(openedSet()).toEqual(range(0, OPEN_WAVE))
        expect(label()).toBe('Collapse all')
        expect(mountedSet()).toEqual([])
    })

    test('C2 [reproducer]: Ctrl+Alt+O opens the first wave of headers and mounts no body in its own task', async () => {
        await mountList(SIZE)
        await ctrlAltO()
        expect(openedSet()).toEqual(range(0, OPEN_WAVE))
        expect(label()).toBe('Collapse all')
        expect(mountedSet()).toEqual([])
    })

    test('C3 [reproducer]: waves open the headers first, the open cards stay hidden and empty, then bodies mount from index 0 in list order', async () => {
        await mountList(SIZE)
        await click(expandButton())
        for (const index of range(0, OPEN_WAVE)) {
            expect(bodyOf(index).hidden).toBe(true)
            expect(bodyOf(index).childElementCount).toBe(0)
            expect(cards()[index].querySelector('[aria-busy]')).toBeNull()
        }
        for (let wave = 1; wave < WAVES; wave++) {
            await frame()
            expect(openedSet()).toEqual(range(0, Math.min(SIZE, (wave + 1) * OPEN_WAVE)))
            expect(mountedSet()).toEqual([])
        }
        let previous = 0
        for (let count = 0; count < SIZE && previous < SIZE; count++) {
            await frame()
            const now = mountedSet()
            expect(now.length).toBeGreaterThan(previous)
            expect(now).toEqual(range(0, now.length))
            previous = now.length
        }
        expect(mountedSet()).toEqual(range(0, SIZE))
        // The colour phase still runs after the last body.
        await drain(SIZE, () => queuedFrameCount() === 0)
        expect(queuedFrameCount()).toBe(0)
    }, 60_000)

    test('C4: a second Ctrl+Alt+O during staging collapses every card and stops staging', async () => {
        await mountList(SIZE)
        await ctrlAltO()
        await frame()
        await ctrlAltO()
        expect(expanded().some(Boolean)).toBe(false)
        expect(label()).toBe('Expand all')
        expect(mountedSet()).toEqual([])
        expect(queuedFrameCount()).toBe(0)
    })

    test('C5 [guard]: closing a deferred card and opening it again mounts its body at once', async () => {
        await mountList(SIZE)
        await openHeaders()
        await click(toggles()[30])
        expect(typeSelect(30)).toBeNull()
        await click(toggles()[30])
        expect(expanded()[30]).toBe(true)
        expect(typeSelect(30)).not.toBeNull()
    })

    test('C6 [guard]: a move keeps every mounted body and mounts its destination at once', async () => {
        stubClock()
        await mountList(SIZE)
        await openHeaders()
        await frame()
        expect(mountedSet()).toEqual(range(0, SYNC))
        const nodes = range(0, SYNC).map(typeSelect)
        const last = SYNC - 1
        toggles()[last].focus()
        await altKey(toggles()[last], 'ArrowDown')
        expect(live()[SYNC].text).toBe(`item ${last}`)
        expect(range(0, SYNC).map(typeSelect)).toEqual(nodes)
        expect(mountedSet()).toEqual(range(0, SYNC + 1))
        expect(active()).toBe(`studio-preset-template-item-toggle@${SYNC}`)
        const moved = typeSelect(SYNC)
        await click(parts('studio-preset-template-down')[SYNC])
        expect(live()[SYNC + 1].text).toBe(`item ${last}`)
        expect(typeSelect(SYNC)).toBe(moved)
        expect(mountedSet()).toEqual(range(0, SYNC + 2))
        expect(active()).toBe(`studio-preset-template-down@${SYNC + 1}`)
    })

    test('C7 [guard]: a removal keeps every mounted body and staging finishes on the shorter list', async () => {
        stubClock()
        await mountList(SIZE)
        await openHeaders()
        await frame()
        expect(mountedSet()).toEqual(range(0, SYNC))
        const nodes = range(0, SYNC).map(typeSelect)
        await click(parts('studio-preset-template-remove')[0])
        expect(live()).toHaveLength(SIZE - 1)
        expect(range(0, SYNC).map(typeSelect)).toEqual(nodes)
        expect(mountedSet()).toEqual(range(0, SYNC))
        expect(active()).toBe('studio-preset-template-item-toggle@0')
        await drain(SIZE - SYNC, () => mountedSet().length === SIZE - 1)
        expect(mountedSet()).toEqual(range(0, SIZE - 1))
        await drain(SIZE, () => queuedFrameCount() === 0)
        expect(queuedFrameCount()).toBe(0)
    }, 60_000)

    test('C8 [guard]: an item added during staging opens and mounts at once', async () => {
        await mountList(SIZE)
        await click(expandButton())
        await pick('plain')
        expect(cards()).toHaveLength(SIZE + 1)
        expect(expanded()[SIZE]).toBe(true)
        expect(typeSelect(SIZE)).not.toBeNull()
    })

    test('C9 [guard]: no body mounts while a drag is active, and staging resumes after Escape', async () => {
        stubClock()
        await mountList(SIZE)
        await openHeaders()
        await frame()
        handle(1).dispatchEvent(ptr('pointerdown', at(20)))
        flushSync()
        expect(cards()[1].getAttribute('data-dragging')).toBe('true')
        const before = mountedSet()
        for (let count = 0; count < 3; count++) {
            await frame()
        }
        expect(mountedSet()).toEqual(before)
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
        flushSync()
        expect(cards()[1].getAttribute('data-dragging')).not.toBe('true')
        await frame()
        expect(mountedSet().length).toBeGreaterThan(before.length)
    })

    test('W11 [guard]: no wave opens while a drag is active, and the waves resume after Escape', async () => {
        await mountList(SIZE)
        await click(expandButton())
        handle(1).dispatchEvent(ptr('pointerdown', at(20)))
        flushSync()
        expect(cards()[1].getAttribute('data-dragging')).toBe('true')
        const before = openedSet()
        for (let count = 0; count < 3; count++) {
            await frame()
        }
        expect(openedSet()).toEqual(before)
        expect(mountedSet()).toEqual([])
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
        flushSync()
        await frame()
        expect(openedSet().length).toBeGreaterThan(before.length)
    })

    test('C10 [guard]: an outside shrink during staging ends staging with the shorter list mounted', async () => {
        await mountList(SIZE)
        await click(expandButton())
        dbBag().promptTemplate = live().slice(0, 10)
        await settle()
        await drain(SIZE, () => queuedFrameCount() === 0)
        expect(mountedSet()).toEqual(range(0, 10))
        expect(queuedFrameCount()).toBe(0)
    })

    test('C11 [guard]: unmounting during staging leaves no frame queued', async () => {
        // The first bodies' own fields may leave frames behind; the stager adds none beyond that baseline.
        await mountList(SYNC)
        await click(expandButton())
        await unmountAll()
        const baseline = queuedFrameCount()
        installFrameQueue()
        await mountList(SIZE)
        await click(expandButton())
        await unmountAll()
        expect(queuedFrameCount()).toBe(baseline)
    })

    test('C12 [guard]: Expand all keeps the body of a card that was already open', async () => {
        await mountList(SIZE)
        await click(toggles()[20])
        const node = typeSelect(20)
        expect(node).not.toBeNull()
        await click(expandButton())
        expect(typeSelect(20)).toBe(node)
    })

    test('C13 [guard]: a second Expand all after the headers are open mounts the reopened card first, not the rest', async () => {
        await mountList(SIZE)
        await openHeaders()
        await click(toggles()[20])
        expect(label()).toBe('Expand all')
        await click(expandButton())
        expect(label()).toBe('Collapse all')
        expect(openedSet()).toEqual(range(0, SIZE))
        expect(mountedSet()).toEqual([20])
    })

    test('C14 [guard]: an add after an outside shrink mounts the new item before any frame', async () => {
        await mountList(SIZE)
        await click(expandButton())
        dbBag().promptTemplate = live().slice(0, 10)
        await settle()
        await pick('plain')
        expect(cards()).toHaveLength(11)
        expect(expanded()[10]).toBe(true)
        expect(mountedSet()).toEqual([10])
        await drain(SIZE, () => queuedFrameCount() === 0)
        expect(mountedSet()).toEqual(range(0, 11))
        expect(queuedFrameCount()).toBe(0)
    })
})

const textareaOf = (index: number): HTMLTextAreaElement | null => bodyOf(index).querySelector<HTMLTextAreaElement>('[data-part="studio-preset-template-text"]')
const overlaysIn = (index: number): number => bodyOf(index).querySelectorAll('[data-part="studio-lt-overlay"]').length
const overlayPositions = (): number[] => cards().map((_, index) => index).filter((index) => overlaysIn(index) > 0)
const spansIn = (index: number): number => bodyOf(index).querySelectorAll('[data-part="studio-lt-overlay"] [data-kind]').length
const focusables = (index: number): Element[] => [...cards()[index].querySelectorAll('textarea, select, input, button')]
const checkedItems = (): Set<string> => new Set(vi.mocked(checkCbs).mock.calls.map((call) => call[0]).filter((text) => text.startsWith('item ')))

// One step per frame: every clock read advances past the stager's budget, so a frame never batches steps.
function stubClock(): void {
    let now = 0
    vi.spyOn(performance, 'now').mockImplementation(() => { now += 100; return now })
}

// Expand all, the waves, then one frame per body: every body is mounted and the colour phase has not run a step yet.
async function reachColourPhase(): Promise<void> {
    stubClock()
    await mountList(SIZE)
    await openHeaders()
    for (let count = 0; count < SIZE; count++) {
        await frame()
    }
}

describe('Expand all colours the bodies in a later pass', () => {
    test('C15: no mounted body holds an overlay until the last body is mounted', async () => {
        stubClock()
        await mountList(SIZE)
        await click(expandButton())
        expect(mountedSet().length).toBeLessThan(SIZE)
        expect(overlayPositions()).toEqual([])
        while (mountedSet().length < SIZE) {
            await frame()
            expect(overlayPositions()).toEqual([])
        }
    }, 60_000)

    test('C16: after the last body, one position per frame is coloured in list order and the queue ends empty', async () => {
        await reachColourPhase()
        expect(mountedSet()).toEqual(range(0, SIZE))
        expect(overlayPositions()).toEqual([])
        for (let count = 1; count <= SIZE; count++) {
            await frame()
            expect(overlayPositions()).toEqual(range(0, count))
        }
        expect(queuedFrameCount()).toBe(0)
    }, 120_000)

    test('C17: a body waiting for colour shows plain readable text, not a transparent textarea', async () => {
        stubClock()
        await mountList(SIZE)
        await openHeaders()
        await frame()
        await frame()
        for (const index of [0, 1]) {
            const area = textareaOf(index)!
            expect(area.value).toBe(`item ${index}`)
            expect(area.style.color).not.toBe('transparent')
            expect(area.classList.contains('caret-textcolor')).toBe(false)
        }
    })

    test('C18: focus colours exactly the focused pending field at once', async () => {
        stubClock()
        await mountList(SIZE)
        await click(expandButton())
        for (let count = 0; count < 8; count++) {
            await frame()
        }
        expect(overlayPositions()).toEqual([])
        textareaOf(5)!.dispatchEvent(new FocusEvent('focus'))
        flushSync()
        expect(overlayPositions()).toEqual([5])
        expect(textareaOf(5)!.style.color).toBe('transparent')
        expect(textareaOf(4)!.style.color).not.toBe('transparent')
    })

    test('C19: a toggle, an added item and a move destination during staging have body and overlay together and are never re-flagged', async () => {
        stubClock()
        await mountList(SIZE)
        await openHeaders()
        await frame()
        await frame()
        // Toggle-close then toggle-open of a mounted pending position and of a deferred one.
        for (const index of [1, 20]) {
            await click(toggles()[index])
            expect(typeSelect(index)).toBeNull()
            await click(toggles()[index])
            expect(typeSelect(index)).not.toBeNull()
            expect(overlaysIn(index)).toBe(1)
            expect(textareaOf(index)!.style.color).toBe('transparent')
        }
        await pick('plain')
        expect(typeSelect(SIZE)).not.toBeNull()
        expect(overlaysIn(SIZE)).toBe(1)
        // A move whose destination is a deferred pending position.
        await altKey(toggles()[4], 'ArrowDown')
        const destination = typeSelect(5)
        expect(destination).not.toBeNull()
        expect(overlaysIn(5)).toBe(1)
        await frame()
        expect(typeSelect(5)).toBe(destination)
        expect(overlaysIn(5)).toBe(1)
        expect(textareaOf(5)!.style.color).toBe('transparent')
    })

    test('C20: Collapse all in the body phase and in the colour phase stops both phases', async () => {
        stubClock()
        await mountList(SIZE)
        await ctrlAltO()
        await frame()
        await ctrlAltO()
        expect(mountedSet()).toEqual([])
        expect(queuedFrameCount()).toBe(0)
        await click(expandButton())
        for (let count = 0; count < WAVE_FRAMES + SIZE + 3; count++) {
            await frame()
        }
        expect(overlayPositions().length).toBeGreaterThan(0)
        await click(expandButton())
        expect(expanded().some(Boolean)).toBe(false)
        expect(mountedSet()).toEqual([])
        expect(queuedFrameCount()).toBe(0)
        runFrame()
        await settle()
        expect(mountedSet()).toEqual([])
        expect(overlayPositions()).toEqual([])
    }, 120_000)

    test('C20c: Collapse all empties the colour set, so a low-power Expand all afterwards leaves no field pending', async () => {
        await reachColourPhase()
        for (let count = 0; count < 3; count++) {
            await frame()
        }
        await click(expandButton())
        expect(mountedSet()).toEqual([])
        setLowPower(true)
        await click(expandButton())
        for (let count = 0; count < WAVE_FRAMES + SIZE; count++) {
            await frame()
        }
        expect(mountedSet()).toEqual(range(0, SIZE))
        expect(overlayPositions()).toEqual(range(0, SIZE))
        await drain(SIZE, () => queuedFrameCount() === 0)
        expect(queuedFrameCount()).toBe(0)
    }, 120_000)

    test('C20b: positions that can no longer be coloured are dropped, so the stager ends', async () => {
        await reachColourPhase()
        await frame()
        await click(parts('studio-preset-template-remove')[SIZE - 1])
        expect(live()).toHaveLength(SIZE - 1)
        dbBag().promptTemplate = live().slice(0, SIZE - 6)
        await settle()
        await drain(SIZE + 5, () => queuedFrameCount() === 0)
        expect(queuedFrameCount()).toBe(0)
        expect(overlayPositions()).toEqual(range(0, SIZE - 6))
    }, 120_000)

    test('C21: no colour mounts while a drag is active, and it resumes after Escape', async () => {
        await reachColourPhase()
        await frame()
        handle(1).dispatchEvent(ptr('pointerdown', at(20)))
        flushSync()
        expect(cards()[1].getAttribute('data-dragging')).toBe('true')
        const before = overlayPositions()
        for (let count = 0; count < 3; count++) {
            await frame()
        }
        expect(overlayPositions()).toEqual(before)
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
        flushSync()
        await frame()
        expect(overlayPositions().length).toBeGreaterThan(before.length)
    }, 120_000)

    test('C22: the colour tick keeps the textarea node, text, selection, scroll and focus order (compatibility guard)', async () => {
        await reachColourPhase()
        const area = textareaOf(3)!
        area.setSelectionRange(2, 4)
        area.scrollTop = 7
        const order = focusables(3)
        expect(overlaysIn(3)).toBe(0)
        for (let count = 0; count < 4; count++) {
            await frame()
        }
        expect(overlaysIn(3)).toBe(1)
        expect(textareaOf(3)).toBe(area)
        expect(area.value).toBe('item 3')
        expect([area.selectionStart, area.selectionEnd]).toEqual([2, 4])
        expect(area.scrollTop).toBe(7)
        const after = focusables(3)
        expect(after).toHaveLength(order.length)
        after.forEach((element, position) => expect(element).toBe(order[position]))
    }, 120_000)

    test('C23: with no frames nothing is coloured or checked however long the timers run; the first frames resume colour', async () => {
        await mountList(SIZE)
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
        await click(expandButton())
        vi.advanceTimersByTime(10_000)
        await settle()
        // No timer fallback: without frames the first wave is all that opens and nothing is mounted or checked.
        expect(openedSet()).toEqual(range(0, OPEN_WAVE))
        expect(mountedSet()).toEqual([])
        expect(overlaysIn(0)).toBe(0)
        expect(checkedItems().size).toBe(0)
        await drain(4 * SIZE, () => queuedFrameCount() === 0)
        expect(overlayPositions()).toEqual(range(0, SIZE))
        vi.advanceTimersByTime(300)
        await settle()
        expect(checkedItems().size).toBe(SIZE)
    }, 120_000)

    test('C24: low power at Expand all adds no colour phase; low power mid-staging clears the set in one step', async () => {
        stubClock()
        await mountList(SIZE)
        setLowPower(true)
        await click(expandButton())
        let frames = 0
        while (queuedFrameCount() > 0 && frames < 4 * SIZE) {
            await frame()
            frames++
        }
        expect(overlaysIn(0)).toBe(1)
        expect(bodyOf(0).querySelector('[data-part="studio-lt-overlay"]')!.getAttribute('data-overlay')).toBe('off')
        // The waves and one body per frame; no colour frames.
        expect(frames).toBe(WAVE_FRAMES + SIZE)
    }, 180_000)

    test('C24b: low power switched on mid-staging clears the colour set in one step; no spans are drawn and the rows still arrive', async () => {
        stubClock()
        await mountList(SIZE)
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
        vi.mocked(checkCbs).mockClear()
        await click(expandButton())
        for (let count = 0; count < 6; count++) {
            await frame()
        }
        // The mid-stage assertion: before the switch the pending bodies draw no overlay.
        expect(overlaysIn(0)).toBe(0)
        setLowPower(true)
        await settle()
        await drain(SIZE, () => mountedSet().length === SIZE)
        await frame()
        expect(queuedFrameCount()).toBe(0)
        expect(overlayPositions()).toEqual(range(0, SIZE))
        for (const index of range(0, SIZE)) {
            expect(spansIn(index)).toBe(0)
        }
        vi.advanceTimersByTime(300)
        await settle()
        expect(checkedItems().size).toBe(SIZE)
    }, 180_000)
})

// Collapse all leaves nothing open, mounted, coloured or queued, and nothing advances afterwards.
async function expectCollapsed(queued = 0): Promise<void> {
    expect(openedSet()).toEqual([])
    expect(mountedSet()).toEqual([])
    expect(overlayPositions()).toEqual([])
    expect(label()).toBe('Expand all')
    expect(queuedFrameCount()).toBe(queued)
    runFrame()
    await settle()
    expect(openedSet()).toEqual([])
    expect(mountedSet()).toEqual([])
}

const chevronOf = (index: number): SVGElement => cards()[index].querySelector<SVGElement>('[data-part="studio-preset-template-item-toggle"] svg')!
// Right glyph in both states, turned only by the `aria-expanded` token on the button (jsdom proves structure, not emitted CSS).
const chevronFollows = (index: number): boolean => {
    const svg = chevronOf(index)
    return svg.classList.contains('lucide-chevron-right') && svg.classList.contains('group-aria-expanded:rotate-90') && svg.getAttribute('aria-hidden') === 'true'
}

describe('Expand all opens the headers in waves', () => {
    test('W1 [reproducer]: the click opens exactly one wave and mounts no body', async () => {
        await mountList(SIZE)
        await click(expandButton())
        expect(openedSet()).toEqual(range(0, OPEN_WAVE))
        expect(mountedSet()).toEqual([])
    })

    test('W2 [reproducer]: with a clock that never advances every frame still opens exactly one wave', async () => {
        vi.spyOn(performance, 'now').mockImplementation(() => 0)
        await mountList(SIZE)
        await click(expandButton())
        expect(openedSet()).toHaveLength(OPEN_WAVE)
        for (let wave = 2; wave <= WAVES; wave++) {
            await frame()
            expect(openedSet()).toHaveLength(Math.min(SIZE, wave * OPEN_WAVE))
            expect(mountedSet()).toEqual([])
        }
    })

    test('W3 [reproducer]: no body and no coloured field before the last wave; the first body arrives in the frame after it', async () => {
        stubClock()
        await mountList(SIZE)
        await click(expandButton())
        expectNoMount([], [])
        for (let wave = 1; wave < WAVES; wave++) {
            await frame()
            expectNoMount([], [])
        }
        expect(openedSet()).toEqual(range(0, SIZE))
        await frame()
        expect(mountedSet()).toEqual([0])
        expect(overlayPositions()).toEqual([])
    })

    test('W4 [guard]: Expand all announces nothing', async () => {
        await mountList(SIZE)
        await click(expandButton())
        for (let count = 0; count < WAVES + 2; count++) {
            await frame()
        }
        expect(part('studio-preset-template-announce')!.textContent).toBe('')
    })

    test('W5 [guard]: Collapse all by button and by key ends every phase, including a second press while waves run', async () => {
        // Mid-wave: the second Ctrl+Alt+O while allOpen is still false.
        await mountList(SIZE)
        const queuedAtRest = queuedFrameCount()
        await ctrlAltO()
        expect(openedSet()).toHaveLength(OPEN_WAVE)
        await ctrlAltO()
        await expectCollapsed(queuedAtRest)
        // Mid-wave by button.
        await click(expandButton())
        await frame()
        await click(expandButton())
        await expectCollapsed()
        // Mid-body.
        stubClock()
        await openHeaders()
        await frame()
        await frame()
        expect(mountedSet().length).toBeGreaterThan(0)
        await ctrlAltO()
        await expectCollapsed()
    })

    test('W5b [guard]: Collapse all in the colour phase empties everything', async () => {
        await reachColourPhase()
        await frame()
        expect(overlayPositions().length).toBeGreaterThan(0)
        await click(expandButton())
        await expectCollapsed()
    }, 120_000)

    test('W6 [guard]: the label reads Collapse all on every wave frame, though not every header is open', async () => {
        await mountList(SIZE)
        await click(expandButton())
        expect(label()).toBe('Collapse all')
        for (let wave = 1; wave < WAVES; wave++) {
            expect(openedSet().length).toBeLessThan(SIZE)
            await frame()
            expect(label()).toBe('Collapse all')
        }
    })

    test('W7 [guard]: a tap opens a waiting card with its body at once, and a card closed by a tap is never reopened by a wave', async () => {
        await mountList(SIZE)
        await click(expandButton())
        await click(toggles()[30])
        expect(expanded()[30]).toBe(true)
        expect(typeSelect(30)).not.toBeNull()
        // A waiting card opened and closed again before its wave stays closed.
        await click(toggles()[35])
        await click(toggles()[35])
        expect(expanded()[35]).toBe(false)
        await frame()
        expect(expanded()[20]).toBe(true)
        await click(toggles()[20])
        expect(expanded()[20]).toBe(false)
        await drain(WAVES + 3 * SIZE, () => queuedFrameCount() === 0)
        expect(openedSet()).toEqual(range(0, SIZE).filter((index) => index !== 20 && index !== 35))
        expect(queuedFrameCount()).toBe(0)
    }, 60_000)

    test('W8a [reproducer against the mutants]: moving a waiting item up into the open region mounts no body in a wave frame, and every item ends open', async () => {
        stubClock()
        await mountList(SIZE)
        await click(expandButton())
        await altKey(toggles()[OPEN_WAVE], 'ArrowUp')
        const baseline = mountedSet()
        const baselineColoured = overlayPositions()
        await runWavesChecked(baseline, baselineColoured)
        await drain(SIZE * 3, () => queuedFrameCount() === 0)
        expect(mountedSet()).toEqual(range(0, SIZE))
    }, 120_000)

    test('W8b [reproducer against the mutants]: moving a waiting item two places up mounts no body in a wave frame, and every item ends open', async () => {
        stubClock()
        await mountList(SIZE)
        await click(expandButton())
        await altKey(toggles()[OPEN_WAVE + 1], 'ArrowUp')
        await altKey(toggles()[OPEN_WAVE], 'ArrowUp')
        const baseline = mountedSet()
        const baselineColoured = overlayPositions()
        await runWavesChecked(baseline, baselineColoured)
        await drain(SIZE * 3, () => queuedFrameCount() === 0)
        expect(mountedSet()).toEqual(range(0, SIZE))
    }, 120_000)

    test('W8c [reproducer against the mutants]: moving an open deferred item down into the waiting region mounts no body in a wave frame, and every item ends open', async () => {
        stubClock()
        await mountList(SIZE)
        await click(expandButton())
        await altKey(toggles()[OPEN_WAVE - 1], 'ArrowDown')
        const baseline = mountedSet()
        const baselineColoured = overlayPositions()
        await runWavesChecked(baseline, baselineColoured)
        await drain(SIZE * 3, () => queuedFrameCount() === 0)
        expect(mountedSet()).toEqual(range(0, SIZE))
    }, 120_000)

    test('W9a [reproducer against the mutants]: removing a waiting item mounts no body in a wave frame, and the rest end open', async () => {
        stubClock()
        await mountList(SIZE)
        await click(expandButton())
        await click(parts('studio-preset-template-remove')[30])
        expect(live()).toHaveLength(SIZE - 1)
        const baseline = mountedSet()
        const baselineColoured = overlayPositions()
        await runWavesChecked(baseline, baselineColoured)
        await drain(SIZE * 3, () => queuedFrameCount() === 0)
        expect(mountedSet()).toEqual(range(0, SIZE - 1))
    }, 120_000)

    test('W9b [reproducer against the mutants]: removing an open item before the waiting ones mounts no body in a wave frame, and the rest end open', async () => {
        stubClock()
        await mountList(SIZE)
        await click(expandButton())
        await click(parts('studio-preset-template-remove')[5])
        expect(live()).toHaveLength(SIZE - 1)
        const baseline = mountedSet()
        const baselineColoured = overlayPositions()
        await runWavesChecked(baseline, baselineColoured)
        await drain(SIZE * 3, () => queuedFrameCount() === 0)
        expect(mountedSet()).toEqual(range(0, SIZE - 1))
    }, 120_000)

    test('W9c [reproducer against the mutants]: removing a waiting item during the last wave mounts no body in a wave frame', async () => {
        stubClock()
        await mountList(SIZE)
        await click(expandButton())
        await frame()
        await click(parts('studio-preset-template-remove')[35])
        expect(live()).toHaveLength(SIZE - 1)
        const baseline = mountedSet()
        const baselineColoured = overlayPositions()
        await runWavesChecked(baseline, baselineColoured)
        await drain(SIZE * 3, () => queuedFrameCount() === 0)
        expect(mountedSet()).toEqual(range(0, SIZE - 1))
    }, 120_000)

    test('W10 [guard]: an item added mid-wave opens with its body at once and every item ends open', async () => {
        stubClock()
        await mountList(SIZE)
        await click(expandButton())
        await pick('plain')
        expect(typeSelect(SIZE)).not.toBeNull()
        await runWavesChecked([SIZE], [SIZE])
        await drain(SIZE * 3, () => queuedFrameCount() === 0)
        expect(mountedSet()).toEqual(range(0, SIZE + 1))
    }, 120_000)

    test('W12 [guard]: a list of one wave or fewer opens every header and one body in the click, as before waves', async () => {
        await mountList(OPEN_WAVE - 4)
        await click(expandButton())
        expect(openedSet()).toEqual(range(0, OPEN_WAVE - 4))
        expect(mountedSet()).toEqual(range(0, SYNC))
    })

    test('W13 [guard]: with no frames and ten seconds of timers only the first wave is open and nothing mounts', async () => {
        await mountList(SIZE)
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
        await click(expandButton())
        vi.advanceTimersByTime(10_000)
        await settle()
        expect(openedSet()).toEqual(range(0, OPEN_WAVE))
        expect(mountedSet()).toEqual([])
    })

    test('W14 [guard]: an outside shrink during the waves drops the stale waiting entries and ends staging with the shorter list open', async () => {
        await mountList(SIZE)
        await click(expandButton())
        dbBag().promptTemplate = live().slice(0, 10)
        await settle()
        await drain(SIZE, () => queuedFrameCount() === 0)
        expect(openedSet()).toEqual(range(0, 10))
        expect(label()).toBe('Collapse all')
        expect(queuedFrameCount()).toBe(0)
        // No stale waiting entry survives: closing one card reads Expand all.
        await click(toggles()[3])
        expect(label()).toBe('Expand all')
    })

    test('W16 [guard]: the final list equals the one of an Expand all that took the single-step path', async () => {
        const signature = (): string[] => range(0, SIZE).map((index) => [expanded()[index], bodyOf(index).hidden, typeSelect(index) !== null, overlaysIn(index), textareaOf(index)?.style.color ?? '', textareaOf(index)?.value ?? ''].join('|'))
        await mountList(SIZE)
        await click(expandButton())
        await drain(WAVES + 3 * SIZE, () => queuedFrameCount() === 0)
        const waves = signature()
        expect(openedSet()).toEqual(range(0, SIZE))
        await unmountAll()
        installFrameQueue()
        await mountList(SIZE)
        // Opening all but one card by hand leaves one position to open, so Expand all takes the single-step path.
        for (const index of range(1, SIZE)) {
            toggles()[index].click()
            flushSync()
        }
        await settle()
        await click(expandButton())
        await drain(WAVES + 3 * SIZE, () => queuedFrameCount() === 0)
        expect(openedSet()).toEqual(range(0, SIZE))
        expect(signature()).toEqual(waves)
    }, 180_000)

    test('W17 [guard]: on every frame an open card has a hidden empty body or a mounted one, no aria-busy, and the one chevron follows aria-expanded', async () => {
        stubClock()
        await mountList(SIZE)
        await click(expandButton())
        for (let count = 0; count < WAVE_FRAMES + 8; count++) {
            for (const index of range(0, SIZE)) {
                const body = bodyOf(index)
                if (expanded()[index]) {
                    expect(body.hidden === (typeSelect(index) === null)).toBe(true)
                    if (body.hidden) {
                        expect(body.childElementCount).toBe(0)
                    }
                } else {
                    expect(body.hidden).toBe(true)
                }
                expect(chevronFollows(index)).toBe(true)
                expect(toggles()[index].getAttribute('aria-expanded')).toBe(String(expanded()[index]))
            }
            expect(part('studio-preset-template')!.querySelector('[aria-busy]')).toBeNull()
            await frame()
        }
    }, 120_000)

    test('CH1 [guard of the new rule]: the toggle keeps the same svg node across open, the wave and close', async () => {
        stubClock()
        await mountList(SIZE)
        const before = cards().map((_, index) => chevronOf(index))
        await click(expandButton())
        for (let count = 0; count < WAVE_FRAMES + 8; count++) {
            for (const index of range(0, SIZE)) {
                expect(chevronOf(index)).toBe(before[index])
            }
            await frame()
        }
        await click(toggles()[0])
        expect(chevronOf(0)).toBe(before[0])
    }, 120_000)

    test('CH2 [guard, passes before and after]: one aria-hidden svg, aria-expanded equals open, aria-controls names the body', async () => {
        await mountList(SIZE)
        await click(toggles()[3])
        for (const index of [2, 3]) {
            const toggle = toggles()[index]
            expect(toggle.querySelectorAll('svg')).toHaveLength(1)
            expect(chevronOf(index).getAttribute('aria-hidden')).toBe('true')
            expect(toggle.getAttribute('aria-expanded')).toBe(String(index === 3))
            expect(toggle.getAttribute('aria-controls')).toBe(bodyOf(index).id)
        }
    })

    test('CH3 [guard of the new rule]: chevron-right in both states, the turn token, the group class, no transition without motion-reduce', async () => {
        await mountList(SIZE)
        await click(toggles()[3])
        for (const index of [2, 3]) {
            expect(chevronOf(index).classList.contains('lucide-chevron-right')).toBe(true)
            expect(chevronOf(index).classList.contains('lucide-chevron-down')).toBe(false)
            expect(chevronOf(index).classList.contains('group-aria-expanded:rotate-90')).toBe(true)
            expect(toggles()[index].classList.contains('group')).toBe(true)
            const classes = [...chevronOf(index).classList, ...toggles()[index].classList]
            if (classes.some((name) => name.startsWith('transition'))) {
                expect(classes).toContain('motion-reduce:transition-none')
            }
        }
    })

    test('W18 [guard]: with 26 cards already open Expand all opens the rest in the click with one body and no wave', async () => {
        await mountList(SIZE)
        for (const index of range(0, 26)) {
            toggles()[index].click()
            flushSync()
        }
        await settle()
        expect(openedSet()).toEqual(range(0, 26))
        await click(expandButton())
        expect(openedSet()).toEqual(range(0, SIZE))
        expect(mountedSet()).toEqual(range(0, 27))
    }, 120_000)

    test('W20a [guard]: a stale-only waiting set is dropped by a step that goes on to mount a body in the same frame', async () => {
        stubClock()
        await mountList(SIZE)
        await click(expandButton())
        dbBag().promptTemplate = live().slice(0, 10)
        await settle()
        await frame()
        expect(mountedSet()).toEqual([0])
    })

    test('W20b [guard]: with a clock that never advances the stale-only frame goes on to finish every phase and queues no frame', async () => {
        await mountList(SIZE)
        await click(expandButton())
        vi.spyOn(performance, 'now').mockImplementation(() => 0)
        dbBag().promptTemplate = live().slice(0, 10)
        await settle()
        await frame()
        expect(mountedSet()).toEqual(range(0, 10))
        expect(queuedFrameCount()).toBe(0)
    })
})
