// The obj-list half of the host writers (S7-0 Design E): readers, in-place character and chat writes, and the
// copy-on-write module write. A plain object proves aliasing; a reactive proxy proves the write is made through the
// re-read property, since a raw array assigned into a proxy keeps a stale length.
import { describe, expect, test, vi } from 'vitest'
import { proxy } from 'svelte/internal/client'
import type { Chat, character } from 'src/ts/storage/database.svelte'
import type { RisuModule } from 'src/ts/process/modules'
import { stubModule } from 'src/ts/studio/studioFixtures.test-helpers'
import { moduleOwnerKey } from 'src/ts/studio/history/ownerPhase'
import type { WriteOp } from 'src/ts/studio/history/historyModel'
import { DBState } from 'src/ts/stores.svelte'
import {
    applyCharacterWrites,
    applyChatWrites,
    buildWrittenModule,
    createLiveReader,
    createModuleLiveReader,
    listOfHolder,
    resolveLiveTarget,
    type AssetWriteExtras,
} from '../studioSetters'

vi.mock('src/ts/stores.svelte', () => ({
    DBState: { db: { characters: [], modules: [] } },
    selIdState: { selId: 0 },
    clearCharEmotionCache: () => {},
}))

type Entry = Record<string, unknown>

const lore = (id: string, extra: Entry = {}): Entry => ({ id, key: id, comment: id, content: `c-${id}`, mode: 'normal', insertorder: 100, alwaysActive: false, selective: false, ...extra })

const noExtras: AssetWriteExtras = { folder: { kind: 'keep' }, retained: undefined } as unknown as AssetWriteExtras

function liveCharacter(extra: Entry = {}): character {
    return { chaId: 'A', type: 'character', alternateGreetings: [], chats: [], chatPage: 0, ...extra } as unknown as character
}

function chatOf(extra: Entry = {}): Chat {
    return { id: 'c1', note: '', message: [], ...extra } as unknown as Chat
}

function insert(index: number, entry: Entry): WriteOp {
    return { op: 'objInsert', list: 'lore', index, entry: entry as never }
}

describe('listOfHolder', () => {
    test('an array is returned as is, an absent value reads empty, anything else is unreadable', () => {
        const list = [1]
        expect(listOfHolder({ a: list }, 'a')).toBe(list)
        expect(listOfHolder({}, 'a')).toEqual([])
        expect(listOfHolder({ a: null }, 'a')).toEqual([])
        expect(listOfHolder({ a: {} }, 'a')).toBeNull()
        expect(listOfHolder({ a: 'x' }, 'a')).toBeNull()
    })
})

describe('live readers', () => {
    test('a character reads its own list; a chat owner reads the chat list and never the character list (MD10)', () => {
        const character = liveCharacter({ globalLore: [lore('g')] })
        const chat = chatOf({ localLore: [lore('l')] })
        expect(createLiveReader({ character, chat: null }).objList?.('lore')).toEqual([lore('g')])
        expect(createLiveReader({ character, chat }).objList?.('lore')).toEqual([lore('l')])
        expect(createLiveReader({ character, chat: chatOf() }).objList?.('lore')).toEqual([])
    })

    test('an absent list reads empty and a non-list reads null', () => {
        expect(createLiveReader({ character: liveCharacter(), chat: null }).objList?.('lore')).toEqual([])
        expect(createLiveReader({ character: liveCharacter({ globalLore: {} }), chat: null }).objList?.('lore')).toBeNull()
    })

    test('prop reads absent, a plain object copy, and null for the wrong shape or kind', () => {
        const settings = { tokens: 10 }
        const character = liveCharacter({ loreSettings: settings, loreExt: [1] })
        const reader = createLiveReader({ character, chat: null })
        expect(reader.prop?.('loreSettings')).toEqual({ had: true, value: { tokens: 10 } })
        const read = reader.prop?.('loreSettings')
        expect(read && read.had && read.value).not.toBe(settings)
        expect(reader.prop?.('loreExt')).toBeNull()
        expect(createLiveReader({ character: liveCharacter(), chat: null }).prop?.('loreSettings')).toEqual({ had: false })
        expect(createLiveReader({ character, chat: chatOf() }).prop?.('loreSettings')).toBeNull()
    })

    test('a module reader reads the lorebook, reads an absent one empty, null for a non-list, and no prop', () => {
        expect(createModuleLiveReader({ id: 'M', lorebook: [lore('m')] } as unknown as RisuModule).objList?.('lore')).toEqual([lore('m')])
        expect(createModuleLiveReader({ id: 'M' } as unknown as RisuModule).objList?.('lore')).toEqual([])
        expect(createModuleLiveReader({ id: 'M', lorebook: {} } as unknown as RisuModule).objList?.('lore')).toBeNull()
        expect(createModuleLiveReader({ id: 'M' } as unknown as RisuModule).prop?.('loreSettings')).toBeNull()
    })
})

describe('character writes', () => {
    test('T19p: an insert stores a fresh copy and never the write\'s own object (plain host)', () => {
        const live = liveCharacter({ globalLore: [] })
        const entry = lore('a')
        applyCharacterWrites(live, [insert(0, entry)], null)
        const stored = (live as unknown as Entry).globalLore as Entry[]
        expect(stored).toEqual([entry])
        expect(stored[0]).not.toBe(entry)
        entry.content = 'changed later'
        expect(stored[0].content).toBe('c-a')
    })

    test('insert, set (had true and false) and remove edit the list in place', () => {
        const list = [lore('a'), lore('b')]
        const live = liveCharacter({ globalLore: list })
        applyCharacterWrites(live, [
            insert(1, lore('x')),
            { op: 'objSet', list: 'lore', index: 0, field: 'content', value: { had: true, value: 'new' } },
            { op: 'objSet', list: 'lore', index: 2, field: 'selective', value: { had: false } },
            { op: 'objRemove', list: 'lore', index: 3 },
        ], null)
        expect((live as unknown as Entry).globalLore).toBe(list)
        expect(list.map((row) => row.id)).toEqual(['a', 'x', 'b'])
        expect(list[0].content).toBe('new')
        expect('selective' in list[2]).toBe(false)
    })

    test('propSet assigns a copy or deletes the key', () => {
        const live = liveCharacter()
        const value = { tokens: 5 }
        applyCharacterWrites(live, [{ op: 'propSet', prop: 'loreSettings', value: { had: true, value } }], null)
        const stored = (live as unknown as Entry).loreSettings
        expect(stored).toEqual(value)
        expect(stored).not.toBe(value)
        applyCharacterWrites(live, [{ op: 'propSet', prop: 'loreSettings', value: { had: false } }], null)
        expect('loreSettings' in live).toBe(false)
    })

    test('N1: an absent globalLore under a reactive proxy takes the first and the next insert and holds them in JSON', () => {
        const live = proxy(liveCharacter()) as character
        applyCharacterWrites(live, [insert(0, lore('a'))], null)
        const held = (live as unknown as Entry).globalLore as Entry[]
        expect(held.length).toBe(1)
        expect(JSON.stringify(live)).toContain('"id":"a"')
        applyCharacterWrites(live, [insert(1, lore('b')), insert(0, lore('c'))], null)
        expect(((live as unknown as Entry).globalLore as Entry[]).map((row) => row.id)).toEqual(['c', 'a', 'b'])
        expect(JSON.parse(JSON.stringify(live)).globalLore.map((row: Entry) => row.id)).toEqual(['c', 'a', 'b'])
        applyCharacterWrites(live, [{ op: 'objRemove', list: 'lore', index: 0 }], null)
        expect(JSON.parse(JSON.stringify(live)).globalLore.map((row: Entry) => row.id)).toEqual(['a', 'b'])
    })

    test('C-T1p: two asset rows inserted in one call into an absent additionalAssets both read through a reactive proxy', () => {
        const live = proxy(liveCharacter()) as character
        const rowA = ['a', 'assets/a.png', 'png']
        const rowB = ['b', 'assets/b.png', 'png']
        applyCharacterWrites(live, [
            { op: 'assetRowInsert', array: 'additionalAssets', index: 0, tuple: rowA },
            { op: 'assetRowInsert', array: 'additionalAssets', index: 1, tuple: rowB },
        ] as WriteOp[], null)
        const held = (live as unknown as Entry).additionalAssets as string[][]
        expect(held.length).toBe(2)
        expect(JSON.parse(JSON.stringify(live)).additionalAssets).toEqual([rowA, rowB])
    })

    test('a stored non-list is never replaced by an insert', () => {
        const live = liveCharacter({ globalLore: { not: 'a list' } })
        applyCharacterWrites(live, [insert(0, lore('a'))], null)
        expect((live as unknown as Entry).globalLore).toEqual({ not: 'a list' })
    })
})

describe('T15: a property field write', () => {
    const onboarding = (): Entry => ({ title: 'a', questions: [{ id: 'q1', future: 1 }], future: { kept: true } })
    const title: WriteOp = { op: 'propField', prop: 'onboarding', key: 'title', value: { had: true, value: 'b' } }

    test('sets one key in place: unknown keys and a key set after the plan survive, and the object is the same one', () => {
        const live = liveCharacter({ onboarding: onboarding() })
        const held = live.onboarding as unknown as Entry
        // Set between planning and writing.
        held.later = 'live only'
        applyCharacterWrites(live, [title], null)
        expect(live.onboarding).toBe(held)
        expect(held).toEqual({ ...onboarding(), title: 'b', later: 'live only' })
    })

    test('an absent side deletes the key, an object value lands as a copy, and a reactive proxy holds the write', () => {
        const live = proxy(liveCharacter({ onboarding: onboarding() }))
        const questions = [{ id: 'q2' }]
        applyCharacterWrites(live, [
            { op: 'propField', prop: 'onboarding', key: 'title', value: { had: false } },
            { op: 'propField', prop: 'onboarding', key: 'questions', value: { had: true, value: questions } },
        ], null)
        questions[0].id = 'changed later'
        expect(JSON.parse(JSON.stringify(live.onboarding))).toEqual({ questions: [{ id: 'q2' }], future: { kept: true } })
    })

    test('an absent or non-object property takes nothing, and a chat never does', () => {
        for (const stored of [undefined, null, 'text']) {
            const live = liveCharacter({ onboarding: stored })
            applyCharacterWrites(live, [title], null)
            expect(live.onboarding).toBe(stored)
        }
        const chat = chatOf({ onboarding: onboarding() })
        applyChatWrites(chat, [title])
        expect((chat as unknown as Entry).onboarding).toEqual(onboarding())
    })
})

describe('a property field write of a list', () => {
    const stored = (): Entry[] => [
        { id: 'q1', title: 'one', varName: 'a', required: false, options: [{ label: 'y', value: 'y' }] },
        { id: 'q2', title: 'two', varName: 'b', required: false, options: [] },
    ]

    // Writes `change(stored())` as the whole `questions` value and reports whether the live list object was kept.
    function written(change: (list: Entry[]) => void): { kept: boolean; live: string; wanted: string } {
        const live = proxy(liveCharacter({ onboarding: { title: 't', questions: stored() } }))
        const before = (live.onboarding as unknown as Entry).questions
        const next = stored()
        change(next)
        applyCharacterWrites(live, [{ op: 'propField', prop: 'onboarding', key: 'questions', value: { had: true, value: next as never } }], null)
        const after = (live.onboarding as unknown as Entry).questions
        return { kept: after === before, live: JSON.stringify(after), wanted: JSON.stringify(next) }
    }

    const options = (list: Entry[]): Entry[] => list[0].options as Entry[]

    test.each<[string, (list: Entry[]) => void]>([
        ['a question title', (list) => { list[1].title = 'changed' }],
        ['an option label', (list) => { options(list)[0].label = 'changed' }],
    ])('R: one differing text keeps the list object (%s)', (_name, change) => {
        const result = written(change)
        expect(result.live).toBe(result.wanted)
        expect(result.kept).toBe(true)
    })

    test.each<[string, (list: Entry[]) => void]>([
        ['two texts', (list) => { list[0].title = 'x'; list[1].title = 'y' }],
        ['an id only', (list) => { list[0].id = 'q9' }],
        ['another key order', (list) => {
            const { id, ...rest } = list[0]
            list[0] = { ...rest, id, title: 'x' }
        }],
        ['a longer list', (list) => {
            list[0].title = 'x'
            list.push({ id: 'q3' })
        }],
        ['a shorter list', (list) => {
            list[0].title = 'x'
            list.pop()
        }],
        ['a longer option list', (list) => {
            list[0].title = 'x'
            options(list).push({ label: '', value: '' })
        }],
        ['an extra key', (list) => {
            list[0].title = 'x'
            list[0].extra = 'e'
        }],
        ['a boolean leaf', (list) => { list[0].required = true }],
        ['a text that became a number', (list) => { list[0].title = 5 }],
        ['an array that became an object', (list) => {
            list[0].title = 'x'
            list[1].options = {}
        }],
    ])('G: anything else replaces the list (%s)', (_name, change) => {
        const result = written(change)
        expect(result.live).toBe(result.wanted)
        expect(result.kept).toBe(false)
    })
})

describe('a property field write over a list with a trailing hole', () => {
    test('G: the list is replaced, since its length differs though its keys do not', () => {
        const held: Entry[] = [{ title: 'a' }]
        held.length = 2
        const live = liveCharacter({ onboarding: { questions: held } })
        applyCharacterWrites(live, [{ op: 'propField', prop: 'onboarding', key: 'questions', value: { had: true, value: [{ title: 'b' }] } }], null)
        expect(JSON.stringify((live.onboarding as unknown as Entry).questions)).toBe('[{"title":"b"}]')
    })
})

describe('chat writes', () => {
    test('the chat\'s own list is written in place and the character\'s list is untouched', () => {
        const character = liveCharacter({ globalLore: [lore('g')] })
        const chat = chatOf({ localLore: [lore('l')] })
        applyChatWrites(chat, [
            insert(1, lore('n')),
            { op: 'objSet', list: 'lore', index: 0, field: 'comment', value: { had: true, value: 'edited' } },
        ])
        expect((chat as unknown as Entry).localLore).toEqual([lore('l', { comment: 'edited' }), lore('n')])
        expect(character).toEqual(liveCharacter({ globalLore: [lore('g')] }))
        applyChatWrites(chat, [{ op: 'objRemove', list: 'lore', index: 0 }])
        expect(((chat as unknown as Entry).localLore as Entry[]).map((row) => row.id)).toEqual(['n'])
    })

    test('a propSet never reaches a chat', () => {
        const chat = chatOf()
        applyChatWrites(chat, [{ op: 'propSet', prop: 'loreSettings', value: { had: true, value: { tokens: 1 } } }])
        expect('loreSettings' in chat).toBe(false)
    })

    test('N1: an absent localLore under a reactive proxy takes the insert; the live chat and its JSON hold it', () => {
        const chat = proxy(chatOf()) as Chat
        applyChatWrites(chat, [insert(0, lore('a'))])
        expect(((chat as unknown as Entry).localLore as Entry[]).length).toBe(1)
        expect(JSON.parse(JSON.stringify(chat)).localLore.map((row: Entry) => row.id)).toEqual(['a'])
        applyChatWrites(chat, [insert(1, lore('b'))])
        expect(JSON.parse(JSON.stringify(chat)).localLore.map((row: Entry) => row.id)).toEqual(['a', 'b'])
        applyChatWrites(chat, [{ op: 'objRemove', list: 'lore', index: 0 }])
        expect(JSON.parse(JSON.stringify(chat)).localLore.map((row: Entry) => row.id)).toEqual(['b'])
    })
})

describe('module writes (copy-on-write)', () => {
    function moduleOf(extra: Entry = {}): RisuModule {
        return { id: 'M', name: 'm', lorebook: [lore('a'), lore('b'), lore('c')], ...extra } as unknown as RisuModule
    }

    test('T22: the live module, its list and its elements keep identity and bytes; the result is a new slot', () => {
        const live = moduleOf()
        const before = JSON.stringify(live)
        const list = live.lorebook
        const first = list?.[0]
        const next = buildWrittenModule(live, [
            insert(1, lore('x')),
            { op: 'objSet', list: 'lore', index: 0, field: 'content', value: { had: true, value: 'new' } },
            { op: 'objRemove', list: 'lore', index: 2 },
        ], noExtras)
        expect(JSON.stringify(live)).toBe(before)
        expect(live.lorebook).toBe(list)
        expect(list?.[0]).toBe(first)
        expect(next).not.toBe(live)
        expect(next.lorebook).not.toBe(list)
        expect((next.lorebook as unknown as Entry[]).map((row) => row.id)).toEqual(['a', 'x', 'c'])
        expect((next.lorebook as unknown as Entry[])[0].content).toBe('new')
        expect((next.lorebook as unknown as Entry[])[2]).toBe(list?.[2])
    })

    test('elements are copied by identity, not index: a set after an insert and a remove in one batch hits the right row', () => {
        const live = moduleOf()
        const next = buildWrittenModule(live, [
            insert(0, lore('x')),
            { op: 'objRemove', list: 'lore', index: 1 },
            { op: 'objSet', list: 'lore', index: 1, field: 'content', value: { had: true, value: 'one' } },
            { op: 'objSet', list: 'lore', index: 1, field: 'comment', value: { had: true, value: 'two' } },
            { op: 'objSet', list: 'lore', index: 0, field: 'comment', value: { had: false } },
        ], noExtras)
        const rows = next.lorebook as unknown as Entry[]
        expect(rows.map((row) => row.id)).toEqual(['x', 'b', 'c'])
        expect(rows[1]).toMatchObject({ content: 'one', comment: 'two' })
        expect('comment' in rows[0]).toBe(false)
        expect((live.lorebook as unknown as Entry[])[1].content).toBe('c-b')
    })

    test('an absent lorebook takes the first insert as a new array; a repair-needed list (migrate) is editable', () => {
        const bare = moduleOf()
        delete (bare as unknown as Entry).lorebook
        const created = buildWrittenModule(bare, [insert(0, lore('x'))], noExtras)
        expect((created.lorebook as unknown as Entry[]).map((row) => row.id)).toEqual(['x'])
        expect('lorebook' in bare).toBe(false)

        const legacy = moduleOf({ lorebook: [{ key: 'old', content: 'no id, no version' }] })
        const reader = createModuleLiveReader(legacy)
        expect(reader.objList?.('lore')).toHaveLength(1)
        const next = buildWrittenModule(legacy, [{ op: 'objSet', list: 'lore', index: 0, field: 'content', value: { had: true, value: 'fixed' } }], noExtras)
        expect((next.lorebook as unknown as Entry[])[0]).toEqual({ key: 'old', content: 'fixed' })
    })

    test('a repair-needs-ask lorebook (not a list) reads null and is never replaced by a write', () => {
        const ask = moduleOf({ lorebook: {} })
        expect(createModuleLiveReader(ask).objList?.('lore')).toBeNull()
        const next = buildWrittenModule(ask, [insert(0, lore('x')), { op: 'objRemove', list: 'lore', index: 0 }], noExtras)
        expect(next.lorebook).toEqual({})
    })

    test('a stub is refused and a shared id resolves to its first holder by the module resolve', () => {
        const open = () => 'M'
        DBState.db.modules = [stubModule('M')] as unknown as typeof DBState.db.modules
        expect(resolveLiveTarget(moduleOwnerKey('M'), open)).toEqual({ ok: false, reason: 'gone' })
        DBState.db.modules = [moduleOf(), moduleOf()] as unknown as typeof DBState.db.modules
        expect(resolveLiveTarget(moduleOwnerKey('M'), open)).toMatchObject({ ok: true, target: { index: 0 } })
        DBState.db.modules = [stubModule('M'), moduleOf()] as unknown as typeof DBState.db.modules
        expect(resolveLiveTarget(moduleOwnerKey('M'), open)).toEqual({ ok: false, reason: 'gone' })
        DBState.db.modules = [moduleOf()] as unknown as typeof DBState.db.modules
        expect(resolveLiveTarget(moduleOwnerKey('M'), open).ok).toBe(true)
    })
})
