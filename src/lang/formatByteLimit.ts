export const BYTES_PER_MB = 1000 * 1000
export const BYTES_PER_GB = 1000 * BYTES_PER_MB

/**
 * A byte limit as whole decimal megabytes, rounded down so a file the message calls larger than the limit really is.
 * Every size string that says "MB" uses this number, so the figure is true for the unit word shown.
 */
export function limitInMegabytes(bytes: number): number {
    return Math.floor(bytes / BYTES_PER_MB)
}

/** A byte limit as decimal MB below 1 GB and as GB from 1 GB up, both rounded down (GB to two decimals). */
export function formatByteLimit(bytes: number): string {
    return bytes >= BYTES_PER_GB ? `${Math.floor(bytes / (BYTES_PER_GB / 100)) / 100} GB` : `${limitInMegabytes(bytes)} MB`
}
