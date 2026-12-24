// The change one `propField` op records: what happened to one top-level key of an object property. A text key stores
// the replaced span and the hashes of the whole text before and after, so a small edit of a large text stays small and
// a replay is refused when anything else in that text changed; every other key stores both whole values. It is part of
// the stored format: the parser refuses any other shape whole. Pure functions, total on any input.

import type { JsonValue } from '../../storage/blockFrame'
import { sameJsonValue, toPlainJson } from '../../storage/store2/codec/normalize'
import { editBetween } from '../longText/highlightSpans'
import { fingerprintElement } from './listFingerprint'

export type PropFieldKind = 'text' | 'value'

export type PropFieldValue = { had: false } | { had: true; value: JsonValue }

// `at` is the offset where `from` is replaced by `to`; `before` and `after` are the hashes of the whole text.
export type PropTextChange = { kind: 'text'; at: number; from: string; to: string; before: number; after: number }
export type PropValueChange = { kind: 'value'; before: PropFieldValue; after: PropFieldValue }
export type PropFieldChange = PropTextChange | PropValueChange

export function propFieldValueEquals(a: PropFieldValue, b: PropFieldValue): boolean {
    return a.had === b.had && (a.had === false || b.had === false || sameJsonValue(a.value, b.value))
}

// The stored value of one key of a plain object: an absent key reads `{ had: false }`.
export function readPropField(holder: Readonly<Record<string, JsonValue>>, key: string): PropFieldValue {
    return Object.hasOwn(holder, key) ? { had: true, value: holder[key] } : { had: false }
}

// The change from `before` to `after`: a span for a text key whose two sides are strings, else both values.
export function propFieldChangeBetween(kind: PropFieldKind, before: PropFieldValue, after: PropFieldValue): PropFieldChange {
    if (kind !== 'text' || !before.had || !after.had || typeof before.value !== 'string' || typeof after.value !== 'string') {
        return { kind: 'value', before, after }
    }
    const from = before.value
    const to = after.value
    const edit = editBetween(from, to)
    return {
        kind: 'text',
        at: edit.start,
        from: from.slice(edit.start, edit.start + edit.removed),
        to: to.slice(edit.start, edit.start + edit.inserted),
        before: fingerprintElement(from),
        after: fingerprintElement(to),
    }
}

export function invertPropFieldChange(change: PropFieldChange): PropFieldChange {
    return change.kind === 'text'
        ? { kind: 'text', at: change.at, from: change.to, to: change.from, before: change.after, after: change.before }
        : { kind: 'value', before: change.after, after: change.before }
}

/**
 * The text after the change, or null when `text` is not the text the change starts from. `hash` is the hash of `text`,
 * given by a caller that already holds it.
 */
export function applyTextChange(change: PropTextChange, text: string, hash: number = fingerprintElement(text)): string | null {
    const end = change.at + change.from.length
    if (hash !== change.before || end > text.length || !text.startsWith(change.from, change.at)) {
        return null
    }
    return text.slice(0, change.at) + change.to + text.slice(end)
}

// One change doing what `a` then `b` do, or null when `b` does not start from what `a` produced, or when two text
// spans leave untouched text between them.
export function mergeFieldChanges(a: PropFieldChange, b: PropFieldChange): PropFieldChange | null {
    if (a.kind === 'value' && b.kind === 'value') {
        return propFieldValueEquals(a.after, b.before) ? { kind: 'value', before: a.before, after: b.after } : null
    }
    if (a.kind !== 'text' || b.kind !== 'text' || a.after !== b.before) {
        return null
    }
    // Both spans are read on the text between the two changes: `a.to` and `b.from`.
    const aEnd = a.at + a.to.length
    const bEnd = b.at + b.from.length
    if (b.at > aEnd || a.at > bEnd) {
        return null
    }
    const at = Math.min(a.at, b.at)
    const between = a.at <= b.at ? a.to + b.from.slice(aEnd - b.at) : b.from + a.to.slice(bEnd - a.at)
    return {
        kind: 'text',
        at,
        from: between.slice(0, a.at - at) + a.from + between.slice(aEnd - at),
        to: between.slice(0, b.at - at) + b.to + between.slice(bEnd - at),
        before: a.before,
        after: b.after,
    }
}

export function changesNothing(change: PropFieldChange): boolean {
    return change.kind === 'text' ? change.from === change.to : propFieldValueEquals(change.before, change.after)
}

// ---------------------------------------------------------------- strict parser

function isPlainRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function hasExactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
    return Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key))
}

function isCount(value: unknown): value is number {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function parseSide(value: unknown): PropFieldValue | null {
    if (!isPlainRecord(value)) {
        return null
    }
    if (value.had === false) {
        return hasExactKeys(value, ['had']) ? { had: false } : null
    }
    if (value.had !== true || !hasExactKeys(value, ['had', 'value'])) {
        return null
    }
    try {
        const plain = toPlainJson(value.value)
        return plain === undefined ? null : { had: true, value: plain }
    } catch {
        return null
    }
}

// The strict shape of a stored change for a key of `kind`, or null. A text change belongs to a text key only; a text key
// also takes a value change (an absent or non-string side).
export function parsePropFieldChange(value: unknown, kind: PropFieldKind): PropFieldChange | null {
    if (!isPlainRecord(value)) {
        return null
    }
    if (value.kind === 'value') {
        if (!hasExactKeys(value, ['kind', 'before', 'after'])) {
            return null
        }
        const before = parseSide(value.before)
        const after = parseSide(value.after)
        return before === null || after === null ? null : { kind: 'value', before, after }
    }
    if (value.kind !== 'text' || kind !== 'text' || !hasExactKeys(value, ['kind', 'at', 'from', 'to', 'before', 'after'])) {
        return null
    }
    const { at, from, to, before, after } = value
    return isCount(at) && typeof from === 'string' && typeof to === 'string' && isCount(before) && isCount(after)
        ? { kind: 'text', at, from, to, before, after }
        : null
}
