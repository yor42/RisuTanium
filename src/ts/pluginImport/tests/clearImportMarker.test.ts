// @vitest-environment node
/**
 * T5-N30: `clearImportMarker` clears one source's `done` only while it still equals the value the undone run set. New
 * behaviour; M31 (the `ifAt` compare ignored) turns the "later run" row red. The values are literal v1 meta, as the writers
 * store them.
 */
import { describe, expect, test } from 'vitest'
import { charMetaIndex, clearImportMarker, importMarker, setImportMarker } from 'src/ts/characterMeta'
import type { CharMetaHost } from 'src/ts/characterMeta'

function host(meta: unknown): CharMetaHost {
    return { risutaniumCharMeta: meta, characters: [{ chaId: 'A' }] }
}

describe('T5-N30 clearImportMarker', () => {
    test('clears an equal done, keeps dismissed, the other source and the entries byte-equal, and stays readable', () => {
        const meta = {
            v: 1,
            entries: [{ chaId: 'A', memo: 'm', log: [[5, 'edit']] }],
            imports: { cmv5: { done: 100, dismissed: 7 }, assetGod: { done: 100 }, future: { anything: [1, 2] } },
        }
        const target = host(meta)
        const kept = JSON.stringify({ entries: meta.entries, assetGod: meta.imports.assetGod, future: meta.imports.future })

        expect(clearImportMarker(target, 'cmv5', 'done', 100)).toBe('written')

        expect(importMarker(target, 'cmv5')).toEqual({ dismissed: 7 })
        expect(JSON.stringify({ entries: meta.entries, assetGod: meta.imports.assetGod, future: meta.imports.future })).toBe(kept)
        expect(charMetaIndex(target).kind).toBe('readable')
    })

    test('a done that a later run set (another value) is left alone', () => {
        const target = host({ v: 1, entries: [], imports: { assetGod: { done: 200 } } })
        expect(clearImportMarker(target, 'assetGod', 'done', 100)).toBe('unchanged')
        expect(importMarker(target, 'assetGod')).toEqual({ done: 200 })
    })

    test('a marker left with no keys stays readable, and a later setImportMarker works', () => {
        const target = host({ v: 1, entries: [], imports: { cmv5: { done: 100 } } })
        expect(clearImportMarker(target, 'cmv5', 'done', 100)).toBe('written')
        expect(importMarker(target, 'cmv5')).toEqual({})
        expect(charMetaIndex(target).kind).toBe('readable')
        expect(setImportMarker(target, 'cmv5', 'done', 300)).toBe('written')
    })

    test('an absent source, an absent root and a null root change nothing and create nothing', () => {
        const noSource = host({ v: 1, entries: [] })
        expect(clearImportMarker(noSource, 'cmv5', 'done', 1)).toBe('unchanged')
        expect(noSource.risutaniumCharMeta).toEqual({ v: 1, entries: [] })
        const absent = host(undefined)
        expect(clearImportMarker(absent, 'cmv5', 'done', 1)).toBe('unchanged')
        expect('risutaniumCharMeta' in absent && absent.risutaniumCharMeta !== undefined).toBe(false)
        const nulled = host(null)
        expect(clearImportMarker(nulled, 'cmv5', 'done', 1)).toBe('unchanged')
        expect(nulled.risutaniumCharMeta).toBeNull()
    })

    test('an unreadable value is returned unreadable and stays byte-equal', () => {
        const value = { v: 2, entries: [], imports: { cmv5: { done: 100 } } }
        const target = host(value)
        const before = JSON.stringify(value)
        expect(clearImportMarker(target, 'cmv5', 'done', 100)).toBe('unreadable')
        expect(JSON.stringify(target.risutaniumCharMeta)).toBe(before)
    })
})
