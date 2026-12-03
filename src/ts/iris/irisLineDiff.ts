/**
 * A line diff for the Iris code card. The ops are replayed over the old text at snapshot, and a result that does not
 * rebuild the new text exactly is replaced by the whole changed middle, so what the card shows never depends on the
 * search being right. Pure; loaded only by dynamic import.
 */
import { DIFF_MAX_EDITS, DIFF_MAX_MIDDLE_LINES, SHOWN_CHARS_MAX, SHOWN_LINES_MAX } from './irisScriptCaps'

export type DiffOp = { kind: 'keep' | 'del' | 'add', line: string }

export type LineDiff = {
    ops: readonly DiffOp[]
    /** The search gave up or failed its replay: the ops hold the whole changed middle as removed then added lines. */
    fallback: boolean
    long: boolean
}

export type DiffViewItem = { kind: 'keep' | 'del' | 'add', text: string } | { kind: 'gap', count: number }

export type DiffView = {
    /** Every hunk with its context; the default display is the first `shown` items. */
    items: readonly DiffViewItem[]
    shown: number
    /** The characters of the first item the default display holds when that line alone is over the cap; else null. */
    firstClip: number | null
    /** The default display leaves something out: a cut view or a fallback diff. */
    long: boolean
}

/** The ops of a search over interned lines, or null when it gave up. Replaceable only so a test can corrupt it. */
export type OpSearch = (before: readonly number[], after: readonly number[]) => ('keep' | 'del' | 'add')[] | null

/** Text as lines: the empty text has none. */
export function linesOf(text: string): string[] {
    return text === '' ? [] : text.split('\n')
}

function intern(lines: readonly string[], table: Map<string, number>): number[] {
    return lines.map((line) => {
        let id = table.get(line)
        if (id === undefined) {
            id = table.size
            table.set(line, id)
        }
        return id
    })
}

/**
 * Myers O(ND) over the integer ids. Each d keeps only its 2d+1 active diagonals, so the trace holds about D*D
 * integers whatever the line count is. Null past `DIFF_MAX_EDITS`.
 */
export const myersSearch: OpSearch = (a, b) => {
    const n = a.length
    const m = b.length
    if (n === 0 && m === 0) {
        return []
    }
    const limit = Math.min(DIFF_MAX_EDITS, n + m)
    const offset = limit + 1
    const v = new Int32Array(2 * limit + 3)
    const trace: Int32Array[] = []
    let found = -1
    for (let d = 0; d <= limit && found < 0; d++) {
        for (let k = -d; k <= d; k += 2) {
            let x: number
            if (k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1])) {
                x = v[offset + k + 1]
            } else {
                x = v[offset + k - 1] + 1
            }
            let y = x - k
            while (x < n && y < m && a[x] === b[y]) {
                x++
                y++
            }
            v[offset + k] = x
            if (x >= n && y >= m) {
                found = d
            }
        }
        trace.push(v.slice(offset - d, offset + d + 1))
    }
    if (found < 0) {
        return null
    }
    const reversed: ('keep' | 'del' | 'add')[] = []
    let x = n
    let y = m
    for (let d = found; d >= 1; d--) {
        const prev = trace[d - 1]
        const at = (k: number): number => prev[k + d - 1]
        const k = x - y
        const prevK = k === -d || (k !== d && at(k - 1) < at(k + 1)) ? k + 1 : k - 1
        const prevX = at(prevK)
        const prevY = prevX - prevK
        while (x > prevX && y > prevY) {
            reversed.push('keep')
            x--
            y--
        }
        if (x === prevX) {
            reversed.push('add')
            y--
        } else {
            reversed.push('del')
            x--
        }
    }
    while (x > 0 && y > 0) {
        reversed.push('keep')
        x--
        y--
    }
    return reversed.reverse()
}

function replay(ops: readonly DiffOp[]): { before: string, after: string } {
    const before: string[] = []
    const after: string[] = []
    for (const op of ops) {
        if (op.kind !== 'add') {
            before.push(op.line)
        }
        if (op.kind !== 'del') {
            after.push(op.line)
        }
    }
    return { before: before.join('\n'), after: after.join('\n') }
}

function wholeMiddle(a: readonly string[], b: readonly string[], prefix: number, suffix: number): LineDiff {
    const ops: DiffOp[] = []
    for (let i = 0; i < prefix; i++) {
        ops.push({ kind: 'keep', line: a[i] })
    }
    for (let i = prefix; i < a.length - suffix; i++) {
        ops.push({ kind: 'del', line: a[i] })
    }
    for (let i = prefix; i < b.length - suffix; i++) {
        ops.push({ kind: 'add', line: b[i] })
    }
    for (let i = a.length - suffix; i < a.length; i++) {
        ops.push({ kind: 'keep', line: a[i] })
    }
    return { ops, fallback: true, long: true }
}

/**
 * The line diff of `before` to `after`. Common head and tail lines are trimmed first. A search that gives up, or whose
 * ops do not replay to exactly both texts, yields the whole changed middle with `fallback` and `long` set.
 */
export function lineDiff(before: string, after: string, search: OpSearch = myersSearch): LineDiff {
    const a = linesOf(before)
    const b = linesOf(after)
    let prefix = 0
    while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) {
        prefix++
    }
    let suffix = 0
    while (suffix < a.length - prefix && suffix < b.length - prefix && a[a.length - 1 - suffix] === b[b.length - 1 - suffix]) {
        suffix++
    }
    const middleA = a.slice(prefix, a.length - suffix)
    const middleB = b.slice(prefix, b.length - suffix)
    if (middleA.length > DIFF_MAX_MIDDLE_LINES || middleB.length > DIFF_MAX_MIDDLE_LINES) {
        return wholeMiddle(a, b, prefix, suffix)
    }
    const table = new Map<string, number>()
    const kinds = search(intern(middleA, table), intern(middleB, table))
    if (kinds === null) {
        return wholeMiddle(a, b, prefix, suffix)
    }
    const ops: DiffOp[] = []
    for (let i = 0; i < prefix; i++) {
        ops.push({ kind: 'keep', line: a[i] })
    }
    let ai = 0
    let bi = 0
    let valid = true
    for (const kind of kinds) {
        if (kind === 'keep') {
            if (ai >= middleA.length || bi >= middleB.length) {
                valid = false
                break
            }
            ops.push({ kind, line: middleA[ai] })
            ai++
            bi++
        } else if (kind === 'del') {
            if (ai >= middleA.length) {
                valid = false
                break
            }
            ops.push({ kind, line: middleA[ai] })
            ai++
        } else {
            if (bi >= middleB.length) {
                valid = false
                break
            }
            ops.push({ kind, line: middleB[bi] })
            bi++
        }
    }
    for (let i = a.length - suffix; i < a.length; i++) {
        ops.push({ kind: 'keep', line: a[i] })
    }
    if (valid) {
        const rebuilt = replay(ops)
        valid = rebuilt.before === before && rebuilt.after === after
    }
    return valid ? { ops, fallback: false, long: false } : wholeMiddle(a, b, prefix, suffix)
}

/**
 * Every hunk of `diff` with `context` unchanged lines around it and the count of the unchanged lines between hunks,
 * plus the default display: the first lines up to the line and character caps. A first line alone over the character
 * cap is shown cut, so a change never has an empty default display.
 */
export function diffView(diff: LineDiff, context = 2): DiffView {
    const ops = diff.ops
    const items: DiffViewItem[] = []
    let i = 0
    while (i < ops.length) {
        if (ops[i].kind !== 'keep') {
            items.push({ kind: ops[i].kind as 'del' | 'add', text: ops[i].line })
            i++
            continue
        }
        let end = i
        while (end < ops.length && ops[end].kind === 'keep') {
            end++
        }
        const run = end - i
        const first = i === 0
        const last = end === ops.length
        if (first && last) {
            i = end
            continue
        }
        const head = first ? 0 : Math.min(context, run)
        const tail = last ? 0 : Math.min(context, run)
        if (first) {
            for (let j = Math.max(i, end - tail); j < end; j++) {
                items.push({ kind: 'keep', text: ops[j].line })
            }
        } else if (last) {
            for (let j = i; j < i + head; j++) {
                items.push({ kind: 'keep', text: ops[j].line })
            }
        } else if (run <= head + tail + 1) {
            for (let j = i; j < end; j++) {
                items.push({ kind: 'keep', text: ops[j].line })
            }
        } else {
            for (let j = i; j < i + head; j++) {
                items.push({ kind: 'keep', text: ops[j].line })
            }
            items.push({ kind: 'gap', count: run - head - tail })
            for (let j = end - tail; j < end; j++) {
                items.push({ kind: 'keep', text: ops[j].line })
            }
        }
        i = end
    }
    let shown = 0
    let chars = 0
    for (const item of items) {
        const size = item.kind === 'gap' ? 0 : item.text.length
        if (shown >= SHOWN_LINES_MAX || chars + size > SHOWN_CHARS_MAX) {
            break
        }
        shown++
        chars += size
    }
    let firstClip: number | null = null
    if (shown === 0 && items.length > 0) {
        shown = 1
        firstClip = SHOWN_CHARS_MAX
    }
    return { items, shown, firstClip, long: diff.long || shown < items.length || firstClip !== null }
}
