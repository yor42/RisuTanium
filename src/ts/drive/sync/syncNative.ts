import { invoke } from '@tauri-apps/api/core'

/**
 * The page's side of the sync folder's slot commands (#410, `slots.rs`). The folder rules live
 * in Rust (the marker, the slot classes, the prune guard); this module only carries bytes and
 * ids across. Every failure is a bare code string from Rust, never a path. Nothing calls it
 * from the UI yet.
 */

export type MarkerName = 'absent' | 'ok' | 'newer' | 'damaged'

export interface SlotEntry {
    readonly slotId: string
    readonly created: number
    readonly replaces: string | null
    /** Base64 of the 220 slot bytes. */
    readonly bytes: string
}

export interface SlotsListReply {
    readonly marker: MarkerName
    readonly copies: boolean
    readonly folderId: string | null
    readonly created: number | null
    /** Candidates, newest first; empty unless the marker is ok. */
    readonly slots: readonly SlotEntry[]
    readonly newerPresent: boolean
    readonly damagedPresent: boolean
    readonly tooMany: boolean
}

export type InitBeginState = 'fresh' | 'leftoverData' | 'markerOk' | 'markerNewer' | 'markerDamaged'

export interface InitBeginReply {
    readonly state: InitBeginState
    readonly folderId: string | null
    readonly slotId: string | null
}

export type InitCommitState = 'created' | 'joinExisting' | 'leftoverData' | 'markerNewer' | 'markerDamaged'

export interface PruneReply {
    readonly deleted: readonly string[]
    readonly sizeChanged: readonly string[]
}

/** The commands, injectable so a test drives the page logic against a fake folder. */
export interface SyncNative {
    slotsList(): Promise<SlotsListReply>
    initBegin(): Promise<InitBeginReply>
    initCommit(slot: Uint8Array, folderId: string, slotId: string): Promise<{ readonly state: InitCommitState }>
    slotPublish(slot: Uint8Array): Promise<{ readonly flushed: boolean }>
    slotsPrune(keep: string): Promise<PruneReply>
}

export function toBase64(bytes: Uint8Array): string {
    let text = ''
    for (let i = 0; i < bytes.length; i += 0x8000) {
        text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
    }
    return btoa(text)
}

export function fromBase64(text: string): Uint8Array {
    const raw = atob(text)
    const out = new Uint8Array(raw.length)
    for (let i = 0; i < raw.length; i++) {
        out[i] = raw.charCodeAt(i)
    }
    return out
}

export const tauriSyncNative: SyncNative = {
    slotsList: () => invoke<SlotsListReply>('sync_folder_slots_list'),
    initBegin: () => invoke<InitBeginReply>('sync_folder_init_begin'),
    initCommit: (slot, folderId, slotId) => invoke<{ state: InitCommitState }>('sync_folder_init_commit', { slot: toBase64(slot), folderId, slotId }),
    slotPublish: slot => invoke<{ flushed: boolean }>('sync_folder_slot_publish', { slot: toBase64(slot) }),
    slotsPrune: keep => invoke<PruneReply>('sync_folder_slots_prune', { keep }),
}
