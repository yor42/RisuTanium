/**
 * The page's side of a Sync (#410 S7): the deps built over this page's own stores, the pull guard, and `syncOnPage`, the one
 * entry of the app. Page modules are loaded inside the functions, so importing this file touches no page state.
 */
import { closePluginStore, openPluginStore } from '../../plugins/pluginStoreGate'
import type { ByteStore } from '../../storage/store/contract'
import type { FilePlatform } from '../../storage/store/keyRules'
import { beginRestoreRun, type RestoreRun } from '../restoreInProgress'
import { markLandedPage, pageHoldsLandedPull, pullCommitDepsOf, type PullHold } from './pullCommit'
import { pageLegacyInlayIds, type PullDeps, type PullStore } from './syncPull'
import { randomSnapId, type PhoneUpload, type SyncPhase, type SyncWatch } from './syncPush'
import { syncRun, type SyncResult, type SyncRunInput } from './syncRun'

/** What a caller of the page's deps decides for itself; the rest is the same for every caller. */
export interface PageSyncOwn {
    readonly device: { readonly label: string, readonly tag: string }
    readonly writer: string
    readonly flush: PullDeps['flush']
    readonly onLowSpace: NonNullable<PullDeps['onLowSpace']>
    readonly finishLanded: PullDeps['finishLanded']
    /** The questions of a phone's upload. A phone refuses deps without them; a desktop takes none of them. */
    readonly phone?: Pick<PhoneUpload, 'onLostKeys' | 'onLeftOut'>
    readonly watch?: SyncWatch
    /** The question about unsaved edits at the tab hold; the restore's confirm when absent. */
    readonly askUnsaved?: () => Promise<boolean>
    /** Refuse the flip for work in progress without the backup-load message. */
    readonly quietBusy?: boolean
}

const hasWriter = (store: ByteStore): store is PullStore => store.openWriter !== undefined

/** The phone part of the deps, only where the platform has a key vault; the unlock step never goes without its questions. */
async function phoneUploadOf(handlers: PageSyncOwn['phone']): Promise<PhoneUpload | undefined> {
    const { vaultPlatform } = await import('../../connections/keyVaultStore.svelte')
    if (vaultPlatform() === 'none') {
        return undefined
    }
    if (handlers === undefined) {
        throw new Error('A phone needs the questions of its upload.')
    }
    const { folderKeys } = await import('./folderKeys')
    return { keys: folderKeys, onLostKeys: handlers.onLostKeys, onLeftOut: handlers.onLeftOut }
}

/** The deps of a whole pull and push over this page's stores, built from the page's own modules. */
export async function syncPageDeps(own: PageSyncOwn): Promise<PullDeps> {
    const { getAppStore, getAppStoreKind } = await import('../../storage/store/appStore')
    if (await getAppStoreKind() !== 'tauri') {
        throw new Error('A sync folder runs on the desktop app only.')
    }
    const store = await getAppStore()
    if (!hasWriter(store)) {
        throw new Error('The app store has no piece writer.')
    }
    const { getStore2BootSession } = await import('../../storage/store2/bootActive')
    const session = getStore2BootSession()
    if (session === null || session.backend === null) {
        throw new Error('The page has no store2 session.')
    }
    const { listAssetsSized } = await import('../../storage/tauriAssetBatch')
    const { listAppInlayKeys, readAppInlayRecord } = await import('../../process/files/inlayStore')
    const { openInlay } = await import('../inlayBackupExport')
    const { acquireRestoreHold, isRtbBusyAbort, rtbGuardedCommitter } = await import('../rtbRestoreHold')
    const { noteAndSettleAssetWrite } = await import('../../globalApi.svelte')
    const { livePlatform } = await import('../rtbExportSources')
    const platform: FilePlatform = /Windows/.test(navigator.userAgent) ? 'windows' : 'posix'
    const phone = await phoneUploadOf(own.phone)
    return {
        backend: session.backend,
        assets: { listSized: () => listAssetsSized() },
        inlays: {
            ids: async () => (await listAppInlayKeys(store)).ids,
            open: id => openInlay(store, id, false, true),
        },
        flush: own.flush,
        device: { label: own.device.label, platform: livePlatform().platform, tag: own.device.tag },
        writer: own.writer,
        now: () => Date.now(),
        newSnapId: () => randomSnapId(),
        store,
        legacyInlayIds: () => pageLegacyInlayIds(),
        platform,
        noteAndSettle: key => noteAndSettleAssetWrite(key),
        onLowSpace: own.onLowSpace,
        ...pullCommitDepsOf(session),
        acquireHold: busy => acquireRestoreHold(busy, { askUnsaved: own.askUnsaved }),
        guardCommitter: (committer, busy) => rtbGuardedCommitter(committer, busy, { quietBusy: own.quietBusy }),
        isBusyAbort: error => isRtbBusyAbort(error),
        finishLanded: own.finishLanded,
        readInlayBody: async id => (await readAppInlayRecord(store, id))?.body ?? null,
        ...(own.watch === undefined ? {} : { watch: own.watch }),
        ...(phone === undefined ? {} : { phone }),
    }
}

// ---------------------------------------------------------------- the landed page

/** Saves what the page has marked, without a wait dialog: the sync shows its own progress. */
export async function savePageQuietly(): Promise<void> {
    const { saveFirst, SAVE_FIRST_BOUND_MS } = await import('../storeRestore')
    await saveFirst(SAVE_FIRST_BOUND_MS, { quiet: true })
}

/** Takes `dbWriteLock` and the vector hold and never releases them: nothing of this page is written after the call. */
async function keepPageLocked(): Promise<void> {
    const { dbWriteLock } = await import('../../globalApi.svelte')
    const { holdVectorPersist } = await import('../../process/memory/chroMemory/vectorPersist')
    await dbWriteLock.acquire()
    await holdVectorPersist()
}

/**
 * The page's `finishLanded`: the page stays up with its result, so it keeps the lock closed and does not restart. With no
 * hold, this pull wrote outside a commit: the page is marked first, so a failure after it cannot open anything again, then
 * the edits are saved and the locks taken, also when the save fails.
 */
export async function keepLandedPage(hold: PullHold | null): Promise<void> {
    if (hold !== null) {
        await hold.release(true)
        return
    }
    markLandedPage()
    try {
        await savePageQuietly()
    } finally {
        await keepPageLocked()
    }
}

/**
 * For a finish of an old pull that stopped after it began to write: the page is marked as landed. A page that is not clean
 * after its save keeps the lock free, so the save loop goes on trying.
 */
async function endStoppedReplace(): Promise<void> {
    markLandedPage()
    await savePageQuietly()
    const { isSaveClean } = await import('../../globalApi.svelte')
    if (isSaveClean()) {
        await keepPageLocked()
    }
}

// ---------------------------------------------------------------- the pull guard

export interface PullGuard {
    /** Acts on a phase of the run, before the page's own answer to it. */
    phase(phase: SyncPhase): Promise<void>
    /** The run is over; `failed` when it stopped or threw. It never throws, so it cannot replace the run's end. */
    leave(failed: boolean): Promise<void>
}

/**
 * Keeps the plugins' own storage closed and a restore run open while a run may replace this PC's data. A page that holds a
 * landed pull keeps both for its life; every other end opens them again.
 */
export function createPullGuard(): PullGuard {
    let run: RestoreRun | null = null
    /** This run began to replace items of an old pull. */
    let replacing = false

    /** Gives the guard back, or keeps the storage closed for good when the page holds a landed pull. */
    function release(): void {
        if (run === null) {
            return
        }
        const held = run
        run = null
        if (pageHoldsLandedPull()) {
            held.end('committed')
        } else {
            held.end('nothing-replaced')
            openPluginStore()
        }
    }

    return {
        async phase(phase) {
            if (phase === 'pull' || phase === 'store') {
                run ??= beginRestoreRun()
                await closePluginStore()
            } else if (phase === 'replace') {
                replacing = true
            } else if (phase === 'upload') {
                // Nothing pulls after an upload began, so the plugins go on while it runs.
                replacing = false
                release()
            }
        },
        async leave(failed) {
            try {
                if (failed && replacing && !pageHoldsLandedPull()) {
                    await endStoppedReplace()
                }
            } catch (error) {
                console.warn('The page could not be closed after a stopped pull', error)
            }
            replacing = false
            release()
        },
    }
}

/** `syncRun` under the pull guard: the app's only way to a Sync. The page's `watch` is asked after the guard has acted. */
export async function syncOnPage(input: SyncRunInput): Promise<SyncResult> {
    const guard = createPullGuard()
    const page = input.deps.watch
    const watch: SyncWatch = {
        phase: async phase => {
            await guard.phase(phase)
            await page?.phase(phase)
        },
        upload: progress => page?.upload(progress),
    }
    let failed = true
    try {
        const result = await syncRun({ ...input, deps: { ...input.deps, watch } })
        failed = result.kind === 'stopped'
        return result
    } finally {
        await guard.leave(failed)
    }
}
