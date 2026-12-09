import type { JsonObject } from '../../blockFrame'
import { isModuleStub } from '../../moduleStub'
import { KNOWN_FIELDS, UNIT_TYPE, type ModuleEntry } from '../format'
import { moduleBodyOf, moduleEntryFields, moduleHandles } from './modules'
import { plainObject, sameJsonValue } from './normalize'
import { UnitNotReusedError, UnitSink } from './reuse'
import type { VerdictOptions } from './scoped'
import { IDENTITY, moduleListsCarriable, stubEligible } from './split'
import { CodecError } from './types'

/**
 * The verdict for a resident module against the latest acknowledged encoding, and what a put-back needs to stand a stub
 * in for it. `clean` carries the acknowledged entry it was judged against and the plain JSON body it was judged on, so a
 * caller mints the stub and records the stored value from the one entry the verdict proved, never from the live slot.
 * `dirty` means the module differs from the stored unit; `unknown` means the acknowledged encoding cannot answer.
 */
export type ModuleVerdict =
    | { verdict: 'clean', entry: ModuleEntry, body: JsonObject }
    | { verdict: 'dirty' }
    | { verdict: 'unknown' }

const UNKNOWN: ModuleVerdict = Object.freeze({ verdict: 'unknown' })
const DIRTY: ModuleVerdict = Object.freeze({ verdict: 'dirty' })

const DERIVED_ENTRY_FIELDS = KNOWN_FIELDS.moduleEntry.filter(field => field !== 'unit' && field !== 'al' && field !== 'il')

/**
 * Whether the live module `slot` is the module the acknowledged encoding holds under `handle`, so that a module stub made
 * from that entry may stand in for it. `clean` means exactly that the next pass would reuse the module unit and carry its
 * lists (the encode the save runs, against the reuse rule it compares with), and that `carryStubAt` would carry a stub of
 * the entry. `liveHandles` is the unique-handle set of the live module list (`uniqueIdHandles`).
 *
 * `unknown` when any of these fails: the previous module index holds the handle once (and no repeat of its id); the entry
 * is eligible for a stub (list versions, entry-fields version, unique live id); the module, asset-list and inlay-list
 * units are digested at the entry's heads; the slot reads as a plain, non-stub module whose entry fields are the entry's;
 * and the encode of the body fails with a codec fault. `dirty` when the encode meets a unit that is not the stored one.
 * It never throws for a slot or an encoding it cannot read.
 */
export function moduleMatchesAcknowledged(
    slot: unknown, handle: string, liveHandles: ReadonlySet<string>, options: VerdictOptions,
): ModuleVerdict {
    const { previous } = options
    const index = previous.objects?.moduleIndex
    if (index === undefined) {
        return UNKNOWN
    }
    const handles = moduleHandles(index.entries)
    const position = handles.indexOf(handle)
    if (position === -1) {
        return UNKNOWN
    }
    const entry = index.entries[position]
    // A repeated id is told apart by occurrence only; a stub could not be carried back to one holder.
    if (handles.includes(`${entry.id}#1`) || handle !== `${entry.id}#0`) {
        return UNKNOWN
    }
    const versions = options.lists.moduleListVersions
    if (!stubEligible(entry, liveHandles, versions) || moduleListsCarriable(previous, entry, handle, versions) === null) {
        return UNKNOWN
    }
    let plain: JsonObject
    try {
        plain = plainObject(slot, 'module')
    } catch {
        return UNKNOWN
    }
    if (isModuleStub(plain)) {
        return UNKNOWN
    }
    try {
        new UnitSink(options.env, previous, undefined, { reuseOnly: true }).put(`${IDENTITY.module}${handle}`, UNIT_TYPE.module, moduleBodyOf(plain))
    } catch (error) {
        if (error instanceof UnitNotReusedError) {
            return DIRTY
        }
        if (error instanceof CodecError) {
            return UNKNOWN
        }
        throw error
    }
    // The unit being the stored one implies its derived fields; a disagreement means the entry is not what this build
    // would derive from the stored body, and a stub minted from it would not be what the next pass carries.
    const derived = moduleEntryFields(plain) as Record<string, unknown>
    const held = entry as unknown as Record<string, unknown>
    if (!DERIVED_ENTRY_FIELDS.every(field => sameJsonValue(held[field], derived[field]))) {
        return UNKNOWN
    }
    return { verdict: 'clean', entry, body: plain }
}
