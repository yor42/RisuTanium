/**
 * The character the Utility screen was opened from, kept for the screen's life as the target of its app-data runs. The
 * binding only names a target: it never grants a read, so another character and a private card still ask. Session state
 * only; nothing is persisted. Only `runSendWith` reads it, so scheduled, sub-task and compaction runs never see it.
 */
import { listable } from '../mcp/appdata/appDataAdmit'
import { DBState } from '../../stores.svelte'
import type { character } from '../../storage/database.svelte'

const reading = $state<{ chaId: string | null, epoch: number }>({ chaId: null, epoch: 0 })

/** Binds `chaId`, or nothing for null. Every call is a new epoch, even for the same chaId, so a clear then a rebind is told apart. */
export function bindAppDataReading(chaId: string | null): void {
    reading.chaId = chaId
    reading.epoch++
}

export function clearAppDataReading(): void {
    bindAppDataReading(null)
}

export function readingChaId(): string | null {
    return reading.chaId
}

/** Changes whenever the binding is set, cleared or found unresolvable; a run that holds its start epoch loses its target at any change. */
export function readingEpoch(): number {
    return reading.epoch
}

/** The character holding `chaId` now when its slot is listable (not trashed, not a group, the only holder), else null. */
export function appDataTargetOfChaId(chaId: string): character | null {
    const slots = DBState.db.characters ?? []
    const slot = slots.find((candidate) => candidate?.chaId === chaId)
    return listable(slot, slots) ? slot : null
}

/** The bound character now: the slot holding the chaId when it is listable (not trashed, not a group, the only holder), else null. */
export function appDataReadingEntry(): character | null {
    const chaId = reading.chaId
    return chaId === null ? null : appDataTargetOfChaId(chaId)
}
