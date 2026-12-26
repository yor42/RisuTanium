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
import { registerAppDataRun, stillAllowed } from 'src/ts/process/mcp/appdata/appDataRun'
import type { ToolLoopState } from 'src/ts/process/request/toolLoop'
import { readsEndedByPeer, resetPeerReadsForTests } from 'src/ts/process/mcp/appdata/appDataPeerReads'
import { freshEntry, type PreviousEncoding } from 'src/ts/storage/store2/codec'
import { createFastForward, type FastForwardFrame } from 'src/ts/storage/store2/fastForward'
import { defaultKeyEnv } from 'src/ts/storage/store2/format'
import { fakeLists } from './codecFixtures'
import { chars, parsedKey, until } from './lineFixtures'
import { bootB, ffSetup, ffTeardown, ffWorld, mergeWorld, peerCommits, resolver, signal, sleepMs, takenBy, useFfHost } from './ffFixtures'

/**
 * A fast-forward that lands a peer's assistant list ends the conversation-long read grants of every assistant the new list no
 * longer holds as readable and reading. Every row runs the real save loop over a line-seeded store (or `createFastForward().run`
 * with no apply override), with assistant records shaped like the store's own (`v`, `id`, `presetId`, `name`, `readsAppData`).
 * An "off" that does not land yet (it waits behind a deferral, sits in an open conflict or its pass parks) ends that assistant's
 * permissions and its running reply's reads too.
 * R = regression reproducer (the hook is absent on the base), C = compatibility guard, D = diagnostic, F = a peer change that has
 * not landed, reproducers and guards alike.
 */

let hostHandle: ReturnType<typeof ffSetup>

beforeEach(() => {
    hostHandle = ffSetup()
    resetPeerReadsForTests()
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

/** Both lists of the peer turning X off and on again, made by the real setter on a scratch page before this page records any grant. */
function offThenOnLists(start: Array<Record<string, unknown>>): { off: Array<Record<string, unknown>>, on: Array<Record<string, unknown>> } {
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

    test('R1 reading turned off and on again before this page hears either ends the grant, and Y keeps its own', async () => {
        const lists = offThenOnLists([record('X'), record('Y')])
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
        const lists = offThenOnLists([record('X'), record('Y')])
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

    test('F4 an oracle trip parks the pass and restores the list, and the off still ends the permission', async () => {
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
        expect(conversationGrantsOf('c1', 'X', '').size).toBe(0)
    })

    test('F4b a plugin storage change in the same commit parks at the prepare, and the off still ends the permission', async () => {
        const { memory, page } = await ffWorld()
        await page.commitEdit((db) => { setAssistants(db, [record('X')]) })
        const b = await bootB(memory)
        recordConversationGrant('c1', 'X', 'cha-1', '')
        await page.commitEdit((db) => {
            setAssistants(db, [record('X', { readsAppData: false })])
            db.pluginCustomStorage = { added: 'by the peer' }
        })
        const fastForward = createFastForward({ backend: memory, kind: 'node', lists: fakeLists, env: defaultKeyEnv })
        const outcome = await fastForward.run({
            read: await memory.readCommit(),
            key: await parsedKey(memory),
            baseKey: b.context.encoder.manifestKey,
            encoder: b.context.encoder,
            port: { getDatabase: () => b.db, now: () => Date.now() },
            snapshot: null,
        })
        expect(outcome).toEqual({ kind: 'park', reason: 'prepare' })
        expect(conversationGrantsOf('c1', 'X', '').size).toBe(0)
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

/** A run of assistant X registered as the run owner does it, with a check that never says no of itself. */
function registerXRun(readsEpoch = ''): ToolLoopState {
    const loop = {} as ToolLoopState
    registerAppDataRun(loop, { target: null, allowed: () => true, grantKey: { conversationId: 'c1', assistantId: 'X', readsEpoch } })
    return loop
}

const personaSwitch = (db: object): void => {
    Reflect.set(db, 'personas', [{ name: 'A', note: '' }, { name: 'B', note: '' }])
    Reflect.set(db, 'selectedPersona', 1)
}

/** A page whose send runs, so a peer's persona switch waits for it. */
async function sendingAssistantsWorld() {
    const w = await world()
    hostHandle.host.state.sending = true
    return w
}

describe('a peer off that still waits here', () => {
    test('F1 one commit turns X off and switches the persona while a send runs: X\'s permission ends and its run is refused before the send ends', async () => {
        const w = await sendingAssistantsWorld()
        const run = registerXRun()
        await w.page.commitEdit((db) => {
            setAssistants(db, [record('X', { readsAppData: false }), record('Y')])
            personaSwitch(db)
        })
        signal(w.world)
        await sleepMs(800)
        expect(Reflect.get(w.b.db, 'selectedPersona')).not.toBe(1)
        expect(conversationGrantsOf('c1', 'X', '').size).toBe(0)
        expect(stillAllowed(run)).toBe(false)
        expect(conversationGrantsOf('c2', 'Y', '')).toEqual(new Set(['cha-2']))
    })

    test('F2 the persona switch waits first, then X\'s off is committed: the permission ends while the page still waits', async () => {
        const w = await sendingAssistantsWorld()
        const run = registerXRun()
        await w.page.commitEdit(personaSwitch)
        signal(w.world)
        await sleepMs(600)
        expect(conversationGrantsOf('c1', 'X', '')).toEqual(new Set(['cha-1']))
        await w.page.commitEdit((db) => { setAssistants(db, [record('X', { readsAppData: false }), record('Y')]) })
        signal(w.world)
        await sleepMs(800)
        expect(Reflect.get(w.b.db, 'selectedPersona')).not.toBe(1)
        expect(conversationGrantsOf('c1', 'X', '').size).toBe(0)
        expect(stillAllowed(run)).toBe(false)
    })

    test('F7 the peer turns reading on again during the wait: still ended, and after it lands the new epoch holds no permission', async () => {
        const lists = offThenOnLists([record('X'), record('Y')])
        const w = await sendingAssistantsWorld()
        const run = registerXRun()
        await w.page.commitEdit(personaSwitch)
        signal(w.world)
        await sleepMs(600)
        await w.page.commitEdit((db) => { setAssistants(db, lists.off) })
        await w.page.commitEdit((db) => { setAssistants(db, lists.on) })
        signal(w.world)
        await sleepMs(800)
        expect(Reflect.get(w.b.db, 'selectedPersona')).not.toBe(1)
        expect(conversationGrantsOf('c1', 'X', '').size).toBe(0)
        expect(stillAllowed(run)).toBe(false)
        hostHandle.host.state.sending = false
        await takenBy(w.b, w.memory)
        const epoch = String(assistantsOf(w.b.db)[0].readsEpoch)
        expect(assistantsOf(w.b.db)[0].readsAppData).toBe(true)
        expect(conversationGrantsOf('c1', 'X', epoch).size).toBe(0)
    })

    test('F5 during a wait, a peer rename of X and a change of another setting end nothing', async () => {
        const w = await sendingAssistantsWorld()
        const run = registerXRun()
        await w.page.commitEdit(personaSwitch)
        signal(w.world)
        await sleepMs(600)
        await w.page.commitEdit((db) => {
            setAssistants(db, [record('X', { name: 'Renamed' }), record('Y')])
            db.zoomsize = 23
        })
        signal(w.world)
        await sleepMs(800)
        expect(Reflect.get(w.b.db, 'selectedPersona')).not.toBe(1)
        expect(conversationGrantsOf('c1', 'X', '')).toEqual(new Set(['cha-1']))
        expect(stillAllowed(run)).toBe(true)
    })

    test('F6 this page\'s own unsaved "on" of X, with an unrelated peer change that waits, ends nothing', async () => {
        const w = await sendingAssistantsWorld()
        const held = DBState.db
        try {
            DBState.db = w.b.db
            setAssistantReadsAppData('X', false)
            setAssistantReadsAppData('X', true)
        } finally {
            DBState.db = held
        }
        const epoch = String(assistantsOf(w.b.db)[0].readsEpoch)
        recordConversationGrant('c1', 'X', 'cha-1', epoch)
        const run = registerXRun(epoch)
        await w.page.commitEdit(personaSwitch)
        signal(w.world)
        await sleepMs(800)
        expect(Reflect.get(w.b.db, 'selectedPersona')).not.toBe(1)
        expect(conversationGrantsOf('c1', 'X', epoch)).toEqual(new Set(['cha-1']))
        expect(stillAllowed(run)).toBe(true)
        expect(readsEndedByPeer('X', epoch)).toBe(false)
    })

    test('F8 after mine is saved, a new permission under the same epoch counts and a new run is allowed', async () => {
        const w = await world()
        const answers = resolver(w, (conflict) => (conflict.id === 'config:utilityAssistants' ? 'mine' : undefined))
        setAssistants(w.b.db, [record('X'), record('Y'), record('Z')])
        w.world.state.dirty = true
        await peerCommits(w, (db) => { setAssistants(db, [record('X', { readsAppData: false }), record('Y')]) })
        await until(() => answers.calls.length >= 1, 'the dialog', 8000)
        await takenBy(w.b, w.memory)
        recordConversationGrant('c1', 'X', 'cha-3', '')
        const run = {} as ToolLoopState
        registerAppDataRun(run, { target: null, allowed: () => !readsEndedByPeer('X', ''), grantKey: { conversationId: 'c1', assistantId: 'X', readsEpoch: '' } })
        expect(stillAllowed(run)).toBe(true)
        expect(conversationGrantsOf('c1', 'X', '')).toEqual(new Set(['cha-3']))
    })

    test('F3 the off sits in an open conflict: the permission ends before the answer, and mine does not bring it back', async () => {
        const w = await world()
        const answers = resolver(w, (conflict) => (conflict.id === 'config:utilityAssistants' ? 'mine' : undefined), { held: true })
        const run = registerXRun()
        setAssistants(w.b.db, [record('X'), record('Y'), record('Z')])
        w.world.state.dirty = true
        await peerCommits(w, (db) => { setAssistants(db, [record('X', { readsAppData: false }), record('Y')]) })
        await until(() => answers.calls.length >= 1, 'the dialog', 8000)
        expect(conversationGrantsOf('c1', 'X', '').size).toBe(0)
        expect(stillAllowed(run)).toBe(false)
        answers.release()
        await takenBy(w.b, w.memory)
        expect(assistantsOf(w.b.db)[0].readsAppData).toBe(true)
        expect(conversationGrantsOf('c1', 'X', '').size).toBe(0)
        expect(stillAllowed(run)).toBe(false)
    })
})
