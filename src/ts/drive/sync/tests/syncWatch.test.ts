// @vitest-environment node
/**
 * What a run tells its page: the phases, the upload progress and Cancel, and the fact that the cleaning named this PC's own
 * sync. The real modules run over the recording fake with real store2 profiles, real commits and real roots. Synthetic data
 * only. Every case is a guard: none of it exists without the `watch` member.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'
import { IRIS_STORE } from '../../rtb/sideStoreConfig'
import { id32ToText } from '../objectIds'
import { clearLandedPageForTests } from '../pullCommit'
import type { SyncWatch, SyncPhase, UploadProgress } from '../syncPush'
import type { PullDeps } from '../syncPull'
import type { SweepReply, SyncGap } from '../syncNative'
import type { SyncAnswer } from '../syncAsk'
import {
    askOfResult, bytesOfText, CrashError, CUT_AT, cutPull, cutSync, didOf, editPreset, forgeRoot, LITERAL_BYTES, LITERAL_KEY, mineAnswer,
    rootOf, runWorld, snapIdOf, stopOfResult, syncedWorld, targetWorld, unknownCommit, useAnswer,
    type PullWorldSpec, type RunWorld,
} from './syncNativeFake'
import { MORE_SCENES, SCENES } from './syncScenes'

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => { throw new Error('no page store in this test') } }))
vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: async () => null, keys: async () => [] }) } }))

afterEach(() => {
    clearLandedPageForTests()
    vi.restoreAllMocks()
})

const forged = (letter: string): string => letter.repeat(25) + 's'
/** The id of the `n`th root this PC publishes. */
const mineId = (n: number): string => snapIdOf(100 + n)
const OTHER_LITERAL = Uint8Array.from(LITERAL_BYTES, byte => byte ^ 1)
const THIRD_LITERAL = bytesOfText('a third value of the literal asset')
/** B's literal asset differs from this PC's, so a landed pull has an item to replace. */
const REPLACING: PullWorldSpec = { local: [[LITERAL_KEY, OTHER_LITERAL]], targetInlay: null }

const edit = (world: RunWorld, note = 'edited'): Promise<void> => editPreset(world.a.backend, note)
const restore = (world: RunWorld, note = 'restored'): Promise<void> => editPreset(world.a.backend, note, 'restore')
const pendingOf = (world: RunWorld) => world.native.record?.pending ?? null
const logged = (world: RunWorld, command: string): number => world.native.log.filter(name => name === command).length
const puts = (world: RunWorld): number => logged(world, 'putObjects') + logged(world, 'putAssets')
const putOids = (world: RunWorld): string[] => world.native.putLog.map(entry => entry.oid)

interface Watched {
    readonly watch: SyncWatch
    readonly phases: SyncPhase[]
    readonly progress: UploadProgress[]
    /** Phases during which the run made a call or a store write before the page answered. */
    readonly ranAhead: SyncPhase[]
    /** Resolves once every answer of the page was given; `ranAhead` is complete then. */
    answered(): Promise<void>
}

interface Watching {
    cancel?(progress: UploadProgress, watched: Watched): boolean
    on?(phase: SyncPhase): void
}

/** Records what a run tells its page. Each `phase` takes a while to answer, so a run that does not wait is seen. */
function watched(world: RunWorld, how: Watching = {}): Watched {
    // The setup's own calls are not part of the run.
    world.ops.length = 0
    const waits: Promise<void>[] = []
    const answer = async (phase: SyncPhase): Promise<void> => {
        out.phases.push(phase)
        world.ops.push(`phase:${phase}`)
        how.on?.(phase)
        const before = world.ops.length
        await new Promise(resolve => setTimeout(resolve, 20))
        if (world.ops.length !== before) {
            out.ranAhead.push(phase)
        }
    }
    const out: Watched = {
        phases: [], progress: [], ranAhead: [],
        answered: async () => { await Promise.all(waits) },
        watch: {
            phase: phase => {
                const wait = answer(phase)
                waits.push(wait)
                return wait
            },
            upload: progress => {
                out.progress.push({ ...progress })
                return how.cancel?.(progress, out) === true ? 'cancel' : undefined
            },
        },
    }
    return out
}

/** One Sync with a watch of its own. */
async function run(world: RunWorld, how: Watching = {}, answer?: SyncAnswer): Promise<Watched & { result: Awaited<ReturnType<RunWorld['sync']>> }> {
    const seen = watched(world, how)
    const result = await world.sync(answer, { watch: seen.watch })
    await seen.answered()
    clearLandedPageForTests()
    return { ...seen, result }
}

/** The index of the first op that is `name`; it must be there. */
function at(world: RunWorld, name: string): number {
    const index = world.ops.indexOf(name)
    expect(index, `${name} did not happen`).toBeGreaterThanOrEqual(0)
    return index
}

/** A sync beside whatever this PC has as its base, as another PC publishes it on top of B's first root. */
function competitor(world: RunWorld, letter = 'v'): void {
    forgeRoot(world, rootOf(world.b, world.snapId), forged(letter), { lineage: [world.snapId] })
}

/** This PC has a base and an edit, and another sync is on top of that base. */
async function diverged(): Promise<RunWorld> {
    const world = await syncedWorld()
    await edit(world)
    competitor(world)
    return world
}

/** The first leaf a `putObjects` call carries fails its seal once, so the build starts over. */
function mismatchFirstLeaf(world: RunWorld): void {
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
}

/** Cancels at the report that follows no new put: the last look before the prepare. */
function atLastLook(world: RunWorld): Watching {
    let before = -1
    return {
        cancel: () => {
            const now = puts(world)
            const last = now === before
            before = now
            return last
        },
    }
}

describe('T1-WATCH: the phases of each run, in order, and each one awaited (guard; mutants M5, M6, M54)', () => {
    test('a first push: check, upload, publish', async () => {
        const world = await runWorld()
        world.native.roots.clear()
        const seen = await run(world)
        expect(didOf(seen.result).action).toBe('pushed')
        expect(seen.phases).toEqual(['check', 'upload', 'publish'])
        expect(seen.ranAhead).toEqual([])
        expect(at(world, 'phase:upload')).toBeLessThan(at(world, 'native:pushBegin'))
        expect(at(world, 'phase:publish')).toBeLessThan(at(world, 'native:pushPrepare'))
    })

    test('nothing changed: check alone', async () => {
        const world = await syncedWorld()
        const seen = await run(world)
        expect(didOf(seen.result).action).toBe('unchanged')
        expect(seen.phases).toEqual(['check'])
        expect(seen.ranAhead).toEqual([])
    })

    test('a fast-forward pull: pull before its begin, and no replace', async () => {
        const { world } = await targetWorld()
        const seen = await run(world)
        expect(didOf(seen.result).action).toBe('pulled')
        expect(seen.phases).toEqual(['check', 'pull'])
        expect(seen.ranAhead).toEqual([])
        expect(at(world, 'phase:pull')).toBeLessThan(at(world, 'native:pullBegin'))
        expect(at(world, 'phase:pull')).toBeLessThan(world.ops.indexOf('native:stageObjects', at(world, 'phase:check')))
    })

    test('a question sends check alone, and Keep mine uploads and publishes', async () => {
        const world = await diverged()
        const asked = await run(world)
        expect(askOfResult(asked.result).case).toBe('diverged')
        expect(asked.phases).toEqual(['check'])
        const answered = await run(world, {}, mineAnswer(askOfResult(asked.result)))
        expect(didOf(answered.result).action).toBe('pushed')
        expect(answered.phases).toEqual(['check', 'upload', 'publish'])
        expect(answered.ranAhead).toEqual([])
    })

    test('a pull that is dropped is followed by an upload', async () => {
        const { world, target } = await targetWorld()
        await cutSync(world, CUT_AT.pending)
        world.native.roots.delete(target)
        await edit(world)
        const seen = await run(world)
        expect(didOf(seen.result).action).toBe('pushed')
        expect(seen.phases).toEqual(['check', 'pull', 'check', 'upload', 'publish'])
        expect(seen.ranAhead).toEqual([])
    })

    test('a pull that broke is followed by check, and Keep over an unfinished pull sends it before the upload', async () => {
        const held = await SCENES['broken-sync'].make()
        const asked = await run(held.world)
        expect(askOfResult(asked.result).case).toBe('broken-sync')
        expect(asked.phases).toEqual(['check', 'pull', 'check'])
        const answered = await run(held.world, {}, mineAnswer(askOfResult(asked.result)))
        expect(answered.phases).toEqual(['check', 'pull', 'check', 'upload', 'publish'])
        const unfinished = await MORE_SCENES['restored-pull whose sync is gone'].make()
        const ask = askOfResult((await run(unfinished.world)).result)
        const kept = await run(unfinished.world, {}, mineAnswer(ask))
        expect(kept.phases).toEqual(['check', 'pull', 'check', 'upload', 'publish'])
        expect(kept.ranAhead).toEqual([])
    })

    test('a finished old pull: pull before the items are read, replace before the first write', async () => {
        const world = await runWorld(REPLACING)
        await cutPull(world, 'after:pullLanded')
        const atReplace: (Uint8Array | undefined)[] = []
        const seen = watched(world, { on: phase => { if (phase === 'replace') { atReplace.push(world.native.assets.get(LITERAL_KEY)) } } })
        const assets = world.deps.assets
        const result = await world.sync(undefined, {
            watch: seen.watch,
            assets: { listSized: async () => { world.ops.push('read:items'); return await assets.listSized() } },
        })
        await seen.answered()
        expect(didOf(result).action).toBe('pulled')
        expect(seen.phases).toEqual(['check', 'pull', 'replace'])
        expect(seen.ranAhead).toEqual([])
        expect(at(world, 'phase:pull')).toBeLessThan(at(world, 'read:items'))
        expect(atReplace).toEqual([OTHER_LITERAL])
        expect(world.native.assets.get(LITERAL_KEY)).toEqual(LITERAL_BYTES)
    })

    test('a finished old pull with nothing to write sends no replace', async () => {
        const world = await runWorld({ targetInlay: null })
        await cutPull(world, 'after:pullLanded')
        expect(pendingOf(world)?.replacing).toEqual([])
        const seen = await run(world)
        expect(didOf(seen.result).action).toBe('pulled')
        expect(seen.phases).toEqual(['check', 'pull'])
    })

    test('"Use the synced versions": asked first without replace, then pull again before the named items', async () => {
        const world = await runWorld(REPLACING)
        await cutPull(world, 'after:pullLanded')
        world.native.assets.set(LITERAL_KEY, THIRD_LITERAL)
        const asked = await run(world)
        const ask = askOfResult(asked.result)
        expect(ask.case).toBe('mixed')
        expect(asked.phases).toEqual(['check', 'pull'])
        const answered = await run(world, {}, useAnswer(ask, world.snapId))
        expect(didOf(answered.result).action).toBe('pulled')
        expect(answered.phases).toEqual(['check', 'pull', 'pull', 'replace'])
        expect(answered.ranAhead).toEqual([])
        expect(world.native.assets.get(LITERAL_KEY)).toEqual(LITERAL_BYTES)
    })

    test('a store written back: store after publish, and before the store is written', async () => {
        const world = await syncedWorld({ targetInlay: null })
        await world.pushOnB(async b => {
            const iris = b.sides.forage(IRIS_STORE).data
            iris.set('a', { v: 'first' })
            iris.set('b', { v: 'second' })
            await editPreset(b.backend, 'one')
        })
        const store = world.a.sides.forage(IRIS_STORE)
        const write = store.setItem.bind(store)
        let failing = true
        store.setItem = async (key: string, value: unknown) => {
            if (failing && key === 'b') {
                throw new Error('the store cannot write')
            }
            await write(key, value)
        }
        for (let n = 0; n < 2; n++) {
            expect(stopOfResult((await run(world)).result).code).toBe('replace-failed')
        }
        const ask = askOfResult((await run(world)).result)
        expect(ask.case).toBe('worn')
        const answered = await run(world, {}, mineAnswer(ask))
        expect(didOf(answered.result).held).toEqual([{ id: 'side.iris', state: 'broken' }])
        // The recovery tries the failed store once more before it asks, so it sends `replace`; the upload follows.
        expect(answered.phases).toEqual(['check', 'pull', 'replace', 'check', 'upload', 'publish', 'store'])
        expect(answered.ranAhead).toEqual([])
        failing = false
        const atStore: number[] = []
        const back = await run(world, { on: phase => { if (phase === 'store') { atStore.push(store.data.size) } } })
        expect(didOf(back.result).held).toEqual([{ id: 'side.iris', state: 'restored' }])
        expect(back.phases).toEqual(['check', 'store'])
        expect(back.ranAhead).toEqual([])
        expect(atStore).toEqual([1])
        expect(store.data.size).toBe(2)
        // Nothing is left to write, so nothing is sent.
        expect((await run(world)).phases).toEqual(['check'])
    })

    test('a repair sends no upload and no progress', async () => {
        const world = await syncedWorld()
        const leaf = [...world.native.objects].find(([, held]) => held.kind === 1)
        world.native.objects.delete((leaf as [string, unknown])[0])
        const seen = await run(world)
        expect(didOf(seen.result).repair?.repaired).toBeGreaterThan(0)
        expect(seen.phases).toEqual(['check'])
        expect(seen.progress).toEqual([])
    })

    test('the labels of a world name the PC that published each root', async () => {
        const world = await runWorld({ labels: { a: 'Desktop', b: 'Laptop' } })
        expect(rootOf(world.b, world.snapId).device.label).toBe('Laptop')
        world.native.roots.clear()
        didOf(await world.sync())
        expect(rootOf(world.b, mineId(1)).device.label).toBe('Desktop')
    })
})

describe('T1-PROGRESS: the bytes grow, never pass the total and end at it (guard)', () => {
    /** A first push of a profile with a literal asset of its own, so that several puts report. */
    async function uploading(): Promise<RunWorld> {
        const world = await runWorld({ local: [['assets/local-only.png', bytesOfText('an asset of this PC alone')]] })
        world.native.roots.clear()
        return world
    }

    const expectGrowing = (progress: readonly UploadProgress[]): void => {
        expect(progress.length).toBeGreaterThan(1)
        const total = progress[0].totalBytes
        expect(total).toBeGreaterThan(0)
        progress.forEach((step, index) => {
            expect(step.totalBytes).toBe(total)
            expect(step.bytes).toBeLessThanOrEqual(total)
            expect(step.bytes).toBeGreaterThanOrEqual(index === 0 ? 0 : progress[index - 1].bytes)
        })
        expect(progress[progress.length - 1].bytes).toBe(total)
    }

    test('an ordinary upload', async () => {
        const world = await uploading()
        const seen = await run(world)
        didOf(seen.result)
        expectGrowing(seen.progress)
        expect(seen.progress[0].bytes).toBeLessThan(seen.progress[0].totalBytes)
    })

    test('a pack that hands its objects back does not move the bar back or count them twice', async () => {
        const world = await uploading()
        const real = world.native.putObjects.bind(world.native)
        let call = 0
        vi.spyOn(world.native, 'putObjects').mockImplementation(async (token, frames) => {
            const results = await real(token, frames)
            return ++call === 1 ? [...results, ...world.native.abandon()] : results
        })
        const seen = await run(world)
        didOf(seen.result)
        expectGrowing(seen.progress)
        // 64 leaves to a put: the first put is handed back and sent again by the third, which adds nothing.
        expect(seen.progress[2].bytes).toBe(seen.progress[1].bytes)
    })
})

describe('T1-CANCEL: what a canceled upload leaves, and what the next Sync does (guard; mutants M7 to M10)', () => {
    test('(a) after the first batch: no root and no prepare, the push and its packs stay, and finished objects are not sent again', async () => {
        const world = await syncedWorld()
        await edit(world)
        world.native.packObjects = 1
        world.native.putLog.length = 0
        world.native.log.length = 0
        const roots = [...world.native.roots.keys()]
        const base = structuredClone(world.native.record?.base)
        const seen = await run(world, { cancel: () => true })
        expect(stopOfResult(seen.result).code).toBe('canceled')
        expect(seen.phases).toEqual(['check', 'upload'])
        expect([logged(world, 'pushPrepare'), logged(world, 'pushPublishRoot'), logged(world, 'sweep')]).toEqual([0, 0, 0])
        expect([...world.native.roots.keys()]).toEqual(roots)
        expect(world.native.record?.base).toEqual(base)
        expect(pendingOf(world)).toMatchObject({ kind: 'push', choice: null })
        expect(pendingOf(world)?.packs.length).toBeGreaterThan(0)
        const sent = putOids(world)
        expect(sent.length).toBeGreaterThan(0)
        world.native.putLog.length = 0
        const next = await run(world)
        expect(didOf(next.result).action).toBe('pushed')
        expect(putOids(world).length).toBeGreaterThan(0)
        expect(putOids(world).filter(oid => sent.includes(oid))).toEqual([])
    })

    test('(b) at the last look: every object is put, and there is still no prepare and no root', async () => {
        const world = await syncedWorld()
        await edit(world)
        world.native.log.length = 0
        const roots = world.native.roots.size
        const seen = await run(world, atLastLook(world))
        expect(stopOfResult(seen.result).code).toBe('canceled')
        expect(seen.phases).toEqual(['check', 'upload'])
        expect([logged(world, 'pushPrepare'), logged(world, 'pushPublishRoot')]).toEqual([0, 0])
        expect(world.native.roots.size).toBe(roots)
        expect(pendingOf(world)).toMatchObject({ kind: 'push' })
    })

    test('(c) after a question, diverged: the choice goes, the packs stay, and the next Sync asks again', async () => {
        const world = await diverged()
        const ask = askOfResult(await world.sync())
        world.native.packObjects = 1
        const seen = await run(world, { cancel: () => true }, mineAnswer(ask))
        expect(stopOfResult(seen.result).code).toBe('canceled')
        expect(pendingOf(world)).toMatchObject({ kind: 'push', choice: null })
        expect(pendingOf(world)?.packs.length).toBeGreaterThan(0)
        world.native.log.length = 0
        const next = await run(world)
        expect(askOfResult(next.result).case).toBe('diverged')
        expect(logged(world, 'pushBegin')).toBe(0)
    })

    test.each([
        ['neutral', async (): Promise<RunWorld> => {
            const { world } = await targetWorld()
            await cutSync(world, CUT_AT.committing)
            await edit(world)
            return world
        }],
        ['mixed', async (): Promise<RunWorld> => {
            const world = await runWorld(REPLACING)
            await cutPull(world, 'after:pullLanded')
            world.native.assets.set(LITERAL_KEY, THIRD_LITERAL)
            return world
        }],
    ] as const)('(c) Keep mine over a pending pull, from %s: the pull is gone and the next Sync asks, never uploads', async (kind, make) => {
        const world = await make()
        const ask = askOfResult(await world.sync())
        expect(ask.case).toBe(kind)
        const seen = await run(world, { cancel: () => true }, mineAnswer(ask))
        expect(stopOfResult(seen.result).code).toBe('canceled')
        expect(pendingOf(world)).toMatchObject({ kind: 'push', choice: null })
        world.native.log.length = 0
        const next = askOfResult((await run(world)).result)
        expect(['restored-pull', 'neutral', 'mixed', 'worn']).not.toContain(next.case)
        expect(logged(world, 'pushBegin')).toBe(0)
    })

    test('(c) publish after a restore: publish is asked again, with the restore named', async () => {
        const world = await syncedWorld()
        await restore(world)
        const ask = askOfResult(await world.sync())
        expect([ask.case, ask.warnings.restored]).toEqual(['publish', 'yes'])
        const seen = await run(world, { cancel: () => true }, mineAnswer(ask))
        expect(stopOfResult(seen.result).code).toBe('canceled')
        const next = askOfResult((await run(world)).result)
        expect([next.case, next.warnings.restored]).toEqual(['publish', 'yes'])
    })

    test('(c) a crash at the same point keeps the choice: the next Sync goes on without a question', async () => {
        const world = await diverged()
        const ask = askOfResult(await world.sync())
        world.native.crashAt('before:pushPrepare')
        await expect(world.sync(mineAnswer(ask))).rejects.toBeInstanceOf(CrashError)
        world.native.restart()
        expect(pendingOf(world)?.choice).not.toBeNull()
        didOf(await world.sync())
        expect(pendingOf(world)).toBeNull()
    })

    test('(c) a stop that is no cancel keeps the choice', async () => {
        const world = await diverged()
        const ask = askOfResult(await world.sync())
        world.native.failAt('pushPrepare', 'busy')
        expect(stopOfResult((await run(world, {}, mineAnswer(ask))).result).code).toBe('busy')
        expect(pendingOf(world)?.choice).not.toBeNull()
        world.native.healAt('pushPrepare')
        didOf((await run(world)).result)
    })

    test('(d) the second build after a rotten leaf can be canceled, and its choice goes too', async () => {
        const world = await diverged()
        const ask = askOfResult(await world.sync())
        mismatchFirstLeaf(world)
        world.native.log.length = 0
        const seen = await run(world, { cancel: (_progress, now) => now.phases.filter(phase => phase === 'upload').length === 2 }, mineAnswer(ask))
        expect(stopOfResult(seen.result).code).toBe('canceled')
        expect([logged(world, 'pushBegin'), logged(world, 'pushPrepare')]).toEqual([2, 0])
        expect(pendingOf(world)).toMatchObject({ kind: 'push', choice: null })
    })
})

describe('T1-DECLINE: a pull declined at the question about unsaved edits is taken back (mutants: no drop, drop on any stop, drop of a committing pull)', () => {
    /** The person presses Cancel at the question, so the guard of the hold refuses. */
    const refusing = (world: RunWorld, refused = true): void => { world.platform.guard = !refused }

    test('"Use": the pending pull and its choice are gone, nothing is replaced, and the next Sync asks again', async () => {
        const world = await diverged()
        const ask = askOfResult(await world.sync())
        const base = structuredClone(world.native.record?.base)
        refusing(world)
        world.native.log.length = 0
        const seen = await run(world, {}, useAnswer(ask, forged('v')))
        expect(stopOfResult(seen.result).code).toBe('guard-declined')
        expect(logged(world, 'pullBegin')).toBeGreaterThan(0)
        expect(logged(world, 'pullCommitting')).toBe(0)
        expect(pendingOf(world)).toBeNull()
        expect(world.native.record?.base).toEqual(base)
        world.native.log.length = 0
        refusing(world, false)
        const next = await run(world)
        expect(askOfResult(next.result).case).toBe('diverged')
        expect(logged(world, 'pullBegin')).toBe(0)
    })

    test('"Use" over an unverified push with packs: the pull goes, and the push it replaced does not come back', async () => {
        const world = await diverged()
        const first = askOfResult(await world.sync())
        world.native.packObjects = 1
        await run(world, { cancel: () => true }, mineAnswer(first))
        expect(pendingOf(world)).toMatchObject({ kind: 'push' })
        expect(pendingOf(world)?.packs.length).toBeGreaterThan(0)
        const ask = askOfResult(await world.sync())
        refusing(world)
        expect(stopOfResult((await run(world, {}, useAnswer(ask, forged('v')))).result).code).toBe('guard-declined')
        expect(pendingOf(world)).toBeNull()
    })

    test('a pull without a question: the pending pull goes, and the next Sync begins it again and asks again', async () => {
        const { world, target } = await targetWorld()
        refusing(world)
        expect(stopOfResult((await run(world)).result).code).toBe('guard-declined')
        expect(pendingOf(world)).toBeNull()
        expect(world.native.record?.base?.snapId).toBe(world.snapId)
        expect(stopOfResult((await run(world)).result).code).toBe('guard-declined')
        refusing(world, false)
        const done = didOf((await run(world)).result)
        expect([done.action, done.resumed, world.native.record?.base?.snapId]).toEqual(['pulled', false, target])
    })

    test('a resumed pull after a crash, then Cancel: it goes, and the next Sync starts over', async () => {
        const { world } = await targetWorld()
        await cutSync(world, CUT_AT.pending)
        expect(pendingOf(world)).toMatchObject({ kind: 'pull' })
        refusing(world)
        expect(stopOfResult((await run(world)).result).code).toBe('guard-declined')
        expect(pendingOf(world)).toBeNull()
        refusing(world, false)
        expect(didOf((await run(world)).result).resumed).toBe(false)
    })

    test('"Finish that sync": the interrupted pull goes, and the next Sync asks without it', async () => {
        const held = await MORE_SCENES['restored-pull that can finish'].make()
        const ask = askOfResult(await held.world.sync())
        expect(ask.case).toBe('restored-pull')
        refusing(held.world)
        const seen = await run(held.world, {}, { act: 'finish', fingerprint: ask.fingerprint })
        expect(stopOfResult(seen.result).code).toBe('guard-declined')
        expect(pendingOf(held.world)).toBeNull()
        refusing(held.world, false)
        const next = askOfResult((await run(held.world)).result)
        expect(['restored-pull', 'neutral', 'mixed', 'worn']).not.toContain(next.case)
        expect(next.warnings.restored).toBe('yes')
    })

    test('any other stop keeps the pull, and so does a crash', async () => {
        const world = await diverged()
        const ask = askOfResult(await world.sync())
        world.platform.busy = true
        const seen = await run(world, {}, useAnswer(ask, forged('v')))
        expect(stopOfResult(seen.result).code).toBe('busy')
        expect(pendingOf(world)).toMatchObject({ kind: 'pull' })
        expect(logged(world, 'pullDrop')).toBe(0)
        const { world: other } = await targetWorld()
        await cutSync(other, CUT_AT.pending)
        expect(pendingOf(other)).toMatchObject({ kind: 'pull' })
    })

    test('a drop that fails ends the run in its own stop, and the pull stays', async () => {
        const world = await diverged()
        const ask = askOfResult(await world.sync())
        refusing(world)
        world.native.failAt('pullDrop', 'io')
        const seen = await run(world, {}, useAnswer(ask, forged('v')))
        expect(stopOfResult(seen.result).code).toBe('io')
        expect(pendingOf(world)).toMatchObject({ kind: 'pull' })
    })

    test.each(['committing', 'landed'] as const)('a pull the record names %s is never dropped', async phase => {
        const world = await diverged()
        const ask = askOfResult(await world.sync())
        const acquireHold: PullDeps['acquireHold'] = async busy => ({
            kind: 'held',
            hold: {
                busy,
                guard: {
                    check: async () => {
                        const pending = world.native.record?.pending
                        if (pending?.kind === 'pull') {
                            pending[phase] = true
                        }
                        return false
                    },
                },
                release: async () => { },
            },
        })
        world.native.log.length = 0
        const result = await world.sync(useAnswer(ask, forged('v')), { acquireHold })
        expect(stopOfResult(result).code).toBe('guard-declined')
        expect(logged(world, 'pullDrop')).toBe(0)
        expect(pendingOf(world)).toMatchObject({ kind: 'pull', [phase]: true })
    })
})

describe('T1-LOWSPACE: Cancel at the low-space question takes back what was pending (mutants: no drop, drop without the guard, push dropped with its packs, drop at a plain push)', () => {
    const noRoom = (world: RunWorld): void => { world.native.freeBytes = { appDir: 0, stage: 0, folder: null } }
    const roomAgain = (world: RunWorld): void => { world.native.freeBytes = { appDir: null, stage: null, folder: null } }
    const cancel: Partial<PullDeps> = { onLowSpace: async () => 'cancel' }

    test('a resumed "Use": the pull and its choice are gone, and the next Sync asks again', async () => {
        const world = await diverged()
        const ask = askOfResult(await world.sync())
        await cutSync(world, CUT_AT.pending, useAnswer(ask, forged('v')))
        expect(pendingOf(world)).toMatchObject({ kind: 'pull', choice: expect.anything() })
        const base = structuredClone(world.native.record?.base)
        noRoom(world)
        world.native.log.length = 0
        expect(await world.sync(undefined, cancel)).toEqual({ kind: 'declined' })
        expect(logged(world, 'pullBegin')).toBe(0)
        expect(pendingOf(world)).toBeNull()
        expect(world.native.record?.base).toEqual(base)
        expect(world.native.record?.flushOwed).toBe(true)
        roomAgain(world)
        world.native.log.length = 0
        expect(askOfResult(await world.sync()).case).toBe('diverged')
        expect(logged(world, 'pullBegin')).toBe(0)
    })

    test('a resumed pull without a question: it goes, and the next Sync begins it anew', async () => {
        const { world, target } = await targetWorld()
        await cutSync(world, CUT_AT.pending)
        noRoom(world)
        expect(await world.sync(undefined, cancel)).toEqual({ kind: 'declined' })
        expect(pendingOf(world)).toBeNull()
        expect(world.native.record?.base?.snapId).toBe(world.snapId)
        roomAgain(world)
        const done = didOf(await world.sync())
        expect([done.action, done.resumed, world.native.record?.base?.snapId]).toEqual(['pulled', false, target])
    })

    test('a resumed pull whose commit had not run: the mark is taken back and the pull goes', async () => {
        const { world, target } = await targetWorld()
        await world.sync(undefined, unknownCommit(world))
        world.native.restart()
        clearLandedPageForTests()
        expect(pendingOf(world)).toMatchObject({ kind: 'pull', committing: true })
        noRoom(world)
        world.native.log.length = 0
        expect(await world.sync(undefined, cancel)).toEqual({ kind: 'declined' })
        expect([logged(world, 'pullUncommit'), logged(world, 'pullDrop')]).toEqual([1, 1])
        expect(pendingOf(world)).toBeNull()
        roomAgain(world)
        const done = didOf(await world.sync())
        expect([done.action, done.resumed, world.native.record?.base?.snapId]).toEqual(['pulled', false, target])
    })

    test('"Finish that sync": the interrupted pull goes, and the next Sync asks without it', async () => {
        const held = await MORE_SCENES['restored-pull that can finish'].make()
        const ask = askOfResult(await held.world.sync())
        noRoom(held.world)
        expect(await held.world.sync({ act: 'finish', fingerprint: ask.fingerprint }, cancel)).toEqual({ kind: 'declined' })
        expect(pendingOf(held.world)).toBeNull()
        roomAgain(held.world)
        const next = askOfResult(await held.world.sync())
        expect(['restored-pull', 'neutral', 'mixed', 'worn']).not.toContain(next.case)
        expect(next.warnings.restored).toBe('yes')
    })

    test('"Finish that sync" over a pull that was committing keeps it', async () => {
        const held = await MORE_SCENES['neutral that can finish'].make()
        const ask = askOfResult(await held.world.sync())
        expect(pendingOf(held.world)).toMatchObject({ kind: 'pull', committing: true })
        noRoom(held.world)
        held.world.native.log.length = 0
        expect(await held.world.sync({ act: 'finish', fingerprint: ask.fingerprint }, cancel)).toEqual({ kind: 'declined' })
        expect(logged(held.world, 'pullDrop')).toBe(0)
        expect(pendingOf(held.world)).toMatchObject({ kind: 'pull', committing: true })
    })

    test.each(['committing', 'landed'] as const)('a pull the record names %s is never dropped', async phase => {
        const world = await diverged()
        const ask = askOfResult(await world.sync())
        await cutSync(world, CUT_AT.pending, useAnswer(ask, forged('v')))
        noRoom(world)
        world.native.log.length = 0
        const result = await world.sync(undefined, {
            onLowSpace: async () => {
                const pending = world.native.record?.pending
                if (pending?.kind === 'pull') {
                    pending[phase] = true
                }
                return 'cancel'
            },
        })
        expect(result).toEqual({ kind: 'declined' })
        expect(logged(world, 'pullDrop')).toBe(0)
        expect(pendingOf(world)).toMatchObject({ kind: 'pull', [phase]: true })
    })

    test('a drop that fails ends the run in its own stop, and the pull stays', async () => {
        const { world } = await targetWorld()
        await cutSync(world, CUT_AT.pending)
        noRoom(world)
        world.native.failAt('pullDrop', 'io')
        expect(stopOfResult(await world.sync(undefined, cancel)).code).toBe('io')
        expect(pendingOf(world)).toMatchObject({ kind: 'pull' })
    })

    test('a first pull that recorded nothing: nothing is written, and a push that was pending stays', async () => {
        const world = await diverged()
        const first = askOfResult(await world.sync())
        world.native.packObjects = 1
        await run(world, { cancel: () => true }, mineAnswer(first))
        const ask = askOfResult(await world.sync())
        const before = structuredClone(pendingOf(world))
        expect(before).toMatchObject({ kind: 'push' })
        noRoom(world)
        world.native.log.length = 0
        expect(await world.sync(useAnswer(ask, forged('v')), cancel)).toEqual({ kind: 'declined' })
        expect([logged(world, 'pullBegin'), logged(world, 'pullDrop')]).toEqual([0, 0])
        expect(pendingOf(world)).toEqual(before)
    })

    /** No room for an upload: only the folder's drive is read for it. */
    const fullFolder = (world: RunWorld): void => { world.native.freeBytes = { appDir: null, stage: null, folder: 0 } }

    /** A "Keep" answered and killed before its root, after its packs were sent: the record holds the choice and the packs. */
    async function killedKeep(world: RunWorld): Promise<void> {
        const ask = askOfResult(await world.sync())
        world.native.packObjects = 1
        world.native.crashAt('before:pushPrepare')
        await expect(world.sync(mineAnswer(ask))).rejects.toBeInstanceOf(CrashError)
        world.native.restart()
        expect(pendingOf(world)?.choice).not.toBeNull()
        expect(pendingOf(world)?.packs.length).toBeGreaterThan(0)
    }

    test('a resumed "Keep": the choice goes, the packs stay and are not sent again, and the next Sync asks', async () => {
        const world = await diverged()
        world.native.putLog.length = 0
        await killedKeep(world)
        const sent = putOids(world)
        expect(sent.length).toBeGreaterThan(0)
        const packs = [...pendingOf(world)?.packs ?? []]
        const base = structuredClone(world.native.record?.base)
        fullFolder(world)
        world.native.log.length = 0
        expect(await world.sync(undefined, cancel)).toEqual({ kind: 'declined' })
        expect([logged(world, 'pushBegin'), logged(world, 'choiceDrop')]).toEqual([0, 1])
        expect(pendingOf(world)).toMatchObject({ kind: 'push', choice: null, packs })
        expect(world.native.record?.base).toEqual(base)
        roomAgain(world)
        world.native.log.length = 0
        const next = askOfResult(await world.sync())
        expect(next.case).toBe('diverged')
        expect(logged(world, 'pushBegin')).toBe(0)
        world.native.putLog.length = 0
        didOf(await world.sync(mineAnswer(next)))
        expect(putOids(world).filter(oid => sent.includes(oid))).toEqual([])
    })

    test('a resumed publish after a restored backup: publish is asked again, with the restore named', async () => {
        const world = await syncedWorld()
        await restore(world)
        await killedKeep(world)
        fullFolder(world)
        expect(await world.sync(undefined, cancel)).toEqual({ kind: 'declined' })
        expect(pendingOf(world)).toMatchObject({ kind: 'push', choice: null })
        roomAgain(world)
        const next = askOfResult(await world.sync())
        expect([next.case, next.warnings.restored]).toEqual(['publish', 'yes'])
    })

    test('the second build after a rotten leaf: Cancel at its question drops the choice of the first', async () => {
        const world = await diverged()
        const ask = askOfResult(await world.sync())
        mismatchFirstLeaf(world)
        fullFolder(world)
        world.native.log.length = 0
        let asked = 0
        const result = await world.sync(mineAnswer(ask), { onLowSpace: async () => (++asked === 1 ? 'continue' : 'cancel') })
        expect(result).toEqual({ kind: 'declined' })
        expect([asked, logged(world, 'pushBegin'), logged(world, 'choiceDrop')]).toEqual([2, 1, 1])
        expect(pendingOf(world)).toMatchObject({ kind: 'push', choice: null })
        roomAgain(world)
        expect(askOfResult(await world.sync()).case).toBe('diverged')
    })

    test('a drop that fails at an upload ends the run in its own stop, and the choice stays', async () => {
        const world = await diverged()
        await killedKeep(world)
        fullFolder(world)
        world.native.failAt('choiceDrop', 'io')
        expect(stopOfResult(await world.sync(undefined, cancel)).code).toBe('io')
        expect(pendingOf(world)?.choice).not.toBeNull()
    })

    test('a plain push still pending stays as it was, its packs with it', async () => {
        const world = await syncedWorld()
        await edit(world)
        world.native.packObjects = 1
        await run(world, { cancel: () => true })
        await edit(world, 'more')
        const before = structuredClone(pendingOf(world))
        expect(before).toMatchObject({ kind: 'push', choice: null })
        fullFolder(world)
        world.native.log.length = 0
        expect(await world.sync(undefined, cancel)).toEqual({ kind: 'declined' })
        expect([logged(world, 'pushBegin'), logged(world, 'choiceDrop')]).toEqual([0, 0])
        expect(pendingOf(world)).toEqual(before)
    })

    test('an answered "Keep" with nothing pending writes nothing', async () => {
        const world = await diverged()
        const ask = askOfResult(await world.sync())
        const before = structuredClone(world.native.record)
        fullFolder(world)
        world.native.log.length = 0
        expect(await world.sync(mineAnswer(ask), cancel)).toEqual({ kind: 'declined' })
        expect([logged(world, 'pushBegin'), logged(world, 'choiceDrop')]).toEqual([0, 0])
        expect(world.native.record).toEqual(before)
    })

    test.each([
        ['restored-pull', 'restored-pull that can finish'],
        ['neutral', 'neutral that can finish'],
        ['mixed', 'mixed'],
        ['worn', 'worn'],
    ] as const)('"Keep" over an unfinished pull, from %s: nothing is begun, the pull stays, and the next Sync asks the same', async (kind, scene) => {
        const held = await MORE_SCENES[scene].make()
        const ask = askOfResult(await held.world.sync())
        // Each recovery run counts one more failure of an item that cannot be replaced; nothing else of the pull may change.
        const uncounted = () => JSON.parse(JSON.stringify(pendingOf(held.world), (key, value) => (key === 'failed' ? undefined : value)))
        const pending = uncounted()
        expect([ask.case, pending.kind]).toEqual([kind, 'pull'])
        fullFolder(held.world)
        held.world.native.log.length = 0
        expect(await held.world.sync(mineAnswer(ask), cancel)).toEqual({ kind: 'declined' })
        expect(['pushBegin', 'choiceDrop', 'pullDrop'].map(name => logged(held.world, name))).toEqual([0, 0, 0])
        expect(uncounted()).toEqual(pending)
        clearLandedPageForTests()
        roomAgain(held.world)
        expect(askOfResult(await held.world.sync()).case).toBe(kind)
    })
})

describe('T1-EDIT: an edit between two batches is not in this sync and goes with the next (guard)', () => {
    test('the push completes, and the next Sync sends the edit', async () => {
        const world = await syncedWorld()
        await edit(world)
        const real = world.native.putObjects.bind(world.native)
        let edited = false
        vi.spyOn(world.native, 'putObjects').mockImplementation(async (token, frames) => {
            const results = await real(token, frames)
            if (!edited) {
                edited = true
                await edit(world, 'meanwhile')
            }
            return results
        })
        expect(didOf(await world.sync()).action).toBe('pushed')
        expect(edited).toBe(true)
        expect(didOf(await world.sync()).action).toBe('pushed')
        expect(didOf(await world.sync()).action).toBe('unchanged')
    })
})

describe('T1-OWNGAP: the cleaning names this PC\'s own sync while nothing of it is gone (guard)', () => {
    const gap = (snapId: string): SyncGap => ({ snapId, device: 'Desktop', createdAt: 0, count: 1 })

    function sweepNames(world: RunWorld, ...snapIds: string[]): void {
        const reply: SweepReply = { ...world.native.sweepReply, gaps: snapIds.map(gap) }
        world.native.sweepReply = reply
    }

    test('after a verified push', async () => {
        const world = await syncedWorld()
        await edit(world)
        sweepNames(world, mineId(1))
        const did = didOf(await world.sync())
        expect([did.action, did.repair, did.ownGap]).toEqual(['pushed', null, true])
    })

    test('another PC\'s sync, or no gap at all, is not this PC\'s own', async () => {
        const world = await syncedWorld()
        const theirs = world.snapId
        await edit(world)
        sweepNames(world, theirs)
        expect(didOf(await world.sync()).ownGap).toBe(false)
        sweepNames(world)
        expect(didOf(await world.sync()).ownGap).toBe(false)
    })

    test('after a repair that found nothing gone', async () => {
        const world = await syncedWorld()
        const leaf = [...world.native.objects].find(([, held]) => held.kind === 1) as [string, unknown]
        world.native.objects.delete(leaf[0])
        sweepNames(world, world.snapId)
        const did = didOf(await world.sync())
        expect([did.repair?.gone, did.ownGap]).toEqual([0, true])
    })

    test('something of the sync is gone: the gap is real', async () => {
        const world = await syncedWorld()
        const leaf = [...world.native.objects].find(([, held]) => held.kind === 1) as [string, unknown]
        world.native.objects.delete(leaf[0])
        world.native.mismatch.add(leaf[0])
        sweepNames(world, world.snapId)
        const did = didOf(await world.sync())
        expect(did.repair?.gone).toBeGreaterThan(0)
        expect(did.ownGap).toBe(false)
    })
})
