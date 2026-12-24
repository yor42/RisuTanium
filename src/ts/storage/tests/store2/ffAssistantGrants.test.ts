// @vitest-environment node
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock(import('src/ts/stores.svelte'), async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: {} },
        selectedCharID: writable(-1),
        selIdState: { selId: -1 },
        alertStore: writable({ type: 'none', msg: '' }),
        MobileGUI: writable(false),
        loadedStore: writable(false),
    } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock(import('src/ts/platform'), () => ({
    isTauri: false,
    isNodeServer: false,
    isIOS: () => false,
}) as unknown as typeof import('src/ts/platform'))
vi.mock(import('src/ts/process/index.svelte'), async () => {
    const { writable } = await import('svelte/store')
    return { doingChat: writable(false) } as unknown as typeof import('src/ts/process/index.svelte')
})
vi.mock(import('src/ts/alert'), () => ({
    alertError: vi.fn(),
    alertConfirm: vi.fn(async () => true),
}) as unknown as typeof import('src/ts/alert'))
vi.mock(import('src/ts/storage/dbChangeEffects.svelte'), () => ({
    markIdentitySeen: vi.fn(),
}) as unknown as typeof import('src/ts/storage/dbChangeEffects.svelte'))
vi.mock(import('src/ts/characters'), () => ({
    characterFormatUpdate: vi.fn(),
}) as unknown as typeof import('src/ts/characters'))
vi.mock(import('src/ts/storage/store/appStore'), () => ({
    getAppStore: vi.fn(async () => ({
        read: async () => ({ bytes: null, version: null }),
        has: async () => false,
    })),
}) as unknown as typeof import('src/ts/storage/store/appStore'))

import type { Database } from 'src/ts/storage/database.svelte'
import { DBState } from 'src/ts/stores.svelte'
import { setAssistantReadsAppData } from 'src/ts/process/utility/assistants/assistantStore'
import { clearConversationGrants, conversationGrantsOf, recordConversationGrant } from 'src/ts/process/mcp/appdata/appDataSessionGrants'
import { freshEntry, type PreviousEncoding } from 'src/ts/storage/store2/codec'
import { createFastForward, type FastForwardFrame } from 'src/ts/storage/store2/fastForward'
import { defaultKeyEnv } from 'src/ts/storage/store2/format'
import { fakeLists } from './codecFixtures'
import { chars, parsedKey, until } from './lineFixtures'
import { bootB, ffSetup, ffTeardown, ffWorld, mergeWorld, peerCommits, resolver, signal, takenBy, useFfHost } from './ffFixtures'

/**
 * A fast-forward that lands a peer's assistant list ends the conversation-long read grants of every assistant the new list no
 * longer holds as readable and reading. Every row runs the real save loop over a line-seeded store (or `createFastForward().run`
 * with no apply override), with assistant records shaped like the store's own (`v`, `id`, `presetId`, `name`, `readsAppData`).
 * R = regression reproducer (the hook is absent on the base), C = compatibility guard, D = diagnostic.
 */

let hostHandle: ReturnType<typeof ffSetup>

beforeEach(() => {
    hostHandle = ffSetup()
})

afterEach(() => {
    clearConversationGrants('c1')
    clearConversationGrants('c2')
    ffTeardown()
})

const record = (id: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({ v: 1, id, presetId: 'p1', name: `Assistant ${id}`, readsAppData: true, ...extra })

function assistantsOf(db: Database): Array<Record<string, unknown>> {
    return (db as unknown as { utilityAssistants?: Array<Record<string, unknown>> }).utilityAssistants ?? []
}

function setAssistants(db: Database, list: Array<Record<string, unknown>>): void {
    ;(db as unknown as { utilityAssistants: Array<Record<string, unknown>> }).utilityAssistants = list
}

/** A page reading X (and Y) with a grant recorded for X in c1 and for Y in c2. */
async function world() {
    const w = await mergeWorld({ before: async (page) => { await page.commitEdit((db) => { setAssistants(db, [record('X'), record('Y')]) }) } })
    recordConversationGrant('c1', 'X', 'cha-1', '')
    recordConversationGrant('c2', 'Y', 'cha-2', '')
    return w
}

describe('a landed fast-forward of the assistant list', () => {
    test('R1 reading turned off for X ends X\'s grants and keeps Y\'s, and turning it on again does not revive them', async () => {
        const w = await world()
        await peerCommits(w, (db) => { setAssistants(db, [record('X', { readsAppData: false }), record('Y')]) })
        await takenBy(w.b, w.memory)
        expect(conversationGrantsOf('c1', 'X', '').size).toBe(0)
        expect(conversationGrantsOf('c2', 'Y', '')).toEqual(new Set(['cha-2']))
        await peerCommits(w, (db) => { setAssistants(db, [record('X'), record('Y')]) })
        await takenBy(w.b, w.memory)
        expect(assistantsOf(w.b.db)[0].readsAppData).toBe(true)
        expect(conversationGrantsOf('c1', 'X', '').size).toBe(0)
    })

    test('R2 X removed from the list ends X\'s grants', async () => {
        const w = await world()
        await peerCommits(w, (db) => { setAssistants(db, [record('Y')]) })
        await takenBy(w.b, w.memory)
        expect(conversationGrantsOf('c1', 'X', '').size).toBe(0)
        expect(conversationGrantsOf('c2', 'Y', '').size).toBe(1)
    })

    test.each([
        ['an unreadable record', { v: 99 }],
        ['readsAppData missing', { readsAppData: undefined }],
        ['readsAppData the string yes', { readsAppData: 'yes' }],
        ['readsAppData the number one', { readsAppData: 1 }],
    ])('R3 %s ends X\'s grants', async (_label, extra) => {
        const w = await world()
        await peerCommits(w, (db) => { setAssistants(db, [record('X', extra), record('Y')]) })
        await takenBy(w.b, w.memory)
        expect(conversationGrantsOf('c1', 'X', '').size).toBe(0)
        expect(conversationGrantsOf('c2', 'Y', '').size).toBe(1)
    })

    test('R4 a conflict on the list answered theirs ends X\'s grants', async () => {
        const w = await world()
        const answers = resolver(w, (conflict) => (conflict.id === 'config:utilityAssistants' ? 'theirs' : undefined))
        setAssistants(w.b.db, [record('X'), record('Y'), record('Z')])
        w.world.state.dirty = true
        await peerCommits(w, (db) => { setAssistants(db, [record('X', { readsAppData: false }), record('Y')]) })
        await until(() => answers.calls.length >= 1, 'the dialog', 8000)
        await takenBy(w.b, w.memory)
        expect(conversationGrantsOf('c1', 'X', '').size).toBe(0)
    })

    test('C1 a rename that keeps X reading keeps the grant, and so does a change of another setting', async () => {
        const w = await world()
        await peerCommits(w, (db) => { setAssistants(db, [record('X', { name: 'Renamed' }), record('Y')]) })
        await takenBy(w.b, w.memory)
        expect(conversationGrantsOf('c1', 'X', '')).toEqual(new Set(['cha-1']))
        await peerCommits(w, (db) => { db.zoomsize = 23 })
        await takenBy(w.b, w.memory)
        expect(conversationGrantsOf('c1', 'X', '')).toEqual(new Set(['cha-1']))
    })

    test('C2 an answer of mine keeps every grant', async () => {
        const w = await world()
        resolver(w, (conflict) => (conflict.id === 'config:utilityAssistants' ? 'mine' : undefined))
        setAssistants(w.b.db, [record('X'), record('Y'), record('Z')])
        w.world.state.dirty = true
        await peerCommits(w, (db) => { setAssistants(db, [record('X', { readsAppData: false }), record('Y')]) })
        await takenBy(w.b, w.memory)
        expect(conversationGrantsOf('c1', 'X', '')).toEqual(new Set(['cha-1']))
    })

    /** Both lists of the peer turning X off and on again, made by the real setter on a scratch page before this page records any grant. */
    function offThenOn(start: Array<Record<string, unknown>>): { off: Array<Record<string, unknown>>, on: Array<Record<string, unknown>> } {
        const held = DBState.db
        try {
            DBState.db = { utilityAssistants: structuredClone(start) } as unknown as Database
            setAssistantReadsAppData('X', false)
            const off = structuredClone(assistantsOf(DBState.db))
            setAssistantReadsAppData('X', true)
            return { off, on: structuredClone(assistantsOf(DBState.db)) }
        } finally {
            DBState.db = held
        }
    }

    test('R1 reading turned off and on again before this page hears either ends the grant, and Y keeps its own', async () => {
        const lists = offThenOn([record('X'), record('Y')])
        const w = await world()
        const before = w.run.mock.calls.length
        await w.page.commitEdit((db) => { setAssistants(db, lists.off) })
        await w.page.commitEdit((db) => { setAssistants(db, lists.on) })
        signal(w.world)
        await until(() => w.run.mock.calls.length > before, 'the fast-forward run', 8000)
        await takenBy(w.b, w.memory)
        expect(assistantsOf(w.b.db)[0].readsAppData).toBe(true)
        expect(conversationGrantsOf('c1', 'X', '').size).toBe(0)
        expect(conversationGrantsOf('c2', 'Y', '')).toEqual(new Set(['cha-2']))
    })

    test('R2 the same with another list edit (a rename of Y) in the same pass', async () => {
        const lists = offThenOn([record('X'), record('Y')])
        const w = await world()
        const before = w.run.mock.calls.length
        await w.page.commitEdit((db) => { setAssistants(db, lists.off) })
        await w.page.commitEdit((db) => { setAssistants(db, lists.on.map((entry) => (entry.id === 'Y' ? { ...entry, name: 'Renamed' } : entry))) })
        signal(w.world)
        await until(() => w.run.mock.calls.length > before, 'the fast-forward run', 8000)
        await takenBy(w.b, w.memory)
        expect(assistantsOf(w.b.db)[1].name).toBe('Renamed')
        expect(conversationGrantsOf('c1', 'X', '').size).toBe(0)
        expect(conversationGrantsOf('c2', 'Y', '')).toEqual(new Set(['cha-2']))
    })

    test('R13 turning reading on over an older build\'s off (token kept by spread) still changes the epoch and ends the grant', async () => {
        const w0 = await mergeWorld({ before: async (page) => { await page.commitEdit((db) => { setAssistants(db, [record('X', { readsEpoch: 'older' }), record('Y')]) }) } })
        const olderOff = [record('X', { readsAppData: false, readsEpoch: 'older' }), record('Y')]
        const held = DBState.db
        let on: Array<Record<string, unknown>>
        try {
            DBState.db = { utilityAssistants: structuredClone(olderOff) } as unknown as Database
            setAssistantReadsAppData('X', true)
            on = structuredClone(assistantsOf(DBState.db))
        } finally {
            DBState.db = held
        }
        recordConversationGrant('c1', 'X', 'cha-1', 'older')
        const before = w0.run.mock.calls.length
        await w0.page.commitEdit((db) => { setAssistants(db, olderOff) })
        await w0.page.commitEdit((db) => { setAssistants(db, on) })
        signal(w0.world)
        await until(() => w0.run.mock.calls.length > before, 'the fast-forward run', 8000)
        await takenBy(w0.b, w0.memory)
        expect(assistantsOf(w0.b.db)[0].readsAppData).toBe(true)
        expect(conversationGrantsOf('c1', 'X', 'older').size).toBe(0)
    })

    test('R14 a landed epoch that is not a string ends the grant', async () => {
        const w = await world()
        await peerCommits(w, (db) => { setAssistants(db, [record('X', { readsEpoch: 5 }), record('Y')]) })
        await takenBy(w.b, w.memory)
        expect(conversationGrantsOf('c1', 'X', '').size).toBe(0)
        expect(conversationGrantsOf('c2', 'Y', '')).toEqual(new Set(['cha-2']))
    })

    test('G1 a legacy record with no epoch keeps a grant made under the empty epoch across an unrelated pass (compatibility guard)', async () => {
        const w = await world()
        await peerCommits(w, (db) => { db.zoomsize = 31 })
        await takenBy(w.b, w.memory)
        expect(conversationGrantsOf('c1', 'X', '')).toEqual(new Set(['cha-1']))
    })
})

describe('a fast-forward that does not land', () => {
    useFfHost('state')

    test('C3 an oracle trip parks the pass, restores the list and keeps the grant', async () => {
        const { memory, page } = await ffWorld()
        await page.commitEdit((db) => { setAssistants(db, [record('X')]) })
        const b = await bootB(memory)
        recordConversationGrant('c1', 'X', 'cha-1', '')
        hostHandle.host.state.inUse.add(String((chars(b.db)[3] as unknown as { chaId: string }).chaId))
        hostHandle.host.state.selected = 3
        const frame = async (): Promise<FastForwardFrame> => ({
            read: await memory.readCommit(),
            key: await parsedKey(memory),
            baseKey: b.context.encoder.manifestKey,
            encoder: b.context.encoder,
            port: { getDatabase: () => b.db, now: () => Date.now() },
            snapshot: null,
        })
        let detection: PreviousEncoding | null = null
        const fastForward = createFastForward({
            backend: memory, kind: 'node', lists: fakeLists, env: defaultKeyEnv,
            freshEntry: (slot, options) => {
                detection ??= options.previous
                return options.previous === detection ? freshEntry(slot, options) : 'unknown'
            },
        })
        await page.commitEdit((db) => {
            setAssistants(db, [record('X', { readsAppData: false })])
            chars(db)[3].personality = 'peer card'
        })
        expect(await fastForward.run(await frame())).toEqual({ kind: 'park', reason: 'oracle' })
        expect(assistantsOf(b.db)[0].readsAppData).toBe(true)
        expect(conversationGrantsOf('c1', 'X', '')).toEqual(new Set(['cha-1']))
    })

    test('R3 the off parks at the oracle, then the on lands in a later pass: the landed epoch differs from the grant\'s, so the grant ends', async () => {
        const { memory, page } = await ffWorld()
        await page.commitEdit((db) => { setAssistants(db, [record('X')]) })
        const b = await bootB(memory)
        hostHandle.host.state.inUse.add(String((chars(b.db)[3] as unknown as { chaId: string }).chaId))
        hostHandle.host.state.selected = 3
        const frame = async (): Promise<FastForwardFrame> => ({
            read: await memory.readCommit(),
            key: await parsedKey(memory),
            baseKey: b.context.encoder.manifestKey,
            encoder: b.context.encoder,
            port: { getDatabase: () => b.db, now: () => Date.now() },
            snapshot: null,
        })
        let detection: PreviousEncoding | null = null
        const parking = createFastForward({
            backend: memory, kind: 'node', lists: fakeLists, env: defaultKeyEnv,
            freshEntry: (slot, options) => {
                detection ??= options.previous
                return options.previous === detection ? freshEntry(slot, options) : 'unknown'
            },
        })
        const held = DBState.db
        let on: Array<Record<string, unknown>>
        try {
            DBState.db = { utilityAssistants: [record('X')] } as unknown as Database
            setAssistantReadsAppData('X', false)
            setAssistantReadsAppData('X', true)
            on = structuredClone(assistantsOf(DBState.db))
        } finally {
            DBState.db = held
        }
        recordConversationGrant('c1', 'X', 'cha-1', '')
        await page.commitEdit((db) => {
            setAssistants(db, [record('X', { readsAppData: false })])
            chars(db)[3].personality = 'peer card'
        })
        expect(await parking.run(await frame())).toEqual({ kind: 'park', reason: 'oracle' })
        await page.commitEdit((db) => { setAssistants(db, on) })
        hostHandle.host.state.inUse.clear()
        const landing = createFastForward({ backend: memory, kind: 'node', lists: fakeLists, env: defaultKeyEnv })
        const outcome = await landing.run(await frame())
        expect(outcome.kind).toBe('applied')
        expect(assistantsOf(b.db)[0].readsAppData).toBe(true)
        expect(conversationGrantsOf('c1', 'X', '').size).toBe(0)
    })
})
