// @vitest-environment jsdom
/**
 * The script type chips of the scripts form over the real history service: the ask before a non-empty list is replaced,
 * the empty and absent lists, the refusals for lists Studio cannot read, the legacy view, the extra-row notes and the
 * unreadable-list views. Lists come from the shared fixtures and the card decoder cell in the card fixture suite.
 */
import { flushSync } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { language } from '../../lang'
import { languageEnglish as englishLanguage } from '../../lang/en'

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

import { modeTemplate } from '../../ts/studio/edit/triggerTemplates'
import { EVENT, HEADER, LUA_ROW, NON_OBJECT_X, NO_EFFECT, V1 } from '../../ts/studio/edit/tests/triggerOpsFixtures.test-helpers'
import { setStudioEnabled } from '../../ts/studio/studioSwitch.svelte'
import { A, charWith, click, dropRig, listBytes, makeRig, mountForm, part, parts, settle, steps, unmountAll, type LiveDb, type Rig } from './StudioScriptsForm.test-helpers'

type Row = Record<string, unknown>
const V2 = (): Row[] => [HEADER(), EVENT('E1'), EVENT('E2')]
const LEGACY = (extras = false): unknown[] => [{ ...LUA_ROW(), effect: extras ? [{ type: 'triggercode', code: 'legacy()' }, { type: 'setvar', var: 'a', value: 'b', operator: '=' }] : [{ type: 'triggercode', code: 'legacy()' }] }, ...(extras ? [V1('extra')] : [])]
const live = (): Record<string, unknown> => db.db.characters[0]

let rig: Rig

async function start(list: unknown): Promise<void> {
    rig = makeRig(db, [charWith({ triggerscript: list })], [], h)
    await mountForm(rig)
}

beforeEach(() => { setStudioEnabled(true) })
afterEach(async () => {
    await unmountAll()
    dropRig()
    setStudioEnabled(false)
})

const chip = (name: 'lua' | 'v2' | 'v1'): HTMLButtonElement | null => part(`studio-scripts-mode-${name}`) as HTMLButtonElement | null
const pressed = (name: 'lua' | 'v2' | 'v1'): string | null | undefined => chip(name)?.getAttribute('aria-pressed')
const notice = (): string | null => part('studio-form-refusal')?.textContent ?? null

describe('TS15-UI: switching the script type of a non-empty list', () => {
    test('the ask names the count, Cancel is first and focused, and Cancel writes nothing', async () => {
        await start(V2())
        const before = listBytes(db)
        click('studio-scripts-mode-lua')
        const sheet = part('studio-scripts-mode-confirm') as HTMLElement
        expect(sheet).not.toBeNull()
        expect(part('studio-scripts-mode-confirm-body')?.textContent).toBe('studioScriptsModeAskBody(3)')
        expect(sheet.querySelector('button')).toBe(part('studio-scripts-mode-confirm-cancel'))
        expect(document.activeElement).toBe(part('studio-scripts-mode-confirm-cancel'))
        click('studio-scripts-mode-confirm-cancel')
        expect(part('studio-scripts-mode-confirm')).toBeNull()
        expect(listBytes(db)).toBe(before)
        expect(steps(rig)).toBe(0)
    })

    test('Confirm is one step that lists the replaced rows once; undo restores the bytes', async () => {
        await start(V2())
        const before = listBytes(db)
        click('studio-scripts-mode-lua')
        click('studio-scripts-mode-confirm-ok')
        expect(part('studio-scripts-mode-confirm')).toBeNull()
        expect(steps(rig)).toBe(1)
        expect(JSON.parse(listBytes(db))).toEqual(modeTemplate('lua'))
        expect(rig.service.view(A).deleted).toHaveLength(1)
        expect(rig.service.undo(A)).toMatchObject({ ok: true })
        flushSync()
        expect(listBytes(db)).toBe(before)
    })

    test('an outside append while the ask is open: confirm writes nothing and shows the changed-elsewhere line', async () => {
        await start(V2())
        click('studio-scripts-mode-lua')
        ;(live().triggerscript as Row[]).push(EVENT('E3'))
        flushSync()
        const before = listBytes(db)
        click('studio-scripts-mode-confirm-ok')
        expect(listBytes(db)).toBe(before)
        expect(steps(rig)).toBe(0)
        expect(notice()).toBe('studioScriptsChangedElsewhere')
    })

    test('an outside in-place edit of one row while the ask is open is refused the same way', async () => {
        await start(V2())
        click('studio-scripts-mode-lua')
        ;(live().triggerscript as Row[])[1].comment = 'edited elsewhere'
        flushSync()
        const before = listBytes(db)
        click('studio-scripts-mode-confirm-ok')
        expect(listBytes(db)).toBe(before)
        expect(steps(rig)).toBe(0)
        expect(notice()).toBe('studioScriptsChangedElsewhere')
    })

    test.each([['lua'], ['v2']] as const)('an empty character list: %s asks nothing and writes one untagged step; undo gives []', async (target) => {
        await start([])
        click(`studio-scripts-mode-${target}`)
        expect(part('studio-scripts-mode-confirm')).toBeNull()
        expect(steps(rig)).toBe(1)
        expect(JSON.parse(listBytes(db))).toEqual(modeTemplate(target))
        expect(rig.service.view(A).deleted).toHaveLength(0)
        rig.service.undo(A)
        flushSync()
        expect(listBytes(db)).toBe('[]')
    })

    test.each([['lua'], ['v2']] as const)('a module with no trigger list: %s writes one untagged step; undo removes the property', async (target) => {
        rig = makeRig(db, [charWith()], [{ id: 'm1', name: 'Mod' }], h)
        await mountForm(rig, { ownerType: 'module', selectionKey: 'module:m1', moduleId: 'm1', slotIndex: 0 })
        expect('trigger' in db.db.modules[0]).toBe(false)
        click(`studio-scripts-mode-${target}`)
        expect(part('studio-scripts-mode-confirm')).toBeNull()
        expect(JSON.parse(JSON.stringify(db.db.modules[0].trigger))).toEqual(modeTemplate(target))
        rig.service.undo(`module:m1` as never)
        flushSync()
        expect('trigger' in db.db.modules[0]).toBe(false)
    })

    test('V1 on an empty list writes nothing, and the V1 chip shows and is pressed', async () => {
        await start([])
        expect(pressed('v1')).toBe('true')
        expect(pressed('lua')).toBe('false')
        click('studio-scripts-mode-v1')
        expect(steps(rig)).toBe(0)
        expect(listBytes(db)).toBe('[]')
        expect(part('studio-scripts-mode-confirm')).toBeNull()
    })

    test.each([
        ['lua', () => [LUA_ROW()]],
        ['v2', V2],
        ['v1', () => [V1('R0')]],
    ] as const)('tapping the pressed %s chip writes nothing and asks nothing', async (name, make) => {
        await start(make())
        expect(pressed(name)).toBe('true')
        const before = listBytes(db)
        click(`studio-scripts-mode-${name}`)
        expect(part('studio-scripts-mode-confirm')).toBeNull()
        expect(steps(rig)).toBe(0)
        expect(listBytes(db)).toBe(before)
    })

    test('a list holding a row Studio cannot hold refuses the chips with the unreadable-blocks line', async () => {
        await start(NON_OBJECT_X())
        const before = listBytes(db)
        click('studio-scripts-mode-lua')
        expect(part('studio-scripts-mode-confirm')).toBeNull()
        expect(notice()).toBe('studioScriptsUnreadableBlocks')
        expect(listBytes(db)).toBe(before)
        expect(steps(rig)).toBe(0)
    })

    test('a single row with no effect key: the switch is offered, and undo returns the row unchanged', async () => {
        await start(NO_EFFECT())
        const before = listBytes(db)
        expect(part('studio-scripts-unreadable')).not.toBeNull()
        click('studio-scripts-mode-lua')
        expect(part('studio-scripts-mode-confirm-body')?.textContent).toBe('studioScriptsModeAskBody(1)')
        click('studio-scripts-mode-confirm-ok')
        expect(JSON.parse(listBytes(db))).toEqual(modeTemplate('lua'))
        rig.service.undo(A)
        flushSync()
        expect(listBytes(db)).toBe(before)
    })

    test('a list that is not an array: every chip is refused with the unreadable-blocks line', async () => {
        await start('x')
        for (const name of ['lua', 'v2', 'v1'] as const) {
            click(`studio-scripts-mode-${name}`)
            expect(notice(), name).toBe('studioScriptsUnreadableBlocks')
            expect(part('studio-scripts-mode-confirm'), name).toBeNull()
        }
        expect(listBytes(db)).toBe('"x"')
        expect(steps(rig)).toBe(0)
    })
})

describe('TS36: the legacy view', () => {
    test('shows the code as text with its note, no Lua field, and no chip pressed', async () => {
        await start(LEGACY())
        expect(part('studio-scripts-legacy-code')?.textContent).toBe('legacy()')
        expect(part('studio-scripts-form')?.textContent).toContain('studioScriptsLegacyCode')
        expect(part('studio-scripts-lua')).toBeNull()
        for (const name of ['lua', 'v2'] as const) expect(pressed(name)).toBe('false')
        expect(part('studio-scripts-extra')).toBeNull()
    })

    test('extra rows and effects show their notes', async () => {
        await start(LEGACY(true))
        expect(part('studio-scripts-extra')?.textContent).toContain('studioScriptsExtraRows(1)')
        expect(part('studio-scripts-extra')?.textContent).toContain('studioScriptsExtraEffects(1)')
    })

    test.each([['lua'], ['v2']] as const)('%s opens the ask and the confirm switches', async (target) => {
        await start(LEGACY())
        click(`studio-scripts-mode-${target}`)
        expect(part('studio-scripts-mode-confirm')).not.toBeNull()
        click('studio-scripts-mode-confirm-ok')
        expect(steps(rig)).toBe(1)
        expect(JSON.parse(listBytes(db))).toEqual(modeTemplate(target))
    })

    test('V1 is hidden until showDeprecatedTriggerV1 is set, then asks', async () => {
        await start(LEGACY())
        expect(chip('v1')).toBeNull()
        db.db.showDeprecatedTriggerV1 = true
        flushSync()
        expect(chip('v1')).not.toBeNull()
        click('studio-scripts-mode-v1')
        expect(part('studio-scripts-mode-confirm')).not.toBeNull()
    })

    test('a Lua or V2 list hides the V1 chip while the setting is off; an empty or V1 list shows it', async () => {
        await start([LUA_ROW()])
        expect(chip('v1')).toBeNull()
        await unmountAll()
        await start(V2())
        expect(chip('v1')).toBeNull()
        await unmountAll()
        await start([V1('R0')])
        expect(chip('v1')).not.toBeNull()
    })
})

describe('TS37b-S: the extra-row notes', () => {
    const viewEffect = (view: 'lua' | 'legacy') => ({ type: view === 'lua' ? 'triggerlua' : 'triggercode', code: 'x' })
    const cells: ['lua' | 'legacy', number, number][] = []
    for (const view of ['lua', 'legacy'] as const) for (const rows of [0, 2]) for (const effects of [0, 1]) cells.push([view, rows, effects])

    test.each(cells)('%s view, %i extra rows, %i extra effects', async (view, extraRows, extraEffects) => {
        const first: Row = { ...LUA_ROW(), effect: [viewEffect(view), ...(extraEffects > 0 ? [{ type: 'setvar', var: 'a', value: 'b', operator: '=' }] : [])] }
        await start([first, ...Array.from({ length: extraRows }, (_, i) => V1(`extra${i}`))])
        const note = part('studio-scripts-extra')
        expect(note !== null).toBe(extraRows > 0 || extraEffects > 0)
        const text = note?.textContent ?? ''
        expect(text.includes(language.studioScriptsExtraRows(extraRows))).toBe(extraRows > 0)
        expect(text.includes(language.studioScriptsExtraEffects(extraEffects))).toBe(extraEffects > 0)
    })

    test('what runs is labelled: the English notes say the extras still run', () => {
        expect(englishLanguage.studioScriptsExtraRows(2)).toContain('still run')
        expect(englishLanguage.studioScriptsExtraEffects(1)).toContain('still run')
    })
})

describe('TS18: lists Studio cannot read', () => {
    test('a bad row after row 0 is one marked row; the other row is ordinary and there is no whole-list view', async () => {
        await start(NON_OBJECT_X())
        expect(parts('studio-scripts-unreadable-row')).toHaveLength(1)
        expect(part('studio-scripts-unreadable')).toBeNull()
        expect(part('studio-scripts-form')?.textContent).toContain('R0')
    })

    test('a V2 list whose row 0 lacks conditions shows the whole-list view, with no Import, Export or rows editor', async () => {
        const { conditions: _conditions, ...header } = HEADER()
        await start([header, EVENT('E1')])
        expect(part('studio-scripts-unreadable')).not.toBeNull()
        expect(part('studio-scripts-import')).toBeNull()
        expect(part('studio-scripts-export')).toBeNull()
        expect(part('studio-scripts-lua')).toBeNull()
    })

    test('a Lua row 0 without conditions has no Lua field', async () => {
        const { conditions: _conditions, ...row } = LUA_ROW()
        await start([row])
        expect(part('studio-scripts-unreadable')).not.toBeNull()
        expect(part('studio-scripts-lua')).toBeNull()
    })

    test('a non-array list is inert: the whole-value view, no editor', async () => {
        await start('x')
        expect(part('studio-scripts-unreadable')?.textContent).toContain('"x"')
        expect(part('studio-scripts-lua')).toBeNull()
        expect(part('studio-scripts-import')).toBeNull()
    })

    test('CharacterJS and background HTML edits leave the trigger bytes unchanged', async () => {
        rig = makeRig(db, [charWith({ triggerscript: V2(), virtualscript: 'js0' })], [], h)
        await mountForm(rig)
        const before = listBytes(db)
        const area = part('studio-scripts-charjs') as HTMLTextAreaElement
        area.value = 'js1'
        area.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }))
        flushSync()
        expect(live().virtualscript).toBe('js1')
        expect(rig.service.editText(A, 'backgroundHTML', '<div>x</div>')).toMatchObject({ ok: true })
        await settle()
        expect(listBytes(db)).toBe(before)
    })
})
