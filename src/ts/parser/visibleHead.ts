/**
 * The start of a stored message without what the app itself writes around a reply: `<Thoughts>` blocks and
 * `<tool_call>` markers, both with their content. Every short excerpt of a message is cut from this.
 *
 * What counts as a closed block is what the chat screen folds or draws as a chip (`parseThoughtsAndTools`):
 * exact case, thoughts nesting-aware. An opener with no closer stays as text, except a `<Thoughts>` followed
 * by a line break (the form a stream writes before it closes it) or one whose closer is past the scan limit:
 * from there on nothing is shown.
 */

/** A block is followed only this far, so the cost of one excerpt is bounded however large the message is. */
export const SCAN_LIMIT = 1_000_000

const OPENER = /<Thoughts>|<tool_call>/
const THOUGHTS_TAG = /<(\/?)Thoughts>/g
const TOOL_CLOSE = '</tool_call>'
/** An opener that starts inside the part still needed is seen whole. */
const OPENER_SLACK = '<tool_call>'.length

/** The end of every closed `<Thoughts>` block, by the position of its opener. */
function thoughtsEnds(text: string): Map<number, number> {
    const ends = new Map<number, number>()
    const open: number[] = []
    for (const tag of text.matchAll(THOUGHTS_TAG)) {
        if (tag[1] === '') {
            open.push(tag.index)
            continue
        }
        const start = open.pop()
        if (start !== undefined) {
            ends.set(start, tag.index + tag[0].length)
        }
    }
    return ends
}

/** At least the first `limit` characters of `data` that are not thoughts or tool calls; a space stands for each block. */
export function visibleHead(data: string, limit: number): string {
    const cut = data.length > SCAN_LIMIT
    const scan = cut ? data.slice(0, SCAN_LIMIT) : data
    let ends: Map<number, number> | undefined
    let out = ''
    let cursor = 0
    while (out.length < limit && cursor < scan.length) {
        const need = limit - out.length
        const window = scan.slice(cursor, cursor + need + OPENER_SLACK)
        const found = OPENER.exec(window)
        if (!found || found.index >= need) {
            out += window.slice(0, need)
            break
        }
        const tag = found[0]
        const at = cursor + found.index
        out += window.slice(0, found.index)
        let end: number | undefined
        if (tag === '<Thoughts>') {
            ends ??= thoughtsEnds(scan)
            end = ends.get(at)
        } else {
            const close = scan.indexOf(TOOL_CLOSE, at + tag.length + 1)
            end = close < 0 ? undefined : close + TOOL_CLOSE.length
        }
        if (end !== undefined) {
            out += ' '
            cursor = end
        } else if (cut || (tag === '<Thoughts>' && (scan[at + tag.length] === '\n' || scan[at + tag.length] === '\r'))) {
            break
        } else {
            out += tag
            cursor = at + tag.length
        }
    }
    return out
}
