import { sha256 } from '@noble/hashes/sha2.js'
import type { McpServerRecord } from './mcpServerRecord'

/**
 * The hash a workspace stores when it enables a server. It covers what changes how the server runs: the URL or the
 * command, the args in order, the env sorted by name, the user slots (slot, use, header) sorted by slot, and `rev`. It
 * leaves out the name, ids, times, unknown keys, slot values (`key`, `keyWrapped`), `oauth` and the OAuth slots, so an
 * edit of those never marks a workspace's enable as changed. Only strings and arrays go in, so the JSON is canonical.
 */
export function defHash(record: McpServerRecord): string {
    const definition = record.kind === 'http'
        ? record.http?.url ?? null
        : [
            record.stdio?.command ?? null,
            record.stdio?.args ?? [],
            [...(record.stdio?.env ?? [])].sort(compareByName),
        ]
    const slots = (record.secrets ?? [])
        .filter(slot => slot.use !== 'oauth-refresh' && slot.use !== 'oauth-client-secret')
        .map((slot): [string, string, string | null] => [slot.slot, slot.use, slot.header ?? null])
        .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    const text = JSON.stringify(['risu-mcp-def/1', record.kind, definition, slots, record.rev])
    return Array.from(sha256(new TextEncoder().encode(text)), byte => byte.toString(16).padStart(2, '0')).join('')
}

function compareByName(a: [string, string], b: [string, string]): number {
    return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0
}
