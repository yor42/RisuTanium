// @vitest-environment jsdom

/**
 * T5-N26, the memo dialog's CMv5 offer, mounted inside the real `CharacterMemoDialog`. New behaviour. M28: the offer skips
 * `commitTyped`, or the CMv5 thumbnail is left out of the import.
 *
 * Plugin storage is built through `writePluginStorageValue` and `writePluginUnitToDb`; the memo controller, the meta writers,
 * the offer core and the import cores are real. MOCKED: the stores module (a plain `DBState`), the save API, alerts, the toast
 * host (a spy), the run module's lock, `findChaIdHolders` and the thumbnail decoder/encoder. A pass says nothing about a real image pipeline or the
 * on-device toast.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    db: {} as Record<string, unknown>,
    requestSaveNow: vi.fn(),
    postUndoToast: vi.fn(),
    alertToast: vi.fn(),
}))

vi.mock('src/ts/globalApi.svelte', () => ({
    requestSaveNow: h.requestSaveNow,
    hasUnsavedSaveMarks: vi.fn(() => false),
    requestNetSweep: vi.fn(),
    isSavingStopped: () => false,
    saveAsset: vi.fn(async () => 'assets/thumb.jpg'),
    pieceStoreOrNull: vi.fn(async () => null),
}))
vi.mock('src/ts/alert', () => ({ alertNormal: vi.fn(), alertError: vi.fn(), alertToast: h.alertToast }))
vi.mock('src/ts/toast/toastHost.svelte', () => ({ postUndoToast: h.postUndoToast }))
vi.mock('src/ts/characterMetaNotice', () => ({ announceCharMetaUnreadable: vi.fn() }))
vi.mock('src/ts/draftContentOrphanGate', () => ({ flushPersistedDrafts: vi.fn(() => false) }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: h, alertStore: writable({ type: 'none', msg: '' }) }))
vi.mock('src/ts/process/coldstorage.svelte', () => ({ readColdStorageItem: vi.fn() }))
vi.mock('src/ts/storage/store2/residencyActive', () => ({ getResidency: () => ({}) }))
// Undo refreshes the module list only after it removes a module row, which a memo import never adds; the real module
// loads the character and parser stores this file does not stand in.
vi.mock('src/ts/process/modules', () => ({ refreshModules: vi.fn() }))
vi.mock('src/ts/process/coldCharacterRestore', () => ({
    findChaIdHolders: (chaId: string): number[] => {
        const found: number[] = []
        const characters = (h.db.characters ?? []) as Array<{ chaId?: string }>
        characters.forEach((slot, index) => { if (slot.chaId === chaId) { found.push(index) } })
        return found
    },
}))
// The run module (the library walk) is not under test here: only the lock and the commit deps Undo reads are stood in.
vi.mock('src/ts/pluginImport/run', () => ({
    takeRunLock: () => new AbortController(),
    releaseRunLock: vi.fn(),
    productionRunDeps: () => ({ commit: { requestSaveNow: h.requestSaveNow } }),
    ownerPass: vi.fn(),
    storedFolderDoc: vi.fn(),
}))
vi.mock('src/ts/characterMetaThumb', async (importOriginal) => {
    const actual = await importOriginal<typeof import('src/ts/characterMetaThumb')>()
    return {
        ...actual,
        pageThumbDeps: {
            decode: async () => ({ source: {} as CanvasImageSource, width: 480, height: 640, release: () => {} }),
            encodeJpeg: async () => new Uint8Array(1000),
        },
    }
})

import { language } from 'src/lang'
import { importMarker, readCharMeta } from 'src/ts/characterMeta'
import { installBackGuard, resetBackHandlersForTests } from 'src/ts/backHandlers'
import { writePluginStorageValue, writePluginUnitToDb } from 'src/ts/plugins/apiV3/pluginColdStorage'
import type { PluginColdStorageDb } from 'src/ts/plugins/apiV3/pluginColdStorage'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import CharacterMemoDialog from 'src/lib/Others/CharacterMemoDialog.svelte'

const PNG = `data:image/png;base64,${btoa('synthetic')}`

const db = h as unknown as { db: Record<string, unknown> }
const entryOf = (): { memo?: string, thumb?: string } | undefined => {
    const read = readCharMeta(db.db.risutaniumCharMeta)
    return read.kind === 'readable' ? read.value.entries.find((entry) => entry.chaId === 'A') : undefined
}

async function putPlugin(key: string, value: unknown): Promise<void> {
    const plugin = db.db as unknown as PluginColdStorageDb
    await writePluginStorageValue(plugin, () => plugin, key, value, writePluginUnitToDb(() => plugin), () => `unit-${key}`, true)
}

let mounted: ReturnType<typeof mount> | null = null
let target: HTMLElement

async function open(props: { initial?: string, unreadable?: boolean } = {}): Promise<void> {
    mounted = mount(CharacterMemoDialog, { target, props: { chaId: 'A', name: 'Ann', initial: '', onclose: vi.fn(), ...props } })
    flushSync()
    await vi.waitFor(() => undefined)
    await new Promise((resolve) => setTimeout(resolve, 80))
    flushSync()
}

const field = (): HTMLTextAreaElement => target.querySelector('textarea')!
const buttonNamed = (name: string): HTMLButtonElement | undefined => Array.from(target.querySelectorAll('button')).find((button) => button.textContent?.trim() === name)
const settle = async (): Promise<void> => {
    await new Promise((resolve) => setTimeout(resolve, 80))
    flushSync()
}

// The offer loads its cores on first use; a warm module cache keeps the waits below short.
beforeAll(async () => {
    await Promise.all([import('src/ts/pluginImport/offer'), import('src/ts/pluginImport/cmv5'), import('src/ts/pluginImport/undo'), import('src/ts/characterMetaThumb')])
}, 120000)

beforeEach(() => {
    db.db = { characters: [{ chaId: 'A' }], modules: [] }
    setPageStorageMode({ kind: 'store2' })
    h.requestSaveNow.mockClear()
    h.postUndoToast.mockClear()
    h.alertToast.mockClear()
    resetBackHandlersForTests()
    installBackGuard({ showToast: vi.fn() })
    target = document.createElement('div')
    document.body.appendChild(target)
})

afterEach(() => {
    if (mounted) {
        unmount(mounted)
        mounted = null
    }
    target.remove()
    document.body.replaceChildren()
    resetBackHandlersForTests()
    resetPageStorageModeForTests()
})

describe('T5-N26 the memo dialog offer', () => {
    test('typed text is committed first and wins; the thumbnail is imported; one Undo toast counts what landed', async () => {
        await putPlugin('cmv5_memos', { A: 'plugin memo' })
        await putPlugin('cmv5_thumbs', { A: PNG })
        await open()
        expect(target.textContent).toContain(language.pluginImportOfferCmv5)

        field().value = 'typed first'
        field().dispatchEvent(new Event('input', { bubbles: true }))
        buttonNamed(language.pluginImportOfferImport)!.click()
        await settle()

        expect(entryOf()?.memo).toBe('typed first')
        expect(field().value).toBe('typed first')
        expect(entryOf()?.thumb).toBe('assets/thumb.jpg')
        expect(h.postUndoToast).toHaveBeenCalledTimes(1)
        expect(h.postUndoToast.mock.calls[0][0].text).toBe(language.pluginImportOfferDoneCmv5(0, 1))
        expect(target.textContent).not.toContain(language.pluginImportOfferCmv5)
    })

    test('the imported memo fills the field and the store, and Undo puts the field back', async () => {
        await putPlugin('cmv5_memos', { A: 'plugin memo' })
        await open()

        buttonNamed(language.pluginImportOfferImport)!.click()
        await settle()

        expect(field().value).toBe('plugin memo')
        expect(entryOf()?.memo).toBe('plugin memo')
        expect(h.requestSaveNow).toHaveBeenCalled()
        expect(h.postUndoToast.mock.calls[0][0].text).toBe(language.pluginImportOfferDoneCmv5(1, 0))

        const outcome = await h.postUndoToast.mock.calls[0][0].action.run()
        flushSync()
        expect(outcome.ok).toBe(true)
        expect(entryOf()?.memo ?? '').toBe('')
        expect(field().value).toBe('')
    })

    test('Not now writes only cmv5.dismissed and hides the offer', async () => {
        await putPlugin('cmv5_memos', { A: 'plugin memo' })
        await open()

        buttonNamed(language.pluginImportOfferNotNow)!.click()
        await settle()

        expect(importMarker(db.db as never, 'cmv5')?.dismissed).toBeTypeOf('number')
        expect(importMarker(db.db as never, 'cmv5')?.done).toBeUndefined()
        expect(importMarker(db.db as never, 'assetGod')).toBeUndefined()
        expect(entryOf()?.memo).toBeUndefined()
        expect(target.textContent).not.toContain(language.pluginImportOfferCmv5)
    })

    test('no offer for a character the plugin does not know, nor when the dialog is read-only for an unreadable meta', async () => {
        await open()
        expect(target.textContent).not.toContain(language.pluginImportOfferCmv5)
        unmount(mounted!)
        mounted = null

        await putPlugin('cmv5_memos', { A: 'plugin memo' })
        db.db.risutaniumCharMeta = { v: 9 }
        await open({ unreadable: true })
        expect(target.textContent).not.toContain(language.pluginImportOfferCmv5)
        expect(db.db.risutaniumCharMeta).toEqual({ v: 9 })
    })
})
