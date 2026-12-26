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

import type { JsonObject } from 'src/ts/storage/blockFrame'
import type { Database } from 'src/ts/storage/database.svelte'
import {
    assembleDatabase, encodeScoped, isWrittenUnit, planScopedEncode, previousFrom, unitMapSource,
    type EncodedTree, type PreviousEncoding,
} from 'src/ts/storage/store2/codec'
import { applyVerified } from 'src/ts/storage/store2/fastForward/apply'
import { createGuardB } from 'src/ts/storage/store2/fastForward/guard'
import { createFastForward } from 'src/ts/storage/store2/fastForward'
import { createMemoryBackend, type MemoryBackend } from 'src/ts/storage/store2/backend'
import { getActiveStore2Save } from 'src/ts/storage/store2/saveActive'
import { advancePrevious } from 'src/ts/storage/store2/fastForward/advancePrevious'
import { prepareFastForward } from 'src/ts/storage/store2/fastForward/prepare'
import { defaultKeyEnv, encodeUnit, FRAME_HEADER_BYTES, readUnit, UNIT_TYPE } from 'src/ts/storage/store2/format'
import { bootThroughDispatch, createClock, seedTree, testEnv } from '../store2SaveKit'
import { previousOfTree, type StoredTree } from 'src/ts/storage/store2/previousOfTree'
import { readTreeBytes } from 'src/ts/storage/store2/treeBytes'
import { asDatabase, buildSmall, encodeWith, fakeLists, mulberry32, seededEnv, storeOf, type Obj } from './codecFixtures'
import { ffSetup, ffTeardown, ffWorld, handOver, mergeWorld, peerCommits, resolver, runSpyOf, SCOPE, signal, sleepMs, snapshotOf, testHost, type MergeWorld } from './ffFixtures'
import { chaIdOf, chars, parsedKey, until } from './lineFixtures'

/**
 * Utility workspaces under the fast-forward: a workspace list only the peer changed is taken whole, this page's unchanged
 * objects are kept, and the advanced encoding equals the peer tree's own; a list this page changed too is merged.
 * Labels: R reproducer (fails on a base without the feature), G guard, N new-rule test (scratch mutants).
 */

const NOW = 1_700_000_000_000

function file(id: string, path: string, text: string): Obj {
    return { id, path, text, size: new TextEncoder().encode(text).length, mtime: 5 }
}

function workspaces(): Obj[] {
    return [
        { id: 'w1', name: 'First', createdAt: 1000, files: [file('f1', 'AGENTS.md', 'rules'), file('f2', 'notes/a.md', 'note')] },
        { id: 'w2', name: 'Second', createdAt: 2000, files: [file('f3', 'x.txt', 'ex')] },
    ]
}

function clone<T>(value: T): T {
    return JSON.parse(JSON.stringify(value)) as T
}

function profile(): Obj {
    return { ...clone(buildSmall(4) as unknown as Obj), utilityWorkspaces: workspaces() }
}

const workspaceList = (db: Obj | Database): { files: Obj[] }[] => (db as unknown as { utilityWorkspaces: { files: Obj[] }[] }).utilityWorkspaces

/** The tree a peer committed, as the page reads it: the units that tree wrote, nothing else. */
function changedOnly(tree: EncodedTree): StoredTree {
    return { manifestKey: tree.manifestKey, manifest: tree.manifest, source: unitMapSource(tree.units.filter(isWrittenUnit)) }
}

function fullOf(tree: EncodedTree, ...trees: EncodedTree[]): StoredTree {
    return { manifestKey: tree.manifestKey, manifest: tree.manifest, source: storeOf(...trees, tree) }
}

async function nextTree(previous: EncodedTree, db: Obj, seq: number): Promise<EncodedTree> {
    return encodeScoped(
        asDatabase(db),
        { env: seededEnv(seq), lists: fakeLists, seq, createdAt: NOW, previous: previousFrom(previous) },
        { modules: false, characters: new Set<string>() },
    )
}

function expectSamePrevious(actual: PreviousEncoding, expected: PreviousEncoding): void {
    expect([...actual.units.keys()].sort()).toEqual([...expected.units.keys()].sort())
    for (const [identity, unit] of expected.units) {
        expect(actual.units.get(identity), identity).toEqual(unit)
    }
    expect(actual.objects).toEqual(expected.objects)
}

const WORKSPACE_IDENTITIES = ['ws:w1', 'ws:w2', 'wsf:w1:f1', 'wsf:w1:f2', 'wsf:w2:f3']

type Extras = ReadonlyMap<string, JsonObject>
const EXTRAS: Extras = new Map([['w1', { future: 'one' }], ['w2', { future: 'two' }]])

/** The tree as a writer that keeps `extras` as top-level fields of those workspace records would build on. */
function withExtras(tree: EncodedTree, extras: Extras): EncodedTree {
    return { ...tree, index: { ...tree.index, objects: { ...tree.index.objects, workspaces: extras } } }
}

/** The trees a `extrasTree` answer was built over. */
const chains = new Map<EncodedTree, EncodedTree[]>()

/** The profile's tree with `extras` in its records, written by the real encoder over its first tree. */
async function extrasTree(extras: Extras): Promise<EncodedTree> {
    const first = encodeWith(asDatabase(profile()))
    const tree = await nextTree(withExtras(first, extras), profile(), 50)
    chains.set(tree, [first])
    return tree
}

type Edit = (db: Obj) => Extras | void
/** The extras an edit answered, or `fallback` when it only changed the profile. */
const extrasOr = (made: Extras | void, fallback: Extras): Extras => made instanceof Map ? made : fallback
const listOfDb = (db: Obj): Obj[] => db.utilityWorkspaces as Obj[]
const filesAt = (db: Obj, index: number): Obj[] => listOfDb(db)[index].files as Obj[]
let serial = 0

const EDITS: Array<[string, Edit]> = [
    ['a text edit', (db) => { if (listOfDb(db).length > 0) { filesAt(db, 0).splice(0, 1, file('f1', 'AGENTS.md', `edit ${++serial}`)) } }],
    ['a rename', (db) => { if (listOfDb(db).length > 0) { listOfDb(db)[0].name = `Renamed ${++serial}` } }],
    ['a file add', (db) => { if (listOfDb(db).length > 0) { const id = `n${++serial}`; filesAt(db, 0).push(file(id, `${id}.md`, id)) } }],
    ['a file delete', (db) => { if (listOfDb(db).length > 0) { filesAt(db, 0).pop() } }],
    ['a workspace add', (db) => { const id = `n${++serial}`; (db.utilityWorkspaces as Obj[]).push({ id, name: id, createdAt: 3, files: [file('f9', 'z.md', id)] }) }],
    ['a workspace delete', (db) => { listOfDb(db).shift() }],
    ['a reorder', (db) => { listOfDb(db).reverse() }],
    ['a delete of all', (db) => { db.utilityWorkspaces = [] }],
    ['a config change', (db) => { if (listOfDb(db).length > 0) { listOfDb(db)[0].config = { v: 1, denyTools: [`tool_${++serial}`] } } }],
    ['record extras changed', () => new Map([['w1', { future: `changed ${++serial}` }], ['w2', { future: 'two' }]])],
]

describe('T7b advancePrevious over a peer tree', () => {
    test('R: a peer change elsewhere carries every workspace unit over, equal to the previous of the whole peer tree', async () => {
        const first = encodeWith(asDatabase(profile()))
        const db = profile()
        ;((db.botPresets as Obj[])[1]).temperature = 999
        const second = await nextTree(first, db, 2)
        const advanced = advancePrevious(previousOfTree(fullOf(first)), changedOnly(second))
        for (const identity of WORKSPACE_IDENTITIES) {
            expect(advanced.units.get(identity), identity).toEqual(previousOfTree(fullOf(first)).units.get(identity))
        }
        expectSamePrevious(advanced, previousOfTree(fullOf(second, first)))
    })

    test.each(EDITS)('R: W-R1 %s: the advance equals the previous of the whole peer tree', async (_name, edit) => {
        const first = await extrasTree(EXTRAS)
        const db = profile()
        const extras = extrasOr(edit(db), EXTRAS)
        const second = await nextTree(withExtras(first, extras), db, 2)
        const old = previousOfTree(fullOf(first, ...chains.get(first) ?? []))
        const advanced = advancePrevious(old, changedOnly(second))
        expectSamePrevious(advanced, previousOfTree(fullOf(second, first, ...chains.get(first) ?? [])))
    })

    test('R: W-R1 a chain of random edits advances to the previous of each whole peer tree', async () => {
        const random = mulberry32(2699)
        const trees: EncodedTree[] = [await extrasTree(EXTRAS)]
        trees.push(...chains.get(trees[0]) ?? [])
        const db = profile()
        let acknowledged = previousOfTree(fullOf(trees[0], ...trees.slice(1)))
        let head = trees[0]
        for (let step = 0; step < 24; step++) {
            const [, edit] = EDITS[Math.floor(random() * EDITS.length)]
            const extras = extrasOr(edit(db), head.index.objects.workspaces ?? new Map())
            const next = await nextTree(withExtras(head, extras), db, 3 + step)
            trees.push(next)
            head = next
            acknowledged = advancePrevious(acknowledged, changedOnly(next))
            expectSamePrevious(acknowledged, previousOfTree(fullOf(next, ...trees.slice(0, -1))))
        }
    })

    test('G: a store that never held a workspace advances as before and registers none', async () => {
        const first = encodeWith(buildSmall(4))
        const db = clone(buildSmall(4) as unknown as Obj)
        ;((db.botPresets as Obj[])[1]).temperature = 999
        const second = await nextTree(first, db, 2)
        const advanced = advancePrevious(previousOfTree(fullOf(first)), changedOnly(second))
        expect([...advanced.units.keys()].filter(identity => identity.startsWith('ws'))).toEqual([])
        expectSamePrevious(advanced, previousOfTree(fullOf(second, first)))
    })
})

describe('T7b the fast-forward over a store that holds workspaces', () => {
    beforeEach(() => { ffSetup() })
    afterEach(() => { ffTeardown() })

    async function worldWithWorkspaces() {
        const world = await ffWorld()
        await world.page.commitEdit((db) => { (db as unknown as Obj).utilityWorkspaces = workspaces() })
        return world
    }

    /**
     * `prepareFastForward` over the booted page's acknowledged encoding and the peer tree's own previous. `mine` edits this
     * page's database after the boot; `seam: false` gives a host without the workspace seam.
     */
    async function runAfterPeer(peer: (db: Database) => void, options: { mine?: (db: Obj) => void, seam?: boolean, old?: (old: PreviousEncoding) => void, advance?: boolean } = {}) {
        const world = await worldWithWorkspaces()
        const key = await parsedKey(world.memory)
        const read = await readTreeBytes(world.memory, key.current?.key ?? '')
        if (read.status !== 'ok') {
            throw new Error(`The tree read ${read.status}.`)
        }
        const old = previousOfTree(read.tree)
        options.old?.(old)
        const db = assembleDatabase(read.tree.manifest, read.tree.source)
        options.mine?.(db as unknown as Obj)
        const edited = await world.page.commitEdit(peer)
        const peerRead = await readTreeBytes(world.memory, edited.current?.key ?? '')
        if (peerRead.status !== 'ok') {
            throw new Error(`The peer tree read ${peerRead.status}.`)
        }
        const { host, state } = testHost()
        state.noWorkspaces = options.seam === false
        const next = options.advance === true ? advancePrevious(old, peerRead.tree) : previousOfTree(peerRead.tree)
        const prepared = prepareFastForward({
            db, old, target: peerRead.tree, next, host, replyOwners: new Set(), env: defaultKeyEnv, lists: fakeLists,
        })
        return { prepared, db: db as unknown as Obj, old, next, target: peerRead.tree, state }
    }

    const prepareAfterPeer = async (peer: (db: Database) => void) => (await runAfterPeer(peer)).prepared

    test.each(EDITS.filter(([name]) => name !== 'record extras changed'))('R: W-R3 %s by the peer is taken: the list is the peer\'s, unchanged workspaces keep their objects', async (_name, edit) => {
        let before: Obj[] = []
        let beforeJson: string[] = []
        const run = await runAfterPeer((db) => { edit(db as unknown as Obj) }, {
            mine: (db) => {
                before = [...listOfDb(db)]
                beforeJson = before.map(item => JSON.stringify(item))
            },
        })
        expect(run.prepared.kind).toBe('ready')
        if (run.prepared.kind !== 'ready') {
            return
        }
        expect(applyVerified(run.prepared.steps).result).toBe('applied')
        expect(run.prepared.oracle.every(check => check())).toBe(true)
        const expected = (assembleDatabase(run.target.manifest, run.target.source) as unknown as Obj).utilityWorkspaces ?? []
        expect(JSON.parse(JSON.stringify(run.db.utilityWorkspaces))).toEqual(expected)
        for (const item of run.db.utilityWorkspaces as Obj[]) {
            const at = before.findIndex(held => held.id === item.id)
            if (at >= 0 && JSON.stringify(item) === beforeJson[at]) {
                expect(item).toBe(before[at])
            }
        }
        const plan = await planScopedEncode(run.db as unknown as Database, { env: seededEnv(900), lists: fakeLists, seq: 9, createdAt: NOW, previous: run.next }, SCOPE)
        expect([...plan.written.keys()].filter(identity => identity.startsWith('ws'))).toEqual([])
    })

    test('R: W-R3 a list the peer only reordered keeps both objects in the peer\'s order', async () => {
        let before: Obj[] = []
        const run = await runAfterPeer((db) => { listOfDb(db as unknown as Obj).reverse() }, { mine: (db) => { before = [...listOfDb(db)] } })
        if (run.prepared.kind !== 'ready') {
            throw new Error(`The prepare came to ${run.prepared.kind}.`)
        }
        applyVerified(run.prepared.steps)
        const after = run.db.utilityWorkspaces as Obj[]
        expect(after).toHaveLength(2)
        expect(after[0]).toBe(before[1])
        expect(after[1]).toBe(before[0])
    })

    test.each<[string, (db: Obj) => void]>([
        ['a changed text', (db) => { filesAt(db, 1)[0].text = 'mine' }],
        ['a rename', (db) => { listOfDb(db)[1].name = 'mine' }],
        ['a new workspace', (db) => { listOfDb(db).push({ id: 'w9', name: 'mine', createdAt: 9, files: [] }) }],
        ['another order', (db) => { listOfDb(db).reverse() }],
        ['another config', (db) => { listOfDb(db)[1].config = { v: 1, denyTools: ['mine'] } }],
    ])('R: W-R4 this page holds %s: the peer\'s workspace change is merged with it', async (name, mine) => {
        const run = await runAfterPeer((db) => { workspaceList(db)[0].files[0].text = 'peer edit' }, { mine })
        if (run.prepared.kind !== 'ready') {
            throw new Error(`The prepare came to ${run.prepared.kind}.`)
        }
        expect(applyVerified(run.prepared.steps).result).toBe('applied')
        expect(run.prepared.oracle.every(check => check())).toBe(true)
        const expected = clone({ utilityWorkspaces: workspaces() }) as unknown as Obj
        filesAt(expected, 0)[0].text = 'peer edit'
        // No page can reorder the list, so of a list in another order the peer's order stands.
        if (name !== 'another order') {
            mine(expected)
        }
        const textsOf = (list: unknown) => (list as Array<Obj & { files: Obj[] }>).map(workspace => ({ ...workspace, files: workspace.files.map(item => [item.path, item.text]) }))
        expect(textsOf(run.db.utilityWorkspaces)).toEqual(textsOf(expected.utilityWorkspaces))
    })

    test('R: W-R5 a base file unit without a digest and an unchanged list is taken, and the file is written again by the next save', async () => {
        const run = await runAfterPeer((db) => { workspaceList(db)[0].files[0].text = 'peer edit' }, {
            old: (old) => { delete (old.units.get('wsf:w2:f3') as { digest?: string }).digest },
            advance: true,
        })
        if (run.prepared.kind !== 'ready') {
            throw new Error(`The prepare came to ${run.prepared.kind}.`)
        }
        expect(applyVerified(run.prepared.steps).result).toBe('applied')
        expect(run.prepared.oracle.every(check => check())).toBe(true)
        const plan = await planScopedEncode(run.db as unknown as Database, { env: seededEnv(904), lists: fakeLists, seq: 9, createdAt: NOW, previous: run.prepared.next ?? run.next }, SCOPE)
        expect([...plan.written.keys()]).toContain('wsf:w2:f3')
    })

    test('G: W-R10 a host without the workspace seam parks', async () => {
        const run = await runAfterPeer((db) => { workspaceList(db)[0].files[0].text = 'peer edit' }, { seam: false })
        expect(run.prepared).toEqual({ kind: 'park', reason: 'workspaces' })
    })

    test('G: the prepare does not park a peer change that leaves the workspace list alone', async () => {
        const prepared = await prepareAfterPeer((db) => { chars(db)[1].personality = 'peer card' })
        expect(prepared.kind === 'park' ? prepared.reason : prepared.kind).not.toBe('workspaces')
    })

    test('R: W-R8 the guard entries are the files edited or deleted, and only an old list put back hits them', async () => {
        const run = await runAfterPeer((db) => {
            const list = listOfDb(db as unknown as Obj)
            ;(list[0].files as Obj[])[0].text = 'peer edit'
            list.pop()
        })
        if (run.prepared.kind !== 'ready') {
            throw new Error(`The prepare came to ${run.prepared.kind}.`)
        }
        expect(run.prepared.guard.map(entry => entry.kind === 'unit' ? entry.identity : entry.path).sort()).toEqual(['wsf:w1:f1', 'wsf:w2:f3'])
        const stale = clone(run.db)
        applyVerified(run.prepared.steps)
        const armed = createGuardB(() => 0)
        armed.arm(run.prepared.guard)
        const hits = async (db: Obj): Promise<boolean> => {
            const plan = await planScopedEncode(db as unknown as Database, { env: seededEnv(901), lists: fakeLists, seq: 9, createdAt: NOW, previous: run.next }, SCOPE)
            return armed.check(plan.written, () => undefined) !== null
        }
        const fresh = clone(run.db)
        ;(filesAt(fresh, 0))[0].text = 'a different new edit'
        expect(await hits(fresh)).toBe(false)
        const staleText = clone(run.db)
        ;(filesAt(staleText, 0))[0].text = 'rules'
        expect(await hits(staleText)).toBe(true)
        const staleDeletion = clone(run.db)
        ;(staleDeletion.utilityWorkspaces as Obj[]).push(clone((stale.utilityWorkspaces as Obj[])[1]))
        expect(await hits(staleDeletion)).toBe(true)
    })

    test('N: W-R9 a peer tree that lists a workspace twice parks as `oracle` and the list is the one before', async () => {
        const w = await mergeWorld({ before: async (page) => { await page.commitEdit((db) => { (db as unknown as Obj).utilityWorkspaces = workspaces() }) } })
        const before = JSON.stringify(workspaceList(w.b.db))
        const manifest = w.b.context.encoder.manifestKey
        const calls = w.run.mock.calls.length
        const committed = await w.page.commitEdit((db) => { workspaceList(db)[0].files[0].text = 'peer edit' })
        const key = committed.current?.key ?? ''
        const memory = w.memory as MemoryBackend
        const parsed = readUnit(memory.snapshot().get(key) as Uint8Array, UNIT_TYPE.manifest)
        if (parsed.status !== 'ok') {
            throw new Error('The manifest does not read.')
        }
        const body = structuredClone(parsed.value.body) as unknown as { fixed: { workspaces: unknown[] } }
        body.fixed.workspaces = [body.fixed.workspaces[0], body.fixed.workspaces[0]]
        memory.poke(key, encodeUnit(UNIT_TYPE.manifest, body))
        signal(w.world)
        await until(() => w.run.mock.calls.length > calls, 'the fast-forward run', 8000)
        expect(await w.run.mock.results[calls].value).toEqual({ kind: 'park', reason: 'oracle' })
        expect(JSON.stringify(workspaceList(w.b.db))).toBe(before)
        expect(w.b.context.encoder.manifestKey).toBe(manifest)
    })

    test('R: W-R14 the run takes a peer change to a workspace with no prompt and no commit, and the encoder holds the peer\'s units', async () => {
        const w = await mergeWorld({ before: async (page) => { await page.commitEdit((db) => { (db as unknown as Obj).utilityWorkspaces = workspaces() }) } })
        const outcome = await peerCommits(w, (db) => { workspaceList(db)[0].files[0].text = 'peer edit' })
        expect(outcome).toEqual({ kind: 'applied' })
        expect(workspaceList(w.b.db)[0].files[0].text).toBe('peer edit')
        const key = (await parsedKey(w.memory)).current?.key
        expect(w.b.context.encoder.manifestKey).toBe(key)
        const peerRead = await readTreeBytes(w.memory, key ?? '')
        if (peerRead.status !== 'ok') {
            throw new Error(`The peer tree read ${peerRead.status}.`)
        }
        const theirs = previousOfTree(peerRead.tree)
        for (const identity of WORKSPACE_IDENTITIES) {
            expect(w.b.context.encoder.acknowledged().units.get(identity)?.key, identity).toBe(theirs.units.get(identity)?.key)
        }
        await sleepMs(300)
        expect((await parsedKey(w.memory)).current?.key).toBe(key)
        expect(w.world.state.saved).toBe(0)
        expect(w.b.peer.asked).toEqual([])
        expect(w.b.peer.clean).toEqual([])
        expect(w.world.crashed).toEqual([])
    })

    test('R: the run takes a peer change elsewhere, and the encoder still holds every workspace unit', async () => {
        const w = await mergeWorld({ before: async (page) => { await page.commitEdit((db) => { (db as unknown as Obj).utilityWorkspaces = workspaces() }) } })
        const before = new Map(WORKSPACE_IDENTITIES.map(identity => [identity, w.b.context.encoder.acknowledged().units.get(identity)?.key]))
        expect([...before.values()].every(key => key !== undefined)).toBe(true)
        const outcome = await peerCommits(w, (db) => { chars(db)[3].personality = 'peer card' })
        expect(outcome).toEqual({ kind: 'applied' })
        for (const identity of WORKSPACE_IDENTITIES) {
            expect(w.b.context.encoder.acknowledged().units.get(identity)?.key, identity).toBe(before.get(identity))
        }
        expect(workspaceList(w.b.db).map(item => item.files.length)).toEqual([2, 1])
    })
})

describe('the take of a workspace list beside a file this page could not read at boot', () => {
    beforeEach(() => { ffSetup() })
    afterEach(() => { ffTeardown() })

    /** A booted page whose boot left `wsf:w1:f2` without text, and the healthy tree the peer builds over. */
    async function flaggedWorld() {
        const memory = createMemoryBackend()
        const source = { ...profile(), archiveCharacters: false }
        const seeded = await seedTree(memory, clone(source) as unknown as Database, testEnv(createClock(), 4242), fakeLists)
        const damagedKey = seeded.tree.units.find(unit => unit.identity === 'wsf:w1:f2')?.key ?? ''
        const bytes = new Uint8Array(memory.snapshot().get(damagedKey) as Uint8Array)
        bytes[FRAME_HEADER_BYTES + 1] ^= 0xff
        memory.poke(damagedKey, bytes)
        const booted = await bootThroughDispatch(memory, { flagged: 'continue' })
        if (booted.result.kind !== 'store2') {
            throw new Error(`The boot answered ${booted.result.kind}.`)
        }
        const context = getActiveStore2Save()
        if (context?.encoder === undefined) {
            throw new Error('No save context.')
        }
        const old = context.encoder.acknowledged()
        const db = booted.result.database as unknown as Obj
        expect(Object.hasOwn(filesAt(db, 0)[1], 'text')).toBe(false)
        return { seeded, damagedKey, old, db, source }
    }

    async function take(peer: (db: Obj) => void) {
        const world = await flaggedWorld()
        const theirs = clone(world.source) as unknown as Obj
        peer(theirs)
        const tree = await nextTree(world.seeded.tree, theirs, 2)
        const target = changedOnly(tree)
        const next = advancePrevious(world.old, target)
        const { host } = testHost()
        const prepared = prepareFastForward({ db: world.db as unknown as Database, old: world.old, target, next, host, replyOwners: new Set(), env: defaultKeyEnv, lists: fakeLists })
        if (prepared.kind !== 'ready') {
            throw new Error(`The prepare came to ${prepared.kind} ${prepared.kind === 'park' ? prepared.reason : ''}.`)
        }
        expect(applyVerified(prepared.steps).result).toBe('applied')
        expect(prepared.oracle.every(check => check())).toBe(true)
        const plan = () => planScopedEncode(world.db as unknown as Database, { env: seededEnv(902), lists: fakeLists, seq: 9, createdAt: NOW, previous: next }, SCOPE)
        return { ...world, prepared, next, plan }
    }

    test('R: W-R6 the peer edits another file, then renames the unread one: taken, it stays without text and the next save names its old unit', async () => {
        for (const peer of [
            (db: Obj) => { filesAt(db, 0)[0].text = 'peer edit' },
            (db: Obj) => { filesAt(db, 0)[0].text = 'peer edit'; filesAt(db, 0)[1].path = 'notes/renamed.md' },
        ]) {
            ffTeardown()
            ffSetup()
            const run = await take(peer)
            expect(Object.hasOwn(filesAt(run.db, 0)[1], 'text')).toBe(false)
            expect(filesAt(run.db, 0)[0].text).toBe('peer edit')
            expect(run.next.units.get('wsf:w1:f2')?.key).toBe(run.damagedKey)
            const plan = await run.plan()
            expect([...plan.written.keys()].filter(identity => identity.startsWith('ws'))).toEqual([])
        }
    })

    test.each<[string, (db: Obj) => void]>([
        ['deletes', (db) => { filesAt(db, 0).pop() }],
        ['rewrites', (db) => { filesAt(db, 0)[1] = file('f2', 'notes/a.md', 'rewritten') }],
    ])('R: W-R19 the peer %s the unread file: taken, and a later save of another field does not hit the guard', async (verb, peer) => {
        const run = await take(peer)
        if (verb === 'rewrites') {
            expect(filesAt(run.db, 0)[1].text).toBe('rewritten')
        }
        const armed = createGuardB(() => 0)
        armed.arm(run.prepared.guard)
        ;(run.db as { username?: string }).username = 'changed later'
        expect(armed.check((await run.plan()).written, () => undefined)).toBeNull()
    })
})

describe('the unknown fields of a taken workspace', () => {
    beforeEach(() => { ffSetup() })
    afterEach(() => { ffTeardown() })

    test('R: W-R7 unknown workspace, file and record fields are there after the take and in this page\'s next record', async () => {
        const first = encodeWith(asDatabase(profile()))
        const theirs = profile()
        listOfDb(theirs)[0].futureWorkspace = 'w'
        filesAt(theirs, 0)[0].futureFile = 'f'
        const second = await nextTree(withExtras(first, new Map([['w1', { futureRecord: 'r' }]])), theirs, 2)
        const old = previousOfTree(fullOf(first))
        const db = assembleDatabase(first.manifest, storeOf(first)) as unknown as Obj
        const target = changedOnly(second)
        const next = advancePrevious(old, target)
        const { host } = testHost()
        const prepared = prepareFastForward({ db: db as unknown as Database, old, target, next, host, replyOwners: new Set(), env: defaultKeyEnv, lists: fakeLists })
        if (prepared.kind !== 'ready') {
            throw new Error(`The prepare came to ${prepared.kind}.`)
        }
        applyVerified(prepared.steps)
        expect(listOfDb(db)[0].futureWorkspace).toBe('w')
        expect(filesAt(db, 0)[0].futureFile).toBe('f')
        filesAt(db, 0)[0].text = 'mine, later'
        const later = await encodeScoped(db as unknown as Database, { env: seededEnv(903), lists: fakeLists, seq: 9, createdAt: NOW, previous: next }, SCOPE)
        const unit = later.units.find(candidate => candidate.identity === 'ws:w1')
        if (unit === undefined || !isWrittenUnit(unit)) {
            throw new Error('The record was not written.')
        }
        const parsed = readUnit(unit.bytes, UNIT_TYPE.workspace)
        const record = (parsed.status === 'ok' ? parsed.value.body : {}) as unknown as { futureRecord?: string, ws: Obj, files: Obj[] }
        expect([record.futureRecord, record.ws.futureWorkspace, record.files[0].futureFile]).toEqual(['r', 'w', 'f'])
    })
})

describe('T7c advancePrevious keeps the workspace record extras', () => {
    test('N: the advanced previous holds the old encoding\'s record extras when a peer change elsewhere advanced it', async () => {
        const first = encodeWith(asDatabase(profile()))
        const db = profile()
        ;((db.botPresets as Obj[])[1]).temperature = 999
        const second = await nextTree(first, db, 2)
        const old = previousOfTree(fullOf(first))
        const extras = new Map([['w1', { note: 'from a newer build' }]])
        old.objects = { ...old.objects, workspaces: extras }
        const advanced = advancePrevious(old, changedOnly(second))
        expect(advanced.objects?.workspaces).toEqual(extras)
    })
})

describe('the real loop over workspaces both pages changed (WL1, WL9)', () => {
    beforeEach(() => { ffSetup() })
    afterEach(() => { ffTeardown() })

    const workspaceWorld = (): Promise<MergeWorld> => mergeWorld({
        before: async (page) => { await page.commitEdit((db) => { (db as unknown as Obj).utilityWorkspaces = workspaces() }) },
    })

    /** What a write of the file tools leaves in an entry: the text, its size and a later `mtime`. */
    function write(db: Obj | Database, index: number, text: string): void {
        const entry = workspaceList(db)[0].files[index]
        entry.text = text
        entry.size = new TextEncoder().encode(text).length
        entry.mtime = (entry.mtime as number) + 1
    }

    const filesOf = (db: Obj | Database): unknown[][] => workspaceList(db)[0].files.map(entry => [entry.path, entry.text])
    const listOfStore = async (w: MergeWorld): Promise<unknown> => clone(workspaceList((await w.page.freeze()).db))
    const storeIs = async (w: MergeWorld, expected: unknown[][]): Promise<boolean> => JSON.stringify(filesOf((await w.page.freeze()).db)) === JSON.stringify(expected)

    test('R: WL1 two files, then a rename against an edit: applied, one own commit holds both changes, and nothing is asked', async () => {
        const w = await workspaceWorld()
        const held = resolver(w)

        write(w.b.db, 1, 'mine note')
        expect(await peerCommits(w, (db) => { write(db, 0, 'peer rules') })).toEqual({ kind: 'applied' })
        const first = [['AGENTS.md', 'peer rules'], ['notes/a.md', 'mine note']]
        expect(filesOf(w.b.db)).toEqual(first)
        await until(() => storeIs(w, first), 'the own commit', 8000)
        await sleepMs(300)
        expect(w.world.state.saved).toBe(1)

        workspaceList(w.b.db)[0].files[0].path = 'rules.md'
        expect(await peerCommits(w, (db) => { write(db, 0, 'peer rules 2') })).toEqual({ kind: 'applied' })
        const second = [['rules.md', 'peer rules 2'], ['notes/a.md', 'mine note']]
        expect(filesOf(w.b.db)).toEqual(second)
        await until(() => storeIs(w, second), 'the second own commit', 8000)
        await sleepMs(300)
        expect(w.world.state.saved).toBe(2)

        expect(held.calls).toEqual([])
        expect(w.b.peer.asked).toEqual([])
        expect(w.b.peer.clean).toEqual([])
        expect(w.world.crashed).toEqual([])
    })

    test('R: WL9 this page only rewrote a file the peer\'s list also covers: applied, no own commit, the list is byte-equal to the peer\'s', async () => {
        const w = await workspaceWorld()
        resolver(w)

        write(w.b.db, 1, 'note')
        expect(await peerCommits(w, (db) => { write(db, 0, 'peer rules') })).toEqual({ kind: 'applied' })
        const key = (await parsedKey(w.memory)).current?.key

        await sleepMs(400)
        expect(w.world.state.saved).toBe(0)
        expect((await parsedKey(w.memory)).current?.key).toBe(key)
        expect(JSON.stringify(workspaceList(w.b.db))).toBe(JSON.stringify(await listOfStore(w)))
        expect(w.b.peer.asked).toEqual([])
        expect(w.world.crashed).toEqual([])
    })

    test('R: WL9 the peer page takes a commit of this page while it rewrote a file itself: no commit back', async () => {
        const w = await workspaceWorld()
        resolver(w)
        const atTree = snapshotOf(w)

        write(w.b.db, 1, 'mine note')
        w.world.mark(chaIdOf(w.b.db, 0))
        await until(() => storeIs(w, [['AGENTS.md', 'rules'], ['notes/a.md', 'mine note']]), 'the own commit', 8000)
        const committed = clone(workspaceList(w.b.db))
        const peer = await handOver(w, atTree)
        peer.b.peer.resolve = async () => { throw new Error('Nothing is asked.') }
        write(peer.b.db, 0, 'rules')
        const before = peer.run.mock.calls.length
        signal(peer.world)
        await until(() => peer.run.mock.calls.length > before, 'the peer page\'s fast-forward run', 8000)

        expect(await peer.run.mock.results[before].value).toEqual({ kind: 'applied' })
        await sleepMs(400)
        expect(peer.world.state.saved).toBe(0)
        expect(JSON.stringify(workspaceList(peer.b.db))).toBe(JSON.stringify(committed))
        expect(peer.b.peer.asked).toEqual([])
        expect(peer.world.crashed).toEqual([])
    })
})

describe('a merge undone by a failing last step (WL6)', () => {
    beforeEach(() => { ffSetup() })
    afterEach(() => { ffTeardown() })

    test('N: WL6 the list is the same object with the same content, the store keeps the peer\'s tree, and today\'s prompt is asked', async () => {
        const w = await mergeWorld({ before: async (page) => { await page.commitEdit((db) => { (db as unknown as Obj).utilityWorkspaces = workspaces() }) } })
        const env = w.b.context.env
        if (env === undefined) {
            throw new Error('No key environment.')
        }
        w.b.context.fastForward = createFastForward({
            backend: w.memory, kind: 'node', lists: fakeLists, env,
            apply: steps => applyVerified([...steps, { apply: () => () => { }, verify: () => false }]),
        })
        w.run = runSpyOf(w.b)
        const manifest = w.b.context.encoder.manifestKey
        workspaceList(w.b.db)[0].files[1].text = 'mine note'
        const list = (w.b.db as unknown as { utilityWorkspaces: unknown[] }).utilityWorkspaces
        const before = JSON.stringify(list)

        const committed = await w.page.commitEdit((db) => { workspaceList(db)[0].files[0].text = 'peer edit' })
        w.world.mark(chaIdOf(w.b.db, 0))
        signal(w.world)
        await until(() => w.run.mock.calls.length > 0, 'the fast-forward run', 8000)

        expect(await w.run.mock.results[0].value).toEqual({ kind: 'park', reason: 'check-a' })
        await until(() => w.b.peer.asked.length > 0, 'the prompt', 8000)
        expect((w.b.db as unknown as { utilityWorkspaces: unknown[] }).utilityWorkspaces).toBe(list)
        expect(JSON.stringify(list)).toBe(before)
        expect(w.b.peer.asked[0].reason).toBe('peer-commit')
        expect((await parsedKey(w.memory)).current?.key).toBe(committed.current?.key)
        expect(w.b.context.encoder.manifestKey).toBe(manifest)
    })
})
