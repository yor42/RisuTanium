// @vitest-environment jsdom
/**
 * The Back chain of the V2 event editor inside the screen's own Back layers: the detail page of a narrow editor is a
 * level above the list, a press that has nothing to close in the editor leaves the item, and the screen flag that tells
 * the two apart follows the page's lifetime. The real `installStudioBack` layers are mounted; only the width is faked.
 */
import { flushSync } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({ count: 0, width: 600 }))
const db = $state({ db: { characters: [], modules: [], showDeprecatedTriggerV1: false } }) as LiveDb
const popUpEditorStore = $state({ open: false, value: '', mode: 'default', language: 'markdown' })
const stores = { MobileGUI: writable(false), settingsOpen: writable(false), ReloadGUIPointer: writable(0), CharConfigSubMenu: writable(0), SettingsMenuIndex: writable(-1), botMakerMode: writable(false), sideBarStore: writable(false), frozenSaveKeysStore: writable([]) }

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
    const helpers = await import('../../ts/studio/studioFixtures.test-helpers')
    return { language: helpers.studioLanguageMock() }
})

import { dispatchBack, resetBackHandlersForTests } from '../../ts/backHandlers'
import { EVENT, HEADER } from '../../ts/studio/edit/tests/triggerOpsFixtures.test-helpers'
import { installStudioBack } from '../../ts/studio/studioBack.svelte'
import { closeStudio, setStudioHistoryOpen, studioScreen, studioViaList } from '../../ts/studio/studioScreen.svelte'
import { setStudioEnabled } from '../../ts/studio/studioSwitch.svelte'
import { EVENTS_SIDE_BY_SIDE_AT } from './StudioTriggerEvents.svelte'
import { charWith, dropRig, makeRig, mountForm, part, parts, settle, unmountAll, unmountForm, type LiveDb, type Mounted, type Rig } from './StudioScriptsForm.test-helpers'

class FakeResizeObserver {
    constructor(private readonly callback: ResizeObserverCallback) {}
    observe(target: Element): void { this.callback([{ target } as ResizeObserverEntry], this as unknown as ResizeObserver) }
    unobserve(): void {}
    disconnect(): void {}
}

let rig: Rig
let stopLayers: (() => void) | null = null
let form: Mounted

// The phone: the detail was reached from the list, under the screen's own Back layers.
function phoneVisit(layout: 'stack' | 'drawer' = 'stack'): void {
    studioScreen.layout = layout
    studioScreen.pickedInVisit = true
    studioScreen.detailShown = true
    studioScreen.visitId = 'v1'
    studioScreen.open = true
    stopLayers = $effect.root(() => { installStudioBack() })
}

async function start(width: number, layout: 'stack' | 'drawer' = 'stack'): Promise<void> {
    h.width = width
    rig = makeRig(db, [charWith({ triggerscript: [HEADER(), EVENT('E1'), EVENT('E2')] })], [], h)
    phoneVisit(layout)
    form = await mountForm(rig)
}

function selectFirst(): void {
    parts('studio-scripts-event-row')[0].click()
    flushSync()
}

function back(): boolean {
    const handled = dispatchBack()
    flushSync()
    return handled
}

beforeEach(() => {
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

describe('T21: Back', () => {
    test('(a) on a phone the detail page yields to the editor first, History in between changes nothing, then Back leaves the item', async () => {
        await start(EVENTS_SIDE_BY_SIDE_AT - 1)
        expect(studioViaList()).toBe(true)
        selectFirst()
        expect(studioScreen.formDetailPageOpen).toBe(true)
        expect(part('studio-scripts-events')!.hidden).toBe(true)
        setStudioHistoryOpen(true)
        flushSync()
        setStudioHistoryOpen(false)
        flushSync()
        expect(back()).toBe(true)
        await settle()
        expect(part('studio-scripts-events')!.hidden).toBe(false)
        expect(part('studio-scripts-event-name')).toBeNull()
        await vi.waitFor(() => expect(document.activeElement).toBe(parts('studio-scripts-event-row')[0]))
        expect(studioScreen.formDetailPageOpen).toBe(false)
        expect(studioScreen.detailShown).toBe(true)
        expect(back()).toBe(true)
        expect(studioScreen.detailShown).toBe(false)
    })

    test('(e) the detail-to-list layer yields to the editor even when it registers after it', async () => {
        await start(600)
        selectFirst()
        expect(studioScreen.formDetailPageOpen).toBe(true)
        // Only the screen layer reads the toggle editor page, so its re-registration alone lands it above the editor's layer.
        studioScreen.toggleEditorPageOpen = true
        flushSync()
        studioScreen.toggleEditorPageOpen = false
        flushSync()
        expect(back()).toBe(true)
        await settle()
        expect(part('studio-scripts-events')!.hidden).toBe(false)
        expect(studioScreen.detailShown).toBe(true)
        expect(back()).toBe(true)
        expect(studioScreen.detailShown).toBe(false)
    })

    test('(b) side by side there is no hidden level: one Back leaves the item', async () => {
        await start(EVENTS_SIDE_BY_SIDE_AT)
        selectFirst()
        expect(studioScreen.formDetailPageOpen).toBe(false)
        expect(part('studio-scripts-event-name')).not.toBeNull()
        expect(back()).toBe(true)
        expect(studioScreen.detailShown).toBe(false)
    })

    test('(c) the flag follows the page: set with the detail, cleared by closing, republished by a new visit, cleared on unmount', async () => {
        await start(600)
        expect(studioScreen.formDetailPageOpen).toBe(false)
        selectFirst()
        expect(studioScreen.formDetailPageOpen).toBe(true)
        closeStudio()
        flushSync()
        expect(studioScreen.formDetailPageOpen).toBe(false)
        studioScreen.visitId = 'v2'
        flushSync()
        expect(studioScreen.formDetailPageOpen).toBe(true)
        await unmountForm(form)
        expect(studioScreen.formDetailPageOpen).toBe(false)
    })

    test('(d) on the drawer layout Back returns to the list level and the item stays', async () => {
        await start(600, 'drawer')
        selectFirst()
        expect(studioScreen.formDetailPageOpen).toBe(true)
        expect(back()).toBe(true)
        await settle()
        expect(part('studio-scripts-events')!.hidden).toBe(false)
        expect(studioScreen.detailShown).toBe(true)
    })
})
