import { type as osType } from '@tauri-apps/plugin-os'

/**
 * The end of a Tauri file-system failure: the operating system's own number after a
 * localized message, as `tauriByteTransport.ts` and `tauriAtomicWrite.ts` already read it.
 * Only the number is read, never the text.
 */
const OS_ERROR_SUFFIX = /\(os error (\d+)\)\s*$/

/**
 * The disk-full numbers per operating-system family. The sets are not merged because a
 * number means something else elsewhere: 39 is ENOTEMPTY on Linux, 69 is ESRMNT on Linux,
 * 122 is ERROR_INSUFFICIENT_BUFFER on Windows and 28 is ERROR_OUT_OF_PAPER on Windows.
 * A family not listed has no disk-full number.
 */
const DISK_FULL_NUMBERS: Readonly<Record<string, readonly number[]>> = {
    // ENOSPC, EDQUOT
    android: [28, 122],
    linux: [28, 122],
    // ENOSPC, EDQUOT
    macos: [28, 69],
    ios: [28, 69],
    // ERROR_DISK_FULL, ERROR_HANDLE_DISK_FULL, ERROR_DISK_QUOTA_EXCEEDED
    windows: [112, 39, 1295],
}

function errorText(error: unknown): string {
    return String((error as { message?: unknown } | null | undefined)?.message ?? error)
}

function numberOf(error: unknown): number | null {
    const match = OS_ERROR_SUFFIX.exec(errorText(error))
    return match === null ? null : Number(match[1])
}

/**
 * Whether `error`, or the direct cause it wraps, ends in a disk-full number of `family`
 * (the `type()` of the operating-system plugin). Pure: the family is a parameter.
 */
export function isDiskFullFor(family: string, error: unknown): boolean {
    const numbers = Object.prototype.hasOwnProperty.call(DISK_FULL_NUMBERS, family) ? DISK_FULL_NUMBERS[family] : undefined
    if (numbers === undefined) {
        return false
    }
    const own = numberOf(error)
    if (own !== null) {
        return numbers.includes(own)
    }
    const cause = error instanceof Error ? numberOf(error.cause) : null
    return cause !== null && numbers.includes(cause)
}

/**
 * Whether a failed write of the app's own files ran out of device storage, on the
 * family this page runs on. A page with no operating-system plugin (the web build, the
 * Node server page) is never a match.
 */
export function isAppStorageFull(error: unknown): boolean {
    let family: string
    try {
        family = osType()
    } catch {
        return false
    }
    return isDiskFullFor(family, error)
}
