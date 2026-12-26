import type { JsonObject, JsonValue } from '../../blockFrame'
import { Sha256 } from '../../../assetHash'
import {
    canonicalJson, hexStemToBase64url, type AltRecord, type ChatAltBody, type ChatAltRefEntry, type ChatAltRefsUnit,
} from '../format'
import { defineOwn, toPlainJson } from './normalize'

/**
 * Reading of the shared-memory form of the alternatives (type 25 units): records name memory items by content id, and the
 * pool units of the chat hold the items. A kept reroll gets exactly the items its record names, or it is told apart as
 * unresolved; nothing else (the chat core and the live memory included) is consulted.
 */

/** The characters of one id. */
const ID_LENGTH = 16

/** The id of a pool item: the first 16 base64url characters (96 bits) of the SHA-256 of its canonical JSON. */
export function idOfItem(item: JsonValue): string {
    return hexStemToBase64url(new Sha256().update(new TextEncoder().encode(canonicalJson(item))).digestHex()).slice(0, ID_LENGTH)
}

export type ItemIdOf = (item: JsonValue) => string

/**
 * Id to item over the pool units of one chat. Two items with different canonical text under one id leave that id out: it
 * resolves to nothing rather than to one of them. Equal items are one.
 */
export function poolOf(units: readonly ChatAltBody[], idOf: ItemIdOf = idOfItem): Map<string, JsonValue> {
    const pool = new Map<string, JsonValue>()
    const clashed = new Set<string>()
    for (const unit of units) {
        if (!('pool' in unit)) {
            continue
        }
        for (const item of unit.pool) {
            const id = idOf(item)
            if (clashed.has(id)) {
                continue
            }
            const held = pool.get(id)
            if (held === undefined) {
                pool.set(id, item)
            } else if (canonicalJson(held) !== canonicalJson(item)) {
                pool.delete(id)
                clashed.add(id)
            }
        }
    }
    return pool
}

function idsOf(run: string): string[] {
    const ids: string[] = []
    for (let offset = 0; offset < run.length; offset += ID_LENGTH) {
        ids.push(run.slice(offset, offset + ID_LENGTH))
    }
    return ids
}

function resolvesAll(lists: { [list: string]: string }, pool: ReadonlyMap<string, JsonValue>): boolean {
    return Object.keys(lists).every(listKey => idsOf(lists[listKey]).every(id => pool.has(id)))
}

/** A shallow copy of `source` with the same key order, `__proto__` included. */
function shallowCopy(source: JsonObject): JsonObject {
    const copy: JsonObject = {}
    for (const key of Object.keys(source)) {
        defineOwn(copy, key, source[key])
    }
    return copy
}

/**
 * The record of one entry with its lists put back. Each item is copied for each occurrence, so no record shares an object
 * with another record, with the pool or with another place in the same list. A store with an id the pool lacks is left out
 * of `mem` as a whole, after `onLost` was told; `onLost` throws to refuse the read instead.
 */
function resolveRecord(
    stored: JsonObject, entry: NonNullable<ChatAltRefEntry>, pool: ReadonlyMap<string, JsonValue>, onLost: (store: string) => void,
): JsonObject {
    const mem = stored.mem as JsonObject
    const memCopy: JsonObject = {}
    for (const storeKey of Object.keys(mem)) {
        if (!Object.hasOwn(entry, storeKey)) {
            defineOwn(memCopy, storeKey, mem[storeKey])
            continue
        }
        const lists = entry[storeKey]
        if (!resolvesAll(lists, pool)) {
            onLost(storeKey)
            continue
        }
        const storeCopy = shallowCopy(mem[storeKey] as JsonObject)
        for (const listKey of Object.keys(lists)) {
            // The item rule of the parser admits no value `toPlainJson` would omit or refuse.
            defineOwn(storeCopy, listKey, idsOf(lists[listKey]).map(id => toPlainJson(pool.get(id)) as JsonValue))
        }
        defineOwn(memCopy, storeKey, storeCopy)
    }
    const record = shallowCopy(stored)
    defineOwn(record, 'mem', memCopy)
    return record
}

function recordsOfRefsUnit(
    unit: ChatAltRefsUnit, pool: ReadonlyMap<string, JsonValue>, onLost: (store: string) => void,
): AltRecord[] {
    return unit.recs.map((record, index) => {
        // The one place a stored record becomes a record: the parser proved its shape and that each target is a `null`.
        const stored = record as unknown as JsonObject
        const entry = unit.refs[index]
        return (entry === null ? stored : resolveRecord(stored, entry, pool, onLost)) as unknown as AltRecord
    })
}

/**
 * The records of all record units of one chat, in order, with every referenced list put back from the pool units. `units`
 * are bodies the parser accepted, which is what keeps this from throwing on their content.
 */
export function resolveAlt(units: readonly ChatAltBody[], onLost: (store: string) => void, idOf: ItemIdOf = idOfItem): AltRecord[] {
    const pool = poolOf(units, idOf)
    const records: AltRecord[] = []
    for (const unit of units) {
        const held = 'refs' in unit ? recordsOfRefsUnit(unit, pool, onLost) : unit.v === 1 ? unit.recs : []
        for (const record of held) {
            records.push(record)
        }
    }
    return records
}

/** The index in `units` of the first record unit that names an item the pool lacks, or -1 when every id resolves. */
export function firstUnresolved(units: readonly ChatAltBody[], idOf: ItemIdOf = idOfItem): number {
    if (!units.some(unit => 'refs' in unit)) {
        return -1
    }
    const pool = poolOf(units, idOf)
    return units.findIndex(unit => 'refs' in unit && unit.refs.some(entry => entry !== null
        && Object.keys(entry).some(storeKey => !resolvesAll(entry[storeKey], pool))))
}
