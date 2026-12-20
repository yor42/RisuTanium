/**
 * Resolution of a model-given id or raw name over phase 1 of admission. A candidate is always a listable character; an
 * unknown, trashed, group or duplicate-chaId slot never becomes one, so the caller cannot tell those apart. An exact
 * chaId wins over a name. Only the metadata of slots is read; nothing is loaded.
 */
import { admitItem, listableItems, type AdmittedItem, type AppDataScope, type ListedItem, type Slot } from './appDataAdmit'

export type Resolution =
    /** The one in-scope character the id or name selects. */
    | { status: 'in-scope', item: AdmittedItem }
    /** Several in-scope characters share the name. */
    | { status: 'ambiguous', ids: string[] }
    /** The one listable character the id or name selects, outside the scope. */
    | { status: 'out-of-scope', listed: ListedItem }
    /** Several listable characters outside the scope share the name. */
    | { status: 'ambiguous-listed', ids: string[] }
    /** No listable character: unknown, trashed, a group, or a chaId held twice. */
    | { status: 'none' }

export function resolveCharacter(given: string, slots: readonly Slot[], scope: AppDataScope): Resolution {
    const listed = listableItems(slots)
    const byId = listed.filter((item) => item.chaId === given)
    const matches = byId.length > 0 ? byId : listed.filter((item) => item.name === given)
    if (matches.length === 0) {
        return { status: 'none' }
    }
    const inScope: AdmittedItem[] = []
    for (const match of matches) {
        const admitted = admitItem(match.slot, slots, scope)
        if (admitted) {
            inScope.push(admitted)
        }
    }
    if (inScope.length === 1) {
        return { status: 'in-scope', item: inScope[0] }
    }
    if (inScope.length > 1) {
        return { status: 'ambiguous', ids: inScope.map((item) => item.chaId) }
    }
    if (matches.length === 1) {
        return { status: 'out-of-scope', listed: matches[0] }
    }
    return { status: 'ambiguous-listed', ids: matches.map((item) => item.chaId) }
}
