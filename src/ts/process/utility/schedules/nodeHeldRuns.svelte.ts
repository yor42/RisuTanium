import { untrack } from 'svelte'
import { DBState } from '../../../stores.svelte'
import { nodeRunnerGateOpen } from './nodeRunnerGate'
import { onNodeStateRevision } from './nodeStateRevision'
import { readRunState } from './runCommands'
import { runIdsOfConversation } from './scheduleList'

/**
 * The server-held runs that write into the conversation the Utility screen shows, for its "being written" line and its Stop.
 * The Node viewer cannot see a run the server's runner is executing, so while a conversation with `run` items is followed on a
 * Node page with the attended gate open, this reads those items' ledger entries on each state revision the viewer saw and when
 * the page becomes visible again, and shows the ids whose newest entry is `claimed`. It adds no timer and reads nothing while the
 * page is hidden, the gate is closed or the conversation has no run items. Only reads; Stop is the screen's own.
 *
 * Every read carries a generation: an answer that returns after the followed conversation changed (or after a later read began)
 * is dropped, and a refused or failed read empties the view.
 */

export const nodeHeldRuns = $state<{ shownIds: string[] }>({ shownIds: [] })

let followed: string | null = null
let generation = 0
let teardown: Array<() => void> = []

function pageVisible(): boolean {
    return typeof document === 'undefined' || document.visibilityState === 'visible'
}

function emptyView(): void {
    if (nodeHeldRuns.shownIds.length > 0) {
        nodeHeldRuns.shownIds = []
    }
}

async function refresh(): Promise<void> {
    const mine = ++generation
    const conversationId = followed
    if (conversationId === null || !nodeRunnerGateOpen() || !pageVisible()) {
        emptyView()
        return
    }
    const ids = runIdsOfConversation(DBState.db, conversationId)
    if (ids.length === 0) {
        emptyView()
        return
    }
    let read: Awaited<ReturnType<typeof readRunState>> | null
    try {
        read = await readRunState(ids.map((id) => ({ id, armHash: null })))
    } catch (error) {
        console.error('Scheduled runs: The held runs could not be read:', error)
        read = null
    }
    if (mine !== generation) {
        return
    }
    if (read === null || read.ok === false) {
        emptyView()
        return
    }
    const held = ids.filter((id) => {
        const entry = read.views.get(id)?.entry
        return entry !== undefined && entry !== null && entry !== 'opaque' && entry.state === 'claimed'
    })
    if (held.length !== nodeHeldRuns.shownIds.length || held.some((id, index) => id !== nodeHeldRuns.shownIds[index])) {
        nodeHeldRuns.shownIds = held
    }
}

function stopFollowing(): void {
    for (const stop of teardown) {
        stop()
    }
    teardown = []
}

/** Follows the server-held runs of `conversationId` (null for none); a call with a different id starts a fresh read. */
export function followNodeHeldRuns(conversationId: string | null): void {
    // Called from an effect: its reads of the database must not become the effect's dependencies.
    untrack(() => follow(conversationId))
}

function follow(conversationId: string | null): void {
    stopFollowing()
    followed = conversationId
    if (conversationId === null) {
        generation += 1
        emptyView()
        return
    }
    const onVisible = (): void => {
        if (pageVisible()) {
            void refresh()
        }
    }
    teardown = [onNodeStateRevision(() => { void refresh() })]
    if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', onVisible)
        teardown.push(() => document.removeEventListener('visibilitychange', onVisible))
    }
    emptyView()
    void refresh()
}

/** Forgets the follow and the view between tests. */
export function resetNodeHeldRunsForTests(): void {
    stopFollowing()
    followed = null
    generation += 1
    nodeHeldRuns.shownIds = []
}
