/**
 * The page's side of the local MCP programs of a Node server (`/api/mcp-programs/*`). The server starts and ends the
 * programs and keeps the yes; this file asks it and gives `spawnStdioClient` a shell whose child is a program on the
 * server. Plain signed-in requests only: a poll is held while an answer is awaited, and a beat is sent otherwise.
 *
 * No argument, variable or message of a program reaches a log line or an error from here.
 */
import { v4 } from "uuid";
import { transportKind } from "src/ts/storage/tauriByteTransport";
import { detach } from "../abortRace";
import { isRunnerPage } from "../utility/schedules/runnerPage";
import type { ShellModule } from "./stdioSpawn";
import type { AddOwnProgramResult, RemoveOwnProgramResult } from "./ownPrograms";

/** How long a question about approvals, a list, a revoke or a restore clear may take. */
export const NODE_APPROVAL_LIMIT_MS = 10_000;
/** How long a start may take; shorter than the start bound of a workspace server. */
export const NODE_START_LIMIT_MS = 15_000;
const NODE_SEND_LIMIT_MS = 30_000;
const NODE_STOP_LIMIT_MS = 10_000;
/** The longest wait of one poll, and how much longer the request itself may take. */
const POLL_WAIT_MS = 20_000;
const POLL_SLACK_MS = 10_000;
const BEAT_MS = 30_000;
const RETRY_MS = 1_000;
/** A program that no request reached for this long is taken as gone. The server ends it by the same time. */
const GONE_MS = 2 * 60 * 1000;

export type NodeProgramState = 'on' | 'off' | 'absent';
export type NodeApprovalChoice = 'once' | 'session' | 'remember';

/** One per page load: the server's session grants are bound to it. */
const PAGE_ID = v4();

/** Where the requests go; the defaults are the page's own. */
export type NodeProgramsSource = {
    url?: string
    fetch?: (url: string, init: RequestInit) => Promise<Response>
    authHeader?: () => Promise<string>
};

let source: NodeProgramsSource = {};

let storageModule: Promise<typeof import("src/ts/storage/nodeStorage")> | null = null;

/** Loaded on a Node page only, so the desktop's graph does not grow; one load serves every caller. */
function nodeStorage(): Promise<typeof import("src/ts/storage/nodeStorage")> {
    storageModule ??= import("src/ts/storage/nodeStorage");
    return storageModule;
}

/** Test seam: replaces the address, the sign-in and the sender. */
export function setNodeProgramsSourceForTests(next?: NodeProgramsSource): void {
    source = next ?? {};
}

/** Whether this page is served by a Node server and is not a Tauri shell. Synchronous and read at each call. */
export function isNodeProgramsPage(): boolean {
    return !!(globalThis as typeof globalThis & { __NODE__?: boolean }).__NODE__ && transportKind() === 'other';
}

/** `absent` off a Node page, on the schedule runner's page and when the capabilities could not be read. */
export async function nodeProgramState(): Promise<NodeProgramState> {
    if (!isNodeProgramsPage() || isRunnerPage()) {
        return 'absent';
    }
    const { nodeCaps } = await nodeStorage();
    const caps = await nodeCaps();
    return caps.ok ? caps.mcpPrograms ?? 'absent' : 'absent';
}

type Answer = { status: number, body: unknown };

async function authHeader(): Promise<string> {
    if (source.authHeader) {
        return await source.authHeader();
    }
    const { nodeServerAuthHeader } = await nodeStorage();
    return await nodeServerAuthHeader();
}

/** One request, rejecting after `limitMs` or when `signal` aborts, whatever the sign-in or the sender are doing. */
async function post(route: string, body: object, limitMs: number, signal?: AbortSignal): Promise<Answer> {
    const ctl = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let onAbort = () => {};
    const abandoned = new Promise<never>((_resolve, reject) => {
        const give = () => {
            ctl.abort();
            reject(new Error(`mcp-programs ${route}: no answer`));
        };
        onAbort = () => detach('MCP: a server request could not be abandoned', give);
        timer = setTimeout(onAbort, limitMs);
        signal?.addEventListener('abort', onAbort, { once: true });
        if (signal?.aborted) {
            give();
        }
    });
    const work = (async (): Promise<Answer> => {
        const auth = await authHeader();
        const send = source.fetch ?? ((url: string, init: RequestInit) => globalThis.fetch(url, init));
        const response = await send(`${source.url ?? '/api/mcp-programs'}/${route}`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'risu-auth': auth },
            body: JSON.stringify(body),
            cache: 'no-store',
            signal: ctl.signal,
        });
        const parsed: unknown = await response.json().catch((): unknown => null);
        return { status: response.status, body: parsed };
    })();
    try {
        return await Promise.race([work, abandoned]);
    } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
    }
}

function fieldsOf(body: unknown): Record<string, unknown> {
    return typeof body === 'object' && body !== null ? body as Record<string, unknown> : {};
}

/** The server's refusal code, or an empty string. */
function codeOf(answer: Answer): string {
    const code = fieldsOf(answer.body).code;
    return typeof code === 'string' ? code : '';
}

function failureOf(route: string, answer: Answer): Error {
    return new Error(`mcp-programs ${route}: ${answer.status}`);
}

/** Whether a yes of one of the owners stands on the server. Rejects when the server cannot be asked. */
export async function nodeApproved(owners: readonly string[], hash: string): Promise<boolean> {
    const answer = await post('approved', { page: PAGE_ID, owners, hash }, NODE_APPROVAL_LIMIT_MS);
    const approved = fieldsOf(answer.body).approved;
    if (answer.status !== 200 || typeof approved !== 'boolean') {
        throw failureOf('approved', answer);
    }
    return approved;
}

export async function nodeApprove(owner: string, hash: string, choice: NodeApprovalChoice): Promise<void> {
    const answer = await post('approve', { page: PAGE_ID, owner, hash, choice }, NODE_APPROVAL_LIMIT_MS);
    if (answer.status !== 200) {
        throw failureOf('approve', answer);
    }
}

/**
 * Replaces a schedule's yeses on the server: its rows of `hashes` stay, its others go, and `add` also stores the missing
 * ones. A 404 (the programs are off, or the server is too old to have the route) is done too: no run can start anything
 * there. Any other failure rejects.
 */
export async function nodeSetRunPrograms(owner: string, hashes: readonly string[], add: boolean): Promise<void> {
    const answer = await post('run-approvals', { owner, hashes, add }, NODE_APPROVAL_LIMIT_MS);
    if (answer.status !== 200 && answer.status !== 404) {
        throw failureOf('run-approvals', answer);
    }
}

export type NodeApprovalRow = { owner: string, hash: string, at: number };

function isApprovalRow(row: unknown): row is NodeApprovalRow {
    const fields = fieldsOf(row);
    return typeof fields.owner === 'string' && typeof fields.hash === 'string' && typeof fields.at === 'number';
}

/** The server's remembered rows. A server without the route has none; any other failure rejects. */
export async function nodeListApprovals(): Promise<{ rows: NodeApprovalRow[], unreadable: boolean }> {
    const answer = await post('list', {}, NODE_APPROVAL_LIMIT_MS);
    if (answer.status === 404) {
        return { rows: [], unreadable: false };
    }
    const { rows, unreadable } = fieldsOf(answer.body);
    if (answer.status !== 200 || !Array.isArray(rows) || !rows.every(isApprovalRow)) {
        throw failureOf('list', answer);
    }
    return { rows, unreadable: unreadable === true };
}

/** Never rejects. */
export async function nodeRevoke(owner: string, hash: string): Promise<'ok' | 'unreadable' | 'failed'> {
    try {
        const answer = await post('revoke', { owner, hash }, NODE_APPROVAL_LIMIT_MS);
        if (answer.status === 200) {
            return 'ok';
        }
        return codeOf(answer) === 'unreadable' ? 'unreadable' : 'failed';
    } catch {
        return 'failed';
    }
}

/**
 * Drops every yes on the server and ends its programs. True when a remembered row was removed. A server without the route
 * (404) has nothing to clear; any other failure rejects.
 */
export async function nodeRestoreClear(): Promise<boolean> {
    const answer = await post('restore-clear', {}, NODE_APPROVAL_LIMIT_MS);
    if (answer.status === 404) {
        return false;
    }
    if (answer.status !== 200) {
        throw failureOf('restore-clear', answer);
    }
    const removed = fieldsOf(answer.body).removed;
    return typeof removed === 'number' && removed > 0;
}

/** The server's own program names (the desktop's are in `ownPrograms.ts`). */
export type NodeOwnList =
    | { state: 'loaded', programs: string[] }
    | { state: 'unreadable' }
    /** The programs are off, or the server is too old to have the routes. */
    | { state: 'unavailable' };

/** Rejects when the server cannot be asked. */
export async function nodeListOwnPrograms(): Promise<NodeOwnList> {
    const answer = await post('own-list', {}, NODE_APPROVAL_LIMIT_MS);
    if (answer.status === 404) {
        return { state: 'unavailable' };
    }
    const { programs, unreadable } = fieldsOf(answer.body);
    if (answer.status !== 200 || !Array.isArray(programs) || !programs.every((entry) => typeof entry === 'string')) {
        throw failureOf('own-list', answer);
    }
    return unreadable === true ? { state: 'unreadable' } : { state: 'loaded', programs };
}

type OwnProgramReason = Extract<AddOwnProgramResult, { ok: false }>['reason'];

const OWN_REASONS: readonly OwnProgramReason[] = [
    'empty', 'too-long', 'character', 'arguments', 'script', 'path', 'builtin', 'duplicate', 'full', 'unreadable', 'not-saved',
];

/** `not-saved` for anything that is not one of the server's reasons, a server that cannot be asked included. */
async function askOwn(route: string, program: string): Promise<{ ok: true, program: string } | { ok: false, reason: OwnProgramReason }> {
    try {
        const answer = await post(route, { program }, NODE_APPROVAL_LIMIT_MS);
        const fields = fieldsOf(answer.body);
        if (answer.status === 200 && fields.ok === true) {
            return { ok: true, program: typeof fields.program === 'string' ? fields.program : program };
        }
        const reason = OWN_REASONS.find((known) => known === fields.reason);
        return { ok: false, reason: reason ?? 'not-saved' };
    } catch {
        return { ok: false, reason: 'not-saved' };
    }
}

/** Whether the server would take `program`, by the rules of its own platform. Saves nothing. Never rejects. */
export async function nodeCheckOwnProgram(program: string): Promise<AddOwnProgramResult> {
    return await askOwn('own-check', program);
}

/** Never rejects. */
export async function nodeAddOwnProgram(program: string): Promise<AddOwnProgramResult> {
    return await askOwn('own-add', program);
}

/** Never rejects. */
export async function nodeRemoveOwnProgram(program: string): Promise<RemoveOwnProgramResult> {
    const result = await askOwn('own-remove', program);
    if (result.ok === true) {
        return { ok: true };
    }
    return { ok: false, reason: result.reason === 'unreadable' ? 'unreadable' : 'not-saved' };
}

/** The server would not start the program; `code` is its fixed refusal code. */
export class NodeProgramRefusal extends Error {
    constructor(public readonly code: string) {
        super(`The server did not start the program (${code}).`);
        this.name = 'NodeProgramRefusal';
    }
}

export type NodeProgramLink = {
    /** The shell that `spawnStdioClient` uses in place of the desktop's plugin. One link serves one start. */
    loadShell: () => Promise<ShellModule>
    /** How long ago the server last answered for this program. */
    quietFor: () => number
    /** Asks once whether the program still runs; a program that is gone is reported before this returns. */
    check: () => Promise<void>
};

/**
 * The connection to one program on the server. `owners` are who the program is started for. `endForAll` is read inside
 * `kill()`: true ends the program for every page, false only leaves it.
 *
 * A program that is gone is reported as `close` first, and then every awaited request (pings aside) is answered with a
 * JSON-RPC error. A `write` after that rejects.
 */
export function createNodeProgramLink(input: { owners: readonly string[], endForAll: () => boolean }): NodeProgramLink {
    const follower = v4();
    const dataListeners: Array<(line: string) => void> = [];
    const closeHandlers: Array<() => void> = [];
    /** Requests of the page that no answer has arrived for, by id, with their method. */
    const awaited = new Map<string | number, string>();
    const ended = new AbortController();
    let program = '';
    let sendNumber = 0;
    let after = 0;
    let lastContact = Date.now();
    let polling = false;
    let beat: ReturnType<typeof setTimeout> | null = null;
    let sends: Promise<void> = Promise.resolve();

    const stopBeat = () => {
        if (beat !== null) {
            clearTimeout(beat);
            beat = null;
        }
    };

    const emit = (line: string) => {
        for (const listener of [...dataListeners]) {
            detach('MCP: a server program message could not be read', () => listener(line));
        }
    };

    /** The program is gone: no request of this link succeeds any more. */
    const gone = () => {
        if (ended.signal.aborted) {
            return;
        }
        ended.abort();
        stopBeat();
        for (const handler of [...closeHandlers]) {
            detach('MCP: a server program close handler failed', handler);
        }
        for (const [id, method] of awaited) {
            // An error to a ping would count as its pong.
            if (method !== 'ping') {
                emit(JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32000, message: 'The program stopped.' } }));
            }
        }
        awaited.clear();
    };

    const settle = (line: string) => {
        let id: unknown;
        try {
            id = fieldsOf(JSON.parse(line)).id;
        } catch {
            return;
        }
        if (typeof id !== 'string' && typeof id !== 'number') {
            return;
        }
        if (awaited.get(id) === 'ping') {
            // One pong shows the program reads; an earlier ping that was never answered must not hold a poll.
            for (const [key, method] of [...awaited]) {
                if (method === 'ping') {
                    awaited.delete(key);
                }
            }
        }
        awaited.delete(id);
    };

    /** One `follow`. Rejects when the server could not be asked. */
    const follow = async (waitMs: number) => {
        const answer = await post('follow', { program, follower, after, waitMs }, waitMs + POLL_SLACK_MS, ended.signal);
        if (answer.status === 404) {
            gone();
            return;
        }
        const { messages, ended: over } = fieldsOf(answer.body);
        if (answer.status !== 200 || !Array.isArray(messages)) {
            throw failureOf('follow', answer);
        }
        lastContact = Date.now();
        for (const item of messages) {
            const { n, text } = fieldsOf(item);
            if (typeof n === 'number' && typeof text === 'string' && n > after && !ended.signal.aborted) {
                after = n;
                settle(text);
                emit(text);
            }
        }
        if (over === true) {
            gone();
        }
    };

    const pause = () => new Promise<void>((resolve) => setTimeout(resolve, RETRY_MS));

    const poll = async (waitMs: number) => {
        polling = true;
        try {
            await follow(waitMs);
        } catch {
            if (!ended.signal.aborted) {
                if (Date.now() - lastContact >= GONE_MS) {
                    gone();
                }
                else {
                    await pause();
                }
            }
        } finally {
            polling = false;
        }
        schedule();
    };

    /** A long poll while an answer is awaited, otherwise one beat after a quiet while. */
    function schedule(): void {
        if (ended.signal.aborted || polling) {
            return;
        }
        if (awaited.size > 0) {
            stopBeat();
            detach('MCP: a server program poll failed', () => poll(POLL_WAIT_MS));
        }
        else if (beat === null) {
            beat = setTimeout(() => {
                beat = null;
                detach('MCP: a server program beat failed', () => poll(0));
            }, BEAT_MS);
        }
    }

    /** Sends message `n` until the server confirms it, for as long as the program may still be there. */
    const deliver = async (n: number, message: object) => {
        for (;;) {
            if (ended.signal.aborted) {
                throw new Error('The server program is gone.');
            }
            let answer: Answer | null = null;
            try {
                answer = await post('send', { program, follower, n, message }, NODE_SEND_LIMIT_MS, ended.signal);
            } catch {
                // Sent again below under the same number, which the server writes once.
            }
            if (answer !== null && answer.status === 200) {
                lastContact = Date.now();
                return;
            }
            if (answer !== null && answer.status === 404) {
                gone();
                continue;
            }
            if (answer !== null && (answer.status === 400 || answer.status === 413)) {
                throw failureOf('send', answer);
            }
            if (Date.now() - lastContact >= GONE_MS) {
                gone();
                continue;
            }
            await pause();
        }
    };

    const write = (data: string): Promise<void> => {
        if (ended.signal.aborted) {
            return Promise.reject(new Error('The server program is gone.'));
        }
        const message = fieldsOf(JSON.parse(data));
        const { id, method } = message;
        const requestId = typeof method === 'string' && (typeof id === 'string' || typeof id === 'number') ? id : null;
        if (requestId !== null) {
            awaited.set(requestId, method as string);
        }
        const n = ++sendNumber;
        // One message at a time, so the program reads them in the order they were written.
        const sent = sends.then(() => deliver(n, message));
        sends = sent.then(() => schedule(), () => {
            // The program never got this request, so no answer to it will come.
            if (requestId !== null) {
                awaited.delete(requestId);
            }
            schedule();
        });
        return sent;
    };

    const kill = async (): Promise<void> => {
        if (ended.signal.aborted) {
            return;
        }
        const now = input.endForAll();
        ended.abort();
        stopBeat();
        awaited.clear();
        const answer = await post('stop', { program, follower, now }, NODE_STOP_LIMIT_MS);
        if (answer.status !== 200) {
            throw failureOf('stop', answer);
        }
    };

    const shell: ShellModule = {
        Command: {
            create: (command, args, options) => ({
                stdout: { on: (_event, callback) => { dataListeners.push(callback); } },
                on: (_event, callback) => { closeHandlers.push(callback); },
                spawn: async () => {
                    const answer = await post('start', {
                        page: PAGE_ID, follower, owners: input.owners, command, args, env: Object.entries(options?.env ?? {}),
                    }, NODE_START_LIMIT_MS);
                    const started = fieldsOf(answer.body).program;
                    if (answer.status !== 200 || typeof started !== 'string') {
                        throw new NodeProgramRefusal(codeOf(answer));
                    }
                    program = started;
                    lastContact = Date.now();
                    schedule();
                    return { write, kill };
                },
            }),
        },
    };

    return {
        loadShell: async () => shell,
        quietFor: () => Date.now() - lastContact,
        check: async () => {
            if (program === '' || ended.signal.aborted) {
                return;
            }
            try {
                await follow(0);
            } catch {
                // Unknown: the next use of the program decides.
            }
        },
    };
}
