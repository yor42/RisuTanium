import type { UsageSinkEntry } from '../../usage/usageCapture'
import type { requestChatDataMain, requestDataResponse } from '../request/request'
import type { ToolLoopState } from '../request/toolLoop'

/**
 * A request's own fields without the four a preset decides: the model, the connection pin and the sampler and thinking
 * overrides. Those are written only by the preset's request wrapper, so no caller can pass them beside the copy.
 */
export type PresetRequestRest = Omit<Parameters<typeof requestChatDataMain>[0], 'staticModel' | 'connectionPin' | 'parameterOverrides' | 'thinkingOverrides'>

/**
 * What a sub-task needs from the run that owns the turn. The owner registers one sink per root tool loop, so a call reaches
 * only the turn that made it; a loop without a sink has no `delegate_task`. Nothing here names a conversation: the sink
 * carries the owner's request function, preset text and usage hooks, and the sub-task is cancelled only through the root's
 * own signal.
 */
export type DelegateSink = {
    readonly mode: 'utility' | 'hybrid'
    /**
     * Sends one request on the owner's preset: its model, connection pin and sampler and thinking overrides are the
     * owner's, so a sub-task can never reach another model or connection. A future owner builds this from its own preset copy.
     */
    request(rest: PresetRequestRest, signal: AbortSignal | null): Promise<requestDataResponse>
    /** The preset's instructions and the Hybrid persona ('' in Utility), as the parent's system text carries them. */
    readonly instructions: string
    readonly persona: string
    readonly maxTokens?: number
    readonly temperature?: number
    /** Receives the child request's settled usage, once. */
    usage(entry: UsageSinkEntry): void
    /** Receives the tokens the child request has reported so far, before it settles. */
    progress(reported: number): void
}

const sinks = new WeakMap<ToolLoopState, DelegateSink>()

export function registerDelegateSink(root: ToolLoopState, sink: DelegateSink): void {
    sinks.set(root, sink)
}

export function delegateSinkOf(root: ToolLoopState | undefined): DelegateSink | undefined {
    return root === undefined ? undefined : sinks.get(root)
}
