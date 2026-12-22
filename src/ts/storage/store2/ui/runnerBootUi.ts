import type { Store2BootUi, Store2DispatchDeps } from '../bootDispatch'
import type { Store2PeerHandler } from '../saveLoop'
import { requestRunnerReload, setRunnerState } from '../../../process/utility/schedules/runnerPage'

/**
 * The runner page's boot port. Nobody is there to answer, so it shows no screen and answers every question with its
 * refusal; a question whose only answers write never settles. A boot that cannot continue sets the page's state to `blocked` with the reason, for the supervisor to read.
 *
 * Invariants:
 *  - Nothing here writes, resolves a conflict, exports or reloads outside `requestRunnerReload`, whose rule holds a reload
 *    while a run ticket is held.
 *  - A parked page asks no question: `decide` never settles, so the save loop never reaches an export or a reload of its own.
 */

function logRefusal(what: string): void {
    console.info(`runner boot: ${what}`)
}

function createRunnerPeer(): Store2PeerHandler {
    return {
        parkedClean: () => {
            setRunnerState('parked', 'peer-commit')
            requestRunnerReload('idle')
        },
        moduleEdited: (info) => {
            logRefusal(`module edited, held in memory: ${info.moduleId}`)
        },
        moduleNotSaved: (info) => {
            logRefusal(`module not saved: ${info.moduleId}`)
        },
        decide: (prompt) => {
            setRunnerState('parked', prompt.reason)
            requestRunnerReload('idle')
            return new Promise(() => { })
        },
        exportThisTab: async () => 'declined',
        reload: () => requestRunnerReload('idle'),
    }
}

export function createRunnerBootUi(): Store2BootUi {
    function block(reason: string): void {
        setRunnerState('blocked', reason)
    }
    return {
        notice: (notice) => {
            if (notice.name === 'too-new') {
                block('too-new')
            }
        },
        blocked: async (blocked) => {
            block(blocked.reason)
        },
        offerRestoreOrImport: () => {
            block('offer-refused')
            return new Promise(() => { })
        },
        confirmConvert: async () => false,
        declined: () => {
            block('declined')
            return new Promise(() => { })
        },
        confirmConvertWithout: async () => 'decline',
        confirmFromBackup: async () => 'decline',
        confirmIncomplete: async () => false,
        confirmFlaggedOpen: async () => {
            block('flagged-open')
            return 'decline'
        },
        foreignMarker: async () => {
            block('foreign-marker')
            return 'wait'
        },
        recovery: async () => {
            block('recovery')
        },
        peer: createRunnerPeer(),
    }
}

/**
 * The dispatch deps of the runner page. No marker-owner probe (a standing foreign marker is never cleared), no import and
 * `openOnly`, so only an existing store2 profile opens and the save loop never commits.
 */
export function runnerDispatchDeps(): Store2DispatchDeps {
    return {
        ui: createRunnerBootUi(),
        markerOwnerProbe: () => null,
        openOnly: true,
        runner: true,
    }
}
