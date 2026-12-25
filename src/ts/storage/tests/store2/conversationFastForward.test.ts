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
import { previousFrom, storedEntryOf, type EncodedTree, type PreviousEncoding } from 'src/ts/storage/store2/codec'
import { applyVerified, runAfter } from 'src/ts/storage/store2/fastForward/apply'
import { createGuardB } from 'src/ts/storage/store2/fastForward/guard'
import { keyOfRef, readUnit, UNIT_TYPE, type ConversationPage, type Manifest } from 'src/ts/storage/store2/format'
import { previousOfTree } from 'src/ts/storage/store2/previousOfTree'
import { mulberry32, storeOf, unitOf, type Obj } from './codecFixtures'
import { conversation, turn } from './conversationFixtures'
import {
    appendTurn, attempt, attemptReading, bigTurn, commit, conv, conversationHostState, dbAt, dupWorld, editTurn, encodeOver, ffSetup, ffTeardown, find, heldWorld, idsOf, insertAfter, leanTarget, listOf,
    mergeWorld, oldAt, OPS, P, parkReason, peerCommits, peerEditsY, peerRebootEdits, planOver, remove, repaged, retitle, sameList, savedOf, seedChain, sleepMs, sourceOf,
    takeHead, turnsOf, scheduledImporter, conversationWaitsOf, expectConversationOracle, mineBeforeOf,
    type Attempt, type AttemptOptions, type Chain, type ConversationHostState, type ScheduledImport,
} from './ffFixtures'
import type { ConflictAnswers, ConflictChoice, ConflictRecord } from 'src/ts/storage/store2/fastForward'
import type { ConversationSubject } from 'src/ts/storage/store2/fastForward/records'
import { findSideChatIn } from 'src/ts/process/utility/conversations/sideChat'
import type { Conversation } from 'src/ts/process/utility/conversations/conversationModel'
import { worstCaseEntry } from 'src/ts/storage/store2/codec/conversations'
import { canonicalJson } from 'src/ts/storage/store2/format/canonicalJson'
import { utf8Length } from 'src/ts/storage/store2/codec/normalize'
import { parsedKey } from './lineFixtures'
/**
 * The fast-forward over a peer's change to the saved Utility conversations (#2571 S2): take a change this page did not
 * make to the same conversation, park the rest. Peer trees come from the real encoder (`encodeScoped` over the earlier
 * tree), with two entries per page so a change re-flows the later pages; the read side is the lean source of
 * `leanTarget` (the changed units and every page, never a unit the old encoding holds).
 */

let hostHandle: ReturnType<typeof ffSetup>

beforeEach(() => {
    hostHandle = ffSetup()
})

afterEach(() => {
    ffTeardown()
})

// ---- the take ----

describe('R1-R4 a peer change to a conversation this page did not change is taken', () => {
    test('R1 an append to A: ready, B and the kept objects are the same references, the next plan is unchanged', async () => {
        const chain = seedChain([conv('A'), conv('B')])
        const db = dbAt(chain)
        const old = oldAt(chain)
        const [keptA, keptB] = listOf(db)
        expect((await planOver(db, old, P)).unchanged).toBe(true)
        await commit(chain, list => appendTurn(list, 'A'))
        const mine = await mineBeforeOf(db, old, P)
        const run = takeHead(chain, db, old)
        await expectConversationOracle(chain, run, mine)
        const list = listOf(db)
        expect(list).toHaveLength(2)
        expect(list[1]).toBe(keptB)
        expect(list[0]).not.toBe(keptA)
        expect(turnsOf(list[0])).toHaveLength(3)
        expect(sameList(list, savedOf(chain))).toBe(true)
        expect(run.state?.events).toEqual(['taken:A'])
        expect((await planOver(db, run.next, P)).unchanged).toBe(true)
    })

    test('R2 a taken id that is not last keeps the peer\'s position, an added one lands where the peer put it', async () => {
        const chain = seedChain([conv('A'), conv('B'), conv('C')])
        const db = dbAt(chain)
        const old = oldAt(chain)
        const [keptA, , keptC] = listOf(db)
        await commit(chain, (list) => {
            editTurn(list, 'B', 'peer edit of B')
            insertAfter(list, 'A', conv('N'))
        })
        const mine = await mineBeforeOf(db, old, P)
        const run = takeHead(chain, db, old)
        await expectConversationOracle(chain, run, mine)
        const list = listOf(db)
        expect(idsOf(db)).toEqual(['A', 'N', 'B', 'C'])
        expect(list[0]).toBe(keptA)
        expect(list[3]).toBe(keptC)
        expect(turnsOf(list[2])[1].content).toBe('peer edit of B')
        expect([...(run.state?.events ?? [])].sort()).toEqual(['taken:B', 'taken:N'])
        expect((await planOver(db, run.next, P)).unchanged).toBe(true)
    })

    test('R3 a peer removal of an unchanged conversation is dropped, and the guard names every identity of it', async () => {
        const chain = seedChain([conv('A'), conv('B'), conv('C')])
        const db = dbAt(chain)
        const stale = dbAt(chain)
        const old = oldAt(chain)
        await commit(chain, list => remove(list, 'B'))
        const run = takeHead(chain, db, old)
        expect(idsOf(db)).toEqual(['A', 'C'])
        expect(run.state?.events).toEqual(['dropped:B'])
        expect(run.next.units.has('uc:B')).toBe(false)
        expect(run.next.units.has('uct:B:0')).toBe(false)
        const guard = run.prepared.kind === 'ready' ? run.prepared.guard : []
        expect(guard.map(entry => entry.kind === 'unit' ? entry.identity : entry.path).sort()).toEqual(['uc:B', 'uct:B:0'])
        for (const entry of guard) {
            expect(entry.kind === 'unit' ? entry.digest : '').toBe(old.units.get(entry.kind === 'unit' ? entry.identity : '')?.digest)
        }
        // A page that still holds B writes its units again with the digests the guard armed: a revert.
        const armed = createGuardB(() => 0)
        armed.arm(guard)
        const revert = await planOver(stale, run.next, P)
        expect(armed.check(revert.written, () => undefined)).not.toBeNull()
        expect(armed.check((await planOver(db, run.next, P)).written, () => undefined)).toBeNull()
    })

    test('R4 this page changed B, the peer changed A: A is taken, B is mine, the guard stays silent on the next plan', async () => {
        const chain = seedChain([conv('A'), conv('B')])
        const db = dbAt(chain)
        const stale = dbAt(chain)
        const old = oldAt(chain)
        editTurn(listOf(db), 'B', 'my edit of B')
        const keptB = listOf(db)[1]
        await commit(chain, list => editTurn(list, 'A', 'peer edit of A'))
        const mine = await mineBeforeOf(db, old, P)
        const run = takeHead(chain, db, old)
        await expectConversationOracle(chain, run, mine)
        const list = listOf(db)
        expect(list[1]).toBe(keptB)
        expect(turnsOf(list[1])[1].content).toBe('my edit of B')
        expect(turnsOf(list[0])[1].content).toBe('peer edit of A')
        const guard = run.prepared.kind === 'ready' ? run.prepared.guard : []
        expect(guard.length).toBeGreaterThan(0)
        const armed = createGuardB(() => 0)
        armed.arm(guard)
        const plan = await planOver(db, run.next, P)
        expect(plan.unchanged).toBe(false)
        expect(plan.written.has('uct:B:0')).toBe(true)
        expect(armed.check(plan.written, () => undefined)).toBeNull()
        expect(armed.check((await planOver(stale, run.next, P)).written, () => undefined)).not.toBeNull()
    })
})

describe('R7 the hooks run once the steps verified', () => {
    test('R7 dropped ids first, then taken ids, and only the ids that changed; a park calls none', async () => {
        const chain = seedChain([conv('A'), conv('B'), conv('C')])
        const db = dbAt(chain)
        const old = oldAt(chain)
        await commit(chain, (list) => {
            remove(list, 'B')
            editTurn(list, 'C', 'peer edit of C')
        })
        const target = leanTarget(chain, old)
        const state = conversationHostState()
        const run = attempt(chain, { db, old, target, state })
        expect(run.prepared.kind).toBe('ready')
        expect(state.events).toEqual([])
        if (run.prepared.kind === 'ready') {
            expect(applyVerified(run.prepared.steps).result).toBe('applied')
            expect(state.events).toEqual([])
            runAfter(run.prepared.steps)
        }
        expect(state.events).toEqual(['dropped:B', 'taken:C'])
        const parked = conversationHostState()
        parked.busy.add('C')
        const stuck = attempt(chain, { db: dbAt(chain, 0), old, target: leanTarget(chain, old), state: parked })
        expect(parkReason(stuck)).toBe('ready')
        expect(conversationWaitsOf(stuck)).toEqual(['C'])
        expect(parked.events).toEqual([])
    })
})

describe('R10 R13 a placeholder this page holds stays out of the way of a peer change elsewhere', () => {
    test('R10 an untouched placeholder after this page\'s own commit: a peer change to Y is taken', async () => {
        const world = await heldWorld()
        await peerEditsY(world, 'peer edit of Y')
        const mine = await mineBeforeOf(world.db, world.ack, P)
        const run = takeHead(world.chain, world.db, world.ack)
        await expectConversationOracle(world.chain, run, mine)
        expect(run.state?.events).toEqual(['taken:Y'])
        const held = listOf(world.db)[0]
        expect(held.storedEntry).toBeDefined()
        expect(turnsOf(listOf(world.db)[1])[1].content).toBe('peer edit of Y')
        expect((await planOver(world.db, run.next, P)).unchanged).toBe(true)
    })

    test('R13 two peer edits of Y over a source that never holds a unit X names: both taken, X stays carried by its kept keys', async () => {
        const world = await heldWorld()
        await peerEditsY(world, 'peer edit of Y')
        const first = takeHead(world.chain, world.db, world.ack)
        await peerEditsY(world, 'second peer edit of Y')
        const second = takeHead(world.chain, world.db, first.next)
        expect(turnsOf(listOf(world.db)[1])[1].content).toBe('second peer edit of Y')
        for (const next of [first.next, second.next]) {
            for (const key of world.xKeys) {
                expect(next.units.has(`uck:${key}`), key).toBe(true)
            }
            expect(next.units.has('uc:X')).toBe(false)
            expect(next.units.has('uct:X:0')).toBe(false)
        }
        expect((await planOver(world.db, second.next, P)).unchanged).toBe(true)
    })
})

describe('R11 R12 chunk counts that change', () => {
    const big = (id: string, count: number): Obj => conversation(id, Array.from({ length: count }, (_, index) => bigTurn(id, index + 1)), { title: id })

    test('R11 a conversation that shrinks from two chunks to one: the guard holds the chunk that is gone', async () => {
        const chain = seedChain([big('A', 2), conv('B')])
        const db = dbAt(chain)
        const old = oldAt(chain)
        expect(old.units.has('uct:A:1')).toBe(true)
        await commit(chain, list => turnsOf(find(list, 'A')).pop())
        const run = takeHead(chain, db, old)
        expect(run.next.units.has('uct:A:1')).toBe(false)
        const guard = run.prepared.kind === 'ready' ? run.prepared.guard : []
        const identities = guard.flatMap(entry => entry.kind === 'unit' ? [entry.identity] : [])
        expect(identities).toContain('uct:A:1')
        expect(identities).not.toContain('uc:B')
        expect(turnsOf(listOf(db)[0])).toHaveLength(1)
    })

    test('R12 an append that adds a chunk: the next plan is unchanged', async () => {
        const chain = seedChain([big('A', 1), conv('B')])
        const db = dbAt(chain)
        const old = oldAt(chain)
        await commit(chain, list => turnsOf(find(list, 'A')).push(bigTurn('A', 2)))
        const mine = await mineBeforeOf(db, old, P)
        const run = takeHead(chain, db, old)
        await expectConversationOracle(chain, run, mine)
        expect(run.next.units.has('uct:A:1')).toBe(true)
        expect(turnsOf(listOf(db)[0])).toHaveLength(2)
        expect((await planOver(db, run.next, P)).unchanged).toBe(true)
    })
})

// ---- two pages that each add a conversation ----

describe('R14 R17 pages that add conversations while receiving settle without a commit loop', () => {
    interface Page {
        db: Database
        ack: PreviousEncoding
        ackKey: string
        idle: number
    }

    /** A committed head the pages share, and how many commits landed. */
    interface Store {
        chain: Chain
        commits: number
    }

    async function settle(store: Store, page: Page, rounds: number): Promise<string[]> {
        const log: string[] = []
        for (let round = 0; round < rounds; round++) {
            const head = store.chain.trees[store.chain.trees.length - 1]
            if (page.ackKey !== head.manifestKey) {
                const target = leanTarget(store.chain, page.ack)
                const run = attempt(store.chain, { db: page.db, old: page.ack, target })
                if (run.prepared.kind !== 'ready') {
                    log.push(`park:${parkReason(run)}`)
                    return log
                }
                expect(applyVerified(run.prepared.steps).result).toBe('applied')
                runAfter(run.prepared.steps)
                page.ack = run.next
                page.ackKey = head.manifestKey
                log.push('took')
                continue
            }
            const plan = await planOver(page.db, page.ack, P)
            if (plan.unchanged) {
                page.idle++
                log.push('idle')
                continue
            }
            const tree = await encodeOver(head, page.db, store.chain.params)
            store.chain.trees.push(tree)
            store.commits++
            page.ack = previousFrom(tree)
            page.ackKey = tree.manifestKey
            log.push('commit')
        }
        return log
    }

    async function twoPages(base: Obj[], addP: (list: Obj[]) => void, addQ: (list: Obj[]) => void) {
        const chain = seedChain(base)
        const make = (): Page => ({ db: dbAt(chain), ack: oldAt(chain), ackKey: chain.trees[0].manifestKey, idle: 0 })
        const p = make()
        const q = make()
        addP(listOf(p.db))
        addQ(listOf(q.db))
        const store: Store = { chain, commits: 0 }
        return { store, p, q }
    }

    test('R14 Q adds M unsaved, P adds N and commits first: Q commits [A,M,N] once, P takes it and stays idle', async () => {
        const { store, p, q } = await twoPages([conv('A')], list => list.push(conv('N')), list => list.push(conv('M')))
        expect(await settle(store, p, 1)).toEqual(['commit'])
        expect(await settle(store, q, 3)).toEqual(['took', 'commit', 'idle'])
        expect(await settle(store, p, 3)).toEqual(['took', 'idle', 'idle'])
        expect(idsOf(q.db)).toEqual(['A', 'M', 'N'])
        expect(idsOf(p.db)).toEqual(['A', 'M', 'N'])
        for (let tick = 0; tick < 20; tick++) {
            expect(await settle(store, p, 1)).toEqual(['idle'])
            expect(await settle(store, q, 1)).toEqual(['idle'])
        }
        expect(store.commits).toBe(2)
        expect(sameList(listOf(p.db), savedOf(store.chain))).toBe(true)
    })

    test('R17 three pages, both pages pending while receiving: two commits, both converge on one list', async () => {
        const base = ['A', 'B', 'C', 'D', 'E'].map(id => conv(id))
        const { store, p, q } = await twoPages(base, list => insertAfter(list, 'B', conv('PA')), list => insertAfter(list, 'D', conv('QA')))
        expect(store.chain.trees[0].manifest.fixed.utilityConversations).toHaveLength(3)
        expect(await settle(store, p, 1)).toEqual(['commit'])
        expect(await settle(store, q, 3)).toEqual(['took', 'commit', 'idle'])
        expect(await settle(store, p, 2)).toEqual(['took', 'idle'])
        expect(idsOf(p.db)).toEqual(['A', 'B', 'PA', 'C', 'D', 'QA', 'E'])
        expect(idsOf(q.db)).toEqual(idsOf(p.db))
        expect(store.commits).toBe(2)
        expect(sameList(listOf(q.db), savedOf(store.chain))).toBe(true)
    })
})

// ---- order ----

describe('R16 the merged list follows the peer\'s order, a conversation only this page added stays after its predecessor', () => {
    async function merged(base: string[], mine: (list: Obj[]) => void, peer: (list: Obj[]) => void): Promise<string[]> {
        const chain = seedChain(base.map(id => conv(id)))
        const db = dbAt(chain)
        const old = oldAt(chain)
        mine(listOf(db))
        await commit(chain, peer)
        const before = await mineBeforeOf(db, old, P)
        const run = takeHead(chain, db, old)
        await expectConversationOracle(chain, run, before)
        return idsOf(db)
    }

    test('R16 (i) mine-only after a predecessor the peer removed, ahead of the conversation the peer inserted there', async () => {
        const ids = await merged(['A', 'X', 'B'], (list) => { insertAfter(list, 'X', conv('M2')); insertAfter(list, 'X', conv('M1')) }, (list) => { remove(list, 'X'); insertAfter(list, 'A', conv('N')) })
        expect(ids).toEqual(['A', 'M1', 'M2', 'N', 'B'])
    })

    test('R16 (ii) no anchor: the head, ahead of what the peer put first', async () => {
        const ids = await merged(['A'], list => insertAfter(list, null, conv('M')), list => insertAfter(list, null, conv('N')))
        expect(ids).toEqual(['M', 'N', 'A'])
    })

    test('R16 (iii) a run of mine-only conversations stays together', async () => {
        const ids = await merged(['A', 'B'], (list) => { insertAfter(list, 'A', conv('M2')); insertAfter(list, 'A', conv('M1')) }, list => insertAfter(list, 'A', conv('N')))
        expect(ids).toEqual(['A', 'M1', 'M2', 'N', 'B'])
    })

    test('R16 (iv) a conversation this page deleted stays out when the peer adds one after it', async () => {
        const ids = await merged(['A', 'Y'], list => remove(list, 'Y'), list => insertAfter(list, 'Y', conv('N')))
        expect(ids).toEqual(['A', 'N'])
    })
})

// ---- seeded property ----

describe('R15 a seeded peer history over an unchanged page ends in the peer\'s tree with nothing to save', () => {
    test('R15 forty histories: ready, the list is the peer\'s, the next plan is unchanged', async () => {
        for (let trial = 0; trial < 40; trial++) {
            const rng = mulberry32(9000 + trial)
            const count = 2 + Math.floor(rng() * 6)
            const chain = seedChain(Array.from({ length: count }, (_, index) => conv(`c${index}`, 1 + Math.floor(rng() * 3))))
            const db = dbAt(chain)
            const old = oldAt(chain)
            const edits = 1 + Math.floor(rng() * 4)
            await commit(chain, (list) => {
                for (let edit = 0; edit < edits; edit++) {
                    OPS.apply(list, rng, `${trial}-${edit}`)
                }
            })
            const mine = await mineBeforeOf(db, old, P)
            const run = takeHead(chain, db, old)
            await expectConversationOracle(chain, run, mine)
            expect(sameList(listOf(db), savedOf(chain)), `trial ${trial}`).toBe(true)
            expect((await planOver(db, run.next, P)).unchanged, `trial ${trial}`).toBe(true)
        }
    })
})

// ---- guards: every park row ----

describe('G the rows that park', () => {
    async function parked(prepare: (chain: Chain, db: Database, old: PreviousEncoding) => Promise<Attempt> | Attempt, base = ['A', 'B']): Promise<string> {
        const chain = seedChain(base.map(id => conv(id)))
        const db = dbAt(chain)
        const old = oldAt(chain)
        return parkReason(await prepare(chain, db, old))
    }

    test('G1 both pages changed A: parks, nothing is written', async () => {
        const chain = seedChain([conv('A'), conv('B')])
        const db = dbAt(chain)
        const old = oldAt(chain)
        editTurn(listOf(db), 'A', 'mine')
        const before = JSON.stringify(listOf(db))
        await commit(chain, list => editTurn(list, 'A', 'theirs'))
        const run = attempt(chain, { db, old, target: leanTarget(chain, old) })
        expect(parkReason(run)).toBe('conversations')
        expect(JSON.stringify(listOf(db))).toBe(before)
    })


    test('G6 both pages created C: parks', async () => {
        const reason = await parked(async (chain, db, old) => {
            listOf(db).push(conv('C', 2, { title: 'mine' }))
            await commit(chain, list => list.push(conv('C', 3, { title: 'theirs' })))
            return attempt(chain, { db, old, target: leanTarget(chain, old) })
        })
        expect(reason).toBe('conversations')
    })

    test('G12 both pages imported the same conversations: they converge to the peer\'s copies', async () => {
        const chain = seedChain([conv('A')])
        const db = dbAt(chain)
        const old = oldAt(chain)
        listOf(db).push(conv('I1'), conv('I2'))
        await commit(chain, list => list.push(conv('I1'), conv('I2')))
        const run = takeHead(chain, db, old)
        expect(run.state?.events).toEqual(['taken:I1', 'taken:I2'])
        expect(sameList(listOf(db), savedOf(chain))).toBe(true)
        expect((await planOver(db, run.next, P)).unchanged).toBe(true)
    })

    test('G3a the peer changed a conversation this page holds as a placeholder: parks', async () => {
        const world = await heldWorld()
        // The peer's X has a new record: its entry no longer is the held one.
        await peerRebootEdits(world.chain, list => retitle(list, 'X', 'peer title of X'))
        expect(parkReason(attempt(world.chain, { db: world.db, old: world.ack, target: leanTarget(world.chain, world.ack) }))).toBe('conversations')
    })

    test('G3b the peer removed a conversation this page holds as a placeholder: parks, before and after this page\'s own commit', async () => {
        const world = await heldWorld()
        await commit(world.chain, list => remove(list, 'X'), dbAt(world.chain, undefined, world.held))
        expect(parkReason(attempt(world.chain, { db: world.db, old: world.ack, target: leanTarget(world.chain, world.ack) }))).toBe('conversations')
        const chain = seedChain([conv('X'), conv('Y')])
        const held = new Set([unitOf(chain.trees[0], 'uct:X:0').key])
        const db = dbAt(chain, 0, held)
        const old = oldAt(chain)
        await commit(chain, list => remove(list, 'X'))
        expect(parkReason(attempt(chain, { db, old, target: leanTarget(chain, old) }))).toBe('conversations')
    })

    test('G3d a placeholder with a readable twin of the same id that the peer touched: parks', async () => {
        const chain = seedChain([conv('A'), conv('B')])
        const db = dbAt(chain)
        const old = oldAt(chain)
        await commit(chain, list => editTurn(list, 'A', 'peer edit'))
        const target = leanTarget(chain, old)
        const page = readUnit(storeOf(...chain.trees).get(unitOf(chain.trees[1], 'ucp:0').key) ?? new Uint8Array(), UNIT_TYPE.utilityConversationPage)
        const entry = page.status === 'ok' ? (page.value.body as ConversationPage).conversations[0] : undefined
        expect(entry?.id).toBe('A')
        listOf(db).push({ id: 'A', storedEntry: storedEntryOf(entry as NonNullable<typeof entry>), cause: 'duplicate' })
        expect(parkReason(attempt(chain, { db, old, target }))).toBe('conversations')
    })

    test('G4 a unit of the conversation has no digest in the old encoding and the peer changed it: parks', async () => {
        const chain = seedChain([conv('A'), conv('B')])
        const first = chain.trees[0]
        const chunkKey = unitOf(first, 'uct:A:0').key
        const old = previousOfTree({ manifestKey: first.manifestKey, manifest: first.manifest, source: { get: key => key === chunkKey ? undefined : sourceOf(chain).get(key) } })
        expect(old.units.get('uct:A:0')?.digest).toBeUndefined()
        const db = dbAt(chain)
        await commit(chain, list => editTurn(list, 'A', 'peer edit'))
        expect(parkReason(attempt(chain, { db, old, target: leanTarget(chain, old) }))).toBe('conversations')
    })

    test('G4 a unit without a digest also parks a removal this page already made itself', async () => {
        const chain = seedChain([conv('A'), conv('B')])
        const first = chain.trees[0]
        const chunkKey = unitOf(first, 'uct:A:0').key
        const old = previousOfTree({ manifestKey: first.manifestKey, manifest: first.manifest, source: { get: key => key === chunkKey ? undefined : sourceOf(chain).get(key) } })
        const db = dbAt(chain)
        remove(listOf(db), 'A')
        await commit(chain, list => remove(list, 'A'))
        expect(parkReason(attempt(chain, { db, old, target: leanTarget(chain, old) }))).toBe('conversations')
    })

    test('G5 a peer page that names an id twice: parks', async () => {
        const chain = seedChain([conv('A'), conv('B')], {})
        const db = dbAt(chain)
        const old = oldAt(chain)
        await commit(chain, list => editTurn(list, 'B', 'peer edit'))
        const target = repaged(leanTarget(chain, old), (page) => { (page.conversations as Obj[]).push(structuredClone((page.conversations as Obj[])[0])) })
        expect(parkReason(attempt(chain, { db, old, target }))).toBe('conversations')
    })

    test('G9 a busy conversation the peer changed waits, a busy one it left alone neither waits nor parks', async () => {
        const chain = seedChain([conv('A'), conv('B')])
        const old = oldAt(chain)
        await commit(chain, list => editTurn(list, 'A', 'peer edit'))
        const busyA = conversationHostState()
        busyA.busy.add('A')
        const waiting = attempt(chain, { db: dbAt(chain, 0), old, target: leanTarget(chain, old), state: busyA })
        expect(waiting.prepared.kind).toBe('ready')
        expect(conversationWaitsOf(waiting)).toEqual(['A'])
        const busyB = conversationHostState()
        busyB.busy.add('B')
        const idle = attempt(chain, { db: dbAt(chain, 0), old, target: leanTarget(chain, old), state: busyB })
        expect(idle.prepared.kind).toBe('ready')
        expect(conversationWaitsOf(idle)).toBeNull()
    })

    test('D-R4 SD2 a peer add of an id this page tombstoned (Flow 1b): taken, the tombstone is lifted; an id it did not tombstone is a plain take', async () => {
        const chain = seedChain([conv('A')])
        const old = oldAt(chain)
        await commit(chain, list => list.push(conv('Z')))
        const db = dbAt(chain, 0)
        const state = conversationHostState()
        state.tombstoned.add('Z')
        const mine = await mineBeforeOf(db, old, P)
        const run = takeHead(chain, db, old, { state })
        await expectConversationOracle(chain, run, mine)
        expect(state.events).toEqual(['restored:Z', 'taken:Z'])
        expect(state.tombstoned.has('Z')).toBe(false)
        expect(idsOf(db)).toEqual(['A', 'Z'])
        const plain = conversationHostState()
        takeHead(chain, dbAt(chain, 0), old, { state: plain })
        expect(plain.events).toEqual(['taken:Z'])
    })

    test('G11 a host without the conversation seam parks every change to a conversation', async () => {
        const chain = seedChain([conv('A'), conv('B')])
        const old = oldAt(chain)
        await commit(chain, list => editTurn(list, 'A', 'peer edit'))
        const db = dbAt(chain, 0)
        const before = JSON.stringify(listOf(db))
        expect(parkReason(attempt(chain, { db, old, target: leanTarget(chain, old), state: null }))).toBe('conversations')
        expect(JSON.stringify(listOf(db))).toBe(before)
    })

    test('G13 a peer that wrote two entries per page: prepare without the parameter parks, with it takes', async () => {
        const chain = seedChain([conv('A'), conv('B'), conv('C')])
        const old = oldAt(chain)
        await commit(chain, list => editTurn(list, 'C', 'peer edit'))
        expect(parkReason(attempt(chain, { db: dbAt(chain, 0), old, target: leanTarget(chain, old), params: null }))).toBe('conversations')
        expect(attempt(chain, { db: dbAt(chain, 0), old, target: leanTarget(chain, old), params: P }).prepared.kind).toBe('ready')
    })

    test('G13 a page entry with a field this build does not write: parks', async () => {
        const chain = seedChain([conv('A'), conv('B')])
        const old = oldAt(chain)
        await commit(chain, list => editTurn(list, 'B', 'peer edit'))
        const target = repaged(leanTarget(chain, old), (page) => { (page.conversations as Obj[])[0].note = 'extra' })
        expect(parkReason(attempt(chain, { db: dbAt(chain, 0), old, target }))).toBe('conversations')
    })

    test('G14 a busy conversation the peer removed waits and drops nothing', async () => {
        const chain = seedChain([conv('A'), conv('B')])
        const old = oldAt(chain)
        await commit(chain, list => remove(list, 'A'))
        const state = conversationHostState()
        state.busy.add('A')
        const db = dbAt(chain, 0)
        const run = attempt(chain, { db, old, target: leanTarget(chain, old), state })
        expect(parkReason(run)).toBe('ready')
        expect(conversationWaitsOf(run)).toEqual(['A'])
        expect(state.events).toEqual([])
        expect(idsOf(db)).toEqual(['A', 'B'])
    })

    test('G15 a hook that throws does not stop the others: every dropped id first, then the taken ones', async () => {
        const chain = seedChain([conv('X'), conv('Y'), conv('Z')])
        const db = dbAt(chain)
        const old = oldAt(chain)
        await commit(chain, (list) => {
            remove(list, 'X')
            remove(list, 'Y')
            editTurn(list, 'Z', 'peer edit')
        })
        const state = conversationHostState()
        state.throwOn.add('X')
        takeHead(chain, db, old, { state })
        expect(state.events).toEqual(['dropped:X', 'dropped:Y', 'taken:Z'])
    })

    test('G16 a placeholder whose entry names the same record and one other chunk: parks', async () => {
        const world = await heldWorld()
        // The peer booted over healthy units and edited a turn of X: its record unit is the one the placeholder names, its chunk is not.
        await peerRebootEdits(world.chain, list => editTurn(list, 'X', 'peer edit of X'))
        const head = world.chain.trees[world.chain.trees.length - 1]
        const entryOf = (tree: EncodedTree, id: string) => {
            const page = readUnit(storeOf(...world.chain.trees).get(keyOfRef(tree.manifest.fixed.utilityConversations?.[0] ?? ['', 0, 0])) ?? new Uint8Array(), UNIT_TYPE.utilityConversationPage)
            return page.status === 'ok' ? (page.value.body as ConversationPage).conversations.find(entry => entry.id === id) : undefined
        }
        const heldEntry = entryOf(world.chain.trees[world.chain.trees.length - 2], 'X')
        const peerEntry = entryOf(head, 'X')
        expect(heldEntry?.record[0]).toBe(peerEntry?.record[0])
        expect(heldEntry?.chunks[0][0]).not.toBe(peerEntry?.chunks[0][0])
        expect(parkReason(attempt(world.chain, { db: world.db, old: world.ack, target: leanTarget(world.chain, world.ack) }))).toBe('conversations')
    })
})

// ---- placeholders that merge around: a duplicate-id twin and an unreadable conversation ----

describe('U a conversation this page holds as a placeholder does not stop a change elsewhere', () => {
    test('U-R1 SU1 a duplicate twin of A: the peer edits B, B is taken, the twin keeps its reference and its place', async () => {
        const { chain, db, old } = await dupWorld()
        const [keptA, twin, keptB, keptC] = listOf(db)
        await commit(chain, list => editTurn(list, 'B', 'peer edit of B'))
        const mine = await mineBeforeOf(db, old, P)
        const run = takeHead(chain, db, old)
        await expectConversationOracle(chain, run, mine)
        expect(run.state?.events).toEqual(['taken:B'])
        const list = listOf(db)
        expect(list).toHaveLength(4)
        expect(list[0]).toBe(keptA)
        expect(list[1]).toBe(twin)
        expect(list[2]).not.toBe(keptB)
        expect(turnsOf(list[2])[1].content).toBe('peer edit of B')
        expect(list[3]).toBe(keptC)
        expect(sameList(list, savedOf(chain))).toBe(true)
    })

    test('U-R3 SU1 the peer inserts N between A and its twin: the merged list follows the peer\'s order', async () => {
        const { chain, db, old } = await dupWorld()
        const twin = listOf(db)[1]
        await commit(chain, list => insertAfter(list, 'A', conv('N')))
        const mine = await mineBeforeOf(db, old, P)
        const run = takeHead(chain, db, old)
        await expectConversationOracle(chain, run, mine)
        expect(idsOf(db)).toEqual(['A', 'N', 'A', 'B', 'C'])
        expect(listOf(db)[2]).toBe(twin)
        expect(run.state?.events).toEqual(['taken:N'])
    })

    test('U-R4 SU1 this page adds M after the twin: M stays right after it while the peer edits B', async () => {
        const { chain, db, old } = await dupWorld()
        const twin = listOf(db)[1]
        listOf(db).splice(2, 0, conv('M'))
        const keptM = listOf(db)[2]
        await commit(chain, list => editTurn(list, 'B', 'peer edit of B'))
        const mine = await mineBeforeOf(db, old, P)
        const run = takeHead(chain, db, old)
        await expectConversationOracle(chain, run, mine)
        expect(idsOf(db)).toEqual(['A', 'A', 'M', 'B', 'C'])
        expect(listOf(db)[1]).toBe(twin)
        expect(listOf(db)[2]).toBe(keptM)
    })

    test('U-R5 SU3 this page deleted A, the twin stays: the peer edits B, A is not re-created, the list length and the twin hold', async () => {
        const { chain, db, old } = await dupWorld()
        const twin = listOf(db)[1]
        remove(listOf(db), 'A')
        await commit(chain, list => editTurn(list, 'B', 'peer edit of B'))
        const mine = await mineBeforeOf(db, old, P)
        const run = takeHead(chain, db, old)
        await expectConversationOracle(chain, run, mine)
        expect(listOf(db)).toHaveLength(3)
        expect(listOf(db)[0]).toBe(twin)
        expect(idsOf(db)).toEqual(['A', 'B', 'C'])
        expect(turnsOf(listOf(db)[1])[1].content).toBe('peer edit of B')
    })

    test('U-R6 SU3 the peer edits the readable A: it is taken once and the twin is kept', async () => {
        const { chain, db, old } = await dupWorld()
        const twin = listOf(db)[1]
        await commit(chain, list => editTurn(list, 'A', 'peer edit of A'))
        const mine = await mineBeforeOf(db, old, P)
        const run = takeHead(chain, db, old)
        await expectConversationOracle(chain, run, mine)
        expect(idsOf(db)).toEqual(['A', 'A', 'B', 'C'])
        expect(turnsOf(listOf(db)[0])[1].content).toBe('peer edit of A')
        expect(listOf(db)[1]).toBe(twin)
        expect(run.state?.events).toEqual(['taken:A'])
    })

    test('U-R7 SU3 this page deleted A and the peer edited it (Flow 2): A is restored and taken, the twin is kept', async () => {
        const { chain, db, old } = await dupWorld()
        const twin = listOf(db)[1]
        remove(listOf(db), 'A')
        const state = conversationHostState()
        state.tombstoned.add('A')
        await commit(chain, (list) => {
            retitle(list, 'A', 'theirs')
            editTurn(list, 'A', 'peer edit of A')
        })
        const mine = await mineBeforeOf(db, old, P)
        const run = takeHead(chain, db, old, { state })
        await expectConversationOracle(chain, run, mine)
        expect(state.events).toEqual(['restored:A', 'taken:A'])
        expect(idsOf(db)).toEqual(['A', 'A', 'B', 'C'])
        expect(turnsOf(listOf(db)[0])[1].content).toBe('peer edit of A')
        expect(listOf(db)[1]).toBe(twin)
    })

    test('U-G1 SU4 the peer removes the twin: parks (compatibility guard: parks before and after)', async () => {
        const { chain, db, old } = await dupWorld()
        await commit(chain, (list) => { list.splice(1, 1) })
        expect(parkReason(attempt(chain, { db, old, target: leanTarget(chain, old) }))).toBe('conversations')
    })

    test('U-G3 a boot base whose chunk of X is damaged, the peer edits Y: taken (compatibility guard: also takes before the change)', async () => {
        const chain = seedChain([conv('X'), conv('Y')])
        const first = chain.trees[0]
        const chunkKey = unitOf(first, 'uct:X:0').key
        const db = dbAt(chain, 0, new Set([chunkKey]))
        const old = previousOfTree({ manifestKey: first.manifestKey, manifest: first.manifest, source: { get: key => key === chunkKey ? undefined : sourceOf(chain).get(key) } })
        expect(old.units.get('uct:X:0')?.digest).toBeUndefined()
        const held = listOf(db)[0]
        expect(held.storedEntry).toBeDefined()
        await commit(chain, list => editTurn(list, 'Y', 'peer edit of Y'))
        const run = takeHead(chain, db, old)
        expect(run.state?.events).toEqual(['taken:Y'])
        expect(listOf(db)[0]).toBe(held)
        expect(turnsOf(listOf(db)[1])[1].content).toBe('peer edit of Y')
    })
})

// ---- delete against edit: the edit wins ----

describe('D a conversation one page deleted and the other changed keeps the change', () => {
    const big = (id: string, count: number): Obj => conversation(id, Array.from({ length: count }, (_, index) => bigTurn(id, index + 1)), { title: id })

    test('D-R1 SD1 the peer removed A and this page edited it (Flow 1): A stays this page\'s object, no hook runs, the next plan writes it', async () => {
        const chain = seedChain([conv('A'), conv('B')])
        const db = dbAt(chain)
        const old = oldAt(chain)
        editTurn(listOf(db), 'A', 'mine')
        const keptA = listOf(db)[0]
        await commit(chain, list => remove(list, 'A'))
        const mine = await mineBeforeOf(db, old, P)
        const run = takeHead(chain, db, old)
        await expectConversationOracle(chain, run, mine)
        expect(run.state?.events).toEqual([])
        expect(idsOf(db)).toEqual(['A', 'B'])
        expect(listOf(db)[0]).toBe(keptA)
        expect(run.next.units.has('uc:A')).toBe(false)
        expect((await planOver(db, run.next, P)).written.has('uc:A')).toBe(true)
    })

    test('D-R2 SD2 this page deleted A and the peer edited it (Flow 2): A is taken and the tombstone is lifted', async () => {
        const chain = seedChain([conv('A'), conv('B')])
        const db = dbAt(chain)
        const old = oldAt(chain)
        remove(listOf(db), 'A')
        const state = conversationHostState()
        state.tombstoned.add('A')
        // Record and chunk both change, so every unit of the peer's A is in the read source.
        await commit(chain, (list) => {
            retitle(list, 'A', 'theirs')
            editTurn(list, 'A', 'theirs')
        })
        const mine = await mineBeforeOf(db, old, P)
        const run = takeHead(chain, db, old, { state })
        await expectConversationOracle(chain, run, mine)
        expect(state.events).toEqual(['restored:A', 'taken:A'])
        expect(state.tombstoned.has('A')).toBe(false)
        expect(idsOf(db)).toEqual(['A', 'B'])
        expect(turnsOf(listOf(db)[0])[1].content).toBe('theirs')
        expect(sameList(listOf(db), savedOf(chain))).toBe(true)
        expect((await planOver(db, run.next, P)).unchanged).toBe(true)
    })

    test('D-R3 SD2 a multi-chunk A the peer appended to: the prepare needs the unchanged units, then takes the peer\'s A', async () => {
        const chain = seedChain([big('A', 3), conv('B')])
        const db = dbAt(chain)
        const old = oldAt(chain)
        expect(old.units.has('uct:A:2')).toBe(true)
        remove(listOf(db), 'A')
        const state = conversationHostState()
        state.tombstoned.add('A')
        await commit(chain, list => turnsOf(find(list, 'A')).push(bigTurn('A', 4)))
        const first = attempt(chain, { db, old, target: leanTarget(chain, old), state })
        expect(first.prepared.kind).toBe('need')
        const needed = first.prepared.kind === 'need' ? first.prepared.units.map(unit => keyOfRef(unit.ref)) : []
        const oldKeys = new Set([...old.units.values()].map(unit => unit.key))
        expect(needed.length).toBeGreaterThanOrEqual(3)
        for (const index of [0, 1, 2]) {
            expect(needed).toContain(old.units.get(`uct:A:${index}`)?.key)
        }
        expect(needed.every(key => oldKeys.has(key))).toBe(true)
        expect(state.events).toEqual([])
        expect(idsOf(db)).toEqual(['B'])
        const mine = await mineBeforeOf(db, old, P)
        const run = takeHead(chain, db, old, { state })
        await expectConversationOracle(chain, run, mine)
        expect(state.events).toEqual(['restored:A', 'taken:A'])
        expect(turnsOf(listOf(db)[0])).toHaveLength(4)
        expect(sameList(listOf(db), savedOf(chain))).toBe(true)
        expect(run.next.units.has('uct:A:3')).toBe(true)
        expect((await planOver(db, run.next, P)).unchanged).toBe(true)
    })

    test('D-R7 SD3 a reply is running in the conversation this page deleted and the peer edited: the run waits, then takes', async () => {
        const chain = seedChain([conv('A'), conv('B')])
        const old = oldAt(chain)
        await commit(chain, (list) => {
            retitle(list, 'A', 'theirs')
            editTurn(list, 'A', 'theirs')
        })
        const db = dbAt(chain, 0)
        remove(listOf(db), 'A')
        const state = conversationHostState()
        state.tombstoned.add('A')
        state.busy.add('A')
        expect(conversationWaitsOf(attempt(chain, { db, old, target: leanTarget(chain, old), state }))).toEqual(['A'])
        expect(idsOf(db)).toEqual(['B'])
        expect(state.events).toEqual([])
        expect(state.tombstoned.has('A')).toBe(true)
        state.busy.clear()
        takeHead(chain, db, old, { state })
        expect(idsOf(db)).toEqual(['A', 'B'])
        expect(state.events).toEqual(['restored:A', 'taken:A'])
    })

    test('D-G1 SD3 the peer removed A, this page edited it, a reply is running: waits and keeps A (compatibility guard: waits before and after)', async () => {
        const chain = seedChain([conv('A'), conv('B')])
        const db = dbAt(chain)
        const old = oldAt(chain)
        editTurn(listOf(db), 'A', 'mine')
        await commit(chain, list => remove(list, 'A'))
        const state = conversationHostState()
        state.busy.add('A')
        const run = attempt(chain, { db, old, target: leanTarget(chain, old), state })
        expect(conversationWaitsOf(run)).toEqual(['A'])
        expect(state.events).toEqual([])
        expect(idsOf(db)).toEqual(['A', 'B'])
    })

    test('D-G2 SD4 a unit without a digest parks a delete against an edit (compatibility guard: parks before and after)', async () => {
        const chain = seedChain([conv('A'), conv('B')])
        const first = chain.trees[0]
        const chunkKey = unitOf(first, 'uct:A:0').key
        const old = previousOfTree({ manifestKey: first.manifestKey, manifest: first.manifest, source: { get: key => key === chunkKey ? undefined : sourceOf(chain).get(key) } })
        const db = dbAt(chain)
        remove(listOf(db), 'A')
        await commit(chain, (list) => {
            retitle(list, 'A', 'theirs')
            editTurn(list, 'A', 'theirs')
        })
        expect(parkReason(attempt(chain, { db, old, target: leanTarget(chain, old) }))).toBe('conversations')
        expect(idsOf(db)).toEqual(['B'])
    })

    test('D-G3 the hooks run dropped, then restored, then taken, and one that throws does not stop the others', async () => {
        const chain = seedChain([conv('X'), conv('Y'), conv('Z')])
        const db = dbAt(chain)
        const old = oldAt(chain)
        await commit(chain, (list) => {
            remove(list, 'X')
            remove(list, 'Y')
            editTurn(list, 'Z', 'peer edit')
            list.push(conv('N'))
        })
        const state = conversationHostState()
        state.tombstoned.add('N')
        state.throwOn.add('X')
        takeHead(chain, db, old, { state })
        expect(state.events).toEqual(['dropped:X', 'dropped:Y', 'restored:N', 'taken:Z', 'taken:N'])
    })

    test('D-R5 SD1 SD2 one page edits A while the other deletes it and commits first: both end idle with the edit, in two commits', async () => {
        interface Page {
            db: Database
            ack: PreviousEncoding
            ackKey: string
            state: ConversationHostState
        }
        const chain = seedChain([conv('A'), conv('B')])
        const make = (): Page => ({ db: dbAt(chain), ack: oldAt(chain), ackKey: chain.trees[0].manifestKey, state: conversationHostState() })
        const p = make()
        const q = make()
        editTurn(listOf(p.db), 'A', 'edit of A on P')
        remove(listOf(q.db), 'A')
        q.state.tombstoned.add('A')
        let commits = 0
        const step = async (page: Page): Promise<string> => {
            const head = chain.trees[chain.trees.length - 1]
            if (page.ackKey !== head.manifestKey) {
                const run = attemptReading(chain, { db: page.db, old: page.ack, target: leanTarget(chain, page.ack), state: page.state })
                if (run.prepared.kind !== 'ready') {
                    return `park:${parkReason(run)}`
                }
                expect(applyVerified(run.prepared.steps).result).toBe('applied')
                runAfter(run.prepared.steps)
                page.ack = run.next
                page.ackKey = head.manifestKey
                return 'took'
            }
            if ((await planOver(page.db, page.ack, P)).unchanged) {
                return 'idle'
            }
            const tree = await encodeOver(head, page.db, chain.params)
            chain.trees.push(tree)
            commits++
            page.ack = previousFrom(tree)
            page.ackKey = tree.manifestKey
            return 'commit'
        }
        const run = async (page: Page, rounds: number): Promise<string[]> => {
            const log: string[] = []
            for (let round = 0; round < rounds; round++) {
                log.push(await step(page))
            }
            return log
        }
        expect(await run(q, 1)).toEqual(['commit'])
        expect(await run(p, 3)).toEqual(['took', 'commit', 'idle'])
        expect(await run(q, 2)).toEqual(['took', 'idle'])
        expect(commits).toBe(2)
        expect(idsOf(p.db)).toEqual(['A', 'B'])
        expect(idsOf(q.db)).toEqual(['A', 'B'])
        expect(turnsOf(listOf(q.db)[0])[1].content).toBe('edit of A on P')
        expect(sameList(listOf(q.db), listOf(p.db))).toBe(true)
        expect(sameList(listOf(p.db), savedOf(chain))).toBe(true)
        expect(q.state.events).toEqual(['restored:A', 'taken:A'])
        expect(await run(p, 1)).toEqual(['idle'])
        expect(await run(q, 1)).toEqual(['idle'])
    })
})

// ---- the wait: a conversation busy here ----

describe('W a conversation busy here: the whole run waits, nothing is applied, and it decides again once idle', () => {
    const readySteps = (run: Attempt): number => run.prepared.kind === 'ready' ? run.prepared.steps.length : -1
    const readyGuard = (run: Attempt): number => run.prepared.kind === 'ready' ? run.prepared.guard.length : -1

    test('C-R1 SC1 a peer append to a busy conversation: ready with the wait, nothing applied, taken after idle', async () => {
        const chain = seedChain([conv('A'), conv('B')])
        const old = oldAt(chain)
        await commit(chain, list => appendTurn(list, 'A'))
        const db = dbAt(chain, 0)
        const kept = [...listOf(db)]
        const state = conversationHostState()
        state.busy.add('A')
        const run = attempt(chain, { db, old, target: leanTarget(chain, old), state })
        expect(run.prepared.kind).toBe('ready')
        expect(conversationWaitsOf(run)).toEqual(['A'])
        expect(readySteps(run)).toBe(0)
        expect(readyGuard(run)).toBe(0)
        expect(listOf(db)).toEqual(kept)
        expect(listOf(db).every((item, index) => item === kept[index])).toBe(true)
        expect(state.events).toEqual([])
        state.busy.clear()
        const idle = takeHead(chain, db, old, { state })
        expect(conversationWaitsOf(idle)).toBeNull()
        expect(state.events).toEqual(['taken:A'])
        expect(turnsOf(listOf(db)[0])).toHaveLength(3)
    })

    test('C-R3 SC2 a peer removal of a busy conversation: waits, then dropped with its tombstone hook once idle', async () => {
        const chain = seedChain([conv('A'), conv('B')])
        const old = oldAt(chain)
        await commit(chain, list => remove(list, 'A'))
        const db = dbAt(chain, 0)
        const state = conversationHostState()
        state.busy.add('A')
        expect(conversationWaitsOf(attempt(chain, { db, old, target: leanTarget(chain, old), state }))).toEqual(['A'])
        expect(idsOf(db)).toEqual(['A', 'B'])
        state.busy.clear()
        takeHead(chain, db, old, { state })
        expect(idsOf(db)).toEqual(['B'])
        expect(state.events).toEqual(['dropped:A'])
    })

    test('C-R3 SC2 a peer add of an id that is busy here: waits, then taken once idle', async () => {
        const chain = seedChain([conv('A')])
        const old = oldAt(chain)
        await commit(chain, list => list.push(conv('Z')))
        const db = dbAt(chain, 0)
        const state = conversationHostState()
        state.busy.add('Z')
        expect(conversationWaitsOf(attempt(chain, { db, old, target: leanTarget(chain, old), state }))).toEqual(['Z'])
        expect(idsOf(db)).toEqual(['A'])
        state.busy.clear()
        takeHead(chain, db, old, { state })
        expect(idsOf(db)).toEqual(['A', 'Z'])
        expect(state.events).toEqual(['taken:Z'])
    })

    test('C-G2 I3 while it waits no other change is taken or dropped, and the wait lists every busy id', async () => {
        const chain = seedChain([conv('A'), conv('B'), conv('C'), conv('D')])
        const old = oldAt(chain)
        await commit(chain, (list) => {
            editTurn(list, 'A', 'peer edit of A')
            editTurn(list, 'B', 'peer edit of B')
            editTurn(list, 'C', 'peer edit of C')
            remove(list, 'D')
        })
        const db = dbAt(chain, 0)
        const kept = [...listOf(db)]
        const state = conversationHostState()
        state.busy.add('A')
        state.busy.add('D')
        const run = attempt(chain, { db, old, target: leanTarget(chain, old), state })
        expect(run.prepared.kind).toBe('ready')
        expect([...(conversationWaitsOf(run) ?? [])].sort()).toEqual(['A', 'D'])
        expect(readySteps(run)).toBe(0)
        expect(readyGuard(run)).toBe(0)
        expect(listOf(db).every((item, index) => item === kept[index])).toBe(true)
        expect(listOf(db)).toHaveLength(4)
        expect(state.events).toEqual([])
    })

    test('C-G1 SC3 this page changed the conversation during the wait: it parks once idle', async () => {
        const chain = seedChain([conv('A'), conv('B')])
        const old = oldAt(chain)
        await commit(chain, list => editTurn(list, 'A', 'peer edit of A'))
        const db = dbAt(chain, 0)
        const state = conversationHostState()
        state.busy.add('A')
        expect(conversationWaitsOf(attempt(chain, { db, old, target: leanTarget(chain, old), state }))).toEqual(['A'])
        editTurn(listOf(db), 'A', 'my edit of A')
        state.busy.clear()
        expect(parkReason(attempt(chain, { db, old, target: leanTarget(chain, old), state }))).toBe('conversations')
        expect(state.events).toEqual([])
    })

    test('C-G3 SC4 another conversation both pages changed parks while one waits: the park wins', async () => {
        const chain = seedChain([conv('A'), conv('B')])
        const old = oldAt(chain)
        await commit(chain, (list) => {
            editTurn(list, 'A', 'peer edit of A')
            editTurn(list, 'B', 'peer edit of B')
        })
        const db = dbAt(chain, 0)
        editTurn(listOf(db), 'B', 'my edit of B')
        const state = conversationHostState()
        state.busy.add('A')
        expect(parkReason(attempt(chain, { db, old, target: leanTarget(chain, old), state }))).toBe('conversations')
        expect(state.events).toEqual([])
    })
})

// ---- the convergence: both pages imported the same scheduled pair ----

describe('B copies that differ only in the assistant turn time and the record time converge to the peer\'s copy', () => {
    type Imports = Array<[string, ScheduledImport]>
    const wide = (id: string): Obj => conversation(id, [
        turn(`${id}1`, 'user', 'a'.repeat(70_000)),
        turn(`${id}2`, 'assistant', 'b'.repeat(124_000)),
    ], { title: id })

    /** The peer imported `peerImports` and committed; this page then imported `mineImports` over the same base. */
    async function race(base: Obj[], mineImports: Imports, peerImports: Imports) {
        const importScheduled = await scheduledImporter()
        const chain = seedChain(base)
        const old = oldAt(chain)
        const db = dbAt(chain)
        const peerDb = dbAt(chain)
        for (const [id, one] of peerImports) {
            importScheduled(peerDb, id, one)
        }
        await commit(chain, () => { }, peerDb)
        for (const [id, one] of mineImports) {
            importScheduled(db, id, one)
        }
        return { chain, db, old }
    }

    async function expectTaken(world: Awaited<ReturnType<typeof race>>, id: string): Promise<Attempt> {
        const { chain, db, old } = world
        const mine = await mineBeforeOf(db, old, P)
        const run = takeHead(chain, db, old)
        await expectConversationOracle(chain, run, mine)
        expect(run.state?.events).toEqual([`taken:${id}`])
        expect(sameList(listOf(db), savedOf(chain))).toBe(true)
        expect((await planOver(db, run.next, P)).unchanged).toBe(true)
        return run
    }

    test('B-R1 SB1 one racing pair: this page takes the first committer\'s copy, and its next plan is unchanged', async () => {
        const world = await race([conv('X'), conv('Y')],
            [['X', { key: 'k1', now: 100, usageTokens: 7 }]], [['X', { key: 'k1', now: 200, usageTokens: 7 }]])
        const run = await expectTaken(world, 'X')
        expect(turnsOf(listOf(world.db)[0]).map(item => item.at)).toContain(200)
        expect((listOf(world.db)[0].record as Obj).updatedAt).toBe(200)
        expect(run.prepared.kind).toBe('ready')
    })

    test('B-R2 SB1 two racing pairs in one pass', async () => {
        const world = await race([conv('X'), conv('Y')],
            [['X', { key: 'k1', now: 100 }], ['X', { key: 'k2', now: 110 }]], [['X', { key: 'k1', now: 200 }], ['X', { key: 'k2', now: 210 }]])
        await expectTaken(world, 'X')
        expect(turnsOf(listOf(world.db)[0]).map(item => item.id)).toEqual(['X1', 'X2', 'k1/u', 'k1/a', 'k2/u', 'k2/a'])
    })

    test('B-R3 SB1 a multi-chunk conversation whose pair spills into a new chunk on both pages: the unchanged prefix chunk is mine\'s bytes', async () => {
        const text = 'c'.repeat(4000)
        const world = await race([wide('X'), conv('Y')],
            [['X', { key: 'k1', now: 100, text }]], [['X', { key: 'k1', now: 200, text }]])
        expect(world.old.units.has('uct:X:1')).toBe(true)
        expect(world.old.units.has('uct:X:2')).toBe(false)
        const target = leanTarget(world.chain, world.old)
        // The prefix chunk the peer's entry names under the acknowledged key is not in the lean source: this page supplies it.
        expect(target.source.get(world.old.units.get('uct:X:0')?.key ?? '')).toBeUndefined()
        const mine = await mineBeforeOf(world.db, world.old, P)
        const run = takeHead(world.chain, world.db, world.old, { target })
        await expectConversationOracle(world.chain, run, mine)
        expect(run.next.units.has('uct:X:2')).toBe(true)
        expect(run.state?.events).toEqual(['taken:X'])
        expect(sameList(listOf(world.db), savedOf(world.chain))).toBe(true)
        expect((await planOver(world.db, run.next, P)).unchanged).toBe(true)
    })

    test('B-R4 SB2 identical copies of both-changed pages: taken, no park', async () => {
        const world = await race([conv('X'), conv('Y')],
            [['X', { key: 'k1', now: 150, usageTokens: 3 }]], [['X', { key: 'k1', now: 150, usageTokens: 3 }]])
        await expectTaken(world, 'X')
    })

    test('B-G1 SB3 a differing turn text parks', async () => {
        const { chain, db, old } = await race([conv('X'), conv('Y')],
            [['X', { key: 'k1', now: 100, text: 'mine text' }]], [['X', { key: 'k1', now: 200, text: 'peer text' }]])
        expect(parkReason(attempt(chain, { db, old, target: leanTarget(chain, old) }))).toBe('conversations')
    })

    test('B-G2 SB3 a differing usage parks', async () => {
        const { chain, db, old } = await race([conv('X'), conv('Y')],
            [['X', { key: 'k1', now: 100, usageTokens: 9 }]], [['X', { key: 'k1', now: 200, usageTokens: 7 }]])
        expect(parkReason(attempt(chain, { db, old, target: leanTarget(chain, old) }))).toBe('conversations')
    })

    test('B-G3 SB3 an extra local turn parks', async () => {
        const { chain, db, old } = await race([conv('X'), conv('Y')],
            [['X', { key: 'k1', now: 100 }]], [['X', { key: 'k1', now: 200 }]])
        appendTurn(listOf(db), 'X')
        expect(parkReason(attempt(chain, { db, old, target: leanTarget(chain, old) }))).toBe('conversations')
    })

    test('B-G6 SB3 different pairs of the same length park', async () => {
        const { chain, db, old } = await race([conv('X'), conv('Y')],
            [['X', { key: 'k1', now: 100 }]], [['X', { key: 'k2', now: 200 }]])
        expect(parkReason(attempt(chain, { db, old, target: leanTarget(chain, old) }))).toBe('conversations')
    })

    test('B-G7 SB3 a differing record field other than the time parks', async () => {
        const { chain, db, old } = await race([conv('X'), conv('Y')],
            [['X', { key: 'k1', now: 100 }]], [['X', { key: 'k1', now: 200 }]])
        retitle(listOf(db), 'X', 'my title')
        expect(parkReason(attempt(chain, { db, old, target: leanTarget(chain, old) }))).toBe('conversations')
    })

    test('N1-R1 SN1 after a converge, a write of this page\'s pre-take copy hits Guard B on its unit identities', async () => {
        const { chain, db, old } = await race([conv('X'), conv('Y')],
            [['X', { key: 'k1', now: 100, usageTokens: 7 }]], [['X', { key: 'k1', now: 200, usageTokens: 7 }]])
        const preTake = structuredClone(listOf(db)[0])
        const run = takeHead(chain, db, old)
        const guard = run.prepared.kind === 'ready' ? run.prepared.guard : []
        const armed = createGuardB(() => 0)
        armed.arm(guard)
        listOf(db)[0] = preTake
        const revert = await planOver(db, run.next, P)
        expect(revert.written.has('uc:X')).toBe(true)
        const hit = armed.check(revert.written, () => undefined)
        expect(hit?.entries.map(entry => entry.kind === 'unit' ? entry.identity : entry.path)).toContain('uc:X')
    })

    test('N1-G1 SN1 no hit for the taken copy\'s plan or for a later append to it (compatibility guard: also passes without the entries)', async () => {
        const { chain, db, old } = await race([conv('X'), conv('Y')],
            [['X', { key: 'k1', now: 100, usageTokens: 7 }]], [['X', { key: 'k1', now: 200, usageTokens: 7 }]])
        const run = takeHead(chain, db, old)
        const armed = createGuardB(() => 0)
        armed.arm(run.prepared.kind === 'ready' ? run.prepared.guard : [])
        expect(armed.check((await planOver(db, run.next, P)).written, () => undefined)).toBeNull()
        appendTurn(listOf(db), 'X')
        const later = await planOver(db, run.next, P)
        expect(later.written.has('uct:X:0')).toBe(true)
        expect(armed.check(later.written, () => undefined)).toBeNull()
    })

    test('C-G2 B-R1 to B-R4 converge when the page can ask and give no record (compatibility guard: passes before and after)', async () => {
        const text = 'c'.repeat(4000)
        const cases: Array<[Obj[], Imports, Imports]> = [
            [[conv('X'), conv('Y')], [['X', { key: 'k1', now: 100, usageTokens: 7 }]], [['X', { key: 'k1', now: 200, usageTokens: 7 }]]],
            [[conv('X'), conv('Y')], [['X', { key: 'k1', now: 100 }], ['X', { key: 'k2', now: 110 }]], [['X', { key: 'k1', now: 200 }], ['X', { key: 'k2', now: 210 }]]],
            [[wide('X'), conv('Y')], [['X', { key: 'k1', now: 100, text }]], [['X', { key: 'k1', now: 200, text }]]],
            [[conv('X'), conv('Y')], [['X', { key: 'k1', now: 150, usageTokens: 3 }]], [['X', { key: 'k1', now: 150, usageTokens: 3 }]]],
        ]
        for (const [base, mineImports, peerImports] of cases) {
            const { chain, db, old } = await race(base, mineImports, peerImports)
            const run = takeHead(chain, db, old, { collect: true })
            expect(run.state?.events).toEqual(['taken:X'])
            expect(sameList(listOf(db), savedOf(chain))).toBe(true)
        }
    })

    test('B-G8 a converge while the conversation is busy waits instead', async () => {
        const { chain, db, old } = await race([conv('X'), conv('Y')],
            [['X', { key: 'k1', now: 100 }]], [['X', { key: 'k1', now: 200 }]])
        const state = conversationHostState()
        state.busy.add('X')
        const run = attempt(chain, { db, old, target: leanTarget(chain, old), state })
        expect(conversationWaitsOf(run)).toEqual(['X'])
        expect(state.events).toEqual([])
    })
})

// ---- a conversation both pages changed ----

const rowsOf = (run: Attempt): ConflictRecord[] => run.prepared.kind === 'conflict' ? run.prepared.conflicts : []
const stepsOf = (run: Attempt): number => run.prepared.kind === 'ready' ? run.prepared.steps.length : -1
const guardOf = (run: Attempt) => run.prepared.kind === 'ready' ? run.prepared.guard : []

/** The attempt of a page that can ask, reading the units it needs as the run does. */
const ask = (chain: Chain, db: Database, old: PreviousEncoding, options: Partial<AttemptOptions> = {}): Attempt =>
    attemptReading(chain, { db, old, target: leanTarget(chain, old), collect: true, ...options })

const answersFor = (records: readonly ConflictRecord[], choice: ConflictChoice | ((record: ConflictRecord) => ConflictChoice | undefined)): ConflictAnswers =>
    new Map(records.flatMap((record): Array<[string, { choice: ConflictChoice, fingerprint: ConflictRecord['fingerprint'] }]> => {
        const chosen = typeof choice === 'function' ? choice(record) : choice
        return chosen === undefined ? [] : [[record.id, { choice: chosen, fingerprint: record.fingerprint }]]
    }))

function applied(run: Attempt): void {
    expect(run.prepared.kind).toBe('ready')
    if (run.prepared.kind === 'ready') {
        expect(applyVerified(run.prepared.steps).result).toBe('applied')
        runAfter(run.prepared.steps)
    }
}

const copyIds = (): () => string => {
    let at = 0
    return () => `copy-${++at}`
}

/** Asks, answers every row with `choice` and applies. */
function settle(chain: Chain, db: Database, old: PreviousEncoding, choice: ConflictChoice, options: Partial<AttemptOptions> = {}): Attempt {
    const newId = options.newId ?? copyIds()
    const first = ask(chain, db, old, { ...options, newId })
    expect(first.prepared.kind).toBe('conflict')
    const run = ask(chain, db, old, { ...options, newId, answers: answersFor(rowsOf(first), choice) })
    applied(run)
    return run
}

/** A and B, both acknowledged; this page and the peer each edited turn 2 of A. */
async function bothEdited(base: Obj[] = [conv('A'), conv('B')], id = 'A'): Promise<{ chain: Chain, db: Database, old: PreviousEncoding }> {
    const chain = seedChain(base)
    const db = dbAt(chain)
    const old = oldAt(chain)
    editTurn(listOf(db), id, 'mine')
    await commit(chain, list => editTurn(list, id, 'theirs'))
    return { chain, db, old }
}

describe('C a conversation both pages changed is asked about', () => {
    const threeChunks = (): Obj => conversation('A', [bigTurn('A', 1), bigTurn('A', 2), bigTurn('A', 3)], { title: 'A' })

    test('C-R1 both pages edited A: one row, nothing changes, and a later change on either side asks again', async () => {
        const { chain, db, old } = await bothEdited()
        const before = JSON.stringify(listOf(db))
        const state = conversationHostState()
        const run = ask(chain, db, old, { state })
        expect(run.prepared.kind).toBe('conflict')
        const rows = rowsOf(run)
        expect(rows).toHaveLength(1)
        expect(rows[0]).toMatchObject({
            id: 'conversation:A', label: { kind: 'conversation', title: 'A', subject: null }, choices: ['mine', 'theirs', 'both'], preselect: 'both', keepBoth: 'copy', legacy: 'conversations',
        })
        expect(JSON.stringify(listOf(db))).toBe(before)
        expect(state.events).toEqual([])
        const held = answersFor(rows, 'theirs')
        editTurn(listOf(db), 'A', 'mine again')
        const again = ask(chain, db, old, { answers: held })
        expect(again.prepared.kind).toBe('conflict')
        expect(rowsOf(again)[0].fingerprint.mine).not.toBe(rows[0].fingerprint.mine)
        const second = answersFor(rowsOf(again), 'theirs')
        await commit(chain, list => editTurn(list, 'A', 'theirs again'))
        const third = ask(chain, db, old, { answers: second })
        expect(third.prepared.kind).toBe('conflict')
        expect(rowsOf(third)[0].fingerprint.theirs).not.toBe(rowsOf(again)[0].fingerprint.theirs)
    })

    test('C-R2 keep mine: the same object, no event, no guard entry for A, and the next plan writes A past the guard', async () => {
        const chain = seedChain([threeChunks(), conv('B')])
        const db = dbAt(chain)
        const old = oldAt(chain)
        expect(old.units.has('uct:A:2')).toBe(true)
        retitle(listOf(db), 'A', 'mine title')
        await commit(chain, list => { turnsOf(find(list, 'A'))[0].content = 'z'.repeat(70_000) })
        const kept = listOf(db)[0]
        const state = conversationHostState()
        const run = settle(chain, db, old, 'mine', { state })
        expect(listOf(db)[0]).toBe(kept)
        expect(state.events).toEqual([])
        expect(guardOf(run).filter(entry => entry.kind === 'unit' && /:A(:|$)/.test(entry.identity))).toEqual([])
        const plan = await planOver(db, run.next, P)
        expect(plan.written.has('uc:A')).toBe(true)
        const armed = createGuardB(() => 0)
        armed.arm(guardOf(run))
        expect(armed.check(plan.written, () => undefined)).toBeNull()
    })

    test('C-R3 keep theirs: the list is the peer\'s, only A is taken and the next plan is unchanged', async () => {
        const { chain, db, old } = await bothEdited()
        const mine = await mineBeforeOf(db, old, P)
        const state = conversationHostState()
        const run = settle(chain, db, old, 'theirs', { state })
        await expectConversationOracle(chain, run, mine)
        expect(sameList(listOf(db), savedOf(chain))).toBe(true)
        expect(state.events).toEqual(['taken:A'])
        expect((await planOver(db, run.next, P)).unchanged).toBe(true)
    })

    test('C-R4 keep both: the original is the peer\'s, and the copy before it is mine with every key but the id and title', async () => {
        const rich = conv('A', 2, { mode: 'someday', req: ['future'], extraRecordKey: { deep: [1] } })
        turnsOf(rich)[1].extraTurnKey = [1, 2]
        const { chain, db, old } = await bothEdited([rich, conv('B')])
        const preTake = JSON.parse(JSON.stringify(listOf(db)[0])) as Obj
        const state = conversationHostState()
        const run = settle(chain, db, old, 'both', { state })
        const list = listOf(db)
        expect(idsOf(db)).toEqual(['copy-1', 'A', 'B'])
        expect(JSON.parse(JSON.stringify(list[0]))).toEqual({ id: 'copy-1', record: { ...(preTake.record as Obj), title: 'A (Copy)' }, turns: preTake.turns })
        expect(sameList([list[1]], [savedOf(chain)[0]])).toBe(true)
        expect(state.events).toEqual(['copied:A>copy-1', 'taken:A'])
        const plan = await planOver(db, run.next, P)
        expect(plan.written.has('uc:copy-1')).toBe(true)
        expect(plan.written.has('uc:A')).toBe(false)
    })

    test('C-R5 the peer edited only turns while mine edited only the record: the withheld units are needed, then the row', async () => {
        const chain = seedChain([conv('A'), conv('B')])
        const db = dbAt(chain)
        const old = oldAt(chain)
        retitle(listOf(db), 'A', 'mine title')
        await commit(chain, list => editTurn(list, 'A', 'theirs'))
        const target = leanTarget(chain, old)
        const record = old.units.get('uc:A')?.key ?? ''
        expect(target.source.get(record)).toBeUndefined()
        const first = attempt(chain, { db, old, target, collect: true })
        expect(first.prepared.kind).toBe('need')
        expect(first.prepared.kind === 'need' ? first.prepared.units.map(unit => keyOfRef(unit.ref)) : []).toContain(record)
        expect(rowsOf(ask(chain, db, old)).map(row => row.id)).toEqual(['conversation:A'])
    })

    test('C-R5 the peer edited only the record while mine edited only turns: the withheld chunk is needed, then the row', async () => {
        const chain = seedChain([conv('A'), conv('B')])
        const db = dbAt(chain)
        const old = oldAt(chain)
        editTurn(listOf(db), 'A', 'mine')
        await commit(chain, list => retitle(list, 'A', 'theirs title'))
        const target = leanTarget(chain, old)
        const chunk = old.units.get('uct:A:0')?.key ?? ''
        expect(target.source.get(chunk)).toBeUndefined()
        const first = attempt(chain, { db, old, target, collect: true })
        expect(first.prepared.kind).toBe('need')
        expect(first.prepared.kind === 'need' ? first.prepared.units.map(unit => keyOfRef(unit.ref)) : []).toContain(chunk)
        expect(rowsOf(ask(chain, db, old)).map(row => row.id)).toEqual(['conversation:A'])
    })

    test('C-R6 a stopping reply in A: the run waits and asks nothing until it has ended', async () => {
        const { chain, db, old } = await bothEdited()
        const state = conversationHostState()
        state.unwinding.add('A')
        const run = ask(chain, db, old, { state })
        expect(run.prepared.kind).toBe('ready')
        expect(conversationWaitsOf(run)).toEqual(['A'])
        expect(stepsOf(run)).toBe(0)
        expect(guardOf(run)).toEqual([])
        state.unwinding.clear()
        expect(rowsOf(ask(chain, db, old, { state })).map(row => row.id)).toEqual(['conversation:A'])
    })

    async function bothAdded(): Promise<{ chain: Chain, db: Database, old: PreviousEncoding }> {
        const chain = seedChain([conv('A'), conv('B')])
        const db = dbAt(chain)
        const old = oldAt(chain)
        listOf(db).push(conv('C', 2, { title: 'mine' }))
        await commit(chain, list => list.push(conv('C', 3, { title: 'theirs' })))
        return { chain, db, old }
    }

    test.each(['mine', 'theirs', 'both'] as const)('C-R7 both pages hold C with no base record: the row, and keep %s applies', async (choice) => {
        const { chain, db, old } = await bothAdded()
        const mineC = find(listOf(db), 'C')
        const snapshot = JSON.parse(JSON.stringify(mineC)) as Obj
        const state = conversationHostState()
        settle(chain, db, old, choice, { state })
        const peerC = find(savedOf(chain), 'C')
        if (choice === 'mine') {
            expect(find(listOf(db), 'C')).toBe(mineC)
            expect(state.events).toEqual([])
        } else {
            expect(sameList([find(listOf(db), 'C')], [peerC])).toBe(true)
            expect(idsOf(db)).toEqual(choice === 'both' ? ['A', 'B', 'copy-1', 'C'] : ['A', 'B', 'C'])
        }
        if (choice === 'both') {
            expect(find(listOf(db), 'copy-1').turns).toEqual(snapshot.turns)
        }
    })

    test('C-R8 a side chat both changed, keep both: the original is still the current side chat', async () => {
        const side = conv('S', 2, { mode: 'hybrid', assistantId: 'as-1', sideChatOf: { k: 'character', id: 'c1' } })
        const { chain, db, old } = await bothEdited([side, conv('B')], 'S')
        settle(chain, db, old, 'both')
        const list = listOf(db) as unknown as Conversation[]
        expect(idsOf(db)).toEqual(['copy-1', 'S', 'B'])
        expect(findSideChatIn(list, { k: 'character', id: 'c1' }, 'as-1')?.id).toBe('S')
    })

    test('C-R9 A, B and a config field both changed: three rows at once, and answering one asks the other two again', async () => {
        const chain = seedChain([conv('A'), conv('B')])
        const db = dbAt(chain)
        const old = oldAt(chain)
        editTurn(listOf(db), 'A', 'mine A')
        editTurn(listOf(db), 'B', 'mine B')
        db.additionalPrompt = 'mine prompt'
        await commit(chain, (list, peer) => {
            editTurn(list, 'A', 'theirs A')
            editTurn(list, 'B', 'theirs B')
            peer.additionalPrompt = 'their prompt'
        })
        const rows = rowsOf(ask(chain, db, old))
        expect(rows.map(row => row.id).sort()).toEqual(['config:additionalPrompt', 'conversation:A', 'conversation:B'])
        const answered = ask(chain, db, old, { answers: answersFor(rows, row => row.id === 'conversation:A' ? 'mine' : undefined) })
        expect(rowsOf(answered).map(row => row.id).sort()).toEqual(['config:additionalPrompt', 'conversation:B'])
    })

    const titled = (id: string, title: string): Obj => conv(id, 2, { title })

    test('C-R10 a held copy title takes the next number', async () => {
        const { chain, db, old } = await bothEdited([titled('A', 'X'), titled('B', 'X (Copy)')])
        settle(chain, db, old, 'both')
        expect((find(listOf(db), 'copy-1').record as Obj).title).toBe('X (Copy 2)')
    })

    test('C-R10 a title of 80 code points keeps 80 with a whole suffix', async () => {
        const { chain, db, old } = await bothEdited([titled('A', '\u{1F600}'.repeat(80)), conv('B')])
        settle(chain, db, old, 'both')
        const title = String((find(listOf(db), 'copy-1').record as Obj).title)
        expect(Array.from(title)).toHaveLength(80)
        expect(title).toBe(`${'\u{1F600}'.repeat(73)} (Copy)`)
    })

    test('C-R10 an empty title is named by the suffix alone', async () => {
        const { chain, db, old } = await bothEdited([titled('A', ''), conv('B')])
        settle(chain, db, old, 'both')
        expect((find(listOf(db), 'copy-1').record as Obj).title).toBe('(Copy)')
    })

    test('C-R10 two copies of equal titles differ', async () => {
        const chain = seedChain([titled('A', 'T'), titled('B', 'T')])
        const db = dbAt(chain)
        const old = oldAt(chain)
        editTurn(listOf(db), 'A', 'mine A')
        editTurn(listOf(db), 'B', 'mine B')
        await commit(chain, (list) => {
            editTurn(list, 'A', 'theirs A')
            editTurn(list, 'B', 'theirs B')
        })
        settle(chain, db, old, 'both')
        expect(['copy-1', 'copy-2'].map(id => (find(listOf(db), id).record as Obj).title).sort()).toEqual(['T (Copy 2)', 'T (Copy)'])
    })

    test('C-R11 a copy that would not fit the page limit parks before asking; with one more page the row is shown', async () => {
        const { chain, db, old } = await bothEdited()
        const state = conversationHostState()
        const full = ask(chain, db, old, { state, params: { ...P, maxPages: 1 } })
        expect(parkReason(full)).toBe('conversations')
        expect(state.events).toEqual([])
        expect(ask(chain, db, old, { params: { ...P, maxPages: 2 } }).prepared.kind).toBe('conflict')
    })

    test.each(['theirs', 'mine'] as const)('C-R11 the page limit counts the original at the larger chunk count, when %s is the longer one', async (longer) => {
        const length = (entry: Obj): number => utf8Length(canonicalJson(entry))
        const cap = 26 + 2 + length(worstCaseEntry('copy', 1) as Obj) + 2 * length(worstCaseEntry('A', 1) as Obj) + 200
        const params = { pageEntries: 64, pageCapBytes: cap }
        const chain = seedChain([conv('A'), conv('B')], params)
        const db = dbAt(chain)
        const old = oldAt(chain)
        const grow = (list: Obj[]): void => { turnsOf(find(list, 'A')).push(bigTurn('A', 7), bigTurn('A', 8), bigTurn('A', 9), bigTurn('A', 10)) }
        if (longer === 'mine') {
            grow(listOf(db))
            await commit(chain, list => editTurn(list, 'A', 'theirs'))
        } else {
            editTurn(listOf(db), 'A', 'mine')
            await commit(chain, grow)
        }
        expect(parkReason(ask(chain, db, old, { params: { ...params, maxPages: 1 } }))).toBe('conversations')
        expect(ask(chain, db, old, { params: { ...params, maxPages: 2 } }).prepared.kind).toBe('conflict')
    })

    test.each(['theirs', 'both'] as const)('C-R12 after keep %s, this page\'s pre-take object put back hits Guard B on its record; a later append does not', async (choice) => {
        const chain = seedChain([conv('A'), conv('B')])
        const db = dbAt(chain)
        const old = oldAt(chain)
        retitle(listOf(db), 'A', 'mine title')
        editTurn(listOf(db), 'A', 'mine')
        await commit(chain, list => editTurn(list, 'A', 'theirs'))
        const preTake = structuredClone(find(listOf(db), 'A'))
        const run = settle(chain, db, old, choice)
        const armed = createGuardB(() => 0)
        armed.arm(guardOf(run))
        appendTurn(listOf(db), 'A')
        expect(armed.check((await planOver(db, run.next, P)).written, () => undefined)).toBeNull()
        listOf(db)[idsOf(db).indexOf('A')] = preTake
        const revert = await planOver(db, run.next, P)
        const hit = armed.check(revert.written, () => undefined)
        expect(hit?.entries.map(entry => entry.kind === 'unit' ? entry.identity : entry.path)).toContain('uc:A')
    })

    test.each(['mine', 'theirs', 'both'] as const)('C-R13 two pages, keep %s: both end idle and equal in a bounded number of commits', async (choice) => {
        interface Page {
            db: Database
            ack: PreviousEncoding
            ackKey: string
            newId: () => string
        }
        const chain = seedChain([conv('A'), conv('B')])
        const make = (): Page => ({ db: dbAt(chain), ack: oldAt(chain), ackKey: chain.trees[0].manifestKey, newId: copyIds() })
        const p = make()
        const q = make()
        editTurn(listOf(p.db), 'A', 'edit of A on P')
        editTurn(listOf(q.db), 'A', 'edit of A on Q')
        let commits = 0
        const step = async (page: Page): Promise<string> => {
            const head = chain.trees[chain.trees.length - 1]
            if (page.ackKey !== head.manifestKey) {
                const first = ask(chain, page.db, page.ack, { newId: page.newId })
                const asked = first.prepared.kind === 'conflict'
                const run = asked ? ask(chain, page.db, page.ack, { newId: page.newId, answers: answersFor(rowsOf(first), choice) }) : first
                if (run.prepared.kind !== 'ready') {
                    return `park:${parkReason(run)}`
                }
                applied(run)
                page.ack = run.next
                page.ackKey = head.manifestKey
                return asked ? 'asked' : 'took'
            }
            if ((await planOver(page.db, page.ack, P)).unchanged) {
                return 'idle'
            }
            const tree = await encodeOver(head, page.db, chain.params)
            chain.trees.push(tree)
            commits++
            page.ack = previousFrom(tree)
            page.ackKey = tree.manifestKey
            return 'commit'
        }
        const run = async (page: Page, rounds: number): Promise<string[]> => {
            const log: string[] = []
            for (let round = 0; round < rounds; round++) {
                log.push(await step(page))
            }
            return log
        }
        expect(await run(q, 1)).toEqual(['commit'])
        expect(await run(p, 3)).toEqual(choice === 'theirs' ? ['asked', 'idle', 'idle'] : ['asked', 'commit', 'idle'])
        expect(await run(q, 2)).toEqual(choice === 'theirs' ? ['idle', 'idle'] : ['took', 'idle'])
        expect(commits).toBe(choice === 'theirs' ? 1 : 2)
        expect(sameList(listOf(q.db), listOf(p.db))).toBe(true)
        expect(sameList(listOf(p.db), savedOf(chain))).toBe(true)
        expect(listOf(p.db)).toHaveLength(choice === 'both' ? 3 : 2)
        expect(await run(p, 1)).toEqual(['idle'])
        expect(await run(q, 1)).toEqual(['idle'])
    })

    test.each(['busy', 'unwinding'] as const)('C-R14 both pages hold C with no base record and it is %s here: the run waits, then asks', async (kind) => {
        const { chain, db, old } = await bothAdded()
        const state = conversationHostState()
        state[kind].add('C')
        const run = ask(chain, db, old, { state })
        expect(run.prepared.kind).toBe('ready')
        expect(conversationWaitsOf(run)).toEqual(['C'])
        expect(stepsOf(run)).toBe(0)
        expect(guardOf(run)).toEqual([])
        state[kind].clear()
        expect(rowsOf(ask(chain, db, old, { state })).map(row => row.id)).toEqual(['conversation:C'])
    })

    test('C-R14 the same conversation added by both pages waits while it is busy, then converges', async () => {
        const chain = seedChain([conv('A')])
        const db = dbAt(chain)
        const old = oldAt(chain)
        listOf(db).push(conv('C'))
        await commit(chain, list => list.push(conv('C')))
        const state = conversationHostState()
        state.busy.add('C')
        expect(conversationWaitsOf(ask(chain, db, old, { state }))).toEqual(['C'])
        state.busy.clear()
        takeHead(chain, db, old, { state, collect: true })
        expect(state.events).toEqual(['taken:C'])
    })

    test.each([
        ['a copy of a duplicated id', 'dup'],
        ['a damaged conversation', 'held'],
    ] as const)('C-G3 %s held as a placeholder keeps its reference and place after each choice', async (_name, kind) => {
        for (const choice of ['mine', 'theirs', 'both'] as const) {
            let chain: Chain, db: Database, old: PreviousEncoding, id: string, at: number
            if (kind === 'dup') {
                ({ chain, db, old } = await dupWorld())
                id = 'A'
                at = 1
                editTurn(listOf(db), id, 'mine')
                await commit(chain, list => editTurn(list, id, 'theirs'))
            } else {
                const world = await heldWorld()
                chain = world.chain
                db = world.db
                old = world.ack
                id = 'Y'
                at = 0
                editTurn(listOf(db), id, 'mine')
                await peerEditsY(world, 'theirs')
            }
            const held = listOf(db)[at]
            settle(chain, db, old, choice)
            expect(listOf(db)).toContain(held)
            expect(idsOf(db)).toEqual(kind === 'dup'
                ? [...(choice === 'both' ? ['copy-1'] : []), 'A', 'A', 'B', 'C']
                : ['X', ...(choice === 'both' ? ['copy-1'] : []), 'Y'])
            expect(listOf(db)[at + (kind === 'dup' && choice === 'both' ? 1 : 0)]).toBe(held)
        }
    })

    test('C-G5 the states that did not wait still do not (compatibility guard: passes before and after)', async () => {
        const run = (chain: Chain, db: Database, old: PreviousEncoding, state: ConversationHostState, options: Partial<AttemptOptions> = {}): Attempt =>
            attemptReading(chain, { db, old, target: leanTarget(chain, old), state, ...options })
        const world = async (mine: (list: Obj[]) => void, peer: (list: Obj[]) => void) => {
            const chain = seedChain([conv('A'), conv('B')])
            const db = dbAt(chain)
            const old = oldAt(chain)
            mine(listOf(db))
            await commit(chain, peer)
            return { chain, db, old }
        }
        const nothing = (): void => {}
        const ready = (attempted: Attempt): void => {
            expect(attempted.prepared.kind).toBe('ready')
            expect(conversationWaitsOf(attempted)).toBeNull()
        }
        const state = (kind: 'busy' | 'unwinding', id: string): ConversationHostState => {
            const held = conversationHostState()
            held[kind].add(id)
            return held
        }
        // Busy: a conversation only this page holds, and one both pages deleted.
        const only = await world(list => list.push(conv('M')), list => editTurn(list, 'A', 'peer'))
        ready(run(only.chain, only.db, only.old, state('busy', 'M')))
        const gone = await world(list => remove(list, 'B'), list => remove(list, 'B'))
        ready(run(gone.chain, gone.db, gone.old, state('busy', 'B')))
        // Unwinding only: taken, dropped, kept, taken and converged at once.
        for (const [mine, peer] of [
            [nothing, (list: Obj[]) => editTurn(list, 'A', 'peer')],
            [nothing, (list: Obj[]) => remove(list, 'A')],
            [(list: Obj[]) => editTurn(list, 'A', 'mine'), (list: Obj[]) => remove(list, 'A')],
        ] as Array<[(list: Obj[]) => void, (list: Obj[]) => void]>) {
            const one = await world(mine, peer)
            ready(run(one.chain, one.db, one.old, state('unwinding', 'A')))
        }
        const added = await world(nothing, list => list.push(conv('Z')))
        ready(run(added.chain, added.db, added.old, state('unwinding', 'Z')))
        const importScheduled = await scheduledImporter()
        const chain = seedChain([conv('X'), conv('Y')])
        const db = dbAt(chain)
        const old = oldAt(chain)
        const peerDb = dbAt(chain)
        importScheduled(peerDb, 'X', { key: 'k1', now: 200 })
        await commit(chain, () => { }, peerDb)
        importScheduled(db, 'X', { key: 'k1', now: 100 })
        ready(run(chain, db, old, state('unwinding', 'X')))
        const changed = await world(list => editTurn(list, 'A', 'mine'), list => editTurn(list, 'A', 'theirs'))
        expect(parkReason(run(changed.chain, changed.db, changed.old, state('unwinding', 'A')))).toBe('conversations')
    })
})

describe('C-U2 the row names a side chat\'s or an import\'s subject', () => {
    const cases: Array<[string, Obj, ConversationSubject | null]> = [
        ['an ordinary conversation', {}, null],
        ['a side chat about a character', { sideChatOf: { k: 'character', id: 'alice' } }, { kind: 'character', name: 'Alice' }],
        ['an import of a character\'s Iris chat', { importedFrom: 'dialogue:alice' }, { kind: 'character', name: 'Alice' }],
        ['a side chat about a group', { sideChatOf: { k: 'group', id: 'duo' } }, { kind: 'group', name: 'Duo' }],
        ['an import of a group\'s Iris chat', { importedFrom: 'dialogue:duo' }, { kind: 'group', name: 'Duo' }],
        ['a character with a blank name', { sideChatOf: { k: 'character', id: 'blank' } }, { kind: 'character', name: '' }],
        ['a removed character', { sideChatOf: { k: 'character', id: 'gone' } }, { kind: 'character', name: null }],
        ['an import whose holder is gone', { importedFrom: 'dialogue:gone' }, { kind: 'character', name: null }],
        ['a removed group', { sideChatOf: { k: 'group', id: 'gone' } }, { kind: 'group', name: null }],
        ['a general side chat', { sideChatOf: { k: 'general' } }, null],
        ['a general import', { importedFrom: 'current_dialogue' }, null],
        ['an unreadable key', { sideChatOf: 7 }, null],
        ['an unreadable import marker', { importedFrom: 7 }, null],
    ]

    test.each(cases)('%s', async (_name, record, subject) => {
        const { chain, db, old } = await bothEdited([conv('A', 2, { mode: 'hybrid', title: 'Iris history (Copy)', ...record }), conv('B')])
        ;(db.characters as unknown as Obj[]).push({ chaId: 'alice', name: 'Alice' }, { chaId: 'duo', type: 'group', name: 'Duo' }, { chaId: 'blank', name: '' })
        expect(rowsOf(ask(chain, db, old))[0]?.label).toEqual({ kind: 'conversation', title: 'Iris history (Copy)', subject })
    })
})

// ---- the test-side conversation oracle: it fails on a wrong apply ----

describe('N2-S SN2 the oracle fails on a wrong apply (diagnostic)', () => {
    test('a taken copy overwritten with this page\'s pre-take copy after a converge fails clause (a)', async () => {
        const importScheduled = await scheduledImporter()
        const chain = seedChain([conv('X'), conv('Y')])
        const old = oldAt(chain)
        const db = dbAt(chain)
        const peerDb = dbAt(chain)
        importScheduled(peerDb, 'X', { key: 'k1', now: 200, usageTokens: 7 })
        await commit(chain, () => { }, peerDb)
        importScheduled(db, 'X', { key: 'k1', now: 100, usageTokens: 7 })
        const mine = await mineBeforeOf(db, old, P)
        const preTake = structuredClone(listOf(db)[0])
        const run = takeHead(chain, db, old)
        await expectConversationOracle(chain, run, mine)
        listOf(db)[0] = preTake
        await expect(expectConversationOracle(chain, run, mine)).rejects.toThrow(/conversation X/)
    })

    test('a Flow 2 take (this page deleted A, the peer changed it) overwritten with the deleted copy fails clause (a)', async () => {
        const chain = seedChain([conv('A'), conv('B')])
        const old = oldAt(chain)
        const db = dbAt(chain)
        const deleted = structuredClone(find(listOf(db), 'A'))
        remove(listOf(db), 'A')
        await commit(chain, (list) => {
            retitle(list, 'A', 'theirs')
            editTurn(list, 'A', 'peer edit of A')
        })
        const mine = await mineBeforeOf(db, old, P)
        const run = takeHead(chain, db, old)
        await expectConversationOracle(chain, run, mine)
        listOf(db)[0] = deleted
        await expect(expectConversationOracle(chain, run, mine)).rejects.toThrow(/conversation A/)
    })

    test('a placeholder replaced by a copy fails clause (b), and a kept changed conversation that is gone fails clause (c)', async () => {
        const world = await heldWorld()
        await peerEditsY(world, 'peer edit of Y')
        const mine = await mineBeforeOf(world.db, world.ack, P)
        const run = takeHead(world.chain, world.db, world.ack)
        await expectConversationOracle(world.chain, run, mine)
        listOf(world.db)[0] = structuredClone(listOf(world.db)[0])
        await expect(expectConversationOracle(world.chain, run, mine)).rejects.toThrow(/placeholder keeps its reference/)

        const chain = seedChain([conv('A'), conv('B')])
        const db = dbAt(chain)
        const old = oldAt(chain)
        editTurn(listOf(db), 'B', 'my edit of B')
        await commit(chain, list => editTurn(list, 'A', 'peer edit of A'))
        const mineB = await mineBeforeOf(db, old, P)
        const taken = takeHead(chain, db, old)
        await expectConversationOracle(chain, taken, mineB)
        listOf(db).splice(1, 1)
        await expect(expectConversationOracle(chain, taken, mineB)).rejects.toThrow(/still this page's object/)
    })
})
// ---- the loop ----

describe('R6 the real save loop takes the peer\'s change and does not commit it back', () => {
    test('R6 a peer edit of a conversation: applied, no commit follows, every page the key names is stored', async () => {
        hostHandle.host.state.conversations = conversationHostState()
        const w = await mergeWorld({
            before: async (page) => {
                await page.commitEdit((db) => { listOf(db).push(conv('A'), conv('B')) })
            },
        })
        const outcome = await peerCommits(w, (db) => { editTurn(listOf(db), 'A', 'peer edit of A') })
        expect(outcome.kind).toBe('applied')
        const key = (await parsedKey(w.memory)).current?.key
        expect(turnsOf(listOf(w.b.db)[0])[1].content).toBe('peer edit of A')
        await sleepMs(150)
        expect((await parsedKey(w.memory)).current?.key).toBe(key)
        expect(w.world.state.saved).toBe(0)
        expect(w.world.crashed).toEqual([])
        // The committed manifest's own walk: every page it names, and every record and chunk those name, is in the store.
        const manifestBytes = (await w.memory.readUnits([key ?? ''])).get(key ?? '')
        const manifest = readUnit(manifestBytes as Uint8Array, UNIT_TYPE.manifest)
        expect(manifest.status).toBe('ok')
        const pages = manifest.status === 'ok' ? (manifest.value.body as Manifest).fixed.utilityConversations ?? [] : []
        expect(pages.length).toBeGreaterThan(0)
        const pageKeys = pages.map(ref => keyOfRef(ref))
        const pageUnits = await w.memory.readUnits(pageKeys)
        const wanted: string[] = []
        for (const pageKey of pageKeys) {
            const page = readUnit(pageUnits.get(pageKey) as Uint8Array, UNIT_TYPE.utilityConversationPage)
            expect(page.status).toBe('ok')
            for (const entry of page.status === 'ok' ? (page.value.body as ConversationPage).conversations : []) {
                wanted.push(keyOfRef(entry.record), ...entry.chunks.map(ref => keyOfRef(ref)))
            }
        }
        const present = await w.memory.readUnits(wanted)
        for (const unitKey of wanted) {
            expect(present.get(unitKey), unitKey).toBeTruthy()
        }
    })
})
