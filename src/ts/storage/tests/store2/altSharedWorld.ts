/**
 * Test-only: stores for the suites of the writer of the shared-memory alternatives. A store is one the real encoder wrote,
 * with the type 25 units of its chats replaced by units of today's form built by `sharedAltFixture` (the form an earlier
 * build leaves), or one the real writer wrote as it is.
 */
import type { JsonObject } from '../../blockFrame'
import { sealChunks, assembleDatabase } from '../../store2/codec'
import { createMemoryBackend, type MemoryBackend } from '../../store2/backend'
import { previousOfTree } from '../../store2/previousOfTree'
import { createListDerivation } from '../../store2/lists/derive'
import { readTreeBytes } from '../../store2/treeBytes'
import type { EncodedTree, PreviousEncoding } from '../../store2/codec'
import { UNIT_TYPE, type ChatAltBody, type ShardEntry } from '../../store2/format'
import type { Database } from '../../database.svelte'
import { createClock, seedTree, testEnv } from '../store2SaveKit'
import {
    bodyOf, chat, dbWithCharacters, message, mulberry32, prosePool, sparseCharacter, type Obj,
} from './codecFixtures'
import { installAlt, plainUnit, type BuiltUnit } from './sharedAltFixture'

/** A chat with three messages (`msg-0` to `msg-2`), the given kept rerolls and the given live memory. */
export function chatOf(id: string, alt: Obj[] | undefined, live?: Obj): Obj {
    const rng = mulberry32(31)
    const pool = prosePool(rng, 6, 20, 60)
    const out = chat(rng, 0, Array.from({ length: 3 }, (_, i) => ({ ...message(rng, pool, i, 40), chatId: `msg-${i}` })))
    out.id = id
    if (alt !== undefined) {
        out.alt = alt
    }
    if (live !== undefined) {
        out.hypaV3Data = live
    }
    return out
}

export function holderOf(...chats: Obj[]): Database {
    const rng = mulberry32(5)
    return dbWithCharacters([sparseCharacter(rng, prosePool(rng, 5, 10, 40), 'holder', 'Holder', chats, [])])
}

export function todayUnits(records: readonly JsonObject[]): BuiltUnit[] {
    return sealChunks(records).map(plainUnit)
}

export interface Booted {
    memory: MemoryBackend
    /** The database as the app assembles it from the store. */
    db: Database
    previous: PreviousEncoding
    manifestKey: string
}

/** Opens a store the real encoder wrote, and gives the assembled database with the encoding of its tree. */
async function open(memory: MemoryBackend, manifestKey: string): Promise<Booted> {
    const read = await readTreeBytes(memory, manifestKey)
    if (read.status !== 'ok' || read.flagged.length > 0) {
        throw new Error('The fixture store did not read clean.')
    }
    return {
        memory, manifestKey,
        db: assembleDatabase(read.tree.manifest, read.tree.source),
        previous: previousOfTree(read.tree),
    }
}

/** The store of the real writer for `chats`, opened. */
export async function bootWritten(chats: Obj[]): Promise<Booted> {
    const memory = createMemoryBackend()
    const seeded = await seedTree(memory, JSON.parse(JSON.stringify(holderOf(...chats))) as Database, testEnv(createClock(), 4242), createListDerivation())
    return open(memory, seeded.manifestKey)
}

/** A store whose kept rerolls are in the form of today, as an earlier build leaves it, opened. No unit carries the shared form or its token. */
export async function bootToday(chats: Obj[]): Promise<Booted> {
    const memory = createMemoryBackend()
    const bare = chats.map(one => (one.alt === undefined ? one : { ...one, alt: (one.alt as Obj[]).map(record => ({ m: record.m, p: record.p, a: record.a })) }))
    const seeded = await seedTree(memory, JSON.parse(JSON.stringify(holderOf(...bare))) as Database, testEnv(createClock(), 4242), createListDerivation())
    for (const one of chats) {
        if (one.alt === undefined) {
            continue
        }
        installAlt(memory, seeded.manifestKey, one.id as string, todayUnits(one.alt as JsonObject[]))
    }
    return open(memory, seeded.manifestKey)
}

export function entryOfTree(tree: EncodedTree): ShardEntry {
    const found = (tree.index.objects?.shards ?? []).flatMap(shard => shard.entries)[0]
    if (found === undefined) {
        throw new Error('The tree has no entry.')
    }
    return found
}

/** The bodies of the type 25 units a tree names, per chat, for units this encode wrote. */
export function writtenAltBodies(tree: EncodedTree, cid: string): ChatAltBody[] {
    return tree.units.filter(unit => unit.type === UNIT_TYPE.chatAlt && unit.identity.includes(`:${cid}:alt:`))
        .map(unit => bodyOf(unit) as unknown as ChatAltBody)
}

/** Every tree that names a pool Ref carries the token `chat-alt-shared`. Returns whether it names one. */
export function auditToken(tree: EncodedTree): boolean {
    const entries = (tree.index.objects?.shards ?? []).flatMap(shard => shard.entries)
    const pooled = entries.some(entry => entry.chats.some(one => one.alt?.some(ref => ref[3] === 0) === true))
    if (pooled && !tree.manifest.req.includes('chat-alt-shared')) {
        throw new Error(`A tree names a pool Ref without the token: ${tree.manifest.req.join(', ')}`)
    }
    return pooled
}
