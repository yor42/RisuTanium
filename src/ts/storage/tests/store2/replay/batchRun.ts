/**
 * The runner shared by the batched-write replay tests: a producer on the Tauri backend over the Tauri-semantics store whose
 * writeUnitBatch is the disk model, a page that dies at a planned boundary, and the new page's recovery (marker clear and a
 * Tauri collection pass). A test that imports it mocks src/ts/storage/tauriStore2Batch (store2PutBatchAvailable true).
 */
import { expect } from 'vitest'
import type { ByteStore, PageGateOperations } from 'src/ts/storage/store/contract'
import { createTauriBackend } from 'src/ts/storage/store2/backend'
import { IMPORT_REPLACES_BASE, type CommitResult, type Committer, type StreamedCommitRequest } from 'src/ts/storage/store2/commit'
import { classifyCommitRead } from 'src/ts/storage/store2/commitKey'
import { parseStore2Key } from 'src/ts/storage/store2/format'
import { COMMIT_KEY } from 'src/ts/storage/store2/format/keys'
import { gcPass } from 'src/ts/storage/store2/gc/pass'
import { buildTree, committerOf, createClock, seedStore, testEnv, treeRequest, treeUnitCount, type TestClock } from '../commitFixtures'
import type { BatchConfig, BatchMode } from './batchModel'
import { createTauriSemanticStore, type TauriSemanticStore } from './tauriSemanticStore'
export type Producer = 'streamed' | 'bulk' | 'held'
export const PRODUCERS: readonly Producer[] = ['streamed', 'bulk', 'held']
export const MODES: readonly BatchMode[] = ['perFile', 'step2']
/** 71 units: more than the 59 of an ordinary commit, so the producers batch, as 64 then 7. */
export const EXTRA = 60

export type CrashPlan =
    | { kind: 'none' }
    | { kind: 'boundary', at: number }
    | { kind: 'before-manifest' }
    | { kind: 'before-commit' }

export interface Counts {
    boundary: number
    manifestPuts: number
    commitWrites: number
}

export interface Rig {
    fake: TauriSemanticStore
    clock: TestClock
    seedManifest: string
}

export async function rigOf(batch: Partial<BatchConfig>): Promise<Rig> {
    const fake = createTauriSemanticStore({ batch })
    const clock = createClock()
    const seedManifest = await seedStore(await createTauriBackend(fake.store), testEnv(clock, 1))
    return { fake, clock, seedManifest }
}

/**
 * The page's byte store, which dies at the planned boundary: the call that reaches it throws and every later call of this page
 * throws too, so nothing the dead page's code still runs lands. The disk model's steps report through `onBoundary`.
 */
export function mortalStore(fake: TauriSemanticStore, plan: CrashPlan): { store: ByteStore, counts: Counts, fired: () => boolean } {
    const base = fake.store
    const gate = base.pageGate as PageGateOperations
    const counts: Counts = { boundary: 0, manifestPuts: 0, commitWrites: 0 }
    let dead = false
    const alive = (): void => {
        if (dead) {
            throw new Error('The page is dead.')
        }
    }
    const die = (): never => {
        dead = true
        throw new Error('crash')
    }
    fake.batch.config.onBoundary = () => {
        alive()
        const index = counts.boundary++
        if (plan.kind === 'boundary' && index === plan.at) {
            die()
        }
    }
    const store: ByteStore = {
        ...base,
        async read(key) {
            alive()
            return base.read(key)
        },
        async write(key, bytes, condition) {
            alive()
            const shape = parseStore2Key(key)?.shape
            if (shape === 'manifest' || shape === 'staged-manifest') {
                counts.manifestPuts++
                if (plan.kind === 'before-manifest') {
                    die()
                }
            }
            return base.write(key, bytes, condition)
        },
        async delete(key, condition) {
            alive()
            return base.delete(key, condition)
        },
        async deleteMany(entries) {
            alive()
            return base.deleteMany(entries)
        },
        async list(prefix) {
            alive()
            return base.list(prefix)
        },
        async has(key) {
            alive()
            return base.has(key)
        },
        async writeUnitBatch(units) {
            alive()
            return (base.writeUnitBatch as NonNullable<ByteStore['writeUnitBatch']>)(units)
        },
        pageGate: {
            ...gate,
            async writeTop(presented, key, bytes) {
                alive()
                if (key === COMMIT_KEY && ++counts.commitWrites === 2 && plan.kind === 'before-commit') {
                    // The first commit-key write of a bulk is its marker; the second is C.
                    die()
                }
                return gate.writeTop(presented, key, bytes)
            },
            async removeTop(presented, keys) {
                alive()
                return gate.removeTop(presented, keys)
            },
        },
    }
    return { store, counts, fired: () => dead }
}

export function streamedRequest(): StreamedCommitRequest {
    return {
        newUnits: treeUnitCount(EXTRA),
        label: 'import',
        force: true,
        carry: IMPORT_REPLACES_BASE,
        async build(context) {
            const built = buildTree(EXTRA, context, 'streamed')
            for (const unit of built.units) {
                await context.put(unit)
            }
            return { units: [], manifest: built.manifest }
        },
    }
}

export async function produce(kind: Producer, committer: Committer): Promise<CommitResult | null> {
    const read = await committer.readCommit()
    switch (kind) {
        case 'streamed':
            return (committer.commitStreamed as NonNullable<Committer['commitStreamed']>)(read, streamedRequest())
        case 'bulk':
            return committer.commit(read, treeRequest(EXTRA))
        case 'held': {
            const open = await (committer.openHeldBulk as NonNullable<Committer['openHeldBulk']>)(read, { label: 'restore' })
            if (open.status !== 'opened') {
                throw new Error(`The held marker did not open: ${open.status}.`)
            }
            return (committer.commitHeld as NonNullable<Committer['commitHeld']>)(open.held, open.read, { ...treeRequest(EXTRA, { label: 'import' }), force: true })
        }
    }
}

export interface RunOutcome {
    fired: boolean
    counts: Counts
    result: CommitResult | null
    rig: Rig
    /** The calls of the disk model, in steps plus the reply boundary. */
    boundariesPerCall: number[]
}

/** Runs a producer on a fresh rig; the page dies at `plan`. */
export async function runPage(kind: Producer, mode: BatchMode, plan: CrashPlan, batch: Partial<BatchConfig> = {}): Promise<RunOutcome> {
    const rig = await rigOf({ mode, ...batch })
    const mortal = mortalStore(rig.fake, plan)
    const committer = committerOf(await createTauriBackend(mortal.store), rig.clock, 100)
    let result: CommitResult | null = null
    try {
        result = await produce(kind, committer)
    } catch {
        result = null
    }
    return {
        fired: mortal.fired(), counts: mortal.counts, result, rig,
        boundariesPerCall: rig.fake.batch.traces().map((trace) => trace.length + 1),
    }
}

/**
 * The new page after a restart: clears the standing marker as a foreign owner and runs a Tauri collection pass. `afterClear`
 * runs between the two, when the crashed attempt's prefix is no longer standing and its staged manifest is a recovery candidate.
 */
export async function recoverPage(rig: Rig, afterClear: () => void = () => undefined): Promise<{ marker: string | null }> {
    const backend = await createTauriBackend(rig.fake.store)
    const committer = committerOf(backend, rig.clock, 900)
    const read = await committer.readCommit()
    const parsed = classifyCommitRead(read)
    const marker = parsed.status === 'parsed' && parsed.value.staging !== null ? parsed.value.staging : null
    if (marker !== null) {
        const cleared = await committer.abandonClear(read, marker.owner, marker.prefix)
        expect(cleared.status).toBe('cleared')
    }
    afterClear()
    const collected = await gcPass({ backend, kind: 'tauri', idleReason: () => null })
    expect(collected.status).toBe('done')
    return { marker: marker === null ? null : marker.prefix }
}
