// @vitest-environment node
/**
 * S6-OWN-TS (#410): a pack of this PC's interrupted push whose index no longer opens does not hold up the next Sync. The
 * push leaves the pack out of its new pending and sends its objects again; the file stays. `syncRun` runs over the real
 * modules and the recording fake, with a real store2 profile. Synthetic data only. Guard: with the fake's begin carrying
 * every pending pack, all three rows fail.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'
import { clearLandedPageForTests } from '../pullCommit'
import {
    askOfResult, cutSync, didOf, editPreset, killedSync, mineAnswer, syncedWorld, useAnswer, type RunWorld,
} from './syncNativeFake'

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => { throw new Error('no page store in this test') } }))
vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: async () => null, keys: async () => [] }) } }))

afterEach(() => {
    clearLandedPageForTests()
    vi.restoreAllMocks()
})

interface Interrupted {
    readonly world: RunWorld
    /** The packs the pending names, and the oids the interrupted push put into the folder. */
    readonly packs: readonly string[]
    readonly oids: readonly string[]
}

/** The packs of the pending, all of them this PC's own and none of them empty. */
function ownPacks(world: RunWorld): string[] {
    const packs = [...(world.native.record?.pending?.packs ?? [])]
    expect(packs.length).toBeGreaterThan(0)
    return packs
}

/** An edit whose push is killed once its packs are in the folder and before its root is. */
async function cutPush(answer?: Parameters<RunWorld['sync']>[0], world?: RunWorld): Promise<Interrupted> {
    const held = world ?? await syncedWorld()
    if (world === undefined) {
        await editPreset(held.a.backend, 'mine')
    }
    const before = held.native.putLog.length
    await killedSync(held, 'before:pushPublishRoot', answer)
    const oids = held.native.putLog.slice(before).map(put => put.oid)
    expect(oids.length).toBeGreaterThan(0)
    return { world: held, packs: ownPacks(held), oids }
}

/** The indexes of the pending packs stop opening, then a Sync: done, verified, what it needs sent again and no file gone. */
async function syncsPastDamage(held: Interrupted, action: 'pushed' | 'resolved', answer?: Parameters<RunWorld['sync']>[0]): Promise<void> {
    const { world, packs, oids } = held
    for (const pack of packs) {
        world.native.damageIndex(pack)
    }
    const roots = [...world.native.roots.keys()]
    const objects = [...world.native.objects.keys()]
    const before = world.native.putLog.length
    const did = didOf(await world.sync(answer))
    expect(did.action).toBe(action)
    const closure = new Set(world.native.verifiedClosures[world.native.verifiedClosures.length - 1].closure)
    expect(world.native.record?.pending ?? null).toBeNull()
    const sent = new Set(world.native.putLog.slice(before).map(put => put.oid))
    // What the interrupted push uploaded and this sync still names has no location but the damaged pack.
    const needed = oids.filter(oid => closure.has(oid))
    expect(needed.length).toBeGreaterThan(0)
    expect(needed.filter(oid => !sent.has(oid))).toEqual([])
    expect(world.native.damagedIndexes).toEqual(packs)
    expect(roots.filter(snapId => !world.native.roots.has(snapId))).toEqual([])
    expect(objects.filter(oid => !world.native.objects.has(oid))).toEqual([])
    expect(world.native.cleanCalls.map(call => call.command)).toEqual(['sweep'])
}

describe('S6-OWN-TS: a damaged index of an own interrupted push (guard; mutant G-O1 in the fake)', () => {
    test('(a) a plain push pending: the next Sync publishes', async () => {
        await syncsPastDamage(await cutPush(), 'pushed')
    })

    test('(b) a recorded Keep mine: the next Sync publishes and asks nothing', async () => {
        const world = await syncedWorld()
        await world.advanceB('one')
        await editPreset(world.a.backend, 'mine')
        const asked = askOfResult(await world.sync())
        expect(asked.case).toBe('diverged')
        const held = await cutPush(mineAnswer(asked), world)
        expect(world.native.record?.pending?.choice).not.toBeNull()
        await syncsPastDamage(held, 'resolved')
    })

    test('(c) Keep mine over an unfinished pull that took the pack over', async () => {
        const held = await cutPush()
        const { world } = held
        const theirs = await world.advanceB('one')
        const asked = askOfResult(await world.sync())
        await cutSync(world, 'before:pullCommitting', useAnswer(asked, theirs))
        expect(world.native.record?.pending).toMatchObject({ kind: 'pull', packs: held.packs })
        // A restore of the same content, so the interrupted push's objects are still the ones this PC publishes.
        await editPreset(world.a.backend, 'mine', 'restore')
        const over = askOfResult(await world.sync())
        expect(over.case).toBe('restored-pull')
        await syncsPastDamage(held, 'pushed', mineAnswer(over))
    })
})
