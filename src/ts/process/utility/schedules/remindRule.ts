import type { JsonObject } from 'src/ts/storage/blockFrame'
import type { ScheduleActionRule, ScheduleEnvelope } from './scheduleActions'

/**
 * The `remind` action of the shared schedule list: a one-shot reminder for one Utility conversation, at a wall time on a local
 * date. Pure: no store, no hash and no clock, so the list reader stays light.
 *
 * `readable` needs `target:{kind:'utility', conversationId}`, `trigger:{kind:'wall', time:{h, m}, repeat:{kind:'once', date}}`
 * and a non-empty `text`. A missing `zone` is readable (it is display only: the instant never depends on it). Any other target,
 * trigger or repeat kind, and a missing or malformed member of those, reads inert: the entry is kept, shown and deletable, and
 * never edited or armed.
 */

export interface RemindFields {
    id: string
    conversationId: string
    /** Local calendar date, `YYYY-MM-DD`. */
    date: string
    h: number
    m: number
    /** The IANA zone the reminder was made or last edited in; display only. */
    zone: string | undefined
    text: string
    /** The wall-time key `YYYY-MM-DDTHH:mm`; the delivery key is this plus `updatedAt`. */
    slot: string
    updatedAt: number
}

export interface NewRemind {
    id: string
    conversationId: string
    date: string
    h: number
    m: number
    zone: string
    text: string
    now: number
}

function asObject(value: unknown): Record<string, unknown> | null {
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null
}

function pad2(value: number): string {
    return String(value).padStart(2, '0')
}

/** Whether `date` is a real calendar date written as `YYYY-MM-DD`. */
export function isCalendarDate(date: unknown): date is string {
    if (typeof date !== 'string') {
        return false
    }
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)
    if (match === null) {
        return false
    }
    const year = Number(match[1])
    const month = Number(match[2])
    const day = Number(match[3])
    if (year < 1) {
        return false
    }
    const probe = new Date(0)
    probe.setUTCFullYear(year, month - 1, day)
    return probe.getUTCFullYear() === year && probe.getUTCMonth() === month - 1 && probe.getUTCDate() === day
}

export function isWallTime(h: unknown, m: unknown): boolean {
    return typeof h === 'number' && typeof m === 'number' && Number.isInteger(h) && Number.isInteger(m)
        && h >= 0 && h <= 23 && m >= 0 && m <= 59
}

export function remindSlotKey(date: string, h: number, m: number): string {
    return `${date}T${pad2(h)}:${pad2(m)}`
}

/** The fields of an entry this rule reads as readable, or null for anything else (never throws). */
export function readRemindFields(raw: JsonObject): RemindFields | null {
    const target = asObject(raw.target)
    const trigger = asObject(raw.trigger)
    if (target === null || trigger === null || target.kind !== 'utility' || trigger.kind !== 'wall') {
        return null
    }
    const time = asObject(trigger.time)
    const repeat = asObject(trigger.repeat)
    if (time === null || repeat === null || repeat.kind !== 'once' || !isCalendarDate(repeat.date) || !isWallTime(time.h, time.m)) {
        return null
    }
    const { conversationId } = target
    const { text, zone, id, updatedAt } = raw
    if (typeof conversationId !== 'string' || conversationId === '' || typeof text !== 'string' || text === ''
        || typeof id !== 'string' || id === '' || typeof updatedAt !== 'number' || !Number.isFinite(updatedAt)
        || (zone !== undefined && typeof zone !== 'string')) {
        return null
    }
    const h = time.h as number
    const m = time.m as number
    return { id, conversationId, date: repeat.date, h, m, zone: typeof zone === 'string' ? zone : undefined, text, slot: remindSlotKey(repeat.date, h, m), updatedAt }
}

export const REMIND_RULE: ScheduleActionRule = {
    read(raw: JsonObject, _envelope: ScheduleEnvelope): 'readable' | 'inert' {
        return readRemindFields(raw) === null ? 'inert' : 'readable'
    },
}

/** A new raw `remind` entry: unpaused, with the creation and update time both `now`. */
export function buildRemindItem(input: NewRemind): JsonObject {
    return {
        v: 1,
        id: input.id,
        action: 'remind',
        target: { kind: 'utility', conversationId: input.conversationId },
        trigger: { kind: 'wall', time: { h: input.h, m: input.m }, repeat: { kind: 'once', date: input.date } },
        zone: input.zone,
        text: input.text,
        createdAt: input.now,
        updatedAt: input.now,
        paused: false,
    }
}
