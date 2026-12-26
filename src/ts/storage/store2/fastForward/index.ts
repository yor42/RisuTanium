import type { JsonObject } from '../../blockFrame'
import type { Database, botPreset } from '../../database.svelte'
import { get } from 'svelte/store'
import { heldUnitKeysOf, plainObject, type ListDerivation, type PreviousEncoding } from '../codec'
import type { Store2Backend } from '../backend/types'
import type { Store2Read } from '../backend/types'
import type { CommitKey, KeyEnv } from '../format'
import type { Store2SaveContext } from '../saveActive'
import type { SaveEncoder } from '../saveEncoder'
import type { Store2Snapshot } from '../saveLoop'
import { freshEntry } from '../codec'
import { advancePrevious } from './advancePrevious'
import { applyVerified, runAfter, type AppliedJournal, type ApplyResult } from './apply'
import { conversationHostOf } from './conversationHost'
import { D1_STATUS_AFTER_MS, D2_BUSY_MAX_MS, settledWhen } from './defer'
import { createGuardB, type GuardB } from './guard'
import { peerReadsSettled } from '../../../process/mcp/appdata/appDataPeerReads'
import { notePeerCommitReads, noteTreeReads } from './peerReads'
import { prepareFastForward, type FastForwardHost, type Prepared, type Step, type WaitOn } from './prepare'
import { readEntityUnits, readPeerTree } from './read'
import type { StoredTree } from '../previousOfTree'
import type { ConflictAnswers, ConflictRecord } from './records'

export type { ConflictAnswer, ConflictAnswers, ConflictChoice, ConflictLabel, ConflictRecord } from './records'
export { GUARD_B_MS, type GuardB, type GuardBHit, type GuardEntry } from './guard'
export type { FastForwardHost } from './prepare'

/**
 * The fast-forward: when a peer committed a delta over the tree this page acknowledged, the page takes the peer's
 * changes into its live database and moves its acknowledged encoding to the peer's tree, instead of parking. It runs
 * only inside a save pass, under the write lock, after the loop's judge proved descent (`context.lineage`); everything
 * it cannot take parks with today's prompts. Node sessions only.
 */

/** What the loop gives the fast-forward: the page's own state and one effect, never the whole port. */
export interface FastForwardPort {
    getDatabase(): Database
    replyOwners?(): ReadonlySet<string>
    /**
     * The informational waiting line of a send-class deferral, `'question'` while a question waits with it; never a stop. A
     * port without it shows no line.
     */
    setPeerWaiting?(waiting: boolean | 'question'): void
    now(): number
}

export interface FastForwardFrame {
    /** The commit key read of this pass. */
    read: Store2Read
    /** The judged key: its `current` names the peer's tree. */
    key: CommitKey
    /** The manifest the encoder acknowledged when the judge compared. */
    baseKey: string
    encoder: SaveEncoder
    port: FastForwardPort
    snapshot: Store2Snapshot | null
    /** The page can ask about records both sides changed: they come back as a `conflict` outcome instead of a park. */
    collect?: boolean
    /** The answers of the person's last resolution; each applies only while the records still match its fingerprints. */
    answers?: ConflictAnswers
}

export type FastForwardOutcome =
    /** `restorePoint`: an answer kept both versions of a record that is not a chat, so the commit that follows keeps the peer's tree as a restore point. */
    | { kind: 'applied', restorePoint?: true }
    /** Records both sides changed that no answer covers: nothing was written; `epoch` is the commit key's epoch the conflicts were found over. */
    | { kind: 'conflict', conflicts: ConflictRecord[], epoch: string }
    /**
     * The page commits nothing and keeps its marks until `settled` resolves, which never rejects. `over` answers, at any
     * moment, whether the condition the wait ends on holds.
     */
    | { kind: 'deferred', settled: Promise<void>, over: () => boolean }
    /** Nothing was written: the loop parks with today's prompt. */
    | { kind: 'park', reason: string }
    /** The peer's tree could not be read now: the pass tries again. */
    | { kind: 'retry', reason: string, detail: string }

export interface FastForward {
    run(frame: FastForwardFrame): Promise<FastForwardOutcome>
    /** Reads a peer commit that waits behind a deferral for its assistants' app-data reading only. Never throws, applies nothing. */
    noticeReads(frame: Pick<FastForwardFrame, 'key' | 'baseKey' | 'encoder'>): Promise<void>
    /** The store's tree is this page's own (judged ok, or its own commit landed): no peer change waits. */
    settled(): void
    /** Ends any deferral the loop left standing (it parked or unparked): its timers stop acting and its start marks reset. */
    invalidate(): void
    readonly guard: GuardB
}

export interface FastForwardOptions {
    backend: Store2Backend
    kind: Store2SaveContext['session']['kind']
    lists: ListDerivation
    env: KeyEnv
    /**
     * Tests only: replaces the writes' journal and check A. An answer that carries a journal (`AppliedJournal`) is
     * also checked by the oracle and undone when it trips; a bare result is trusted as it always was.
     */
    apply?: (steps: readonly Step[]) => ApplyResult | AppliedJournal
    /** Tests only: replaces the fresh encode of a live character, which the detection and the oracle use. */
    freshEntry?: typeof freshEntry
    /**
     * Gives every unit of the acknowledged encoding its digest (the residency's `flush`). It runs first in each attempt of
     * the retry loop, before `advancePrevious` copies the units: a copy made before it would carry the missing digests
     * into the encoding the fast-forward adopts. A throw parks the run as any prepare fault does.
     */
    flushDigests?: () => void
}

/** How many times one run fetches the units its decisions need after the first reading of the tree. */
const ENTITY_READS_MAX = 2

let hostOverride: FastForwardHost | null = null

/** Tests only: the page host a test supplies in place of the page modules. `null` restores the real one. */
export function setFastForwardHostForTest(host: FastForwardHost | null): void {
    hostOverride = host
}

function isWorkingDatabase(value: JsonObject): value is JsonObject & Database {
    return typeof value === 'object' && value !== null
}

function isBotPreset(value: JsonObject): value is JsonObject & botPreset {
    return typeof value === 'object' && value !== null
}

/** The page's modules, loaded when the first fast-forward needs them so the boot dispatch imports none of them. */
let realHost: Promise<FastForwardHost> | null = null

function loadRealHost(): Promise<FastForwardHost> {
    realHost ??= (async (): Promise<FastForwardHost> => {
        const [putBack, retained, restored, hook, origin, busy, proc, database, marks, stores, effects] = await Promise.all([
            import('../../../process/memory/characterPutBack'),
            import('../../../process/coldRetained'),
            import('../../../process/memory/restoredBytes'),
            import('../../dbWriteHook'),
            import('../../../process/chatOrigin'),
            import('../../../process/memory/busyActions'),
            import('../../../process/index.svelte'),
            import('../../database.svelte'),
            import('../../characterSaveMarks'),
            import('../../../stores.svelte'),
            import('../../dbChangeEffects.svelte'),
        ])
        // Loaded apart from the modules above: a failure here leaves only the conversation seam out, and a peer change to a conversation parks.
        const conversations = await conversationHostOf(async () => {
            const [session, store, memory, runs] = await Promise.all([
                import('../../../process/utility/utilityConversation.svelte'),
                import('../../../process/utility/conversations/conversationStore'),
                import('../../../process/utility/assistants/memoryStore'),
                import('../../../process/utility/utilityRuns.svelte'),
            ])
            return {
                conversationBusyHere: session.conversationBusyHere,
                conversationUnwindingHere: session.conversationUnwindingHere,
                replyRunningHere: () => runs.liveUtilityConversationIds().length > 0 || session.utilityConversation.preparing,
                forgetConversationDeletedElsewhere: session.forgetConversationDeletedElsewhere,
                reloadOpenConversation: session.reloadOpenConversation,
                isConversationTombstoned: store.isConversationTombstoned,
                untombstoneConversation: store.untombstoneConversation,
                copyForgetMarks: memory.copyForgetMarks,
            }
        })
        // Loaded apart as well: a failure here leaves only the workspace seam out, and a peer change to the workspaces parks.
        let workspaces: FastForwardHost['workspaces']
        try {
            const [model, policy] = await Promise.all([
                import('../../../process/utility/workspace/workspaceModel.svelte'),
                import('../../../process/utility/workspace/workspacePolicy'),
            ])
            workspaces = { replaced: (id, before, after) => model.workspaceReplaced(id, before, after), leavesDenyRule: policy.leavesDenyRule }
        } catch (error) {
            console.error(error)
        }
        return {
            conversations,
            workspaces,
            inUse: () => putBack.putBackKeepSet(),
            writing: chaId => origin.isWriting({ chaId }),
            writingTargets: () => origin.writingTargets(),
            mark: chaId => marks.markCharacterForSave(chaId),
            selection: () => get(stores.selectedCharID),
            select: index => stores.selectedCharID.set(index),
            busy: () => busy.isBusy() || busy.anyChokePointInFlight(),
            sending: () => get(proc.doingChat),
            installQuietly: fn => hook.withQuietCharacterInstall(fn),
            forgetLoaded(slot) {
                const record = retained.loadedRecordOf(slot)
                if (record !== undefined) {
                    retained.dropLoaded(record)
                }
                restored.clearRestoredBytes(String(Reflect.get(slot, 'chaId') ?? ''))
            },
            installed: slot => effects.markIdentitySeen(slot),
            presetOps: () => ({
                saveInto(working, slot) {
                    const copy = structuredClone(working)
                    if (!isWorkingDatabase(copy)) {
                        throw new Error('The working settings are not an object.')
                    }
                    const held = structuredClone(slot)
                    if (!isBotPreset(held)) {
                        throw new Error('The preset record is not an object.')
                    }
                    held.name = String(held.name ?? '')
                    held.image = typeof held.image === 'string' ? held.image : ''
                    return plainObject(database.savedPresetFor(copy, held), 'preset')
                },
                apply(working, slot) {
                    const copy = structuredClone(working)
                    const preset = structuredClone(slot)
                    if (!isWorkingDatabase(copy) || !isBotPreset(preset)) {
                        throw new Error('The preset record is not an object.')
                    }
                    database.setPreset(copy, preset)
                    return plainObject(copy, 'working settings')
                },
            }),
        }
    })()
    return realHost
}

/**
 * Whether a send still writes a record the peer changed: a character it writes into (or a reply owner) or a chat it
 * writes; or a reply is still running in a saved conversation the peer changed; or a question waits and a reply still
 * runs here.
 */
function waitBlocked(waits: WaitOn, host: FastForwardHost, port: FastForwardPort): boolean {
    const writing = host.writingTargets()
    const owners = port.replyOwners?.() ?? new Set<string>()
    return waits.chars.some(chaId => writing.chars.has(chaId) || owners.has(chaId))
        || waits.chats.some(([chaId, chatId]) => writing.chats.get(chaId)?.has(chatId) === true)
        || waits.conversations.some(id => host.conversations?.busy(id) === true || host.conversations?.unwinding(id) === true)
        || (waits.replies === true && host.conversations?.replying() === true)
}

function hostOf(): Promise<FastForwardHost> {
    return hostOverride !== null ? Promise.resolve(hostOverride) : loadRealHost()
}

/** The condition a wait ends on. One that throws counts as over: the next pass decides again, and neither the loop nor the timer stops on it. */
function endedOf(condition: () => boolean): () => boolean {
    return () => {
        try {
            return condition()
        } catch (error) {
            console.error(error)
            return true
        }
    }
}

export function createFastForward(options: FastForwardOptions): FastForward {
    const guard = createGuardB(() => Date.now())
    let cached: { key: string, tree: StoredTree } | null = null
    /** When a deferral of each class began, so the status line and the stuck-busy cap count from the first one. */
    const deferredSince: { d1: number | null, d2: number | null } = { d1: null, d2: null }
    /** What the waiting line shows now, as this instance set it. */
    let line: boolean | 'question' = false

    function clearStatus(port: FastForwardPort): void {
        if (line !== false) {
            line = false
            port.setPeerWaiting?.(false)
        }
    }

    /** The deferral of a pass that waits while `blocked` answers true. A waiting question says so at once; any other wait after a while. */
    function deferred(port: FastForwardPort, now: number, question: boolean, blocked: () => boolean): FastForwardOutcome {
        deferredSince.d1 ??= now
        const since = deferredSince.d1
        const epoch = deferralEpoch
        if (question) {
            line = 'question'
            port.setPeerWaiting?.('question')
        } else if (line === 'question') {
            clearStatus(port)
        }
        const over = endedOf(() => !blocked())
        return {
            kind: 'deferred', over,
            settled: settledWhen(over, {
                now: () => port.now(),
                slowAfterMs: Math.max(0, D1_STATUS_AFTER_MS - (now - since)),
                onSlow: () => {
                    if (epoch !== deferralEpoch || line === 'question') {
                        return
                    }
                    line = true
                    port.setPeerWaiting?.(true)
                },
            }),
        }
    }

    /** Counts the deferrals that ended: a waiting-line timer of an older one never turns the line on. */
    let deferralEpoch = 0

    function forget(port: FastForwardPort): void {
        clearStatus(port)
        invalidate()
    }

    function invalidate(): void {
        deferralEpoch += 1
        deferredSince.d1 = null
        deferredSince.d2 = null
        line = false
    }

    async function run(frame: FastForwardFrame): Promise<FastForwardOutcome> {
        const { encoder, port } = frame
        if (options.kind !== 'node') {
            return { kind: 'park', reason: 'kind' }
        }
        const targetKey = frame.key.current?.key
        if (targetKey === undefined || encoder.pendingKey !== null) {
            return { kind: 'park', reason: 'pending' }
        }
        let tree: StoredTree
        if (cached !== null && cached.key === targetKey) {
            tree = cached.tree
        } else {
            // The units this page's placeholders name are carried by reference: the read never asks the store for them.
            const heldKeys = heldUnitKeysOf(port.getDatabase())
            let read = await readPeerTree(options.backend, targetKey, encoder.acknowledged(), heldKeys)
            if (read.status === 'moved') {
                read = await readPeerTree(options.backend, targetKey, encoder.acknowledged(), heldKeys)
            }
            switch (read.status) {
                case 'park':
                    forget(port)
                    return { kind: 'park', reason: read.reason }
                case 'retry':
                    return { kind: 'retry', reason: 'ff-unreadable', detail: read.detail }
                case 'moved':
                    return { kind: 'retry', reason: 'peer-advanced', detail: 'The peer committed again while its tree was read.' }
                case 'ok':
                    tree = read.tree
                    cached = { key: targetKey, tree }
                    break
            }
        }
        // The read awaited: the base must still be the one the judge compared, and no attempt may be pending.
        if (encoder.manifestKey !== frame.baseKey || encoder.pendingKey !== null) {
            forget(port)
            return { kind: 'park', reason: 'base-moved' }
        }
        // Compared before anything waits, parks or is applied, so an "off" counts whatever this run ends in.
        noteTreeReads(encoder, tree)
        let host: FastForwardHost
        try {
            host = await hostOf()
        } catch (error) {
            // A page whose modules cannot be loaded cannot take a peer's tree: it parks as it did before the fast-forward.
            console.error(error)
            realHost = null
            forget(port)
            return { kind: 'park', reason: 'host' }
        }
        if (encoder.manifestKey !== frame.baseKey || encoder.pendingKey !== null) {
            forget(port)
            return { kind: 'park', reason: 'base-moved' }
        }
        // Detection reads the units of the characters it merges. A decision that needs units the source lacks names them,
        // they are read, and everything is decided again over the same tree, so the decisions, the steps and the apply
        // always run in one synchronous task after the last await.
        let old = encoder.acknowledged()
        let db = port.getDatabase()
        let replyOwners = port.replyOwners?.() ?? new Set<string>()
        let next: PreviousEncoding
        let prepared: Prepared
        for (let reads = 0; ; reads++) {
            try {
                options.flushDigests?.()
                next = advancePrevious(old, tree)
                prepared = prepareFastForward({
                    db, old, target: tree, next, host, replyOwners, env: options.env, lists: options.lists, fresh: options.freshEntry,
                    collect: frame.collect === true, answers: frame.answers,
                    workspacesMatch: (live, against) => encoder.workspacesMatch(live, against),
                    readWorkspaces: (live, against) => encoder.readWorkspaces(live, against),
                })
            } catch (error) {
                console.error(error)
                forget(port)
                return { kind: 'park', reason: 'prepare' }
            }
            if (prepared.kind !== 'need') {
                break
            }
            if (reads >= ENTITY_READS_MAX) {
                forget(port)
                return { kind: 'park', reason: 'entity-late' }
            }
            const more = await readEntityUnits(options.backend, tree, prepared.units)
            if (more.status === 'park') {
                forget(port)
                return { kind: 'park', reason: more.reason }
            }
            if (more.status === 'retry') {
                return { kind: 'retry', reason: 'ff-unreadable', detail: more.detail }
            }
            tree = more.tree
            cached = { key: targetKey, tree }
            if (encoder.manifestKey !== frame.baseKey || encoder.pendingKey !== null) {
                forget(port)
                return { kind: 'park', reason: 'base-moved' }
            }
            old = encoder.acknowledged()
            db = port.getDatabase()
            replyOwners = port.replyOwners?.() ?? new Set<string>()
        }
        if (prepared.kind === 'park') {
            forget(port)
            return { kind: 'park', reason: prepared.reason }
        }
        const now = port.now()
        const waits = prepared.waits
        if (waits !== null) {
            return deferred(port, now, prepared.kind === 'conflict', () => waitBlocked(waits, host, port))
        }
        if (prepared.kind === 'conflict') {
            forget(port)
            return { kind: 'conflict', conflicts: prepared.conflicts, epoch: frame.key.epoch }
        }
        const sending = (): boolean => host.sending() || replyOwners.size > 0
        if (prepared.defers.has('d1') && sending()) {
            return deferred(port, now, false, () => host.sending() || (port.replyOwners?.().size ?? 0) > 0)
        }
        if (prepared.defers.has('d2') && host.busy()) {
            deferredSince.d2 ??= now
            if (now - deferredSince.d2 > D2_BUSY_MAX_MS) {
                forget(port)
                return { kind: 'park', reason: 'busy-stuck' }
            }
            // The send is over: a waiting line a D1 deferral set no longer names what the page waits for.
            clearStatus(port)
            // A busy entry that never ends would keep the wait open forever: the wait also ends at the cap, and the
            // attempt it wakes parks as busy-stuck.
            const since = deferredSince.d2
            const over = endedOf(() => !host.busy() || port.now() - since > D2_BUSY_MAX_MS)
            return { kind: 'deferred', over, settled: settledWhen(over, { now: () => port.now() }) }
        }
        const outcome = options.apply === undefined ? applyVerified(prepared.steps) : options.apply(prepared.steps)
        const result = typeof outcome === 'string' ? outcome : outcome.result
        if (result !== 'applied') {
            forget(port)
            return { kind: 'park', reason: 'check-a' }
        }
        if (typeof outcome !== 'string') {
            // The oracle: what the apply wrote must be what the decision meant. A throw is a violation, never an escape.
            let held = false
            try {
                held = prepared.oracle.every(check => check())
            } catch (error) {
                console.error(error)
            }
            if (!held) {
                outcome.undo()
                forget(port)
                return { kind: 'park', reason: 'oracle' }
            }
        }
        // The encoder moves before any `after` hook: a hook that throws cannot leave a verified apply at the old tree.
        encoder.fastForward(prepared.next ?? next)
        guard.arm(prepared.guard)
        if (prepared.disarm !== undefined) {
            const kept = guard.check(prepared.disarm, () => undefined)
            guard.disarm(kept?.entries.filter(entry => entry.kind === 'unit') ?? [])
        }
        cached = null
        forget(port)
        if (options.apply === undefined) {
            runAfter(prepared.steps)
        }
        return prepared.restorePoint ? { kind: 'applied', restorePoint: true } : { kind: 'applied' }
    }

    async function noticeReads(frame: Pick<FastForwardFrame, 'key' | 'baseKey' | 'encoder'>): Promise<void> {
        const targetKey = frame.key.current?.key
        if (options.kind !== 'node' || targetKey === undefined) {
            return
        }
        await notePeerCommitReads(options.backend, frame.encoder, frame.baseKey, targetKey)
    }

    return { run, noticeReads, settled: peerReadsSettled, invalidate, guard }
}
