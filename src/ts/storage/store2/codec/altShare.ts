import type { JsonObject, JsonValue } from '../../blockFrame'
import {
    canonicalJson, isPoolItem, type AltRecord, type ChatAltPoolUnit, type ChatAltRefEntry, type ChatAltRefsUnit,
    type StoredAltRecord,
} from '../format'
import { idOfItem, type ItemIdOf } from './altMemory'
import { anchorKey, sealByAnchor } from './chat'
import { ALT_SEALING } from './chunkParams'
import { defineOwn, isJsonObject, omitFields, utf8Length } from './normalize'

/**
 * Writing of the shared-memory form of the alternatives: each memory item of a chat's kept rerolls is stored once in a pool
 * unit, and the record that holds it names it by content id. The bytes of this form depend only on the records, so the same
 * records give the same units, which the verdicts and fast forward rely on. Whether a chat gets this form is decided by
 * `altRefsOf`. The input records are never written into.
 */

/**
 * The lists under `mem.<store>` that are shared. Writer parameter, not format: the reader takes any list. Adding, removing
 * or renaming an entry makes every converted chat it affects read as changed and be written again in full, and while pages
 * with different tables share a store, fast forward over such a chat parks. No data is lost.
 */
const SHARED_LISTS: readonly (readonly [store: string, list: string])[] = [
    ['hypaV3Data', 'summaries'],
    ['hypaV2Data', 'mainChunks'],
    ['hypaV2Data', 'chunks'],
]

/**
 * A list whose items average fewer bytes of canonical JSON than this stays in full: an id costs 16 bytes per record, so
 * very short items are not worth it. Writer parameter, not format: changing it makes every converted chat it affects read
 * as changed and be written again in full, and while pages with different values share a store, fast forward over such a
 * chat parks. No data is lost.
 */
export const ALT_SHARE_MIN_MEAN_BYTES = 64

/** The list at `mem.<store>.<list>` of a record, with its holders, or null when there is no such list. */
function listOf(record: AltRecord, store: string, list: string): { mem: JsonObject, held: JsonObject, values: JsonValue[] } | null {
    const mem = (record as unknown as JsonObject).mem
    if (!isJsonObject(mem) || !Object.hasOwn(mem, store)) {
        return null
    }
    const held = mem[store]
    if (!isJsonObject(held) || !Object.hasOwn(held, list)) {
        return null
    }
    const values = held[list]
    return Array.isArray(values) ? { mem, held, values } : null
}

/** The canonical strings of the items of a list the writer shares, or null when it stays in full. */
function sharedTexts(values: readonly JsonValue[]): string[] | null {
    if (values.length === 0 || !values.every(item => isJsonObject(item) && isPoolItem(item))) {
        return null
    }
    const texts = values.map(item => canonicalJson(item))
    const bytes = texts.reduce((total, text) => total + utf8Length(text), 0)
    return bytes >= ALT_SHARE_MIN_MEAN_BYTES * values.length ? texts : null
}

/** Whether any record holds a list the writer shares; it stops at the first. */
export function hasSharedList(records: readonly AltRecord[]): boolean {
    return records.some(record => SHARED_LISTS.some(([store, list]) => {
        const target = listOf(record, store, list)
        return target !== null && sharedTexts(target.values) !== null
    }))
}

export interface SharedAlt {
    /** The records with each shared list `null`. */
    stored: JsonObject[]
    /** The entry of each record, aligned with `stored`. */
    refs: ChatAltRefEntry[]
    /** The distinct items with their canonical strings, in first-use order. */
    pool: { item: JsonValue, text: string }[]
}

/**
 * The records split into stored records, their entries and the pool, or null when two different items give one id (the
 * form cannot then hold both).
 */
export function shareAlt(records: readonly AltRecord[], idOf: ItemIdOf = idOfItem): SharedAlt | null {
    const idByText = new Map<string, string>()
    const textById = new Map<string, string>()
    const stored: JsonObject[] = []
    const refs: ChatAltRefEntry[] = []
    const pool: { item: JsonValue, text: string }[] = []
    for (const record of records) {
        const copy = omitFields(record as unknown as JsonObject, [])
        let memCopy: JsonObject | null = null
        const storeCopies = new Map<string, JsonObject>()
        let entry: ChatAltRefEntry = null
        for (const [store, list] of SHARED_LISTS) {
            const target = listOf(record, store, list)
            const texts = target === null ? null : sharedTexts(target.values)
            if (target === null || texts === null) {
                continue
            }
            let ids = ''
            for (const [at, text] of texts.entries()) {
                let id = idByText.get(text)
                if (id === undefined) {
                    id = idOf(target.values[at])
                    if (textById.has(id)) {
                        return null
                    }
                    idByText.set(text, id)
                    textById.set(id, text)
                    pool.push({ item: target.values[at], text })
                }
                ids += id
            }
            memCopy ??= omitFields(target.mem, [])
            let storeCopy = storeCopies.get(store)
            if (storeCopy === undefined) {
                storeCopy = omitFields(target.held, [])
                storeCopies.set(store, storeCopy)
                defineOwn(memCopy, store, storeCopy)
            }
            defineOwn(storeCopy, list, null)
            entry ??= {}
            entry[store] ??= {}
            entry[store][list] = ids
        }
        if (memCopy !== null) {
            defineOwn(copy, 'mem', memCopy)
        }
        stored.push(copy)
        refs.push(entry)
    }
    return { stored, refs, pool }
}

/** A unit of the shared-memory form with the strings it was written with. */
export type SharedAltUnit = { prewritten: ReadonlyMap<object, string>, count: number, body: ChatAltRefsUnit | ChatAltPoolUnit }

function listText(texts: readonly string[]): string {
    return '[' + texts.join(',') + ']'
}

/** The record units followed by the pool units, each sealed by the anchored rule. */
export function sharedAltUnits(shared: SharedAlt): SharedAltUnit[] {
    const recordTexts = new Map<JsonObject, string>()
    const entryTexts = new Map<JsonObject, string>()
    shared.stored.forEach((record, index) => {
        recordTexts.set(record, canonicalJson(record))
        entryTexts.set(record, canonicalJson(shared.refs[index]))
    })
    const entryOf = new Map<JsonObject, ChatAltRefEntry>(shared.stored.map((record, index) => [record, shared.refs[index]]))
    const records = sealByAnchor(
        shared.stored,
        record => recordTexts.get(record)! + entryTexts.get(record)!,
        record => anchorKey(record.m as JsonObject, recordTexts.get(record)),
        ALT_SEALING,
    )
    const units: SharedAltUnit[] = records.groups.map((group) => {
        const refs = group.map(record => entryOf.get(record)!)
        // `StoredAltRecord` marks a record whose lists are not put back, which is what these are.
        const body: ChatAltRefsUnit = { v: 2, recs: group as unknown as StoredAltRecord[], refs }
        return {
            body, count: group.length,
            prewritten: new Map<object, string>([
                [body.recs, listText(group.map(record => recordTexts.get(record)!))],
                [refs, listText(group.map(record => entryTexts.get(record)!))],
            ]),
        }
    })
    const poolGroups = sealByAnchor(shared.pool, held => held.text, (_held, text) => text, ALT_SEALING)
    for (const [index, group] of poolGroups.groups.entries()) {
        const pool = group.map(held => held.item)
        units.push({
            body: { v: 2, recs: [], pool }, count: 0,
            prewritten: new Map<object, string>([[pool, listText(poolGroups.json[index])]]),
        })
    }
    return units
}
