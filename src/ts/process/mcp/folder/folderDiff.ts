import type { ToolApprovalFolderAction, ToolApprovalFolderCard, ToolApprovalFolderDiffLine } from '../../../alert'
import { decodeWorkspaceBytes } from '../../utility/workspace/textGuard'
import { escapeBidiControls } from '../bidiEscape'
import type { FolderBinding } from './folderApproval'

/**
 * The pure half of a folder write's preview (#1269, T6-4): the line-ending and byte-order-mark rules that decide the bytes
 * written (A9), and the card built from those bytes. The card is the diff of the decoded pre-image and the decoded bytes
 * the write will carry, so what the user approves is what lands.
 */

/** A diff that takes longer than this is abandoned for the all-removed, all-added fallback. */
export const FOLDER_DIFF_TIMEOUT_MS = 500
/** The card shows at most this many diff lines and this many bytes of them; the rest is counted as hidden. */
export const FOLDER_DIFF_MAX_LINES = 400
export const FOLDER_DIFF_MAX_BYTES = 32 * 1024
/** Unchanged lines kept on each side of a change. */
const CONTEXT_LINES = 3
/** The longest path an action line shows whole; a longer one keeps its start and end so the file name stays visible. */
const ACTION_PATH_MAX_CHARS = 200

const encoder = new TextEncoder()
const BOM = [0xEF, 0xBB, 0xBF]

// ---- line endings and the byte-order mark (A9) ----

export function startsWithBom(bytes: Uint8Array): boolean {
    return bytes.length >= 3 && bytes[0] === BOM[0] && bytes[1] === BOM[1] && bytes[2] === BOM[2]
}

/** CRLF to LF; a lone `\r` stays. */
export function toLf(text: string): string {
    return text.replace(/\r\n/g, '\n')
}

function toCrlf(text: string): string {
    return toLf(text).replace(/\n/g, '\r\n')
}

export type LineEndings = 'crlf' | 'lf' | 'mixed'

/** All-CRLF, all-LF or no newline at all, or a mix of both. */
export function lineEndingsOf(text: string): LineEndings {
    const lf = (text.match(/\n/g) ?? []).length
    if (lf === 0) {
        return 'lf'
    }
    const crlf = (text.match(/\r\n/g) ?? []).length
    return crlf === 0 ? 'lf' : crlf === lf ? 'crlf' : 'mixed'
}

function bytesOf(text: string, bom: boolean): Uint8Array {
    const body = encoder.encode(text)
    if (!bom) {
        return body
    }
    const out = new Uint8Array(BOM.length + body.length)
    out.set(BOM, 0)
    out.set(body, BOM.length)
    return out
}

/** A file's text as it is written back: the text without its byte-order mark, and whether it had one. */
export type PreText = { readonly text: string, readonly bom: boolean }

/** The text of a file's bytes, or null when they are not text (not UTF-8, or holding a NUL). */
export function readPreText(bytes: Uint8Array): PreText | null {
    const decoded = decodeWorkspaceBytes(bytes)
    return decoded.ok ? { text: decoded.text, bom: startsWithBom(bytes) } : null
}

/**
 * The bytes of a whole-file write. Over an existing all-CRLF file the text is written with CRLF line ends; over any other
 * file, and for a new file, exactly as given. A file's byte-order mark is kept.
 */
export function writeBytes(pre: PreText | null, text: string): Uint8Array {
    if (pre === null) {
        return bytesOf(text, false)
    }
    return bytesOf(lineEndingsOf(pre.text) === 'crlf' ? toCrlf(text) : text, pre.bom)
}

export type EditPlan =
    | { ok: true, bytes: Uint8Array, replacements: number }
    | { ok: false, code: 'no-match' | 'ambiguous-match', matches: number }

/**
 * The bytes of an edit. The file and `old_text` are compared with CRLF folded to LF, so a model that read CRLF lines can match
 * them; each match is spliced into the original text through an offset map, so every line end outside a match is kept.
 * `new_text` follows the whole-file rule. Matches are counted without overlap; more than one needs `replaceAll`.
 */
export function editBytes(pre: PreText, oldText: string, newText: string, replaceAll: boolean): EditPlan {
    const original = pre.text
    const folded = toLf(original)
    const needle = toLf(oldText)
    const starts: number[] = []
    for (let from = 0; needle !== '';) {
        const at = folded.indexOf(needle, from)
        if (at < 0) {
            break
        }
        starts.push(at)
        from = at + needle.length
    }
    if (starts.length === 0) {
        return { ok: false, code: 'no-match', matches: 0 }
    }
    if (starts.length > 1 && !replaceAll) {
        return { ok: false, code: 'ambiguous-match', matches: starts.length }
    }
    // origin[i] is where folded[i] starts in the original; one more entry marks the end.
    const origin: number[] = []
    for (let at = 0; at < original.length;) {
        origin.push(at)
        at += original[at] === '\r' && original[at + 1] === '\n' ? 2 : 1
    }
    origin.push(original.length)
    const replacement = lineEndingsOf(original) === 'crlf' ? toCrlf(newText) : newText
    let out = ''
    let last = 0
    for (const start of starts) {
        out += original.slice(last, origin[start]) + replacement
        last = origin[start + needle.length]
    }
    out += original.slice(last)
    return { ok: true, bytes: bytesOf(out, pre.bom), replacements: starts.length }
}

// ---- the diff ----

/** The part of a `diff` change this module reads. */
export type DiffChange = { value: string, count?: number, added?: boolean, removed?: boolean }
/** A line diff of two LF texts; `undefined` is an abandoned diff (the timeout). */
export type DiffImpl = (pre: string, post: string) => Promise<DiffChange[] | undefined> | DiffChange[] | undefined

async function lazyDiffLines(pre: string, post: string): Promise<DiffChange[] | undefined> {
    const { diffLines } = await import('diff')
    return diffLines(pre, post, { timeout: FOLDER_DIFF_TIMEOUT_MS })
}

function linesOf(text: string): string[] {
    if (text === '') {
        return []
    }
    const lines = text.split('\n')
    if (text.endsWith('\n')) {
        lines.pop()
    }
    return lines
}

export type FolderDiff = { lines: ToolApprovalFolderDiffLine[], added: number, removed: number, hidden: number }

/**
 * The line diff of two LF texts as the card shows it. `added` and `removed` always count the whole change; the shown lines are
 * the changed lines with a few unchanged ones around them, cut at `FOLDER_DIFF_MAX_LINES` lines or `FOLDER_DIFF_MAX_BYTES`
 * bytes, with the cut-off lines counted in `hidden`. A diff the implementation abandons becomes every old line removed and
 * every new line added, which is still a true account of the change.
 */
export async function computeFolderDiff(pre: string, post: string, diffImpl: DiffImpl = lazyDiffLines): Promise<FolderDiff> {
    const rows: ToolApprovalFolderDiffLine[] = []
    const changes = await diffImpl(pre, post)
    if (changes === undefined) {
        for (const text of linesOf(pre)) {
            rows.push({ kind: 'del', text })
        }
        for (const text of linesOf(post)) {
            rows.push({ kind: 'add', text })
        }
    } else {
        for (const change of changes) {
            const kind = change.added === true ? 'add' : change.removed === true ? 'del' : 'ctx'
            for (const text of linesOf(change.value)) {
                rows.push({ kind, text })
            }
        }
    }
    let added = 0
    let removed = 0
    const near = new Array<boolean>(rows.length).fill(false)
    rows.forEach((row, index) => {
        if (row.kind === 'ctx') {
            return
        }
        if (row.kind === 'add') {
            added++
        } else {
            removed++
        }
        for (let at = Math.max(0, index - CONTEXT_LINES); at <= Math.min(rows.length - 1, index + CONTEXT_LINES); at++) {
            near[at] = true
        }
    })
    const lines: ToolApprovalFolderDiffLine[] = []
    let bytes = 0
    let hidden = 0
    let full = false
    rows.forEach((row, index) => {
        if (!near[index]) {
            return
        }
        const text = escapeBidiControls(row.text)
        const size = encoder.encode(text).length + 1
        if (full || lines.length >= FOLDER_DIFF_MAX_LINES || bytes + size > FOLDER_DIFF_MAX_BYTES) {
            full = true
            hidden++
            return
        }
        lines.push({ kind: row.kind, text })
        bytes += size
    })
    return { lines, added, removed, hidden }
}

// ---- the card ----

function clipPath(path: string): string {
    const points = Array.from(escapeBidiControls(path))
    if (points.length <= ACTION_PATH_MAX_CHARS) {
        return points.join('')
    }
    const keep = Math.floor((ACTION_PATH_MAX_CHARS - 3) / 2)
    return `${points.slice(0, keep).join('')}...${points.slice(points.length - keep).join('')}`
}

/** A byte count as the card words it: bytes, or one decimal of KiB or MiB. */
export function formatFolderSize(bytes: number): string {
    if (bytes < 1024) {
        return `${bytes} B`
    }
    if (bytes < 1024 * 1024) {
        return `${(bytes / 1024).toFixed(1)} KiB`
    }
    return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`
}

function actionOf(binding: FolderBinding): ToolApprovalFolderAction {
    const [first, second] = binding.rels
    switch (binding.op) {
        case 'move':
            return { kind: 'move', from: clipPath(first), to: clipPath(second) }
        case 'delete':
            return { kind: 'delete', path: clipPath(first) }
        case 'create':
            return { kind: 'create', path: clipPath(first) }
        default:
            return { kind: binding.tool === 'folder_edit' ? 'edit' : 'replace', path: clipPath(first) }
    }
}

/** The LF text of file bytes, or null when they are not text. */
function lfText(bytes: Uint8Array): string | null {
    const decoded = decodeWorkspaceBytes(bytes)
    return decoded.ok ? toLf(decoded.text) : null
}

/**
 * The only builder of a folder write's card: the diff of the decoded `preImage` (empty for a create) and the decoded
 * `afterBytes`, the paths of `rels`, the size of a delete, and the undo line that follows the journal mode. A change that
 * only swaps line endings or the byte-order mark folds to equal texts and shows no lines.
 */
export async function buildFolderCard(binding: FolderBinding, diffImpl?: DiffImpl): Promise<ToolApprovalFolderCard> {
    let diff: FolderDiff | null = null
    if (binding.op === 'create' || binding.op === 'replace') {
        const pre = binding.preImage === null ? '' : lfText(binding.preImage)
        const post = binding.afterBytes === null ? null : lfText(binding.afterBytes)
        if (post === null) {
            throw new Error('A create or replace card needs text to show.')
        }
        diff = pre === null ? null : await computeFolderDiff(pre, post, diffImpl)
    } else if (binding.op === 'delete' && binding.preImage !== null) {
        const pre = lfText(binding.preImage)
        diff = pre === null ? null : await computeFolderDiff(pre, '', diffImpl)
    }
    const card: ToolApprovalFolderCard = {
        action: actionOf(binding),
        diff,
        size: binding.op === 'delete' && binding.preSize !== null ? formatFolderSize(binding.preSize) : null,
        undo: binding.undo === 'keep' ? 'available' : 'none',
    }
    // The flags exist only on a phone folder, so a desktop card keeps its exact shape.
    if (binding.inPlaceRoot) {
        card.inPlaceTier = true
        if (binding.op === 'create' || binding.op === 'replace') {
            card.inPlace = true
        }
    }
    return card
}
