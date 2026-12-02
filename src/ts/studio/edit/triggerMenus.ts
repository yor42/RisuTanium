// The rules the V2 event and effect lists share between their menus and their keys, so a key can never do what the menu
// withholds. Pure: no write happens here; a plan is the array a builder is handed.
import type { triggerEffect } from '../../process/triggers'
import { effectKindOf } from './triggerKinds'
import { copyEffects, deleteEffect, getBlockRange, moveEffect, moveEffectDown, moveEffectUp, pasteEffects } from './triggerV2Blocks'

export type EventMove = 'up' | 'down' | 'top' | 'bottom'

/**
 * The index an event move lands on, or null when the builder would refuse it or change nothing: the target must be an
 * event row (1 to `rowCount - 1`, never the header) and differ from the row itself.
 */
export function eventMoveTo(index: number, rowCount: number, action: EventMove): number | null {
    const to = action === 'up' ? index - 1 : action === 'down' ? index + 1 : action === 'top' ? 1 : rowCount - 1
    if (!Number.isInteger(index) || index < 1 || to < 1 || to > rowCount - 1 || to === index) return null
    return to
}

/**
 * The index a dropped event takes: `to` is the post-removal index (the one a Move up or Move down lands on), or null when
 * the builder would refuse it or change nothing: the target must be an event row and differ from the row itself.
 */
export function eventDropTo(index: number, rowCount: number, to: number): number | null {
    if (!Number.isInteger(index) || !Number.isInteger(to) || index < 1 || to < 1 || to > rowCount - 1 || to === index) return null
    return to
}

export type EffectAction = 'edit' | 'insert-above' | 'paste-above' | 'move-up' | 'move-down' | 'copy' | 'delete'

const ALL_ACTIONS: readonly EffectAction[] = ['edit', 'insert-above', 'paste-above', 'move-up', 'move-down', 'copy', 'delete']
const ROW_ACTIONS: readonly EffectAction[] = ['insert-above', 'paste-above', 'move-up', 'move-down', 'copy', 'delete']
const ELSE_ACTIONS: readonly EffectAction[] = ['insert-above', 'paste-above', 'delete']
const END_ACTIONS: readonly EffectAction[] = ['insert-above', 'paste-above']

/** The actions a row's kind offers (the static table of the spec); `edit` and `insert-above` are further gated by the caller. */
export function effectActionAllowed(effect: unknown, action: EffectAction): boolean {
    const type = typeof effect === 'object' && effect !== null ? (effect as { type?: unknown }).type : undefined
    if (effectKindOf(type) !== 'v2') return ROW_ACTIONS.includes(action)
    if (type === 'v2EndIndent') return END_ACTIONS.includes(action)
    if (type === 'v2Else') return ELSE_ACTIONS.includes(action)
    if (type === 'v2Header') return ROW_ACTIONS.includes(action)
    return ALL_ACTIONS.includes(action)
}

/** What an action does: write `effects` as the event's new effect list, or keep `effects` as the clipboard. */
export type EffectPlan = { kind: 'next'; effects: triggerEffect[] } | { kind: 'clip'; effects: triggerEffect[] }

/**
 * The plan of one action on row `i`, or null when the row's kind does not offer it, when the block rule returns nothing
 * (an end move, an empty clip) or for `edit` and `insert-above`, which a later stage owns.
 */
export function effectPlan(effects: readonly triggerEffect[], i: number, action: EffectAction, clip: readonly triggerEffect[] | null): EffectPlan | null {
    if (!effectActionAllowed(effects[i], action)) return null
    let next: triggerEffect[] | null
    switch (action) {
        case 'delete':
            next = deleteEffect(effects, i)
            break
        case 'move-up':
            next = moveEffectUp(effects, i)
            break
        case 'move-down':
            next = moveEffectDown(effects, i)
            break
        case 'paste-above':
            next = clip === null ? null : pasteEffects(effects, i, clip)
            break
        case 'copy': {
            const copied = copyEffects(effects, i)
            return copied === null ? null : { kind: 'clip', effects: copied }
        }
        default:
            return null
    }
    return next === null ? null : { kind: 'next', effects: next }
}

/**
 * The effect list after row `i` is dropped before row `at` (`effects.length` is the end), or null when the row's kind does
 * not move or the block rule refuses. It is the planner Move up and Move down run: a drop onto `start - 1` is Move up and
 * onto `end + 2` is Move down, for an opener from its block's first row.
 */
export function effectDropPlan(effects: readonly triggerEffect[], i: number, at: number): triggerEffect[] | null {
    if (!effectActionAllowed(effects[i], 'move-up')) return null
    const range = getBlockRange(effects, i)
    // The zones touching the row or its block put it back where it was.
    if (at >= range.start && at <= range.end + 1) return null
    return moveEffect(effects, range.start, at)
}
