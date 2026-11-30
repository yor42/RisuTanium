// @vitest-environment jsdom
/**
 * The separate-parameter sub-block of the preset advanced form (#706 stage f) over the real history service on the memory doubles,
 * the real preset adapter, the real `changeToPreset`, the real picker and the real English `language`: which mode rows, own-task
 * groups, `overrides` group and by-model note it shows over the same matrix the classic section is recorded on (S-m1 against
 * the F0 golden), what a click on the shown mode does (S-m16: nothing; the classic arm is the click golden), the mode step and its
 * exact undo, the lock row and notes (S-g), the number display of a stored `null` (Q4), the foreign-value note, the not-used notes
 * of MC-6010 (N-1), and import and export of one task's block (S-m8, MC-6012).
 * MOCKED: the page store, the horde model fetch, the model data store, the platform and plugin modules, `downloadFile` (a spy) and
 * the file picker `selectSingleFile` (answers the bytes each test sets).
 * Mutants each test kills: M-s16 (value rows shown while same), M-s17 (overrides rows shown while the flag is off), M-s32 (a click
 * on the shown mode runs the helper), M-f5 (a null scaled slider shown off), M-f7 (the not-used key set), M-f8 (the overrides note
 * repeated per row or removed), M-s15 (import changes the mode or flag), M-s5 (an unknown key accepted).
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    marks: 0,
    selection: { selId: 0 },
    quick: { open: true },
    confirm: vi.fn<(text: string) => Promise<boolean>>(),
    download: vi.fn<(name: string, data: unknown) => Promise<boolean>>(),
    pick: vi.fn<(ext: string[]) => Promise<{ name: string; data: Uint8Array } | null>>(),
}))

vi.mock('src/ts/globalApi.svelte', () => ({
    getSaveMarkCount: () => h.marks,
    getFileSrc: async (path: string, use: string) => `blob:${use}:${path}`,
    readImage: () => Promise.resolve(undefined),
    saveAsset: vi.fn(),
    downloadFile: h.download,
    fetchNative: vi.fn(),
    globalFetch: vi.fn(),
    aiWatermarkingLawApplies: () => false,
}))
vi.mock('src/ts/util', async (importOriginal) => ({ ...(await importOriginal<typeof import('src/ts/util')>()), selectSingleFile: h.pick }))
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
vi.mock('src/ts/alert', async (importOriginal) => ({ ...(await importOriginal<typeof import('src/ts/alert')>()), alertConfirm: h.confirm }))
vi.mock('src/ts/horde/getModels', () => ({ getHordeModels: vi.fn(async () => []) }))
vi.mock('src/ts/model/modelData/modelDataStore', () => ({ startModelData: vi.fn(), refreshModelDataNow: vi.fn(), refreshAllNow: vi.fn(async () => {}) }))
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('src/ts/plugins/plugins.svelte', async () => {
    const { writable } = await import('svelte/store')
    return { customProviderStore: writable([]), pluginV2: { providerOptions: new Map(), providers: new Map() } }
})
vi.mock('src/ts/plugins/apiV3/v3.svelte', () => ({ customV3ProviderMetaStore: [] }))

import { DBState } from 'src/ts/stores.svelte'
import { languageEnglish } from 'src/lang/en'
import { resetAddedModelsForTests } from 'src/ts/model/modelData/addedModels.svelte'
import { resetModelDataForTests } from 'src/ts/model/modelData/modelDataService.svelte'
import { setTaskMode } from 'src/ts/storage/taskParameterModes'
import { createSaveAck, type SaveAck, type SaveAckDeps } from 'src/ts/studio/edit/saveAck.svelte'
import { presetOwnerKey } from 'src/ts/studio/edit/presetTarget'
import { presetNamed, seedPresetDb } from 'src/ts/studio/edit/tests/presetFixture.test-helpers'
import { createMacroIndex } from 'src/ts/studio/longText/macroIndex'
import { setMacroIndexForTests } from 'src/ts/studio/longText/macroIndexService'
import { resetStudioScreenForTests, studioScreen } from 'src/ts/studio/studioScreen.svelte'
import { F2_CLICK_GOLDEN, F2_GOLDEN, f2Cells, f2ClickCells, f2ClickDatabase, f2Database, type F2Observation } from 'src/lib/Others/separateParamsMatrix.test-helpers'
import { createOwnerHistoryService, type OwnerHistoryService } from '../../ts/studio/history/ownerHistory.svelte'
import { resetStudioHistoryAccessorForTests, setStudioHistoryServiceForTests, setStudioVisitAckForTests } from '../../ts/studio/history/studioHistoryService.svelte'
import { createFakeClock, drainMicrotasks, type FakeClock } from '../../ts/studio/history/tests/historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from '../../ts/studio/history/tests/studioStoreDoubles'
import StudioPresetAdvancedForm from './StudioPresetAdvancedForm.svelte'

const dbBag = (): Record<string, unknown> => DBState.db as unknown as Record<string, unknown>
const slotBag = (index: number): Record<string, unknown> => DBState.db.botPresets[index] as unknown as Record<string, unknown>
const container = (): Record<string, unknown> => dbBag().seperateParameters as Record<string, unknown>
const slotContainer = (index: number): Record<string, unknown> => slotBag(index).seperateParameters as Record<string, unknown>
const plain = (value: unknown): string => JSON.stringify(value)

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
}

async function mountPreset(index: number): Promise<HTMLElement> {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const app = mount(StudioPresetAdvancedForm, { target: host, props: { presetId: ids[index] } })
    mounted.push({ app, host })
    flushSync()
    await settle()
    return host
}

async function unmountAll(): Promise<void> {
    for (const entry of mounted.splice(0)) {
        await unmount(entry.app)
        entry.host.remove()
    }
}

const FIVE = (): Record<string, unknown> => ({ memory: {}, emotion: {}, translate: {}, otherAx: {}, overrides: {} })
const MEMORY_OWN = { memory: 'own', emotion: 'same', translate: 'same', otherAx: 'same' }

// Preset 0 is active on an OpenAI model, with the five empty blocks and no modes; presets 1 and 2 are inactive.
function seed(): void {
    ids = seedPresetDb([presetNamed('A', 'a=A'), presetNamed('B', 'b=B'), presetNamed('C', 'c=C')], 0, 'a=A')
    dbBag().showUnrecommended = false
    dbBag().aiModel = 'gpt4o'
    dbBag().subModel = 'gpt4o'
    dbBag().dynamicModelRegistry = true
    dbBag().customModels = []
    dbBag().seperateParameters = FIVE()
    dbBag().seperateParametersEnabled = false
    dbBag().seperateParametersByModel = false
    dbBag().temperature = 70
    dbBag().top_k = 40
    dbBag().thinkingTokens = null
}

const part = (name: string) => document.querySelector<HTMLElement>(`[data-part="${name}"]`)
const owner = (index: number) => presetOwnerKey(ids[index])
const rowOf = (path: string) => document.querySelector<HTMLElement>(`[data-section="provider"] [data-path="${path}"]`)
const purposeGroup = (purpose: string) => document.querySelector<HTMLElement>(`[data-part="studio-preset-sep-purpose"][data-purpose="${purpose}"]`)
const modeGroup = (purpose: string) => document.querySelector<HTMLElement>(`[data-part="studio-preset-sep-mode"][data-purpose="${purpose}"]`)
const notesIn = (element: Element | null) => [...(element?.querySelectorAll('[data-part="studio-preset-not-used"]') ?? [])]
const lockRow = () => document.querySelector<HTMLElement>('[data-part="studio-preset-lock"][data-lock="separateParameters"]')
const lockNote = () => lockRow()?.querySelector<HTMLElement>('[data-part="studio-preset-lock-note"]') ?? null

function activeOf(group: Element): string {
    const button = [...group.querySelectorAll('button')].find((candidate) => candidate.classList.contains('segmented-btn-active'))
    return button?.textContent?.trim() ?? ''
}

function segment(group: Element | null, label: string): HTMLButtonElement {
    const button = [...(group?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find((candidate) => candidate.textContent?.trim() === label)
    if (!button) throw new Error('no segment ' + label)
    return button
}

function click(element: HTMLElement | null | undefined): void {
    expect(element, 'the control exists').toBeTruthy()
    element?.click()
    flushSync()
}

function pickSelect(select: HTMLSelectElement, value: string): void {
    select.value = value
    select.dispatchEvent(new Event('change', { bubbles: true }))
    flushSync()
}

function file(text: string): { name: string; data: Uint8Array } {
    return { name: 'parameters.json', data: new TextEncoder().encode(text) }
}

// Memory is own with this block and the flag agrees, so the rows of the block show for the active preset.
function ownMemory(block: Record<string, unknown>, target: Record<string, unknown> = dbBag()): void {
    target.seperateParameters = { ...FIVE(), memory: block, taskModes: MEMORY_OWN }
    target.seperateParametersEnabled = true
}

beforeEach(() => {
    h.marks = 0
    h.confirm.mockReset()
    h.confirm.mockResolvedValue(true)
    h.download.mockReset()
    h.download.mockResolvedValue(true)
    h.pick.mockReset()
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

describe('S-m1: the Studio section shows what the classic section is recorded to show', () => {
    test('over the task, stored mode, block, flag and by-model matrix the mode rows, active modes, own-task groups and by-model note equal the F0 golden', async () => {
        const host = await mountPreset(0)
        const recorded: Record<string, F2Observation> = {}
        for (const cell of f2Cells()) {
            Object.assign(dbBag(), f2Database(cell))
            flushSync()
            const modes = [...document.querySelectorAll('[data-part="studio-preset-sep-mode"]')]
            recorded[cell.name] = {
                groups: modes.map((group) => group.getAttribute('aria-label') ?? ''),
                active: modes.map(activeOf),
                editors: [...document.querySelectorAll('[data-part="studio-preset-sep-purpose"]')].map((group) => group.getAttribute('data-purpose') ?? ''),
                byModelNote: (host.textContent ?? '').includes(languageEnglish.taskParamModes.byModelNote),
            }
        }
        expect(Object.keys(F2_GOLDEN).length).toBeGreaterThan(0)
        expect(recorded).toEqual(F2_GOLDEN)
    }, 120_000)

    test('the overrides group is the flag\'s rows only: absent while the flag is off, shown (even for an absent map) while it is on', async () => {
        await mountPreset(0)
        expect(purposeGroup('overrides')).toBeNull()
        dbBag().seperateParametersEnabled = true
        flushSync()
        expect(purposeGroup('overrides')).not.toBeNull()
        expect(purposeGroup('overrides')?.getAttribute('aria-label')).toBe('overrides')
        delete container().overrides
        flushSync()
        expect(purposeGroup('overrides')).not.toBeNull()
        container().overrides = 'x'
        flushSync()
        expect(purposeGroup('overrides')).toBeNull()
    })
})

describe('S-m16: a click on the mode the row already shows writes and records nothing', () => {
    test('over the click matrix the Studio click leaves flag, modes and block as they were and adds no step, where the classic click replaced the modes', async () => {
        await mountPreset(0)
        for (const cell of f2ClickCells()) {
            Object.assign(dbBag(), f2ClickDatabase(cell))
            flushSync()
            const group = modeGroup(cell.task)
            expect(group, cell.name).not.toBeNull()
            expect(activeOf(group as Element), cell.name).toBe(F2_CLICK_GOLDEN[cell.name].shownBefore)
            const before = { container: container(), modes: container().taskModes, block: container()[cell.task], text: plain(container()), flag: dbBag().seperateParametersEnabled }
            click(segment(group, activeOf(group as Element)))
            expect(container(), cell.name).toBe(before.container)
            expect(container().taskModes, cell.name).toBe(before.modes)
            expect(container()[cell.task], cell.name).toBe(before.block)
            expect(plain(container()), cell.name).toBe(before.text)
            expect(dbBag().seperateParametersEnabled, cell.name).toBe(before.flag)
            expect(F2_CLICK_GOLDEN[cell.name].modesReplaced, cell.name).toBe(true)
        }
        expect(service.view(owner(0)).done).toHaveLength(0)
    }, 120_000)
})

describe('the mode step and the own-task rows', () => {
    test('setting a task to Own is one step equal to setTaskMode on a clone, shows the task rows, and undo restores the record exactly', async () => {
        await mountPreset(0)
        const before = plain({ container: container(), flag: dbBag().seperateParametersEnabled })
        const clone = JSON.parse(plain(dbBag())) as Record<string, unknown>
        setTaskMode(clone as never, 'memory', 'own', { copyIntoEmpty: 'working' })
        expect(purposeGroup('memory')).toBeNull()
        click(segment(modeGroup('memory'), languageEnglish.taskParamModes.own))
        expect(plain(container())).toBe(plain(clone.seperateParameters))
        expect(dbBag().seperateParametersEnabled).toBe(true)
        expect(service.view(owner(0)).done).toHaveLength(1)
        expect(purposeGroup('memory')).not.toBeNull()
        expect(activeOf(modeGroup('memory') as Element)).toBe(languageEnglish.taskParamModes.own)
        expect(service.undo(owner(0))).toEqual({ ok: true })
        flushSync()
        expect(plain({ container: container(), flag: dbBag().seperateParametersEnabled })).toBe(before)
        expect(purposeGroup('memory')).toBeNull()
    })

    test('an inactive preset\'s mode step lands in the slot and leaves the working settings', async () => {
        slotBag(1).seperateParameters = FIVE()
        slotBag(1).seperateParametersEnabled = false
        await mountPreset(1)
        const working = plain({ container: container(), flag: dbBag().seperateParametersEnabled })
        click(segment(modeGroup('emotion'), languageEnglish.taskParamModes.own))
        expect((slotContainer(1).taskModes as Record<string, unknown>).emotion).toBe('own')
        expect(slotBag(1).seperateParametersEnabled).toBe(true)
        expect(plain({ container: container(), flag: dbBag().seperateParametersEnabled })).toBe(working)
        expect(service.view(owner(1)).done).toHaveLength(1)
    })

    test('a task that is not Own has no rows, no export and no import, and the by-model note follows the global switch', async () => {
        await mountPreset(0)
        expect(document.querySelectorAll('[data-part="studio-preset-sep-purpose"]')).toHaveLength(0)
        expect(part('studio-preset-sep-export')).toBeNull()
        expect(part('studio-preset-sep-import')).toBeNull()
        expect(part('studio-preset-sep-by-model')).toBeNull()
        dbBag().seperateParametersByModel = true
        flushSync()
        expect(part('studio-preset-sep-by-model')?.textContent).toBe(languageEnglish.taskParamModes.byModelNote)
    })
})

describe('S-g: the lock row and its notes', () => {
    test('the row sits in the provider section; the note shows only while locked, with the active text for the active preset and the inactive text for another', async () => {
        await mountPreset(0)
        expect(lockRow()?.closest('[data-section]')?.getAttribute('data-section')).toBe('provider')
        expect(lockNote()).toBeNull()
        dbBag().disableSeperateParameterChangeOnPresetChange = true
        flushSync()
        expect(lockNote()?.textContent).toBe(languageEnglish.presetLockNoteActive)
        await unmountAll()
        await mountPreset(1)
        expect(lockNote()?.textContent).toBe(languageEnglish.presetLockNoteInactive)
    })

    test('a locked inactive preset is still edited in its slot and the working container is not touched', async () => {
        dbBag().disableSeperateParameterChangeOnPresetChange = true
        ownMemory({}, slotBag(1))
        await mountPreset(1)
        const working = plain(container())
        const select = rowOf('presetSepParamMemoryThinkingType')?.querySelector('select')
        expect(select).toBeTruthy()
        pickSelect(select as HTMLSelectElement, 'budget')
        expect((slotContainer(1).memory as Record<string, unknown>).thinking_type).toBe('budget')
        expect(plain(container())).toBe(working)
    })
})

describe('Q4: how a stored number reads on its slider, and the foreign-value note', () => {
    const slider = (path: string) => rowOf(path)?.querySelector<HTMLElement>('[role="slider"]') ?? null
    const checked = (path: string) => rowOf(path)?.querySelector<HTMLInputElement>('input[type="checkbox"]')?.checked

    test('a null scaled key is on at 0, a null unscaled key and -1000 and an absent key are off', async () => {
        ownMemory({ temperature: null, top_p: null, top_k: -1000, min_p: 0.5 })
        await mountPreset(0)
        expect(slider('presetSepParamMemoryTemperature')?.getAttribute('aria-valuenow')).toBe('0')
        expect(checked('presetSepParamMemoryTemperature')).toBe(true)
        for (const path of ['presetSepParamMemoryTopP', 'presetSepParamMemoryTopK', 'presetSepParamMemoryRepetitionPenalty']) {
            expect(slider(path)?.getAttribute('aria-valuetext'), path).toBe(languageEnglish.optOff)
            expect(checked(path), path).toBe(false)
        }
        expect(slider('presetSepParamMemoryMinP')?.getAttribute('aria-valuenow')).toBe('0.5')
        expect(checked('presetSepParamMemoryMinP')).toBe(true)
        expect(rowOf('presetSepParamMemoryTemperature')?.querySelector('[data-part="studio-field-note"]')).toBeNull()
    })

    test('a value of another type shows the foreign note, and a change replaces it as one step that undo puts back', async () => {
        ownMemory({ top_k: 'x', thinking_type: 5 })
        await mountPreset(0)
        expect(rowOf('presetSepParamMemoryTopK')?.querySelector('[data-part="studio-field-note"]')?.textContent).toBe(languageEnglish.studioModAdvValueForeign('"x"'))
        expect(rowOf('presetSepParamMemoryThinkingType')?.querySelector('[data-part="studio-field-note"]')?.textContent).toBe(languageEnglish.studioModAdvValueForeign('5'))
        pickSelect(rowOf('presetSepParamMemoryThinkingType')?.querySelector('select') as HTMLSelectElement, 'off')
        expect((container().memory as Record<string, unknown>).thinking_type).toBe('off')
        expect(rowOf('presetSepParamMemoryThinkingType')?.querySelector('[data-part="studio-field-note"]')).toBeNull()
        expect(service.undo(owner(0))).toEqual({ ok: true })
        flushSync()
        expect((container().memory as Record<string, unknown>).thinking_type).toBe(5)
    })

    test('switching a slider off writes -1000 and undo restores the absent key exactly (S-c)', async () => {
        ownMemory({ top_k: 20 })
        await mountPreset(0)
        click(rowOf('presetSepParamMemoryTopK')?.querySelector('input[type="checkbox"]'))
        expect((container().memory as Record<string, unknown>).top_k).toBe(-1000)
        expect(service.undo(owner(0))).toEqual({ ok: true })
        flushSync()
        expect(plain(container().memory)).toBe(plain({ top_k: 20 }))
    })
})

describe('N-1 (MC-6010): the rows no request reads carry the not-used note', () => {
    test('the four thinking selects of an own task carry it inside their wrapper and no other row does', async () => {
        ownMemory({ temperature: 1, thinking_type: 'adaptive', deepseek_thinking_type: 'enabled' })
        await mountPreset(0)
        for (const key of ['ThinkingType', 'AdaptiveThinkingEffort', 'DeepseekThinkingType', 'DeepseekReasoningEffort']) {
            const row = rowOf(`presetSepParamMemory${key}`)
            expect(row, key).not.toBeNull()
            expect(notesIn(row), key).toHaveLength(1)
        }
        expect(notesIn(rowOf('presetSepParamMemoryTemperature'))).toHaveLength(0)
        expect(notesIn(rowOf('presetSepParamMemoryTopK'))).toHaveLength(0)
    })

    test('the thinking tokens row carries no note', async () => {
        ownMemory({ thinking_type: 'budget', thinking_tokens: 1000 })
        await mountPreset(0)
        expect(rowOf('presetSepParamMemoryThinkingTokens')).not.toBeNull()
        expect(notesIn(rowOf('presetSepParamMemoryThinkingTokens'))).toHaveLength(0)
        expect(notesIn(rowOf('presetSepParamMemoryThinkingType'))).toHaveLength(1)
    })

    test('with the flag on the overrides group shows exactly one note at its top and its rows none', async () => {
        dbBag().seperateParametersEnabled = true
        container().overrides = { thinking_type: 'adaptive' }
        await mountPreset(0)
        const group = purposeGroup('overrides')
        expect(group).not.toBeNull()
        expect(notesIn(group)).toHaveLength(1)
        expect(notesIn(group)[0].getAttribute('role')).toBe('status')
        expect(notesIn(group)[0].closest('[data-path]')).toBeNull()
        expect(group?.querySelectorAll('[data-path]').length).toBeGreaterThan(0)
    })

    test('a change on a noted row lands one step that undo reverts', async () => {
        ownMemory({ thinking_type: 'off' })
        await mountPreset(0)
        pickSelect(rowOf('presetSepParamMemoryThinkingType')?.querySelector('select') as HTMLSelectElement, 'adaptive')
        expect(service.view(owner(0)).done).toHaveLength(1)
        expect((container().memory as Record<string, unknown>).thinking_type).toBe('adaptive')
        expect(service.undo(owner(0))).toEqual({ ok: true })
        flushSync()
        expect(plain(container().memory)).toBe(plain({ thinking_type: 'off' }))
    })
})

describe('S-m8 (MC-6012): export and import of one task\'s block', () => {
    test('import and export are offered inside an own task and never for overrides', async () => {
        ownMemory({ top_k: 3 })
        container().overrides = {}
        dbBag().seperateParametersEnabled = true
        await mountPreset(0)
        expect(purposeGroup('memory')?.querySelector('[data-part="studio-preset-sep-import"]')).not.toBeNull()
        expect(purposeGroup('memory')?.querySelector('[data-part="studio-preset-sep-export"]')).not.toBeNull()
        expect(purposeGroup('overrides')).not.toBeNull()
        expect(purposeGroup('overrides')?.querySelector('[data-part="studio-preset-sep-import"]')).toBeNull()
        expect(purposeGroup('overrides')?.querySelector('[data-part="studio-preset-sep-export"]')).toBeNull()
    })

    test('export writes parameters-<timestamp>.json holding the block only', async () => {
        ownMemory({ top_k: 3, temperature: null })
        await mountPreset(0)
        click(part('studio-preset-sep-export'))
        expect(h.download).toHaveBeenCalledTimes(1)
        const [name, text] = h.download.mock.calls[0]
        expect(name).toMatch(/^parameters-\d+\.json$/)
        expect(text).toBe(JSON.stringify({ top_k: 3, temperature: null }, null, 2))
    })

    test('an import replaces the block\'s rows as one step, keeps the mode, the flag and the stored non-row keys, and undo restores them', async () => {
        ownMemory({ temperature: 50, top_k: 3, outputImageModal: false })
        await mountPreset(0)
        const modes = plain(container().taskModes)
        h.pick.mockResolvedValue(file(plain({ top_k: 7, thinking_tokens: null, outputImageModal: true })))
        click(part('studio-preset-sep-import'))
        await settle()
        expect(h.pick).toHaveBeenCalledWith(['json'])
        expect(plain(container().memory)).toBe(plain({ top_k: 7, outputImageModal: false, thinking_tokens: null }))
        expect(plain(container().taskModes)).toBe(modes)
        expect(dbBag().seperateParametersEnabled).toBe(true)
        expect(service.view(owner(0)).done).toHaveLength(1)
        expect(part('studio-preset-sep-import-invalid')).toBeNull()
        expect(service.undo(owner(0))).toEqual({ ok: true })
        flushSync()
        expect(plain(container().memory)).toBe(plain({ temperature: 50, top_k: 3, outputImageModal: false }))
    })

    test('a file that is not a set of parameters is refused whole: the note shows, nothing is written and no step is recorded', async () => {
        ownMemory({ top_k: 3 })
        await mountPreset(0)
        const before = plain({ container: container(), flag: dbBag().seperateParametersEnabled })
        for (const text of ['not json', '[]', plain({ taskModes: MEMORY_OWN }), plain({ top_k: '5' }), plain({ thinking_type: null }), plain({ foo: 1 })]) {
            h.pick.mockResolvedValue(file(text))
            click(part('studio-preset-sep-import'))
            await settle()
            expect(part('studio-preset-sep-import-invalid')?.textContent, text).toBe(languageEnglish.studioPresetSepParamsImportInvalid)
            expect(plain({ container: container(), flag: dbBag().seperateParametersEnabled }), text).toBe(before)
        }
        expect(service.view(owner(0)).done).toHaveLength(0)
    })

    test('a cancelled pick writes nothing and an import whose values equal the block records nothing', async () => {
        ownMemory({ top_k: 3 })
        await mountPreset(0)
        h.pick.mockResolvedValue(null)
        click(part('studio-preset-sep-import'))
        await settle()
        h.pick.mockResolvedValue(file(plain({ top_k: 3 })))
        click(part('studio-preset-sep-import'))
        await settle()
        expect(service.view(owner(0)).done).toHaveLength(0)
        expect(part('studio-preset-sep-import-invalid')).toBeNull()
    })
})

describe('C-1: the provider group no longer links to the classic editor', () => {
    test('the Settings sentence shows in the model section and no classic link remains in the provider group', async () => {
        await mountPreset(0)
        expect(part('studio-preset-provider-settings')?.textContent).toBe(languageEnglish.studioPresetProviderSettings)
        expect(part('studio-preset-provider-classic')).toBeNull()
        expect(part('studio-preset-provider-classic-button')).toBeNull()
    })
})
