import { MCPClientLike } from "./internalmcp";
import type { MCPTool, RPCToolCallContent } from "./mcplib";
import { calculate, convertUnits, currentTime, rollDiceTool } from "./pureTools";

/** The client URL of the pure built-in tools. */
export const PURE_URL = 'internal:pure';

/**
 * The tools of the pure client: they read no chat, file or setting and reach no network, so a call needs no approval.
 * A workspace-free Utility or Hybrid run advertises exactly these with the URL `internal:pure`.
 */
export const PURE_TOOLS: readonly MCPTool[] = [
    {
        name: 'current_time',
        description: 'Get the current date and time, with the weekday and the time zone offset.',
        inputSchema: {
            type: 'object',
            properties: { timezone: { type: 'string', description: 'IANA time zone name, e.g. "Asia/Seoul". Omit for the time zone of this device.' } },
        },
    },
    {
        name: 'calculate',
        description: 'Evaluate an arithmetic expression. Supports + - * / % ^, parentheses, pi, e, and the functions sqrt, cbrt, abs, round, floor, ceil, trunc, min, max, ln, log10, log2, exp, sin, cos, tan, asin, acos, atan.',
        inputSchema: {
            type: 'object',
            properties: { expression: { type: 'string', description: 'The expression, e.g. "(12.5 + 3) * 4".' } },
            required: ['expression'],
        },
    },
    {
        name: 'roll_dice',
        description: 'Roll dice in the given notation, such as "2d6+3" or "d20".',
        inputSchema: {
            type: 'object',
            properties: { notation: { type: 'string', description: 'The dice notation to roll, e.g. "2d6+3".' } },
            required: ['notation'],
        },
    },
    {
        name: 'convert_units',
        description: 'Convert a value between two units of the same kind: length, mass, volume, temperature, time, speed or data size.',
        inputSchema: {
            type: 'object',
            properties: {
                value: { type: 'number', description: 'The value to convert.' },
                from: { type: 'string', description: 'The unit of the value, e.g. "km", "lb", "C", "GiB".' },
                to: { type: 'string', description: 'The unit to convert to, e.g. "mi", "kg", "F", "MB".' },
            },
            required: ['value', 'from', 'to'],
        },
    },
];

/**
 * Runs the pure tools. A call never throws: a failure, including an unexpected one, comes back as an `Error: ...` text,
 * because a provider loop that does not catch a thrown tool call would end the whole turn.
 */
export class PureClient extends MCPClientLike {
    constructor() {
        super(PURE_URL);
        this.serverInfo.serverInfo.name = "Pure tools";
        this.serverInfo.serverInfo.version = "1.0.0";
        this.serverInfo.instructions = "Check the time, calculate, roll dice and convert units.";
    }

    async getToolList(): Promise<MCPTool[]> {
        return [...PURE_TOOLS];
    }

    async callTool(toolName: string, args: any): Promise<RPCToolCallContent[]> {
        try {
            return [{ type: 'text', text: runPureTool(toolName, args) }];
        } catch (error) {
            return [{ type: 'text', text: `Error: ${toolName} failed: ${error instanceof Error ? error.message : String(error)}` }];
        }
    }
}

function runPureTool(toolName: string, args: unknown): string {
    switch (toolName) {
        case 'current_time': return currentTime(args);
        case 'calculate': return calculate(args);
        case 'roll_dice': return rollDiceTool(args);
        case 'convert_units': return convertUnits(args);
        default: return `Unknown tool: ${toolName}`;
    }
}
