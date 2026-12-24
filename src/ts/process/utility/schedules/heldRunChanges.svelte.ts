import { language } from 'src/lang'
import { toastHost, type TaskToastContent, type ToastId } from 'src/ts/toast/toastHost.svelte'

/**
 * The failed scheduled runs that changed files and can still be undone, held for one notice that stays (MC-15723). The notice is
 * a single task toast: it never queues, evicts or is evicted by a plain toast, whatever number of runs it lists. Its Review
 * action opens the dialog that lists each run with its own Undo. Closing the notice empties this list only: each run stays
 * undoable in its assistant's Recent folder changes until the journal evicts it. A run is listed at the moment it is reported,
 * so a hidden page holds nothing. This module imports the language table and the toast host only: no platform, undo engine or
 * component, so the Node-run report module can load it without reaching them.
 */

/** The most runs the notice lists; each listed run costs one journal read when the dialog opens. */
export const HELD_RUNS_MAX = 20

export type HeldRun = { run: string, assistantId: string, text: string, name: string }

/** Read by the dialog and the app; changed only by the functions below. */
export const heldRuns = $state<{ runs: HeldRun[], unlisted: number, open: boolean, trigger: HTMLElement | null }>({
    runs: [],
    unlisted: 0,
    open: false,
    trigger: null,
})

const settled = new Set<string>()
let taskId: ToastId | null = null

function contentFor(count: number): TaskToastContent {
    return {
        title: language.scheduledRuns.runsChangedNotice(count),
        line: language.scheduledRuns.runsChangedEnds(count),
        mark: 'stopped',
        fraction: 0,
        determinate: false,
        badge: false,
        phase: 'stays',
        openLabel: language.scheduledRuns.runsChangedReview,
    }
}

function clearAll(): void {
    heldRuns.runs = []
    heldRuns.unlisted = 0
    heldRuns.open = false
    heldRuns.trigger = null
    settled.clear()
    taskId = null
}

/** Posts the one entry, or updates it in place; every count change is announced with where else to undo. */
function sync(): void {
    const content = contentFor(heldRuns.runs.length + heldRuns.unlisted)
    const announce = { text: language.scheduledRuns.runsChangedAnnounce(heldRuns.runs.length + heldRuns.unlisted) }
    if (taskId === null) {
        taskId = toastHost.postTask({
            ...content,
            announce,
            onOpen: () => {
                heldRuns.trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null
                heldRuns.open = true
            },
            onEnd: clearAll,
        })
        return
    }
    toastHost.updateTask(taskId, content, announce)
}

/** Lists a run once; past the bound it is only counted, so the report is complete and the list never reshuffles. */
export function holdRun(held: HeldRun): void {
    if (heldRuns.runs.some((entry) => entry.run === held.run)) {
        return
    }
    if (heldRuns.runs.length >= HELD_RUNS_MAX) {
        heldRuns.unlisted += 1
    } else {
        heldRuns.runs = [...heldRuns.runs, held]
    }
    sync()
}

/** Marks a run whose Undo is over (undone, copies gone or nothing left); its row stays until the dialog closes. */
export function settleHeldRun(run: string): void {
    settled.add(run)
}

/** Closes the dialog, drops the settled runs, and ends the notice when none is left. */
export function closeHeldRuns(): void {
    heldRuns.open = false
    heldRuns.runs = heldRuns.runs.filter((entry) => !settled.has(entry.run))
    settled.clear()
    if (heldRuns.runs.length === 0) {
        const id = taskId
        taskId = null
        heldRuns.unlisted = 0
        if (id !== null) {
            toastHost.endTask(id, { returnFocus: false })
        }
        return
    }
    sync()
}

export function resetHeldRunsForTests(): void {
    clearAll()
}
