import { describe, expect, test } from 'vitest'
import { charMetaEntry, readCharMeta, setMemo, setThumb, type CharMetaHost } from './characterMeta'

describe('N0b: a removed field is deleted, not left as an undefined key, on a $state value', () => {
    test('setMemo with empty text and setThumb with null leave no own memo or thumb key and the value stays readable', () => {
        const host: CharMetaHost = $state({
            characters: [{ chaId: 'A' }],
            risutaniumCharMeta: { v: 1, entries: [{ chaId: 'A', memo: 'm', thumb: 'assets/t.png', log: [[1, 'new']] }] },
        })
        expect(setMemo(host, 'A', '')).toBe('written')
        expect(setThumb(host, 'A', null)).toBe('written')
        const entry = charMetaEntry(host, 'A')
        expect(entry).toBeDefined()
        expect(Object.hasOwn(entry ?? {}, 'memo')).toBe(false)
        expect(Object.hasOwn(entry ?? {}, 'thumb')).toBe(false)
        expect(entry).toEqual({ chaId: 'A', log: [[1, 'new']] })
        expect(readCharMeta(host.risutaniumCharMeta).kind).toBe('readable')
    })

    test('a write on a $state value that has the field absent creates a readable root', () => {
        const host: CharMetaHost = $state({ characters: [{ chaId: 'A' }] })
        expect(setMemo(host, 'A', 'x')).toBe('written')
        expect(readCharMeta(host.risutaniumCharMeta).kind).toBe('readable')
        expect(charMetaEntry(host, 'A')?.memo).toBe('x')
    })
})
