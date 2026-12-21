/**
 * The job flag of the native `.rtb` restore copy. It is a leaf with no imports so the startup asset sweep can read it live
 * without pulling in the driver: true while a native restore job may exist, cleared only after a `closed` close or proof
 * that the slot is empty.
 */
let jobFlag = false

export function nativeRestoreJobActive(): boolean {
    return jobFlag
}

export function setNativeRestoreJob(on: boolean): void {
    jobFlag = on
}
