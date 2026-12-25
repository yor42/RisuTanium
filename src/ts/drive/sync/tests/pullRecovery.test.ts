// @vitest-environment node
/**
 * Recovery of an interrupted pull (r1 to r4, DESIGN 5.3 step 9, with the G-s counter and its offer) over the recording fake. A
 * run is killed at a named native call (`crashAt`), the fake restarts as a new boot would, and `recover` reads the record's
 * markers inside a fresh session. Synthetic data only.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { Committer, CommitResult } from 'src/ts/storage/store2/commit'
import { damagedFrame, type RtbWorld } from 'src/ts/storage/tests/store2/rtbFixtures'
import { keyOfTail, UNIT_TYPE } from 'src/ts/storage/store2/format'
import { rowId } from 'src/ts/storage/store2/rtb/rows'
import { clearLandedPageForTests, pageHoldsLandedPull } from '../pullCommit'
import type { RecoverResult } from '../pullRecovery'
import { GOOGLE_SEARCH_STORE, IRIS_STORE } from '../../rtb/sideStoreConfig'
import {
    CrashError, LITERAL_BYTES, LITERAL_KEY, NAMED_BYTES, NAMED_KEY, bytesOfText, pullWorld, unitEdit, type PullWorld, type PullWorldSpec,
} from './syncNativeFake'

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => { throw new Error('no page store in this test') } }))
vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: async () => null, keys: async () => [] }) } }))

afterEach(() => { clearLandedPageForTests() })

const OTHER_LITERAL = Uint8Array.from(LITERAL_BYTES, byte => byte ^ 1)
const THIRD_LITERAL = bytesOfText('a third value of the literal asset')
const TARGET_SIDE = { v: 'target' }
const LOCAL_SIDE = { v: 'local' }

/** Two synced sides the target holds and this PC holds differently, so both are replacing items. */
const twoSides: Partial<PullWorldSpec> = {
    targetSides: sides => {
        sides.forage(IRIS_STORE).data.set('k', TARGET_SIDE)
        sides.forage(GOOGLE_SEARCH_STORE).data.set('k', TARGET_SIDE)
    },
}

async function withTwoSides(extra: Partial<PullWorldSpec> = {}): Promise<PullWorld> {
    const world = await pullWorld({ ...twoSides, ...extra })
    world.a.sides.forage(IRIS_STORE).data.set('k', LOCAL_SIDE)
    world.a.sides.forage(GOOGLE_SEARCH_STORE).data.set('k', LOCAL_SIDE)
    return world
}

/** Kills the pull at a native call and starts the next boot: nothing is held and no page flag stands. */
async function killAt(world: PullWorld, point: string): Promise<void> {
    world.native.crashAt(point)
    try {
        await world.pull()
    } catch (error) {
        if (!(error instanceof CrashError)) {
            throw error
        }
    }
    world.native.restart()
    clearLandedPageForTests()
    world.native.log.length = 0
    world.ops.length = 0
    world.platform.events.length = 0
}

const pendingOf = (world: PullWorld) => world.native.record?.pending ?? null

function pulledOf(result: RecoverResult): Extract<RecoverResult, { kind: 'pulled' }> {
    if (result.kind !== 'pulled') {
        throw new Error(`Expected a pulled result, got ${result.kind}${result.kind === 'stopped' ? ` ${JSON.stringify(result.stop)}` : ''}`)
    }
    return result
}

function stopOf(result: RecoverResult) {
    if (result.kind !== 'stopped') {
        throw new Error(`Expected a stop, got ${result.kind}`)
    }
    return result.stop
}

function askOf(result: RecoverResult): Extract<RecoverResult, { kind: 'ask' }> {
    if (result.kind !== 'ask') {
        throw new Error(`Expected an ask, got ${result.kind}${result.kind === 'stopped' ? ` ${JSON.stringify(result.stop)}` : ''}`)
    }
    return result
}

const answering = (committer: Committer, result: CommitResult): Committer => ({ ...committer, commit: async () => result })
const UNKNOWN = { status: 'unknown' } as unknown as CommitResult

const damagedTaskPreset = (profile: RtbWorld): ReadonlyMap<string, Uint8Array | null> => {
    const tail = [...(profile.refsByRow.get(rowId({ type: UNIT_TYPE.manifest, path: 'fixed.taskPresets[]' })) ?? [])][0]
    const key = keyOfTail(tail)
    return new Map([[key, damagedFrame(profile.store.get(key) as Uint8Array)]])
}

describe('r1: no pull pending', () => {
    test('a record with no pending pull, and one with a pending push, are `none` and nothing is written', async () => {
        const world = await pullWorld()
        expect(await world.recover()).toEqual({ kind: 'none' })
        expect(world.native.log).not.toContain('pullDrop')
        world.native.record = { base: null, pending: { kind: 'push', snapId: 'a'.repeat(26), packs: [], choice: null, tableGen: null, tableCheck: null, baseState: null }, verifyFailed: [] }
        expect(await world.recover()).toEqual({ kind: 'none' })
        expect(pendingOf(world)?.kind).toBe('push')
    })
})

describe('r2: not committing, so certainly not landed (S4-INTERRUPT a, b)', () => {
    test('(a) this PC unchanged: the same snapshot is pulled again over the pending pull, to the end', async () => {
        const world = await pullWorld({ local: [[LITERAL_KEY, OTHER_LITERAL]], targetInlay: null })
        await killAt(world, 'before:pullCommitting')
        expect(pendingOf(world)).toMatchObject({ committing: false })
        const done = pulledOf(await world.recover())
        expect(done.omittedUnits).toEqual([])
        const log = world.native.log
        // One write replaces the pending: a drop before it would lose the pull and its choice in a crash.
        expect(log).not.toContain('pullDrop')
        expect(log).toContain('pullBegin')
        expect(world.native.assets.get(LITERAL_KEY)).toEqual(LITERAL_BYTES)
        expect(world.native.record?.base).toMatchObject({ snapId: world.snapId })
        expect(world.native.record?.pending).toBeNull()
        expect(world.native.record?.flushOwed).toBeUndefined()
    })

    test('(b) a unit edit since the kill: the pending pull is dropped, not resumed, and the result says so', async () => {
        const world = await pullWorld()
        await killAt(world, 'before:pullCommitting')
        await unitEdit(world)
        const result = await world.recover()
        expect(result).toEqual({ kind: 'dropped', interrupted: true })
        expect(world.native.log).toContain('pullDrop')
        expect(world.native.log).not.toContain('pullBegin')
        expect(world.native.record?.pending).toBeNull()
        expect(world.native.record?.flushOwed).toBe(true)
        expect(world.native.record?.base).toBeNull()
    })

    test('a target the caller no longer accepts is dropped, not resumed', async () => {
        const world = await pullWorld({ targetInlay: null })
        await killAt(world, 'before:pullCommitting')
        const asked: string[] = []
        expect(await world.recover({}, snapId => { asked.push(snapId); return false })).toEqual({ kind: 'dropped', interrupted: true })
        expect(asked).toEqual([world.snapId])
        expect(world.native.log).not.toContain('pullBegin')
    })

    test('a target that left the folder is not pulled again: the pending pull is dropped', async () => {
        const world = await pullWorld({ targetInlay: null })
        await killAt(world, 'before:pullCommitting')
        world.native.roots.delete(world.snapId)
        expect(await world.recover()).toEqual({ kind: 'dropped', interrupted: true })
        expect(world.native.log).not.toContain('pullBegin')
        expect(world.native.record?.pending).toBeNull()
    })

    test('a resume that stops at its own begin returns that stop and keeps the pending pull', async () => {
        const world = await pullWorld({ targetInlay: null })
        await killAt(world, 'before:pullCommitting')
        world.native.failAt('pullBegin', 'io')
        expect(stopOf(await world.recover()).code).toBe('io')
        expect(pendingOf(world)).toMatchObject({ kind: 'pull', committing: false })
        expect(world.native.log).not.toContain('pullDrop')
    })
})

describe('r3: committing and not landed (S4-INTERRUPT f, f2, g, h)', () => {
    test('(f) the commit landed and is durable: N18, then the landed phase finishes silently', async () => {
        const world = await pullWorld({ local: [[LITERAL_KEY, OTHER_LITERAL]] })
        await killAt(world, 'before:pullLanded')
        expect(pendingOf(world)).toMatchObject({ committing: true, landed: false })
        pulledOf(await world.recover())
        expect(world.native.log.indexOf('pullLanded')).toBeGreaterThan(-1)
        expect(world.native.assets.get(LITERAL_KEY)).toEqual(LITERAL_BYTES)
        expect(world.native.record?.base).toMatchObject({ snapId: world.snapId })
    })

    test('(f2) a commit not known flushed: `unconfirmed`, N18 not written, nothing else written', async () => {
        const world = await pullWorld()
        await killAt(world, 'before:pullLanded')
        world.platform.durable = false
        expect(stopOf(await world.recover()).code).toBe('unconfirmed')
        expect(world.native.log).not.toContain('pullLanded')
        expect(world.native.log).not.toContain('pullUncommit')
        expect(pendingOf(world)).toMatchObject({ committing: true, landed: false })
    })

    test('(f2) a durability check that throws is not known flushed either: `unconfirmed`, N18 not written', async () => {
        const world = await pullWorld()
        await killAt(world, 'before:pullLanded')
        const stop = stopOf(await world.recover({ commitDurable: async () => { throw new Error('the flush failed') } }))
        expect(stop.code).toBe('unconfirmed')
        expect(world.native.log).not.toContain('pullLanded')
        expect(pendingOf(world)).toMatchObject({ committing: true, landed: false })
    })

    test('(g) the same crash and a unit edit: the neutral ask, nothing written', async () => {
        const world = await pullWorld()
        await killAt(world, 'before:pullLanded')
        await unitEdit(world)
        const ask = askOf(await world.recover())
        expect(ask).toMatchObject({ ask: 'neutral', items: [] })
        expect(world.native.log.filter(name => name.startsWith('pull') && name !== 'pullFree')).toEqual([])
        expect(pendingOf(world)).toMatchObject({ committing: true, landed: false })
    })

    test('(h) a commit that did not happen (manifest equals pre): N17, then it is treated as not committing', async () => {
        const world = await pullWorld({ local: [[LITERAL_KEY, OTHER_LITERAL]], targetInlay: null })
        await world.pull({ committer: answering(world.deps.committer as Committer, UNKNOWN) })
        world.native.restart()
        clearLandedPageForTests()
        world.native.log.length = 0
        pulledOf(await world.recover())
        const log = world.native.log
        expect(log.indexOf('pullUncommit')).toBeGreaterThan(-1)
        expect(log).not.toContain('pullDrop')
        expect(log.indexOf('pullBegin')).toBeGreaterThan(log.indexOf('pullUncommit'))
        expect(world.native.record?.base).toMatchObject({ snapId: world.snapId })
    })

    test('a PortableError of the manifest build stops with its code and writes nothing', async () => {
        const world = await pullWorld()
        await killAt(world, 'before:pullLanded')
        const { backend } = world.a
        const stop = stopOf(await world.recover({ backend: { ...backend, readUnits: async () => new Map() } }))
        expect(stop.code).toBe('store-damaged')
        expect(world.native.log).not.toContain('pullLanded')
        expect(world.native.log).not.toContain('pullUncommit')
        expect(pendingOf(world)).toMatchObject({ committing: true, landed: false })
    })
})

describe('S4b-LANDEDPAGE: a page that holds a landed pull never resumes a pull (D:373)', () => {
    test('a commit that did not happen, in the page that kept its hold: N17 and then `restart`, no drop and no new pull', async () => {
        const world = await pullWorld()
        await world.pull({ committer: answering(world.deps.committer as Committer, UNKNOWN) })
        expect(pageHoldsLandedPull()).toBe(true)
        world.native.restart()
        world.native.log.length = 0
        expect(await world.recover()).toEqual({ kind: 'restart' })
        expect(world.native.log).toContain('pullUncommit')
        expect(world.native.log).not.toContain('pullDrop')
        expect(world.native.log).not.toContain('pullBegin')
        expect(pendingOf(world)).toMatchObject({ committing: false })
    })

    test('a not-committing pending pull in a landed page answers `restart` and writes nothing', async () => {
        const world = await pullWorld()
        await killAt(world, 'before:pullCommitting')
        const { markLandedPageForTests } = await import('../pullCommit')
        markLandedPageForTests()
        expect(await world.recover()).toEqual({ kind: 'restart' })
        expect(world.native.log.filter(name => name === 'pullDrop' || name === 'pullBegin')).toEqual([])
    })

    test('the landed phase itself is allowed in a landed page: it takes no hold and no flush of the page', async () => {
        const world = await pullWorld({ local: [[LITERAL_KEY, OTHER_LITERAL]] })
        await killAt(world, 'after:pullLanded')
        const { markLandedPageForTests } = await import('../pullCommit')
        markLandedPageForTests()
        let flushes = 0
        pulledOf(await world.recover({ flush: async () => { flushes++ } }))
        expect(flushes).toBe(0)
        expect(world.platform.events).toEqual(['finish'])
    })
})

describe('r4: landed, judged by the local value of each replacing item (S4-INTERRUPT c, d, e, j; S4-SIDEEDIT)', () => {
    test('(c) no edit: each item is written from the stage, then the base advances to the target', async () => {
        const world = await pullWorld({ local: [[LITERAL_KEY, OTHER_LITERAL]] })
        await killAt(world, 'after:pullLanded')
        expect(pendingOf(world)).toMatchObject({ landed: true })
        pulledOf(await world.recover())
        expect(world.native.assets.get(LITERAL_KEY)).toEqual(LITERAL_BYTES)
        expect(world.native.record?.base).toMatchObject({ snapId: world.snapId })
        expect(world.native.record?.pending).toBeNull()
        expect(world.platform.events).toEqual(['finish'])
    })

    test('(d) a unit edit after the landing does not stop the finish: the manifest is never read', async () => {
        const world = await pullWorld({ local: [[LITERAL_KEY, OTHER_LITERAL]] })
        await killAt(world, 'after:pullLanded')
        await unitEdit(world)
        pulledOf(await world.recover())
        expect(world.native.assets.get(LITERAL_KEY)).toEqual(LITERAL_BYTES)
        expect(world.native.record?.base).toMatchObject({ snapId: world.snapId })
    })

    test('A1: recovery finishes from the stage when the folder index no longer lists any object, and asks no locate', async () => {
        const world = await pullWorld({ local: [[LITERAL_KEY, OTHER_LITERAL], [NAMED_KEY, bytesOfText('damaged bytes of another size')]], targetReplace: damagedTaskPreset })
        await killAt(world, 'after:pullLanded')
        // Another writer changed the folder: no pack lists the pulled objects any more.
        world.native.objects.clear()
        const done = pulledOf(await world.recover())
        expect(world.native.assets.get(LITERAL_KEY)).toEqual(LITERAL_BYTES)
        expect(world.native.assets.get(NAMED_KEY)).toEqual(NAMED_BYTES)
        expect(done.omittedUnits).toHaveLength(1)
        expect(world.native.log).not.toContain('locate')
        expect(world.native.log).toContain('stageLen')
        expect(world.native.record?.base).toMatchObject({ snapId: world.snapId })
    })

    test('an item already at the target value is not written again', async () => {
        const world = await pullWorld({ local: [[LITERAL_KEY, OTHER_LITERAL]] })
        await killAt(world, 'after:pullLanded')
        world.native.assets.set(LITERAL_KEY, LITERAL_BYTES)
        pulledOf(await world.recover())
        expect(world.ops.filter(op => op.includes(`open:${LITERAL_KEY}`))).toEqual([])
        expect(world.native.log).toContain('pullAdvance')
    })

    test('(j) a hash-named replacing asset is always written again, whatever its bytes', async () => {
        const world = await pullWorld({ local: [[NAMED_KEY, bytesOfText('damaged bytes of another size')]] })
        await killAt(world, 'after:pullLanded')
        pulledOf(await world.recover())
        expect(world.native.assets.get(NAMED_KEY)).toEqual(NAMED_BYTES)
    })

    test('a replacing item that holds neither version is the mixed ask: it is named and nothing is written', async () => {
        const world = await pullWorld({ local: [[LITERAL_KEY, OTHER_LITERAL]] })
        await killAt(world, 'after:pullLanded')
        world.native.assets.set(LITERAL_KEY, THIRD_LITERAL)
        const ask = askOf(await world.recover())
        expect(ask).toMatchObject({ ask: 'mixed', items: [{ kind: 'asset', ref: LITERAL_KEY }] })
        expect(world.native.assets.get(LITERAL_KEY)).toEqual(THIRD_LITERAL)
        expect(world.native.log).not.toContain('pullAdvance')
        expect(world.native.log).not.toContain('pullItemFailed')
        expect(world.ops.filter(op => op.startsWith('store:'))).toEqual([])
        expect(pendingOf(world)).toMatchObject({ landed: true })
    })

    test('the mixed ask writes no other item either', async () => {
        const world = await pullWorld({ local: [[LITERAL_KEY, OTHER_LITERAL], [NAMED_KEY, bytesOfText('damaged bytes of another size')]] })
        await killAt(world, 'after:pullLanded')
        world.native.assets.set(LITERAL_KEY, THIRD_LITERAL)
        askOf(await world.recover())
        expect(world.native.assets.get(NAMED_KEY)).toEqual(bytesOfText('damaged bytes of another size'))
    })

    test('(e) a side that began is re-applied even when it holds half of either version', async () => {
        const world = await withTwoSides()
        await killAt(world, 'after:pullSideStarted')
        expect(pendingOf(world)).toMatchObject({ sideStarted: 'side.iris' })
        world.a.sides.forage(IRIS_STORE).data.set('k', { v: 'half' })
        pulledOf(await world.recover())
        expect(world.a.sides.forage(IRIS_STORE).data.get('k')).toEqual(TARGET_SIDE)
        expect(world.a.sides.forage(GOOGLE_SEARCH_STORE).data.get('k')).toEqual(TARGET_SIDE)
    })

    test('S4-SIDEEDIT: a side not yet started that was edited after the crash is not overwritten, the mixed ask names it', async () => {
        const world = await withTwoSides()
        await killAt(world, 'after:pullSideStarted')
        world.a.sides.forage(GOOGLE_SEARCH_STORE).data.set('k', { v: 'edited after the crash' })
        const ask = askOf(await world.recover())
        expect(ask.items).toEqual([{ kind: 'side', ref: 'side.google-search' }])
        expect(world.a.sides.forage(GOOGLE_SEARCH_STORE).data.get('k')).toEqual({ v: 'edited after the crash' })
        expect(world.a.sides.forage(IRIS_STORE).data.get('k')).toEqual(LOCAL_SIDE)
    })
})

describe('S4-INTERRUPT(k, k2): the units the target left out, read from the stage by the recorded list (MC-15730, MC-15735)', () => {
    test('(k) the result names the units the staged list holds', async () => {
        const world = await pullWorld({ targetReplace: damagedTaskPreset })
        await killAt(world, 'after:pullLanded')
        const done = pulledOf(await world.recover())
        expect(done.omittedUnits).toHaveLength(1)
        expect(done.omittedUnits?.[0]).toMatchObject({ kind: 'unit', reason: 'unreadable' })
        expect('omittedUnreadable' in done).toBe(false)
    })

    test('(k2) a staged list that cannot be read: the pull finishes, the base advances, the result says the units cannot be listed', async () => {
        const world = await pullWorld({ targetReplace: damagedTaskPreset })
        await killAt(world, 'after:pullLanded')
        const list = pendingOf(world)?.omittedList
        expect(list).toBeTruthy()
        world.native.stageDirs.get(world.snapId)?.delete(list as string)
        const done = pulledOf(await world.recover())
        expect(done).toMatchObject({ omittedUnits: null, omittedUnreadable: true })
        expect(world.native.record?.base).toMatchObject({ snapId: world.snapId })
    })

    test('(k2) a staged list whose length cannot be read finishes the same way: unreadable, the base advances', async () => {
        const world = await pullWorld({ targetReplace: damagedTaskPreset })
        await killAt(world, 'after:pullLanded')
        world.native.failAt('stageLen', 'io')
        const done = pulledOf(await world.recover())
        expect(done).toMatchObject({ omittedUnits: null, omittedUnreadable: true })
        expect(world.native.record?.base).toMatchObject({ snapId: world.snapId })
        expect(world.native.record?.pending).toBeNull()
    })

    test('a list that is no canonical list is unreadable too', async () => {
        const world = await pullWorld({ targetReplace: damagedTaskPreset })
        await killAt(world, 'after:pullLanded')
        const list = pendingOf(world)?.omittedList as string
        const held = world.native.stageDirs.get(world.snapId)?.get(list)
        world.native.stageDirs.get(world.snapId)?.set(list, { kind: held?.kind ?? 7, plain: bytesOfText('not a list') })
        expect(pulledOf(await world.recover())).toMatchObject({ omittedUnits: null, omittedUnreadable: true })
    })
})

describe('S4-INTERRUPT(l): a bulk commit killed after its marker (K21c)', () => {
    /** The real committer's own bulk marker, standing, and then the kill: the commit key keeps `current` = pre. */
    const killedAfterMarker = (committer: Committer): Committer => ({
        ...committer,
        commit: async read => {
            const opened = await committer.openHeldBulk?.(read, { label: 'import' })
            if (opened?.status !== 'opened') {
                throw new Error('The bulk marker was not set.')
            }
            throw new CrashError('after the bulk marker')
        },
    })

    const markerOf = async (world: PullWorld) => {
        const { classifyCommitRead } = await import('src/ts/storage/store2/commitKey')
        const classified = classifyCommitRead(await (world.deps.committer as Committer).readCommit())
        if (classified.status !== 'parsed') {
            throw new Error('The commit key does not parse.')
        }
        return classified.value
    }

    test('r3 sees the pre manifest, N17 and r2 resume; the resumed commit lands over the standing marker, which stays', async () => {
        const world = await pullWorld({ local: [[LITERAL_KEY, OTHER_LITERAL]], targetInlay: null })
        const before = await markerOf(world)
        expect(before.staging).toBeNull()
        await world.pull({ committer: killedAfterMarker(world.deps.committer as Committer) })
        world.native.restart()
        clearLandedPageForTests()
        world.native.log.length = 0
        expect(pendingOf(world)).toMatchObject({ committing: true, landed: false })
        const standing = await markerOf(world)
        expect(standing.staging).not.toBeNull()
        expect(standing.current?.key).toBe(before.current?.key)

        pulledOf(await world.recover())
        const log = world.native.log
        expect(log.indexOf('pullUncommit')).toBeGreaterThan(-1)
        expect(log.indexOf('pullCommitting')).toBeGreaterThan(log.indexOf('pullUncommit'))
        expect(log.indexOf('pullAdvance')).toBeGreaterThan(log.indexOf('pullLanded'))
        expect(world.native.assets.get(LITERAL_KEY)).toEqual(LITERAL_BYTES)
        expect(world.native.record?.base).toMatchObject({ snapId: world.snapId })
        expect(world.native.record?.pending).toBeNull()
        const after = await markerOf(world)
        // An ordinary commit under a standing marker keeps the marker, as it does over an interrupted restore.
        expect(after.staging).toEqual(standing.staging)
        expect(after.current?.key).not.toBe(before.current?.key)
    })
})

describe('S4b-GS: an item that failed its write in two recoveries offers Keep mine (MC-15731, MC-15732; M17)', () => {
    async function landedWithFailingAsset(): Promise<PullWorld> {
        const world = await pullWorld({ local: [[LITERAL_KEY, OTHER_LITERAL]] })
        world.hooks.failKey = key => key === LITERAL_KEY
        return world
    }

    const failedOf = (world: PullWorld): number | undefined => pendingOf(world)?.replacing?.find(item => item.ref === LITERAL_KEY)?.failed

    test('the in-run failure is not counted; the first recovery failure counts one and offers nothing; the second offers', async () => {
        const world = await landedWithFailingAsset()
        const inRun = await world.pull()
        expect(inRun.kind === 'stopped' && inRun.stop.code).toBe('replace-failed')
        expect(failedOf(world)).toBeUndefined()
        world.native.restart()
        clearLandedPageForTests()

        const first = stopOf(await world.recover())
        expect(first.code).toBe('replace-failed')
        expect(first.offer).toBeUndefined()
        expect(failedOf(world)).toBe(1)

        const second = stopOf(await world.recover())
        expect(second.offer).toBe('keep-mine')
        expect(second.items).toEqual([{ kind: 'asset', ref: LITERAL_KEY, state: 'failed', cause: 'write' }])
        expect(failedOf(world)).toBe(2)
        expect(world.native.log).not.toContain('pullAdvance')
    })

    test('the offer is made when the failing item is not the last one: a failing side with another item after it', async () => {
        const world = await withTwoSides()
        await killAt(world, 'after:pullLanded')
        world.a.sides.forage(IRIS_STORE).failClear = true
        expect(stopOf(await world.recover()).offer).toBeUndefined()
        const second = stopOf(await world.recover())
        expect(second.offer).toBe('keep-mine')
        expect(second.items).toContainEqual({ kind: 'side', ref: 'side.google-search', state: 'not-started' })
    })

    test('a staged copy found missing after the commit is an `io` stop that counts, and offers at two (MC-15732)', async () => {
        const world = await pullWorld({ local: [[LITERAL_KEY, OTHER_LITERAL]] })
        await killAt(world, 'after:pullLanded')
        const target = pendingOf(world)?.replacing?.find(item => item.ref === LITERAL_KEY)?.targetOid as string
        world.native.stageDirs.get(world.snapId)?.delete(target)
        const first = stopOf(await world.recover())
        expect(first.code).toBe('io')
        expect(first.offer).toBeUndefined()
        expect(failedOf(world)).toBe(1)
        expect(stopOf(await world.recover()).offer).toBe('keep-mine')
        expect(world.native.stageDirs.has(world.snapId)).toBe(true)
    })

    test('a stage file whose length cannot be read is an `io` stop that counts, and offers at two (MC-15732)', async () => {
        const world = await pullWorld({ local: [[LITERAL_KEY, OTHER_LITERAL]] })
        await killAt(world, 'after:pullLanded')
        world.native.failAt('stageLen', 'io')
        const first = stopOf(await world.recover())
        expect(first.code).toBe('io')
        expect(first.items).toEqual([{ kind: 'asset', ref: LITERAL_KEY, state: 'failed', cause: 'io' }])
        expect(first.offer).toBeUndefined()
        expect(failedOf(world)).toBe(1)
        expect(stopOf(await world.recover()).offer).toBe('keep-mine')
        expect(failedOf(world)).toBe(2)
        expect(world.native.log).not.toContain('pullAdvance')
        world.native.healAt('stageLen')
        pulledOf(await world.recover())
        expect(world.native.assets.get(LITERAL_KEY)).toEqual(LITERAL_BYTES)
    })

    test('a session code from the length request is no failed item: the run stops with it and counts nothing', async () => {
        const world = await pullWorld({ local: [[LITERAL_KEY, OTHER_LITERAL]] })
        await killAt(world, 'after:pullLanded')
        world.native.failAt('stageLen', 'busy')
        expect(stopOf(await world.recover()).code).toBe('busy')
        expect(failedOf(world)).toBeUndefined()
    })

    test('a replacing file W2 cannot flush counts as a failed item with cause `flush`, and offers at two', async () => {
        const world = await pullWorld({ local: [[LITERAL_KEY, OTHER_LITERAL]] })
        world.native.failSyncs.add(`f:${LITERAL_KEY}`)
        expect(stopOf(await world.pull()).code).toBe('replace-failed')
        expect(failedOf(world)).toBeUndefined()
        world.native.restart()
        clearLandedPageForTests()
        const first = stopOf(await world.recover())
        expect(first.items).toEqual([{ kind: 'asset', ref: LITERAL_KEY, state: 'failed', cause: 'flush' }])
        expect(first.offer).toBeUndefined()
        expect(failedOf(world)).toBe(1)
        expect(stopOf(await world.recover()).offer).toBe('keep-mine')
    })

    test('W2 in recovery covers items an earlier run wrote (done items) as well as the ones this run writes', async () => {
        const world = await pullWorld({ local: [[LITERAL_KEY, OTHER_LITERAL]] })
        await killAt(world, 'after:pullLanded')
        world.native.assets.set(LITERAL_KEY, LITERAL_BYTES)
        world.native.folders.write(LITERAL_KEY)
        world.native.failSyncs.add(`f:${LITERAL_KEY}`)
        const stop = stopOf(await world.recover())
        expect(stop.code).toBe('replace-failed')
        expect(stop.items).toEqual([{ kind: 'asset', ref: LITERAL_KEY, state: 'failed', cause: 'flush' }])
        expect(world.native.log).not.toContain('pullAdvance')
    })

    test('a recovery that succeeds after a failure advances the base and clears the record', async () => {
        const world = await landedWithFailingAsset()
        await world.pull()
        world.native.restart()
        clearLandedPageForTests()
        expect(stopOf(await world.recover()).code).toBe('replace-failed')
        world.hooks.failKey = null
        pulledOf(await world.recover())
        expect(world.native.record?.pending).toBeNull()
        expect(world.native.record?.base).toMatchObject({ snapId: world.snapId })
    })
})

describe('S4b-PORTABLEMAP: a PortableError at the base advance stops with its code and does not advance', () => {
    test('b8 in recovery: the landed phase ends with the code, the pending pull stays landed', async () => {
        const world = await pullWorld({ local: [[LITERAL_KEY, OTHER_LITERAL]] })
        await killAt(world, 'after:pullLanded')
        const { backend } = world.a
        const stop = stopOf(await world.recover({
            backend: {
                ...backend,
                readUnits: async keys => {
                    void keys
                    return new Map()
                },
            },
        }))
        expect(stop.code).toBe('store-damaged')
        expect(world.native.log).not.toContain('pullAdvance')
        expect(pendingOf(world)).toMatchObject({ landed: true })
    })
})
