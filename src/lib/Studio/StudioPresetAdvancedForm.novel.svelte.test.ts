// @vitest-environment jsdom
/**
 * The NovelAI, NovelList and flag rows of the preset advanced form over the real history service on the memory doubles,
 * the real preset adapter and producers, the real model list and the real English `language`: which rows show for the
 * preset's OWN main and sub model while another preset is active (C-d2, P-d2, A3), the inherited note (A4), the foreign
 * note and the exact restore of a foreign value (A9) and the reveal of the collapsed provider section for an undo (F-d1).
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
import { presetFromWorkingSettings, type Database } from 'src/ts/storage/database.svelte'
import { resetAddedModelsForTests } from 'src/ts/model/modelData/addedModels.svelte'
import { resetModelDataForTests } from 'src/ts/model/modelData/modelDataService.svelte'
import { createSaveAck, type SaveAck, type SaveAckDeps } from 'src/ts/studio/edit/saveAck.svelte'
import { presetOwnerKey } from 'src/ts/studio/edit/presetTarget'
import { ainPathOf, naiFlagPathOf, naiPathOf } from 'src/ts/studio/edit/presetProvider'
import { AIN_ROWS, NAI_FLAG_ROWS, NAI_ROWS } from 'src/ts/setting/novelBlocks'
import { presetNamed, seedPresetDb } from 'src/ts/studio/edit/tests/presetFixture.test-helpers'
import { placeFocusAfterHistory } from 'src/ts/studio/historyFocus'
import { readOwnerFields } from 'src/ts/studio/ownerFields'
import { setMacroIndexForTests } from 'src/ts/studio/longText/macroIndexService'
import { createMacroIndex } from 'src/ts/studio/longText/macroIndex'
import { resetStudioScreenForTests, studioScreen } from 'src/ts/studio/studioScreen.svelte'
import { NOVEL_GOLDEN, NOVEL_MATRIX } from 'src/lib/Setting/Pages/providerMatrix.test-helpers'
import { createOwnerHistoryService, type OwnerHistoryService } from '../../ts/studio/history/ownerHistory.svelte'
import { resetStudioHistoryAccessorForTests, setStudioHistoryServiceForTests, setStudioVisitAckForTests } from '../../ts/studio/history/studioHistoryService.svelte'
import { createFakeClock, drainMicrotasks, type FakeClock } from '../../ts/studio/history/tests/historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from '../../ts/studio/history/tests/studioStoreDoubles'
import StudioPresetAdvancedForm from './StudioPresetAdvancedForm.svelte'

const dbBag = (): Record<string, unknown> => DBState.db as unknown as Record<string, unknown>
const slotBag = (index: number): Record<string, unknown> => DBState.db.botPresets[index] as unknown as Record<string, unknown>
const naiOf = (holder: Record<string, unknown>): Record<string, unknown> => holder.NAISettings as Record<string, unknown>
const ainOf = (holder: Record<string, unknown>): Record<string, unknown> => holder.ainconfig as Record<string, unknown>

const FLAG_PATHS = NAI_FLAG_ROWS.map((row) => naiFlagPathOf(row))
const NAI_PATHS = NAI_ROWS.map((row) => naiPathOf(row))
const AIN_PATHS = AIN_ROWS.map((row) => ainPathOf(row))
const NOVEL_PATHS = [...FLAG_PATHS, ...NAI_PATHS, ...AIN_PATHS]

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

// Preset 0 is active on an OpenAI model; presets 1 and 2 are built by the real producer from the working settings, so
// each holds its own `NAISettings` and `ainconfig` objects.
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
    dbBag().NAIsettings = { topP: 0.85, topK: 12, topA: 0.1, tailFreeSampling: 0.915, typicalp: 1, repetitionPenalty: 2.8, repetitionPenaltyRange: 2048, repetitionPenaltySlope: 0.02, frequencyPenalty: 0.03, presencePenalty: 0, repostitionPenaltyPresence: 0, seperator: '\\n', starter: '⁂', mirostat_lr: 1, mirostat_tau: 0, cfg_scale: 1 }
    dbBag().ainconfig = { top_p: 0.7, rep_pen: 1.0625, top_a: 0.08, rep_pen_slope: 1.7, rep_pen_range: 1024, top_k: 140, typical_p: 1, badwords: '', stoptokens: '' }
    dbBag().NAIadventure = false
    dbBag().NAIappendName = false
    for (const index of [1, 2]) {
        DBState.db.botPresets[index] = { ...presetFromWorkingSettings(DBState.db as unknown as Database, `P${index}`, ''), id: ids[index] }
    }
}

const owner = (index: number) => presetOwnerKey(ids[index])
const providerRow = (path: string) => document.querySelector<HTMLElement>(`[data-section="provider"] [data-path="${path}"]`)
const providerPaths = (): string[] => [...new Set([...document.querySelectorAll<HTMLElement>('[data-section="provider"] [data-path]')].map((element) => element.dataset.path ?? ''))]
const novelPaths = (): string[] => providerPaths().filter((path) => NOVEL_PATHS.includes(path as (typeof NOVEL_PATHS)[number]))
const partIn = (path: string, name: string): HTMLElement | null => providerRow(path)?.querySelector<HTMLElement>(`[data-part="${name}"]`) ?? null
const part = (name: string): HTMLElement | null => document.querySelector<HTMLElement>(`[data-section="provider"] [data-part="${name}"]`)
const field = (path: string) => document.querySelector<HTMLElement>(`[data-part="studio-preset-${path}"]`)
const section = (name: string) => document.querySelector<HTMLElement>(`[data-part="studio-preset-section"][data-section="${name}"]`)
const sectionToggle = (name: string) => section(name)?.querySelector<HTMLButtonElement>('[data-part="studio-preset-section-toggle"]') ?? null
const checkOf = (path: string): HTMLInputElement | null => providerRow(path)?.querySelector<HTMLInputElement>('input[type="checkbox"]') ?? null
const foreignNote = (path: string) => partIn(path, 'studio-preset-ooba-foreign')

function useModels(index: number, aiModel: string, subModel: string): void {
    Object.assign(slotBag(index), { aiModel, subModel })
}

// The paths the golden says the classic page showed, in the form's order: the flags first, then the NovelAI and NovelList rows.
function goldenPaths(name: string): string[] {
    const golden = NOVEL_GOLDEN[name]
    const shownIds = golden.controls.map((control) => control.split(' ')[1])
    const flags = golden.flags.length > 0 ? FLAG_PATHS : []
    const rows = [
        ...NAI_ROWS.filter((row) => shownIds.includes(row.id)).map((row) => naiPathOf(row)),
        ...AIN_ROWS.filter((row) => shownIds.includes(row.id)).map((row) => ainPathOf(row)),
    ]
    return [...flags, ...rows]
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

describe('C-d2: the visible set follows the preset own models and equals the classic golden (reproducer: fails when the view reads the working model)', () => {
    test.each(NOVEL_MATRIX.map((row) => [row.name, row] as const))('%s: an inactive preset shows what classic showed while the active preset is gpt4o', async (name, matrixRow) => {
        useModels(1, matrixRow.aiModel, matrixRow.subModel)
        await mountPreset(1)
        expect(dbBag().aiModel).toBe('gpt4o')
        expect(novelPaths()).toEqual(goldenPaths(name))
    })

    test('the active preset follows its own working model', async () => {
        dbBag().aiModel = 'novelai'
        await mountPreset(0)
        expect(novelPaths()).toEqual([...FLAG_PATHS, ...NAI_PATHS])
    })

    test('the text rows carry the classic placeholders and the section carries the classic headings', async () => {
        useModels(1, 'novelai', 'gpt4o')
        await mountPreset(1)
        expect(providerRow('presetNaiStarter')?.querySelector('input')?.getAttribute('placeholder')).toBe('⁂')
        expect(providerRow('presetNaiSeperator')?.querySelector('input')?.getAttribute('placeholder')).toBe('\\n')
        expect(part('studio-preset-nai-params')?.textContent).toContain('NovelAI')
        expect(part('studio-preset-ain-params')).toBeNull()
        await unmountAll()
        useModels(2, 'novellist', 'gpt4o')
        await mountPreset(2)
        expect(part('studio-preset-ain-params')?.textContent).toContain('NovelList')
        expect(part('studio-preset-nai-params')).toBeNull()
    })
})

describe('P-d2: the NovelList rows belong to a NovelList main model only (reproducer: fails when the NovelList predicate tests NovelAI)', () => {
    test.each([
        ['textgen_webui', 'novellist'],
        ['gpt4o', 'novellist'],
        ['ooba', 'novellist'],
        ['novelai', 'novellist'],
    ])('main %s with sub %s shows no NovelList row', async (main, sub) => {
        useModels(1, main, sub)
        await mountPreset(1)
        expect(novelPaths().filter((path) => AIN_PATHS.includes(path as (typeof AIN_PATHS)[number]))).toEqual([])
    })

    test('a NovelAI main model shows no NovelList row and a NovelList main model no NovelAI row', async () => {
        useModels(1, 'novelai', 'gpt4o')
        await mountPreset(1)
        expect(novelPaths().filter((path) => AIN_PATHS.includes(path as (typeof AIN_PATHS)[number]))).toEqual([])
        await unmountAll()
        useModels(1, 'novellist', 'gpt4o')
        await mountPreset(1)
        expect(novelPaths()).toEqual(AIN_PATHS)
    })

    test('the Ooba parameter model and a textgen_webui main with a NovelAI sub show no NovelAI parameter', async () => {
        useModels(1, 'textgen_webui', 'novelai')
        await mountPreset(1)
        expect(novelPaths()).toEqual(FLAG_PATHS)
    })
})

describe('A3: the flags follow the main or the sub model provider', () => {
    test('a NovelAI sub model alone shows both flags, reading off with no note on an absent key', async () => {
        useModels(1, 'gpt4o', 'novelai')
        delete slotBag(1).NAIadventure
        delete slotBag(1).NAIappendName
        await mountPreset(1)
        expect(novelPaths()).toEqual(FLAG_PATHS)
        for (const path of FLAG_PATHS) {
            expect(checkOf(path)?.checked, path).toBe(false)
            expect(partIn(path, 'studio-preset-not-set'), path).toBeNull()
            expect(foreignNote(path), path).toBeNull()
        }
    })

    test('a NovelList sub model alone shows no flag', async () => {
        useModels(1, 'gpt4o', 'novellist')
        await mountPreset(1)
        expect(novelPaths()).toEqual([])
    })
})

describe('A4: the inherited note', () => {
    const naiNote = () => part('studio-preset-nai-inherited')
    const ainNote = () => part('studio-preset-ain-inherited')

    test('an inactive preset without a NovelAI object shows the note until the first edit pins the object', async () => {
        useModels(1, 'novelai', 'gpt4o')
        delete slotBag(1).NAISettings
        await mountPreset(1)
        expect(naiNote()?.textContent).toBe(languageEnglish.studioPresetOobaInherited)
        expect(service.editValue(owner(1), 'presetNaiTopK', 33)).toEqual({ ok: true })
        await settle()
        expect(naiNote()).toBeNull()
        expect(naiOf(slotBag(1)).topK).toBe(33)
        expect(service.undo(owner(1))).toEqual({ ok: true })
        await settle()
        expect(naiNote(), 'the pinned object stays after the undo').toBeNull()
        expect(naiOf(slotBag(1)).topK).toBe(12)
    })

    test('an inactive preset without a NovelList object shows the note until the first edit', async () => {
        useModels(1, 'novellist', 'gpt4o')
        delete slotBag(1).ainconfig
        await mountPreset(1)
        expect(ainNote()?.textContent).toBe(languageEnglish.studioPresetOobaInherited)
        expect(naiNote()).toBeNull()
        expect(service.editValue(owner(1), 'presetAinTopK', 200)).toEqual({ ok: true })
        await settle()
        expect(ainNote()).toBeNull()
        expect(ainOf(slotBag(1)).top_k).toBe(200)
    })

    test('an inactive preset with its own objects and the active preset never show it', async () => {
        useModels(1, 'novelai', 'gpt4o')
        await mountPreset(1)
        expect(naiNote()).toBeNull()
        await unmountAll()
        dbBag().aiModel = 'novelai'
        delete slotBag(0).NAISettings
        await mountPreset(0)
        expect(naiNote()).toBeNull()
    })
})

describe('A9: a foreign value shows its note and is restored exactly (reproducer: fails when the note stays keyed to the working default)', () => {
    test('a null cfg_scale, text row and flag show the foreign note and the undo restores each null', async () => {
        useModels(1, 'novelai', 'gpt4o')
        naiOf(slotBag(1)).cfg_scale = null
        naiOf(slotBag(1)).starter = null
        slotBag(1).NAIadventure = null
        await mountPreset(1)
        for (const path of ['presetNaiCfgScale', 'presetNaiStarter', 'presetNaiAdventure']) {
            expect(foreignNote(path)?.textContent, path).toBe(languageEnglish.studioPresetOobaForeign('null'))
        }
        expect(service.editValue(owner(1), 'presetNaiCfgScale', 2)).toEqual({ ok: true })
        expect(service.editText(owner(1), 'presetNaiStarter', 'x', 'single')).toEqual({ ok: true })
        expect(service.editValue(owner(1), 'presetNaiAdventure', true)).toEqual({ ok: true })
        await settle()
        expect(naiOf(slotBag(1)).cfg_scale).toBe(2)
        expect(naiOf(slotBag(1)).starter).toBe('x')
        expect(slotBag(1).NAIadventure).toBe(true)
        for (let step = 0; step < 3; step++) {
            expect(service.undo(owner(1))).toEqual({ ok: true })
        }
        await settle()
        expect(Object.hasOwn(naiOf(slotBag(1)), 'cfg_scale')).toBe(true)
        expect(naiOf(slotBag(1)).cfg_scale).toBeNull()
        expect(naiOf(slotBag(1)).starter).toBeNull()
        expect(Object.hasOwn(slotBag(1), 'NAIadventure')).toBe(true)
        expect(slotBag(1).NAIadventure).toBeNull()
    })

    test('an absent read-default leaf shows no note on an inactive preset with its own object', async () => {
        useModels(1, 'novelai', 'gpt4o')
        delete naiOf(slotBag(1)).cfg_scale
        await mountPreset(1)
        expect(foreignNote('presetNaiCfgScale')).toBeNull()
        expect(partIn('presetNaiCfgScale', 'studio-preset-ooba-leaf-not-set')).toBeNull()
        expect(partIn('presetNaiCfgScale', 'studio-preset-ooba-unsaved')).toBeNull()
    })
})

describe('F-d1: an undo opens the collapsed provider section for a NovelAI row (reproducer: fails when the paths are missing from the provider section table)', () => {
    test('the section opens and the part takes focus', async () => {
        useModels(1, 'novelai', 'gpt4o')
        await mountPreset(1)
        const key = owner(1)
        expect(service.editValue(key, 'presetNaiTopK', 33)).toEqual({ ok: true })
        await settle()
        expect(field('presetNaiTopK')).not.toBeNull()
        sectionToggle('provider')!.click()
        flushSync()
        expect(field('presetNaiTopK')).toBeNull()
        const before = readOwnerFields(key)
        expect(service.undo(key)).toEqual({ ok: true })
        await placeFocusAfterHistory(before, readOwnerFields(key), () => document.body, () => null)
        expect(sectionToggle('provider')!.getAttribute('aria-expanded')).toBe('true')
        expect(document.activeElement).toBe(field('presetNaiTopK'))
    })
})
