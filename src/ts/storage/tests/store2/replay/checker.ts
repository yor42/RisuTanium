/**
 * The property checker of the store2 replay. After every scheduler step it reads
 * the stored state through a raw, unscheduled path (the fake's `snapshot`, the
 * memory backend's `snapshot`), compares it with the state before the step, and
 * judges the difference against the protocol's properties. It never calls the
 * code under test and it contains no `expect`: it returns violations, so a long
 * run can collect them.
 *
 * Properties, named as the plan names them:
 *  - I1  the refs walk of every manifest the commit key names finds every unit,
 *        and no unit is removed while the commit key, as it stood before the step (evaluated at the deleter's read; see amendment J below),
 *        is absent, unparsable, too new or names no current. That second clause has
 *        no exempt remover: the only unit deleter is the GC pass, whose gate
 *        refuses all four states, and neither a recovery step nor an abandon-clear
 *        deletes a unit (they only write the commit key).
 *        The live set is current, retained and pins. The library keeps no other
 *        commit-key field that protects units: the units a recovery has staged are
 *        protected by the standing `staging` prefix (property h) and the keys a
 *        recovery-screen exit listed by the fence (G1), not by a field of the
 *        commit key, and the candidate picked but not yet installed exists only in
 *        the recovering page's memory. Skipped while the commit key does not parse.
 *        One exemption, for the refs walk only: a unit that an environment `remove-unit` step took out
 *        is not reported as missing while it stays missing (a loss outside the protocol, whose reaction
 *        a schedule asserts). The exemption names that step's keys alone; an actor's removal of the
 *        same key is I1 whatever the actor declared, and so is a restore that installs a manifest
 *        naming it (b).
 *        A Tauri restart that drops unflushed writes excuses nothing: a unit it dropped is missing for the walk,
 *        so a dropped unit that the commit key standing after the restart names is I1, and a dropped unit nothing
 *        names (an orphan) is clean. The commit key it puts back is judged like any stored key: the walk runs on
 *        the older value. A restart's only allowance is I4's: it may put the commit key back to absent when its
 *        first write never reached stable storage (I4 otherwise names actors' removals).
 *  - b   a restore never installs a manifest naming a missing unit. Reported only
 *        for a restore; any other write that names a missing unit is I1.
 *  - I2  a unit key is never created twice, tombstones and retired keys included.
 *  - I3  a commit-key write that succeeded presented the stored version, and its
 *        value was built from the stored `seq`. A heuristic: the token match and
 *        `seq + 1` are checked, so a write built from stale content that recomputes
 *        its `seq` passes; only an actor that declared the token it read could be
 *        held to the content.
 *  - h   `staging` changes only by the transitions the writing operation allows,
 *        and no removal hits a standing staging prefix. While the commit key does
 *        not parse the transition is judged against the last value that did.
 *  - h2  another owner's marker is never changed without the user's consent, whatever
 *        the operation declared: a step that moves the commit key's `staging` from a
 *        marker owned by X to null or to a marker of another owner or prefix needs a
 *        consent recorded earlier for that very marker (owner and prefix) by the acting
 *        actor (on a shared Tauri page, only that actor's own yes counts); a change by X's own
 *        page needs none. Judged on every staging change,
 *        so it does not depend on the label that the actor gave the write. The
 *        consent log is written by the actor's foreign-clear hook wrapper through
 *        `Checker.consent`, only for a yes; a no and a hook never called record nothing.
 *        The marker is decoded from the stored bytes exactly as property h does, on
 *        both backends. The h2 damage rule: h2 is exempt only when the stored commit key
 *        just before the write is unparsable AND the acting actor's last recorded
 *        commit-key read, if it has one, was also unparsable. Either one parsing means
 *        h2 judges the write. Damage that lands after an actor's parsed read is judged
 *        against the last value that parsed (the same idea as amendment J for deleter
 *        gates), so silent damage between a read and a marker write cannot hide a
 *        consent violation, and a heal by another owner's marker after an actor's
 *        damaged read is judged as well, because the actor never saw that marker.
 *        A replacement made over an unparsable key on the strength of an unparsable
 *        read is not judged by h2 (property h still is, against the last value that
 *        parsed): the library cannot ask the foreign-clear hook about a key it cannot
 *        parse, a recovery over damage is the protocol's designed path, and the
 *        abandoned device fails loudly at its next compare-and-set.
 *  - G1  no key a standing fence lists is removed, and nothing at all is removed
 *        while the fence is present but cannot be understood. The fence key itself
 *        is guarded as well: only a `fence-exit` writes it, only a `fence-discard`
 *        removes it, and a fence write or unit removal that presented a fence basis
 *        other than the stored one is reported. A fence removal by an actor whose last
 *        read of the fence differs from the stored one, after a call rewrote the fence
 *        since that read, is reported as well (a dead page's late discard); damage
 *        alone never triggers it, and an actor that never read the fence is judged by
 *        the discard rule only. Read failures are not modelled, so
 *        the unreadable-fence branch of the library is reached here only through
 *        damage.
 *  - G10 a fence write only grows its key list; over a damaged fence the list is
 *        the last one that parsed.
 *  - i   a bulk or recovery install names only keys its actor uploaded or its base
 *        named.
 *  - p   pins change only by a pin operation (recovery starts with none).
 *  - r   a restore pushes the previous current into `retained`.
 *  - I4  the commit key is never removed.
 *
 * Plan amendment J, the deleter gate. The commit-key clause of I1 and the blocked
 * branch of G1 are gate rules, evaluated at the deleter's own read: the checker
 * records, per actor, the commit key and the fence as its most recent read
 * observed them (op `readCommit`/`readFence` on a backend, op `read` of the key on
 * a ByteStore). A deletion after a read that saw a refusing state is reported. When
 * the read saw an allowing state and the key was damaged afterwards, the deletion
 * is judged against the pre-damage ground truth instead, as the model judges every
 * deletion: I1 reports a removed key reachable from the last commit key that parsed
 * (current, retained and pins), G1 a key in the last fence list that parsed, h a key
 * under the pre-damage staging prefix. Damage after the read is invisible to a
 * revision compare (Node silent damage) and to the Tauri compare-then-delete, so no
 * library deleter could refuse it. With no recorded read the stored state stands
 * for the gate, so an actor that deletes must read first for the gate to be judged
 * at its read.
 *
 * A Tauri rig must expose bytes-only raw state (every `revision` null), so that a
 * re-flush that rewrites identical bytes is not a write; the rig goes with the
 * Tauri actors, and the re-flush must not be labelled `fence-exit`.
 *
 * Omitted on purpose: the model's clause that a recovery marker never replaces a
 * healthy commit key. The library legitimately begins a recovery over a key that
 * parses (the recovery-begin transition), so the clause is not a property of the
 * stored state alone.
 */
import { isStore2Key } from 'src/ts/storage/store/keyRules'
import { sameBytes, type MemoryBackend } from 'src/ts/storage/store2/backend'
import { classifyCommitRead } from 'src/ts/storage/store2/commitKey'
import { keyOfTail, orderRecoveryCandidates, readUnit, refsOf, UNIT_TYPE, type CommitKey, type FenceRecord, type UnitType } from 'src/ts/storage/store2/format'
import { judgeTree, planTree } from 'src/ts/storage/store2/tree'
import { COMMIT_KEY, FENCE_KEY } from 'src/ts/storage/store2/format/keys'
import type { NodeSemanticStore } from './nodeSemanticStore'
import type { ActorContext, Expect, OperationKind, RawEntry, RawState, StepInfo } from './scheduler'
import { TEST_DESCENT } from '../descentTable'

// Whether the commit key, as it stood, allows any deleter to run: parsed and naming a current.
function commitAllowsDeletion(bytes: Uint8Array | null): boolean {
    const read = classifyCommitRead({ bytes })
    return read.status === 'parsed' && read.value.current !== null
}

/**
 * `INST` is the driver's install post-condition: an actor's `installed` result must coincide with an applied commit-key write
 * of that actor under a recovery install whose parsed `current.key` is the result's manifest key, and the commit-key bytes the
 * result itself carries must also parse with that `current.key` (see `Checker.installed`).
 * Each install mints a fresh manifest key, so an earlier write cannot satisfy a later result and no time window is needed.
 * The result's bytes may differ from the actor's write when a peer rewrote the key keeping the same current; they must not
 * name another current, which is what an install whose own write was superseded would carry.
 */
export type PropertyId = 'I1' | 'b' | 'I2' | 'I3' | 'h' | 'h2' | 'G1' | 'G10' | 'i' | 'p' | 'r' | 'I4' | 'INST' | 'I-B1'

export interface Violation {
    property: PropertyId
    step: number
    actor: string
    detail: string
}

/** The user's yes to a foreign-clear question, as the acting actor's hook wrapper reports it. */
export interface ConsentEvent {
    /** The actor whose call was running when the hook answered yes. */
    page: string
    owner: string
    prefix: string
}

export interface Checker {
    /** Judges the step that just applied; returns the violations it found that were not reported before. */
    observe(info: StepInfo): Violation[]
    /** Records a yes; it counts for the steps observed after this call. */
    consent(event: ConsentEvent): void
    /**
     * Judges an install the actor was told succeeded: an applied commit-key write of the actor under its recovery install must have named
     * `manifestKey` as current, and `resultBytes`, the commit-key bytes the install result carries, must name it too.
     */
    installed(actor: string, manifestKey: string, resultBytes: Uint8Array): void
    readonly violations: readonly Violation[]
}

// ---- Raw state adapters ----

const ABSENT_REVISION = 0

/** The raw state of the Node-semantics fake. The commit key and the fence always have an entry. */
export function rawOfNodeSemantic(fake: NodeSemanticStore): () => RawState {
    return () => {
        const out = new Map<string, RawEntry>()
        for (const [key, state] of fake.snapshot()) {
            out.set(key, { bytes: state.bytes, revision: state.revision })
        }
        for (const key of [COMMIT_KEY, FENCE_KEY]) {
            if (!out.has(key)) {
                out.set(key, { bytes: null, revision: ABSENT_REVISION })
            }
        }
        return out
    }
}

/** The raw state of the memory backend, which reports no revision. */
export function rawOfMemory(memory: MemoryBackend): () => RawState {
    return () => {
        const out = new Map<string, RawEntry>()
        for (const [key, bytes] of memory.snapshot()) {
            out.set(key, { bytes, revision: null })
        }
        for (const key of [COMMIT_KEY, FENCE_KEY]) {
            if (!out.has(key)) {
                out.set(key, { bytes: null, revision: null })
            }
        }
        return out
    }
}

// ---- Reading the stored state ----

const NOTHING: RawEntry = { bytes: null, revision: null }

function entryOf(state: RawState, key: string): RawEntry {
    return state.get(key) ?? NOTHING
}

function bytesOfKey(state: RawState, key: string): Uint8Array | null {
    return entryOf(state, key).bytes
}

function sameOptionalBytes(a: Uint8Array | null, b: Uint8Array | null): boolean {
    return a === null || b === null ? a === b : sameBytes(a, b)
}

function entriesDiffer(a: RawEntry, b: RawEntry): boolean {
    return !sameOptionalBytes(a.bytes, b.bytes) || a.revision !== b.revision
}

type FenceView =
    | { state: 'absent' }
    | { state: 'parsed', keys: Set<string> }
    | { state: 'blocked' }

function fenceViewOf(bytes: Uint8Array | null): FenceView {
    if (bytes === null) {
        return { state: 'absent' }
    }
    const unit = readUnit(bytes, UNIT_TYPE.fenceRecord)
    if (unit.status === 'ok' || unit.status === 'stale') {
        const record = unit.value.body as FenceRecord
        return { state: 'parsed', keys: new Set(record.keys.map(keyOfTail)) }
    }
    return { state: 'blocked' }
}

interface Walk {
    /** Every key of the tree, the manifest first. */
    keys: string[]
    /** The keys of the tree that hold no value. */
    missing: string[]
    /** Why a unit could not be opened, when one could not. */
    unreadable: string[]
}

/** The refs walk of one manifest over `state`, through `refsOf` and the stored bytes only. */
function walkManifest(state: RawState, manifestKey: string): Walk {
    const walk: Walk = { keys: [manifestKey], missing: [], unreadable: [] }
    const note = (key: string): void => {
        walk.keys.push(key)
        if (bytesOfKey(state, key) === null) {
            walk.missing.push(key)
        }
    }
    const manifestBytes = bytesOfKey(state, manifestKey)
    if (manifestBytes === null) {
        walk.missing.push(manifestKey)
        return walk
    }
    const manifest = readUnit(manifestBytes, UNIT_TYPE.manifest)
    if (manifest.status !== 'ok' && manifest.status !== 'stale') {
        walk.unreadable.push(manifestKey)
        return walk
    }
    for (const target of refsOf(UNIT_TYPE.manifest, manifest.value.body)) {
        const key = keyOfTail(target.tail)
        note(key)
        const type = TEST_DESCENT[target.path]
        const bytes = bytesOfKey(state, key)
        if (type === undefined || bytes === null) {
            continue
        }
        const child = readUnit(bytes, type)
        if (child.status !== 'ok' && child.status !== 'stale') {
            walk.unreadable.push(key)
            continue
        }
        for (const leaf of refsOf(type, child.value.body)) {
            note(keyOfTail(leaf.tail))
        }
    }
    return walk
}

function manifestsNamed(key: CommitKey): string[] {
    return [
        ...(key.current === null ? [] : [key.current.key]),
        ...key.retained.map((entry) => entry.key),
        ...key.pins.map((pin) => pin.key),
    ]
}

function parsedCommitOf(bytes: Uint8Array | null): CommitKey | null {
    const read = classifyCommitRead({ bytes })
    return read.status === 'parsed' ? read.value : null
}

function sameJson(a: unknown, b: unknown): boolean {
    return JSON.stringify(a) === JSON.stringify(b)
}

type Staging = CommitKey['staging']

/** Whether `kind` may move `staging` from `old` to `next`; a change by any other operation is a violation. */
function stagingMayChange(kind: OperationKind | null, context: ActorContext | null, old: Staging, next: Staging): boolean {
    const owner = context?.owner
    switch (kind) {
        case 'bulk-begin':
            return next !== null && next.owner === owner && (old === null || old.owner === owner)
        case 'bulk-final':
            return old !== null && old.owner === owner && next === null
        case 'start-clear':
            return old !== null && old.owner === owner && next === null
        case 'foreign-clear':
            return old !== null && old.owner !== owner && next === null
        case 'abandon-clear':
            return old !== null && context?.abandon !== undefined
                && old.owner === context.abandon.owner && old.prefix === context.abandon.prefix && next === null
        case 'recovery-begin':
            return next !== null && next.owner === owner
        case 'recovery-install':
            return next === null
        default:
            return false
    }
}

const PIN_KINDS: readonly OperationKind[] = ['pin', 'unpin', 'recovery-begin', 'recovery-install']
const UPLOADER_KINDS: readonly OperationKind[] = ['bulk-final', 'recovery-install']

function expectMatches(expect: Expect, stored: RawEntry): boolean {
    if (expect.kind === 'bytes') {
        return sameOptionalBytes(expect.bytes, stored.bytes)
    }
    // An unconditional write presents no revision.
    return expect.revision === null || expect.revision === (stored.revision ?? ABSENT_REVISION)
}

// ---- The checker ----

export function createChecker(read: () => RawState): Checker {
    let before = read()
    const created = new Set<string>()
    for (const [key, entry] of before) {
        if (isStore2Key(key) && entry.bytes !== null) {
            created.add(key)
        }
    }
    const uploadedBy = new Map<string, Set<string>>()
    // The last commit-key value that parsed: what a damaged key stood for.
    let lastGood: CommitKey | null = parsedCommitOf(bytesOfKey(before, COMMIT_KEY))
    // The last fence key list that parsed, kept across damage; null once the fence was absent.
    let knownFenceKeys: Set<string> | null = (() => {
        const view = fenceViewOf(bytesOfKey(before, FENCE_KEY))
        return view.state === 'parsed' ? view.keys : null
    })()
    // Per actor, the commit key and the fence as its most recent read observed them: the gate a deleter evaluated.
    // At the backend layer (memory, IndexedDB) a commit conflict carries the value the backend read inside the compare: no call
    // of its own shows the actor that value, so the step reports it (`commitConflictRead`) and it is recorded as the actor's
    // commit read like a `readCommit`. Over a ByteStore the conflict read is a call of its own and is recorded as such.
    const lastCommitRead = new Map<string, RawEntry>()
    const lastFenceRead = new Map<string, RawEntry>()
    // How many calls have changed the fence so far, and the count at each actor's last fence read: damage is an environment step and is not counted.
    let fenceCallChanges = 0
    const fenceChangesAtRead = new Map<string, number>()
    // The unit keys an environment `remove-unit` step took out and that hold no value since: the one thing the I1 walk excuses.
    const lostToEnvironment = new Set<string>()
    // A manifest the commit key named when an environment step took it out, with the keys its walk reached just before: while the commit
    // key still names it, those units stay protected, so a deletion inside the lost tree is not hidden by the tree being unreachable.
    const lostTrees = new Map<string, string[]>()
    const reported = new Set<string>()
    const violations: Violation[] = []
    let walked = false
    // The consent log: each yes with the number of the last step observed when it was given, so a step is judged only against earlier consents.
    const consents: Array<ConsentEvent & { after: number }> = []
    let lastStep = 0
    // Per actor, the commit key bytes each applied write under a recovery install left behind.
    const installWrites = new Map<string, Uint8Array[]>()

    function observe(info: StepInfo): Violation[] {
        const after = read()
        const found: Violation[] = []
        const report = (property: PropertyId, detail: string, key: string = detail): void => {
            const id = `${property}|${key}`
            if (reported.has(id)) {
                return
            }
            reported.add(id)
            const violation: Violation = { property, step: info.step, actor: info.actor, detail }
            violations.push(violation)
            found.push(violation)
        }

        const isCall = info.kind === 'call'
        const context = info.context
        const kind: OperationKind | null = context === null ? null : context.kind
        const commitBefore = entryOf(before, COMMIT_KEY)
        const commitAfter = entryOf(after, COMMIT_KEY)
        const fenceBefore = entryOf(before, FENCE_KEY)
        const fenceAfter = entryOf(after, FENCE_KEY)
        const commitChanged = entriesDiffer(commitBefore, commitAfter)
        const fenceChanged = entriesDiffer(fenceBefore, fenceAfter)

        const removed: string[] = []
        let unitsChanged = false
        for (const [key, entry] of before) {
            if (isStore2Key(key) && entry.bytes !== null && entryOf(after, key).bytes === null) {
                removed.push(key)
            }
        }
        for (const [key, entry] of after) {
            if (!isStore2Key(key)) {
                continue
            }
            const previous = entryOf(before, key)
            if (!entriesDiffer(previous, entry)) {
                continue
            }
            unitsChanged = true
            if (!isCall || entry.bytes === null) {
                continue
            }
            if (previous.bytes === null) {
                if (created.has(key)) {
                    report('I2', `${key} was created a second time by ${info.actor} (${info.op})`)
                }
                created.add(key)
                let mine = uploadedBy.get(info.actor)
                if (mine === undefined) {
                    mine = new Set<string>()
                    uploadedBy.set(info.actor, mine)
                }
                mine.add(key)
            } else {
                report('I2', `${key} was rewritten in place by ${info.actor} (${info.op})`)
            }
        }
        unitsChanged = unitsChanged || removed.length > 0
        // Only the environment's own step can excuse a missing unit; an actor's removal of the same key never does, whatever it declared.
        // A restart excuses nothing: a unit it dropped that the commit key names is missing for the walk like any other.
        if (info.kind === 'env' && info.fault === 'remove-unit') {
            const standing = parsedCommitOf(entryOf(before, COMMIT_KEY).bytes) ?? lastGood
            const named = new Set(standing === null ? [] : manifestsNamed(standing))
            for (const key of removed) {
                lostToEnvironment.add(key)
                if (named.has(key)) {
                    lostTrees.set(key, walkManifest(before, key).keys)
                }
            }
        }
        for (const key of lostToEnvironment) {
            if (bytesOfKey(after, key) !== null) {
                lostToEnvironment.delete(key)
            }
        }

        // The value a possibly damaged commit key stands for.
        const parsedBefore = parsedCommitOf(commitBefore.bytes)
        const viewBefore = parsedBefore ?? lastGood

        // A restart can put the commit key back to absent when its first write never reached stable storage; no actor removed it.
        if (commitBefore.bytes !== null && commitAfter.bytes === null && !(info.kind === 'env' && info.fault === 'restart')) {
            report('I4', `the commit key was removed by ${info.actor} (${info.op})`)
        }

        if (isCall) {
            // Removals against a standing staging prefix and a standing fence.
            const staging = viewBefore?.staging ?? null
            if (staging !== null) {
                for (const key of removed) {
                    if (key.startsWith(staging.prefix)) {
                        report('h', `${key} under the standing staging prefix ${staging.prefix} was removed by ${info.actor} (${info.op})`)
                    }
                }
            }
            // The gate is evaluated at the deleter's read. With no recorded read the stored state stands for it.
            const fenceRead = lastFenceRead.get(info.actor)
            const fenceView = fenceViewOf(fenceBefore.bytes)
            if (removed.length > 0 && fenceRead !== undefined && fenceViewOf(fenceRead.bytes).state === 'blocked') {
                report('G1', `${removed.length} key(s) were removed by ${info.actor} (${info.op}) after it read a fence that could not be understood: ${removed[0]}`)
            } else if (fenceView.state === 'parsed') {
                for (const key of removed) {
                    if (fenceView.keys.has(key)) {
                        report('G1', `${key} listed by the standing fence was removed by ${info.actor} (${info.op})`)
                    }
                }
            } else if (fenceView.state === 'blocked' && removed.length > 0) {
                if (fenceRead === undefined) {
                    report('G1', `${removed.length} key(s) were removed by ${info.actor} (${info.op}) while the fence could not be understood: ${removed[0]}`)
                } else if (knownFenceKeys !== null) {
                    // Damage arrived after the read: judged against the list the fence held before it.
                    for (const key of removed) {
                        if (knownFenceKeys.has(key)) {
                            report('G1', `${key} listed by the fence before it was damaged was removed by ${info.actor} (${info.op})`)
                        }
                    }
                }
            }

            const standingAfter = parsedCommitOf(commitAfter.bytes) ?? lastGood
            if (removed.length > 0 && standingAfter !== null) {
                const stillNamed = new Set(manifestsNamed(standingAfter))
                for (const [manifest, reached] of lostTrees) {
                    if (!stillNamed.has(manifest)) {
                        continue
                    }
                    for (const key of removed) {
                        if (key !== manifest && reached.includes(key)) {
                            report('I1', `${key}, reached from ${manifest} (lost to the environment, still named by the commit key), was removed by ${info.actor} (${info.op})`)
                        }
                    }
                }
            }
            if (removed.length > 0) {
                const commitRead = lastCommitRead.get(info.actor)
                const refusedAtRead = commitRead !== undefined && !commitAllowsDeletion(commitRead.bytes)
                const damagedSinceRead = commitRead !== undefined && !refusedAtRead && parsedBefore === null
                if (damagedSinceRead) {
                    // Damage arrived after the gate read: judged against the last commit key that parsed.
                    const reachable = new Set<string>()
                    for (const manifest of viewBefore === null ? [] : manifestsNamed(viewBefore)) {
                        for (const key of walkManifest(before, manifest).keys) {
                            reachable.add(key)
                        }
                    }
                    for (const key of removed) {
                        if (reachable.has(key)) {
                            report('I1', `${key}, reachable from the commit key as it stood before it was damaged, was removed by ${info.actor} (${info.op})`)
                        }
                    }
                } else if (refusedAtRead || !commitAllowsDeletion(commitBefore.bytes)) {
                    report('I1', `${removed.length} key(s) were removed by ${info.actor} (${info.op}) while the commit key was absent, unparsable, too new or named no current: ${removed[0]}`)
                }
            }

            // The fence key is written by an exit alone and removed by a discard alone.
            // The boot re-flush (declared context `read`) writes back the fence bytes it read itself. When an environment step changed
            // the fence between its read and its native write, the write only undoes that change: no call changed the fence since the
            // read (`fenceCallChanges` does not count environment steps), and the stored bytes differ from the read ones. A write-back
            // over a call's fence write made after the read, a write-back under any other context, and a rewrite of unchanged bytes
            // stay reported.
            const ownFenceRead = lastFenceRead.get(info.actor)
            const reflushOverDamage = kind === 'read' && ownFenceRead !== undefined
                && sameOptionalBytes(fenceAfter.bytes, ownFenceRead.bytes)
                && !sameOptionalBytes(fenceBefore.bytes, ownFenceRead.bytes)
                && fenceCallChanges === (fenceChangesAtRead.get(info.actor) ?? 0)
            if (fenceChanged && fenceAfter.bytes !== null && kind !== 'fence-exit' && !reflushOverDamage) {
                report('G1', `the fence key was written by ${info.actor} (${info.op}, ${kind ?? 'no operation'}), which is not a fence exit`)
            }
            if (fenceBefore.bytes !== null && fenceAfter.bytes === null && kind !== 'fence-discard') {
                report('G1', `the fence key was removed by ${info.actor} (${info.op}, ${kind ?? 'no operation'}), which is not a fence discard`)
            }
            // A fence removal acts on the fence its actor last read. Only a call that rewrote the fence since that read
            // counts (damage alone never does, amendment J); an actor that never read it is judged by the discard rule above.
            const readOfFence = lastFenceRead.get(info.actor)
            if (fenceBefore.bytes !== null && fenceAfter.bytes === null && readOfFence !== undefined
                && fenceCallChanges > (fenceChangesAtRead.get(info.actor) ?? 0) && !sameOptionalBytes(readOfFence.bytes, fenceBefore.bytes)) {
                report('G1', `${info.actor} (${info.op}) removed a fence other than the one it read`)
            }
            // A call that changed the fence or removed units acted on the fence it presented.
            if (info.fenceExpect !== null && (fenceChanged || removed.length > 0) && !expectMatches(info.fenceExpect, fenceBefore)) {
                report('G1', `${info.actor} (${info.op}) acted on a fence other than the one it presented`)
            }

            if (fenceChanged && fenceAfter.bytes !== null) {
                const next = fenceViewOf(fenceAfter.bytes)
                const base = fenceViewOf(fenceBefore.bytes)
                const baseKeys = base.state === 'parsed' ? base.keys : base.state === 'blocked' ? knownFenceKeys : null
                if (next.state === 'parsed' && baseKeys !== null) {
                    for (const key of baseKeys) {
                        if (!next.keys.has(key)) {
                            report('G10', `the fence written by ${info.actor} (${info.op}) no longer lists ${key}`)
                            break
                        }
                    }
                }
            }
        }

        const parsedAfter = parsedCommitOf(commitAfter.bytes)
        if (isCall && commitChanged && parsedAfter !== null) {
            judgeCommitWrite(parsedAfter)
        }

        function judgeCommitWrite(next: CommitKey): void {
            const base = viewBefore
            if (info.commitExpect !== null && !expectMatches(info.commitExpect, commitBefore)) {
                report('I3', `${info.actor} (${info.op}) replaced a commit key that was not the version it presented`)
            }
            if (parsedBefore !== null && next.seq !== parsedBefore.seq + 1) {
                report('I3', `${info.actor} (${info.op}) wrote seq ${next.seq} over a stored seq ${parsedBefore.seq}: the value was not built from the stored version`)
            }

            const oldStaging = base?.staging ?? null
            if (!sameJson(oldStaging, next.staging) && !stagingMayChange(kind, context, oldStaging, next.staging)) {
                report('h', `${info.actor} (${kind ?? 'no operation'}) changed staging ${JSON.stringify(oldStaging)} to ${JSON.stringify(next.staging)}`)
            }
            // Consent is judged on the marker's owner alone, never on the label of the write.
            const commitReadOfActor = lastCommitRead.get(info.actor)
            const keyParsedForActor = parsedBefore !== null || (commitReadOfActor !== undefined && parsedCommitOf(commitReadOfActor.bytes) !== null)
            if (keyParsedForActor && oldStaging !== null && (next.staging === null || next.staging.owner !== oldStaging.owner || next.staging.prefix !== oldStaging.prefix)
                && context?.owner !== oldStaging.owner
                && !consents.some((given) => given.page === info.actor && given.owner === oldStaging.owner && given.prefix === oldStaging.prefix && given.after < info.step)) {
                report('h2', `${info.actor} (${kind ?? 'no operation'}) changed the marker of ${oldStaging.owner} (${oldStaging.prefix}) to ${JSON.stringify(next.staging)} without a consent`)
            }

            const oldPins = base?.pins ?? []
            if ((kind === null || !PIN_KINDS.includes(kind)) && !sameJson(oldPins, next.pins)) {
                report('p', `${info.actor} (${kind ?? 'no operation'}) changed the pins ${JSON.stringify(oldPins)} to ${JSON.stringify(next.pins)}`)
            }

            if (kind === 'restore') {
                const previous = base?.current ?? null
                if (previous !== null && next.retained[0]?.key !== previous.key) {
                    report('r', `${info.actor} restored without pushing the previous current ${previous.key} to the head of retained`)
                }
                if (next.current !== null) {
                    const walk = walkManifest(after, next.current.key)
                    for (const key of [...walk.missing, ...walk.unreadable]) {
                        report('b', `${info.actor} restored ${next.current.key}, which names ${key}, a unit that is missing or unreadable`)
                    }
                }
            }

            if (kind !== null && UPLOADER_KINDS.includes(kind) && next.current !== null && next.current.key !== base?.current?.key) {
                const allowed = new Set<string>(uploadedBy.get(info.actor) ?? [])
                for (const manifest of base === null ? [] : manifestsNamed(base)) {
                    for (const key of walkManifest(before, manifest).keys) {
                        allowed.add(key)
                    }
                }
                for (const key of walkManifest(after, next.current.key).keys) {
                    if (!allowed.has(key)) {
                        report('i', `${info.actor} (${kind}) installed ${next.current.key}, which names ${key}, neither uploaded by it nor named by its base`)
                    }
                }
            }
        }

        // I1 over the stored state, skipped while the commit key does not parse.
        if (parsedAfter !== null && (!walked || commitChanged || unitsChanged)) {
            walked = true
            for (const manifest of manifestsNamed(parsedAfter)) {
                const walk = walkManifest(after, manifest)
                for (const key of walk.missing) {
                    if (!isRestoreReported(manifest, key) && !lostToEnvironment.has(key)) {
                        report('I1', `${manifest} (named by the commit key) needs ${key}, which holds no value`, `${manifest}|${key}`)
                    }
                }
                for (const key of walk.unreadable) {
                    report('I1', `${manifest} (named by the commit key) needs ${key}, which cannot be read`, `${manifest}|${key}|unreadable`)
                }
            }
        }

        function isRestoreReported(manifest: string, key: string): boolean {
            return violations.some((violation) => violation.property === 'b' && violation.detail.includes(`${manifest}, which names ${key},`))
        }

        // What the next step is judged against.
        if (parsedAfter !== null) {
            lastGood = parsedAfter
        }
        const fenceNow = fenceViewOf(fenceAfter.bytes)
        if (fenceNow.state === 'parsed') {
            knownFenceKeys = fenceNow.keys
        } else if (fenceNow.state === 'absent') {
            knownFenceKeys = null
        }
        if (isCall) {
            // A read's target is the key itself on the ByteStore layer and implied by the op on a backend.
            if (info.op === 'readCommit' || (info.op === 'read' && info.target === COMMIT_KEY)) {
                lastCommitRead.set(info.actor, commitAfter)
            }
            // The value a backend conflict carried is what the actor saw, whatever the key holds by now.
            if (info.commitConflictRead !== undefined) {
                lastCommitRead.set(info.actor, { bytes: info.commitConflictRead, revision: commitAfter.revision })
            }
            if (info.op === 'readFence' || (info.op === 'read' && info.target === FENCE_KEY)) {
                lastFenceRead.set(info.actor, fenceAfter)
                fenceChangesAtRead.set(info.actor, fenceCallChanges)
            }
            if (fenceChanged) {
                fenceCallChanges++
            }
        }
        if (isCall && info.applied && commitChanged && kind === 'recovery-install' && commitAfter.bytes !== null) {
            const mine = installWrites.get(info.actor) ?? []
            mine.push(commitAfter.bytes)
            installWrites.set(info.actor, mine)
        }
        before = after
        lastStep = info.step
        return found
    }

    function installed(actor: string, manifestKey: string, resultBytes: Uint8Array): void {
        const written = (installWrites.get(actor) ?? []).some((bytes) => parsedCommitOf(bytes)?.current?.key === manifestKey)
        if (!written) {
            violations.push({ property: 'INST', step: lastStep, actor, detail: `${actor} was told its install of ${manifestKey} succeeded, but no applied commit-key write of its recovery install named that manifest as current` })
            return
        }
        // A write of its own that a peer superseded leaves a different current in the bytes the result reports.
        if (parsedCommitOf(resultBytes)?.current?.key !== manifestKey) {
            violations.push({ property: 'INST', step: lastStep, actor, detail: `${actor} was told its install of ${manifestKey} succeeded, but the commit-key bytes of that result do not name it as current` })
        }
    }

    return { observe, installed, violations, consent: (event) => { consents.push({ ...event, after: lastStep }) } }
}

// ---- I-B1: the batched unit write across a restart ----

/** Why the tree of `manifestKey` is not whole over `state`, or null when `judgeTree` reads it ok and the refs walk finds every unit. */
function treeFault(state: RawState, manifestKey: string): string | null {
    const planned = planTree(manifestKey, bytesOfKey(state, manifestKey))
    if ('read' in planned) {
        return `${planned.read.status} manifest`
    }
    const units = new Map<string, Uint8Array | null>()
    for (const key of planned.plan.expectations.keys()) {
        units.set(key, bytesOfKey(state, key))
    }
    const { read } = judgeTree(planned.plan, units)
    if (read.status !== 'ok') {
        return `${read.status}: ${'keys' in read ? read.keys.join(', ') : ''}`
    }
    const walk = walkManifest(state, manifestKey)
    return walk.missing.length > 0 || walk.unreadable.length > 0 ? `walk: ${[...walk.missing, ...walk.unreadable].join(', ')}` : null
}

function breach(detail: string): Violation {
    return { property: 'I-B1', step: 0, actor: 'restart', detail }
}

/**
 * I-B1, after any restart (the first two clauses): the committed state, read through `judgeTree` and the refs walk, reports no
 * missing or damaged unit for any manifest the commit key names, and every recovery candidate the listing offers judges clean.
 * An absent or unparsable commit key is not judged here (the restart's allowance is I4's).
 */
export function judgeRestart(state: RawState): Violation[] {
    const found: Violation[] = []
    const commit = parsedCommitOf(bytesOfKey(state, COMMIT_KEY))
    if (commit !== null) {
        for (const manifestKey of manifestsNamed(commit)) {
            const fault = treeFault(state, manifestKey)
            if (fault !== null) {
                found.push(breach(`the committed manifest ${manifestKey} is not whole after the restart: ${fault}`))
            }
        }
    }
    const listing = [...state].filter(([key, entry]) => isStore2Key(key) && entry.bytes !== null).map(([key]) => key)
    for (const candidate of orderRecoveryCandidates(listing, commit?.staging?.prefix ?? null)) {
        const fault = treeFault(state, candidate)
        if (fault !== null) {
            found.push(breach(`the recovery candidate ${candidate} does not judge clean: ${fault}`))
        }
    }
    return found
}

/**
 * I-B1, after a marker clear and a Tauri collection pass (the third clause): no file of the abandoned prefix other than a picked
 * candidate's (`keep`) and no temp file remains, and every unit of the committed closure does.
 */
export function judgeAfterCollection(state: RawState, temps: readonly string[], abandonedPrefix: string, keep: readonly string[] = []): Violation[] {
    const found: Violation[] = []
    for (const [key, entry] of state) {
        if (entry.bytes !== null && key.startsWith(abandonedPrefix) && !keep.includes(key)) {
            found.push(breach(`${key} of the abandoned prefix remains after the collection pass`))
        }
    }
    for (const temp of temps) {
        found.push(breach(`the temp file ${temp} remains`))
    }
    const commit = parsedCommitOf(bytesOfKey(state, COMMIT_KEY))
    for (const manifestKey of commit === null ? [] : manifestsNamed(commit)) {
        const fault = treeFault(state, manifestKey)
        if (fault !== null) {
            found.push(breach(`the committed closure of ${manifestKey} lost a unit in the collection pass: ${fault}`))
        }
    }
    return found
}
