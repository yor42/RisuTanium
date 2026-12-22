// @vitest-environment jsdom
/**
 * The OpenRouter rows of the preset advanced form over the real history service on the memory doubles, the real preset
 * adapter, the real `ModelGrid` and `OpenrouterProviderList` and the real English `language`: which rows show for the
 * preset's own model pair (compared with the classic golden), what a pick or a list edit writes (the preset's own copy),
 * how an unknown provider id reads, and how often the service is asked.
 * MOCKED: the page store, the platform and plugin modules, the model data store and the two OpenRouter fetches (call
 * counters; the provider fetch can be held pending).
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { OpenRouterModelInfo } from 'src/ts/model/openrouter'

const h = vi.hoisted(() => ({
    marks: 0,
    selection: { selId: 0 },
    quick: { open: true },
    providerCalls: 0,
    modelCalls: 0,
    providers: [] as { name: string; slug: string }[],
    models: [] as unknown[],
    gate: null as Promise<void> | null,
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
    getOpenRouterProviders: vi.fn(async () => {
        h.providerCalls += 1
        await h.gate
        return h.providers
    }),
    getOpenRouterModels: vi.fn(async () => {
        h.modelCalls += 1
        return h.models
    }),
}))

import { DBState } from 'src/ts/stores.svelte'
import { changeToPreset } from 'src/ts/storage/database.svelte'
import { languageEnglish } from 'src/lang/en'
import { resetAddedModelsForTests } from 'src/ts/model/modelData/addedModels.svelte'
import { resetModelDataForTests } from 'src/ts/model/modelData/modelDataService.svelte'
import { createSaveAck, type SaveAck, type SaveAckDeps } from 'src/ts/studio/edit/saveAck.svelte'
import { PRESET_SEP_MODES_PATH } from 'src/ts/studio/edit/presetFields'
import { presetOwnerKey } from 'src/ts/studio/edit/presetTarget'
import { presetNamed, seedPresetDb } from 'src/ts/studio/edit/tests/presetFixture.test-helpers'
import { setMacroIndexForTests } from 'src/ts/studio/longText/macroIndexService'
import { createMacroIndex } from 'src/ts/studio/longText/macroIndex'
import { resetStudioScreenForTests, studioScreen } from 'src/ts/studio/studioScreen.svelte'
import { PRESET_706B_PATHS } from '../../ts/studio/history/tests/presetPaths.test-helpers'
import { createOwnerHistoryService, type OwnerHistoryService } from '../../ts/studio/history/ownerHistory.svelte'
import { resetStudioHistoryAccessorForTests, setStudioHistoryServiceForTests, setStudioVisitAckForTests } from '../../ts/studio/history/studioHistoryService.svelte'
import { createFakeClock, drainMicrotasks, type FakeClock } from '../../ts/studio/history/tests/historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from '../../ts/studio/history/tests/studioStoreDoubles'
import { OPENROUTER_GOLDEN, OPENROUTER_MATRIX, type MatrixRow } from '../Setting/Pages/providerMatrix.test-helpers'
import StudioPresetAdvancedForm from './StudioPresetAdvancedForm.svelte'

const dbBag = (): Record<string, unknown> => DBState.db as unknown as Record<string, unknown>
const slotBag = (index: number): Record<string, unknown> => DBState.db.botPresets[index] as unknown as Record<string, unknown>
const providerOf = (holder: Record<string, unknown>): Record<string, unknown> | undefined => holder.openrouterProvider as Record<string, unknown> | undefined

const NOW = 1_800_000_000_000
const ORDER = 'presetOpenrouterOrder'
const ONLY = 'presetOpenrouterOnly'
const MODEL = 'presetOpenrouterRequestModel'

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

// Preset 0 is active on an OpenAI model; presets 1 and 2 are inactive and hold none of the OpenRouter values.
function seed(): void {
    ids = seedPresetDb([presetNamed('A', 'a=A'), presetNamed('B', 'b=B'), presetNamed('C', 'c=C')], 0, 'a=A')
    dbBag().showUnrecommended = false
    dbBag().aiModel = 'gpt4o'
    dbBag().subModel = 'gpt4o'
    dbBag().dynamicModelRegistry = true
    dbBag().customModels = []
    dbBag().reverseProxyOobaMode = false
    dbBag().useInstructPrompt = false
    dbBag().instructChatTemplate = 'chatml'
    dbBag().customProxyRequestModel = ''
    dbBag().openrouterRequestModel = 'working/model'
    // The working copy always holds the name (the database loader defaults it to the empty string).
    dbBag().openrouterRequestModelName = ''
}

function applyRow(row: MatrixRow): void {
    dbBag().aiModel = row.aiModel
    dbBag().subModel = row.subModel
    dbBag().reverseProxyOobaMode = row.reverseProxyOobaMode
    dbBag().useInstructPrompt = row.useInstructPrompt
    dbBag().instructChatTemplate = row.instructChatTemplate
}

const owner = (index: number) => presetOwnerKey(ids[index])
const rowOf = (path: string) => document.querySelector<HTMLElement>(`[data-section="provider"] [data-path="${path}"]`)
const noteOf = (path: string) => rowOf(path)?.querySelector('[data-part="studio-preset-not-set"]') ?? null
// A list row carries its path on the field wrapper and on the list component inside it: one path, once.
const openrouterPaths = (): string[] => [...new Set([...document.querySelectorAll<HTMLElement>('[data-section="provider"] [data-path]')].map((element) => element.dataset.path ?? '').filter((path) => path.startsWith('presetOpenrouter')))]
const entries = (path: string): HTMLElement[] => [...(rowOf(path)?.querySelectorAll<HTMLElement>('[data-part="studio-preset-list-row"]') ?? [])]
const unknownLabels = (path: string): string[] => [...(rowOf(path)?.querySelectorAll('[data-part="studio-preset-unknown-provider"]') ?? [])].map((element) => element.textContent ?? '')
const entryTexts = (path: string): string[] => entries(path).map((row) => row.querySelector<HTMLButtonElement>('button:not([data-part])')?.textContent?.trim() ?? '')
const addButton = (path: string) => rowOf(path)?.querySelector<HTMLButtonElement>('[data-part="studio-preset-list-add"]') ?? null
const gridButton = (text: string) => [...document.querySelectorAll<HTMLButtonElement>('[data-part="studio-preset-openrouter-model"] button')].find((button) => button.textContent?.includes(text)) ?? null

function click(element: HTMLElement | null): void {
    expect(element).not.toBeNull()
    element?.click()
    flushSync()
}

function modelInfo(id: string, cleanName: string, provider = 'Acme'): OpenRouterModelInfo {
    return {
        id,
        name: `${cleanName} - Free`,
        cleanName,
        provider,
        price: 0,
        priceDisplay: 'Free',
        context_length: 8000,
        description: 'desc',
        promptPrice1M: 0,
        completionPrice1M: 0,
        cacheReadPrice1M: undefined,
        cacheWritePrice1M: undefined,
        internalReasoningPrice1M: undefined,
    }
}

beforeEach(() => {
    h.marks = 0
    h.providerCalls = 0
    h.modelCalls = 0
    h.providers = []
    h.models = []
    h.gate = null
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

describe('R-b3: a stored provider id the service does not offer', () => {
    beforeEach(() => {
        Object.assign(slotBag(1), { aiModel: 'openrouter/x', openrouterProvider: { order: ['known', 'mystery'], only: [], ignore: [] } })
        h.providers = [{ name: 'Known', slug: 'known' }]
    })

    test('is kept, shown with the unknown label, and kept through an edit of another row and an undo', async () => {
        await mountPreset(1)
        expect(entryTexts(ORDER)).toEqual(['known', 'mystery'])
        expect(unknownLabels(ORDER)).toEqual([languageEnglish.studioPresetUnknownValue('mystery')])
        expect(service.editField(owner(1), ONLY, ['known'], { coalesceKey: null })).toEqual({ ok: true })
        await settle()
        expect(providerOf(slotBag(1))).toEqual({ order: ['known', 'mystery'], only: ['known'], ignore: [] })
        expect(unknownLabels(ORDER)).toEqual([languageEnglish.studioPresetUnknownValue('mystery')])
        expect(service.undo(owner(1))).toEqual({ ok: true })
        await settle()
        expect(providerOf(slotBag(1))).toEqual({ order: ['known', 'mystery'], only: [], ignore: [] })
        expect(entryTexts(ORDER)).toEqual(['known', 'mystery'])
        expect(unknownLabels(ORDER)).toEqual([languageEnglish.studioPresetUnknownValue('mystery')])
    })

    test('is not labelled while the offered list is empty, and a blank entry never is', async () => {
        h.providers = []
        await mountPreset(1)
        expect(entryTexts(ORDER)).toEqual(['known', 'mystery'])
        expect(unknownLabels(ORDER)).toEqual([])
        await unmountAll()
        h.providers = [{ name: 'Known', slug: 'known' }]
        slotBag(1).openrouterProvider = { order: ['', 'known'], only: [], ignore: [] }
        await mountPreset(1)
        expect(entryTexts(ORDER)).toEqual(['', 'known'])
        expect(unknownLabels(ORDER)).toEqual([])
    })
})

describe('R-b4: a model change writes only the model, hidden rows keep their values', () => {
    test('the lists of a group that is no longer shown keep what the preset holds, and show it again', async () => {
        const stored = { order: ['a'], only: ['b'], ignore: ['c'] }
        Object.assign(slotBag(1), { aiModel: 'openrouter/x', openrouterRequestModel: 'kept/model', openrouterProvider: structuredClone(stored) })
        await mountPreset(1)
        expect(openrouterPaths()).toEqual([ORDER, ONLY, 'presetOpenrouterIgnore'])
        expect(service.editText(owner(1), 'presetAiModel', 'gpt4o', 'single')).toEqual({ ok: true })
        await settle()
        expect(openrouterPaths()).toEqual([])
        expect(slotBag(1).aiModel).toBe('gpt4o')
        expect(providerOf(slotBag(1))).toEqual(stored)
        expect(slotBag(1).openrouterRequestModel).toBe('kept/model')
        expect(service.undo(owner(1))).toEqual({ ok: true })
        await settle()
        expect(entryTexts(ORDER)).toEqual(['a'])
        expect(entryTexts(ONLY)).toEqual(['b'])
    })
})

describe('R-b5: the rows follow the preset\'s own model pair, as the classic page did', () => {
    test('over the OpenRouter matrix the provider section holds the rows the golden shows, in order', async () => {
        const shown: Record<string, string[]> = {}
        const expected: Record<string, string[]> = {}
        for (const row of OPENROUTER_MATRIX) {
            seed()
            applyRow(row)
            await mountPreset(0)
            shown[row.name] = openrouterPaths()
            const golden = OPENROUTER_GOLDEN[row.name]
            expected[row.name] = [...(golden.requestModel.length > 0 ? [MODEL] : []), ...(golden.lists ? [ORDER, ONLY, 'presetOpenrouterIgnore'] : [])]
            await unmountAll()
        }
        expect(shown).toEqual(expected)
    })

    test('the section holds the rows after the proxy rows and before the API type', async () => {
        dbBag().aiModel = 'openrouter'
        dbBag().subModel = 'reverse_proxy'
        await mountPreset(0)
        const paths = [...new Set([...document.querySelectorAll<HTMLElement>('[data-section="provider"] [data-path]')].map((element) => element.dataset.path))]
        expect(paths).toEqual(['presetCustomProxyRequestModel', 'presetCustomApiFormat', ...PRESET_706B_PATHS, 'presetEnableCustomFlags', PRESET_SEP_MODES_PATH, 'presetApiType'])
    })

    test('an inactive preset on OpenRouter shows them while the active one on another model does not, and the reverse', async () => {
        slotBag(1).aiModel = 'openrouter'
        await mountPreset(1)
        expect(openrouterPaths()).toEqual([...PRESET_706B_PATHS])
        await unmountAll()
        await mountPreset(0)
        expect(openrouterPaths()).toEqual([])
        await unmountAll()
        dbBag().aiModel = 'openrouter'
        slotBag(1).aiModel = 'gpt4o'
        await mountPreset(0)
        expect(openrouterPaths()).toEqual([...PRESET_706B_PATHS])
        await unmountAll()
        await mountPreset(1)
        expect(openrouterPaths()).toEqual([])
    })

    test('the preset\'s own sub model decides the request model row, and the lists follow the main model only', async () => {
        slotBag(1).subModel = 'openrouter'
        await mountPreset(1)
        expect(openrouterPaths()).toEqual([MODEL])
    })
})

describe('R-b7: the request model', () => {
    test('a pinned or a listed pick writes the active preset\'s working copy as one step, and undo restores it', async () => {
        h.models = [modelInfo('acme/one', 'Acme One')]
        dbBag().aiModel = 'openrouter'
        await mountPreset(0)
        click(gridButton('OpenRouter Auto'))
        expect(dbBag().openrouterRequestModel).toBe('openrouter/auto')
        expect(dbBag().customProxyRequestModel).toBe('')
        click(gridButton('Acme One'))
        expect(dbBag().openrouterRequestModel).toBe('acme/one')
        expect(service.undo(owner(0))).toEqual({ ok: true })
        expect(dbBag().openrouterRequestModel).toBe('openrouter/auto')
        expect(service.undo(owner(0))).toEqual({ ok: true })
        expect(dbBag().openrouterRequestModel).toBe('working/model')
        expect(service.undo(owner(0)).ok).toBe(false)
        expect(dbBag().customProxyRequestModel).toBe('')
    })

    test('an inactive preset without a request model reads not set with the note; a pick writes the slot only', async () => {
        slotBag(1).aiModel = 'openrouter'
        await mountPreset(1)
        expect(noteOf(MODEL)?.textContent).toBe(languageEnglish.studioPresetNotSet)
        click(gridButton('Free Auto'))
        expect(slotBag(1).openrouterRequestModel).toBe('risu/free')
        expect(dbBag().openrouterRequestModel).toBe('working/model')
        expect(slotBag(1).proxyRequestModel).toBeUndefined()
        expect(noteOf(MODEL)).toBeNull()
        expect(service.undo(owner(1))).toEqual({ ok: true })
        expect(slotBag(1).openrouterRequestModel).not.toBe('risu/free')
    })

    test('an inactive preset that holds a request model has no note and writes its own copy', async () => {
        Object.assign(slotBag(1), { aiModel: 'gpt4o', subModel: 'openrouter', openrouterRequestModel: 'slot/model' })
        await mountPreset(1)
        expect(noteOf(MODEL)).toBeNull()
        click(gridButton('OpenRouter Auto'))
        expect(slotBag(1).openrouterRequestModel).toBe('openrouter/auto')
        expect(dbBag().openrouterRequestModel).toBe('working/model')
    })
})

describe('R-b9: a pick writes the picked item\'s display name beside the model, as the classic picker does', () => {
    const NAME = 'openrouterRequestModelName'
    const modelLabel = (): string => document.querySelector('[data-part="studio-preset-openrouter-model"] p span')?.textContent ?? ''

    test('T1: a listed pick on the active preset overwrites a stale working name', async () => {
        h.models = [modelInfo('acme/one', 'Acme One')]
        dbBag().aiModel = 'openrouter'
        dbBag()[NAME] = 'Stale'
        await mountPreset(0)
        click(gridButton('Acme One'))
        expect(dbBag().openrouterRequestModel).toBe('acme/one')
        expect(dbBag()[NAME]).toBe('Acme One')
    })

    test('T2: a pinned pick on an inactive preset writes the slot only', async () => {
        slotBag(1).aiModel = 'openrouter'
        dbBag()[NAME] = 'Working name'
        await mountPreset(1)
        click(gridButton('Free Auto'))
        expect(slotBag(1).openrouterRequestModel).toBe('risu/free')
        expect(slotBag(1)[NAME]).toBe('Free Auto')
        expect(dbBag().openrouterRequestModel).toBe('working/model')
        expect(dbBag()[NAME]).toBe('Working name')
    })

    test('T3: one pick is one step: one undo restores both, redo reapplies both, and no further step exists', async () => {
        h.models = [modelInfo('acme/one', 'Acme One')]
        dbBag().aiModel = 'openrouter'
        dbBag()[NAME] = 'Stale'
        await mountPreset(0)
        click(gridButton('Acme One'))
        expect(dbBag()[NAME]).toBe('Acme One')
        expect(service.undo(owner(0))).toEqual({ ok: true })
        expect(dbBag().openrouterRequestModel).toBe('working/model')
        expect(dbBag()[NAME]).toBe('Stale')
        expect(service.undo(owner(0)).ok).toBe(false)
        expect(service.redo(owner(0))).toEqual({ ok: true })
        expect(dbBag().openrouterRequestModel).toBe('acme/one')
        expect(dbBag()[NAME]).toBe('Acme One')
        expect(service.redo(owner(0)).ok).toBe(false)
    })

    test('T4: a blank display name clears the stored name', async () => {
        h.models = [modelInfo('zeta/blank', '', 'Zeta')]
        dbBag().aiModel = 'openrouter'
        dbBag()[NAME] = 'Stale'
        await mountPreset(0)
        click(gridButton('Zeta'))
        expect(dbBag().openrouterRequestModel).toBe('zeta/blank')
        expect(dbBag()[NAME]).toBe('')
    })

    test('T5: switching to a preset that was picked while inactive puts the picked name into the working copy', async () => {
        slotBag(1).aiModel = 'openrouter'
        await mountPreset(1)
        click(gridButton('Free Auto'))
        changeToPreset(1)
        expect(dbBag().openrouterRequestModel).toBe('risu/free')
        expect(dbBag()[NAME]).toBe('Free Auto')
    })

    test('T6: picking the shown model whose name already equals its display name records no step', async () => {
        dbBag().aiModel = 'openrouter'
        dbBag().openrouterRequestModel = 'openrouter/auto'
        dbBag()[NAME] = 'OpenRouter Auto'
        await mountPreset(0)
        click(gridButton('OpenRouter Auto'))
        expect(service.undo(owner(0)).ok).toBe(false)
        expect(dbBag().openrouterRequestModel).toBe('openrouter/auto')
        expect(dbBag()[NAME]).toBe('OpenRouter Auto')
    })

    test('T7: the shown model with another stored name rewrites the name only, as one step', async () => {
        dbBag().aiModel = 'openrouter'
        dbBag().openrouterRequestModel = 'openrouter/auto'
        dbBag()[NAME] = 'Old'
        await mountPreset(0)
        click(gridButton('OpenRouter Auto'))
        expect(dbBag().openrouterRequestModel).toBe('openrouter/auto')
        expect(dbBag()[NAME]).toBe('OpenRouter Auto')
        expect(service.undo(owner(0))).toEqual({ ok: true })
        expect(dbBag()[NAME]).toBe('Old')
        expect(service.undo(owner(0)).ok).toBe(false)
    })

    test('T13: a stored model that is neither pinned nor listed shows the stored name; a pinned or listed match still shows provider / name', async () => {
        h.models = [modelInfo('acme/one', 'Acme One')]
        dbBag().aiModel = 'openrouter'
        dbBag().openrouterRequestModel = 'gone/model'
        dbBag()[NAME] = 'Gone Model Name'
        await mountPreset(0)
        expect(modelLabel()).toBe('Gone Model Name')
        click(gridButton('Acme One'))
        expect(modelLabel()).toBe('Acme / Acme One')
        click(gridButton('Free Auto'))
        expect(modelLabel()).toBe('Risu / Free Auto')
    })
})

describe('list edits of the provider rows', () => {
    test('the first add on a slot without the container creates all three lists on the slot only, and undo keeps the container', async () => {
        slotBag(1).aiModel = 'openrouter/x'
        await mountPreset(1)
        expect(providerOf(slotBag(1))).toBeUndefined()
        expect(h.marks).toBe(0)
        click(addButton(ORDER))
        expect(providerOf(slotBag(1))).toEqual({ order: [''], only: [], ignore: [] })
        expect(providerOf(dbBag())).toBeUndefined()
        expect(service.undo(owner(1))).toEqual({ ok: true })
        expect(providerOf(slotBag(1))).toEqual({ order: [], only: [], ignore: [] })
    })

    test('a failed fetch leaves the rows editable', async () => {
        slotBag(1).aiModel = 'openrouter/x'
        h.providers = []
        await mountPreset(1)
        click(addButton(ONLY))
        click(addButton(ONLY))
        expect(providerOf(slotBag(1))?.only).toEqual(['', ''])
        click(entries(ONLY)[1].querySelector('[data-part="studio-preset-list-remove"]'))
        expect(providerOf(slotBag(1))?.only).toEqual([''])
    })

    test('a picked provider writes its slug', async () => {
        slotBag(1).aiModel = 'openrouter/x'
        h.providers = [{ name: 'Known', slug: 'known' }]
        await mountPreset(1)
        click(addButton(ORDER))
        click(entries(ORDER)[0].querySelector<HTMLButtonElement>('button:not([data-part])'))
        click(document.querySelector<HTMLButtonElement>('[data-part="modal-row"]'))
        expect(providerOf(slotBag(1))?.order).toEqual(['known'])
        expect(unknownLabels(ORDER)).toEqual([])
    })
})

describe('R-b8: the service is asked once, and only for rows that show', () => {
    test('the provider list is fetched once for three visible lists, and the models not at all without the model row', async () => {
        slotBag(1).aiModel = 'openrouter/x'
        await mountPreset(1)
        expect(h.providerCalls).toBe(1)
        expect(h.modelCalls).toBe(0)
    })

    test('nothing is fetched while no OpenRouter row shows, and the list is not fetched again when the rows come back', async () => {
        await mountPreset(1)
        expect(h.providerCalls).toBe(0)
        expect(h.modelCalls).toBe(0)
        expect(service.editText(owner(1), 'presetAiModel', 'openrouter/x', 'single')).toEqual({ ok: true })
        await settle()
        expect(h.providerCalls).toBe(1)
        expect(service.editText(owner(1), 'presetAiModel', 'gpt4o', 'single')).toEqual({ ok: true })
        await settle()
        expect(service.editText(owner(1), 'presetAiModel', 'openrouter', 'single')).toEqual({ ok: true })
        await settle()
        expect(h.providerCalls).toBe(1)
        expect(h.modelCalls).toBe(1)
    })

    test('the exact model fetches the models once and the lists once', async () => {
        slotBag(1).aiModel = 'openrouter'
        await mountPreset(1)
        expect(h.modelCalls).toBe(1)
        expect(h.providerCalls).toBe(1)
    })

    test('the lists read Loading... while the provider list is pending, then show the rows', async () => {
        let release: () => void = () => {}
        h.gate = new Promise<void>((resolve) => { release = resolve })
        Object.assign(slotBag(1), { aiModel: 'openrouter/x', openrouterProvider: { order: ['x'], only: [], ignore: [] } })
        await mountPreset(1)
        const pending = [...document.querySelectorAll('[data-part="studio-preset-loading"]')].map((element) => element.textContent)
        expect(pending).toEqual([`${languageEnglish.loading}...`, `${languageEnglish.loading}...`, `${languageEnglish.loading}...`])
        expect(entries(ORDER)).toHaveLength(0)
        release()
        await settle()
        expect(document.querySelectorAll('[data-part="studio-preset-loading"]')).toHaveLength(0)
        expect(entryTexts(ORDER)).toEqual(['x'])
        expect(h.providerCalls).toBe(1)
    })
})
