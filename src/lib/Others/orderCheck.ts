import type { folder } from '../../ts/storage/database.svelte'
import type { OrderEntry } from '../SideBars/sidebarOrder'

/**
 * The manual "Check order" of the library: what is wrong with the saved `characterOrder`, and the repair
 * that fixes the mechanical part. Pure: nothing here writes, and the caller supplies whether saving is
 * held. A check or repair never runs while saving holds, because `checkCharOrder` keeps every entry then
 * and a repair would be undone by the next pass.
 *
 * The stored order is read in document order, a folder's `data` at the folder's position. A character
 * is listed wrongly when its id is listed more than once (a duplicate) or listed with no live holder
 * (a ghost). Two different characters with the same name are only reported: they are legitimate.
 */

/** The part of a character the check reads. A trashed character is not live. */
export interface OrderCharacter {
    chaId: string
    name?: string
    trashTime?: number
}

export type OrderPlace = { kind: 'root' } | { kind: 'folder', id: string, name: string }

export interface OrderDuplicate {
    id: string
    /** The name of the first live holder of the id, or '' when none holds it. */
    name: string
    /** Every listing of the id, in stored order. The first is the one a repair keeps. */
    places: OrderPlace[]
}

export interface SameNameGroup {
    name: string
    chaIds: string[]
}

export interface OrderReport {
    /** Ids the order lists that no live character holds, each once, in stored order. */
    ghosts: string[]
    duplicates: OrderDuplicate[]
    sameName: SameNameGroup[]
}

export interface OrderInput {
    order: readonly OrderEntry[]
    characters: readonly OrderCharacter[]
    /** Whether the save loop is waiting on a character. */
    savingHeld: boolean
}

interface Listing {
    id: string
    place: OrderPlace
}

function isFolder(entry: OrderEntry): entry is folder {
    return typeof entry === 'object' && entry !== null && Array.isArray(entry.data)
}

function liveIds(characters: readonly OrderCharacter[]): Set<string> {
    const ids = new Set<string>()
    for (const character of characters) {
        if (typeof character.chaId === 'string' && character.chaId !== '' && !character.trashTime) {
            ids.add(character.chaId)
        }
    }
    return ids
}

function listings(order: readonly OrderEntry[]): Listing[] {
    const result: Listing[] = []
    for (const entry of order) {
        if (typeof entry === 'string') {
            result.push({ id: entry, place: { kind: 'root' } })
        } else if (isFolder(entry)) {
            for (const id of entry.data) {
                if (typeof id === 'string') {
                    result.push({ id, place: { kind: 'folder', id: entry.id, name: typeof entry.name === 'string' ? entry.name : '' } })
                }
            }
        }
    }
    return result
}

export type OrderCheckResult =
    | { ok: false, reason: 'saving' }
    | { ok: true, report: OrderReport, repairable: boolean }

export type RepairResult =
    | { ok: false, reason: 'saving' }
    | { ok: true, changed: boolean, order: readonly OrderEntry[], removed: { ghosts: number, duplicates: number, folders: number } }

/** What is wrong with the order. `repairable` says whether `repairOrder` would change it. */
export function checkOrder(input: OrderInput): OrderCheckResult {
    if (input.savingHeld) {
        return { ok: false, reason: 'saving' }
    }
    const live = liveIds(input.characters)
    const nameOf = new Map<string, string>()
    for (const character of input.characters) {
        if (live.has(character.chaId) && !nameOf.has(character.chaId)) {
            nameOf.set(character.chaId, character.name ?? '')
        }
    }
    const ghosts: string[] = []
    const placesById = new Map<string, OrderPlace[]>()
    for (const { id, place } of listings(input.order)) {
        if (!live.has(id)) {
            if (!ghosts.includes(id)) {
                ghosts.push(id)
            }
            continue
        }
        const places = placesById.get(id)
        if (places) {
            places.push(place)
        } else {
            placesById.set(id, [place])
        }
    }
    const duplicates: OrderDuplicate[] = []
    for (const [id, places] of placesById) {
        if (places.length > 1) {
            duplicates.push({ id, name: nameOf.get(id) ?? '', places })
        }
    }
    const idsByName = new Map<string, string[]>()
    for (const [chaId, name] of nameOf) {
        if (name === '') {
            continue
        }
        const ids = idsByName.get(name)
        if (ids) {
            ids.push(chaId)
        } else {
            idsByName.set(name, [chaId])
        }
    }
    const sameName: SameNameGroup[] = []
    for (const [name, chaIds] of idsByName) {
        if (chaIds.length > 1) {
            sameName.push({ name, chaIds })
        }
    }
    const repaired = repairOrder(input)
    return { ok: true, report: { ghosts, duplicates, sameName }, repairable: repaired.ok && repaired.changed }
}

/**
 * The order with the first listing of each live id kept (a folder's `data` read at the folder's place),
 * every later listing removed, ids with no live holder removed, and folders left empty removed, which is
 * what `checkCharOrder` does to ghosts and empty folders. A kept folder is a copy with its own fields
 * (id, name, color, picture) and only `data` changed; an untouched entry stays the same object. An entry
 * that is neither an id nor a folder with a list is removed, as `checkCharOrder` removes it. Characters
 * the order does not list are not appended here. The same array comes back when nothing changes.
 */
export function repairOrder(input: OrderInput): RepairResult {
    if (input.savingHeld) {
        return { ok: false, reason: 'saving' }
    }
    const live = liveIds(input.characters)
    const seen = new Set<string>()
    const removed = { ghosts: 0, duplicates: 0, folders: 0 }
    const keep = (id: string): boolean => {
        if (!live.has(id)) {
            removed.ghosts++
            return false
        }
        if (seen.has(id)) {
            removed.duplicates++
            return false
        }
        seen.add(id)
        return true
    }
    const next: OrderEntry[] = []
    let changed = false
    for (const entry of input.order) {
        if (typeof entry === 'string') {
            if (keep(entry)) {
                next.push(entry)
            } else {
                changed = true
            }
        } else if (isFolder(entry)) {
            const data = entry.data.filter((id) => typeof id === 'string' && keep(id))
            if (data.length === 0) {
                removed.folders++
                changed = true
            } else if (data.length === entry.data.length) {
                next.push(entry)
            } else {
                next.push({ ...entry, data })
                changed = true
            }
        } else {
            changed = true
        }
    }
    return { ok: true, changed, order: changed ? next : input.order, removed }
}
