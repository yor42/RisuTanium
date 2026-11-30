// @vitest-environment jsdom
/**
 * The custom flags of the preset advanced form over the real history service on the memory doubles, the real preset
 * adapter and the real English `language`: the preset's own switch shows or hides the flag buttons (F-e1), a stored
 * entry no button stands for is kept and labelled (F-e2), the provider section order (F-e3) and the visibility of an
 * inactive preset following its own switch (F3).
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
import { languageEnglish } from 'src/lang/en'
import { resetAddedModelsForTests } from 'src/ts/model/modelData/addedModels.svelte'
import { resetModelDataForTests } from 'src/ts/model/modelData/modelDataService.svelte'
import { CUSTOM_FLAG_ROWS } from 'src/ts/setting/customFlagBlocks'
import { createSaveAck, type SaveAck, type SaveAckDeps } from 'src/ts/studio/edit/saveAck.svelte'
import { presetOwnerKey } from 'src/ts/studio/edit/presetTarget'
import { presetNamed, seedPresetDb } from 'src/ts/studio/edit/tests/presetFixture.test-helpers'
import { placeFocusAfterHistory } from 'src/ts/studio/historyFocus'
import { readOwnerFields } from 'src/ts/studio/ownerFields'
import { setMacroIndexForTests } from 'src/ts/studio/longText/macroIndexService'
import { createMacroIndex } from 'src/ts/studio/longText/macroIndex'
import { resetStudioScreenForTests, studioScreen } from 'src/ts/studio/studioScreen.svelte'
import { createOwnerHistoryService, type OwnerHistoryService } from '../../ts/studio/history/ownerHistory.svelte'
import { resetStudioHistoryAccessorForTests, setStudioHistoryServiceForTests, setStudioVisitAckForTests } from '../../ts/studio/history/studioHistoryService.svelte'
import { createFakeClock, drainMicrotasks, type FakeClock } from '../../ts/studio/history/tests/historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from '../../ts/studio/history/tests/studioStoreDoubles'
import StudioPresetAdvancedForm from './StudioPresetAdvancedForm.svelte'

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
let ids: string[]
let mounted: { app: ReturnType<typeof mount>; host: HTMLElement }[] = []

function makeService(): void {
    const clock = createFakeClock()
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
    dbBag().enableCustomFlags = false
    dbBag().customFlags = []
    for (const index of [0, 1]) {
        Object.assign(slotBag(index), { aiModel: 'gpt4o', subModel: 'gpt4o' })
    }
}

const owner = (index: number) => presetOwnerKey(ids[index])
const providerPaths = (): string[] => [...new Set([...document.querySelectorAll<HTMLElement>('[data-section="provider"] [data-path]')].map((element) => element.dataset.path ?? ''))]
const switchRow = () => document.querySelector<HTMLElement>('[data-section="provider"] [data-path="presetEnableCustomFlags"]')
const switchInput = () => switchRow()?.querySelector<HTMLInputElement>('input[type="checkbox"]') ?? null
const wrapper = () => document.querySelector<HTMLElement>('[data-part="studio-preset-presetCustomFlags"]')
const flagButtons = (): HTMLButtonElement[] => [...document.querySelectorAll<HTMLButtonElement>('[data-part="studio-preset-custom-flag"]')]
const pressedNames = (): string[] => flagButtons().filter((button) => button.getAttribute('aria-pressed') === 'true').map((button) => button.textContent ?? '')
const buttonOf = (flag: number): HTMLButtonElement => flagButtons().find((button) => button.dataset.flag === String(flag))!
const chips = (): string[] => [...document.querySelectorAll<HTMLElement>('[data-part="studio-preset-unknown-flag"]')].map((chip) => chip.textContent ?? '')
const foreignNotes = (): string[] => [...document.querySelectorAll<HTMLElement>('[data-part="studio-preset-ooba-foreign"]')].map((note) => note.textContent ?? '')

async function click(element: HTMLElement): Promise<void> {
    element.click()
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

describe('F-e1: the preset own switch decides whether the flag buttons show', () => {
    test('switch off shows only the switch; on shows the 24 buttons in order; the wrapper carries a part and no path', async () => {
        dbBag().customFlags = [3, 5]
        await mountPreset(0)
        expect(switchInput()?.checked).toBe(false)
        expect(flagButtons()).toHaveLength(0)
        expect(wrapper()).toBeNull()
        await click(switchInput()!)
        expect(dbBag().enableCustomFlags).toBe(true)
        expect(flagButtons().map((button) => button.textContent)).toEqual(CUSTOM_FLAG_ROWS.map((row) => row.name))
        expect(pressedNames()).toEqual(['hasAudioOutput', 'hasCache'])
        expect(wrapper()).not.toBeNull()
        expect(wrapper()!.hasAttribute('data-path')).toBe(false)
        expect(wrapper()!.getAttribute('tabindex')).toBe('-1')
    })

    test('switching off hides the buttons and keeps the stored list; switching on again shows it', async () => {
        dbBag().enableCustomFlags = true
        dbBag().customFlags = [3, 5]
        await mountPreset(0)
        expect(flagButtons()).toHaveLength(24)
        await click(switchInput()!)
        expect(dbBag().enableCustomFlags).toBe(false)
        expect(dbBag().customFlags).toEqual([3, 5])
        expect(flagButtons()).toHaveLength(0)
        await click(switchInput()!)
        expect(pressedNames()).toEqual(['hasAudioOutput', 'hasCache'])
    })

    test('a click appends an absent flag and removes every equal entry of a present one, undo restores the exact list', async () => {
        dbBag().enableCustomFlags = true
        dbBag().customFlags = [3, 3, 5]
        await mountPreset(0)
        await click(buttonOf(8))
        expect(dbBag().customFlags).toEqual([3, 3, 5, 8])
        await click(buttonOf(3))
        expect(dbBag().customFlags).toEqual([5, 8])
        expect(service.undo(owner(0))).toEqual({ ok: true })
        await settle()
        expect(dbBag().customFlags).toEqual([3, 3, 5, 8])
        expect(service.undo(owner(0))).toEqual({ ok: true })
        await settle()
        expect(dbBag().customFlags).toEqual([3, 3, 5])
    })
})

describe('F-e2: unknown and foreign stored values', () => {
    test('an entry no button stands for shows as an unknown chip and survives a toggle', async () => {
        dbBag().enableCustomFlags = true
        dbBag().customFlags = [3, 11, 99]
        await mountPreset(0)
        expect(chips()).toEqual([languageEnglish.studioPresetUnknownValue('11'), languageEnglish.studioPresetUnknownValue('99')])
        await click(buttonOf(3))
        expect(dbBag().customFlags).toEqual([11, 99])
        await click(buttonOf(4))
        expect(dbBag().customFlags).toEqual([11, 99, 4])
        expect(chips()).toHaveLength(2)
    })

    test('a foreign list shows the foreign note, the first edit replaces it and undo restores it exactly', async () => {
        dbBag().enableCustomFlags = true
        dbBag().customFlags = 'x'
        await mountPreset(0)
        expect(foreignNotes()).toEqual([languageEnglish.studioPresetOobaForeign('"x"')])
        expect(pressedNames()).toEqual([])
        await click(buttonOf(2))
        expect(dbBag().customFlags).toEqual([2])
        expect(foreignNotes()).toEqual([])
        expect(service.undo(owner(0))).toEqual({ ok: true })
        await settle()
        expect(dbBag().customFlags).toBe('x')
    })

    test('a foreign switch value shows the foreign note and reads off', async () => {
        dbBag().enableCustomFlags = 'yes'
        await mountPreset(0)
        expect(foreignNotes()).toEqual([languageEnglish.studioPresetOobaForeign('"yes"')])
        expect(switchInput()?.checked).toBe(false)
        expect(flagButtons()).toHaveLength(0)
    })

    test('focus after an undo lands on the flag group', async () => {
        dbBag().enableCustomFlags = true
        dbBag().customFlags = [3]
        await mountPreset(0)
        await click(buttonOf(4))
        const key = owner(0)
        const before = readOwnerFields(key)
        expect(service.undo(key)).toEqual({ ok: true })
        await placeFocusAfterHistory(before, readOwnerFields(key), () => document.body, () => null)
        expect(document.activeElement).toBe(wrapper())
    })
})

describe('F-e3: the section order', () => {
    test('the switch comes after the other provider rows and before the separate-parameter mode rows and the API type; the group never carries a path', async () => {
        dbBag().enableCustomFlags = true
        await mountPreset(0)
        const paths = providerPaths()
        expect(paths.indexOf('presetEnableCustomFlags')).toBe(paths.length - 3)
        expect(paths.at(-2)).toBe('presetSepParamsModes')
        expect(paths.at(-1)).toBe('presetApiType')
        expect(paths).not.toContain('presetCustomFlags')
    })
})

describe('F3: an inactive preset follows its own switch, not the working one', () => {
    test('slot on while the working switch is off shows the buttons and the slot list', async () => {
        dbBag().enableCustomFlags = false
        dbBag().customFlags = []
        Object.assign(slotBag(1), { enableCustomFlags: true, customFlags: [1] })
        await mountPreset(1)
        expect(switchInput()?.checked).toBe(true)
        expect(flagButtons()).toHaveLength(24)
        expect(pressedNames()).toEqual(['hasImageOutput'])
    })

    test('slot off while the working switch is on shows no buttons', async () => {
        dbBag().enableCustomFlags = true
        dbBag().customFlags = [1]
        Object.assign(slotBag(1), { enableCustomFlags: false, customFlags: [1] })
        await mountPreset(1)
        expect(switchInput()?.checked).toBe(false)
        expect(flagButtons()).toHaveLength(0)
    })

    test('a toggle on the inactive preset writes the slot and leaves the working list', async () => {
        dbBag().enableCustomFlags = false
        dbBag().customFlags = [7]
        Object.assign(slotBag(1), { enableCustomFlags: true, customFlags: [1] })
        await mountPreset(1)
        await click(buttonOf(2))
        expect(slotBag(1).customFlags).toEqual([1, 2])
        expect(dbBag().customFlags).toEqual([7])
    })
})
