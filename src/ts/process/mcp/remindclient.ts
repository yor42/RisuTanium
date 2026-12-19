import { MCPClientLike } from "./internalmcp";
import type { MCPTool, RPCToolCallContent } from "./mcplib";
import type { ToolLoopState } from "../request/toolLoop";
import type { RunSubject } from "../chatOrigin";
import { reminderSinkOf } from "./reminderSink";
import { checkLeadTime, remindInstant } from "../utility/schedules/remindDue";
import { isCalendarDate, isWallTime } from "../utility/schedules/remindRule";
import { localZone } from "../utility/schedules/remindRuntime";

/** The client URL of the reminder tool. */
export const REMIND_URL = 'internal:remind';

export const REMIND_TOOL: MCPTool = {
    name: 'propose_reminder',
    description: 'Propose a reminder to the user as a card. Nothing is set until the user confirms it. Give "text" (1 to 500 characters) and exactly one of "at" (local time, YYYY-MM-DDTHH:mm) or "in_minutes" (whole minutes from now). The time must be 1 minute to 366 days ahead. At most 3 proposals per reply.',
    inputSchema: {
        type: 'object',
        properties: {
            text: { type: 'string' },
            at: { type: 'string' },
            in_minutes: { type: 'integer' },
        },
        required: ['text'],
    },
};

export const REMIND_TEXT_MAX = 500;
const MINUTE_MS = 60 * 1000;
const REMIND_MAX_AHEAD_MS = 366 * 24 * 60 * MINUTE_MS;

const PROPOSED = 'Proposed to the user as a card; it is not set until the user confirms.';
const NOT_HERE = "Error: reminders can't be proposed here.";
const FORBIDDEN = /[\u0000-\u0009\u000B-\u001F\u007F-\u009F]/;
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

/** What the tool reads from the page: the clock and the zone, so a test supplies both. */
export interface RemindToolDeps {
    now: () => number
    zone: () => string
}

function defaultDeps(): RemindToolDeps {
    return { now: () => Date.now(), zone: localZone };
}

/**
 * Proposes a reminder card for the conversation the run belongs to. It writes no reminder and no arm: the proposal is held by
 * the sink the run owner registered for the loop, and only the person's tap on the stored card creates anything. A call never
 * throws: a failure comes back as an `Error: ...` text.
 */
export class RemindClient extends MCPClientLike {
    constructor() {
        super(REMIND_URL);
        this.serverInfo.serverInfo.name = "Reminders";
        this.serverInfo.serverInfo.version = "1.0.0";
        this.serverInfo.instructions = "Propose a reminder for the user to confirm.";
    }

    async getToolList(): Promise<MCPTool[]> {
        return [REMIND_TOOL];
    }

    async callTool(toolName: string, args: unknown, ctx?: { subject?: RunSubject, toolLoop?: ToolLoopState }): Promise<RPCToolCallContent[]> {
        try {
            return [{ type: 'text', text: runRemindTool(toolName, args, ctx?.toolLoop) }];
        } catch (error) {
            return [{ type: 'text', text: `Error: ${toolName} failed: ${error instanceof Error ? error.message : String(error)}` }];
        }
    }
}

function codePointCount(text: string): number {
    let count = 0;
    for (const _ of text) {
        count++;
    }
    return count;
}

function pad2(value: number): string {
    return String(value).padStart(2, '0');
}

/** The wall date and time of `instant` in `zone`, or null for a zone this runtime does not know. */
function wallOf(instant: number, zone: string): { date: string, h: number, m: number } | null {
    let parts: Intl.DateTimeFormatPart[];
    try {
        parts = new Intl.DateTimeFormat('en-US', {
            timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric',
        }).formatToParts(new Date(instant));
    } catch {
        return null;
    }
    const read: Record<string, number> = {};
    for (const part of parts) {
        if (part.type !== 'literal') {
            read[part.type] = Number(part.value);
        }
    }
    if (![read.year, read.month, read.day, read.hour, read.minute].every(Number.isFinite)) {
        return null;
    }
    return { date: `${String(read.year).padStart(4, '0')}-${pad2(read.month)}-${pad2(read.day)}`, h: read.hour, m: read.minute };
}

export function runRemindTool(toolName: string, args: unknown, toolLoop: ToolLoopState | undefined, partial?: Partial<RemindToolDeps>): string {
    if (toolName !== REMIND_TOOL.name) {
        return `Unknown tool: ${toolName}`;
    }
    const deps = { ...defaultDeps(), ...partial };
    if (typeof args !== 'object' || args === null || Array.isArray(args)) {
        return 'Error: propose_reminder needs {"text": ..., "at": "YYYY-MM-DDTHH:mm"} or {"text": ..., "in_minutes": N}.';
    }
    const { text, at, in_minutes: inMinutes } = args as Record<string, unknown>;
    if (typeof text !== 'string' || text.trim() === '') {
        return 'Error: "text" is required and cannot be empty.';
    }
    if (codePointCount(text) > REMIND_TEXT_MAX) {
        return `Error: "text" is longer than ${REMIND_TEXT_MAX} characters.`;
    }
    if (FORBIDDEN.test(text) || LONE_SURROGATE.test(text)) {
        return 'Error: "text" contains control or invalid characters.';
    }
    if ((at === undefined) === (inMinutes === undefined)) {
        return 'Error: give exactly one of "at" or "in_minutes".';
    }
    const now = deps.now();
    const zone = deps.zone();
    let date: string;
    let h: number;
    let m: number;
    if (at !== undefined) {
        const match = typeof at === 'string' ? /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/.exec(at) : null;
        if (match === null || !isCalendarDate(match[1]) || !isWallTime(Number(match[2]), Number(match[3]))) {
            return 'Error: "at" must be a real local time written YYYY-MM-DDTHH:mm.';
        }
        date = match[1];
        h = Number(match[2]);
        m = Number(match[3]);
    } else {
        if (typeof inMinutes !== 'number' || !Number.isInteger(inMinutes) || inMinutes < 1 || inMinutes * MINUTE_MS > REMIND_MAX_AHEAD_MS) {
            return 'Error: "in_minutes" must be a whole number of minutes, at least 1 and at most 366 days.';
        }
        const wall = wallOf(Math.ceil((now + inMinutes * MINUTE_MS) / MINUTE_MS) * MINUTE_MS, zone);
        if (wall === null) {
            return 'Error: the time could not be worked out here.';
        }
        ({ date, h, m } = wall);
    }
    const instant = remindInstant({ date, h, m }, zone);
    switch (checkLeadTime(instant, now)) {
        case 'invalid':
            return 'Error: the time could not be worked out here.';
        case 'past':
            return 'Error: that time has already passed.';
        case 'too-soon':
            return 'Error: the time must be at least 1 minute ahead.';
        case 'ok':
            break;
    }
    if (instant === null || instant - now > REMIND_MAX_AHEAD_MS) {
        return 'Error: the time must be within 366 days.';
    }
    const sink = reminderSinkOf(toolLoop);
    if (sink === undefined) {
        return NOT_HERE;
    }
    const proposed = sink.propose({ text, date, h, m, zone });
    if (proposed.ok === false) {
        return 'Error: at most 3 reminders can be proposed in one reply.';
    }
    return PROPOSED;
}
