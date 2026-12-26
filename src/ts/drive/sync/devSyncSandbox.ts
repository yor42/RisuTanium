import { withBusy } from '../../process/memory/busyActions'
import type { ByteStore } from '../../storage/store/contract'
import type { FilePlatform } from '../../storage/store/keyRules'
import { pullCommitDepsOf } from './pullCommit'
import { pullRecover, type RecoverResult } from './pullRecovery'
import { readBase } from './baseRecord'
import { pageLegacyInlayIds, pullRun, type PullDeps, type PullResult, type PullStore } from './syncPull'
import type { SyncAnswer } from './syncAsk'
import { syncRun, type SyncResult } from './syncRun'
import { pushSnapshot, randomSnapId, type PushResult } from './syncPush'
import { tauriSyncNative, tauriSyncSessionNative, type CleanApplyReply, type CleanItem, type CleanListReply } from './syncNative'
import { syncCleanApply, syncCleanList, type CleanResult } from './syncClean'
import { syncCheck, type CheckResult, type SyncCheckInput } from './syncCheck'
import { withSyncSession } from './syncSession'
import { readView } from './syncView'

/**
 * The PC sandbox entry of the sync folder (#410 S4b, rows D2, D3 and D11): `window.__risuSyncSandbox` drives a whole Sync and its
 * answers, a pull, a push, the recovery of an interrupted pull, the clean-up and Check and repair on a developer's PC, so a
 * person or a CDP script can time and break them.
 *
 * It exists only for a development build on the desktop app (`import.meta.env.DEV` and Tauri) and has no production caller:
 * nothing imports it statically, and a dev session loads it with `await import('/src/ts/drive/sync/devSyncSandbox.ts')` and
 * calls `installSyncSandbox()`. It only ever works on what the running profile holds, which for these rows is a synthetic
 * profile whose sync folder is a folder made for the row; every root it makes names the device `Sandbox PC`, so a stray root
 * is recognisable. Page modules are loaded inside the functions, so importing this file for its types touches no page state.
 */

export interface SyncSandbox {
    /** The ok roots of the folder, newest first by the view's order: the snapshot ids a pull can take. */
    roots(password: string): Promise<readonly string[]>
    pull(password: string, snapId: string): Promise<PullResult>
    recover(password: string): Promise<RecoverResult>
    push(password: string): Promise<PushResult>
    /** One Sync; `answer` answers the question an earlier run returned, built from its `fingerprint`. `did.sweep` says what it cleaned. */
    sync(password: string, answer?: SyncAnswer): Promise<SyncResult>
    /** What the clean-up offers now. */
    cleanList(password: string): Promise<CleanResult<CleanListReply>>
    /** Acts on `items`, listed items unchanged. */
    cleanApply(password: string, items: readonly CleanItem[]): Promise<CleanResult<CleanApplyReply>>
    /** Check and repair; `onProgress` answering `cancel` stops it between steps. */
    check(password: string, onProgress?: SyncCheckInput['onProgress']): Promise<CheckResult>
}

const DEVICE_LABEL = 'Sandbox PC'

const hasWriter = (store: ByteStore): store is PullStore => store.openWriter !== undefined

const bytesOf = (password: string): Uint8Array => new TextEncoder().encode(password)

function deviceTag(): string {
    return Array.from(crypto.getRandomValues(new Uint8Array(4)), byte => byte.toString(16).padStart(2, '0')).join('')
}

/** The deps of a whole pull and push over this page's stores, built from the page's own modules. */
async function pageDeps(): Promise<PullDeps> {
    const { getAppStore, getAppStoreKind } = await import('../../storage/store/appStore')
    if (await getAppStoreKind() !== 'tauri') {
        throw new Error('The sync sandbox runs on the desktop app only.')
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
    const { saveFirst, SAVE_FIRST_BOUND_MS } = await import('../storeRestore')
    const { reloadAfterRestore } = await import('../restoreReload')
    const { markAppInitiatedReload } = await import('../../reloadGuard')
    const { noteAndSettleAssetWrite } = await import('../../globalApi.svelte')
    const { livePlatform } = await import('../rtbExportSources')
    const platform: FilePlatform = /Windows/.test(navigator.userAgent) ? 'windows' : 'posix'
    const device = { label: DEVICE_LABEL, platform: livePlatform().platform, tag: deviceTag() }
    return {
        backend: session.backend,
        assets: { listSized: () => listAssetsSized() },
        inlays: {
            ids: async () => (await listAppInlayKeys(store)).ids,
            open: id => openInlay(store, id, false, true),
        },
        flush: () => saveFirst(SAVE_FIRST_BOUND_MS),
        device,
        writer: 'sandbox',
        now: () => Date.now(),
        newSnapId: () => randomSnapId(),
        store,
        legacyInlayIds: () => pageLegacyInlayIds(),
        platform,
        noteAndSettle: key => noteAndSettleAssetWrite(key),
        onLowSpace: async () => 'cancel',
        ...pullCommitDepsOf(session),
        acquireHold: busy => acquireRestoreHold(busy),
        guardCommitter: (committer, busy) => rtbGuardedCommitter(committer, busy),
        isBusyAbort: error => isRtbBusyAbort(error),
        finishLanded: async hold => {
            await hold?.release(true)
            markAppInitiatedReload()
            await reloadAfterRestore()
        },
        readInlayBody: async id => (await readAppInlayRecord(store, id))?.body ?? null,
    }
}

export const syncSandbox: SyncSandbox = {
    async roots(password) {
        const opened = await withSyncSession(tauriSyncNative, tauriSyncSessionNative, bytesOf(password), async session => {
            const view = await readView({ native: session.native, token: session.token, folderId: session.folderId, verifyFailed: [] })
            return view.roots.filter(root => root.status === 'ok').map(root => root.snapId)
        })
        if (opened.kind !== 'ok') {
            throw new Error(`The folder did not open: ${opened.result.kind}`)
        }
        return opened.value
    },
    async pull(password, snapId) {
        return await pullRun({ slots: tauriSyncNative, session: tauriSyncSessionNative, password: bytesOf(password), deps: await pageDeps(), snapId })
    },
    async recover(password) {
        const deps = await pageDeps()
        return await withBusy('sync', async busy => {
            const opened = await withSyncSession(tauriSyncNative, tauriSyncSessionNative, bytesOf(password), async session => {
                // A recovery edits the record, which is refused unless a view was read first.
                const read = await readBase(session.native, session.token)
                const view = await readView({
                    native: session.native, token: session.token, folderId: session.folderId,
                    verifyFailed: read.kind === 'ok' ? read.record.verifyFailed : [],
                })
                return await pullRecover({ session, deps, busy, view, targetValid: () => true })
            })
            if (opened.kind !== 'ok') {
                throw new Error(`The folder did not open: ${opened.result.kind}`)
            }
            return opened.value
        })
    },
    async push(password) {
        return await pushSnapshot({ slots: tauriSyncNative, session: tauriSyncSessionNative, password: bytesOf(password), deps: await pageDeps() })
    },
    async sync(password, answer) {
        return await syncRun({
            slots: tauriSyncNative, session: tauriSyncSessionNative, password: bytesOf(password), deps: await pageDeps(),
            ...(answer === undefined ? {} : { answer }),
        })
    },
    async cleanList(password) {
        return await syncCleanList({ slots: tauriSyncNative, session: tauriSyncSessionNative, password: bytesOf(password) })
    },
    async cleanApply(password, items) {
        return await syncCleanApply({ slots: tauriSyncNative, session: tauriSyncSessionNative, password: bytesOf(password) }, items)
    },
    async check(password, onProgress) {
        return await syncCheck({
            slots: tauriSyncNative, session: tauriSyncSessionNative, password: bytesOf(password), deps: await pageDeps(),
            ...(onProgress === undefined ? {} : { onProgress }),
        })
    },
}

/** Puts the sandbox on `window` of a development build on the desktop app; answers whether it did. */
export async function installSyncSandbox(): Promise<boolean> {
    if (!import.meta.env.DEV) {
        return false
    }
    const { isTauri } = await import('../../platform')
    if (!isTauri) {
        return false
    }
    ;(window as Window & { __risuSyncSandbox?: SyncSandbox }).__risuSyncSandbox = syncSandbox
    return true
}
