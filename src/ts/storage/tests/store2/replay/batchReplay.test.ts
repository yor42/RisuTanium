// @vitest-environment node
/**
 * The batched unit write across a restart, through the real producers: a synthetic `.bin` import (`commitStreamed`), a
 * save-loop bulk commit of more than 59 new units (`commit`), and a `.rtb` restore (`openHeldBulk` and `commitHeld`), on the
 * real Tauri backend over the Tauri-semantics store whose `writeUnitBatch` is the disk model (`batchModel.ts`).
 *
 * `runPage` (`batchRun.ts`) kills the page at one boundary (a step of a batch, the reply of a batch, the call that puts the
 * manifest, the call that writes the commit key), restarts the store as a power loss or a kill, and I-B1 is judged
 * (`judgeRestart`, then, after a marker clear and a Tauri collection pass, `judgeAfterCollection`). The crash matrix runs
 * every boundary of every batch, for each producer and each mode.
 *
 * The harness-sensitivity diagnostic is not a regression reproducer: it shows that the rule can fail. A model that
 * replies before its directory syncs, and a page that puts the manifest and writes the commit key before the barrier, make
 * I-B1 fail; the `perFile` and `step2` models pass.
 */
import { describe, expect, test, vi } from 'vitest'

vi.mock('src/ts/storage/tauriStore2Batch', () => ({ store2PutBatchAvailable: () => true }))

import type { ByteStore, PageGateOperations } from 'src/ts/storage/store/contract'
import { createTauriBackend } from 'src/ts/storage/store2/backend'
import { createKeyMint } from 'src/ts/storage/store2/commit'
import { nextCommitKey } from 'src/ts/storage/store2/commitKey'
import { encodeUnit, parseStore2Key, UNIT_TYPE, type KeyEnv } from 'src/ts/storage/store2/format'
import { COMMIT_KEY } from 'src/ts/storage/store2/format/keys'
import { buildTree, committerOf, parsedCommit, testEnv } from '../commitFixtures'
import type { BatchMode } from './batchModel'
import { EXTRA, MODES, PRODUCERS, produce, recoverPage, rigOf, runPage, type Rig } from './batchRun'
import { judgeAfterCollection, judgeRestart } from './checker'
import { rawOfTauriSemantic } from './tauriSemanticStore'

/**
 * Every boundary of the dry run, numbered across the calls in order: before each step of each batch and before each reply.
 * The first boundary of a later call is the one between two batches; the reply boundary of the last call is the one between
 * the last batch and the manifest.
 */
function everyBoundary(perCall: readonly number[]): number[] {
    const total = perCall.reduce((sum, length) => sum + length, 0)
    return Array.from({ length: total }, (_, index) => index)
}

interface Restart {
    drop: boolean
    seed?: number
}

const RESTARTS: readonly Restart[] = [{ drop: false }, { drop: true }, { drop: true, seed: 1 }, { drop: true, seed: 2 }]

describe('the producers batch through the disk model', () => {
    test.each(PRODUCERS.flatMap((kind) => MODES.map((mode) => [kind, mode] as const)))('%s, %s: the commit lands, every name is durable at C, no temp remains', async (kind, mode) => {
        const run = await runPage(kind, mode, { kind: 'none' })
        expect(run.result?.status, run.result !== null && 'cause' in run.result ? String((run.result.cause as Error | undefined)?.message) : undefined).toBe('committed')
        // Two batches (64 and 7 units), so the batch path ran and the barrier between them mattered.
        expect(run.boundariesPerCall.length).toBeGreaterThanOrEqual(2)
        expect(run.rig.fake.batch.pending()).toEqual([])
        expect(run.rig.fake.batch.temps()).toEqual([])
        expect(judgeRestart(rawOfTauriSemantic(run.rig.fake)())).toEqual([])
        run.rig.fake.restart(true)
        expect(judgeRestart(rawOfTauriSemantic(run.rig.fake)())).toEqual([])
    })
})

describe('I-B1: a crash at a boundary of the batched write, then a restart', () => {
    test.each(PRODUCERS.flatMap((kind) => MODES.map((mode) => [kind, mode] as const)))('%s, %s: committed state and candidates judge clean; after a clear and a collection pass nothing of the abandoned prefix remains', async (kind, mode) => {
        const dry = await runPage(kind, mode, { kind: 'none' })
        const points = everyBoundary(dry.boundariesPerCall)
        // The count the page's own hook saw equals the boundaries the model's calls report: no boundary is skipped.
        expect(points.length).toBe(dry.counts.boundary)
        // Two batches of at least 59 units each step: hundreds of boundaries, the one between the batches among them.
        expect(dry.boundariesPerCall.length).toBeGreaterThanOrEqual(2)
        expect(points.length).toBeGreaterThan(200)
        let fired = 0
        for (const at of points) {
            for (const restart of RESTARTS) {
                const run = await runPage(kind, mode, { kind: 'boundary', at })
                expect(run.fired, `boundary ${at} fired`).toBe(true)
                fired++
                const dropped = run.rig.fake.restart(restart.drop, restart.seed)
                if (!restart.drop) {
                    expect(dropped).toEqual([])
                }
                const state = rawOfTauriSemantic(run.rig.fake)
                expect(judgeRestart(state()), `boundary ${at}, ${JSON.stringify(restart)}`).toEqual([])
                // After the clear and before the pass the crashed prefix is a recovery candidate, and it judges clean.
                const recovered = await recoverPage(run.rig, () => expect(judgeRestart(state()), `candidate, boundary ${at}, ${JSON.stringify(restart)}`).toEqual([]))
                expect(recovered.marker, 'the crashed attempt left its marker').not.toBeNull()
                expect(judgeRestart(state())).toEqual([])
                expect(judgeAfterCollection(state(), run.rig.fake.batch.temps(), recovered.marker as string), `boundary ${at}, ${JSON.stringify(restart)}`).toEqual([])
            }
        }
        expect(fired).toBe(points.length * RESTARTS.length)
    })

    test.each(PRODUCERS.flatMap((kind) => MODES.map((mode) => [kind, mode] as const)))('%s, %s: a crash between the last batch and the manifest, and after the manifest and before C (E1: the candidate judges clean)', async (kind, mode) => {
        for (const restart of RESTARTS) {
            const beforeManifest = await runPage(kind, mode, { kind: 'before-manifest' })
            expect(beforeManifest.fired).toBe(true)
            expect(beforeManifest.counts.manifestPuts).toBe(1)
            beforeManifest.rig.fake.restart(restart.drop, restart.seed)
            const first = rawOfTauriSemantic(beforeManifest.rig.fake)
            expect(judgeRestart(first())).toEqual([])
            const recoveredFirst = await recoverPage(beforeManifest.rig, () => expect(judgeRestart(first())).toEqual([]))
            expect(judgeAfterCollection(first(), beforeManifest.rig.fake.batch.temps(), recoveredFirst.marker as string)).toEqual([])

            const beforeCommit = await runPage(kind, mode, { kind: 'before-commit' })
            expect(beforeCommit.fired).toBe(true)
            expect(beforeCommit.counts.commitWrites).toBe(2)
            beforeCommit.rig.fake.restart(restart.drop, restart.seed)
            const raw = rawOfTauriSemantic(beforeCommit.rig.fake)
            expect(judgeRestart(raw())).toEqual([])
            const committed = await parsedCommit(await createTauriBackend(beforeCommit.rig.fake.store))
            expect(committed.current?.key).toBe(beforeCommit.rig.seedManifest)
            // The staged manifest is on disk (the manifest put was flushed): after the clear it is offered, and it judges clean.
            const staged = [...raw().keys()].filter((key) => parseStore2Key(key)?.shape === 'staged-manifest')
            expect(staged).toHaveLength(1)
            // E1: the manifest put landed, C did not. After the clear the staged manifest is offered, and it judges clean.
            let stagedManifests = 0
            const recovered = await recoverPage(beforeCommit.rig, () => {
                stagedManifests = [...raw().keys()].filter((key) => parseStore2Key(key)?.shape === 'staged-manifest').length
                expect(judgeRestart(raw())).toEqual([])
            })
            expect(stagedManifests).toBe(1)
            expect(judgeRestart(raw())).toEqual([])
            expect(judgeAfterCollection(raw(), beforeCommit.rig.fake.batch.temps(), recovered.marker as string)).toEqual([])
        }
    })
})

describe('the page does not write C over a manifest whose flush was not confirmed (compatibility guard: green on the shipped commit.ts, red on M-P3)', () => {
    test.each(PRODUCERS.flatMap((kind) => MODES.map((mode) => [kind, mode] as const)))('%s, %s: an unflushed manifest put abandons the commit and C is never written', async (kind, mode) => {
        const rig = await rigOf({ mode })
        const base = rig.fake.store
        let manifestPuts = 0
        let commitWrites = 0
        const gate = base.pageGate as PageGateOperations
        const store: ByteStore = {
            ...base,
            async write(key, bytes, condition) {
                const result = await base.write(key, bytes, condition)
                const shape = parseStore2Key(key)?.shape
                if (shape === 'manifest' || shape === 'staged-manifest') {
                    manifestPuts++
                    rig.fake.markUnflushed(key)
                    return { ...result, flushed: false }
                }
                return result
            },
            pageGate: {
                ...gate,
                async writeTop(presented, key, bytes) {
                    if (key === COMMIT_KEY) {
                        commitWrites++
                    }
                    return gate.writeTop(presented, key, bytes)
                },
            },
        }
        const committer = committerOf(await createTauriBackend(store), rig.clock, 100)
        const result = await produce(kind, committer)
        expect(manifestPuts).toBe(1)
        expect(result?.status).toBe('abandoned')
        // The bulk marker and the abandon's own clear are the only commit-key writes; the final write never ran.
        expect(commitWrites).toBe(2)
        rig.fake.restart(true)
        const committed = await parsedCommit(await createTauriBackend(rig.fake.store))
        expect(committed.current?.key).toBe(rig.seedManifest)
        expect(judgeRestart(rawOfTauriSemantic(rig.fake)())).toEqual([])
    })
})

describe('harness-sensitivity diagnostic (not a regression reproducer): I-B1 can fail', () => {
    test.each(MODES)('a model that replies before its directory sync: a power loss after C breaks the committed state (%s)', async (mode) => {
        const broken = await runPage('streamed', mode, { kind: 'none' }, { replyEarly: true })
        expect(broken.result?.status).toBe('committed')
        expect(broken.rig.fake.batch.pending().length).toBeGreaterThan(0)
        broken.rig.fake.restart(true)
        const found = judgeRestart(rawOfTauriSemantic(broken.rig.fake)())
        expect(found.length).toBeGreaterThan(0)
        expect(found.every((violation) => violation.property === 'I-B1')).toBe(true)
        expect(found[0].detail).toContain('is not whole')

        // The same run on the real model passes.
        const sound = await runPage('streamed', mode, { kind: 'none' })
        sound.rig.fake.restart(true)
        expect(judgeRestart(rawOfTauriSemantic(sound.rig.fake)())).toEqual([])
    })

    /** A page that puts the manifest and writes the commit key while its last batch is still in flight (the barrier skipped). */
    async function barrierRun(mode: BatchMode, barrier: boolean): Promise<Rig> {
        const rig = await rigOf({ mode })
        const env: KeyEnv = testEnv(rig.clock, 77)
        const store = rig.fake.store
        const gate = store.pageGate as PageGateOperations
        const write = store.writeUnitBatch as NonNullable<ByteStore['writeUnitBatch']>
        const { mint } = createKeyMint(env, null)
        const base = await parsedCommit(await createTauriBackend(store))
        const generation = await gate.registerPage()
        const built = buildTree(EXTRA, { mint, seq: 2, now: env.now() }, 'broken')
        const head = built.units.slice(0, 64)
        const tail = built.units.slice(64)
        expect(tail.length).toBeGreaterThan(0)
        for (const outcome of await write.call(store, head)) {
            expect(outcome).toEqual({ k: 'ok', flushed: true })
        }
        const next = nextCommitKey(base, { current: { key: built.manifest.key, at: env.now() }, manifests: [built.manifest.body] }, env)
        const finish = async (): Promise<void> => {
            await store.write(built.manifest.key, encodeUnit(UNIT_TYPE.manifest, built.manifest.body), 'unconditional')
            await gate.writeTop(generation, COMMIT_KEY, encodeUnit(UNIT_TYPE.commit, next))
        }
        if (barrier) {
            // The sound order: the tail batch resolves before the manifest and C.
            for (const outcome of await write.call(store, tail)) {
                expect(outcome).toEqual({ k: 'ok', flushed: true })
            }
            await finish()
            return rig
        }
        // The tail batch is parked at its first step while the manifest and C land, then the page dies.
        let crash: (error: Error) => void = () => undefined
        const parked = new Promise<never>((_, reject) => { crash = reject })
        rig.fake.batch.config.onBoundary = () => parked
        const settled = write.call(store, tail).then(() => 'landed', () => 'crashed')
        await finish()
        crash(new Error('crash'))
        expect(await settled).toBe('crashed')
        return rig
    }

    test.each(MODES)('a page that commits the manifest before the barrier: a crash with the last batch in flight breaks the committed state (%s)', async (mode) => {
        const rig = await barrierRun(mode, false)
        rig.fake.restart(true)
        const found = judgeRestart(rawOfTauriSemantic(rig.fake)())
        expect(found.length).toBeGreaterThan(0)
        expect(found.every((violation) => violation.property === 'I-B1')).toBe(true)
    })

    test.each(MODES)('the same page with the barrier passes (%s)', async (mode) => {
        const rig = await barrierRun(mode, true)
        rig.fake.restart(true)
        expect(judgeRestart(rawOfTauriSemantic(rig.fake)())).toEqual([])
    })
})
