import { untrack } from "svelte"
import { DBState, selectedCharID } from "../stores.svelte"
import type { toSaveType } from "./risuSave"
import { appendIfAbsent, noteTreeEvidence } from "./characterSaveMarks"
import type { ChatPart, SaveEvidence } from "./characterSaveMarks"
import { existingRecordOf } from "./svelteStatePatch"
import { MEASURE } from "../process/memory/measureFlag"
import { classifyChange, ensureInstalled, noteIdentity, notePartitionTag, noteSignal } from "./netSignalMeter"
import { startPluginRecord } from "../plugins/pluginCostMeter"
import { noteTopLevelChange } from "./topLevelChanges"
import { takePresetSlotEcho } from "./presetSlotEcho"
import { deepRead } from "./deepRead"
import type { Chat } from "./database.svelte"
import { closeCounter, newFamilyCover, newRunCover, openCounter, setCovers, type CoverCounter, type FamilyCover, type RunCover } from "./treeCover"

export interface DbChangeEffectOptions {
    tracker: toSaveType
    /** Called by every effect. `markDirty` is false on an effect's first run. */
    markChanged: (markDirty: boolean) => void
    /**
     * Called by the module effects instead of `markChanged`. A module edit is not visible to the prompt's value verdicts, so
     * the page counts it as unsaved content. Without it, the module effects call `markChanged` like every other effect.
     */
    markContentChanged?: (markDirty: boolean) => void
    /**
     * Character proxies to seed the identity tracker's "already seen" set
     * with -- normally the set `RisuSaveEncoder.init` just encoded, so a
     * replacement that happened WHILE that init was still running isn't
     * treated as new the first time the identity tracker below runs. Without
     * a seed (tests, or any other caller), the first run only fills the set
     * and marks nothing.
     */
    seed?: Iterable<object>
    /**
     * TEST AND MEASURE INSTRUMENTATION ONLY -- only tests and MEASURE builds pass this. Called at
     * the top of every selected-character (6b) piece body except the owner and the slot holders, which never
     * report (the slot settle child reports after its sweep), so a test can count how many times each partition piece re-runs
     * without that count being observable through `tracker`/`markChanged`
     * (e.g. "a chatPage change creates no message children", "replacing chat
     * i re-runs only chat i's child"). `index` is the chat's array index for
     * the 'chat', 'chatFields', 'alts' and 'messageChunks' kinds (the index the
     * chat's family was created at, which is stale once the chat has moved) and
     * for 'chatSlot', the chunk number for 'messageChunk', and the array index
     * for 'message' and 'alt'; it is omitted otherwise. 'chatSlot' is the settle
     * child of a slot holder re-run: it reports a slot whose chat was replaced,
     * emptied or moved.
     */
    onPartitionRun?: (kind: 'front' | 'char' | 'field' | 'chats' | 'chatSlot' | 'chat' | 'chatFields' | 'alts' | 'messageChunks' | 'messageChunk' | 'message' | 'alt', index?: number) => void
}

/** One chat object's family of effects: how many slot holders hold it, its readiness record and how to destroy its detached root. */
interface ChatFamily {
    refs: number
    cover: FamilyCover
    destroy: () => void
}

/**
 * How many consecutive messages of the selected chat share one chunk effect. A chunk re-runs when its own message count
 * changes, so a push recreates at most this many message leaves instead of all of the chat's.
 */
export const MESSAGE_CHUNK_SIZE = 32

/** The identity tracker's "already seen" set of the latest registration; null before one exists. */
let markSeen: ((object: object) => void) | null = null

/**
 * Tells the identity tracker that `object`, a character just placed in `DBState.db.characters`, is not a new character:
 * a residency's load replaces a stub by the character read from the same entity, so the replacement must raise no mark
 * and no pass; the put-back of an entity's own stub is likewise not a new character (it asks for its own pass). Call
 * it in the step that installs the object, with the object read back from the list (the reactive proxy the tracker
 * iterates) and no `await` between the assignment and the call; the tracker looks at the list in its next run and
 * finds the object already seen.
 */
export function markIdentitySeen(object: object): void {
    markSeen?.(object)
}

export function registerDbChangeEffects(opts: DbChangeEffectOptions): void {

    let selIdState = $state(0)

    selectedCharID.subscribe((v) => {
        selIdState = v
    })

    if (MEASURE) {
        // The net-signal meter's wrappers. The selected id is read untracked, once per call and only on the `part`
        // branch, so no effect gains a dependency; a partition effect tags itself before its own `markChanged`.
        const innerMarkChanged = opts.markChanged
        const innerPartitionRun = opts.onPartitionRun
        const selectedChaId = (): string | null => {
            const chaId = (DBState?.db?.characters?.[selIdState] as { chaId?: unknown } | undefined)?.chaId
            return typeof chaId === 'string' && chaId !== '' ? chaId : null
        }
        const readSelected = (): string | null => untrack(selectedChaId)
        ensureInstalled(readSelected)
        opts.onPartitionRun = (kind, index) => {
            notePartitionTag()
            innerPartitionRun?.(kind, index)
        }
        const measured = (inner: (markDirty: boolean) => void) => (markDirty: boolean): void => {
            try {
                if (classifyChange(markDirty)) {
                    const chaId = readSelected()
                    if (chaId !== null) {
                        noteSignal('part', chaId)
                    }
                }
            } catch {
                // A measurement failure never reaches the save.
            }
            inner(markDirty)
        }
        opts.markChanged = measured(innerMarkChanged)
        const innerMarkContentChanged = opts.markContentChanged
        if (innerMarkContentChanged) {
            opts.markContentChanged = measured(innerMarkContentChanged)
        }
    }

    // The settings-level effects below (everything except the character partitions and the identity tracker)
    // count a change on every run after their first, which is exactly when they pass `true`.
    const markSettingsChanged = (markDirty: boolean): void => {
        if (markDirty) {
            noteTopLevelChange()
        }
        opts.markChanged(markDirty)
    }
    // The module effects' counterpart: the same top-level count, but the page's content flag when it supplied one.
    const markModulesChanged = (markDirty: boolean): void => {
        if (opts.markContentChanged === undefined) {
            markSettingsChanged(markDirty)
            return
        }
        if (markDirty) {
            noteTopLevelChange()
        }
        opts.markContentChanged(markDirty)
    }
    // A settings effect's run, held to the same rule as the module reader: every read that registers a dependency runs in
    // `try` (a read that throws keeps the dependencies it registered before the throw), its error is rethrown from a
    // microtask and never thrown in a flush, and the save flag and the mark run whether or not the read threw. A throwing
    // mark is reported the same way. True when the read threw. The caller sets its first-run flag after this returns.
    const containedSetting = (read: () => void, ranOnce: boolean, raise?: () => void): boolean => {
        let threw = false
        try {
            read()
        } catch (error) {
            threw = true
            reportLater(error)
        } finally {
            raise?.()
            try {
                markSettingsChanged(ranOnce)
            } catch (error) {
                reportLater(error)
            }
        }
        return threw
    }

    let ranOnce = false
    // Deep-read, like the sibling effects below. A shallow id/length read misses
    // every in-place preset mutation -- rename, preset image, and most importantly
    // saveCurrentPreset()'s `botPresets[id] = savedPreset` element write, whose
    // following `db.botPresets = pres` self-assignment notifies nothing. Since this
    // flag gates whether the preset block is re-encoded at all, a missed mutation is
    // never written to disk rather than merely written late.
    //
    // The two reads come first and run on every run, a skipped one included, so the dependencies never narrow. The run
    // after the slot sync's own write (#150) is skipped, not marked at all (`markChanged(false)` would still arm the
    // debounce), only when the value read after the flush equals what the sync left (presetSlotEcho): the pass that wrote
    // it encodes it and carries the flag. The fingerprint is one-shot, so any later or different change marks. A skipped
    // run also skips `noteTopLevelChange`; the working-field edit that caused the write has already counted. Known limit:
    // with the write hook dead, a deferred effect and a change that is reverted across the encode, the stored unit keeps
    // the intermediate value until the next marked pass, which re-encodes every preset unit.
    $effect(() => {
        // Each read has its own `try`, so a list that cannot be read never skips the id dependency; a failed read leaves
        // its value undefined, which no recorded echo fingerprint matches. The save flag and the mark always run.
        let list: unknown
        let id: unknown
        try {
            list = $state.snapshot(DBState.db.botPresets)
        } catch (error) {
            reportLater(error)
        }
        try {
            id = DBState.db.botPresetsId
        } catch (error) {
            reportLater(error)
        }
        let echo = false
        try {
            echo = takePresetSlotEcho(DBState.db, list, id)
        } catch (error) {
            reportLater(error)
        }
        if (echo && ranOnce) {
            return
        }
        opts.tracker.botPreset = true
        try {
            markSettingsChanged(ranOnce)
        } catch (error) {
            reportLater(error)
        }
        ranOnce = true
    })
    let modulesRanOnce = false
    // Partitioned, not narrowed: the slot effect reads the container, its length
    // and every index; one holder per index reads its own slot; and one deep
    // reader per truthy slot deep-reads that slot's body. Together they register
    // the exact same dependency closure as a single
    // `$state.snapshot(DBState.db.modules)` (container, length, and every index
    // -- $state.snapshot's array branch never touches the array `version`
    // source). The readers alone do not: reading less than this loses writes --
    // see the preset effect's comment above for a real data-loss bug caused by
    // exactly that. The point of splitting it is that a slot write only
    // deep-reads the written slot, and a leaf edit to module k only re-reads
    // module k's reader, not every other module's.
    //
    // Rules, each of which a test breaks:
    //   1. The slot subscriptions are held by effects that never deep-read: the
    //      slot effect and the holders. A deep read that overflows the stack
    //      while a child proxy is created leaves the reading effect with no
    //      dependency at all, so a reader must never be what recreates itself.
    //   2. The holder is `$effect.pre`: it runs when the creator creates it, so
    //      a boot or shape flush adds no batch before the deep reads, and a
    //      throw one batch later cannot leave a slot without its reader.
    //   3. No effect that creates children reads an element, except a holder
    //      its own slot. An element read in the creator would make every slot
    //      write deep-read every module.
    //   4. The reader marks in `finally`, so a write it cannot read is still
    //      marked. A mark that throws is caught and rethrown from a microtask
    //      too, in the reader and in the slot effect, so the first-run flag
    //      is still set and the effects queued behind it still run.
    //   5. A failed read is rethrown from a microtask and never thrown in a
    //      flush: a throw there abandons the effects queued behind it, in other
    //      roots too. A failed module is read again only when its slot is
    //      written, the list's shape changes, or the effects are registered
    //      again; another module's install does not read it. When the failed
    //      read overflowed the stack while a child proxy was created, its edits
    //      are not tracked until then; when the overflow landed elsewhere, or
    //      for an ordinary throw, the reader re-runs on the keys it read.
    //
    // Two independent guards, neither redundant:
    //   1. `opts.tracker.modules = true` is set unconditionally by the slot
    //      effect AND by every reader, regardless of any `ranOnce` flag --
    //      `opts.tracker.modules` is the save contract: `takeStore2Snapshot` in
    //      `saveLoop.ts` copies it into the pass's `toSave.modules`, which
    //      decides whether that pass writes modules; `dirtySinceLastSave` does
    //      not. A truncation to zero has no reader, so the slot effect must set
    //      it. Do not delete
    //      either assignment as "redundant" with the other.
    //   2. `markChanged(false)` never marks clean: `saveTimeoutExecute` in
    //      `globalApi.svelte.ts` only ever sets `dirtySinceLastSave = true`
    //      and re-arms the debounce timer.
    // Count: a slot-write flush gives one `true` (the slot effect), as the
    // whole-array effect did; recreated readers pass `false`. A flush that
    // combines slot writes or in-place reorders with K leaf edits of other
    // modules gives 1 + K trues where the whole-array effect gave 1: an extra
    // mark, never a narrowing. Shape changes (push, length-changing splice,
    // whole-array replacement) tear down and recreate every holder and reader,
    // so a recreated reader's first run always passes `false` -- shape changes are
    // covered only by the slot effect's own `markChanged(modulesRanOnce)`,
    // which passes `true` on every run after its first.
    $effect(() => {
        const mods = DBState.db.modules
        const len = mods?.length ?? 0          // shape: push/splice/whole-array replacement
        for (let i = 0; i < len; i++) {
            void mods[i]                       // element identity: modules[i] = {...}
        }
        opts.tracker.modules = true
        try {
            markModulesChanged(modulesRanOnce)
        } catch (error) {
            reportLater(error)
        }
        modulesRanOnce = true
    })
    $effect(() => {
        const mods = DBState.db.modules
        const len = mods?.length ?? 0
        for (let i = 0; i < len; i++) {
            $effect.pre(() => {
                const m = mods[i]              // this slot's identity, and nothing else
                if (!m) return
                let childRanOnce = false
                $effect(() => {
                    try {
                        $state.snapshot(m)     // deep-read THIS element only
                    } catch (error) {
                        queueMicrotask(() => { throw error })
                    } finally {
                        opts.tracker.modules = true
                        try {
                            markModulesChanged(childRanOnce)
                        } catch (error) {
                            queueMicrotask(() => { throw error })
                        }
                        childRanOnce = true
                    }
                })
            })
        }
    })
    let ranOnce3 = false
    $effect(() => {
        containedSetting(() => { $state.snapshot(DBState.db.loadouts) }, ranOnce3, () => { opts.tracker.loadouts = true })
        ranOnce3 = true
    })
    let ranOnce4 = false
    $effect(() => {
        containedSetting(() => { $state.snapshot(DBState.db.plugins) }, ranOnce4, () => { opts.tracker.plugins = true })
        ranOnce4 = true
    })
    let ranOnce5 = false
    $effect(() => {
        containedSetting(() => { $state.snapshot(DBState.db.pluginCustomStorage) }, ranOnce5, () => { opts.tracker.pluginCustomStorage = true })
        ranOnce5 = true
    })
    // 6a -- the generic top-level loop. Deep-reads every top-level
    // DB key except the six handled by their own effects above/below.
    let ranOnce6a = false
    $effect(() => {
        containedSetting(() => {
            for (const key in DBState.db) {
                if (
                    key !== 'characters' && key !== 'botPresets' && key !== 'modules' &&
                    key !== 'loadouts' && key !== 'plugins' && key !== 'pluginCustomStorage'
                ) {
                    try {
                        $state.snapshot(DBState.db[key])
                    } catch (error) {
                        reportLater(error)
                    }
                }
            }
        }, ranOnce6a)
        ranOnce6a = true
    })

    // 6b -- the selected character, partitioned. Not narrowed: the union of
    // every piece below's dependencies equals reading `characters[selIdState]`
    // as a whole -- reading less than this loses writes (see the preset
    // effect's comment above for a real data-loss bug caused by exactly that
    // class of mistake).
    //
    // Closure-equivalence argument (verified against Svelte 5.55.1):
    // `$state.snapshot()`'s plain-object branch clones via
    // `Object.keys(value)` then reads `value[key]` for each key
    // (svelte/src/internal/shared/clone.js:92-102). `Object.keys` goes
    // through the proxy's `ownKeys` trap, which reads the proxy's `version`
    // source before returning the key list (proxy.js:333-334: `ownKeys(target)
    // { get(version); ... }`). So the ORIGINAL single
    // `$state.snapshot(chats)` call already depended on the `version` source
    // of every chat object and every message object it reached, in addition
    // to every key and every value -- not merely "whatever the array/object
    // branches happen to walk". The array branch instead reads `.length` and
    // every index (clone.js:73-78), never the array's own `version`.
    //
    // The partition below reads exactly that same set, split across smaller
    // effects. The rule: an effect that creates children reads only what
    // decides the SET of children; every value that merely needs marking is
    // read by a leaf effect, so a write to it re-runs that leaf alone.
    //   - chatFields (per chat) owns the chat's key set and every non-message,
    //     non-alt value: `Object.keys(chat)` (+ a snapshot of every value
    //     except `message` and `alt`) reproduces a chat's version/keys/values
    //     dependency. Through the proxy's descriptor trap it also re-runs on a
    //     `message` or `alt` identity change; that is an extra mark, never a
    //     narrowing.
    //   - alts (per chat) owns `alt`: its identity, its length and its records
    //     (one child per record), or the whole value when it is not a list.
    //   - the slot holder owns `chats[i]`, acquires the chat's family (creating its root for a new chat object) and
    //     creates the slot settle child. The family reads
    //     the `message` identity, never `chats[i]`, and creates the effects above and below.
    //   - messageChunks (per chat) owns the chunk capacity, and a chunk owns
    //     its own message count: together they reproduce `message.length`.
    //     The capacity only grows (by doubling) while the per-chat child
    //     lives and resets with it, and it is never below
    //     ceil(length / MESSAGE_CHUNK_SIZE). Growing only, not shrinking with
    //     the length, keeps a delete-then-send at a doubling point from
    //     rebuilding the family every time. The capacity derived writes only a
    //     closure variable (not `$state`) and is idempotent and monotone. A
    //     derived is read by a child effect, never by its declaring effect,
    //     and an effect that recreates children marks on its own re-run; a slot holder never marks, its settle child does.
    //   - leaves own `message[j]` (array case) and the malformed non-array
    //     case is `deepRead(message)` in the per-chat child.
    // The chat tree reads through `deepRead` (deepRead.ts), which calls the
    // same proxy traps `$state.snapshot` calls, in the same order (svelte
    // 5.57.3, clone.js against the patched proxy's `has`, `ownKeys` and
    // `getOwnPropertyDescriptor` traps), so it registers the same sources
    // without building the copy. Character fields and the settings-level
    // effects keep `$state.snapshot`.
    // `chats.length` + `chats[i]` on the shape effect and its per-index
    // children reproduce the chats array's length/index dependency.
    // Partition, never narrow.
    //
    // Duplicate ids: none of the pieces below de-duplicate their
    // front-unshift against ids the identity tracker (or
    // a `markCharacterForSave` mark) appends at the END of
    // `opts.tracker.character`. This is safe -- `savedId` in `risuSave.ts`'s
    // `set()` records which ids were saved this pass, and a character's block
    // is deleted only if its id was NOT saved this pass, so a duplicate or
    // stale id of an existing character is harmless; it is merely re-encoded,
    // not deleted.
    //
    // Every effect below (front, char outer, field children, chats-shape, per-chat, chatFields, alts, alt, chunk
    // spawn, chunk, per-message) independently does the SAME front-unshift of the selected chaId, then calls
    // `markChanged(ownRanOnce)` -- exactly the modules-partition effect's convention above: children created fresh always
    // pass `false` on their first run, so a SHAPE change (a chat pushed or spliced, a message array replaced, the character
    // itself replaced) is covered by the parent's own `markChanged(true)`, never by a recreated child's first run. A chat
    // replaced in its slot is covered by the slot settle child, the one exception to that convention: it is created
    // fresh on every slot holder re-run and fronts and marks `true` on its own first run. The slot holder neither fronts
    // nor marks.
    //
    // The active chat is read with optional reads. When `chatPage` names no
    // chat (out of range, an empty list or no list), 6b-front still fronts
    // the selected chaId and calls `markChanged`, because it is the only
    // piece that tracks `chatPage` and a `chatPage` write must be marked. It
    // records no `tracker.chat` pair, because there is no chat id to name. A
    // throw here is caught and reported from a microtask, and the mark still
    // runs. The tracked reads are the
    // in-range reads up to the missing element: a missing index still gets a
    // source, so filling it or moving `chatPage` back reruns this effect.
    //
    // chaId re-read at fronting time, not captured: only 6b-front lists
    // `chaId` itself as a tracked read (it needs the CURRENT
    // value to decide whether to front it and to build the `tracker.chat`
    // pair). Every other 6b piece (char outer, field/chats-shape/per-chat/
    // per-message children) must NOT add `chaId` to its own dependency list,
    // since their spec above does not list it -- EXCEPT the `chaId` field
    // child, which tracks it anyway through its own generic
    // `$state.snapshot(char[key])` read when `key === 'chaId'` (expected;
    // that snapshot dependency is what makes the field child re-run at all
    // when `chaId` is renamed in place). `frontUnshiftSelected` takes the
    // live `char` object, not a `chaId` string, and does its own
    // `untrack(() => char?.chaId)` read at the moment it is called. This
    // matters because 6b-char and its descendants do NOT re-run on an
    // in-place `chaId` rename (renaming an existing key's value never bumps
    // the key-set `version` that `Reflect.ownKeys(char)` depends on, so the
    // outer effect's closure is not torn down) -- if a child instead
    // captured `chaId` once when the outer effect last ran and reused that
    // captured value on every fronting call, a rename would leave every
    // field/chats-shape/per-chat/per-message fronting call pointing at the
    // OLD id, even though the field child that snapshots `chaId` itself
    // re-runs and fronts the NEW id. Since `char` is the
    // same object reference for the outer effect's whole lifetime, reading
    // `char.chaId` fresh at each call, still through `untrack` so it adds no
    // dependency, always fronts the CURRENT id instead.
    //
    // `evidence` says what the re-run that fronts the id knows about the change. `none`: the first run of a piece, which
    // marks nothing about the character (the parent's own re-run carries a shape change), and the selection effect's first
    // run after a run that found no character. `view`: the selection moved to this character, or only the active chat
    // changed. `content`: any other re-run, which no verdict is known to see.
    // The list behaviour is the same for all three. A `content` re-run also says which chats it is about (`part`): a
    // family effect names its own chat, a field child names none (the core only), and the shape, the slot settle child
    // and the character re-run name no part, so every chat of the character is read.
    function frontUnshiftSelected(char: { chaId?: string } | undefined, evidence: SaveEvidence | 'none', part?: ChatPart): void {
        const chaId = untrack(() => char?.chaId)
        if (opts.tracker.character[0] !== chaId) {
            opts.tracker.character.unshift(chaId)
        }
        if (evidence !== 'none') {
            noteTreeEvidence(opts.tracker, chaId, evidence, part)
        }
    }
    // A field child's re-run says the character's own fields changed and no chat did.
    const CORE_PART: ChatPart = { chats: [] }
    const rerunEvidence = (ranOnce: boolean): SaveEvidence | 'none' => ranOnce ? 'content' : 'none'

    // Containment of the chat tree (the active-chat effect, the field children, the shape, the slot settle child and every
    // family kind). A read or a deep read that throws is caught, its error is rethrown from a microtask, and the front
    // unshift, the mark and the first-run flag still run: a throw inside a flush would leave that flush's batch unfinished,
    // abandon the effects queued behind it and leave a chat untracked. A read that throws keeps the dependencies it
    // registered before the throw, so the effect re-runs on those and its write is still marked. The first-run flag is set
    // even when the first run threw, so the next run marks `true`. An error is reported once per failing run. A front call
    // that throws leaves that call's id unlisted and its evidence unnoted (`unshift` precedes `noteEvidence`), so it taints
    // the snapshot: no view-only id, no narrowing and no sticky carry rests on a ledger that lost a note. The next front
    // call of any 6b effect lists the id, and a mark with no evidence counts as `content` for every consumer except the
    // sticky front the effect tree covers (`stickyCarried` in the save loop).
    const reportLater = (error: unknown): void => {
        queueMicrotask(() => { throw error })
    }
    // The front unshift and the mark of a re-run (`ranOnce`) or first run, each in its own `try`.
    const settle = (char: { chaId?: string } | undefined, ranOnce: boolean, part?: ChatPart): void => {
        try {
            frontUnshiftSelected(char, rerunEvidence(ranOnce), part)
        } catch (error) {
            opts.tracker.evidenceTainted = true
            reportLater(error)
        }
        try {
            opts.markChanged(ranOnce)
        } catch (error) {
            reportLater(error)
        }
    }
    // Runs `body`, reports its throw later and settles; true when `body` threw. The caller sets its first-run flag after
    // this returns.
    const contained = (char: { chaId?: string } | undefined, ranOnce: boolean, body: () => void, part?: ChatPart): boolean => {
        let threw = false
        try {
            body()
        } catch (error) {
            threw = true
            reportLater(error)
        } finally {
            settle(char, ranOnce, part)
        }
        return threw
    }

    // Readiness records (treeCover.ts). An effect of a 6b-char run is open from its creation until one of its runs
    // completes without a throw, and a run that throws reopens it: the owners count it, so "open count zero" means every
    // effect the run created has run cleanly since. Only scheduled effects count; the slot holder and the family root
    // run at creation and the owner never re-runs. The window number is the tracker's own, read when the count moves.
    const epochNow = (): number => opts.tracker.epoch ?? 0
    const closeOwners = (owners: readonly CoverCounter[], by = 1): void => {
        for (const owner of owners) {
            if (!closeCounter(owner, epochNow(), by)) {
                reportLater(new Error('the effect tree closed more effects than it opened'))
            }
        }
    }
    // `body` returns whether its run threw.
    const countedEffect = (owners: readonly CoverCounter[], body: () => boolean): void => {
        let coverOpen = true
        for (const owner of owners) {
            openCounter(owner)
        }
        $effect(() => {
            const threw = body()
            if (!threw && coverOpen) {
                coverOpen = false
                closeOwners(owners)
            } else if (threw && !coverOpen) {
                coverOpen = true
                for (const owner of owners) {
                    openCounter(owner)
                }
            }
        })
    }

    // 6b-front: the only piece that reads `chatPage` as a tracked dependency,
    // and the only piece that writes `tracker.chat`. It also reads `chaId`
    // and the active chat's `id` when there is one, but those two are not unique to this effect:
    // the `chaId` field child (in 6b-char below) tracks `chaId` through its
    // own generic `$state.snapshot(char[key])` read, and the per-chat child
    // for index `chatPage` has its `chatFields` child read that chat's `id` as
    // part of its own `Object.keys(chat)` snapshot. Kept separate so a `chatPage` change
    // (switching the active chat) never rebuilds any message child. It also reports on the tracker what it fronts: the
    // id, or `null` when no character is selected.
    let frontRanOnce = false
    // The previous run's tuple: a run that differs from it only in `chatPage`, or that follows a selection change, is a
    // view change; an identical tuple or any other difference is content. `null` before any run has found a character and
    // after a run that found none: the next run that finds one notes nothing, and 6b-char's own note (a selection change is
    // `view`) decides the evidence.
    let frontPrevious: { sel: number, char: unknown, chaId: unknown, chats: unknown, chatPage: unknown } | null = null
    $effect(() => {
        opts.onPartitionRun?.('front')
        try {
            const char = DBState?.db?.characters?.[selIdState]
            if (char) {
                const chaId = char.chaId
                // Reported for the snapshot trim: this effect fronts `chaId`.
                opts.tracker.fronted = chaId
                const chats = char.chats
                const chatPage = char.chatPage
                let evidence: SaveEvidence | 'none' = 'none'
                if (frontPrevious !== null) {
                    const previous = frontPrevious
                    const sameExceptPage = previous.sel === selIdState && previous.char === char && previous.chaId === chaId && previous.chats === chats
                    evidence = previous.sel !== selIdState || (sameExceptPage && previous.chatPage !== chatPage) ? 'view' : 'content'
                }
                frontPrevious = { sel: selIdState, char, chaId, chats, chatPage }
                try {
                    frontUnshiftSelected(char, evidence)
                } catch (error) {
                    opts.tracker.evidenceTainted = true
                    reportLater(error)
                }
                const activeChat = chats?.[chatPage]
                if (activeChat) {
                    const chatId = activeChat.id
                    if (
                        opts.tracker.chat[0]?.[0] !== chaId ||
                        opts.tracker.chat[0]?.[1] !== chatId
                    ) {
                        opts.tracker.chat.unshift([chaId, chatId])
                    }
                }
            } else {
                // Nothing is selected: the trim may drop the sticky front, and the next run that finds a character compares with no
                // tuple, so it notes nothing and 6b-char's own note (a selection change is `view`) decides the evidence, as for
                // the first selection after a boot. A throwing read above leaves the signal and the tuple as they were.
                opts.tracker.fronted = null
                frontPrevious = null
            }
        } catch (error) {
            reportLater(error)
        } finally {
            try {
                opts.markChanged(frontRanOnce)
            } catch (error) {
                reportLater(error)
            }
            frontRanOnce = true
        }
    })

    // 6b-char: the outer effect over the selected character's shape (its key
    // set, via `Reflect.ownKeys`, NOT `for...in`/`Object.keys` -- see below).
    // Creates one child per non-`chats`/non-`chatPage` key, plus one
    // chats-shape child. `chatPage` is excluded from the generic per-field
    // loop for the same reason `chats` is: 6b-front already reads it (the
    // comment above 6b-front calls it "the only piece that reads ...
    // chatPage ... as a tracked dependency") and unconditionally calls
    // `markChanged` on every run, so a dedicated `chatPage` field child would
    // only duplicate that dependency, not add coverage -- and it would
    // defeat the point of splitting front out in the first place, since a
    // chatPage write would then also rerun a 6b-char child on every switch.
    // `chaId` is never read directly by this effect -- it passes `char` itself
    // to `frontUnshiftSelected` (see the comment block above), which does its
    // own untracked read at fronting time -- so this effect's own dependency
    // list stays exactly `selIdState`, `characters[selIdState]`, and the
    // character's key set.
    //
    // Why `Reflect.ownKeys`, not `for...in` (verified against Svelte 5.55.1):
    // both `for...in` and `Object.keys` list an object's keys by calling
    // [[OwnPropertyKeys]] (the proxy's `ownKeys` trap) and then, for EACH key
    // returned, calling [[GetOwnProperty]] (the proxy's
    // `getOwnPropertyDescriptor` trap) to check enumerability. That second
    // trap (proxy.js:201-206) does `if (s) descriptor.value = get(s)` --
    // `get(s)` subscribes the running effect to that key's VALUE source, not
    // just its existence. So `for...in char` doesn't just depend on char's
    // key set; it depends on the VALUE of every key char already has a
    // source for. On first mount 6b-front has already created `chats` and
    // `chatPage` sources, so a `chatPage` change alone reruns this whole
    // outer effect and rebuilds every field/chat/message child; after any
    // rerun, every field has a source, so every keystroke does the same.
    // `Reflect.ownKeys(char)` calls only the `ownKeys` trap (proxy.js:333-347:
    // `get(version); ... return own_keys`), never `getOwnPropertyDescriptor`,
    // so it depends on `version` (i.e. the key set) and nothing else -- no
    // per-key value subscription. Symbols are filtered out (character
    // objects carry only plain string data keys; Svelte's `STATE_SYMBOL` is
    // served by the proxy's `get` trap, not stored as an own key on the
    // target, so it never appears in `Reflect.ownKeys` here either way), and
    // there is no inherited-enumerable-key difference to worry about since
    // these are plain JSON-like objects with no prototype chain of their
    // own enumerable keys -- so this reads the identical key set `for...in`
    // did, just without the extra per-value reads.
    let charRanOnce = false
    // The selection the previous run saw: a run after a selection change is a view change, any other re-run (a key set
    // change, a replaced character) is content.
    let charPreviousSel: number | null = null
    // A read of the selected character that throws is reported later and builds no run; the effect below still marks.
    const readSelectedCharacter = () => {
        try {
            return DBState?.db?.characters?.[selIdState]
        } catch (error) {
            reportLater(error)
            return undefined
        }
    }
    const runSelectedCharacter = (): void => {
        opts.onPartitionRun?.('char')
        const char = readSelectedCharacter()
        if (char) {
            // The chats' families are owned by this run, and the owner is the run's first child: it reads nothing, never
            // re-runs, and installs its teardown on its synchronous first run, so every family the run goes on to create
            // is destroyed with the run whatever the rest of the body does or throws. A family is a detached effect root
            // (the shape effect that decides the set of chats re-runs without taking the families with it) keyed by the
            // chat OBJECT, so a chat that moves, or is inserted before, keeps its family and only a new object builds one.
            // Children are destroyed in creation order, so the owner's teardown runs before the holders' own: a holder
            // therefore releases the record it acquired and never looks the chat up again.
            const families = new Map<object, ChatFamily>()
            // The run's readiness record, kept by the tracker until the snapshot that follows its end. It covers this
            // character OBJECT, never a selection index, so a replaced or shifted character gets a run of its own.
            const run: RunCover = newRunCover(char)
            if (opts.tracker.covers === undefined) {
                setCovers(opts.tracker, [])
            }
            opts.tracker.covers?.push(run)
            // A family leaves the run's count with its remaining open effects: a swept family is no longer tracked, a
            // family that ends with the run keeps its record readable for the window the run ended in.
            const releaseFamily = (cover: FamilyCover, swept: boolean): void => {
                if (swept) {
                    cover.swept = true
                }
                const remaining = cover.open
                cover.open = 0
                closeOwners([run], remaining)
            }
            const destroyAll = (): void => {
                run.endedAt = epochNow()
                for (const family of families.values()) {
                    releaseFamily(family.cover, false)
                    family.destroy()
                }
                families.clear()
            }
            $effect.pre(() => destroyAll)
            // One family per chat object: the per-chat child and everything below it. A family with no holder left is
            // destroyed by `sweep`, which runs only in the shape effect and in a slot's settle child, never between two
            // holder runs of one flush, so a chat that only moved is re-acquired before anything is destroyed.
            // Family effects return no teardown, so destroying one runs no user code.
            const createChatFamily = (chat: Chat, i: number, cover: FamilyCover): void => {
                // Every effect of the family counts on the run and on the family itself.
                const owners = [run, cover]
                // The chat's own key, found once without creating a record: the hook and the writers use the same key, so a note
                // from this family names exactly this chat. A chat with no record names none, and its notes are WHOLE.
                const chatKey = existingRecordOf(chat)
                const part: ChatPart | undefined = chatKey === undefined ? undefined : { chats: [chatKey] }
                let chatRanOnce = false
                countedEffect(owners, () => {
                    opts.onPartitionRun?.('chat', i)
                    const chatThrew = contained(char, chatRanOnce, () => {
                        // The chat's own values live in a child of their
                        // own, so a chat-level write (a streaming flag,
                        // memory fields, chat variables) re-runs this
                        // child alone and never rebuilds the alternatives
                        // or the message family below.
                        //
                        // Object.keys so the read matches the
                        // closure-equivalence argument above exactly (verified
                        // against Svelte 5.55.1): it goes through the proxy's
                        // `ownKeys` trap (key set / `version` dependency) AND,
                        // per key, the `getOwnPropertyDescriptor` trap
                        // (proxy.js:201-206), which additionally subscribes to
                        // that key's VALUE source -- so this child also
                        // re-runs when `message` or `alt` is replaced. That
                        // is an extra mark, never a narrowing: the
                        // per-chat child and the alternatives effect
                        // rebuild their own subtrees on the same change.
                        let fieldsRanOnce = false
                        countedEffect(owners, () => {
                            opts.onPartitionRun?.('chatFields', i)
                            const threw = contained(char, fieldsRanOnce, () => {
                                for (const key of Object.keys(chat)) {
                                    if (key !== 'message' && key !== 'alt') {
                                        deepRead(chat[key])
                                    }
                                }
                            }, part)
                            fieldsRanOnce = true
                            return threw
                        })
                        // The alternatives are partitioned like the
                        // messages: a write inside one record re-runs
                        // only that record's child, and a replaced or
                        // resized list re-runs this effect through the
                        // reads of `chat.alt` and its length, without
                        // touching the chat's other values or its
                        // messages. A value that is not a list is
                        // read whole, so narrowing never drops
                        // what it holds.
                        let altsRanOnce = false
                        countedEffect(owners, () => {
                            opts.onPartitionRun?.('alts', i)
                            const threw = contained(char, altsRanOnce, () => {
                                const alt = chat.alt
                                if (Array.isArray(alt)) {
                                    const alen = alt.length
                                    for (let k = 0; k < alen; k++) {
                                        let altRanOnce = false
                                        countedEffect(owners, () => {
                                            opts.onPartitionRun?.('alt', k)
                                            const altThrew = contained(char, altRanOnce, () => {
                                                deepRead(alt[k])
                                            }, part)
                                            altRanOnce = true
                                            return altThrew
                                        })
                                    }
                                } else {
                                    deepRead(alt)
                                }
                            }, part)
                            altsRanOnce = true
                            return threw
                        })
                        const message = chat.message
                        if (Array.isArray(message)) {
                            // The messages are chunked so a push recreates
                            // one chunk's leaves, not the whole chat's.
                            // `capacity` is the number of chunk effects:
                            // never below ceil(length / chunk size), and
                            // doubled (never halved) while this child
                            // lives. It writes only a closure variable, so
                            // it creates no reactive write in an effect;
                            // the spawn effect reads it and re-runs only
                            // when it grows.
                            let chunkCapacity = 1
                            const capacity = $derived.by(() => {
                                const need = Math.ceil(message.length / MESSAGE_CHUNK_SIZE)
                                while (chunkCapacity < need) {
                                    chunkCapacity *= 2
                                }
                                return chunkCapacity
                            })
                            let spawnRanOnce = false
                            countedEffect(owners, () => {
                                opts.onPartitionRun?.('messageChunks', i)
                                const threw = contained(char, spawnRanOnce, () => {
                                    const chunks = capacity
                                    for (let c = 0; c < chunks; c++) {
                                        // Read by the chunk effect below, never
                                        // by this one: the spawn effect must not
                                        // depend on the message count.
                                        const inChunk = $derived(Math.min(MESSAGE_CHUNK_SIZE, Math.max(0, message.length - c * MESSAGE_CHUNK_SIZE)))
                                        let chunkRanOnce = false
                                        countedEffect(owners, () => {
                                            opts.onPartitionRun?.('messageChunk', c)
                                            const chunkThrew = contained(char, chunkRanOnce, () => {
                                                const count = inChunk
                                                for (let j = c * MESSAGE_CHUNK_SIZE; j < c * MESSAGE_CHUNK_SIZE + count; j++) {
                                                    let msgRanOnce = false
                                                    countedEffect(owners, () => {
                                                        opts.onPartitionRun?.('message', j)
                                                        const messageThrew = contained(char, msgRanOnce, () => {
                                                            deepRead(message[j])
                                                        }, part)
                                                        msgRanOnce = true
                                                        return messageThrew
                                                    })
                                                }
                                            }, part)
                                            chunkRanOnce = true
                                            return chunkThrew
                                        })
                                    }
                                }, part)
                                spawnRanOnce = true
                                return threw
                            })
                        } else {
                            // An archived chat holds a one-element message
                            // ARRAY, not a bare object (upstream builds and
                            // older data make both the character-level and the
                            // chat-level archive placeholders that way), so
                            // they go through the array branch above. This
                            // non-array branch only
                            // handles malformed data where `message` is not an
                            // array at all -- the same case guarded against by
                            // `throwError`'s (inside `sendChatBody` in
                            // `index.svelte.ts`) `!Array.isArray(ctx.chat.message)`
                            // guard on the resolved chat -- and is kept here only for that malformed case,
                            // reading `message` as-is without checking its shape.
                            deepRead(message)
                        }
                    }, part)
                    chatRanOnce = true
                    return chatThrew
                })
            }
            const acquire = (chat: Chat, i: number): ChatFamily => {
                const held = families.get(chat)
                if (held !== undefined) {
                    held.refs++
                    return held
                }
                // The root body only creates the deferred family effect, so no user code runs between creating the root
                // and recording it. The record is the chat's own readiness; a record for the same object that an earlier
                // sweep ended is replaced.
                const cover = newFamilyCover()
                run.families.set(chat, cover)
                const family: ChatFamily = { refs: 1, cover, destroy: $effect.root(() => { createChatFamily(chat, i, cover) }) }
                families.set(chat, family)
                return family
            }
            const sweep = (): void => {
                for (const [chat, family] of families) {
                    if (family.refs === 0) {
                        families.delete(chat)
                        releaseFamily(family.cover, true)
                        family.destroy()
                    }
                }
            }
            for (const key of Reflect.ownKeys(char)) {
                if (typeof key === 'string' && key !== 'chats' && key !== 'chatPage') {
                    let fieldRanOnce = false
                    countedEffect([run], () => {
                        opts.onPartitionRun?.('field')
                        const threw = contained(char, fieldRanOnce, () => {
                            $state.snapshot(char[key])
                        }, CORE_PART)
                        fieldRanOnce = true
                        return threw
                    })
                }
            }
            // Chats-shape child: reads `chats` and its `length` only, and
            // creates one slot holder per index `i`. A holder reads
            // `chats[i]` itself and acquires that chat's family, so replacing
            // one chat re-runs only that one holder, and a chat inserted or
            // moved builds or keeps only its own family. The holder is a
            // render effect that runs when it is created and calls nothing
            // that can throw: a render effect that throws on its first run is
            // destroyed and unwinds its creator. Its teardown releases the
            // record it acquired; the shape's sweep and the settle child's
            // sweep destroy the records nobody holds. A released family may
            // run once more before that sweep in the same drain, which is an
            // extra mark and never a lost one.
            let chatsShapeRanOnce = false
            countedEffect([run], () => {
                opts.onPartitionRun?.('chats')
                const threw = contained(char, chatsShapeRanOnce, () => {
                    const chats = char.chats
                    const len = chats?.length ?? 0
                    for (let i = 0; i < len; i++) {
                        let slotRanOnce = false
                        $effect.pre(() => {
                            if (slotRanOnce) {
                                // A slot re-run marks `true` with content, in a child of its own so the mark follows the
                                // re-run of the active-chat effect in the same drain; created before the family root so
                                // the root is this holder's last child. It is created before the truthiness test, so an
                                // emptied slot settles too.
                                countedEffect([run], () => {
                                    let threw = false
                                    try {
                                        sweep()
                                        opts.onPartitionRun?.('chatSlot', i)
                                    } catch (error) {
                                        threw = true
                                        reportLater(error)
                                    } finally {
                                        settle(char, true)
                                    }
                                    return threw
                                })
                            }
                            const chat = chats[i]
                            const held = chat ? acquire(chat, i) : null
                            slotRanOnce = true
                            return held ? () => { held.refs-- } : undefined
                        })
                    }
                    sweep()
                })
                chatsShapeRanOnce = true
                return threw
            })
            frontUnshiftSelected(char, charRanOnce ? (selIdState !== charPreviousSel ? 'view' : 'content') : 'none')
            // Last statement of the branch: a run whose body threw before here is never sealed and never covers.
            run.sealed = true
        }
    }
    // The run's own front is the one throw this effect does not contain: it passes through `finally` to the flush, so the
    // selection is recorded, the mark made and the first-run flag set on every exit. The selection is recorded in
    // `finally` so that a run whose front threw does not make the next re-run look like a selection change (a `view`
    // note where `content` belongs). A throwing mark is reported later, like a throwing read.
    $effect(() => {
        try {
            runSelectedCharacter()
        } finally {
            charPreviousSel = selIdState
            try {
                opts.markChanged(charRanOnce)
            } catch (error) {
                reportLater(error)
            }
            charRanOnce = true
        }
    })

    // Identity tracker: a SEPARATE effect that only watches for a character
    // being REPLACED (element or whole-array), not for in-place field edits
    // -- it reads DBState.db.characters, its length and each chars[i], and no
    // property of any element (chaId is read through `untrack` below
    // specifically so it never becomes a dependency; letting it would make
    // this effect re-run on a chaId edit, which never happens in practice,
    // but reading it untracked keeps the closure exactly "identity only").
    // Covers: V3 setCharacterToIndex, V3 setDatabase(Lite) with characters,
    // backup loads, and any future element/whole-db replacement -- writers
    // the selected-character effect above does not otherwise see, because
    // they never touch it. V2 in-place edits are NOT seen by this identity
    // tracker (they replace no element, so nothing here fires) -- those are
    // covered instead by the explicit marks the V2 plugin setters make
    // directly.
    //
    // Deliberately does NOT go through the module-global installed tracker
    // (characterSaveMarks.ts) -- it writes straight into opts.tracker with the
    // same `appendIfAbsent` rule `markCharacterForSave` uses, so tests stay
    // isolated from production installation state.
    let identityRanOnce = false
    const identitySeen = new WeakSet<object>(opts.seed ?? [])
    const identityHasSeed = !!opts.seed
    markSeen = (object) => { identitySeen.add(object) }
    // The effect closures below all capture `opts` itself (they read
    // opts.tracker and call opts.markChanged), so as long as `opts.seed`
    // stayed populated on that same object, every character it references
    // would stay strongly reachable for as long as the effects live -- i.e.
    // forever, in production. `identitySeen` already copied everything it
    // needs out of `opts.seed` above, so release it here.
    opts.seed = undefined
    $effect(() => {
        const identityRec = MEASURE ? startPluginRecord('identity') : null
        // Held to the settings rule: each read in `try`, errors reported later, the first-run flag set on every exit. A
        // character whose id read, append or mark threw is still entered in `identitySeen`: its error is reported once
        // and it is not retried. Only the id getter, `appendIfAbsent` and `markChanged` can throw there (`noteIdentity`
        // catches its own errors). Known limitation: the production caller passes no seed, so if the first run's list read
        // throws, the flag is set while `identitySeen` stays empty and the next run lists every character present, an
        // extra mark and never a lost one.
        let newMarks = 0
        let len = 0
        try {
            const chars = DBState.db.characters
            len = chars?.length ?? 0
            for (let i = 0; i < len; i++) {
                let c: (typeof chars)[number] | undefined
                try {
                    c = chars[i]
                } catch (error) {
                    reportLater(error)
                    continue
                }
                if (!c) continue
                if (!identitySeen.has(c)) {
                    // First run: only elements missing from the seed are "new" (a
                    // replacement that raced encoder.init). Without a seed, the
                    // first run only fills the set and marks nothing.
                    if (identityRanOnce || identityHasSeed) {
                        try {
                            const seen = c
                            const chaId = untrack(() => (seen as { chaId?: string }).chaId)
                            if (chaId) {
                                appendIfAbsent(opts.tracker, chaId)
                                if (MEASURE) {
                                    noteIdentity(chaId)
                                }
                                newMarks++
                                opts.markChanged(true)
                            }
                        } catch (error) {
                            reportLater(error)
                        }
                    }
                    identitySeen.add(c)
                }
            }
        } catch (error) {
            reportLater(error)
        } finally {
            identityRanOnce = true
            if (identityRec !== null) {
                identityRec.set('newMarks', newMarks)
                identityRec.set('characters', len)
                identityRec.finish()
            }
        }
    })
}
