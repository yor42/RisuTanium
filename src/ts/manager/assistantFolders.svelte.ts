import { language } from 'src/lang'
import type { FolderCode } from '../process/mcp/folder/folderBackend'
import { FOLDER_RIGHTS, type FolderRight } from '../process/mcp/folder/folderRights'
import { workspacePickRefusal } from '../process/mcp/folder/folderShare'
import {
    FOLDER_AUTO_CREATE_DEFAULT, FOLDER_AUTO_CREATE_MAX, FOLDER_AUTO_CREATE_MIN, grantAlias, grantsAvailable, listFolderGrants,
    type CreateFolderGrantInput, type FolderGrantDuration, type FolderGrantView, type FolderGrantsStore, type GrantSubject,
} from '../process/mcp/folder/folderGrants'

/**
 * The page's one view of the folder grants (D1-4). `folder_grants_list` answers every subject, so one app-wide snapshot serves the
 * assistant section, the chat line and the bind confirm. The snapshot is information for the UI and never authority: every
 * authority call is gated natively, whatever this module holds.
 */

export type FolderGrantsSnapshot =
    | { kind: 'unknown' }
    | { kind: 'unavailable' }
    | { kind: 'failed', code: FolderCode }
    | { kind: 'ready', grants: FolderGrantView[], store: FolderGrantsStore }

class FolderGrantsCache {
    snapshot = $state.raw<FolderGrantsSnapshot>({ kind: 'unknown' })
}

const cache = new FolderGrantsCache()

/** Every call takes the next number; only the newest reply is applied. */
let seq = 0
/** The promise of the newest call issued; a superseded caller waits on it until no newer call is in flight. */
let latest: Promise<void> = Promise.resolve()

export function folderGrantsSnapshot(): FolderGrantsSnapshot {
    return cache.snapshot
}

async function applyList(gen: number): Promise<void> {
    if (!grantsAvailable()) {
        cache.snapshot = { kind: 'unavailable' }
        return
    }
    let next: FolderGrantsSnapshot
    try {
        const result = await listFolderGrants()
        if (result.ok === false) {
            next = result.code === 'folder-unsupported' ? { kind: 'unavailable' } : { kind: 'failed', code: result.code }
        } else {
            next = { kind: 'ready', grants: result.grants, store: result.store }
        }
    } catch {
        next = { kind: 'failed', code: 'io' }
    }
    if (gen === seq) {
        cache.snapshot = next
    }
}

/**
 * Reads the grants again. The previous snapshot stays while the call is pending. The promise settles only once the snapshot
 * holds the reply of a call issued at or after this one, so a caller that was superseded still sees the newest result.
 */
export async function refreshFolderGrants(): Promise<void> {
    const gen = ++seq
    let waiting = applyList(gen)
    latest = waiting
    await waiting
    while (latest !== waiting) {
        waiting = latest
        await waiting
    }
}

/** The rows of one assistant, or null while the snapshot is not `ready`. */
export function assistantFolderGrants(id: string): FolderGrantView[] | null {
    const snapshot = cache.snapshot
    if (snapshot.kind !== 'ready') {
        return null
    }
    return snapshot.grants.filter((grant) => grant.subject.kind === 'assistant' && grant.subject.id === id)
}

export type FolderAccessKnown = 'yes' | 'no' | 'unknown'

/**
 * Whether an assistant holds folder access a chat opens: a row that is not Once. `'no'` first off desktop, so no line of this
 * feature shows where it cannot work; `'unknown'` while the list is not loaded or failed.
 */
export function assistantHoldsFolderAccess(id: string): FolderAccessKnown {
    if (!grantsAvailable()) {
        return 'no'
    }
    const snapshot = cache.snapshot
    if (snapshot.kind === 'unavailable') {
        return 'no'
    }
    if (snapshot.kind !== 'ready') {
        return 'unknown'
    }
    const rows = assistantFolderGrants(id) ?? []
    return rows.some((row) => row.duration !== 'once') ? 'yes' : 'no'
}

export function resetFolderGrantsCacheForTests(): void {
    seq = 0
    latest = Promise.resolve()
    cache.snapshot = { kind: 'unknown' }
}

// ---------------------------------------------------------------------------
// Form
// ---------------------------------------------------------------------------

/** The most bytes of the name the native side accepts. */
export const GRANT_NAME_MAX_BYTES = 128

export type GrantPickResult = { claim: string, canon: string, label: string }

/** The durations the form offers; there is no Once (a Once grant comes only from an in-chat request). */
export type FormDuration = Extract<FolderGrantDuration, 'session' | 'remembered'>

export type GrantForm = {
    subject: GrantSubject
    /** The row a pick of the same folder replaces (same subject and canon), or null for an add. */
    replaces: FolderGrantView | null
    name: string
    rights: readonly FolderRight[]
    duration: FormDuration
    /** Whether new files may be added without asking; sent only with Create in the final rights. Absent is off. */
    autoOn?: boolean
    /** The count per reply as the number field holds it; null or absent for an empty or unreadable field. */
    autoCount?: number | null
}

export type GrantNameRefusal = 'name-too-long' | 'name-control' | 'name-duplicate'

/** What stops a form from being sent: a name the native side would refuse, or a count outside the whole numbers 1 to 50. */
export type GrantFormRefusal = GrantNameRefusal | 'auto-range'

export type GrantFormRequest =
    | { ok: true, input: CreateFolderGrantInput }
    | { ok: false, refusal: GrantFormRefusal }

/** The rights in the native order; a write right keeps Read on (D-07). */
export function withRequiredRead(rights: readonly FolderRight[]): FolderRight[] {
    const writes = rights.some((right) => right === 'create' || right === 'modify' || right === 'move' || right === 'delete')
    return FOLDER_RIGHTS.filter((right) => rights.includes(right) || (writes && right === 'read'))
}

/** The row of `rows` that a pick of `canon` replaces: the native side replaces on the same subject and canon. */
export function replacedRow(canon: string, rows: readonly FolderGrantView[]): FolderGrantView | null {
    return rows.find((row) => row.canon === canon) ?? null
}

/**
 * The create arguments of a form, or the name refusal that sends nothing. `name` is sent only when it is non-empty and differs
 * from the label (MC-15010); the alias a duplicate is judged by is the sent name, else the label, compared ignoring case against
 * every other row of the assistant (MC-15181).
 */
export function grantFormRequest(form: GrantForm, pick: GrantPickResult, rows: readonly FolderGrantView[]): GrantFormRequest {
    const value = form.name.trim()
    const sent = value !== '' && value !== pick.label ? value : undefined
    if (sent !== undefined) {
        if (new TextEncoder().encode(sent).length > GRANT_NAME_MAX_BYTES) {
            return { ok: false, refusal: 'name-too-long' }
        }
        if (/\p{Cc}/u.test(sent)) {
            return { ok: false, refusal: 'name-control' }
        }
    }
    const alias = (sent ?? pick.label).toLowerCase()
    const taken = rows.some((row) => row.id !== form.replaces?.id && grantAlias(row).toLowerCase() === alias)
    if (taken) {
        return { ok: false, refusal: 'name-duplicate' }
    }
    const rights = withRequiredRead(form.rights)
    const input: CreateFolderGrantInput = {
        claim: pick.claim,
        subject: form.subject,
        rights,
        duration: form.duration,
    }
    if (sent !== undefined) {
        input.name = sent
    }
    // The count is sent only for a form that turned it on and still holds Create; a form without Create sends none (MC-12941).
    if (form.autoOn === true && rights.includes('create')) {
        const count = form.autoCount
        if (count === null || count === undefined || !Number.isInteger(count) || count < FOLDER_AUTO_CREATE_MIN || count > FOLDER_AUTO_CREATE_MAX) {
            return { ok: false, refusal: 'auto-range' }
        }
        input.auto = { create: count }
    }
    return { ok: true, input }
}

/** The new-files-per-reply setting a form starts with: the row's for a re-pick, off with the default count for an add. */
export function initialFormAuto(replaces: FolderGrantView | null): { autoOn: boolean, autoCount: number } {
    return replaces?.auto == null ? { autoOn: false, autoCount: FOLDER_AUTO_CREATE_DEFAULT } : { autoOn: true, autoCount: replaces.auto.create }
}

/** The name field a form starts with: the row's alias for a re-pick, the folder's label for an add. */
export function initialFormName(pick: GrantPickResult, replaces: FolderGrantView | null): string {
    return replaces === null ? pick.label : grantAlias(replaces)
}

/** The rights a form starts with: the row's for a re-pick, Discover and Read for an add (MC-15180). */
export function initialFormRights(replaces: FolderGrantView | null): FolderRight[] {
    return replaces === null ? ['discover', 'read'] : FOLDER_RIGHTS.filter((right) => replaces.rights.includes(right))
}

const PICK_CODES: readonly string[] = [
    'drive-root', 'profile-root', 'app-data', 'floor-dir', 'this-pc', 'wsl-folder', 'other-share', 'profile-share', 'unverifiable', 'sync-folder', 'unusable',
]

/** The text of a refused pick or create. A pick-class code reads as the workspace manager's text, with an unnamed share. */
export function grantRefusalText(code: string): string {
    const text = language.utility.manager.folders
    switch (code) {
        case 'claim-gone': return text.claimGone
        case 'not-saved': return text.notSaved
        case 'overlap': return text.overlap
        case 'io': return text.refusedIo
        case 'invalid': return text.refusedInvalid
        case 'folder-unsupported': return text.refusedUnsupported
        case 'grant-expired': return language.utility.workspaces.folderBindRestoring
        default:
            return PICK_CODES.includes(code) ? workspacePickRefusal(code, null, language.utility.workspaces) : text.refusedGeneric
    }
}

export function grantNameRefusalText(refusal: GrantFormRefusal): string {
    const text = language.utility.manager.folders
    switch (refusal) {
        case 'name-too-long': return text.nameTooLong
        case 'name-control': return text.nameControl
        case 'auto-range': return text.autoOutOfRange(FOLDER_AUTO_CREATE_MIN, FOLDER_AUTO_CREATE_MAX)
        default: return text.nameDuplicate
    }
}
