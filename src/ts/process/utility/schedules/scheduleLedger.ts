/**
 * The pure rules of the scheduled-run ledger kept in the schedule state file: the owner of a claim, how a claim is classified
 * against the page that reads it, the shape of a run entry, the daily counters and the caps. No value import: the restore step's
 * module graph reaches this file, so it stays free of the store, the database and the model list.
 *
 * `claimed` is a run-only state: a reminder entry is `notified` or `missed`, never `claimed`. That is why a scan of every ledger
 * entry for `claimed` can only meet a run.
 */

export type ScheduleOwner = { host: string, incarnation: string, instance: string }
export type ScheduleRunState = 'claimed' | 'done' | 'failed' | 'skipped' | 'missed'
/** Why a running run is stopped from outside: a restore replaces the profile, or the host's claim row carries a cancel mark. */
export type ScheduleAbortCause = 'restore' | 'cancelled'

/** What a page makes of the owner of a `claimed` entry. */
export type ClaimClass = 'own-live' | 'own-stranded' | 'abandoned' | 'pending-instance' | 'other-host'

export type ScheduleRunEntry = {
    slot: string
    slotAt: number
    state: ScheduleRunState
    reason?: string
    at: number
    owner: ScheduleOwner | null
    attempts?: number
}
export type ScheduleEntryRead = { kind: 'run', entry: ScheduleRunEntry } | { kind: 'opaque' }

/** An outcome the caller must tell the person about: a claim that never finished, or an earlier outcome not yet reported. */
export type ScheduleOutcomeReport = { id: string, slot: string, slotAt: number, state: ScheduleRunState, reason?: string, at: number }

export type ScheduleCaps = { replyTokens: number, minutes: number, runsPerDay: number, tokensPerDay: number, maxSchedules: number, lateMinutes: number }
export type ScheduleDay = { date: string, runs: number, tokens: number }
export type ScheduleDayRead = { kind: 'absent' } | { kind: 'day', day: ScheduleDay } | { kind: 'unreadable' }

type CapRange = { fallback: number, min: number }
/**
 * The starting value and the smallest value of each limit. There is no largest one (MC-17084). A stored 0 means "no limit";
 * a build up to 0.1.6 reads 0 as its smallest value and a larger number as its own maximum, and keeps what is stored.
 */
export const CAP_RANGES: Readonly<Record<keyof ScheduleCaps, CapRange>> = {
    replyTokens: { fallback: 1000, min: 100 },
    minutes: { fallback: 5, min: 1 },
    runsPerDay: { fallback: 10, min: 1 },
    tokensPerDay: { fallback: 100000, min: 1000 },
    maxSchedules: { fallback: 20, min: 1 },
    lateMinutes: { fallback: 15, min: 1 },
}
/** The longest wait one timer takes; a longer one would fire at once. */
const TIMER_MAX_MS = 2 ** 31 - 1
const DAY_DATE = /^\d{4}-\d{2}-\d{2}$/
const RUN_STATES: readonly string[] = ['claimed', 'done', 'failed', 'skipped', 'missed']

export function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** A shallow copy without a prototype, so an id such as `__proto__` is an ordinary key. */
export function copyRecord(source: Record<string, unknown> | undefined): Record<string, unknown> {
    const out = Object.create(null) as Record<string, unknown>
    if (source !== undefined) {
        for (const key of Object.keys(source)) {
            Object.defineProperty(out, key, { value: source[key], enumerable: true, writable: true, configurable: true })
        }
    }
    return out
}

export function setMember(target: Record<string, unknown>, key: string, value: unknown): void {
    Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true })
}

/** The own member `key` of a stored map, never one inherited from `Object.prototype`. */
export function ownMember(map: Record<string, unknown>, key: string): unknown {
    return Object.hasOwn(map, key) ? map[key] : undefined
}

/** The stored `ledger` member of a state view: the map, `undefined` when absent, `null` when it is not an object. */
export function ledgerOf(view: Record<string, unknown>): Record<string, unknown> | undefined | null {
    const ledger = view.ledger
    if (ledger === undefined) {
        return undefined
    }
    return isRecord(ledger) ? ledger : null
}

function isFiniteNumber(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value)
}

/** The registry key of one slot of one schedule; the instant is part of it, so two readings of one local time stay apart. */
export function claimKey(id: string, slot: string, slotAt: number): string {
    return JSON.stringify([id, slot, slotAt])
}

export function readOwner(value: unknown): ScheduleOwner | null {
    if (!isRecord(value) || typeof value.host !== 'string' || typeof value.incarnation !== 'string' || typeof value.instance !== 'string') {
        return null
    }
    return { host: value.host, incarnation: value.incarnation, instance: value.instance }
}

/** Three equal strings; anything else is never equal, an absent or malformed owner included. */
export function ownersEqual(a: unknown, b: unknown): boolean {
    const left = readOwner(a)
    const right = readOwner(b)
    return left !== null && right !== null && left.host === right.host && left.incarnation === right.incarnation && left.instance === right.instance
}

export function ownerRecord(owner: ScheduleOwner): Record<string, unknown> {
    return { host: owner.host, incarnation: owner.incarnation, instance: owner.instance }
}

/**
 * What the page `current` makes of a `claimed` entry's `owner`. A missing or malformed owner is abandoned (nobody can finish
 * it). The same host in another incarnation is abandoned; the same incarnation in another instance and every other host are
 * kept for their own page.
 */
export function classifyClaim(owner: unknown, current: ScheduleOwner, inFlight: boolean): ClaimClass {
    const read = readOwner(owner)
    if (read === null) {
        return 'abandoned'
    }
    if (read.host !== current.host) {
        return 'other-host'
    }
    if (read.incarnation !== current.incarnation) {
        return 'abandoned'
    }
    if (read.instance !== current.instance) {
        return 'pending-instance'
    }
    return inFlight ? 'own-live' : 'own-stranded'
}

/**
 * The run-entry shape of a stored value: `claimed|done|failed|skipped|missed` with a string `slot` and finite `slotAt` and `at`.
 * It checks shape only and cannot tell actions apart.
 */
export function readRunEntry(value: unknown): ScheduleEntryRead {
    if (!isRecord(value) || typeof value.slot !== 'string' || !isFiniteNumber(value.slotAt) || !isFiniteNumber(value.at)
        || typeof value.state !== 'string' || !RUN_STATES.includes(value.state)) {
        return { kind: 'opaque' }
    }
    const entry: ScheduleRunEntry = {
        slot: value.slot, slotAt: value.slotAt, state: value.state as ScheduleRunState, at: value.at, owner: readOwner(value.owner),
    }
    if (typeof value.reason === 'string') {
        entry.reason = value.reason
    }
    if (isFiniteNumber(value.attempts)) {
        entry.attempts = value.attempts
    }
    return { kind: 'run', entry }
}

/** The value in force for a stored finite one: exactly 0 is "no limit", anything else is a whole number from the smallest value up. */
export function capValue(name: keyof ScheduleCaps, stored: number): number {
    return stored === 0 ? 0 : Math.min(Number.MAX_SAFE_INTEGER, Math.max(CAP_RANGES[name].min, Math.floor(stored)))
}

/** Whether `used` has reached the limit `cap`; never for a limit that is off. */
export function capReached(used: number, cap: number): boolean {
    return cap !== 0 && used >= cap
}

/** What is left of the limit `cap`, or null when it is off. */
export function capLeft(used: number, cap: number): number | null {
    return cap === 0 ? null : cap - used
}

/** The stricter of two values of one limit. */
export function stricterCap(a: number, b: number): number {
    return a === 0 ? b : b === 0 ? a : Math.min(a, b)
}

/** The reply length of a request: the preset's own within the limit; undefined (the app's setting) when neither sets one. */
export function cappedReplyTokens(preset: number | undefined, cap: number): number | undefined {
    return cap === 0 ? preset : Math.min(preset ?? cap, cap)
}

/** The time limit of a run as a timer takes it, or null when it is off. */
export function capMinutesMs(minutes: number): number | null {
    return minutes === 0 ? null : Math.min(TIMER_MAX_MS, minutes * 60_000)
}

/**
 * The late start for `slot`, given the key of the schedule's last recorded slot. After a move to a zone further west a slot that
 * was dealt with comes round again at a later instant. It may run on time there, but it was not missed, so a longer late start
 * than the starting value never brings it back.
 */
export function lateMinutesFor(slot: string, lastSlot: string | null, lateMinutes: number): number {
    return slot === lastSlot ? stricterCap(lateMinutes, CAP_RANGES.lateMinutes.fallback) : lateMinutes
}

/** Whether a slot at `slotAt` may no longer start at `now`; never with the limit off (0). The edge is inclusive. */
export function tooLate(slotAt: number, now: number, lateMinutes: number): boolean {
    return lateMinutes !== 0 && now > slotAt + lateMinutes * 60_000
}

/** The caps member: an absent or non-finite value reads the default, a finite one as `capValue` says. */
export function capsOf(raw: unknown): ScheduleCaps {
    const source = isRecord(raw) ? raw : {}
    const out = {} as ScheduleCaps
    for (const name of Object.keys(CAP_RANGES) as (keyof ScheduleCaps)[]) {
        const value = Object.hasOwn(source, name) ? source[name] : undefined
        out[name] = isFiniteNumber(value) ? capValue(name, value) : CAP_RANGES[name].fallback
    }
    return out
}

/**
 * The day counters. Readable: absent, or a plain object with a `YYYY-MM-DD` `date`, finite non-negative `tokens` and a finite
 * non-negative integer `runs`. Anything else that is present is unreadable.
 */
export function dayOf(raw: unknown): ScheduleDayRead {
    if (raw === undefined) {
        return { kind: 'absent' }
    }
    if (!isRecord(raw) || typeof raw.date !== 'string' || !DAY_DATE.test(raw.date) || !isFiniteNumber(raw.tokens) || raw.tokens < 0
        || !isFiniteNumber(raw.runs) || raw.runs < 0 || !Number.isInteger(raw.runs)) {
        return { kind: 'unreadable' }
    }
    return { kind: 'day', day: { date: raw.date, runs: raw.runs, tokens: raw.tokens } }
}

/** The device-local calendar day of an instant as `YYYY-MM-DD`. */
export function localDayKey(now: number): string {
    const date = new Date(now)
    const pad = (value: number, width: number) => String(value).padStart(width, '0')
    return `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1, 2)}-${pad(date.getDate(), 2)}`
}

/** The counters of the day `key`: the stored ones when they are of that day, zeros otherwise. */
export function rollDay(read: ScheduleDayRead, key: string): ScheduleDay {
    return read.kind === 'day' && read.day.date === key ? { ...read.day } : { date: key, runs: 0, tokens: 0 }
}

/** The stored `day` member with the counters replaced; members this build does not know stay. */
export function dayRecord(rawDay: unknown, day: ScheduleDay): Record<string, unknown> {
    const out = copyRecord(isRecord(rawDay) ? rawDay : undefined)
    setMember(out, 'date', day.date)
    setMember(out, 'runs', day.runs)
    setMember(out, 'tokens', day.tokens)
    return out
}

/** Whether an outcome in this state is told to the person: a finished run is not, and a claim has no outcome yet. */
export function isReportable(state: ScheduleRunState): boolean {
    return state === 'failed' || state === 'skipped' || state === 'missed'
}

/** Whether a stored entry carries the mark that its outcome was shown and acknowledged. */
export function isMarked(raw: unknown): boolean {
    return isRecord(raw) && raw.reported === true
}

/** The reason of a slot the person ran by hand (Run now): stored as `done` with this reason, so no new state value exists. */
export const BY_YOU_REASON = 'by-you'

/** The skipped reasons an ordinary send can honour, so Run now is offered for them; every other skipped reason is not offered. */
export const RUN_NOW_SKIP_REASONS: readonly string[] = ['paused', 'needs-confirmation', 'preset', 'cap-runs', 'cap-tokens', 'prompt-too-long', 'runner-plugin-model']

/** Whether an entry is a slot the person ran by hand. */
export function isDoneByYou(entry: ScheduleRunEntry | null): boolean {
    return entry !== null && entry.state === 'done' && entry.reason === BY_YOU_REASON
}

/** Whether an outcome of this state and reason is one Run now is offered for: `missed`, or `skipped` with a listed reason. */
export function isRunNowOutcome(state: ScheduleRunState, reason: string | undefined | null): boolean {
    if (state === 'missed') {
        return true
    }
    return state === 'skipped' && typeof reason === 'string' && RUN_NOW_SKIP_REASONS.includes(reason)
}

/** A stored entry set to `failed: interrupted`, every other member kept except the shown mark, which belongs to the state it replaces. */
export function interruptedRecord(raw: Record<string, unknown>, at: number): Record<string, unknown> {
    const out = copyRecord(raw)
    delete out.reported
    setMember(out, 'state', 'failed')
    setMember(out, 'reason', 'interrupted')
    setMember(out, 'at', at)
    return out
}

export function interruptedReport(id: string, entry: ScheduleRunEntry, at: number): ScheduleOutcomeReport {
    return { id, slot: entry.slot, slotAt: entry.slotAt, state: 'failed', reason: 'interrupted', at }
}

/** The report of an outcome as stored. */
export function outcomeReport(id: string, entry: ScheduleRunEntry): ScheduleOutcomeReport {
    const report: ScheduleOutcomeReport = { id, slot: entry.slot, slotAt: entry.slotAt, state: entry.state, at: entry.at }
    if (entry.reason !== undefined) {
        report.reason = entry.reason
    }
    return report
}
