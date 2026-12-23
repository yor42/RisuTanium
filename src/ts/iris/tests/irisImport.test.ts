// @vitest-environment jsdom
/**
 * The copy-import of the Iris history buckets (#2646 E7): the read-only pass, the line mapping, the whole-or-nothing
 * refusals, the re-import blocks, the gates, the single flight, the notice and the merged-switched-off state. The conversation
 * writer, the model and the codec of the real build run; the browser store is an in-memory stand-in that records every call
 * (buckets are written as `saveIrisLines` writes them), and the page's gates, the restore flag and the notice queue are doubles.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    available: true,
    restoring: false,
    stopped: false,
    parked: false,
    notice: vi.fn(),
}))

const forage = vi.hoisted(() => ({
    values: new Map<string, unknown>(),
    calls: [] as string[],
    failGet: new Set<string>(),
    failKeys: false,
    held: new Map<string, Promise<void>>(),
}))

vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: async (key: string) => {
                forage.calls.push(`getItem:${key}`)
                await forage.held.get(key)
                if (forage.failGet.has(key)) throw new Error('read failed')
                return forage.values.has(key) ? structuredClone(forage.values.get(key)) : null
            },
            setItem: async (key: string, value: unknown) => {
                forage.calls.push(`setItem:${key}`)
                forage.values.set(key, structuredClone(value))
            },
            removeItem: async (key: string) => {
                forage.calls.push(`removeItem:${key}`)
                forage.values.delete(key)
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

vi.mock('../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
vi.mock('../../alertPrompts', () => ({ queueNotice: h.notice }))
vi.mock('../../process/utility/utilityAvailable', () => ({ utilityAvailable: () => h.available }))
vi.mock('../../drive/restoreInProgress', () => ({ restoreInProgress: () => h.restoring }))
vi.mock('../../storage/store2/saveLoop', () => ({ isSaveLoopStopped: () => h.stopped, isSaveLoopParked: () => h.parked }))

import { language } from 'src/lang'
import { BUILTIN_IRIS_ID } from '../../process/utility/assistants/builtinIris'
import { importedKeyOf, readImportedFrom, type Conversation, type Placeholder, type Turn } from '../../process/utility/conversations/conversationModel'
import { irisHistoryClassOf } from '../../process/utility/conversations/sideChat'
import {
    createConversation, deleteConversation, newConversationRecord, nonExemptReadableCount, readableConversations, resetConversationWriter, setConversationWriterParams,
} from '../../process/utility/conversations/conversationStore'
import { DBState } from '../../stores.svelte'
import { IRIS_GENERAL_KEY, IRIS_NOTE_SPEAKER, saveIrisLines, type IrisLine } from '../irisDialogue'
import { bucketTurns, IRIS_IMPORT_ENABLED, irisImportAfterSeed, irisImportAtBoot, setIrisImportSwitchForTests } from '../irisImport'

type Db = {
    utilityAssistants?: unknown
    utilityConversations?: Array<Conversation | Placeholder>
    utilityHistoryLimits?: unknown
    irisHistoryImports?: unknown
}
const db = () => DBState.db as unknown as Db

const READABLE_BUILTIN = { v: 1, id: BUILTIN_IRIS_ID, presetId: 'preset-1' }
const KIB = 1024

function page(extra: Db = {}): void {
    DBState.db = { utilityAssistants: [{ ...READABLE_BUILTIN }], ...extra } as never
}

const you = (text: string): IrisLine => ({ speaker: 'You', text })
const iris = (text: string): IrisLine => ({ speaker: 'Iris', text })

/** A bucket the way `saveIrisLines` writes it. */
async function bucket(key: string, lines: IrisLine[]): Promise<void> {
    await saveIrisLines(key, lines)
}

function ordinary(id: string, bytes = 0): Conversation {
    const record = newConversationRecord({ workspaceId: null, preset: null, firstText: id, at: 1, mode: 'hybrid', assistantId: BUILTIN_IRIS_ID })
    const turns: Turn[] = [{ id: `${id}-t`, role: 'user', content: 'x'.repeat(bytes), at: 1 }]
    return { id, record, turns }
}

function imports(): Conversation[] {
    return readableConversations().filter((conversation) => Object.hasOwn(conversation.record, 'importedFrom'))
}

function importedKeys(): string[] {
    return imports().map((conversation) => importedKeyOf(readImportedFrom(conversation.record))!).sort()
}

function storeSnapshot(): string {
    return JSON.stringify([...forage.values.entries()].sort(([a], [b]) => a.localeCompare(b)))
}

function storeWrites(): string[] {
    return forage.calls.filter((call) => !call.startsWith('getItem:') && call !== 'keys')
}

beforeEach(() => {
    h.available = true
    h.restoring = false
    h.stopped = false
    h.parked = false
    h.notice.mockReset()
    forage.values.clear()
    forage.calls.length = 0
    forage.failGet.clear()
    forage.failKeys = false
    forage.held.clear()
    resetConversationWriter()
    page()
    setIrisImportSwitchForTests(true)
})

afterEach(() => {
    setIrisImportSwitchForTests(null)
    resetConversationWriter()
})

describe('E8-T1 and E8-T3: the committed switch is on', () => {
    test('E8-T1 with no override the boot pass imports each readable bucket once, and a second boot imports nothing', async () => {
        setIrisImportSwitchForTests(null)
        await bucket(IRIS_GENERAL_KEY, [you('hi'), iris('hello')])
        forage.calls.length = 0
        const storeBefore = storeSnapshot()

        expect(IRIS_IMPORT_ENABLED).toBe(true)
        expect(await irisImportAtBoot()).toEqual({ kind: 'done', imported: 1, waiting: 0, unreadable: 0 })
        expect(imports()).toHaveLength(1)
        expect(await irisImportAfterSeed()).toMatchObject({ kind: 'done', imported: 0 })
        expect(imports()).toHaveLength(1)

        expect(storeWrites()).toEqual([])
        expect(storeSnapshot()).toBe(storeBefore)
    })

    test('E8-T3 with no override and Utility unavailable nothing is read, written or imported', async () => {
        setIrisImportSwitchForTests(null)
        await bucket(IRIS_GENERAL_KEY, [you('hi'), iris('hello')])
        forage.calls.length = 0
        h.available = false
        const before = JSON.stringify(DBState.db)

        expect(await irisImportAtBoot()).toEqual({ kind: 'unavailable', imported: 0, waiting: 0, unreadable: 0 })

        expect(forage.calls).toEqual([])
        expect(JSON.stringify(DBState.db)).toBe(before)
        expect(h.notice).not.toHaveBeenCalled()
    })
})
describe('T21: the line mapping', () => {
    let next = 0
    const id = () => `id${next++}`

    test('the intro is dropped, one role merges with a newline, a Note is a user line with its prefix', () => {
        next = 0
        const turns = bucketTurns([
            { speaker: 'Iris', text: 'intro', tip: 'a tip' },
            you('a'), you('b'),
            { speaker: IRIS_NOTE_SPEAKER, text: 'noted' },
            iris('c'), iris('d'),
            you('e'),
        ], 77, id)
        expect(turns).toEqual([
            { id: 'id0', role: 'user', content: 'a\nb\n[Note] noted', at: 77 },
            { id: 'id1', role: 'assistant', content: 'c\nd', at: 77, state: 'done' },
            { id: 'id2', role: 'user', content: 'e', at: 77 },
        ])
    })

    test('a leading assistant turn and a trailing user turn are kept, and an intro-only bucket has no turns', () => {
        next = 0
        const turns = bucketTurns([iris('trimmed question answered'), you('next')], 1, id)
        expect(turns.map((turn) => turn.role)).toEqual(['assistant', 'user'])
        expect(bucketTurns([{ speaker: 'Iris', text: 'intro', tip: 't' }], 1, id)).toEqual([])
        expect(bucketTurns([], 1, id)).toEqual([])
    })
})

describe('T2 and T1: one conversation per readable bucket, and the store is never written', () => {
    test('general, group, character and orphan buckets', async () => {
        await bucket(IRIS_GENERAL_KEY, [{ speaker: 'Iris', text: 'intro', tip: 't' }, you('g1'), iris('g2')])
        await bucket('dialogue:char1', [you('c1'), iris('c2')])
        await bucket('dialogue:grp1', [you('p1'), iris('p2'), you('p3')])
        await bucket('dialogue:gone', [iris('o1'), you('o2')])
        forage.calls.length = 0
        const storeBefore = storeSnapshot()

        const result = await irisImportAtBoot()

        expect(result).toEqual({ kind: 'done', imported: 4, waiting: 0, unreadable: 0 })
        expect(importedKeys()).toEqual([IRIS_GENERAL_KEY, 'dialogue:char1', 'dialogue:gone', 'dialogue:grp1'])
        const slots = [{ chaId: 'char1', type: 'character' }, { chaId: 'grp1', type: 'group' }]
        const byKey = new Map(imports().map((conversation) => [importedKeyOf(readImportedFrom(conversation.record))!, conversation]))
        for (const conversation of imports()) {
            expect(conversation.record.assistantId).toBe(BUILTIN_IRIS_ID)
            expect(conversation.record.mode).toBe('hybrid')
            expect(conversation.record.title).toBe(language.utility.irisHistoryTitle)
            expect(Object.hasOwn(conversation.record, 'sideChatOf')).toBe(false)
        }
        expect(byKey.get(IRIS_GENERAL_KEY)!.turns.map((turn) => [turn.role, turn.content])).toEqual([['user', 'g1'], ['assistant', 'g2']])
        expect(byKey.get('dialogue:grp1')!.turns.map((turn) => turn.role)).toEqual(['user', 'assistant', 'user'])
        expect(byKey.get('dialogue:gone')!.turns.map((turn) => turn.role)).toEqual(['assistant', 'user'])
        expect(irisHistoryClassOf(byKey.get(IRIS_GENERAL_KEY)!, slots)).toEqual({ kind: 'general' })
        expect(irisHistoryClassOf(byKey.get('dialogue:grp1')!, slots)).toEqual({ kind: 'group', id: 'grp1' })
        expect(irisHistoryClassOf(byKey.get('dialogue:char1')!, slots)).toEqual({ kind: 'character', chaId: 'char1' })
        expect(irisHistoryClassOf(byKey.get('dialogue:gone')!, slots)).toEqual({ kind: 'removed', chaId: 'gone' })

        expect(Object.hasOwn(DBState.db, 'irisHistoryImports')).toBe(false)
        expect(storeSnapshot()).toBe(storeBefore)
        expect(storeWrites()).toEqual([])
        expect(h.notice).not.toHaveBeenCalled()
    })
})

describe('T3: a bucket that does not fit is refused whole', () => {
    test('T3a: a merged turn over the turn limit is refused, nothing else changes, and a later pass with room imports it', async () => {
        page({ utilityHistoryLimits: { turnBytes: 16 * KIB }, utilityConversations: [ordinary('o1', 10)] })
        await bucket('dialogue:a', [you('q'), iris('x'.repeat(20_000))])
        const othersBefore = JSON.stringify(db().utilityConversations)

        const first = await irisImportAtBoot()

        expect(first).toMatchObject({ kind: 'done', imported: 0, waiting: 1 })
        expect(importedKeys()).toEqual([])
        expect(JSON.stringify(db().utilityConversations)).toBe(othersBefore)
        expect(h.notice).toHaveBeenCalledTimes(1)
        expect(h.notice).toHaveBeenCalledWith(language.utility.irisHistoryWaiting(1))
        expect(Object.hasOwn(DBState.db, 'irisHistoryImports')).toBe(false)

        db().utilityHistoryLimits = { turnBytes: 0 }
        h.notice.mockReset()
        expect(await irisImportAtBoot()).toMatchObject({ imported: 1, waiting: 0 })
        expect(importedKeys()).toEqual(['dialogue:a'])
        expect(h.notice).not.toHaveBeenCalled()
    })

    test('T3b: a conversation over the conversation limit is refused with every turn under budget', async () => {
        page({ utilityHistoryLimits: { conversationBytes: 64 * KIB } })
        await bucket('dialogue:a', Array.from({ length: 8 }, (_, index) => (index % 2 === 0 ? you : iris)('y'.repeat(10_000))))

        expect(await irisImportAtBoot()).toMatchObject({ imported: 0, waiting: 1 })
        expect(importedKeys()).toEqual([])
    })

    test('T3c: a full total refuses the import and deletes no ordinary conversation', async () => {
        page({ utilityHistoryLimits: { totalBytes: 1024 * KIB }, utilityConversations: [ordinary('big0', 500_000), ordinary('big1', 500_000)] })
        await bucket('dialogue:a', [you('q'), iris('z'.repeat(100_000))])

        expect(await irisImportAtBoot()).toMatchObject({ imported: 0, waiting: 1 })
        expect(readableConversations().map((conversation) => conversation.id)).toEqual(['big0', 'big1'])
    })

    test('T3d: at the count limit the import succeeds, deletes nothing and does not count (compatibility guard; passes on any build with the exemption)', async () => {
        page({ utilityHistoryLimits: { count: 1 }, utilityConversations: [ordinary('o1')] })
        await bucket('dialogue:a', [you('q'), iris('a')])

        expect(await irisImportAtBoot()).toMatchObject({ imported: 1, waiting: 0 })
        expect(readableConversations()).toHaveLength(2)
        expect(nonExemptReadableCount()).toBe(1)
    })

    test('T3e: a writer refusal gives no conversation, no map entry and one waiting count', async () => {
        page({ utilityConversations: [ordinary('o1')] })
        setConversationWriterParams({ maxPages: 1, pageEntries: 1 })
        await bucket('dialogue:a', [you('q'), iris('a')])

        expect(await irisImportAtBoot()).toMatchObject({ imported: 0, waiting: 1 })
        expect(importedKeys()).toEqual([])
        expect(Object.hasOwn(DBState.db, 'irisHistoryImports')).toBe(false)
    })
})

describe('T4: an import is never repeated', () => {
    test('T4a: after the person removes the conversation the map blocks a second pass', async () => {
        await bucket(IRIS_GENERAL_KEY, [you('q'), iris('a')])
        expect(await irisImportAtBoot()).toMatchObject({ imported: 1 })
        const created = imports()[0]

        expect(deleteConversation(created.id)).toBe(true)
        expect(Object.keys(db().irisHistoryImports as object)).toEqual([IRIS_GENERAL_KEY])

        expect(await irisImportAtBoot()).toMatchObject({ kind: 'done', imported: 0 })
        expect(importedKeys()).toEqual([])
    })

    test('T4b: with no map entry, a conversation that names the key blocks the import', async () => {
        const record = newConversationRecord({ mode: 'hybrid', workspaceId: null, preset: null, firstText: 'x', at: 1, assistantId: BUILTIN_IRIS_ID, importedFrom: 'dialogue:a' })
        createConversation({ id: 'held', record, turns: [{ id: 't', role: 'user', content: 'q', at: 1 }] })
        await bucket('dialogue:a', [you('q'), iris('a')])

        expect(await irisImportAtBoot()).toMatchObject({ imported: 0 })
        expect(readableConversations().map((conversation) => conversation.id)).toEqual(['held'])
    })

    test('a second pass over the same buckets imports nothing', async () => {
        await bucket(IRIS_GENERAL_KEY, [you('q'), iris('a')])
        expect(await irisImportAtBoot()).toMatchObject({ imported: 1 })
        expect(await irisImportAtBoot()).toMatchObject({ imported: 0 })
        expect(imports()).toHaveLength(1)
    })
})

describe('T7 and T22b: unreadable buckets are skipped, kept and counted', () => {
    test('a non-array, a bad element, an unknown speaker and an unreadable copy: nothing imported, nothing written, one notice', async () => {
        forage.values.set('dialogue:a', { speaker: 'You', text: 'not an array' })
        forage.values.set('dialogue:b', [you('ok'), 5])
        forage.values.set('dialogue:c', [you('ok'), { speaker: 'Stranger', text: 'x' }])
        forage.values.set('unreadable:dialogue:z', 'copy of an earlier unreadable value')
        const before = storeSnapshot()

        const result = await irisImportAtBoot()

        expect(result).toEqual({ kind: 'done', imported: 0, waiting: 0, unreadable: 3 })
        expect(storeSnapshot()).toBe(before)
        expect(storeWrites()).toEqual([])
        expect(h.notice).toHaveBeenCalledTimes(1)
        expect(h.notice).toHaveBeenCalledWith(language.utility.irisHistoryUnreadable(3))
        expect(importedKeys()).toEqual([])
    })

    test('T22b: a refused bucket and two unreadable buckets give one notice of both sentences', async () => {
        page({ utilityHistoryLimits: { turnBytes: 16 * KIB } })
        forage.values.set('dialogue:a', 'broken')
        forage.values.set('dialogue:b', [{ speaker: 'Stranger', text: 'x' }])
        await bucket('dialogue:c', [you('q'), iris('x'.repeat(20_000))])

        await irisImportAtBoot()

        expect(h.notice).toHaveBeenCalledTimes(1)
        expect(h.notice).toHaveBeenCalledWith(`${language.utility.irisHistoryWaiting(1)} ${language.utility.irisHistoryUnreadable(2)}`)
    })

    test('T22b: a failed read, a zero-turn bucket and an unreadable copy add nothing', async () => {
        await bucket('dialogue:a', [you('q'), iris('a')])
        await bucket('dialogue:intro', [{ speaker: 'Iris', text: 'intro', tip: 't' }])
        await bucket('dialogue:empty', [])
        forage.values.set('dialogue:failing', [you('q')])
        forage.failGet.add('dialogue:failing')
        forage.values.set('unreadable:current_dialogue', 'copy')

        const result = await irisImportAtBoot()

        expect(result).toEqual({ kind: 'done', imported: 1, waiting: 0, unreadable: 0 })
        expect(h.notice).not.toHaveBeenCalled()
        expect(importedKeys()).toEqual(['dialogue:a'])
    })
})

describe('T22a: one notice per pass', () => {
    test('three refused buckets give one notice with the count, and a pass with none gives none', async () => {
        page({ utilityHistoryLimits: { turnBytes: 16 * KIB } })
        for (const key of ['dialogue:a', 'dialogue:b', 'dialogue:c']) {
            await bucket(key, [you('q'), iris('x'.repeat(20_000))])
        }

        await irisImportAtBoot()
        expect(h.notice).toHaveBeenCalledTimes(1)
        expect(h.notice).toHaveBeenCalledWith(language.utility.irisHistoryWaiting(3))

        h.notice.mockReset()
        db().utilityHistoryLimits = {}
        await irisImportAtBoot()
        expect(h.notice).not.toHaveBeenCalled()
    })
})

describe('T13 and T14: single flight, and what changes during a read', () => {
    function hold(key: string): () => void {
        let release: () => void = () => undefined
        forage.held.set(key, new Promise<void>((resolve) => { release = resolve }))
        return release
    }

    test('T13: overlapping triggers run one pass: one key listing, one conversation per key', async () => {
        await bucket(IRIS_GENERAL_KEY, [you('q'), iris('a')])
        const release = hold(IRIS_GENERAL_KEY)
        forage.calls.length = 0

        const first = irisImportAtBoot()
        const second = irisImportAfterSeed()
        await vi.waitFor(() => expect(forage.calls).toContain(`getItem:${IRIS_GENERAL_KEY}`))
        release()
        const [a, b] = await Promise.all([first, second])

        expect(a).toBe(b)
        expect(forage.calls.filter((call) => call === 'keys')).toHaveLength(1)
        expect(imports()).toHaveLength(1)
        expect(await irisImportAtBoot()).toMatchObject({ imported: 0 })
    })

    test('T14: a removal marker that lands during the read stops the import of that key', async () => {
        await bucket(IRIS_GENERAL_KEY, [you('q'), iris('a')])
        const release = hold(IRIS_GENERAL_KEY)

        const pass = irisImportAtBoot()
        await vi.waitFor(() => expect(forage.calls).toContain(`getItem:${IRIS_GENERAL_KEY}`))
        db().irisHistoryImports = { [IRIS_GENERAL_KEY]: { at: 1 } }
        release()
        await pass

        expect(imports()).toHaveLength(0)
    })

    test('T14: a conversation that names the key and lands during the read stops the import of that key', async () => {
        await bucket(IRIS_GENERAL_KEY, [you('q'), iris('a')])
        const release = hold(IRIS_GENERAL_KEY)

        const pass = irisImportAtBoot()
        await vi.waitFor(() => expect(forage.calls).toContain(`getItem:${IRIS_GENERAL_KEY}`))
        const record = newConversationRecord({ mode: 'hybrid', workspaceId: null, preset: null, firstText: 'x', at: 1, assistantId: BUILTIN_IRIS_ID, importedFrom: IRIS_GENERAL_KEY })
        createConversation({ id: 'arrived', record, turns: [{ id: 't', role: 'user', content: 'q', at: 1 }] })
        release()
        await pass

        expect(readableConversations().map((conversation) => conversation.id)).toEqual(['arrived'])
    })
})

describe('T15: the gates', () => {
    async function oneBucket(): Promise<void> {
        await bucket(IRIS_GENERAL_KEY, [you('q'), iris('a')])
        forage.calls.length = 0
    }

    test.each([
        ['the built-in is absent', () => { page({ utilityAssistants: [] }) }],
        ['the built-in entry is unreadable', () => { page({ utilityAssistants: [{ id: BUILTIN_IRIS_ID }] }) }],
        ['Utility is unavailable', () => { h.available = false }],
        ['the save loop is stopped', () => { h.stopped = true }],
        ['the save loop is parked', () => { h.parked = true }],
        ['a restore is running', () => { h.restoring = true }],
    ])('%s: no pass, nothing read and nothing written', async (_name, arrange) => {
        await oneBucket()
        arrange()

        expect(await irisImportAtBoot()).toEqual({ kind: 'unavailable', imported: 0, waiting: 0, unreadable: 0 })

        expect(forage.calls).toEqual([])
        expect(imports()).toHaveLength(0)
        expect(h.notice).not.toHaveBeenCalled()
    })

    test('a restore that starts during a read stops the pass with no write and no notice', async () => {
        await oneBucket()
        let release: () => void = () => undefined
        forage.held.set(IRIS_GENERAL_KEY, new Promise<void>((resolve) => { release = resolve }))
        forage.values.set('dialogue:unreadable-one', 'broken')

        const pass = irisImportAtBoot()
        await vi.waitFor(() => expect(forage.calls).toContain(`getItem:${IRIS_GENERAL_KEY}`))
        h.restoring = true
        release()

        expect(await pass).toMatchObject({ kind: 'stopped', imported: 0 })
        expect(imports()).toHaveLength(0)
        expect(h.notice).not.toHaveBeenCalled()
    })

    test('a built-in that is deleted during a read stops the pass', async () => {
        await oneBucket()
        let release: () => void = () => undefined
        forage.held.set(IRIS_GENERAL_KEY, new Promise<void>((resolve) => { release = resolve }))

        const pass = irisImportAtBoot()
        await vi.waitFor(() => expect(forage.calls).toContain(`getItem:${IRIS_GENERAL_KEY}`))
        db().utilityAssistants = []
        release()

        expect(await pass).toMatchObject({ kind: 'stopped' })
        expect(imports()).toHaveLength(0)
    })

    test('a rejected key listing stops the pass and writes nothing', async () => {
        await oneBucket()
        forage.failKeys = true
        expect(await irisImportAtBoot()).toMatchObject({ kind: 'stopped', imported: 0 })
        expect(imports()).toHaveLength(0)
    })
})

describe('T16: a marker container this build cannot read is left alone', () => {
    test.each([['a string', 'broken'], ['an array', [{ at: 1 }]]])('%s: no pass, nothing written, the container is byte-equal', async (_name, container) => {
        page({ irisHistoryImports: container })
        await bucket(IRIS_GENERAL_KEY, [you('q'), iris('a')])
        forage.calls.length = 0
        const before = JSON.stringify(container)

        expect(await irisImportAtBoot()).toMatchObject({ kind: 'unavailable', imported: 0 })

        expect(forage.calls).toEqual([])
        expect(imports()).toHaveLength(0)
        expect(db().irisHistoryImports).toBe(container)
        expect(JSON.stringify(db().irisHistoryImports)).toBe(before)
    })

    test('a map with an entry of a newer build blocks only its own key and is kept as it is', async () => {
        const map = { [IRIS_GENERAL_KEY]: { at: 5, future: [1] } }
        page({ irisHistoryImports: map })
        await bucket(IRIS_GENERAL_KEY, [you('q'), iris('a')])
        await bucket('dialogue:a', [you('q'), iris('a')])

        expect(await irisImportAtBoot()).toMatchObject({ imported: 1 })

        expect(importedKeys()).toEqual(['dialogue:a'])
        expect(db().irisHistoryImports).toBe(map)
    })
})

describe('T27: a damaged placeholder names no bucket (MC-15472)', () => {
    test('the bucket is imported again and the placeholder is kept byte-equal', async () => {
        const damaged: Placeholder = { id: 'damaged-1', storedEntry: { id: 'damaged-1', record: ['u-aaaaaaaaaaaaaaaaaaaaaaaaaa', 1, 2], chunks: [] }, title: 'Iris history', cause: 'damaged' }
        const before = JSON.stringify(damaged)
        page({ utilityConversations: [damaged] })
        await bucket('dialogue:a', [you('q'), iris('a')])

        expect(await irisImportAtBoot()).toMatchObject({ imported: 1 })

        expect(importedKeys()).toEqual(['dialogue:a'])
        expect(db().utilityConversations![0]).toBe(damaged)
        expect(JSON.stringify(damaged)).toBe(before)
    })
})
