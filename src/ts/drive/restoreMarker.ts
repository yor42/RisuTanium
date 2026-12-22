/**
 * The interrupted-restore marker (#2595, #2597): one presence-only key that tells the next app start that a `.rtb` or `.bin`
 * restore began copying in a process that reached no end of that run.
 *
 * Contract (it is on the exact key, `RESTORE_INTERRUPTED_KEY`, and is permanent from this build on, MC-350):
 * - Presence means one thing: "show `nativeImportReattachDone` once at the next writable app start, then delete the key".
 *   The bytes are a fixed ASCII constant that no reader looks at; any bytes count as present, as `restart_marker.rs` treats
 *   its marker. The key holds no name, link, key, count, time or base.
 * - The contract is on the exact key, not on its directory. Kind-specific or payload data goes in a new key; this key never
 *   gains bytes with meaning.
 * - Losing the key at any time is harmless: the next start shows no notice. `derived/` holds rebuildable caches, so a later
 *   cache wipe that removes it is an accepted outcome.
 * - No exporter or sweep may list a prefix that covers the key: the key never enters a `.bin`, a `.rtb` or an export staging.
 *
 * Policy difference from the plugin-boot sibling (`pluginBootGuard.ts`): that record has a payload a newer build needs, so a
 * newer record is kept untouched. This key has no payload, so a reader deletes it whatever its bytes.
 *
 * Ownership: a run that set the key (`markRestoreStarted`) is its owner, recorded as the run's `BusyHandle`, and only the owner
 * deletes it (`markRestoreEnded`), at every end the person was already told about. A run refused before its set is not an
 * owner. The reattach follower deletes an adopted marker only after it showed the text (`clearAdoptedRestoreMarker`), and
 * only while no live owner exists. The boot check never deletes while a live owner exists. Followers are adopters, not owners.
 *
 * Every write and delete is a link of one promise chain, run one at a time in the order requested, and every link is bounded
 * by `MARKER_WAIT_MS`, so a stuck store cannot hang a restore before its first write. The boot read is not a link: it runs
 * outside the chain, bounded by the same wait, so a restore's set never queues behind it. Nothing here rejects. A failed set
 * never stops a restore (MC-14757). Only the Tauri app writes the marker (MC-14758); the Node server does no marker I/O.
 */
import { language } from 'src/lang'
import { queueNotice } from '../alertPrompts'
import type { BusyHandle } from '../process/memory/busyActions'
import { getPageStorageMode } from '../storage/pageStorageMode'
import { getAppStore, getAppStoreKind } from '../storage/store/appStore'

export const RESTORE_INTERRUPTED_KEY = 'derived/restore-interrupted/restore.flag'

/** The longest a link of the chain, or the boot read, waits for the store. */
export const MARKER_WAIT_MS = 3_000

/** What a native job slot looked like at the boot check; only `none` and `closed` leave the marker to the boot check. */
export type SlotDecision = 'none' | 'closed' | 'following' | 'status-failed'

const MARKER_BYTES = new TextEncoder().encode('restore-interrupted')

let chain: Promise<void> = Promise.resolve()
/** The busy handle of the run that set the marker and has not ended; null when no run owns it. */
let owner: BusyHandle | null = null

/** Runs `work`, or gives up after `MARKER_WAIT_MS` with `fallback`; never rejects. */
async function bounded<T>(work: () => Promise<T>, fallback: T): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback), MARKER_WAIT_MS)
    })
    try {
        return await Promise.race([work().catch((error: unknown) => {
            console.error(error)
            return fallback
        }), timeout])
    } finally {
        clearTimeout(timer)
    }
}

function enqueue<T>(work: () => Promise<T>, fallback: T): Promise<T> {
    const link = chain.then(() => bounded(work, fallback))
    chain = link.then(() => undefined)
    return link
}

async function tauriStore(): Promise<Awaited<ReturnType<typeof getAppStore>> | null> {
    if (await getAppStoreKind() !== 'tauri') {
        return null
    }
    return getAppStore()
}

/**
 * Sets the marker and makes `busy` its owner. Call it after every refusal of the run and before its first asset write.
 * Resolves once the key is written, or when the write failed or timed out: the run is then a non-owner and proceeds.
 */
export async function markRestoreStarted(busy: BusyHandle): Promise<void> {
    await enqueue(async () => {
        const store = await tauriStore()
        if (store === null) {
            return
        }
        await store.write(RESTORE_INTERRUPTED_KEY, MARKER_BYTES, 'unconditional')
        // Recorded inside the link, not after an await in the caller, so a later link sees the owner of an earlier set.
        owner = busy
    }, undefined)
}

/** Deletes the marker when `busy` is its live owner, then ends the ownership. A missing key counts as success. */
export async function markRestoreEnded(busy: BusyHandle): Promise<void> {
    await enqueue(async () => {
        if (owner !== busy) {
            return
        }
        try {
            const store = await tauriStore()
            if (store !== null) {
                await store.delete(RESTORE_INTERRUPTED_KEY, 'unconditional')
            }
        } finally {
            if (owner === busy) {
                owner = null
            }
        }
    }, undefined)
}

/** The follower's delete of an adopted marker, after it showed the text; nothing happens while a live owner exists. */
export async function clearAdoptedRestoreMarker(): Promise<void> {
    await enqueue(async () => {
        if (owner !== null) {
            return
        }
        const store = await tauriStore()
        if (store !== null) {
            await store.delete(RESTORE_INTERRUPTED_KEY, 'unconditional')
        }
    }, undefined)
}

type MarkerRead = 'skip' | 'failed' | 'absent' | 'present'

async function readMarker(): Promise<MarkerRead> {
    const store = await tauriStore()
    if (store === null) {
        return 'skip'
    }
    return (await store.read(RESTORE_INTERRUPTED_KEY)).bytes === null ? 'absent' : 'present'
}

/**
 * The boot check: shows the interrupted text once and deletes the marker when it is present, the page is writable and every
 * native slot decision is `none` or `closed`. A `following` slot's follower owns the text and the clear; a `status-failed`
 * slot keeps the marker. A read that fails or times out shows nothing and deletes nothing. Never rejects.
 */
export async function restoreInterruptedAtBoot(slots: readonly SlotDecision[]): Promise<void> {
    try {
        if (getPageStorageMode().kind !== 'store2') {
            return
        }
        if (slots.some((slot) => slot !== 'none' && slot !== 'closed')) {
            return
        }
        const read = await bounded<MarkerRead>(readMarker, 'failed')
        if (read !== 'present' || owner !== null) {
            return
        }
        queueNotice(language.nativeImportReattachDone)
        await enqueue(async () => {
            if (owner !== null) {
                return
            }
            const store = await tauriStore()
            if (store !== null) {
                await store.delete(RESTORE_INTERRUPTED_KEY, 'unconditional')
            }
        }, undefined)
    } catch (error) {
        console.error(error)
    }
}
