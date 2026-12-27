import { language } from 'src/lang'
import type { ChangeByReason, ModelRefusalReason, SlotInput, UserEdit } from 'src/ts/process/mcp/library/mcpServerModel.svelte'
import { admitServerUrl, type McpServerRecord, type Slot } from 'src/ts/process/mcp/library/mcpServerRecord'
import { isNodeServer, isTauri } from 'src/ts/platform'

/**
 * The pure seam of the server pages: what an editor draft changes against the stored record, the run-time state a row
 * shows, and the text a model refusal maps to. Nothing here reads the database or the vault.
 */

/** A user-typed slot in the editor. `value` is undefined while untouched, `''` for Clear, otherwise the typed secret. */
export interface DraftSlot {
    slot: string
    use: 'header' | 'bearer' | 'env'
    header?: string
    value?: string
}

export interface ServerDraft {
    name: string
    url?: string
    command?: string
    args?: string[]
    env?: [string, string][]
    slots: DraftSlot[]
}

export type EditChange =
    | { reason: 'rename', change: ChangeByReason['rename'] }
    | { reason: 'user-edit', change: UserEdit }
    | null

function sameList(a: readonly string[], b: readonly string[]): boolean {
    return a.length === b.length && a.every((value, index) => value === b[index])
}

function sameEnv(a: readonly [string, string][], b: readonly [string, string][]): boolean {
    return a.length === b.length && a.every(([key, value], index) => key === b[index][0] && value === b[index][1])
}

function userSlotsOf(record: McpServerRecord): Slot[] {
    return (record.secrets ?? []).filter(slot => slot.use !== 'oauth-refresh' && slot.use !== 'oauth-client-secret')
}

function sameSlots(stored: Slot[], draft: DraftSlot[]): boolean {
    return stored.length === draft.length && stored.every((slot, index) => {
        const next = draft[index]
        return slot.slot === next.slot && slot.use === next.use && (slot.header ?? null) === (next.header ?? null)
    })
}

/**
 * The change a draft makes against the stored record, with changed fields only. A change of the name alone is a `rename`;
 * anything else is a `user-edit` that carries the name only when it changed. An untouched secret is absent from
 * `secretValues`; Clear is `''`. No change at all is null.
 */
export function editChange(stored: McpServerRecord, draft: ServerDraft): EditChange {
    const edit: UserEdit = {}
    if (draft.name !== stored.name) {
        edit.name = draft.name
    }
    if (stored.kind === 'http') {
        if (draft.url !== undefined && draft.url !== stored.http?.url) {
            edit.url = draft.url
        }
    } else {
        const current = stored.stdio
        if (draft.command !== undefined && draft.command !== current?.command) {
            edit.command = draft.command
        }
        if (draft.args !== undefined && !sameList(draft.args, current?.args ?? [])) {
            edit.args = [...draft.args]
        }
        if (draft.env !== undefined && !sameEnv(draft.env, current?.env ?? [])) {
            edit.env = draft.env.map(([key, value]): [string, string] => [key, value])
        }
    }
    if (!sameSlots(userSlotsOf(stored), draft.slots)) {
        edit.slots = draft.slots.map((slot): SlotInput => (
            slot.use === 'header' ? { slot: slot.slot, use: slot.use, header: slot.header } : { slot: slot.slot, use: slot.use }
        ))
    }
    const values: Record<string, string> = {}
    for (const slot of draft.slots) {
        if (slot.value !== undefined) {
            values[slot.slot] = slot.value
        }
    }
    if (Object.keys(values).length > 0) {
        edit.secretValues = values
    }
    const keys = Object.keys(edit)
    if (keys.length === 0) {
        return null
    }
    if (keys.length === 1 && edit.name !== undefined) {
        return { reason: 'rename', change: { name: edit.name } }
    }
    return { reason: 'user-edit', change: edit }
}

export type RowRunState = 'desktopOnly' | 'needsSecret' | 'needsLan' | 'needsServerLan' | 'needsConsent' | 'needsSignIn' | 'signedIn' | 'ok'

export interface RunStateContext {
    /** Whether programs run for this page: the desktop app, or a Node page whose server has them on. */
    desktop: boolean
    /** Whether the page's LAN permission or this server's own consent covers the stored URL. */
    lanAllowed: boolean
    /** False once it is known that the user has not confirmed the http host name of the stored URL. Default true. */
    confirmed?: boolean
    /** Whether the live slot holds a key; a key that is only temporarily unavailable still counts as held. */
    hasKey: (slot: Slot) => boolean
    /** Whether this page reaches servers through its own Node server: a private address then waits for the server's operator, not for a permission on this page. Default false. */
    onNodePage?: boolean
}

/** Whether this page reaches MCP servers through its own Node server: programs run there only if that server has them on. */
export function libraryOnNodePage(): boolean {
    return isNodeServer && !isTauri
}

/**
 * The state a server row shows. A program server where programs do not run is `desktopOnly`; a slot with no key is `needsSecret`; a
 * private-address http URL without consent is `needsLan`, or `needsServerLan` on a Node page whose server does not allow
 * private addresses; an http host name the user has not confirmed is `needsConsent`. A record with an `oauth` binding is `needsSignIn` while its refresh
 * slot holds no key and `signedIn` otherwise; a record without one shows neither.
 */
export function rowRunState(record: McpServerRecord, context: RunStateContext): RowRunState {
    if (record.kind === 'stdio' && !context.desktop) {
        return 'desktopOnly'
    }
    const slots = record.secrets ?? []
    if (userSlotsOf(record).some(slot => !context.hasKey(slot))) {
        return 'needsSecret'
    }
    if (record.kind === 'http' && record.http !== undefined && context.confirmed === false) {
        const admission = admitServerUrl(record.http.url, false)
        if (admission.ok === false && admission.reason === 'needs-consent') {
            return 'needsConsent'
        }
    }
    if (record.kind === 'http' && record.http !== undefined && !context.lanAllowed) {
        const admission = admitServerUrl(record.http.url, false)
        if (admission.ok === false && admission.reason === 'needs-lan') {
            return context.onNodePage === true ? 'needsServerLan' : 'needsLan'
        }
    }
    if (record.oauth !== undefined) {
        const refresh = slots.find(slot => slot.use === 'oauth-refresh')
        return refresh === undefined || !context.hasKey(refresh) ? 'needsSignIn' : 'signedIn'
    }
    return 'ok'
}

export type RefusalTextKey = keyof typeof language.utility.servers.refusal | 'failed'

/** The text key of every model refusal; `failed` is the editor's generic line, null shows nothing (the user declined). */
export const REFUSAL_TEXT_KEY: Record<ModelRefusalReason, RefusalTextKey | null> = {
    'restoring': 'restoring',
    'read-only': 'read-only',
    'list-unreadable': 'list-unreadable',
    'not-found': 'not-found',
    'unreadable-entry': 'unreadable-entry',
    'too-many': 'too-many',
    'unpinned': 'failed',
    'unknown-slot': 'failed',
    'invalid': 'failed',
    'changed': 'changed',
    'declined': null,
    'reference-only': 'reference-only',
    'oauth': 'failed',
    'kind': 'failed',
    'name': 'name',
    'url': 'url',
    'not-admitted': 'not-admitted',
    'command': 'command',
    'args': 'args',
    'env': 'env',
    'slots': 'slots',
    'slot-use': 'failed',
    'slot-name': 'slot-name',
    'slot-value': 'slot-value',
    'header': 'header',
    'code-env': 'code-env',
    'other-kind': 'failed',
}

/** The user-facing text of a refusal, or null when nothing should be shown. */
export function refusalText(reason: ModelRefusalReason): string | null {
    const key = REFUSAL_TEXT_KEY[reason]
    if (key === null) {
        return null
    }
    const servers = language.utility.servers
    return key === 'failed' ? servers.editor.failed : servers.refusal[key]
}
