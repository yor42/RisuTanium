import type { ByteStore, PageGateOperations, UnitBatchOutcome } from '../../store/contract'
import { StoreDeleteManyError, StoreInvalidKeyError, StoreRegistrationTimeoutError, StoreStaleGenerationError } from '../../store/errors'
import { isStore2Key } from '../../store/keyRules'
import { measureNotesOn } from '../../../drive/importPhaseRing'
import { MEASURE } from '../../../process/memory/measureFlag'
import { store2PutBatchAvailable } from '../../tauriStore2Batch'
import { notePutTiming } from '../putMeasure'
import { COMMIT_KEY, FENCE_KEY } from '../format/keys'
import { Store2BackendError, Store2BackendFailureError, Store2CommitConflictError, Store2FenceConflictError, Store2OverwriteRefusedError, Store2StalePageError, Store2UnknownOutcomeError } from './errors'
import { bytesTokenOf, checkPutUnits, checkRemoveBatch, checkUnitKey, checkUnitKeys, tokenMatches, type CompareToken, type Store2Backend, type Store2Read, type Store2WriteResult, type UnitPutOutcome, type UnitWrite } from './types'

/**
 * The store2 backend on the Tauri byte store (desktop and Android): one file per
 * key, written atomically, with the store2 kinds written durably (`store2/`,
 * `store2-commit`, `store2-fence`). The byte store has no conditional write, so
 * every compare-and-write is a read, a compare and a write under one in-process
 * mutex per store object. That is atomic against every other step of this
 * backend on the same store, which is all a Tauri app with exactly one live page
 * on its data directory needs; it is not atomic against a write that does not
 * come through here. Desktop holds that premise with the single-instance plugin.
 * Android holds it with one `singleTask` activity, with `MainActivity` retiring
 * the WebView that a recreation supersedes, and with the manifest declaring the
 * common configuration changes so they do not recreate the activity. A
 * recreation the manifest cannot declare still leaves the superseded page
 * running until its replacement is installed and it is retired; replies to its
 * IPC requests never reach it, so no chain of its continues to a later step.
 *
 * Compare tokens are byte tokens, compared in full under the mutex.
 *
 * The page-generation gate. The mutex cannot stop a write of a page that died and
 * is still running in the native process: Tauri never cancels a running command.
 * So the factory registers the page through `store.pageGate` and keeps the generation
 * issued, and every top-level write (`store2-commit`, `store2-fence`) and every
 * removal of a `store2/` key or the fence goes through `gate.writeTop` /
 * `gate.removeTop` with it; the native side refuses a stale generation before
 * touching the disk. There is no fallback to the ungated `write`, `delete` or
 * `deleteMany` for those keys: a missing gate, a rejected registration or a
 * registration timeout makes the factory fail. A registration after this one makes
 * this backend stale: its first refused step is a definite failure
 * (`Store2StalePageError`), and every later decisive step fails the same way
 * without being sent. Unit writes and every read stay ungated.
 *
 * Outcomes. The store's own refusal of a key (`StoreInvalidKeyError`) happens
 * before anything is applied and is a definite failure. Any other rejection of a
 * decisive write (a commit key, a fence, a fence delete, a removal) may have
 * come after the file system applied it (a lost reply, a retired page), so it is
 * an unknown outcome and the caller reads back. A unit write that rejects inside
 * `commitOrdinary` is a definite failure of the commit, because the commit key
 * is not written after it.
 *
 * Durability. Every write whose native command reports no flush status resolves
 * `flushed: false`, never `undefined`: a `store2-commit` or `store2-fence` write,
 * and a `putUnit`. (A unit written inside `commitOrdinary` is held to the same rule.)
 * `commitOrdinary` writes the commit key only after every unit write
 * reported `flushed === true`: a commit key must never name a unit whose
 * directory entry may not survive power loss. Unit writes run concurrently, and
 * the commit key is considered only after every write that started has settled.
 * A unit write that rejects, reports `false` or reports nothing stops the step
 * before the commit key, and the commit key is untouched. Units written before
 * the stop remain on disk, named by no commit,
 * so this backend is not atomic across units. The re-flush of an unflushed unit
 * and of the commit key belongs to the protocol layer.
 *
 * Batched puts. `putUnits` exists only when the store offers `writeUnitBatch` and the page's transport batches
 * (`store2PutBatchAvailable`), decided once when the backend is created; a backend without it is exactly the per-unit
 * path above, and `putUnits` never falls back to `putUnit` per key. One call is one hold of the mutex and one native
 * write of up to `PUT_UNITS_MAX` units, which the native side writes in order, never overwriting, and stops at the first
 * unit that is not written and flushed (the Linux/Android held routine instead answers a batch it abandoned before
 * renaming with an error for every unit, carrying the lowest failing unit's cause). An existing file is `Store2OverwriteRefusedError`, as from `putUnit`; a unit the
 * native side failed to check or write, and a rejected call, are `Store2UnknownOutcomeError` (a refused key stays a
 * definite failure). Every one of them stops the batch.
 */

const READ_PARALLELISM = 8
/** A `readUnits` of fewer keys than this stays on the per-key read: one key gains nothing from a batch. */
const MIN_BATCH_KEYS = 2
/** Unit writes of one commit in flight at once: a whole append (three or four units) in parallel, and few base64 payloads at a time on Android. */
const UNIT_WRITE_PARALLELISM = 4
const STORE2_PREFIX = 'store2/'

type UnitOutcome = { status: 'written', flushed: boolean | undefined } | { status: 'failed', error: unknown } | { status: 'skipped' }

const mutexChains = new WeakMap<ByteStore, Promise<void>>()

/** Runs `run` after every earlier step on `store` has finished, and holds the store until it settles. */
async function underMutex<T>(store: ByteStore, run: () => Promise<T>): Promise<T> {
    const previous = mutexChains.get(store) ?? Promise.resolve()
    let release!: () => void
    const mine = new Promise<void>((resolve) => { release = resolve })
    mutexChains.set(store, previous.then(() => mine))
    await previous
    try {
        return await run()
    } finally {
        release()
    }
}

function copyOf(bytes: Uint8Array): Uint8Array {
    return new Uint8Array(bytes)
}

function readOf(bytes: Uint8Array | null): Store2Read {
    return { bytes, token: { kind: 'bytes', bytes: bytes === null ? null : copyOf(bytes) } }
}

/** A step that did nothing: a read, or a refusal before any request was made. */
function failureOf(error: unknown, what: string): Error {
    return error instanceof Store2BackendError ? error : new Store2BackendFailureError(`${what} failed.`, { cause: error })
}

/** The error of a decisive write: refused up front is a failure, anything else may have been applied. */
function writeFailureOf(error: unknown, what: string): Error {
    if (error instanceof Store2BackendError) {
        return error
    }
    if (error instanceof StoreInvalidKeyError) {
        return new Store2BackendFailureError(`${what} was refused.`, { cause: error })
    }
    return new Store2UnknownOutcomeError(`${what} may or may not have been applied.`, { cause: error })
}

/**
 * Builds the backend on `store` and registers the page with its gate, so every
 * decisive step of the returned backend carries the generation issued here.
 * Rejects with a `Store2BackendFailureError` when the store has no gate or the
 * registration fails or times out.
 */
export async function createTauriBackend(store: ByteStore): Promise<Store2Backend> {
    const offered = store.pageGate
    if (offered === undefined) {
        throw new Store2BackendFailureError('The byte store has no page-generation gate; the store2 Tauri backend needs it.')
    }
    const gate: PageGateOperations = offered
    let generation: number
    try {
        generation = await gate.registerPage()
    } catch (error) {
        throw new Store2BackendFailureError(
            error instanceof StoreRegistrationTimeoutError
                ? 'A write of an earlier page still held the storage gate, so this page did not register.'
                : 'The page could not register with the storage gate.',
            { cause: error },
        )
    }
    /** Set by the first refusal for a stale generation; this page is never current again. */
    let stale = false

    function staleError(what: string, cause?: unknown): Store2StalePageError {
        return new Store2StalePageError(`${what} was refused: a newer page owns the store.`, cause === undefined ? undefined : { cause })
    }

    /** Refuses a decisive step before anything is sent once the page is known to be stale. */
    function assertCurrent(what: string): void {
        if (stale) {
            throw staleError(what)
        }
    }

    /** A stale-generation refusal as the backend's definite failure (and the page idles); any other error as it came. */
    function noteStale(error: unknown, what: string): unknown {
        if (error instanceof StoreStaleGenerationError) {
            stale = true
            return staleError(what, error)
        }
        return error
    }

    async function readKey(key: string): Promise<Uint8Array | null> {
        try {
            return (await store.read(key)).bytes
        } catch (error) {
            throw failureOf(error, `Reading ${key}`)
        }
    }

    async function hasKey(key: string): Promise<boolean> {
        try {
            return await store.has(key)
        } catch (error) {
            throw failureOf(error, `Checking ${key}`)
        }
    }

    async function writeKey(key: string, bytes: Uint8Array, report: (error: unknown, what: string) => Error): Promise<Store2WriteResult> {
        const top = key === COMMIT_KEY || key === FENCE_KEY
        if (top) {
            assertCurrent(`Writing ${key}`)
        }
        try {
            const written = top ? await gate.writeTop(generation, key, bytes) : await store.write(key, bytes, 'unconditional')
            // A top-level write that reports no flush status is not known to be durable: the boot re-flush and the exit's
            // marker ordering rely on `true` meaning the native command said so.
            return { flushed: top ? written.flushed === true : written.flushed }
        } catch (error) {
            throw report(top ? noteStale(error, `Writing ${key}`) : error, `Writing ${key}`)
        }
    }

    /**
     * Writes `units` `UNIT_WRITE_PARALLELISM` at a time and resolves only after every write that started has settled.
     * After the first rejection or unflushed report no further write starts; a unit that never started is `skipped`.
     * The outcomes are in unit order, and a unit before the first non-written one has always started.
     * A rejection is a definite failure of the commit, because the commit key is not written after it.
     */
    async function writeUnits(units: readonly UnitWrite[]): Promise<UnitOutcome[]> {
        const outcomes: UnitOutcome[] = units.map(() => ({ status: 'skipped' as const }))
        let next = 0
        let stopped = false
        const worker = async (): Promise<void> => {
            while (!stopped && next < units.length) {
                const index = next++
                try {
                    const written = await writeKey(units[index].key, units[index].bytes, (error, what) => failureOf(error, what))
                    outcomes[index] = { status: 'written', flushed: written.flushed }
                    if (written.flushed !== true) {
                        stopped = true
                    }
                } catch (error) {
                    stopped = true
                    outcomes[index] = { status: 'failed', error }
                }
            }
        }
        await Promise.all(Array.from({ length: Math.min(UNIT_WRITE_PARALLELISM, units.length) }, worker))
        return outcomes
    }

    /** The compare-and-write (or compare-and-delete when `next` is null) of one top-level key, under the mutex. */
    function compareAndSet(key: string, expected: CompareToken, next: Uint8Array | null, conflict: (current: Store2Read) => Error): Promise<Store2WriteResult> {
        bytesTokenOf(expected)
        const owned = next === null ? null : copyOf(next)
        return underMutex(store, async () => {
            assertCurrent(`${owned === null ? 'Deleting' : 'Writing'} ${key}`)
            const current = await readKey(key)
            if (!tokenMatches(expected, current)) {
                throw conflict(readOf(current))
            }
            if (owned !== null) {
                return writeKey(key, owned, writeFailureOf)
            }
            if (current !== null) {
                try {
                    await gate.removeTop(generation, [key])
                } catch (error) {
                    throw writeFailureOf(noteStale(error, `Deleting ${key}`), `Deleting ${key}`)
                }
            }
            return { flushed: undefined }
        })
    }

    /** Whether this backend batches unit puts; read once, so a later change of a knob cannot take `putUnits` away from a caller. */
    const offeredBatch = store.writeUnitBatch
    const batchPuts = offeredBatch !== undefined && store2PutBatchAvailable()

    /** The outcome of one unit from the native answer, with `putUnit`'s error classes. */
    function putOutcomeOf(key: string, reply: UnitBatchOutcome): UnitPutOutcome {
        switch (reply.k) {
            case 'ok':
                return { status: 'written', flushed: reply.flushed === true }
            case 'exists':
                return { status: 'failed', error: new Store2OverwriteRefusedError(key) }
            case 'error':
                return { status: 'failed', error: new Store2UnknownOutcomeError(`Writing ${key} may or may not have been applied.`, { cause: new Error(reply.message) }) }
            case 'skipped':
                return { status: 'skipped' }
        }
    }

    /** One hold of the mutex and one native call for the whole batch; a rejection leaves the outcome of every unit unknown. */
    async function putUnits(units: readonly UnitWrite[]): Promise<UnitPutOutcome[]> {
        checkPutUnits(units)
        const owned = units.map((unit) => ({ key: unit.key, bytes: copyOf(unit.bytes) }))
        if (owned.length === 0) {
            return []
        }
        if (offeredBatch === undefined) {
            throw new Store2BackendFailureError('The byte store does not write units in batches.')
        }
        return underMutex(store, async () => {
            let replies: UnitBatchOutcome[]
            try {
                replies = await offeredBatch.call(store, owned)
            } catch (error) {
                throw writeFailureOf(error, `Writing ${owned.length} units`)
            }
            if (replies.length !== owned.length) {
                throw new Store2UnknownOutcomeError(`Writing ${owned.length} units may or may not have been applied.`)
            }
            return owned.map((unit, index) => putOutcomeOf(unit.key, replies[index]))
        })
    }

    return {
        ...(batchPuts ? { putUnits } : {}),

        async readCommit() {
            return readOf(await readKey(COMMIT_KEY))
        },

        async readFence() {
            return readOf(await readKey(FENCE_KEY))
        },

        casCommit: async (expected, next) => compareAndSet(COMMIT_KEY, expected, next, (current) => new Store2CommitConflictError(current)),

        casFence: async (expected, next) => compareAndSet(FENCE_KEY, expected, next, (current) => new Store2FenceConflictError(current)),

        async readUnits(keys) {
            checkUnitKeys(keys)
            const out = new Map<string, Uint8Array | null>()
            // The batch supplies only the bytes it read whole; every other key is read per key, which alone decides `null` or a failure.
            const rest: string[] = []
            let batched: Map<string, Uint8Array> | null = null
            if (keys.length >= MIN_BATCH_KEYS && store.readUnitBatch !== undefined) {
                try {
                    batched = await store.readUnitBatch(keys)
                } catch {
                    batched = null
                }
            }
            for (const key of keys) {
                const bytes = batched?.get(key)
                if (bytes === undefined) {
                    rest.push(key)
                } else {
                    out.set(key, bytes)
                }
            }
            let next = 0
            const worker = async (): Promise<void> => {
                while (next < rest.length) {
                    const key = rest[next++]
                    out.set(key, await readKey(key))
                }
            }
            await Promise.all(Array.from({ length: Math.min(READ_PARALLELISM, rest.length) }, worker))
            return new Map(keys.map((key) => [key, out.get(key) ?? null]))
        },

        async listStore2() {
            let names: string[]
            try {
                names = await store.list(STORE2_PREFIX)
            } catch (error) {
                throw failureOf(error, 'Listing store2')
            }
            // Only a well-formed unit key under `store2/` is a unit, which also leaves out the three top-level keys.
            return [...new Set(names.filter((name) => isStore2Key(name)))].sort()
        },

        async countPrefix(prefix) {
            try {
                return new Set((await store.list(prefix)).filter((name) => name.startsWith(prefix))).size
            } catch (error) {
                throw failureOf(error, `Counting ${prefix}`)
            }
        },

        async commitOrdinary(expectedCommit, units: readonly UnitWrite[], nextCommit) {
            checkUnitKeys(units.map((unit) => unit.key))
            bytesTokenOf(expectedCommit)
            const owned = units.map((unit) => ({ key: unit.key, bytes: copyOf(unit.bytes) }))
            const ownedCommit = copyOf(nextCommit)
            return underMutex(store, async () => {
                assertCurrent(`Writing ${COMMIT_KEY}`)
                const current = await readKey(COMMIT_KEY)
                if (!tokenMatches(expectedCommit, current)) {
                    throw new Store2CommitConflictError(readOf(current))
                }
                for (const unit of owned) {
                    if (await hasKey(unit.key)) {
                        throw new Store2OverwriteRefusedError(unit.key)
                    }
                }
                // The mutex stays held until every started write has settled, so no other step sees a write still in flight.
                const outcomes = await writeUnits(owned)
                for (const [index, outcome] of outcomes.entries()) {
                    if (outcome.status === 'failed') {
                        throw outcome.error
                    }
                    if (outcome.status === 'written' && outcome.flushed !== true) {
                        throw new Store2BackendFailureError(`The unit ${owned[index].key} was written but its flush ${outcome.flushed === false ? 'failed' : 'was not reported as done'}, so the commit key was not written.`)
                    }
                }
                return writeKey(COMMIT_KEY, ownedCommit, writeFailureOf)
            })
        },

        async putUnit(key, bytes) {
            checkUnitKey(key)
            const owned = copyOf(bytes)
            const meter = MEASURE && measureNotesOn()
            return underMutex(store, async () => {
                const hasStart = meter ? performance.now() : 0
                const exists = await hasKey(key)
                const hasMs = meter ? performance.now() - hasStart : 0
                if (exists) {
                    throw new Store2OverwriteRefusedError(key)
                }
                const writeStart = meter ? performance.now() : 0
                const written = await writeKey(key, owned, writeFailureOf)
                if (meter) {
                    notePutTiming(hasMs, performance.now() - writeStart)
                }
                return { flushed: written.flushed === true }
            })
        },

        async removeBatch(keys, expectedCommit, expectedFence) {
            checkRemoveBatch(keys)
            bytesTokenOf(expectedCommit)
            bytesTokenOf(expectedFence)
            const owned = [...keys]
            return underMutex(store, async () => {
                assertCurrent('Removing units')
                const commit = await readKey(COMMIT_KEY)
                if (!tokenMatches(expectedCommit, commit)) {
                    throw new Store2CommitConflictError(readOf(commit))
                }
                const fence = await readKey(FENCE_KEY)
                if (!tokenMatches(expectedFence, fence)) {
                    throw new Store2FenceConflictError(readOf(fence))
                }
                if (owned.length > 0) {
                    try {
                        await gate.removeTop(generation, owned)
                    } catch (error) {
                        const seen = noteStale(error, 'Removing units')
                        if (seen instanceof Store2StalePageError || error instanceof StoreInvalidKeyError) {
                            // Refused before anything was removed.
                            throw failureOf(seen, 'Removing units')
                        }
                        // A partial removal is reported by the store as its own error; any other rejection may follow an applied removal. Either way some keys may be gone.
                        throw new Store2UnknownOutcomeError(error instanceof StoreDeleteManyError ? 'Some units may or may not have been removed.' : 'Removing units may or may not have been applied.', { cause: error })
                    }
                }
                return { flushed: undefined }
            })
        },
    }
}
