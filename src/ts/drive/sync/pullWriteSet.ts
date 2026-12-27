import { inlayMetaKey } from '../../process/files/inlayKeys'
import { VECTORS_KEY_PREFIX } from '../rtb/sideStoreConfig'
import type { RefClass } from './pullClasses'
import type { PullRefKind, PullReplacing } from './syncNative'

/**
 * The durability rule's write set (#410 S4b-D, DR). N16 is written only after every key of `pre` answered `flushed` and N21
 * only after every key of `post` did (N24): a file's data and every folder above it are then on disk, so a power cut after the
 * record write cannot leave a zero-filled file the record vouches for. Every write a pull makes is keyed by an item of one half:
 * the S4a additive asset and inlay writers by an additive item (`pre`), the replacing asset, inlay and vector-side writers by a
 * `pending.replacing` entry (`post`). Deletions the pull makes are covered through the folders that hold them: an inlay
 * rewrite's old body by the folder of the meta key, the vector clear by the tree, a replaced asset by its parent.
 */

/** The part of a plan item the write set reads. */
export interface WriteSetItem {
    readonly kind: PullRefKind | 'omitted'
    readonly ref: string
    readonly cls: RefClass | 'omitted'
}

export interface WriteSetInput {
    /** The run's plan: additive items (and, while a flush is owed, equal ones) make `pre`. */
    readonly items: readonly WriteSetItem[]
    /** The replacing entries of the durable record, read at W2: they make `post`. */
    readonly replacing: readonly PullReplacing[]
    /** The record's `flushOwed` as read at W1: a dropped earlier run left writes unflushed, now `equal` here. */
    readonly flushOwed: boolean
    /** The body key the inlay's meta record names now (`readAppInlayRecord(id).body`), or `null` when it has no readable record. */
    readonly readInlayBody: (id: string) => Promise<string | null>
}

export interface WriteSet {
    /** The keys flushed before N16. */
    readonly pre: readonly string[]
    /** The keys flushed before N21. */
    readonly post: readonly string[]
}

/** The only synced side with a byte-store tree, and so the only one flushed as files; `sideDurable` covers the others. */
export const VECTOR_SIDE = 'side.chromemory-vectors'

/** An inlay's meta key and, when its record is readable, its current body key. */
async function inlayKeys(id: string, readInlayBody: WriteSetInput['readInlayBody']): Promise<string[]> {
    const meta = inlayMetaKey(id)
    if (meta === null) {
        return []
    }
    const body = await readInlayBody(id)
    return body === null ? [meta] : [meta, body]
}

async function keysOf(kind: PullRefKind | 'omitted', ref: string, readInlayBody: WriteSetInput['readInlayBody']): Promise<string[]> {
    if (kind === 'asset') {
        return [ref]
    }
    if (kind === 'inlay') {
        return await inlayKeys(ref, readInlayBody)
    }
    return kind === 'side' && ref === VECTOR_SIDE ? [VECTORS_KEY_PREFIX] : []
}

/** Each key once, in the order first met. */
function unique(keys: readonly string[]): string[] {
    return [...new Set(keys)]
}

/** The keys a pull flushes before N16 (`pre`) and before N21 (`post`). Reads inlay records and writes nothing. */
export async function pullWriteSet(input: WriteSetInput): Promise<WriteSet> {
    const pre: string[] = []
    for (const item of input.items) {
        if (item.kind === 'omitted' || item.kind === 'side') {
            continue
        }
        if (item.cls === 'additive' || (input.flushOwed && item.cls === 'equal')) {
            pre.push(...await keysOf(item.kind, item.ref, input.readInlayBody))
        }
    }
    const post: string[] = []
    for (const entry of input.replacing) {
        post.push(...await keysOf(entry.kind, entry.ref, input.readInlayBody))
    }
    return { pre: unique(pre), post: unique(post) }
}
