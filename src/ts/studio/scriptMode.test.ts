import { describe, expect, test } from 'vitest'
import { checkTriggerModeKept, isEditorReadable, isSeamHoldable, liveSpanOf, modeOfRows, scriptModeOf } from './scriptMode'

describe('3f script mode', () => {
    test('triggerlua and triggercode read as lua', () => {
        expect(scriptModeOf([{ effect: [{ type: 'triggerlua' }] }])).toBe('lua')
        expect(scriptModeOf([{ effect: [{ type: 'triggercode' }] }])).toBe('lua')
    })

    test('a v2Header first effect reads as v2', () => {
        expect(scriptModeOf([{ effect: [{ type: 'v2Header' }, { type: 'v2SetVar' }] }])).toBe('v2')
    })

    test('any other first effect reads as v1', () => {
        expect(scriptModeOf([{ effect: [{ type: 'setvar' }] }])).toBe('v1')
        expect(scriptModeOf([{ effect: [] }])).toBe('v1')
        expect(scriptModeOf([{}])).toBe('v1')
    })

    test('a missing or empty list is empty, not v1', () => {
        expect(scriptModeOf([])).toBe('empty')
        expect(scriptModeOf(undefined)).toBe('empty')
        expect(scriptModeOf(null)).toBe('empty')
    })

    test('only the first trigger decides', () => {
        expect(scriptModeOf([{ effect: [{ type: 'setvar' }] }, { effect: [{ type: 'triggerlua' }] }])).toBe('v1')
    })
})

const row = (type: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({ comment: '', type: 'manual', conditions: [], effect: [{ type }], ...extra })
const LUA = row('triggerlua')
const HEADER = row('v2Header')
const EVENT = { comment: 'e', type: 'manual', conditions: [], effect: [] }
const V1 = row('setvar')

describe('TS38a: the row predicates and the mode helpers', () => {
    test('isSeamHoldable accepts a plain object only; isEditorReadable also needs array conditions and effect', () => {
        for (const bad of [null, undefined, 'x', 3, [], [{}]]) {
            expect(isSeamHoldable(bad)).toBe(false)
            expect(isEditorReadable(bad)).toBe(false)
        }
        expect(isSeamHoldable({})).toBe(true)
        expect(isEditorReadable({})).toBe(false)
        expect(isEditorReadable({ conditions: [], effect: {} })).toBe(false)
        expect(isEditorReadable({ conditions: 'x', effect: [] })).toBe(false)
        expect(isEditorReadable(EVENT)).toBe(true)
    })

    test('modeOfRows reads row 0 of rows of any shape without throwing', () => {
        expect(modeOfRows([])).toBe('empty')
        expect(modeOfRows([LUA])).toBe('lua')
        expect(modeOfRows([HEADER, EVENT])).toBe('v2')
        expect(modeOfRows([V1])).toBe('v1')
        expect(modeOfRows(['x', LUA])).toBe('v1')
        expect(modeOfRows([null])).toBe('v1')
        expect(modeOfRows([{ effect: 'x' }])).toBe('v1')
        expect(modeOfRows([{ effect: [5] }])).toBe('v1')
    })

    test('liveSpanOf: v2 for a V2 list, v1 for V1 or empty, null for Lua and for an unreadable row 0', () => {
        expect(liveSpanOf([HEADER, EVENT])).toBe('v2')
        expect(liveSpanOf([V1])).toBe('v1')
        expect(liveSpanOf([])).toBe('v1')
        expect(liveSpanOf([LUA])).toBeNull()
        expect(liveSpanOf([row('triggercode')])).toBeNull()
        expect(liveSpanOf(['x'])).toBeNull()
        expect(liveSpanOf([{ type: 'manual' }])).toBeNull()
    })

    test('checkTriggerModeKept: a kept mode passes, a changed mode fails, empty counts as v1', () => {
        expect(checkTriggerModeKept([V1], [V1, EVENT], 'v1')).toBe(true)
        expect(checkTriggerModeKept([], [V1], 'empty')).toBe(true)
        expect(checkTriggerModeKept([], [V1], 'v1')).toBe(true)
        expect(checkTriggerModeKept([V1], [LUA, V1], 'v1')).toBe(false)
        expect(checkTriggerModeKept([], [LUA], 'empty')).toBe(false)
        expect(checkTriggerModeKept([V1], [], 'v1')).toBe(true)
        expect(checkTriggerModeKept([LUA], [LUA, EVENT], 'lua')).toBe(true)
    })

    test('checkTriggerModeKept: the mode it was offered in must be the live mode', () => {
        expect(checkTriggerModeKept([V1], [V1], 'v2')).toBe(false)
        expect(checkTriggerModeKept([HEADER, EVENT], [HEADER, EVENT], 'v1')).toBe(false)
    })

    test('checkTriggerModeKept: in V2 row 0 keeps its anchor', () => {
        expect(checkTriggerModeKept([HEADER, EVENT], [HEADER, EVENT, EVENT], 'v2')).toBe(true)
        expect(checkTriggerModeKept([HEADER, EVENT], [{ ...HEADER, comment: 'renamed' }, EVENT], 'v2')).toBe(false)
        expect(checkTriggerModeKept([HEADER, EVENT], [row('v2Header', { futureKey: 1 }), EVENT], 'v2')).toBe(false)
        expect(checkTriggerModeKept([HEADER, EVENT], [], 'v2')).toBe(false)
    })
})
