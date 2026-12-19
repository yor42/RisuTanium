import { isArmed, scheduleArmHash } from './scheduleArmHash'
import type { ScheduleArm } from './scheduleState'

/**
 * The only hash entries for a reminder's arm. A reminder runs no model, so its hash is the shared definition hash with no model
 * input: `SHA-256(canonicalJson({hv:1, item}))`, `item` being the definition without its top-level `paused` and `updatedAt`.
 */
export async function remindArmHash(raw: unknown): Promise<string | null> {
    return await scheduleArmHash(raw)
}

export function remindIsArmed(arm: unknown, hash: string | null): arm is ScheduleArm {
    return isArmed(arm, hash)
}
