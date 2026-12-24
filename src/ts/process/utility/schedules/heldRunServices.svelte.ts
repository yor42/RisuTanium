import { language } from 'src/lang'
import { toastHost, type TaskToastContent, type ToastId } from 'src/ts/toast/toastHost.svelte'
import type { ShownExternalMember } from './schedExternal'

/**
 * The scheduled runs that used or were meant to use MCP servers and gave no reply, held for one notice that stays
 * (MC-16195). Its Review action opens the dialog that lists each run. Closing the notice empties this list; the approval log
 * still has the calls. A full report of a run replaces what the log said of it. This module imports the language table and the
 * toast host only, so the Node-run report module can load it without reaching a component.
 */

/** The most runs the notice lists; more are only counted. */
export const HELD_SERVICES_MAX = 20

/** A server the approval log let a run through to; `name` is null when the library no longer holds it. */
export type ServiceLogServer = { name: string | null, tools: string[] }

export type HeldService = { run: string, name: string } & ({ summary: ShownExternalMember } | { log: ServiceLogServer[] })

/** Read by the dialog and the app; changed only by the functions below. */
export const heldServices = $state<{ runs: HeldService[], unlisted: number, open: boolean, trigger: HTMLElement | null }>({
    runs: [],
    unlisted: 0,
    open: false,
    trigger: null,
})

const countedOnly = new Set<string>()
let taskId: ToastId | null = null

function contentFor(count: number): TaskToastContent {
    return {
        title: language.scheduledRuns.servicesNotice(count),
        line: language.scheduledRuns.servicesNoticeLine,
        mark: 'stopped',
        fraction: 0,
        determinate: false,
        badge: false,
        phase: 'stays',
        openLabel: language.scheduledRuns.servicesReview,
    }
}

function clearAll(): void {
    heldServices.runs = []
    heldServices.unlisted = 0
    heldServices.open = false
    heldServices.trigger = null
    countedOnly.clear()
    taskId = null
}

/** Posts the one entry, or updates it in place. */
function sync(): void {
    const content = contentFor(heldServices.runs.length + heldServices.unlisted)
    const announce = { text: content.title }
    if (taskId === null) {
        taskId = toastHost.postTask({
            ...content,
            announce,
            onOpen: () => {
                heldServices.trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null
                heldServices.open = true
            },
            onEnd: clearAll,
        })
        return
    }
    toastHost.updateTask(taskId, content, announce)
}

/** Lists a run once; past the bound it is only counted. */
export function holdServices(held: HeldService): void {
    const at = heldServices.runs.findIndex((entry) => entry.run === held.run)
    if (at >= 0) {
        if ('summary' in held && !('summary' in heldServices.runs[at])) {
            heldServices.runs = heldServices.runs.map((entry, index) => index === at ? held : entry)
        }
        return
    }
    if (countedOnly.has(held.run)) {
        return
    }
    if (heldServices.runs.length >= HELD_SERVICES_MAX) {
        countedOnly.add(held.run)
        heldServices.unlisted += 1
    } else {
        heldServices.runs = [...heldServices.runs, held]
    }
    sync()
}

/** Closes the dialog; the notice stays until it is closed itself. */
export function closeHeldServices(): void {
    heldServices.open = false
}

export function resetHeldServicesForTests(): void {
    clearAll()
}
