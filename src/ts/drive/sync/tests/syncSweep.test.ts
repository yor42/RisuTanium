// @vitest-environment node
/**
 * Where a Sync cleans the folder (#410 S6): `syncRun` over the real modules and the recording fake, whose sweep is scripted.
 * Synthetic data only. "Guard" has no pre-fix base and is falsified by the scratch mutant named beside it.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'
import { clearLandedPageForTests } from '../pullCommit'
import { SyncNativeError, type SweepReply } from '../syncNative'
import type { SyncDid, SyncResult } from '../syncRun'
import {
    askOfResult, cutSync, didOf, editPreset, forgeRoot, mineAnswer, rootOf, snapIdOf, stopOfResult, syncedWorld, targetWorld,
    useAnswer, type RunWorld,
} from './syncNativeFake'

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => { throw new Error('no page store in this test') } }))
vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: async () => null, keys: async () => [] }) } }))

afterEach(() => {
    clearLandedPageForTests()
    vi.restoreAllMocks()
})

const sweeps = (world: RunWorld) => world.native.cleanCalls.filter(call => call.command === 'sweep')

/** Runs one Sync and returns what it did, with the number of sweeps it made. */
async function counted(world: RunWorld, run: () => Promise<SyncResult>): Promise<{ result: SyncResult, made: number }> {
    const before = sweeps(world).length
    const result = await run()
    return { result, made: sweeps(world).length - before }
}

const reply: SweepReply = {
    stop: null, retention: { stop: null, deleted: 2, failed: 0 }, packs: { deleted: 1, failed: 0 },
    halves: { deleted: 0, failed: 1 }, temps: { deleted: 0, failed: 0 }, freedBytes: 4096, deadBytes: 8192,
    waiting: { count: 3, bytes: 12 }, by: null, gaps: [], logged: true,
}

/** A PC with an edit of its own, so its next Sync publishes. */
async function edited(): Promise<RunWorld> {
    const world = await syncedWorld()
    await editPreset(world.a.backend, 'mine')
    return world
}

/** The sweep is the last command of the run but for the write-back's record read and the close. */
function expectSweptBeforeWriteBack(world: RunWorld): void {
    const at = world.native.log.lastIndexOf('sweep')
    expect(world.native.log.slice(at)).toEqual(['sweep', 'baseRead', 'sessionClose'])
}

describe('S6-ATTACH: a Sync that completes without a pull cleans the folder once, before the write-back (guard; mutant G-T1)', () => {
    test('a push: one sweep on the run\'s token, whose reply the result carries', async () => {
        const world = await edited()
        world.native.sweepReply = reply
        world.native.log.length = 0
        const { result, made } = await counted(world, () => world.sync())
        expect(made).toBe(1)
        expect(didOf(result)).toMatchObject({ action: 'pushed' })
        expect(didOf(result).sweep).toStrictEqual(reply)
        expectSweptBeforeWriteBack(world)
    })

    test('nothing to push: one sweep', async () => {
        const world = await syncedWorld()
        world.native.log.length = 0
        const { result, made } = await counted(world, () => world.sync())
        expect(didOf(result).action).toBe('unchanged')
        expect(made).toBe(1)
        expectSweptBeforeWriteBack(world)
    })

    test('a push left pending whose root arrived is adopted, then nothing is left: one sweep', async () => {
        const world = await edited()
        await cutSync(world, 'before:pushVerify')
        const { result, made } = await counted(world, () => world.sync())
        expect(didOf(result).action).toBe('unchanged')
        expect(made).toBe(1)
    })

    test('a recorded answer finished by a later run: one sweep', async () => {
        const world = await syncedWorld()
        world.native.recordDamaged = true
        const asked = askOfResult(await world.sync())
        await cutSync(world, 'before:pushPrepare', mineAnswer(asked))
        const { result, made } = await counted(world, () => world.sync())
        expect(didOf(result).action).toBe('resolved')
        expect(made).toBe(1)
    })

    test('the superseding root a landed pull owed, published by a later run: one sweep, none in the pull run', async () => {
        const held = await targetWorld()
        const { world, like, target } = held
        forgeRoot(world, like, 'v'.repeat(25) + 's', { lineage: [world.snapId] })
        const asked = askOfResult(await world.sync())
        world.native.failAt('pushPublishRoot', 'busy')
        const landing = await counted(world, () => world.sync(useAnswer(asked, target)))
        expect(didOf(landing.result)).toMatchObject({ action: 'pulled', superseding: 'pending', sweep: null })
        expect(landing.made).toBe(0)
        world.native.healAt('pushPublishRoot')
        clearLandedPageForTests()
        const later = await counted(world, () => world.sync())
        expect(didOf(later.result)).toMatchObject({ action: 'resolved', superseding: 'published' })
        expect(later.made).toBe(1)
    })

    test('a pull, a finished pull, a question, a stop after publishing and a declined run clean nothing', async () => {
        const pulled = await syncedWorld()
        await pulled.advanceB('one')
        const pull = await counted(pulled, () => pulled.sync())
        expect(didOf(pull.result)).toMatchObject({ action: 'pulled', sweep: null })
        expect(pull.made).toBe(0)

        const resumed = await syncedWorld()
        await resumed.advanceB('one')
        await cutSync(resumed, 'before:pullCommitting')
        const finished = await counted(resumed, () => resumed.sync())
        expect(didOf(finished.result)).toMatchObject({ action: 'pulled', resumed: true })
        expect(finished.made).toBe(0)

        const asking = await syncedWorld()
        await asking.advanceB('one')
        await editPreset(asking.a.backend, 'mine')
        const ask = await counted(asking, () => asking.sync())
        expect(ask.result.kind).toBe('ask')
        expect(ask.made).toBe(0)

        const failing = await edited()
        failing.native.failVerify.add(snapIdOf(101))
        const stop = await counted(failing, () => failing.sync())
        expect(stopOfResult(stop.result).code).toBe('verify-failed')
        expect(stop.made).toBe(0)

        const full = await edited()
        full.native.freeBytes = { appDir: null, stage: null, folder: 0 }
        const declined = await counted(full, () => full.sync(undefined, { onLowSpace: async () => 'cancel' }))
        expect(declined.result).toEqual({ kind: 'declined' })
        expect(declined.made).toBe(0)
    })
})

describe('S6-NOFAIL: a sweep that fails leaves the Sync done (guard; mutant G-T2)', () => {
    test.each(['io', 'newer', 'session-gone', 'busy'])('the command fails %s: done with the push, a short sweep, the base advanced', async code => {
        const world = await edited()
        world.native.failAt('sweep', code)
        const did: SyncDid = didOf(await world.sync())
        expect(did.action).toBe('pushed')
        expect(did.sweep).toStrictEqual({ stop: 'io' })
        expect(did.sweep !== null && did.sweep.retention === undefined).toBe(true)
        expect(world.native.record?.base?.snapId).toBe(snapIdOf(101))
        expect(rootOf(world.a, snapIdOf(101)).parent).toBe(world.snapId)
        expect(world.native.closes.at(-1)).toEqual({ discard: false })
    })

    test('a rejection that is no bare code reaches the page as a string and is reported the same way', async () => {
        const world = await edited()
        vi.spyOn(world.native, 'sweep').mockRejectedValue('invalid args for command')
        const did = didOf(await world.sync())
        expect(did).toMatchObject({ action: 'pushed', sweep: { stop: 'io' } })
    })

    test('a fault of this code is not swallowed', async () => {
        const world = await edited()
        vi.spyOn(world.native, 'sweep').mockRejectedValue(new TypeError('a bug'))
        await expect(world.sync()).rejects.toThrow(TypeError)
    })

    test('a sweep that answers a stop is carried as it is', async () => {
        const world = await edited()
        world.native.sweepReply = { ...reply, stop: 'clock' }
        expect(didOf(await world.sync()).sweep).toStrictEqual({ ...reply, stop: 'clock' })
    })

    test('a SyncNativeError of a code the fake never scripts is reported, not thrown', async () => {
        const world = await edited()
        vi.spyOn(world.native, 'sweep').mockRejectedValue(new SyncNativeError('internal'))
        expect(didOf(await world.sync()).sweep).toStrictEqual({ stop: 'io' })
    })
})
