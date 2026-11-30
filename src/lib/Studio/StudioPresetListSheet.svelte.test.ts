// @vitest-environment happy-dom

/**
 * The "Manage presets" sheet mounted over the real preset list actions and a real `$state` database. The alert confirm
 * is a mock the test answers; the history service is a stub that records the name step the sheet asks for.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'
import type { RisuEnvironmentLabel } from 'src/ts/platform'

//#region module mocks

const confirms = vi.hoisted(() => {
    const pending: Array<{ message: string, settle: (answer: boolean) => void }> = []
    return {
        pending,
        ask: (message: string) => new Promise<boolean>((settle) => { pending.push({ message, settle }) }),
    }
})
const exportCalls = vi.hoisted(() => ({ single: vi.fn(), bundle: vi.fn(), pick: vi.fn() }))
const history = vi.hoisted(() => ({
    editText: vi.fn((..._args: unknown[]) => ({ ok: true }) as { ok: boolean, reason?: string }),
    closeOpenStep: vi.fn(),
}))

vi.mock(import('src/ts/studio/presetListActions'), async (importOriginal) => ({ ...(await importOriginal()), exportPresetById: exportCalls.single, exportBundleByIds: exportCalls.bundle, importPresetsFromPicker: exportCalls.pick }))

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

// A working keep store, so a delete shows the plain confirm (the unavailable-store line is covered in presetListActions).
vi.mock('src/ts/storage/presetKeep/idb', async () => {
    const { createPresetKeepStore } = await import('src/ts/storage/presetKeep/adapter')
    const { createMemoryBackend } = await import('src/ts/storage/presetKeep/memory')
    const store = createPresetKeepStore(createMemoryBackend())
    return { getPresetKeepStore: async () => store }
})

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

//#endregion

import { language } from 'src/lang'
import { assignPresetIds } from 'src/ts/storage/presetMeta'
import { studioScreen } from 'src/ts/studio/studioScreen.svelte'
import { resetToastHostForTests, toastHost } from 'src/ts/toast/toastHost.svelte'
import { DBState } from 'src/ts/stores.svelte'
import StudioPresetListSheet from './StudioPresetListSheet.svelte'

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

async function settle(): Promise<void> {
    await sleep(10)
    flushSync()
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

const names = () => DBState.db.botPresets.map((p) => p.name)
const idOf = (name: string) => DBState.db.botPresets.find((p) => p.name === name)!.id!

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

const row = (target: HTMLElement, name: string): HTMLElement => {
    const found = target.querySelector<HTMLElement>(`[data-part="studio-preset-row"][data-preset-id="${idOf(name)}"]`)
    if (!found) throw new Error('row not found: ' + name)
    return found
}

async function click(element: Element | null): Promise<void> {
    if (!(element instanceof HTMLElement)) throw new Error('control not found')
    element.click()
    await settle()
}

async function menuAction(target: HTMLElement, name: string, part: string): Promise<void> {
    await click(row(target, name).querySelector('[data-part="studio-preset-menu-button"]'))
    await click(row(target, name).querySelector(`[data-part="${part}"]`))
}

beforeEach(() => {
    confirms.pending.length = 0
    history.editText.mockClear()
    history.closeOpenStep.mockClear()
    studioScreen.presetSheetOpen = true
    studioScreen.selectedOwnerKey = null
})

afterEach(async () => {
    for (const m of mounted) {
        await unmount(m.app as never)
        m.target.remove()
    }
    mounted = []
})

describe('the Manage presets sheet', () => {
    test('lists every preset in list order and marks the active one', async () => {
        installDb(['P0', 'P1', 'P2'], 1)
        const target = await mountSheet()
        const rows = [...target.querySelectorAll('[data-part="studio-preset-row"]')]
        expect(rows.map((r) => r.querySelector('[data-part="studio-preset-open"] span')?.textContent)).toEqual(['P0', 'P1', 'P2'])
        expect(rows.map((r) => r.querySelector('[data-part="studio-preset-active"]') !== null)).toEqual([false, true, false])
    })

    test('L-a11: Use in chats moves the badge and the sheet stays open', async () => {
        installDb(['P0', 'P1', 'P2'], 0)
        const target = await mountSheet()
        await menuAction(target, 'P2', 'studio-preset-use')
        expect(DBState.db.botPresetsId).toBe(2)
        expect(row(target, 'P2').querySelector('[data-part="studio-preset-active"]')).not.toBeNull()
        expect(row(target, 'P0').querySelector('[data-part="studio-preset-active"]')).toBeNull()
        expect(studioScreen.presetSheetOpen).toBe(true)
    })

    test('New adds a preset that is highlighted, and the active preset is unchanged', async () => {
        installDb(['P0', 'P1'], 1)
        const target = await mountSheet()
        await click(target.querySelector('[data-part="studio-preset-new"]'))
        expect(names()).toEqual(['P0', 'P1', language.studioPresetNewName])
        expect(DBState.db.botPresetsId).toBe(1)
        expect(target.querySelectorAll('[data-part="studio-preset-row"]').length).toBe(3)
    })

    test('Copy appends the copy of the chosen row', async () => {
        installDb(['P0', 'P1'], 0)
        const target = await mountSheet()
        await menuAction(target, 'P1', 'studio-preset-copy')
        expect(names()).toEqual(['P0', 'P1', 'P1' + language.studioPresetCopySuffix])
    })

    test('Delete asks classic\'s confirm, removes the row and keeps the active preset', async () => {
        installDb(['P0', 'P1', 'P2'], 1)
        const target = await mountSheet()
        await menuAction(target, 'P2', 'studio-preset-delete')
        expect(confirms.pending[0].message).toBe(`${language.removeConfirm}P2`)
        confirms.pending[0].settle(true)
        await settle()
        expect(names()).toEqual(['P0', 'P1'])
        expect(DBState.db.botPresetsId).toBe(1)
        expect(target.querySelectorAll('[data-part="studio-preset-row"]').length).toBe(2)
    })

    test('L-a7: an import adds presets while a row menu is open; the open menu still acts on its own preset', async () => {
        installDb(['P0', 'P1'], 0)
        const target = await mountSheet()
        const id = idOf('P1')
        await click(row(target, 'P1').querySelector('[data-part="studio-preset-menu-button"]'))
        DBState.db.botPresets = [{ name: 'X', id: 'x-new' } as never, ...DBState.db.botPresets]
        DBState.db.botPresetsId = 1
        flushSync()
        await click(target.querySelector(`[data-preset-id="${id}"] [data-part="studio-preset-use"]`))
        expect(DBState.db.botPresets[DBState.db.botPresetsId].id).toBe(id)
    })

    test('L-a7: an action whose preset is gone says so and changes nothing', async () => {
        installDb(['P0', 'P1'], 0)
        const target = await mountSheet()
        await click(row(target, 'P1').querySelector('[data-part="studio-preset-menu-button"]'))
        const use = row(target, 'P1').querySelector<HTMLElement>('[data-part="studio-preset-use"]')!
        DBState.db.botPresets = DBState.db.botPresets.filter((p) => p.name !== 'P1')
        use.click()
        await settle()
        expect(names()).toEqual(['P0'])
        expect(DBState.db.botPresetsId).toBe(0)
        expect(target.querySelector('[data-part="studio-preset-message"]')?.textContent).toBe(language.studioRefusalPresetGone)
    })

    test('L-a2: a tap before the list re-renders resolves by its own id, not its stale index', async () => {
        installDb(['P0', 'P1', 'P2'], 0)
        const target = await mountSheet()
        await click(row(target, 'P2').querySelector('[data-part="studio-preset-menu-button"]'))
        const use = row(target, 'P2').querySelector<HTMLElement>('[data-part="studio-preset-use"]')!
        DBState.db.botPresets = DBState.db.botPresets.filter((p) => p.name !== 'P1')
        use.click()
        await settle()
        expect(names()).toEqual(['P0', 'P2'])
        expect(DBState.db.botPresets[DBState.db.botPresetsId].name).toBe('P2')
    })

    test('opening a row closes the sheet and selects that preset by its current index', async () => {
        installDb(['P0', 'P1', 'P2'], 0)
        const target = await mountSheet()
        await click(row(target, 'P2').querySelector('[data-part="studio-preset-open"]'))
        expect(studioScreen.presetSheetOpen).toBe(false)
        expect(studioScreen.selectedOwnerKey).toBe('preset:2')
        expect(studioScreen.selectedPresetId).toBe(idOf('P2'))
    })

    test('L-a10: rename asks the presetName step with the typed name, as one closed step; an empty name is allowed', async () => {
        installDb(['P0', 'P1'], 0)
        const target = await mountSheet()
        await menuAction(target, 'P1', 'studio-preset-rename')
        const input = row(target, 'P1').querySelector<HTMLInputElement>('[data-part="studio-preset-rename-input"]')!
        input.value = ''
        input.dispatchEvent(new Event('input', { bubbles: true }))
        await click(row(target, 'P1').querySelector('[data-part="studio-preset-rename-apply"]'))
        expect(history.editText).toHaveBeenCalledWith(`preset:${idOf('P1')}`, 'presetName', '', 'single')
        expect(history.closeOpenStep).toHaveBeenCalledTimes(1)
        expect(row(target, 'P1').querySelector('[data-part="studio-preset-menu"]')).toBeNull()
    })

    test('L-a10: a refused rename shows the gone text', async () => {
        installDb(['P0', 'P1'], 0)
        history.editText.mockReturnValueOnce({ ok: false, reason: 'gone' })
        const target = await mountSheet()
        await menuAction(target, 'P1', 'studio-preset-rename')
        await click(row(target, 'P1').querySelector('[data-part="studio-preset-rename-apply"]'))
        expect(target.querySelector('[data-part="studio-preset-message"]')?.textContent).toBe(language.studioRefusalPresetGone)
    })

    test('the footer names what stays in the classic editor', async () => {
        installDb(['P0'], 0)
        const target = await mountSheet()
        expect(target.querySelector('[data-part="studio-preset-classic-note"]')?.textContent).toBe(language.studioPresetClassicOnly)
    })
})

describe('folders in the sheet (stage b)', () => {
    function installFolders(): void {
        installDb(['P0', 'P1', 'P2', 'P3'], 0)
        DBState.db.presetFolders = [{ id: 'fa', name: 'Alpha' }, { id: 'fb', name: 'Beta' }]
        DBState.db.botPresets[1].folderId = 'fb'
        DBState.db.botPresets[3].folderId = 'fa'
    }
    const order = (target: HTMLElement) => [...target.querySelectorAll('[data-part="studio-preset-folder"], [data-part="studio-preset-row"], [data-part="studio-preset-loose-heading"]')].map((el) => el.getAttribute('data-part') === 'studio-preset-folder' ? 'F:' + el.querySelector('[data-part="studio-preset-folder-toggle"] span.font-bold')?.textContent : el.getAttribute('data-part') === 'studio-preset-row' ? el.querySelector('[data-part="studio-preset-open"] span')?.textContent : '--')
    const folderEl = (target: HTMLElement, id: string) => target.querySelector<HTMLElement>(`[data-part="studio-preset-folder"][data-folder-id="${id}"]`)!

    beforeEach(() => { localStorage.clear() })

    test('L-b5: folders in folder order, then the unfoldered presets', async () => {
        installFolders()
        const target = await mountSheet()
        expect(order(target)).toEqual(['F:Alpha', 'P3', 'F:Beta', 'P1', '--', 'P0', 'P2'])
    })

    test('L-b5: collapse hides the rows, is stored per device and is restored on the next mount', async () => {
        installFolders()
        let target = await mountSheet()
        await click(folderEl(target, 'fa').querySelector('[data-part="studio-preset-folder-toggle"]'))
        expect(order(target)).toEqual(['F:Alpha', 'F:Beta', 'P1', '--', 'P0', 'P2'])
        for (const m of mounted) { await unmount(m.app as never); m.target.remove() }
        mounted = []
        target = await mountSheet()
        expect(order(target)).toEqual(['F:Alpha', 'F:Beta', 'P1', '--', 'P0', 'P2'])
        await click(folderEl(target, 'fa').querySelector('[data-part="studio-preset-folder-toggle"]'))
        expect(localStorage.getItem('risuStudio.presetFolders.collapsed')).toBeNull()
    })

    test('L-b1: New folder adds a trimmed folder; an empty name shows the required text and adds nothing', async () => {
        installFolders()
        const target = await mountSheet()
        await click(target.querySelector('[data-part="studio-preset-folder-new"]'))
        const input = target.querySelector<HTMLInputElement>('[data-part="studio-preset-folder-input"]')!
        input.value = '   '
        input.dispatchEvent(new Event('input', { bubbles: true }))
        await click(target.querySelector('[data-part="studio-preset-folder-add"]'))
        expect(DBState.db.presetFolders.length).toBe(2)
        expect(target.querySelector('[data-part="studio-preset-message"]')?.textContent).toBe(language.studioPresetFolderRequired)
        input.value = ' Gamma '
        input.dispatchEvent(new Event('input', { bubbles: true }))
        await click(target.querySelector('[data-part="studio-preset-folder-add"]'))
        expect(DBState.db.presetFolders.map((f) => f.name)).toEqual(['Alpha', 'Beta', 'Gamma'])
        expect(order(target)).toContain('F:Gamma')
    })

    test('L-b1: Rename folder writes the new name; empty keeps the form open with the required text', async () => {
        installFolders()
        const target = await mountSheet()
        const f = folderEl(target, 'fa')
        await click(f.querySelector('[data-part="studio-preset-folder-menu-button"]'))
        await click(f.querySelector('[data-part="studio-preset-folder-rename"]'))
        const input = f.querySelector<HTMLInputElement>('[data-part="studio-preset-folder-rename-input"]')!
        input.value = ''
        input.dispatchEvent(new Event('input', { bubbles: true }))
        await click(f.querySelector('[data-part="studio-preset-folder-rename-apply"]'))
        expect(DBState.db.presetFolders[0].name).toBe('Alpha')
        expect(f.querySelector('[data-part="studio-preset-folder-rename-input"]')).not.toBeNull()
        input.value = 'Renamed'
        input.dispatchEvent(new Event('input', { bubbles: true }))
        await click(f.querySelector('[data-part="studio-preset-folder-rename-apply"]'))
        expect(DBState.db.presetFolders[0].name).toBe('Renamed')
        expect(f.querySelector('[data-part="studio-preset-folder-menu"]')).toBeNull()
    })

    test('L-b2: Move to folder from the row menu puts that preset in the chosen folder and No folder takes it out', async () => {
        installFolders()
        const target = await mountSheet()
        await menuAction(target, 'P2', 'studio-preset-move')
        await click(row(target, 'P2').querySelector('[data-part="studio-preset-move-to"][data-folder-id="fb"]'))
        expect(DBState.db.botPresets.find((p) => p.name === 'P2')!.folderId).toBe('fb')
        expect(order(target)).toEqual(['F:Alpha', 'P3', 'F:Beta', 'P1', 'P2', '--', 'P0'])
        await menuAction(target, 'P2', 'studio-preset-move')
        await click(row(target, 'P2').querySelector('[data-part="studio-preset-move-none"]'))
        expect('folderId' in DBState.db.botPresets.find((p) => p.name === 'P2')!).toBe(false)
    })

    test('L-b2: a move tapped after the list changed goes to the preset that holds the id', async () => {
        installFolders()
        const target = await mountSheet()
        await menuAction(target, 'P2', 'studio-preset-move')
        const choice = row(target, 'P2').querySelector<HTMLElement>('[data-part="studio-preset-move-to"][data-folder-id="fa"]')!
        DBState.db.botPresets = DBState.db.botPresets.filter((p) => p.name !== 'P0')
        choice.click()
        await settle()
        expect(DBState.db.botPresets.map((p) => [p.name, p.folderId])).toEqual([['P1', 'fb'], ['P2', 'fa'], ['P3', 'fa']])
    })

    test('L-b4: a dangling folder id shows the preset under No folder and it can be moved', async () => {
        installFolders()
        DBState.db.botPresets[2].folderId = 'gone'
        const target = await mountSheet()
        expect(order(target)).toEqual(['F:Alpha', 'P3', 'F:Beta', 'P1', '--', 'P0', 'P2'])
        await menuAction(target, 'P2', 'studio-preset-move')
        await click(row(target, 'P2').querySelector('[data-part="studio-preset-move-to"][data-folder-id="fa"]'))
        expect(DBState.db.botPresets[2].folderId).toBe('fa')
    })

    test('L-b3: Delete folder confirms with the count, leaves every preset and unfolders its members', async () => {
        installFolders()
        const target = await mountSheet()
        const f = folderEl(target, 'fb')
        await click(f.querySelector('[data-part="studio-preset-folder-menu-button"]'))
        await click(f.querySelector('[data-part="studio-preset-folder-delete"]'))
        expect(confirms.pending[0].message).toBe(language.studioPresetFolderDeleteConfirm(1))
        confirms.pending[0].settle(true)
        await settle()
        expect(names()).toEqual(['P0', 'P1', 'P2', 'P3'])
        expect(DBState.db.presetFolders.map((f) => f.id)).toEqual(['fa'])
        expect(order(target)).toEqual(['F:Alpha', 'P3', '--', 'P0', 'P1', 'P2'])
    })

    test('folder order buttons move the folder and are disabled at the ends', async () => {
        installFolders()
        const target = await mountSheet()
        await click(folderEl(target, 'fa').querySelector('[data-part="studio-preset-folder-menu-button"]'))
        expect(folderEl(target, 'fa').querySelector<HTMLButtonElement>('[data-part="studio-preset-folder-up"]')!.disabled).toBe(true)
        await click(folderEl(target, 'fa').querySelector('[data-part="studio-preset-folder-down"]'))
        expect(DBState.db.presetFolders.map((f) => f.id)).toEqual(['fb', 'fa'])
    })

    test('New preset from a folder menu lands in that folder', async () => {
        installFolders()
        const target = await mountSheet()
        await click(folderEl(target, 'fb').querySelector('[data-part="studio-preset-folder-menu-button"]'))
        await click(folderEl(target, 'fb').querySelector('[data-part="studio-preset-folder-new-preset"]'))
        const created = DBState.db.botPresets[4]
        expect(created.name).toBe(language.studioPresetNewName)
        expect(created.folderId).toBe('fb')
        expect(DBState.db.botPresetsId).toBe(0)
    })

    test('L-b7: folders that appear in the store while the sheet is open (a bundle import) show at once', async () => {
        installDb(['P0'], 0)
        const target = await mountSheet()
        expect(order(target)).toEqual(['P0'])
        DBState.db.presetFolders = [{ id: 'imp', name: 'Imported' }]
        DBState.db.botPresets = [...DBState.db.botPresets, { name: 'P9', id: 'p9', folderId: 'imp' } as never]
        flushSync()
        expect(order(target)).toEqual(['F:Imported', 'P9', '--', 'P0'])
    })

    test('an open folder menu follows its folder when the folders are reordered or one is deleted', async () => {
        installFolders()
        const target = await mountSheet()
        await click(folderEl(target, 'fa').querySelector('[data-part="studio-preset-folder-menu-button"]'))
        await click(folderEl(target, 'fa').querySelector('[data-part="studio-preset-folder-down"]'))
        expect(folderEl(target, 'fa').querySelector('[data-part="studio-preset-folder-menu"]')).not.toBeNull()
        expect(folderEl(target, 'fb').querySelector('[data-part="studio-preset-folder-menu"]')).toBeNull()
        await click(folderEl(target, 'fb').querySelector('[data-part="studio-preset-folder-menu-button"]'))
        await click(folderEl(target, 'fb').querySelector('[data-part="studio-preset-folder-delete"]'))
        confirms.pending[0].settle(true)
        await settle()
        expect(folderEl(target, 'fa').querySelector('[data-part="studio-preset-folder-menu"]')).not.toBeNull()
    })

    test('a storage that throws leaves the folders expanded and the toggle still works', async () => {
        installFolders()
        const spy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied') })
        const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full') })
        try {
            const target = await mountSheet()
            await click(folderEl(target, 'fa').querySelector('[data-part="studio-preset-folder-toggle"]'))
            expect(order(target)).toEqual(['F:Alpha', 'F:Beta', 'P1', '--', 'P0', 'P2'])
        } finally {
            spy.mockRestore()
            set.mockRestore()
        }
    })
})

describe('slots and reorder in the sheet (stage c)', () => {
    const slotBadge = (target: HTMLElement, name: string) => row(target, name).querySelector('[data-part="studio-preset-slot"]')?.textContent ?? null
    const chooseSlot = async (target: HTMLElement, name: string, n: number | 'none') => {
        await menuAction(target, name, 'studio-preset-slot-menu')
        await click(row(target, name).querySelector(n === 'none' ? '[data-part="studio-preset-slot-none"]' : `[data-part="studio-preset-slot-choice"][data-slot="${n}"]`))
    }
    const rowOrder = (target: HTMLElement) => [...target.querySelectorAll('[data-part="studio-preset-row"] [data-part="studio-preset-open"] span:first-child')].map((el) => el.textContent)

    beforeEach(() => { resetToastHostForTests() })

    test('L-c1: the badge shows only on the preset the Ctrl+n resolver picks', async () => {
        installDb(['P0', 'P1', 'P2'], 0)
        DBState.db.botPresets[1].slot = 3
        DBState.db.botPresets[2].slot = 3
        const target = await mountSheet()
        expect([slotBadge(target, 'P0'), slotBadge(target, 'P1'), slotBadge(target, 'P2')]).toEqual([null, '3', null])
    })

    test('a free slot is assigned from the row menu, the badge appears and the Undo toast is delivered while the sheet is open (L-c2)', async () => {
        installDb(['P0', 'P1'], 0)
        const target = await mountSheet()
        await chooseSlot(target, 'P1', 5)
        expect(slotBadge(target, 'P1')).toBe('5')
        expect(toastHost.suspended).toBe(false)
        expect(toastHost.visible.length).toBe(1)
    })

    test('L-c2: a slot another preset holds opens the swap confirm; cancel writes nothing, Swap swaps as the Hotkeys plan does', async () => {
        installDb(['P0', 'P1'], 0)
        DBState.db.botPresets[0].slot = 1
        DBState.db.botPresets[1].slot = 2
        const target = await mountSheet()
        await chooseSlot(target, 'P1', 1)
        const panel = target.querySelector('[data-part="studio-preset-slot-conflict"]')!
        expect(panel.textContent).toContain(language.settingsShellHkConflict('P0'))
        expect(panel.textContent).toContain(language.settingsShellHkSwapOutcome('P0', language.settingsShellHkPresetSlot(2)))
        await click(target.querySelector('[data-part="studio-preset-slot-cancel"]'))
        expect(DBState.db.botPresets.map((p) => p.slot)).toEqual([1, 2])
        expect(target.querySelector('[data-part="studio-preset-slot-conflict"]')).toBeNull()
        expect(toastHost.visible.length).toBe(0)
        await chooseSlot(target, 'P1', 1)
        await click(target.querySelector('[data-part="studio-preset-slot-swap"]'))
        expect(DBState.db.botPresets.map((p) => p.slot)).toEqual([2, 1])
        expect(toastHost.visible.length).toBe(1)
    })

    test('L-c2: a preset deleted while the swap confirm is open closes the confirm and writes nothing for it', async () => {
        installDb(['P0', 'P1', 'P2'], 0)
        DBState.db.botPresets[0].slot = 1
        DBState.db.botPresets[1].slot = 2
        const target = await mountSheet()
        await chooseSlot(target, 'P1', 1)
        DBState.db.botPresets = DBState.db.botPresets.filter((p) => p.name !== 'P1')
        flushSync()
        await settle()
        expect(target.querySelector('[data-part="studio-preset-slot-conflict"]')).toBeNull()
        expect(DBState.db.botPresets.map((p) => p.slot)).toEqual([1, undefined])
    })

    test('L-c3: None clears the shown slot', async () => {
        installDb(['P0', 'P1'], 0)
        DBState.db.botPresets[1].slot = 4
        const target = await mountSheet()
        await chooseSlot(target, 'P1', 'none')
        expect(DBState.db.botPresets[1].slot).toBeUndefined()
        expect(slotBadge(target, 'P1')).toBeNull()
    })

    test('L-c4: Move up and Move down reorder the list; the first row cannot go up', async () => {
        installDb(['P0', 'P1', 'P2'], 1)
        const target = await mountSheet()
        await click(row(target, 'P0').querySelector('[data-part="studio-preset-menu-button"]'))
        expect(row(target, 'P0').querySelector<HTMLButtonElement>('[data-part="studio-preset-up"]')!.disabled).toBe(true)
        await menuAction(target, 'P2', 'studio-preset-up')
        expect(rowOrder(target)).toEqual(['P0', 'P2', 'P1'])
        expect(DBState.db.botPresets[DBState.db.botPresetsId].name).toBe('P1')
        await menuAction(target, 'P0', 'studio-preset-down')
        expect(rowOrder(target)).toEqual(['P2', 'P0', 'P1'])
    })

    test('L-c4: dropping a dragged handle on another row moves it there, same as the steps', async () => {
        installDb(['P0', 'P1', 'P2'], 0)
        const target = await mountSheet()
        const store = new Map<string, string>()
        const dataTransfer = { types: ['application/x-risu-studio-preset'], setData: (k: string, v: string) => { store.set(k, v) }, getData: (k: string) => store.get(k) ?? '' }
        const start = new Event('dragstart', { bubbles: true }); Object.assign(start, { dataTransfer })
        row(target, 'P0').querySelector('[data-part="studio-preset-drag"]')!.dispatchEvent(start)
        const drop = new Event('drop', { bubbles: true, cancelable: true }); Object.assign(drop, { dataTransfer })
        row(target, 'P2').dispatchEvent(drop)
        await settle()
        expect(rowOrder(target)).toEqual(['P1', 'P2', 'P0'])
        expect(toastHost.visible.length).toBe(1)
    })

    test('the Undo toast of a reorder restores the order', async () => {
        installDb(['P0', 'P1', 'P2'], 0)
        const target = await mountSheet()
        await menuAction(target, 'P2', 'studio-preset-up')
        await toastHost.activate(toastHost.visible[0].id)
        await settle()
        expect(rowOrder(target)).toEqual(['P0', 'P1', 'P2'])
    })

    test('a move to a folder offers Undo that puts the preset back', async () => {
        installDb(['P0', 'P1'], 0)
        DBState.db.presetFolders = [{ id: 'fa', name: 'Alpha' }]
        const target = await mountSheet()
        await menuAction(target, 'P1', 'studio-preset-move')
        await click(row(target, 'P1').querySelector('[data-part="studio-preset-move-to"][data-folder-id="fa"]'))
        expect(DBState.db.botPresets[1].folderId).toBe('fa')
        await toastHost.activate(toastHost.visible[0].id)
        await settle()
        expect(DBState.db.botPresets[1].folderId).toBeUndefined()
    })
})

describe('export and import in the sheet (stage d)', () => {
    const part = (target: HTMLElement, name: string) => target.querySelector<HTMLElement>(`[data-part="${name}"]`)
    const ticks = (target: HTMLElement) => [...target.querySelectorAll<HTMLInputElement>('[data-part="studio-preset-select"]')]

    beforeEach(() => {
        resetToastHostForTests()
        exportCalls.single.mockReset().mockResolvedValue({ ok: true })
        exportCalls.bundle.mockReset().mockResolvedValue({ ok: true })
        exportCalls.pick.mockReset().mockResolvedValue({ ok: true })
    })

    test('the row Export passes the id of that row', async () => {
        installDb(['P0', 'P1', 'P2'], 0)
        const target = await mountSheet()
        await menuAction(target, 'P1', 'studio-preset-export')
        expect(exportCalls.single).toHaveBeenCalledTimes(1)
        expect(exportCalls.single).toHaveBeenCalledWith(idOf('P1'))
    })

    test('select mode shows a checkbox per row, and Export selected sends the ticked ids in list order', async () => {
        installDb(['P0', 'P1', 'P2'], 0)
        const target = await mountSheet()
        expect(ticks(target).length).toBe(0)
        await click(part(target, 'studio-preset-select-mode'))
        expect(ticks(target).length).toBe(3)
        expect((part(target, 'studio-preset-export-selected') as HTMLButtonElement).disabled).toBe(true)
        await click(ticks(target)[2])
        await click(ticks(target)[0])
        await click(part(target, 'studio-preset-export-selected'))
        expect(exportCalls.bundle).toHaveBeenCalledWith([idOf('P0'), idOf('P2')])
        expect(ticks(target).length).toBe(0)
    })

    test('Select all ticks every row and a second press clears them; Cancel leaves select mode', async () => {
        installDb(['P0', 'P1'], 0)
        const target = await mountSheet()
        await click(part(target, 'studio-preset-select-mode'))
        await click(part(target, 'studio-preset-select-all'))
        expect(ticks(target).every((box) => box.checked)).toBe(true)
        await click(part(target, 'studio-preset-select-all'))
        expect(ticks(target).some((box) => box.checked)).toBe(false)
        await click(part(target, 'studio-preset-select-cancel'))
        expect(ticks(target).length).toBe(0)
    })

    test('a selection survives a reorder: the ids exported are the ticked presets', async () => {
        installDb(['P0', 'P1', 'P2'], 0)
        const target = await mountSheet()
        await click(part(target, 'studio-preset-select-mode'))
        await click(ticks(target)[1])
        const selectedId = idOf('P1')
        DBState.db.botPresets = [DBState.db.botPresets[1], DBState.db.botPresets[0], DBState.db.botPresets[2]]
        await settle()
        await click(part(target, 'studio-preset-export-selected'))
        expect(exportCalls.bundle).toHaveBeenCalledWith([selectedId])
    })

    test('a selected preset that was deleted is not exported', async () => {
        installDb(['P0', 'P1', 'P2'], 0)
        const target = await mountSheet()
        await click(part(target, 'studio-preset-select-mode'))
        await click(ticks(target)[1])
        await click(ticks(target)[2])
        const kept = idOf('P2')
        DBState.db.botPresets = DBState.db.botPresets.filter((p) => p.name !== 'P1')
        await settle()
        await click(part(target, 'studio-preset-export-selected'))
        expect(exportCalls.bundle).toHaveBeenCalledWith([kept])
    })

    test('a second tap while an export runs does nothing, and the guard releases after a failure', async () => {
        installDb(['P0'], 0)
        const target = await mountSheet()
        let release: (value: { ok: true }) => void = () => {}
        exportCalls.pick.mockReturnValueOnce(new Promise((resolve) => { release = resolve }))
        await click(part(target, 'studio-preset-import'))
        await click(part(target, 'studio-preset-import'))
        expect(exportCalls.pick).toHaveBeenCalledTimes(1)
        release({ ok: true })
        await settle()
        exportCalls.pick.mockRejectedValueOnce(new Error('boom'))
        const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
        await click(part(target, 'studio-preset-import'))
        quiet.mockRestore()
        await click(part(target, 'studio-preset-import'))
        expect(exportCalls.pick).toHaveBeenCalledTimes(3)
    })

    test('the sheet offers Import and a classic button, and no Realm or compare control', async () => {
        installDb(['P0'], 0)
        const target = await mountSheet()
        expect(part(target, 'studio-preset-import')).not.toBeNull()
        expect(part(target, 'studio-preset-classic-button')).not.toBeNull()
        const parts = [...target.querySelectorAll('[data-part]')].map((el) => el.getAttribute('data-part') ?? '')
        expect(parts.filter((p) => /realm|compare|upload/i.test(p))).toEqual([])
    })
})