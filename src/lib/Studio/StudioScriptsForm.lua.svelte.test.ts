// @vitest-environment jsdom
/**
 * The Lua view of the scripts form over the real history service: typing, the popup editor, the plain-code field (no token
 * chip, no `{ }` button, no macro picker) and a character object replaced from outside.
 */
import { flushSync } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { COALESCE_MS } from '../../ts/studio/history/historyModel'
import { createMacroIndex } from '../../ts/studio/longText/macroIndex'
import { setMacroIndexForTests } from '../../ts/studio/longText/macroIndexService'
import { setTokenCounterForTests } from '../../ts/studio/longText/tokenService'

const h = vi.hoisted(() => ({ count: 0 }))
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
vi.mock('../../lang', async () => {
    const helpers = await import('../../ts/studio/studioFixtures.test-helpers')
    return { language: helpers.studioLanguageMock() }
})

import { LUA_EXTRAS, LUA_ROW } from '../../ts/studio/edit/tests/triggerOpsFixtures.test-helpers'
import { setStudioEnabled } from '../../ts/studio/studioSwitch.svelte'
import { A, charWith, click, dropRig, keyOn, listBytes, makeRig, mountForm, part, settle, steps, typeInto, unmountAll, type LiveDb, type Rig } from './StudioScriptsForm.test-helpers'

type Row = Record<string, unknown>
const lua = (code: string): Row[] => [{ ...LUA_ROW(), effect: [{ type: 'triggerlua', code }] }]
const live = (): Row => db.db.characters[0]
const rows = (): Row[] => live().triggerscript as Row[]
const codeOf = (): unknown => ((rows()[0].effect as Row[])[0]).code
const area = (): HTMLTextAreaElement => part('studio-scripts-lua') as HTMLTextAreaElement
const notice = (): string | null => part('studio-form-refusal')?.textContent ?? null

let rig: Rig
const tokenRequests: string[] = []

async function start(list: unknown, over: Row = {}): Promise<void> {
    rig = makeRig(db, [charWith({ triggerscript: list, ...over })], [], h)
    await mountForm(rig)
}

beforeEach(() => {
    setStudioEnabled(true)
    popUpEditorStore.open = false
    popUpEditorStore.value = ''
    tokenRequests.length = 0
    setMacroIndexForTests(createMacroIndex([]))
    setTokenCounterForTests({ request: async (_key, text) => { tokenRequests.push(text); return { kind: 'app-count', count: text.length, tokenizer: 'o200k_base', model: 'M' } } })
})

afterEach(async () => {
    await unmountAll()
    setTokenCounterForTests(null)
    setMacroIndexForTests(null)
    dropRig()
    setStudioEnabled(false)
    vi.useRealTimers()
})

describe('TS9-F: typing the Lua code', () => {
    test('two inputs within the coalesce window are one step, with one mark per landed write; undo restores the code', async () => {
        await start(LUA_EXTRAS())
        const original = JSON.parse(listBytes(db))
        area().focus()
        typeInto(area(), 'a')
        rig.clock.tick(100)
        typeInto(area(), 'ab')
        expect(steps(rig)).toBe(1)
        expect(rig.marks.count).toBe(2)
        const expected = JSON.parse(JSON.stringify(original))
        expected[0].effect[0].code = 'ab'
        expect(JSON.parse(listBytes(db))).toEqual(expected)
        rig.service.undo(A)
        flushSync()
        expect(JSON.parse(listBytes(db))).toEqual(original)
    })

    test('an input after the window is a second step', async () => {
        await start(lua('x'))
        area().focus()
        typeInto(area(), 'xa')
        rig.clock.tick(COALESCE_MS + 1)
        typeInto(area(), 'xab')
        expect(steps(rig)).toBe(2)
    })

    test('unknown keys, the per-trigger Low Level Access, the extra effect and the extra row all survive an edit', async () => {
        await start(LUA_EXTRAS())
        area().focus()
        typeInto(area(), 'print(2)')
        const after = rows()
        expect(after[0].x_row).toEqual({ keep: [1, 2] })
        expect(after[0].lowLevelAccess).toBe(true)
        expect((after[0].effect as Row[])[0].x_eff).toBe(1)
        expect((after[0].effect as Row[])[1]).toMatchObject({ type: 'setvar', var: 'a' })
        expect(after).toHaveLength(2)
    })
})

describe('T-LT-S: the Lua and CharacterJS fields are plain code', () => {
    const none = (scope: ParentNode): void => {
        expect(scope.querySelector('[data-part="studio-lt-tokens"]')).toBeNull()
        expect(scope.querySelector('[data-part="studio-lt-braces"]')).toBeNull()
    }

    test.each([['studio-scripts-lua'], ['studio-scripts-charjs']])('%s: no chip, no braces button, no count, no sheet, no picker', async (name) => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
        await start(lua('x'), { virtualscript: 'js' })
        none(part('studio-scripts-form') as HTMLElement)
        const field = part(name) as HTMLTextAreaElement
        field.focus()
        vi.advanceTimersByTime(2000)
        await settle()
        expect(tokenRequests).toEqual([])
        expect(keyOn(field, ' ', { code: 'Space', ctrlKey: true, shiftKey: true }).defaultPrevented).toBe(false)
        expect(document.querySelector('[role="dialog"][aria-modal="true"]')).toBeNull()
        typeInto(field, '{{')
        await settle()
        expect(document.querySelector('[data-part="studio-lt-picker"]')).toBeNull()
    })

    test.each([['studio-scripts-lua'], ['studio-scripts-charjs']])('%s: the focus layer shows none of the three either', async (name) => {
        await start(lua('x'), { virtualscript: 'js' })
        const field = part(name) as HTMLTextAreaElement
        keyOn(field, 'e', { ctrlKey: true })
        const layer = part('studio-lt-focus-layer') as HTMLElement
        expect(layer).not.toBeNull()
        none(layer)
    })
})

describe('TS27: the popup editor', () => {
    test('opens with the Lua language and the code', async () => {
        await start(lua('print(1)'))
        click('studio-scripts-lua-editor')
        expect(popUpEditorStore.open).toBe(true)
        expect(popUpEditorStore.language).toBe('lua')
        expect(popUpEditorStore.value).toBe('print(1)')
    })

    test('a changed close is one step that merges with typing; undo restores the code from before typing', async () => {
        await start(lua('c0'))
        area().focus()
        typeInto(area(), 'c0a')
        rig.clock.tick(100)
        click('studio-scripts-lua-editor')
        popUpEditorStore.value = 'c0ab'
        popUpEditorStore.open = false
        flushSync()
        expect(codeOf()).toBe('c0ab')
        expect(steps(rig)).toBe(1)
        rig.service.undo(A)
        flushSync()
        expect(codeOf()).toBe('c0')
    })

    test('row 0 replaced while open: the close is refused as changed-elsewhere and writes nothing', async () => {
        await start(lua('c0'))
        click('studio-scripts-lua-editor')
        ;(live().triggerscript as Row[])[0] = { ...LUA_ROW(), comment: 'replaced', effect: [{ type: 'triggerlua', code: 'other' }] }
        flushSync()
        const before = listBytes(db)
        popUpEditorStore.value = 'popup text'
        popUpEditorStore.open = false
        flushSync()
        expect(listBytes(db)).toBe(before)
        expect(steps(rig)).toBe(0)
        expect(notice()).toBe('studioScriptsChangedElsewhere')
    })

    test('an in-place outside push into row 0 effects while open: the close is refused and the pushed effect is kept', async () => {
        await start(lua('c0'))
        click('studio-scripts-lua-editor')
        ;((live().triggerscript as Row[])[0].effect as Row[]).push({ type: 'setvar', var: 'p', value: 'q', operator: '=' })
        flushSync()
        popUpEditorStore.value = 'popup text'
        popUpEditorStore.open = false
        flushSync()
        expect(steps(rig)).toBe(0)
        expect(notice()).toBe('studioScriptsChangedElsewhere')
        expect(codeOf()).toBe('c0')
        expect(((rows()[0].effect as Row[])[1])).toMatchObject({ type: 'setvar', var: 'p' })
    })
})

describe('TS27-U: an unchanged popup close', () => {
    test('lands no step and shows no line (a guard: it holds at the builder and the seam)', async () => {
        await start(lua('c0'))
        const before = listBytes(db)
        click('studio-scripts-lua-editor')
        popUpEditorStore.open = false
        flushSync()
        expect(steps(rig)).toBe(0)
        expect(listBytes(db)).toBe(before)
        expect(notice()).toBeNull()
    })
})

describe('T-STALE: a character object replaced from outside', () => {
    test('the field shows the new code while unfocused, and the next keystroke lands on the live object', async () => {
        await start(lua('old'))
        const stale = db.db.characters[0]
        db.db.characters[0] = charWith({ triggerscript: lua('new') })
        flushSync()
        expect(area().value).toBe('new')
        area().focus()
        typeInto(area(), 'newX')
        expect(codeOf()).toBe('newX')
        expect((((stale.triggerscript as Row[])[0].effect as Row[])[0]).code).toBe('old')
    })
})
