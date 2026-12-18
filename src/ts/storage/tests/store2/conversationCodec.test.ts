// @vitest-environment node
import { describe, expect, test, vi } from 'vitest'
import {
    assembleDatabase, CodecAssembleError, DEFAULT_CONVERSATION_PARAMS, planScopedEncode, previousFrom, sealTurnChunks, unitMapSource,
    type EncodedTree, type EncodeOptions,
} from '../../store2/codec'
import { canonicalJson, encodeUnit, keyOfRef, readUnit, refOfFrame, UNIT_TYPE, type ConversationChunk, type ConversationPage, type Manifest, type Ref } from '../../store2/format'
import { asDatabase, bodyOf, buildSmall, encodeWith, seededEnv, unitOf, fakeLists, type Obj } from './codecFixtures'
import { assembled, conversation, dbWith, plain, reframed, reusedOf, turn } from './conversationFixtures'
import type { Database } from '../../database.svelte'
import { readingTier, readOnlyReason, readCompaction, canContinueCapped, type Conversation, type Turn } from '../../../process/utility/conversations/conversationModel'

vi.setConfig({ testTimeout: 60_000 })

/**
 * The saved Utility conversations as store2 units (#1266 S1): codec round trip, chunking, paging, reuse, the reading tiers,
 * the writer-owned top-level fields. Every fixture goes through the real encoder; damage is a real body re-framed.
 */

describe('T2: round trip, carried extras, writer-owned fields', () => {
    const richRecord: Obj = {
        compaction: { summary: 's', through: 't2', createdAt: 5, modelKey: 'm', future: { deep: [1, { x: 2 }] } },
        cap: { tokens: 10, allowance: 3 },
        usage: [{ at: 1, tokens: 2, nested: { a: [true] } }],
        futureRecordField: { n: [1, 2, { k: 'v' }] },
    }
    const turns = [
        turn('t1', 'user', 'hello'),
        turn('t2', 'assistant', 'hi', { steps: [{ name: 'n', summary: 's', outcome: 'ok', via: 'x', stepExtra: { a: [1] } }], turnExtra: { b: { c: 1 } } }),
    ]

    test('a conversation round-trips with its record, turn and step extras, nested values included', () => {
        const db = dbWith([conversation('c1', turns, richRecord)])
        const tree = encodeWith(db)
        expect(plain(assembled(tree))).toEqual(plain(db.utilityConversations))
    })

    test.each([
        ['v1 with a top-level extra', { v: 1, items: [{ text: 'a', status: 'done' }], future: { k: [1, { z: 2 }] } }],
        ['an item member outside text and status', { v: 1, items: [{ text: 'a', status: 'todo', activeForm: 'b' }] }],
        ['version 2', { v: 2, items: [{ text: 'a', status: 'todo' }], more: true }],
        ['garbage', 'garbage'],
    ])('T12 guard (passes on the base too): a checklist record field travels byte for byte, a value this build cannot read included (%s)', (_name, checklist) => {
        const db = dbWith([conversation('c1', turns, { checklist })])
        const read = assembled(encodeWith(db))
        expect((read[0].record as Obj).checklist).toEqual(checklist)
        expect(plain(read)).toEqual(plain(db.utilityConversations))
    })

    test('the file-context mark of either role round-trips, known and unknown values alike (guard: extras travel)', () => {
        const marked = [
            turn('t1', 'user', 'a', { fileCtx: 'task' }),
            turn('t2', 'assistant', 'b', { fileCtx: 'ctx' }),
            turn('t3', 'user', 'c', { fileCtx: 'future' }),
            turn('t4', 'assistant', 'd', { fileCtx: null }),
        ]
        const read = assembled(encodeWith(dbWith([conversation('c1', marked)])))
        expect((read[0].turns as Obj[]).map(item => item.fileCtx)).toEqual(['task', 'ctx', 'future', null])
    })

    test('the manifest names a page and carries the token only when there is a conversation', () => {
        const withOne = encodeWith(dbWith([conversation('c1', turns)]))
        expect(withOne.manifest.req).toContain('utility-conversations')
        expect(withOne.manifest.fixed.utilityConversations).toHaveLength(1)
        for (const empty of [[], undefined]) {
            const none = encodeWith(asDatabase({ ...(buildSmall(1) as unknown as Obj), archiveCharacters: false, ...(empty === undefined ? {} : { utilityConversations: empty }) }))
            expect(none.manifest.req).not.toContain('utility-conversations')
            expect(Object.hasOwn(none.manifest.fixed, 'utilityConversations')).toBe(false)
            expect(none.units.some(unit => unit.identity.startsWith('ucp:') || unit.identity.startsWith('uc:'))).toBe(false)
            expect(Object.hasOwn(assembleDatabase(none.manifest, unitMapSource(none.units)), 'utilityConversations')).toBe(false)
        }
    })

    test('sealTurnChunks seals before the turn that would pass the cap and keeps an oversize turn alone', () => {
        const small = (id: string, size: number): Obj => turn(id, 'user', 'x'.repeat(size))
        const list = [small('a', 50), small('b', 50), small('c', 2000), small('d', 50)]
        const chunks = sealTurnChunks(list as never, 300)
        expect(chunks.map(chunk => chunk.map(item => item.id))).toEqual([['a', 'b'], ['c'], ['d']])
        expect(sealTurnChunks([], 300)).toEqual([])
    })

    test('page, entry and chunk top-level fields of a newer writer are read and absent after a rewrite; record, turn and step extras stay', () => {
        const db = dbWith([conversation('c1', turns, richRecord)])
        const tree = encodeWith(db)
        const chunkIdentity = tree.units.find(unit => unit.identity.startsWith('uct:c1:'))!.identity
        const { manifest, source } = reframed(tree, [
            { identity: chunkIdentity, edit: (body) => { body.futureChunkField = { k: 1 } } },
            { identity: 'ucp:0', edit: (body) => {
                body.futurePageField = [1]
                ;(body.conversations as Obj[])[0].futureEntryField = 'x'
            } },
        ])
        const read = assembleDatabase(manifest, { get: key => source.get(key) }) as unknown as Obj
        expect(plain(read.utilityConversations)).toEqual(plain(db.utilityConversations))
        // The reader kept none of the writer-owned fields, so a re-encode of what it read has none of them either.
        const again = encodeWith(read as unknown as Database, { env: seededEnv(9) })
        const pageBody = bodyOf(unitOf(again, 'ucp:0')) as Obj
        expect(Object.keys(pageBody).sort()).toEqual(['conversations', 'v'])
        expect(Object.keys((pageBody.conversations as Obj[])[0]).sort()).toEqual(['chunks', 'id', 'record'])
        const chunk = bodyOf(unitOf(again, again.units.find(unit => unit.identity.startsWith('uct:c1:'))!.identity)) as Obj
        expect(Object.keys(chunk).sort()).toEqual(['turns', 'v'])
        expect(plain(assembled(again))).toEqual(plain(db.utilityConversations))
    })

    test('a body version above 1 is too-new, never read around', () => {
        const tree = encodeWith(dbWith([conversation('c1', turns)]))
        for (const [type, identity] of [[UNIT_TYPE.utilityConversationPage, 'ucp:0'], [UNIT_TYPE.utilityConversationRecord, 'uc:c1']] as const) {
            const body = { ...(bodyOf(unitOf(tree, identity)) as Obj), v: 2 }
            const bytes = encodeUnit(type, body as never)
            expect(readUnit(bytes, type).status).toBe('too-new')
        }
        const chunkIdentity = tree.units.find(unit => unit.identity.startsWith('uct:c1:'))!.identity
        const chunkBody = { ...(bodyOf(unitOf(tree, chunkIdentity)) as Obj), v: 2 }
        expect(readUnit(encodeUnit(UNIT_TYPE.utilityTurnChunk, chunkBody as never), UNIT_TYPE.utilityTurnChunk).status).toBe('too-new')
    })

    test('a chunk whose body holds a different turn count than its Ref says is refused by the strict assembly', () => {
        const tree = encodeWith(dbWith([conversation('c1', turns)]))
        const chunkUnit = tree.units.find(unit => unit.identity.startsWith('uct:c1:'))!
        const body = bodyOf(chunkUnit) as unknown as ConversationChunk
        const bytes = encodeUnit(UNIT_TYPE.utilityTurnChunk, { v: 1, turns: body.turns.slice(1) })
        const { manifest, source } = reframed(tree, [])
        source.set(chunkUnit.key, bytes)
        expect(() => assembleDatabase(manifest, { get: key => source.get(key) })).toThrow(CodecAssembleError)
    })
})

describe('T3: reuse, append and delete cost', () => {
    const params: Partial<EncodeOptions['conversationParams']> = { chunkCapBytes: 400, pageEntries: 2 }
    const many = (id: string, count: number): Obj => conversation(id, Array.from({ length: count }, (_, k) => turn(`${id}-${k}`, k % 2 === 0 ? 'user' : 'assistant', `${'m'.repeat(150)}${k}`)))

    test('an unchanged re-encode reuses every unit but the manifest', () => {
        const db = dbWith([many('c1', 6), many('c2', 2), many('c3', 1)])
        const first = encodeWith(db, { conversationParams: params })
        const again = encodeWith(plain(db) as Database, { env: seededEnv(5), previous: previousFrom(first), conversationParams: params })
        expect(reusedOf(again)).toEqual(['manifest'])
    })

    test('an append rewrites the last chunk, the record, its page and the manifest only', () => {
        const base = [many('c1', 6), many('c2', 2), many('c3', 1)]
        const first = encodeWith(dbWith(base), { conversationParams: params })
        const grown = plain(base) as Obj[]
        ;(grown[0].turns as Obj[]).push(turn('c1-6', 'user', `${'z'.repeat(150)}6`))
        ;(grown[0].record as Obj).updatedAt = 9
        const next = encodeWith(dbWith(grown), { env: seededEnv(5), previous: previousFrom(first), conversationParams: params })
        const written = reusedOf(next)
        const chunkCount = (tree: EncodedTree): number => tree.units.filter(unit => unit.identity.startsWith('uct:c1:')).length
        expect(chunkCount(next)).toBeGreaterThanOrEqual(chunkCount(first))
        const last = Math.max(...next.units.filter(unit => unit.identity.startsWith('uct:c1:')).map(unit => Number(unit.identity.split(':')[2])))
        expect(written).toEqual(['manifest', 'uc:c1', `uct:c1:${last}`, 'ucp:0'].sort())
    })

    test('deleting a conversation rewrites its page and the later pages, not the earlier ones', () => {
        const base = ['a', 'b', 'c', 'd', 'e'].map(id => many(id, 1))
        const first = encodeWith(dbWith(base), { conversationParams: params })
        const next = encodeWith(dbWith(base.filter((_, index) => index !== 2)), { env: seededEnv(5), previous: previousFrom(first), conversationParams: params })
        const written = reusedOf(next)
        expect(written).toContain('ucp:1')
        expect(written).not.toContain('ucp:0')
        expect(written.filter(identity => identity.startsWith('uc:') || identity.startsWith('uct:'))).toEqual([])
        expect(next.manifest.fixed.utilityConversations).toHaveLength(2)
    })

    test('deleting the last conversation leaves a manifest without the list of pages', () => {
        const first = encodeWith(dbWith([many('c1', 1)]), { conversationParams: params })
        const next = encodeWith(dbWith([]), { env: seededEnv(5), previous: previousFrom(first), conversationParams: params })
        expect(Object.hasOwn(next.manifest.fixed, 'utilityConversations')).toBe(false)
    })
})

describe('T36 and T37: writer parameters never change what is read', () => {
    const turns = Array.from({ length: 5 }, (_, k) => turn(`t${k}`, k % 2 === 0 ? 'user' : 'assistant', `body ${k} ${'q'.repeat(40)}`))
    const convs = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map(id => conversation(id, turns.map(item => ({ ...item, id: `${id}-${String(item.id)}` }))))

    test('one-turn chunks, one chunk, pages of 1 and of 3 assemble equal', () => {
        const db = dbWith(convs)
        const variants: Partial<EncodeOptions['conversationParams']>[] = [
            { chunkCapBytes: 1, pageEntries: 1 }, { chunkCapBytes: 10_000_000, pageEntries: 3 }, { chunkCapBytes: 200, pageEntries: 64 }, {},
        ]
        for (const conversationParams of variants) {
            expect(plain(assembled(encodeWith(db, { conversationParams }))), JSON.stringify(conversationParams)).toEqual(plain(db.utilityConversations))
        }
    })

    test('a page closes at the entry count and at the byte cap, and an oversize entry gets a page of its own', () => {
        const db = dbWith(convs)
        const byCount = encodeWith(db, { conversationParams: { pageEntries: 3 } })
        const counts = (byCount.manifest.fixed.utilityConversations ?? []).map((_, index) => (bodyOf(unitOf(byCount, `ucp:${index}`)) as unknown as ConversationPage).conversations.length)
        expect(counts).toEqual([3, 3, 1])
        const cap = 600
        const byBytes = encodeWith(db, { conversationParams: { pageCapBytes: cap } })
        const pages = (byBytes.manifest.fixed.utilityConversations ?? []).map((_, index) => bodyOf(unitOf(byBytes, `ucp:${index}`)) as unknown as ConversationPage)
        expect(pages.length).toBeGreaterThan(1)
        for (const page of pages) {
            const length = new TextEncoder().encode(canonicalJson(page as never)).length
            expect(page.conversations.length === 1 || length <= cap).toBe(true)
        }
        const oversize = encodeWith(db, { conversationParams: { pageCapBytes: 10 } })
        expect(oversize.manifest.fixed.utilityConversations).toHaveLength(convs.length)
    })

    test('the defaults are the plan constants', () => {
        expect(DEFAULT_CONVERSATION_PARAMS).toEqual({ chunkCapBytes: 131_072, pageEntries: 64, pageCapBytes: 262_144, maxPages: 4096 })
    })

    async function plan(db: Database, conversationParams: Partial<EncodeOptions['conversationParams']>, skipUnsavableItems: boolean) {
        return await planScopedEncode(
            db, { env: seededEnv(3), lists: fakeLists, seq: 1, createdAt: 1, conversationParams },
            { modules: true, characters: 'all', skipUnsavableItems },
        )
    }

    test('a conversation that would need a page beyond maxPages runs unsaved and never puts its units', async () => {
        const db = dbWith(convs.slice(0, 3))
        const result = await plan(db, { pageEntries: 1, maxPages: 2 }, true)
        expect(result.skippedItems).toHaveLength(1)
        expect(result.skippedItems[0]).toMatchObject({ scope: 'conversations', key: 'uc:c', saved: false })
        const twoOnly = await plan(dbWith(convs.slice(0, 2)), { pageEntries: 1, maxPages: 2 }, true)
        expect(result.newUnits).toBe(twoOnly.newUnits)
    })

    test('without skipUnsavableItems the same pass fails instead of dropping a conversation', async () => {
        await expect(plan(dbWith(convs.slice(0, 3)), { pageEntries: 1, maxPages: 2 }, false)).rejects.toThrow(/pages/)
    })
})

describe('T11: the reading tiers read an unknown value as read-only and leave the bytes alone', () => {
    const base = (): Conversation => conversation('c1', [turn('t1', 'user', 'a'), turn('t2', 'assistant', 'b')]) as unknown as Conversation

    function readOnly(mutate: (value: Conversation) => void): { reason: string | null, tier: string, value: Conversation } {
        const value = base()
        mutate(value)
        return { reason: readOnlyReason(value), tier: readingTier(value), value }
    }

    test.each([
        ['mode', (value: Conversation) => { value.record.mode = 'chat2' }],
        ['role', (value: Conversation) => { value.turns[1].role = 'tool' }],
        ['state', (value: Conversation) => { value.turns[1].state = 'paused' }],
        ['content', (value: Conversation) => { (value.turns[0] as unknown as Obj).content = { parts: [] } }],
        ['req', (value: Conversation) => { value.record.req = ['future-token'] }],
        ['turn-id', (value: Conversation) => { delete (value.turns[0] as unknown as Obj).id }],
    ])('an unknown %s is read-only and a re-encode keeps every byte', (reason, mutate) => {
        const result = readOnly(mutate)
        expect(result.reason).toBe(reason)
        expect(result.tier).toBe('read-only')
        const db = dbWith([result.value as unknown as Obj])
        const first = encodeWith(db)
        // The assembled item is the readable conversation itself, not a placeholder, and the tiers still call it read-only.
        const item = assembled(first)[0] as unknown as Conversation
        expect(Array.isArray(item.turns)).toBe(true)
        expect(Object.hasOwn(item, 'storedEntry')).toBe(false)
        expect(Object.hasOwn(item, 'cause')).toBe(false)
        expect(item.turns).toHaveLength(2)
        expect(plain(item)).toEqual(plain(result.value))
        expect(readOnlyReason(item)).toBe(reason)
        expect(readingTier(item)).toBe('read-only')
        const again = encodeWith(assembleDatabase(first.manifest, unitMapSource(first.units)), { env: seededEnv(5), previous: previousFrom(first) })
        expect(reusedOf(again)).toEqual(['manifest'])
    })

    test('an unknown outcome or capped value stays runnable, offers no Continue, and an uninterpretable S3 or S4 field reads as absent', () => {
        const value = base()
        value.turns[1] = { ...value.turns[1], state: 'failed', capped: 'future-cap', steps: [{ name: 'n', summary: 's', outcome: 'future-outcome' }] } as Turn
        expect(readingTier(value)).toBe('runnable')
        expect(canContinueCapped(value.turns[1])).toBe(false)
        value.record.compaction = { summary: 1, through: 't1' }
        value.record.lastPrompt = 'bad'
        value.record.cap = [1]
        expect(readCompaction(value)).toBeUndefined()
        // The uninterpretable fields leave the tier runnable and travel unchanged.
        expect(readOnlyReason(value)).toBeNull()
        expect(readingTier(value)).toBe('runnable')
        const db = dbWith([value as unknown as Obj])
        expect(plain(assembled(encodeWith(db)))).toEqual(plain(db.utilityConversations))
        const item = assembled(encodeWith(db))[0] as unknown as Conversation
        expect(readingTier(item)).toBe('runnable')
        expect(item.record.compaction).toEqual({ summary: 1, through: 't1' })
        expect(item.record.lastPrompt).toBe('bad')
        expect(item.record.cap).toEqual([1])
    })

    test('a compaction whose through names no stored turn reads as no compaction', () => {
        const value = base()
        value.record.compaction = { summary: 's', through: 'gone', createdAt: 1, modelKey: 'm' }
        expect(readCompaction(value)).toBeUndefined()
        value.record.compaction = { summary: 's', through: 't1', createdAt: 1, modelKey: 'm' }
        expect(readCompaction(value)?.through).toBe('t1')
    })
})

describe('T38: turn ids are stored and survive a re-encode', () => {
    test('ids are unique, kept in order, and a re-encode writes the same ids', () => {
        const turns = Array.from({ length: 6 }, (_, k) => turn(`id-${k}`, k % 2 === 0 ? 'user' : 'assistant', `m${k}`))
        const db = dbWith([conversation('c1', turns, { compaction: { summary: 's', through: 'id-3', createdAt: 1, modelKey: 'm' } })])
        const first = encodeWith(db, { conversationParams: { chunkCapBytes: 120 } })
        const read = assembled(first)
        const ids = (read[0].turns as Obj[]).map(item => item.id)
        expect(ids).toEqual(turns.map(item => item.id))
        expect(new Set(ids).size).toBe(ids.length)
        const second = encodeWith(plain(assembleDatabase(first.manifest, unitMapSource(first.units))) as Database, { env: seededEnv(9), conversationParams: { chunkCapBytes: 120 } })
        expect(((assembled(second)[0].turns) as Obj[]).map(item => item.id)).toEqual(ids)
        expect(keyOfRef(second.manifest.fixed.utilityConversations![0])).toBeTypeOf('string')
    })
})
