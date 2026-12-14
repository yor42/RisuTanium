import { describe, expect, test, vi } from 'vitest'

const alertNormal = vi.hoisted(() => vi.fn())
vi.mock('./alert', () => ({ alertNormal }))

import {
    type CharMetaHost, LOG_MAX, MEMO_MAX,
    appendLog, charMetaEntry, charMetaIndex, copyEntry, editCharMeta, importMarker, readCharMeta, reconcileCharMeta,
    setImportMarker, setMemo, setThumb, setThumbAfterSave,
} from './characterMeta'

function slot(chaId: unknown): { chaId?: string } {
    return { chaId } as { chaId?: string }
}

/** A host whose slots carry the given ids; the meta field is only set when `meta` is passed. */
function makeHost(ids: unknown[], ...meta: [unknown?]): CharMetaHost {
    const host: CharMetaHost = { characters: ids.map(slot) }
    if (meta.length > 0) {
        host.risutaniumCharMeta = meta[0]
    }
    return host
}

const hasField = (host: CharMetaHost): boolean => Object.hasOwn(host, 'risutaniumCharMeta')
const clone = <T>(value: T): T => structuredClone(value)

describe('N0: the writer output is the v1 literal', () => {
    test('a memo on A from an absent field', () => {
        const host = makeHost(['A'])
        expect(setMemo(host, 'A', 'm')).toBe('written')
        expect(host.risutaniumCharMeta).toEqual({ v: 1, entries: [{ chaId: 'A', memo: 'm' }] })
    })

    test('a thumb and a log row keep the key set of the shape', () => {
        const host = makeHost(['A'])
        setThumb(host, 'A', 'assets/t.png')
        appendLog(host, 'A', 'import', 3, 1700)
        appendLog(host, 'A', 'new', undefined, 1701)
        expect(host.risutaniumCharMeta).toEqual({ v: 1, entries: [{ chaId: 'A', thumb: 'assets/t.png', log: [[1700, 'import', 3], [1701, 'new']] }] })
    })
})

describe('N1: an unreadable value is never written', () => {
    const unreadable: [string, unknown][] = [
        ['a future version', { v: 99, entries: [{ chaId: 'A', thumb: 'assets/a.png', x: 1 }] }],
        ['a string', 'text'],
        ['a number', 5],
        ['an array', []],
        ['an unknown root key', { v: 1, entries: [], extra: 1 }],
        ['an unknown entry key', { v: 1, entries: [{ chaId: 'A', extra: 1 }] }],
        ['a repeated chaId', { v: 1, entries: [{ chaId: 'A' }, { chaId: 'A', memo: 'x' }] }],
        ['an empty chaId', { v: 1, entries: [{ chaId: '' }] }],
        ['a numeric chaId', { v: 1, entries: [{ chaId: 4 }] }],
        ['an empty thumb', { v: 1, entries: [{ chaId: 'A', thumb: '' }] }],
        ['a bad log row', { v: 1, entries: [{ chaId: 'A', log: [[1]] }] }],
        ['a non-plain imports source', { v: 1, entries: [], imports: { other: 5 } }],
        ['a known source with a stray key', { v: 1, entries: [], imports: { cmv5: { done: 1, extra: 2 } } }],
        ['a known source with a non-number', { v: 1, entries: [], imports: { cmv5: { done: 'x' } } }],
    ]

    test.each(unreadable)('%s: every writer returns unreadable and the bytes stay', (_name, value) => {
        const host = makeHost(['A', 'B'], clone(value))
        const before = clone(host.risutaniumCharMeta)
        expect(readCharMeta(host.risutaniumCharMeta)).toEqual({ kind: 'unreadable' })
        expect(setMemo(host, 'A', 'x')).toBe('unreadable')
        expect(setThumb(host, 'A', 'assets/a.png')).toBe('unreadable')
        expect(appendLog(host, 'A', 'new')).toBe('unreadable')
        expect(copyEntry(host, 'A', 'B')).toBe('unreadable')
        expect(setImportMarker(host, 'cmv5', 'done', 1)).toBe('unreadable')
        expect(editCharMeta(host, () => undefined)).toBe('unreadable')
        expect(host.risutaniumCharMeta).toEqual(before)
        expect(charMetaEntry(host, 'A')).toBeUndefined()
        expect(charMetaIndex(host)).toEqual({ kind: 'unreadable' })
    })

    test('loose readability: a log longer than the cap, a long memo, an unknown source object and a non-asset thumb stay readable', () => {
        const rows = Array.from({ length: 30 }, (_, i) => [i, 'whatever'])
        const value = {
            v: 1,
            entries: [{ chaId: 'A', memo: 'x'.repeat(MEMO_MAX + 500), thumb: 'not-a-path', log: rows }],
            imports: { future: { anything: [1, { a: 2 }] }, cmv5: { done: 5 } },
        }
        expect(readCharMeta(value).kind).toBe('readable')
        expect(readCharMeta({ v: 1, entries: [], imports: {} }).kind).toBe('readable')
    })
})

describe('N1c: copyEntry onto an existing target', () => {
    test('memo and thumb are replaced, a missing source field is removed, the target log stays', () => {
        const host = makeHost(['S', 'T'], {
            v: 1,
            entries: [
                { chaId: 'S', memo: 'from source', log: [[1, 'new']] },
                { chaId: 'T', memo: 'old', thumb: 'assets/t.png', log: [[2, 'avatar'], [3, 'zzz']] },
            ],
        })
        expect(copyEntry(host, 'S', 'T')).toBe('written')
        expect(charMetaEntry(host, 'T')).toEqual({ chaId: 'T', memo: 'from source', log: [[2, 'avatar'], [3, 'zzz']] })
        expect(charMetaEntry(host, 'S')).toEqual({ chaId: 'S', memo: 'from source', log: [[1, 'new']] })
    })

    test('a target left with no memo, no thumb and no log is removed', () => {
        const host = makeHost(['S', 'T'], { v: 1, entries: [{ chaId: 'S', log: [[1, 'new']] }, { chaId: 'T', memo: 'old' }] })
        expect(copyEntry(host, 'S', 'T')).toBe('written')
        expect(charMetaEntry(host, 'T')).toBeUndefined()
    })

    test('copy into an absent target creates it without the log', () => {
        const host = makeHost(['S', 'T'], { v: 1, entries: [{ chaId: 'S', memo: 'm', thumb: 'assets/s.png', log: [[1, 'new']] }] })
        expect(copyEntry(host, 'S', 'T')).toBe('written')
        expect(charMetaEntry(host, 'T')).toEqual({ chaId: 'T', memo: 'm', thumb: 'assets/s.png' })
    })

    test('neither entry present, or a source with only a log and no target, is unchanged', () => {
        const host = makeHost(['S', 'T'], { v: 1, entries: [{ chaId: 'S', log: [[1, 'new']] }] })
        const before = clone(host.risutaniumCharMeta)
        expect(copyEntry(host, 'X', 'T')).toBe('unchanged')
        expect(copyEntry(host, 'S', 'T')).toBe('unchanged')
        expect(host.risutaniumCharMeta).toEqual(before)
    })
})

describe('N1d: editCharMeta on an unreadable value never invokes edit', () => {
    test('{v:99} returns unreadable and the spy is not called; null and absent invoke it once', () => {
        const edit = vi.fn()
        expect(editCharMeta(makeHost(['A'], { v: 99 }), edit)).toBe('unreadable')
        expect(edit).not.toHaveBeenCalled()
        expect(editCharMeta(makeHost(['A'], null), edit)).toBe('unchanged')
        expect(edit).toHaveBeenCalledTimes(1)
        expect(editCharMeta(makeHost(['A']), edit)).toBe('unchanged')
        expect(edit).toHaveBeenCalledTimes(2)
    })

    test('a batch method used after the callback returned throws', () => {
        let kept: Parameters<Parameters<typeof editCharMeta>[1]>[0] | undefined
        editCharMeta(makeHost(['A']), (batch) => { kept = batch })
        expect(() => kept?.setMemo('A', 'x')).toThrow()
    })
})

describe('N5: the memo clip', () => {
    test('2,001 units are clipped to 2,000', () => {
        const host = makeHost(['A'])
        setMemo(host, 'A', 'x'.repeat(MEMO_MAX + 1))
        expect(charMetaEntry(host, 'A')?.memo).toHaveLength(MEMO_MAX)
    })

    test('a pair straddling unit 2,000 is clipped to 1,999', () => {
        const host = makeHost(['A'])
        setMemo(host, 'A', 'x'.repeat(MEMO_MAX - 1) + '\u{1F600}' + 'tail')
        expect(charMetaEntry(host, 'A')?.memo).toBe('x'.repeat(MEMO_MAX - 1))
    })

    test('a pair that ends at unit 2,000 is kept whole', () => {
        const host = makeHost(['A'])
        setMemo(host, 'A', 'x'.repeat(MEMO_MAX - 2) + '\u{1F600}' + 'tail')
        expect(charMetaEntry(host, 'A')?.memo).toBe('x'.repeat(MEMO_MAX - 2) + '\u{1F600}')
    })

    test('a stored 2,500-unit memo stays readable and an identical write is unchanged', () => {
        const long = 'y'.repeat(2500)
        const host = makeHost(['A'], { v: 1, entries: [{ chaId: 'A', memo: long }] })
        expect(readCharMeta(host.risutaniumCharMeta).kind).toBe('readable')
        expect(charMetaEntry(host, 'A')?.memo).toBe(long)
        expect(setMemo(host, 'A', 'z')).toBe('written')
    })

    test('an empty memo removes the memo and then the empty entry, and the root stays', () => {
        const host = makeHost(['A'], { v: 1, entries: [{ chaId: 'A', memo: 'm' }] })
        expect(setMemo(host, 'A', '')).toBe('written')
        expect(host.risutaniumCharMeta).toEqual({ v: 1, entries: [] })
        expect(setMemo(host, 'A', '')).toBe('unchanged')
    })
})

describe('N6: unknown imports sources and unknown log kinds survive every writer', () => {
    function base(): unknown {
        return {
            v: 1,
            entries: [
                { chaId: 'A', memo: 'm', log: [[1, 'new']] },
                { chaId: 'B', log: [[2, 'future-kind', 7], [3, 'other']] },
                { chaId: 'E', memo: 'only a memo' },
                { chaId: 'Z', memo: 'orphan' },
            ],
            imports: { futureSource: { weird: [1, { deep: true }], done: 'not a number' }, cmv5: { done: 5 } },
        }
    }
    const ids = ['A', 'B', 'C', 'E']

    const operations: [string, (host: CharMetaHost) => unknown][] = [
        ['setMemo', (host) => setMemo(host, 'A', 'new memo')],
        ['setThumb', (host) => setThumb(host, 'A', 'assets/a.png')],
        ['appendLog with the cap', (host) => { for (let i = 0; i < LOG_MAX + 5; i++) { appendLog(host, 'A', 'new', undefined, 100 + i) } }],
        ['copyEntry', (host) => copyEntry(host, 'A', 'C')],
        ['setImportMarker', (host) => setImportMarker(host, 'assetGod', 'dismissed', 9)],
        ['reconcileCharMeta with a removal', (host) => reconcileCharMeta(host)],
        ['the empty-entry removal', (host) => setMemo(host, 'E', '')],
        ['one batch', (host) => editCharMeta(host, (batch) => { batch.setMemo('A', 'b'); batch.setThumb('C', 'assets/c.png'); batch.setImportMarker('cmv5', 'done', 6) })],
    ]

    test.each(operations)('%s', (_name, run) => {
        const host = makeHost(ids, base())
        run(host)
        const value = host.risutaniumCharMeta as { entries: { chaId: string, log?: unknown[] }[], imports: Record<string, unknown> }
        expect(value.imports.futureSource).toEqual({ weird: [1, { deep: true }], done: 'not a number' })
        expect(value.entries.find((entry) => entry.chaId === 'B')?.log).toEqual([[2, 'future-kind', 7], [3, 'other']])
        expect(readCharMeta(value).kind).toBe('readable')
    })

    test('an unknown source is only required to be a plain object, whatever it holds', () => {
        expect(readCharMeta(base()).kind).toBe('readable')
    })
})

describe('N16: appendLog on an unreadable value', () => {
    test('writes nothing and posts no notice', () => {
        alertNormal.mockClear()
        const host = makeHost(['A'], { v: 99, entries: [] })
        expect(appendLog(host, 'A', 'trash')).toBe('unreadable')
        expect(host.risutaniumCharMeta).toEqual({ v: 99, entries: [] })
        expect(alertNormal).not.toHaveBeenCalled()
    })
})

describe('N17: setThumbAfterSave orders the write after the save', () => {
    test('the path is set only after the save resolves', async () => {
        const host = makeHost(['A'])
        let resolve: (path: string) => void = () => undefined
        const pending = setThumbAfterSave(() => host, 'A', () => new Promise<string>((done) => { resolve = done }))
        await Promise.resolve()
        expect(hasField(host)).toBe(false)
        resolve('assets/t.png')
        expect(await pending).toBe('written')
        expect(charMetaEntry(host, 'A')?.thumb).toBe('assets/t.png')
    })

    test('a rejecting save rejects with the same error and writes nothing', async () => {
        const host = makeHost(['A'])
        const failure = new Error('disk full')
        await expect(setThumbAfterSave(() => host, 'A', () => Promise.reject(failure))).rejects.toBe(failure)
        expect(hasField(host)).toBe(false)
    })
})

describe('N20: a write for a chaId no slot carries', () => {
    test('returns gone and writes nothing', () => {
        const host = makeHost(['A'])
        expect(setMemo(host, 'B', 'x')).toBe('gone')
        expect(setThumb(host, 'B', 'assets/b.png')).toBe('gone')
        expect(appendLog(host, 'B', 'new')).toBe('gone')
        expect(hasField(host)).toBe(false)
    })

    test('a character removed during the save await leaves nothing written', async () => {
        const host = makeHost(['A'])
        const result = await setThumbAfterSave(() => host, 'A', async () => {
            host.characters = []
            return 'assets/t.png'
        })
        expect(result).toBe('gone')
        expect(hasField(host)).toBe(false)
    })
})

describe('N21: reconcileCharMeta', () => {
    test('an unreadable value is unchanged and the result is false', () => {
        const host = makeHost([], { v: 99, entries: [{ chaId: 'Z' }] })
        expect(reconcileCharMeta(host)).toBe(false)
        expect(host.risutaniumCharMeta).toEqual({ v: 99, entries: [{ chaId: 'Z' }] })
    })

    test('an absent field is not created and null stays null', () => {
        const absent = makeHost(['A'])
        expect(reconcileCharMeta(absent)).toBe(false)
        expect(hasField(absent)).toBe(false)
        const nulled = makeHost(['A'], null)
        expect(reconcileCharMeta(nulled)).toBe(false)
        expect(nulled.risutaniumCharMeta).toBeNull()
    })

    test('an orphan is removed, the others stay, and a second run changes nothing', () => {
        const host = makeHost(['A'], { v: 1, entries: [{ chaId: 'A', memo: 'a' }, { chaId: 'Z', memo: 'z' }] })
        expect(reconcileCharMeta(host)).toBe(true)
        expect(host.risutaniumCharMeta).toEqual({ v: 1, entries: [{ chaId: 'A', memo: 'a' }] })
        expect(reconcileCharMeta(host)).toBe(false)
    })

    test('the last entry removed leaves the root', () => {
        const host = makeHost([], { v: 1, entries: [{ chaId: 'Z', memo: 'z' }] })
        expect(reconcileCharMeta(host)).toBe(true)
        expect(host.risutaniumCharMeta).toEqual({ v: 1, entries: [] })
    })
})

describe('N22: the log cap', () => {
    test('the 21st append drops the oldest row', () => {
        const host = makeHost(['A'])
        for (let i = 1; i <= LOG_MAX + 1; i++) {
            appendLog(host, 'A', 'new', undefined, i)
        }
        const log = charMetaEntry(host, 'A')?.log
        expect(log).toHaveLength(LOG_MAX)
        expect(log?.[0]).toEqual([2, 'new'])
        expect(log?.[LOG_MAX - 1]).toEqual([LOG_MAX + 1, 'new'])
    })
})

describe('N24: slot carriage', () => {
    test('a numeric id, a trashed slot and a stub carry their entries; an unusable id carries nothing', () => {
        const host: CharMetaHost = {
            characters: [
                { chaId: 4242 as unknown as string },
                { chaId: 'trashed', trashTime: 5 } as unknown as { chaId?: string },
                { chaId: 'stub', stub: true } as unknown as { chaId?: string },
                { chaId: 'root' },
                null,
                undefined,
            ],
            risutaniumCharMeta: {
                v: 1,
                entries: [{ chaId: '4242', memo: 'n' }, { chaId: 'trashed', memo: 't' }, { chaId: 'stub', memo: 's' }, { chaId: 'root', memo: 'r' }, { chaId: 'gone', memo: 'g' }],
            },
        }
        expect(reconcileCharMeta(host)).toBe(true)
        expect((host.risutaniumCharMeta as { entries: { chaId: string }[] }).entries.map((entry) => entry.chaId)).toEqual(['4242', 'trashed', 'stub'])
        expect(setMemo(host, 'root', 'x')).toBe('gone')
        expect(setMemo(host, '4242', 'x')).toBe('written')
    })

    test('a zero, NaN or null id carries nothing', () => {
        const host = makeHost([0, NaN, null, '', undefined])
        expect(setMemo(host, '0', 'x')).toBe('gone')
        expect(setMemo(host, 'NaN', 'x')).toBe('gone')
        expect(setMemo(host, '', 'x')).toBe('gone')
        expect(hasField(host)).toBe(false)
    })
})

describe('N27: caller ordering', () => {
    test('copyEntry and appendLog before the target slot is pushed return gone and write nothing; after the push they write', () => {
        const host = makeHost(['S'], { v: 1, entries: [{ chaId: 'S', memo: 'm' }] })
        const before = clone(host.risutaniumCharMeta)
        expect(copyEntry(host, 'S', 'T')).toBe('gone')
        expect(appendLog(host, 'T', 'dup')).toBe('gone')
        expect(host.risutaniumCharMeta).toEqual(before)
        host.characters = [...host.characters, slot('T')]
        expect(copyEntry(host, 'S', 'T')).toBe('written')
        expect(appendLog(host, 'T', 'dup', undefined, 5)).toBe('written')
        expect(charMetaEntry(host, 'T')).toEqual({ chaId: 'T', memo: 'm', log: [[5, 'dup']] })
    })

    test('a gone call on an absent field leaves the field absent', () => {
        const host = makeHost(['S'])
        expect(copyEntry(host, 'S', 'T')).toBe('gone')
        expect(appendLog(host, 'T', 'dup')).toBe('gone')
        expect(hasField(host)).toBe(false)
    })
})

describe('N28: one validation per read', () => {
    function counted(entryCount: number): { value: unknown, reads: () => number } {
        const entries = Array.from({ length: entryCount }, (_, i) => ({ chaId: `c${i}`, memo: `m${i}` }))
        let count = 0
        const value = new Proxy({ v: 1, entries }, {
            get(target, key, receiver) {
                if (key === 'entries') {
                    count++
                }
                return Reflect.get(target, key, receiver)
            },
        })
        return { value, reads: () => count }
    }

    test('charMetaIndex validates once for 500 lookups', () => {
        const { value, reads } = counted(500)
        const host = makeHost([], value)
        const index = charMetaIndex(host)
        expect(index.kind).toBe('readable')
        for (let i = 0; i < 500; i++) {
            if (index.kind === 'readable') {
                expect(index.entry(`c${i}`)?.memo).toBe(`m${i}`)
            }
        }
        expect(reads()).toBe(1)
    })

    test('editCharMeta with three operations validates once', () => {
        const { value, reads } = counted(500)
        const host = makeHost(['c1', 'c2', 'c3'], value)
        editCharMeta(host, (batch) => {
            batch.setMemo('c1', 'a')
            batch.setThumb('c2', 'assets/x.png')
            batch.appendLog('c3', 'new')
        })
        expect(reads()).toBe(1)
    })
})

describe('N29: null and absent', () => {
    test('null reads as absent and a writer on null writes a fresh v1', () => {
        expect(readCharMeta(null)).toEqual({ kind: 'absent' })
        expect(readCharMeta(undefined)).toEqual({ kind: 'absent' })
        const host = makeHost(['A'], null)
        expect(setMemo(host, 'A', 'm')).toBe('written')
        expect(host.risutaniumCharMeta).toEqual({ v: 1, entries: [{ chaId: 'A', memo: 'm' }] })
    })

    test('a batch whose operations all return unchanged or gone leaves absent absent and null null', () => {
        const absent = makeHost(['A'])
        expect(editCharMeta(absent, (batch) => {
            batch.setMemo('A', '')
            batch.setThumb('A', null)
            batch.setMemo('Q', 'x')
            batch.copyEntry('A', 'B')
        })).toBe('unchanged')
        expect(hasField(absent)).toBe(false)

        const nulled = makeHost(['A'], null)
        expect(editCharMeta(nulled, (batch) => { batch.setMemo('Q', 'x') })).toBe('unchanged')
        expect(nulled.risutaniumCharMeta).toBeNull()
    })

    test('importMarker reads a stored marker and is undefined when absent or unreadable', () => {
        const host = makeHost([], { v: 1, entries: [], imports: { cmv5: { done: 5 } } })
        expect(importMarker(host, 'cmv5')).toEqual({ done: 5 })
        expect(importMarker(host, 'assetGod')).toBeUndefined()
        expect(importMarker(makeHost([]), 'cmv5')).toBeUndefined()
        expect(importMarker(makeHost([], { v: 2 }), 'cmv5')).toBeUndefined()
    })

    test('setImportMarker creates imports on a fresh root and reports unchanged for an equal value', () => {
        const host = makeHost([])
        expect(setImportMarker(host, 'cmv5', 'done', 5)).toBe('written')
        expect(host.risutaniumCharMeta).toEqual({ v: 1, entries: [], imports: { cmv5: { done: 5 } } })
        expect(setImportMarker(host, 'cmv5', 'done', 5)).toBe('unchanged')
    })

    test('setImportMarker refuses a non-finite time and leaves the value readable', () => {
        for (const at of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
            const host = makeHost([], { v: 1, entries: [], imports: { cmv5: { done: 5 } } })
            expect(setImportMarker(host, 'cmv5', 'done', at)).toBe('unchanged')
            expect(setImportMarker(host, 'cmv5', 'dismissed', at)).toBe('unchanged')
            expect(host.risutaniumCharMeta).toEqual({ v: 1, entries: [], imports: { cmv5: { done: 5 } } })
            expect(readCharMeta(host.risutaniumCharMeta).kind).toBe('readable')
            expect(importMarker(host, 'cmv5')).toEqual({ done: 5 })
        }
        const fresh = makeHost([])
        expect(setImportMarker(fresh, 'cmv5', 'done', Number.NaN)).toBe('unchanged')
        expect(hasField(fresh)).toBe(false)
    })
})


describe('the pluginManager import source (the plugin-manager display-name import)', () => {
    test('T13 reproducer (readability): a marker of the known source is validated strictly (M16)', () => {
        for (const marker of [{ done: 'x' }, { done: 1, extra: 2 }, { dismissed: Number.NaN }, 5]) {
            const host = makeHost([], { v: 1, entries: [], imports: { pluginManager: marker } })
            expect(readCharMeta(host.risutaniumCharMeta).kind, JSON.stringify(marker)).toBe('unreadable')
            expect(setImportMarker(host, 'pluginManager', 'done', 1)).toBe('unreadable')
        }
    })

    test('T13 guard: a valid marker reads, writes and reads back, and an unknown source beside it is kept byte-equal', () => {
        const host = makeHost([], { v: 1, entries: [], imports: { futureSource: { done: 'not a number' } } })
        expect(setImportMarker(host, 'pluginManager', 'done', 5)).toBe('written')
        expect(setImportMarker(host, 'pluginManager', 'dismissed', 6)).toBe('written')
        expect(importMarker(host, 'pluginManager')).toEqual({ done: 5, dismissed: 6 })
        expect((host.risutaniumCharMeta as { imports: Record<string, unknown> }).imports.futureSource).toEqual({ done: 'not a number' })
        expect(readCharMeta(host.risutaniumCharMeta).kind).toBe('readable')
    })
})
