/**
 * The job flag of the native `.bin` export, kept in a module with no imports so the startup asset sweep can read it
 * without loading the export driver and everything the driver pulls in.
 */

let jobFlag = false

/** True while a native export job may exist; read live by the startup asset sweep. */
export function nativeExportJobActive(): boolean {
    return jobFlag
}

export function setNativeExportJob(on: boolean): void {
    jobFlag = on
}
