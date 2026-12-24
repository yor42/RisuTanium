// Counters for the engine path, kept only in measurement builds. They are module memory: never persisted, never sent
// and never logged.
import { MEASURE } from '../../process/memory/measureFlag'
import type { RefusalKind, RefusalStage } from './refusal'

export type RcbsAttempt =
    | { ok: true, out: string }
    | { ok: false, kind: RefusalKind, stage: RefusalStage }

export type RcbsDiagSnapshot = { attempts: number, successes: number, refusals: Record<string, number> }

let attempts = 0
let successes = 0
let refusals: Record<string, number> = {}

export function noteAttempt(record: RcbsAttempt): void {
    if (!MEASURE) {
        return
    }
    attempts++
    if (!('kind' in record)) {
        successes++
        return
    }
    const key = `${record.kind}@${record.stage}`
    refusals[key] = (refusals[key] ?? 0) + 1
}

export function diagSnapshot(): RcbsDiagSnapshot {
    return { attempts, successes, refusals: { ...refusals } }
}

export function resetDiag(): void {
    attempts = 0
    successes = 0
    refusals = {}
}
