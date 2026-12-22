// @vitest-environment node
/**
 * The Iris conversation store: per-bucket caps, a load that never writes the bucket key, preserved unreadable
 * values, failed loads that stay failed, the request window and the `.bin` probe. The store is an in-memory
 * stand-in for localforage that structured-clones every write (a reactive proxy would throw there, as on a device).
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'

const forage = vi.hoisted(() => ({
    values: new Map<string, unknown>(),
    calls: [] as string[],
    failGet: new Set<string>(),
    failSet: new Set<string>(),
    failKeys: false,
}))

vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: async (key: string) => {
                forage.calls.push(`getItem:${key}`)
                if (forage.failGet.has(key)) throw new Error('read failed')
                return forage.values.has(key) ? structuredClone(forage.values.get(key)) : null
            },
            setItem: async (key: string, value: unknown) => {
                forage.calls.push(`setItem:${key}`)
                if (forage.failSet.has(key)) throw new Error('write failed')
                forage.values.set(key, structuredClone(value))
            },
            keys: async () => {
                forage.calls.push('keys')
                if (forage.failKeys) throw new Error('keys failed')
                return [...forage.values.keys()]
            },
            clear: async () => {
                forage.calls.push('clear')
                forage.values.clear()
            },
        }),
    },
}))

import {
    IRIS_GENERAL_KEY, IRIS_NOTE_SPEAKER, IRIS_MAX_CHARS, IRIS_MAX_LINES, IRIS_WINDOW_CHARS, IRIS_WINDOW_MESSAGES,
    capIrisLines, clearIrisStore, irisBucketKey, irisBucketKeys, irisHistoryPresent, irisRequestWindow, loadIrisBucket, readBucketForImport, saveIrisLines,
    splitSentences, trimDialogueMeta, type IrisLine,
} from '../irisDialogue'

const lines = (count: number, prefix = 'm'): IrisLine[] =>
    Array.from({ length: count }, (_, i) => ({ speaker: i % 2 === 0 ? 'You' : 'Iris', text: `${prefix}${i}` }))

beforeEach(() => {
    forage.values.clear()
    forage.calls.length = 0
    forage.failGet.clear()
    forage.failSet.clear()
    forage.failKeys = false
})

describe('buckets and caps', () => {
    test('T-H7 the key follows the open entry', () => {
        expect(irisBucketKey({ chaId: 'cha-1' })).toBe('dialogue:cha-1')
        expect(irisBucketKey({ chaId: 'grp-1' })).toBe('dialogue:grp-1')
        expect(irisBucketKey(undefined)).toBe(IRIS_GENERAL_KEY)
        expect(irisBucketKey({ chaId: '' })).toBe(IRIS_GENERAL_KEY)
        expect(irisBucketKey({})).toBe(IRIS_GENERAL_KEY)
    })

    test('T-H1 250 saves keep the newest 200 lines, and other keys stay untouched', async () => {
        forage.values.set('dialogue:b', lines(3, 'b'))
        const growing: IrisLine[] = []
        for (let i = 0; i < 250; i++) {
            growing.push({ speaker: 'You', text: `line ${i}` })
            await saveIrisLines('dialogue:a', growing)
        }
        const stored = forage.values.get('dialogue:a') as IrisLine[]
        expect(stored).toHaveLength(IRIS_MAX_LINES)
        expect(stored[stored.length - 1].text).toBe('line 249')
        expect(stored[0].text).toBe('line 50')
        expect(forage.values.get('dialogue:b')).toEqual(lines(3, 'b'))
    })

    test('T-H6 the character cap keeps the newest line even when it alone is long', () => {
        const long = (text: string): IrisLine => ({ speaker: 'Iris', text: text.repeat(60_000) })
        const kept = capIrisLines([long('a'), long('b'), long('c')])
        expect(kept).toHaveLength(1)
        expect(kept[0].text.startsWith('c')).toBe(true)
        const fits = capIrisLines([long('a'), long('b'), { speaker: 'You', text: 'x' }])
        expect(fits.map((line) => line.speaker)).toEqual(['Iris', 'You'])
        expect(fits[0].text.startsWith('b')).toBe(true)
        expect(IRIS_MAX_CHARS).toBe(100_000)
    })

    test('a save writes plain objects: a proxy-like line reaches storage as data', async () => {
        const proxied = new Proxy({ speaker: 'You', text: 'hi' } as IrisLine, {})
        await saveIrisLines('dialogue:a', [proxied])
        expect(forage.values.get('dialogue:a')).toEqual([{ speaker: 'You', text: 'hi' }])
    })

    test('T-H8 saving one bucket and loading another leaves the first alone', async () => {
        await saveIrisLines('dialogue:a', lines(2))
        const before = structuredClone(forage.values.get('dialogue:a'))
        const loaded = await loadIrisBucket('dialogue:b')
        expect(loaded.status).toBe('ready')
        expect(loaded.status === 'ready' && loaded.lines).toHaveLength(1)
        expect(forage.values.get('dialogue:a')).toEqual(before)
        expect(forage.values.has('dialogue:b')).toBe(false)
    })
})

describe('loading', () => {
    test('T-H2 an old single array of 1,000 lines loads as its last 200 and is not written back', async () => {
        const old = Array.from({ length: 1000 }, (_, i) => ({ speaker: i % 2 ? 'Iris' : 'You', text: `old ${i}` }))
        forage.values.set(IRIS_GENERAL_KEY, structuredClone(old))
        const loaded = await loadIrisBucket(IRIS_GENERAL_KEY)
        expect(loaded.status === 'ready' && loaded.lines).toHaveLength(200)
        expect(loaded.status === 'ready' && loaded.lines[199].text).toBe('old 999')
        expect(forage.values.get(IRIS_GENERAL_KEY)).toEqual(old)
        expect(forage.calls.filter((call) => call.startsWith('setItem'))).toEqual([])
    })

    test('T-H9 an old array keeps its intro tip when it has one', async () => {
        const old = [{ speaker: 'Iris', text: 'Hello.', tip: 'A tip.' }, { speaker: 'You', text: 'hi' }]
        forage.values.set(IRIS_GENERAL_KEY, old)
        const loaded = await loadIrisBucket(IRIS_GENERAL_KEY)
        expect(loaded.status === 'ready' && loaded.lines[0].tip).toBe('A tip.')
    })

    test('a missing bucket opens as the intro and an empty array too, with nothing written', async () => {
        for (const stored of [undefined, [] as unknown[]]) {
            forage.values.clear()
            if (stored) forage.values.set('dialogue:a', stored)
            const loaded = await loadIrisBucket('dialogue:a')
            expect(loaded.status === 'ready' && loaded.lines.map((line) => line.speaker)).toEqual(['Iris'])
            expect(forage.calls.filter((call) => call.startsWith('setItem'))).toEqual([])
        }
    })

    test.each([
        ['an object', {}],
        ['a string', 'x'],
        ['an array with an entry lacking text', [{ speaker: 'You', text: 'ok' }, { speaker: 'Iris' }]],
    ])('T-H3 %s is copied once to unreadable:<key> and the bucket key is not written', async (_label, raw) => {
        forage.values.set('dialogue:a', raw)
        const first = await loadIrisBucket('dialogue:a')
        expect(first.status).toBe('ready')
        expect(forage.values.get('unreadable:dialogue:a')).toEqual(raw)
        expect(forage.values.get('dialogue:a')).toEqual(raw)
        const changed = { other: 1 }
        forage.values.set('dialogue:a', changed)
        await loadIrisBucket('dialogue:a')
        expect(forage.values.get('unreadable:dialogue:a')).toEqual(raw)
        expect(forage.calls.filter((call) => call === 'setItem:dialogue:a')).toEqual([])
    })

    test('T-H11 a rejected read is failed and nothing is written', async () => {
        forage.values.set('dialogue:a', lines(2))
        forage.failGet.add('dialogue:a')
        expect((await loadIrisBucket('dialogue:a')).status).toBe('failed')
        expect(forage.calls.filter((call) => call.startsWith('setItem'))).toEqual([])
        expect(forage.values.get('dialogue:a')).toEqual(lines(2))
    })

    test('T-H12 an unreadable value whose copy write rejects is failed, and the bucket key is never written', async () => {
        forage.values.set('dialogue:a', { broken: true })
        forage.failSet.add('unreadable:dialogue:a')
        expect((await loadIrisBucket('dialogue:a')).status).toBe('failed')
        expect(forage.calls).not.toContain('setItem:dialogue:a')
        expect(forage.values.get('dialogue:a')).toEqual({ broken: true })
        forage.failSet.clear()
        forage.failGet.add('unreadable:dialogue:a')
        expect((await loadIrisBucket('dialogue:a')).status).toBe('failed')
    })
})

describe('the request window', () => {
    test('T-H4 merges runs, drops tips and other speakers, and starts with the user', () => {
        const window = irisRequestWindow([
            { speaker: 'Iris', text: 'Hello.', tip: 'tip' },
            { speaker: 'Iris', text: 'Welcome.' },
            { speaker: 'Narrator', text: 'ignored' },
            { speaker: 'You', text: 'a' },
            { speaker: 'You', text: 'b' },
            { speaker: 'Iris', text: 'c' },
            { speaker: 'You', text: 'd' },
        ])
        expect(window).toEqual([
            { role: 'user', content: 'a\nb' },
            { role: 'assistant', content: 'c' },
            { role: 'user', content: 'd' },
        ])
    })

    test('T-H4 at most 40 messages and 16,000 characters, but the newest user message always stays', () => {
        const many: IrisLine[] = []
        for (let i = 0; i < 100; i++) {
            many.push({ speaker: 'You', text: `q${i}` }, { speaker: 'Iris', text: `a${i}` })
        }
        const window = irisRequestWindow(many)
        expect(window.length).toBeLessThanOrEqual(IRIS_WINDOW_MESSAGES)
        expect(window[0].role).toBe('user')
        expect(window[window.length - 1]).toEqual({ role: 'assistant', content: 'a99' })

        const big = irisRequestWindow([
            { speaker: 'You', text: 'old' }, { speaker: 'Iris', text: 'x'.repeat(IRIS_WINDOW_CHARS) },
            { speaker: 'You', text: 'z'.repeat(IRIS_WINDOW_CHARS + 50) },
        ])
        expect(big).toEqual([{ role: 'user', content: 'z'.repeat(IRIS_WINDOW_CHARS + 50) }])
        expect(irisRequestWindow([{ speaker: 'Iris', text: 'only intro' }])).toEqual([])
    })

    test('T8 a Note line is sent as a user-side [Note] line merged into the next user message', () => {
        // Regression reproducer: on the base a Note line is dropped, so the user content is the question only.
        expect(IRIS_NOTE_SPEAKER).toBe('Note')
        const window = irisRequestWindow([
            { speaker: 'You', text: 'change it' },
            { speaker: 'Iris', text: 'Suggested.' },
            { speaker: 'Note', text: 'Applied to Alice: Description' },
            { speaker: 'You', text: 'thanks' },
        ])
        expect(window).toEqual([
            { role: 'user', content: 'change it' },
            { role: 'assistant', content: 'Suggested.' },
            { role: 'user', content: '[Note] Applied to Alice: Description\nthanks' },
        ])
    })

    test('a lone Note line is a user message, and a Note before a question merges into it', () => {
        expect(irisRequestWindow([{ speaker: 'Note', text: 'only a note' }])).toEqual([{ role: 'user', content: '[Note] only a note' }])
        expect(irisRequestWindow([{ speaker: 'Iris', text: 'hi' }, { speaker: 'Note', text: 'n' }, { speaker: 'You', text: 'q' }]))
            .toEqual([{ role: 'user', content: '[Note] n\nq' }])
    })

    test('T8 guard: a Note line is saved and loaded like any other line', async () => {
        // Passes on the base too: the stored shape is unchanged.
        const stored: IrisLine[] = [{ speaker: 'You', text: 'q' }, { speaker: 'Note', text: 'Discarded the suggestion for Alice: Name' }]
        await saveIrisLines('dialogue:n', stored)
        expect(await loadIrisBucket('dialogue:n')).toEqual({ status: 'ready', lines: stored })
    })
})

describe('the .bin probe', () => {
    test('T-H5 empty, intro-only and a failing store are all false', async () => {
        expect(await irisHistoryPresent()).toBe(false)
        forage.values.set('dialogue:a', [{ speaker: 'Iris', text: 'Hello.', tip: 't' }])
        expect(await irisHistoryPresent()).toBe(false)
        forage.failKeys = true
        expect(await irisHistoryPresent()).toBe(false)
        forage.failKeys = false
        forage.failGet.add('dialogue:a')
        expect(await irisHistoryPresent()).toBe(false)
    })

    test('T-H5 a user line in any bucket, or only an unreadable copy, is present', async () => {
        forage.values.set(IRIS_GENERAL_KEY, [{ speaker: 'You', text: 'hi' }])
        expect(await irisHistoryPresent()).toBe(true)
        forage.values.clear()
        forage.values.set('dialogue:x', [{ speaker: 'Iris', text: 'a' }, { speaker: 'You', text: 'hi' }])
        expect(await irisHistoryPresent()).toBe(true)
        forage.values.clear()
        forage.values.set('unreadable:dialogue:x', { odd: true })
        expect(await irisHistoryPresent()).toBe(true)
    })

    test('T-H5 keys are read first; an unreadable copy needs no value read; the scan stops at the first user line', async () => {
        forage.values.set('unreadable:dialogue:x', 1)
        forage.values.set('dialogue:a', [{ speaker: 'You', text: 'hi' }])
        forage.calls.length = 0
        await irisHistoryPresent()
        expect(forage.calls).toEqual(['keys'])

        forage.values.clear()
        forage.values.set('dialogue:a', [{ speaker: 'You', text: 'hi' }])
        forage.values.set('dialogue:b', [{ speaker: 'You', text: 'hi' }])
        forage.values.set('dialogue:c', [{ speaker: 'You', text: 'hi' }])
        forage.calls.length = 0
        expect(await irisHistoryPresent()).toBe(true)
        expect(forage.calls).toEqual(['keys', 'getItem:dialogue:a'])
    })

    test('T-DEL2 after the store is cleared the probe is false', async () => {
        forage.values.set('dialogue:a', [{ speaker: 'You', text: 'hi' }])
        forage.values.set('unreadable:dialogue:a', 1)
        await clearIrisStore()
        expect(forage.values.size).toBe(0)
        expect(await irisHistoryPresent()).toBe(false)
    })
})

describe('the novel view helpers', () => {
    test('trimDialogueMeta strips asides, CBS tags and tagged spans', () => {
        expect(trimDialogueMeta('Hi (waves) {{user}} <b>x</b> there')).toBe('Hi    there')
        expect(trimDialogueMeta('  plain  ')).toBe('plain')
    })

    test('splitSentences splits on sentence ends and drops blanks', () => {
        expect(splitSentences('One. Two!  ')).toEqual(['One.', 'Two!'])
    })
})

describe('the import reader', () => {
    test('T7 keys lists the general bucket and entry buckets, sorted, and never an unreadable copy or a later build key', async () => {
        forage.values.set('dialogue:b', lines(1))
        forage.values.set(IRIS_GENERAL_KEY, lines(1))
        forage.values.set('dialogue:a', lines(1))
        forage.values.set('dialogue:', lines(1))
        forage.values.set('unreadable:dialogue:a', 'x')
        forage.values.set('other', lines(1))
        expect(await irisBucketKeys()).toEqual([IRIS_GENERAL_KEY, 'dialogue:a', 'dialogue:b'])
    })

    test('T7 a readable bucket gives plain lines, a missing one gives none, and the stored value is not capped', async () => {
        const many = lines(IRIS_MAX_LINES + 20)
        forage.values.set('dialogue:a', [...many, { speaker: IRIS_NOTE_SPEAKER, text: 'n' }])
        const read = await readBucketForImport('dialogue:a')
        expect(read).toEqual({ status: 'lines', lines: [...many, { speaker: IRIS_NOTE_SPEAKER, text: 'n' }] })
        expect(await readBucketForImport('dialogue:none')).toEqual({ status: 'lines', lines: [] })
    })

    test.each([
        ['a non-array', { speaker: 'You', text: 'a' }],
        ['an element that is not a line', [{ speaker: 'You', text: 'a' }, 5]],
        ['an unknown speaker', [{ speaker: 'You', text: 'a' }, { speaker: 'Stranger', text: 'b' }]],
        ['a tip that is not a string', [{ speaker: 'Iris', text: 'a', tip: 3 }]],
    ])('T7 %s is unreadable and nothing is written, not even the unreadable copy', async (_name, stored) => {
        forage.values.set('dialogue:a', stored)
        expect(await readBucketForImport('dialogue:a')).toEqual({ status: 'unreadable' })
        expect(forage.calls.filter((call) => !call.startsWith('getItem:') && call !== 'keys')).toEqual([])
        expect([...forage.values.keys()]).toEqual(['dialogue:a'])
    })

    test('T7 a rejected read is failed', async () => {
        forage.values.set('dialogue:a', lines(1))
        forage.failGet.add('dialogue:a')
        expect(await readBucketForImport('dialogue:a')).toEqual({ status: 'failed' })
    })

    test('T7 a rejected key listing rejects', async () => {
        forage.failKeys = true
        await expect(irisBucketKeys()).rejects.toThrow('keys failed')
    })
})
