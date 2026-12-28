import type { ToolLoopState } from '../process/request/toolLoop'
import type { IrisCardTarget } from '../process/utility/conversations/irisCards'
import type { IrisAnyProposal } from './irisProposal'

/**
 * Where a run's propose tool hands its suggestion. The session registers one sink per tool loop, so a call can only
 * reach the conversation that made the run; a loop without a sink offers no suggestions. The sink returns false when
 * it did not show the proposal; a sink that stores suggestions also answers sizeRefused() true when its latest refusal was only because the suggestion is too large to store (the model is then told to suggest less). `origin` is the propose tool and the model's arguments the proposal came from; a sink that
 * stores a suggestion needs it, the sheet's sink ignores it.
 */
export type IrisProposalOrigin = { tool: string, args: unknown }

/** What a lifecycle suggestion (a delete or a new character) is stored from: the tool, whom it is about and the model's arguments. */
export type IrisLifecycleDraft = { tool: string, target: IrisCardTarget, args: unknown, stamp?: string }

/** How the sink answered a lifecycle suggestion: stored, or why not (the card limit, the tool's own limit, the turn's room). */
export type IrisLifecycleStored = 'stored' | 'refused' | 'limit' | 'tool-limit' | 'size'

/** What an owned suggestion (the settings, a persona) is stored from: the tool, whom it is about, the model's arguments without the owner and the fingerprint of the facts it was made against. */
export type IrisOwnedDraft = { tool: string, target: IrisCardTarget, args: unknown, fp: string }

/** How the sink answered an owned suggestion: stored, or why not (the card limit, the turn's room). */
export type IrisOwnedStored = Exclude<IrisLifecycleStored, 'tool-limit'>

export interface IrisProposalSink {
    (proposal: IrisAnyProposal, origin?: IrisProposalOrigin): boolean
    sizeRefused?: () => boolean
    /** Stores a lifecycle suggestion; a sink that does not store suggestions has none. */
    storeLifecycle?: (draft: IrisLifecycleDraft) => IrisLifecycleStored
    /** Stores an owned suggestion; a sink that does not store suggestions has none. */
    storeOwned?: (draft: IrisOwnedDraft) => IrisOwnedStored
}

/** The model-facing refusal text for each way a sink declines a proposal. */
export function irisSinkRefusalText(sizeRefused: boolean): string {
    return sizeRefused
        ? 'the suggestion was too large to keep, so nothing is pending. Suggest a smaller change, or leave the rest for a later reply.'
        : 'the suggestion was not shown to the user, so nothing is pending. Do not assume it was shown.'
}

const sinks = new WeakMap<ToolLoopState, IrisProposalSink>()

export function registerIrisProposalSink(loop: ToolLoopState, sink: IrisProposalSink): void {
    sinks.set(loop, sink)
}

export function irisProposalSinkOf(loop: ToolLoopState | undefined): IrisProposalSink | undefined {
    return loop === undefined ? undefined : sinks.get(loop)
}
