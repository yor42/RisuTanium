// @vitest-environment jsdom

/**
 * The classic preset list with the restore-points sheet and the Recently deleted section. The REAL `botpreset.svelte`, the
 * REAL sheet and section, the real `changeToPreset` over a real `$state` database and the real keep store on the memory
 * double. Points and markers are produced by the real store operations (`capture`, `trash`) and by the real classic Remove
 * flow. The alert confirm is a mock the tests answer (or hold open). Synthetic presets only.
 */
import { flushSync, mount, unmount } from 'svelte'
import { allRowsGeometry, setWindowGeometryForTests } from 'src/ts/windowing/windowHost.svelte'
import { get, writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import 'src/ts/polyfill'
import type { Database, botPreset } from 'src/ts/storage/database.svelte'
import type { RisuEnvironmentLabel } from 'src/ts/platform'

//#region module mocks

const confirms = vi.hoisted(() => {
    const pending: Array<{ message: string, settle: (answer: boolean) => void }> = []
    const asked: string[] = []
    const state = { auto: null as null | boolean }
    return {
        pending,
        asked,
        state,
        ask: (message: string) => {
            asked.push(message)
            if (state.auto !== null) return Promise.resolve(state.auto)
            return new Promise<boolean>((settle) => { pending.push({ message, settle }) })
        },
    }
})

vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: vi.fn(async () => null),
            setItem: vi.fn(async () => {}),
            removeItem: vi.fn(async () => {}),
        }),
    },
}))

vi.mock(import('src/ts/globalApi.svelte'), async () => {
    const stub: Record<string, unknown> = {
        forageStorage: { keys: vi.fn(async () => []), getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}) },
        getFileSrc: vi.fn(async (loc: string) => `data:mock-image;loc=${loc}`),
        checkCharOrder: vi.fn(),
        requiresFullEncoderReload: { state: false },
        AppendableBuffer: class {}, VirtualWriter: class {}, LocalWriter: class {}, BlankWriter: class {},
        downloadFile: vi.fn(), saveAsset: vi.fn(), readImage: vi.fn(), toGetter: vi.fn((o: unknown) => o),
        aiWatermarkingLawApplies: vi.fn(() => false), aiLawApplies: vi.fn(() => false),
        hubURL: '',
    }
    return new Proxy(stub, {
        get: (t, k) => (k in t ? t[k as string] : k === 'then' ? undefined : vi.fn()),
        has: () => true,
    }) as unknown as typeof import('src/ts/globalApi.svelte')
})

vi.mock(import('src/ts/alert'), () => {
    const stub: Record<string, unknown> = {
        alertConfirm: confirms.ask,
        alertStore: writable({ type: 'none', msg: '' }),
    }
    return new Proxy(stub, {
        get: (t, k) => (k in t ? t[k as string] : k === 'then' ? undefined : vi.fn()),
        has: () => true,
    }) as unknown as typeof import('src/ts/alert')
})

vi.mock(import('src/ts/storage/database.svelte'), async (importOriginal) => {
    const actual = await importOriginal()
    const { DBState } = await import('src/ts/stores.svelte')
    return { ...actual, getDatabase: vi.fn((_o?: { snapshot?: boolean }) => DBState.db) }
})

vi.mock(import('src/ts/platform'), () => ({
    isTauri: false, isNodeServer: false, isIOS: () => false,
    getDetailedOSLabel: vi.fn(async () => 'test-os'), getFallbackOSLabel: vi.fn(() => 'test-os'),
    getRisuEnvironmentLabel: vi.fn((): RisuEnvironmentLabel => 'web'),
}))

vi.mock('@tauri-apps/plugin-fs', () => ({
    writeFile: vi.fn(), exists: vi.fn(async () => false), mkdir: vi.fn(), readFile: vi.fn(),
    remove: vi.fn(), readDir: vi.fn(async () => []), BaseDirectory: { AppData: 0 },
}))

vi.mock('src/ts/tokenizer', () => ({ tokenizeAccurate: vi.fn(async () => 0) }))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(0),
        MobileGUIStack: writable([]), CharEmotion: writable(new Map()),
        OpenRealmStore: writable({ isOpen: false }), MobileSearch: writable(''),
        alertStore: writable({ type: 'none', msg: '' }),
        selIdState: { state: -1 }, SettingsMenuIndex: writable(0), ShowRealmFrameStore: writable(false),
        settingsOpen: writable(false), botMakerMode: writable(false), DynamicGUI: writable(false),
        sideBarClosing: writable(false), sideBarStore: writable({ tab: 0 }), PlaygroundStore: writable({ open: false }),
        QuickSettings: writable([]), additionalHamburgerMenu: writable([]), CharConfigSubMenu: writable(0),
        MobileGUI: writable(false), hypaV3ModalOpen: writable(false), ReloadGUIPointer: writable(0),
        bookmarkListOpen: writable(false), alertGenerationInfoStore: writable(null),
        openPresetList: writable(true),
    } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock(import('src/ts/characterCards'), () => ({
    openRealmUpload: vi.fn(),
}) as unknown as typeof import('src/ts/characterCards'))

vi.mock('src/lib/Others/PromptDiffModal.svelte', () => ({ default: () => {} }))
vi.mock('src/ts/alertBack', () => ({ closeDialogForBack: vi.fn() }))

// The keep store opens through a function the tests replace.
const keep = vi.hoisted(() => ({ open: undefined as undefined | (() => Promise<unknown>) }))
vi.mock('src/ts/storage/presetKeep/idb', () => ({ getPresetKeepStore: () => keep.open!() }))

//#endregion

import { language } from 'src/lang'
import { fillLang } from 'src/lang/fill'
import { installBackGuard, resetBackHandlersForTests } from 'src/ts/backHandlers'
import { DBState, openPresetList } from 'src/ts/stores.svelte'
import { createPresetKeepStore, type PresetKeepStore } from 'src/ts/storage/presetKeep/adapter'
import { DAY_MS, markerKey, pointKey } from 'src/ts/storage/presetKeep/layout'
import { createMemoryBackend, type MemoryKeepBackend } from 'src/ts/storage/presetKeep/memory'
import { assignPresetIds } from 'src/ts/storage/presetMeta'
import BotPreset from './botpreset.svelte'

//#region helpers

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

async function settle(): Promise<void> {
    for (let round = 0; round < 3; round++) {
        await sleep(15)
        flushSync()
    }
}

function installDb(presetNames: string[], selected = 0): void {
    DBState.db = {
        formatversion: 5,
        botPresets: presetNames.map((name) => ({ name, aiModel: 'm' + name.slice(1) })),
        botPresetsId: selected,
        aiModel: 'm' + presetNames[selected].slice(1),
        NAIsettings: {},
        showPromptComparison: false,
    } as unknown as Database
    assignPresetIds(DBState.db)
}

let backend: MemoryKeepBackend
let real: PresetKeepStore
let store: PresetKeepStore
let capture: PresetKeepStore['capture']
let close: ReturnType<typeof vi.fn>

const idOf = (name: string): string => DBState.db.botPresets.find((p) => p.name === name)!.id!
const names = (): string[] => DBState.db.botPresets.map((p) => p.name)
const presetOf = (name: string): botPreset | undefined => DBState.db.botPresets.find((p) => p.name === name)

interface Mounted { target: HTMLElement, app: Record<string, unknown> }
let mounted: Mounted[] = []

async function mountPresets(): Promise<HTMLElement> {
    const target = document.createElement('div')
    document.body.appendChild(target)
    setWindowGeometryForTests(allRowsGeometry())
    const app = mount(BotPreset, { target, props: { close } }) as unknown as Record<string, unknown>
    mounted.push({ target, app })
    flushSync()
    await settle()
    return target
}

const part = (root: ParentNode, name: string): HTMLElement | null => root.querySelector<HTMLElement>(`[data-part="${name}"]`)
const parts = (root: ParentNode, name: string): HTMLElement[] => Array.from(root.querySelectorAll<HTMLElement>(`[data-part="${name}"]`))
const pointsControl = (root: ParentNode): HTMLElement[] => Array.from(root.querySelectorAll<HTMLElement>('[data-preset-keep="points"]'))
const rowOf = (target: HTMLElement, name: string): HTMLElement =>
    Array.from(target.querySelectorAll('span')).find((s) => s.textContent?.trim() === name)!.closest('button') as HTMLElement

async function click(element: Element | null): Promise<void> {
    if (!(element instanceof HTMLElement)) throw new Error('control not found')
    element.click()
    await settle()
}

/** Answers the oldest open confirm. */
async function answer(value: boolean): Promise<void> {
    const next = confirms.pending.shift()
    if (!next) throw new Error('no confirmation is open')
    next.settle(value)
    await settle()
}

/** A point of `pid` holding `aiModel`, made by the real capture. */
async function keptPoint(pid: string, kind: string, aiModel: string, at = 1): Promise<number> {
    const result = await real.capture([{ pid, kind, name: pid, slot: { id: pid, name: 'old', aiModel } as unknown as botPreset }], { now: at, liveIds: new Set(DBState.db.botPresets.map((p) => p.id!)), protect: [] })
    if (!result.ok) throw new Error('capture failed')
    return result.written[0].n
}

const sheet = (target: HTMLElement): HTMLElement | null => part(target, 'preset-keep-sheet')
const sheetRows = (target: HTMLElement): HTMLElement[] => parts(target, 'preset-keep-row')
const statusText = (target: HTMLElement, name: string): string | undefined => part(target, name)?.textContent?.trim()

async function openSheet(target: HTMLElement): Promise<void> {
    await click(pointsControl(target)[0])
    expect(sheet(target)).not.toBeNull()
}

async function expandTrash(target: HTMLElement): Promise<void> {
    await click(part(target, 'preset-trash-toggle'))
}

function pressBack(): boolean {
    const result = window.__risuTaniumBack?.()
    flushSync()
    return result === true
}

beforeEach(() => {
    confirms.pending.length = 0
    confirms.asked.length = 0
    confirms.state.auto = null
    backend = createMemoryBackend()
    real = createPresetKeepStore(backend)
    capture = (...args) => real.capture(...args)
    store = { ...real, capture: (...args: Parameters<PresetKeepStore['capture']>) => capture(...args) } as PresetKeepStore
    keep.open = async () => store
    close = vi.fn(() => openPresetList.set(false))
    resetBackHandlersForTests()
    installBackGuard({ showToast: vi.fn() })
    openPresetList.set(true)
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

afterEach(async () => {
    for (const m of mounted) {
        await unmount(m.app as never)
        m.target.remove()
    }
    mounted = []
    document.body.replaceChildren()
    vi.restoreAllMocks()
})

//#endregion

describe('Restore points on the active row', () => {
    test('T1 only the active row offers it; its sheet lists that preset\'s points newest first, with the live name, note and a close that does not touch the list', async () => {
        installDb(['P0', 'P1', 'P2'], 1)
        await keptPoint(idOf('P1'), 'firstChange', 'x1', 1000)
        await keptPoint(idOf('P0'), 'manual', 'other', 1000)
        await keptPoint(idOf('P1'), 'fromTheFuture', 'x2', 2000)
        const target = await mountPresets()
        const controls = pointsControl(target)
        expect(controls).toHaveLength(1)
        expect(controls[0].closest('button')).toBe(rowOf(target, 'P1'))
        expect(controls[0].getAttribute('aria-label')).toBe(language.presetRestorePoints)
        await click(controls[0])
        // The control sits inside the row button: opening the sheet neither selects the row nor closes the list.
        expect(close).not.toHaveBeenCalled()
        expect(DBState.db.botPresetsId).toBe(1)
        expect(sheet(target)).not.toBeNull()
        expect(part(target, 'preset-keep-sheet')!.querySelector('h2')!.textContent).toContain('P1')
        expect(sheetRows(target).map((row) => row.textContent)).toEqual([
            expect.stringContaining(language.presetPointKindOther),
            expect.stringContaining(language.presetPointKindFirstChange),
        ])
        expect(statusText(target, 'preset-keep-note')).toBe(language.presetKeepLocalNote)
        expect(part(target, 'preset-keep-empty')).toBeNull()
    })

    test('T1 sub-rows: no control in select mode, in edit mode, or for an active preset without an id', async () => {
        installDb(['P0', 'P1'], 0)
        const target = await mountPresets()
        expect(pointsControl(target)).toHaveLength(1)
        await click(target.querySelector(`[aria-label="${language.presetBundleSelect}"]`))
        expect(pointsControl(target)).toHaveLength(0)
        await click(Array.from(target.querySelectorAll('button')).find((b) => b.textContent?.trim() === language.cancel) ?? null)
        await click(target.querySelector(`[aria-label="${language.othersUi.editMode}"]`))
        expect(pointsControl(target)).toHaveLength(0)
        await click(target.querySelector(`[aria-label="${language.othersUi.editMode}"]`))
        expect(pointsControl(target)).toHaveLength(1)
        DBState.db.botPresets[0].id = ''
        flushSync()
        expect(pointsControl(target)).toHaveLength(0)
    })

    test('T1 an empty list shows the empty state', async () => {
        installDb(['P0', 'P1'], 0)
        const target = await mountPresets()
        await openSheet(target)
        expect(sheetRows(target)).toHaveLength(0)
        expect(statusText(target, 'preset-keep-empty')).toBe(language.presetRestorePointsEmpty)
    })

    test('T1 Restore: a cancel changes nothing; a confirm writes the point, lists a Before restore point first and says so', async () => {
        installDb(['P0', 'P1'], 0)
        const pid = idOf('P0')
        await keptPoint(pid, 'manual', 'restored-model')
        const target = await mountPresets()
        await openSheet(target)
        const before = [...backend.data.entries()]
        await click(part(target, 'preset-keep-restore'))
        expect(confirms.asked).toEqual([fillLang(language.presetRestorePointConfirm, { name: 'P0', time: new Date(1).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) })])
        await answer(false)
        expect([...backend.data.entries()]).toEqual(before)
        expect(presetOf('P0')!.aiModel).toBe('m0')
        expect(part(target, 'preset-keep-status')).toBeNull()

        await click(part(target, 'preset-keep-restore'))
        await answer(true)
        expect(presetOf('P0')!.aiModel).toBe('restored-model')
        expect(statusText(target, 'preset-keep-status')).toBe(language.presetRestored)
        expect(sheetRows(target).map((row) => row.textContent)).toEqual([
            expect.stringContaining(language.presetPointKindBeforeRestore),
            expect.stringContaining(language.presetPointKindManual),
        ])
    })

    test('T7 a restore whose capture fails shows its notice and changes nothing', async () => {
        installDb(['P0', 'P1'], 0)
        await keptPoint(idOf('P0'), 'manual', 'restored-model')
        confirms.state.auto = true
        const target = await mountPresets()
        await openSheet(target)
        capture = () => Promise.reject(new Error('io'))
        await click(part(target, 'preset-keep-restore'))
        expect(statusText(target, 'preset-keep-status')).toBe(language.presetRestoreFailed)
        expect(part(target, 'preset-keep-status')!.className).toContain('text-draculared')
        expect(presetOf('P0')!.aiModel).toBe('m0')
    })

    test('T8 Save restore point stores a manual point and lists it', async () => {
        installDb(['P0', 'P1'], 0)
        const target = await mountPresets()
        await openSheet(target)
        await click(part(target, 'preset-keep-save'))
        expect(statusText(target, 'preset-keep-status')).toBe(language.presetRestorePointSaved)
        await click(part(target, 'preset-keep-save'))
        expect(sheetRows(target).map((row) => row.textContent)).toEqual([
            expect.stringContaining(language.presetPointKindManual),
            expect.stringContaining(language.presetPointKindManual),
        ])
    })

    test('T7 Save with a failing store shows the save failure', async () => {
        installDb(['P0', 'P1'], 0)
        const target = await mountPresets()
        await openSheet(target)
        capture = () => Promise.reject(new Error('io'))
        await click(part(target, 'preset-keep-save'))
        expect(statusText(target, 'preset-keep-status')).toBe(language.presetRestorePointSaveFailed)
        expect(sheetRows(target)).toHaveLength(0)
    })

    test('T7 a store that cannot open says so, with the actions disabled', async () => {
        installDb(['P0', 'P1'], 0)
        keep.open = async () => null
        const target = await mountPresets()
        await openSheet(target)
        expect(statusText(target, 'preset-keep-status')).toBe(language.presetKeepUnavailable)
        expect((part(target, 'preset-keep-save') as HTMLButtonElement).disabled).toBe(true)
        expect(part(target, 'preset-keep-empty')).toBeNull()
    })

    test('T16 Delete point asks first: a cancel keeps the point and its row, a confirm removes both', async () => {
        installDb(['P0', 'P1'], 0)
        const n = await keptPoint(idOf('P0'), 'manual', 'x')
        const target = await mountPresets()
        await openSheet(target)
        const before = [...backend.data.entries()]
        const runs = backend.runs.length
        await click(part(target, 'preset-keep-delete'))
        expect(confirms.asked).toEqual([language.presetRestorePointDeleteConfirm])
        await answer(false)
        expect([...backend.data.entries()]).toEqual(before)
        expect(backend.runs.length).toBe(runs)
        expect(sheetRows(target)).toHaveLength(1)

        await click(part(target, 'preset-keep-delete'))
        await answer(true)
        expect(backend.data.has(pointKey(idOf('P0'), n))).toBe(false)
        expect(sheetRows(target)).toHaveLength(0)
    })

    test('T1 the sheet follows the preset by id, not by position, when the list is reordered while it is open', async () => {
        installDb(['P0', 'P1', 'P2'], 1)
        await keptPoint(idOf('P1'), 'manual', 'restored-model')
        confirms.state.auto = true
        const target = await mountPresets()
        await openSheet(target)
        // P1 moves from index 1 to index 0, so a sheet held by position would restore into P0.
        const [p0, p1, p2] = DBState.db.botPresets
        DBState.db.botPresets = [p1, p0, p2]
        DBState.db.botPresetsId = 0
        flushSync()
        await click(part(target, 'preset-keep-restore'))
        expect(presetOf('P1')!.aiModel).toBe('restored-model')
        expect(presetOf('P0')!.aiModel).toBe('m0')
        expect(presetOf('P2')!.aiModel).toBe('m2')
    })
})

describe('Recently deleted', () => {
    test('T2 a preset removed by the classic Remove is listed with its name and age, and restored to the end of the list', async () => {
        installDb(['P0', 'P1', 'P2'], 0)
        const target = await mountPresets()
        // Collapsed: the section makes no store call.
        expect(backend.runs.length).toBe(0)
        const remove = rowOf(target, 'P2').querySelector<HTMLElement>(`[aria-label="${language.remove}"]`)
        await click(remove)
        await answer(true)
        expect(names()).toEqual(['P0', 'P1'])
        await expandTrash(target)
        const rows = parts(target, 'preset-trash-row')
        expect(rows).toHaveLength(1)
        expect(rows[0].textContent).toContain('P2')
        expect(rows[0].textContent).toContain(language.presetDeletedDaysAgo(0))
        expect(statusText(target, 'preset-trash-note')).toBe(language.presetKeepLocalNote)
        await click(part(target, 'preset-trash-restore'))
        expect(names()).toEqual(['P0', 'P1', 'P2'])
        expect(parts(target, 'preset-trash-row')).toHaveLength(0)
        expect(statusText(target, 'preset-trash-status')).toBe(language.presetRestored)
    })

    test('T2 expanding purges the markers past the retention and lists the newest deletion first', async () => {
        installDb(['P0', 'P1'], 0)
        const now = Date.now()
        await real.trash({ pid: 'older', preset: { name: 'Older', id: 'older' } as botPreset, now: now - 3 * DAY_MS })
        await real.trash({ pid: 'newer', preset: { name: 'Newer', id: 'newer' } as botPreset, now: now - DAY_MS })
        await real.trash({ pid: 'expired', preset: { name: 'Expired', id: 'expired' } as botPreset, now: now - 31 * DAY_MS })
        const target = await mountPresets()
        await expandTrash(target)
        expect(parts(target, 'preset-trash-row').map((row) => row.textContent)).toEqual([
            expect.stringContaining('Newer'),
            expect.stringContaining('Older'),
        ])
        expect(parts(target, 'preset-trash-row')[0].textContent).toContain(language.presetDeletedDaysAgo(1))
        expect(parts(target, 'preset-trash-row')[1].textContent).toContain(language.presetDeletedDaysAgo(3))
        expect(backend.data.has(markerKey('expired'))).toBe(false)
    })

    test('T2 an empty list shows the empty state and Delete all is disabled', async () => {
        installDb(['P0', 'P1'], 0)
        const target = await mountPresets()
        await expandTrash(target)
        expect(statusText(target, 'preset-trash-none')).toBe(language.presetRecentlyDeletedEmpty)
        expect((part(target, 'preset-trash-delete-all') as HTMLButtonElement).disabled).toBe(true)
    })

    test('T21 a marker value this build cannot read shows as an unnamed preset; Restore answers unreadable without a store call', async () => {
        installDb(['P0', 'P1'], 0)
        await real.trash({ pid: 'g', preset: { name: 'Gone', id: 'g' } as botPreset, now: Date.now() - DAY_MS })
        backend.data.set(markerKey('g'), JSON.stringify({ v: 2, preset: { name: 'Gone' } }))
        const target = await mountPresets()
        await expandTrash(target)
        expect(parts(target, 'preset-trash-row')[0].textContent).toContain(language.unnamedPreset)
        const runs = backend.runs.length
        await click(part(target, 'preset-trash-restore'))
        expect(statusText(target, 'preset-trash-status')).toBe(language.presetKeepUnreadable)
        expect(backend.runs.length).toBe(runs)
        expect(names()).toEqual(['P0', 'P1'])
    })

    test('T17 Delete permanently: a cancel keeps marker, points and row; a confirm removes them, and the question names the preset', async () => {
        installDb(['P0', 'P1'], 0)
        await real.trash({ pid: 'g', preset: { name: 'Gone', id: 'g' } as botPreset, now: Date.now() - DAY_MS })
        await real.trash({ pid: 'h', preset: { name: 'Other', id: 'h' } as botPreset, now: Date.now() - 2 * DAY_MS })
        const n = await keptPoint('g', 'manual', 'x')
        const otherN = await keptPoint('h', 'manual', 'y')
        const target = await mountPresets()
        await expandTrash(target)
        const before = [...backend.data.entries()]
        await click(part(target, 'preset-trash-delete-forever'))
        expect(confirms.asked).toEqual([fillLang(language.presetDeleteForeverConfirm, { name: 'Gone' })])
        await answer(false)
        expect([...backend.data.entries()]).toEqual(before)
        expect(parts(target, 'preset-trash-row')).toHaveLength(2)

        const runs = backend.runs.length
        await click(part(target, 'preset-trash-delete-forever'))
        await answer(true)
        expect(backend.data.has(markerKey('g'))).toBe(false)
        expect(backend.data.has(pointKey('g', n))).toBe(false)
        // Only the chosen preset goes: the other marker, its point and its row stay.
        expect(backend.data.has(markerKey('h'))).toBe(true)
        expect(backend.data.has(pointKey('h', otherN))).toBe(true)
        expect(backend.runs.length - runs).toBe(1)
        expect(parts(target, 'preset-trash-row')).toHaveLength(1)
        expect(parts(target, 'preset-trash-row')[0].textContent).toContain('Other')
    })

    test('T18 Delete all: a cancel keeps everything; a confirm removes the listed markers in one store call, and the question carries the count', async () => {
        installDb(['P0', 'P1'], 0)
        await real.trash({ pid: 'm1', preset: { name: 'One', id: 'm1' } as botPreset, now: Date.now() - DAY_MS })
        await real.trash({ pid: 'm2', preset: { name: 'Two', id: 'm2' } as botPreset, now: Date.now() - 2 * DAY_MS })
        const target = await mountPresets()
        await expandTrash(target)
        const before = [...backend.data.entries()]
        await click(part(target, 'preset-trash-delete-all'))
        expect(confirms.asked).toEqual([language.presetTrashEmptyConfirm(2)])
        await answer(false)
        expect([...backend.data.entries()]).toEqual(before)
        expect(parts(target, 'preset-trash-row')).toHaveLength(2)

        const runs = backend.runs.length
        await click(part(target, 'preset-trash-delete-all'))
        await answer(true)
        expect(backend.runs.length - runs).toBe(1)
        expect(backend.data.has(markerKey('m1'))).toBe(false)
        expect(backend.data.has(markerKey('m2'))).toBe(false)
        expect(parts(target, 'preset-trash-row')).toHaveLength(0)
    })

    test('T19 while Restore is running, Delete permanently and Delete all are disabled and start no confirm', async () => {
        installDb(['P0', 'P1'], 0)
        await real.trash({ pid: 'g', preset: { name: 'Gone', id: 'g' } as botPreset, now: Date.now() - DAY_MS })
        let release!: () => void
        const gate = new Promise<void>((resolve) => { release = resolve })
        keep.open = async () => ({ ...store, stampRestore: async (opts: Parameters<PresetKeepStore['stampRestore']>[0]) => { await gate; return real.stampRestore(opts) } }) as PresetKeepStore
        const target = await mountPresets()
        await expandTrash(target)
        await click(part(target, 'preset-trash-restore'))
        expect((part(target, 'preset-trash-delete-forever') as HTMLButtonElement).disabled).toBe(true)
        expect((part(target, 'preset-trash-delete-all') as HTMLButtonElement).disabled).toBe(true)
        part(target, 'preset-trash-delete-forever')!.click()
        part(target, 'preset-trash-delete-all')!.click()
        await settle()
        expect(confirms.asked).toEqual([])
        release()
        await settle()
        expect(names()).toEqual(['P0', 'P1', 'Gone'])
        expect(confirms.asked).toEqual([])
    })

    test('T11 a preset deleted while the section is open is listed', async () => {
        installDb(['P0', 'P1', 'P2'], 0)
        const target = await mountPresets()
        await expandTrash(target)
        expect(parts(target, 'preset-trash-row')).toHaveLength(0)
        await click(rowOf(target, 'P2').querySelector(`[aria-label="${language.remove}"]`))
        await answer(true)
        expect(parts(target, 'preset-trash-row').map((row) => row.textContent)).toEqual([expect.stringContaining('P2')])
    })

    test('T20 a read that finishes late does not replace a newer one', async () => {
        installDb(['P0', 'P1'], 0)
        await real.trash({ pid: 'm1', preset: { name: 'One', id: 'm1' } as botPreset, now: Date.now() - DAY_MS })
        let calls = 0
        let releaseFirst!: () => void
        const firstGate = new Promise<void>((resolve) => { releaseFirst = resolve })
        keep.open = async () => ({
            ...store,
            // The first read keeps the index as it stood when it was asked, and answers late.
            readIndex: async () => {
                const mine = ++calls
                const snapshot = await real.readIndex()
                if (mine === 1) await firstGate
                return snapshot
            },
        }) as PresetKeepStore
        const target = await mountPresets()
        await click(part(target, 'preset-trash-toggle'))
        await real.trash({ pid: 'm2', preset: { name: 'Two', id: 'm2' } as botPreset, now: Date.now() - 2 * DAY_MS })
        DBState.db.botPresets.push({ id: 'live-x', name: 'X' } as botPreset)
        flushSync()
        await settle()
        expect(parts(target, 'preset-trash-row')).toHaveLength(2)
        releaseFirst()
        await settle()
        expect(parts(target, 'preset-trash-row')).toHaveLength(2)
    })

    test('T20 the sheet applies only its newest read: a mount read that finishes after a Save does not replace the list', async () => {
        installDb(['P0', 'P1'], 0)
        let calls = 0
        let releaseFirst!: () => void
        const firstGate = new Promise<void>((resolve) => { releaseFirst = resolve })
        keep.open = async () => ({
            ...store,
            // The first read keeps the (empty) index as it stood when it was asked, and answers late.
            readIndex: async () => {
                const mine = ++calls
                const snapshot = await real.readIndex()
                if (mine === 1) await firstGate
                return snapshot
            },
        }) as PresetKeepStore
        const target = await mountPresets()
        await click(pointsControl(target)[0])
        expect(sheet(target)).not.toBeNull()
        expect(sheetRows(target)).toHaveLength(0)
        await click(part(target, 'preset-keep-save'))
        expect(sheetRows(target)).toHaveLength(1)
        releaseFirst()
        await settle()
        expect(sheetRows(target)).toHaveLength(1)
        expect(part(target, 'preset-keep-empty')).toBeNull()
    })
})

describe('Back', () => {
    test('T6 one press closes one layer: the sheet, then the section, then the list', async () => {
        installDb(['P0', 'P1'], 0)
        const target = await mountPresets()
        await expandTrash(target)
        await openSheet(target)
        expect(pressBack()).toBe(true)
        expect(sheet(target)).toBeNull()
        expect(part(target, 'preset-trash-toggle')!.getAttribute('aria-expanded')).toBe('true')
        expect(get(openPresetList)).toBe(true)
        expect(pressBack()).toBe(true)
        expect(part(target, 'preset-trash-toggle')!.getAttribute('aria-expanded')).toBe('false')
        expect(get(openPresetList)).toBe(true)
        // Neither the sheet nor the section closed the host; the third press does.
        expect(close).not.toHaveBeenCalled()
        expect(pressBack()).toBe(true)
        expect(close).toHaveBeenCalledTimes(1)
        expect(get(openPresetList)).toBe(false)
    })

    test('T6 the X of the sheet closes it and puts focus back on the control that opened it', async () => {
        installDb(['P0', 'P1'], 0)
        const target = await mountPresets()
        await openSheet(target)
        await click(part(target, 'preset-keep-close'))
        expect(sheet(target)).toBeNull()
        expect(document.activeElement).toBe(pointsControl(target)[0])
    })
})

describe('the outline of the section', () => {
    test('T15 the section is hidden in select mode and in edit mode', async () => {
        installDb(['P0', 'P1'], 0)
        const target = await mountPresets()
        expect(part(target, 'preset-trash')).not.toBeNull()
        await click(target.querySelector(`[aria-label="${language.presetBundleSelect}"]`))
        expect(part(target, 'preset-trash')).toBeNull()
        await click(Array.from(target.querySelectorAll('button')).find((b) => b.textContent?.trim() === language.cancel) ?? null)
        await click(target.querySelector(`[aria-label="${language.othersUi.editMode}"]`))
        expect(part(target, 'preset-trash')).toBeNull()
    })
})
