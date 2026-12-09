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
vi.mock(import('src/ts/alert'), () => ({
    alertError: vi.fn(),
    alertConfirm: vi.fn(async () => true),
}) as unknown as typeof import('src/ts/alert'))

vi.mock(import('src/ts/process/index.svelte'), async () => {
    const { writable } = await import('svelte/store')
    return { doingChat: writable(false) } as unknown as typeof import('src/ts/process/index.svelte')
})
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

import { assembleDatabase } from 'src/ts/storage/store2/codec'
import { advancePrevious } from 'src/ts/storage/store2/fastForward/advancePrevious'
import { realApply } from 'src/ts/storage/store2/fastForward/apply'
import { prepareFastForward, type Prepared } from 'src/ts/storage/store2/fastForward/prepare'
import { valueFingerprint, type ConflictAnswers, type ConflictChoice, type ConflictRecord } from 'src/ts/storage/store2/fastForward/records'
import { readEntityUnits, readPeerTree } from 'src/ts/storage/store2/fastForward/read'
import { defaultKeyEnv } from 'src/ts/storage/store2/format'
import { previousOfTree } from 'src/ts/storage/store2/previousOfTree'
import { readTreeBytes } from 'src/ts/storage/store2/treeBytes'
import type { Database } from 'src/ts/storage/database.svelte'
import type { JsonObject, JsonValue } from 'src/ts/storage/blockFrame'
import { chaIdOf, chars, clone, parsedKey, seedProfile } from './lineFixtures'
import { ffWorld, testHost } from './ffFixtures'
import { fakeLists } from './codecFixtures'

/**
 * The fast-forward over `risutaniumCharMeta`: the field is merged per entry, a removal with no row never leaves an orphan
 * entry, and a conflict with an unreadable side offers only the answers that keep it. Every tree is built by a peer page's
 * own commit, so the encoded config, the order and the residency id test are the real ones.
 */

const META = 'risutaniumCharMeta'
const META_ID = `config:${META}`

beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

afterEach(() => {
    vi.restoreAllMocks()
})

type World = Awaited<ReturnType<typeof ffWorld>>
type Seed = (db: Database) => void
type Slots = unknown[]

const [A, B, X] = chars(seedProfile()).map(slot => String(slot.chaId))

const v1 = (...entries: JsonObject[]): JsonObject => ({ v: 1, entries })

function setMeta(db: Database, value: unknown): void {
    Reflect.set(db, META, structuredClone(value))
}

function metaOf(db: Database): unknown {
    return Reflect.get(db, META)
}

/** A world whose acknowledged tree already holds `base` as the meta field (after an optional character seed). */
async function metaWorld(base: unknown, seed?: Seed): Promise<World> {
    const world = await ffWorld()
    if (seed !== undefined) {
        await world.page.commitEdit(seed)
    }
    await world.page.commitEdit((db) => { setMeta(db, base) })
    return world
}

interface Options { collect?: boolean, answers?: ConflictAnswers }

async function decide(world: World, mine: (db: Database) => void, peer: (db: Database) => void, options: Options = {}): Promise<{ prepared: Prepared, db: Database }> {
    const key = await parsedKey(world.memory)
    const read = await readTreeBytes(world.memory, key.current?.key ?? '')
    if (read.status !== 'ok') {
        throw new Error(`The tree read ${read.status}.`)
    }
    const old = previousOfTree(read.tree)
    const db = assembleDatabase(read.tree.manifest, read.tree.source)
    mine(db)
    const edited = await world.page.commitEdit(peer)
    const target = await readPeerTree(world.memory, edited.current?.key ?? '', old)
    if (target.status !== 'ok') {
        throw new Error(`The peer read ${target.status}.`)
    }
    const { host } = testHost()
    let tree = target.tree
    for (let reads = 0; ; reads++) {
        const prepared = prepareFastForward({
            db, old, target: tree, next: advancePrevious(old, tree), host, replyOwners: new Set(), env: defaultKeyEnv, lists: fakeLists,
            ...(options.collect === undefined ? {} : { collect: options.collect }),
            ...(options.answers === undefined ? {} : { answers: options.answers }),
        })
        if (prepared.kind !== 'need') {
            return { prepared, db }
        }
        if (reads >= 2) {
            throw new Error('The decision still needs units after two reads.')
        }
        const more = await readEntityUnits(world.memory, tree, prepared.units)
        if (more.status !== 'ok') {
            throw new Error(`The unit read ${more.status}.`)
        }
        tree = more.tree
    }
}

function ready(prepared: Prepared) {
    if (prepared.kind !== 'ready') {
        throw new Error(`Not ready: ${prepared.kind} ${'reason' in prepared ? prepared.reason : ''}`)
    }
    return prepared
}

function conflictsOf(prepared: Prepared): ConflictRecord[] {
    if (prepared.kind !== 'conflict') {
        throw new Error(`Not a conflict: ${prepared.kind}`)
    }
    return prepared.conflicts
}

function metaRecord(prepared: Prepared): ConflictRecord {
    const found = conflictsOf(prepared).filter(record => record.id === META_ID)
    expect(found).toHaveLength(1)
    return found[0]
}

function answerOf(record: ConflictRecord, choice: ConflictChoice): ConflictAnswers {
    return new Map([[record.id, { choice, fingerprint: record.fingerprint }]])
}

function made(db: Database, chaId: string) {
    const added = clone(chars(db)[0])
    added.chaId = chaId
    added.name = `Added ${chaId}`
    return added
}

function insert(db: Database, index: number, chaId: string): void {
    ;(db.characters as unknown as Slots).splice(index, 0, made(db, chaId))
    db.characterOrder = [...db.characterOrder, chaId]
}

function appendOne(db: Database, chaId: string): void {
    insert(db, db.characters.length, chaId)
}

function remove(db: Database, index: number): void {
    const id = chaIdOf(db, index)
    ;(db.characters as unknown as Slots).splice(index, 1)
    db.characterOrder = db.characterOrder.filter(item => item !== id)
}

/** A profile in which characters 1 and 2 share one chaId, which puts the library outside the membership domain. */
const repeated: Seed = (db) => {
    const old = chaIdOf(db, 2)
    chars(db)[2].chaId = chaIdOf(db, 1)
    db.characterOrder = db.characterOrder.map(item => item === old ? chaIdOf(db, 1) : item)
}

const NEW = 'meta-new-n'

describe('the meta field in the fast-forward', () => {
    test('R6 each side edits a different character: no row, both memos kept', async () => {
        const world = await metaWorld(v1({ chaId: A, memo: 'a0' }, { chaId: B, memo: 'b0' }))
        const { prepared, db } = await decide(
            world,
            (mine) => { setMeta(mine, v1({ chaId: A, memo: 'a1' }, { chaId: B, memo: 'b0' })) },
            (peer) => { setMeta(peer, v1({ chaId: A, memo: 'a0' }, { chaId: B, memo: 'b1' })) },
            { collect: true },
        )
        const plan = ready(prepared)
        expect(realApply(plan.steps)).toBe('applied')
        expect(metaOf(db)).toEqual(v1({ chaId: A, memo: 'a1' }, { chaId: B, memo: 'b1' }))
    })

    test('R8 the peer removed X with no row and this page edited only X\'s memo: no row, no orphan entry', async () => {
        const world = await metaWorld(v1({ chaId: A, memo: 'a0' }, { chaId: B, memo: 'b0' }))
        const { prepared, db } = await decide(
            world,
            (mine) => { setMeta(mine, v1({ chaId: A, memo: 'a0' }, { chaId: B, memo: 'b1' })) },
            (peer) => { remove(peer, 1); setMeta(peer, v1({ chaId: A, memo: 'a0' })) },
            { collect: true },
        )
        const plan = ready(prepared)
        expect(realApply(plan.steps)).toBe('applied')
        expect(db.characters.map(slot => String(Reflect.get(slot, 'chaId')))).not.toContain(B)
        expect(metaOf(db)).toEqual(v1({ chaId: A, memo: 'a0' }))
    })

    test('R9 the peer removed X and this page kept it with "mine": X keeps this page\'s memo and no meta row is asked', async () => {
        const world = await metaWorld(v1({ chaId: A, memo: 'a0' }, { chaId: B, memo: 'b0' }))
        const mine = (db: Database): void => { chars(db)[1].personality = 'mine edit'; setMeta(db, v1({ chaId: A, memo: 'a0' }, { chaId: B, memo: 'b1' })) }
        const peer = (db: Database): void => { remove(db, 1); setMeta(db, v1({ chaId: A, memo: 'a0' })) }
        const first = await decide(world, mine, peer, { collect: true })
        const asked = conflictsOf(first.prepared).filter(record => record.id === `char:${B}:deletedThere`)
        expect(asked).toHaveLength(1)
        const second = await decide(
            await metaWorld(v1({ chaId: A, memo: 'a0' }, { chaId: B, memo: 'b0' })), mine, peer,
            { collect: true, answers: answerOf(asked[0], 'mine') },
        )
        const plan = ready(second.prepared)
        expect(realApply(plan.steps)).toBe('applied')
        expect(db2Ids(second.db)).toContain(B)
        expect(metaOf(second.db)).toEqual(v1({ chaId: A, memo: 'a0' }, { chaId: B, memo: 'b1' }))
    })

    test('R10 a conflict with an unreadable side offers only the answers that keep it', async () => {
        const unreadable = { v: 99, entries: [{ chaId: A, thumb: 'assets/x.png', x: 1 }] }
        const base = v1({ chaId: A, memo: 'a0' })
        const readableEdit = v1({ chaId: A, memo: 'a1' })

        // (a) theirs unreadable
        const a = await decide(await metaWorld(base), (mine) => setMeta(mine, readableEdit), (peer) => setMeta(peer, unreadable), { collect: true })
        const recordA = metaRecord(a.prepared)
        expect(recordA.choices).toEqual(['theirs', 'both'])
        expect(recordA.preselect).toBe('both')
        expect(recordA.keepBoth).toBe('restore-point')
        expect(recordA.id).toBe(META_ID)
        expect(recordA.legacy).toBe(META_ID)

        // (b) a stored "mine" answer drops the value theirs holds, so it is not applied
        const b = await decide(await metaWorld(base), (mine) => setMeta(mine, readableEdit), (peer) => setMeta(peer, unreadable), {
            collect: true, answers: new Map([[recordA.id, { choice: 'mine', fingerprint: recordA.fingerprint }]]),
        })
        expect(b.prepared.kind).toBe('conflict')
        expect(metaRecord(b.prepared)).toEqual(recordA)

        // (c) "both" keeps mine live and the peer's tree as the restore point (passes before and after)
        const c = await decide(await metaWorld(base), (mine) => setMeta(mine, readableEdit), (peer) => setMeta(peer, unreadable), {
            collect: true, answers: answerOf(recordA, 'both'),
        })
        const planC = ready(c.prepared)
        expect(realApply(planC.steps)).toBe('applied')
        expect(metaOf(c.db)).toEqual(readableEdit)
        expect(planC.restorePoint).toBe(true)

        // (d) mine unreadable
        const d = await decide(await metaWorld(base), (mine) => setMeta(mine, unreadable), (peer) => setMeta(peer, readableEdit), { collect: true })
        expect(metaRecord(d.prepared).choices).toEqual(['mine', 'both'])

        // (e) both unreadable and different
        const e = await decide(
            await metaWorld(base),
            (mine) => setMeta(mine, { v: 99, entries: [], mine: true }),
            (peer) => setMeta(peer, { v: 98, entries: [], theirs: true }),
            { collect: true },
        )
        expect(metaRecord(e.prepared).choices).toEqual(['both'])
        expect(metaRecord(e.prepared).preselect).toBe('both')
    })

    test('R11 the peer inserts a character with an entry while this page edits another memo: no row, both entries present', async () => {
        const world = await metaWorld(v1({ chaId: A, memo: 'a0' }))
        const { prepared, db } = await decide(
            world,
            (mine) => setMeta(mine, v1({ chaId: A, memo: 'a1' })),
            (peer) => { insert(peer, 1, NEW); setMeta(peer, v1({ chaId: A, memo: 'a0' }, { chaId: NEW, memo: 'n0' })) },
            { collect: true },
        )
        const plan = ready(prepared)
        expect(realApply(plan.steps)).toBe('applied')
        expect(metaOf(db)).toEqual(v1({ chaId: A, memo: 'a1' }, { chaId: NEW, memo: 'n0' }))
    })

    test('R12 the peer appends a character outside the membership domain while this page edits a memo: no row, both entries present', async () => {
        const world = await metaWorld(v1({ chaId: A, memo: 'a0' }), repeated)
        const { prepared, db } = await decide(
            world,
            (mine) => setMeta(mine, v1({ chaId: A, memo: 'a1' })),
            (peer) => { appendOne(peer, NEW); setMeta(peer, v1({ chaId: A, memo: 'a0' }, { chaId: NEW, memo: 'n0' })) },
            { collect: true },
        )
        const plan = ready(prepared)
        expect(realApply(plan.steps)).toBe('applied')
        expect(metaOf(db)).toEqual(v1({ chaId: A, memo: 'a1' }, { chaId: NEW, memo: 'n0' }))
    })

    test('G10 compatibility guard: the same append with this page\'s meta unchanged takes the peer\'s entry (passes before and after)', async () => {
        const world = await metaWorld(v1({ chaId: A, memo: 'a0' }), repeated)
        const { prepared, db } = await decide(
            world,
            () => { },
            (peer) => { appendOne(peer, NEW); setMeta(peer, v1({ chaId: A, memo: 'a0' }, { chaId: NEW, memo: 'n0' })) },
            { collect: true },
        )
        const plan = ready(prepared)
        expect(realApply(plan.steps)).toBe('applied')
        expect(metaOf(db)).toEqual(v1({ chaId: A, memo: 'a0' }, { chaId: NEW, memo: 'n0' }))
    })

    test('R13 this page removed X and its entry, the peer only edited X\'s memo: no row, X\'s entry stays gone', async () => {
        const world = await metaWorld(v1({ chaId: A, memo: 'a0' }, { chaId: B, memo: 'b0' }))
        const { prepared, db } = await decide(
            world,
            (mine) => { remove(mine, 1); setMeta(mine, v1({ chaId: A, memo: 'a0' })) },
            (peer) => setMeta(peer, v1({ chaId: A, memo: 'a0' }, { chaId: B, memo: 'b1' })),
            { collect: true },
        )
        const plan = ready(prepared)
        expect(realApply(plan.steps)).toBe('applied')
        expect(metaOf(db)).toEqual(v1({ chaId: A, memo: 'a0' }))
    })

    describe('a same-field conflict between two readable sides', () => {
        const base = v1({ chaId: A, memo: 'a0' }, { chaId: B, memo: 'b0' }, { chaId: X, memo: 'x0' })
        const mineValue = v1({ chaId: A, memo: 'a1' }, { chaId: B, memo: 'b0' }, { chaId: X, memo: 'x1' })
        const theirsValue = v1({ chaId: A, memo: 'a2' }, { chaId: B, memo: 'b1' }, { chaId: X, memo: 'x0' })
        const run = async (options: Options) => decide(await metaWorld(base), (mine) => setMeta(mine, mineValue), (peer) => setMeta(peer, theirsValue), options)

        test('N9b\' the record has the generic shape: three choices, both preselected, a restore point, whole-value fingerprints', async () => {
            const { prepared } = await run({ collect: true })
            expect(metaRecord(prepared)).toEqual({
                id: 'config:risutaniumCharMeta',
                label: { kind: 'setting', name: 'risutaniumCharMeta' },
                choices: ['mine', 'theirs', 'both'],
                keepBoth: 'restore-point',
                preselect: 'both',
                fingerprint: { mine: valueFingerprint(mineValue), theirs: valueFingerprint(keysSorted(theirsValue)) },
                legacy: 'config:risutaniumCharMeta',
            })
        })

        test('N9 a stored answer replays and never drops the peer\'s edit of another character', async () => {
            const record = metaRecord((await run({ collect: true })).prepared)
            const theirs = await run({ collect: true, answers: answerOf(record, 'theirs') })
            expect(realApply(ready(theirs.prepared).steps)).toBe('applied')
            expect(metaOf(theirs.db)).toEqual(v1({ chaId: A, memo: 'a2' }, { chaId: B, memo: 'b1' }, { chaId: X, memo: 'x1' }))

            const mine = await run({ collect: true, answers: answerOf(record, 'mine') })
            expect(realApply(ready(mine.prepared).steps)).toBe('applied')
            expect(metaOf(mine.db)).toEqual(v1({ chaId: A, memo: 'a1' }, { chaId: B, memo: 'b1' }, { chaId: X, memo: 'x1' }))

            const both = await run({ collect: true, answers: answerOf(record, 'both') })
            const plan = ready(both.prepared)
            expect(realApply(plan.steps)).toBe('applied')
            expect(metaOf(both.db)).toEqual(v1({ chaId: A, memo: 'a1' }, { chaId: B, memo: 'b1' }, { chaId: X, memo: 'x1' }))
            expect(plan.restorePoint).toBe(true)
        })

        test('N11 an unreadable theirs that only the peer changed is taken whole, and an answered "theirs" takes it whole', async () => {
            const unreadable = { v: 99, entries: [{ chaId: A, thumb: 'assets/x.png', x: 1 }] }
            const taken = await decide(await metaWorld(base), () => { }, (peer) => setMeta(peer, unreadable), { collect: true })
            expect(realApply(ready(taken.prepared).steps)).toBe('applied')
            expect(metaOf(taken.db)).toEqual(unreadable)

            const asked = await decide(await metaWorld(base), (mine) => setMeta(mine, mineValue), (peer) => setMeta(peer, unreadable), { collect: true })
            const record = metaRecord(asked.prepared)
            const answered = await decide(await metaWorld(base), (mine) => setMeta(mine, mineValue), (peer) => setMeta(peer, unreadable), {
                collect: true, answers: answerOf(record, 'theirs'),
            })
            expect(realApply(ready(answered.prepared).steps)).toBe('applied')
            expect(metaOf(answered.db)).toEqual(unreadable)
        })

        test('N23 the merged take arms a guard against this page\'s whole value, and a generic field keeps the base value', async () => {
            const world = await metaWorld(base)
            const { prepared, db } = await decide(
                world,
                (mine) => setMeta(mine, mineValue),
                (peer) => { setMeta(peer, v1({ chaId: A, memo: 'a0' }, { chaId: B, memo: 'b1' }, { chaId: X, memo: 'x0' })); peer.temperature = 31 },
                { collect: true },
            )
            const baseTemperature = db.temperature
            const plan = ready(prepared)
            expect(plan.guard).toContainEqual({
                kind: 'field', path: META, before: mineValue, expected: v1({ chaId: A, memo: 'a1' }, { chaId: B, memo: 'b1' }, { chaId: X, memo: 'x1' }),
            })
            expect(plan.guard).toContainEqual({ kind: 'field', path: 'temperature', before: baseTemperature, expected: 31 })
        })
    })
})

/** The peer's tree comes back from the codec with object keys in sorted order; this page's live value keeps its own. */
function keysSorted(value: JsonValue): JsonValue {
    if (Array.isArray(value)) {
        return value.map(keysSorted)
    }
    if (typeof value === 'object' && value !== null) {
        return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : 1).map(([key, item]) => [key, keysSorted(item)]))
    }
    return value
}

function db2Ids(db: Database): string[] {
    return db.characters.map(slot => String(Reflect.get(slot, 'chaId')))
}
