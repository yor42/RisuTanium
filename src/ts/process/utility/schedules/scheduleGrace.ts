/**
 * The starting value of the late-start limit (`lateMinutes` in `CAP_RANGES`) in milliseconds: how long after its instant a slot may
 * still be claimed until the user changes it. A leaf with no import.
 */
export const SCHEDULE_GRACE_MS = 15 * 60 * 1000
