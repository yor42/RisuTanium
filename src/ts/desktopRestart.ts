/**
 * Whether this desktop process was started by a Tauri restart (a backup restore or import, an update) rather than by the
 * user. The native side decides before any webview exists and holds the answer for the process; the page asks once at boot
 * and reads the recorded answer synchronously at the module preset step. Only an exact boolean counts: a rejection (the
 * state is unmanaged), a non-boolean or an answer that has not arrived is 'unknown', which the boot treats as no apply.
 */
import { invoke } from '@tauri-apps/api/core'

type Answer = { state: 'pending' } | { state: 'failed' } | { state: 'answered', restart: boolean }

let answer: Answer = { state: 'pending' }
let asked = false

export function startDesktopRestartQuery(call: (command: string) => Promise<unknown> = invoke): void {
    if (asked) {
        return
    }
    asked = true
    const fail = () => {
        answer = { state: 'failed' }
    }
    try {
        call('launch_was_restart').then((value) => {
            answer = typeof value === 'boolean' ? { state: 'answered', restart: value } : { state: 'failed' }
        }, fail)
    } catch {
        fail()
    }
}

export function desktopRestartSignal(): 'launch' | 'restore' | 'unknown' {
    if (answer.state !== 'answered') {
        return 'unknown'
    }
    return answer.restart ? 'restore' : 'launch'
}

export function resetDesktopRestartForTests(): void {
    answer = { state: 'pending' }
    asked = false
}
