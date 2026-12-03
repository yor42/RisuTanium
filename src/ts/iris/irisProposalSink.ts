import type { ToolLoopState } from '../process/request/toolLoop'
import type { IrisAnyProposal } from './irisProposal'

/**
 * Where a run's propose tool hands its suggestion. The session registers one sink per tool loop, so a call can only
 * reach the conversation that made the run; a loop without a sink offers no suggestions. The sink returns false when
 * it did not show the proposal.
 */
export type IrisProposalSink = (proposal: IrisAnyProposal) => boolean

const sinks = new WeakMap<ToolLoopState, IrisProposalSink>()

export function registerIrisProposalSink(loop: ToolLoopState, sink: IrisProposalSink): void {
    sinks.set(loop, sink)
}

export function irisProposalSinkOf(loop: ToolLoopState | undefined): IrisProposalSink | undefined {
    return loop === undefined ? undefined : sinks.get(loop)
}
