import type { StoreSideSectionId } from '../rtb/entryNames'
import { encodeSideLine } from '../rtb/sideLines'
import { defaultSideBackends, readSideStore, RtbSideReadError, type SideBackends } from '../rtb/sideStores'
import { RTB_SIDE_TAGS } from '../rtb/sideTags'
import { oidOf } from './objectIds'

/**
 * The synced side stores of the sync folder (#410 S3). Seven stores travel; the UI preferences, the plugin permissions and
 * the connection keys are device-local and are never read here (I10, D5.4). A side body is the `.rtb` side section form:
 * one `encodeSideLine` line per record, records sorted by key as `readSideStore` yields them.
 *
 * A store that cannot be read, whether the probe refuses or a record fails while it is read, has no body. Its value is the
 * fixed sentinel of 32 zero bytes, which no oid can equal in practice; the caller counts it as a permanent state.
 */

/** The kind byte of a side body object in the pack envelope. */
export const KIND_SIDE = 5

export const SYNCED_SIDE_IDS: readonly StoreSideSectionId[] = [
    'side.iris',
    'side.google-search',
    'side.hypa-vector',
    'side.plugin-safe',
    'side.plugin-safe-ls',
    'side.mcp-tool-calls',
    'side.chromemory-vectors',
]

/**
 * The side row version this build writes and reads. A build that adds a synced side gives that side a version above this one:
 * a build that does not know the side then stops, where it would otherwise push roots without it.
 */
export const SIDE_VERSION = 1

/** The stand-in for the oid of an unreadable side: 32 zero bytes. A fresh copy each call. */
export function unreadableSideOid(): Uint8Array {
    return new Uint8Array(32)
}

export type SideBuilt =
    | { readonly status: 'ok', readonly body: Uint8Array, readonly oid: Uint8Array }
    | { readonly status: 'unreadable', readonly oid: Uint8Array }

export function isSyncedSide(id: string): id is StoreSideSectionId {
    return (SYNCED_SIDE_IDS as readonly string[]).includes(id)
}

/** One synced side as its body and oid; any other id is refused before a store is touched. */
export async function buildSide(kId: Uint8Array, id: StoreSideSectionId, backends: SideBackends = defaultSideBackends): Promise<SideBuilt> {
    if (!isSyncedSide(id)) {
        throw new RangeError(`${id} is not a synced side`)
    }
    const input = await readSideStore(id, backends)
    if ('unreadable' in input) {
        return { status: 'unreadable', oid: unreadableSideOid() }
    }
    const lines: Uint8Array[] = []
    let total = 0
    try {
        for await (const record of input.records) {
            const line = encodeSideLine(record.key, record.value, RTB_SIDE_TAGS)
            lines.push(line)
            total += line.length
        }
    } catch (error) {
        if (error instanceof RtbSideReadError) {
            return { status: 'unreadable', oid: unreadableSideOid() }
        }
        throw error
    }
    const body = new Uint8Array(total)
    let at = 0
    for (const line of lines) {
        body.set(line, at)
        at += line.length
    }
    return { status: 'ok', body, oid: oidOf(kId, KIND_SIDE, body) }
}
