// @vitest-environment jsdom
// The History panel on a preset owner through the real screen state, the real history service, the real history model and the
// real preset adapter over a real `$state` database, in real English: a separate-parameter step is named with its composed label
// (L-1: "Temperature (Long Term Memory)", "Separate Parameters", the overrides qualifier), and a revert that left a mode step
// whole says `studioHistoryRevertModeSkipped` and never the pair note, on a result that landed other steps (P-1 landed arm) and
// on a result that is net nothing (P-1 net-nothing arm; kills M-f4 and M-f6).
// Mutants each test kills: M-f9 (stepText keeps `language[fieldLabelKey]`), M-f6 (the panel ignores `modeSkipped`), M-f4 (the
// service drops `modeSkipped` from the net-nothing result).
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({ marks: 0 }))

vi.mock('src/ts/globalApi.svelte', () => ({
    getSaveMarkCount: () => h.marks,
    downloadFile: vi.fn(),
    saveAsset: vi.fn(),
    readImage: vi.fn(),
}))

vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    // The reactive state lives inside the factory: a module-level const would not be initialised yet when an imported module reads it.
    const db = $state({ db: {} as Record<string, unknown> })
    const selection = $state({ selId: 0 })
    const quickSettings = $state({ open: true })
    const stores = {
        MobileGUI: writable(false),
        settingsOpen: writable(false),
        ReloadGUIPointer: writable(0),
        CharConfigSubMenu: writable(0),
        SettingsMenuIndex: writable(-1),
        botMakerMode: writable(false),
        sideBarStore: writable(false),
        frozenSaveKeysStore: writable([]),
        selectedCharID: writable(-1),
        clearCharEmotionCache: () => {},
    }
    return {
        ...stores,
        DBState: db,
        selIdState: selection,
        QuickSettings: quickSettings,
    }
})
vi.mock('src/ts/chatShell/shellSwitch.svelte', () => ({ shellEligible: () => false }))
vi.mock('src/ts/process/moduleRefList', () => ({ moduleListOf: () => [] }))
vi.mock('src/ts/alertPrompts', () => ({ pageCovered: () => false }))
vi.mock('src/ts/alertBack', () => ({ closeDialogForBack: vi.fn() }))
vi.mock('src/ts/caughtErrors', () => ({ recordCaughtError: vi.fn() }))
vi.mock('src/ts/alert', () => ({ alertError: vi.fn(), alertSelect: vi.fn() }))
// The real English texts.
vi.mock('src/lang', async () => {
    const english = await import('src/lang/en')
    return { language: english.languageEnglish }
})

import { languageEnglish } from 'src/lang/en'
import { DBState, selIdState } from 'src/ts/stores.svelte'
import { resetBackHandlersForTests } from 'src/ts/backHandlers'
import { presetFromWorkingSettings, type Database } from 'src/ts/storage/database.svelte'
import type { JsonValue } from 'src/ts/storage/blockFrame'
import { BLOCK_PARAMETERS, setTaskMode, type MainValueFields, type TaskKey, type TaskModeRecord } from 'src/ts/storage/taskParameterModes'
import { PRESET_FIELDS, PRESET_SEP_MODES_PATH, type PresetFieldPath } from 'src/ts/studio/edit/presetFields'
import { presetModeRecord, presetOwnerKey } from 'src/ts/studio/edit/presetTarget'
import { presetNamed, seedPresetDb } from 'src/ts/studio/edit/tests/presetFixture.test-helpers'
import type { EditBuildResult } from 'src/ts/studio/edit/studioSetters'
import type { SessionTarget } from 'src/ts/studio/edit/sessionAdapters'
import { ownerKeyOf } from 'src/ts/studio/ownerModel'
import { resetStudioScreenForTests, setStudioHistoryOpen, setStudioSelection, studioScreen } from 'src/ts/studio/studioScreen.svelte'
import { setStudioEnabled } from 'src/ts/studio/studioSwitch.svelte'
import { createOwnerHistoryService, type OwnerHistoryService } from '../../ts/studio/history/ownerHistory.svelte'
import type { FieldValue, LiveReader, Op, WriteOp } from '../../ts/studio/history/historyModel'
import type { OwnerKey } from '../../ts/studio/history/ownerPhase'
import { resetStudioHistoryAccessorForTests, setStudioHistoryServiceForTests } from '../../ts/studio/history/studioHistoryService.svelte'
import { createFakeClock, drainMicrotasks, type FakeClock } from '../../ts/studio/history/tests/historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from '../../ts/studio/history/tests/studioStoreDoubles'
import StudioHistoryPanel from './StudioHistoryPanel.svelte'

const PAIR = PRESET_SEP_MODES_PATH
const TEMPERATURE = 'presetTemperature' as const

const dbBag = (): Record<string, unknown> => DBState.db as unknown as Record<string, unknown>
const slotBag = (index: number): Record<string, unknown> => DBState.db.botPresets[index] as unknown as Record<string, unknown>
const FIVE = (): Record<string, unknown> => ({ memory: {}, emotion: {}, translate: {}, otherAx: {}, overrides: {} })

function rowPath(purpose: string, key: string): PresetFieldPath {
    const found = (Object.entries(PRESET_FIELDS) as [PresetFieldPath, (typeof PRESET_FIELDS)[PresetFieldPath]][]).find(([, spec]) => spec.subContainer === purpose && spec.key === key)
    if (found === undefined) {
        throw new Error(`no row for ${purpose}.${key}`)
    }
    return found[0]
}

let mounted: { app: ReturnType<typeof mount>; host: HTMLElement }[] = []
let service: OwnerHistoryService
let clock: FakeClock
let ids: string[]
let key: OwnerKey

beforeEach(async () => {
    h.marks = 0
    resetBackHandlersForTests()
    resetStudioScreenForTests()
    selIdState.selId = -1
    setStudioEnabled(true)
    vi.stubGlobal('ResizeObserver', class { observe(): void {} disconnect(): void {} })
    ids = seedPresetDb([presetNamed('A', 'a'), presetNamed('B', 'b')], 0, 'a')
    dbBag().seperateParameters = FIVE()
    dbBag().seperateParametersEnabled = false
    dbBag().thinkingTokens = null
    DBState.db.botPresets[1] = { ...presetFromWorkingSettings(DBState.db as unknown as Database, 'P1', ''), id: ids[1] }
    key = presetOwnerKey(ids[1])
    clock = createFakeClock(1000)
    service = createOwnerHistoryService({
        store: createMemoryStudioStore({ pageSession: 'p1' }),
        claim: createClaimDouble(),
        clock,
        pageSession: 'p1',
        getVisitId: () => 'v1',
        getMarkCount: () => h.marks,
        registerLeaveFlush: () => () => {},
        openModuleId: () => null,
    })
    setStudioHistoryServiceForTests(service)
    studioScreen.chaId = 'A'
    studioScreen.visitId = 'v1'
    studioScreen.open = true
    setStudioSelection(ownerKeyOf('preset', '1'), null, null)
    setStudioHistoryOpen(true)
})

afterEach(async () => {
    for (const entry of mounted.splice(0)) {
        await unmount(entry.app)
        entry.host.remove()
    }
    resetStudioHistoryAccessorForTests()
    resetStudioScreenForTests()
    vi.unstubAllGlobals()
})

async function settle(): Promise<void> {
    await drainMicrotasks()
    flushSync()
}

async function mountPanel(): Promise<void> {
    const host = document.createElement('div')
    document.body.appendChild(host)
    mounted.push({ app: mount(StudioHistoryPanel, { target: host, props: {} }), host })
    flushSync()
    await service.whenReady(key)
    await settle()
}

const parts = (name: string) => Array.from(document.querySelectorAll<HTMLElement>(`[data-part="${name}"]`))
const stepTexts = (): (string | undefined)[] => parts('studio-history-step').map((row) => row.querySelector('span')?.textContent?.trim())
const message = (): string | null => parts('studio-history-message')[0]?.textContent?.trim() ?? null

async function revertTo(stepId: string): Promise<void> {
    const row = parts('studio-history-step').find((entry) => entry.dataset.stepId === stepId)
    const button = row?.querySelector<HTMLButtonElement>('[data-part="studio-history-revert"]')
    if (!button) {
        throw new Error('no revert button')
    }
    button.click()
    flushSync()
    await settle()
    await settle()
}

// The mode step Studio builds (the copies in classic order, then the one pair op), run inside the entry.
function modeStepBuilder(task: TaskKey, mode: 'own' | 'same') {
    return (live: LiveReader, target: SessionTarget): EditBuildResult => {
        const found = presetModeRecord(target.id)
        if (found === null) {
            return { ok: false, reason: 'precondition' }
        }
        const { record, source } = found
        const priorBlock = (record.seperateParameters as unknown as Record<string, Record<string, unknown> | undefined>)[task]
        const wasEmpty = priorBlock === undefined || Object.keys(priorBlock).length === 0
        const priorPair = live.field(PAIR)
        setTaskMode(record, task, mode, { copyIntoEmpty: source })
        const block = (record.seperateParameters as unknown as Record<string, Record<string, number | null>>)[task]
        const ops: Op[] = []
        if (mode === 'own' && wasEmpty) {
            for (const blockKey of BLOCK_PARAMETERS) {
                if (Object.hasOwn(block, blockKey)) {
                    const value = block[blockKey]
                    const after: FieldValue = value === null ? { had: 'foreign', value: null } : { had: true, value }
                    ops.push({ op: 'set', path: rowPath(task, blockKey), before: live.field(rowPath(task, blockKey)), after })
                }
            }
        }
        const pairAfter: FieldValue = { had: 'foreign', value: { taskModes: record.seperateParameters.taskModes as unknown as JsonValue, flag: record.seperateParametersEnabled } }
        ops.push({ op: 'set', path: PAIR, before: priorPair, after: pairAfter })
        const writes: WriteOp[] = ops.map((op) => (op.op === 'set' ? { op: 'set', path: op.path, value: op.after } : { op: 'listRemove', index: 0 }))
        return { ok: true, label: { kind: 'field', field: PAIR }, ops, writes, coalesceKey: null, pageFm: null }
    }
}

const step = (path: PresetFieldPath | typeof TEMPERATURE, value: number) => {
    const result = service.editField(key, path, value, { coalesceKey: null })
    service.closeOpenStep(key)
    clock.tick(10)
    return result
}

// Classic's own writer on the slot, as an outside edit: it changes the pair the mode step set.
function outsideToggle(): void {
    setTaskMode(slotBag(1) as unknown as TaskModeRecord & MainValueFields, 'emotion', 'own')
}

describe('L-1: separate-parameter steps are named with the composed label', () => {
    test('a value row, a mode step and an overrides row read as labels in real English', async () => {
        expect(step(rowPath('memory', 'temperature'), 50)).toEqual({ ok: true })
        expect(service.sessionEdit(key, modeStepBuilder('emotion', 'own'))).toEqual({ ok: true })
        expect(step(rowPath('overrides', 'temperature'), 20)).toEqual({ ok: true })
        await mountPanel()
        expect(stepTexts()).toEqual(['Temperature (overrides)', 'Separate Parameters', 'Temperature (Long Term Memory)'])
        // The composed text is not the bare key text that `language[fieldLabelKey(path)]` would give (M-f9).
        expect(stepTexts()).not.toContain(languageEnglish.temperature)
    })

    test('a preset row that has no qualifier keeps its plain label', async () => {
        expect(step(TEMPERATURE, 12)).toEqual({ ok: true })
        await mountPanel()
        expect(stepTexts()).toEqual([languageEnglish.temperature])
    })
})

describe('P-1: the panel says the mode step was left whole', () => {
    // anchor (a row edit), the mode step, then later steps; an outside toggle changes the pair after the mode step.
    function arrange(later: () => void): string {
        expect(step(TEMPERATURE, 11)).toEqual({ ok: true })
        const anchor = service.view(key).done[0].id
        expect(service.sessionEdit(key, modeStepBuilder('memory', 'own'))).toEqual({ ok: true })
        later()
        outsideToggle()
        return anchor
    }

    test('landed arm: another step is reverted, the mode step stays, and the panel shows only the mode note (M-f6)', async () => {
        const anchor = arrange(() => {
            expect(step(TEMPERATURE, 99)).toEqual({ ok: true })
        })
        await mountPanel()
        await revertTo(anchor)
        expect(message()).toBe(languageEnglish.studioHistoryRevertModeSkipped)
        expect(message()).not.toContain(languageEnglish.studioHistoryRevertPairSkipped)
        // The edit was reverted and the pair stayed as the outside writer left it.
        expect(slotBag(1).temperature).toBe(11)
        expect((slotBag(1).seperateParameters as Record<string, unknown>).taskModes).toMatchObject({ memory: 'own', emotion: 'own' })
    })

    test('net-nothing arm: a revert whose other steps cancel adds no step and still shows the mode note (M-f4)', async () => {
        const anchor = arrange(() => {
            expect(step(TEMPERATURE, 5)).toEqual({ ok: true })
            expect(step(TEMPERATURE, 11)).toEqual({ ok: true })
        })
        const stored = JSON.stringify(DBState.db)
        const stepsBefore = service.view(key).done.length
        await mountPanel()
        await revertTo(anchor)
        expect(JSON.stringify(DBState.db)).toBe(stored)
        expect(service.view(key).done).toHaveLength(stepsBefore)
        expect(message()).toBe(languageEnglish.studioHistoryRevertModeSkipped)
    })

    test('a revert that left nothing whole says no mode note', async () => {
        expect(step(TEMPERATURE, 11)).toEqual({ ok: true })
        const anchor = service.view(key).done[0].id
        expect(step(TEMPERATURE, 99)).toEqual({ ok: true })
        expect(step(TEMPERATURE, 98)).toEqual({ ok: true })
        await mountPanel()
        await revertTo(anchor)
        expect(message() ?? '').not.toContain(languageEnglish.studioHistoryRevertModeSkipped)
        expect(slotBag(1).temperature).toBe(11)
    })
})
