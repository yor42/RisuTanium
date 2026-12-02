// @vitest-environment jsdom
/**
 * The Replace-with-an-empty-list button of the scripts form over the real history service and the real toast host: it
 * shows only for a trigger list that is not an array, lands one step with no confirm sheet and one toast whose Undo puts
 * the exact old value back. The stale-value refusal is the builder's, tested without the form.
 */
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({ count: 0, width: 1200 }))
const db = $state({ db: { characters: [], modules: [], showDeprecatedTriggerV1: false } }) as LiveDb
const popUpEditorStore = $state({ open: false, value: '', mode: 'default', language: 'markdown' })
const stores = { MobileGUI: writable(false), settingsOpen: writable(false), ReloadGUIPointer: writable(0), CharConfigSubMenu: writable(0), SettingsMenuIndex: writable(-1), botMakerMode: writable(false), sideBarStore: writable(false), frozenSaveKeysStore: writable([]) }

// Getters: the statically imported modules are evaluated before these consts are initialised.
vi.mock('../../ts/stores.svelte', () => ({
    get DBState() { return db },
    get popUpEditorStore() { return popUpEditorStore },
    get selIdState() { return { selId: 0 } },
    get QuickSettings() { return { open: true } },
    get MobileGUI() { return stores.MobileGUI },
    get settingsOpen() { return stores.settingsOpen },
    get ReloadGUIPointer() { return stores.ReloadGUIPointer },
    get CharConfigSubMenu() { return stores.CharConfigSubMenu },
    get SettingsMenuIndex() { return stores.SettingsMenuIndex },
    get botMakerMode() { return stores.botMakerMode },
    get sideBarStore() { return stores.sideBarStore },
    get frozenSaveKeysStore() { return stores.frozenSaveKeysStore },
}))
vi.mock('../../ts/globalApi.svelte', () => ({ downloadFile: vi.fn(), openURL: vi.fn(), getSaveMarkCount: () => h.count, getFileSrc: async () => '', readImage: async () => undefined, saveAsset: async () => '' }))
vi.mock('../../ts/studio/studioBack.svelte', () => ({ registerStudioBackLayer: () => {} }))
vi.mock('../../ts/process/triggers', async () => {
    const helpers = await import('../../ts/studio/studioFixtures.test-helpers')
    return helpers.lightTriggersMock()
})
vi.mock('../../lang', async () => {
    const english = await import('../../lang/en')
    return { language: english.languageEnglish }
})

import { languageEnglish } from '../../lang/en'
import { retireAssetToasts } from '../../ts/studio/edit/studioToasts'
import { ONE_DAMAGED, V1 } from '../../ts/studio/edit/tests/triggerOpsFixtures.test-helpers'
import { resetToastHostForTests, toastHost } from '../../ts/toast/toastHost.svelte'
import { setStudioEnabled } from '../../ts/studio/studioSwitch.svelte'
import { A, charWith, dropRig, listBytes, makeRig, mountForm, part, parts, settle, steps, unmountAll, type LiveDb, type Rig } from './StudioScriptsForm.test-helpers'

const L = languageEnglish
const RESET = 'studio-scripts-unreadable-reset'
const STORED = { z: 1, a: [2, { y: 'q', b: null }] }
let rig: Rig
const bytes = (): string => listBytes(db)
const resets = (): HTMLButtonElement[] => parts(RESET) as HTMLButtonElement[]
const toastTexts = (): string[] => toastHost.visible.map((toast) => toast.text)

async function start(list: unknown): Promise<void> {
    rig = makeRig(db, [charWith({ triggerscript: list })], [], h, false, retireAssetToasts)
    await mountForm(rig)
}

beforeEach(() => {
    setStudioEnabled(true)
    resetToastHostForTests()
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => h.width })
})

afterEach(async () => {
    await unmountAll()
    dropRig()
    setStudioEnabled(false)
    delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth
})

describe('RB11: the Replace with an empty list button', () => {
    test('a non-array trigger list shows one button with the product text', async () => {
        await start(STORED)
        expect(part('studio-scripts-unreadable')).not.toBeNull()
        expect(resets()).toHaveLength(1)
        expect(resets()[0].textContent).toBe(L.studioScriptsUnreadableReset)
        expect(resets()[0].disabled).toBe(false)
    })

    test('a list the editor reads, and a list with a damaged row, have no reset button', async () => {
        for (const list of [[V1('R0'), V1('R1')], ONE_DAMAGED()]) {
            await unmountAll()
            await start(list)
            expect(resets()).toHaveLength(0)
        }
    })

    test('the press lands one step, asks nothing, and the one toast Undo restores the exact bytes', async () => {
        await start(STORED)
        const original = bytes()
        resets()[0].click()
        await settle()
        expect(part('studio-scripts-mode-confirm')).toBeNull()
        expect(steps(rig)).toBe(1)
        expect(db.db.characters[0].triggerscript).toEqual([])
        expect(toastTexts()).toEqual([L.studioScriptsListReplaced])
        await toastHost.activate(toastHost.visible[0].id)
        await settle()
        expect(bytes()).toBe(original)
        expect(toastTexts()).toEqual([L.studioAssetUndone])
    })
})
