import type { JsonObject, JsonValue } from '../blockFrame'
import type { Database, character, groupChat } from '../database.svelte'
import type { CommitRequest } from './commit'
import {
    acknowledgedBytesOf, acknowledgedPlainSteps, builtCommitOf, characterContentMatches, characterMatchesAcknowledged, CodecError, CodecInputError, entryLiveFieldsOf, IDENTITY, isColdStub,
    handleIndexOf, movable, overlayLeavesEntry, overlayStub, planScopedEncode, plainObject, previousEntriesOf, previousEntryOf, previousFrom, runSteps, runStepsYielding, sameJsonValue, sameVerdictBasis, verdictBaseOf,
    chatSig, readChatListOf, readChatMember, readCoreOf, sameChatFields, sameCoreSideFields, sameKnownFields, sliceChatCheck, sliceCoreSteps, sliceInlaysClean, sliceSizesOf, readWorkspaces, workspacesMatch,
    type AcknowledgedVerdict, type ChatCarry, type ChatCarryEntry, type ChatDraftsMemo, type ChatMemberRead, type EncodedTree, type EncodedWorkspace, type HandleIndex, type InlayTerm, type NarrowSpec, type OverlaidFields, type EncodeScope, type ListDerivation, type PreviousEncoding, type ReusableUnit,
    type ScopedPlan, type SkippedCharacter, type SliceCoreRead, type StaticsMemo, type StaticsOptions, type Steps, type StepWaits, type VerdictBase, type VerdictOptions,
} from './codec'
import { ChunkMemo } from './codec/chunkMemo'
import { isModuleStub } from '../moduleStub'
import { defaultKeyEnv, isAltPoolRef, type KeyEnv, type ShardEntry } from './format'
import { MEASURE } from '../../process/memory/measureFlag'
import { recordCaughtError } from '../../caughtErrors'
import {
    finishSavePass, noteBasisCommitDrop, noteBasisDropDenied, noteBasisGiveBack, noteNetShadow, noteNetShadowEvent, noteNetShadowTripwire, noteNetSlice, noteNetSlotPart, noteSavePassCommit, startSavePass,
    startSplit, type NetShadowTag, type SaveMarkPeek, type SavePassSplitRecorder,
} from './savePassMeter'

/**
 * The save encoder layer: between the mark tracker and `committer.commit`. It holds the encoding the store last
 * acknowledged and builds each pass over it with `planScopedEncode`.
 *
 * Every pass encodes the fixed group (config, order, statics, loadouts, presets, plugins, plugin storage, the lists,
 * the shards and the manifest) and compares it by digest, so a mutation of any of those needs no mark, except statics:
 * while the statics write generation is unchanged (and the container, the memo and the timed verify allow it) that one
 * unit is taken from the acknowledged encoding, so a statics write must pass through the state proxy. Its known limits
 * are the dbWriteHook header's, as they apply to statics: a raw-target write, a proxy under a raw container, an object
 * stored by `defineProperty` and a getter-computed property are not seen, and the verify bounds them. Characters and
 * modules are the carried part: a resident character that is not named and the modules when they are not flagged are
 * kept from the acknowledged encoding. Only a character, or the modules, that a mark, a whole-resident pass, the idle
 * net or the new-character rule names is encoded.
 *
 * Single in flight: one plan is committed or abandoned before the next is made over the same encoder.
 */

export interface SavePassRequest {
    /** The chaIds of the characters the marks name (explicit marks, the selected-character effects, the identity tracker). */
    marked: ReadonlySet<string>
    /** The module effect flags fired, or the idle net has no resident character to carry the module check and the check is due. */
    modules: boolean
    /** Every resident non-stub character and the modules: the full-reload triggers. */
    whole: boolean
    /**
     * Idle net: one more resident character per tick. `modules` takes module scope at most once per the loop's
     * `moduleIntervalMs`; a check that fails waits for the next one.
     */
    net?: { chaId: string | null, modules: boolean }
    /**
     * Save mine: every unit but a stub's is written anew, nothing is reused. A stub's units are carried, since a stub
     * has no body to rewrite.
     */
    rewriteAll?: boolean
    /**
     * The modules are carried whole from the acknowledged encoding whatever else asks for module scope, so a module a
     * pass cannot encode holds back nothing else. `whole` and `rewriteAll` still encode every resident character.
     */
    carryModules?: boolean
    /** Called after each module and each character that was encoded, so a long pass hands control back between them. */
    yield?: () => Promise<void>
    /**
     * Measurement builds only, set by the save loop for an idle-net tick: copies the tracker's marks without writing
     * them. The meter calls it at the plan's start and at its acknowledgement; nothing else reads it.
     */
    peekMarks?: () => SaveMarkPeek
    /** Measurement builds only: this plan is the second one of a tick, made after a stub was loaded. */
    retry?: boolean
    /** Measurement builds only: the page was hidden when the loop made this request. Only the meters read it. */
    pageHidden?: boolean
    /**
     * Measurement builds only: the page rule (`yieldImmediately`) asked the pass's yields to be skipped when the loop
     * made this request. It is the page's ask, not proof that the pass skipped: `yields` in the yield-gap record is the
     * authority. Only the meters read it.
     */
    pageSkip?: boolean
    /**
     * The marked characters whose only change is the view state (`chatPage`, `lastInteraction`), by `chaId`. A view-only
     * id is not in `marked`; an id that `marked`, the net or the unheld set names is encoded in full even when it is listed
     * here. One the entry rule accepts and this encoder holds a basis for is written from its
     * acknowledged entry without reading its body (`SavePlan.viewed`); any other is encoded in full. Absent means none;
     * ignored for a whole or rewrite-all pass.
     */
    viewOnly?: ReadonlySet<string>
    /**
     * The marks were taken with a view-evidence taint (a write the hook could not classify): every earlier basis is
     * dropped when the plan is made, before it encodes anything.
     */
    viewBasisReset?: boolean
    /**
     * The marked characters whose chats a pass may leave unread, by `chaId`: `mustRead` says which chats may differ from
     * the acknowledged entry. Honoured only for an id that `marked` alone names (not the net, the unheld set, the view-only
     * set, a whole or rewrite-all pass) and only while this encoder holds a basis for its entity; any other id is encoded
     * whole. Absent means every named character is read whole.
     */
    narrow?: ReadonlyMap<string, NarrowSpec>
    /**
     * Names the key object of a live chat (undefined: it has none). With it the encoder remembers every chat it frames
     * (`ChatCarry`), which a later request's `narrow` needs. Absent, nothing is remembered and nothing is narrowed.
     */
    chatKeyOf?: (chat: object) => object | undefined
}

export interface SavePlan {
    /** `CommitRequest.newUnits`: the units the commit writes, the manifest included. */
    readonly newUnits: number
    /**
     * No unit but the manifest would be written and the manifest names what the previous one names: the pass changed
     * nothing and the commit can be skipped. Never true
     * while an attempt is pending: its write may have landed, so a pass that reverts it must commit. Nor is it ever true
     * when the acknowledged encoding moved while the plan was made: the plan compared against a base that is no longer
     * the store's, so its acknowledgement throws instead of the pass being skipped.
     */
    readonly unchanged: boolean
    /**
     * The named characters this pass could not read and went on without: carried from the acknowledged encoding when it
     * holds them, left out when it does not. They count for nothing in `unchanged`.
     */
    readonly skipped: readonly SkippedCharacter[]
    /**
     * The modules, preset lists, settings fields and plugin-data keys this pass could not read and went on without: the
     * saved copy is carried when the acknowledged encoding holds it (`saved`), else the item is left out.
     */
    readonly skippedItems: ScopedPlan['skippedItems']
    /** The pass encoded the modules; false means it carried them whole, so it said nothing about any module item. */
    readonly modulesEncoded: boolean
    /** The `chaId` of every character this pass encoded. */
    readonly encoded: readonly string[]
    /** The `chaId` of every character this pass wrote from its acknowledged entry plus the live view fields; never in `encoded`. */
    readonly viewed: readonly string[]
    /** The `String(chaId)` of every slot of the pass's copy of the character list (`ScopedPlan.listed`). */
    readonly listed: readonly string[]
    /** Existing units the new manifest names without writing them, and the names (taken at plan time) of the characters and modules carried by key. */
    readonly carried: ScopedPlan['carried']
    /** The identity and digest of every unit this plan writes that holds no Ref of another unit (`ScopedPlan.written`). */
    readonly written: ScopedPlan['written']
    /** The commit request of this plan; its build runs `finalize` under the attempt's own mint and keeps that tree. */
    commitRequest(): CommitRequest
    /**
     * After `committed`: the tree of the attempt that landed becomes the acknowledged encoding. Throws when no build
     * ran, and when the acknowledged encoding moved since this plan was made (a stale plan names keys it must not).
     */
    acknowledge(): void
    /**
     * After `unknown`: the attempt is remembered so a later base read that shows its manifest current can adopt it.
     * Throws when no build ran.
     */
    keepAsPending(): void
    /**
     * The loop's statement that this plan was settled without a commit. When the plan itself performed the taint reset
     * (`SavePassRequest.viewBasisReset`) and it is unchanged, every character it encoded whole with an unsplit core that
     * held a view basis before the reset gets it back; nothing else is added and nothing is removed. A plan that did not
     * reset, a changed plan, and a plan whose reset set was since replaced (a later reset, an acknowledgement, an adoption
     * or a pending attempt) give nothing back. Safe to call on any plan.
     */
    settleUnchanged(): void
    /**
     * True once this plan's build ran. A commit that ended before its build wrote no manifest of this plan, so it has
     * no attempt to keep as pending.
     */
    readonly built: boolean
}

export interface SaveEncoder {
    /** Plans one pass over the acknowledged encoding. Errors of the codec surface typed and unmodified. */
    plan(db: Database, request: SavePassRequest): Promise<SavePlan>
    /**
     * Adopts the pending attempt when `currentKey` is its manifest: the attempt landed after all. Every plan made
     * before an adoption is stale and must be made again.
     */
    adoptIfCurrent(currentKey: string | null): boolean
    /**
     * Moves the acknowledged encoding to `next`, the encoding of a tree a peer committed that the page has taken in
     * (the fast-forward). Throws while an attempt is pending, as its write may have landed, and when `next` names no
     * manifest; the encoder is then unchanged. Every value shadow is dropped, and every plan made before it is stale:
     * it is never `unchanged`, and its `acknowledge` throws.
     */
    fastForward(next: PreviousEncoding): void
    /**
     * True once `fastForward(next)` moved the acknowledged encoding to a peer's tree; never reset for this encoder. Read
     * only by the automatic clean-up's own-base fact, which refuses for the rest of the page load after a fast-forward.
     */
    readonly fastForwarded: boolean
    /**
     * The manifest key of the attempt kept as pending, null when none: set by `keepAsPending`, cleared by an adoption
     * or by the acknowledgement of a later plan. The caller resolves it against the base read (`adoptIfCurrent`, or
     * the clearing acknowledgement) before it plans: a plan made before an adoption is stale and cannot be
     * acknowledged.
     */
    readonly pendingKey: string | null
    /**
     * Whether the acknowledged encoding holds a module index and its unit, so a pass can carry the modules whole
     * (`SavePassRequest.carryModules`). False for an encoding that never held one.
     */
    carriesModules(): boolean
    /** The manifest key of the acknowledged encoding. */
    readonly manifestKey: string
    /** The acknowledged encoding, read only: the loop compares a later put-back against the latest committed tree. */
    acknowledged(): PreviousEncoding
    /**
     * Whether a character is a cold stub or a module is a module stub. Such a slot is not resident, so save mine over a
     * base that does not name this page's manifest would carry keys the store may no longer hold.
     */
    hasStubs(db: Database): boolean
    /**
     * Whether a resident character is what the acknowledged encoding holds: `characterMatchesAcknowledged` plus the
     * `lastInteraction` and `trashTime` entry fields, which that primitive leaves to the stub overlay. `clean` means a
     * pass naming the character plans nothing for it. `unknown` while an attempt is pending, and for any fault of the
     * read (logged): only a full pass can answer then.
     *
     * Its only state is the value shadows. A resident whose last verdict was `clean` against the current acknowledged
     * encoding keeps its plain JSON tree (the value `toPlainJson` read) and its live `type`; the next visit that reads
     * a tree equal to it, with the same prologue result, answers the primitive's `clean` without re-deriving. The
     * verdict of the primitive is a function of that tree, the live `type`, the acknowledged encoding and the
     * encoder's constants, so equal inputs give an equal verdict. An acknowledgement keeps the shadow of a character
     * whose verdict basis (`sameVerdictBasis`) is unchanged and drops the others; every other replacement of the
     * acknowledged encoding and every pending attempt drops all shadows.
     */
    verdictOf(slot: character | groupChat): AcknowledgedVerdict
    /**
     * `verdictOf` for a caller that shares the main thread: it awaits `pause` between the stages of the emit of a
     * shadow miss (a shadow hit has no stage to wait in), so the verdict is not one long task. It answers for the
     * character as it was read in the first stretch, before any wait, and admits the same shadow `verdictOf` would. The
     * caller must not change the acknowledged encoding or set an attempt pending while it waits (the save loop is
     * suspended); if that happens the answer is `unknown` and the character's shadow is dropped. A `pause` that
     * rejects rejects the verdict, with no shadow admitted or dropped.
     */
    verdictOfYielding(slot: character | groupChat, pause: () => Promise<void>): Promise<AcknowledgedVerdict>
    /**
     * `verdictOf` for the content of a resident character: the entry's `chatPage` and the `lastInteraction` entry field
     * are view state and are left out, so a character that differs only in them is `clean`. Every other difference,
     * `firstMsgIndex` and `trashTime` included, is `dirty`. `unknown` while an attempt is pending, and for any fault of
     * the read (logged). It reads the live character afresh and keeps no state.
     */
    contentVerdictOf(slot: character | groupChat): AcknowledgedVerdict
    /**
     * Whether the database's front (everything a pass writes outside the resident characters and the modules: the
     * settings, presets, plugins, plugin storage, loadouts, statics, the character list's order and membership, and the
     * manifest) is what the acknowledged encoding holds. It runs the fixed-group comparison every marked pass makes
     * with every resident carried and no module encoded: `clean` iff that plan would write nothing and skipped no item.
     * `unknown` while an attempt is pending, and for any fault of the read (logged). It changes nothing but the memos and never adopts.
     */
    frontVerdictOf(db: Database): Promise<AcknowledgedVerdict>
    /**
     * `workspacesMatch` of the database against `against` with the workspace memo, so a text this session already knows
     * is not framed again. It changes nothing but the memo and never adopts.
     */
    workspacesMatch(db: Database, against: PreviousEncoding): boolean
    /** `readWorkspaces` of the database over `against` with the workspace memo, under the same rule as `workspacesMatch`. */
    readWorkspaces(db: Database, against: PreviousEncoding): EncodedWorkspace[] | null
    /**
     * Drops the shadow of every character not in `residents`. The idle net calls it with the resident ids it computed
     * for the slot, before any early return, so a character that was put back stops being held.
     */
    pruneShadows(residents: ReadonlySet<string>): void
    /** How many shadows are held and what they are charged in total: at most `SHADOW_TOTAL_BUDGET`. */
    shadowStats(): { entries: number, charged: number }
    /** How many chunk texts the chunk memo remembers and what they are charged: at most the memo's own total budget. */
    chunkMemoStats(): { entries: number, charged: number }
    /** How many workspace file texts the workspace memo remembers and what they are charged; only adopted units' texts stay. */
    workspaceMemoStats(): { entries: number, charged: number }
    /**
     * Whether a cold stub would make a full pass refuse it, load it or write it: its handle is not held, it names a
     * unit other than the entry's, its id is shared, its entry is missing or its overlaid entry differs from the
     * acknowledged one. Pure: it changes no state. The idle net does not call it: it uses `netScan`, and this is
     * `netScan`'s reference predicate (the two answer alike).
     */
    stubsNeedFullPass(db: Database): boolean
    /** The chaIds of the resident characters the acknowledged encoding cannot carry: the new-character rule of `plan`. */
    unheldChaIds(db: Database): string[]
    /**
     * Whether the acknowledged encoding holds `chaId` (its `#0` entity). Pure and synchronous: it reads the current
     * encoding only, changes nothing and never builds. The write hook's mark classifier asks it at a tail placement and
     * relies on a basis only ever being granted for an entity the acknowledged encoding holds (`acknowledge`,
     * `grantRestoreBasis`).
     */
    holdsChaId(chaId: string): boolean
    /**
     * The idle net's checks in one pass over `db.characters`, with every character's `chaId` and `coldstorage` read
     * once. Against `unheldChaIds`, `stubsNeedFullPass` and the resident list, as the net decides over them: `unheld`
     * equals `unheldChaIds(db).length > 0`; `stubsNeedFull` equals `stubsNeedFullPass(db)`, a fault of the stub part
     * answering `true` as there; `residents` are the `chaId`s of the non-stub object slots in list order (what
     * `residentChaIds` returns). A fault reading a slot's `chaId` or `coldstorage` propagates, as it does from
     * `unheldChaIds`. The pass never stops early, so a later fault still propagates. It changes no encoder state that a
     * pass or a verdict reads; its only state is the handle index of the acknowledged encoding (which keeps the
     * encoding it was built from reachable until the next scan after an acknowledgement) and the stub memo below.
     *
     * `trust` lets the stub overlay check skip a stub whose overlay a scan already verified: `at` is the scan's clock and
     * `withinMs` the longest a verified overlay may go unread (the backstop). It affects only stubs whose memo is current:
     * the memo is keyed by the slot object, names the acknowledged entry object it was verified against, and expires at a
     * `dueAt` within `withinMs` of the verification. A new, replaced or un-stubbed slot, a changed `chaId` or `coldstorage`,
     * a shared id and a new acknowledged entry are never skipped; only an in-place edit of a stub's overlay fields can wait,
     * and for at most `withinMs`. The phase of a stub's `dueAt` is kept across re-verifications of a live memo and assigned
     * anew after the memo was deleted; a failed verification deletes the memo, in both modes. Without `trust` every stub is
     * verified, no memo is read or written, and the answer is the reference answer.
     */
    netScan(db: Database, trust?: NetScanTrust): NetScan
    /**
     * Gives the entity `u` a view basis for a character this page just restored from the units of `entry`, so the first
     * pass after its first visit is view-only or narrowed instead of a whole encode. The caller vouches, from the bytes it
     * read, that the live object is the decode of exactly the units `entry` names (none dropped or substituted, every unit
     * present) and that its core body is unsplit (`coreUnsplit`); the encoder checks the rest against the acknowledged
     * encoding: no attempt pending, the basis current for it, `u` the unshared entity of the entry's id, and the acknowledged
     * entry of `u` equal to `entry`. True when the basis was granted; false (nothing changed) on any doubt, and it never
     * throws. A later pass that carries or encodes the character keeps or replaces the grant as it does any basis.
     * Absent on an encoder that cannot grant.
     */
    grantRestoreBasis?(u: string, entry: ShardEntry, coreUnsplit: boolean): boolean
    /**
     * How the idle net should judge a resident character now (`windowMs` is the backstop window, 0 for no byte budget): `whole`
     * runs `verdictOfYielding`; `slice` runs `sliceVerdictOf`; `spent` means the character's sweep has read its framed bytes
     * for the window already and no slot serves it until the window ends. A character is sliced only after a whole verdict
     * whose shadow admission refused it (a character too large for a shadow), never once the breaker retired it, and not when
     * one slot would cover it all. Absent on an encoder that cannot slice.
     */
    sliceStatus?(chaId: string, at: number, windowMs: number): SliceStatus
    /**
     * One slot of a sliced character's verdict (see `SliceHow`). It judges the next members of the character's ring, from the
     * cursor, within `SLICE_BYTES` and the window's byte budget, each against the acknowledged encoding; the answer is `clean`
     * with `cleanSince` set only when the slot completed a sweep whose every member was judged clean under one verdict
     * basis and whose inlay list the members' terms reproduce, and `dirty` for any member that differs. Anything it cannot
     * answer as a slice (a read doubt, a character that is not sliced) is answered by the whole verdict, or, for
     * `continueOnly`, not served. Absent on an encoder that cannot slice.
     */
    sliceVerdictOf?(slot: character | groupChat, pause: () => Promise<void>, how: SliceHow): Promise<SliceVerdict>
    /** The `chaId`s with an open sweep that is not spent in the window `at` falls in. Absent on an encoder that cannot slice. */
    openSweeps?(at: number, windowMs: number): readonly string[]
    /** Closes every open sweep: no sweep that was open now can certify. Absent on an encoder that cannot slice. */
    closeSweeps?(): void
}

/** What `SaveEncoder.sliceStatus` answers. */
export type SliceStatus = 'whole' | 'slice' | 'spent'

/**
 * How one slot of a sliced verdict runs. `at` is the loop's clock for the slot and `windowMs` its backstop window (0: no
 * byte budget). `continueOnly` serves an open sweep and never opens one: with none open it is not served, and the slot
 * changes nothing. A spare slot passes it.
 */
export interface SliceHow {
    at: number
    windowMs: number
    continueOnly?: boolean
}

/**
 * What one slot of a sliced verdict answers. `cleanSince` is the clock a certified sweep sets (the instant the sweep began),
 * null for a partial answer, a dirty one or a whole one that was not clean; a whole clean fallback sets `at`. `served` is
 * false only for a `continueOnly` slot that found nothing to serve.
 */
export interface SliceVerdict {
    verdict: AcknowledgedVerdict
    cleanSince: number | null
    served: boolean
}

/** What `SaveEncoder.netScan` answers. */
export interface NetScan {
    unheld: boolean
    stubsNeedFull: boolean
    residents: string[]
    /** How many cold stubs the scan reached the overlay check for. */
    stubs: number
    /** How many of them it read: `stubs` without trust, fewer when a current memo skipped some. */
    stubsRead: number
}

/** The window in which `SaveEncoder.netScan` may skip a stub overlay it verified before. */
export interface NetScanTrust {
    at: number
    withinMs: number
}

export interface SaveEncoderOptions {
    /** The acknowledged encoding of the tree the page booted from. */
    previous: PreviousEncoding
    lists: ListDerivation
    env?: KeyEnv
    now?: () => number
    /**
     * What lets an unchanged statics unit be taken from the acknowledged encoding instead of read (see `StaticsOptions`):
     * the write generation and the hook's tracking predicate. Absent, statics is read on every pass.
     */
    staticsWatch?: { signal: () => number | null, tracked: (node: object, top: boolean) => boolean }
    /**
     * Names the key object of a live chat (undefined: it has none), for every pass and verdict of this encoder. A pass
     * request's own `chatKeyOf` wins. Absent, the encoder remembers nothing from a verdict, and a pass remembers nothing
     * unless its request names one.
     */
    chatKeyOf?: (chat: object) => object | undefined
    /** Tests only: the memo of what each framed chat last emitted, so a test can read it. Production passes none. */
    carryMemo?: WeakMap<object, ChatCarryEntry>
    /**
     * Gives the units of entity `u` (every entity without `u`) of the acknowledged encoding their digests, which the
     * residency defers after a restore. The encoder calls it before every read of a character's unit digests: the named
     * branch of a pass, each verdict and the sliced verdict. It never registers on the encoder, so it cannot build a
     * deferred encoding. Absent, every unit already has its digest.
     */
    flushDigests?: (u?: string) => void
    /** Tests only: the engineering constants of the verdict, so a small character can stand for a large one. Production passes none. */
    verdictLimits?: VerdictLimits
}

/** The verdict constants a test may replace; each absent member keeps the constant. */
export interface VerdictLimits {
    /** In place of `SLICE_BYTES`. */
    sliceBytes?: number
    /** In place of `SHADOW_CHARACTER_CAP` and `SHADOW_TOTAL_BUDGET`: a clean character charged more is refused a shadow. */
    shadowBudget?: number
    /** Forces the member to be judged dirty: `'core'`, or the cid of a chat. */
    sliceFault?: (member: string) => boolean
}

/** The most framed bytes one slot of a sliced verdict packs; a first member larger than it is taken alone while the window's byte budget has that much left. */
export const SLICE_BYTES = 4 * 1024 * 1024

/** The longest an encoder goes without a full read of statics while its writes are unseen by the write generation. */
export const STATICS_VERIFY_MS = 60_000

/** A plan used out of its protocol: acknowledged without a build, or after the acknowledged encoding moved. */
export class SavePlanError extends Error {
    constructor(message: string) {
        super(message)
        this.name = 'SavePlanError'
    }
}

function manifestKeyOf(encoding: PreviousEncoding): string {
    const unit = encoding.units.get('manifest')
    if (unit === undefined) {
        throw new CodecInputError('The acknowledged encoding holds no manifest unit.')
    }
    return unit.key
}

/** The chaIds of the resident characters whose handle (`chaId#occurrence`) the encoding does not hold: they cannot be carried. */
function unheldChaIds(db: Database, previous: PreviousEncoding): string[] {
    if (!Array.isArray(db.characters)) {
        return []
    }
    const occurrences = new Map<string, number>()
    const out: string[] = []
    for (const slot of db.characters) {
        if (typeof slot !== 'object' || slot === null) {
            continue
        }
        const chaId = String((slot as { chaId?: unknown }).chaId ?? '')
        const occurrence = occurrences.get(chaId) ?? 0
        occurrences.set(chaId, occurrence + 1)
        if (!isColdStub(slot) && !previous.entities.has(`${chaId}#${occurrence}`)) {
            out.push(chaId)
        }
    }
    return out
}

const MOVED_ENTRY_FIELDS = ['lastInteraction', 'trashTime'] as const
/** The moved entry fields the content verdict compares: `lastInteraction` is view state and is left out. */
const CONTENT_MOVED_ENTRY_FIELDS = ['trashTime'] as const

/**
 * Whether the live moved entry fields (`lastInteraction` and `trashTime`, or the names given) are what the entry
 * holds. A pass writes a field to the entry only when the codec would move it (`movable`), so an unmovable or removed
 * value expects the entry without the field.
 */
function movedFieldsMatch(slot: character | groupChat, entry: ShardEntry, names: readonly (typeof MOVED_ENTRY_FIELDS)[number][] = MOVED_ENTRY_FIELDS): boolean {
    for (const name of names) {
        const live = slot[name]
        const expected = live !== undefined && movable(name, live)
        if (expected !== Object.hasOwn(entry, name) || (expected && !Object.is(live, entry[name]))) {
            return false
        }
    }
    return true
}

/**
 * The largest charge one character's shadow may have, and the most all shadows together may be charged. A character
 * may use the whole budget, so the cap equals it: a character over the budget is derived on every visit. Engineering
 * constants, not settings.
 */
export const SHADOW_CHARACTER_CAP = 64 * 1024 * 1024
export const SHADOW_TOTAL_BUDGET = 64 * 1024 * 1024

/**
 * What a shadow is charged: an upper bound of the heap its tree pins, from a count of the character's text (twice that
 * for text V8 keeps at two bytes per unit, plus a margin), a header per string and a cost per object or array. The count
 * is the acknowledged framed bytes, except for a character with a chat whose memory is shared between kept rerolls: the
 * stored form is then much smaller than the tree, so `admitShadow` counts the text and the other values of the tree
 * itself. The tree can outlive its character's residency until the next prune, so bytes are charged in full.
 */
export function shadowChargeOf(acknowledgedBytes: number, strings: number, containers: number): number {
    return Math.ceil(acknowledgedBytes * 2.2 + strings * 32 + containers * 200)
}

/** An object with more keys than this is kept by V8 as a hash table, which costs memory per key. */
const HASH_TABLE_KEYS = 1_000

/**
 * The strings and containers (objects and arrays) of a plain tree, the summed length of its string values, the count of
 * its values that are neither (numbers, booleans and nulls) and the keys of its objects with more than
 * `HASH_TABLE_KEYS`; one pass, only run when a shadow is admitted.
 */
function weighPlain(root: JsonValue): { strings: number, containers: number, text: number, scalars: number, wideKeys: number } {
    let strings = 0
    let containers = 0
    let text = 0
    let scalars = 0
    let wideKeys = 0
    const pending: JsonValue[] = [root]
    for (let value = pending.pop(); value !== undefined; value = pending.pop()) {
        if (typeof value === 'string') {
            strings++
            text += value.length
        } else if (typeof value === 'object' && value !== null) {
            containers++
            const children = Array.isArray(value) ? value : Object.values(value)
            if (!Array.isArray(value) && children.length > HASH_TABLE_KEYS) {
                wideKeys += children.length
            }
            for (const child of children) {
                pending.push(child)
            }
        } else {
            scalars++
        }
    }
    return { strings, containers, text, scalars, wideKeys }
}

type PrimitiveValue = string | number | boolean | bigint | symbol | null | undefined

function isPrimitive(value: unknown): value is PrimitiveValue {
    return value === null || (typeof value !== 'object' && typeof value !== 'function')
}

/** What a shadow keeps of a clean character: its plain tree, the live `type` read with it, and what it is charged. */
interface VerdictShadow {
    plain: JsonObject
    type: PrimitiveValue
    charged: number
}

/** What a slot of a sliced verdict found dirty: the core side, one chat, or something of the entry itself (the chats list, the moved fields, the inlay list). */
type SliceMember = 'core' | 'chat' | 'entry'

/**
 * An open sweep of a sliced character: the members judged clean since `since` under one verdict basis, and the inlay terms
 * they gave. `gen` binds it to the live slot object it was opened on. `since` is null from a restart until the next slot
 * that serves it, and a sweep with no `since` never certifies.
 */
interface SliceSweep {
    gen: number
    since: number | null
    judged: Set<number>
    terms: Map<number, InlayTerm>
    coreTerm: InlayTerm | null
}

/** The slice the last `dirty` answer named, with the acknowledged entry it was judged against; `decideBreaker` reads it in the pass that answer caused. */
interface SliceDirty {
    member: SliceMember
    cid: string | null
    acknowledged: ShardEntry
}

/**
 * What a sliced character holds: its entity id, the cursor (a ring position: 0 is the core side, `i` the chat at index
 * `i - 1`), the open sweep, the byte window and the pending breaker decision. It survives everything but an entity change
 * and a prune.
 */
interface SliceState {
    u: string
    cursor: number
    sweep: SliceSweep | null
    window: { at: number, bytes: number }
    dirtyAt: SliceDirty | null
}

/** The members one slot judges (ring positions) and their framed bytes; `spent` and `whole` judge none. */
interface SlotPlan {
    whole: boolean
    spent: boolean
    members: number[]
    bytes: number
}

/** The id a character's shadow is held under; null when the slot is not an object or its id cannot be read. */
function shadowKeyOf(slot: character | groupChat): string | null {
    try {
        return typeof slot === 'object' && slot !== null ? String((slot as { chaId?: unknown }).chaId ?? '') : null
    } catch {
        return null
    }
}

function stubsNeedFullPassOver(db: Database, previous: PreviousEncoding): boolean {
    if (!Array.isArray(db.characters)) {
        return false
    }
    const slots = db.characters.filter((slot): slot is character | groupChat => typeof slot === 'object' && slot !== null)
    const holders = new Map<string, number>()
    for (const slot of slots) {
        const chaId = String((slot as { chaId?: unknown }).chaId ?? '')
        holders.set(chaId, (holders.get(chaId) ?? 0) + 1)
    }
    let entries: Map<string, ShardEntry> | null = null
    const seen = new Map<string, number>()
    for (const slot of slots) {
        const chaId = String((slot as { chaId?: unknown }).chaId ?? '')
        const occurrence = seen.get(chaId) ?? 0
        seen.set(chaId, occurrence + 1)
        if (!isColdStub(slot)) {
            continue
        }
        const u = previous.entities.get(`${chaId}#${occurrence}`)
        if (u === undefined || (slot as { coldstorage?: unknown }).coldstorage !== u
            || (holders.get(chaId) ?? 0) > 1 || previous.entities.has(`${chaId}#1`)) {
            return true
        }
        entries ??= previousEntriesOf(previous)
        const before = entries.get(u)
        if (before === undefined || !sameJsonValue(overlayStub(before, slot), before)) {
            return true
        }
    }
    return false
}

/** The phases a stub's `dueAt` is spread over; the backstop window over this is the idle net's scan interval. */
const NET_SCAN_PHASES = 15

/** What a scan verified about one stub's overlay: against which acknowledged entry object, when, and until when it need not be read. */
interface StubMemo {
    entry: ShardEntry
    verifiedAt: number
    dueAt: number
    phase: number
}

/**
 * What one encoder's `netScan` keeps between scans. `index` follows the acknowledged encoding by identity and is rebuilt
 * when `previous` is another object; `entries` is built on first need and stored only after the build returned. `memos` is
 * keyed by the slot object, so a replaced or copied slot has none.
 */
interface NetScanState {
    index: { of: PreviousEncoding, handles: HandleIndex, entries: Map<string, ShardEntry> | null } | null
    memos: WeakMap<object, StubMemo>
    nextPhase: number
}

function newNetScanState(): NetScanState {
    return { index: null, memos: new WeakMap(), nextPhase: 1 }
}

/**
 * The next phase boundary after `at` for `phase`: boundaries sit at absolute multiples of `withinMs / NET_SCAN_PHASES`
 * offsets, so `at < result <= at + withinMs`. Stubs verified in one burst are read again on different scans.
 */
function stubDueAt(at: number, withinMs: number, phase: number): number {
    const offset = Math.floor(withinMs * phase / NET_SCAN_PHASES) % withinMs
    const remainder = (((offset - at) % withinMs) + withinMs) % withinMs
    return at + (remainder === 0 ? withinMs : remainder)
}

/** See `SaveEncoder.netScan`. */
function netScanOver(db: Database, previous: PreviousEncoding, state: NetScanState, trust: NetScanTrust | undefined): NetScan {
    const characters = db.characters
    if (!Array.isArray(characters)) {
        return { unheld: false, stubsNeedFull: false, residents: [], stubs: 0, stubsRead: 0 }
    }
    if (state.index === null || state.index.of !== previous) {
        state.index = { of: previous, handles: handleIndexOf(previous.entities), entries: null }
    }
    const index = state.index
    const { heldU, sharedHeld } = index.handles
    // The count of object slots per id: a slot's occurrence is the count before it, and the final count is the id's holders.
    const holders = new Map<string, number>()
    const residents: string[] = []
    const candidates: Array<{ chaId: string, u: string, slot: OverlaidFields }> = []
    let unheld = false
    let stubsNeedFull = false
    for (const slot of characters) {
        if (typeof slot !== 'object' || slot === null) {
            continue
        }
        const chaId = String((slot as { chaId?: unknown }).chaId ?? '')
        const coldstorage = (slot as { coldstorage?: unknown }).coldstorage
        const occurrence = holders.get(chaId) ?? 0
        holders.set(chaId, occurrence + 1)
        if (!coldstorage) {
            if (!(occurrence === 0 ? heldU.has(chaId) : previous.entities.has(`${chaId}#${occurrence}`))) {
                unheld = true
            }
            residents.push(chaId)
            continue
        }
        if (stubsNeedFull) {
            continue
        }
        const u = occurrence === 0 ? heldU.get(chaId) : previous.entities.get(`${chaId}#${occurrence}`)
        if (u === undefined || coldstorage !== u || sharedHeld.has(chaId)) {
            stubsNeedFull = true
            continue
        }
        candidates.push({ chaId, u, slot: slot as OverlaidFields })
    }
    let stubsRead = 0
    if (!stubsNeedFull && candidates.length > 0) {
        // The slot being verified: a fault while reading it leaves no memo for it either.
        let verifying: object | null = null
        try {
            // Every holder count is final here, so a shared id is known before any entry is looked up.
            if (candidates.some(candidate => (holders.get(candidate.chaId) ?? 0) > 1)) {
                stubsNeedFull = true
            } else {
                const entries = index.entries ?? previousEntriesOf(previous)
                index.entries = entries
                for (const candidate of candidates) {
                    const slot = candidate.slot
                    const before = entries.get(candidate.u)
                    if (before === undefined) {
                        state.memos.delete(slot)
                        stubsNeedFull = true
                        break
                    }
                    const memo = trust === undefined ? undefined : state.memos.get(slot)
                    if (trust !== undefined && memo !== undefined && memo.entry === before && memo.verifiedAt <= trust.at && trust.at < memo.dueAt) {
                        continue
                    }
                    verifying = slot
                    stubsRead++
                    if (!overlayLeavesEntry(slot, before)) {
                        state.memos.delete(slot)
                        stubsNeedFull = true
                        break
                    }
                    verifying = null
                    if (trust !== undefined) {
                        let phase = memo?.phase
                        if (phase === undefined) {
                            phase = state.nextPhase
                            state.nextPhase = phase % NET_SCAN_PHASES + 1
                        }
                        state.memos.set(slot, { entry: before, verifiedAt: trust.at, dueAt: stubDueAt(trust.at, trust.withinMs, phase), phase })
                    }
                }
            }
        } catch (error) {
            if (verifying !== null) {
                state.memos.delete(verifying)
            }
            console.error('The cold stubs could not be checked against the acknowledged encoding; a full pass will decide.', error)
            stubsNeedFull = true
        }
    }
    return { unheld, stubsNeedFull, residents, stubs: candidates.length, stubsRead }
}

/** The encoding with no digest on any unit: nothing in it can be reused, while every key stays taken and every identity stays known. */
function withoutDigests(encoding: PreviousEncoding): PreviousEncoding {
    const units = new Map<string, ReusableUnit>()
    for (const [identity, unit] of encoding.units) {
        units.set(identity, { key: unit.key, type: unit.type, ref: unit.ref })
    }
    return { ...encoding, units }
}

function scopeOf(
    db: Database, previous: PreviousEncoding, request: SavePassRequest, split: SavePassSplitRecorder | null, hasBasis: (u: string) => boolean,
): EncodeScope {
    const everything = request.whole || request.rewriteAll === true
    const modules = request.carryModules !== true && (everything || request.modules || request.net?.modules === true)
    if (everything) {
        return { modules, characters: 'all', yield: request.yield, skipUnsavableCharacters: true, skipUnsavableItems: true }
    }
    const characters = new Set<string>(request.marked)
    const netChaId = request.net?.chaId
    if (typeof netChaId === 'string') {
        characters.add(netChaId)
    }
    const unheld = unheldChaIds(db, previous)
    if (MEASURE && split !== null) {
        split.noteUnheld(unheld)
    }
    for (const chaId of unheld) {
        characters.add(chaId)
    }
    const scope: EncodeScope = { modules, characters, yield: request.yield, skipUnsavableCharacters: true, skipUnsavableItems: true }
    if (request.narrow !== undefined && request.narrow.size > 0) {
        // Only an id that `marked` alone names is read narrowed: the net's verdict, the unheld rule and the view-only
        // rule each name a character for a reason the marks' chat parts say nothing about.
        const specs = new Map<string, NarrowSpec>()
        for (const [chaId, spec] of request.narrow) {
            if (request.marked.has(chaId) && chaId !== netChaId && !unheld.includes(chaId) && request.viewOnly?.has(chaId) !== true) {
                specs.set(chaId, spec)
            }
        }
        if (specs.size > 0) {
            scope.narrow = { specs, hasBasis }
        }
    }
    if (request.viewOnly !== undefined) {
        // A character the pass names for any other reason is encoded in full.
        const chaIds = new Set<string>()
        for (const chaId of request.viewOnly) {
            if (!characters.has(chaId)) {
                chaIds.add(chaId)
            }
        }
        if (chaIds.size > 0) {
            scope.viewOnly = { chaIds, hasBasis }
        }
    }
    return scope
}

export function createSaveEncoder(options: SaveEncoderOptions): SaveEncoder {
    const env = options.env ?? defaultKeyEnv
    const now = options.now ?? (() => Date.now())
    const limits = options.verdictLimits
    const shadowCharacterCap = limits?.shadowBudget ?? SHADOW_CHARACTER_CAP
    const shadowTotalBudget = limits?.shadowBudget ?? SHADOW_TOTAL_BUDGET
    const sliceLimit = limits?.sliceBytes ?? SLICE_BYTES
    let previous = options.previous
    let pending: EncodedTree | null = null
    let fastForwarded = false
    manifestKeyOf(previous)
    // What `netScan` keeps between scans (see `SaveEncoder.netScan`): the handle index of `previous` and the stub memo.
    const netScanState = newNetScanState()

    // The value shadows (see `SaveEncoder.verdictOf`), by `chaId`. They belong to one acknowledged encoding: `shadowOf`
    // is the one they were taken against. `resetShadows` runs wherever `previous` is replaced or `pending` is set, except
    // an acknowledgement, which `rebaseShadows` moves to the new encoding keeping the shadows whose verdict basis is equal.
    const shadows = new Map<string, VerdictShadow>()
    let shadowOf: PreviousEncoding = previous
    let shadowsCharged = 0
    // The saved chunk texts, for the page's whole life: a pure cache of text -> digest, so no acknowledgement resets it.
    const chunkMemo = new ChunkMemo()
    // The saved workspace file texts. Unlike the chunk memo it is pruned at every adoption (`adopt`): a deleted file's or
    // workspace's text must not stay pinned, and a carried or scoped-out file keeps its entry because `previous` holds it.
    // It has no cap: the adoption pruning bounds it to one text per stored file, the same strings the database holds, and
    // a cap below the stored text would make every save re-digest the files it pushed out.
    const workspaceMemo = new ChunkMemo(Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY)
    // The last draft list framed, kept for the encoder's life whether or not the plan that framed it commits.
    const chatDraftsMemo: ChatDraftsMemo = {}
    // What each framed chat last emitted (see `ChatCarry`), for the encoder's life: held weakly by the chat's key object, and
    // never trusted on its own, since a carry also needs the acknowledged entry to name the same refs.
    const carryMemo = options.carryMemo ?? new WeakMap<object, ChatCarryEntry>()
    // The last statics value read and the clock of the last full read of it, for the encoder's life (see `StaticsMemo`).
    const staticsMemo: StaticsMemo = { distrusted: false }
    let staticsReadAt = now()
    let staticsDisagreementReported = false

    /** The `statics` encode option of one pass, or none when the encoder has no watch. */
    function staticsOptionOf(verify: boolean): StaticsOptions | undefined {
        const watch = options.staticsWatch
        if (watch === undefined) {
            return undefined
        }
        return {
            memo: staticsMemo,
            signal: watch.signal,
            tracked: watch.tracked,
            verify,
            onFullRead: () => { staticsReadAt = now() },
            onDisagree: () => {
                if (staticsDisagreementReported) {
                    return
                }
                staticsDisagreementReported = true
                recordCaughtError('saveEncoder.staticsSignal', new Error('A full read of statics differed from the unit the write generation vouched for.'))
            },
        }
    }

    /** Makes `next` the acknowledged encoding and drops the workspace memo entries it does not hold. */
    function adopt(next: PreviousEncoding): void {
        previous = next
        workspaceMemo.retainOnly(identity => next.units.has(identity))
    }

    function dropShadow(chaId: string | null): void {
        const held = chaId === null ? undefined : shadows.get(chaId)
        if (chaId !== null && held !== undefined) {
            shadowsCharged -= held.charged
            shadows.delete(chaId)
            if (MEASURE) {
                noteNetShadowEvent('cleared')
            }
        }
    }

    // The view basis: the entity ids whose acknowledged entry is one this page's own encode wrote with an unsplit core,
    // taken against `basisOf`. It answers only while `basisOf` is the acknowledged encoding, so every replacement of that
    // encoding the page did not make through an acknowledgement empties it (`resetBasis`). Every replacement of the set is
    // a new object, so a plan's `settleUnchanged` can tell its own reset set from a later one; it only adds to that set.
    let viewBasis = new Set<string>()
    let basisOf: PreviousEncoding = previous

    function hasBasis(u: string): boolean {
        return basisOf === previous && viewBasis.has(u)
    }

    function resetBasis(): void {
        viewBasis = new Set<string>()
        basisOf = previous
    }

    // Measurement builds only: the entity ids whose basis an acknowledged tainted plan dropped and that have not held one
    // since. An adoption, a fast-forward or a pending attempt forgets them: its own reset is the cause of any later
    // refusal. A later tainted plan does not, so a refusal inside it is still attributed to the earlier drop.
    const droppedByCommit = new Set<string>()

    // Measurement builds only: hasBasis, noting the first refusal of an id a tainted commit dropped.
    function hasBasisMeasured(u: string): boolean {
        const held = hasBasis(u)
        if (!held && droppedByCommit.delete(u)) {
            noteBasisDropDenied()
        }
        return held
    }

    /**
     * Gives the acknowledged units of the entities `chaId` names their digests (see `SaveEncoderOptions.flushDigests`).
     * Called in the first synchronous stretch of every reader that compares, reuses or carries a character's units. A
     * fault propagates: a verdict answers `unknown` and a pass fails, and nothing is judged over a missing digest.
     */
    function flushDigestsOf(chaId: string | null): void {
        const flush = options.flushDigests
        if (flush === undefined || chaId === null) {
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

    function resetShadows(): void {
        if (MEASURE && shadows.size > 0) {
            noteNetShadowEvent('cleared', shadows.size)
        }
        shadows.clear()
        shadowsCharged = 0
        shadowOf = previous
        closeAllSweeps()
    }

    /**
     * Moves the shadows from the acknowledged encoding `from` to the current one, dropping the shadow of every character
     * whose verdict basis differs. A kept shadow keeps its charge: an equal entry names equal units. Any fault falls
     * back to dropping every shadow, so a landed commit is never turned into a thrown pass.
     */
    function rebaseShadows(from: PreviousEncoding): void {
        try {
            if (shadowOf !== from) {
                resetShadows()
                return
            }
            for (const chaId of [...shadows.keys()]) {
                if (!sameVerdictBasis(from, previous, chaId)) {
                    dropShadow(chaId)
                }
            }
            shadowOf = previous
        } catch {
            resetShadows()
        }
    }

    /**
     * Keeps the clean character's tree when admission allows; a character's earlier shadow is gone either way. Answers
     * `refused` only for a clean character that the byte budget turned away, which is what marks it for sliced verdicts.
     */
    function admitShadow(base: VerdictBase, plain: JsonObject, type: unknown): 'kept' | 'refused' | 'unfit' {
        const replaced = shadows.get(base.chaId)
        if (replaced !== undefined) {
            shadowsCharged -= replaced.charged
            shadows.delete(base.chaId)
        }
        let outcome: 'refused' | 'unfit' = 'unfit'
        if (isPrimitive(type)) {
            const { strings, containers, text, scalars, wideKeys } = weighPlain(plain)
            // A shared memory item is one copy in the store and one per kept reroll in the tree, and a number in a list
            // costs up to 28 bytes (13 units give 28.6). Other characters are charged from their stored bytes alone.
            const shared = base.acknowledged.chats.some(chat => chat.alt?.some(isAltPoolRef) === true)
            const stored = acknowledgedBytesOf(previous, base.acknowledged)
            const bytes = shared ? Math.max(stored, text + 13 * scalars) : stored
            const charged = shadowChargeOf(bytes, strings, containers) + (shared ? 64 * wideKeys : 0)
            if (charged <= shadowCharacterCap && shadowsCharged + charged <= shadowTotalBudget) {
                shadows.set(base.chaId, { plain, type, charged })
                shadowsCharged += charged
                return 'kept'
            }
            outcome = 'refused'
        }
        if (MEASURE) {
            noteNetShadowEvent('refused')
        }
        return outcome
    }

    /**
     * The verdict of `SaveEncoder.verdictOf` as stages. The live slot is read in the first stretch, up to the first
     * yield: the plain tree and the live entry fields. A driver that waits between the stages answers for that instant,
     * and an admitted shadow is that read's tree. `movedFieldsMatch` runs after the last stage and reads the slot as it
     * is then, as it does for every verdict, shadow hits included. `waits` (measurement builds) is the time the driver
     * spent waiting, which `primitiveMs` leaves out.
     */
    function* verdictSteps(slot: character | groupChat, waits?: StepWaits, onRefused?: (base: VerdictBase) => void): Steps<AcknowledgedVerdict> {
        if (pending !== null) {
            if (MEASURE) {
                noteNetShadow('none')
            }
            return 'unknown'
        }
        try {
            flushDigestsOf(shadowKeyOf(slot))
            const primitiveStartedAt = MEASURE ? performance.now() : 0
            const verdictOptions = { env, lists: options.lists, previous }
            let verdict: AcknowledgedVerdict = 'unknown'
            let tag: NetShadowTag = 'none' // measurement builds only; folded out of a normal build
            const base = verdictBaseOf(slot, previous)
            if (base === null) {
                dropShadow(shadowKeyOf(slot))
            } else {
                // A fault of the read answers `unknown` silently, as the primitive does for the same fault.
                let plain: JsonObject | null = null
                try {
                    plain = plainObject(slot, 'characters[0]')
                } catch {
                    dropShadow(base.chaId)
                }
                if (plain !== null) {
                    // The live entry fields are taken with the plain tree, before any yield. The `type` is the one input
                    // of the entry that is not in the plain tree's compare: a boxed or `toJSON` value can leave the tree
                    // equal while the entry reads it differently.
                    const live = entryLiveFieldsOf(slot)
                    const liveType = live.type
                    const held = shadowOf === previous ? shadows.get(base.chaId) : undefined
                    if (held !== undefined && Object.is(held.type, liveType) && sameJsonValue(plain, held.plain)) {
                        verdict = 'clean'
                        if (MEASURE) {
                            tag = 'hit'
                        }
                    } else {
                        if (MEASURE) {
                            tag = 'miss'
                        }
                        // With a key function the reuse-only emit remembers each chat it frames (`ChatCarry`), so a whole
                        // verdict that finds the character clean leaves the memo a narrowed pass needs.
                        const keyOf = options.chatKeyOf
                        const plainOptions = keyOf === undefined ? verdictOptions : { ...verdictOptions, chatCarry: { memo: carryMemo, keyOf } satisfies ChatCarry }
                        verdict = yield* acknowledgedPlainSteps(slot, plain, base, plainOptions, live)
                        if (verdict === 'clean') {
                            if (admitShadow(base, plain, liveType) === 'refused') {
                                onRefused?.(base)
                            }
                        } else {
                            dropShadow(base.chaId)
                        }
                    }
                }
            }
            if (MEASURE) {
                noteNetSlotPart('primitiveMs', performance.now() - primitiveStartedAt - (waits?.ms ?? 0))
                // Every eighth hit is judged again by the full primitive on the live slot, which re-reads everything.
                if (noteNetShadow(tag) && tag === 'hit' && base !== null) {
                    const tripwireStartedAt = performance.now()
                    const full = characterMatchesAcknowledged(slot, verdictOptions)
                    noteNetShadowTripwire(performance.now() - tripwireStartedAt)
                    if (full !== 'clean') {
                        noteNetShadowEvent('disagreed')
                        dropShadow(base.chaId)
                        verdict = full
                    }
                }
            }
            if (verdict !== 'clean' || base === null) {
                return verdict
            }
            const movedStartedAt = MEASURE ? performance.now() : 0
            const movedMatch = movedFieldsMatch(slot, base.acknowledged)
            if (MEASURE) {
                noteNetSlotPart('movedMs', performance.now() - movedStartedAt)
            }
            return movedMatch ? 'clean' : 'dirty'
        } catch (error) {
            dropShadow(shadowKeyOf(slot))
            console.error('The verdict of a resident character could not be read; a full pass will decide.', error)
            return 'unknown'
        }
    }

    // ---- sliced verdicts ----
    // A character whose whole verdict was refused a shadow (too large to hold one) is judged a few members at a time: the
    // core side and each chat are the members of a ring, a slot judges the next members from the cursor, and a sweep that
    // judged every member clean under one verdict basis may set the loop's clean clock. A slice never writes anything a
    // whole verdict would not: a `dirty` answer only names the character for the net pass, and every doubt is the whole
    // verdict's answer.
    const sliced = new Map<string, SliceState>()
    // The entity ids the breaker returned to whole verdicts, for the page's life.
    const retired = new Set<string>()
    // The sweep generation each live slot object is bound to: a slot object that is not the one a sweep opened on restarts it.
    const sweepOwner = new WeakMap<object, number>()
    let sweepGeneration = 0

    function sliceCapable(): boolean {
        return options.lists.characterInlayTerm !== undefined && options.lists.characterInlaysOfTerms !== undefined
    }

    function closeAllSweeps(): void {
        for (const state of sliced.values()) {
            state.sweep = null
        }
    }

    function closeSweep(chaId: string): void {
        const state = sliced.get(chaId)
        if (state !== undefined) {
            state.sweep = null
        }
    }

    /** Empties a sweep in place: it is open and keeps its cursor, but it judged nothing under a basis that still holds. */
    function restartSweep(sweep: SliceSweep, slot: object | null): void {
        sweep.judged.clear()
        sweep.terms.clear()
        sweep.coreTerm = null
        sweep.since = null
        if (slot !== null) {
            sweepGeneration++
            sweep.gen = sweepGeneration
            sweepOwner.set(slot, sweep.gen)
        }
        if (MEASURE) {
            noteNetSlice('sliceRestarts')
        }
    }

    /**
     * Moves the open sweeps from the acknowledged encoding `from` to the current one. A sweep stays valid only for a
     * character whose verdict basis (`sameVerdictBasis`) is unchanged: its stored terms were computed from content equal to
     * units that are still the acknowledged ones. Any other sweep restarts in place, so none spans a change of its
     * character's basis. A fault restarts every sweep.
     */
    function rebaseSweeps(from: PreviousEncoding): void {
        for (const [chaId, state] of sliced) {
            const sweep = state.sweep
            if (sweep === null) {
                continue
            }
            let same = false
            try {
                same = sameVerdictBasis(from, previous, chaId)
            } catch {
                same = false
            }
            if (!same) {
                restartSweep(sweep, null)
            }
        }
    }

    /** A whole verdict that refused the character a shadow: from now on it may be sliced, unless the breaker retired it. */
    function markSliced(base: VerdictBase): void {
        const u = base.acknowledged.u
        if (retired.has(u) || !sliceCapable()) {
            return
        }
        const held = sliced.get(base.chaId)
        if (held !== undefined && held.u === u) {
            return
        }
        sliced.set(base.chaId, { u, cursor: 0, sweep: null, window: { at: Number.NEGATIVE_INFINITY, bytes: 0 }, dirtyAt: null })
    }

    /** The state a character is sliced under right now with the entry it is judged against, or null for a whole verdict. */
    function sliceReady(chaId: string): { state: SliceState, acknowledged: ShardEntry } | null {
        const state = sliced.get(chaId)
        if (state === undefined || retired.has(state.u) || !sliceCapable()) {
            return null
        }
        const u = previous.entities.get(`${chaId}#0`)
        if (u === undefined || u !== state.u || previous.entities.has(`${chaId}#1`)) {
            return null
        }
        const acknowledged = previousEntryOf(previous, u)
        return acknowledged === undefined ? null : { state, acknowledged }
    }

    /** The window `at` falls in: the held one, or a fresh one when it ended or the clock moved back. With no budget the window never matters. */
    function windowOf(state: SliceState, at: number, windowMs: number): { at: number, bytes: number } {
        const held = state.window
        return windowMs > 0 && (at - held.at >= windowMs || at < held.at) ? { at, bytes: 0 } : held
    }

    /**
     * Which members a slot judges. Members are taken from the cursor around the ring while their framed bytes stay at most
     * `sliceLimit`, and never more than the window's budget has left: a window reads at most the character's framed bytes.
     * With nothing left, or a next member larger than what is left, the character is `spent` until the window ends. A
     * character one slot covers is `whole`.
     */
    function slotPlanOf(sizes: readonly number[], cursor: number, window: { bytes: number }, windowMs: number, total: number): SlotPlan {
        let ring = 0
        for (const size of sizes) {
            ring += size
        }
        if (ring <= sliceLimit) {
            return { whole: true, spent: false, members: [], bytes: 0 }
        }
        const remaining = windowMs > 0 ? total - window.bytes : Number.POSITIVE_INFINITY
        const members: number[] = []
        let bytes = 0
        if (remaining > 0) {
            for (let k = 0; k < sizes.length; k++) {
                const index = (cursor + k) % sizes.length
                const cap = members.length === 0 ? remaining : Math.min(sliceLimit, remaining)
                if (bytes + sizes[index] > cap) {
                    break
                }
                members.push(index)
                bytes += sizes[index]
            }
        }
        return { whole: false, spent: members.length === 0, members, bytes }
    }

    /** Whether the character's slice status is `slice`, `spent` or `whole` in the window `at` falls in. It hydrates the character's queued digests first and changes no verdict state. */
    function sliceStatusOf(chaId: string, at: number, windowMs: number): SliceStatus {
        try {
            flushDigestsOf(chaId)
        } catch {
            // The whole verdict flushes again and answers `unknown` on the fault.
            return 'whole'
        }
        const ready = sliceReady(chaId)
        if (ready === null) {
            return 'whole'
        }
        const { state, acknowledged } = ready
        const plan = slotPlanOf(sliceSizesOf(previous, acknowledged), state.cursor, windowOf(state, at, windowMs), windowMs, acknowledgedBytesOf(previous, acknowledged))
        return plan.whole ? 'whole' : plan.spent ? 'spent' : 'slice'
    }

    /**
     * The breaker, decided inside the net pass the `dirty` answer caused: that pass's own plan holds the entry it emitted
     * for the character. If the member the slice found dirty is, by the slice's own known-field comparator, what the
     * acknowledged encoding holds, the whole encode reused everything the slice called dirty, so the slice cannot be
     * trusted for this entity and every later verdict of it is whole. A character the plan did not encode decides nothing.
     */
    function decideBreaker(chaId: string, scoped: ScopedPlan, basis: PreviousEncoding): void {
        const state = sliced.get(chaId)
        const dirty = state?.dirtyAt
        if (state === undefined || dirty === undefined || dirty === null) {
            return
        }
        state.dirtyAt = null
        if (previous !== basis || state.u !== dirty.acknowledged.u) {
            return
        }
        const planned = scoped.entryOf(dirty.acknowledged.u)
        if (planned === undefined) {
            return
        }
        const held = dirty.acknowledged
        let same: boolean
        if (dirty.member === 'core') {
            same = sameCoreSideFields(planned, held)
        } else if (dirty.member === 'chat') {
            const plannedChat = planned.chats.find(chat => chat.cid === dirty.cid)
            const heldChat = held.chats.find(chat => chat.cid === dirty.cid)
            same = plannedChat !== undefined && heldChat !== undefined && sameChatFields(plannedChat, heldChat)
        } else {
            same = sameKnownFields(planned, held, 'all') && MOVED_ENTRY_FIELDS.every(name => Object.hasOwn(planned, name) === Object.hasOwn(held, name) && Object.is(planned[name], held[name]))
        }
        if (same) {
            retired.add(held.u)
            sliced.delete(chaId)
            if (MEASURE) {
                noteNetSlice('sliceRetired')
            }
        }
    }

    /**
     * One slot of a sliced verdict as stages. Null means the slot answers nothing as a slice and the caller answers with the
     * whole verdict (a character that is not sliced, a doubt of the read, a fault of the slice). The live character is read
     * in the first stretch, up to the first yield: the chats list, the entry fields and the members' plain trees.
     */
    function* sliceSteps(slot: character | groupChat, chaId: string, how: SliceHow): Steps<SliceVerdict | null> {
        try {
            return yield* sliceBody(slot, chaId, how)
        } catch (error) {
            if (!(error instanceof CodecError)) {
                console.error('A sliced verdict of a resident character could not be read; the whole verdict will decide.', error)
            }
            return null
        }
    }

    function* sliceBody(slot: character | groupChat, chaId: string, how: SliceHow): Steps<SliceVerdict | null> {
        const state = sliced.get(chaId)
        if (state === undefined || pending !== null || !sliceCapable() || typeof slot !== 'object' || slot === null) {
            return null
        }
        state.dirtyAt = null
        const base = verdictBaseOf(slot, previous)
        if (base === null || base.chaId !== chaId) {
            return null
        }
        const acknowledged = base.acknowledged
        if (state.u !== acknowledged.u || retired.has(state.u)) {
            sliced.delete(chaId)
            return null
        }
        const sizes = sliceSizesOf(previous, acknowledged)
        const window = windowOf(state, how.at, how.windowMs)
        state.window = window
        const plan = slotPlanOf(sizes, state.cursor, window, how.windowMs, acknowledgedBytesOf(previous, acknowledged))
        if (plan.whole) {
            sliced.delete(chaId)
            return null
        }
        if (plan.spent) {
            if (MEASURE) {
                noteNetSlice('sliceSpent')
            }
            return { verdict: 'clean', cleanSince: null, served: false }
        }
        let sweep = state.sweep
        if (sweep === null) {
            if (how.continueOnly === true) {
                return { verdict: 'clean', cleanSince: null, served: false }
            }
            sweepGeneration++
            sweep = { gen: sweepGeneration, since: null, judged: new Set<number>(), terms: new Map<number, InlayTerm>(), coreTerm: null }
            sweepOwner.set(slot, sweep.gen)
            state.sweep = sweep
        } else if (sweepOwner.get(slot) !== sweep.gen) {
            restartSweep(sweep, slot)
        }
        sweep.since ??= how.at
        window.bytes += plan.bytes
        if (MEASURE) {
            noteNetSlice('slices')
            noteNetSlice('sliceBytes', plan.bytes)
        }
        const dirtyAnswer = (member: SliceMember, cid: string | null): SliceVerdict => {
            state.sweep = null
            state.dirtyAt = { member, cid, acknowledged }
            if (MEASURE) {
                noteNetSlice(member === 'core' ? 'dirtyCore' : member === 'chat' ? 'dirtyChat' : 'dirtyEntry')
            }
            return { verdict: 'dirty', cleanSince: null, served: true }
        }
        const memoKeyOf = options.chatKeyOf
        const verdictOptions: VerdictOptions = { env, lists: options.lists, previous }

        // The first stretch: everything read from the live character is read here, before any yield.
        const list = readChatListOf(slot, memoKeyOf ?? (() => undefined))
        if (list === null) {
            return null
        }
        const live = entryLiveFieldsOf(slot)
        if (list.cids.length !== acknowledged.chats.length || list.cids.some((cid, index) => cid !== acknowledged.chats[index].cid)
            || (live.type === 'group' ? 'group' : 'character') !== acknowledged.type || !movedFieldsMatch(slot, acknowledged)) {
            return dirtyAnswer('entry', null)
        }
        let coreRead: SliceCoreRead | null = null
        if (plan.members.includes(0)) {
            coreRead = readCoreOf(slot)
            if (coreRead === null || coreRead.chaId !== chaId) {
                return null
            }
        }
        const chatReads = new Map<number, ChatMemberRead>()
        for (const index of plan.members) {
            if (index > 0) {
                chatReads.set(index, readChatMember(list.live[index - 1], chaId, index - 1))
            }
        }
        yield

        for (let k = 0; k < plan.members.length; k++) {
            if (k > 0) {
                yield
            }
            const index = plan.members[k]
            if (index === 0) {
                if (coreRead === null) {
                    return null
                }
                const judged = yield* sliceCoreSteps(coreRead, base, verdictOptions)
                if (!judged.clean || limits?.sliceFault?.('core') === true) {
                    return dirtyAnswer('core', null)
                }
                sweep.coreTerm = judged.term
            } else {
                const read = chatReads.get(index)
                if (read === undefined) {
                    return null
                }
                const cid = list.cids[index - 1]
                const judged = sliceChatCheck(read, cid, index - 1, base, verdictOptions)
                if (!judged.clean || limits?.sliceFault?.(cid) === true) {
                    return dirtyAnswer('chat', cid)
                }
                if (judged.term !== null && judged.entry !== null) {
                    sweep.terms.set(index, judged.term)
                    // The clean chat is what a narrowed pass may carry, as when a whole verdict frames it.
                    const key = list.keys[index - 1]
                    if (key !== undefined) {
                        carryMemo.set(key, { u: acknowledged.u, cid, sig: chatSig(judged.entry), term: judged.term })
                    }
                }
            }
            sweep.judged.add(index)
            state.cursor = (index + 1) % sizes.length
        }

        if (sweep.judged.size < sizes.length) {
            return { verdict: 'clean', cleanSince: null, served: true }
        }
        // Every member is judged clean under one basis: the inlay list must be what the members' terms reproduce.
        const since = sweep.since
        const ofTerms = options.lists.characterInlaysOfTerms
        const terms: InlayTerm[] = []
        for (let index = 1; index < sizes.length; index++) {
            const term = sweep.terms.get(index)
            if (term === undefined) {
                return null
            }
            terms.push(term)
        }
        if (since === null || sweep.coreTerm === null || ofTerms === undefined) {
            return null
        }
        if (!sliceInlaysClean(ofTerms.call(options.lists, [sweep.coreTerm, ...terms]), base, verdictOptions)) {
            return dirtyAnswer('entry', null)
        }
        state.sweep = null
        if (MEASURE) {
            noteNetSlice('sliceCertified')
        }
        return { verdict: 'clean', cleanSince: since, served: true }
    }

    /** The whole verdict of `verdictOfYielding`: it marks a character that was refused a shadow, and ends any sweep of it. */
    async function wholeVerdictOf(slot: character | groupChat, pause: () => Promise<void>): Promise<AcknowledgedVerdict> {
        const startedFrom = previous
        const waits: StepWaits | undefined = MEASURE ? { ms: 0 } : undefined
        const chaId = shadowKeyOf(slot)
        if (chaId !== null) {
            closeSweep(chaId)
            const state = sliced.get(chaId)
            if (state !== undefined) {
                state.dirtyAt = null
            }
        }
        const verdict = await runStepsYielding(verdictSteps(slot, waits, markSliced), pause, waits)
        // The save loop is suspended while this verdict waits, so the acknowledged encoding cannot move and no attempt
        // can become pending. If one did, the verdict and any shadow it admitted were taken against a stale encoding.
        if (previous !== startedFrom || pending !== null) {
            dropShadow(chaId)
            if (chaId !== null) {
                closeSweep(chaId)
            }
            return 'unknown'
        }
        return verdict
    }

    return {
        async plan(db, request) {
            const base = previous
            const measuredAt = MEASURE ? startSavePass() : null
            const split = MEASURE ? startSplit(request) : null
            const scopeStarted = MEASURE && split !== null ? split.now() : 0
            // What this plan's own reset took (`prior`) and the set the reset made (`reset`); the set's identity is the token
            // `settleUnchanged` checks.
            let giveBack: { prior: ReadonlySet<string>, reset: Set<string> } | null = null
            if (request.viewBasisReset === true) {
                const prior = viewBasis
                resetBasis()
                giveBack = { prior, reset: viewBasis }
            }
            const scope = scopeOf(db, base, request, split, MEASURE ? hasBasisMeasured : hasBasis)
            if (MEASURE && split !== null) {
                split.addMs('splitScopeMs', split.now() - scopeStarted)
            }
            // A verify is due once a full read is `STATICS_VERIFY_MS` old; a clock that went backwards counts as due.
            const staticsElapsed = now() - staticsReadAt
            const statics = staticsOptionOf(staticsElapsed >= STATICS_VERIFY_MS || staticsElapsed < 0)
            const requestKeyOf = request.chatKeyOf ?? options.chatKeyOf
            const scoped = await planScopedEncode(
                db,
                {
                    env, lists: options.lists, seq: 0, createdAt: now(), previous: request.rewriteAll === true ? withoutDigests(base) : base,
                    chunkMemo, workspaceMemo, chatDraftsMemo, ...(statics === undefined ? {} : { statics }),
                    ...(requestKeyOf === undefined ? {} : { chatCarry: { memo: carryMemo, keyOf: requestKeyOf } satisfies ChatCarry }),
                    ...(options.flushDigests === undefined ? {} : { ensureDigests: flushDigestsOf }),
                },
                MEASURE && split !== null ? { ...scope, split } : scope,
            )
            if (MEASURE) {
                finishSavePass(measuredAt, request, scope.modules, scoped.encoded.length, split)
            }
            const netChaId = request.net?.chaId
            if (typeof netChaId === 'string') {
                decideBreaker(netChaId, scoped, base)
            }
            let built: EncodedTree | null = null
            return {
                settleUnchanged: () => {
                    // Only the set this plan's own reset made answers: any later reset, acknowledgement, adoption or pending
                    // attempt replaced it, and a plan that did not reset has no `giveBack`.
                    if (giveBack === null || viewBasis !== giveBack.reset || !scoped.unchanged) {
                        return
                    }
                    const { prior } = giveBack
                    let added = 0
                    for (const u of scoped.basis) {
                        if (prior.has(u) && !viewBasis.has(u)) {
                            viewBasis.add(u)
                            added++
                        }
                    }
                    if (MEASURE) {
                        noteBasisGiveBack(prior.size, added)
                    }
                },
                newUnits: scoped.newUnits,
                unchanged: scoped.unchanged && pending === null && previous === base,
                skipped: scoped.skipped,
                skippedItems: scoped.skippedItems,
                modulesEncoded: scoped.modulesEncoded,
                encoded: scoped.encoded,
                viewed: scoped.viewed,
                listed: scoped.listed,
                carried: scoped.carried,
                written: scoped.written,
                commitRequest: () => ({
                    newUnits: scoped.newUnits,
                    carry: { from: manifestKeyOf(base), units: scoped.carried.units },
                    build: (context) => {
                        const buildStarted = MEASURE && split !== null ? split.now() : 0
                        built = scoped.finalize(context)
                        if (MEASURE && split !== null) {
                            split.commitBuildMs(split.now() - buildStarted)
                        }
                        return builtCommitOf(built)
                    },
                }),
                acknowledge: () => {
                    if (built === null) {
                        throw new SavePlanError('The plan was acknowledged before any build ran.')
                    }
                    if (previous !== base) {
                        throw new SavePlanError('The acknowledged encoding moved since this plan was made.')
                    }
                    const acknowledgeStarted = MEASURE && split !== null ? split.now() : 0
                    const basisHeld = basisOf === base
                    adopt(previousFrom(built))
                    // What this plan wrote with an unsplit core, plus what it carried unchanged from a basis held against its base.
                    const nextBasis = new Set<string>(scoped.basis)
                    if (basisHeld) {
                        for (const u of scoped.kept) {
                            if (viewBasis.has(u)) {
                                nextBasis.add(u)
                            }
                        }
                    }
                    if (MEASURE) {
                        for (const u of nextBasis) {
                            droppedByCommit.delete(u)
                        }
                        if (giveBack !== null) {
                            let reproved = 0
                            for (const u of giveBack.prior) {
                                if (nextBasis.has(u)) {
                                    reproved++
                                } else {
                                    droppedByCommit.add(u)
                                }
                            }
                            noteBasisCommitDrop(giveBack.prior.size, reproved, giveBack.prior.size - reproved)
                        }
                    }
                    viewBasis = nextBasis
                    basisOf = previous
                    const acknowledgeMs = MEASURE && split !== null ? split.now() - acknowledgeStarted : 0
                    pending = null
                    rebaseShadows(base)
                    rebaseSweeps(base)
                    if (MEASURE) {
                        noteSavePassCommit(request, built.units, split === null ? null : { split, acknowledgeMs, entities: built.index.entities })
                    }
                },
                keepAsPending: () => {
                    if (built === null) {
                        throw new SavePlanError('The plan was kept as pending before any build ran.')
                    }
                    pending = built
                    resetShadows()
                    resetBasis()
                    if (MEASURE) {
                        droppedByCommit.clear()
                    }
                },
                get built() {
                    return built !== null
                },
            }
        },
        adoptIfCurrent(currentKey) {
            if (pending === null || currentKey !== pending.manifestKey) {
                return false
            }
            adopt(previousFrom(pending))
            pending = null
            resetShadows()
            resetBasis()
            if (MEASURE) {
                droppedByCommit.clear()
            }
            return true
        },
        fastForward(next) {
            if (pending !== null) {
                throw new SavePlanError('The acknowledged encoding cannot be fast-forwarded while an attempt is pending.')
            }
            manifestKeyOf(next)
            adopt(next)
            fastForwarded = true
            resetShadows()
            resetBasis()
            if (MEASURE) {
                droppedByCommit.clear()
            }
        },
        get fastForwarded() {
            return fastForwarded
        },
        // A basis is only ever granted for an entity the acknowledged encoding holds (here, and in `acknowledge`), which is
        // the premise `holdsChaId` lets the mark classifier rely on.
        grantRestoreBasis(u, entry, coreUnsplit) {
            try {
                if (!coreUnsplit || pending !== null || basisOf !== previous || entry.u !== u) {
                    return false
                }
                if (previous.entities.get(`${entry.chaId}#0`) !== u || previous.entities.has(`${entry.chaId}#1`)) {
                    return false
                }
                const held = previousEntryOf(previous, u)
                if (held === undefined || !sameJsonValue(held, entry)) {
                    return false
                }
                viewBasis.add(u)
                if (MEASURE) {
                    droppedByCommit.delete(u)
                }
                return true
            } catch {
                return false
            }
        },
        get pendingKey() {
            return pending === null ? null : pending.manifestKey
        },
        carriesModules: () => previous.objects?.moduleIndex !== undefined && previous.units.has(IDENTITY.moduleIndex),
        get manifestKey() {
            return manifestKeyOf(previous)
        },
        acknowledged: () => previous,
        hasStubs: db => (Array.isArray(db.characters) && db.characters.some(slot => typeof slot === 'object' && slot !== null && isColdStub(slot)))
            || (Array.isArray(db.modules) && db.modules.some(slot => isModuleStub(slot))),
        verdictOf: slot => runSteps(verdictSteps(slot)),
        verdictOfYielding: (slot, pause) => wholeVerdictOf(slot, pause),
        sliceStatus: (chaId, at, windowMs) => sliceStatusOf(chaId, at, windowMs),
        async sliceVerdictOf(slot, pause, how) {
            const startedFrom = previous
            const chaId = shadowKeyOf(slot)
            try {
                flushDigestsOf(chaId)
            } catch (error) {
                console.error('The digests of a resident character could not be hydrated; a full pass will decide.', error)
                return { verdict: 'unknown', cleanSince: null, served: true }
            }
            const attempt = chaId === null ? null : await runStepsYielding(sliceSteps(slot, chaId, how), pause)
            if (attempt !== null && (previous !== startedFrom || pending !== null)) {
                // The acknowledged encoding moved while the slot waited: what it judged is not the current encoding's.
                dropShadow(chaId)
                closeSweep(chaId ?? '')
                return { verdict: 'unknown', cleanSince: null, served: true }
            }
            if (attempt !== null) {
                return attempt
            }
            if (how.continueOnly === true) {
                // A spare slot that cannot slice serves nothing and ends the sweep it found, so a doubt is judged whole on its own turn.
                if (chaId !== null) {
                    closeSweep(chaId)
                }
                return { verdict: 'clean', cleanSince: null, served: false }
            }
            const verdict = await wholeVerdictOf(slot, pause)
            return { verdict, cleanSince: verdict === 'clean' ? how.at : null, served: true }
        },
        openSweeps(at, windowMs) {
            const open: string[] = []
            for (const [chaId, state] of sliced) {
                if (state.sweep !== null && sliceStatusOf(chaId, at, windowMs) === 'slice') {
                    open.push(chaId)
                }
            }
            return open
        },
        closeSweeps: () => closeAllSweeps(),
        contentVerdictOf(slot) {
            if (pending !== null) {
                return 'unknown'
            }
            try {
                flushDigestsOf(shadowKeyOf(slot))
                const base = verdictBaseOf(slot, previous)
                if (base === null) {
                    return 'unknown'
                }
                const body = characterContentMatches(slot, { env, lists: options.lists, previous })
                if (body !== 'clean') {
                    return body
                }
                return movedFieldsMatch(slot, base.acknowledged, CONTENT_MOVED_ENTRY_FIELDS) ? 'clean' : 'dirty'
            } catch (error) {
                console.error('The content verdict of a resident character could not be read; a full pass will decide.', error)
                return 'unknown'
            }
        },
        async frontVerdictOf(db) {
            if (pending !== null) {
                return 'unknown'
            }
            try {
                // A front verdict always reads statics in full, so a parked judgement sees every live change.
                const statics = staticsOptionOf(true)
                const scoped = await planScopedEncode(
                    db,
                    { env, lists: options.lists, seq: 0, createdAt: now(), previous, chunkMemo, workspaceMemo, chatDraftsMemo, ...(statics === undefined ? {} : { statics }) },
                    { modules: false, characters: new Set<string>(), skipUnsavableCharacters: true, skipUnsavableItems: true },
                )
                return scoped.unchanged && scoped.skipped.length === 0 && scoped.skippedItems.length === 0 ? 'clean' : 'dirty'
            } catch (error) {
                console.error('The front of the database could not be read; a full pass will decide.', error)
                return 'unknown'
            }
        },
        workspacesMatch: (db, against) => workspacesMatch(db, against, { env, lists: options.lists, seq: 0, createdAt: now(), previous: against, workspaceMemo }),
        readWorkspaces: (db, against) => readWorkspaces(db, against, { env, lists: options.lists, seq: 0, createdAt: now(), previous: against, workspaceMemo }),
        pruneShadows(residents) {
            for (const chaId of [...shadows.keys()]) {
                if (!residents.has(chaId)) {
                    dropShadow(chaId)
                }
            }
            for (const chaId of [...sliced.keys()]) {
                if (!residents.has(chaId)) {
                    sliced.delete(chaId)
                }
            }
        },
        shadowStats: () => ({ entries: shadows.size, charged: shadowsCharged }),
        chunkMemoStats: () => chunkMemo.stats(),
        workspaceMemoStats: () => workspaceMemo.stats(),
        stubsNeedFullPass(db) {
            try {
                return stubsNeedFullPassOver(db, previous)
            } catch (error) {
                console.error('The cold stubs could not be checked against the acknowledged encoding; a full pass will decide.', error)
                return true
            }
        },
        unheldChaIds: db => unheldChaIds(db, previous),
        holdsChaId: chaId => previous.entities.has(chaId + '#0'),
        netScan: (db, trust) => netScanOver(db, previous, netScanState, trust),
    }
}
