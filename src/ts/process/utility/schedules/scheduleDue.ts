/**
 * The due calculator of a scheduled run: pure, with the clock and the time zone injected. It decides which slot of a wall-clock
 * trigger is due now, never what to do about it.
 *
 * A slot is a local date and time in `zone`, keyed `YYYY-MM-DDTHH:mm`, and an instant. Every comparison (floor, last slot, now)
 * is by instant, never by key, so the repeated hour of a fall-back does not make today's slot look like a later one. A local time
 * that does not exist (a spring-forward gap) is the first instant after the gap; one that occurs twice (a fall-back overlap) is
 * its first instance. Two slots on one instant (two times of one day in a gap) are one slot, under the earliest key. Of several
 * slots at or before `now` only the latest counts; an earlier one never runs.
 *
 * The floor is exclusive: no slot at or before `max(floorAt, last.slotAt)` is due. `clock-changed` means the stored last slot is
 * after `now`, or was recorded more than `CLOCK_SKEW_MS` in the future: the clock moved back and nothing is due until it catches
 * up. An invalid `zone` makes the calculator throw (`RangeError`); the caller treats that as not due.
 */

/** The steps in hours an `hours` repeat may use. */
export const HOUR_STEPS = [1, 2, 3, 4, 6, 8, 12] as const
export type HourStep = typeof HOUR_STEPS[number]

export function isHourStep(value: unknown): value is HourStep {
    return HOUR_STEPS.some((step) => step === value)
}

/** A day of the month, 1 to 31; a shorter month takes its last day. */
export function isMonthDay(value: unknown): value is number {
    return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 31
}

export type WallRepeat =
    | { kind: 'once', date: string }
    | { kind: 'daily' }
    | { kind: 'weekdays' }
    | { kind: 'weekly', days: number[] }
    | { kind: 'hours', every: HourStep }
    | { kind: 'monthly', day: number }
export type WallTrigger = { kind: 'wall', time: { h: number, m: number }, repeat: WallRepeat }

export type DueLast = { slotAt: number, at: number }
export type DueInput = { trigger: WallTrigger, zone: string, now: number, floorAt: number, last: DueLast | null }
export type DueResult =
    | { kind: 'due', slot: string, slotAt: number }
    | { kind: 'clock-changed' }
    | { kind: 'idle', nextAt: number | null }

const DAY_MS = 24 * 60 * 60 * 1000
/** How far a recorded outcome may lie ahead of the clock before the clock counts as set back. */
export const CLOCK_SKEW_MS = 15 * 60 * 1000
/**
 * How many local days before and after today are searched for a repeating trigger's slots: enough to reach the slot before and the
 * slot after today's. An `hours` repeat has a slot on every day, so one day is enough; two monthly slots are at most 31 days apart.
 */
function searchDays(repeat: WallRepeat): number {
    switch (repeat.kind) {
        case 'hours': return 1
        case 'monthly': return 32
        default: return 8
    }
}

type LocalFields = { y: number, mo: number, d: number, h: number, mi: number, s: number }
type LocalDate = { y: number, mo: number, d: number }
type Slot = { key: string, at: number }

const formatters = new Map<string, Intl.DateTimeFormat>()

function formatterFor(zone: string): Intl.DateTimeFormat {
    let found = formatters.get(zone)
    if (found === undefined) {
        found = new Intl.DateTimeFormat('en-US', {
            timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
        })
        formatters.set(zone, found)
    }
    return found
}

function localFields(instant: number, zone: string): LocalFields {
    const out: LocalFields = { y: 0, mo: 0, d: 0, h: 0, mi: 0, s: 0 }
    for (const part of formatterFor(zone).formatToParts(new Date(instant))) {
        const value = Number(part.value)
        switch (part.type) {
            case 'year': out.y = value; break
            case 'month': out.mo = value; break
            case 'day': out.d = value; break
            case 'hour': out.h = value === 24 ? 0 : value; break
            case 'minute': out.mi = value; break
            case 'second': out.s = value; break
        }
    }
    return out
}

/**
 * The wall clock of `instant` in `zone`: the calendar date `YYYY-MM-DD` and the hour and minute. Throws on a zone Intl does not
 * know, as the due reads do.
 */
export function wallFieldsAt(instant: number, zone: string): { date: string, h: number, m: number } {
    const fields = localFields(instant, zone)
    return { date: dateKey({ y: fields.y, mo: fields.mo, d: fields.d }), h: fields.h, m: fields.mi }
}

/** The zone's offset from UTC at `instant`, in milliseconds. */
function offsetAt(instant: number, zone: string): number {
    const f = localFields(instant, zone)
    return Date.UTC(f.y, f.mo - 1, f.d, f.h, f.mi, f.s) - Math.floor(instant / 1000) * 1000
}

function pad(value: number, width = 2): string {
    return String(value).padStart(width, '0')
}

function dateKey(date: LocalDate): string {
    return `${pad(date.y, 4)}-${pad(date.mo)}-${pad(date.d)}`
}

function addDays(date: LocalDate, days: number): LocalDate {
    const moved = new Date(Date.UTC(date.y, date.mo - 1, date.d + days))
    return { y: moved.getUTCFullYear(), mo: moved.getUTCMonth() + 1, d: moved.getUTCDate() }
}

function weekdayOf(date: LocalDate): number {
    return new Date(Date.UTC(date.y, date.mo - 1, date.d)).getUTCDay()
}

/** The instant of the local time `h:mi` on `date` in `zone`, by the gap and overlap rules above. */
function localToInstant(date: LocalDate, h: number, mi: number, zone: string): number {
    const guess = Date.UTC(date.y, date.mo - 1, date.d, h, mi)
    const offsets = [...new Set([offsetAt(guess - DAY_MS, zone), offsetAt(guess + DAY_MS, zone)])]
    const valid: number[] = []
    for (const offset of offsets) {
        const instant = guess - offset
        const f = localFields(instant, zone)
        if (f.y === date.y && f.mo === date.mo && f.d === date.d && f.h === h && f.mi === mi) {
            valid.push(instant)
        }
    }
    if (valid.length > 0) {
        return Math.min(...valid)
    }
    // A gap: the first instant whose offset is the later one.
    const before = Math.min(...offsets)
    const after = Math.max(...offsets)
    let high = guess - before
    let low = guess - after
    while (high - low > 1) {
        const middle = Math.floor((low + high) / 2)
        if (offsetAt(middle, zone) === after) {
            high = middle
        } else {
            low = middle
        }
    }
    return high
}

function onDate(repeat: WallRepeat, date: LocalDate): boolean {
    switch (repeat.kind) {
        case 'once': return repeat.date === dateKey(date)
        case 'daily': return true
        case 'weekdays': {
            const day = weekdayOf(date)
            return day >= 1 && day <= 5
        }
        case 'weekly': return repeat.days.includes(weekdayOf(date))
        case 'hours': return true
        case 'monthly': return date.d === Math.min(repeat.day, new Date(Date.UTC(date.y, date.mo, 0)).getUTCDate())
    }
}

/** The hours of one local day at which `repeat` runs, from `h` on; never past midnight. */
export function dayHours(h: number, repeat: WallRepeat): number[] {
    if (repeat.kind !== 'hours') {
        return [h]
    }
    const hours: number[] = []
    for (let hour = h; hour < 24; hour += repeat.every) {
        hours.push(hour)
    }
    return hours
}

function slotsOn(trigger: WallTrigger, date: LocalDate, zone: string): Slot[] {
    const { h, m } = trigger.time
    return dayHours(h, trigger.repeat).map((hour) => ({
        key: `${dateKey(date)}T${pad(hour)}:${pad(m)}`,
        at: localToInstant(date, hour, m, zone),
    }))
}

/** `slots` by instant, keeping the first of equal instants. */
function distinctSlots(slots: readonly Slot[]): Slot[] {
    const out: Slot[] = []
    for (const slot of [...slots].sort((a, b) => a.at - b.at)) {
        if (out.length === 0 || out[out.length - 1].at < slot.at) {
            out.push(slot)
        }
    }
    return out
}

/** The slots of `trigger` around `now`, earliest first: a window of local days for a repeating trigger, the one date of `once`. */
function slotsAround(trigger: WallTrigger, zone: string, now: number): Slot[] {
    const repeat = trigger.repeat
    if (repeat.kind === 'once') {
        const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(repeat.date)
        if (match === null) {
            return []
        }
        return distinctSlots(slotsOn(trigger, { y: Number(match[1]), mo: Number(match[2]), d: Number(match[3]) }, zone))
    }
    const f = localFields(now, zone)
    const today: LocalDate = { y: f.y, mo: f.mo, d: f.d }
    const slots: Slot[] = []
    const span = searchDays(repeat)
    for (let offset = -span; offset <= span; offset++) {
        const date = addDays(today, offset)
        if (onDate(repeat, date)) {
            slots.push(...slotsOn(trigger, date, zone))
        }
    }
    return distinctSlots(slots)
}

function isFiniteNumber(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value)
}

/** The wall trigger of a stored `trigger` member, or null when it is not in the shape the `run` rule accepts. */
export function readWallTrigger(value: unknown): WallTrigger | null {
    if (typeof value !== 'object' || value === null) {
        return null
    }
    const { kind, time, repeat } = value as { kind?: unknown, time?: unknown, repeat?: unknown }
    if (kind !== 'wall' || typeof time !== 'object' || time === null || typeof repeat !== 'object' || repeat === null) {
        return null
    }
    const { h, m } = time as { h?: unknown, m?: unknown }
    if (!isFiniteNumber(h) || !isFiniteNumber(m)) {
        return null
    }
    const rep = repeat as { kind?: unknown, date?: unknown, days?: unknown, every?: unknown, day?: unknown }
    switch (rep.kind) {
        case 'once': return typeof rep.date === 'string' ? { kind: 'wall', time: { h, m }, repeat: { kind: 'once', date: rep.date } } : null
        case 'daily': return { kind: 'wall', time: { h, m }, repeat: { kind: 'daily' } }
        case 'weekdays': return { kind: 'wall', time: { h, m }, repeat: { kind: 'weekdays' } }
        case 'weekly':
            return Array.isArray(rep.days) && rep.days.every(isFiniteNumber)
                ? { kind: 'wall', time: { h, m }, repeat: { kind: 'weekly', days: [...rep.days] } }
                : null
        case 'hours': return isHourStep(rep.every) ? { kind: 'wall', time: { h, m }, repeat: { kind: 'hours', every: rep.every } } : null
        case 'monthly': return isMonthDay(rep.day) ? { kind: 'wall', time: { h, m }, repeat: { kind: 'monthly', day: rep.day } } : null
        default: return null
    }
}

/** The first instant of the local day `now` falls in, in `zone`. */
export function startOfLocalDay(now: number, zone: string): number {
    const f = localFields(now, zone)
    return localToInstant({ y: f.y, mo: f.mo, d: f.d }, 0, 0, zone)
}

/** The first instant of the local day after the one `now` falls in, in `zone`. */
export function startOfNextLocalDay(now: number, zone: string): number {
    const f = localFields(now, zone)
    const next = addDays({ y: f.y, mo: f.mo, d: f.d }, 1)
    return localToInstant(next, 0, 0, zone)
}

/** The last millisecond of the local day `now` falls in, in `zone`. */
export function endOfLocalDay(now: number, zone: string): number {
    return startOfNextLocalDay(now, zone) - 1
}

/** A slot of a wall trigger: its key and instant. */
export type DueSlotEntry = { key: string, at: number }

/**
 * Every slot of `trigger` with `from <= at <= to`, earliest first, by instant. Both ends are inclusive; a caller that resolved a
 * slot at `t` passes `t + 1` as `from`. The search covers the local days of both ends, one day further on each side, so a slot
 * moved by a spring-forward gap or a fall-back overlap is not lost at an edge. An invalid `zone` throws `RangeError`.
 */
export function slotsWithin(trigger: WallTrigger, zone: string, from: number, to: number): DueSlotEntry[] {
    if (!(from <= to)) {
        return []
    }
    const repeat = trigger.repeat
    const found: Slot[] = []
    if (repeat.kind === 'once') {
        const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(repeat.date)
        if (match !== null) {
            found.push(...slotsOn(trigger, { y: Number(match[1]), mo: Number(match[2]), d: Number(match[3]) }, zone))
        }
    } else {
        const a = localFields(from, zone)
        const b = localFields(to, zone)
        const last = addDays({ y: b.y, mo: b.mo, d: b.d }, 1)
        let date = addDays({ y: a.y, mo: a.mo, d: a.d }, -1)
        // The loop is bounded by the span between the ends, which every caller keeps to about three months.
        for (let guard = 0; guard < 400 && dateKey(date) <= dateKey(last); guard++) {
            if (onDate(repeat, date)) {
                found.push(...slotsOn(trigger, date, zone))
            }
            date = addDays(date, 1)
        }
    }
    return distinctSlots(found).filter((slot) => slot.at >= from && slot.at <= to)
}

/** The latest of `slots` (earliest first) at or before `now`. */
function latestOf(slots: readonly Slot[], now: number): Slot | null {
    let current: Slot | null = null
    for (const slot of slots) {
        if (slot.at <= now) {
            current = slot
        }
    }
    return current
}

/** The latest slot of `trigger` at or before `now`, the one `dueSlot` can call due, or null. Throws on an invalid `zone`. */
export function latestSlotAt(trigger: WallTrigger, zone: string, now: number): DueSlotEntry | null {
    return latestOf(slotsAround(trigger, zone, now), now)
}

export function dueSlot(input: DueInput): DueResult {
    const { trigger, zone, now, floorAt, last } = input
    const slots = slotsAround(trigger, zone, now)
    const current = latestOf(slots, now)
    if (last !== null) {
        if (last.slotAt > now || last.at > now + CLOCK_SKEW_MS) {
            return { kind: 'clock-changed' }
        }
    }
    const floor = last === null ? floorAt : Math.max(floorAt, last.slotAt)
    if (current !== null && current.at > floor) {
        return { kind: 'due', slot: current.key, slotAt: current.at }
    }
    const upcoming = slots.find((slot) => slot.at > now && slot.at > floor)
    return { kind: 'idle', nextAt: upcoming === undefined ? null : upcoming.at }
}
