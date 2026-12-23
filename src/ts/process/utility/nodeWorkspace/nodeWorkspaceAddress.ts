/**
 * The one place that produces and parses the strings that name a Node assistant workspace. A scope key (`assistant:<uuid>`)
 * is the run-scope workspace id and the journal's `ws`; a canon (`node-workspace:<uuid>`) is the root a folder call addresses.
 * The id is a lowercase UUID, the same shape the server accepts.
 */

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const SCOPE_PREFIX = 'assistant:'
const CANON_PREFIX = 'node-workspace:'

function idAfter(prefix: string, value: unknown): string | null {
    if (typeof value !== 'string' || !value.startsWith(prefix)) {
        return null
    }
    const id = value.slice(prefix.length)
    return ID.test(id) ? id : null
}

/** The scope key of an assistant; null when `assistantId` is not a lowercase UUID. */
export function nodeWorkspaceScopeKey(assistantId: string): string | null {
    return ID.test(assistantId) ? `${SCOPE_PREFIX}${assistantId}` : null
}

/** The assistant id of a scope key, or null for any other string. */
export function parseNodeWorkspaceScope(scope: unknown): string | null {
    return idAfter(SCOPE_PREFIX, scope)
}

/** The canon (folder root address) of an assistant; null when `assistantId` is not a lowercase UUID. */
export function nodeWorkspaceCanon(assistantId: string): string | null {
    return ID.test(assistantId) ? `${CANON_PREFIX}${assistantId}` : null
}

/** The assistant id of a canon, or null for any other string (a desktop path, a handle, an uppercase id). */
export function parseNodeWorkspaceCanon(canon: unknown): string | null {
    return idAfter(CANON_PREFIX, canon)
}

/**
 * Whether the tier row ("always" answers) is open for a workspace scope. False exactly for an assistant scope: its row
 * stays closed until the Node tier lands, so a row written by a later build is never honoured.
 */
export function nodeTierOpen(ws: string): boolean {
    return parseNodeWorkspaceScope(ws) === null
}
