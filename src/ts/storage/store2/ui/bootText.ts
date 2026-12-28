import { get } from 'svelte/store'
import { language, switchLanguage } from 'src/lang'
import { isLite } from 'src/ts/lite'
import { readSettingsShellStoredChoice } from 'src/ts/settingsShell/settingsShellStoredChoice'
import { parseStore2Key } from '../format'
import type { StagingLabel } from '../format/types'
import type { Staging } from '../owner'
import type { BlockedReason, Store2BootNotice } from '../bootActive'
import type { SkippedLegacyEntry } from '../legacy/lenient'
import type { IncompleteItem } from '../legacy/resolve'
import type { FlaggedItem } from '../leafFallback'
import type { ScreenOffers } from '../recovery'
import type { MissingCounts, PickProblem } from '../recoveryPick'
import type { CharacterPart, ChatPart } from '../treeBytes'

/**
 * The text and shape of every boot screen, as plain data. A screen is a model (title, paragraphs, lists of names,
 * buttons in DOM order, the button that takes initial focus) and, for a question, the answer each button stands for.
 * Builders read `language` when they are called, so the caller sets the language first; they hold no state.
 *
 * Invariants:
 *  - Every name from the user's data is a plain string that the component renders as a text node: nothing here joins
 *    names with a separator that a name could contain, and nothing is truncated.
 *  - The first button of a question is the one that writes nothing, and initial focus is never on a button that writes:
 *    where every button acts, focus is `null` and goes to the heading.
 *  - No copy promises what the next start will do.
 */

export interface BootButton {
    key: string
    label: string
}

export interface BootList {
    heading: string | null
    items: readonly string[]
}

export interface BootScreenModel {
    title: string
    paragraphs: readonly string[]
    lists: readonly BootList[]
    /** Diagnostic text kept apart from the explanation (English, as the code reports it). */
    details: string | null
    /** In DOM order, top to bottom. */
    buttons: readonly BootButton[]
    /** The key of the button that takes initial focus; `null` puts focus on the heading. */
    focus: string | null
    /** The saved versions the recovery screen lists, one button each in DOM order; absent on every other screen. */
    rows?: readonly BootButton[]
}

/** A screen that waits for one of its buttons; `answers` maps each button key to what the dispatch is told. */
export interface BootQuestion<T> {
    model: BootScreenModel
    answers: Readonly<Record<string, T>>
}

//#region language

export const BOOT_LANGUAGES = ['de', 'en', 'ko', 'cn', 'vi', 'zh-Hant', 'es', 'ja'] as const

export type BootLanguage = typeof BOOT_LANGUAGES[number]

/**
 * The interface language a boot screen uses before the database has chosen one: the browser's language, English when it
 * is not one the app has. Differs from the welcome screen, which sends every `zh-*` tag to English: Traditional Chinese
 * tags (`zh-TW`, `zh-HK`, `zh-Hant*`) map to `zh-Hant` and the other `zh*` tags to `cn`.
 */
export function bootLanguage(tag: string | undefined | null): BootLanguage {
    const parts = (tag ?? '').toLowerCase().split('-')
    const first = parts[0]
    if (first === 'zh') {
        return parts.slice(1).some((part) => part === 'tw' || part === 'hk' || part.startsWith('hant')) ? 'zh-Hant' : 'cn'
    }
    const known = BOOT_LANGUAGES.find((candidate) => candidate === first)
    return known ?? 'en'
}

/**
 * Applies the boot-screen language (`bootLanguage` of the tag) and resolves once its table is in place; a failed chunk
 * leaves English. The boot screens and the early reattach card both use this one function, so they share a language. The
 * tag is the browser's language by default.
 */
export function applyBootScreenLanguage(tag: string | undefined | null = typeof navigator === 'undefined' ? null : navigator.language): Promise<void> {
    return switchLanguage(bootLanguage(tag))
}

//#endregion

//#region names

/** A name the person gave, or the id with "(name unavailable)" when there is none to show. */
export function displayName(name: string | undefined | null, id: string | undefined | null): string {
    if (typeof name === 'string' && name.trim() !== '') {
        return name
    }
    const unavailable = language.store2Boot.nameUnavailable
    return typeof id === 'string' && id !== '' ? `${id} ${unavailable}` : unavailable
}

/** The local date and time of a time given in milliseconds. */
export function formatTime(milliseconds: number): string {
    return new Date(milliseconds).toLocaleString()
}

/** A numbered backup is named by its time in units of a tenth of a second. */
export function backupDate(backup: number): string {
    return formatTime(backup * 100)
}

//#endregion

//#region lists

/** A skipped block that is not a character is named by what it holds, never by its internal name; an unknown kind gets the generic label. */
function skippedKindLabel(kind: SkippedLegacyEntry['kind']): string {
    const text = language.store2Boot
    switch (kind) {
        case 'presets':
            return text.skippedPresets
        case 'modules':
            return text.skippedModules
        case 'loadouts':
            return text.skippedLoadouts
        case 'plugins':
            return text.skippedPlugins
        case 'pluginStorage':
            return text.skippedPluginStorage
        case 'chats':
            return text.skippedChats
        case 'ignored':
            return text.skippedConfig
        default:
            return text.skippedOther
    }
}

export function skippedList(skipped: readonly SkippedLegacyEntry[]): BootList {
    return {
        heading: language.store2Boot.withoutListHeading,
        items: skipped.map((entry) => entry.kind === 'character' ? displayName(null, entry.name) : skippedKindLabel(entry.kind)),
    }
}

function incompleteReasonText(reason: IncompleteItem['reason']): string {
    const text = language.store2Boot
    switch (reason) {
        case 'missing':
            return text.reasonMissing
        case 'unparsable':
            return text.reasonUnreadable
        case 'shape':
        case 'mismatch':
        case 'invalid':
            return text.reasonDamaged
        case 'collision':
            return text.reasonCollision
    }
}

export function incompleteList(items: readonly IncompleteItem[]): BootList {
    const text = language.store2Boot
    return {
        heading: text.incompleteListHeading,
        items: items.map((item) => {
            switch (item.kind) {
                case 'character':
                    return text.incompleteCharacterLine(displayName(item.name, item.chaId), incompleteReasonText(item.reason))
                case 'chat':
                    return text.incompleteChatLine(displayName(item.name, item.chaId), item.chatIndex + 1, incompleteReasonText(item.reason))
                case 'plugin':
                    return text.incompletePluginLine(item.slotKey, incompleteReasonText(item.reason))
            }
        }),
    }
}

type FlaggedState = FlaggedItem['why']

function flaggedStateText(states: ReadonlySet<FlaggedState>): string {
    const text = language.store2Boot
    if (states.size > 1) {
        return text.flaggedBoth
    }
    return states.has('damaged') ? text.flaggedDamaged : text.flaggedMissing
}

function flaggedPartName(part: CharacterPart): string {
    const text = language.store2Boot
    switch (part) {
        case 'core':
            return text.flaggedPartCore
        case 'lore':
            return text.flaggedPartLore
        case 'scripts':
            return text.flaggedPartScripts
        case 'al':
            return text.flaggedPartAl
        case 'il':
            return text.flaggedPartIl
    }
}

/** A chat id that starts with `~` is a position (`~<index>`, zero-based); any other is the chat's own id. */
function flaggedChatLabel(chatId: string): string {
    const text = language.store2Boot
    if (chatId.startsWith('~')) {
        const position = /^~(\d+)/.exec(chatId)
        if (position !== null) {
            return text.flaggedChatPosition(Number(position[1]) + 1)
        }
    }
    return text.flaggedChatId(chatId)
}

interface FlaggedGroup {
    name: string
    parts: Map<CharacterPart, Set<FlaggedState>>
    chats: Map<string, { count: number, states: Set<FlaggedState>, parts: Map<ChatPart, Set<FlaggedState>> }>
}

/**
 * The rows of one chat. The conversation is stated intact only when every flag of the chat is on its alternative replies or
 * on their memory; the two then have a row each, with their own state. A flag on the chat core or a message chunk gives the
 * one plain row for all of the chat's parts.
 */
function chatLines(chatId: string, row: { count: number, states: Set<FlaggedState>, parts: Map<ChatPart, Set<FlaggedState>> }): string[] {
    const text = language.store2Boot
    const label = flaggedChatLabel(chatId)
    if (row.parts.has('core') || row.parts.has('chunk')) {
        return [text.flaggedChatLine(label, flaggedStateText(row.states), row.count)]
    }
    const alt = row.parts.get('alt')
    const memory = row.parts.get('altMemory')
    return [
        ...(alt === undefined ? [] : [text.flaggedChatAltLine(label, flaggedStateText(alt))]),
        ...(memory === undefined ? [] : [text.flaggedChatAltMemoryLine(label, flaggedStateText(memory))]),
    ]
}

/** The damaged or missing parts, one list per character: its own parts by name, then its chats, several parts of one chat as the rows of `chatLines`. */
export function flaggedLists(items: readonly FlaggedItem[]): BootList[] {
    const groups = new Map<string, FlaggedGroup>()
    // A task preset belongs to no character and has no readable name: it is named by its position in the saved list.
    const taskPresets = new Map<number, Set<FlaggedState>>()
    // A workspace file belongs to no character: it is named by its workspace's name (its id when the flag has none) and its path.
    const workspaceFiles = new Map<string, { name: string, files: Map<string, Set<FlaggedState>> }>()
    for (const item of items) {
        if (item.kind === 'workspace-file') {
            const group = workspaceFiles.get(item.wsId) ?? { name: item.wsName ?? item.wsId, files: new Map<string, Set<FlaggedState>>() }
            const states = group.files.get(item.path) ?? new Set<FlaggedState>()
            states.add(item.why)
            group.files.set(item.path, states)
            workspaceFiles.set(item.wsId, group)
            continue
        }
        if (item.kind === 'task-preset') {
            const states = taskPresets.get(item.position) ?? new Set<FlaggedState>()
            states.add(item.why)
            taskPresets.set(item.position, states)
            continue
        }
        let group = groups.get(item.chaId)
        if (group === undefined) {
            group = { name: item.name, parts: new Map(), chats: new Map() }
            groups.set(item.chaId, group)
        } else if (group.name.trim() === '') {
            group.name = item.name
        }
        if (item.kind === 'character-part') {
            const states = group.parts.get(item.part) ?? new Set<FlaggedState>()
            states.add(item.why)
            group.parts.set(item.part, states)
        } else {
            const row = group.chats.get(item.chatId) ?? { count: 0, states: new Set<FlaggedState>(), parts: new Map<ChatPart, Set<FlaggedState>>() }
            row.count += 1
            row.states.add(item.why)
            const partStates = row.parts.get(item.part) ?? new Set<FlaggedState>()
            partStates.add(item.why)
            row.parts.set(item.part, partStates)
            group.chats.set(item.chatId, row)
        }
    }
    const text = language.store2Boot
    const lists: BootList[] = [...groups].map(([chaId, group]) => ({
        heading: displayName(group.name, chaId),
        items: [
            ...[...group.parts].map(([part, states]) => text.flaggedPartLine(flaggedPartName(part), flaggedStateText(states))),
            ...[...group.chats].flatMap(([chatId, row]) => chatLines(chatId, row)),
        ],
    }))
    if (taskPresets.size > 0) {
        lists.push({
            heading: text.flaggedTaskPresetsHeading,
            items: [...taskPresets].map(([position, states]) => text.flaggedTaskPresetLine(position + 1, flaggedStateText(states))),
        })
    }
    for (const { name, files } of workspaceFiles.values()) {
        lists.push({
            heading: text.flaggedWorkspaceHeading(name),
            items: [...files].map(([path, states]) => text.flaggedWorkspaceFileLine(path, flaggedStateText(states))),
        })
    }
    return lists
}

//#endregion

//#region questions

function reloadButton(): BootButton {
    return { key: 'reload', label: language.store2Boot.reload }
}

export function confirmConvertScreen(): BootQuestion<boolean> {
    const text = language.store2Boot
    return {
        model: {
            title: text.convertTitle,
            paragraphs: [text.convertBody, text.convertMemoryNote],
            lists: [],
            details: null,
            buttons: [{ key: 'convertNo', label: text.convertNo }, { key: 'convertYes', label: text.convertYes }],
            focus: 'convertNo',
        },
        answers: { convertNo: false, convertYes: true },
    }
}

/** The import button exists only when the page has a way to act on it; both remaining buttons act, so focus goes to the heading. */
export function declinedScreen(importAvailable: boolean): BootQuestion<'convert' | 'import'> {
    const text = language.store2Boot
    const buttons: BootButton[] = [{ key: 'declinedConvert', label: text.declinedConvert }]
    const answers: Record<string, 'convert' | 'import'> = { declinedConvert: 'convert' }
    if (importAvailable) {
        buttons.push({ key: 'declinedImport', label: text.declinedImport })
        answers.declinedImport = 'import'
    }
    return {
        model: { title: text.declinedTitle, paragraphs: [importAvailable ? text.declinedBodyWithImport : text.declinedBody], lists: [], details: null, buttons, focus: null },
        answers,
    }
}

export function confirmFromBackupScreen(backup: number): BootQuestion<'convert' | 'decline'> {
    const text = language.store2Boot
    return {
        model: {
            title: text.fromBackupTitle,
            paragraphs: [text.fromBackupBody(backupDate(backup))],
            lists: [],
            details: null,
            buttons: [{ key: 'fromBackupNo', label: text.fromBackupNo }, { key: 'fromBackupYes', label: text.fromBackupYes }],
            focus: 'fromBackupNo',
        },
        answers: { fromBackupNo: 'decline', fromBackupYes: 'convert' },
    }
}

export function confirmConvertWithoutScreen(skipped: readonly SkippedLegacyEntry[]): BootQuestion<'convert' | 'decline'> {
    const text = language.store2Boot
    return {
        model: {
            title: text.withoutTitle,
            paragraphs: skipped.length > 0 ? [text.withoutBody] : [text.withoutBody, text.withoutNothingNamed],
            lists: skipped.length > 0 ? [skippedList(skipped)] : [],
            details: null,
            buttons: [{ key: 'withoutNo', label: text.withoutNo }, { key: 'withoutYes', label: text.withoutYes }],
            focus: 'withoutNo',
        },
        answers: { withoutNo: 'decline', withoutYes: 'convert' },
    }
}

export function confirmIncompleteScreen(items: readonly IncompleteItem[]): BootQuestion<boolean> {
    const text = language.store2Boot
    return {
        model: {
            title: text.incompleteTitle,
            paragraphs: [text.incompleteBody],
            lists: [incompleteList(items)],
            details: null,
            buttons: [{ key: 'incompleteNo', label: text.incompleteNo }, { key: 'incompleteYes', label: text.incompleteYes }],
            focus: 'incompleteNo',
        },
        answers: { incompleteNo: false, incompleteYes: true },
    }
}

export function confirmFlaggedOpenScreen(items: readonly FlaggedItem[]): BootQuestion<'continue' | 'decline' | 'earlier'> {
    const text = language.store2Boot
    return {
        model: {
            title: text.flaggedTitle,
            paragraphs: [text.flaggedBody, text.flaggedSync, text.flaggedListHeading],
            lists: flaggedLists(items),
            details: null,
            buttons: [
                { key: 'flaggedDecline', label: text.flaggedDecline },
                { key: 'flaggedContinue', label: text.flaggedContinue },
                { key: 'flaggedEarlier', label: text.flaggedEarlier },
            ],
            focus: 'flaggedDecline',
        },
        answers: { flaggedDecline: 'decline', flaggedContinue: 'continue', flaggedEarlier: 'earlier' },
    }
}

function operationText(label: StagingLabel): string {
    const text = language.store2Boot
    switch (label) {
        case 'convert':
            return text.foreignOpConvert
        case 'seed':
            return text.foreignOpSeed
        case 'import':
            return text.foreignOpImport
        case 'restore':
            return text.foreignOpRestore
        case 'recovery':
            return text.foreignOpRecovery
        case 'bulk':
            return text.foreignOpBulk
    }
}

export function foreignMarkerScreen(marker: Staging): BootQuestion<'wait' | 'clear'> {
    const text = language.store2Boot
    return {
        model: {
            title: text.foreignTitle,
            paragraphs: [text.foreignBody(operationText(marker.label), formatTime(marker.startedAt))],
            lists: [],
            details: null,
            buttons: [{ key: 'foreignWait', label: text.foreignWait }, { key: 'foreignClear', label: text.foreignClear }],
            focus: 'foreignWait',
        },
        answers: { foreignWait: 'wait', foreignClear: 'clear' },
    }
}

//#endregion

//#region terminal screens

/** A screen the page stays on: the one button reloads, and it writes nothing. */
function terminal(title: string, paragraphs: readonly string[], details: string | null, focus: 'reload' | null): BootScreenModel {
    return { title, paragraphs, lists: [], details, buttons: [reloadButton()], focus }
}

export function stoppedScreen(): BootScreenModel {
    const text = language.store2Boot
    return terminal(text.stoppedTitle, [text.stoppedBody], null, 'reload')
}

/**
 * No main file but numbered backups (MC-299 3). Both buttons act, so focus goes to the heading. The text never claims
 * that a main file existed.
 */
export function offerScreen(backups: readonly number[]): BootQuestion<'restore-newest' | 'import'> {
    const text = language.store2Boot
    const newest = backups.length > 0 ? Math.max(...backups) : 0
    return {
        model: {
            title: text.offerTitle,
            paragraphs: [text.offerBody(backups.length, backupDate(newest))],
            lists: [],
            details: null,
            buttons: [{ key: 'offerRestoreNewest', label: text.offerRestoreNewest(backupDate(newest)) }, { key: 'offerImport', label: text.offerImport }],
            focus: null,
        },
        answers: { offerRestoreNewest: 'restore-newest', offerImport: 'import' },
    }
}

export function tooNewScreen(): BootScreenModel {
    const text = language.store2Boot
    return terminal(text.tooNewTitle, [text.tooNewBody], null, 'reload')
}

type BlockedKind = 'read' | 'unwritable' | 'refused' | 'markerFailed' | 'exhausted' | 'standing' | 'install'

/**
 * What each reason says and whether the reason itself implies that nothing was written. "Nothing was changed" is added
 * only when both hold: the reason is a before-write one (a reason that leaves a marker or staged units standing never
 * is) and the boot does not report `mayHaveWritten` (any write this boot made through the dispatch sets it, an install included; the session's own owner-id store and
 * same-bytes re-flush change no data and are not counted).
 * A new reason without an entry fails the type check.
 */
export const BLOCKED_TABLE: Readonly<Record<BlockedReason, { kind: BlockedKind, beforeWrite: boolean }>> = {
    'no-backend': { kind: 'read', beforeWrite: true },
    'commit-key-unreadable': { kind: 'read', beforeWrite: true },
    'commit-unreadable': { kind: 'read', beforeWrite: true },
    'tree-unreadable': { kind: 'read', beforeWrite: true },
    'main-file-unknown': { kind: 'read', beforeWrite: true },
    'backups-unlistable': { kind: 'read', beforeWrite: true },
    'store2-profile-unwritable': { kind: 'unwritable', beforeWrite: true },
    'no-profile-unwritable': { kind: 'unwritable', beforeWrite: true },
    'first-life-refused': { kind: 'refused', beforeWrite: true },
    'assemble-failed': { kind: 'read', beforeWrite: true },
    'convert-read-failed': { kind: 'read', beforeWrite: true },
    'convert-main-unreadable': { kind: 'read', beforeWrite: true },
    'convert-lenient-failed': { kind: 'read', beforeWrite: true },
    'presence-unknown': { kind: 'read', beforeWrite: true },
    'marker-failed': { kind: 'markerFailed', beforeWrite: true },
    'reclassify-exhausted': { kind: 'exhausted', beforeWrite: false },
    'own-marker-not-cleared': { kind: 'standing', beforeWrite: false },
    'foreign-marker-unreadable': { kind: 'standing', beforeWrite: false },
    'foreign-clear-failed': { kind: 'standing', beforeWrite: false },
    'install-unknown': { kind: 'install', beforeWrite: false },
    'install-invalid': { kind: 'install', beforeWrite: false },
    'install-failed': { kind: 'install', beforeWrite: false },
    'install-upload-failed': { kind: 'install', beforeWrite: false },
    'runner-refused': { kind: 'refused', beforeWrite: true },
}

function blockedKindText(kind: BlockedKind): string {
    const text = language.store2Boot
    switch (kind) {
        case 'read':
            return text.blockedRead
        case 'unwritable':
            return text.blockedUnwritable
        case 'refused':
            return text.blockedRefused
        case 'markerFailed':
            return text.blockedMarkerFailed
        case 'exhausted':
            return text.blockedExhausted
        case 'standing':
            return text.blockedStanding
        case 'install':
            return text.blockedInstall
    }
}

export function blockedScreen(blocked: { reason: BlockedReason, detail: string, mayHaveWritten: boolean }): BootScreenModel {
    const text = language.store2Boot
    const entry = BLOCKED_TABLE[blocked.reason]
    const paragraphs = entry.beforeWrite && !blocked.mayHaveWritten ? [blockedKindText(entry.kind), text.blockedNothingChanged] : [blockedKindText(entry.kind)]
    return terminal(text.blockedTitle, paragraphs, `${text.blockedDetailsHeading}: ${blocked.reason}: ${blocked.detail}`, 'reload')
}

//#endregion

//#region recovery

/** The button key of a saved version row is this prefix and the version's store key. */
const PICK_PREFIX = 'pick:'

export function pickButtonKey(manifestKey: string): string {
    return PICK_PREFIX + manifestKey
}

/** The store key a saved-version button stands for, or null for any other button. */
export function pickedManifestKey(buttonKey: string): string | null {
    return buttonKey.startsWith(PICK_PREFIX) ? buttonKey.slice(PICK_PREFIX.length) : null
}

/** The time digits of a manifest key are whole seconds; a key of no known form has no date. */
function savedDate(manifestKey: string): string | null {
    const shape = parseStore2Key(manifestKey)
    return shape !== null && (shape.shape === 'manifest' || shape.shape === 'staged-manifest') ? formatTime(shape.seconds * 1000) : null
}

function savedLabel(manifestKey: string): string {
    const text = language.store2Boot
    const date = savedDate(manifestKey)
    return date === null ? text.recoverySavedUnknownTime : text.recoverySavedLine(date)
}

export interface RecoveryOffersInput {
    /** The saved versions listed so far, newest first. */
    shown: readonly string[]
    /** Whether older ones remain behind "Show older versions". */
    hasOlder: boolean
    /** The English detail when listing the saved versions failed; null when it did not. */
    listFailed: string | null
    /** `restoreNewest` and `import` are absent (no button) for a caller that offers neither. */
    offers: Pick<ScreenOffers, 'convert' | 'freshStart'> & Partial<Pick<ScreenOffers, 'restoreNewest' | 'import'>>
}

/** The recovery screen proper. Every button only opens a confirmation, so focus goes to the heading. */
export function recoveryOffersScreen(input: RecoveryOffersInput): BootScreenModel {
    const text = language.store2Boot
    const paragraphs = [text.recoveryBody]
    if (input.listFailed !== null) {
        paragraphs.push(text.recoveryListFailed)
    } else if (input.shown.length === 0) {
        paragraphs.push(text.recoveryNoCandidates)
    }
    const buttons: BootButton[] = []
    if (input.hasOlder) {
        buttons.push({ key: 'recoveryShowOlder', label: text.recoveryShowOlder })
    }
    if (input.offers.restoreNewest) {
        buttons.push({ key: 'recoveryRestoreOffer', label: text.recoveryRestoreOffer })
    } else if (input.offers.convert) {
        buttons.push({ key: 'recoveryConvertOffer', label: text.recoveryConvertOffer })
    }
    if (input.offers.import) {
        buttons.push({ key: 'recoveryImportOffer', label: text.recoveryImportOffer })
    }
    if (input.offers.freshStart) {
        buttons.push({ key: 'recoveryFreshOffer', label: text.recoveryFreshOffer })
    }
    return {
        title: text.recoveryTitle,
        paragraphs,
        lists: [],
        details: input.listFailed,
        buttons,
        focus: null,
        rows: input.shown.map((key) => ({ key: pickButtonKey(key), label: savedLabel(key) })),
    }
}

/** A confirmation: Cancel first and focused (it writes nothing), the action second. */
function recoveryConfirm(title: string, paragraphs: readonly string[], goKey: string, goLabel: string): BootQuestion<boolean> {
    const text = language.store2Boot
    return {
        model: {
            title,
            paragraphs,
            lists: [],
            details: null,
            buttons: [{ key: 'recoveryCancel', label: text.recoveryCancel }, { key: goKey, label: goLabel }],
            focus: 'recoveryCancel',
        },
        answers: { recoveryCancel: false, [goKey]: true },
    }
}

/** Asked before the first pick writes anything, and while this screen holds no marker of its own. */
export function recoveryPickScreen(manifestKey: string): BootQuestion<boolean> {
    const text = language.store2Boot
    const title = text.recoveryPickTitle(savedDate(manifestKey) ?? text.recoverySavedUnknownTime)
    return recoveryConfirm(title, [text.recoveryPickBody], 'recoveryPickGo', text.recoveryPickGo)
}

/** The wait for a pick: no answer writes. Skip is there from the first frame, and there is no Cancel, which would drop the marker the pick writes. */
export function recoveryCheckingScreen(): BootScreenModel {
    const text = language.store2Boot
    return {
        title: text.recoveryCheckingTitle,
        paragraphs: [text.recoveryChecking],
        lists: [],
        details: null,
        buttons: [{ key: 'recoveryCheckSkip', label: text.recoveryCheckSkip }],
        focus: null,
    }
}

/**
 * The confirmation before the install. An unchecked result has no number to show, so it is never rendered as one; the
 * lists that could not be checked are named whether or not the counts exist.
 */
export function recoveryInstallScreen(counts: MissingCounts, cause: 'skipped' | 'list-failed' | null): BootQuestion<boolean> {
    const text = language.store2Boot
    const paragraphs: string[] = [text.recoveryInstallBody]
    if (counts.checked) {
        paragraphs.push(text.recoveryMissingImages(counts.missingImages), text.recoveryMissingInlays(counts.missingInlays))
    } else {
        paragraphs.push(cause === 'skipped' ? text.recoveryCountsSkipped : text.recoveryCountsUnchecked)
    }
    if (counts.unknownLists > 0) {
        paragraphs.push(text.recoveryUnknownLists(counts.unknownLists))
        if (counts.checked) {
            paragraphs.push(text.recoveryCountsPartial)
        }
    }
    return recoveryConfirm(text.recoveryInstallTitle, paragraphs, 'recoveryInstallGo', text.recoveryInstallGo)
}

/** Asked before the restore of the newest backup writes anything. The body claims no missing main file unless the page said so: an unknown answer gets the neutral body. */
export function recoveryRestoreScreen(newest: number, mainFile: boolean | null): BootQuestion<boolean> {
    const text = language.store2Boot
    const body = mainFile === null ? text.recoveryRestoreBodyUnknown : text.recoveryRestoreBody
    return recoveryConfirm(text.recoveryRestoreTitle(backupDate(newest)), [body], 'recoveryRestoreGo', text.recoveryRestoreGo)
}

/** Asked inside the restore, before anything is written, when the newest backup cannot be read: names both dates. Declining writes nothing. */
export function recoveryOlderBackupScreen(newest: number, used: number): BootQuestion<boolean> {
    const text = language.store2Boot
    return recoveryConfirm(text.recoveryOlderTitle(backupDate(used)), [text.recoveryOlderBody(backupDate(newest), backupDate(used))], 'recoveryOlderGo', text.recoveryOlderGo)
}

export function recoveryFreshScreen(): BootQuestion<boolean> {
    const text = language.store2Boot
    return recoveryConfirm(text.recoveryFreshTitle, [text.recoveryFreshBody], 'recoveryFreshGo', text.recoveryFreshGo)
}

/** A convert or a seed that is running: nothing to press. */
export function recoveryWorkingScreen(): BootScreenModel {
    const text = language.store2Boot
    return { title: text.recoveryWorkingTitle, paragraphs: [text.working], lists: [], details: null, buttons: [], focus: null }
}

export function recoveryInstalledScreen(): BootScreenModel {
    const text = language.store2Boot
    return { title: text.recoveryInstalledTitle, paragraphs: [text.recoveryInstalledBody], lists: [], details: null, buttons: [], focus: null }
}

/** The screen stops writing and asks for a reload: another writer may have changed the profile, or the key moved under a write that did not land. */
export function recoveryChangedScreen(): BootScreenModel {
    const text = language.store2Boot
    return terminal(text.recoveryStoppedTitle, [text.recoveryChanged], null, 'reload')
}

/** Makes no claim that nothing was written: a marker may have landed. The English message goes under Details. */
export function recoveryUnexpectedScreen(message: string): BootScreenModel {
    const text = language.store2Boot
    return terminal(text.recoveryStoppedTitle, [text.recoveryUnexpected], `${text.blockedDetailsHeading}: ${message}`, 'reload')
}

/** The person chose to wait for another operation. An earlier step on this screen may have written, so no claim that nothing changed. */
export function recoveryWaitScreen(): BootScreenModel {
    const text = language.store2Boot
    return terminal(text.recoveryStoppedTitle, [text.recoveryWaitBody], null, 'reload')
}

/** Data from a newer version. An earlier step on this screen may have written, so no claim that nothing changed. */
export function recoveryTooNewScreen(): BootScreenModel {
    const text = language.store2Boot
    return terminal(text.tooNewTitle, [text.recoveryTooNewBody], null, 'reload')
}

export function recoveryUnconfirmedScreen(): BootScreenModel {
    const text = language.store2Boot
    return terminal(text.recoveryStoppedTitle, [text.recoveryUnknown], null, 'reload')
}

/** A problem the person can act on, with what the step left behind named in its text. */
export type RecoveryNotice =
    | { kind: 'fence-not-durable' }
    | { kind: 'fence-failed' }
    | { kind: 'exit-failed' }
    | { kind: 'not-offered', reason: 'listing-failed' | 'fence-unreadable', detail: string }
    | { kind: 'install-failed', detail: string }
    | { kind: 'problem', problem: PickProblem, markerStands: boolean }

function problemText(problem: PickProblem): string {
    const text = language.store2Boot
    switch (problem.kind) {
        case 'missing':
            return text.recoveryProblemMissing
        case 'damaged':
            return text.recoveryProblemDamaged
        case 'too-new':
            return text.recoveryProblemTooNew
        case 'unreadable':
            return text.recoveryProblemUnreadable
    }
}

const PROBLEM_KEYS_SHOWN = 20

/** English diagnostic text for a problem: internal store keys, never user data. */
function problemDetails(problem: PickProblem): string {
    switch (problem.kind) {
        case 'missing': {
            const more = problem.keys.length - PROBLEM_KEYS_SHOWN
            return `${problem.keys.slice(0, PROBLEM_KEYS_SHOWN).join(', ')}${more > 0 ? ` and ${more} more` : ''}`
        }
        case 'damaged':
        case 'too-new':
            return `${problem.key}: ${problem.reason}`
        case 'unreadable':
            return problem.cause.message
    }
}

/**
 * A screen that ends in "Back" (nothing more to do) or, where a retry is safe, "Back" and "Try again". Back is first and
 * takes focus: it writes nothing.
 */
export function recoveryNoticeScreen(notice: RecoveryNotice): BootQuestion<'back' | 'retry'> {
    const text = language.store2Boot
    const back: BootButton = { key: 'recoveryBack', label: text.recoveryBack }
    const retry: BootButton = { key: 'recoveryRetry', label: text.recoveryRetry }
    const answers: Record<string, 'back' | 'retry'> = { recoveryBack: 'back', recoveryRetry: 'retry' }
    const screen = (title: string, paragraphs: readonly string[], details: string | null, retryable: boolean): BootQuestion<'back' | 'retry'> => ({
        model: { title, paragraphs, lists: [], details, buttons: retryable ? [back, retry] : [back], focus: 'recoveryBack' },
        answers,
    })
    switch (notice.kind) {
        case 'fence-not-durable':
            return screen(text.recoveryResultTitle, [text.recoveryFenceNotDurable], null, true)
        case 'fence-failed':
            return screen(text.recoveryResultTitle, [text.recoveryFenceFailed], null, true)
        case 'exit-failed':
            return screen(text.recoveryResultTitle, [text.recoveryExitFailed], null, true)
        case 'not-offered':
            return screen(
                text.recoveryResultTitle,
                [notice.reason === 'listing-failed' ? text.recoveryNotOfferedListing : text.recoveryNotOfferedFence],
                `${text.blockedDetailsHeading}: ${notice.detail}`,
                false,
            )
        case 'install-failed':
            return screen(text.recoveryResultTitle, [text.recoveryInstallFailed, text.recoveryStaysInRecovery], `${text.blockedDetailsHeading}: ${notice.detail}`, true)
        case 'problem':
            return screen(
                text.recoveryProblemTitle,
                notice.markerStands ? [problemText(notice.problem), text.recoveryStaysInRecovery] : [problemText(notice.problem)],
                `${text.blockedDetailsHeading}: ${problemDetails(notice.problem)}`,
                false,
            )
    }
}

/** Whether a blocked reason implies that nothing was written: the test of the conversion and seed result handler. */
export function blockedBeforeWrite(reason: BlockedReason): boolean {
    return BLOCKED_TABLE[reason].beforeWrite
}

/**
 * A conversion or seed that stopped before any write of its own: the reason, and that this step wrote nothing. The shared
 * "Nothing was changed" is not used, because an earlier pick on the same screen may have written its marker.
 */
export function recoveryBlockedBeforeWriteScreen(blocked: { reason: BlockedReason, detail: string }): BootQuestion<'back'> {
    const text = language.store2Boot
    return {
        model: {
            title: text.blockedTitle,
            paragraphs: [blockedKindText(BLOCKED_TABLE[blocked.reason].kind), text.recoveryStepNothingWritten],
            lists: [],
            details: `${text.blockedDetailsHeading}: ${blocked.reason}: ${blocked.detail}`,
            buttons: [{ key: 'recoveryBack', label: text.recoveryOk }],
            focus: 'recoveryBack',
        },
        answers: { recoveryBack: 'back' },
    }
}

//#endregion

//#region notices

/**
 * The page that holds the cold-storage switch: the Data page on a device that chose the new Settings screen, the
 * Advanced page otherwise. Lite is read as the build constant it is. The Beta Mobile GUI fallback to the legacy
 * screen is not: it is a runtime store the boot cannot reach, so a stored choice there still names the Data page.
 */
function archiveSwitchPageLabel(): string {
    return readSettingsShellStoredChoice() && !get(isLite) ? language.settingsShellPageData : language.advancedSettings
}

/**
 * The text of a notice the page posts once the database (and so its language) is installed. `too-new` is shown at once as
 * a terminal screen, never as a notice; it has no text here.
 */
export function noticeText(notice: Store2BootNotice): string | null {
    const text = language.store2Boot
    switch (notice.name) {
        case 'seeded':
            return text.noticeSeeded
        case 'cleanup-blocked':
            return text.noticeCleanupBlocked
        case 'reflush-failed':
            return text.noticeReflushFailed
        case 'flush-unconfirmed':
            return text.noticeFlushUnconfirmed
        case 'converted-from-backup':
            return text.noticeConvertedFromBackup(backupDate(notice.backup))
        case 'restored-from-backup':
            return notice.backup === notice.newest
                ? text.noticeRestoredFromBackup(backupDate(notice.backup))
                : text.noticeRestoredFromOlderBackup(backupDate(notice.backup), backupDate(notice.newest))
        case 'server-capability':
            return text.noticeServerCapability
        case 'backend-unavailable':
            return text.noticeBackendUnavailable
        case 'archive-enabled':
            // The text the retired boot archive pass showed when it turned the setting on.
            return language.archiveCharactersNotice(language.settings, archiveSwitchPageLabel(), language.coldStorage)
        case 'too-new':
            return null
    }
}

//#endregion
