import { decodeFrame, readUnit, UNIT_TYPE, type ContentBody, type Manifest } from '../../storage/store2/format'
import { vaultCarriers } from '../../process/mcp/library/mcpServerRecord'
import type { ConnectionHolder } from '../../connections/connections'
import type { BaseInfoSummary } from './baseRecord'
import { assetBucketOf, inlayBucketOf, KIND_BUCKET, parseBucketBody } from './buckets'
import { id32FromText } from './objectIds'
import { KIND_LEAF, KIND_PARENT, type LostKey } from './portable'
import { KIND_OMITTED_LIST, parseOmittedList, type OmittedItem, type RootBody } from './snapshotRoot'
import type { Run } from './syncPush'
import { tipsOf } from './tips'
import type { SyncView } from './syncView'

/**
 * What a phone's upload would take away from the syncs it replaces, which is what its two questions name. Anything that
 * cannot be read counts as not known, and what is not known is asked about. A read here compares what a sync holds; no key
 * value is ever taken from one.
 */

type Reader = Pick<Run, 'native' | 'token'>

type Holder = ConnectionHolder & { utilityMcpServers?: unknown }

/** The plaintext of an object of the folder, or null when it cannot be read as `kind`. Reads are cached by oid. */
async function plainIn(run: Reader, cache: Map<string, Uint8Array | null>, oidText: string, kind: number): Promise<Uint8Array | null> {
    const held = cache.get(oidText)
    if (held !== undefined) {
        return held
    }
    const oid = id32FromText(oidText)
    const [read] = oid === null ? [] : await run.native.readObjects(run.token, [oid])
    const plain = read !== undefined && read.status === 'ok' && read.kind === kind ? read.plain : null
    cache.set(oidText, plain)
    return plain
}

const DECODER = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

/** The settings unit a sync's manifest names, or null. A portable manifest lacks what a device owns, so it parses by its frame alone. */
async function configRefOf(run: Reader, cache: Map<string, Uint8Array | null>, root: RootBody): Promise<string | null> {
    const plain = await plainIn(run, cache, root.manifest.oid, KIND_PARENT)
    const frame = plain === null ? null : decodeFrame(plain)
    if (frame === null || frame.status !== 'ok' || frame.type !== UNIT_TYPE.manifest) {
        return null
    }
    try {
        const manifest = JSON.parse(DECODER.decode(frame.payload)) as Partial<Manifest>
        return manifest.fixed?.config?.[0] ?? null
    } catch {
        return null
    }
}

/** The ids whose key the settings of a sync hold empty; null when those settings cannot be read. */
async function emptiedIn(run: Reader, root: RootBody): Promise<ReadonlySet<string> | null> {
    const cache = new Map<string, Uint8Array | null>()
    const configOid = await configRefOf(run, cache, root)
    const plain = configOid === null ? null : await plainIn(run, cache, configOid, KIND_LEAF)
    const unit = plain === null ? null : readUnit(plain, UNIT_TYPE.configRoot)
    if (unit === null || (unit.status !== 'ok' && unit.status !== 'stale')) {
        return null
    }
    const fields = (unit.value.body as ContentBody).f
    if (typeof fields !== 'object' || fields === null || Array.isArray(fields)) {
        return null
    }
    return new Set(vaultCarriers(fields as Holder).filter(carrier => carrier.key === '').map(carrier => carrier.id))
}

function bodyOf(view: SyncView, snapId: string): RootBody | null {
    return view.kept.find(root => root.snapId === snapId)?.body ?? null
}

/**
 * The names of the lost keys a phone asks about: those not known to be empty already in the sync this phone last agreed with.
 * A choice to publish replaces other syncs that may still hold them, so it asks about every one.
 */
export async function lostKeysToName(
    run: Reader, view: SyncView, base: BaseInfoSummary | null, choice: boolean, lost: readonly LostKey[],
): Promise<string[]> {
    if (lost.length === 0) {
        return []
    }
    const root = choice || base === null ? null : bodyOf(view, base.snapId)
    const emptied = root === null ? null : await emptiedIn(run, root)
    return lost.filter(key => emptied === null || !emptied.has(key.id)).map(key => key.name)
}

/** Whether a sync is known not to hold `item`. */
async function lacks(run: Reader, cache: Map<string, Uint8Array | null>, root: RootBody, item: OmittedItem): Promise<boolean> {
    switch (item.kind) {
        case 'side':
            return root.side[item.ref] === undefined
        case 'unit': {
            // A unit has no name of its own in a sync: only the list of what it left out answers.
            const plain = root.omitted.list === null ? null : await plainIn(run, cache, root.omitted.list, KIND_OMITTED_LIST)
            const list = plain === null ? null : parseOmittedList(plain)
            return list !== null && list.some(other => other.kind === 'unit' && other.ref === item.ref)
        }
        case 'asset':
        case 'inlay': {
            const set = item.kind === 'asset' ? 'assets' : 'inlays'
            const index = item.kind === 'asset' ? assetBucketOf(item.ref) : inlayBucketOf(item.ref)
            const plain = await plainIn(run, cache, root[set][index], KIND_BUCKET)
            const items = plain === null ? null : parseBucketBody(set, index, plain)
            return items !== null && !items.some(entry => entry.key === item.ref)
        }
    }
}

/**
 * The left-out items a phone asks about: those not known to be absent from every sync the publish replaces, which are the
 * sync this phone last agreed with and, for a choice to publish, every tip. With no such sync nothing is asked.
 */
export async function leftOutToName(
    run: Reader, view: SyncView, base: BaseInfoSummary | null, choice: boolean, omitted: readonly OmittedItem[],
): Promise<OmittedItem[]> {
    const ids = new Set(choice ? tipsOf(view.kept).map(root => root.snapId) : [])
    if (base !== null) {
        ids.add(base.snapId)
    }
    if (omitted.length === 0 || ids.size === 0) {
        return []
    }
    const roots = [...ids].map(snapId => bodyOf(view, snapId))
    const cache = new Map<string, Uint8Array | null>()
    const named: OmittedItem[] = []
    for (const item of omitted) {
        for (const root of roots) {
            if (root === null || !await lacks(run, cache, root, item)) {
                named.push(item)
                break
            }
        }
    }
    return named
}
