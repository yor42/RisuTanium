/**
 * The names the read tools and the propose tools share for a lorebook entry and a regex script: the comment, else
 * `Unnamed` and a hash of the content. A leaf (only `pickHashRand` is imported), so the app-data text reader and the
 * proposal modules use one definition without a graph cost.
 */
import { pickHashRand } from '../hashRand'

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** The name the lorebook read tool and the propose tools share: the comment, else `Unnamed` and a hash of the content. Null when it cannot be computed. */
export function loreReadName(row: unknown): string | null {
    if (!isRecord(row)) return null
    if (typeof row.comment === 'string' && row.comment !== '') return row.comment
    if (typeof row.content === 'string') return 'Unnamed ' + pickHashRand(5515, row.content)
    return null
}

/** The name of a regex script as the reads and the propose tools address it; null when it cannot be computed. */
export function regexReadName(row: unknown): string | null {
    if (!isRecord(row)) return null
    if (typeof row.comment === 'string' && row.comment !== '') return row.comment
    if (typeof row.in === 'string' && typeof row.out === 'string') return 'Unnamed ' + pickHashRand(5515, row.in + row.out)
    return null
}
