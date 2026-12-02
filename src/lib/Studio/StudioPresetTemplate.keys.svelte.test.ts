// @vitest-environment jsdom
/**
 * The prompt template list's open state, keys, focus and announcements through the real form and history service: all cards
 * start collapsed, the open set follows moves and removals, Expand all and Ctrl+Alt+O toggle every card, Alt+Arrow moves a
 * card, focus lands as the accessibility rules say and moves and counts are announced (T-c2, T-c7).
 * MOCKED: the page store, the platform and plugin modules, the model data store and the two OpenRouter fetches.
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
import { flushStudioFields } from 'src/ts/studio/fieldFlush'
import { presetNamed, seedPresetDb } from 'src/ts/studio/edit/tests/presetFixture.test-helpers'
import { setMacroIndexForTests } from 'src/ts/studio/longText/macroIndexService'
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
const switchInput = () => document.querySelector<HTMLInputElement>('[data-part="studio-preset-template-switch"]')
const items = (): HTMLElement[] => parts('studio-preset-template-item')
const itemTypes = (): string[] => items().map((item) => item.dataset.type ?? '')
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

const plain = (text: string, role = 'system') => ({ type: 'plain', type2: 'normal', text, role })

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

const live = (): Entry[] => dbBag().promptTemplate as Entry[]
const texts = (): unknown[] => live().map((entry) => entry.text)
const done = (): number => service.view(owner(0)).done.length
const toggles = (): HTMLElement[] => parts('studio-preset-template-item-toggle')
const expanded = (): boolean[] => toggles().map((toggle) => toggle.getAttribute('aria-expanded') === 'true')
const announce = (): string => part('studio-preset-template-announce')?.textContent ?? ''
const active = (): string => {
    const element = document.activeElement
    const card = element?.closest('[data-part="studio-preset-template-item"]')
    return `${element?.getAttribute('data-part') ?? element?.tagName ?? 'none'}@${card?.getAttribute('data-index') ?? '-'}`
}
const abc = (): Entry[] => [plain('a'), plain('b', 'user'), plain('c', 'assistant')]

async function fire(element: HTMLElement, event: Event): Promise<void> {
    element.dispatchEvent(event)
    await settle()
}
const altKey = (element: HTMLElement, key: string) => fire(element, new KeyboardEvent('keydown', { key, altKey: true, bubbles: true, cancelable: true }))
const ctrlAltO = (target: EventTarget = document.body) => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key: 'o', ctrlKey: true, altKey: true, bubbles: true, cancelable: true }))
    return settle()
}

afterEach(() => {
    setLiveKeysBlockedReader(() => false)
})

describe('T-c2: the open state follows the cards', () => {
    test('cards start collapsed; the header button opens one card and names the body it controls', async () => {
        dbBag().promptTemplate = abc()
        await mountPreset(0)
        expect(expanded()).toEqual([false, false, false])
        expect(parts('studio-preset-template-text')).toHaveLength(0)
        expect(part('studio-preset-template-list')?.querySelectorAll(':scope > li')).toHaveLength(3)
        await click(toggles()[1])
        expect(expanded()).toEqual([false, true, false])
        expect(parts('studio-preset-template-text')).toHaveLength(1)
        const body = document.getElementById(toggles()[1].getAttribute('aria-controls') ?? '')
        expect(body?.contains(parts('studio-preset-template-text')[0])).toBe(true)
        // The handle and the move and remove buttons never toggle.
        await click(parts('studio-preset-template-up')[1])
        expect(expanded()).toEqual([true, false, false])
    })

    test('a new item opens and the others keep their state', async () => {
        dbBag().promptTemplate = abc()
        await mountPreset(0)
        await click(toggles()[0])
        await pick('chatML')
        expect(expanded()).toEqual([true, false, false, true])
    })

    test('a move by button and by key re-maps the open set, and the displaced card follows its item', async () => {
        dbBag().promptTemplate = [...abc(), plain('d')]
        await mountPreset(0)
        await click(toggles()[0])
        expect(expanded()).toEqual([true, false, false, false])
        await click(parts('studio-preset-template-down')[0])
        expect(texts()).toEqual(['b', 'a', 'c', 'd'])
        expect(expanded()).toEqual([false, true, false, false])
        await altKey(toggles()[1], 'ArrowDown')
        expect(texts()).toEqual(['b', 'c', 'a', 'd'])
        expect(expanded()).toEqual([false, false, true, false])
        await altKey(toggles()[2], 'ArrowUp')
        expect(texts()).toEqual(['b', 'a', 'c', 'd'])
        expect(expanded()).toEqual([false, true, false, false])
        await click(parts('studio-preset-template-up')[1])
        expect(texts()).toEqual(['a', 'b', 'c', 'd'])
        expect(expanded()).toEqual([true, false, false, false])
        // An open card is displaced by a closed card that moves across it, and stays open.
        await click(toggles()[0])
        await click(toggles()[1])
        await click(parts('studio-preset-template-up')[2])
        expect(texts()).toEqual(['a', 'c', 'b', 'd'])
        expect(expanded()).toEqual([false, false, true, false])
        await click(parts('studio-preset-template-down')[1])
        expect(texts()).toEqual(['a', 'b', 'c', 'd'])
        expect(expanded()).toEqual([false, true, false, false])
    })

    test('a removal re-maps the open set', async () => {
        dbBag().promptTemplate = [...abc(), plain('d')]
        await mountPreset(0)
        await click(toggles()[0])
        await click(toggles()[3])
        expect(expanded()).toEqual([true, false, false, true])
        await click(parts('studio-preset-template-remove')[1])
        expect(texts()).toEqual(['a', 'c', 'd'])
        expect(expanded()).toEqual([true, false, true])
        await click(parts('studio-preset-template-remove')[0])
        expect(texts()).toEqual(['c', 'd'])
        expect(expanded()).toEqual([false, true])
    })

    test('removing an open card whose predecessor is closed leaves no card open', async () => {
        dbBag().promptTemplate = [...abc(), plain('d')]
        await mountPreset(0)
        await click(toggles()[2])
        expect(expanded()).toEqual([false, false, true, false])
        await click(parts('studio-preset-template-remove')[2])
        expect(texts()).toEqual(['a', 'b', 'd'])
        expect(expanded()).toEqual([false, false, false])
    })

    test('the header button and Ctrl+Alt+O expand and collapse every card; the label names the next action', async () => {
        dbBag().promptTemplate = abc()
        await mountPreset(0)
        const button = () => part('studio-preset-template-expand-all')!
        expect(button().textContent?.trim()).toBe('Expand all')
        await click(button())
        expect(expanded()).toEqual([true, true, true])
        expect(button().textContent?.trim()).toBe('Collapse all')
        await ctrlAltO()
        expect(expanded()).toEqual([false, false, false])
        expect(button().textContent?.trim()).toBe('Expand all')
        await click(toggles()[0])
        await ctrlAltO()
        expect(expanded()).toEqual([true, true, true])
        // It fires with focus in a text field, as classic's does.
        parts('studio-preset-template-name')[0].focus()
        await ctrlAltO(document.activeElement ?? document.body)
        expect(expanded()).toEqual([false, false, false])
    })

    test('Ctrl+Alt+O is ignored while key events are blocked', async () => {
        dbBag().promptTemplate = abc()
        await mountPreset(0)
        setLiveKeysBlockedReader(() => true)
        await ctrlAltO()
        expect(expanded()).toEqual([false, false, false])
    })
})

describe('T-c7: accessibility', () => {
    test('the handle is pointer-only, the icon buttons carry per-item names and the list is a ul of li', async () => {
        dbBag().promptTemplate = [{ ...plain('a'), name: 'Alpha' }, plain('b', 'user')]
        await mountPreset(0)
        const handle = parts('studio-preset-template-drag-handle')[0]
        expect(handle.getAttribute('aria-hidden')).toBe('true')
        expect(handle.getAttribute('tabindex')).toBe('-1')
        expect(handle.getAttribute('data-panel-gesture')).toBe('off')
        expect(parts('studio-preset-template-up')[0].getAttribute('aria-label')).toBe('Move up Alpha')
        expect(parts('studio-preset-template-down')[0].getAttribute('aria-label')).toBe('Move down Alpha')
        expect(parts('studio-preset-template-remove')[0].getAttribute('aria-label')).toBe('Remove Alpha')
        expect(parts('studio-preset-template-up')[1].getAttribute('aria-label')).toBe('Move up Plain prompt')
        expect(parts('studio-preset-template-item')[0].tagName).toBe('LI')
        expect(parts('studio-preset-template-item')[0].parentElement?.tagName).toBe('UL')
        expect(parts('studio-preset-template-announce')[0].getAttribute('role')).toBe('status')
    })

    test('Alt+Arrow on a header moves the card and keeps focus on its header; Delete removes nothing; the ends do nothing', async () => {
        dbBag().promptTemplate = abc()
        await mountPreset(0)
        toggles()[1].focus()
        await altKey(toggles()[1], 'ArrowDown')
        expect(texts()).toEqual(['a', 'c', 'b'])
        expect(active()).toBe('studio-preset-template-item-toggle@2')
        expect(announce()).toBe('Moved to position 3 of 3')
        await altKey(toggles()[2], 'ArrowDown')
        expect(texts()).toEqual(['a', 'c', 'b'])
        await altKey(toggles()[2], 'ArrowUp')
        expect(texts()).toEqual(['a', 'b', 'c'])
        expect(active()).toBe('studio-preset-template-item-toggle@1')
        expect(announce()).toBe('Moved to position 2 of 3')
        await fire(toggles()[1], new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true }))
        expect(texts()).toEqual(['a', 'b', 'c'])
        expect(done()).toBe(2)
    })

    test('a button move leaves focus on the button used, or on the other move button where that one is now disabled', async () => {
        dbBag().promptTemplate = abc()
        await mountPreset(0)
        parts('studio-preset-template-down')[0].focus()
        await click(parts('studio-preset-template-down')[0])
        expect(texts()).toEqual(['b', 'a', 'c'])
        expect(active()).toBe('studio-preset-template-down@1')
        expect(announce()).toBe('Moved to position 2 of 3')
        await click(parts('studio-preset-template-down')[1])
        expect(texts()).toEqual(['b', 'c', 'a'])
        expect(active()).toBe('studio-preset-template-up@2')
        await click(parts('studio-preset-template-up')[2])
        await click(parts('studio-preset-template-up')[1])
        expect(texts()).toEqual(['a', 'b', 'c'])
        expect(active()).toBe('studio-preset-template-down@0')
    })

    test('a remove focuses the next card header, else the previous, else the add control; add and remove announce the count', async () => {
        dbBag().promptTemplate = abc()
        await mountPreset(0)
        await click(parts('studio-preset-template-remove')[1])
        expect(texts()).toEqual(['a', 'c'])
        expect(active()).toBe('studio-preset-template-item-toggle@1')
        expect(announce()).toBe('2 items')
        await click(parts('studio-preset-template-remove')[1])
        expect(active()).toBe('studio-preset-template-item-toggle@0')
        expect(announce()).toBe('1 item')
        await click(parts('studio-preset-template-remove')[0])
        expect(active()).toBe('studio-preset-template-add@-')
        expect(announce()).toBe('0 items')
        await pick('plain')
        expect(announce()).toBe('1 item')
    })
})
