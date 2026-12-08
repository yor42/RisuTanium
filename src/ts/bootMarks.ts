/**
 * Boot phase marks for the measurement build. Every call site is written `if (MEASURE) bootMark('label')`, so the label
 * string literal is folded away with the branch in a build without `VITE_RISU_MEASURE=1`: a production bundle carries
 * no mark label. A mark is a User Timing entry named `risu:boot:<label>` (read from `performance.getEntriesByType('mark')`)
 * whose detail holds the JS heap size when the engine reports one.
 */

/** The prefix every boot mark carries, so a reader separates them from other User Timing entries. */
export const BOOT_MARK_PREFIX = 'risu:boot:'

interface HeapReporting {
    memory?: { usedJSHeapSize?: number }
}

/** Records one mark; call it only under `if (MEASURE)` so a production build holds neither the call nor its label. */
export function bootMark(label: string): void {
    if (typeof performance === 'undefined' || typeof performance.mark !== 'function') {
        return
    }
    const heap = (performance as HeapReporting).memory?.usedJSHeapSize
    performance.mark(BOOT_MARK_PREFIX + label, { detail: { heap: typeof heap === 'number' ? heap : null } })
}
