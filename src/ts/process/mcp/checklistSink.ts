import type { ToolLoopState } from '../request/toolLoop'
import type { ChecklistItem } from '../utility/conversations/checklist'

/**
 * Where a run's checklist tool hands its items. The run owner registers one sink per tool loop, so a call can only reach
 * the conversation that made the run; a loop without a sink has no checklist. The sink is synchronous and answers 'ok',
 * 'unreadable' (the stored value is one this build cannot read; nothing was written) or 'gone' (the conversation was
 * deleted or is not open).
 */
export type ChecklistSinkResult = 'ok' | 'unreadable' | 'gone'
export type ChecklistSink = (items: ChecklistItem[]) => ChecklistSinkResult

const sinks = new WeakMap<ToolLoopState, ChecklistSink>()

export function registerChecklistSink(loop: ToolLoopState, sink: ChecklistSink): void {
    sinks.set(loop, sink)
}

export function checklistSinkOf(loop: ToolLoopState | undefined): ChecklistSink | undefined {
    return loop === undefined ? undefined : sinks.get(loop)
}
