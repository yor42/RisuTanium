import type { JsonObject } from '../blockFrame'
import type { character, groupChat } from '../database.svelte'
import type { Store2Backend } from './backend/types'
import {
    assembleCharacter, assembleModule, characterMatchesAcknowledged, CodecAssembleError, coreBodyIsSplit, IDENTITY, moduleHandles, moduleMatchesAcknowledged, overlayStub, payloadIsStored, storedPrintHolds, stubFromEntry,
    type AcknowledgedVerdict, type ModuleVerdict, type PreviousEncoding, type UnitSource,
} from './codec'
import { payloadPrint, type StoredPayloadPrint } from './codec/payloadPrint'
import { defaultKeyEnv, FRAME_HEADER_BYTES, keyOfRef, readUnit, UNIT_TYPE, type ModuleEntry, type Ref, type ShardEntry, type UnitType } from './format'
import { createLeafFallback } from './leafFallback'
import { PreviousUnavailableError } from './deferredPrevious'
import { checkedBytes, digestHydrator, hydrateEntityDigests, hydrateModuleDigests, registerEntityUnits } from './previousOfTree'
import type { Store2SaveContext } from './saveActive'
import type { SaveEncoder } from './saveEncoder'
import { recordCaughtError } from '../../caughtErrors'
import { readEntityBytes, readModuleBytes, type FlaggedLeaf } from './treeBytes'

/**
 * Residency: which characters of the acknowledged encoding are held by the page as stubs, and how one is loaded,
 * judged and turned back into a stub. It works over the save loop's own encoder, so the entry it loads, the digests
 * it hydrates and the verdict it gives are all against the one encoding the next pass compares with.
 */

type Slot = character | groupChat

/**
 * A character read from its units. It answers as the legacy cold-storage reader does, so one redirect can serve both:
 * a unit that is absent or damaged is `error` with kind `damaged`, and a failure of the store is `error` with no kind.
 * A store2 entity is many units, so one absent unit is partial damage and is never `missing`. The one unit that is not
 * damage to the character is an alternatives unit: the character reads `ok` with its main conversation, `droppedAlt`
 * names the units left out, and their bytes are not in `source`, so the next pass writes the chat without them.
 */
export type ResidencyRead =
    | { status: 'ok', value: { character: JsonObject }, entry: ShardEntry, source: UnitSource, bytes: number, droppedAlt: readonly FlaggedLeaf[] }
    | { status: 'error', error: unknown, kind?: 'damaged' }

/**
 * A module read from its units, as a copy. `error` carries why: `no-entry` (the acknowledged encoding holds no module
 * under the handle), `damaged` (the module unit is absent, damaged or not a module), `too-new` or `unreadable` (the
 * store failed). An asset or inlay list that is absent, damaged or of a version above this build's is not an error:
 * the module reads `ok`, that list's bytes are withheld from `source`, and it is left for the next pass to derive.
 */
export type ResidencyModuleRead =
    | { status: 'ok', value: JsonObject, handle: string, entry: ModuleEntry, source: UnitSource, bytes: number }
    | { status: 'error', reason: 'no-entry' | 'damaged' | 'too-new' | 'unreadable', error: unknown }

export interface Residency {
    /** The entry the latest acknowledged encoding holds under `u`. */
    entryOf(u: string): ShardEntry | null
    /** The module index entry the latest acknowledged encoding holds under `handle` (`<id>#<occurrence>`). */
    moduleEntryOf(handle: string): ModuleEntry | null
    /** Reads and assembles the module of `handle` as a copy: nothing is hydrated and nothing is installed. */
    readModule(handle: string): Promise<ResidencyModuleRead>
    /**
     * Gives the module unit and lists of a read made earlier by `readModule` their digests in place, so an unedited
     * loaded module is reused whole by its first pass. A unit whose key or Ref is no longer the acknowledged
     * encoding's is left as it is, so a read that went stale hydrates nothing it should not. It also records the length
     * and a print of the module unit's payload, pinned to the unit's key and digest, for `moduleIsStored`; a read whose
     * module unit was withheld or not digested records nothing.
     */
    hydrateModule(read: Extract<ResidencyModuleRead, { status: 'ok' }>): void
    /**
     * The payload print recorded by `hydrateModule` for `handle`: the identical frozen record on every call, returned only
     * while the module entry exists and the record still describes the very unit the acknowledged encoding holds with its
     * lists carriable. Null otherwise; it never throws.
     */
    storedPrintOf(handle: string): StoredPayloadPrint | null
    /**
     * Whether a save of `module` would reuse the stored module unit of `handle` and carry its asset and inlay lists, judged
     * against the acknowledged encoding now. The module counts as the stored unit only when its canonical payload has the
     * length and print recorded by `hydrateModule` for that very unit; a module never hydrated on this page is not proved.
     * False when that cannot be proved (no entry, no record, an edit, a unit or list without a digest, a list version this
     * build does not carry); it never throws.
     */
    moduleIsStored(handle: string, module: unknown): boolean
    /** Reads and assembles the character of `u` as a copy: nothing is hydrated. */
    readCharacter(u: string): Promise<ResidencyRead>
    /** `readCharacter`, then gives the units just read their digests in place, so the loaded character is reused whole by its first pass. */
    load(u: string): Promise<ResidencyRead>
    /**
     * Gives the units of a read made earlier by `readCharacter` their digests in place. A unit whose key or Ref is no
     * longer the acknowledged encoding's is left as it is, so a read that went stale hydrates nothing it should not.
     */
    hydrate(read: Extract<ResidencyRead, { status: 'ok' }>): void
    /**
     * The step that follows the install of a character read by `readCharacter`: it queues the read's units for hydration
     * (`flush` and the drain give them their digests; none is hashed here), then grants a view basis for its entity when
     * the read provably is the decode of exactly the acknowledged entry's units (no alternative dropped, every unit's
     * bytes read, an unsplit core, the entry still the acknowledged one; see `SaveEncoder.grantRestoreBasis`). It runs in
     * the step that assigns the character, with no await before it, and never throws: a fault only withholds the grant,
     * which costs a whole first pass and nothing else.
     */
    installed(read: Extract<ResidencyRead, { status: 'ok' }>): void
    /**
     * Gives every queued unit of entity `u` (every entity without `u`) its digest, synchronously, and releases it from the
     * queue. Every reader that compares, reuses, carries or fast-forwards a character's units calls it first. It is
     * idempotent and a no-op once the drain has finished. A fault propagates and leaves the entity queued.
     */
    flush(u?: string): void
    /**
     * Whether the resident character `slot` is the acknowledged one: clean means every unit is the acknowledged unit and the
     * entry agrees outside `lastInteraction` and `trashTime`, which survive an unload only because `stubFor(slot)` carries them.
     * `unknown` for every character while a save attempt of unknown outcome is pending (`SaveEncoder.pendingKey`).
     */
    verdict(slot: Slot): AcknowledgedVerdict
    /** The stub of the acknowledged entry of `slot`, with the fields a stub may change taken from `slot`; null when the encoding cannot stand a stub in for it. */
    stubFor(slot: Slot): JsonObject | null
    /**
     * Whether the resident module `slot`, the holder of `handle`, is the acknowledged module: `clean` means the next pass
     * would reuse its unit and carry its lists, and a stub minted from the returned `entry` (`moduleStubOf`) is one the
     * save carries. `body` is a plain JSON copy of the slot taken for the verdict. `liveHandles` is the unique-handle set
     * of the live module list (`uniqueIdHandles`). `unknown` for every module while a save attempt of unknown outcome is
     * pending (`SaveEncoder.pendingKey`), and whenever the acknowledged encoding cannot answer; it never throws for either.
     */
    moduleVerdict(slot: unknown, handle: string, liveHandles: ReadonlySet<string>): ModuleVerdict
}

export interface ResidencyOptions {
    backend: Store2Backend
    /**
     * The context the save loop runs with (`activateStore2Save`). The residency takes its encoder, list derivation and key
     * environment from it and has no copies of its own, so a verdict is judged by the very encoding and lists the next pass uses.
     */
    context: Pick<Store2SaveContext, 'lists' | 'env'> & { encoder: SaveEncoder }
    /** Runs one step of the digest drain later, off the current task; a task by default. The tests' seam. */
    scheduleDrain?: (step: () => void) => void
    /** The clock of the drain's step budget, in milliseconds. */
    clock?: () => number
    /** How long one drain step may hash before it yields (`DRAIN_STEP_MS` by default). */
    drainStepMs?: number
    /** The framed bytes the queue may hold before the oldest entity is flushed at once (`PENDING_DIGEST_BYTES` by default). */
    pendingDigestBytes?: number
}

/** A drain step hashes for about this long before the rest waits for the next task. */
const DRAIN_STEP_MS = 8
/** The most framed bytes the digest queue holds: a new install that would pass it flushes the oldest entity first. */
const PENDING_DIGEST_BYTES = 64 * 1024 * 1024

/** The units of one installed entity that still await their digests. `next` is the first one not yet visited. */
interface PendingDigests {
    readonly source: UnitSource
    readonly bytes: number
    readonly units: readonly { identity: string, type: UnitType, ref: Ref }[]
    next: number
}

export function createResidency(options: ResidencyOptions): Residency {
    const { backend } = options
    const { encoder, lists } = options.context
    const env = options.context.env ?? defaultKeyEnv
    // Entries by `u`, rebuilt only when the acknowledged encoding's shards are a different array.
    let indexedShards: unknown = null
    let entries = new Map<string, ShardEntry>()

    // After a failed build of the acknowledged encoding there is nothing to answer from: every answer below is the
    // fail-safe one (not found, unknown, a store failure), never `damaged`, which would invite a discard.
    function acknowledgedOrNull(): PreviousEncoding | null {
        try {
            return encoder.acknowledged()
        } catch (error) {
            if (error instanceof PreviousUnavailableError) {
                return null
            }
            throw error
        }
    }

    /** The failure of the build, or null while the acknowledged encoding is available. */
    function unavailableOf(): PreviousUnavailableError | null {
        try {
            encoder.acknowledged()
            return null
        } catch (error) {
            if (error instanceof PreviousUnavailableError) {
                return error
            }
            throw error
        }
    }

    function entryOf(u: string): ShardEntry | null {
        const shards = acknowledgedOrNull()?.objects?.shards
        if (shards === undefined) {
            return null
        }
        if (shards !== indexedShards) {
            entries = new Map()
            for (const shard of shards) {
                for (const entry of shard.entries) {
                    entries.set(entry.u, entry)
                }
            }
            indexedShards = shards
        }
        return entries.get(u) ?? null
    }

    async function readCharacter(u: string): Promise<ResidencyRead> {
        const unavailable = unavailableOf()
        if (unavailable !== null) {
            return { status: 'error', error: unavailable }
        }
        const entry = entryOf(u)
        if (entry === null) {
            return { status: 'error', kind: 'damaged', error: new Error(`The acknowledged encoding holds no entity ${u}.`) }
        }
        try {
            const manifestKey = encoder.manifestKey
            const read = await readEntityBytes(backend, entry, { manifestKey })
            switch (read.status) {
                case 'damaged':
                    return { status: 'error', kind: 'damaged', error: new Error(read.reason) }
                case 'too-new':
                    return { status: 'error', error: new Error(read.reason) }
                case 'unreadable':
                    return { status: 'error', error: read.cause }
                case 'moved':
                    // The commit key moved while alternatives were to be dropped: a refusal that changes nothing, never damage.
                    return { status: 'error', error: new Error('The saved data changed while the character was being read.') }
                case 'ok': {
                    const character = read.droppedAlt.length === 0
                        ? assembleCharacter(entry, read.source)
                        : createLeafFallback(read.droppedAlt, env.now).character(entry, read.source)
                    return { status: 'ok', value: { character }, entry, source: read.source, bytes: read.bytes, droppedAlt: read.droppedAlt }
                }
            }
        } catch (error) {
            // Units that passed their check but do not hold a character are damaged; anything else is the store failing.
            return error instanceof CodecAssembleError ? { status: 'error', kind: 'damaged', error } : { status: 'error', error }
        }
    }

    function hydrate(read: Extract<ResidencyRead, { status: 'ok' }>): void {
        const previous = acknowledgedOrNull()
        if (previous !== null) {
            hydrateEntityDigests(previous, read.entry, read.source)
        }
    }

    /** Whether every unit the entry names has its bytes in `source`; `readEntityBytes` reads `ok` only when each passed its check. */
    function everyUnitRead(read: Extract<ResidencyRead, { status: 'ok' }>): boolean {
        let complete = true
        registerEntityUnits(read.entry, (_identity, _type, ref) => {
            if (read.source.get(keyOfRef(ref)) === undefined) {
                complete = false
            }
        })
        return complete
    }

    /** Whether the core unit of the read parses as a current core whose body the entry alone can describe. */
    function coreIsUnsplit(read: Extract<ResidencyRead, { status: 'ok' }>): boolean {
        const bytes = checkedBytes(read.source, read.entry.core)
        if (bytes === undefined) {
            return false
        }
        const parsed = readUnit(bytes, UNIT_TYPE.characterCore)
        return parsed.status === 'ok' && !coreBodyIsSplit(parsed.value.body as { f?: object, a?: readonly unknown[] })
    }

    // The entities installed since the drain last emptied the queue, oldest first (map order), by `u`. Each holds the read's
    // bytes until its units have their digests, so `pendingBytes` is the memory the deferral costs.
    const pending = new Map<string, PendingDigests>()
    let pendingBytes = 0
    let drainScheduled = false
    const clock = options.clock ?? (() => performance.now())
    const scheduleDrain = options.scheduleDrain ?? ((step: () => void) => { setTimeout(step, 0) })
    const stepMs = options.drainStepMs ?? DRAIN_STEP_MS
    const bytesCap = options.pendingDigestBytes ?? PENDING_DIGEST_BYTES

    function release(u: string): void {
        const held = pending.get(u)
        if (held !== undefined) {
            pendingBytes -= held.bytes
            pending.delete(u)
        }
    }

    /**
     * Hydrates the queued units of `u` from where it stopped until `deadline` (every unit when null). The units are
     * given their digests in place on the acknowledged encoding as it is now, so an acknowledgement that carried them
     * or a fast-forward that replaced it is followed; a unit that moved is left as it is. The entity is released when
     * all its units were visited, or when there is no acknowledged encoding to hydrate.
     */
    function hydratePending(u: string, deadline: number | null): void {
        const held = pending.get(u)
        if (held === undefined) {
            return
        }
        const previous = acknowledgedOrNull()
        if (previous !== null) {
            const hydrator = digestHydrator(previous, held.source)
            while (held.next < held.units.length) {
                const unit = held.units[held.next]
                hydrator(unit.identity, unit.type, unit.ref)
                held.next++
                if (deadline !== null && clock() >= deadline) {
                    break
                }
            }
            if (held.next < held.units.length) {
                return
            }
        }
        release(u)
    }

    function drainStep(): void {
        drainScheduled = false
        const deadline = clock() + stepMs
        try {
            for (const u of [...pending.keys()]) {
                hydratePending(u, deadline)
                if (clock() >= deadline) {
                    break
                }
            }
        } catch (error) {
            // A fault of the hash leaves that entity's units without digests: the next pass rewrites them, which is safe.
            recordCaughtError('residency.drain', error)
            const first = pending.keys().next()
            if (!first.done) {
                release(first.value)
            }
        }
        if (pending.size > 0) {
            armDrain()
        }
    }

    function armDrain(): void {
        if (!drainScheduled) {
            drainScheduled = true
            scheduleDrain(drainStep)
        }
    }

    function flush(u?: string): void {
        if (pending.size === 0) {
            return
        }
        for (const key of u === undefined ? [...pending.keys()] : [u]) {
            hydratePending(key, null)
        }
    }

    /** Queues the units of a read for hydration. An entity already queued under the same `u` is replaced: the new read is its newer install. */
    function queueDigests(read: Extract<ResidencyRead, { status: 'ok' }>): void {
        const u = read.entry.u
        release(u)
        while (pending.size > 0 && pendingBytes + read.bytes > bytesCap) {
            const oldest = pending.keys().next().value as string
            flush(oldest)
            // Whatever the flush left of it is dropped, so the loop always shrinks the queue.
            release(oldest)
        }
        const units: { identity: string, type: UnitType, ref: Ref }[] = []
        registerEntityUnits(read.entry, (identity, type, ref) => { units.push({ identity, type, ref }) })
        pending.set(u, { source: read.source, bytes: read.bytes, units, next: 0 })
        pendingBytes += read.bytes
        armDrain()
    }

    /** The queued entities a `chaId` names in the acknowledged encoding (a shared id names every occurrence). */
    function flushOf(chaId: string): void {
        if (pending.size === 0) {
            return
        }
        const previous = acknowledgedOrNull()
        if (previous === null) {
            return
        }
        for (let occurrence = 0; ; occurrence++) {
            const u = previous.entities.get(`${chaId}#${occurrence}`)
            if (u === undefined) {
                return
            }
            flush(u)
        }
    }

    function installed(read: Extract<ResidencyRead, { status: 'ok' }>): void {
        try {
            queueDigests(read)
        } catch (error) {
            // Nothing is queued, so give the units their digests now: a unit left undigested is only ever rewritten, never wrongly kept.
            recordCaughtError('residency.queue', error)
            hydrate(read)
        }
        try {
            if (read.droppedAlt.length > 0 || !everyUnitRead(read)) {
                return
            }
            encoder.grantRestoreBasis?.(read.entry.u, read.entry, coreIsUnsplit(read))
        } catch {
            // No grant: the character's first pass encodes it whole, as it did before a restore could grant.
        }
    }

    // Module entries by handle, rebuilt only when the acknowledged encoding's module index is a different object.
    let indexedModules: unknown = null
    let moduleEntries = new Map<string, ModuleEntry>()

    function moduleEntryOf(handle: string): ModuleEntry | null {
        const index = acknowledgedOrNull()?.objects?.moduleIndex
        if (index === undefined) {
            return null
        }
        if (index !== indexedModules) {
            const handles = moduleHandles(index.entries)
            moduleEntries = new Map(index.entries.map((entry, position) => [handles[position], entry] as const))
            indexedModules = index
        }
        return moduleEntries.get(handle) ?? null
    }

    async function readModule(handle: string): Promise<ResidencyModuleRead> {
        const unavailable = unavailableOf()
        if (unavailable !== null) {
            return { status: 'error', reason: 'unreadable', error: unavailable }
        }
        const entry = moduleEntryOf(handle)
        if (entry === null) {
            return { status: 'error', reason: 'no-entry', error: new Error(`The acknowledged encoding holds no module ${handle}.`) }
        }
        try {
            const read = await readModuleBytes(backend, entry)
            switch (read.status) {
                case 'damaged':
                    return { status: 'error', reason: 'damaged', error: new Error(read.reason) }
                case 'too-new':
                    return { status: 'error', reason: 'too-new', error: new Error(read.reason) }
                case 'unreadable':
                    return { status: 'error', reason: 'unreadable', error: read.cause }
                case 'ok':
                    return { status: 'ok', value: assembleModule(entry, read.source), handle, entry, source: read.source, bytes: read.bytes }
            }
        } catch (error) {
            // A unit that passed its check but does not hold a module is damaged; anything else is the store failing.
            return error instanceof CodecAssembleError
                ? { status: 'error', reason: 'damaged', error }
                : { status: 'error', reason: 'unreadable', error }
        }
    }

    // The length and payload print of the module unit each handle was last read from; only a record of the unit the acknowledged encoding holds counts.
    const prints = new Map<string, StoredPayloadPrint>()

    function hydrateModule(read: Extract<ResidencyModuleRead, { status: 'ok' }>): void {
        const previous = acknowledgedOrNull()
        if (previous === null) {
            return
        }
        hydrateModuleDigests(previous, read.entry, read.handle, read.source)
        try {
            const unit = previous.units.get(`${IDENTITY.module}${read.handle}`)
            const unitKey = keyOfRef(read.entry.unit)
            if (unit === undefined || unit.digest === undefined || unit.key !== unitKey) {
                return
            }
            const held = prints.get(read.handle)
            if (held !== undefined && held.unitKey === unitKey && held.digest === unit.digest) {
                return
            }
            const frame = checkedBytes(read.source, read.entry.unit)
            if (frame === undefined) {
                return
            }
            const payload = frame.subarray(FRAME_HEADER_BYTES, frame.length - 4)
            prints.set(read.handle, Object.freeze({ unitKey, digest: unit.digest, length: payload.length, print: payloadPrint(payload) }))
        } catch {
            prints.delete(read.handle)
        }
    }

    function storedPrintOf(handle: string): StoredPayloadPrint | null {
        try {
            const entry = moduleEntryOf(handle)
            const held = prints.get(handle)
            if (entry === null || held === undefined) {
                return null
            }
            return storedPrintHolds(entry, handle, encoder.acknowledged(), lists.moduleListVersions, held) ? held : null
        } catch {
            return null
        }
    }

    return {
        entryOf,
        moduleEntryOf,
        readModule,
        hydrateModule,
        storedPrintOf,
        moduleIsStored(handle, module) {
            const print = storedPrintOf(handle)
            return print !== null && payloadIsStored(module, print)
        },
        readCharacter,
        async load(u) {
            const read = await readCharacter(u)
            if (read.status === 'ok') {
                hydrate(read)
            }
            return read
        },
        hydrate,
        installed,
        flush,
        // A save attempt whose outcome is unknown may have landed with newer units than the acknowledged encoding holds, so
        // the acknowledged encoding is not yet what a stub made from it would be carried against: no character is judged then.
        verdict(slot) {
            try {
                if (encoder.pendingKey !== null) {
                    return 'unknown'
                }
                // A unit without its digest answers `unknown`, so the character's queued units are hydrated before it is judged.
                flushOf(String((slot as { chaId?: unknown }).chaId ?? ''))
                return characterMatchesAcknowledged(slot, { env, lists, previous: encoder.acknowledged() })
            } catch (error) {
                if (error instanceof PreviousUnavailableError) {
                    return 'unknown'
                }
                throw error
            }
        },
        stubFor(slot) {
            const previous = acknowledgedOrNull()
            if (previous === null) {
                return null
            }
            const chaId = String((slot as { chaId?: unknown }).chaId ?? '')
            const u = previous.entities.get(`${chaId}#0`)
            const entry = u === undefined || previous.entities.has(`${chaId}#1`) ? null : entryOf(u)
            return entry === null ? null : stubFromEntry(overlayStub(entry, slot))
        },
        // Same guard as `verdict`: a pending attempt may have landed newer units than the acknowledged encoding names.
        moduleVerdict(slot, handle, liveHandles) {
            try {
                return encoder.pendingKey === null
                    ? moduleMatchesAcknowledged(slot, handle, liveHandles, { env, lists, previous: encoder.acknowledged() })
                    : { verdict: 'unknown' }
            } catch (error) {
                if (error instanceof PreviousUnavailableError) {
                    return { verdict: 'unknown' }
                }
                throw error
            }
        },
    }
}
