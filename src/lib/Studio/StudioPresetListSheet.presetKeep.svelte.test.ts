// @vitest-environment happy-dom

/**
 * The "Manage presets" sheet with the per-row Restore points entry and the Recently deleted section. The REAL sheet over the
 * real preset list actions, a real `$state` database and the real keep store on the memory double; points and markers come
 * from the real store operations. The alert confirm is a mock the tests answer. Synthetic presets only.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database, botPreset } from 'src/ts/storage/database.svelte'
import type { RisuEnvironmentLabel } from 'src/ts/platform'

//#region module mocks

const confirms = vi.hoisted(() => {
    const pending: Array<{ message: string, settle: (answer: boolean) => void }> = []
    const asked: string[] = []
    return {
        pending,
        asked,
        ask: (message: string) => {
            asked.push(message)
            return new Promise<boolean>((settle) => { pending.push({ message, settle }) })
        },
    }
})
const history = vi.hoisted(() => ({
    editText: vi.fn((..._args: unknown[]) => ({ ok: true }) as { ok: boolean, reason?: string }),
    closeOpenStep: vi.fn(),
}))
const keep = vi.hoisted(() => ({ open: undefined as undefined | (() => Promise<unknown>) }))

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

vi.mock('src/ts/storage/presetKeep/idb', () => ({ getPresetKeepStore: () => keep.open!() }))

vi.mock('src/ts/studio/history/studioHistoryService.svelte', () => ({
    loadStudioHistoryService: vi.fn(async () => history),
    beginOwnerVisit: vi.fn(),
}))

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
    } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock('src/ts/alertBack', () => ({ closeDialogForBack: vi.fn() }))

//#endregion

import { language } from 'src/lang'
import { installBackGuard, resetBackHandlersForTests } from 'src/ts/backHandlers'
import { createPresetKeepStore, type PresetKeepStore } from 'src/ts/storage/presetKeep/adapter'
import { markerKey } from 'src/ts/storage/presetKeep/layout'
import { createMemoryBackend, type MemoryKeepBackend } from 'src/ts/storage/presetKeep/memory'
import { assignPresetIds } from 'src/ts/storage/presetMeta'
import { studioScreen } from 'src/ts/studio/studioScreen.svelte'
import { DBState } from 'src/ts/stores.svelte'
import StudioPresetListSheet from './StudioPresetListSheet.svelte'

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

const idOf = (name: string): string => DBState.db.botPresets.find((p) => p.name === name)!.id!
const names = (): string[] => DBState.db.botPresets.map((p) => p.name)

interface Mounted { target: HTMLElement, app: Record<string, unknown> }
let mounted: Mounted[] = []

async function mountSheet(): Promise<HTMLElement> {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const app = mount(StudioPresetListSheet, { target }) as unknown as Record<string, unknown>
    mounted.push({ target, app })
    await settle()
    return target
}

const part = (root: ParentNode, name: string): HTMLElement | null => root.querySelector<HTMLElement>(`[data-part="${name}"]`)
const parts = (root: ParentNode, name: string): HTMLElement[] => Array.from(root.querySelectorAll<HTMLElement>(`[data-part="${name}"]`))

const row = (target: HTMLElement, name: string): HTMLElement => {
    // Compared, not selected: an id is any non-empty string.
    const found = parts(target, 'studio-preset-row').find((el) => el.dataset.presetId === idOf(name))
    if (!found) throw new Error('row not found: ' + name)
    return found
}

async function click(element: Element | null): Promise<void> {
    if (!(element instanceof HTMLElement)) throw new Error('control not found')
    element.click()
    await settle()
}

async function answer(value: boolean): Promise<void> {
    const next = confirms.pending.shift()
    if (!next) throw new Error('no confirmation is open')
    next.settle(value)
    await settle()
}

async function menuAction(target: HTMLElement, name: string, partName: string): Promise<void> {
    await click(row(target, name).querySelector('[data-part="studio-preset-menu-button"]'))
    await click(row(target, name).querySelector(`[data-part="${partName}"]`))
}

async function keptPoint(pid: string, kind: string, aiModel: string): Promise<void> {
    const result = await real.capture([{ pid, kind, name: pid, slot: { id: pid, name: 'old', aiModel } as unknown as botPreset }], { now: 1, liveIds: new Set(DBState.db.botPresets.map((p) => p.id!)), protect: [] })
    if (!result.ok) throw new Error('capture failed')
}

function pressBack(): boolean {
    const result = window.__risuTaniumBack?.()
    flushSync()
    return result === true
}

beforeEach(() => {
    confirms.pending.length = 0
    confirms.asked.length = 0
    history.editText.mockClear()
    history.closeOpenStep.mockClear()
    backend = createMemoryBackend()
    real = createPresetKeepStore(backend)
    keep.open = async () => real
    resetBackHandlersForTests()
    installBackGuard({ showToast: vi.fn() })
    studioScreen.presetSheetOpen = true
    studioScreen.selectedOwnerKey = null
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

describe('Restore points in the row menu', () => {
    test('T3 a row that is not active opens the sheet for its own id, and closing returns focus to that row\'s menu button', async () => {
        installDb(['P0', 'P1', 'P2'], 0)
        await keptPoint(idOf('P2'), 'manual', 'two')
        await keptPoint(idOf('P0'), 'manual', 'zero')
        await keptPoint(idOf('P0'), 'quiet', 'zero2')
        const target = await mountSheet()
        await menuAction(target, 'P2', 'studio-preset-restore-points')
        expect(part(target, 'preset-keep-sheet')).not.toBeNull()
        expect(part(target, 'preset-keep-sheet')!.querySelector('h2')!.textContent).toContain('P2')
        expect(parts(target, 'preset-keep-row')).toHaveLength(1)
        // The menu is reset behind the sheet.
        expect(part(target, 'studio-preset-menu')).toBeNull()
        await click(part(target, 'preset-keep-close'))
        expect(part(target, 'preset-keep-sheet')).toBeNull()
        expect(document.activeElement).toBe(row(target, 'P2').querySelector('[data-part="studio-preset-menu-button"]'))
        // The page behind stays: the Manage presets sheet is still open.
        expect(studioScreen.presetSheetOpen).toBe(true)
    })

    test('T3 the active row offers it too (MC-5765 kept), and a restore from the sheet rewrites that preset', async () => {
        installDb(['P0', 'P1'], 0)
        await keptPoint(idOf('P0'), 'manual', 'restored-model')
        const target = await mountSheet()
        await menuAction(target, 'P0', 'studio-preset-restore-points')
        await click(part(target, 'preset-keep-restore'))
        await answer(true)
        expect(DBState.db.botPresets[0].aiModel).toBe('restored-model')
        expect(part(target, 'preset-keep-status')!.textContent?.trim()).toBe(language.presetRestored)
        expect(confirms.asked).toHaveLength(1)
    })

    test('T3 an id that needs escaping in a selector still closes the sheet and finds its row', async () => {
        installDb(['P0', 'P1'], 0)
        DBState.db.botPresets[1].id = 'we"ird\\id'
        const target = await mountSheet()
        await menuAction(target, 'P1', 'studio-preset-restore-points')
        await click(part(target, 'preset-keep-close'))
        expect(part(target, 'preset-keep-sheet')).toBeNull()
        expect(document.activeElement).toBe(row(target, 'P1').querySelector('[data-part="studio-preset-menu-button"]'))
    })
})

describe('Recently deleted in the sheet', () => {
    test('T3 a preset removed in the sheet is listed, and restoring it puts it back at the end', async () => {
        installDb(['P0', 'P1', 'P2'], 0)
        const target = await mountSheet()
        await menuAction(target, 'P1', 'studio-preset-delete')
        await answer(true)
        expect(names()).toEqual(['P0', 'P2'])
        await click(part(target, 'preset-trash-toggle'))
        expect(parts(target, 'preset-trash-row').map((r) => r.textContent)).toEqual([expect.stringContaining('P1')])
        await click(part(target, 'preset-trash-restore'))
        expect(names()).toEqual(['P0', 'P2', 'P1'])
        expect(parts(target, 'preset-trash-row')).toHaveLength(0)
    })

    test('T3 Delete all in the Studio section asks with the count and removes every listed marker', async () => {
        installDb(['P0', 'P1'], 0)
        await real.trash({ pid: 'm1', preset: { name: 'One', id: 'm1' } as botPreset, now: Date.now() - 86_400_000 })
        await real.trash({ pid: 'm2', preset: { name: 'Two', id: 'm2' } as botPreset, now: Date.now() - 2 * 86_400_000 })
        const target = await mountSheet()
        await click(part(target, 'preset-trash-toggle'))
        expect(parts(target, 'preset-trash-row')).toHaveLength(2)
        await click(part(target, 'preset-trash-delete-all'))
        expect(confirms.asked).toEqual([language.presetTrashEmptyConfirm(2)])
        await answer(true)
        expect(backend.data.has(markerKey('m1'))).toBe(false)
        expect(backend.data.has(markerKey('m2'))).toBe(false)
        expect(parts(target, 'preset-trash-row')).toHaveLength(0)
    })
})

describe('Back', () => {
    test('T6 one press closes the restore-points sheet only; the section and the Manage presets sheet stay, then the section, then the sheet', async () => {
        installDb(['P0', 'P1'], 0)
        const target = await mountSheet()
        await click(part(target, 'preset-trash-toggle'))
        await menuAction(target, 'P1', 'studio-preset-restore-points')
        expect(part(target, 'preset-keep-sheet')).not.toBeNull()
        expect(pressBack()).toBe(true)
        expect(part(target, 'preset-keep-sheet')).toBeNull()
        expect(part(target, 'preset-trash-toggle')!.getAttribute('aria-expanded')).toBe('true')
        expect(studioScreen.presetSheetOpen).toBe(true)
        expect(pressBack()).toBe(true)
        expect(part(target, 'preset-trash-toggle')!.getAttribute('aria-expanded')).toBe('false')
        expect(studioScreen.presetSheetOpen).toBe(true)
        expect(pressBack()).toBe(true)
        expect(studioScreen.presetSheetOpen).toBe(false)
    })
})
