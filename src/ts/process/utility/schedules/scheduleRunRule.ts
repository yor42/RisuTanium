import type { JsonObject } from 'src/ts/storage/blockFrame'
import type { ScheduleActionRule } from './scheduleActions'

/**
 * The rule of the `run` action: a scheduled run of a stored preset in one utility conversation at a wall-clock time.
 *
 * An entry is readable only when every member this build runs is in a shape it understands:
 * `target` = `{kind:'utility', conversationId: non-empty string}`, `trigger` = `{kind:'wall', time:{h:0-23, m:0-59}, repeat}`
 * with `repeat.kind` `once` (`date` a real `YYYY-MM-DD`), `daily`, `weekdays` or `weekly` (`days` a non-empty array of distinct
 * integers 0-6, 0 = Sunday), and non-empty string `run.presetId` and `text`. Any other shape is inert, so a newer build's entry is
 * kept and never run. A member this build does not know never makes an entry inert. The rule never throws.
 */

function isObject(value: unknown): value is JsonObject {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isInteger(value: unknown, min: number, max: number): boolean {
    return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
}

function isNonEmptyString(value: unknown): boolean {
    return typeof value === 'string' && value !== ''
}

/** A calendar date that exists, as `YYYY-MM-DD`. */
function isCalendarDate(value: unknown): boolean {
    if (typeof value !== 'string') {
        return false
    }
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
    if (match === null) {
        return false
    }
    const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])]
    const date = new Date(Date.UTC(year, month - 1, day))
    return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

function isWeeklyDays(value: unknown): boolean {
    return Array.isArray(value) && value.length > 0 && value.every((day) => isInteger(day, 0, 6)) && new Set(value).size === value.length
}

function repeatReadable(repeat: unknown): boolean {
    if (!isObject(repeat)) {
        return false
    }
    switch (repeat.kind) {
        case 'once': return isCalendarDate(repeat.date)
        case 'daily':
        case 'weekdays': return true
        case 'weekly': return isWeeklyDays(repeat.days)
        default: return false
    }
}

export const runRule: ScheduleActionRule = {
    read(raw: JsonObject): 'readable' | 'inert' {
        try {
            const { target, trigger, run } = raw
            if (!isObject(target) || target.kind !== 'utility' || !isNonEmptyString(target.conversationId)) {
                return 'inert'
            }
            if (!isObject(trigger) || trigger.kind !== 'wall' || !isObject(trigger.time) || !isInteger(trigger.time.h, 0, 23)
                || !isInteger(trigger.time.m, 0, 59) || !repeatReadable(trigger.repeat)) {
                return 'inert'
            }
            if (!isObject(run) || !isNonEmptyString(run.presetId) || !isNonEmptyString(raw.text)) {
                return 'inert'
            }
            return 'readable'
        } catch {
            return 'inert'
        }
    },
}
