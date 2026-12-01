// @vitest-environment jsdom
/**
 * The scripts form's drag by handle for V2 events and effects, over the real history service and window host.
 *
 * Invariants:
 * - A drop is the plan the matching Move up or Move down runs, in one undoable step; row 0 is never moved or a target.
 * - A refused drop, a touch pointer, a cancel and a tap write nothing.
 * - The handle is out of the tab order and has an accessible name; the keyboard and menu paths are unchanged.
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

import { languageEnglish } from '../../lang/en'
import { EVENT, HEADER } from '../../ts/studio/edit/tests/triggerOpsFixtures.test-helpers'
import { moveEffectDown, moveEffectUp } from '../../ts/studio/edit/triggerV2Blocks'
import { resetToastHostForTests } from '../../ts/toast/toastHost.svelte'
import { setStudioEnabled } from '../../ts/studio/studioSwitch.svelte'
import { setWindowGeometryForTests } from '../../ts/windowing/windowHost.svelte'
import { charWith, click, dropRig, listBytes, makeRig, mountForm, part, parts, settle, steps, unmountAll, type LiveDb, type Rig, A } from './StudioScriptsForm.test-helpers'

type Row = Record<string, unknown>
const L = languageEnglish
const ROW = 44
let rig: Rig
let segmentTop = 100
const live = (): Row[] => db.db.characters[0].triggerscript as Row[]
const names = (): string[] => live().slice(1).map((row) => String(row.comment))
const set = (name: string, value = '1', indent = 0): Row => ({ type: 'v2SetVar', var: name, value, valueType: 'value', operator: '=', indent })
const effectsOf = (index: number): Row[] => live()[index].effect as Row[]
const vars = (index: number): string[] => effectsOf(index).map((row) => String(row.var ?? row.type))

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
const effectHandle = (index: number): HTMLElement | null => document.querySelectorAll<HTMLElement>('[data-part="studio-scripts-effects"] > li')[index]?.querySelector<HTMLElement>('[data-part="studio-scripts-effect-drag-handle"]') ?? null
const eventLine = (): HTMLElement | null => part('studio-scripts-event-drop-line')
const effectLine = (): HTMLElement | null => part('studio-scripts-effect-drop-line')
const eventAt = (local: number): number => segmentTop + local
const effectAt = (local: number): number => segmentTop + local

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

describe('event drag', () => {
    const four = (): unknown[] => [HEADER(), EVENT('E1'), EVENT('E2'), EVENT('E3')]

    test('the handle is out of the tab order and named', async () => {
        await start(four())
        const handle = eventHandle(1)!
        expect(handle.getAttribute('tabindex')).toBe('-1')
        expect(handle.getAttribute('aria-label')).toBe(L.studioScriptsDragHandle('E1'))
        expect(eventHandle(0)).toBeNull()
    })

    test('a drop lands where Move down twice lands, as one undoable step', async () => {
        await start(four())
        const before = listBytes(db)
        down(eventHandle(1), eventAt(22))
        move(eventAt(120))
        expect(eventLine()).not.toBeNull()
        await up(eventAt(120))
        expect(names()).toEqual(['E2', 'E3', 'E1'])
        expect(steps(rig)).toBe(1)
        expect(eventLine()).toBeNull()
        expect(rig.service.undo(A)).toEqual({ ok: true })
        expect(listBytes(db)).toBe(before)
    })

    test('a drop above the first event lands on row 1, and the header stays', async () => {
        await start(four())
        const header = JSON.stringify(live()[0])
        down(eventHandle(2), eventAt(66))
        move(eventAt(-200))
        await up(eventAt(-200))
        expect(names()).toEqual(['E2', 'E1', 'E3'])
        expect(JSON.stringify(live()[0])).toBe(header)
        expect(steps(rig)).toBe(1)
    })

    test('a drop on the dragged row, a touch pointer, Escape and a bare tap write nothing', async () => {
        await start(four())
        down(eventHandle(2), eventAt(66))
        await up(eventAt(66))
        down(eventHandle(2), eventAt(66))
        move(eventAt(130))
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
        await up(eventAt(130))
        down(eventHandle(1), eventAt(22), 'touch')
        move(eventAt(130), 'touch')
        expect(eventLine()).toBeNull()
        await up(eventAt(130), 'touch')
        expect(names()).toEqual(['E1', 'E2', 'E3'])
        expect(steps(rig)).toBe(0)
    })
})

describe('effect drag', () => {
    const base = (): Row[] => [set('a'), set('b'), set('c')]
    const withEffects = (effects: Row[]): unknown[] => [HEADER(), EVENT('E1', effects), EVENT('E2')]

    async function open(effects: Row[]): Promise<void> {
        await start(withEffects(effects))
        click('studio-scripts-event-row')
        document.querySelector<HTMLElement>('[data-part="studio-scripts-event-row"][data-index="1"]')!.click()
        flushSync()
        await settle()
    }

    test('a drop onto the boundary after the next row equals Move down, and one before the row above equals Move up', async () => {
        await open(base())
        const expectedDown = moveEffectDown(structuredClone(base()) as never, 0) as Row[]
        down(effectHandle(0), effectAt(22))
        move(effectAt(ROW + 30))
        expect(effectLine()).not.toBeNull()
        await up(effectAt(ROW + 30))
        expect(vars(1)).toEqual(expectedDown.map((row) => String(row.var)))
        expect(steps(rig)).toBe(1)
        expect(expectedDown.map((row) => row.var)).toEqual(['b', 'a', 'c'])

        const expectedUp = moveEffectUp(JSON.parse(JSON.stringify(live()[1].effect)) as never, 2) as Row[]
        down(effectHandle(2), effectAt(ROW * 2 + 22))
        move(effectAt(ROW + 5))
        await up(effectAt(ROW + 5))
        expect(vars(1)).toEqual(expectedUp.map((row) => String(row.var)))
        expect(steps(rig)).toBe(2)
        expect(rig.service.undo(A)).toEqual({ ok: true })
        expect(vars(1)).toEqual(['b', 'a', 'c'])
    })

    test('a block opener drags with its whole block; a drop inside its own block writes nothing', async () => {
        const block: Row[] = [
            { type: 'v2If', condition: '>', targetType: 'value', target: '1', sourceType: 'value', source: '1', indent: 0 },
            set('in', '1', 1),
            { type: 'v2EndIndent', indent: 1 },
            set('after'),
        ]
        await open(block)
        const expected = moveEffectDown(structuredClone(block) as never, 0) as Row[]
        down(effectHandle(0), effectAt(22))
        move(effectAt(ROW + 22))
        expect(effectLine()).toBeNull()
        await up(effectAt(ROW + 22))
        expect(steps(rig)).toBe(0)
        down(effectHandle(0), effectAt(22))
        move(effectAt(ROW * 4 + 30))
        await up(effectAt(ROW * 4 + 30))
        expect(effectsOf(1).map((row) => row.type)).toEqual(expected.map((row) => row.type))
        expect(steps(rig)).toBe(1)
    })

    test('rows that never move have no handle, a touch pointer starts nothing, and a refused row stays put', async () => {
        await open([{ type: 'v2If', condition: '>', targetType: 'value', target: '1', sourceType: 'value', source: '1', indent: 0 }, { type: 'v2EndIndent', indent: 1 }, set('x')])
        expect(effectHandle(1)).toBeNull()
        down(effectHandle(2), effectAt(ROW * 2 + 22), 'touch')
        move(effectAt(0), 'touch')
        expect(effectLine()).toBeNull()
        await up(effectAt(0), 'touch')
        expect(steps(rig)).toBe(0)
        // A bare press on the lower half of the handle drops on the row's own boundary: no step.
        down(effectHandle(2), effectAt(ROW * 2 + 40))
        await up(effectAt(ROW * 2 + 40))
        expect(steps(rig)).toBe(0)
        expect(parts('studio-scripts-effect-drag-handle').length).toBe(2)
    })
})
