// @vitest-environment node
/**
 * The answers over an unfinished pull and the statuses that decide them (#410 S5): what "keep mine" requires of the disk, the
 * list every such question shows, a recorded "use" that broke, and each status's own arm. The real modules run over the
 * recording fake with real store2 profiles, real commits and real roots. Synthetic data only. "Guard" marks a row
 * that has no pre-fix base; where a scratch mutant is named beside it, that mutant falsifies it.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'
import { classifyCommitRead } from 'src/ts/storage/store2/commitKey'
import { encodeUnit, UNIT_TYPE } from 'src/ts/storage/store2/format'
import { id32ToText } from '../objectIds'
import { clearLandedPageForTests, markLandedPageForTests } from '../pullCommit'
import type { SyncAnswer, SyncAsk } from '../syncAsk'
import { SyncNativeError } from '../syncNative'
import type { PullDeps } from '../syncPull'
import {
    addInlay, askOfResult, bytesOfText, currentManifestKey, cutPull, cutSync, CUT_AT, didOf, editPreset, finishAnswer,
    folderSnapshot, forgeRoot, LITERAL_BYTES, LITERAL_KEY, mineAnswer, ownInlayRoot, PULL_INLAY_ID, pullWorld, rootOf, runWorld, snapIdOf, stopOfResult,
    syncedWorld, targetWorld, tipsInFolder, useAnswer,
    type PullWorld, type RunWorld, type TargetWorld,
} from './syncNativeFake'

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => { throw new Error('no page store in this test') } }))
vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: async () => null, keys: async () => [] }) } }))

afterEach(() => {
    clearLandedPageForTests()
    vi.restoreAllMocks()
})

const forged = (letter: string): string => letter.repeat(25) + 's'
const mineId = (n: number): string => snapIdOf(100 + n)
const pendingOf = (world: PullWorld) => world.native.record?.pending ?? null
const restore = (world: PullWorld): Promise<void> => editPreset(world.a.backend, 'restored', 'restore')
const edit = (world: PullWorld, note = 'edited'): Promise<void> => editPreset(world.a.backend, note)
const useIds = (ask: SyncAsk): string[] => ask.options.use.map(tip => tip.snapId).sort()
const tipIds = (ask: SyncAsk): string[] => ask.tips.map(tip => tip.snapId).sort()

const OTHER_LITERAL = Uint8Array.from(LITERAL_BYTES, byte => byte ^ 1)
const THIRD_LITERAL = bytesOfText('a third value of the literal asset')

/** A second sync beside whatever is pulled: a child of B's first root, as another PC publishes it. */
const competitor = (held: TargetWorld, letter = 'v'): string =>
    forgeRoot(held.world, held.like, forged(letter), { lineage: [held.world.snapId] })

/** A further sync of B whose literal asset is `value`; this PC's files stay as they are. */
async function pushWithLiteral(world: RunWorld, value: Uint8Array): Promise<string> {
    const mine = world.native.assets.get(LITERAL_KEY)
    return await world.pushOnB(async b => {
        world.native.assets.set(LITERAL_KEY, value)
        await editPreset(b.backend, 'literal')
    }).finally(() => {
        if (mine !== undefined) {
            world.native.assets.set(LITERAL_KEY, mine)
        }
    })
}

/** `targetWorld` with a further sync on the target that changes the literal asset, so a landed pull of it has a file to replace. */
async function literalTarget(): Promise<TargetWorld> {
    const held = await targetWorld()
    return { ...held, target: await pushWithLiteral(held.world, THIRD_LITERAL) }
}

type UnfinishedAsk = 'restored-pull' | 'neutral' | 'mixed' | 'worn'

interface Asked extends TargetWorld {
    readonly asked: SyncAsk
}

/** Sync with the literal asset's write failing until it has failed in two recoveries: the question only "keep mine" gets past. */
async function wornAsk(held: TargetWorld): Promise<SyncAsk> {
    const { world } = held
    world.hooks.failKey = key => key === LITERAL_KEY
    expect(stopOfResult(await world.sync()).code).toBe('replace-failed')
    const asked = askOfResult(await world.sync())
    expect(asked.case).toBe('worn')
    return asked
}

/** An unfinished pull of the target, asking `kind`; `arrive` puts further syncs in the folder once the pull is cut. */
async function unfinished(kind: UnfinishedAsk, held: TargetWorld, arrive: () => void = () => {}): Promise<SyncAsk> {
    const { world } = held
    await cutSync(world, kind === 'neutral' ? CUT_AT.committing : kind === 'mixed' || kind === 'worn' ? CUT_AT.landed : CUT_AT.pending)
    arrive()
    if (kind === 'worn') {
        return await wornAsk(held)
    }
    if (kind === 'neutral') {
        await edit(world)
    } else if (kind === 'mixed') {
        world.native.assets.set(LITERAL_KEY, OTHER_LITERAL)
    } else {
        await restore(world)
    }
    const asked = askOfResult(await world.sync())
    expect(asked.case).toBe(kind)
    return asked
}

const ASKS: readonly UnfinishedAsk[] = ['restored-pull', 'neutral', 'mixed', 'worn']

/** The manifest object of `snapId` and the files staged for it are lost, so its pull breaks before it begins. */
function loseManifest(world: RunWorld, snapId: string): void {
    world.native.objects.delete(rootOf(world.b, snapId).manifest.oid)
    world.native.stageDirs.delete(snapId)
}

// ---------------------------------------------------------------- keep mine needs the commit on disk

const DURABLE_CASES: readonly (readonly [string, () => Promise<Asked>])[] = [
    ['restored-pull from a committing pull', async () => {
        const held = await targetWorld()
        await cutSync(held.world, CUT_AT.committing)
        await edit(held.world)
        await restore(held.world)
        const asked = askOfResult(await held.world.sync())
        expect(asked.case).toBe('restored-pull')
        return { ...held, asked }
    }],
    ['restored-pull from a landed pull', async () => {
        const held = await targetWorld()
        await cutSync(held.world, CUT_AT.landed)
        await restore(held.world)
        const asked = askOfResult(await held.world.sync())
        expect(asked.case).toBe('restored-pull')
        return { ...held, asked }
    }],
    ['neutral', async () => {
        const held = await targetWorld()
        return { ...held, asked: await unfinished('neutral', held) }
    }],
    ['mixed', async () => {
        const held = await literalTarget()
        return { ...held, asked: await unfinished('mixed', held) }
    }],
    ['worn', async () => {
        const held = await literalTarget()
        return { ...held, asked: await unfinished('worn', held) }
    }],
]

const NOT_DURABLE: readonly (readonly [string, Partial<PullDeps>])[] = [
    ['answers false', { commitDurable: async () => false }],
    ['throws', { commitDurable: async () => { throw new Error('the disk cannot say') } }],
]

describe('S5-KEEPMINE: over a committing or landed pull, keep mine needs the commit on disk (guard)', () => {
    describe.each(DURABLE_CASES)('%s', (name, make) => {
        test.each(NOT_DURABLE)('the disk %s: unconfirmed, and nothing goes to the record or the folder', async (_how, overrides) => {
            const { world, asked } = await make()
            const before = folderSnapshot(world)
            const roots = [...world.native.roots.keys()]
            world.native.log.length = 0

            const result = await world.sync(mineAnswer(asked), overrides)

            expect(result).toMatchObject({ kind: 'stopped', stop: { code: 'unconfirmed' } })
            expect(world.native.log).not.toContain('pushBegin')
            expect([...world.native.roots.keys()]).toEqual(roots)
            expect(pendingOf(world)).toMatchObject({ kind: 'pull' })
            // A worn question is formed after the write is tried once more, which counts in the record.
            if (name !== 'worn') {
                expect(folderSnapshot(world)).toEqual(before)
            }
        })
    })

    test('a pull that never committed needs no durable commit', async () => {
        const held = await targetWorld()
        const asked = await unfinished('restored-pull', held)
        expect(didOf(await held.world.sync(mineAnswer(asked), { commitDurable: async () => false })).action).toBe('pushed')
    })
})

// ---------------------------------------------------------------- S5-W2

describe('S5-W2: keep mine over a landed pull flushes what the pull wrote (guard; mutants MS32, MS33)', () => {
    test('a failed flush stops with nothing written, and again on a retry', async () => {
        const held = await literalTarget()
        const { world } = held
        const asked = await unfinished('mixed', held)
        world.native.failSyncs.add(`f:${LITERAL_KEY}`)
        const before = folderSnapshot(world)

        for (const attempt of [1, 2]) {
            const result = await world.sync(mineAnswer(asked))
            expect(result, `attempt ${attempt}`).toMatchObject({ kind: 'stopped', stop: { code: 'flush-failed' } })
            expect(folderSnapshot(world)).toEqual(before)
        }
    })

    test('an inlay the user deleted since answers absent, and is published without it', async () => {
        const held = await targetWorld()
        const { world } = held
        // This PC holds the pulled inlay, so a sync that changes it replaces a file.
        const target = await world.pushOnB(async b => {
            await addInlay(b, PULL_INLAY_ID, 'a changed inlay')
            await editPreset(b.backend, 'inlay')
        })
        await cutSync(world, CUT_AT.landed)
        await restore(world)
        for (const key of await world.a.inlayStore.list('inlays/')) {
            await world.deps.store.delete(key, 'unconditional')
        }
        const asked = askOfResult(await world.sync())
        expect(asked.case).toBe('restored-pull')
        const flush = vi.spyOn(world.native, 'pullFlush')

        expect(didOf(await world.sync(mineAnswer(asked))).action).toBe('pushed')

        const answers = (await Promise.all(flush.mock.results.map(result => result.value as Promise<string[]>))).flat()
        expect(answers).toContain('absent')
        expect(answers).not.toContain('failed')
        expect(rootOf(world.b, mineId(1)).inlays).not.toEqual(rootOf(world.b, target).inlays)
    })
})

// ---------------------------------------------------------------- S5-BROKEN-LIST

/** A choice between two competing syncs answered with one of them, killed at `point`: a recorded "use" that has not landed. */
async function recordedUse(point: string, pick: 'target' | 'own-inlay'): Promise<TargetWorld & { picked: string, other: string, oid: Uint8Array }> {
    const held = await targetWorld()
    const { world, target } = held
    const own = forged('v')
    const oid = ownInlayRoot(held, own)
    const picked = pick === 'target' ? target : own
    const first = askOfResult(await world.sync())
    expect(first.case).toBe('competing')
    await cutSync(world, point, useAnswer(first, picked))
    expect(pendingOf(world)).toMatchObject({ kind: 'pull', snapId: picked, choice: { kind: 'theirs', kept: picked } })
    return { ...held, picked, other: pick === 'target' ? own : target, oid }
}

describe('S5-BROKEN-LIST: a recorded "use" whose sync breaks is dropped for the full list (guard; mutant MS73)', () => {
    test('broken before the new begin: the pending pull goes, the sync is marked, and the next answer acts', async () => {
        const { world, picked, other } = await recordedUse('before:pullCommitting', 'target')
        loseManifest(world, picked)

        const asked = askOfResult(await world.sync())

        expect(pendingOf(world)).toBeNull()
        expect(asked.case).toBe('competing')
        expect(asked.broken?.snapId).toBe(picked)
        expect(tipIds(asked)).toEqual([picked, other].sort())
        expect(asked.tips.find(tip => tip.snapId === picked)?.broken).toBe('missing')
        expect(didOf(await world.sync(useAnswer(asked, other))).action).toBe('pulled')
    })

    test('broken behind the new begin: the same', async () => {
        const { world, picked, other, oid } = await recordedUse('after:pullBegin', 'own-inlay')
        world.native.damaged.add(id32ToText(oid))

        const asked = askOfResult(await world.sync())

        expect(pendingOf(world)).toBeNull()
        expect(asked.broken?.snapId).toBe(picked)
        expect(asked.tips.find(tip => tip.snapId === picked)?.broken).toBe('damaged')
        expect(didOf(await world.sync(useAnswer(asked, other))).action).toBe('pulled')
    })

    test('the picked sync leaves the folder while it is pulled and nothing is left to ask: moved, no push', async () => {
        const world = await syncedWorld()
        const t = await world.advanceB('one')
        await edit(world, 'mine')
        const asked = askOfResult(await world.sync())
        expect(asked.case).toBe('diverged')
        const manifest = rootOf(world.b, t).manifest.oid
        let gone = false
        world.native.onCall = name => {
            if (name === 'locate' && !gone) {
                gone = true
                world.native.roots.delete(t)
                world.native.objects.delete(manifest)
                world.native.stageDirs.delete(t)
            }
        }
        world.native.log.length = 0

        const result = await world.sync(useAnswer(asked, t))

        expect(gone).toBe(true)
        expect(result).toMatchObject({ kind: 'stopped', stop: { code: 'moved' } })
        expect(world.native.log).not.toContain('pushBegin')
    })
})

// ---------------------------------------------------------------- S5-ASK-LIST

describe('S5-ASK-LIST: every question of an unfinished pull lists the other syncs and names the interrupted one (guard; mutant MS77)', () => {
    test.each(ASKS)('%s with another sync: both listed with device, time and relation, and mine leaves one tip', async kind => {
        const held = await literalTarget()
        let v = ''
        const asked = await unfinished(kind, held, () => { v = competitor(held) })

        expect(tipIds(asked)).toEqual([held.target, v].sort())
        for (const tip of asked.tips) {
            expect(tip).toMatchObject({ device: expect.any(String), createdAt: expect.any(Number), relation: 'newer' })
        }
        expect(asked.target).toMatchObject({ snapId: held.target, device: expect.any(String), createdAt: expect.any(Number) })
        expect(didOf(await held.world.sync(mineAnswer(asked))).action).toBe('pushed')
        expect(tipsInFolder(held.world)).toHaveLength(1)
    })

    test.each(ASKS)('%s: a sync arriving while the question is open brings the new question, with nothing written', async kind => {
        const held = await literalTarget()
        const asked = await unfinished(kind, held)
        const v = competitor(held)
        const before = folderSnapshot(held.world)

        const again = askOfResult(await held.world.sync(mineAnswer(asked)))

        expect(again.case).toBe(kind)
        expect(tipIds(again)).toContain(v)
        // A worn question is formed after the write is tried once more, which counts in the record.
        if (kind !== 'worn') {
            expect(folderSnapshot(held.world)).toEqual(before)
        }
    })

    test.each(ASKS)('%s with the interrupted sync gone: still asked, without a device for it', async kind => {
        const held = await literalTarget()
        const asked = await unfinished(kind, held)
        held.world.native.roots.delete(held.target)

        const again = askOfResult(await held.world.sync())

        expect(again.case).toBe(asked.case)
        expect(again.target).toMatchObject({ snapId: held.target, device: null, createdAt: null })
    })

    /** A pull of an unconnected sync, unfinished, with this PC's own last root then damaged or gone: no tip descends from it. */
    async function unlinkedUnfinished(kind: 'restored-pull' | 'neutral', own: 'damaged' | 'absent'): Promise<TargetWorld> {
        const world = await syncedWorld()
        const like = rootOf(world.b, world.snapId)
        const mine = world.native.roots.get(world.snapId)
        world.native.roots.delete(world.snapId)
        const t = forgeRoot(world, like, forged('t'))
        await cutSync(world, kind === 'neutral' ? CUT_AT.committing : CUT_AT.pending)
        expect(pendingOf(world)).toMatchObject({ kind: 'pull', snapId: t })
        await (kind === 'neutral' ? edit(world) : restore(world))
        if (own === 'damaged') {
            world.native.roots.set(world.snapId, { snapId: world.snapId, plain: mine?.plain ?? null, state: 'damaged' })
        }
        return { world, like, target: t }
    }

    test.each(['restored-pull', 'neutral'] as const)('%s with this PC\'s own last root damaged: said before and after finish found the sync broken', async kind => {
        const { world, target } = await unlinkedUnfinished(kind, 'damaged')
        const asked = askOfResult(await world.sync())
        expect(asked.case).toBe(kind)
        expect(asked.warnings.ownUnreadable).toBe(true)
        expect(asked.own).toBe('damaged')
        loseManifest(world, target)

        const again = askOfResult(await world.sync(finishAnswer(asked)))

        expect(again.case).toBe(kind)
        expect(again.broken?.snapId).toBe(target)
        expect(again.warnings.ownUnreadable).toBe(true)
        expect(didOf(await world.sync(mineAnswer(again))).action).toBe('pushed')
    })

    test.each(['restored-pull', 'neutral'] as const)('%s with this PC\'s own last root gone: own is absent', async kind => {
        const { world } = await unlinkedUnfinished(kind, 'absent')
        expect(askOfResult(await world.sync()).own).toBe('absent')
    })

    test('competing with this PC\'s own last root gone: own is absent', async () => {
        const held = await targetWorld()
        competitor(held)
        held.world.native.roots.delete(held.world.snapId)
        const asked = askOfResult(await held.world.sync())
        expect(asked.case).toBe('competing')
        expect(asked.own).toBe('absent')
    })
})

// ---------------------------------------------------------------- S5-RESTART

const FINGERPRINT = { key: 'any', state: null, held: {} }

const ANSWERS: readonly (readonly [string, SyncAnswer])[] = [
    ['use', { act: 'use', snapId: forged('t'), fingerprint: FINGERPRINT }],
    ['finish', { act: 'finish', fingerprint: FINGERPRINT }],
    ['mine', { act: 'mine', fingerprint: FINGERPRINT }],
    ['stores', { act: 'stores', stores: {}, fingerprint: FINGERPRINT }],
]

describe('S5-RESTART: a page holding a landed pull restarts whatever it is answered (guard)', () => {
    test.each(ANSWERS)('the answer %s: restart, with no flush and no session', async (_name, answer) => {
        const world = await syncedWorld()
        markLandedPageForTests()
        const flushes = world.a.flushes
        world.native.log.length = 0

        expect(stopOfResult(await world.sync(answer)).code).toBe('restart')

        expect(world.a.flushes).toBe(flushes)
        expect(world.native.log).toEqual([])
    })
})

// ---------------------------------------------------------------- S5-MAP2

describe('S5-MAP2: each status of an unfinished pull has its own arm (guard; mutant MS24)', () => {
    test.each([
        ['absent', 'store-damaged', { bytes: null }], ['damaged', 'store-damaged', { bytes: Uint8Array.of(1, 2, 3) }],
    ] as const)('the commit key %s with a pull pending stops %s, and the pull stays', async (_name, code, read) => {
        const { world } = await targetWorld()
        await cutSync(world, CUT_AT.committing)
        const real = world.a.backend
        world.native.log.length = 0

        const result = await world.sync(undefined, {
            backend: { ...real, readCommit: async () => ({ ...(await real.readCommit()), ...read }) },
        })

        expect(result).toMatchObject({ kind: 'stopped', stop: { code } })
        expect(pendingOf(world)).toMatchObject({ kind: 'pull', committing: true })
        expect(world.native.log.filter(name => ['pullDrop', 'pullUncommit', 'pullLanded'].includes(name))).toEqual([])
    })

    test('a commit key a newer version wrote, with a pull pending, stops newer, and the pull stays', async () => {
        const { world } = await targetWorld()
        await cutSync(world, CUT_AT.committing)
        const real = world.a.backend
        const held = classifyCommitRead(await real.readCommit())
        if (held.status !== 'parsed') {
            throw new Error('The commit key does not parse.')
        }
        const bytes = encodeUnit(UNIT_TYPE.commit, { ...held.value, fmt: 2 })
        world.native.log.length = 0

        const result = await world.sync(undefined, { backend: { ...real, readCommit: async () => ({ ...(await real.readCommit()), bytes }) } })

        expect(result).toMatchObject({ kind: 'stopped', stop: { code: 'newer' } })
        expect(pendingOf(world)).toMatchObject({ kind: 'pull', committing: true })
        expect(world.native.log.filter(name => ['pullDrop', 'pullUncommit', 'pullLanded'].includes(name))).toEqual([])
    })

    test.each(NOT_DURABLE)('a landed commit whose disk %s: unconfirmed, and no landing is recorded', async (_how, overrides) => {
        const { world } = await targetWorld()
        await cutSync(world, CUT_AT.committing)
        world.native.log.length = 0

        expect(await world.sync(undefined, overrides)).toMatchObject({ kind: 'stopped', stop: { code: 'unconfirmed' } })
        expect(world.native.log).not.toContain('pullLanded')
    })

    test('a file the landed pull wrote answers absent at the flush: a failed item', async () => {
        const world = await pullWorld({ local: [[LITERAL_KEY, THIRD_LITERAL]] })
        const flush = world.native.pullFlush.bind(world.native)
        world.native.pullFlush = async (token, keys) => {
            if (world.native.log.includes('pullLanded')) {
                await world.deps.store.delete(LITERAL_KEY, 'unconditional')
            }
            return await flush(token, keys)
        }

        const result = await world.pull()

        expect(result).toMatchObject({ kind: 'stopped', stop: { code: 'replace-failed' } })
        expect(world.native.log).not.toContain('pullAdvance')
        expect(pendingOf(world)).toMatchObject({ kind: 'pull', landed: true })
    })

    test('a begin refused because the record moved under the run stops order', async () => {
        const held = await targetWorld()
        const asked = await unfinished('restored-pull', held)
        vi.spyOn(held.world.native, 'pullBegin').mockRejectedValue(new SyncNativeError('order'))

        expect(await held.world.sync(finishAnswer(asked))).toMatchObject({ kind: 'stopped', stop: { code: 'order' } })
    })

    test('finish of a pull the record cannot hold: the target counts as gone', async () => {
        const held = await targetWorld()
        const asked = await unfinished('restored-pull', held)

        const again = askOfResult(await held.world.sync(finishAnswer(asked), { recordLimit: 1 }))

        expect(again.broken).toMatchObject({ snapId: held.target, code: 'record-full' })
        expect(again.options.finish).toBeNull()
    })

    test('finish of a sync that reads damaged: the target counts as gone', async () => {
        const held = await targetWorld()
        const asked = await unfinished('restored-pull', held)
        held.world.native.damaged.add(rootOf(held.world.b, held.target).manifest.oid)
        held.world.native.stageDirs.delete(held.target)

        const again = askOfResult(await held.world.sync(finishAnswer(asked)))

        expect(again.broken).toMatchObject({ snapId: held.target, code: 'damaged' })
        expect(again.options.finish).toBeNull()
    })

    test('use of a sync the record cannot hold: the old pending stands', async () => {
        const held = await targetWorld()
        let v = ''
        await unfinished('restored-pull', held, () => { v = competitor(held) })
        held.world.native.roots.delete(held.target)
        const gone = askOfResult(await held.world.sync())
        const record = JSON.stringify(held.world.native.record)

        const again = askOfResult(await held.world.sync(useAnswer(gone, v), { recordLimit: 1 }))

        expect(again.case).toBe('restored-pull')
        expect(again.broken).toMatchObject({ snapId: v, code: 'record-full' })
        expect(JSON.stringify(held.world.native.record)).toBe(record)
    })

    test('a repair of the sync to put on top of that fails leaves the superseding root pending and ends the run', async () => {
        const held = await targetWorld()
        const { world, target } = held
        const v = competitor(held)
        const first = askOfResult(await world.sync())
        await cutSync(world, 'after:pullAdvance', useAnswer(first, target))
        expect(pendingOf(world)).toMatchObject({ kind: 'push' })
        vi.spyOn(world.native, 'need').mockRejectedValue(new SyncNativeError('io'))
        world.native.log.length = 0

        const result = await world.sync()

        expect(world.native.log).not.toContain('choiceDrop')
        expect(pendingOf(world)).toMatchObject({ kind: 'push' })
        expect(tipsInFolder(world)).toContain(v)
        expect(result).toMatchObject({ kind: 'done', did: { superseding: 'pending' } })
    })

    /** A Theirs over two tips whose base advanced and whose superseding root has not been begun. */
    async function owedRoot(): Promise<TargetWorld & { v: string }> {
        const held = await targetWorld()
        const v = competitor(held)
        const first = askOfResult(await held.world.sync())
        await cutSync(held.world, 'after:pullAdvance', useAnswer(first, held.target))
        expect(pendingOf(held.world)).toMatchObject({ kind: 'push' })
        return { ...held, v }
    }

    test('a repair that meets a newer version stops newer, discards, and leaves the superseding root pending', async () => {
        const { world } = await owedRoot()
        const need = vi.spyOn(world.native, 'need').mockRejectedValue(new SyncNativeError('newer'))
        world.native.log.length = 0

        const result = await world.sync()

        expect(need).toHaveBeenCalled()
        expect(result).toMatchObject({ kind: 'stopped', stop: { code: 'newer' } })
        expect(world.native.closes.at(-1)).toEqual({ discard: true })
        expect(world.native.log).not.toContain('choiceDrop')
        expect(world.native.log).not.toContain('pushBegin')
        expect(pendingOf(world)).toMatchObject({ kind: 'push' })
    })

    test('a repair that throws something that is no sync error propagates it', async () => {
        const { world } = await owedRoot()
        vi.spyOn(world.native, 'need').mockRejectedValue(new TypeError('a fault of this page'))

        await expect(world.sync()).rejects.toThrow('a fault of this page')

        expect(pendingOf(world)).toMatchObject({ kind: 'push' })
    })

    test('the Sync after a failed repair publishes the superseding root and leaves one tip', async () => {
        const { world, v } = await owedRoot()
        const need = vi.spyOn(world.native, 'need').mockRejectedValue(new SyncNativeError('io'))
        expect(didOf(await world.sync())).toMatchObject({ action: 'unchanged', superseding: 'pending' })
        need.mockRestore()

        expect(didOf(await world.sync())).toMatchObject({ action: 'resolved', superseding: 'published' })

        expect(pendingOf(world)).toBeNull()
        expect(tipsInFolder(world)).toEqual([world.native.record?.base?.snapId])
        expect(tipsInFolder(world)).not.toContain(v)
    })
})

// ---------------------------------------------------------------- S5-ANSWER (f) and (j), S5-STALE

describe('S5-ANSWER (f): the question after a "use" that broke behind its begin (guard; mutant MS64)', () => {
    test('a restore before it is named in that run and in the next', async () => {
        const held = await targetWorld()
        const { world, target } = held
        const own = forged('v')
        let oid: Uint8Array = new Uint8Array(0)
        await unfinished('restored-pull', held, () => { oid = ownInlayRoot(held, own) })
        world.native.roots.delete(target)
        world.native.damaged.add(id32ToText(oid))
        const asked = askOfResult(await world.sync())

        const first = askOfResult(await world.sync(useAnswer(asked, own)))
        const second = askOfResult(await world.sync())

        expect(pendingOf(world)).toBeNull()
        expect(first.warnings.restored).toBe('yes')
        expect(second.warnings.restored).toBe('yes')
        expect(second.fingerprint).toEqual(first.fingerprint)
    })

    test('over a damaged record the question is formed from the record the begin made, and its answer acts', async () => {
        const held = await targetWorld()
        const { world } = held
        const own = forged('v')
        const oid = ownInlayRoot(held, own)
        world.native.recordDamaged = true
        const asked = askOfResult(await world.sync())
        expect(asked.warnings.recordDamaged).toBe(true)
        world.native.damaged.add(id32ToText(oid))

        const first = askOfResult(await world.sync(useAnswer(asked, own)))
        const second = askOfResult(await world.sync())

        expect(first.warnings.recordDamaged).toBe(false)
        expect(second.fingerprint).toEqual(first.fingerprint)
        expect(didOf(await world.sync(mineAnswer(first))).action).toBe('pushed')
    })
})

describe('S5-ANSWER (j): "keep mine" on a worn question tries the write once more first (guard; mutant MS71)', () => {
    test('still failing: the write is tried again, then this PC is published', async () => {
        const held = await literalTarget()
        const { world } = held
        const asked = await unfinished('worn', held)
        world.ops.length = 0

        expect(didOf(await world.sync(mineAnswer(asked))).action).toBe('pushed')

        expect(world.ops).toContain(`store:open:${LITERAL_KEY}`)
        expect(pendingOf(world)).toBeNull()
    })

    test('a write that now succeeds finishes the pull, and the answer is void', async () => {
        const held = await literalTarget()
        const { world, target } = held
        const asked = await unfinished('worn', held)
        world.hooks.failKey = null

        expect(didOf(await world.sync(mineAnswer(asked))).action).toBe('pulled')

        expect(world.native.record?.base?.snapId).toBe(target)
        expect(world.native.assets.get(LITERAL_KEY)).toEqual(THIRD_LITERAL)
    })

    test('a write that leaves an inlay at neither version is asked as mixed in that same run', async () => {
        const world = await runWorld({ localInlay: 'mine' })
        await cutPull(world, 'after:pullLanded')
        const store = world.deps.store
        const failing: Partial<PullDeps> = { store: { ...store, write: async () => { throw new Error('the store cannot write') } } }
        expect(stopOfResult(await world.sync(undefined, failing)).code).toBe('replace-failed')
        const worn = askOfResult(await world.sync(undefined, failing))
        expect(worn.case).toBe('worn')
        const broken: Partial<PullDeps> = {
            store: {
                ...store,
                write: async () => {
                    await addInlay(world.a, PULL_INLAY_ID, 'neither version')
                    throw new Error('the store cannot write')
                },
            },
        }

        const asked = askOfResult(await world.sync(mineAnswer(worn), broken))

        expect(asked.case).toBe('mixed')
        expect(asked.items).toContainEqual({ kind: 'inlay', ref: PULL_INLAY_ID })
    })
})

describe('S5-STALE: a target that arrived again voids the answer (guard)', () => {
    test.each(['use', 'mine'] as const)('"%s" asked while it was gone: the new question, nothing written', async act => {
        const held = await targetWorld()
        const { world, target } = held
        let v = ''
        await unfinished('restored-pull', held, () => { v = competitor(held) })
        const root = world.native.roots.get(target)
        world.native.roots.delete(target)
        const asked = askOfResult(await world.sync())
        expect(useIds(asked)).toEqual([v])
        world.native.roots.set(target, root as NonNullable<typeof root>)
        const before = folderSnapshot(world)

        const again = askOfResult(await world.sync(act === 'use' ? useAnswer(asked, v) : mineAnswer(asked)))

        expect(again.options.finish).toBe(target)
        expect(folderSnapshot(world)).toEqual(before)
    })

    test('a question moves nothing in this PC\'s store', async () => {
        const held = await targetWorld()
        await unfinished('restored-pull', held)
        const key = await currentManifestKey(held.world)
        await held.world.sync()
        expect(await currentManifestKey(held.world)).toBe(key)
    })
})
