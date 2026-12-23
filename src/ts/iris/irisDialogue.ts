import localforage from 'localforage'
import { language } from 'src/lang'
import { IRIS_STORE } from '../drive/rtb/sideStoreConfig'
import type { IrisPersona } from './irisPersona'

/**
 * The Iris conversations: one bucket per character or group in the `iris_dialogues` store (`dialogue:<chaId>`), one
 * general bucket for no open entry (`current_dialogue`, also the key an older build wrote its single history under),
 * and `unreadable:<key>` copies of values this build could not read. A bucket key is written only by a caller that
 * has seen that key load; a load never writes the bucket key.
 */
export interface IrisLine {
    speaker: string
    text: string
    /** A short note under a line; only the intro carries one, and a request never includes it. */
    tip?: string
}

/** A bucket of the store: loaded, or unreadable right now (its stored value is left exactly as it is). */
export type IrisBucket =
    | { status: 'ready', lines: IrisLine[] }
    | { status: 'failed' }

export type IrisRequestMessage = { role: 'user' | 'assistant', content: string }

export const IRIS_GENERAL_KEY = 'current_dialogue'
/** The speaker of a line the app wrote about a suggestion's outcome; a request carries it as a user-side `[Note]`. */
export const IRIS_NOTE_SPEAKER = 'Note'
const BUCKET_PREFIX = 'dialogue:'
const UNREADABLE_PREFIX = 'unreadable:'

/** The most lines, and the most characters of text, a bucket keeps; the newest line is always kept. */
export const IRIS_MAX_LINES = 200
export const IRIS_MAX_CHARS = 100_000
/** The most messages and characters one request carries of a bucket; the newest user message is always carried. */
export const IRIS_WINDOW_MESSAGES = 40
export const IRIS_WINDOW_CHARS = 16_000

let forage: ReturnType<typeof localforage.createInstance> | null = null

function store(): ReturnType<typeof localforage.createInstance> {
    forage ??= localforage.createInstance(IRIS_STORE)
    return forage
}

/** The bucket an open entry (a character or a group) owns; an entry without an id shares the general bucket. */
export function irisBucketKey(entry: { chaId?: string } | null | undefined): string {
    const chaId = entry?.chaId
    return typeof chaId === 'string' && chaId !== '' ? `${BUCKET_PREFIX}${chaId}` : IRIS_GENERAL_KEY
}

/** A fresh intro bucket: the lines are mutated by the session, so they are never shared. */
export function buildIntroDialogue(persona: IrisPersona = 'iris'): IrisLine[] {
    return persona === 'plain'
        ? [{ speaker: 'Iris', text: language.iris.assistantIntroText, tip: language.iris.assistantIntroTip }]
        : [{ speaker: 'Iris', text: language.iris.introText, tip: language.iris.introTip }]
}

/**
 * The name a line's speaker is shown under. A stored line keeps its speaker 'Iris' in both voices; only the shown
 * label changes, so a saved conversation reads the same after the setting flips.
 */
export function irisSpeakerLabel(speaker: string, persona: IrisPersona): string {
    return persona === 'plain' && speaker === 'Iris' ? language.iris.assistantName : speaker
}

/** Plain copies of the lines, so what reaches storage never holds a reactive proxy. */
function plainLines(lines: readonly IrisLine[]): IrisLine[] {
    return lines.map((line) => line.tip === undefined
        ? { speaker: line.speaker, text: line.text }
        : { speaker: line.speaker, text: line.text, tip: line.tip })
}

/** The last `IRIS_MAX_LINES` lines, then the oldest lines are dropped while the text is over `IRIS_MAX_CHARS`. */
export function capIrisLines(lines: readonly IrisLine[]): IrisLine[] {
    const kept = lines.slice(-IRIS_MAX_LINES)
    let total = kept.reduce((sum, line) => sum + line.text.length, 0)
    while (kept.length > 1 && total > IRIS_MAX_CHARS) {
        total -= kept[0].text.length
        kept.shift()
    }
    return kept
}

function isIrisLine(value: unknown): value is IrisLine {
    if (typeof value !== 'object' || value === null) {
        return false
    }
    const record = value as Record<string, unknown>
    return typeof record.speaker === 'string'
        && typeof record.text === 'string'
        && (record.tip === undefined || typeof record.tip === 'string')
}

/**
 * Reads one bucket. A missing value is the intro. A readable array is capped in memory only (never written back). A
 * value this build cannot read is copied once to `unreadable:<key>` and the bucket opens as the intro, or as the
 * lines that are valid. A rejected read, or a failed copy, is `failed`: the stored value must stay as it is.
 */
export async function loadIrisBucket(key: string, persona: IrisPersona = 'iris'): Promise<IrisBucket> {
    let raw: unknown
    try {
        raw = await store().getItem<unknown>(key)
    } catch {
        return { status: 'failed' }
    }
    if (raw === null || raw === undefined) {
        return { status: 'ready', lines: buildIntroDialogue(persona) }
    }
    const valid = Array.isArray(raw) ? raw.filter(isIrisLine) : []
    const readable = Array.isArray(raw) && valid.length === raw.length
    if (!readable) {
        try {
            const copyKey = `${UNREADABLE_PREFIX}${key}`
            if (await store().getItem<unknown>(copyKey) === null) {
                await store().setItem(copyKey, raw)
            }
        } catch {
            return { status: 'failed' }
        }
    }
    const lines = capIrisLines(plainLines(valid))
    return { status: 'ready', lines: lines.length > 0 ? lines : buildIntroDialogue(persona) }
}

/** A bucket as the import reads it: its lines, a value this build cannot fully read, or a read that failed (retried later). */
export type IrisImportRead =
    | { status: 'lines', lines: IrisLine[] }
    | { status: 'unreadable' }
    | { status: 'failed' }

/** The speakers a build ever wrote; a line of any other speaker makes its bucket not fully readable. */
function isKnownSpeaker(speaker: string): boolean {
    return speaker === 'You' || speaker === 'Iris' || speaker === IRIS_NOTE_SPEAKER
}

/**
 * The bucket keys the import copies, sorted: the general bucket and every `dialogue:<id>` with a non-empty id. Unreadable
 * copies and keys of a later build are never listed. Read-only; rejects when the store does.
 */
export async function irisBucketKeys(): Promise<string[]> {
    const keys = await store().keys()
    return keys
        .filter((key) => key === IRIS_GENERAL_KEY || (key.startsWith(BUCKET_PREFIX) && key.length > BUCKET_PREFIX.length))
        .sort()
}

/**
 * Reads one bucket for the import and never writes: no bucket, no `unreadable:` copy, nothing is set, removed or cleared. A
 * missing value is no lines. A value that is not an array of lines, or holds a speaker no build wrote, is `unreadable` and
 * stays exactly as stored. A rejected read is `failed`. The lines are not capped: the import keeps every stored line.
 */
export async function readBucketForImport(key: string): Promise<IrisImportRead> {
    let raw: unknown
    try {
        raw = await store().getItem<unknown>(key)
    } catch {
        return { status: 'failed' }
    }
    if (raw === null || raw === undefined) {
        return { status: 'lines', lines: [] }
    }
    if (!Array.isArray(raw) || !raw.every((line) => isIrisLine(line) && isKnownSpeaker(line.speaker))) {
        return { status: 'unreadable' }
    }
    return { status: 'lines', lines: plainLines(raw as IrisLine[]) }
}

/** Writes one bucket after the cap. Rejects when the store does; the caller decides what to show. */
export async function saveIrisLines(key: string, lines: readonly IrisLine[]): Promise<void> {
    await store().setItem(key, plainLines(capIrisLines(lines)))
}

/** Removes every key of the store: buckets, unreadable copies and any key a later build added. */
export async function clearIrisStore(): Promise<void> {
    await store().clear()
}

/**
 * Whether the store holds anything a `.bin` export cannot carry: an unreadable copy, or a bucket with a line the user
 * wrote (the intro alone is not history). A failing read is false, the way `vectorsPresent` treats a failing list.
 */
export async function irisHistoryPresent(): Promise<boolean> {
    try {
        const keys = await store().keys()
        if (keys.some((key) => key.startsWith(UNREADABLE_PREFIX))) {
            return true
        }
        for (const key of keys) {
            if (key !== IRIS_GENERAL_KEY && !key.startsWith(BUCKET_PREFIX)) {
                continue
            }
            const value = await store().getItem<unknown>(key)
            if (Array.isArray(value) && value.some((line) => isIrisLine(line) && line.speaker === 'You')) {
                return true
            }
        }
        return false
    } catch {
        return false
    }
}

/**
 * The messages of one request from a bucket: the user's and Iris's lines and the app's note lines (sent as the user's,
 * each as `[Note] <text>`), consecutive lines of one role merged, starting with a user message. At most `IRIS_WINDOW_MESSAGES` messages and `IRIS_WINDOW_CHARS` characters,
 * but the newest user message and what follows it are always carried.
 */
export function irisRequestWindow(lines: readonly IrisLine[]): IrisRequestMessage[] {
    const merged: IrisRequestMessage[] = []
    for (const line of lines) {
        if (line.speaker !== 'You' && line.speaker !== 'Iris' && line.speaker !== IRIS_NOTE_SPEAKER) {
            continue
        }
        const role = line.speaker === 'Iris' ? 'assistant' : 'user'
        const text = line.speaker === IRIS_NOTE_SPEAKER ? `[Note] ${line.text}` : line.text
        const last = merged[merged.length - 1]
        if (last?.role === role) {
            last.content = `${last.content}\n${text}`
        } else {
            merged.push({ role, content: text })
        }
    }
    let newestUser = -1
    for (let i = merged.length - 1; i >= 0; i--) {
        if (merged[i].role === 'user') {
            newestUser = i
            break
        }
    }
    if (newestUser < 0) {
        return []
    }
    let start = newestUser
    let total = merged.slice(newestUser).reduce((sum, message) => sum + message.content.length, 0)
    while (start > 0
        && merged.length - start < IRIS_WINDOW_MESSAGES
        && total + merged[start - 1].content.length <= IRIS_WINDOW_CHARS) {
        start--
        total += merged[start].content.length
    }
    while (merged[start].role !== 'user') {
        start++
    }
    return merged.slice(start)
}

/** The sentences of a reply, for the novel view's typewriter. */
export function splitSentences(text: string): string[] {
    const segmenter = new Intl.Segmenter(undefined, { granularity: 'sentence' })
    return Array.from(segmenter.segment(text))
        .map((segment) => segment.segment.trim())
        .filter((sentence) => sentence.length > 0)
}

/** A reply without its parenthesised asides, its CBS tags and its tagged spans, for the novel view. */
export function trimDialogueMeta(text: string): string {
    return text.replace(/\(.*?\)|\{\{.*?\}\}/g, '').replace(/<.*?>(.*?)<\/.*?>/g, '').trim()
}
