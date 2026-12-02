// @vitest-environment jsdom
/**
 * The V1 editor's drag by handle for rows and for the effects of one row, over the real history service and window host.
 *
 * Invariants:
 * - A drop is one Move step landing on the post-removal index the pointer's slot names; every effect kind moves and no
 *   `indent` key is written.
 * - A touch pointer, a drop on the row's own place, a cancel and a refused drop write nothing.
 * - A text edit still pending in a field commits before the drag takes its ref, so the drop never overwrites it.
 * - A drag ends without writing when the row count changes or the dragged row's effect count changes; a content-only change
 *   to the row is refused at the drop as changed elsewhere.
 *
 * Geometry: rows and effect items are 44 px with no gap; one mutable `segmentTop` and one `effectsTop` feed the window
 * seam and the element rect reads. jsdom has no layout or pointer capture, so a real browser pointer drag is the PC row.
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
import { retireAssetToasts } from '../../ts/studio/edit/studioToasts'
import { buildV1Array, buildV1Field, triggerRowRef } from '../../ts/studio/edit/triggerOps'
import { MIXED_V1_LUA, NON_OBJECT_X, V1, V1_LUA_SECOND } from '../../ts/studio/edit/tests/triggerOpsFixtures.test-helpers'
import { resetToastHostForTests } from '../../ts/toast/toastHost.svelte'
import { setStudioEnabled } from '../../ts/studio/studioSwitch.svelte'
import { setWindowGeometryForTests } from '../../ts/windowing/windowHost.svelte'
import { A, charWith, dropRig, listBytes, makeRig, mountForm, part, parts, settle, steps, unmountAll, type LiveDb, type Rig } from './StudioScriptsForm.test-helpers'

type Row = Record<string, unknown>
const L = languageEnglish
const ROW = 44
let rig: Rig
let segmentTop = 100
const effectsTop = 300
const live = (): Row[] => db.db.characters[0].triggerscript as Row[]
const names = (): string[] => live().map((row) => String(row.comment))
const effectsOf = (index: number): unknown[] => live()[index].effect as unknown[]
const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T
const notice = (): string | null => part('studio-form-refusal')?.textContent ?? null

async function start(list: unknown[], over: Parameters<typeof mountForm>[1] = {}): Promise<void> {
    rig = makeRig(db, [charWith({ triggerscript: list })], [], h, false, retireAssetToasts)
    await mountForm(rig, over)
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

const rowHandle = (index: number): HTMLElement | null => document.querySelector<HTMLElement>(`[data-part="studio-scripts-v1-drag-handle"][data-index="${index}"]`)
const effectItem = (row: number, index: number): HTMLElement | null => document.querySelector<HTMLElement>(`[data-part="studio-scripts-v1-effects"][data-row="${row}"] > li[data-index="${index}"]`)
const effectHandle = (row: number, index: number): HTMLElement | null => effectItem(row, index)?.querySelector<HTMLElement>('[data-part="studio-scripts-v1-effect-drag-handle"]') ?? null
const rowLine = (): HTMLElement | null => part('studio-scripts-v1-drop-line')
const effectLine = (): HTMLElement | null => part('studio-scripts-v1-effect-drop-line')
const rowAt = (local: number): number => segmentTop + local
const effectAt = (local: number): number => effectsTop + local
const moveButton = (name: 'move-up' | 'move-down', index: number): HTMLButtonElement | null => document.querySelector<HTMLButtonElement>(`[data-action="${name}"][data-index="${index}"]`)
const rowButton = (index: number): HTMLElement | null => document.querySelector<HTMLElement>(`[data-part="studio-scripts-v1-row"][data-index="${index}"]`)

async function openRow(index: number): Promise<void> {
    rowButton(index)?.click()
    await settle()
}

function typeIn(control: HTMLInputElement | HTMLTextAreaElement, text: string): void {
    control.focus()
    control.value = text
    control.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }))
    flushSync()
}
const commentInput = (): HTMLInputElement => document.querySelector<HTMLInputElement>('[data-part="studio-scripts-field"][data-field="comment"]:not([data-list]) input')!
const effectValueInput = (row: number, index: number): HTMLTextAreaElement => effectItem(row, index)!.querySelector<HTMLTextAreaElement>('[data-part="studio-scripts-field"][data-field="value"] textarea')!

beforeEach(() => {
    setStudioEnabled(true)
    resetToastHostForTests()
    segmentTop = 100
    h.width = 1200
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => h.width })
    document.body.style.overflowY = 'auto'
    const rectOf = (element: Element): { top: number; height: number } => {
        if (element === document.body) return { top: 0, height: 600 }
        const name = element.getAttribute('data-part')
        if (name === 'studio-scripts-v1-list') return { top: segmentTop, height: 0 }
        const list = element.parentElement
        if (list?.getAttribute('data-part') === 'studio-scripts-v1-effects') return { top: effectsTop + ROW * Array.from(list.children).indexOf(element), height: ROW }
        if (name === 'studio-scripts-v1-effects') return { top: effectsTop, height: ROW * element.children.length }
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

// ---------------------------------------------------------------- V-20 Row drag

describe('V-20 Row drag', () => {
    const three = (): unknown[] => [V1('R0'), V1('R1'), V1('R2')]

    test('the handle is out of the tab order and named; a row no editor reads has none', async () => {
        await start(NON_OBJECT_X())
        const handle = rowHandle(0)!
        expect(handle.getAttribute('tabindex')).toBe('-1')
        expect(handle.getAttribute('aria-label')).toBe(L.studioScriptsDragHandle('R0'))
        expect(rowHandle(1)).toBeNull()
        expect(parts('studio-scripts-v1-drag-handle')).toHaveLength(1)
    })

    test('a drop below lands where Move down twice lands, as one undoable step', async () => {
        await start(three())
        const before = listBytes(db)
        down(rowHandle(0), rowAt(22))
        move(rowAt(120))
        expect(rowLine()).not.toBeNull()
        await up(rowAt(120))
        expect(names()).toEqual(['R1', 'R2', 'R0'])
        expect(steps(rig)).toBe(1)
        expect(rowLine()).toBeNull()
        expect(notice()).toBeNull()
        expect(rig.service.undo(A)).toEqual({ ok: true })
        expect(listBytes(db)).toBe(before)
    })

    test('a drop above lands on row 0, with a pen as with a mouse', async () => {
        await start(three())
        down(rowHandle(2), rowAt(110), 'pen')
        move(rowAt(-200), 'pen')
        await up(rowAt(-200), 'pen')
        expect(names()).toEqual(['R2', 'R0', 'R1'])
        expect(steps(rig)).toBe(1)
    })

    test('a drop one slot down lands on the next index', async () => {
        await start(three())
        down(rowHandle(0), rowAt(22))
        move(rowAt(80))
        await up(rowAt(80))
        expect(names()).toEqual(['R1', 'R0', 'R2'])
        expect(steps(rig)).toBe(1)
    })

    test('a drop on the row\'s own place, a touch pointer, Escape and a bare tap write nothing', async () => {
        await start(three())
        down(rowHandle(1), rowAt(66))
        await up(rowAt(66))
        down(rowHandle(1), rowAt(66))
        move(rowAt(130))
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
        await up(rowAt(130))
        down(rowHandle(0), rowAt(22), 'touch')
        move(rowAt(130), 'touch')
        expect(rowLine()).toBeNull()
        await up(rowAt(130), 'touch')
        expect(names()).toEqual(['R0', 'R1', 'R2'])
        expect(steps(rig)).toBe(0)
    })

    test('a drop that would flip the list mode shows the form\'s refusal and writes nothing', async () => {
        await start(MIXED_V1_LUA())
        const before = listBytes(db)
        down(rowHandle(1), rowAt(66))
        move(rowAt(-200))
        await up(rowAt(-200))
        expect(notice()).toBe(L.studioScriptsModeWouldChange)
        expect(steps(rig)).toBe(0)
        expect(listBytes(db)).toBe(before)
    })

    test('a read-only copy has disabled handles and a press writes nothing', async () => {
        await start(three(), { readOnlyCopy: true })
        expect(rowHandle(0)!.hasAttribute('disabled')).toBe(true)
        down(rowHandle(0), rowAt(22))
        move(rowAt(130))
        expect(rowLine()).toBeNull()
        await up(rowAt(130))
        expect(steps(rig)).toBe(0)
    })

    test('the open row follows the dragged row', async () => {
        await start(three())
        await openRow(0)
        down(rowHandle(0), rowAt(22))
        move(rowAt(150))
        await up(rowAt(150))
        expect(names()).toEqual(['R1', 'R2', 'R0'])
        expect(rowButton(2)!.getAttribute('aria-expanded')).toBe('true')
        expect(rowButton(0)!.getAttribute('aria-expanded')).toBe('false')
    })
})

// ---------------------------------------------------------------- V-21 Effect drag

describe('V-21 Effect drag', () => {
    const KINDS = (): Row[] => [
        { type: 'setvar', var: 'a', value: '1', operator: '=' },
        { type: 'v2EndIndent', indent: 1 },
        { type: 'triggerlua', code: 'x' },
        { type: 'madeUp' },
        'text' as unknown as Row,
    ]
    const four = (): Row[] => [
        { type: 'command', value: 'e0' },
        { type: 'command', value: 'e1' },
        { type: 'command', value: 'e2' },
        { type: 'command', value: 'e3' },
    ]
    const values = (): string[] => effectsOf(1).map((effect) => String((effect as Row).value))

    async function open(effects: unknown[]): Promise<void> {
        await start([V1('R0'), V1('R1', effects as Row[])])
        await openRow(1)
    }

    test('every kind has a handle, and the drop equals the move the buttons make', async () => {
        for (let index = 0; index < KINDS().length; index += 1) {
            await unmountAll()
            dropRig()
            await open(KINDS())
            const original = clone(KINDS())
            expect(parts('studio-scripts-v1-effect-drag-handle')).toHaveLength(KINDS().length)
            const to = index < KINDS().length - 1 ? index + 1 : index - 1
            const expected = original.slice()
            expected.splice(to, 0, ...expected.splice(index, 1))
            // Down lands past the next item's middle; up lands before the previous item.
            const aimed = to > index ? effectAt(ROW * (to + 1) - 4) : effectAt(ROW * to + 4)
            down(effectHandle(1, index), effectAt(ROW * index + 22))
            move(aimed)
            expect(effectLine()).not.toBeNull()
            await up(aimed)
            expect(JSON.stringify(effectsOf(1))).toBe(JSON.stringify(expected))
            expect(steps(rig)).toBe(1)
            expect(JSON.stringify(effectsOf(1))).not.toContain('"indent":0')
        }
    })

    test.each([0, 1, 2, 3])('the drop zones of a four-item row from item %i land in the exact order', async (from) => {
        for (let at = 0; at <= 4; at += 1) {
            await unmountAll()
            dropRig()
            await open(four())
            const before = values()
            down(effectHandle(1, from), effectAt(ROW * from + 22))
            move(effectAt(ROW * at))
            const touching = at === from || at === from + 1
            if (touching) {
                expect(effectLine()).toBeNull()
            } else {
                expect(effectLine()).not.toBeNull()
            }
            await up(effectAt(ROW * at))
            if (touching) {
                expect(values()).toEqual(before)
                expect(steps(rig)).toBe(0)
            } else {
                const to = at > from ? at - 1 : at
                const expected = before.slice()
                expected.splice(to, 0, ...expected.splice(from, 1))
                expect(values()).toEqual(expected)
                expect(steps(rig)).toBe(1)
            }
        }
    })

    test('a drop that would take the first effect of a Lua-second row 0 shows the refusal and writes nothing', async () => {
        await start(V1_LUA_SECOND())
        await openRow(0)
        const before = listBytes(db)
        down(effectHandle(0, 0), effectAt(22))
        move(effectAt(ROW * 2))
        await up(effectAt(ROW * 2))
        expect(notice()).toBe(L.studioScriptsModeWouldChange)
        expect(steps(rig)).toBe(0)
        expect(listBytes(db)).toBe(before)
    })

    test('a touch pointer starts nothing', async () => {
        await open(four())
        down(effectHandle(1, 0), effectAt(22), 'touch')
        move(effectAt(ROW * 3), 'touch')
        expect(effectLine()).toBeNull()
        await up(effectAt(ROW * 3), 'touch')
        expect(steps(rig)).toBe(0)
        expect(values()).toEqual(['e0', 'e1', 'e2', 'e3'])
    })

    test('the handle is out of the tab order and named, and the move is undone exactly', async () => {
        await open(four())
        const before = listBytes(db)
        const handle = effectHandle(1, 2)!
        expect(handle.getAttribute('tabindex')).toBe('-1')
        expect(handle.getAttribute('aria-label')).toBe(L.studioScriptsDragHandle('command'))
        down(handle, effectAt(ROW * 2 + 22))
        move(effectAt(0))
        await up(effectAt(0))
        expect(values()).toEqual(['e2', 'e0', 'e1', 'e3'])
        expect(rig.service.undo(A)).toEqual({ ok: true })
        expect(listBytes(db)).toBe(before)
    })
})

// ---------------------------------------------------------------- V-22 A pending edit before an action

describe('V-22 A pending field edit commits before the action takes its ref', () => {
    test('(a) a row drag after typing in a field of the same row lands the edit, then the move', async () => {
        await start([V1('R0'), V1('R1'), V1('R2')])
        await openRow(0)
        typeIn(commentInput(), 'Typed')
        expect(steps(rig)).toBe(0)
        down(rowHandle(0), rowAt(22))
        move(rowAt(150))
        await up(rowAt(150))
        expect(steps(rig)).toBe(2)
        expect(notice()).toBeNull()
        expect(names()).toEqual(['R1', 'R2', 'Typed'])
    })

    test('(b) an effect drag after typing in the dragged effect lands the edit, then the move', async () => {
        await start([V1('R0'), V1('R1', [{ type: 'command', value: 'a' }, { type: 'command', value: 'b' }])])
        await openRow(1)
        typeIn(effectValueInput(1, 0), 'typed')
        down(effectHandle(1, 0), effectAt(22))
        move(effectAt(ROW * 2))
        await up(effectAt(ROW * 2))
        expect(steps(rig)).toBe(2)
        expect(notice()).toBeNull()
        expect(effectsOf(1)).toEqual([{ type: 'command', value: 'b' }, { type: 'command', value: 'typed' }])
    })

    test('(c) a button click while focus stays in the field lands the edit, then the move', async () => {
        await start([V1('R0'), V1('R1'), V1('R2')])
        await openRow(0)
        typeIn(commentInput(), 'Typed')
        moveButton('move-down', 0)!.click()
        flushSync()
        await settle()
        expect(steps(rig)).toBe(2)
        expect(notice()).toBeNull()
        expect(names()).toEqual(['R1', 'Typed', 'R2'])
    })

    test('(d) a flush the history refuses stops the action and keeps the refusal line', async () => {
        await start([V1('R0'), V1('R1'), V1('R2')])
        await openRow(0)
        const input = commentInput()
        input.focus()
        const ref = triggerRowRef(live(), 0)
        rig.service.objEdit(A, buildV1Field(ref as NonNullable<typeof ref>, 'type', 'output').build)
        flushSync()
        input.value = 'Typed'
        input.dispatchEvent(new InputEvent('input', { bubbles: true }))
        moveButton('move-down', 0)!.click()
        flushSync()
        await settle()
        expect(steps(rig)).toBe(1)
        expect(notice()).toBe(L.studioScriptsChangedElsewhere)
        expect(names()).toEqual(['R0', 'R1', 'R2'])
    })
})

// ---------------------------------------------------------------- V-23 The abort rule

describe('V-23 A drag ends when what it holds no longer matches the list', () => {
    const pair = (): Row[] => [V1('R0'), V1('R1', [{ type: 'command', value: 'a' }, { type: 'command', value: 'b' }, { type: 'command', value: 'c' }])]

    test('an outside effect add on the row aborts an effect drag: no line, no refusal, no write', async () => {
        await start(pair())
        await openRow(1)
        down(effectHandle(1, 0), effectAt(22))
        move(effectAt(ROW * 3))
        expect(effectLine()).not.toBeNull()
        const ref = triggerRowRef(live(), 1)
        const next = [...effectsOf(1), { type: 'command', value: 'd' }]
        expect(rig.service.objEdit(A, buildV1Array(ref as NonNullable<typeof ref>, 'effect', next as never).build)).toMatchObject({ ok: true })
        flushSync()
        await settle()
        expect(effectLine()).toBeNull()
        await up(effectAt(ROW * 3))
        expect(notice()).toBeNull()
        expect(steps(rig)).toBe(1)
        expect(effectsOf(1)).toHaveLength(4)
    })

    test('an outside content edit to the row does not abort; the drop is refused as changed elsewhere', async () => {
        await start(pair())
        await openRow(1)
        down(effectHandle(1, 0), effectAt(22))
        move(effectAt(ROW * 3))
        const ref = triggerRowRef(live(), 1)
        expect(rig.service.objEdit(A, buildV1Field(ref as NonNullable<typeof ref>, 'type', 'output').build)).toMatchObject({ ok: true })
        flushSync()
        await settle()
        expect(effectLine()).not.toBeNull()
        await up(effectAt(ROW * 3))
        expect(notice()).toBe(L.studioScriptsChangedElsewhere)
        expect(steps(rig)).toBe(1)
        expect(effectsOf(1).map((effect) => (effect as Row).value)).toEqual(['a', 'b', 'c'])
    })

    test('an outside edit to one effect that keeps the count does not abort; the drop is refused as changed elsewhere', async () => {
        await start(pair())
        await openRow(1)
        down(effectHandle(1, 0), effectAt(22))
        move(effectAt(ROW * 3))
        const ref = triggerRowRef(live(), 1)
        const next = effectsOf(1).map((effect, at) => (at === 1 ? { ...(effect as Row), value: 'changed' } : effect))
        expect(rig.service.objEdit(A, buildV1Array(ref as NonNullable<typeof ref>, 'effect', next as never).build)).toMatchObject({ ok: true })
        flushSync()
        await settle()
        expect(effectLine()).not.toBeNull()
        await up(effectAt(ROW * 3))
        expect(notice()).toBe(L.studioScriptsChangedElsewhere)
        expect(steps(rig)).toBe(1)
        expect(effectsOf(1).map((effect) => (effect as Row).value)).toEqual(['a', 'changed', 'c'])
    })

    test('a change to the row count aborts a row drag', async () => {
        await start([V1('R0'), V1('R1'), V1('R2')])
        down(rowHandle(0), rowAt(22))
        move(rowAt(150))
        expect(rowLine()).not.toBeNull()
        document.querySelector<HTMLButtonElement>('[data-part="studio-scripts-v1-add-row"]')!.click()
        flushSync()
        await settle()
        expect(rowLine()).toBeNull()
        await up(rowAt(150))
        expect(steps(rig)).toBe(1)
        expect(names().slice(0, 3)).toEqual(['R0', 'R1', 'R2'])
    })
})
