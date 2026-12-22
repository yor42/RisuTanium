import type { ByteStore } from 'src/ts/storage/store/contract'
import { isDesktopTransport } from '../../../storage/tauriByteTransport'
import type { ToolLoopState } from '../../request/toolLoop'
import { allowanceKey, endAllowancesFor, endAllowancesOfClass, type AllowanceKey } from '../toolAllowance.svelte'
import type { CapabilityClass } from '../toolCapability'
import type { FolderTierSlot } from '../toolGrants'
import type { FolderBinding, FolderTarget } from './folderApproval'
import { ceilingAllows, FOLDER_DELETE_KEY, FOLDER_TIER_KEY, FOLDER_TIER_URL, folderGrantScope, folderRunnable, folderTierAllowanceKey, isFolderDeleteEpoch } from './folderTier'

/**
 * The device-wide switch that lets a delete in a workspace's real folder or in an assistant's granted folder be allowed for a
 * reply or always. It is off by default and grants nothing by itself: a delete is covered only while the switch is on, a saved
 * row or this reply's permission holds, and the delete has an Undo copy. Each turn-on mints a fresh random epoch that is stored
 * with the switch; a saved delete row carries the epoch it was granted under and covers a delete only while that epoch is the
 * current one, so an "always" from an earlier on-period never covers again, whatever the timing of the turn-offs and turn-ons
 * around it. A leaf module for the gate, the grants store and the settings page; the grants store is loaded on demand only to
 * take the saved rows back, and the folder grants module only to clear the grants' saved delete slots natively at turn-off.
 */

/** The device-local key of the switch. Never in the database, a `.bin` or a `.rtb`. */
export const FOLDER_DELETE_SWITCH_KEY = 'consent/folder-delete-switch.json'

const OFF_BYTES = new TextEncoder().encode(JSON.stringify({ v: 1, on: false }))

/** Set when this page turned the switch off or a restore reset it: the page reads off even if the off could not be saved. */
let heldOff = false
/** Bumped at every off, every turn-on and every read that sees a new epoch: a call that started before it must not be covered or offered after it. */
let generation = 0
/** Bumped at every off or reset made by this page (not by a call that merely read the switch off): a turn-on that began before it does not hold. */
let offs = 0
/** The epoch this page last read or wrote; a different one read later means the switch was turned off and on elsewhere. */
let lastSeenEpoch: string | null = null
/**
 * Every write of the switch file from this page runs one after another on this chain, in the order it was requested, so an off or
 * a reset requested later always writes last. A step never waits on the grants store or on a user answer, so a restore that
 * queues its reset here cannot deadlock with a turn-on.
 */
let chain: Promise<void> = Promise.resolve()

function serialized<T>(step: () => Promise<T>): Promise<T> {
    const result = chain.then(step)
    chain = result.then(() => undefined, () => undefined)
    return result
}

async function getAppStore(): Promise<ByteStore> {
    return (await import('src/ts/storage/store/appStore')).getAppStore()
}

/** The allowance of the delete tier in one workspace: the one a "this reply" answer to a delete holds. */
export function folderDeleteAllowanceKey(workspaceId: string): AllowanceKey {
    return allowanceKey(workspaceId, FOLDER_DELETE_KEY, FOLDER_TIER_URL)
}

/** A fresh epoch: 32 lower-case hex digits from the platform's random source. */
function mintEpoch(): string {
    const bytes = crypto.getRandomValues(new Uint8Array(16))
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

/** The epoch of stored bytes that are exactly `{v:1, on:true, epoch}` with a well-formed epoch, else null: any other value, shape or encoding reads off. */
function epochOf(bytes: Uint8Array): string | null {
    try {
        const data: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
        if (typeof data !== 'object' || data === null || Array.isArray(data)) {
            return null
        }
        const keys = Object.keys(data)
        const { v, on, epoch } = data as { v?: unknown, on?: unknown, epoch?: unknown }
        return keys.length === 3 && v === 1 && on === true && isFolderDeleteEpoch(epoch) ? epoch : null
    } catch {
        return null
    }
}

/**
 * The switch as the byte store holds it now: the epoch of the current turn-on when it is on, else null. Absent, unreadable,
 * malformed, an on without a well-formed epoch, or any other value reads off, and so does a page that turned it off itself. Read
 * fresh at every call; never throws. An epoch other than the one this page saw last ends every delete permission held for a reply,
 * since the switch was turned off and on elsewhere in between.
 */
export async function readFolderDeleteSwitch(): Promise<string | null> {
    if (heldOff) {
        return null
    }
    try {
        const { bytes } = await (await getAppStore()).read(FOLDER_DELETE_SWITCH_KEY)
        const epoch = bytes === null || heldOff ? null : epochOf(bytes)
        if (epoch !== null) {
            if (lastSeenEpoch !== null && lastSeenEpoch !== epoch) {
                endFolderDeleteCover()
            }
            lastSeenEpoch = epoch
        }
        return epoch
    } catch {
        return null
    }
}

/** The count of offs so far; a caller takes it before its first await and compares it again right before it relies on the switch. */
export function folderDeleteSwitchGeneration(): number {
    return generation
}

/** Ends every delete permission held for a reply, in every run, and marks the switch changed for calls already in flight. Synchronous. */
export function endFolderDeleteCover(): void {
    generation++
    endAllowancesOfClass(FOLDER_TIER_URL, FOLDER_DELETE_KEY)
}

/**
 * Ends the "this reply" permissions of one assistant folder grant in every run: its file changes, its deletes, or both when `slot`
 * is absent. Synchronous; the caller runs it right before the native call that removes the grant's saved approval or the grant.
 */
export function endFolderGrantAllowances(grant: string, slot?: FolderTierSlot): void {
    const scope = folderGrantScope(grant)
    if (slot === undefined || slot === FOLDER_TIER_KEY) {
        endAllowancesFor(folderTierAllowanceKey(scope))
    }
    if (slot === undefined || slot === FOLDER_DELETE_KEY) {
        endAllowancesFor(folderDeleteAllowanceKey(scope))
    }
}

/** This page's switch goes off now, before anything is saved: the page reads off until it turns the switch on itself. Synchronous. */
export function noteFolderDeleteSwitchOff(): void {
    heldOff = true
    offs++
    endFolderDeleteCover()
}

async function writeSwitchNow(epoch: string | null): Promise<boolean> {
    try {
        const bytes = epoch === null ? OFF_BYTES : new TextEncoder().encode(JSON.stringify({ v: 1, on: true, epoch }))
        await (await getAppStore()).write(FOLDER_DELETE_SWITCH_KEY, bytes, 'unconditional')
        return true
    } catch (error) {
        console.error('Folder: Failed to save the file delete switch:', error)
        return false
    }
}

/** Takes back the saved delete rows (all of them, or all but those of `exceptEpoch`); false when it could not be done. Never throws. */
async function takeBackDeleteRows(exceptEpoch?: string): Promise<boolean> {
    try {
        const { removeFolderDeleteGrants } = await import('../toolGrants')
        return await removeFolderDeleteGrants(exceptEpoch)
    } catch (error) {
        console.error('Folder: Failed to take back the saved file delete approvals:', error)
        return false
    }
}

/**
 * Clears the saved delete approval of every assistant folder grant natively; true when that was done or the page has no grants
 * (off the desktop app the grants module is never loaded). Never throws.
 */
async function clearGrantDeleteRows(): Promise<boolean> {
    if (!isDesktopTransport()) {
        return true
    }
    try {
        const { clearFolderGrantsDeleteAlways } = await import('./folderGrants')
        const result = await clearFolderGrantsDeleteAlways()
        return result.ok === false ? result.code === 'folder-unsupported' : result.kept
    } catch (error) {
        console.error('Folder: Failed to clear the saved file delete approvals of folder access:', error)
        return false
    }
}

/**
 * Turns the switch on or off from the settings page. Off takes effect at once in memory, ends every delete permission, saves
 * the off, takes the saved delete rows back and clears the saved delete approvals of assistant folder grants; it reports false
 * when the off, the removal or the clear could not be saved. On mints a fresh epoch and queues its write at once, so it never
 * waits for the grants store: an off or a reset requested after it writes later and wins, and one requested before it makes it
 * write nothing. Rows of earlier epochs are then taken back as cleanup; they never cover a delete, so the cleanup's outcome does
 * not change the result. False when the switch could not be saved or an off came first.
 */
export async function setFolderDeleteSwitch(on: boolean): Promise<boolean> {
    if (!on) {
        noteFolderDeleteSwitchOff()
        const saved = await serialized(() => writeSwitchNow(null))
        const removed = await takeBackDeleteRows()
        const cleared = await clearGrantDeleteRows()
        return saved && removed && cleared
    }
    const startedAt = offs
    const epoch = mintEpoch()
    const held = await serialized(async () => {
        if (offs !== startedAt) {
            return false
        }
        if (!(await writeSwitchNow(epoch))) {
            return false
        }
        // An off or a reset requested during the write is queued behind this step and writes the off bytes last.
        if (offs !== startedAt) {
            return false
        }
        heldOff = false
        lastSeenEpoch = epoch
        // Permissions held for a reply under an earlier epoch end with the new turn-on.
        endFolderDeleteCover()
        return true
    })
    if (held) {
        await takeBackDeleteRows(epoch)
    }
    return held
}

/**
 * Writes the switch off into `store` for a restore or an import and tells whether it was on. A store that cannot be read counts
 * as on, since the write replaces it. Throws when the write fails, so the caller can stop with nothing replaced.
 */
export function writeFolderDeleteSwitchOff(store: ByteStore): Promise<boolean> {
    return serialized(async () => {
        let wasOn: boolean
        try {
            const { bytes } = await store.read(FOLDER_DELETE_SWITCH_KEY)
            wasOn = bytes !== null && epochOf(bytes) !== null
        } catch {
            wasOn = true
        }
        await store.write(FOLDER_DELETE_SWITCH_KEY, OFF_BYTES, 'unconditional')
        return wasOn
    })
}

/**
 * Whether a delete may be covered or offered by the delete tier: the workspace's own folder, a call of the delete class (an
 * instruction file is escalated and never covered), an Undo copy kept, and the ceiling's yes. There is no runnable rule: the
 * Undo copy is the condition. The switch and the saved row are asked separately, at the gate. An assistant folder grant is
 * stricter: it also needs a grant that is not Once and holds the delete right, and a runnable file keeps its card.
 */
export function folderDeleteEligible(target: FolderTarget, cap: CapabilityClass, base: CapabilityClass, binding: FolderBinding, toolLoop: ToolLoopState | undefined): boolean {
    if (target.kind === 'grant') {
        return cap === FOLDER_DELETE_KEY
            && base === FOLDER_DELETE_KEY
            && target.entry.duration !== 'once'
            && target.entry.rights.includes('delete')
            && binding.op === 'delete'
            && binding.undo === 'keep'
            && !folderRunnable(binding)
            && ceilingAllows(toolLoop, { cap, url: FOLDER_TIER_URL, ws: folderGrantScope(target.entry.grant) })
    }
    return target.kind === 'root'
        && cap === FOLDER_DELETE_KEY
        && base === FOLDER_DELETE_KEY
        && binding.op === 'delete'
        && binding.undo === 'keep'
        && ceilingAllows(toolLoop, { cap, url: FOLDER_TIER_URL, ws: target.folder.workspaceId })
}

/** Forgets the held-off mark and the count between tests. */
export function resetFolderDeleteSwitchForTests(): void {
    heldOff = false
    generation = 0
    offs = 0
    lastSeenEpoch = null
    chain = Promise.resolve()
}
