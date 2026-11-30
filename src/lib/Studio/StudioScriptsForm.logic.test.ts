import { describe, expect, test, vi } from 'vitest'
import { language } from '../../lang'
import { HEADER, LUA_ROW, NO_EFFECT, NON_OBJECT_X, V1, EVENT } from '../../ts/studio/edit/tests/triggerOpsFixtures.test-helpers'
import type { TriggerOp, TriggerRefusal } from '../../ts/studio/edit/triggerOps'
import { refusalText } from '../../ts/studio/edit/studioToasts'
import type { StudioResult } from '../../ts/studio/history/ownerHistory.svelte'
import { characterOwnerKey, moduleOwnerKey } from '../../ts/studio/history/ownerPhase'

// The module-script helpers of the form are pure; the form's own imports reach the screen store and the app API, which need
// the real stores.
vi.mock('../../ts/stores.svelte', () => ({
    DBState: { db: {} },
    selIdState: { selId: 0 },
    popUpEditorStore: { open: false, value: '', mode: 'default', language: 'markdown' },
    QuickSettings: { open: false },
}))
vi.mock('../../ts/globalApi.svelte', () => ({ downloadFile: vi.fn(), openURL: vi.fn(), getSaveMarkCount: () => 0, getFileSrc: async () => '', readImage: async () => undefined, saveAsset: async () => '' }))

const { charjsShown, firstEffectCode, firstEffectType, lowLevelOn, parseTriggerImport, scriptsBodyOf, scriptsRefusalText, triggerExportText } = await import('./StudioScriptsForm.svelte')

const bytes = (value: unknown): Uint8Array => new TextEncoder().encode(typeof value === 'string' ? value : JSON.stringify(value))
const opWith = (kind: TriggerRefusal | null): Pick<TriggerOp, 'refusal'> => ({ refusal: () => kind })
const CHAR = characterOwnerKey('c1')

describe('scriptsBodyOf', () => {
    test('reads the body of a list from row 0 only', () => {
        expect(scriptsBodyOf([])).toBe('empty')
        expect(scriptsBodyOf([LUA_ROW()])).toBe('lua')
        expect(scriptsBodyOf([{ ...LUA_ROW(), effect: [{ type: 'triggercode', code: 'x' }] }])).toBe('legacy')
        expect(scriptsBodyOf([HEADER(), EVENT('E1')])).toBe('v2')
        expect(scriptsBodyOf([V1('R0')])).toBe('v1')
        expect(scriptsBodyOf([{ ...V1('R0'), effect: [] }])).toBe('v1')
    })

    test('a list that is not an array, or whose row 0 an editor cannot read, is unreadable', () => {
        expect(scriptsBodyOf('x')).toBe('unreadable')
        expect(scriptsBodyOf(null)).toBe('unreadable')
        expect(scriptsBodyOf({})).toBe('unreadable')
        expect(scriptsBodyOf(['x'])).toBe('unreadable')
        expect(scriptsBodyOf([null])).toBe('unreadable')
        expect(scriptsBodyOf(NO_EFFECT())).toBe('unreadable')
        const { conditions: _conditions, ...noConditions } = HEADER()
        expect(scriptsBodyOf([noConditions, EVENT('E1')])).toBe('unreadable')
        expect(scriptsBodyOf([{ ...LUA_ROW(), conditions: 'x' }])).toBe('unreadable')
    })

    test('a bad row after row 0 does not change the body', () => {
        expect(scriptsBodyOf(NON_OBJECT_X())).toBe('v1')
        expect(scriptsBodyOf([HEADER(), 'x'])).toBe('v2')
    })

    test('the first-effect helpers read plain values only', () => {
        expect(firstEffectType([LUA_ROW()])).toBe('triggerlua')
        expect(firstEffectType([])).toBeNull()
        expect(firstEffectType([{ effect: [{ type: 5 }] }])).toBeNull()
        expect(firstEffectCode([{ ...LUA_ROW(), effect: [{ type: 'triggerlua', code: 'print(1)' }] }])).toBe('print(1)')
        expect(firstEffectCode([{ ...LUA_ROW(), effect: [{ type: 'triggerlua', code: 5 }] }])).toBe('')
        expect(firstEffectCode('x')).toBe('')
    })
})

describe('the flags', () => {
    test('lowLevelOn is raw truthiness', () => {
        for (const raw of [true, 1, 'true', 'false', 'x']) expect(lowLevelOn(raw)).toBe(true)
        for (const raw of [false, 0, '', null, undefined]) expect(lowLevelOn(raw)).toBe(false)
    })

    test('charjsShown is the stored text, the setting, or the latch', () => {
        expect(charjsShown('', undefined, false)).toBe(false)
        expect(charjsShown(undefined, false, false)).toBe(false)
        expect(charjsShown('x', undefined, false)).toBe(true)
        expect(charjsShown(5, undefined, false)).toBe(true)
        expect(charjsShown({}, undefined, false)).toBe(true)
        expect(charjsShown('', true, false)).toBe(true)
        expect(charjsShown('', 1, false)).toBe(false)
        expect(charjsShown('', false, true)).toBe(true)
    })
})

describe('parseTriggerImport', () => {
    const row = (): Record<string, unknown> => EVENT('E1')

    test('accepts a non-empty array of trigger objects', () => {
        const parsed = parseTriggerImport(bytes([row(), EVENT('E2')]))
        expect(parsed.kind).toBe('rows')
        if (parsed.kind === 'rows') expect(parsed.entries.map((entry) => entry.comment)).toEqual(['E1', 'E2'])
    })

    test('reads an ArrayBuffer as well as a Uint8Array', () => {
        const view = bytes([row()])
        expect(parseTriggerImport(view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength) as ArrayBuffer).kind).toBe('rows')
    })

    test('one bad element refuses the whole file', () => {
        expect(parseTriggerImport(bytes([row(), { comment: 'x' }])).kind).toBe('none')
        expect(parseTriggerImport(bytes([row(), null])).kind).toBe('none')
        expect(parseTriggerImport(bytes([row(), [row()]])).kind).toBe('none')
        expect(parseTriggerImport(bytes([row(), 'x'])).kind).toBe('none')
    })

    test('a key must be the element own property with the right shape', () => {
        expect(parseTriggerImport(bytes([{ ...row(), conditions: 'x' }])).kind).toBe('none')
        expect(parseTriggerImport(bytes([{ ...row(), effect: {} }])).kind).toBe('none')
        // A parsed "__proto__" key is an own property whose value is not the element's own `comment` and the rest.
        const text = '[{"__proto__":{"comment":"","type":"manual","conditions":[],"effect":[]}}]'
        expect(parseTriggerImport(bytes(text)).kind).toBe('none')
    })

    test('empty, non-array and invalid JSON import nothing', () => {
        expect(parseTriggerImport(bytes([])).kind).toBe('none')
        expect(parseTriggerImport(bytes({ comment: '' })).kind).toBe('none')
        expect(parseTriggerImport(bytes('not json')).kind).toBe('none')
        expect(parseTriggerImport(bytes('')).kind).toBe('none')
    })
})

describe('triggerExportText', () => {
    test('writes every row but the V2 header, as classic does', () => {
        const list = [HEADER(), EVENT('E1'), EVENT('E2')]
        expect(triggerExportText(list)).toBe(JSON.stringify(list.slice(1), null, 2))
        expect(triggerExportText([HEADER()])).toBe('[]')
    })

    test('an export reads back through the import acceptance', () => {
        const list = [HEADER(), EVENT('E1'), EVENT('E2')]
        const parsed = parseTriggerImport(bytes(triggerExportText(list)))
        expect(parsed.kind === 'rows' ? parsed.entries : null).toEqual(list.slice(1))
    })
})

describe('scriptsRefusalText', () => {
    const refused = (extra: Partial<Extract<StudioResult, { ok: false }>> = {}): StudioResult => ({ ok: false, reason: 'precondition', ...extra })

    test('a landed or unchanged write has no line', () => {
        expect(scriptsRefusalText({ ok: true }, opWith('unreadable'), CHAR)).toBeNull()
        expect(scriptsRefusalText({ ok: true, unchanged: true }, opWith(null), CHAR)).toBeNull()
    })

    test('each builder refusal kind maps to its own line', () => {
        expect(scriptsRefusalText(refused(), opWith('unreadable'), CHAR)).toBe(language.studioScriptsUnreadableBlocks)
        expect(scriptsRefusalText(refused(), opWith('changedElsewhere'), CHAR)).toBe(language.studioScriptsChangedElsewhere)
        expect(scriptsRefusalText(refused(), opWith('modeWouldChange'), CHAR)).toBe(language.studioScriptsModeWouldChange)
        expect(scriptsRefusalText(refused(), opWith('notAllowed'), CHAR)).toBe(refusalText('precondition'))
    })

    test('the kinds are three different lines', () => {
        const lines = new Set([language.studioScriptsUnreadableBlocks, language.studioScriptsChangedElsewhere, language.studioScriptsModeWouldChange])
        expect(lines.size).toBe(3)
    })

    test('a precondition with no builder kind falls back to the generic text', () => {
        expect(scriptsRefusalText(refused(), opWith(null), CHAR)).toBe(language.studioRefusalPrecondition)
    })

    test('the builder kind is read only for a precondition', () => {
        expect(scriptsRefusalText({ ok: false, reason: 'gone' }, opWith('changedElsewhere'), CHAR)).toBe(language.studioRefusalGone)
        expect(scriptsRefusalText({ ok: false, reason: 'loading' }, opWith('unreadable'), CHAR)).toBe(language.studioRefusalLoading)
        expect(scriptsRefusalText({ ok: false, reason: 'restricted' }, opWith(null), CHAR)).toBe(language.studioRefusalRestricted)
    })

    test('the service reasons keep the owner wording for a module', () => {
        expect(scriptsRefusalText({ ok: false, reason: 'gone' }, opWith(null), moduleOwnerKey('m1'))).toBe(language.studioRefusalModuleGone)
    })

    test('the planner obj refusal wins over the builder kind', () => {
        const text = scriptsRefusalText(refused({ obj: { list: 'trigger', kind: 'unreadable' } }), opWith('changedElsewhere'), CHAR)
        expect(text).toBe(language.studioScriptsUnreadableBlocks)
        expect(scriptsRefusalText(refused({ obj: { list: 'trigger', kind: 'modeWouldChange' } }), opWith(null), CHAR)).toBe(language.studioScriptsModeWouldChange)
    })

    test('an obj refusal that has no line of its own falls back to the reason text', () => {
        expect(scriptsRefusalText(refused({ obj: { list: 'trigger', kind: 'changed' } }), opWith('unreadable'), CHAR)).toBe(language.studioRefusalPrecondition)
    })
})
