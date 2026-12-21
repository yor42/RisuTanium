/**
 * The scheduled runs the page itself is writing, by the conversation they write into. A run's schedule id lives only in the claim
 * registry's ticket, so the screen cannot ask a `UtilityRun` for it; the runner notes it here once its turn is appended and
 * releases it in the `finally` that ends the run. Runes only, no value imports.
 */

export interface PageRunEntry { token: number, conversationId: string, scheduleId: string }

export const pageRunMirror = $state<{ entries: PageRunEntry[] }>({ entries: [] })

let nextToken = 0

/** Notes a page-run scheduled run on a conversation. Returns its release, which may be called more than once. */
export function notePageRun(conversationId: string, scheduleId: string): () => void {
    nextToken += 1
    const token = nextToken
    pageRunMirror.entries = [...pageRunMirror.entries, { token, conversationId, scheduleId }]
    let released = false
    return () => {
        if (released) {
            return
        }
        released = true
        pageRunMirror.entries = pageRunMirror.entries.filter((entry) => entry.token !== token)
    }
}

/** The distinct schedule ids of the page-run scheduled runs now writing into `conversationId`. */
export function pageRunIdsFor(conversationId: string): string[] {
    const ids = new Set<string>()
    for (const entry of pageRunMirror.entries) {
        if (entry.conversationId === conversationId) {
            ids.add(entry.scheduleId)
        }
    }
    return [...ids]
}

/** Forgets every entry between tests. */
export function resetPageRunMirrorForTests(): void {
    pageRunMirror.entries = []
    nextToken = 0
}
