// The crafted trigger lists the effect sheet tests share. Each list is a whole V2 `triggerscript` (header first) whose
// events are `start` events, so the picker offers every category the allow lists admit. `StudioScriptsForm.cardFixture.test.ts`
// (FX-S5) decodes each list through the real card decoder and pins it as written, so a test never relies on a list the
// decoder would have changed. Every call returns a fresh list.
import { v2DefaultEffect } from '../triggerV2Defaults'
import { EVENT, HEADER, type Row } from './triggerOpsFixtures.test-helpers'

/** A `start` event: the allow lists of display and request events hide some Control types, a start event hides none. */
const START = (name: string, effect: unknown[] = []): Row => ({ ...EVENT(name, effect), type: 'start' })

const listOf = (...events: Row[]): Row[] => [HEADER(), ...events]

/** One effect list as the single `start` event `E1` of a whole list. */
export const sc5ListOf = (effect: unknown[]): Row[] => listOf(START('E1', effect))

/**
 * One effect per Control type that has fields, each carrying an unknown key, a key order that differs from the
 * default's, and a number in a field the test never touches.
 */
export const SC5_EXTRA = (): Row[] => listOf(START('E1', [
    { x_extra: { n: [1] }, indent: 0, value: 'a', var: 7, valueType: 'value', operator: '=', type: 'v2SetVar' },
    { x_extra: { n: [1] }, indent: 0, value: 'a', var: 7, valueType: 'value', type: 'v2DeclareLocalVar' },
    { x_extra: { n: [1] }, outputVar: 3, expression: 'a', expressionType: 'value', indent: 0, type: 'v2Calculate' },
    { x_extra: { n: [1] }, type: 'v2IfAdvanced', source: 1, target: '', targetType: 'value', sourceType: 'value', condition: '=', indent: 0 },
    { x_extra: { n: [1] }, value: 3, valueType: 'value', indent: 0, type: 'v2LoopNTimes' },
    { x_extra: { n: [1] }, value: 4, valueType: 'value', indent: 0, type: 'v2Command' },
    { x_extra: { n: [1] }, source: 5, sourceType: 'value', indent: 0, type: 'v2ConsoleLog' },
    { x_extra: { n: [1] }, target: 'E1', indent: 0, type: 'v2RunTrigger' },
    { x_extra: { n: [1] }, value: 9, indent: 0, type: 'v2Comment' },
]))

/** Stored values another producer could write: numbers in text fields, an object, a foreign enum, an absent type select. */
export const SC5_FOREIGN = (): Row[] => listOf(START('E1', [
    { ...v2DefaultEffect('v2SetVar'), var: 7, value: 5 },
    { type: 'v2SetVar', var: 'a', value: 'b', operator: '^=', indent: 0 },
    { ...v2DefaultEffect('v2Comment'), value: { a: 1 } },
    { ...v2DefaultEffect('v2IfAdvanced'), condition: '??' },
]))

/**
 * Events and a `v2RunTrigger`: one unnamed event, one event whose `comment` is not a string, one row whose `effect` is
 * not a list (still an object, so it is listed) and one row that is not an object at all (the seam cannot hold it).
 */
export const SC5_RUNTRIGGER = (): (Row | null)[] => [
    HEADER(),
    START('Caller', [{ ...v2DefaultEffect('v2RunTrigger'), target: 'Missing' }]),
    START(''),
    START('Last'),
    { ...START('NumberName'), comment: 7 },
    { ...START('Unholdable'), effect: 'oops' },
    null,
]

/** Card strings that would become markup if a field rendered them as HTML. */
export const SC5_HOSTILE = (): Row[] => listOf(
    START('<img src=x onerror=alert(1)>', [
        { ...v2DefaultEffect('v2Comment'), value: '"><svg onload=alert(1)>' },
        { ...v2DefaultEffect('v2RunTrigger'), target: '<img src=x onerror=alert(2)>' },
        { ...v2DefaultEffect('v2SetVar'), operator: '<img src=x onerror=alert(4)>', valueType: '"><svg onload=alert(5)>' },
    ]),
    START('"><svg onload=alert(3)>'),
)

const ifRow = (indent?: number | string): Row => {
    const row: Row = { ...v2DefaultEffect('v2IfAdvanced') }
    if (indent === undefined) delete row.indent
    else row.indent = indent
    return row
}
const endRow = (indent: number | string): Row => ({ type: 'v2EndIndent', indent })
const elseRow = (indent?: number | string): Row => indent === undefined ? { type: 'v2Else' } : { type: 'v2Else', indent }

/**
 * Effect lists whose stored indents are strings or absent. The state `elseBranchOf` must report for the If at row 0:
 * A1 none, A2 noEnd, A3 noEnd, A4 none, A5 noEnd, A6 none.
 */
export const SC5_STRING_INDENT: Readonly<Record<'A1' | 'A2' | 'A3' | 'A4' | 'A5' | 'A6', () => Row[]>> = {
    A1: () => [ifRow(0), endRow(1), elseRow('0'), endRow(1)],
    A2: () => [ifRow('0'), endRow(1), elseRow(0), endRow(1)],
    A3: () => [ifRow(0), endRow('1'), elseRow(0), endRow('1')],
    A4: () => [ifRow(0), endRow('1'), elseRow(0), endRow(1)],
    A5: () => [ifRow(), endRow(1)],
    A6: () => [ifRow(0), endRow(1), elseRow(), endRow(1)],
}

export const SC5_STRING_INDENT_EXPECTED: Readonly<Record<keyof typeof SC5_STRING_INDENT, 'else' | 'none' | 'noEnd'>> = {
    A1: 'none', A2: 'noEnd', A3: 'noEnd', A4: 'none', A5: 'noEnd', A6: 'none',
}

export const SC5_LISTS = { SC5_EXTRA, SC5_FOREIGN, SC5_RUNTRIGGER, SC5_HOSTILE } as const
