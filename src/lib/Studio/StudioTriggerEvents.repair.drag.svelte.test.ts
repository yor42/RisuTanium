// @vitest-environment jsdom
/**
 * A drag in progress on a readable V2 event when a repair of an inert event lands.
 *
 * Invariant: the landed repair changes the list under the drag, so the drag aborts at once (no drop line) and the later
 * move and release write nothing.
 *
 * Geometry: rows are 44 px with no gap; one mutable `segmentTop` feeds the window seam and the element rect reads. jsdom
 * has no layout or pointer capture, so a real browser pointer drag is the PC row.
 */
import { flushSync } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({ count: 0, width: 1200 }))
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
vi.mock('../../ts/studio/studioBack.svelte', () => ({ registerStudioBackLayer: () => {} }))
vi.mock('../../ts/process/triggers', async () => {
    const helpers = await import('../../ts/studio/studioFixtures.test-helpers')
    return helpers.lightTriggersMock()
})
vi.mock('../../lang', async () => {
    const english = await import('../../lang/en')
    return { language: english.languageEnglish }
})

import { EVENT, HEADER } from '../../ts/studio/edit/tests/triggerOpsFixtures.test-helpers'
import { resetToastHostForTests } from '../../ts/toast/toastHost.svelte'
import { setStudioEnabled } from '../../ts/studio/studioSwitch.svelte'
import { setWindowGeometryForTests } from '../../ts/windowing/windowHost.svelte'
import { charWith, dropRig, listBytes, makeRig, mountForm, part, settle, steps, unmountAll, type LiveDb, type Rig } from './StudioScriptsForm.test-helpers'

const ROW = 44
let rig: Rig
let segmentTop = 100

async function start(list: unknown[]): Promise<void> {
    rig = makeRig(db, [charWith({ triggerscript: list })], [], h)
    await mountForm(rig)
}

function ptr(type: string, clientY: number, pointerType = 'mouse'): PointerEvent {
    return new PointerEvent(type, { pointerId: 1, isPrimary: true, button: 0, pointerType, clientY, bubbles: true, cancelable: true })
}
function down(element: HTMLElement | null, clientY: number, pointerType = 'mouse'): void {
    if (element === null) throw new Error('no handle to press')
    element.dispatchEvent(ptr('pointerdown', clientY, pointerType))
    flushSync()
}
function move(clientY: number, pointerType = 'mouse'): void {
    document.body.dispatchEvent(ptr('pointermove', clientY, pointerType))
    flushSync()
}
async function up(clientY: number, pointerType = 'mouse'): Promise<void> {
    document.body.dispatchEvent(ptr('pointerup', clientY, pointerType))
    flushSync()
    await settle()
}
const eventHandle = (index: number): HTMLElement | null => document.querySelector<HTMLElement>(`[data-part="studio-scripts-event-row"][data-index="${index}"]`)?.closest('[role="group"]')?.parentElement?.querySelector<HTMLElement>('[data-part="studio-scripts-event-drag-handle"]') ?? null
const eventLine = (): HTMLElement | null => part('studio-scripts-event-drop-line')
const eventAt = (local: number): number => segmentTop + local

beforeEach(() => {
    setStudioEnabled(true)
    resetToastHostForTests()
    segmentTop = 100
    h.width = 1200
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => h.width })
    document.body.style.overflowY = 'auto'
    const rectOf = (element: Element): { top: number; height: number } => {
        if (element === document.body) return { top: 0, height: 600 }
        const part = element.getAttribute('data-part')
        if (part === 'studio-scripts-event-list') return { top: segmentTop, height: 0 }
        const list = element.parentElement
        if (list?.getAttribute('data-part') === 'studio-scripts-effects') return { top: segmentTop + ROW * Array.from(list.children).indexOf(element), height: ROW }
        if (part === 'studio-scripts-effects') return { top: segmentTop, height: ROW * element.children.length }
        return { top: 0, height: ROW }
    }
    setWindowGeometryForTests({ rectOf, viewport: () => 600, scrollBy: () => {}, schedule: (callback) => { callback(); return () => {} } })
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
        const { top, height } = rectOf(this)
        return { top, bottom: top + height, left: 0, right: 280, width: 280, height, x: 0, y: top, toJSON: () => ({}) }
    })
})

afterEach(async () => {
    vi.restoreAllMocks()
    document.body.style.overflowY = ''
    setWindowGeometryForTests(undefined)
    await unmountAll()
    dropRig()
    setStudioEnabled(false)
    delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth
})

describe('RA11: a drag in progress when a repair lands', () => {
    test('a repair landing during an event drag removes the drop line, and the later move and release write nothing', async () => {
        await start([HEADER(), EVENT('E1'), { ...EVENT('S'), effect: 'oops' }, EVENT('E3'), EVENT('E4')])
        down(eventHandle(1), eventAt(22))
        move(eventAt(150))
        expect(eventLine()).not.toBeNull()
        const remove = part('studio-scripts-unreadable-remove') as HTMLButtonElement
        remove.click()
        flushSync()
        await settle()
        expect(steps(rig)).toBe(1)
        expect(eventLine()).toBeNull()
        const afterRepair = listBytes(db)
        move(eventAt(160))
        await up(eventAt(160))
        expect(listBytes(db)).toBe(afterRepair)
        expect(steps(rig)).toBe(1)
    })
})
