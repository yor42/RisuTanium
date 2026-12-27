// @vitest-environment node
/**
 * Held stores (#410 S5): a side store that a landed pull left half written. It is published as the whole copy it stands for,
 * asked about once it changes again, and written back by a run that ends without a pull. The real modules run over the
 * recording fake with real store2 profiles, real commits and real roots; every half-written store comes from a real pull whose
 * side write failed. Synthetic data only. "Guard" has no pre-fix base.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'
import { committerOf, createClock } from 'src/ts/storage/tests/store2/commitFixtures'
import { findHeldCopy, heldAfter, NO_HELD, sideValueOf } from '../heldSides'
import { id32ToText, oidOf } from '../objectIds'
import type { LocalRun } from '../syncPush'
import { KIND_SIDE } from '../syncSides'
import { clearLandedPageForTests } from '../pullCommit'
import type { SyncAnswer, SyncAsk } from '../syncAsk'
import { encodeSideLine } from '../../rtb/sideLines'
import { applySideAction } from '../../rtb/sideStores'
import { RTB_SIDE_TAGS } from '../../rtb/sideTags'
import { IRIS_STORE, VECTORS_KEY_PREFIX } from '../../rtb/sideStoreConfig'
import { id32FromText } from '../objectIds'
import {
    askOfResult, bytesOfText, didOf, editPreset, folderSnapshot, forgeRoot, mineAnswer, profileWith, rootOf, sideFakes,
    stopOfResult, syncedWorld, useAnswer, finishAnswer, cutSync,
    type RunWorld, type SideFakes,
} from './syncNativeFake'

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => { throw new Error('no page store in this test') } }))
vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: async () => null, keys: async () => [] }) } }))

afterEach(() => {
    clearLandedPageForTests()
    vi.restoreAllMocks()
})

const IRIS = 'side.iris'
const A = { v: 'the first record' }
const B = { v: 'the second record' }
const WHOLE = [['a', A], ['b', B]]

const mineId = (n: number): string => `${'a'.repeat(26)}${(100 + n).toString(32)}`.slice(-26)
const forged = (letter: string): string => letter.repeat(25) + 's'

const irisOf = (sides: SideFakes) => sides.forage(IRIS_STORE)
const contents = (world: RunWorld) => [...irisOf(world.a.sides).data].sort(([x], [y]) => (x < y ? -1 : 1))
const valueOf = (world: RunWorld, id = IRIS): Promise<string> => sideValueOf(world.a.kId, id, world.deps.sideBackends ?? world.a.sides.backends)
const entriesOf = (world: RunWorld) => world.native.record?.heldSides ?? {}
const pendingOf = (world: RunWorld) => world.native.record?.pending ?? null
const sideOfRoot = (world: RunWorld, snapId: string): string | undefined => rootOf(world.b, snapId).side[IRIS]
const edit = (world: RunWorld, note = 'edited'): Promise<void> => editPreset(world.a.backend, note)
const restore = (world: RunWorld, note = 'restored'): Promise<void> => editPreset(world.a.backend, note, 'restore')
const reloads = (world: RunWorld): number => world.platform.events.filter(event => event === 'finish').length
const storeChoiceOf = (ask: SyncAsk) => ask.stores.map(store => ({ id: store.id, synced: store.synced }))

const answerWith = (ask: SyncAsk, decision: 'mine' | 'synced'): SyncAnswer => ({ act: 'mine', stores: { [IRIS]: decision }, fingerprint: ask.fingerprint })
const storesAnswer = (ask: SyncAsk, decision: 'mine' | 'synced'): SyncAnswer => ({ act: 'stores', stores: { [IRIS]: decision }, fingerprint: ask.fingerprint })

/** Writes a plugin record into this PC's store, as a plugin does. */
function pluginWrite(world: RunWorld, key = 'plugin', value: unknown = { v: 'written by a plugin' }): void {
    irisOf(world.a.sides).data.set(key, value)
}

/** A side restore of the store as the importer makes it. */
async function restoreSideStore(world: RunWorld, key: string, value: unknown): Promise<void> {
    const body = encodeSideLine(key, value, RTB_SIDE_TAGS)
    const row = { id: IRIS, v: 1, required: false, prefix: '', entries: 1, bytes: body.length, meta: null }
    const result = await applySideAction({ kind: 'restore', id: IRIS, row }, async sink => {
        await sink(body)
        return { ok: true }
    }, world.a.sides.backends)
    expect(result.status).toBe('ok')
}

interface Held {
    readonly world: RunWorld
    /** The sync whose side write fails here. */
    readonly target: string
    /** The oid of the whole copy of the store in it. */
    readonly whole: string
    /** Makes the store write of `key` fail; none heals it. */
    fail(key: string | null): void
}

/**
 * This PC has pulled B's first root; B then adds two records to a side store and pushes. This PC's pull of that root fails at
 * the second record, so it lands with the store half written.
 */
async function halfWritten(): Promise<Held> {
    const world = await syncedWorld({ targetInlay: null })
    const target = await world.pushOnB(async b => {
        for (const [key, value] of WHOLE) {
            irisOf(b.sides).data.set(key as string, value)
        }
        await editPreset(b.backend, 'one')
    })
    const whole = sideOfRoot(world, target) as string
    const iris = irisOf(world.a.sides)
    const write = iris.setItem.bind(iris)
    let failing: string | null = 'b'
    iris.setItem = async (key: string, value: unknown) => {
        if (key === failing) {
            throw new Error('the store cannot write')
        }
        await write(key, value)
    }
    expect(stopOfResult(await world.sync()).code).toBe('replace-failed')
    clearLandedPageForTests()
    return { world, target, whole, fail: key => { failing = key } }
}

/** The half-written pull recovered twice without success: the question that only "keep mine" gets past. */
async function worn(held: Held): Promise<SyncAsk> {
    expect(stopOfResult(await held.world.sync()).code).toBe('replace-failed')
    const ask = askOfResult(await held.world.sync())
    expect(ask.case).toBe('worn')
    return ask
}

/** "Keep mine" over the half-written pull, the store still failing: the record holds the entry and the root the whole copy. */
async function keptMine(): Promise<Held & { mine: string }> {
    const held = await halfWritten()
    const ask = await worn(held)
    expect(didOf(await held.world.sync(mineAnswer(ask))).action).toBe('pushed')
    const mine = held.world.native.record?.base?.snapId as string
    expect(entriesOf(held.world)[IRIS]).toBeDefined()
    return { ...held, mine }
}

/** A sync above `mine`, as another PC publishes it on top of it: the same content, under another device's root. */
const above = (held: { world: RunWorld }, mine: string, letter = 'u', change: Parameters<typeof forgeRoot>[4] = () => {}): string =>
    forgeRoot(held.world, rootOf(held.world.b, mine), forged(letter), { lineage: [mine] }, change)

function dropObject(world: RunWorld, oid: string): void {
    world.native.objects.delete(oid)
    for (const dir of world.native.stageDirs.values()) {
        dir.delete(oid)
    }
}

/** A second PC that joins the folder with an empty store and takes the named root; returns its side stores. */
async function peerTakes(world: RunWorld, snapId: string): Promise<SideFakes> {
    const profile = await profileWith(['assets/peer-only.png'], 23)
    const backend = await profile.open()
    const sides = sideFakes()
    world.native.record = null
    world.native.tables.clear()
    world.native.stageDirs.clear()
    clearLandedPageForTests()
    const overrides = {
        backend, sideBackends: sides.backends, committer: committerOf(backend, createClock(), 9),
    }
    const ask = askOfResult(await world.sync(undefined, overrides))
    expect(didOf(await world.sync(useAnswer(ask, snapId), overrides)).action).toBe('pulled')
    return sides
}

// ---------------------------------------------------------------- publishing a held store

describe('S5-HELD-ROOT: the root names the whole copy (guard)', () => {
    test('the entry is in the begin that consumes the pull, and the resumed push names the whole copy', async () => {
        const held = await halfWritten()
        const { world, whole } = held
        const ask = await worn(held)
        const half = await valueOf(world)
        await cutSync(world, 'after:pushBegin', mineAnswer(ask))
        expect(pendingOf(world)).toMatchObject({ kind: 'push' })
        expect(entriesOf(world)).toEqual({ [IRIS]: { target: whole, at: half } })
        const did = didOf(await world.sync())
        expect(did.action).toBe('resolved')
        expect(did.held).toEqual([{ id: IRIS, state: 'broken' }])
        const mine = world.native.record?.base?.snapId as string
        expect(sideOfRoot(world, mine)).toBe(whole)
    })

    test('nothing counts as changed afterwards, and a later push still names the whole copy', async () => {
        const held = await keptMine()
        const { world, whole, mine } = held
        expect(sideOfRoot(world, mine)).toBe(whole)
        expect(sideOfRoot(world, mine)).not.toBe(await valueOf(world))
        expect(didOf(await world.sync()).action).toBe('unchanged')
        await edit(world)
        expect(didOf(await world.sync()).action).toBe('pushed')
        const next = world.native.record?.base?.snapId as string
        expect(next).not.toBe(mine)
        expect(sideOfRoot(world, next)).toBe(whole)
    })
})

describe('S5-HELD-PEER: another PC receives the whole store (guard)', () => {
    test('a second PC that takes the published root has both records', async () => {
        const { world, mine } = await keptMine()
        const sides = await peerTakes(world, mine)
        expect([...irisOf(sides).data].sort(([x], [y]) => (x < y ? -1 : 1))).toEqual(WHOLE)
    })
})

describe('S5-HELD-GONE: where the whole copy is taken from (guard)', () => {
    test('a folder that lacks it gets it sealed again from the stage of the pull', async () => {
        const held = await halfWritten()
        const { world, whole } = held
        const ask = await worn(held)
        world.native.objects.delete(whole)
        expect(didOf(await world.sync(mineAnswer(ask))).action).toBe('pushed')
        expect(world.native.objects.has(whole)).toBe(true)
        expect(sideOfRoot(world, world.native.record?.base?.snapId as string)).toBe(whole)
    })

    test('a pack no root names still gives it', async () => {
        const { world, whole } = await keptMine()
        world.native.roots.clear()
        await edit(world)
        const ask = askOfResult(await world.sync())
        expect(didOf(await world.sync(mineAnswer(ask))).action).toBe('pushed')
        const root = rootOf(world.b, world.native.record?.base?.snapId as string)
        expect(root.side[IRIS]).toBe(whole)
        expect(root.omitted.counts).not.toContainEqual(expect.objectContaining({ kind: 'side' }))
    })

    test('gone everywhere: one push that leaves it out or carries the old entry, then nothing to do', async () => {
        const { world, whole } = await keptMine()
        dropObject(world, whole)
        expect(didOf(await world.sync()).action).toBe('pushed')
        const root = rootOf(world.b, world.native.record?.base?.snapId as string)
        expect(root.side[IRIS]).not.toBe(whole)
        expect(entriesOf(world)[IRIS]?.target).toBe(whole)
        expect(didOf(await world.sync()).action).toBe('unchanged')
    })

    test('changed and gone: only this PC\'s copy is offered, and the synced one is refused', async () => {
        const { world, whole } = await keptMine()
        dropObject(world, whole)
        pluginWrite(world)
        const ask = askOfResult(await world.sync())
        expect(storeChoiceOf(ask)).toEqual([{ id: IRIS, synced: false }])
        const before = folderSnapshot(world)
        expect(askOfResult(await world.sync(storesAnswer(ask, 'synced'))).case).toBe(ask.case)
        expect(folderSnapshot(world)).toEqual(before)
        expect(didOf(await world.sync(storesAnswer(ask, 'mine'))).action).toBe('pushed')
        expect(entriesOf(world)).toEqual({})
    })
})

// ---------------------------------------------------------------- the write-back

describe('S5-HELD-RETRY: the write-back at the end of a run (guard)', () => {
    test('a write that now works removes the entry, reloads once, and the next run has nothing to do', async () => {
        const held = await keptMine()
        const { world, whole } = held
        held.fail(null)
        const before = reloads(world)
        const did = didOf(await world.sync())
        expect(did).toMatchObject({ action: 'unchanged', held: [{ id: IRIS, state: 'restored' }] })
        expect(contents(world)).toEqual(WHOLE)
        expect(await valueOf(world)).toBe(whole)
        expect(entriesOf(world)).toEqual({})
        expect(reloads(world)).toBe(before + 1)
        clearLandedPageForTests()
        expect(didOf(await world.sync())).toMatchObject({ action: 'unchanged', held: [] })
        expect(reloads(world)).toBe(before + 1)
    })

    test('a write that fails records the value it left, and the next run tries again', async () => {
        const held = await keptMine()
        const { world, whole } = held
        held.fail('a')
        expect(didOf(await world.sync()).held).toEqual([{ id: IRIS, state: 'broken' }])
        const left = await valueOf(world)
        expect(entriesOf(world)).toEqual({ [IRIS]: { target: whole, at: left } })
        held.fail(null)
        expect(didOf(await world.sync()).held).toEqual([{ id: IRIS, state: 'restored' }])
        expect(contents(world)).toEqual(WHOLE)
    })

    test('killed inside the write, the next run asks', async () => {
        const held = await keptMine()
        const { world } = held
        held.fail('a')
        await cutSync(world, 'before:heldSide')
        held.fail(null)
        const ask = askOfResult(await world.sync())
        expect(ask.case).toBe('held-store')
        expect(storeChoiceOf(ask)).toEqual([{ id: IRIS, synced: true }])
    })

    test('a changed store, and a run that ends in a question, are not written', async () => {
        const held = await keptMine()
        const { world } = held
        held.fail(null)
        pluginWrite(world)
        const before = contents(world)
        const ask = askOfResult(await world.sync())
        expect(ask.case).toBe('held-store')
        expect(contents(world)).toEqual(before)
    })

    test('a broken store, in a run that ends in a question, is not written', async () => {
        const held = await keptMine()
        const { world, mine } = held
        held.fail(null)
        above(held, mine, 'u')
        above(held, mine, 't')
        const before = contents(world)
        expect(askOfResult(await world.sync()).case).toBe('competing')
        expect(contents(world)).toEqual(before)
    })

    test('a write made between the read and the write is left as it is', async () => {
        const held = await keptMine()
        const { world } = held
        held.fail(null)
        let flushes = 0
        const did = didOf(await world.sync(undefined, {
            flush: async () => {
                if (++flushes === 2) {
                    pluginWrite(world)
                }
            },
        }))
        expect(did.held).toEqual([{ id: IRIS, state: 'changed' }])
        expect(irisOf(world.a.sides).data.has('plugin')).toBe(true)
    })

    const VECTORS = 'side.chromemory-vectors'
    const SECOND = `${VECTORS_KEY_PREFIX}chat/two`

    /** "Keep mine" over a pull that left the search vectors half written; the writes work again afterwards. */
    async function keptVectors(): Promise<RunWorld> {
        const FIRST = `${VECTORS_KEY_PREFIX}chat/one`
        const world = await syncedWorld({ targetInlay: null, localVectors: [] })
        const target = await world.pushOnB(async b => {
            b.sides.vectors.set(FIRST, bytesOfText('first'))
            b.sides.vectors.set(SECOND, bytesOfText('second'))
            await editPreset(b.backend, 'one')
        })
        const backends = world.deps.sideBackends ?? world.a.sides.backends
        const store = await backends.vectors()
        const write = store!.write.bind(store)
        let failing = true
        store!.write = async (key, bytes, condition) => {
            if (failing && key === SECOND) {
                throw new Error('the store cannot write')
            }
            return await write(key, bytes, condition)
        }
        expect(stopOfResult(await world.sync()).code).toBe('replace-failed')
        clearLandedPageForTests()
        const held: Held = { world, target, whole: rootOf(world.b, target).side[VECTORS], fail: () => {} }
        const ask = await worn(held)
        expect(didOf(await world.sync(mineAnswer(ask))).action).toBe('pushed')
        failing = false
        return world
    }

    test('search vectors whose flush fails keep the entry', async () => {
        const world = await keptVectors()
        world.native.failSyncs.add(`f:${SECOND}`)
        expect(didOf(await world.sync()).held).toEqual([{ id: VECTORS, state: 'broken' }])
        expect(entriesOf(world)[VECTORS]).toBeDefined()
        world.native.failSyncs.clear()
        clearLandedPageForTests()
        await world.sync()
        expect(entriesOf(world)).toEqual({})
    })

    test('a written-back browser store whose flush fails keeps the entry, closes the page, and is released by the next run', async () => {
        const held = await keptMine()
        const { world } = held
        held.fail(null)
        const backends = world.a.sides.backends
        const flush = backends.flushForage
        backends.flushForage = async () => { throw new Error('the database cannot be flushed') }
        const before = reloads(world)
        expect(didOf(await world.sync()).held).toEqual([{ id: IRIS, state: 'broken', reload: true }])
        expect(entriesOf(world)[IRIS]).toBeDefined()
        expect(contents(world)).toEqual(WHOLE)
        expect(reloads(world)).toBe(before + 1)
        backends.flushForage = flush
        clearLandedPageForTests()
        expect(didOf(await world.sync()).held).toEqual([])
        expect(entriesOf(world)).toEqual({})
    })

    test('search vectors whose flush answers absent count as flushed', async () => {
        const world = await keptVectors()
        vi.spyOn(world.native, 'pullFlush').mockImplementation(async (_token, keys) => keys.map(() => 'absent'))
        expect(didOf(await world.sync()).held).toEqual([{ id: VECTORS, state: 'restored' }])
        expect(entriesOf(world)).toEqual({})
    })
})

// ---------------------------------------------------------------- S5-MAP2, the statuses of a held copy

describe('S5-MAP2: each status of a held store has its arm (guard; mutant MS24)', () => {
    test.each(['missing', 'damaged'] as const)('the write-back cannot stage the whole copy (%s): the entry stays, broken', async status => {
        const held = await keptMine()
        const { world, whole } = held
        held.fail(null)
        const entry = entriesOf(world)[IRIS]
        const before = contents(world)
        vi.spyOn(world.native, 'stageObjects').mockImplementation(async (_token, _snapId, oids) => oids.map(oid => ({ status, oid })))

        const did = didOf(await world.sync())

        expect(did).toMatchObject({ action: 'unchanged', held: [{ id: IRIS, state: 'broken' }] })
        expect(entriesOf(world)[IRIS]).toEqual(entry)
        expect(entry?.target).toBe(whole)
        expect(contents(world)).toEqual(before)
    })

    test.each(['missing', 'damaged', 'io'] as const)('the body of the copy to seal reads %s: the parent\'s entry is carried, and it is pushed', async status => {
        const held = await halfWritten()
        const { world, whole } = held
        const ask = await worn(held)
        const parent = world.native.record?.base?.snapId as string
        world.native.objects.delete(whole)
        if (status === 'io') {
            world.native.failAt('stageRead', 'io')
        } else {
            vi.spyOn(world.native, 'stageRead').mockImplementation(async () => ({ status }))
        }

        expect(didOf(await world.sync(mineAnswer(ask))).action).toBe('pushed')

        const root = rootOf(world.b, world.native.record?.base?.snapId as string)
        expect(world.native.objects.has(whole)).toBe(false)
        // The parent's entry is carried: neither the half-written value nor the copy that did not read is named.
        expect(root.side[IRIS]).toBe(sideOfRoot(world, parent))
        expect(entriesOf(world)[IRIS]?.target).toBe(whole)
    })
})

// ---------------------------------------------------------------- which stores are asked about

describe('S5-HELD-ASK: (a) a restore over a half-written pull (guard)', () => {
    const cases: readonly [string, (world: RunWorld) => void | Promise<void>, boolean][] = [
        ['a restore that writes the store', world => restoreSideStore(world, 'restored', { v: 'from a backup' }), true],
        ['a restore that leaves the store', () => {}, true],
        ['a restore that makes the store unreadable', world => { irisOf(world.a.sides).failKeys = true }, false],
        ['the store back at its value before the pull', world => { irisOf(world.a.sides).data.clear() }, false],
        ['the store at the pulled value', world => {
            irisOf(world.a.sides).data.clear()
            for (const [key, value] of WHOLE) {
                irisOf(world.a.sides).data.set(key as string, value)
            }
        }, false],
    ]
    test.each(cases)('%s', async (_name, change, named) => {
        const { world } = await halfWritten()
        await restore(world)
        await change(world)
        const ask = askOfResult(await world.sync())
        expect(ask.case).toBe('restored-pull')
        expect(storeChoiceOf(ask)).toEqual(named ? [{ id: IRIS, synced: true }] : [])
    })

    test('without a restore the half-written store is not named', async () => {
        const held = await halfWritten()
        expect((await worn(held)).stores).toEqual([])
    })
})

describe('S5-HELD-ASK: (b) an entry in the record and the store written since (guard)', () => {
    async function changed(): Promise<{ world: RunWorld, mine: string }> {
        const held = await keptMine()
        pluginWrite(held.world)
        return held
    }

    test.each([false, true])('over its own base, with this PC edited (%s), the store is the only question', async edited => {
        const { world } = await changed()
        if (edited) {
            await edit(world)
        }
        const ask = askOfResult(await world.sync())
        expect(ask.case).toBe('held-store')
        expect(ask.options).toEqual({ use: [], finish: null, mine: false })
        expect(storeChoiceOf(ask)).toEqual([{ id: IRIS, synced: true }])
    })

    test('a sync above the base does not replace it silently', async () => {
        const held = await changed()
        above(held, held.mine)
        const ask = askOfResult(await held.world.sync())
        expect(ask.case).toBe('diverged')
        expect(storeChoiceOf(ask)).toEqual([{ id: IRIS, synced: true }])
    })

    test('it joins competing syncs', async () => {
        const held = await changed()
        above(held, held.mine, 'u')
        above(held, held.mine, 'v')
        const ask = askOfResult(await held.world.sync())
        expect(ask.case).toBe('competing')
        expect(storeChoiceOf(ask)).toEqual([{ id: IRIS, synced: true }])
    })

    test('it joins a rollback', async () => {
        const held = await changed()
        held.world.native.roots.delete(held.mine)
        const ask = askOfResult(await held.world.sync())
        expect(ask.case).toBe('rollback')
        expect(storeChoiceOf(ask)).toEqual([{ id: IRIS, synced: true }])
    })

    test('it joins a publish that a warning makes a question', async () => {
        const { world } = await changed()
        await edit(world)
        world.native.tables.clear()
        const ask = askOfResult(await world.sync())
        expect(ask.case).toBe('publish')
        expect(storeChoiceOf(ask)).toEqual([{ id: IRIS, synced: true }])
    })

    test('a resumed "keep mine" finishes first and the next run asks', async () => {
        const held = await halfWritten()
        const ask = await worn(held)
        await cutSync(held.world, 'after:pushBegin', mineAnswer(ask))
        pluginWrite(held.world)
        expect(didOf(await held.world.sync()).action).toBe('resolved')
        expect(askOfResult(await held.world.sync()).case).toBe('held-store')
    })
})

// ---------------------------------------------------------------- answering

/** The restore over the half-written pull: the question that carries the store. */
async function restoredOver(): Promise<Held & { ask: SyncAsk }> {
    const held = await halfWritten()
    await restore(held.world)
    const ask = askOfResult(await held.world.sync())
    expect(ask.case).toBe('restored-pull')
    held.fail(null)
    return { ...held, ask }
}

/** The store question alone. */
async function aloneAsked(): Promise<Held & { ask: SyncAsk, mine: string }> {
    const held = await keptMine()
    held.fail(null)
    pluginWrite(held.world)
    const ask = askOfResult(await held.world.sync())
    expect(ask.case).toBe('held-store')
    return { ...held, ask }
}

type Moment = 'keep mine over the pull' | 'the store question'

const answering: Readonly<Record<Moment, () => Promise<Held & { ask: SyncAsk, answer(decision: 'mine' | 'synced'): SyncAnswer }>>> = {
    'keep mine over the pull': async () => {
        const held = await restoredOver()
        return { ...held, answer: decision => answerWith(held.ask, decision) }
    },
    'the store question': async () => {
        const held = await aloneAsked()
        return { ...held, answer: decision => storesAnswer(held.ask, decision) }
    },
}

describe.each(Object.keys(answering) as Moment[])('S5-HELD-ANSWER: at %s (guard)', moment => {
    test('"this PC\'s copy" is published and has no entry', async () => {
        const { world, whole, answer } = await answering[moment]()
        const mine = await valueOf(world)
        const before = contents(world)
        expect(didOf(await world.sync(answer('mine'))).action).toBe('pushed')
        expect(sideOfRoot(world, world.native.record?.base?.snapId as string)).toBe(mine)
        expect(mine).not.toBe(whole)
        expect(entriesOf(world)).toEqual({})
        expect(contents(world)).toEqual(before)
    })

    test('"the synced copy" is published and written back here', async () => {
        const { world, whole, answer } = await answering[moment]()
        await world.sync(answer('synced'))
        expect(sideOfRoot(world, world.native.record?.base?.snapId as string)).toBe(whole)
        expect(contents(world)).toEqual(WHOLE)
        expect(entriesOf(world)).toEqual({})
    })
})

describe('S5-HELD-ANSWER: undecided, cancel and a kill (guard)', () => {
    test('an undecided store is published whole, left as it is and asked about again', async () => {
        const { world, whole, ask } = await restoredOver()
        const before = contents(world)
        expect(didOf(await world.sync(mineAnswer(ask)))).toMatchObject({ action: 'pushed', held: [{ id: IRIS, state: 'changed' }] })
        expect(sideOfRoot(world, world.native.record?.base?.snapId as string)).toBe(whole)
        expect(contents(world)).toEqual(before)
        expect(askOfResult(await world.sync()).case).toBe('held-store')
    })

    test('a store answer without a decision asks again', async () => {
        const { world, ask } = await aloneAsked()
        const again = askOfResult(await world.sync({ act: 'stores', stores: {}, fingerprint: ask.fingerprint }))
        expect(storeChoiceOf(again)).toEqual([{ id: IRIS, synced: true }])
    })

    test.each(['mine', 'synced'] as const)('killed after the entry of "%s" was written, no second question', async decision => {
        const { world, ask } = await aloneAsked()
        await cutSync(world, 'after:heldSide', storesAnswer(ask, decision))
        expect((await world.sync()).kind).toBe('done')
    })

    test('not answering leaves the record, the folder and the store as they are', async () => {
        const { world, ask } = await aloneAsked()
        const before = folderSnapshot(world)
        const store = contents(world)
        const again = askOfResult(await world.sync())
        expect(again.fingerprint).toEqual(ask.fingerprint)
        expect(folderSnapshot(world)).toEqual(before)
        expect(contents(world)).toEqual(store)
    })

    test('the store written again: "the synced copy" is refused and "this PC\'s copy" includes the write', async () => {
        const refused = await aloneAsked()
        pluginWrite(refused.world, 'later')
        const before = folderSnapshot(refused.world)
        const ask = askOfResult(await refused.world.sync(storesAnswer(refused.ask, 'synced')))
        expect(ask.case).toBe('held-store')
        expect(folderSnapshot(refused.world)).toEqual(before)
        expect(didOf(await refused.world.sync(storesAnswer(refused.ask, 'mine'))).action).toBe('pushed')
        const published = sideOfRoot(refused.world, refused.world.native.record?.base?.snapId as string)
        expect(published).toBe(await valueOf(refused.world))
    })

    test('a "use" over a store written again is refused', async () => {
        const held = await keptMine()
        pluginWrite(held.world)
        const tip = above(held, held.mine)
        const ask = askOfResult(await held.world.sync())
        pluginWrite(held.world, 'later')
        const before = folderSnapshot(held.world)
        expect((await held.world.sync(useAnswer(ask, tip))).kind).toBe('ask')
        expect(folderSnapshot(held.world)).toEqual(before)
    })
})

// ---------------------------------------------------------------- a sync that takes the store

describe('S5-HELD-MOOT: a pull takes its own version of a named store (guard)', () => {
    test('"finish that sync" writes it and leaves no entry', async () => {
        const { world, ask } = await restoredOver()
        expect(storeChoiceOf(ask)).toHaveLength(1)
        expect(didOf(await world.sync(finishAnswer(ask))).action).toBe('pulled')
        expect(contents(world)).toEqual(WHOLE)
        expect(entriesOf(world)).toEqual({})
    })

    test('"finish" killed before its commit records the entry, and it is asked about again', async () => {
        const { world, ask, whole } = await restoredOver()
        await cutSync(world, 'before:pullCommitting', finishAnswer(ask))
        expect(entriesOf(world)[IRIS]?.target).toBe(whole)
        await edit(world)
        expect(storeChoiceOf(askOfResult(await world.sync()))).toEqual([{ id: IRIS, synced: true }])
    })

    async function diverged(change: Parameters<typeof forgeRoot>[4] = () => {}) {
        const held = await keptMine()
        held.fail(null)
        pluginWrite(held.world)
        const tip = above(held, held.mine, 'u', change)
        const ask = askOfResult(await held.world.sync())
        expect(ask.case).toBe('diverged')
        return { ...held, ask, tip }
    }

    test('"use" writes it and leaves no entry', async () => {
        const { world, ask, tip } = await diverged()
        expect(didOf(await world.sync(useAnswer(ask, tip))).action).toBe('pulled')
        expect(contents(world)).toEqual(WHOLE)
        expect(entriesOf(world)).toEqual({})
    })

    test('a sync that leaves the store out keeps the entry and the store, and the next Sync asks', async () => {
        const { world, ask, tip, whole } = await diverged(root => { delete root.side[IRIS] })
        const before = contents(world)
        expect(didOf(await world.sync(useAnswer(ask, tip))).action).toBe('pulled')
        clearLandedPageForTests()
        expect(entriesOf(world)[IRIS]?.target).toBe(whole)
        expect(contents(world)).toEqual(before)
        expect(storeChoiceOf(askOfResult(await world.sync()))).toEqual([{ id: IRIS, synced: true }])
    })
})

describe('S5-HELD-PULL: a pull over a held store (guard)', () => {
    test('a broken store is written without a question and the entry goes', async () => {
        const held = await keptMine()
        held.fail(null)
        above(held, held.mine)
        expect(didOf(await held.world.sync()).action).toBe('pulled')
        expect(entriesOf(held.world)).toEqual({})
    })

    test('a store already at the pulled value is still replaced, so the entry goes', async () => {
        const held = await keptMine()
        const iris = irisOf(held.world.a.sides)
        held.fail(null)
        iris.data.clear()
        for (const [key, value] of WHOLE) {
            iris.data.set(key as string, value)
        }
        above(held, held.mine)
        expect(didOf(await held.world.sync()).action).toBe('pulled')
        expect(entriesOf(held.world)).toEqual({})
    })

    test('an interrupted pull is resumed while the held store is as it was', async () => {
        const held = await keptMine()
        held.fail(null)
        above(held, held.mine)
        await cutSync(held.world, 'before:pullCommitting')
        expect(didOf(await held.world.sync())).toMatchObject({ action: 'pulled', resumed: true })
        expect(entriesOf(held.world)).toEqual({})
        expect(contents(held.world)).toEqual(WHOLE)
    })

    test('an interrupted pull is not resumed over a held store written since', async () => {
        const held = await keptMine()
        held.fail(null)
        above(held, held.mine)
        await cutSync(held.world, 'before:pullCommitting')
        pluginWrite(held.world)
        const ask = askOfResult(await held.world.sync())
        expect(ask.case).toBe('diverged')
        expect(ask.interrupted).toBe(true)
        expect(irisOf(held.world.a.sides).data.has('plugin')).toBe(true)
    })

    test('a held store written between the classification and the pull stops it before any write', async () => {
        const held = await keptMine()
        above(held, held.mine)
        let written = false
        // The run's own build has looked its held copy up; the pull's build comes after the next object reads.
        let classified = false
        const call = held.world.native.onCall
        held.world.native.onCall = name => {
            call?.(name)
            classified = classified || name === 'locate'
            if (name === 'readObjects' && classified && !written) {
                written = true
                pluginWrite(held.world)
            }
        }
        expect(stopOfResult(await held.world.sync()).code).toBe('saved')
        expect(pendingOf(held.world)).toBeNull()
    })
})

// ---------------------------------------------------------------- the answer acts in the run that receives it

describe('S5-ANSWER (k): the store question (guard)', () => {
    test('nothing changes between the question and its answer, which acts in that run', async () => {
        const { world, ask } = await aloneAsked()
        expect(askOfResult(await world.sync()).fingerprint).toEqual(ask.fingerprint)
        expect(world.native.record?.heldSides).toBeDefined()
        const did = didOf(await world.sync(storesAnswer(ask, 'synced')))
        expect(did.held).toEqual([{ id: IRIS, state: 'restored' }])
        expect(id32FromText(await valueOf(world))).not.toBeNull()
        expect(contents(world)).toEqual(WHOLE)
    })
})

describe('S5-MAP2: where a held copy is looked for, and what counts as one (guard; mutant MS24)', () => {
    const kId = new Uint8Array(32).fill(7)
    const body = bytesOfText('the whole copy')
    const target = id32ToText(oidOf(kId, KIND_SIDE, body))

    /** A folder that needs the object again, a stage that lacks it and a pack that holds it, answering `read`. */
    function runOver(read: { status: string, plain?: Uint8Array }): LocalRun {
        const native = {
            need: async () => [true],
            stageLen: async () => ({ status: 'missing' }),
            locate: async () => [{ status: 'ok', kind: KIND_SIDE, plainLen: body.length }],
            readObjects: async () => [read],
        }
        return { native, token: 1, kId, deps: { newSnapId: () => 'a'.repeat(26) } } as unknown as LocalRun
    }
    const find = (read: { status: string, plain?: Uint8Array }) => findHeldCopy(runOver(read), { ...NO_HELD, stage: 'b'.repeat(26) }, target)

    test('a stage that lacks it: the pack that holds it is read', async () => {
        const copy = await find({ status: 'ok', plain: body })
        expect(copy).not.toBeNull()
        expect(await copy?.load()).toEqual(body)
    })

    test.each(['missing', 'damaged'])('a body that reads %s is no body', async status => {
        const copy = await find({ status })
        await expect(copy?.load()).resolves.toBeNull()
    })

    test('bytes that do not hash to the target are no body', async () => {
        const copy = await find({ status: 'ok', plain: bytesOfText('something else..') })
        expect(await copy?.load()).toBeNull()
    })
})

describe('S5-MAP2: a write-back that reports a failure keeps the entry (guard; mutant MS24)', () => {
    test('also when the store came out whole: broken, no reload, and the next run releases it', async () => {
        const held = await keptMine()
        const { world, whole } = held
        held.fail(null)
        const iris = irisOf(world.a.sides)
        const write = iris.setItem.bind(iris)
        iris.setItem = async (key: string, value: unknown) => {
            await write(key, value)
            if (key === 'b') {
                throw new Error('the write is reported as failed')
            }
        }
        const before = reloads(world)

        expect(didOf(await world.sync()).held).toEqual([{ id: IRIS, state: 'broken' }])

        expect(await valueOf(world)).toBe(whole)
        expect(entriesOf(world)).toEqual({ [IRIS]: { target: whole, at: whole } })
        expect(reloads(world)).toBe(before)
        iris.setItem = write
        clearLandedPageForTests()
        expect(didOf(await world.sync()).held).toEqual([])
        expect(entriesOf(world)).toEqual({})
    })
})

describe('S5-HELD: only the side whose write began becomes held (guard)', () => {
    test('a side that was never started and holds another value gets no entry', () => {
        const replacing = ['side.iris', 'side.google-search'].map(ref => ({ ref, kind: 'side' as const, preOid: 'pre', targetOid: 'target', failed: 0 }))
        const now = new Map([['side.iris', 'half'], ['side.google-search', 'written since']])

        expect(heldAfter({}, { replacing, sideStarted: 'side.iris' }, now, false)).toEqual({ 'side.iris': { target: 'target', at: 'half' } })
    })
})

describe('S5-HELD-ROOT: a rebuild keeps the answer\'s held stores (guard)', () => {
    test('"keep mine" with the store undecided, a leaf that does not seal: the rebuilt root still names the whole copy', async () => {
        const { world, whole, ask } = await restoredOver()
        const real = world.native.putObjects.bind(world.native)
        let armed = true
        vi.spyOn(world.native, 'putObjects').mockImplementation(async (token, frames) => {
            const leaf = frames.find(frame => frame.kind === 1)
            if (!armed || leaf === undefined) {
                return await real(token, frames)
            }
            armed = false
            world.native.mismatch.add(id32ToText(leaf.oid))
            try {
                return await real(token, frames)
            } finally {
                world.native.mismatch.clear()
            }
        })

        expect(didOf(await world.sync(mineAnswer(ask))).action).toBe('pushed')

        expect(armed).toBe(false)
        expect(sideOfRoot(world, world.native.record?.base?.snapId as string)).toBe(whole)
    })
})
