import { language } from '../../lang'
import { formatDecimalSize } from '../../lang/formatByteLimit'
import { appDateFormat } from '../appIntl.svelte'
import type { SideSectionId } from '../drive/rtb/entryNames'
import type { OmittedCount, OmittedKind } from '../drive/sync/snapshotRoot'
import type {
    CharacterDiff, DiffChange, StoreChoice, SyncAsk, SyncCase, SyncDiff, TipChoice,
} from '../drive/sync/syncAsk'
import type { NotOpened } from '../drive/sync/syncKeys'
import type {
    InitBeginState, InitCommitState, PullItem, RetentionStop, SweepStop, SyncFolderState,
} from '../drive/sync/syncNative'
import type { SyncDid, SyncStop, SyncStopCode } from '../drive/sync/syncRun'
import {
    optionsFor, type AskOption, type FinishOption, type StorePick, type UseOption,
} from './answers'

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
    | 'arriving' | 'damaged' | 'tooMany' | 'declined' | 'replace' | 'restart' | 'canceled'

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
}

export type StopAction = 'ok' | 'choose-folder' | 'restart'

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
    changed: () => ok(texts().stop.changed),
    busy: () => ok(texts().stop.busy),
    newer: () => ok(texts().stop.newer),
    twice: () => ok(texts().stop.twice),
    other: () => ok(texts().stop.otherFolder),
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

export type PickFlag = 'driveRoot' | 'overlap' | 'pageReach'

export const PICK_WARNINGS: Readonly<Record<PickFlag, () => string>> = {
    driveRoot: () => texts().folder.driveRoot,
    overlap: () => texts().folder.overlap,
    pageReach: () => texts().folder.pageReach,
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

function clockText(sweep: Sweep, formats: Formats): string {
    const by = 'by' in sweep ? sweep.by : null
    if (by === null) {
        return texts().sweep.clockUnknown
    }
    const device = named(by.device)
    const time = formats.time(by.createdAt)
    return device === null ? texts().sweep.clockUnnamed(time) : texts().sweep.clock(device, time)
}

function incompleteText(sweep: Sweep, ownGap: boolean, formats: Formats): string {
    if (ownGap) {
        return texts().sweep.ownGap
    }
    const gap = 'gaps' in sweep ? sweep.gaps[0] : undefined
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
    clock: (sweep, _ownGap, formats) => clockText(sweep, formats),
    incomplete: incompleteText,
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
        if (stop !== null && Object.hasOwn(SWEEP_TEXTS, stop)) {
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

/** The sync whose data a pull brought in, as the question it was answered from showed it; null when it cannot be told. */
export interface PulledFrom {
    readonly device: string | null
    readonly createdAt: number | null
}

export interface ResultContext {
    readonly from: PulledFrom | null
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
    const device = named(context.from?.device)
    const createdAt = timed(context.from?.createdAt)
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
function omittedLines(did: SyncDid, context: ResultContext): string[] {
    const result = texts().result
    const lines: string[] = []
    const device = named(context.from?.device) ?? named(did.notice?.device)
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
    lines.push(...omittedLines(did, context))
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

export function unsavedPrompt(): PromptText {
    return {
        title: texts().dialog.unsavedTitle,
        lines: [texts().dialog.unsavedText],
        cancel: language.cancel,
        confirm: texts().dialog.discard,
        danger: true,
    }
}
