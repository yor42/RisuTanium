/**
 * The approval of a mutating `internal:risuai` call, built from a validated plan and never from the raw
 * arguments. The action line names the target in isolated, escaped and clipped parts. The summary opens with a
 * manifest the code builds (one line per written field, its size and kind, then the lowLevelAccess line, the
 * total and the tool), so a long value can never push a field out of view; every value follows complete, each
 * logical line behind a `| ` gutter. The escape only changes what the approval shows: stored values are never
 * altered or refused. Pure and throw-free for validated input.
 */
import type { ToolApprovalActionPart } from 'src/ts/alert'
import { CHARACTER_INFO_FIELDS, MODULE_INFO_FIELDS, type InfoData, type WriteArgs } from './writeRules'

/** The most code points a path part of the action line shows; longer text keeps both ends. */
export const ACTION_PATH_MAX_POINTS = 200

export type ApprovalTarget = { kind: 'character' | 'module', name: string, id: string }

export type ApprovalEntry =
    | {
        kind: 'existing'
        index: number
        name: string
        /** A delete: a short description of what goes away, e.g. `content 12 chars, keys 2`. */
        removedNote?: string
        /** A delete: the stored fields of the entry, shown in full. */
        removed?: ReadonlyArray<{ field: string, value: string }>
    }
    | { kind: 'new', name: string }

export type ApprovalPlan = {
    tool: string
    target: ApprovalTarget
    args: WriteArgs
    /** The addressed entry, for the tools that address one. */
    entry: ApprovalEntry | null
    /** The target is an archived placeholder or a module stub: its entries are only checked when the call runs. */
    cold: boolean
    /** The value the lowLevelAccess line shows; null for no line. */
    lowLevelAccess: 'on' | 'off' | 'unknown' | null
}

/** What each mutating tool does, with `{target}` for the character or module and `{item}` for the named part. */
const RISUACCESS_ACTIONS: Readonly<Record<string, { action: string, item?: 'name' | 'assetName' }>> = {
    'risu-set-character-info': { action: 'modify character ({target}) information' },
    'risu-set-character-lorebook': { action: 'add/modify character ({target}) global lorebook ({item})', item: 'name' },
    'risu-delete-character-lorebook': { action: 'delete character ({target}) global lorebook ({item})', item: 'name' },
    'risu-set-character-regex-scripts': { action: 'add/modify character ({target}) regex script ({item})', item: 'name' },
    'risu-delete-character-regex-scripts': { action: 'delete character ({target}) regex script ({item})', item: 'name' },
    'risu-delete-character-additional-assets': { action: 'delete character ({target}) additional asset ({item})', item: 'assetName' },
    'risu-set-character-lua-script': { action: 'modify character ({target}) lua script' },
    'risu-set-module-info': { action: 'modify module ({target}) information' },
    'risu-set-module-lorebook': { action: 'add/modify module ({target}) lorebook ({item})', item: 'name' },
    'risu-delete-module-lorebook': { action: 'delete module ({target}) lorebook ({item})', item: 'name' },
    'risu-set-module-regex-script': { action: 'add/modify module ({target}) regex script ({item})', item: 'name' },
    'risu-delete-module-regex-script': { action: 'delete module ({target}) regex script ({item})', item: 'name' },
    'risu-set-module-lua-script': { action: 'modify module ({target}) lua script' },
}

// Format controls, controls, lone surrogates, line and paragraph separators and every default-ignorable code
// point (variation selectors, fillers, invisible joiners) are shown as escapes. The pattern is built from a
// string so the separators are written as escapes, never as raw characters in the source.
const ESCAPED = new RegExp('[\\p{Cf}\\p{Cc}\\p{Cs}\\u{2028}\\u{2029}\\u{E0100}-\\u{E01EF}\\p{Default_Ignorable_Code_Point}]', 'gu')

function hex(codePoint: number): string {
    return codePoint > 0xFFFF
        ? `\\u{${codePoint.toString(16)}}`
        : `\\u${codePoint.toString(16).padStart(4, '0')}`
}

/** The code point that ends just before `index`, or -1 at the start. */
function codePointBefore(text: string, index: number): number {
    if (index <= 0) {
        return -1
    }
    const unit = text.charCodeAt(index - 1)
    if (unit >= 0xDC00 && unit <= 0xDFFF && index >= 2) {
        const high = text.charCodeAt(index - 2)
        if (high >= 0xD800 && high <= 0xDBFF) {
            return text.codePointAt(index - 2) ?? unit
        }
    }
    return unit
}

const PICTOGRAPHIC = /^\p{Extended_Pictographic}$/u

/**
 * `text` with every invisible or reordering code point shown as `\uXXXX` (`\u{XXXXX}` above the BMP). `\n` and
 * `\t` stay in a multi-line value and are escaped in a single-line one. U+FE0E and U+FE0F stay only directly
 * after an Extended_Pictographic code point, which is how an emoji asks for its presentation.
 */
export function escapeForApproval(text: string, options: { singleLine: boolean }): string {
    return text.replace(ESCAPED, (ch, offset: number, whole: string) => {
        const code = ch.codePointAt(0) ?? 0
        if (!options.singleLine && (code === 0x0A || code === 0x09)) {
            return ch
        }
        if (code === 0xFE0E || code === 0xFE0F) {
            const before = codePointBefore(whole, offset)
            if (before >= 0 && PICTOGRAPHIC.test(String.fromCodePoint(before))) {
                return ch
            }
        }
        return hex(code)
    })
}

/** `text` cut to `max` code points keeping both ends, with `...` in the middle; shorter text as it is. */
export function clipMiddle(text: string, max: number): string {
    if (text.length <= max) {
        return text
    }
    const points = Array.from(text)
    if (points.length <= max) {
        return text
    }
    const keep = Math.floor(max / 2)
    return `${points.slice(0, keep).join('')}...${points.slice(points.length - keep).join('')}`
}

function pathPart(text: string): ToolApprovalActionPart {
    return { text: clipMiddle(escapeForApproval(text, { singleLine: true }), ACTION_PATH_MAX_POINTS), path: true }
}

/** The action line in parts: the target and the item are their own escaped, clipped path parts. */
export function actionParts(plan: Pick<ApprovalPlan, 'tool' | 'target' | 'args'>): ToolApprovalActionPart[] {
    const entry = RISUACCESS_ACTIONS[plan.tool]
    if (!entry) {
        return [{ text: plan.tool }]
    }
    const parts: ToolApprovalActionPart[] = []
    const idLabel = plan.target.kind === 'module' ? '" (id ' : '" (chaId '
    const itemText = entry.item ? plan.args[entry.item] ?? '' : ''
    let last = 0
    for (const match of entry.action.matchAll(/\{(target|item)\}/g)) {
        const at = match.index ?? 0
        if (at > last) {
            parts.push({ text: entry.action.slice(last, at) })
        }
        if (match[1] === 'target') {
            parts.push({ text: '"' }, pathPart(plan.target.name), { text: idLabel }, pathPart(plan.target.id), { text: ')' })
        } else {
            parts.push(pathPart(itemText))
        }
        last = at + match[0].length
    }
    if (last < entry.action.length) {
        parts.push({ text: entry.action.slice(last) })
    }
    return parts
}

type Written = { field: string, value: string | string[] | boolean, kind: 'overwrite' | 'new entry' | 'rename' }

/** A cold target has no addressed entry before the load, so the call's own `create` says the entry is new. */
function createsEntry(plan: ApprovalPlan): boolean {
    return plan.entry ? plan.entry.kind === 'new' : plan.args.create === true
}

const LOREBOOK_WRITTEN =['content', 'keys', 'newName', 'alwaysActive'] as const
const REGEX_WRITTEN = ['newName', 'in', 'out', 'type', 'flag', 'ableFlag'] as const

/** The fields the call writes, in the tool's fixed order. */
function writtenFields(plan: ApprovalPlan): Written[] {
    const written: Written[] = []
    const isNew = createsEntry(plan)
    const take = (field: string, value: unknown, kind: Written['kind']) => {
        if (value !== undefined) {
            written.push({ field, value: value as Written['value'], kind })
        }
    }
    if (/-info$/.test(plan.tool)) {
        const fields: readonly string[] = plan.target.kind === 'module' ? MODULE_INFO_FIELDS : CHARACTER_INFO_FIELDS
        for (const field of fields) {
            take(field, plan.args.data?.[field as keyof InfoData], field === 'name' ? 'rename' : 'overwrite')
        }
    } else if (/lorebook$/.test(plan.tool) && /^risu-set-/.test(plan.tool)) {
        for (const field of LOREBOOK_WRITTEN) {
            take(field, plan.args[field], field === 'newName' ? 'rename' : isNew ? 'new entry' : 'overwrite')
        }
    } else if (/regex-scripts?$/.test(plan.tool) && /^risu-set-/.test(plan.tool)) {
        for (const field of REGEX_WRITTEN) {
            take(field, plan.args[field], field === 'newName' ? 'rename' : isNew ? 'new entry' : 'overwrite')
        }
    } else if (/lua-script$/.test(plan.tool)) {
        take('code', plan.args.code, 'overwrite')
    }
    return written
}

function lineCount(value: string): number {
    return value === '' ? 0 : value.split('\n').length
}

function charCount(value: string | string[]): number {
    return typeof value === 'string' ? value.length : value.reduce((sum, item) => sum + item.length, 0)
}

function manifestLine(item: Written): string {
    const { field, value } = item
    if (typeof value === 'boolean') {
        return `${field}: ${value}`
    }
    if (Array.isArray(value)) {
        return `${field}: ${value.length} items, ${charCount(value)} chars`
    }
    return `${field}: ${value.length} chars, ${lineCount(value)} lines, ${item.kind}`
}

function gutter(value: string): string[] {
    return escapeForApproval(value, { singleLine: false }).split('\n').map((line) => `| ${line}`)
}

function entryKind(tool: string): string {
    if (/lorebook/.test(tool)) return 'lorebook'
    if (/regex/.test(tool)) return 'regex script'
    return 'asset'
}

function lowLevelLine(plan: ApprovalPlan): string | null {
    const state = plan.lowLevelAccess
    if (state === null) {
        return null
    }
    if (/lua-script$/.test(plan.tool)) {
        if (state === 'on') return 'lowLevelAccess: on (this Lua can make LLM and network requests)'
        if (state === 'off') return 'lowLevelAccess: off'
        return 'lowLevelAccess: unknown (not loaded; not checked)'
    }
    if (/module-info$/.test(plan.tool) && plan.args.data?.enabled === true) {
        if (state === 'on') return "lowLevelAccess: on (enabling runs this module's Lua with LLM and network access)"
        if (state === 'unknown') return 'lowLevelAccess: unknown (not loaded; not checked)'
    }
    return null
}

/** The structured approval of a validated plan: the action parts and the full summary. */
export function renderApproval(plan: ApprovalPlan): { action: ToolApprovalActionPart[], summary: string } {
    const written = writtenFields(plan)
    const lines: string[] = []

    // The manifest and the lines before the values are built by this code and carry no gutter.
    if (plan.tool.startsWith('risu-delete-')) {
        const entry = plan.entry?.kind === 'existing' ? plan.entry : null
        const note = entry?.removedNote ? ` (${entry.removedNote})` : ''
        lines.push(`deletes: ${entryKind(plan.tool)} entry at index ${entry?.index ?? '?'}${note}`)
    } else {
        // A created entry is stored under this name, so its size is shown; it stays out of the total as an address key.
        if (createsEntry(plan) && typeof plan.args.name === 'string') {
            lines.push(`name: ${plan.args.name.length} chars, new entry`)
        }
        for (const item of written) {
            lines.push(manifestLine(item))
        }
    }
    if (plan.cold) {
        lines.push('entries are checked when the call runs')
    }
    const lowLevel = lowLevelLine(plan)
    if (lowLevel) {
        lines.push(lowLevel)
    }
    const total = written.reduce((sum, item) => (typeof item.value === 'boolean' ? sum : sum + charCount(item.value)), 0)
    lines.push(`total: ${total} chars`, plan.tool)
    if (plan.entry) {
        const name = clipMiddle(escapeForApproval(plan.entry.name, { singleLine: true }), ACTION_PATH_MAX_POINTS)
        lines.push(plan.entry.kind === 'new' ? `new entry "${name}"` : `entry "${name}" at index ${plan.entry.index}`)
    }

    // Values: fixed allow-list order, every logical line behind the gutter. Lines are pushed one by one: a
    // value of millions of lines must not be spread into a call.
    const block = (header: string, value: string) => {
        lines.push(header)
        for (const line of gutter(value)) {
            lines.push(line)
        }
    }
    for (const item of written) {
        if (typeof item.value === 'boolean') {
            continue
        }
        if (item.field === 'alternateGreetings' && Array.isArray(item.value)) {
            item.value.forEach((text, i) => block(`-- alternateGreetings[${i}] --`, text))
        } else {
            block(`-- ${item.field} --`, Array.isArray(item.value) ? item.value.join(',') : item.value)
        }
    }
    if (plan.entry?.kind === 'existing' && plan.entry.removed) {
        for (const stored of plan.entry.removed) {
            block(`-- ${stored.field} --`, stored.value)
        }
    }
    return { action: actionParts(plan), summary: lines.join('\n') }
}
