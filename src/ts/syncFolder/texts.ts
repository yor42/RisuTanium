import { language } from '../../lang'
import { formatDecimalSize } from '../../lang/formatByteLimit'
import { appDateFormat } from '../appIntl.svelte'
import { shownPromptNames } from '../drive/backupUpstreamSizes'
import type { SideSectionId } from '../drive/rtb/entryNames'
import type { OmittedCount, OmittedItem, OmittedKind } from '../drive/sync/snapshotRoot'
import type { CheckReport } from '../drive/sync/syncCheck'
import type {
    CharacterDiff, DiffChange, StoreChoice, SyncAsk, SyncCase, SyncDiff, TipChoice,
} from '../drive/sync/syncAsk'
import type { NotOpened, PruneOutcome, RewrapResult } from '../drive/sync/syncKeys'
import type {
    CleanApplyReply, CleanItem, CleanKind, CleanListReply, CleanStop, HeldFile, InitBeginState, InitCommitState, NamedSync,
    PullItem, RetentionStop, SweepStop, SyncFolderCommands, SyncFolderState, SyncGap,
} from '../drive/sync/syncNative'
import type { SyncDid, SyncStop, SyncStopCode } from '../drive/sync/syncRun'
import {
    optionsFor, type AskOption, type FinishOption, type StorePick, type UseOption,
} from './answers'
import { isAndroidTransport } from '../storage/tauriByteTransport'

/**
 * The texts of a Sync, as data: every table is a `Record` over its code type, and every dialog is built from the question it
 * shows. Device, chat and character names come from other PCs; each is carried as plain text, never as markup.
 */

export interface Formats {
    time(ms: number): string
    size(bytes: number): string
}

export function appFormats(): Formats {
    return {
        time: ms => appDateFormat({ dateStyle: 'medium', timeStyle: 'short' }).format(ms),
        size: formatDecimalSize,
    }
}

export interface TextContext {
    /** This PC's name, or null when it is not known. */
    readonly thisName: string | null
    readonly formats: Formats
}

const texts = () => language.syncFolder

const named = (device: string | null | undefined): string | null => (device === undefined || device === null || device === '' ? null : device)

const timed = (createdAt: number | null | undefined): number | null => (createdAt === undefined || createdAt === null || createdAt <= 0 ? null : createdAt)

// ---------------------------------------------------------------- stop codes

export type StopGroup =
    | 'error' | 'storage' | 'disk' | 'store' | 'changed' | 'busy' | 'newer' | 'twice' | 'other' | 'none' | 'identity' | 'verify'
    | 'arriving' | 'damaged' | 'tooMany' | 'declined' | 'replace' | 'restart' | 'canceled' | 'keysLocked' | 'lost'

export const STOP_GROUPS: Readonly<Record<SyncStopCode, StopGroup>> = {
    internal: 'error', order: 'error', 'session-gone': 'error', 'not-fast-forward': 'error', 'needs-choice': 'error',
    'pull-pending': 'error', 'base-damaged': 'error',
    io: 'storage',
    'flush-failed': 'disk', unconfirmed: 'disk', refused: 'disk',
    'store-damaged': 'store',
    saved: 'changed', changed: 'changed', moved: 'changed', unstable: 'changed',
    busy: 'busy',
    newer: 'newer',
    'set-up-twice': 'twice',
    'folder-changed': 'other',
    'not-bound': 'none',
    'marker-not-ok': 'identity',
    'verify-failed': 'verify',
    missing: 'arriving',
    damaged: 'damaged',
    'record-full': 'tooMany',
    'guard-declined': 'declined',
    'replace-failed': 'replace',
    restart: 'restart',
    canceled: 'canceled',
    'keys-locked': 'keysLocked',
    'access-lost': 'lost',
}

/** `forget`: the way out is to forget this folder, which the message offers. */
export type StopAction = 'ok' | 'choose-folder' | 'restart' | 'forget'

export interface StopText {
    readonly text: string
    readonly action: StopAction
}

export interface StopContext {
    /** The page holds a landed pull: only the restart rows apply. */
    readonly landed: boolean
    /** A question was answered in this press, so a canceled upload may leave something to decide. */
    readonly afterQuestion: boolean
}

const ok = (text: string): StopText => ({ text, action: 'ok' })
const restart = (text: string): StopText => ({ text, action: 'restart' })

const replacedCount = (stop: SyncStop): number => stop.items?.length || stop.count || 0

const GROUP_TEXTS: Readonly<Record<StopGroup, (stop: SyncStop, context: StopContext) => StopText>> = {
    error: () => ok(texts().stop.error),
    storage: () => ok(texts().stop.storage),
    disk: () => ok(texts().stop.disk),
    store: () => ok(texts().stop.store),
    keysLocked: () => ok(texts().stop.keysLocked),
    changed: () => ok(texts().stop.changed),
    busy: () => ok(texts().stop.busy),
    newer: () => ok(texts().stop.newer),
    twice: () => ok(texts().stop.twice),
    other: () => ({ text: texts().stop.otherFolder, action: 'forget' }),
    none: () => ({ text: texts().stop.noFolder, action: 'choose-folder' }),
    identity: () => ok(texts().stop.identity),
    verify: () => ok(texts().stop.verify),
    arriving: stop => {
        const device = named(stop.device)
        return ok(device === null ? texts().stop.arrivingUnnamed : texts().stop.arriving(device))
    },
    damaged: stop => {
        const device = named(stop.device)
        // A file name this PC cannot store damages nothing, so "Check and repair" is no help for it.
        if (stop.detail === 'key') {
            return ok(device === null ? texts().stop.damagedKeyUnnamed : texts().stop.damagedKey(device))
        }
        return ok(device === null ? texts().stop.damagedUnnamed : texts().stop.damaged(device))
    },
    tooMany: stop => {
        const device = named(stop.device)
        const count = stop.count ?? 0
        if (count > 0) {
            return ok(device === null ? texts().stop.tooManyUnnamed(count) : texts().stop.tooMany(device, count))
        }
        return ok(device === null ? texts().stop.tooManyUncountedUnnamed : texts().stop.tooManyUncounted(device))
    },
    declined: () => ok(texts().stop.declined),
    replace: stop => {
        const count = replacedCount(stop)
        return ok(count > 0 ? texts().stop.replace(count) : texts().stop.replaceUncounted)
    },
    restart: () => restart(texts().stop.restart),
    canceled: (_stop, context) => ok(context.afterQuestion
        ? joined(texts().stop.canceled, texts().stop.canceledAsksAgain)
        : texts().stop.canceled),
    lost: () => ({ text: texts().stop.accessLost, action: 'choose-folder' }),
}

/** What a landed page shows for `code`: only these rows, and each with "Restart now". */
function landedStopText(stop: SyncStop): StopText {
    if (stop.code === 'replace-failed') {
        const count = replacedCount(stop)
        return restart(count > 0 ? texts().stop.landedReplace(count) : texts().stop.landedReplaceUncounted)
    }
    return restart(stop.code === 'restart' ? texts().stop.restart : texts().stop.landedUnsure)
}

/** A code that is in no table (a newer Rust part) shows the `error` text. */
export function stopText(stop: SyncStop, context: StopContext): StopText {
    if (context.landed) {
        return landedStopText(stop)
    }
    const group = Object.hasOwn(STOP_GROUPS, stop.code) ? STOP_GROUPS[stop.code] : 'error'
    return GROUP_TEXTS[group](stop, context)
}

/** A run that threw; on a landed page part of the new data is in place. */
export function thrownText(landed: boolean): StopText {
    return landed ? restart(texts().stop.landedUnsure) : ok(texts().stop.error)
}

// ---------------------------------------------------------------- stops of a clean-up, a Check and a password change

/** Null: the sentence of a Sync is right here too. */
const RETRY_GROUP_TEXTS: Readonly<Record<StopGroup, ((stop: SyncStop) => StopText) | null>> = {
    error: () => ok(texts().retry.error),
    storage: () => ok(texts().retry.storage),
    disk: () => ok(texts().retry.disk),
    store: () => ok(texts().retry.store),
    keysLocked: () => ok(texts().retry.keysLocked),
    changed: () => ok(texts().retry.changed),
    busy: () => ok(texts().retry.busy),
    newer: () => ok(texts().folder.markerNewer),
    twice: () => ok(texts().retry.twice),
    other: null,
    none: null,
    identity: () => ok(texts().folder.markerDamaged),
    verify: () => ok(texts().retry.verify),
    arriving: stop => {
        const device = named(stop.device)
        return ok(device === null ? texts().retry.arrivingUnnamed : texts().retry.arriving(device))
    },
    damaged: null,
    tooMany: null,
    declined: () => ok(texts().retry.canceled),
    replace: null,
    restart: () => restart(texts().retry.restart),
    canceled: () => ok(texts().retry.canceled),
    lost: null,
}

/** The stop of a clean-up, a Check or a password change: none of them says that a Sync stopped or asks to sync again for nothing. */
export function retryStopText(stop: SyncStop): StopText {
    const group = Object.hasOwn(STOP_GROUPS, stop.code) ? STOP_GROUPS[stop.code] : 'error'
    const own = RETRY_GROUP_TEXTS[group]
    return own === null ? GROUP_TEXTS[group](stop, { landed: false, afterQuestion: false }) : own(stop)
}

// ---------------------------------------------------------------- unlock

export interface UnlockText {
    readonly text: string
    /** The password is asked for again. */
    readonly retry: boolean
}

const once = (text: string): UnlockText => ({ text, retry: false })

export const MARKER_TEXTS: Readonly<Record<Extract<NotOpened, { kind: 'marker' }>['state'], () => UnlockText>> = {
    absent: () => once(texts().unlock.absent),
    newer: () => once(texts().stop.newer),
    damaged: () => once(texts().stop.identity),
}

export const UNLOCK_TEXTS: { readonly [K in NotOpened['kind']]: (result: Extract<NotOpened, { kind: K }>) => UnlockText } = {
    wrong: result => ({ text: result.damagedPresent || result.extraSlots ? texts().unlock.wrongKeyFile : texts().unlock.wrong, retry: true }),
    marker: result => (result.state === 'absent' && result.copies
        ? once(texts().stop.twice)
        : MARKER_TEXTS[result.state]()),
    newer: () => once(texts().stop.newer),
    slotsDamaged: () => once(texts().unlock.slotsDamaged),
    slotsArriving: () => once(texts().unlock.slotsArriving),
}

export function unlockText(result: NotOpened): UnlockText {
    if (!Object.hasOwn(UNLOCK_TEXTS, result.kind)) {
        return once(texts().stop.error)
    }
    const read = UNLOCK_TEXTS[result.kind] as (held: NotOpened) => UnlockText
    return read(result)
}

/** The unlock of a clean-up, a Check or a password change, where a sentence of a Sync would ask to sync again. */
export function retryUnlockText(result: NotOpened): UnlockText {
    if (result.kind === 'newer' || (result.kind === 'marker' && result.state === 'newer')) {
        return once(texts().folder.markerNewer)
    }
    if (result.kind === 'marker' && result.state === 'damaged') {
        return once(texts().folder.markerDamaged)
    }
    if (result.kind === 'marker' && result.state === 'absent' && result.copies) {
        return once(texts().retry.twice)
    }
    return unlockText(result)
}

// ---------------------------------------------------------------- the folder: pick, status, set-up

/** The refusals of the folder commands, the wire codes of `SyncCode`. */
export type FolderCode =
    | 'folder-unsupported' | 'busy' | 'app-data' | 'profile-root' | 'root-missing' | 'unusable' | 'io' | 'not-honoured'

export const FOLDER_TEXTS: Readonly<Record<FolderCode, () => string>> = {
    'folder-unsupported': () => texts().folder.desktopOnly,
    busy: () => texts().stop.busy,
    'app-data': () => texts().folder.insideAppData,
    'profile-root': () => texts().folder.insideAppData,
    'root-missing': () => texts().folder.unusable,
    unusable: () => texts().folder.unusable,
    io: () => texts().folder.saveFailed,
    'not-honoured': () => texts().folder.saveFailed,
}

export function folderText(code: string): string {
    return Object.hasOwn(FOLDER_TEXTS, code) ? FOLDER_TEXTS[code as FolderCode]() : texts().stop.error
}

/** The refusals only a phone's folder gives, which any press can meet: a pick's one, and a folder the app lost. */
export type PhoneCode = 'pick-place' | 'access-lost'

export const PHONE_TEXTS: Readonly<Record<PhoneCode, () => StopText>> = {
    'pick-place': () => ok(texts().folder.pickPlace),
    'access-lost': () => ({ text: texts().stop.accessLost, action: 'choose-folder' }),
}

export function phoneText(code: string): StopText | null {
    return Object.hasOwn(PHONE_TEXTS, code) ? PHONE_TEXTS[code as PhoneCode]() : null
}

export type PickFlag = 'driveRoot' | 'overlap' | 'pageReach'

/** The paragraphs of each warning, one entry to a paragraph. */
export const PICK_WARNINGS: Readonly<Record<PickFlag, () => readonly string[]>> = {
    driveRoot: () => [texts().folder.driveRoot],
    overlap: () => [texts().folder.overlap, texts().folder.overlapTools],
    pageReach: () => [texts().folder.pageReach],
}

/** Null: the folder is in a state that needs no text. */
export const STATUS_TEXTS: Readonly<Record<SyncFolderState, (() => string) | null>> = {
    none: null,
    bound: null,
    unreadable: () => texts().folder.unreadable,
    newer: () => texts().folder.newerSettings,
}

export type InitState = Exclude<InitBeginState, 'fresh'> | Exclude<InitCommitState, 'created'> | 'verify'

/** Null: no message, the flow goes on as a join. */
export const INIT_TEXTS: Readonly<Record<InitState, (() => string) | null>> = {
    leftoverData: () => texts().folder.leftoverData,
    markerOk: null,
    joinExisting: null,
    markerNewer: () => texts().folder.markerNewer,
    markerDamaged: () => texts().folder.markerDamaged,
    verify: () => texts().folder.setupFailed,
}

// ---------------------------------------------------------------- the cleaning of the folder

export type SweepCode = SweepStop | RetentionStop

type Sweep = NonNullable<SyncDid['sweep']>

function clockText(by: NamedSync | null, formats: Formats): string {
    if (by === null) {
        return texts().sweep.clockUnknown
    }
    const device = named(by.device)
    const time = formats.time(by.createdAt)
    return device === null ? texts().sweep.clockUnnamed(time) : texts().sweep.clock(device, time)
}

function incompleteText(gap: SyncGap | undefined, ownGap: boolean, formats: Formats): string {
    if (ownGap) {
        return texts().sweep.ownGap
    }
    if (gap === undefined) {
        return texts().sweep.incompleteUnknown
    }
    const device = named(gap.device)
    const time = formats.time(gap.createdAt)
    return device === null ? texts().sweep.incompleteUnnamed(time, gap.count) : texts().sweep.incomplete(device, time, gap.count)
}

/** Null: shown on purpose as nothing, since the next Sync tries again. */
export const SWEEP_TEXTS: Readonly<Record<SweepCode, ((sweep: Sweep, ownGap: boolean, formats: Formats) => string) | null>> = {
    newer: () => texts().sweep.appUpdate,
    'delete-rules': () => texts().sweep.appUpdate,
    'set-up-twice': () => texts().sweep.twice,
    clock: (sweep, _ownGap, formats) => clockText('by' in sweep ? sweep.by : null, formats),
    incomplete: (sweep, ownGap, formats) => incompleteText('gaps' in sweep ? sweep.gaps[0] : undefined, ownGap, formats),
    'damaged-root': () => texts().sweep.unreadable,
    'damaged-index': () => texts().sweep.unreadable,
    io: null,
    blocked: null,
    vanished: null,
    'no-head': null,
    arriving: null,
    absence: null,
    'not-verified': null,
}

/** The one quiet line under a result, or null. */
export function sweepLine(did: SyncDid, formats: Formats): string | null {
    const { sweep } = did
    if (sweep === null) {
        return null
    }
    const retention = sweep.retention
    const stops = [sweep.stop, retention?.stop ?? null]
    for (const stop of stops) {
        // A phone's folder is never cleaned, which is nothing to tell.
        if (stop !== null && stop !== 'phone' && Object.hasOwn(SWEEP_TEXTS, stop)) {
            const text = SWEEP_TEXTS[stop]
            if (text !== null) {
                return text(sweep, did.ownGap, formats)
            }
        }
    }
    const deleted = retention?.deleted ?? 0
    return stops.every(stop => stop === null) && deleted > 0 ? texts().sweep.deleted(deleted) : null
}

// ---------------------------------------------------------------- names

const SIDE_NAME_KEYS: Readonly<Record<SideSectionId, keyof typeof language.rtbRestoreSideNames>> = {
    'side.iris': 'iris',
    'side.google-search': 'googleSearch',
    'side.hypa-vector': 'hypaVector',
    'side.plugin-safe': 'pluginSafe',
    'side.plugin-safe-ls': 'pluginSafeLs',
    'side.plugin-permissions': 'pluginPermissions',
    'side.mcp-tool-calls': 'mcpToolCalls',
    'side.ui-prefs': 'uiPrefs',
    'side.connection-keys': 'connectionKeys',
    'side.chromemory-vectors': 'chroMemoryVectors',
}

function storeName(id: string): string {
    return Object.hasOwn(SIDE_NAME_KEYS, id) ? language.rtbRestoreSideNames[SIDE_NAME_KEYS[id as SideSectionId]] : id
}

const capitalized = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1)

function itemName(item: PullItem): string {
    if (item.kind === 'side') {
        return capitalized(storeName(item.ref))
    }
    return item.kind === 'asset' ? texts().dialog.itemAsset(item.ref.replace(/^assets\//, '')) : texts().dialog.itemChatMedia(item.ref)
}

// ---------------------------------------------------------------- results

export interface ResultContext {
    /** The page holds a landed pull, so a step left over waits for the restart. */
    readonly landed: boolean
    readonly formats: Formats
}

const KIND_NAMES: Readonly<Record<OmittedKind, (count: number) => string>> = {
    unit: count => texts().result.items(count),
    asset: count => texts().result.files(count),
    inlay: count => texts().result.chatMedia(count),
    side: count => texts().result.deviceData(count),
}

const KIND_ORDER: readonly OmittedKind[] = ['unit', 'asset', 'inlay', 'side']

function leftOutList(counts: readonly OmittedCount[]): { list: string, total: number } | null {
    const byKind = new Map<OmittedKind, number>()
    for (const { kind, count } of counts) {
        byKind.set(kind, (byKind.get(kind) ?? 0) + count)
    }
    const parts = KIND_ORDER.flatMap(kind => {
        const count = byKind.get(kind) ?? 0
        return count > 0 ? [KIND_NAMES[kind](count)] : []
    })
    const total = [...byKind.values()].reduce((sum, count) => sum + count, 0)
    return total > 0 ? { list: texts().andList(parts), total } : null
}

function actionLine(did: SyncDid, context: ResultContext): string {
    const result = texts().result
    if (did.action === 'unchanged') {
        return result.unchanged
    }
    if (did.action !== 'pulled') {
        return result.uploaded
    }
    const device = named(did.pulled?.device)
    const createdAt = timed(did.pulled?.createdAt)
    return device === null || createdAt === null ? result.pulledUnnamed : result.pulled(device, context.formats.time(createdAt))
}

function noticeLines(did: SyncDid): string[] {
    const { notice } = did
    if (notice === null) {
        return []
    }
    const result = texts().result
    const device = named(notice.device)
    switch (notice.kind) {
        case 'superseded':
            return [device === null ? result.supersededUnnamed : result.superseded(device), result.earlierOnlyGone]
        case 'unlinked':
            return [device === null ? result.unlinkedUnnamed : result.unlinked(device), result.earlierOnlyGone]
        case 'interrupted':
            return [result.interrupted]
    }
}

/**
 * A pull leaves units out as `omittedUnits`; its other omissions are what this PC kept, if it had them. A run that uploaded
 * nothing of its own reports the omissions of the sync this PC last had, which another PC may have made.
 */
function omittedLines(did: SyncDid): string[] {
    const result = texts().result
    const lines: string[] = []
    const device = named(did.pulled?.device) ?? named(did.notice?.device)
    if (did.action === 'unchanged' || (did.action === 'resolved' && did.superseding === 'published')) {
        const absent = leftOutList(did.omitted)
        return absent === null ? [] : [result.notInLastSync(absent.list, absent.total)]
    }
    if (did.action !== 'pulled') {
        const left = leftOutList(did.omitted.filter(entry => entry.reason !== 'changed'))
        if (left !== null) {
            lines.push(result.notUploaded(left.list, left.total))
        }
        const changed = did.omitted.filter(entry => entry.reason === 'changed').reduce((sum, entry) => sum + entry.count, 0)
        if (changed > 0) {
            lines.push(result.changedInUpload(changed))
        }
        return lines
    }
    const kept = leftOutList(did.omitted.filter(entry => entry.kind !== 'unit'))
    if (kept !== null) {
        lines.push(device === null ? result.notIncludedUnnamed(kept.list, kept.total) : result.notIncluded(device, kept.list, kept.total))
    }
    if (did.omittedUnits === null) {
        lines.push(device === null ? result.partsUnlistedUnnamed : result.partsUnlisted(device))
    } else if (did.omittedUnits.length > 0) {
        const count = did.omittedUnits.length
        lines.push(device === null ? result.missingPartsUnnamed(count) : result.missingParts(device, count))
    }
    return lines
}

/** The lines of a finished Sync, the quiet line of the cleaning last. */
export function resultLines(did: SyncDid, context: ResultContext): string[] {
    const result = texts().result
    // "Up to date" and a step that is still left cannot both be said. A run that only finished the step of an earlier "Use"
    // uploaded this PC's data as that choice left it, and saying so would read as the opposite of the choice.
    const silent = (did.action === 'unchanged' && did.superseding === 'pending')
        || (did.action === 'resolved' && did.superseding === 'published')
    const lines = silent ? [] : [actionLine(did, context)]
    if (did.resumed) {
        lines.push(result.resumed)
    }
    lines.push(...noticeLines(did))
    if (did.superseding === 'pending') {
        lines.push(context.landed ? result.oneStepLeft : result.oneStepLeftNow)
    }
    lines.push(...omittedLines(did))
    for (const held of did.held) {
        const store = storeName(held.id)
        lines.push(held.state === 'restored'
            ? result.storeRestored(store)
            : held.state === 'broken' ? result.storeIncomplete(capitalized(store)) : result.storeUndecided(store))
    }
    if (did.repair !== null && did.repair.repaired > 0) {
        lines.push(result.repaired(did.repair.repaired))
    }
    if (did.repair !== null && did.repair.gone > 0) {
        lines.push(result.gone(did.repair.gone))
    }
    const sweep = sweepLine(did, context.formats)
    if (sweep !== null) {
        lines.push(sweep)
    }
    return lines
}

// ---------------------------------------------------------------- the list of differences

export interface DiffGroup {
    readonly title: string
    readonly lines: readonly string[]
}

export interface DiffText {
    /** The only text of a side that cannot be listed. */
    readonly unlisted: string | null
    readonly groups: readonly DiffGroup[]
    readonly other: readonly string[]
    readonly more: string | null
}

const DIFF_ORDER: readonly DiffChange[] = ['both', 'here', 'there', 'differs', 'onlyHere', 'onlyThere']

function groupTitle(change: DiffChange, device: string | null): string {
    const diff = texts().diff
    switch (change) {
        case 'both':
            return diff.changedBoth
        case 'here':
            return diff.changedHere
        case 'there':
            return device === null ? diff.changedThereUnnamed : diff.changedThere(device)
        case 'differs':
            return diff.different
        case 'onlyHere':
            return diff.onlyHere
        case 'onlyThere':
            return device === null ? diff.onlyThereUnnamed : diff.onlyThere(device)
    }
}

function characterLine(character: CharacterDiff): string {
    const diff = texts().diff
    const name = character.chaId === '§playground' ? diff.playground : character.name === '' ? diff.unnamed : character.name
    return diff.character(name, character.totalChats)
}

function partName(part: string): string {
    const parts = texts().diff.parts
    return Object.hasOwn(parts, part) ? parts[part as keyof typeof parts] : capitalized(storeName(part))
}

export function diffText(diff: SyncDiff, device: string | null): DiffText {
    if (diff.unlisted === true) {
        return { unlisted: texts().diff.unlisted, groups: [], other: [], more: null }
    }
    const groups = DIFF_ORDER.flatMap(change => {
        const lines = diff.characters.filter(character => character.change === change).map(characterLine)
        return lines.length === 0 ? [] : [{ title: groupTitle(change, named(device)), lines }]
    })
    const more = diff.total - diff.characters.length
    return { unlisted: null, groups, other: diff.other.map(partName), more: more > 0 ? texts().diff.more(more) : null }
}

// ---------------------------------------------------------------- the questions

export interface ChoiceText {
    readonly option: AskOption
    readonly label: string
    readonly sub: string | null
    /** What the choice does, or empty when the label says it. */
    readonly consequence: string
    /** A warning beside the choice: the sync cannot come in. */
    readonly note: string | null
    readonly danger: boolean
    readonly diff: DiffText | null
}

export interface StoreText {
    readonly id: string
    readonly legend: string
    readonly picks: readonly { readonly pick: StorePick, readonly text: string }[]
    readonly note: string | null
    readonly initial: StorePick | null
}

export interface DialogText {
    readonly title: string
    readonly lines: readonly string[]
    readonly stores: readonly StoreText[]
    /** Under the store choices, or null: what the picks do beside a "Use" or "Finish that sync". */
    readonly storesNote: string | null
    /** In the order of `optionsFor`, so Cancel is first. */
    readonly choices: readonly ChoiceText[]
    /** Below the choices. */
    readonly note: string | null
}

/** What a sync is called in a list: its device and time, with what it is to this PC. */
function entryOf(device: string | null, createdAt: number | null, context: TextContext): string {
    const dialog = texts().dialog
    const name = named(device)
    const time = timed(createdAt)
    if (name === null) {
        return time === null ? dialog.emptyFromUnknown : dialog.entryUnnamed(context.formats.time(time))
    }
    return time === null ? name : dialog.entry(name, context.formats.time(time))
}

const baseEntry = (tip: TipChoice, context: TextContext): string => {
    const time = timed(tip.createdAt)
    return texts().dialog.entryBase(named(tip.device), time === null ? null : context.formats.time(time))
}

/** The sentence that names what else in the folder is replaced, the sync this PC last had at the end; null for none. */
function replacedLine(others: readonly TipChoice[], context: TextContext): string | null {
    const entries = [
        ...others.filter(tip => tip.relation !== 'own').map(tip => entryOf(tip.device, tip.createdAt, context)),
        ...others.filter(tip => tip.relation === 'own').map(tip => baseEntry(tip, context)),
    ]
    return entries.length === 0 ? null : texts().dialog.others(texts().andList(entries), entries.length)
}

/** The other current syncs of the folder that a "Use" replaces. */
const othersLine = (ask: SyncAsk, snapId: string, context: TextContext): string | null =>
    replacedLine(ask.tips.filter(tip => tip.snapId !== snapId), context)

/** The syncs that finishing an interrupted sync replaces along with this PC's data. */
function settledLine(ask: SyncAsk, snapId: string, context: TextContext): string | null {
    const settles = ask.target?.settles ?? []
    return replacedLine(ask.tips.filter(tip => tip.snapId !== snapId && settles.includes(tip.snapId)), context)
}

/**
 * The syncs that "Keep this PC's data" replaces. The sync this PC last had is left out, since its data goes on in this PC's,
 * except after a restore and over an interrupted sync whose data is, or may be, already in place of it.
 */
function mineEntries(ask: SyncAsk, context: TextContext): string[] {
    const dialog = texts().dialog
    const target = ask.target?.snapId ?? null
    const others = ask.tips.filter(tip => tip.relation !== 'own')
    const entries = others.filter(tip => tip.snapId !== target).map(tip => entryOf(tip.device, tip.createdAt, context))
    for (const tip of others.filter(held => held.snapId === target)) {
        const time = timed(tip.createdAt)
        const name = named(tip.device)
        if (time === null) {
            entries.push(entryOf(tip.device, tip.createdAt, context))
        } else {
            entries.push(name === null
                ? dialog.entryInterruptedUnnamed(context.formats.time(time))
                : dialog.entryInterrupted(name, context.formats.time(time)))
        }
    }
    if (ask.warnings.restored !== null || ask.case === 'mixed' || ask.case === 'worn' || ask.case === 'neutral') {
        entries.push(...ask.tips.filter(tip => tip.relation === 'own').map(tip => baseEntry(tip, context)))
    }
    return entries
}

function mineText(ask: SyncAsk, context: TextContext): string {
    const dialog = texts().dialog
    const entries = mineEntries(ask, context)
    return entries.length === 0 ? dialog.mineNew : dialog.mine(texts().andList(entries), entries.length)
}

const storeItems = (ask: SyncAsk): boolean => ask.items.some(item => item.kind === 'side')

function halfText(ask: SyncAsk): string | null {
    if (!storeItems(ask)) {
        return null
    }
    const device = named(ask.target?.device)
    return device === null ? texts().dialog.halfUnnamed : texts().dialog.half(device)
}

const joined = (...parts: (string | null)[]): string =>
    texts().joinSentences(parts.filter((part): part is string => part !== null && part !== ''))

function lossText(ask: SyncAsk, device: string | null): string {
    const dialog = texts().dialog
    const name = named(device)
    if (ask.case === 'diverged') {
        return name === null ? dialog.lossSinceUnnamed : dialog.lossSince(name)
    }
    if (ask.case === 'join') {
        return name === null ? dialog.lossJoinUnnamed : dialog.lossJoin(name)
    }
    return name === null ? dialog.lossAllUnnamed : dialog.lossAll(name)
}

function replacesText(device: string | null): string {
    const name = named(device)
    return name === null ? texts().dialog.replacesUnnamed : texts().dialog.replaces(name)
}

function brokenNote(ask: SyncAsk, option: UseOption): string | null {
    const dialog = texts().dialog
    switch (option.broken) {
        case null:
            return null
        case 'missing':
            return dialog.brokenMissing
        case 'record-full':
            return dialog.brokenTooMany(ask.broken?.count ?? 0)
        default:
            return ask.broken?.snapId === option.snapId && ask.broken.detail === 'key' ? dialog.brokenKey : dialog.brokenDamaged
    }
}

const syncedSub = (createdAt: number | null, context: TextContext): string | null => {
    const time = timed(createdAt)
    return time === null ? null : texts().dialog.synced(context.formats.time(time))
}

function diffOfChoice(ask: SyncAsk, snapId: string, device: string | null): DiffText | null {
    const diff = ask.diff?.[snapId]
    return diff === undefined ? null : diffText(diff, device)
}

function useChoice(ask: SyncAsk, option: UseOption, context: TextContext): ChoiceText {
    const dialog = texts().dialog
    const device = named(option.device)
    const time = timed(option.createdAt)
    const others = othersLine(ask, option.snapId, context)
    const common = {
        option, note: brokenNote(ask, option), danger: false, diff: diffOfChoice(ask, option.snapId, device),
    }
    if (option.isBase) {
        const sub = time === null ? null : device === null
            ? dialog.synced(context.formats.time(time))
            : dialog.useOwnSub(device, context.formats.time(time))
        return { ...common, label: dialog.useOwn, sub, consequence: joined(dialog.useOwnConsequence, others) }
    }
    if (ask.case === 'rolled-back') {
        return {
            ...common,
            label: time === null ? dialog.useAtUnknown : dialog.useAt(context.formats.time(time)),
            sub: device === null ? null : dialog.madeBy(device),
            consequence: joined(dialog.useAtConsequence, others),
        }
    }
    return {
        ...common,
        label: device === null ? dialog.useUnnamed : dialog.use(device),
        sub: syncedSub(option.createdAt, context),
        consequence: joined(replacesText(device), lossText(ask, device), others),
    }
}

function finishChoice(ask: SyncAsk, option: FinishOption, context: TextContext): ChoiceText {
    const dialog = texts().dialog
    const device = named(option.device)
    const settled = settledLine(ask, option.snapId, context)
    let consequence: string
    if (ask.case === 'restored-pull') {
        consequence = joined(device === null ? dialog.finishRestoredUnnamed : dialog.finishRestored(device), settled)
    } else {
        consequence = joined(replacesText(device), lossText(ask, device), settled)
    }
    return {
        option, label: dialog.finish, sub: syncedSub(option.createdAt, context), consequence, note: null, danger: false,
        diff: diffOfChoice(ask, option.snapId, device),
    }
}

function mineChoice(ask: SyncAsk, option: AskOption, context: TextContext): ChoiceText {
    const dialog = texts().dialog
    const base = { option, sub: null, note: null, danger: false, diff: null }
    const mine = mineText(ask, context)
    switch (ask.case) {
        case 'broken-sync': {
            const device = named(ask.broken?.device)
            const other = device === null ? dialog.otherPcTakesUnnamed : dialog.otherPcTakes(device)
            return { ...base, label: dialog.keepThisData, consequence: joined(mine, other) }
        }
        case 'publish': {
            if (ask.tips.length > 1) {
                return { ...base, label: dialog.uploadThis, consequence: mine }
            }
            const [tip] = ask.tips
            const time = tip === undefined ? null : timed(tip.createdAt)
            const device = tip === undefined ? null : named(tip.device)
            const lost = time === null ? null : device === null
                ? dialog.publishLostUnnamed(context.formats.time(time))
                : dialog.publishLost(device, context.formats.time(time))
            return { ...base, label: dialog.uploadThis, consequence: joined(dialog.publishTaken, lost) }
        }
        case 'mixed':
            return { ...base, label: dialog.keepThisVersions, consequence: joined(mine, halfText(ask)) }
        case 'worn': {
            const device = named(ask.target?.device)
            const rest = device === null ? dialog.wornConsequenceUnnamed : dialog.wornConsequence(device)
            return { ...base, label: dialog.keepThisData, consequence: joined(rest, halfText(ask), mine) }
        }
        default:
            return { ...base, label: dialog.keepThisData, consequence: mine }
    }
}

function choiceText(ask: SyncAsk, option: AskOption, context: TextContext): ChoiceText {
    const plain = { option, sub: null, consequence: '', note: null, danger: false, diff: null }
    switch (option.kind) {
        case 'cancel':
            return { ...plain, label: language.cancel }
        case 'use': {
            if (ask.case !== 'mixed') {
                return useChoice(ask, option, context)
            }
            const device = named(option.device)
            const count = ask.items.length
            return {
                ...plain,
                label: texts().dialog.useSyncedVersions,
                consequence: joined(
                    device === null ? texts().dialog.mixedConsequenceUnnamed(count) : texts().dialog.mixedConsequence(device, count),
                    settledLine(ask, option.snapId, context),
                ),
            }
        }
        case 'finish':
            return finishChoice(ask, option, context)
        case 'mine':
            return mineChoice(ask, option, context)
        case 'upload-empty':
            return { ...plain, label: texts().dialog.uploadEmpty, danger: true }
        case 'apply-stores':
            return { ...plain, label: texts().continueButton }
    }
}

/**
 * The warnings of this PC and of the folder, which every question shows. `said` are the case's own lines, so that the advice
 * to wait is not given twice.
 */
function factLines(ask: SyncAsk, context: TextContext, said: readonly string[]): string[] {
    const dialog = texts().dialog
    const { warnings } = ask
    const lines: string[] = []
    if (warnings.restored === 'yes' && ask.case !== 'restored-pull') {
        lines.push(dialog.restoredSince)
    } else if (warnings.restored === 'possible') {
        lines.push(dialog.restoredPossible)
    }
    if ((warnings.table || warnings.recordDamaged) && !said.includes(dialog.recordDamaged)) {
        lines.push(dialog.recordDamaged)
    }
    if (warnings.ownUnreadable) {
        lines.push(dialog.ownUnreadable)
    }
    if (ask.own === 'absent' && ask.case === 'competing') {
        lines.push(dialog.ownGone)
    }
    if (context.thisName !== null) {
        const own = context.thisName
        const sameName = ask.tips.some(tip => tip.relation !== 'own' && tip.device === own) || ask.target?.device === own
        if (sameName) {
            lines.push(dialog.sameName(own))
        }
    }
    if (ask.interrupted) {
        lines.push(texts().result.interrupted)
    }
    const arriving = ask.unreadable.filter(sync => sync.arriving).length
    const unreadable = ask.unreadable.length - arriving
    if (arriving > 0) {
        lines.push(joined(dialog.unreadableArriving(arriving), said.includes(dialog.wait) ? null : dialog.wait))
    }
    if (unreadable > 0) {
        lines.push(dialog.unreadableSyncs(unreadable))
    }
    return lines
}

/** The newest of the folder's current syncs, or null. */
function newestTip(ask: SyncAsk): TipChoice | null {
    return ask.tips.reduce<TipChoice | null>((newest, tip) => (newest === null || tip.createdAt > newest.createdAt ? tip : newest), null)
}

/** The device of the sync on the other side of `diverged`, `superseded` and `unlinked`. */
const otherDevice = (ask: SyncAsk): string | null => named((ask.options.use.find(tip => tip.relation !== 'own') ?? ask.options.use[0])?.device)

function countsText(ask: SyncAsk, context: TextContext): string {
    const dialog = texts().dialog
    const counts = ask.counts ?? []
    if (counts.length === 0) {
        return dialog.emptyUnreadable
    }
    const entries = counts.map(count => {
        const tip = ask.tips.find(held => held.snapId === count.snapId)
        const device = named(tip?.device)
        const time = timed(tip?.createdAt)
        const from = time === null
            ? (device ?? dialog.emptyFromUnknown)
            : device === null
                ? dialog.emptyFromUnnamed(context.formats.time(time))
                : dialog.emptyFrom(device, context.formats.time(time))
        return count.characters === null ? dialog.emptyUnknown(from) : dialog.emptyCount(count.characters, count.chats, from)
    })
    return dialog.emptyHas(texts().andList(entries))
}

interface Frame {
    readonly title: string
    readonly lines: readonly string[]
    /** The sentence about what cannot be restored goes below the choices. */
    readonly backup: boolean
}

/** One entry for each case, so a new case does not compile until it says what it asks. */
const FRAMES: { readonly [K in SyncCase]: (ask: SyncAsk, context: TextContext) => Frame } = {
    join: ask => {
        const dialog = texts().dialog
        if (ask.options.use.length === 0 && ask.tips.length === 0 && ask.unreadable.length === 0) {
            const damaged = ask.warnings.table || ask.warnings.recordDamaged
            return { title: dialog.noSyncsTitle, lines: [...(damaged ? [dialog.recordDamaged] : []), dialog.wait], backup: true }
        }
        return {
            title: dialog.joinTitle,
            lines: ask.options.use.length === 0 ? [dialog.joinUnreadable, dialog.wait] : [dialog.chooseWhose],
            backup: true,
        }
    },
    diverged: ask => {
        const device = otherDevice(ask)
        return {
            title: device === null ? texts().dialog.divergedTitleUnnamed : texts().dialog.divergedTitle(device),
            lines: [texts().dialog.chooseWhose],
            backup: true,
        }
    },
    superseded: ask => {
        const device = otherDevice(ask)
        return {
            title: device === null ? texts().result.supersededUnnamed : texts().result.superseded(device),
            lines: [texts().dialog.changedSince],
            backup: true,
        }
    },
    unlinked: ask => {
        const device = otherDevice(ask)
        return {
            title: device === null ? texts().result.unlinkedUnnamed : texts().result.unlinked(device),
            lines: [texts().dialog.unlinkedLine],
            backup: true,
        }
    },
    competing: ask => ({
        title: texts().dialog.competingTitle,
        lines: [
            texts().dialog.competingLine,
            ...(ask.tips.length > 1 ? [texts().dialog.competingCount(ask.tips.length)] : []),
        ],
        backup: true,
    }),
    'rolled-back': ask => ({
        title: texts().dialog.rolledBackTitle,
        lines: [...(ask.own === 'absent' ? [texts().dialog.ownGone] : []), texts().dialog.wait],
        backup: true,
    }),
    rollback: (ask, context) => {
        const tip = newestTip(ask)
        const time = tip === null ? null : timed(tip.createdAt)
        const device = tip === null ? null : named(tip.device)
        const newest = time === null ? [] : [device === null
            ? texts().dialog.rollbackNewestUnnamed(context.formats.time(time))
            : texts().dialog.rollbackNewest(device, context.formats.time(time))]
        return { title: texts().dialog.rollbackTitle, lines: [texts().dialog.ownGone, ...newest, texts().dialog.wait], backup: false }
    },
    publish: () => ({ title: texts().dialog.publishTitle, lines: [], backup: false }),
    'own-unreadable': ask => ({
        title: ask.own === 'absent' ? texts().dialog.ownGone : texts().dialog.ownUnreadable, lines: [texts().dialog.wait], backup: false,
    }),
    'broken-sync': ask => {
        const dialog = texts().dialog
        const broken = ask.broken
        const device = named(broken?.device)
        const count = broken?.count ?? 0
        switch (broken?.code) {
            case 'missing':
                return {
                    title: device === null ? dialog.missingTitleUnnamed(count) : dialog.missingTitle(device, count),
                    lines: [device === null ? dialog.missingLineUnnamed : dialog.missingLine(device)],
                    backup: false,
                }
            case 'record-full':
                return {
                    title: device === null ? dialog.tooManyTitleUnnamed(count) : dialog.tooManyTitle(device, count),
                    lines: [dialog.tooManyLine],
                    backup: false,
                }
            case 'damaged':
                if (broken.detail === 'key') {
                    return { title: device === null ? dialog.keyTitleUnnamed : dialog.keyTitle(device), lines: [], backup: false }
                }
                return {
                    title: device === null ? dialog.damagedTitleUnnamed : dialog.damagedTitle(device),
                    lines: [device === null ? dialog.damagedLineUnnamed : dialog.damagedLine(device)],
                    backup: false,
                }
            default:
                return { title: texts().stop.error, lines: [], backup: false }
        }
    },
    'restored-pull': (ask, context) => {
        const time = timed(ask.target?.createdAt)
        const device = named(ask.target?.device)
        return {
            title: texts().dialog.restoredPullTitle,
            lines: time === null ? [] : [device === null
                ? texts().dialog.interruptedWasUnnamed(context.formats.time(time))
                : texts().dialog.interruptedWas(device, context.formats.time(time))],
            backup: true,
        }
    },
    neutral: ask => {
        const device = named(ask.target?.device)
        return {
            title: texts().dialog.neutralTitle,
            lines: [device === null ? texts().dialog.neutralLineUnnamed : texts().dialog.neutralLine(device)],
            backup: true,
        }
    },
    mixed: ask => ({ title: texts().dialog.mixedTitle, lines: ask.items.map(itemName), backup: true }),
    worn: ask => ({ title: texts().dialog.wornTitle, lines: [...ask.items.map(itemName), texts().dialog.wornTried], backup: false }),
    'empty-publish': (ask, context) => ({
        title: texts().dialog.emptyTitle,
        lines: [countsText(ask, context), texts().dialog.emptyLose],
        backup: false,
    }),
    'held-store': ask => ({
        title: ask.stores.length === 1 ? texts().dialog.heldTitle(storeName(ask.stores[0].id)) : texts().dialog.heldTitleMany,
        lines: [],
        backup: false,
    }),
}

function storeText(ask: SyncAsk, store: StoreChoice, picks: readonly StorePick[], initial: StorePick | null): StoreText {
    const dialog = texts().dialog
    const pickTexts: Readonly<Record<StorePick, string>> = {
        later: dialog.decideLater, mine: dialog.storeMine, synced: dialog.storeSynced,
    }
    return {
        id: store.id,
        legend: capitalized(storeName(store.id)),
        picks: picks.map(pick => ({ pick, text: pickTexts[pick] })),
        note: store.synced ? null : dialog.storeSyncedGone,
        initial,
    }
}

/**
 * The dialog of a question. `changed` puts the line that something changed first; nothing is preselected from an earlier
 * answer.
 */
export function askDialog(ask: SyncAsk, context: TextContext, changed = false): DialogText {
    const options = optionsFor(ask)
    const frame = FRAMES[ask.case](ask, context)
    const stores = options.stores.flatMap(group => {
        const store = ask.stores.find(held => held.id === group.id)
        return store === undefined ? [] : [storeText(ask, store, group.picks, group.initial)]
    })
    const takes = options.choices.some(option => option.kind === 'use' || option.kind === 'finish')
    // Where no choice replaces a sync or this PC's data, there is nothing to back up.
    const replaces = takes || (options.choices.some(option => option.kind === 'mine') && mineEntries(ask, context).length > 0)
    return {
        title: frame.title,
        lines: [...(changed ? [texts().dialog.somethingChanged] : []), ...frame.lines, ...factLines(ask, context, frame.lines)],
        stores,
        storesNote: stores.length > 0 && takes
            ? (ask.case === 'mixed' ? texts().dialog.storeChoiceCountsMixed : texts().dialog.storeChoiceCounts)
            : null,
        choices: options.choices.map(option => choiceText(ask, option, context)),
        note: frame.backup && replaces ? texts().dialog.backup : null,
    }
}

// ---------------------------------------------------------------- questions in the middle of a run

export interface PromptText {
    readonly title: string
    readonly lines: readonly string[]
    readonly cancel: string
    readonly confirm: string
    readonly danger: boolean
}

/** What runs out of room: this PC for a pull, the drive of the sync folder for an upload. */
export type LowSpaceSide = 'pull' | 'upload'

export function lowSpacePrompt(needBytes: number, freeBytes: number, formats: Formats, side: LowSpaceSide): PromptText {
    const line = side === 'pull' ? texts().dialog.lowSpacePull : texts().dialog.lowSpaceUpload
    return {
        title: texts().dialog.lowSpaceTitle,
        lines: [line(formats.size(needBytes), formats.size(freeBytes))],
        cancel: language.cancel,
        confirm: texts().continueButton,
        danger: false,
    }
}

/** The question of a phone about keys it can no longer read. The names come from the saved data and are plain text. */
export function lostKeysPrompt(names: readonly string[]): PromptText {
    const dialog = texts().dialog
    const shown = shownPromptNames(names)
    return {
        title: dialog.lostKeysTitle(names.length),
        lines: [dialog.lostKeysNames(shown.join(', '), names.length - shown.length), dialog.lostKeysEffect(names.length)],
        cancel: language.cancel,
        confirm: dialog.uploadAnyway,
        danger: true,
    }
}

/** The question of a phone about items the syncs it replaces may hold and it cannot upload. */
export function leftOutPrompt(items: readonly OmittedItem[]): PromptText {
    const dialog = texts().dialog
    const counted = leftOutList(items.map(item => ({ kind: item.kind, reason: item.reason, count: 1 })))
    const units = items.filter(item => item.kind === 'unit').length
    const others = items.length - units
    return {
        title: dialog.leftOutTitle(items.length),
        lines: [
            ...(counted === null ? [] : [counted.list]),
            dialog.leftOutHad(items.length),
            ...(units > 0 ? [dialog.leftOutUnits(units)] : []),
            ...(others > 0 ? [dialog.leftOutOthers(others, units)] : []),
            dialog.wait,
        ],
        cancel: language.cancel,
        confirm: dialog.uploadWithout(items.length),
        danger: true,
    }
}

/** The one warning of a phone before it chooses a sync folder. */
export function phonePrompt(): PromptText {
    const phone = texts().phone
    return {
        title: phone.title,
        lines: [joined(phone.app, phone.tested), phone.wait, phone.oldFiles],
        cancel: language.cancel,
        confirm: texts().chooseFolder,
        danger: false,
    }
}

/**
 * The line under the card of a Sync or a Check, on a phone only. `otherPages` is true for a card that can go to the
 * background, the only one from which the other pages can be reached.
 */
export function screenLine(otherPages: boolean): string | undefined {
    if (!isAndroidTransport()) {
        return undefined
    }
    const phone = texts().phone
    return joined(phone.keepOpen, otherPages ? phone.otherPages : null)
}

export function unsavedPrompt(): PromptText {
    return {
        title: texts().dialog.unsavedTitle,
        lines: [texts().dialog.unsavedText],
        cancel: language.cancel,
        confirm: texts().dialog.discard,
        danger: true,
    }
}

// ---------------------------------------------------------------- the clean-up

interface CleanFacts {
    readonly by: NamedSync | null
    readonly gaps?: readonly SyncGap[]
}

export const CLEAN_STOP_TEXTS: Readonly<Record<CleanStop, (facts: CleanFacts, formats: Formats) => string>> = {
    newer: () => texts().sweep.appUpdate,
    'delete-rules': () => texts().sweep.appUpdate,
    'set-up-twice': () => texts().sweep.twice,
    clock: (facts, formats) => clockText(facts.by, formats),
    incomplete: (facts, formats) => incompleteText(facts.gaps?.[0], false, formats),
    'damaged-root': () => texts().clean.unreadable,
    'damaged-index': () => texts().clean.unreadable,
    absence: () => texts().clean.absence,
    io: () => texts().clean.unsettled,
    blocked: () => texts().clean.unsettled,
    vanished: () => texts().clean.unsettled,
    arriving: () => texts().clean.unsettled,
    'no-head': () => texts().clean.unsettled,
    record: () => texts().clean.record,
}

/** A code that is in no table (a newer Rust part) shows the `error` text. */
function cleanStopText(stop: CleanStop, facts: CleanFacts, formats: Formats): string {
    return Object.hasOwn(CLEAN_STOP_TEXTS, stop) ? CLEAN_STOP_TEXTS[stop](facts, formats) : texts().retry.error
}

/**
 * The line of a list: why nothing is offered, or why only moves are (a stop beside items closes the deletes alone). Null for
 * a list with items and no stop.
 */
export function cleanListLine(reply: CleanListReply, formats: Formats): string | null {
    if (reply.items.length > 0) {
        return reply.stop === null ? null : joined(texts().clean.closed, cleanStopText(reply.stop, reply, formats))
    }
    const waiting = reply.waiting !== null && reply.waiting.count > 0
        ? texts().clean.nothingYet(reply.waiting.count, formats.size(reply.waiting.bytes))
        : null
    if (reply.stop !== null) {
        return joined(cleanStopText(reply.stop, reply, formats), waiting)
    }
    return waiting ?? texts().clean.nothing
}

/** A damaged sync or index is moved aside; everything else is deleted. */
const CLEAN_MOVED: Readonly<Record<CleanKind, boolean>> = {
    root: true, index: true, pack: false, half: false, temp: false, stray: false,
}

export const CLEAN_KIND_TEXTS: Readonly<Record<CleanKind, (why: CleanItem['why']) => string>> = {
    root: why => (why === 'body' ? texts().clean.kinds.rootOtherVersion : texts().clean.kinds.root),
    index: () => texts().clean.kinds.index,
    pack: () => texts().clean.kinds.pack,
    half: () => texts().clean.kinds.half,
    temp: () => texts().clean.kinds.temp,
    stray: () => texts().clean.kinds.stray,
}

/** Where a moved file has to go back to: the set-aside folder is flat and does not say it. */
function cleanItemPlace(item: CleanItem): string {
    if (item.kind === 'root') return `snapshots/${item.name}`
    if (item.kind === 'index') return `packs/${item.name.slice(0, 2)}/${item.name}`
    return item.name
}

export function cleanItemLine(item: CleanItem, formats: Formats): string {
    const kind = Object.hasOwn(CLEAN_KIND_TEXTS, item.kind) ? CLEAN_KIND_TEXTS[item.kind](item.why) : texts().clean.kinds.stray
    return texts().clean.item(kind, cleanItemPlace(item), formats.size(item.bytes))
}

export function cleanHeldLine(held: HeldFile, formats: Formats): string {
    return texts().clean.held(held.name, formats.size(held.size))
}

const bytesOf = (items: readonly CleanItem[]): number => items.reduce((sum, item) => sum + item.bytes, 0)

/** The confirm of `selected`, which are of `listed`: it says of each part only what is true for the selection. */
export function cleanConfirm(listed: readonly CleanItem[], selected: readonly CleanItem[], formats: Formats): PromptText {
    const clean = texts().clean
    const moved = selected.filter(item => CLEAN_MOVED[item.kind])
    const deleted = selected.filter(item => !CLEAN_MOVED[item.kind])
    const otherVersion = listed.filter(item => item.why === 'body').length
    const closing = selected.length === 0
        ? null
        : joined(clean.everyPc, moved.length > 0 ? clean.undoMove : null, deleted.length > 0 ? clean.noUndo : null)
    return {
        title: clean.title,
        lines: [
            ...(deleted.length > 0 ? [clean.willDelete(deleted.length, formats.size(bytesOf(deleted)))] : []),
            ...(moved.length > 0 ? [clean.willMove(moved.length, formats.size(bytesOf(moved)))] : []),
            ...(otherVersion > 0 ? [clean.otherVersion(otherVersion)] : []),
            ...(closing === null ? [] : [closing]),
        ],
        cancel: language.cancel,
        confirm: texts().tools.cleanUp,
        danger: true,
    }
}

/** What an apply did. */
export function cleanResultLines(reply: CleanApplyReply, formats: Formats): string[] {
    const clean = texts().clean
    const done = reply.deleted + reply.moved + reply.failed
    const lines: string[] = []
    if (reply.deleted > 0) {
        lines.push(clean.deleted(reply.deleted, formats.size(reply.freedBytes)))
    }
    if (reply.moved > 0) {
        lines.push(clean.moved(reply.moved), clean.movedBack)
    }
    if (reply.failed > 0) {
        lines.push(clean.failed(reply.failed))
    }
    // A stop for everything counts every chosen item as skipped, which says nothing about a change.
    if (reply.skipped > 0 && (reply.stop === null || done > 0)) {
        lines.push(reply.stop === null ? clean.changed(reply.skipped) : clean.left(reply.skipped))
    }
    // The stop was found before the moves: with every chosen file moved, "can't read" may no longer be true.
    const movedAway = (reply.stop === 'damaged-root' || reply.stop === 'damaged-index')
        && reply.moved > 0 && reply.failed === 0 && reply.skipped === 0
    if (reply.stop !== null && !movedAway) {
        lines.push(cleanStopText(reply.stop, reply, formats))
    }
    return lines.length > 0 ? lines : [clean.noneDone]
}

// ---------------------------------------------------------------- Check and repair

/** The lines of a finished or canceled Check; only those that apply. */
export function checkLines(report: CheckReport, formats: Formats): string[] {
    const check = texts().check
    const lines: string[] = []
    if (report.cancelled) {
        lines.push(check.canceled)
        if (report.checked < report.total) {
            lines.push(check.checkedSoFar(report.checked, report.total))
        }
    } else if (report.repaired === 0 && report.unrepaired === 0 && report.unchecked === 0 && report.elsewhere.length === 0) {
        lines.push(check.allFine(report.total))
    }
    if (report.repaired > 0) {
        lines.push(check.repaired(report.repaired))
    }
    for (const sync of report.elsewhere) {
        const device = named(sync.device)
        const time = formats.time(sync.createdAt)
        lines.push(device === null ? check.elsewhereUnnamed(time, sync.count) : check.elsewhere(device, time, sync.count))
    }
    if (report.unrepaired > 0) {
        lines.push(report.cancelled ? check.notRepaired(report.unrepaired) : check.unrepaired(report.unrepaired))
    }
    if (report.unchecked > 0) {
        lines.push(check.unchecked(report.unchecked))
    }
    if (report.incomplete) {
        lines.push(check.incomplete)
    }
    return lines
}

// ---------------------------------------------------------------- password change

export const PRUNE_TEXTS: Readonly<Record<PruneOutcome, () => string>> = {
    done: () => texts().password.changed,
    skipped: () => texts().password.oldMayOpen,
    failed: () => texts().password.oldMayOpen,
    kept: () => texts().password.kept,
}

type RewrapStage = Extract<RewrapResult, { kind: 'failed' }>['stage']

export const REWRAP_STAGE_TEXTS: Readonly<Record<RewrapStage, () => string>> = {
    'created-overflow': () => texts().password.failed,
    verify: () => texts().password.failed,
    publish: () => texts().password.unsure,
    readback: () => texts().password.unsure,
}

/** `retry`: the current password is asked for again. */
export function rewrapText(result: RewrapResult): UnlockText {
    switch (result.kind) {
        case 'ok':
            return once(PRUNE_TEXTS[result.prune]())
        case 'unlock':
            return retryUnlockText(result.result)
        case 'newer':
            return { text: texts().password.newer, retry: true }
        case 'failed':
            return once(REWRAP_STAGE_TEXTS[result.stage]())
    }
}

// ---------------------------------------------------------------- forget, and the saved list

export function forgetPrompt(): PromptText {
    return {
        title: texts().forget.title,
        lines: [texts().forget.text],
        cancel: language.cancel,
        confirm: texts().forget.confirm,
        danger: true,
    }
}

type SavedList = Awaited<ReturnType<SyncFolderCommands['saveRemoved']>>

/** Null: nothing is said, since the person closed the dialog. */
export const SAVED_LIST_TEXTS: Readonly<Record<SavedList, (() => string) | null>> = {
    saved: () => texts().savedList.saved,
    empty: () => texts().savedList.empty,
    cancelled: null,
}

/** The text of a save that the command refused with `code`. */
export function savedListErrorText(code: string): string {
    if (code === 'app-data') {
        return texts().savedList.insideAppData
    }
    return code === 'folder-unsupported' ? texts().folder.desktopOnly : texts().savedList.failed
}
