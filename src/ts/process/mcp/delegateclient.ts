import { MCPClientLike } from './internalmcp'
import type { MCPTool, RPCToolCallContent } from './mcplib'
import type { ToolLoopState } from '../request/toolLoop'
import type { RunSubject } from '../chatOrigin'
import { delegateSinkOf } from './delegateSink'

/** The client URL of the sub-task tool. */
export const DELEGATE_URL = 'internal:delegate'

/** The longest `task` or `context` a call may carry, in code points. */
export const DELEGATE_FIELD_MAX = 8000

export const DELEGATE_TOOL: MCPTool = {
    name: 'delegate_task',
    description: 'Hand one self-contained sub-task to a helper and get its final answer back as text. The helper sees only the task and the context you send, not this conversation, and may use the calculator, dice, unit and time tools. It spends rounds from this reply\'s own limit. Use it for a contained piece of work; do the rest yourself.',
    inputSchema: {
        type: 'object',
        properties: {
            task: { type: 'string', description: 'What the helper should do, stated completely.' },
            context: { type: 'string', description: 'Facts the helper needs to do it. Optional.' },
        },
        required: ['task'],
    },
}

/** The same tool as a run that holds folders offers it: the helper can use them too. */
export const DELEGATE_FOLDER_TOOL: MCPTool = {
    ...DELEGATE_TOOL,
    description: 'Hand one self-contained sub-task to a helper and get its final answer back as text. The helper sees only the task and the context you send, not this conversation. It may use the calculator, dice, unit and time tools and the same folder tools as you, under the same permissions, so it can read many files and return only what matters. Name the folders and paths it needs. It spends rounds from this reply\'s own limit. Use it for a contained piece of work; do the rest yourself.',
}

function points(text: string): number {
    return Array.from(text).length
}

/** The validated arguments of a call, or the `Error: ...` text that tells the model what is wrong. */
export function checkDelegateArgs(args: unknown): { ok: true, task: string, context: string } | { ok: false, error: string } {
    const record = args && typeof args === 'object' && !Array.isArray(args) ? args as Record<string, unknown> : null
    if (record === null || typeof record.task !== 'string' || record.task.trim() === '') {
        return { ok: false, error: 'Error: delegate_task needs {"task": "..."} with the task written out.' }
    }
    if (record.context !== undefined && typeof record.context !== 'string') {
        return { ok: false, error: 'Error: delegate_task context must be text.' }
    }
    const context = typeof record.context === 'string' ? record.context : ''
    if (points(record.task) > DELEGATE_FIELD_MAX || points(context) > DELEGATE_FIELD_MAX) {
        return { ok: false, error: `Error: delegate_task task and context are each limited to ${DELEGATE_FIELD_MAX} characters.` }
    }
    return { ok: true, task: record.task, context }
}

/**
 * Runs one sub-task for the turn that called it. The owner's sink is reached only through the turn's root loop, and a call
 * from a sub-task, without a loop or without a sink is refused. A call never throws: a failure comes back as an `Error: ...`
 * text, because a provider loop that does not catch a thrown tool call would end the whole turn.
 */
export class DelegateClient extends MCPClientLike {
    constructor() {
        super(DELEGATE_URL)
        this.serverInfo.serverInfo.name = 'Sub-tasks'
        this.serverInfo.serverInfo.version = '1.0.0'
        this.serverInfo.instructions = 'Hand a self-contained sub-task to a helper.'
    }

    async getToolList(): Promise<MCPTool[]> {
        return [DELEGATE_TOOL]
    }

    async callTool(toolName: string, args: unknown, ctx?: { subject?: RunSubject, toolLoop?: ToolLoopState }): Promise<RPCToolCallContent[]> {
        try {
            return [{ type: 'text', text: await runDelegateTool(toolName, args, ctx?.toolLoop) }]
        } catch (error) {
            return [{ type: 'text', text: `Error: ${toolName} failed: ${error instanceof Error ? error.message : String(error)}` }]
        }
    }
}

async function runDelegateTool(toolName: string, args: unknown, toolLoop: ToolLoopState | undefined): Promise<string> {
    if (toolName !== DELEGATE_TOOL.name) {
        return `Unknown tool: ${toolName}`
    }
    const sink = toolLoop === undefined || toolLoop.parent !== undefined ? undefined : delegateSinkOf(toolLoop)
    if (toolLoop === undefined || sink === undefined) {
        return 'Error: sub-tasks are not available here.'
    }
    const checked = checkDelegateArgs(args)
    if (checked.ok === false) {
        return checked.error
    }
    const { runSubTask } = await import('../utility/subRun')
    return await runSubTask(toolLoop, sink, checked.task, checked.context)
}
