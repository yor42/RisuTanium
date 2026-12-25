// @vitest-environment node
/**
 * Pulls that did not finish (#410 S5, Table R): the recovery classifies the record against the store and asks where a restore
 * or an unknown state decides, and `syncRun` takes the answers. The real modules run over the recording fake with real store2
 * profiles, real commits and real roots. Synthetic data only. "Guard" has no pre-fix base.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'
import { buildBuckets, type BucketItem } from '../buckets'
import { encodeInlayPlain } from '../inlayPlain'
import { id32ToText, oidOf } from '../objectIds'
import type { RootBody } from '../snapshotRoot'
import { clearLandedPageForTests } from '../pullCommit'
import { readAppInlayRecord } from 'src/ts/process/files/inlayStore'
import type { RecoverResult } from '../pullRecovery'
import type { SyncAsk } from '../syncAsk'
import { GOOGLE_SEARCH_STORE, IRIS_STORE } from '../../rtb/sideStoreConfig'
import {
    addInlay, askOfResult, bulkCommit, bulkCommitThenKill, bytesOfText, currentManifestKey, CUT_AT, cutPull, cutSync, didOf, editPreset,
    finishAnswer, folderSnapshot, forgeRoot, LITERAL_BYTES, LITERAL_KEY, manifestBodyOf, mineAnswer, PULL_INLAY_ID, pullWorld,
    restoreManifest, restorePointOf, resave, rootOf, snapIdOf, storeCopy, syncedWorld, targetWorld, tipsInFolder, unitEdit, unknownCommit,
    useAnswer, runWorld,
    type PullWorld, type PullWorldSpec, type RunWorld, type TargetWorld, type UnfinishedPhase,
} from './syncNativeFake'

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => { throw new Error('no page store in this test') } }))
vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: async () => null, keys: async () => [] }) } }))

afterEach(() => {
    clearLandedPageForTests()
    vi.restoreAllMocks()
})

const OTHER_LITERAL = Uint8Array.from(LITERAL_BYTES, byte => byte ^ 1)
const THIRD_LITERAL = bytesOfText('a third value of the literal asset')

/** The id of the `n`th root this PC publishes. */
const mineId = (n: number): string => snapIdOf(100 + n)

const forged = (letter: string): string => letter.repeat(25) + 's'

const pendingOf = (world: PullWorld) => world.native.record?.pending ?? null

const restore = (world: PullWorld, note = 'restored'): Promise<void> => editPreset(world.a.backend, note, 'restore')

const edit = (world: PullWorld, note = 'edited'): Promise<void> => editPreset(world.a.backend, note)

/** A second sync beside whatever is pulled: a child of B's first root, as another PC publishes it. */
const competitor = (held: TargetWorld, letter = 'v'): string =>
    forgeRoot(held.world, held.like, forged(letter), { lineage: [held.world.snapId] })

function askOf(result: RecoverResult): Extract<RecoverResult, { kind: 'ask' }> {
    if (result.kind !== 'ask') {
        throw new Error(`Expected a question, got ${result.kind}${result.kind === 'stopped' ? ` ${JSON.stringify(result.stop)}` : ''}`)
    }
    return result
}

const useIds = (ask: SyncAsk): string[] => ask.options.use.map(tip => tip.snapId).sort()

/** A root of `like` with an inlay of its own, so that its pull has an object to fetch; `plain` is that object's bytes. */
function ownInlayRoot(held: TargetWorld, snapId: string): { oid: Uint8Array, plain: Uint8Array } {
    const { world, like } = held
    const plain = encodeInlayPlain({ id: 'new.png', repr: 'blob', mime: 'image/png', fields: {} }, bytesOfText(`an inlay of ${snapId}`))
    const oid = oidOf(world.b.kId, 4, plain)
    world.native.plantObject(oid, 4, plain)
    const items: BucketItem[] = [{ key: 'new.png', oid, size: plain.length }]
    const buckets = buildBuckets(world.b.kId, 'inlays', items)
    for (const bucket of buckets) {
        world.native.plantObject(bucket.oid, 6, bucket.body)
    }
    forgeRoot(world, like, snapId, { lineage: [world.snapId] }, root => { root.inlays = buckets.map(bucket => id32ToText(bucket.oid)) })
    return { oid, plain }
}

/** The target's manifest object and the files staged for it are lost, so its pull breaks before it begins. */
function loseManifest(world: RunWorld, root: RootBody, snapId: string): () => void {
    const held = world.native.objects.get(root.manifest.oid)
    world.native.objects.delete(root.manifest.oid)
    world.native.stageDirs.delete(snapId)
    return () => {
        if (held !== undefined) {
            world.native.objects.set(root.manifest.oid, held)
        }
    }
}

// ---------------------------------------------------------------- the reproducers

/** B's assets differ from this PC's, so a landed pull has an item to replace. */
const replacing: PullWorldSpec = { local: [[LITERAL_KEY, OTHER_LITERAL]], targetInlay: null }

describe('S5-RL1: a landed pull is not finished over a restore (reproducer)', () => {
    test('a restore that leaves the replacing item at its old value asks and writes nothing', async () => {
        const world = await pullWorld(replacing)
        await cutPull(world, 'after:pullLanded')
        await restore(world)
        const before = folderSnapshot(world)
        const result = await world.recover()
        expect(result.kind).toBe('ask')
        expect(askOf(result).ask).toBe('restored-pull')
        expect(world.native.assets.get(LITERAL_KEY)).toEqual(OTHER_LITERAL)
        expect(folderSnapshot(world)).toEqual(before)
    })
})

describe('S5-RL2: a restore of exactly the pre-pull content still asks (reproducer)', () => {
    test('a pull that had not committed is not resumed over it', async () => {
        const world = await pullWorld({ targetInlay: null })
        const earlier = await manifestBodyOf(world)
        await cutPull(world, 'before:pullCommitting')
        await restoreManifest(world, earlier)
        const restored = await manifestBodyOf(world)
        const result = await world.recover()
        expect(result.kind).toBe('ask')
        expect((await manifestBodyOf(world)).fixed).toEqual(restored.fixed)
        expect(pendingOf(world)).toMatchObject({ kind: 'pull', snapId: world.snapId })
    })
})

describe('S5-RL3: the resume replaces the pending in one write (reproducer)', () => {
    test('killed at the begin of the resume, the pending still names the target', async () => {
        const world = await pullWorld({ targetInlay: null })
        await cutPull(world, 'before:pullCommitting')
        world.native.crashAt('before:pullBegin')
        await world.recover().catch(() => undefined)
        world.native.restart()
        expect(pendingOf(world)).toMatchObject({ kind: 'pull', snapId: world.snapId })
    })
})

describe('S5-RL4: a commit that never ran is undone and judged as not committing (reproducer)', () => {
    test('with a chat edited since, the pending pull is dropped and the result says so', async () => {
        const world = await pullWorld({ targetInlay: null })
        await world.pull(unknownCommit(world))
        world.native.restart()
        clearLandedPageForTests()
        await edit(world)
        world.native.log.length = 0
        const result = await world.recover()
        expect(result).toEqual({ kind: 'dropped', interrupted: true })
        expect(world.native.log).toContain('pullUncommit')
        expect(pendingOf(world)).toBeNull()
    })
})

// ---------------------------------------------------------------- Table R

type Change = 'edit' | 'restore to the old content' | 'restore to other content' | 'in-app restore point'

/** `targetWorld`, with the manifest this PC had before its first pull, which the restore points still name. */
async function targetWorldWithPoint(): Promise<TargetWorld & { point: string }> {
    const world = await runWorld()
    const point = await currentManifestKey(world)
    expect((await world.pull()).kind).toBe('pulled')
    clearLandedPageForTests()
    return { world, like: rootOf(world.b, world.snapId), target: await world.advanceB('one'), point }
}

/** A pulled target, cut at `phase`, then this PC's store changed. */
async function changedAfterCut(phase: UnfinishedPhase, change: Change): Promise<TargetWorld> {
    const held = await targetWorldWithPoint()
    const { world, point } = held
    const older = await manifestBodyOf(world)
    await cutSync(world, CUT_AT[phase])
    switch (change) {
        case 'edit':
            await edit(world)
            break
        case 'restore to the old content':
            await restoreManifest(world, older)
            break
        case 'restore to other content':
            await restore(world)
            break
        case 'in-app restore point':
            await restorePointOf(world, point)
            break
    }
    return held
}

const RESTORES: readonly Change[] = ['restore to the old content', 'restore to other content', 'in-app restore point']

describe('S5-RESTORE: Table R, each phase against each change (guard; mutants MS25, MS26)', () => {
    test.each(RESTORES)('not committing, %s: asks restored-pull', async change => {
        const { world, target } = await changedAfterCut('pending', change)
        const before = folderSnapshot(world)
        const asked = askOfResult(await world.sync())
        expect(asked.case).toBe('restored-pull')
        expect(asked.warnings.restored).toBe('yes')
        expect(asked.target?.snapId).toBe(target)
        expect(folderSnapshot(world)).toEqual(before)
    })

    test('not committing, an edit: dropped, and the next question or push is formed with the interrupted notice', async () => {
        const { world } = await changedAfterCut('pending', 'edit')
        const result = await world.sync()
        expect(result.kind).not.toBe('stopped')
        expect(world.native.log).toContain('pullDrop')
        expect(pendingOf(world)).toBeNull()
        expect(result.kind === 'ask' ? result.ask.interrupted : didOf(result).notice?.kind === 'interrupted').toBe(true)
    })

    test.each(RESTORES)('landed, %s: asks restored-pull and writes nothing', async change => {
        const { world } = await changedAfterCut('landed', change)
        const before = folderSnapshot(world)
        const asked = askOfResult(await world.sync())
        expect(asked.case).toBe('restored-pull')
        expect(folderSnapshot(world)).toEqual(before)
    })

    test('landed, an edit: finished from the stage', async () => {
        const { world, target } = await changedAfterCut('landed', 'edit')
        didOf(await world.sync())
        expect(world.native.record?.base?.snapId).toBe(target)
    })

    test('committing with the commit run, nothing since: recorded as landed and finished', async () => {
        const { world, target } = await targetWorld()
        await cutSync(world, CUT_AT.committing)
        expect(pendingOf(world)).toMatchObject({ committing: true, landed: false })
        expect(didOf(await world.sync()).action).toBe('pulled')
        expect(world.native.record?.base?.snapId).toBe(target)
    })

    test('committing under a bulk marker (`baseSeq` plus 2): the local manifest is the target, so it landed', async () => {
        const { world, target } = await targetWorld()
        await world.sync(undefined, bulkCommitThenKill(world)).catch(() => undefined)
        world.native.restart()
        clearLandedPageForTests()
        expect(pendingOf(world)).toMatchObject({ committing: true, landed: false })
        world.native.log.length = 0
        expect(didOf(await world.sync()).action).toBe('pulled')
        // Recorded as landed from the local manifest: nothing was undone and no pull began again.
        expect(world.native.log).not.toContain('pullUncommit')
        expect(world.native.log).not.toContain('pullBegin')
        expect(world.native.record?.base?.snapId).toBe(target)
    })

    test('the window after the commit, an edit: neutral, with a restore only possible', async () => {
        const { world } = await changedAfterCut('committing', 'edit')
        const before = folderSnapshot(world)
        const asked = askOfResult(await world.sync())
        expect(asked.case).toBe('neutral')
        expect(asked.warnings.restored).toBe('possible')
        expect(folderSnapshot(world)).toEqual(before)
    })

    test('committing, the commit never ran and the old content restored: neutral, possibly restored', async () => {
        const { world } = await targetWorld()
        const older = await manifestBodyOf(world)
        await cutSync(world, 'never', undefined, unknownCommit(world))
        expect(pendingOf(world)).toMatchObject({ committing: true, landed: false })
        await restoreManifest(world, older)
        const asked = askOfResult(await world.sync())
        expect(asked.case).toBe('neutral')
        expect(asked.warnings.restored).toBe('possible')
    })

    test('committing with the commit run, an edit and then a restore: a restore is named', async () => {
        const { world } = await changedAfterCut('committing', 'edit')
        await restore(world)
        const asked = askOfResult(await world.sync())
        expect(asked.case).toBe('restored-pull')
        expect(asked.warnings.restored).toBe('yes')
    })

    test('a store whose `seq` went back drops the pending pull', async () => {
        const world = await pullWorld({ targetInlay: null })
        const putBack = storeCopy(world)
        await edit(world)
        await cutPull(world, 'before:pullCommitting')
        putBack()
        world.native.log.length = 0
        expect(await world.recover()).toEqual({ kind: 'dropped', interrupted: true })
        expect(world.native.log).not.toContain('pullBegin')
    })

    test('a second pull right after a landed one, cut before its commit, is resumed and not asked', async () => {
        const { world } = await targetWorld()
        didOf(await world.sync())
        clearLandedPageForTests()
        const second = await world.advanceB('two')
        await cutSync(world, CUT_AT.pending)
        const done = didOf(await world.sync())
        expect(done.action).toBe('pulled')
        expect(world.native.record?.base?.snapId).toBe(second)
    })
})

describe('S5-RESTORE: a store whose `seq` went back under a committing pull (guard)', () => {
    test('holding the content from before the pull, the commit is undone and the pull dropped', async () => {
        const held = await syncedWorld()
        const putBack = storeCopy(held)
        await resave(held)
        await held.advanceB('one')
        await cutSync(held, 'never', undefined, unknownCommit(held))
        expect(pendingOf(held)).toMatchObject({ committing: true, landed: false })
        putBack()
        held.native.log.length = 0
        didOf(await held.sync())
        expect(held.native.log).toContain('pullUncommit')
        expect(held.native.log).toContain('pullDrop')
    })
})

// ---------------------------------------------------------------- S5-FINISH

type UnfinishedAsk = 'restored-pull' | 'neutral'

/** `restored-pull`: cut before the commit, then a restore. `neutral`: cut after the commit, then an edit. */
async function interrupted(held: TargetWorld, kind: UnfinishedAsk, answer?: ReturnType<typeof useAnswer>): Promise<void> {
    await cutSync(held.world, kind === 'neutral' ? CUT_AT.committing : CUT_AT.pending, answer)
    if (kind === 'neutral') {
        await edit(held.world)
    } else {
        await restore(held.world)
    }
}

const ASKS: readonly UnfinishedAsk[] = ['restored-pull', 'neutral']

describe('S5-FINISH: finish completes the recorded pull and nothing else (guard; mutants MS75, MS78, MS80)', () => {
    test.each(ASKS)('%s: Cancel repeats the question and writes nothing', async kind => {
        const held = await targetWorld()
        await interrupted(held, kind)
        const asked = askOfResult(await held.world.sync())
        const before = folderSnapshot(held.world)
        expect(askOfResult(await held.world.sync())).toEqual(asked)
        expect(folderSnapshot(held.world)).toEqual(before)
    })

    test.each([['committing'], ['landed']] as const)('restored-pull from a %s pull: Cancel repeats the question and writes nothing', async phase => {
        const { world } = await targetWorld()
        await cutSync(world, CUT_AT[phase])
        if (phase === 'committing') {
            await edit(world)
        }
        await restore(world)
        const asked = askOfResult(await world.sync())
        expect(asked.case).toBe('restored-pull')
        const before = folderSnapshot(world)
        expect(askOfResult(await world.sync())).toEqual(asked)
        expect(folderSnapshot(world)).toEqual(before)
    })

    test.each([
        ['restored-pull', 'pending'], ['restored-pull', 'committing'], ['restored-pull', 'landed'],
    ] as const)('%s from a %s pull: finish brings the target in', async (kind, phase) => {
        const held = await targetWorld()
        const { world, target } = held
        await cutSync(world, CUT_AT[phase])
        if (phase === 'committing') {
            await edit(world)
        }
        await restore(world)
        const asked = askOfResult(await world.sync())
        expect(asked.case).toBe(kind)
        expect(asked.options.finish).toBe(target)
        const done = didOf(await world.sync(finishAnswer(asked)))
        expect(done).toMatchObject({ action: 'pulled', resumed: true, superseding: null })
        expect(world.native.record?.base?.snapId).toBe(target)
        expect(world.native.record?.pending).toBeNull()
    })

    test.each([
        ['pending'], ['committing'], ['landed'],
    ] as const)('mine from a %s pull publishes this PC and supersedes the target', async phase => {
        const held = await targetWorld()
        const { world, target } = held
        await cutSync(world, CUT_AT[phase])
        if (phase === 'committing') {
            await edit(world)
        }
        await restore(world)
        const asked = askOfResult(await world.sync())
        const done = didOf(await world.sync(mineAnswer(asked)))
        expect(done.action).toBe('pushed')
        expect(tipsInFolder(world)).toEqual([mineId(1)])
        expect(rootOf(world.b, mineId(1)).supersedes).toContain(target)
    })

    test.each(ASKS)('%s with the target gone: no finish', async kind => {
        const held = await targetWorld()
        await interrupted(held, kind)
        held.world.native.roots.delete(held.target)
        const asked = askOfResult(await held.world.sync())
        expect(asked.case).toBe(kind)
        expect(asked.options.finish).toBeNull()
        expect(asked.options.mine).toBe(true)
        expect(asked.target?.device).toBeNull()
    })

    test.each(ASKS)('(i) %s: a competing sync made later is untouched, and is asked about next', async kind => {
        const held = await targetWorld()
        await interrupted(held, kind)
        const v = competitor(held)
        const asked = askOfResult(await held.world.sync())
        expect(asked.tips.map(tip => tip.snapId).sort()).toEqual([held.target, v].sort())
        held.world.native.log.length = 0
        const done = didOf(await held.world.sync(finishAnswer(asked)))
        expect(done.superseding).toBeNull()
        expect(held.world.native.log).not.toContain('pushBegin')
        expect(held.world.native.record?.base?.snapId).toBe(held.target)
        expect(tipsInFolder(held.world).sort()).toEqual([held.target, v].sort())
        clearLandedPageForTests()
        const next = askOfResult(await held.world.sync())
        expect(next.case).toBe('competing')
        expect(useIds(next)).toEqual([held.target, v].sort())
    })

    test.each(ASKS)('(ii) %s: the target continued elsewhere, with a competitor: the target is pulled and both stay tips', async kind => {
        const held = await targetWorld()
        await interrupted(held, kind)
        const u = await held.world.advanceB('two')
        const v = competitor(held)
        const asked = askOfResult(await held.world.sync())
        expect(asked.tips.map(tip => tip.snapId).sort()).toEqual([u, v].sort())
        const done = didOf(await held.world.sync(finishAnswer(asked)))
        expect(done.superseding).toBeNull()
        expect(held.world.native.record?.base?.snapId).toBe(held.target)
        expect(tipsInFolder(held.world).sort()).toEqual([u, v].sort())
        clearLandedPageForTests()
        const next = askOfResult(await held.world.sync())
        expect(next.case).toBe('competing')
        expect(useIds(next)).toEqual([u, v].sort())
    })

    test('(iii) a recorded choice is kept as it is: S supersedes what it named and not a later sync', async () => {
        const held = await targetWorld()
        const { world, target } = held
        const v = competitor(held)
        const first = askOfResult(await world.sync())
        expect(first.case).toBe('competing')
        await cutSync(world, CUT_AT.pending, useAnswer(first, target))
        const recorded = structuredClone(pendingOf(world)?.choice)
        const v2 = competitor(held, 'j')
        await restore(world)
        const asked = askOfResult(await world.sync())
        expect(asked.case).toBe('restored-pull')
        expect(asked.target?.settles).toEqual([v])
        const begin = vi.spyOn(world.native, 'pullBegin')
        const done = didOf(await world.sync(finishAnswer(asked)))
        expect(begin.mock.calls[0][1].choice).toEqual(recorded)
        expect(done.superseding).toBe('published')
        const s = world.native.record?.base?.snapId as string
        expect(rootOf(world.b, s).supersedes).toContain(v)
        expect(rootOf(world.b, s).supersedes).not.toContain(v2)
        clearLandedPageForTests()
        const next = askOfResult(await world.sync())
        expect(next.case).toBe('competing')
        expect(useIds(next)).toEqual([s, v2].sort())
    })

    test.each(ASKS)('(iv) %s: killed after the begin of finish, the pending names no S and nothing superseded', async kind => {
        const held = await targetWorld()
        await interrupted(held, kind)
        const v = competitor(held)
        const asked = askOfResult(await held.world.sync())
        await cutSync(held.world, 'before:pullCommitting', finishAnswer(asked))
        expect(pendingOf(held.world)?.choice).toMatchObject({ kind: 'theirs', kept: held.target, snapId: null, supersedes: [] })
        const next = askOfResult(await held.world.sync())
        expect(next.interrupted).toBe(true)
        expect(next.tips.map(tip => tip.snapId).sort()).toEqual([held.target, v].sort())
        // The interrupted pull's own commit stamped the store and was never recorded, so a restore is named on both.
        expect(next.warnings.restored).toBe('yes')
        expect(pendingOf(held.world)).toBeNull()
    })

    test('(iv) without a competitor the interrupted finish completes without a question', async () => {
        const held = await targetWorld()
        await interrupted(held, 'restored-pull')
        const asked = askOfResult(await held.world.sync())
        await cutSync(held.world, 'before:pullCommitting', finishAnswer(asked))
        expect(didOf(await held.world.sync()).action).toBe('pulled')
        expect(held.world.native.record?.base?.snapId).toBe(held.target)
    })

    test('(v) an own root that reads damaged, the target continued: no S', async () => {
        const world = await syncedWorld()
        const like = rootOf(world.b, world.snapId)
        const mine = world.native.roots.get(world.snapId)
        world.native.roots.delete(world.snapId)
        const t = forgeRoot(world, like, forged('t'))
        await cutSync(world, CUT_AT.pending)
        expect(pendingOf(world)).toMatchObject({ kind: 'pull', snapId: t })
        world.native.roots.set(world.snapId, { snapId: world.snapId, plain: mine?.plain ?? null, state: 'damaged' })
        forgeRoot(world, like, forged('u'), { lineage: [t] })
        await restore(world)
        const asked = askOfResult(await world.sync())
        world.native.log.length = 0
        const done = didOf(await world.sync(finishAnswer(asked)))
        expect(done.superseding).toBeNull()
        expect(world.native.log).not.toContain('pushBegin')
        expect(world.native.record?.base?.snapId).toBe(t)
    })

    test('(vi) the target breaks before the new begin: the record stands and the same question comes back', async () => {
        const held = await targetWorld()
        const { world, target } = held
        const v = competitor(held)
        const first = askOfResult(await world.sync())
        await cutSync(world, CUT_AT.pending, useAnswer(first, target))
        await restore(world)
        const asked = askOfResult(await world.sync())
        loseManifest(world, rootOf(world.b, target), target)
        const record = JSON.stringify(world.native.record)
        const again = askOfResult(await world.sync(finishAnswer(asked)))
        expect(again.case).toBe('restored-pull')
        expect(again.broken?.snapId).toBe(target)
        expect(again.options.finish).toBeNull()
        expect(useIds(again)).toEqual([v])
        expect(JSON.stringify(world.native.record)).toBe(record)
    })
})

// ---------------------------------------------------------------- S5-NEUTRAL

describe('S5-NEUTRAL: the answers to a pull that may not have finished (guard)', () => {
    test('use pulls another sync over the pending pull', async () => {
        const held = await targetWorld()
        await interrupted(held, 'neutral')
        const v = competitor(held)
        const asked = askOfResult(await held.world.sync())
        expect(asked.case).toBe('neutral')
        const done = didOf(await held.world.sync(useAnswer(asked, v)))
        expect(done.action).toBe('pulled')
        expect(tipsInFolder(held.world)).toHaveLength(1)
    })

    test('mine publishes this PC over the pending pull', async () => {
        const held = await targetWorld()
        await interrupted(held, 'neutral')
        const asked = askOfResult(await held.world.sync())
        expect(didOf(await held.world.sync(mineAnswer(asked))).action).toBe('pushed')
        expect(tipsInFolder(held.world)).toEqual([mineId(1)])
    })

    test('mine without a commit known to be on disk stops `unconfirmed` and writes nothing', async () => {
        const held = await targetWorld()
        await interrupted(held, 'neutral')
        const asked = askOfResult(await held.world.sync())
        const before = folderSnapshot(held.world)
        const result = await held.world.sync(mineAnswer(asked), { commitDurable: async () => false })
        expect(result).toMatchObject({ kind: 'stopped', stop: { code: 'unconfirmed' } })
        expect(folderSnapshot(held.world)).toEqual(before)
    })
})

// ---------------------------------------------------------------- S5-MIXED

const TARGET_SIDE = { v: 'target' }
const LOCAL_SIDE = { v: 'local' }

/** A pull cut as it landed, with an asset and two sides to replace, and then the asset at a third value and a chat edited. */
async function mixedWorld(): Promise<PullWorld & { sync: RunWorld['sync'] }> {
    const world = await runWorld({
        local: [[LITERAL_KEY, OTHER_LITERAL]], targetInlay: null,
        targetSides: sides => {
            sides.forage(IRIS_STORE).data.set('k', TARGET_SIDE)
            sides.forage(GOOGLE_SEARCH_STORE).data.set('k', TARGET_SIDE)
        },
    })
    world.a.sides.forage(IRIS_STORE).data.set('k', LOCAL_SIDE)
    world.a.sides.forage(GOOGLE_SEARCH_STORE).data.set('k', LOCAL_SIDE)
    await cutPull(world, 'after:pullLanded')
    world.native.assets.set(LITERAL_KEY, THIRD_LITERAL)
    await edit(world, 'a chat edited after the commit')
    return world
}

describe('S5-MIXED: a landed pull with an item at neither version (guard; mutant MS34)', () => {
    test('asks mixed with the item named, and Cancel repeats it', async () => {
        const world = await mixedWorld()
        const asked = askOfResult(await world.sync())
        expect(asked.case).toBe('mixed')
        expect(asked.items).toEqual([{ kind: 'asset', ref: LITERAL_KEY }])
        expect(asked.namedUse).toBe(world.snapId)
        const before = folderSnapshot(world)
        expect(askOfResult(await world.sync())).toEqual(asked)
        expect(folderSnapshot(world)).toEqual(before)
    })

    test.each([['present'], ['deleted']] as const)('use finishes from the stage with the root %s, and the edit stays', async root => {
        const world = await mixedWorld()
        if (root === 'deleted') {
            world.native.roots.delete(world.snapId)
        }
        const asked = askOfResult(await world.sync())
        expect(asked.options.use.map(tip => tip.snapId)).toEqual(root === 'deleted' ? [] : [world.snapId])
        const edited = (await manifestBodyOf(world)).fixed.taskPresets
        const done = didOf(await world.sync(useAnswer(asked, asked.namedUse as string)))
        expect(done.action).toBe('pulled')
        expect(world.native.assets.get(LITERAL_KEY)).toEqual(LITERAL_BYTES)
        expect(world.a.sides.forage(IRIS_STORE).data.get('k')).toEqual(TARGET_SIDE)
        expect(world.a.sides.forage(GOOGLE_SEARCH_STORE).data.get('k')).toEqual(TARGET_SIDE)
        expect((await manifestBodyOf(world)).fixed.taskPresets).toEqual(edited)
        expect(world.native.record?.base?.snapId).toBe(world.snapId)
    })

    test('the S of the recorded choice follows the use', async () => {
        const held = await targetWorld()
        const { world } = held
        const target = await pushWithAssets(world, THIRD_LITERAL, 'another inlay')
        const v = forgeRoot(world, held.like, forged('v'), { lineage: [world.snapId] })
        const first = askOfResult(await world.sync())
        await cutSync(world, 'after:pullLanded', useAnswer(first, target))
        world.native.assets.set(LITERAL_KEY, OTHER_LITERAL)
        const asked = askOfResult(await world.sync())
        expect(asked.case).toBe('mixed')
        const done = didOf(await world.sync(useAnswer(asked, asked.namedUse as string)))
        expect(done).toMatchObject({ action: 'pulled', superseding: 'published' })
        const s = world.native.record?.base?.snapId as string
        expect(rootOf(world.b, s).supersedes).toContain(v)
        expect(tipsInFolder(world)).toEqual([s])
        expect(world.native.assets.get(LITERAL_KEY)).toEqual(THIRD_LITERAL)
    })

    test('mine publishes this PC and names the pulled sync', async () => {
        const world = await mixedWorld()
        const asked = askOfResult(await world.sync())
        expect(didOf(await world.sync(mineAnswer(asked))).action).toBe('pushed')
        expect(world.native.record?.pending).toBeNull()
        expect(rootOf(world.b, mineId(1)).supersedes).toContain(world.snapId)
        expect(world.native.assets.get(LITERAL_KEY)).toEqual(THIRD_LITERAL)
    })

    test('mine stops at a file that cannot be made durable, before anything is written', async () => {
        const world = await mixedWorld()
        const asked = askOfResult(await world.sync())
        world.native.failSyncs.add(`f:${LITERAL_KEY}`)
        const before = folderSnapshot(world)
        const result = await world.sync(mineAnswer(asked))
        expect(result).toMatchObject({ kind: 'stopped', stop: { code: 'flush-failed' } })
        expect(folderSnapshot(world)).toEqual(before)
    })
})

// ---------------------------------------------------------------- the gone target

/** An unfinished pull of the target, at `phase` with a restore since, and then the target deleted. */
async function goneWorld(phase: UnfinishedPhase): Promise<TargetWorld & { v: string }> {
    const held = await targetWorld()
    const v = competitor(held)
    const first = askOfResult(await held.world.sync())
    await cutSync(held.world, CUT_AT[phase], useAnswer(first, held.target))
    if (phase === 'committing') {
        await edit(held.world)
    }
    await restore(held.world)
    held.world.native.roots.delete(held.target)
    return { ...held, v }
}

describe('S5-GONE-USE: a target that is gone leaves the other syncs to use (guard; mutant MS50)', () => {
    test.each([['pending'], ['committing'], ['landed']] as const)('from a %s pull, use of another sync brings it in', async phase => {
        const { world, v, like } = await goneWorld(phase)
        const asked = askOfResult(await world.sync())
        expect(asked.options.finish).toBeNull()
        expect(useIds(asked)).toEqual([v])
        const done = didOf(await world.sync(useAnswer(asked, v)))
        expect(done.action).toBe('pulled')
        expect(done.superseding).toBe('published')
        expect(tipsInFolder(world)).toHaveLength(1)
        expect(rootOf(world.b, tipsInFolder(world)[0]).manifest.oid).toBe(like.manifest.oid)
        clearLandedPageForTests()
        expect(didOf(await world.sync()).action).toBe('unchanged')
    })

    test('a damaged target is listed as unreadable, so Cancel can mean wait', async () => {
        const held = await targetWorld()
        await interrupted(held, 'restored-pull')
        const root = held.world.native.roots.get(held.target)
        held.world.native.roots.set(held.target, { snapId: held.target, plain: root?.plain ?? null, state: 'damaged' })
        const asked = askOfResult(await held.world.sync())
        expect(asked.options.finish).toBeNull()
        expect(asked.unreadable.map(found => found.snapId)).toContain(held.target)
    })

    test('with no sync left to read, only Keep mine and Cancel remain', async () => {
        const held = await targetWorld()
        await interrupted(held, 'restored-pull')
        held.world.native.roots.clear()
        const asked = askOfResult(await held.world.sync())
        expect(asked.options).toEqual({ use: [], finish: null, mine: true })
    })

    test.each([
        ['before:pullBegin', 'target', 'pending'], ['after:pullBegin', 'used', 'pending'],
        ['before:pullBegin', 'target', 'committing'], ['after:pullBegin', 'used', 'committing'],
        ['before:pullBegin', 'target', 'landed'], ['after:pullBegin', 'used', 'landed'],
    ] as const)(
        'one write replaces the pending: killed %s it names the %s sync, from a %s pull', async (point, names, phase) => {
            const { world, v, target } = await goneWorld(phase)
            const asked = askOfResult(await world.sync())
            await cutSync(world, point, useAnswer(asked, v))
            expect(pendingOf(world)).toMatchObject({ kind: 'pull', snapId: names === 'target' ? target : v })
        },
    )

    test('the used sync broken before its begin: the old pending stands and the question comes back', async () => {
        const held = await targetWorld()
        await interrupted(held, 'restored-pull')
        const v = forged('v')
        ownInlayRoot(held, v)
        const root = rootOf(held.world.b, v)
        held.world.native.roots.delete(held.target)
        const asked = askOfResult(await held.world.sync())
        loseManifest(held.world, root, v)
        const record = JSON.stringify(held.world.native.record)
        const again = askOfResult(await held.world.sync(useAnswer(asked, v)))
        expect(again.case).toBe('restored-pull')
        expect(again.broken?.snapId).toBe(v)
        expect(JSON.stringify(held.world.native.record)).toBe(record)
    })

    test('the used sync broken after its begin: the new pull is dropped and the tables ask', async () => {
        const held = await targetWorld()
        await interrupted(held, 'restored-pull')
        const v = forged('v')
        const { oid } = ownInlayRoot(held, v)
        held.world.native.roots.delete(held.target)
        held.world.native.damaged.add(id32ToText(oid))
        const asked = askOfResult(await held.world.sync())
        const again = askOfResult(await held.world.sync(useAnswer(asked, v)))
        expect(again.broken?.snapId).toBe(v)
        expect(pendingOf(held.world)).toBeNull()
    })

    test('a finish whose target broke offers use, and the next run accepts it though it would offer finish again', async () => {
        const held = await targetWorld()
        const { world, target } = held
        const v = competitor(held)
        const first = askOfResult(await world.sync())
        await cutSync(world, CUT_AT.pending, useAnswer(first, target))
        await restore(world)
        const asked = askOfResult(await world.sync())
        const heal = loseManifest(world, rootOf(world.b, target), target)
        const broken = askOfResult(await world.sync(finishAnswer(asked)))
        expect(useIds(broken)).toEqual([v])
        heal()
        const done = didOf(await world.sync(useAnswer(broken, v)))
        expect(done.action).toBe('pulled')
    })
})

describe('S5-GONE-LOSER: the sync that was being pulled does not compete when it comes back (guard; mutant MS51)', () => {
    test('the used sync does not name it: S exists over a single tip', async () => {
        const held = await targetWorld()
        const { world, target } = held
        await interrupted(held, 'restored-pull')
        const v = competitor(held)
        const root = world.native.roots.get(target)
        world.native.roots.delete(target)
        const asked = askOfResult(await world.sync())
        expect(didOf(await world.sync(useAnswer(asked, v))).superseding).toBe('published')
        const s = world.native.record?.base?.snapId as string
        world.native.roots.set(target, root as NonNullable<typeof root>)
        expect(tipsInFolder(world)).toEqual([s])
    })

    test('a sync the old choice named as a loser and now used is not superseded, and a joining PC sees one sync', async () => {
        const { world, v, target } = await goneWorld('pending')
        const asked = askOfResult(await world.sync())
        expect(didOf(await world.sync(useAnswer(asked, v))).superseding).toBe('published')
        const s = world.native.record?.base?.snapId as string
        expect(rootOf(world.b, s).supersedes).toContain(target)
        expect(rootOf(world.b, s).supersedes).not.toContain(v)
        clearLandedPageForTests()
        world.native.record = null
        world.native.tables.clear()
        world.native.stageDirs.clear()
        expect(askOfResult(await world.sync()).tips.map(tip => tip.snapId)).toEqual([s])
    })

    test('the used sync names it: no S', async () => {
        const held = await targetWorld()
        const { world, like, target } = held
        await interrupted(held, 'restored-pull')
        const u = forgeRoot(world, like, forged('u'), { lineage: [target, world.snapId] })
        const root = world.native.roots.get(target)
        world.native.roots.delete(target)
        const asked = askOfResult(await world.sync())
        world.native.log.length = 0
        expect(didOf(await world.sync(useAnswer(asked, u))).superseding).toBeNull()
        expect(world.native.log).not.toContain('pushBegin')
        world.native.roots.set(target, root as NonNullable<typeof root>)
        expect(tipsInFolder(world)).toEqual([u])
    })
})

// ---------------------------------------------------------------- S5-GONE-CLASS

const PRE = OTHER_LITERAL
const TARGET = LITERAL_BYTES

/** Pushes a sync on B whose literal asset is `value` (null: named and absent) with an inlay of `inlay`; this PC's files stay. */
async function pushWithAssets(world: RunWorld, value: Uint8Array | null, inlay: string): Promise<string> {
    const mine = world.native.assets.get(LITERAL_KEY)
    return await world.pushOnB(async b => {
        if (value === null) {
            // Listed and then gone at the read: B's root names the asset as left out.
            world.native.assetRead = key => {
                if (key === LITERAL_KEY) {
                    world.native.assets.delete(key)
                }
                return undefined
            }
        } else {
            world.native.assets.set(LITERAL_KEY, value)
        }
        await addInlay(b, PULL_INLAY_ID, inlay)
        await editPreset(b.backend, 'another')
    }).finally(() => {
        world.native.assetRead = null
        if (mine !== undefined) {
            world.native.assets.set(LITERAL_KEY, mine)
        }
    })
}

/** This PC had `PRE`; a pull that replaced it with `TARGET` landed and stopped before its advance, then a restore and the loss of the root. */
async function replacedByGoneTarget(): Promise<RunWorld> {
    const world = await runWorld({ local: [[LITERAL_KEY, PRE]] })
    await cutPull(world, 'before:pullAdvance')
    expect(world.native.assets.get(LITERAL_KEY)).toEqual(TARGET)
    await restore(world)
    return world
}

describe('S5-GONE-CLASS: nothing of the old pull\'s plan is reused (guard; mutant MS52)', () => {
    test.each([
        ['the old target\'s value', TARGET], ['the value before the pull', PRE], ['a third value', THIRD_LITERAL],
    ] as const)('the used sync carries %s: this PC ends on it', async (_name, value) => {
        const world = await replacedByGoneTarget()
        const u = await pushWithAssets(world, value, 'another inlay')
        world.native.roots.delete(world.snapId)
        const asked = askOfResult(await world.sync())
        expect(asked.options.finish).toBeNull()
        expect(didOf(await world.sync(useAnswer(asked, u))).action).toBe('pulled')
        expect(world.native.assets.get(LITERAL_KEY)).toEqual(value)
        clearLandedPageForTests()
        expect(didOf(await world.sync()).action).toBe('unchanged')
    })

    test('the used sync names the asset left out: the value this PC holds stays and nothing is pushed for it', async () => {
        const world = await replacedByGoneTarget()
        const u = await pushWithAssets(world, null, 'another inlay')
        world.native.roots.delete(world.snapId)
        expect(rootOf(world.b, u).omitted.counts).not.toEqual([])
        const asked = askOfResult(await world.sync())
        expect(didOf(await world.sync(useAnswer(asked, u))).action).toBe('pulled')
        expect(world.native.assets.get(LITERAL_KEY)).toEqual(TARGET)
        clearLandedPageForTests()
        world.native.log.length = 0
        expect(didOf(await world.sync()).action).toBe('unchanged')
        expect(world.native.log).not.toContain('pushBegin')
    })
})

describe('S5-RESTORE: an edit is an ordinary save (guard)', () => {
    test('a unit edit after a cut pull drops it, naming no restore', async () => {
        const world = await pullWorld({ targetInlay: null })
        await cutPull(world, 'before:pullCommitting')
        await unitEdit(world)
        expect(await world.recover()).toEqual({ kind: 'dropped', interrupted: true })
    })
})

// ---------------------------------------------------------------- S5-R-S4B

describe('S5-R-S4B: a landed record without a mark is judged by the pull\'s own stamp (guard)', () => {
    /** A landed pull whose record was written by a page that names no mark. */
    async function unmarked(): Promise<RunWorld> {
        const world = await runWorld()
        const landed = world.native.pullLanded.bind(world.native)
        world.native.pullLanded = async token => await landed(token)
        await cutPull(world, 'after:pullLanded')
        expect(world.native.record?.pending).toMatchObject({ kind: 'pull', landed: true })
        expect(world.native.record?.mark).toBeUndefined()
        return world
    }

    test('its own stamp: finished without a question', async () => {
        const world = await unmarked()
        expect(didOf(await world.sync()).action).toBe('pulled')
        expect(world.native.record?.base?.snapId).toBe(world.snapId)
        expect(world.native.record?.pending).toBeNull()
    })

    test('a later stamp: asked', async () => {
        const world = await unmarked()
        // Without a mark, the pull's commit is known by its `seq`, `baseSeq` plus 1 or 2: the restore is made past both.
        await editPreset(world.a.backend, 'edited')
        await editPreset(world.a.backend, 'restored', 'restore')
        expect(askOfResult(await world.sync()).case).toBe('restored-pull')
    })
})

describe('S5-R-S4B: a landed record without a mark, committed under a bulk marker (guard; mutant MS25)', () => {
    test('its own stamp at `baseSeq` plus 2: finished without a question', async () => {
        const world = await runWorld()
        const landed = world.native.pullLanded.bind(world.native)
        world.native.pullLanded = async token => await landed(token)
        world.native.crashAt('after:pullLanded')
        await world.pull(bulkCommit(world)).catch(() => undefined)
        world.native.restart()
        clearLandedPageForTests()
        expect(world.native.record?.pending).toMatchObject({ kind: 'pull', landed: true })
        expect(world.native.record?.mark).toBeUndefined()

        expect(didOf(await world.sync()).action).toBe('pulled')

        expect(world.native.record?.base?.snapId).toBe(world.snapId)
    })
})

describe('S5-RESTORE: a store whose `seq` went back under a committing pull, holding neither side (guard)', () => {
    test('it may not have finished: asked as neutral, and nothing is undone or dropped', async () => {
        const held = await syncedWorld()
        const putBack = storeCopy(held)
        await resave(held)
        await resave(held)
        await held.advanceB('one')
        await cutSync(held, 'never', undefined, unknownCommit(held))
        expect(pendingOf(held)).toMatchObject({ committing: true, landed: false })
        putBack()
        await edit(held, 'content of neither side')
        held.native.log.length = 0

        expect(askOfResult(await held.sync()).case).toBe('neutral')

        expect(held.native.log).not.toContain('pullUncommit')
        expect(held.native.log).not.toContain('pullDrop')
    })
})

describe('S5-MIXED: what "use" writes (guard; mutant MS34)', () => {
    test('an item already at the pulled value is not written again', async () => {
        const world = await mixedWorld()
        const iris = world.a.sides.forage(IRIS_STORE)
        iris.data.set('k', TARGET_SIDE)
        const asked = askOfResult(await world.sync())
        expect(asked.items).toEqual([{ kind: 'asset', ref: LITERAL_KEY }])
        const writes = vi.spyOn(iris, 'setItem')
        const others = vi.spyOn(world.a.sides.forage(GOOGLE_SEARCH_STORE), 'setItem')

        expect(didOf(await world.sync(useAnswer(asked, asked.namedUse as string))).action).toBe('pulled')

        expect(others).toHaveBeenCalled()
        expect(writes).not.toHaveBeenCalled()
    })

    test('a named inlay at neither version is overwritten with the pulled one', async () => {
        const world = await runWorld({ localInlay: 'mine', targetInlay: 'theirs' })
        const text = async (): Promise<string> => {
            const record = await readAppInlayRecord(world.a.inlayStore, PULL_INLAY_ID)
            const bytes = record === null ? null : (await world.a.inlayStore.read(record.body)).bytes
            return new TextDecoder().decode(bytes ?? new Uint8Array(0))
        }
        await cutPull(world, 'after:pullLanded')
        await addInlay(world.a, PULL_INLAY_ID, 'a third body')
        const asked = askOfResult(await world.sync())
        expect(asked.case).toBe('mixed')
        expect(asked.items).toEqual([{ kind: 'inlay', ref: PULL_INLAY_ID }])
        expect(await text()).toBe('a third body')

        expect(didOf(await world.sync(useAnswer(asked, asked.namedUse as string))).action).toBe('pulled')

        expect(await text()).toBe('theirs')
    })
})
