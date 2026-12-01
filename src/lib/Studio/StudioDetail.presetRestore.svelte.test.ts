// @vitest-environment jsdom
/**
 * A restore of the preset the Studio detail has open: the detail publishes the open preset's id, the restore withdraws
 * it in the block that writes the slot, and a write a form's teardown flushes afterwards is refused until the gate
 * lifts in a task of its own. The detail clears its selection with the restore notice. Real timers, the real detail,
 * the real owner model, the real preset adapter; the keep store is the memory double.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import {
    makeInput,
    makePreset,
    regexBody,
    studioDbOf,
} from '../../ts/studio/studioFixtures.test-helpers'

const keep = vi.hoisted(() => ({ open: undefined as undefined | (() => Promise<unknown>) }))

vi.mock('../../ts/storage/presetKeep/idb', () => ({ getPresetKeepStore: () => keep.open!() }))
// The factory builds every store when the module is first imported, so no module-level state is read before it exists.
vi.mock('../../ts/stores.svelte', () => {
    const state = ({ db: {} })
    const selection = ({ selId: 0 })
    const quick = ({ open: true })
    const popUp = ({ open: false, value: '', mode: 'default', language: 'markdown' })
    return {
        DBState: state,
        selIdState: selection,
        ReloadGUIPointer: writable(0),
        MobileGUI: writable(false),
        settingsOpen: writable(false),
        CharConfigSubMenu: writable(0),
        SettingsMenuIndex: writable(-1),
        botMakerMode: writable(false),
        sideBarStore: writable(false),
        QuickSettings: quick,
        popUpEditorStore: popUp,
    }
})
vi.mock('../../ts/globalApi.svelte', () => ({ downloadFile: vi.fn(), openURL: vi.fn(), getSaveMarkCount: () => 0, getFileSrc: async () => '', readImage: async () => undefined, saveAsset: async () => '' }))
vi.mock('../../ts/chatShell/shellSwitch.svelte', () => ({ shellEligible: () => false }))
vi.mock('./StudioModuleList.svelte', () => ({ default: () => {} }))
vi.mock('../../ts/process/moduleRefList', () => ({ moduleListOf: () => [], moduleRefIdsOf: () => [] }))
vi.mock('../../ts/process/moduleLoader', () => ({ loadModuleStubsOf: async () => ({ kind: 'refused' }), loadModule: async () => null }))
vi.mock('../../ts/process/moduleLorebookRepair', () => ({ lorebookRepairNeed: () => 'none' }))
vi.mock('../../ts/alert', () => ({ alertMd: vi.fn(), alertConfirm: async () => false }))
vi.mock('../../ts/process/moduleListOps', () => ({ giveModuleCopyOwnId: vi.fn() }))
vi.mock('../../lang', async () => {
    const helpers = await import('../../ts/studio/studioFixtures.test-helpers')
    return { language: helpers.studioLanguageMock() }
})

import * as storesModule from '../../ts/stores.svelte'
import { resetPresetAckForTests, setPresetAckLoaderForTests } from '../../ts/studio/edit/presetAck.svelte'
import type { SaveAckDeps } from '../../ts/studio/edit/saveAck.svelte'
import { createFakeClock } from '../../ts/studio/history/tests/historyTestKit.test-helpers'
import type { OwnerHistoryService } from '../../ts/studio/history/ownerHistory.svelte'
import { resetStudioHistoryAccessorForTests, setStudioHistoryServiceForTests, setStudioVisitAckForTests } from '../../ts/studio/history/studioHistoryService.svelte'
import type { SaveAck } from '../../ts/studio/edit/saveAck.svelte'
import { openStudio, resetStudioScreenForTests, studioScreen } from '../../ts/studio/studioScreen.svelte'
import { setStudioEnabled } from '../../ts/studio/studioSwitch.svelte'
import { openStudioPresetId, presetWriteGated, resetOpenPresetFormForTests } from '../../ts/studio/edit/openPresetForm.svelte'
import { presetAdapter } from '../../ts/studio/edit/presetTarget'
import { registerStudioField } from '../../ts/studio/fieldFlush'
import { createPresetKeepStore, type PresetKeepStore } from '../../ts/storage/presetKeep/adapter'
import { createMemoryBackend } from '../../ts/storage/presetKeep/memory'
import { restorePresetPoint } from '../../ts/storage/presetKeep/restorePoint'
import type { botPreset } from '../../ts/storage/database.svelte'
import StudioDetail from './StudioDetail.svelte'

// The mocked holders, typed for what this suite writes.
const db = storesModule.DBState as unknown as { db: ReturnType<typeof studioDbOf> }
const selection = storesModule.selIdState as unknown as { selId: number }
const settingsOpen = storesModule.settingsOpen
const MobileGUI = storesModule.MobileGUI

const TEXT_PATH = 'customModuleToggle'
const SLOT_KEY = 'customPromptTemplateToggle'
const task = (): Promise<void> => new Promise<void>((resolve) => setTimeout(resolve, 0))

let app: ReturnType<typeof mount> | undefined
let host: HTMLElement | undefined
let store: PresetKeepStore
let unregister: Array<() => void> = []

const stubAck = { display: 'saved', canRetry: () => false, retry: () => false, noteEdit: () => {}, dispose: () => {} } as unknown as SaveAck

function installHistoryStub(): void {
    setStudioHistoryServiceForTests({
        useOwner: () => {},
        setAck: () => {},
        closeOpenStep: () => {},
        view: (owner: string) => ({
            ownerKey: owner, phase: 'ready', banner: null, restricted: false, editable: true, persisted: true,
            done: [], undone: [], deleted: [], restore: null,
        }),
    } as unknown as OwnerHistoryService)
    setStudioVisitAckForTests(stubAck)
}

beforeAll(async () => {
    await import('../../ts/process/modules')
    await import('./StudioRegexPane.svelte')
    await vi.dynamicImportSettled()
})

beforeEach(async () => {
    store = createPresetKeepStore(createMemoryBackend())
    keep.open = async () => store
    resetStudioScreenForTests()
    resetOpenPresetFormForTests()
    settingsOpen.set(false)
    MobileGUI.set(false)
    selection.selId = 0
    setStudioEnabled(true)
    installHistoryStub()
    setPresetAckLoaderForTests(async () => {
        const { createSaveAck } = await import('../../ts/studio/edit/saveAck.svelte')
        return () => {
            const deps: SaveAckDeps = {
                getMarkCount: () => 0,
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
                clock: createFakeClock(),
            }
            return createSaveAck(deps, { kind: 'preset', verdict: () => 'saved' })
        }
    })
    // Preset 2 is the active one; preset 0 is the one the detail opens and the restore replaces.
    db.db = studioDbOf(makeInput({
        presets: [
            makePreset('P0', { regex: [regexBody('pr', 'PRESET-IN', 'PRESET-OUT')] }),
            makePreset('P1', { regex: [regexBody('other', 'OTHER-IN', 'OTHER-OUT')] }),
            makePreset('P2', { regex: [] }),
        ],
        activePreset: 2,
    }))
    db.db.botPresets.forEach((preset, index) => { Object.assign(preset, { id: `pid-${index}` }) })
})

afterEach(async () => {
    unregister.forEach((off) => off())
    unregister = []
    if (app) await unmount(app)
    app = undefined
    host?.remove()
    host = undefined
    resetPresetAckForTests()
    resetStudioHistoryAccessorForTests()
    resetStudioScreenForTests()
    resetOpenPresetFormForTests()
    setStudioEnabled(false)
})

async function mountOpenPreset(): Promise<void> {
    openStudio({ owner: { type: 'preset', id: '0' }, kind: 'regex', from: 'chat' }, null)
    host = document.createElement('div')
    document.body.appendChild(host)
    app = mount(StudioDetail, { target: host })
    flushSync()
    await vi.dynamicImportSettled()
    await Promise.resolve()
    flushSync()
}

async function seedPoint(): Promise<number> {
    const slot = { ...JSON.parse(JSON.stringify(db.db.botPresets[0])), [SLOT_KEY]: 'point text' } as botPreset
    const result = await store.capture([{ pid: 'pid-0', kind: 'manual', name: 'P0', slot }], { now: 1, liveIds: new Set(['pid-0', 'pid-1', 'pid-2']), protect: [] })
    if (!result.ok) throw new Error('seed failed')
    return result.written[0].n
}

const setText = (value: string) => ({ op: 'set', path: TEXT_PATH, value: { had: true, value } }) as const

describe('a restore of the preset the detail has open', () => {
    test('R15 held text lands before the restore, is refused through the teardown flush after it, and the notice clears the selection', async () => {
        await mountOpenPreset()
        expect(studioScreen.selectedPresetId).toBe('pid-0')
        expect(openStudioPresetId()).toBe('pid-0')
        // A field that holds text writes it when flushed, as a form's teardown does.
        let held = 'held text'
        let lastWrite: boolean | null = null
        unregister.push(registerStudioField(() => { lastWrite = presetAdapter.write('pid-0', [setText(held)]) }))
        // Positive control: a flush before the restore lands.
        const point = await seedPoint()
        const slotText = () => (db.db.botPresets[0] as unknown as Record<string, unknown>)[SLOT_KEY]
        const { flushStudioFields } = await import('../../ts/studio/fieldFlush')
        flushStudioFields('leave')
        expect(lastWrite).toBe(true)
        expect(slotText()).toBe('held text')

        expect(await restorePresetPoint('pid-0', point)).toEqual({ ok: true })
        expect(slotText()).toBe('point text')
        expect(presetWriteGated('pid-0')).toBe(true)

        // The detail acknowledges in an effect and clears its selection with the restore notice; only microtasks drain here.
        await Promise.resolve()
        await Promise.resolve()
        expect(studioScreen.selectedPresetId).toBeNull()
        expect(studioScreen.notice).toBe('studioPresetRestored')

        // The forms' teardown flush now: it is refused and the slot keeps the point.
        held = 'typed before the restore, flushed at teardown'
        lastWrite = null
        flushStudioFields('leave')
        expect(lastWrite).toBe(false)
        expect(slotText()).toBe('point text')

        // After a task the gate lifts and a write lands again.
        await task()
        expect(presetWriteGated('pid-0')).toBe(false)
        expect(presetAdapter.write('pid-0', [setText('after the lift')])).toBe(true)
        expect(slotText()).toBe('after the lift')
    })

    test('R15 a restore of a preset the detail does not have open gates nothing and leaves the selection alone', async () => {
        await mountOpenPreset()
        const point = await seedPoint()
        // Restore the other preset: write a point for it.
        const slot = JSON.parse(JSON.stringify(db.db.botPresets[1])) as botPreset
        const result = await store.capture([{ pid: 'pid-1', kind: 'manual', name: 'P1', slot }], { now: 2, liveIds: new Set(['pid-0', 'pid-1', 'pid-2']), protect: [] })
        if (!result.ok) throw new Error('seed failed')
        expect(point).toBeGreaterThan(0)
        expect(await restorePresetPoint('pid-1', result.written[0].n)).toEqual({ ok: true })
        await Promise.resolve()
        await Promise.resolve()
        expect(presetWriteGated('pid-1')).toBe(false)
        expect(presetWriteGated('pid-0')).toBe(false)
        expect(studioScreen.selectedPresetId).toBe('pid-0')
    })
})
