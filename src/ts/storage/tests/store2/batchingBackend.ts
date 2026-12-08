import {
    checkPutUnits, Store2OverwriteRefusedError, Store2UnknownOutcomeError,
    type Store2Backend, type Store2WriteResult, type UnitPutOutcome, type UnitWrite,
} from 'src/ts/storage/store2/backend'

/** What a unit write does instead of landing flushed: refuse as existing, fail with an unknown outcome, or land unflushed. */
export type UnitFault = 'exists' | 'error' | 'unflushed'

export interface BatchingFaults {
    /** Faults by unit key; the same fault applies in `putUnit` and `putUnits`. */
    byKey?: ReadonlyMap<string, UnitFault>
    /** Faults by the 1-based ordinal of the unit write attempt across `putUnit` and `putUnits` together. */
    byOrdinal?: ReadonlyMap<number, UnitFault>
}

export interface BatchLogEntry {
    /** `putUnits(n, bytes)`, `putUnit(key)`, `casCommit` or another delegated call name. */
    call: string
    /** The keys written when the call began. */
    written: readonly string[]
}

export interface BatchingBackend {
    backend: Store2Backend
    log: BatchLogEntry[]
    /** Every unit key written, in landing order. */
    writes: string[]
    /** The call names in order. */
    calls(): string[]
    /** The `putUnits` batches in call order: key lists. */
    batches: string[][]
}

/** A later macrotask: an unawaited send or barrier cannot finish ahead of a caller that waits on a timer. */
export function laterMacrotask(): Promise<void> {
    return new Promise<void>(resolve => setTimeout(resolve, 0))
}

/**
 * The inner backend with `putUnits` under its documented contract: caps and keys checked before any write, units written
 * in order, never overwriting, `skipped` after the first unit that is not written and flushed. Every write and every reply
 * lands on a later macrotask. `putUnit` applies the same faults, so a commit over it behaves the same through either call.
 */
export function batchingBackend(inner: Store2Backend, options: { faults?: BatchingFaults, withBatch?: boolean } = {}): BatchingBackend {
    const log: BatchLogEntry[] = []
    const writes: string[] = []
    const batches: string[][] = []
    let ordinal = 0

    function note(call: string): void {
        log.push({ call, written: [...writes] })
    }

    function faultOf(key: string): UnitFault | undefined {
        ordinal++
        return options.faults?.byKey?.get(key) ?? options.faults?.byOrdinal?.get(ordinal)
    }

    /** Applies one unit write; returns the fault that stopped it, if any. */
    async function writeOne(unit: UnitWrite): Promise<{ fault: UnitFault | undefined }> {
        const fault = faultOf(unit.key)
        if (fault === 'exists' || fault === 'error') {
            return { fault }
        }
        await inner.putUnit(unit.key, unit.bytes)
        writes.push(unit.key)
        return { fault }
    }

    const putUnit = async (key: string, bytes: Uint8Array): Promise<Store2WriteResult> => {
        const owned = new Uint8Array(bytes)
        note(`putUnit(${key})`)
        await laterMacrotask()
        const { fault } = await writeOne({ key, bytes: owned })
        if (fault === 'exists') {
            throw new Store2OverwriteRefusedError(key)
        }
        if (fault === 'error') {
            throw new Store2UnknownOutcomeError(`Writing ${key} may or may not have been applied.`)
        }
        await laterMacrotask()
        return fault === 'unflushed' ? { flushed: false } : { flushed: true }
    }

    const putUnits = async (units: readonly UnitWrite[]): Promise<UnitPutOutcome[]> => {
        checkPutUnits(units)
        const owned = units.map(unit => ({ key: unit.key, bytes: new Uint8Array(unit.bytes) }))
        const bytes = owned.reduce((sum, unit) => sum + unit.bytes.byteLength, 0)
        note(`putUnits(${owned.length}, ${bytes})`)
        batches.push(owned.map(unit => unit.key))
        await laterMacrotask()
        const outcomes: UnitPutOutcome[] = []
        let stopped = false
        for (const unit of owned) {
            if (stopped) {
                outcomes.push({ status: 'skipped' })
                continue
            }
            const { fault } = await writeOne(unit)
            if (fault === 'exists') {
                outcomes.push({ status: 'failed', error: new Store2OverwriteRefusedError(unit.key) })
                stopped = true
            } else if (fault === 'error') {
                outcomes.push({ status: 'failed', error: new Store2UnknownOutcomeError(`Writing ${unit.key} may or may not have been applied.`) })
                stopped = true
            } else if (fault === 'unflushed') {
                outcomes.push({ status: 'written', flushed: false })
                stopped = true
            } else {
                outcomes.push({ status: 'written', flushed: true })
            }
        }
        await laterMacrotask()
        return outcomes
    }

    const backend: Store2Backend = {
        ...inner,
        casCommit: (expected, next) => {
            note('casCommit')
            return inner.casCommit(expected, next)
        },
        putUnit,
        ...(options.withBatch === false ? {} : { putUnits }),
    }
    return { backend, log, writes, calls: () => log.map(entry => entry.call), batches }
}
