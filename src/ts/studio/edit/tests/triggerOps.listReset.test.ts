// The list reset builder of the scripts form, pure: it reads the raw value of the trigger list through the live reader
// and builds one `objListSet` draft only while that value is still the very one the form showed.
import { describe, expect, test } from 'vitest'
import type { LiveReader } from 'src/ts/studio/history/historyModel'
import { canonicalJson, type ObjDraft } from 'src/ts/studio/history/objectListOps'
import type { ObjBuildResult } from 'src/ts/studio/history/ownerHistory.svelte'
import { buildListReset } from '../triggerOps'

type Raw = { present: boolean; value: unknown } | null

const reader = (raw: Raw, withRaw = true): LiveReader =>
    ({
        field: () => ({ had: false }),
        greetings: () => null,
        fmIndex: () => null,
        objList: () => null,
        prop: () => ({ had: false }),
        ...(withRaw ? { objListRaw: (list: string) => (list === 'trigger' ? raw : null) } : {}),
    }) as unknown as LiveReader

const VALUE = { z: 1, a: [2, { y: 'q' }] }
const EXPECTED = canonicalJson(VALUE) as string

function run(raw: Raw, expected = EXPECTED, withRaw = true): ObjBuildResult {
    return buildListReset(expected).build('D1', reader(raw, withRaw))
}

describe('buildListReset', () => {
    test('a non-list value still equal to the shown one builds one reset step', () => {
        const result = run({ present: true, value: VALUE })
        expect(result).toMatchObject({ ok: true, label: { kind: 'obj', list: 'trigger', action: 'reset', name: null } })
        expect((result as Extract<ObjBuildResult, { ok: true }>).drafts).toEqual<ObjDraft[]>([{ op: 'objListSet', list: 'trigger', after: [] }])
    })

    test('key order does not matter for the comparison, the value does', () => {
        expect(run({ present: true, value: { a: [2, { y: 'q' }], z: 1 } })).toMatchObject({ ok: true })
        expect(run({ present: true, value: { z: 2, a: [2, { y: 'q' }] } })).toEqual({ ok: false, reason: 'precondition' })
    })

    test.each([
        ['an array', { present: true, value: [] }],
        ['an absent property', { present: false, value: undefined }],
        ['a null', { present: true, value: null }],
    ])('%s is changedElsewhere: nothing to replace', (_name, raw) => {
        const op = buildListReset(EXPECTED)
        expect(op.build('D1', reader(raw as Raw))).toEqual({ ok: false, reason: 'precondition' })
        expect(op.refusal()).toBe('changedElsewhere')
    })

    test('a reader that cannot read the raw value is unreadable', () => {
        const op = buildListReset(EXPECTED)
        expect(op.build('D1', reader(null, false))).toEqual({ ok: false, reason: 'precondition' })
        expect(op.refusal()).toBe('unreadable')
    })
})