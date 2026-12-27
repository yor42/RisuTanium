import { defaultSideBackends, forageConfigOf, type SideBackends } from '../rtb/sideStores'
import type { ForageStoreConfig } from '../rtb/sideStoreConfig'
import type { BaseRead } from './baseRecord'
import { id32ToText } from './objectIds'
import { VECTOR_SIDE } from './pullWriteSet'
import type { SyncSession } from './syncSession'
import { buildSide, isSyncedSide } from './syncSides'
import type { SyncView } from './syncView'

/**
 * Durability of the side stores the browser holds. A write into one can be lost in a power cut or a forced end after it
 * answered, and the old value would then be published as this PC's data.
 *
 *  - An IndexedDB store is made durable by one strict transaction.
 *  - The localStorage store cannot be flushed. A random receipt is stored durably in a small database (the expected one)
 *    and then written to localStorage as its last write. localStorage reaches the disk in write order, so a receipt that
 *    is still there means that the restore before it is there too; a missing one means it may be lost.
 *
 * The search vectors are files and are flushed with the other files.
 */

/** Device-local: in no `.rtb` section and no synced side. */
export const SYNC_MARKS_STORE: ForageStoreConfig = Object.freeze({ name: 'risutanium-sync-marks', storeName: 'marks' })

/** Not under the plugin prefix and not a UI preference, so no backup, restore, sync or plugin clear writes it. */
export const RECEIPT_KEY = 'risutanium.sync.receipt'

/** The one side that lives in localStorage, and the key of the expected receipt in the marks database. */
const RECEIPT_SIDE = 'side.plugin-safe-ls'

/** The sides of `replacing` the browser holds, with the receipt's last: it speaks for the writes before it. */
export function browserSidesOf<T extends { readonly kind: string, readonly ref: string }>(replacing: readonly T[]): T[] {
    const sides = replacing.filter(item => item.kind === 'side' && item.ref !== VECTOR_SIDE)
    return [...sides.filter(item => item.ref !== RECEIPT_SIDE), ...sides.filter(item => item.ref === RECEIPT_SIDE)]
}

async function flushStore(backends: SideBackends, config: ForageStoreConfig): Promise<void> {
    if (backends.flushForage === undefined) {
        throw new Error('this page cannot flush a browser database')
    }
    await backends.flushForage(config)
}

function newReceipt(): string {
    return Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('')
}

/**
 * Arms the receipt over what localStorage holds now. After any failure no expected receipt is left, so that a receipt that
 * could not be written is never taken for a lost write.
 */
async function armReceipt(backends: SideBackends): Promise<boolean> {
    try {
        const receipt = newReceipt()
        await backends.forage(SYNC_MARKS_STORE).setItem(RECEIPT_SIDE, receipt)
        await flushStore(backends, SYNC_MARKS_STORE)
        backends.local().setItem(RECEIPT_KEY, receipt)
        return true
    } catch {
        try {
            await backends.forage(SYNC_MARKS_STORE).removeItem(RECEIPT_SIDE)
        } catch {
            // The next arming overwrites it, and a check that finds it compares the store first.
        }
        return false
    }
}

/**
 * True once what was restored into this store survives a power cut, or its loss will be seen. Never throws. The search
 * vectors are not its business.
 */
export async function settleBrowserSide(backends: SideBackends, id: string): Promise<boolean> {
    if (id === RECEIPT_SIDE) {
        return await armReceipt(backends)
    }
    try {
        const config = isSyncedSide(id) ? forageConfigOf(id) : null
        if (config === null) {
            return false
        }
        await flushStore(backends, config)
        return true
    } catch {
        return false
    }
}

/**
 * Finds a lost restore of the localStorage store. When the expected receipt has no copy in localStorage and the store is
 * not the one the base's root names, it becomes an ordinary held entry, so that it is asked about before anything is
 * uploaded. The expected receipt goes only after that entry is written, or when the store is at the root's value. True when
 * an entry was written; the record must then be read again.
 */
export async function findReverted(
    session: SyncSession,
    deps: { readonly sideBackends?: SideBackends },
    seen: { readonly read: BaseRead, readonly view: Pick<SyncView, 'kept'> },
): Promise<boolean> {
    const record = seen.read.kind === 'ok' ? seen.read.record : null
    const base = record?.base ?? null
    // A pending pull owns its stores.
    if (record === null || base === null || record.pending?.kind === 'pull') {
        return false
    }
    const backends = deps.sideBackends ?? defaultSideBackends
    try {
        const expected = await backends.forage(SYNC_MARKS_STORE).getItem<unknown>(RECEIPT_SIDE)
        // A receipt that is there stays expected: a later cut can still take the writes back.
        if (typeof expected !== 'string' || backends.local().getItem(RECEIPT_KEY) === expected) {
            return false
        }
    } catch {
        return false
    }
    // The base's root, not the pulled sync: a push of this PC since then moved what "synced" means.
    const target = seen.view.kept.find(root => root.snapId === base.snapId && root.status === 'ok')?.body?.side[RECEIPT_SIDE]
    if (target === undefined) {
        return false
    }
    const built = await buildSide(session.kId, RECEIPT_SIDE, backends)
    if (built.status !== 'ok') {
        return false
    }
    let wrote = false
    if (id32ToText(built.oid) !== target && record.heldSides[RECEIPT_SIDE] === undefined) {
        await session.native.heldSide(session.token, RECEIPT_SIDE, { target, at: null })
        wrote = true
    }
    try {
        await backends.forage(SYNC_MARKS_STORE).removeItem(RECEIPT_SIDE)
    } catch {
        // The next Sync judges it again.
    }
    return wrote
}
