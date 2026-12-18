import { MCPClientLike } from "./internalmcp";
import type { MCPTool, RPCToolCallContent } from "./mcplib";
import type { ToolLoopState } from "../request/toolLoop";
import type { RunSubject } from "../chatOrigin";
import { checklistSinkOf } from "./checklistSink";
import { checklistLines, validateChecklistArgs } from "../utility/conversations/checklist";

/** The client URL of the checklist tool. */
export const CHECKLIST_URL = 'internal:checklist';

export const CHECKLIST_TOOL: MCPTool = {
    name: 'update_checklist',
    description: 'Keep a short checklist for a multi-step task in this conversation. Send the whole list every time; it replaces the previous one. At most 20 items of up to 200 characters, and at most one item in_progress. Send an empty list to clear it. The user can see the list.',
    inputSchema: {
        type: 'object',
        properties: {
            items: {
                type: 'array',
                items: {
                    type: 'object',
                    properties: {
                        text: { type: 'string' },
                        status: { type: 'string', enum: ['todo', 'in_progress', 'done', 'skipped'] },
                    },
                    required: ['text', 'status'],
                },
            },
        },
        required: ['items'],
    },
};

/**
 * Replaces the checklist of the conversation the run belongs to. The conversation is reached only through the sink the
 * run owner registered for the loop. A call never throws: a failure comes back as an `Error: ...` text, because a
 * provider loop that does not catch a thrown tool call would end the whole turn.
 */
export class ChecklistClient extends MCPClientLike {
    constructor() {
        super(CHECKLIST_URL);
        this.serverInfo.serverInfo.name = "Checklist";
        this.serverInfo.serverInfo.version = "1.0.0";
        this.serverInfo.instructions = "Keep a checklist for a multi-step task.";
    }

    async getToolList(): Promise<MCPTool[]> {
        return [CHECKLIST_TOOL];
    }

    async callTool(toolName: string, args: unknown, ctx?: { subject?: RunSubject, toolLoop?: ToolLoopState }): Promise<RPCToolCallContent[]> {
        try {
            return [{ type: 'text', text: runChecklistTool(toolName, args, ctx?.toolLoop) }];
        } catch (error) {
            return [{ type: 'text', text: `Error: ${toolName} failed: ${error instanceof Error ? error.message : String(error)}` }];
        }
    }
}

function runChecklistTool(toolName: string, args: unknown, toolLoop: ToolLoopState | undefined): string {
    if (toolName !== CHECKLIST_TOOL.name) {
        return `Unknown tool: ${toolName}`;
    }
    const checked = validateChecklistArgs(args);
    if (checked.ok === false) {
        return checked.error;
    }
    const sink = checklistSinkOf(toolLoop);
    if (sink === undefined) {
        return 'Error: no checklist is available here.';
    }
    switch (sink(checked.items)) {
        case 'unreadable':
            return "Error: this conversation's checklist was saved by a newer version of the app and can't be changed here. Continue without it.";
        case 'gone':
            return 'Error: this conversation is no longer available, so the checklist was not kept.';
        case 'ok':
            break;
    }
    if (checked.items.length === 0) {
        return 'Checklist cleared.';
    }
    return `Checklist updated (${checked.items.length} items):\n${checklistLines({ items: checked.items }).join('\n')}`;
}
