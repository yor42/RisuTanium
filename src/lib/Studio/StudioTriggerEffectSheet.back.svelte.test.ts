// @vitest-environment jsdom
/**
 * S5-L: the effect sheet inside the screen's own Back layers. The real `installStudioBack` layers are mounted; only the
 * width is faked. The sheet is a layer above the detail page: one Back closes it, the next one closes the page.
 */
import { flushSync } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({ count: 0, width: 600 }))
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
vi.mock('../../ts/alertPrompts', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../ts/alertPrompts')>()), pageCovered: () => false }))
vi.mock('../../ts/process/triggers', async () => {
    const helpers = await import('../../ts/studio/studioFixtures.test-helpers')
    return helpers.lightTriggersMock()
})
vi.mock('../../lang', async () => {
    const english = await import('../../lang/en')
    return { language: english.languageEnglish }
})

import { dispatchBack, resetBackHandlersForTests } from '../../ts/backHandlers'
import { EVENT, HEADER } from '../../ts/studio/edit/tests/triggerOpsFixtures.test-helpers'
import { v2DefaultEffect } from '../../ts/studio/edit/triggerV2Defaults'
import { installStudioBack } from '../../ts/studio/studioBack.svelte'
import { studioScreen } from '../../ts/studio/studioScreen.svelte'
import { setStudioEnabled } from '../../ts/studio/studioSwitch.svelte'
import { EVENTS_SIDE_BY_SIDE_AT } from './StudioTriggerEvents.svelte'
import { charWith, dropRig, makeRig, mountForm, part, parts, settle, unmountAll, unmountForm, type LiveDb, type Mounted, type Rig } from './StudioScriptsForm.test-helpers'

// The callbacks are kept so a test can fire the observer again, as a rotating device does.
const observers: FakeResizeObserver[] = []
class FakeResizeObserver {
    constructor(private readonly callback: ResizeObserverCallback) { observers.push(this) }
    observe(target: Element): void { this.fire(target) }
    fire(target: Element = document.body): void { this.callback([{ target } as ResizeObserverEntry], this as unknown as ResizeObserver) }
    unobserve(): void {}
    disconnect(): void {}
}

let rig: Rig
let stopLayers: (() => void) | null = null
let form: Mounted

async function start(width: number): Promise<void> {
    h.width = width
    rig = makeRig(db, [charWith({ triggerscript: [HEADER(), { ...EVENT('E1', [v2DefaultEffect('v2SetVar')]), type: 'start' }, { ...EVENT('E2'), type: 'start' }] })], [], h)
    studioScreen.layout = 'stack'
    studioScreen.pickedInVisit = true
    studioScreen.detailShown = true
    studioScreen.visitId = 'v1'
    studioScreen.open = true
    stopLayers = $effect.root(() => { installStudioBack() })
    form = await mountForm(rig)
    parts('studio-scripts-event-row')[0].click()
    flushSync()
    await settle()
}

async function openSheet(): Promise<void> {
    document.querySelector<HTMLElement>('[data-part="studio-scripts-effect-menu"][data-index="0"]')!.click()
    await settle()
    document.querySelector<HTMLButtonElement>('[data-menu="effect"] [data-action="edit"]')!.click()
    await settle()
}

function back(): boolean {
    const handled = dispatchBack()
    flushSync()
    return handled
}

const sheet = (): HTMLElement | null => part('studio-scripts-effect-sheet')

const typeIntoText = (input: HTMLInputElement, value: string): void => {
    input.value = value
    input.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
}
const fire = (): void => {
    for (const observer of observers) observer.fire()
    flushSync()
}

beforeEach(() => {
    observers.length = 0
    setStudioEnabled(true)
    vi.stubGlobal('ResizeObserver', FakeResizeObserver)
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => h.width })
})

afterEach(async () => {
    stopLayers?.()
    stopLayers = null
    vi.unstubAllGlobals()
    delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth
    await unmountAll()
    dropRig()
    resetBackHandlersForTests()
    setStudioEnabled(false)
})

describe('S5-L: the sheet is a Back layer above the detail page', () => {
    test('(i) on a phone one Back closes the sheet only, the next closes the detail page, the next leaves the item', async () => {
        await start(EVENTS_SIDE_BY_SIDE_AT - 1)
        await openSheet()
        expect(sheet()).not.toBeNull()
        expect(back()).toBe(true)
        await settle()
        expect(sheet()).toBeNull()
        expect(studioScreen.formDetailPageOpen).toBe(true)
        expect(part('studio-scripts-event-name')).not.toBeNull()
        expect(back()).toBe(true)
        await settle()
        expect(part('studio-scripts-events')!.hidden).toBe(false)
        expect(studioScreen.detailShown).toBe(true)
        expect(back()).toBe(true)
        expect(studioScreen.detailShown).toBe(false)
    })

    test('(ii) side by side the sheet still owns the flag, and one Back closes it without leaving the item', async () => {
        await start(EVENTS_SIDE_BY_SIDE_AT)
        expect(studioScreen.formDetailPageOpen).toBe(false)
        await openSheet()
        expect(studioScreen.formDetailPageOpen).toBe(true)
        expect(back()).toBe(true)
        await settle()
        expect(sheet()).toBeNull()
        expect(studioScreen.formDetailPageOpen).toBe(false)
        expect(studioScreen.detailShown).toBe(true)
    })

    test('(iii) a re-fired width observer neither closes the sheet nor changes the layer order', async () => {
        await start(EVENTS_SIDE_BY_SIDE_AT - 1)
        await openSheet()
        for (const observer of observers) observer.fire()
        flushSync()
        await settle()
        expect(sheet()).not.toBeNull()
        expect(back()).toBe(true)
        await settle()
        expect(sheet()).toBeNull()
        expect(studioScreen.formDetailPageOpen).toBe(true)
    })

    test('(v) the detail layer re-registering while the sheet is open never lands above it', async () => {
        await start(EVENTS_SIDE_BY_SIDE_AT - 1)
        await openSheet()
        // Flipping a flag the detail layer reads makes it register again, after the sheet's own layer.
        studioScreen.togglePreviewOpen = true
        flushSync()
        studioScreen.togglePreviewOpen = false
        flushSync()
        expect(back()).toBe(true)
        await settle()
        expect(sheet()).toBeNull()
        expect(studioScreen.formDetailPageOpen).toBe(true)
        expect(part('studio-scripts-event-name')).not.toBeNull()
    })

    test('(vi) narrow to wide while open: Back closes the sheet first and the item stays', async () => {
        await start(EVENTS_SIDE_BY_SIDE_AT - 1)
        await openSheet()
        h.width = EVENTS_SIDE_BY_SIDE_AT
        fire()
        await settle()
        expect(sheet()).not.toBeNull()
        expect(studioScreen.formDetailPageOpen).toBe(true)
        expect(back()).toBe(true)
        await settle()
        expect(sheet()).toBeNull()
        expect(studioScreen.detailShown).toBe(true)
        expect(studioScreen.formDetailPageOpen).toBe(false)
    })

    test('(vii) wide to narrow while open: Back closes the sheet first and the detail page stays', async () => {
        await start(EVENTS_SIDE_BY_SIDE_AT)
        await openSheet()
        h.width = EVENTS_SIDE_BY_SIDE_AT - 1
        fire()
        await settle()
        expect(sheet()).not.toBeNull()
        expect(back()).toBe(true)
        await settle()
        expect(sheet()).toBeNull()
        expect(studioScreen.formDetailPageOpen).toBe(true)
        expect(part('studio-scripts-event-name')).not.toBeNull()
    })

    test('(viii) wide, search opened and closed while open: Back closes the sheet and the item stays', async () => {
        await start(EVENTS_SIDE_BY_SIDE_AT)
        await openSheet()
        studioScreen.searchOpen = true
        flushSync()
        studioScreen.searchOpen = false
        flushSync()
        expect(back()).toBe(true)
        await settle()
        expect(sheet()).toBeNull()
        expect(studioScreen.detailShown).toBe(true)
    })

    test('(ix) narrow, search opened and closed while open: Back closes the sheet and the detail page stays', async () => {
        await start(EVENTS_SIDE_BY_SIDE_AT - 1)
        await openSheet()
        studioScreen.searchOpen = true
        flushSync()
        studioScreen.searchOpen = false
        flushSync()
        expect(back()).toBe(true)
        await settle()
        expect(sheet()).toBeNull()
        expect(studioScreen.formDetailPageOpen).toBe(true)
    })

    test('(x) Back with a typed draft discards it and writes nothing', async () => {
        await start(EVENTS_SIDE_BY_SIDE_AT - 1)
        const before = JSON.stringify(db.db.characters[0].triggerscript)
        await openSheet()
        const input = document.querySelector<HTMLInputElement>('[data-part="studio-scripts-field"][data-field="var"] input')!
        typeIntoText(input, 'changed')
        expect(back()).toBe(true)
        await settle()
        expect(sheet()).toBeNull()
        expect(JSON.stringify(db.db.characters[0].triggerscript)).toBe(before)
        expect(h.count).toBe(0)
    })

    test('(iv) unmounting the form with the sheet open clears the flag', async () => {
        await start(EVENTS_SIDE_BY_SIDE_AT - 1)
        await openSheet()
        await unmountForm(form)
        expect(studioScreen.formDetailPageOpen).toBe(false)
    })
})
