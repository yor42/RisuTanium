// @vitest-environment jsdom
// The restore sheet on a preset owner through the real screen state, the real history service, the real history model and the
// real preset adapter over a real `$state` database, in real English (L-2): the rows of a restore point that holds
// separate-parameter paths are named with the composed label, the mode pair with its own label. Kills M-f11 (the sheet keeps
// `language[fieldLabelKey(path)]`, which names every value row by the bare parameter).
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
import { resetBackHandlersForTests } from 'src/ts/backHandlers'
import { DBState, selIdState } from 'src/ts/stores.svelte'
import { presetFromWorkingSettings, type Database } from 'src/ts/storage/database.svelte'
import type { JsonValue } from 'src/ts/storage/blockFrame'
import { BLOCK_PARAMETERS, setTaskMode, type TaskKey } from 'src/ts/storage/taskParameterModes'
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
import { createFakeClock, drainMicrotasks } from '../../ts/studio/history/tests/historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from '../../ts/studio/history/tests/studioStoreDoubles'
import StudioRestoreSheet from './StudioRestoreSheet.svelte'

const PAIR = PRESET_SEP_MODES_PATH

const dbBag = (): Record<string, unknown> => DBState.db as unknown as Record<string, unknown>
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
let ids: string[]
let key: OwnerKey

beforeEach(() => {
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
    service = createOwnerHistoryService({
        store: createMemoryStudioStore({ pageSession: 'p1' }),
        claim: createClaimDouble(),
        clock: createFakeClock(1000),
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

// The mode step Studio builds (the copies in classic order, then the one pair op), run inside the entry.
function modeStepBuilder(task: TaskKey) {
    return (live: LiveReader, target: SessionTarget): EditBuildResult => {
        const found = presetModeRecord(target.id)
        if (found === null) {
            return { ok: false, reason: 'precondition' }
        }
        const { record, source } = found
        const priorPair = live.field(PAIR)
        setTaskMode(record, task, 'own', { copyIntoEmpty: source })
        const block = (record.seperateParameters as unknown as Record<string, Record<string, number | null>>)[task]
        const ops: Op[] = []
        for (const blockKey of BLOCK_PARAMETERS) {
            if (Object.hasOwn(block, blockKey)) {
                const value = block[blockKey]
                const after: FieldValue = value === null ? { had: 'foreign', value: null } : { had: true, value }
                ops.push({ op: 'set', path: rowPath(task, blockKey), before: live.field(rowPath(task, blockKey)), after })
            }
        }
        const pairAfter: FieldValue = { had: 'foreign', value: { taskModes: record.seperateParameters.taskModes as unknown as JsonValue, flag: record.seperateParametersEnabled } }
        ops.push({ op: 'set', path: PAIR, before: priorPair, after: pairAfter })
        const writes: WriteOp[] = ops.map((op) => (op.op === 'set' ? { op: 'set', path: op.path, value: op.after } : { op: 'listRemove', index: 0 }))
        return { ok: true, label: { kind: 'field', field: PAIR }, ops, writes, coalesceKey: null, pageFm: null }
    }
}

describe('L-2: the restore sheet names separate-parameter rows with the composed label', () => {
    test('a restore point over a value row, a mode step and an overrides row lists each row with its label', async () => {
        expect(service.editField(key, rowPath('memory', 'temperature'), 50, { coalesceKey: null })).toEqual({ ok: true })
        expect(service.sessionEdit(key, modeStepBuilder('emotion'))).toEqual({ ok: true })
        expect(service.editField(key, rowPath('overrides', 'temperature'), 20, { coalesceKey: null })).toEqual({ ok: true })
        const host = document.createElement('div')
        document.body.appendChild(host)
        mounted.push({ app: mount(StudioRestoreSheet, { target: host, props: {} }), host })
        flushSync()
        await service.whenReady(key)
        await drainMicrotasks()
        flushSync()
        const labels = new Map(
            Array.from(document.querySelectorAll<HTMLElement>('[data-part="studio-restore-field"]')).map((row) => [row.dataset.path, row.querySelector('span')?.textContent?.trim()]),
        )
        expect(labels.get(PAIR)).toBe(languageEnglish.seperateParameters)
        expect(labels.get(rowPath('memory', 'temperature'))).toBe('Temperature (Long Term Memory)')
        expect(labels.get(rowPath('emotion', 'temperature'))).toBe(`Temperature (${languageEnglish.emotionImage})`)
        expect(labels.get(rowPath('overrides', 'temperature'))).toBe('Temperature (overrides)')
    })
})
