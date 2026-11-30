// DIAG-1033 (claude/1033-spike only, throwaway, never merges): page glue for the spike probe. Casts to any are
// deliberate in this file.
import { invoke } from '@tauri-apps/api/core'
import { save } from '@tauri-apps/plugin-dialog'
import { backupPickerAccept } from './drive/backuplocal'
import type { OperationOutcome } from './drive/operationEnd'

const RESULTS_KEY = 'diag1033-results'
const LAST_URI_KEY = 'diag1033-lastUri'
const MODE_KEY = 'diag1033-mode'
const SAMPLE_LEN = 4096

const w = window as any

function bridge(): any {
    return w.__risuDiag1033
}

function randomToken(): string {
    const bytes = new Uint8Array(8)
    crypto.getRandomValues(bytes)
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

function toHex(buffer: ArrayBuffer): string {
    return Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, '0')).join('')
}

function appendResult(entry: Record<string, unknown>): void {
    let list: unknown[] = []
    try {
        list = JSON.parse(localStorage.getItem(RESULTS_KEY) ?? '[]')
    } catch {
        list = []
    }
    list.push(entry)
    localStorage.setItem(RESULTS_KEY, JSON.stringify(list))
    w.__risuDiag1033Last = entry
}

function spreadOffsets(size: number): number[] {
    if (size < 32 * 1024) {
        return [0]
    }
    const offsets: number[] = []
    for (let k = 0; k < 7; k++) {
        offsets.push(Math.floor(size / 7) * k)
    }
    offsets.push(size - SAMPLE_LEN)
    return offsets
}

let pickCount = 0

export function diag1033Pick(_deps: unknown, _route: unknown): Promise<{ outcome: OperationOutcome }> {
    return new Promise((resolve) => {
        const settle = () => resolve({ outcome: 'canceled' as OperationOutcome })
        const pick = ++pickCount
        const token = randomToken()
        const t0 = performance.now()
        const input = document.createElement('input')
        input.type = 'file'
        const accept = backupPickerAccept()
        if (accept !== null) {
            input.accept = accept
        }
        input.onchange = async () => {
            const file = input.files?.[0]
            input.remove()
            if (file === undefined) {
                appendResult({ pick, kind: 'cancel', token })
                settle()
                return
            }
            const tChange = performance.now() - t0
            try {
                const taken: string = bridge().take(token)
                const entry: Record<string, unknown> = { pick, kind: 'pick', name: file.name, size: file.size, tChangeMs: tChange }
                if (taken === '') {
                    entry.uri = null
                } else {
                    const info = JSON.parse(taken) as { uri: string; requestCode: number }
                    entry.uri = info.uri
                    entry.requestCode = info.requestCode
                    localStorage.setItem(LAST_URI_KEY, info.uri)
                    const offsets = spreadOffsets(file.size)
                    const t1 = performance.now()
                    const native: any = await invoke('diag1033_sample', { uri: info.uri, offsets, len: SAMPLE_LEN })
                    entry.sampleRoundTripMs = performance.now() - t1
                    entry.openMs = native.openMs
                    entry.nativeSize = native.size
                    let allMatch = native.size === file.size
                    const perOffset: boolean[] = []
                    for (let i = 0; i < offsets.length; i++) {
                        const slice = await file.slice(offsets[i], offsets[i] + SAMPLE_LEN).arrayBuffer()
                        const pageHash = toHex(await crypto.subtle.digest('SHA-256', slice))
                        const match = native.samples[i]?.ok === true && native.samples[i].sha256 === pageHash
                        perOffset.push(match)
                        allMatch = allMatch && match
                    }
                    entry.perOffset = perOffset
                    entry.bytesMatch = allMatch
                }
                appendResult(entry)
            } catch (error) {
                appendResult({ pick, kind: 'error', message: String(error) })
            }
            settle()
        }
        input.addEventListener('cancel', () => {
            input.remove()
            appendResult({ pick, kind: 'cancel', token })
            settle()
        })
        // Arm and click in the same turn, with no await between them.
        bridge().arm(token)
        input.click()
    })
}

async function reopen(): Promise<unknown> {
    const uri = localStorage.getItem(LAST_URI_KEY)
    if (uri === null) {
        const none = { kind: 'reopen', error: 'no stored uri' }
        appendResult(none)
        return none
    }
    const entry: Record<string, unknown> = { kind: 'reopen', uri }
    try {
        const t1 = performance.now()
        const native: any = await invoke('diag1033_sample', { uri, offsets: [0, 4096], len: SAMPLE_LEN })
        entry.sampleRoundTripMs = performance.now() - t1
        entry.openMs = native.openMs
        entry.nativeSize = native.size
        entry.samples = native.samples
    } catch (error) {
        entry.error = String(error)
    }
    appendResult(entry)
    return entry
}

w.__risuDiag1033Reopen = reopen
w.__risuDiag1033Events = () => JSON.parse(bridge().events(0))
w.__risuDiag1033SavePick = async () => {
    try {
        const result = await save({ defaultPath: 'diag1033-save-probe.bin' })
        return { result }
    } catch (error) {
        return { error: String(error) }
    }
}
if (localStorage.getItem(MODE_KEY) === '1') {
    w.__risuDiag1033Mode = true
}

// Starts the real Load Backup route (diag mode off) from a CDP evaluation that carries a user gesture.
w.__risuDiag1033RealPick = async () => {
    const { loadBackupFromPicker } = await import("./drive/backupRouter")
    return await loadBackupFromPicker()
}
