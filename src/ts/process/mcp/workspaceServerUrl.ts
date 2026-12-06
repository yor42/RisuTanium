/**
 * The routing URL of a tool offered by a workspace server: `wsmcp:<kind>/<id>/<hash>`, where `<id>` is the server
 * record id and `<hash>` the definition hash (`defHash`) the listing resolved. The hash makes an edited server a
 * different URL, so a call to the old definition cannot reach a client built for the new one. Never throws.
 */
export const WORKSPACE_SERVER_SCHEME = 'wsmcp:'

export type WorkspaceServerKind = 'http' | 'stdio'

export interface WorkspaceServerRef {
    kind: WorkspaceServerKind
    id: string
    hash: string
}

const ID_PATTERN = /^[A-Za-z0-9._-]{1,128}$/
const HASH_PATTERN = /^[0-9a-f]{64}$/

/** Whether the text names the workspace-server scheme, valid or not. */
export function isWorkspaceServerUrl(url: unknown): boolean {
    return typeof url === 'string' && url.startsWith(WORKSPACE_SERVER_SCHEME)
}

/** The parts of a well-formed `wsmcp:` URL, or null for anything else (extra or missing segments, odd characters, a short hash). */
export function parseWorkspaceServerUrl(url: unknown): WorkspaceServerRef | null {
    if (typeof url !== 'string' || !url.startsWith(WORKSPACE_SERVER_SCHEME)) {
        return null
    }
    const parts = url.slice(WORKSPACE_SERVER_SCHEME.length).split('/')
    if (parts.length !== 3) {
        return null
    }
    const [kind, id, hash] = parts
    if ((kind !== 'http' && kind !== 'stdio') || !ID_PATTERN.test(id) || !HASH_PATTERN.test(hash)) {
        return null
    }
    return { kind, id, hash }
}

/** The URL for a server, or null when the id or the hash could not be parsed back. */
export function buildWorkspaceServerUrl(ref: WorkspaceServerRef): string | null {
    const url = `${WORKSPACE_SERVER_SCHEME}${ref.kind}/${ref.id}/${ref.hash}`
    return parseWorkspaceServerUrl(url) === null ? null : url
}
