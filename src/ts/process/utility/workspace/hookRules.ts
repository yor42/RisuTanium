import { isCapabilityClass } from '../../mcp/toolCapability'
import { workspacePathKey } from './paths'

/**
 * Declarative workspace hook rules: the stored `hooks` block of a workspace config, its reader and the pure matcher. No
 * code runs and nothing here evaluates an event. Rules only deny a call or add context; no verb allows or approves.
 *
 * Format rules, binding on every build that writes `hooks`:
 * - F-a: `hooks.v` is never raised for an addition. A raised `v` locks the whole block on every hook-aware older build.
 * - F-b: under `hooks.v` 1, new meaning is added only as a new `on` value, a new `do` value, a new `when` key or a new id
 *   inside an existing id list (detector, class, mode, outcome). This reader takes each of those as newer, so an older
 *   build locks on a deny-capable addition and skips a context-only one.
 * - F-c: top-level rule keys and block keys outside the known set (`id`, `label`, `on`, `do`, `when`, `text`, `off`,
 *   `from`, `at`; block `v`, `rules`) are metadata. They are kept verbatim and ignored, so a later build must never give
 *   them enforcement meaning: an older build would read that rule as having fewer conditions.
 * - F-d: changing the type or meaning of an existing key requires raising `hooks.v`; changing the type of `hooks` itself
 *   requires raising the config `v`.
 *
 * Newer data is not corrupt data. Under `hooks.v` 1 a known key with the wrong type was written by no build, so it is
 * damage (corrupt). A value this build cannot judge (unknown `on`, `do` or `when` key, an id outside a vocabulary, a list
 * or literal over its read bound, a key on an event that does not take it) is newer. A rule is judged for newer first and
 * for corrupt only when nothing is newer, so a value under an unknown `when` key is never type-checked. `at` and `from`
 * are known keys, but a malformed value there is ignored. A newer or corrupt deny rule blocks (the block locks); a context
 * rule that cannot be read is skipped.
 *
 * This module does not import the workspace policy: the policy imports it.
 */

export const HOOK_RULES_WRITE_MAX = 32
export const HOOK_RULES_READ_MAX = 256
export const HOOK_LIST_WRITE_MAX = 16
export const HOOK_LIST_READ_MAX = 64
/** Code points. */
export const HOOK_LABEL_MAX = 80
export const HOOK_TEXT_MAX = 1000
export const HOOK_LITERAL_WRITE_MAX = 200
export const HOOK_LITERAL_READ_MAX = 1000
/** UTF-8 bytes of the JSON of the whole `hooks` value. */
export const HOOKS_BYTES_MAX = 24 * 1024
/** UTF-16 units of an event's text; longer text is not folded or scanned. */
export const HOOK_TEXT_SCAN_MAX = 1024 * 1024
export const HOOK_ID_PATTERN = /^[a-z0-9]{8}$/

export const HOOK_EVENTS = ['before-send', 'run-start', 'before-tool-call', 'after-tool-call', 'after-reply', 'run-end'] as const
export const HOOK_VERBS = ['deny', 'context'] as const
export const HOOK_WHEN_KEYS = ['textContains', 'detectors', 'modes', 'tools', 'classes', 'outcomes'] as const
export const HOOK_MODES = ['utility', 'hybrid'] as const
export const HOOK_DETECTORS = ['private-key', 'api-key'] as const

export type HookEventId = typeof HOOK_EVENTS[number]
export type HookVerb = typeof HOOK_VERBS[number]
export type HookWhenKey = typeof HOOK_WHEN_KEYS[number]
export type HookMode = typeof HOOK_MODES[number]
export type HookDetectorId = typeof HOOK_DETECTORS[number]

export interface EventRule {
    readonly verbs: readonly HookVerb[]
    readonly when: readonly HookWhenKey[]
    readonly outcomes?: readonly string[]
}

function eventRule(verbs: HookVerb[], when: HookWhenKey[], outcomes?: string[]): EventRule {
    Object.freeze(verbs)
    Object.freeze(when)
    if (outcomes !== undefined) {
        Object.freeze(outcomes)
        return Object.freeze({ verbs, when, outcomes })
    }
    return Object.freeze({ verbs, when })
}

export const EVENT_RULES: Readonly<Record<HookEventId, EventRule>> = Object.freeze({
    'before-send': eventRule(['deny', 'context'], ['textContains', 'detectors', 'modes']),
    'run-start': eventRule(['context'], ['modes']),
    'before-tool-call': eventRule(['deny'], ['tools', 'classes']),
    'after-tool-call': eventRule(['context'], ['tools', 'classes', 'outcomes'], ['ran', 'error']),
    'after-reply': eventRule(['context'], ['textContains', 'modes']),
    'run-end': eventRule(['context'], ['outcomes', 'modes'], ['done', 'stopped', 'failed', 'capped-rounds', 'capped-errors']),
})

export type HookRule = {
    id: string
    label: string
    on: string
    do: string
    when?: Record<string, unknown>
    text?: string
    off?: boolean
    from?: { preset: string, version: string }
    at?: number
    [key: string]: unknown
}

export type HooksBlock = { v: 1, rules?: unknown[], [key: string]: unknown }

export interface CompiledWhen {
    /** Folded with the same key as the event text. */
    textContains?: string[]
    detectors?: HookDetectorId[]
    modes?: HookMode[]
    tools?: string[]
    classes?: string[]
    outcomes?: string[]
}

export interface CompiledRule {
    readonly index: number
    readonly id: string
    readonly label: string
    readonly on: HookEventId
    readonly do: HookVerb
    readonly text: string | null
    readonly off: boolean
    readonly when: CompiledWhen
}

export interface RuleIssue {
    index: number
    /** The stored element itself; never copied, frozen or written. */
    entry: unknown
    kind: 'newer' | 'corrupt'
}

export interface HooksRead {
    state: 'absent' | 'ok' | 'locked'
    lock?: 'newer' | 'corrupt' | 'config'
    rules: CompiledRule[]
    /** Context rules this build cannot read; they never run and never lock. */
    skipped: RuleIssue[]
    /** Rules this build cannot read that could deny; the block is locked while any exists. */
    blocking: RuleIssue[]
}

export interface HookText {
    readonly raw: string
    readonly folded: string
    readonly oversize: boolean
}

export interface HookFacts {
    readonly event: HookEventId
    readonly text?: HookText
    readonly mode?: string
    readonly tool?: string
    readonly cap?: string
    readonly base?: string
    readonly outcome?: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** The comparison key of `textContains`: the same key deny paths use (NFC, lower case, final sigma folded). */
function fold(text: string): string {
    return workspacePathKey(text).replace(/ς/g, 'σ')
}

function frozenEmpty<T>(): T[] {
    const list: T[] = []
    Object.freeze(list)
    return list
}

export const HOOKS_ABSENT: HooksRead = Object.freeze({
    state: 'absent', rules: frozenEmpty<CompiledRule>(), skipped: frozenEmpty<RuleIssue>(), blocking: frozenEmpty<RuleIssue>(),
})

export const HOOKS_LOCKED_CONFIG: HooksRead = Object.freeze({
    state: 'locked', lock: 'config', rules: frozenEmpty<CompiledRule>(), skipped: frozenEmpty<RuleIssue>(), blocking: frozenEmpty<RuleIssue>(),
})

function blockLocked(lock: 'newer' | 'corrupt'): HooksRead {
    return { state: 'locked', lock, rules: [], skipped: [], blocking: [] }
}

/**
 * The lock of a read that locked on the block as a whole (no rule was read), or null. A lock that comes from rules always
 * has at least one blocking issue.
 */
export function blockLock(read: HooksRead): 'newer' | 'corrupt' | 'config' | null {
    return read.state === 'locked' && read.lock !== undefined && read.skipped.length === 0 && read.blocking.length === 0
        ? read.lock
        : null
}

// ---- vocabulary guards ----

export function isHookEventId(value: unknown): value is HookEventId {
    return typeof value === 'string' && (HOOK_EVENTS as readonly string[]).includes(value)
}

export function isHookVerb(value: unknown): value is HookVerb {
    return typeof value === 'string' && (HOOK_VERBS as readonly string[]).includes(value)
}

function isWhenKey(value: string): value is HookWhenKey {
    return (HOOK_WHEN_KEYS as readonly string[]).includes(value)
}

export function isHookMode(value: unknown): value is HookMode {
    return typeof value === 'string' && (HOOK_MODES as readonly string[]).includes(value)
}

export function isHookDetector(value: unknown): value is HookDetectorId {
    return typeof value === 'string' && (HOOK_DETECTORS as readonly string[]).includes(value)
}

function isStringList(value: unknown): value is string[] {
    if (!Array.isArray(value)) {
        return false
    }
    for (let i = 0; i < value.length; i++) {
        if (typeof value[i] !== 'string') {
            return false
        }
    }
    return true
}

// ---- cleaning ----

/**
 * Text as it is stored and as it is shown to the model: bidi controls removed, each run of control characters and line or
 * paragraph separators one space, trimmed. A multi-line text cannot start a line of its own.
 */
export function cleanHookText(text: string): string {
    return text
        .replace(/[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, '')
        .replace(/[\u0000-\u001F\u007F-\u009F\u2028\u2029]+/g, ' ')
        .trim()
}

export function clipCodePoints(text: string, max: number): string {
    if (text.length <= max) {
        return text
    }
    const points = Array.from(text)
    return points.length <= max ? text : points.slice(0, max).join('')
}

/** Whether `text` has more than `max` code points, without splitting a text that cannot exceed it. */
function overCodePoints(text: string, max: number): boolean {
    if (text.length <= max) {
        return false
    }
    let count = 0
    for (const _ of text) {
        count++
        if (count > max) {
            return true
        }
    }
    return false
}

// ---- reading ----

type RuleClass = { compiled: CompiledRule } | { issue: 'newer' | 'corrupt' }

/** Whether the rule holds something this build cannot judge: a later build wrote it (E3-1, checked before corrupt). */
function isNewerRule(raw: Record<string, unknown>): boolean {
    const on = raw.on
    const verb = raw.do
    const when = raw.when
    const onKnown = isHookEventId(on)
    const verbKnown = isHookVerb(verb)
    if (typeof on === 'string' && !onKnown) {
        return true
    }
    if (typeof verb === 'string' && !verbKnown) {
        return true
    }
    if (isRecord(when)) {
        const allowed: readonly string[] | null = onKnown ? EVENT_RULES[on].when : null
        for (const key of Object.keys(when)) {
            if (!isWhenKey(key)) {
                return true
            }
            if (allowed !== null && !allowed.includes(key)) {
                return true
            }
            const list = when[key]
            if (!isStringList(list)) {
                continue
            }
            if (list.length > HOOK_LIST_READ_MAX) {
                return true
            }
            const outcomes = onKnown ? EVENT_RULES[on].outcomes : undefined
            for (const item of list) {
                if (key === 'textContains' && overCodePoints(item, HOOK_LITERAL_READ_MAX)) {
                    return true
                }
                if (key === 'detectors' && !isHookDetector(item)) {
                    return true
                }
                if (key === 'modes' && !isHookMode(item)) {
                    return true
                }
                if (key === 'classes' && !isCapabilityClass(item)) {
                    return true
                }
                if (key === 'outcomes' && outcomes !== undefined && !outcomes.includes(item)) {
                    return true
                }
            }
        }
    }
    if (onKnown && verbKnown && !EVENT_RULES[on].verbs.includes(verb)) {
        return true
    }
    return false
}

/** Whether a known key of a rule this build reads has a type no build writes. */
function isCorruptRule(raw: Record<string, unknown>, duplicate: boolean): boolean {
    if (typeof raw.id !== 'string' || !HOOK_ID_PATTERN.test(raw.id) || duplicate) {
        return true
    }
    if (typeof raw.on !== 'string' || typeof raw.do !== 'string') {
        return true
    }
    const when = raw.when
    if (when !== undefined) {
        if (!isRecord(when)) {
            return true
        }
        for (const key of HOOK_WHEN_KEYS) {
            if (Object.hasOwn(when, key) && !isStringList(when[key])) {
                return true
            }
        }
    }
    if (typeof raw.label !== 'string' || cleanHookText(raw.label) === '') {
        return true
    }
    if (raw.text !== undefined && typeof raw.text !== 'string') {
        return true
    }
    if (raw.off !== undefined && typeof raw.off !== 'boolean') {
        return true
    }
    if (raw.do === 'context' && (typeof raw.text !== 'string' || cleanHookText(raw.text) === '')) {
        return true
    }
    return false
}

/** Copies every list into a new array: the compiled rule holds no reference into the stored record. */
function compileWhen(when: Record<string, unknown>): CompiledWhen {
    const compiled: CompiledWhen = {}
    for (const key of HOOK_WHEN_KEYS) {
        if (!Object.hasOwn(when, key)) {
            continue
        }
        const list = when[key]
        if (!isStringList(list)) {
            continue
        }
        const copy: string[] = []
        for (let i = 0; i < list.length; i++) {
            copy.push(key === 'textContains' ? fold(list[i]) : list[i])
        }
        if (key === 'detectors') {
            compiled.detectors = copy.filter(isHookDetector)
        } else if (key === 'modes') {
            compiled.modes = copy.filter(isHookMode)
        } else {
            compiled[key] = copy
        }
    }
    return compiled
}

function classifyRule(raw: unknown, index: number, seenIds: Set<string>): RuleClass {
    if (!isRecord(raw)) {
        return { issue: 'corrupt' }
    }
    let duplicate = false
    if (typeof raw.id === 'string') {
        duplicate = seenIds.has(raw.id)
        seenIds.add(raw.id)
    }
    if (isNewerRule(raw)) {
        return { issue: 'newer' }
    }
    if (isCorruptRule(raw, duplicate)) {
        return { issue: 'corrupt' }
    }
    const on = raw.on
    const verb = raw.do
    const label = raw.label
    if (!isHookEventId(on) || !isHookVerb(verb) || typeof raw.id !== 'string' || typeof label !== 'string') {
        return { issue: 'corrupt' }
    }
    const text = typeof raw.text === 'string' ? cleanHookText(raw.text) : ''
    return {
        compiled: {
            index,
            id: raw.id,
            label: clipCodePoints(cleanHookText(label), HOOK_LABEL_MAX),
            on,
            do: verb,
            text: text === '' ? null : clipCodePoints(text, HOOK_TEXT_MAX),
            off: raw.off === true,
            when: isRecord(raw.when) ? compileWhen(raw.when) : {},
        },
    }
}

/**
 * Reads `config.hooks` of a workspace config. A block this build cannot read locks and is never read as empty. An
 * unreadable context rule is skipped; any other unreadable rule blocks. Never throws and never writes, freezes or keeps a
 * reference into the stored record.
 */
export function readHooks(config: unknown): HooksRead {
    try {
        if (config === undefined) {
            return HOOKS_ABSENT
        }
        if (!isRecord(config)) {
            return HOOKS_LOCKED_CONFIG
        }
        const hooks = config.hooks
        if (hooks === undefined) {
            return HOOKS_ABSENT
        }
        const configVersion = config.v
        if (typeof configVersion === 'number' && Number.isInteger(configVersion) && configVersion > 1) {
            return blockLocked('newer')
        }
        if (configVersion !== 1) {
            return HOOKS_LOCKED_CONFIG
        }
        if (!isRecord(hooks)) {
            return blockLocked('corrupt')
        }
        const version = hooks.v
        if (typeof version === 'number' && Number.isInteger(version) && version > 1) {
            return blockLocked('newer')
        }
        if (version !== 1) {
            return blockLocked('corrupt')
        }
        const list: unknown = hooks.rules
        if (list !== undefined && !Array.isArray(list)) {
            return blockLocked('corrupt')
        }
        const stored: unknown[] = Array.isArray(list) ? list : []
        if (stored.length > HOOK_RULES_READ_MAX) {
            return blockLocked('newer')
        }
        const rules: CompiledRule[] = []
        const skipped: RuleIssue[] = []
        const blocking: RuleIssue[] = []
        const seenIds = new Set<string>()
        for (let index = 0; index < stored.length; index++) {
            const entry: unknown = stored[index]
            const result = classifyRule(entry, index, seenIds)
            if ('compiled' in result) {
                rules.push(result.compiled)
                continue
            }
            const issue: RuleIssue = { index, entry, kind: result.issue }
            if (isRecord(entry) && entry.do === 'context') {
                skipped.push(issue)
            } else {
                blocking.push(issue)
            }
        }
        if (blocking.length > 0) {
            return { state: 'locked', lock: blocking.some(issue => issue.kind === 'newer') ? 'newer' : 'corrupt', rules, skipped, blocking }
        }
        return { state: 'ok', rules, skipped, blocking }
    } catch {
        return HOOKS_LOCKED_CONFIG
    }
}

// ---- matching ----

/**
 * The event text, folded once per event. A text over the scan bound is not folded and is not searched: `oversize` makes a
 * deny rule on text match and a context rule not (fail closed).
 */
export function prepareHookText(text: string): HookText {
    if (text.length > HOOK_TEXT_SCAN_MAX) {
        return { raw: '', folded: '', oversize: true }
    }
    return { raw: text, folded: fold(text.normalize('NFC')), oversize: false }
}

const DETECTORS: Readonly<Record<HookDetectorId, RegExp>> = {
    'private-key': /(?<![A-Za-z0-9_-])-----BEGIN [A-Z ]{0,40}PRIVATE KEY-----/,
    'api-key': /(?<![A-Za-z0-9_-])(?:sk-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{36}|xox[abpr]-[A-Za-z0-9-]{10,})/,
}

function requireText(facts: HookFacts): HookText {
    if (facts.text === undefined) {
        throw new TypeError('hook match needs the event text')
    }
    return facts.text
}

/**
 * Whether a compiled rule applies to the facts of one event. Every present `when` key must hold; inside a list any entry
 * may. No `when` matches every occurrence of the event. A fact a present key needs but the caller did not give throws, so
 * the caller fails closed. It never folds or normalizes: `facts.text` is prepared once per event.
 */
export function matchRule(rule: CompiledRule, facts: HookFacts): boolean {
    if (rule.off || rule.on !== facts.event) {
        return false
    }
    const when = rule.when
    if (when.textContains !== undefined) {
        const text = requireText(facts)
        const holds = text.oversize
            ? rule.do === 'deny'
            : when.textContains.some(literal => text.folded.indexOf(literal) !== -1)
        if (!holds) {
            return false
        }
    }
    if (when.detectors !== undefined) {
        const text = requireText(facts)
        const holds = text.oversize
            ? rule.do === 'deny'
            : when.detectors.some(id => DETECTORS[id].test(text.raw))
        if (!holds) {
            return false
        }
    }
    if (when.modes !== undefined) {
        const mode = facts.mode
        if (mode === undefined) {
            throw new TypeError('hook match needs the mode')
        }
        if (!(when.modes as readonly string[]).includes(mode)) {
            return false
        }
    }
    if (when.tools !== undefined) {
        const tool = facts.tool
        if (tool === undefined) {
            throw new TypeError('hook match needs the tool')
        }
        if (!when.tools.includes(tool)) {
            return false
        }
    }
    if (when.classes !== undefined) {
        const { cap, base } = facts
        if (cap === undefined && base === undefined) {
            throw new TypeError('hook match needs the capability class')
        }
        if (!when.classes.some(id => id === cap || id === base)) {
            return false
        }
    }
    if (when.outcomes !== undefined) {
        const outcome = facts.outcome
        if (outcome === undefined) {
            throw new TypeError('hook match needs the outcome')
        }
        if (!when.outcomes.includes(outcome)) {
            return false
        }
    }
    return true
}
