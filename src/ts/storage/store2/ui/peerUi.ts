import { language } from 'src/lang'
import { alertClear, alertMd, alertSelect, alertToast, alertWait, waitAlert, type alertData, type PeerConflictRowView } from 'src/ts/alert'
import { askPrompt } from 'src/ts/alertPrompts'
import { escapeActionFor } from 'src/ts/alertEscape'
import { alertStore } from 'src/ts/stores.svelte'
import { get } from 'svelte/store'
import { Store2CommitRefusedError, Store2NotFlushedError, type ParkCheck, type PeerLiveState, type PeerOffer, type PeerParkPrompt, type Store2PeerHandler } from '../saveLoop'
import { CodecInputError, StubRefusedError } from '../codec'
import type { ConflictChoice, ConflictLabel, ConflictRecord } from '../fastForward'
import type { WorkspaceSettingsPart } from '../fastForward/records'
import type { Staging } from '../owner'
import { foreignMarkerScreen } from './bootText'
import type { SaveFailureClass, SaveFailureNotice } from '../saveFailure'
import { isServerUnreachable } from '../serverUnreachable'

/**
 * The in-session prompts of a page parked on a commit it did not make, and the wording of a failing save.
 *
 * Invariants:
 *  - A prompt never covers an alert that Escape closes (an error, a notice, a viewer): `decide` and `parkedClean`
 *    first wait for `acknowledged()`, because a prompt asked while such an alert is up replaces it on screen. The
 *    last check happens in the same synchronous step that asks, so nothing can be posted between them. A wait alert,
 *    a progress bar and a toast never hold a prompt.
 *  - The answer index maps over the offers that were displayed, never over `prompt.offers`: an offer left out of the
 *    buttons must not shift the others.
 *  - `parkedClean` is a closable prompt: only the Reload button reloads, and only when the live state read at the press
 *    allows it. Any other answer, Reload on a page that is no longer parked and Reload on a tab that has become dirty
 *    leave the page as it is. After the press the loop checks every resident character while a wait alert with Cancel is
 *    up (cleared by identity on every exit); the page is read again after the loop's answer, so a mark that arrived
 *    during the check never reloads. A tab with typed text gets the wording that says a reload discards it; text that appeared
 *    after a prompt without that wording was shown makes Reload ask again with it, never reload.
 *  - 'export-first' is shown only when the page can export; without the seam an unsaved tab has Reload (and Save mine
 *    where it is offered).
 *  - Technical text of a failed save goes to the alert's sub-message, never into the sentence the person reads.
 *  - The Node wording names a restore route only when a file exists or the export button is shown, names a file only
 *    after a saved automatic export, and never says an automatic export is saved: the stream closing is not a finished
 *    download.
 *  - Nothing here sets the language: a parked page already runs in the database's language.
 */

/**
 * How an export of this tab ended, as far as the prompt needs it: `saved` carries the report the writer showed (empty on
 * a plain success, whose own alert only says that inlays are not included; the hand-off prompt then shows that sentence);
 * `declined` and `failed` mean the export is not finished and the writer has already told the person why. No file was
 * kept, except after a cancel once a download stream had opened: the browser may hold an incomplete file, and the
 * writer's closable notice saying so is already on screen, which `decide` waits out before it asks.
 */
export type PeerExportResult =
    | { status: 'saved', notices: string[], suggestedName?: string }
    | { status: 'declined' | 'failed' }

export interface PeerUiOptions {
    reload: () => void
    /** Whether 'export-first' may be shown. False until the page has an export of this tab. */
    exportAvailable?: boolean
    /** Writes the export of this tab. Required for 'export-first' to do anything; without it the handler rejects. */
    exportThisTab?: (manifestKey: string) => Promise<PeerExportResult>
}

/** The alert types that wait for an OK or a close; a prompt asked over one of them would replace it. */
function holds(type: alertData['type']): boolean {
    return escapeActionFor(type) === 'close'
}

/** Resolves once the alert on screen is not one that waits for an OK (at once when none is up). */
export function acknowledged(): Promise<void> {
    return new Promise<void>((resolve) => {
        let settled = false
        let unsubscribe: (() => void) | undefined
        unsubscribe = alertStore.subscribe((value) => {
            if (settled || holds(value.type)) {
                return
            }
            settled = true
            resolve()
            // On the synchronous first call `unsubscribe` is not assigned yet; the check below covers it.
            unsubscribe?.()
        })
        if (settled) {
            unsubscribe()
        }
    })
}

/** Waits until no holding alert is up; the last check is synchronous, so the caller asks in the same step. */
async function untilClear(): Promise<void> {
    do {
        await acknowledged()
    } while (holds(get(alertStore).type))
}

/**
 * The foreign-marker question, Wait first. Only the Clear button gives 'clear'; an index with no button or any other
 * key reads as 'wait'. Back and Escape press the Wait button. The peer-UI member waits with `untilClear` before it asks;
 * the import check and the restore's bulk-marker step call this directly, from a person's action right after their own
 * prompts, so no other question is expected to be showing.
 */
export async function askForeignMarkerQuestion(marker: Staging): Promise<'wait' | 'clear'> {
    const question = foreignMarkerScreen(marker)
    const buttons = question.model.buttons
    const waitIndex = buttons.findIndex((button) => button.key === 'foreignWait')
    const index = await alertSelect(buttons.map((button) => button.label), `${question.model.title} ${question.model.paragraphs.join(' ')}`, { cancel: String(waitIndex), ownScheme: 'saveGuard' })
    const pressed = buttons[Number(index)]
    return pressed !== undefined && pressed.key === 'foreignClear' && question.answers[pressed.key] === 'clear' ? 'clear' : 'wait'
}

const SHOWN_NAMES_MAX = 5
const SHOWN_NAME_LENGTH_MAX = 40
/** The config-root field of the per-character memos and thumbnails; a conflict on it is shown by a display name. */
const CHAR_META_SETTING_NAME = 'risutaniumCharMeta'

/**
 * The names as one line each in a select title. The title and the buttons are joined with `||` and split on it again,
 * so a name must never hold two bars in a row, and a bar left by removing a control or format character (bidi marks,
 * zero-width characters) must not join its neighbours into one. Whitespace runs collapse first, then control and
 * format characters go, then bar runs collapse and bars at either end go (a trailing bar would meet the `||` that
 * follows the title); names that end up empty are dropped.
 */
function cleanNames(names: readonly string[]): string[] {
    const out: string[] = []
    for (const name of names) {
        const clean = name
            .replace(/\s+/g, ' ')
            .replace(/[\p{Cc}\p{Cf}]/gu, '')
            .replace(/\|+/g, '|')
            .replace(/ {2,}/g, ' ')
            .replace(/^[ |]+|[ |]+$/g, '')
        if (clean === '') {
            continue
        }
        const letters = Array.from(clean)
        out.push(letters.length > SHOWN_NAME_LENGTH_MAX ? `${letters.slice(0, SHOWN_NAME_LENGTH_MAX - 1).join('')}…` : clean)
    }
    return out
}

/**
 * The shared Save-mine-unavailable sentence. The suffix counts what the list does not show: `count` minus the names
 * shown, so names dropped as empty are still counted. With nothing to show, the sentence carries the count alone.
 * Function replacers keep `$&` and the like in a name literal.
 */
function blockedText(blocked: PeerParkPrompt['blocked']): string {
    const text = language.store2Boot
    const count = blocked?.count ?? 0
    const shown = cleanNames(blocked?.names ?? []).slice(0, SHOWN_NAMES_MAX)
    if (shown.length === 0) {
        return text.peerNoSaveBlockedCount.replace('{count}', () => String(count))
    }
    const hidden = count - shown.length
    const list = hidden > 0 ? `${shown.join(', ')} (+${hidden})` : shown.join(', ')
    return text.peerNoSaveBlocked.replace('{names}', () => list)
}

/** `exportShown`: whether 'Export this tab first' is among the buttons, so the wording never names a button that is not there. */
function titleOf(prompt: PeerParkPrompt, exportShown: boolean, fileName: string | null): string {
    const text = language.store2Boot
    const title = prompt.reason === 'peer-commit' ? text.peerCommitTitle : prompt.reason === 'ff-revert' ? text.peerFfRevert : text.peerReplacedTitle
    switch (prompt.saveMineUnavailable) {
        case 'node': {
            const base = `${title} ${text.peerNoSaveNode} ${exportShown ? text.peerNodeReloadDrops : text.peerNodeReloadDropsOnly}`
            let node = base
            switch (prompt.autoExport) {
                case 'saved':
                    node = `${base} ${text.peerAutoExportSaved}`
                    if (fileName !== null) {
                        node = `${node} ${text.peerAutoExportFileName.replace('{name}', () => fileName)}`
                    }
                    break
                case 'not-finished':
                    node = `${base} ${text.peerAutoExportNotFinished}`
                    break
                case undefined:
                    break
            }
            if (exportShown || prompt.autoExport === 'saved') {
                node = `${node} ${text.peerRestoreFromBin.replace('{page}', () => language.backupAndFiles).replace('{button}', () => language.loadBackupLocal)}`
            }
            return node
        }
        case 'replaced': return `${title} ${text.peerNoSaveReplaced}`
        case 'tree-replaced': return `${title} ${text.peerNoSaveTreeReplaced}`
        case 'carries': return `${title} ${blockedText(prompt.blocked)}`
        case undefined: return title
    }
}

/** A name for the conflict dialog: one line, no control or format characters, and a bounded length. It is shown as text, never as markup. */
function shownName(name: string): string {
    const clean = name.replace(/\s+/g, ' ').replace(/[\p{Cc}\p{Cf}]/gu, '').trim()
    const letters = Array.from(clean)
    return letters.length > SHOWN_NAME_LENGTH_MAX * 2 ? `${letters.slice(0, SHOWN_NAME_LENGTH_MAX * 2 - 1).join('')}…` : clean
}

/** The line of a saved conversation's row: its title, with the character or group a side chat or an Iris import is about. */
function conversationLabelText(label: Extract<ConflictLabel, { kind: 'conversation' }>): string {
    const text = language.store2Boot
    const title = shownName(label.title) || language.utility.history.untitled
    const subject = label.subject
    if (subject === null) {
        return text.peerRecordConversation.replace('{title}', () => title)
    }
    const removed = subject.kind === 'group' ? language.utility.sideChatRemovedGroup : language.utility.sideChatRemovedCharacter
    const character = subject.name === null ? removed : shownName(subject.name) || language.utility.sideChatUnnamed
    // One pass: a name or title that holds a placeholder stays as written.
    return text.peerRecordSideChat.replace(/\{character\}|\{title\}/g, placeholder => placeholder === '{character}' ? character : title)
}

const SHOWN_PATHS_MAX = 3

/** The line of a workspace file row: the workspace and the paths of its files, this tab's first, the rest counted. */
function workspaceFileLabelText(label: Extract<ConflictLabel, { kind: 'workspaceFile' }>): string {
    const workspace = shownName(label.workspace)
    const hidden = label.paths.length - SHOWN_PATHS_MAX
    const listed = label.paths.slice(0, SHOWN_PATHS_MAX).map(shownName).join(', ')
    const paths = hidden > 0 ? `${listed} (+${hidden})` : listed
    // One pass: a name or path that holds a placeholder stays as written.
    return language.store2Boot.peerRecordWorkspaceFile.replace(/\{workspace\}|\{path\}/g, placeholder => placeholder === '{workspace}' ? workspace : paths)
}

/** The name of a part of a workspace's settings, as the page that edits it heads it. */
function settingsPartText(part: WorkspaceSettingsPart): string {
    const utility = language.utility
    switch (part) {
        case 'name': return utility.workspaces.nameLabel
        case 'skills': return utility.library.skills.heading
        case 'servers': return utility.servers.workspace.heading
        case 'denyTools': return utility.library.deny.toolsHeading
        case 'denyPaths': return utility.library.deny.pathsHeading
        case 'hooks': return utility.hooks.heading
        case 'scripts': return utility.scripts.heading
        case 'memory': return utility.workspaces.memoryHeading
        case 'preset': return utility.library.preset.heading
        case 'other': return language.settingsShellOtherSettings
    }
}

/** The line of a workspace settings row: the workspace and the parts in which the two tabs differ. */
function workspaceSettingsLabelText(label: Extract<ConflictLabel, { kind: 'workspaceSettings' }>): string {
    const workspace = shownName(label.workspace)
    const parts = label.parts.map(settingsPartText).join(', ')
    // One pass: a name that holds a placeholder stays as written.
    return language.store2Boot.peerRecordWorkspaceSettings.replace(/\{workspace\}|\{parts\}/g, placeholder => placeholder === '{workspace}' ? workspace : parts)
}

/** The line a conflict row shows for its record (`peerRecord*`). */
export function conflictLabelText(label: ConflictLabel): string {
    const text = language.store2Boot
    switch (label.kind) {
        case 'setting': return label.name === CHAR_META_SETTING_NAME ? text.peerRecordCharMeta : text.peerRecordSetting.replace('{name}', () => shownName(label.name))
        case 'presets': return text.peerRecordPresets
        case 'personas': return text.peerRecordPersonas
        case 'loadouts': return text.peerRecordLoadouts
        case 'core': return text.peerRecordCore.replace('{character}', () => shownName(label.character))
        case 'lore': return text.peerRecordLore.replace('{character}', () => shownName(label.character))
        case 'scripts': return text.peerRecordScripts.replace('{character}', () => shownName(label.character))
        case 'whole': return text.peerRecordCharacter.replace('{character}', () => shownName(label.character))
        case 'deletedThere': return text.peerRecordDeletedThere.replace('{character}', () => shownName(label.character))
        case 'deletedHere': return text.peerRecordDeletedHere.replace('{character}', () => shownName(label.character))
        case 'chat': return text.peerRecordChat.replace('{character}', () => shownName(label.character)).replace('{chat}', () => shownName(label.chat))
        case 'chatDeletedThere': return text.peerRecordChatDeletedThere.replace('{character}', () => shownName(label.character)).replace('{chat}', () => shownName(label.chat))
        case 'chatDeletedHere': return text.peerRecordChatDeletedHere.replace('{character}', () => shownName(label.character)).replace('{chat}', () => shownName(label.chat))
        case 'conversation': return conversationLabelText(label)
        case 'workspaceFile': return workspaceFileLabelText(label)
        case 'workspaceSettings': return workspaceSettingsLabelText(label)
    }
}

/** What keep both does for a row, in words; null where it is not offered. */
function noteOf(record: ConflictRecord): string | null {
    const text = language.store2Boot
    switch (record.label.kind) {
        case 'conversation': return text.peerKeepBothConversation
        // A file row's keep both is a second file or a restore point; a settings row's is always a restore point.
        case 'workspaceFile': return record.keepBoth === 'copy' ? text.peerKeepBothWorkspaceFile : text.peerKeepBothWorkspaceRestore
        case 'workspaceSettings': return text.peerKeepBothWorkspaceRestore
        default:
            return record.keepBoth === 'copy' ? text.peerKeepBothCopy : record.keepBoth === 'restore-point' ? text.peerKeepBothRestorePoint : null
    }
}

function rowOf(record: ConflictRecord): PeerConflictRowView {
    return {
        id: record.id,
        label: conflictLabelText(record.label),
        choices: [...record.choices],
        preselect: record.preselect,
        note: noteOf(record),
    }
}

/** The answer of the dialog: the JSON of `{ id: choice }`. A record without a valid choice keeps its preselection, so a malformed answer is the preselection. */
export function parseConflictAnswer(answer: string, conflicts: readonly ConflictRecord[]): Record<string, ConflictChoice> {
    let given: unknown
    try {
        given = JSON.parse(answer)
    } catch {
        given = null
    }
    const out: Record<string, ConflictChoice> = {}
    for (const record of conflicts) {
        const choice: unknown = typeof given === 'object' && given !== null ? Reflect.get(given, record.id) : undefined
        out[record.id] = record.choices.find(candidate => candidate === choice) ?? record.preselect
    }
    return out
}

function labelOf(offer: PeerOffer): string {
    const text = language.store2Boot
    switch (offer) {
        case 'reload': return text.peerReload
        case 'save-mine': return text.peerSaveMine
        case 'export-first': return text.peerExportFirst
    }
}

export function createPeerUi(options: PeerUiOptions): Store2PeerHandler {
    const exportAvailable = options.exportAvailable ?? false
    /** The name the last automatic export offered the browser; shown only with a saved automatic export. */
    let autoExportName: string | null = null

    async function decide(prompt: PeerParkPrompt): Promise<PeerOffer> {
        await untilClear()
        const displayed = prompt.offers.filter((offer) => offer !== 'export-first' || exportAvailable)
        const index = await alertSelect(displayed.map(labelOf), titleOf(prompt, displayed.includes('export-first'), autoExportName), { ownScheme: 'saveGuard' })
        return displayed[Number(index)] ?? 'reload'
    }

    /**
     * One dialog for every record both tabs changed. It cannot be dismissed: Escape and Back leave it, and only Apply
     * answers. It waits for any alert that Escape closes first, like every prompt here, and asks in the same step.
     */
    async function resolve(request: { conflicts: readonly ConflictRecord[] }): Promise<Readonly<Record<string, ConflictChoice>>> {
        await untilClear()
        const answer = await askPrompt({
            type: 'peerConflicts', msg: language.store2Boot.peerConflictTitle, peerConflicts: request.conflicts.map(rowOf),
            ownScheme: 'saveGuard',
        })
        return parseConflictAnswer(answer, request.conflicts)
    }

    /** Whether the loop found every resident character clean. Cancel, like any answer but `clean`, reloads nothing. */
    async function checkedByLoop(requestReload: () => Promise<ParkCheck>): Promise<boolean> {
        let cancel: () => void = () => { }
        const cancelled = new Promise<'cancelled'>((resolve) => { cancel = () => resolve('cancelled') })
        const waiting = alertWait(language.store2Boot.peerChecking, () => cancel())
        try {
            return await Promise.race([requestReload(), cancelled]) === 'clean'
        } finally {
            if (get(alertStore) === waiting) {
                alertClear()
            }
        }
    }

    async function askClean(prompt: PeerParkPrompt, live: () => PeerLiveState, requestReload: () => Promise<ParkCheck>, manifestKey?: () => string): Promise<void> {
        const exportOffered = prompt.offers.includes('export-first') && exportAvailable && manifestKey !== undefined
        for (;;) {
            await untilClear()
            const text = language.store2Boot
            const warned = live().drafts
            // A clean page whose descent is unproven may be missing its own saved edits from the store: its title never says
            // that nothing is unsaved, and the export is offered next to Reload.
            const title = exportOffered
                ? text.peerCleanUnproven
                : prompt.reason !== 'peer-commit' && prompt.reason !== 'ff-revert'
                    ? (warned ? text.peerCleanReplacedDrafts : text.peerCleanReplaced)
                    : (warned ? text.peerCleanCommitDrafts : text.peerCleanCommit)
            const reloadLabel = warned ? text.peerReloadDrafts : text.peerReloadOnly
            const labels = exportOffered ? [reloadLabel, text.peerExportFirst, text.peerKeepReading] : [reloadLabel, text.peerKeepReading]
            const index = await alertSelect(labels, title, { cancel: String(labels.length - 1), ownScheme: 'saveGuard' })
            if (exportOffered && index === '1' && manifestKey !== undefined) {
                const now = live()
                if (!now.parked || now.dirty) {
                    return
                }
                if (await exportThisTab(manifestKey()) !== 'saved') {
                    continue
                }
                const after = live()
                if (after.parked && !after.dirty) {
                    options.reload()
                }
                return
            }
            if (index !== '0') {
                return
            }
            const now = live()
            if (!now.parked || now.dirty) {
                return
            }
            if (now.drafts && !warned) {
                continue
            }
            if (!await checkedByLoop(requestReload)) {
                return
            }
            const last = live()
            if (!last.parked || last.dirty) {
                return
            }
            if (last.drafts && !warned) {
                continue
            }
            options.reload()
            return
        }
    }

    async function exportThisTab(manifestKey: string): Promise<'saved' | 'declined' | 'failed'> {
        if (options.exportThisTab === undefined) {
            throw new Error('The export is not available in this build.')
        }
        const result = await options.exportThisTab(manifestKey)
        if (result.status !== 'saved') {
            return result.status
        }
        // The writer's own success alert is replaced by its report, shown again here; a plain success reported only the
        // inlays sentence, which is kept. Nothing reloads on that alert, so any close of it is enough. The reload is held
        // until the answer of the prompt after it: the browser's download cannot be watched to its end from the page.
        // The prompt's text is language strings only (the report can hold names and `||`, which the select would split
        // into buttons). A select prompt is shown again when another alert covers it, and only a press of its button
        // answers it; any other close of the store asks again.
        const text = language.store2Boot
        alertMd((result.notices.length > 0 ? result.notices : [language.partialBackupInlaysNotIncluded]).join('\n\n'))
        await waitAlert()
        for (;;) {
            const index = await alertSelect([text.peerExportReloadNow], text.peerExportHandedOff, { ownScheme: 'saveGuard' })
            if (index === '0') {
                return 'saved'
            }
        }
    }

    /**
     * The same export as `exportThisTab` without its reload hand-off: the loop asks its own question afterwards, which
     * keeps Reload and Export this tab first available. The export's own dialogs and the writer's alerts still show.
     */
    async function autoExport(manifestKey: string): Promise<'saved' | 'declined' | 'failed'> {
        if (options.exportThisTab === undefined) {
            throw new Error('The export is not available in this build.')
        }
        autoExportName = null
        const result = await options.exportThisTab(manifestKey)
        if (result.status === 'saved' && result.suggestedName !== undefined) {
            autoExportName = cleanNames([result.suggestedName])[0] ?? null
        }
        return result.status
    }

    /**
     * The one question for an edited module stub. Only Reload reloads, and only while the stub is still the blocker at
     * the press; any other answer closes the prompt and it is not asked again for that module.
     */
    async function askModuleEdited(info: { moduleId: string, moduleName: string }, stillBlocked: () => boolean): Promise<void> {
        await untilClear()
        const text = language.store2Boot
        const name = cleanNames([info.moduleName])[0] ?? ''
        const index = await alertSelect([text.peerReload, text.moduleEditedKeep], text.moduleEditedTitle.replace('{name}', () => name), { cancel: '1', ownScheme: 'saveGuard' })
        if (index === '0' && stillBlocked()) {
            options.reload()
        }
    }

    /** The existing foreign-marker question, asked once no alert holds the screen. */
    async function askForeignMarker(marker: Staging): Promise<'wait' | 'clear'> {
        await untilClear()
        return askForeignMarkerQuestion(marker)
    }

    return {
        parkedClean: (prompt, live, requestReload, manifestKey) => {
            askClean(prompt, live, requestReload, manifestKey).catch((error: unknown) => console.error(error))
        },
        moduleEdited: (info, stillBlocked) => {
            askModuleEdited(info, stillBlocked).catch((error: unknown) => console.error(error))
        },
        // A toast never covers or waits for an alert, so nothing is awaited here.
        moduleNotSaved: (info) => {
            const name = cleanNames([info.moduleName])[0] ?? ''
            alertToast(language.store2Boot.moduleNotSaved.replaceAll('{name}', () => name))
        },
        decide,
        resolve,
        exportThisTab,
        autoExport,
        foreignMarker: askForeignMarker,
        reload: options.reload,
    }
}

export interface SaveFailureReport {
    toast: string | null
    /** A failure with a wording of its own: the sentence the person reads, and the technical text apart from it. */
    alert: { msg: string, submsg: string } | null
    /** A failure without one is shown as the error it is, once the attempts run out. */
    showRaw: boolean
    /** How long the loop waits before it tries again. */
    waitMs: number
    /** What the save status button says until a save works; absent for a failure that is only reported. */
    notice?: SaveFailureNotice
}

/** What a failed save pass on a page of the Node server depends on besides its error. */
export interface NodeFailureContext {
    /** The person was told since the last saved pass that the server can't be reached. */
    unreachableTold: boolean
    /** An error without a wording of its own was shown since the last saved pass. */
    errorTold: boolean
    /** A change waits for the next pass. Without one no pass reports a save that would end a lasting notice. */
    passOwed: boolean
}

function isEditedModuleStub(error: unknown): boolean {
    return error instanceof StubRefusedError && error.kind === 'module' && error.reason === 'edited'
}

/** Which kind of failure a save pass ended in; the same order of precedence as `describeSaveFailure`. */
export function saveFailureClassOf(error: unknown, storageFull: boolean): SaveFailureClass {
    if (storageFull) {
        return 'storage-full'
    }
    if (isEditedModuleStub(error)) {
        return 'module-edited'
    }
    if (error instanceof Store2NotFlushedError) {
        return 'not-flushed'
    }
    if (error instanceof Store2CommitRefusedError) {
        return 'commit-refused'
    }
    return 'other'
}

/** Attempts between two storage-full reminders; attempt 1 always posts. */
const STORAGE_FULL_REMINDER_EVERY = 12

/**
 * What a failing save tells the person and how long the loop waits; `attempts` counts the failures in a row.
 * `deviceFull` marks a disk-full failure of the device's own storage. It only chooses the sentence of the closing row:
 * the class, the retry wait and the attempt thresholds stay those of any other failure.
 * `node` is given for a failed save pass on a page of the Node server, whose failures can last as long as the server is
 * away: an unreachable server and an error without a wording of its own are each told once and then stay behind the save
 * status button while a change waits. With no change waiting, an unreachable server is not told at all. Null (every
 * other page, and a failure that is no save pass) shows such an error at every attempt from the fifth on.
 */
export function describeSaveFailure(error: unknown, attempts: number, storageFull: boolean, deviceFull = false, node: Readonly<NodeFailureContext> | null = null): SaveFailureReport {
    const text = language
    if (storageFull) {
        // At the 5 s wait, every 12th attempt is about a minute apart: one reminder a minute, not one per retry.
        const remind = attempts % STORAGE_FULL_REMINDER_EVERY === 1
        return { toast: remind ? text.saveStorageFull : null, alert: null, showRaw: false, waitMs: 5000 }
    }
    if (isEditedModuleStub(error)) {
        // The person is asked through the peer handler's own prompt, so neither a toast nor the raw error is shown.
        return { toast: null, alert: null, showRaw: false, waitMs: 5000 }
    }
    const technical = error instanceof Error ? error.message : String(error)
    const escalated = attempts > 4
    if (error instanceof Store2NotFlushedError) {
        return {
            toast: attempts === 1 ? text.saveNotFlushed : null,
            alert: escalated ? { msg: text.saveNotFlushed, submsg: technical } : null,
            showRaw: false,
            waitMs: 1000,
        }
    }
    if (error instanceof Store2CommitRefusedError && error.prompted) {
        // The person is asked through the peer handler's own question, so a report never covers it.
        return { toast: null, alert: null, showRaw: false, waitMs: 1000 }
    }
    if (error instanceof Store2CommitRefusedError) {
        return {
            toast: attempts === 1 ? text.saveRetrying : null,
            alert: escalated ? { msg: text.saveEscalated, submsg: technical } : null,
            showRaw: false,
            waitMs: 1000,
        }
    }
    if (error instanceof CodecInputError) {
        // Data the codec cannot store (and no skip rule covers) stays unstorable until it changes: one raw report at the
        // fifth attempt and a slow retry, instead of a report on every pass from then on.
        return { toast: attempts === 1 ? text.saveRetrying : null, alert: null, showRaw: attempts === 5, waitMs: 5000 }
    }
    if (deviceFull) {
        return {
            toast: attempts === 1 ? text.saveDeviceStorageFull : null,
            alert: escalated ? { msg: text.saveDeviceStorageFull, submsg: technical } : null,
            showRaw: false,
            waitMs: 1000,
        }
    }
    if (node !== null && isServerUnreachable(error)) {
        const quiet = { alert: null, showRaw: false, waitMs: escalated ? 5000 : 1000 }
        return node.passOwed
            ? { ...quiet, toast: node.unreachableTold ? null : text.saveServerUnreachable, notice: 'unreachable' }
            : { ...quiet, toast: null }
    }
    const toast = attempts === 1 ? text.saveRetrying : null
    if (node !== null && escalated) {
        return { toast, alert: null, showRaw: !node.errorTold, waitMs: 1000, ...(node.passOwed ? { notice: 'failing' as const } : {}) }
    }
    return { toast, alert: null, showRaw: escalated, waitMs: 1000 }
}
