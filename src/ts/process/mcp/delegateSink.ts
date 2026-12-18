import type { UsageSinkEntry } from '../../usage/usageCapture'
import type { ToolLoopState } from '../request/toolLoop'

/**
 * What a sub-task needs from the run that owns the turn. The owner registers one sink per root tool loop, so a call reaches
 * only the turn that made it; a loop without a sink has no `delegate_task`. Nothing here names a conversation: the sink
 * carries the owner's model, preset text and usage hooks, and the sub-task is cancelled only through the root's own signal.
 */
export type DelegateSink = {
    readonly mode: 'utility' | 'hybrid'
    /** The model id the turn is pinned to; the child request uses the same one. */
    readonly model: string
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
