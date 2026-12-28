// @vitest-environment node
/**
 * The strict reader of a card's `undo` member: only what the card's own tool can change, each old value of its field's type.
 */
import { describe, expect, test } from 'vitest'

import type { DecidedIrisItem } from 'src/ts/process/utility/conversations/irisCards'
import type { JsonValue } from 'src/ts/storage/blockFrame'
import { PRESET_FIELDS } from 'src/ts/studio/edit/presetFields'
import { IRIS_PRESET_FIELDS, IRIS_PRESET_NUMBER_ARGS, type IrisPresetArg } from '../irisOwnedKind'
import { readUndo } from '../irisUndoRecord'

const NOW = 'a'.repeat(64)
const SETTINGS = 'iris-propose-settings-edit'
const PERSONA = 'iris-propose-persona-edit'
const PRESET = 'iris-propose-preset-edit'
const REGEX = 'iris-propose-preset-regex-edit'
const TEMPLATE = 'iris-propose-preset-template-edit'

const item = (tool: string, undo: JsonValue | undefined, outcome: DecidedIrisItem['outcome'] = 'applied'): DecidedIrisItem =>
    ({ n: 1, state: 'applied', at: 1, tool, target: { k: 'settings' }, parts: {}, outcome, ...(undo === undefined ? {} : { undo }) })
const kept = (...changes: JsonValue[]): JsonValue => ({ v: 1, kept: true, changes })
const value = (key: string, old: JsonValue): JsonValue => ({ k: 'value', key, had: true, old, now: NOW })
const list = (key: string, over: Record<string, JsonValue> = {}): JsonValue => ({ k: 'list', key, at: 0, drop: 1, rows: [], old: NOW, now: NOW, ...over })

describe('what the reader allows', () => {
    test.each<[string, JsonValue]>([
        [SETTINGS, value('temperature', 80)],
        [SETTINGS, value('aiModel', 'pluginmodel:::x')],
        [SETTINGS, value('temperature', 99999)],
        [SETTINGS, { k: 'value', key: 'swipe', had: false, now: NOW }],
        [SETTINGS, { k: 'module', id: 'M', old: true }],
        [PERSONA, value('description', 'x')],
        [PRESET, value('temperature', 5)],
        [PRESET, value('mainPrompt', 'x')],
        [PRESET, { k: 'value', key: 'min_p', had: false, now: NOW }],
        [REGEX, list('regex')],
        [TEMPLATE, list('promptTemplate')],
    ])('%s takes %o', (tool, change) => {
        expect(readUndo(item(tool, kept(change)))).toMatchObject({ kept: true, changes: [change] })
    })

    test.each<[string, JsonValue]>([
        [SETTINGS, value('openAIKey', 'x')],
        [SETTINGS, value('name', 'x')],
        [SETTINGS, value('presetApiType', 'x')],
        [SETTINGS, value('temperature', '80')],
        [SETTINGS, value('swipe', 1)],
        [SETTINGS, { k: 'module', id: '', old: true }],
        [SETTINGS, { k: 'module', id: 'M', old: 'yes' }],
        [PERSONA, value('icon', 'x')],
        [PERSONA, value('personaPrompt', 'x')],
        [PERSONA, { k: 'value', key: 'name', had: false, now: NOW }],
        [PERSONA, { k: 'module', id: 'M', old: true }],
        [PRESET, value('presetApiType', 'x')],
        [PRESET, value('temperature', 'hot')],
        [PRESET, value('name', 5)],
        [PRESET, list('regex')],
        [REGEX, list('promptTemplate')],
        [REGEX, list('regex', { at: -1 })],
        [REGEX, list('regex', { drop: 1.5 })],
        [REGEX, list('regex', { rows: 'x' })],
        [REGEX, value('temperature', 1)],
        [TEMPLATE, list('promptTemplate', { now: 'x' })],
        ['iris-propose-module-edit', value('temperature', 1)],
        ['iris-propose-character-edit', value('temperature', 1)],
    ])('%s refuses %o', (tool, change) => {
        expect(readUndo(item(tool, kept(change)))).toBeNull()
    })

    test('two list changes, an empty list of changes, another version, another outcome and no member give no Undo', () => {
        expect(readUndo(item(REGEX, kept(list('regex'), list('regex'))))).toBeNull()
        expect(readUndo(item(SETTINGS, kept()))).toBeNull()
        expect(readUndo(item(SETTINGS, { v: 2, kept: false }))).toBeNull()
        expect(readUndo(item(SETTINGS, kept(value('temperature', 1)), 'stale'))).toBeNull()
        expect(readUndo(item(SETTINGS, undefined))).toBeNull()
        expect(readUndo(item(SETTINGS, { v: 1, kept: false }))).toBe('not-kept')
    })
})

describe('the preset field kinds', () => {
    test('the number arguments are exactly the fields whose Studio value is a number', () => {
        const numbers = (Object.keys(IRIS_PRESET_FIELDS) as IrisPresetArg[]).filter((arg) => PRESET_FIELDS[IRIS_PRESET_FIELDS[arg]].value === 'number')
        expect([...IRIS_PRESET_NUMBER_ARGS]).toEqual(numbers)
    })
})
