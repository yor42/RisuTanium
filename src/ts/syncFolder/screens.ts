import type { SyncAnswer, SyncAsk } from '../drive/sync/syncAsk'
import type { SyncResult } from '../drive/sync/syncRun'
import { changedSinceChoice } from './answers'
import {
    askDialog, resultLines, stopText, thrownText, unlockText,
    type DialogText, type Formats, type PulledFrom, type StopAction,
} from './texts'

/**
 * Which screen a run of a Sync ends on. A page that holds a landed pull is decided before anything the run answered or
 * threw, so every such end has "Restart now".
 */

export type Outcome =
    | { readonly kind: 'result', readonly result: SyncResult }
    /** The run threw; what it threw is not shown. */
    | { readonly kind: 'threw' }

/** The question of this press that was answered last, with its answer. */
export interface Answered {
    readonly ask: SyncAsk
    readonly answer: SyncAnswer
}

export interface ScreenContext {
    /** `pageHoldsLandedPull()`, read after the run. */
    readonly landed: boolean
    readonly answered: Answered | null
    /** This PC's name, or null when it is not known. */
    readonly thisName: string | null
    readonly formats: Formats
}

export type Screen =
    /** Nothing to say: the person declined. */
    | { readonly kind: 'closed' }
    /** The password is asked for again, with why. */
    | { readonly kind: 'password', readonly wrong: string }
    | { readonly kind: 'question', readonly ask: SyncAsk, readonly dialog: DialogText }
    | { readonly kind: 'confirm-empty', readonly ask: SyncAsk, readonly dialog: DialogText }
    | { readonly kind: 'result', readonly lines: readonly string[] }
    | { readonly kind: 'restart', readonly lines: readonly string[] }
    | { readonly kind: 'message', readonly text: string, readonly action: StopAction }

/** The sync a pull took, from the answer that asked for it. */
function pulledFrom(answered: Answered | null): PulledFrom | null {
    if (answered === null) {
        return null
    }
    const { ask, answer } = answered
    if (answer.act === 'finish') {
        return ask.target
    }
    if (answer.act !== 'use') {
        return null
    }
    return ask.tips.find(tip => tip.snapId === answer.snapId) ?? (ask.target?.snapId === answer.snapId ? ask.target : null)
}

const restartOf = (text: string): Screen => ({ kind: 'restart', lines: [text] })

export function screenOf(outcome: Outcome, context: ScreenContext): Screen {
    const { landed, answered, formats } = context
    if (outcome.kind === 'threw') {
        const { text, action } = thrownText(landed)
        return action === 'restart' ? restartOf(text) : { kind: 'message', text, action }
    }
    const { result } = outcome
    if (result.kind === 'done') {
        const lines = resultLines(result.did, { from: pulledFrom(answered), landed, formats })
        return landed ? { kind: 'restart', lines } : { kind: 'result', lines }
    }
    if (result.kind === 'stopped') {
        const { text, action } = stopText(result.stop, { landed, afterQuestion: answered !== null })
        if (action === 'restart') {
            return restartOf(text)
        }
        return result.stop.code === 'canceled' ? { kind: 'result', lines: [text] } : { kind: 'message', text, action }
    }
    // A question, a refused password or a decline names no landed data, yet a page that holds it must restart.
    if (landed) {
        return restartOf(thrownText(true).text)
    }
    switch (result.kind) {
        case 'declined':
            return { kind: 'closed' }
        case 'unlock': {
            const { text, retry } = unlockText(result.result)
            return retry ? { kind: 'password', wrong: text } : { kind: 'message', text, action: 'ok' }
        }
        case 'ask': {
            const changed = answered !== null && changedSinceChoice(answered.ask, result.ask)
            const dialog = askDialog(result.ask, { thisName: context.thisName, formats }, changed)
            return { kind: result.ask.case === 'empty-publish' ? 'confirm-empty' : 'question', ask: result.ask, dialog }
        }
    }
}
