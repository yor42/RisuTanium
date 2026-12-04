import { describe, expect, test } from 'vitest'
import { readLibraryList, readLibraryRecord } from '../libraryRecord'

// The pure library record reader (PLAN 2.1): unreadable records are told apart and never repaired.

function record(over: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        v: 1, id: 'u1', kind: 'skill', name: 'my-skill', description: 'does things', hash: 'a'.repeat(64), bytes: 10, files: 1,
        importedAt: 5, source: { type: 'zip', name: 'my.zip' }, asset: `assets/sk-${'c'.repeat(64)}.risuskill`, ...over,
    }
}

describe('readLibraryRecord', () => {
    test('a good record reads, with and without a version; unknown keys are allowed', () => {
        const withVersion = readLibraryRecord({ ...record(), version: '1.2', extra: [1] })
        expect(withVersion.ok && withVersion.record.version).toBe('1.2')
        const without = readLibraryRecord(record())
        expect(without.ok && Object.hasOwn(without.record, 'version')).toBe(false)
    })

    test('an unknown version or kind and a non-object are unreadable with a reason', () => {
        expect(readLibraryRecord(record({ v: 2 }))).toEqual({ ok: false, reason: 'unknownVersion' })
        expect(readLibraryRecord(record({ v: undefined }))).toEqual({ ok: false, reason: 'unknownVersion' })
        expect(readLibraryRecord(record({ kind: 'mcp' }))).toEqual({ ok: false, reason: 'unknownKind' })
        expect(readLibraryRecord(record({ kind: 'hook' }))).toEqual({ ok: false, reason: 'unknownKind' })
        for (const raw of [5, null, [], 'x']) {
            expect(readLibraryRecord(raw)).toEqual({ ok: false, reason: 'notAnObject' })
        }
    })

    test('each bad field names itself', () => {
        const fields: [string, unknown][] = [
            ['id', ''], ['id', 5], ['name', 'Bad Name'], ['name', 'a'.repeat(41)], ['name', '-x'], ['description', 'x'.repeat(501)],
            ['description', 'a\u0001b'], ['description', 7], ['version', 5], ['version', 'v'.repeat(41)], ['hash', 'z'],
            ['hash', 'A'.repeat(64)], ['bytes', -1], ['files', 1.5], ['importedAt', NaN], ['source', { type: 'rar', name: 'x' }],
            ['source', { type: 'zip', name: 'x'.repeat(201) }], ['source', null], ['asset', 'assets/other.bin'],
            ['asset', `assets/sk-${'C'.repeat(64)}.risuskill`],
        ]
        for (const [field, value] of fields) {
            expect(readLibraryRecord(record({ [field]: value })), `${field}=${JSON.stringify(value)}`).toEqual({ ok: false, reason: 'badField', field })
        }
        expect(readLibraryRecord(record({ description: 'x'.repeat(500) })).ok).toBe(true)
        expect(readLibraryRecord(record({ name: 'a'.repeat(40) })).ok).toBe(true)
    })

    test('a hostile object never throws', () => {
        const hostile = new Proxy({}, { get() { throw new Error('boom') } })
        expect(readLibraryRecord(hostile).ok).toBe(false)
    })
})

describe('readLibraryList', () => {
    test('every entry is kept in place with its own result', () => {
        const unreadable = { v: 9, items: [] }
        const list = readLibraryList([record(), unreadable, null])
        expect(list.ok && list.entries.map(entry => [entry.index, entry.read.ok])).toEqual([[0, true], [1, false], [2, false]])
        expect(list.ok && list.entries[1].raw).toBe(unreadable)
    })

    test('absent is an empty library; any other container is unreadable', () => {
        expect(readLibraryList(undefined)).toEqual({ ok: true, entries: [] })
        expect(readLibraryList([])).toEqual({ ok: true, entries: [] })
        expect(readLibraryList({})).toEqual({ ok: false })
        expect(readLibraryList(null)).toEqual({ ok: false })
        expect(readLibraryList('x')).toEqual({ ok: false })
    })
})
