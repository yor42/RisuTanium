import { MEASURE } from '../../process/memory/measureFlag'
import { bootMark } from '../../bootMarks'
import type { Database } from '../database.svelte'
import type { PreviousEncoding } from './codec'
import { previousOfTree, type StoredTree } from './previousOfTree'
import type { DeferredPreviousHandle, DeferredPreviousReason, DeferredPreviousState } from './saveActive'
import { createSaveEncoder, type SaveEncoder, type SaveEncoderOptions, type SavePassRequest, type SavePlan } from './saveEncoder'

/**
 * The acknowledged encoding of the tree a boot read, built when first needed instead of at the boot. It is a pure
 * function of the tree, so building it later gives the same answer; what changes is only when its cost is paid.
 *
 * Invariants:
 *  - The build runs at most once, on the first of: the first-Home-frame trigger, the top of a save-loop iteration, or any
 *    consumer. Every caller gets the finished answer or the failure; none sees a provisional encoding.
 *  - After the build, on success or failure, the tree (and with it the unit bytes the boot read) is no longer held.
 *  - A build that failed stays failed: every later call throws `PreviousUnavailableError`, and the manifest key is
 *    recorded in the hint so the next boot builds eagerly and refuses the tree as unreadable.
 */

/** The build of the acknowledged encoding failed after the boot had returned. `cause` is what the build threw. */
export class PreviousUnavailableError extends Error {
    constructor(cause: unknown) {
        super('The acknowledged encoding of the saved data could not be built.', { cause })
        this.name = 'PreviousUnavailableError'
    }
}

/** A device-local flag naming the manifest key whose acknowledged encoding failed to build. */
export interface DeferredPreviousHint {
    /** The flagged manifest key, or null when none is flagged. Never throws. */
    get(): string | null
    /** Flags `manifestKey`. May throw; the caller guards it. */
    set(manifestKey: string): void
    /** Removes the flag. May throw; the caller guards it. */
    clear(): void
}

export function createMemoryPreviousHint(initial: string | null = null): DeferredPreviousHint {
    let held = initial
    return {
        get: () => held,
        set: (manifestKey) => { held = manifestKey },
        clear: () => { held = null },
    }
}

const HINT_STORAGE_KEY = 'risutanium.store2.previousUnreadable'

/** The hint on `localStorage`; a page without it, or one whose access throws, reads as no hint and writes nothing. */
export function createLocalStoragePreviousHint(): DeferredPreviousHint {
    return {
        get() {
            try {
                return globalThis.localStorage?.getItem(HINT_STORAGE_KEY) ?? null
            } catch {
                return null
            }
        },
        set(manifestKey) {
            try {
                globalThis.localStorage?.setItem(HINT_STORAGE_KEY, manifestKey)
            } catch (error) {
                console.error(error)
            }
        },
        clear() {
            try {
                globalThis.localStorage?.removeItem(HINT_STORAGE_KEY)
            } catch (error) {
                console.error(error)
            }
        },
    }
}

export interface DeferredPrevious extends DeferredPreviousHandle {
    /** The encoding, built now when still pending; throws `PreviousUnavailableError` once the build has failed. */
    get(reason: DeferredPreviousReason): PreviousEncoding
    /** The manifest key of the tree the encoding is built from. */
    readonly manifestKey: string
    /** Test only: whether the tree is still held. */
    pinned(): boolean
}

export interface DeferredPreviousOptions {
    tree: StoredTree
    /** The build; `previousOfTree` by default (the tests' seam). */
    compute?: (tree: StoredTree) => PreviousEncoding
    hint: DeferredPreviousHint
}

export function createDeferredPrevious(options: DeferredPreviousOptions): DeferredPrevious {
    const compute = options.compute ?? previousOfTree
    const manifestKey = options.tree.manifestKey
    let tree: StoredTree | null = options.tree
    let state: DeferredPreviousState = 'pending'
    let memo: PreviousEncoding | null = null
    let failure: unknown = null

    function markReason(reason: DeferredPreviousReason): void {
        if (reason === 'frame') {
            if (MEASURE) bootMark('store2-previous-by-frame')
        } else if (reason === 'loop') {
            if (MEASURE) bootMark('store2-previous-by-loop')
        } else {
            if (MEASURE) bootMark('store2-previous-by-demand')
        }
    }

    function get(reason: DeferredPreviousReason): PreviousEncoding {
        if (state === 'ready' && memo !== null) {
            return memo
        }
        if (state === 'failed') {
            throw new PreviousUnavailableError(failure)
        }
        const source = tree
        if (source === null) {
            throw new PreviousUnavailableError(failure)
        }
        if (MEASURE) bootMark('store2-previousOfTree-start')
        try {
            memo = compute(source)
            state = 'ready'
            if (MEASURE) bootMark('store2-previousOfTree-end')
            markReason(reason)
            return memo
        } catch (error) {
            state = 'failed'
            failure = error
            console.error(error)
            // A hint that cannot be written must not replace the outcome: the stop and the notice still follow.
            try {
                options.hint.set(manifestKey)
            } catch (hintError) {
                console.error(hintError)
            }
            throw new PreviousUnavailableError(error)
        } finally {
            tree = null
        }
    }

    function settle(reason: DeferredPreviousReason): void {
        try {
            get(reason)
        } catch (error) {
            if (!(error instanceof PreviousUnavailableError)) {
                throw error
            }
        }
    }

    function ensure(reason: DeferredPreviousReason): boolean {
        settle(reason)
        return state === 'ready'
    }

    return { get, settle, ensure, state: () => state, manifestKey, pinned: () => tree !== null }
}

/** `shadowStats` and the two memo stats of an encoder that has not been built. */
const NO_STATS = { entries: 0, charged: 0 }

/**
 * A `SaveEncoder` that builds the real one over the deferred encoding the first time a member needs it. Every member
 * except the exempt ones below forces the build first, getters included, so no plan, verdict or key is ever
 * answered from a provisional encoding. After a failed build every forcing member throws `PreviousUnavailableError`. The
 * four exempt members answer zeros (and a no-op) until the encoder exists: they hold nothing to read before it. So do
 * the three sweep members (`sliceStatus`, `openSweeps`, `closeSweeps`): a sweep belongs to a built encoder.
 * `holdsChaId` never forces either: it is asked from the write hook's set trap, where a build could run synchronously
 * and throw. It forwards once the encoder is built and answers held (true) before that and after a failed build, so a
 * placement taints and no basis is kept on a guess.
 */
export function createDeferredSaveEncoder(deferred: DeferredPrevious, options: Omit<SaveEncoderOptions, 'previous'>): SaveEncoder {
    let inner: SaveEncoder | null = null
    function force(): SaveEncoder {
        if (inner === null) {
            inner = createSaveEncoder({ ...options, previous: deferred.get('demand') })
        }
        return inner
    }
    return {
        plan: async (db: Database, request: SavePassRequest): Promise<SavePlan> => force().plan(db, request),
        adoptIfCurrent: (currentKey) => force().adoptIfCurrent(currentKey),
        fastForward: (next) => force().fastForward(next),
        get fastForwarded() {
            return force().fastForwarded
        },
        grantRestoreBasis: (u, entry, coreUnsplit) => force().grantRestoreBasis?.(u, entry, coreUnsplit) ?? false,
        get pendingKey() {
            return force().pendingKey
        },
        carriesModules: () => force().carriesModules(),
        get manifestKey() {
            return force().manifestKey
        },
        acknowledged: () => force().acknowledged(),
        hasStubs: (db) => force().hasStubs(db),
        verdictOf: (slot) => force().verdictOf(slot),
        verdictOfYielding: async (slot, pause) => force().verdictOfYielding(slot, pause),
        sliceStatus: (chaId, at, windowMs) => inner?.sliceStatus?.(chaId, at, windowMs) ?? 'whole',
        sliceVerdictOf: async (slot, pause, how) => {
            const built = force()
            if (built.sliceVerdictOf === undefined) {
                // An encoder that cannot slice answers whole, which a spare slot reads as not served.
                if (how.continueOnly === true) {
                    return { verdict: 'clean', cleanSince: null, served: false }
                }
                const verdict = await built.verdictOfYielding(slot, pause)
                return { verdict, cleanSince: verdict === 'clean' ? how.at : null, served: true }
            }
            return built.sliceVerdictOf(slot, pause, how)
        },
        openSweeps: (at, windowMs) => inner?.openSweeps?.(at, windowMs) ?? [],
        closeSweeps: () => { inner?.closeSweeps?.() },
        contentVerdictOf: (slot) => force().contentVerdictOf(slot),
        frontVerdictOf: async (db) => force().frontVerdictOf(db),
        workspacesMatch: (db, against) => force().workspacesMatch(db, against),
        readWorkspaces: (db, against) => force().readWorkspaces(db, against),
        pruneShadows: (residents) => { inner?.pruneShadows(residents) },
        shadowStats: () => inner === null ? { ...NO_STATS } : inner.shadowStats(),
        chunkMemoStats: () => inner === null ? { ...NO_STATS } : inner.chunkMemoStats(),
        workspaceMemoStats: () => inner === null ? { ...NO_STATS } : inner.workspaceMemoStats(),
        stubsNeedFullPass: (db) => force().stubsNeedFullPass(db),
        unheldChaIds: (db) => force().unheldChaIds(db),
        holdsChaId: (chaId) => inner === null ? true : inner.holdsChaId(chaId),
        netScan: (db, trust) => force().netScan(db, trust),
    }
}
