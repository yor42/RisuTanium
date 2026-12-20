/**
 * How long after its instant a slot may still be claimed. A leaf with no import, so the runner, the state-file port and the
 * native port share one value. The host keeps the same 15 minutes.
 */
export const SCHEDULE_GRACE_MS = 15 * 60 * 1000
