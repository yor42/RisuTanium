import type { JsonObject } from 'src/ts/storage/blockFrame'
import { REMIND_RULE } from './remindRule'
import { runRule } from './scheduleRunRule'

/**
 * The common fields of a schedule definition, as the reader returns them for an entry whose envelope is readable. `target` and
 * `trigger` are kept as stored in the entry's raw object; only their `kind` is named here.
 */
export interface ScheduleEnvelope {
    v: 1
    id: string
    action: string
    targetKind: string
    triggerKind: string
    createdAt: number
    updatedAt: number
    paused: boolean
    text?: string
}

/**
 * What one action knows about its own members. `readable` means this build understands the whole entry; `inert` means the
 * envelope is fine but a member of the action is not something this build can run or edit. An inert entry is kept, shown and
 * deletable, and never edited or armed.
 */
export interface ScheduleActionRule {
    read(raw: JsonObject, envelope: ScheduleEnvelope): 'readable' | 'inert'
}

const ACTION_RULES = Object.create(null) as Record<string, ScheduleActionRule>
ACTION_RULES.run = runRule
ACTION_RULES.remind = REMIND_RULE

/**
 * The actions this build knows, by `action` value. A static table, not a registry filled at run time, so no load order decides
 * what reads. It holds `run` and `remind`: every other entry reads inert until its action adds a rule here. The prototype is
 * null so an `action` such as `constructor` or `__proto__` finds nothing.
 */
export const SCHEDULE_ACTIONS: Readonly<Record<string, ScheduleActionRule>> = Object.freeze(ACTION_RULES)
