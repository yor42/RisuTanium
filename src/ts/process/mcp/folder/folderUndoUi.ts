import { language } from 'src/lang'
import type { ToolApprovalFolderAction } from 'src/ts/alert'
import { escapeBidiControls } from '../bidiEscape'
import type { FolderCode } from './folderBackend'
import type { FolderUndoItem,FolderUndoPrecheck, FolderUndoResult, FolderUndoSkip, FolderUndoStop } from './folderUndo'
import type { FolderUndoOffer } from './folderUndoPlan'

/**
 * The words of the folder undo surfaces, as pure functions of the engine's result codes. Every engine code maps to a locale
 * key through a `satisfies Record<Union, ...>` table, so a new code fails the type check until it has a word. A file name
 * comes from the model or the disk and is only ever a `path` part: the surface renders it as isolated text, never as markup.
 */

/** One run of text; a `path` part is a file name and is rendered in its own isolated run. */
export type UndoPart = { text: string, path?: boolean }

/** One line of an undo result: a sentence, or a row (a file under a sentence). `warn` marks a stop or a loss. */
export type UndoLine = { parts: UndoPart[], tone: 'info' | 'warn', row: boolean }

type Words = typeof language.utility.workspaces
type PrecheckRefusal = Extract<FolderUndoPrecheck, { kind: 'refused' }>['reason']
type ExecuteRefusal = 'not-consented' | 'root-missing' | 'root-revoked' | 'root-unopened' | 'expired' | 'journal-disabled' | 'changes-gone' | 'copy-unreadable'
type FailedReason = Extract<FolderUndoStop, { kind: 'failed' }>['reason']

export type UndoRefusalKey = 'folderNotBound' | 'folderNotFound' | 'folderUndoAccessRemoved' | 'folderUndoNotOpened' | 'folderUndoNothingRestored' | 'folderUndoChangesGone'
export type UndoSkipKey = 'folderUndoSkippedTooLarge' | 'folderUndoSkippedChained' | 'folderUndoSkippedUnverifiable' | 'folderUndoCopyUnreadable'

/** Pre-check and execution refusals to their words. */
export const UNDO_REFUSAL_KEY = {
    'not-consented': 'folderNotBound',
    'root-missing': 'folderNotFound',
    'root-revoked': 'folderUndoAccessRemoved',
    'root-unopened': 'folderUndoNotOpened',
    'journal-disabled': 'folderUndoNothingRestored',
    'empty-scope': 'folderUndoNothingRestored',
    expired: 'folderUndoNothingRestored',
    'changes-gone': 'folderUndoChangesGone',
    'copy-unreadable': 'folderUndoNothingRestored',
} satisfies Record<PrecheckRefusal | ExecuteRefusal, UndoRefusalKey>

export type GrantUndoRefusalKey = UndoRefusalKey | 'folderUndoNoGrant'

/** The same table for a grant's Undo: a lost access has its own word, every other reason keeps the shared one. */
export const GRANT_UNDO_REFUSAL_KEY = {
    ...UNDO_REFUSAL_KEY,
    'not-consented': 'folderUndoNoGrant',
} as const satisfies Record<PrecheckRefusal | ExecuteRefusal, GrantUndoRefusalKey>

/** A skipped file's reason to its row word. */
export const UNDO_SKIP_KEY = {
    'too-large': 'folderUndoSkippedTooLarge',
    chained: 'folderUndoSkippedChained',
    blocked: 'folderUndoSkippedUnverifiable',
    unrestorable: 'folderUndoCopyUnreadable',
} satisfies Record<FolderUndoSkip['reason'], UndoSkipKey>

/** The reason a failed undo stopped, to its word. */
export const UNDO_FAILED_REASON_KEY = {
    'copy-failed': 'copyFailed',
    'in-use': 'inUse',
    'read-only': 'readOnly',
    blocked: 'blocked',
    io: 'io',
    unknown: 'unknown',
} satisfies Record<FailedReason, keyof Words['folderUndoReason']>

/** Splits a template at its `{name}` placeholders; a placeholder with a value becomes that part, so a name is never re-scanned. */
export function fillTemplate(template: string, values: Record<string, UndoPart>): UndoPart[] {
    const parts: UndoPart[] = []
    let last = 0
    for (const match of template.matchAll(/\{(\w+)\}/g)) {
        const value = values[match[1]]
        if (value === undefined) {
            continue
        }
        if (match.index > last) {
            parts.push({ text: template.slice(last, match.index) })
        }
        parts.push(value)
        last = match.index + match[0].length
    }
    if (last < template.length) {
        parts.push({ text: template.slice(last) })
    }
    return parts
}

/** A file name from the journal or the engine: bidi controls are made visible, and it renders in its own isolated run. */
const pathPart = (text: string): UndoPart => ({ text: escapeBidiControls(text), path: true })

/** The paths of a card are escaped, clipped and normalized when the card is built. */
const cardPath = (text: string): UndoPart => ({ text, path: true })

/** The leading line of a folder write's dialog. A delete shows the file size when the card has one. */
export function folderActionParts(action: ToolApprovalFolderAction, size: string | null): UndoPart[] {
    const text = language
    switch (action.kind) {
        case 'create': return fillTemplate(text.toolApprovalCreateFile, { path: cardPath(action.path) })
        case 'replace': return fillTemplate(text.toolApprovalReplaceFile, { path: cardPath(action.path) })
        case 'edit': return fillTemplate(text.toolApprovalEditFile, { path: cardPath(action.path) })
        case 'delete':
            return size === null
                ? fillTemplate(text.utility.workspaces.folderChangeDelete, { path: cardPath(action.path) })
                : fillTemplate(text.toolApprovalDeleteFile, { path: cardPath(action.path), size: { text: size } })
        case 'move': return fillTemplate(text.toolApprovalMoveFile, { from: cardPath(action.from), to: cardPath(action.to) })
    }
}

const sentence = (text: string, tone: UndoLine['tone'] = 'info'): UndoLine => ({ parts: [{ text }], tone, row: false })

/** The line of a refused pre-check or execution. */
export function refusalLine(reason: PrecheckRefusal | ExecuteRefusal): UndoLine {
    return sentence(language.utility.workspaces[UNDO_REFUSAL_KEY[reason]])
}

/** The line of a refused grant Undo: a lost access names the assistant and the folder, not a workspace. */
export function grantRefusalLine(reason: PrecheckRefusal | ExecuteRefusal): UndoLine {
    return sentence(language.utility.workspaces[GRANT_UNDO_REFUSAL_KEY[reason]])
}

/**
 * The open failures that mean the grant itself is gone: its access can no longer be used by this assistant. It holds the
 * engine's consent-lost codes, so the same state reads the same at open as at pre-check and execution.
 */
const GRANT_GONE_CODES: readonly FolderCode[] = ['not-consented', 'grant-expired', 'bad-handle', 'no-right', 'identity-changed', 'root-revoked', 'once-used']

/**
 * The line of an undo run that did not open a handle for the grant. `code` is the open's failure (or the grant's own refusal);
 * undefined means the run answered nothing for the grant. Only a gone grant says the assistant lost access; a missing folder
 * and any other failure (I/O, a run limit) keep the shared workspace words, so the line never blames a grant that is still there.
 */
export function grantOpenFailureLine(code: FolderCode | undefined): UndoLine {
    if (code === undefined || GRANT_GONE_CODES.includes(code)) {
        return grantRefusalLine('not-consented')
    }
    return refusalLine(code === 'root-missing' ? 'root-missing' : 'expired')
}

/** The label of one folder's "Undo this reply" button when a reply changed several folders; the name is its own isolated part. */
export function replyUndoParts(alias: string): UndoPart[] {
    return fillTemplate(language.utility.workspaces.folderUndoThisReplyIn, { name: pathPart(alias) })
}

function skipRow(rel: string, reason: FolderUndoSkip['reason']): UndoLine {
    return { parts: [pathPart(rel), { text: `: ${language.utility.workspaces[UNDO_SKIP_KEY[reason]]}` }], tone: 'info', row: true }
}

/**
 * The lines of a finished undo: the count sentence or the stop, then the skipped files and the files that can't be undone, then
 * `notice`, the older-changes-gone sentence of an accepted partial undo, so that no row is separated from its own sentence.
 */
export function undoResultLines(result: FolderUndoResult, notice: string | null = null): UndoLine[] {
    const words = language.utility.workspaces
    const lines: UndoLine[] = []
    const stop = result.stop
    if (stop === null) {
        lines.push(sentence(result.restored > 0 ? words.folderUndoResult(result.restored, result.total) : words.folderUndoNothingRestored))
    }
    else if (stop.kind === 'changed') {
        lines.push(sentence(words.folderUndoChangedDuringUndo(result.restored, result.total), 'warn'))
    }
    else {
        const reason = words.folderUndoReason[UNDO_FAILED_REASON_KEY[stop.reason]]
        lines.push({ parts: fillTemplate(words.folderUndoStopped(result.restored, result.total, reason), { file: pathPart(stop.rel) }), tone: 'warn', row: false })
    }
    for (const skipped of result.skipped) {
        lines.push(skipRow(skipped.rel, skipped.reason))
    }
    if (result.noCopy.length > 0) {
        lines.push(sentence(words.folderUndoCannotBeUndone, 'warn'))
        for (const rel of result.noCopy) {
            lines.push({ parts: [pathPart(rel)], tone: 'info', row: true })
        }
    }
    if (notice !== null) {
        lines.push(sentence(notice, 'warn'))
    }
    return lines
}

/** The lines of what `executeFolderUndo` answered: a result, or a refusal. */
export function executeLines(answer: FolderUndoResult | { refused: ExecuteRefusal }, notice: string | null = null): UndoLine[] {
    return 'refused' in answer ? [refusalLine(answer.refused)] : undoResultLines(answer, notice)
}

/** The lines of what `executeGrantFolderUndo` answered: a result, or a refusal in the grant's words. */
export function grantExecuteLines(answer: FolderUndoResult | { refused: ExecuteRefusal }, notice: string | null = null): UndoLine[] {
    return 'refused' in answer ? [grantRefusalLine(answer.refused)] : undoResultLines(answer, notice)
}

export type ConflictView = {
    /** The buttons besides Cancel; `close` has Close only. */
    offer: FolderUndoOffer
    title: string | null
    body: string | null
    rows: UndoLine[]
}

/** What a `choose` pre-check shows. Each file is listed once; an over-limit file in a panel without Restore anyway gets the long sentence. */
export function conflictView(conflicts: { rel: string, reason: 'conflict' | FolderUndoSkip['reason'] }[], offer: FolderUndoOffer): ConflictView {
    const words = language.utility.workspaces
    const rows = conflicts.map((conflict): UndoLine => {
        if (conflict.reason === 'conflict') {
            return { parts: [pathPart(conflict.rel)], tone: 'info', row: true }
        }
        if (offer !== 'restore-or-skip' && conflict.reason === 'too-large') {
            return { parts: fillTemplate(words.folderUndoTooLargeToRestore, { name: pathPart(conflict.rel) }), tone: 'info', row: true }
        }
        return skipRow(conflict.rel, conflict.reason)
    })
    const title = {
        'restore-or-skip': words.folderUndoConflictTitle,
        skip: words.folderUndoConflictTitle,
        rest: words.folderUndoPartialTitle,
        close: null,
    } satisfies Record<FolderUndoOffer, string | null>
    return { offer, rows, title: title[offer], body: offer === 'restore-or-skip' ? words.folderUndoConflictBody : null }
}

/** One Recent folder changes row: what the change did, or that it was an undo. */
export function itemParts(item: FolderUndoItem): UndoPart[] {
    const words = language.utility.workspaces
    if (item.isUndo) {
        return fillTemplate(words.folderUndoOf, { name: pathPart(item.rel) })
    }
    switch (item.op) {
        case 'create': return fillTemplate(language.toolApprovalCreateFile, { path: pathPart(item.rel) })
        case 'replace': return fillTemplate(language.toolApprovalReplaceFile, { path: pathPart(item.rel) })
        case 'delete': return fillTemplate(words.folderChangeDelete, { path: pathPart(item.rel) })
        case 'move': return fillTemplate(language.toolApprovalMoveFile, { from: pathPart(item.rel), to: pathPart(item.to ?? '') })
    }
}
