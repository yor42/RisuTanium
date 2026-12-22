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
    appendTurn, attempt, bigTurn, commit, conv, conversationHostState, dbAt, editTurn, encodeOver, ffSetup, ffTeardown, find, heldWorld, idsOf, insertAfter, leanTarget, listOf,
    mergeWorld, oldAt, OPS, P, parkReason, peerCommits, peerEditsY, peerRebootEdits, planOver, remove, repaged, retitle, sameList, savedOf, seedChain, sleepMs, sourceOf,
    takeHead, turnsOf, scheduledImporter, conversationWaitsOf,
    type Attempt, type Chain, type ScheduledImport,
} from './ffFixtures'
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
        const run = takeHead(chain, db, old)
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
        const run = takeHead(chain, db, old)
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
        const run = takeHead(chain, db, old)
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
        const run = takeHead(world.chain, world.db, world.ack)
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
        const run = takeHead(chain, db, old)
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
        takeHead(chain, db, old)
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
            const run = takeHead(chain, db, old)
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

    test('G2a this page deleted A, the peer edited it: parks', async () => {
        const chain = seedChain([conv('A'), conv('B')])
        const db = dbAt(chain)
        const old = oldAt(chain)
        remove(listOf(db), 'A')
        // Record and chunk both change, so every unit of the peer's A is in the read source.
        await commit(chain, (list) => {
            retitle(list, 'A', 'theirs')
            editTurn(list, 'A', 'theirs')
        })
        expect(parkReason(attempt(chain, { db, old, target: leanTarget(chain, old) }))).toBe('conversations')
        expect(idsOf(db)).toEqual(['B'])
    })

    test('G2b the peer removed A, this page edited it: parks', async () => {
        const chain = seedChain([conv('A'), conv('B')])
        const db = dbAt(chain)
        const old = oldAt(chain)
        editTurn(listOf(db), 'A', 'mine')
        await commit(chain, list => remove(list, 'A'))
        const run = attempt(chain, { db, old, target: leanTarget(chain, old) })
        expect(parkReason(run)).toBe('conversations')
        expect(run.state?.events).toEqual([])
    })

    test('G6 both pages created C: parks', async () => {
        const reason = await parked(async (chain, db, old) => {
            listOf(db).push(conv('C', 2, { title: 'mine' }))
            await commit(chain, list => list.push(conv('C', 3, { title: 'theirs' })))
            return attempt(chain, { db, old, target: leanTarget(chain, old) })
        })
        expect(reason).toBe('conversations')
    })

    test('G12 both pages imported the same conversations: parks', async () => {
        const reason = await parked(async (chain, db, old) => {
            listOf(db).push(conv('I1'), conv('I2'))
            await commit(chain, list => list.push(conv('I1'), conv('I2')))
            return attempt(chain, { db, old, target: leanTarget(chain, old) })
        })
        expect(reason).toBe('conversations')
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

    test('G10 a peer add of an id this page tombstoned: parks', async () => {
        const chain = seedChain([conv('A')])
        const old = oldAt(chain)
        await commit(chain, list => list.push(conv('Z')))
        const state = conversationHostState()
        state.tombstoned.add('Z')
        expect(parkReason(attempt(chain, { db: dbAt(chain, 0), old, target: leanTarget(chain, old), state }))).toBe('conversations')
        expect(attempt(chain, { db: dbAt(chain, 0), old, target: leanTarget(chain, old) }).prepared.kind).toBe('ready')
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
        const run = takeHead(chain, db, old)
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
        const run = takeHead(world.chain, world.db, world.old, { target })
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
