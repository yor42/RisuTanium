import { language } from 'src/lang'
import type { ToolApprovalFolderAction } from 'src/ts/alert'
import { escapeBidiControls } from '../bidiEscape'
import type { FolderUndoItem,FolderUndoPrecheck, FolderUndoResult, FolderUndoSkip, FolderUndoStop } from './folderUndo'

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
type ExecuteRefusal = 'not-consented' | 'root-missing' | 'root-revoked' | 'expired'
type FailedReason = Extract<FolderUndoStop, { kind: 'failed' }>['reason']

export type UndoRefusalKey = 'folderNotBound' | 'folderNotFound' | 'folderUndoAccessRemoved' | 'folderUndoNothingRestored'
export type UndoSkipKey = 'folderUndoSkippedTooLarge' | 'folderUndoSkippedChained' | 'folderUndoSkippedUnverifiable' | 'folderUndoCopyUnreadable'

/** Pre-check and execution refusals to their words. */
export const UNDO_REFUSAL_KEY = {
    'not-consented': 'folderNotBound',
    'root-missing': 'folderNotFound',
    'root-revoked': 'folderUndoAccessRemoved',
    'journal-disabled': 'folderUndoNothingRestored',
    'empty-scope': 'folderUndoNothingRestored',
    expired: 'folderUndoNothingRestored',
} satisfies Record<PrecheckRefusal | ExecuteRefusal, UndoRefusalKey>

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

function skipRow(rel: string, reason: FolderUndoSkip['reason']): UndoLine {
    return { parts: [pathPart(rel), { text: `: ${language.utility.workspaces[UNDO_SKIP_KEY[reason]]}` }], tone: 'info', row: true }
}

/** The lines of a finished undo: the count sentence or the stop, then the skipped files and the files that can't be undone. */
export function undoResultLines(result: FolderUndoResult): UndoLine[] {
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
    return lines
}

/** The lines of what `executeFolderUndo` answered: a result, or a refusal. */
export function executeLines(answer: FolderUndoResult | { refused: ExecuteRefusal }): UndoLine[] {
    return 'refused' in answer ? [refusalLine(answer.refused)] : undoResultLines(answer)
}

export type ConflictView = {
    /** Restore anyway and Skip are offered; otherwise the panel shows the reasons and Close only. */
    choices: boolean
    title: string | null
    body: string | null
    rows: UndoLine[]
}

/** What a `choose` pre-check shows. Each file is listed once; an over-limit file in a Close-only panel gets the long sentence. */
export function conflictView(conflicts: { rel: string, reason: 'conflict' | FolderUndoSkip['reason'] }[], restoreAnyway: boolean): ConflictView {
    const words = language.utility.workspaces
    const rows = conflicts.map((conflict): UndoLine => {
        if (conflict.reason === 'conflict') {
            return { parts: [pathPart(conflict.rel)], tone: 'info', row: true }
        }
        if (!restoreAnyway && conflict.reason === 'too-large') {
            return { parts: fillTemplate(words.folderUndoTooLargeToRestore, { name: pathPart(conflict.rel) }), tone: 'info', row: true }
        }
        return skipRow(conflict.rel, conflict.reason)
    })
    return restoreAnyway
        ? { choices: true, title: words.folderUndoConflictTitle, body: words.folderUndoConflictBody, rows }
        : { choices: false, title: null, body: null, rows }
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
