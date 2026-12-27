/**
 * The programs of the workspaces' stdio servers: one process per (workspace, server definition), shared by that
 * workspace's runs. Nothing here is reachable from the module registry (`MCPs`, `registry`, `creations`, `ensureMCP`,
 * the sweeps, `getMCPMeta`, `getMCPTools`): the entry map is private to this file, and `createMCPClient` refuses every
 * `wsmcp:` URL.
 *
 * Every entry has one `life`. Whatever ends it (an invalidation, the program's exit, the start bound, idle, a refused
 * start, a changed secret, the restore seal) ends it through `endEntry`; the program is stopped by the life's own
 * listener, a pending start by the spawn body. Waiters and in-flight calls wait on the life, never on the start's
 * promise, so each of them returns at the end whatever the start is awaiting.
 *
 * Admission (binding, resolution, the desktop's program list, the `ws:<id>` + spawn hash consent, the rechecks
 * including the restore seal) runs before any entry is looked at, so a process is only ever handed to a run of its own
 * workspace after that run's admission, and only with an equal spawn hash.
 *
 * No promise or callback here is left unobserved except through `detach` (abortRace.ts).
 */
import { detach, linkedAbort, raceAbort, type RaceOutcome } from "../abortRace";
import { advertisedToolKey, dispatchGateOf, type ToolLoopState } from "../request/toolLoop";
import type { WorkspaceStdioResolution } from "../utility/runServerTools";
import { libraryScopeOf } from "../utility/library/looseRun";
import type { MCPClient, MCPTool, RPCToolCallContent } from "./mcplib";
import { onServerInvalidated, readServerStamp, runWorkspaceOf, type ServerStamp } from "./runServerClients";
import { admitWorkspaceStdio, onWorkspaceStdioSealed, workspaceStdioSealed } from "./stdioApproval";
import { createNodeProgramLink, nodeProgramState, NodeProgramRefusal, type NodeProgramLink } from "./nodePrograms";
import { commandEnvOf, consentViewOf, stdioSpecHash, type WorkspaceStdioSpec } from "./stdioSpec";
import { spawnStdioClient, StdioStartCancelled, stdioSpawnRefusal, type ShellModule } from "./stdioSpawn";
import { noteProgramStarted, programStartMs, readMcpLimits } from "./mcpLimits";
import { programListed } from "./ownPrograms";
import { parseWorkspaceServerUrl } from "./workspaceServerUrl";

/** A still-enabled program with no call or listing in flight ends after this long; the next use starts it again under the stored approval. */
export const WORKSPACE_STDIO_IDLE_MS = 30 * 60 * 1000;
/** A live program on a Node server not heard from for this long is asked about before a run uses it. */
const NODE_PROGRAM_QUIET_MS = 15_000;

type Timer = ReturnType<typeof setTimeout>;

type End = 'killed' | 'closed' | 'expired' | 'stopped' | 'changed' | 'failed' | 'idle' | 'sealed';

type Refusal = 'notInstalled' | 'notAllowed' | 'hostBusy';

type Life = {
    /** The connection to the program on a Node server; null on the desktop. */
    link: NodeProgramLink | null;
    /** Why the Node server refused the start, when the refusal has its own notice. */
    refused: Refusal | null;
    key: string;
    ctl: AbortController;
    end: End | null;
    bound: Timer | null;
    idle: Timer | null;
};

type EntryBase = {
    key: string;
    wsId: string;
    url: string;
    entryId: string;
    spawnHash: string;
    life: Life;
};

type Pending = EntryBase & {
    state: 'pending';
    promise: Promise<void>;
    waiters: AbortSignal[];
};

type Live = EntryBase & {
    state: 'live';
    client: MCPClient;
    inFlight: number;
};

const entries = new Map<string, Pending | Live>();

export type WorkspaceStdioOutcome =
    | 'desktop' | 'changed' | 'needsSecret' | 'secretUnavailable' | 'declined' | 'declinedEarlier' | 'stopped' | 'sealed'
    | 'failed' | 'timedOut' | 'ended' | 'threw' | Refusal;

export type WorkspaceStdioUse<T> = { ok: true, value: T } | { ok: false, why: WorkspaceStdioOutcome };

export type WorkspaceStdioListing = { kind: 'tools', tools: MCPTool[] } | { kind: WorkspaceStdioOutcome };

export type WorkspaceStdioSeams = {
    /** Whether this build can start programs itself; the default is the desktop app. Otherwise a Node server page asks its server. */
    desktop?: boolean;
    connectionKey?: (carrier: { id: string }) => Promise<string>;
    loadShell?: () => Promise<ShellModule>;
};

type Run = {
    toolLoop: ToolLoopState;
    purpose: 'list' | 'call';
    /** A listing's workspace; a call takes it from the run's own binding. */
    workspaceId?: string;
    stamp?: ServerStamp;
    methodName?: string;
    budgetMs?: number;
};

const fail = (why: WorkspaceStdioOutcome): { ok: false, why: WorkspaceStdioOutcome } => ({ ok: false, why });

function entryKey(workspaceId: string, url: string): string {
    return `${workspaceId}\u0000${url}`;
}

function endEntry(life: Life, why: End): void {
    if (entries.get(life.key)?.life === life) {
        entries.delete(life.key);
    }
    life.end ??= why;
    if (life.bound !== null) {
        clearTimeout(life.bound);
        life.bound = null;
    }
    if (life.idle !== null) {
        clearTimeout(life.idle);
        life.idle = null;
    }
    life.ctl.abort();
}

function endAll(why: End): void {
    for (const entry of [...entries.values()]) {
        endEntry(entry.life, why);
    }
}

/** Ends every program of the server `entryId`; scoped, only that workspace's. */
export function killWorkspaceStdio(entryId: string, scope?: { workspaceId: string }): void {
    for (const entry of [...entries.values()]) {
        if (entry.entryId === entryId && (scope === undefined || entry.wsId === scope.workspaceId)) {
            endEntry(entry.life, 'killed');
        }
    }
}

onServerInvalidated((entryId, scope) => killWorkspaceStdio(entryId, scope));
onWorkspaceStdioSealed(() => endAll('sealed'));

/** Ends everything and forgets it. Only tests call this. */
export function resetWorkspaceStdioForTests(): void {
    endAll('killed');
    entries.clear();
}

function armIdle(live: Live): void {
    const life = live.life;
    if (life.idle !== null) {
        clearTimeout(life.idle);
    }
    life.idle = setTimeout(() => detach('MCP: a workspace server idle end failed', () => {
        if (live.inFlight === 0 && entries.get(live.key) === live) {
            endEntry(life, 'idle');
        }
    }), WORKSPACE_STDIO_IDLE_MS);
}

/** One outcome table for joins and uses: the run's Stop, then why the entry ended, then the listing budget. */
function endOutcome(phase: 'join' | 'use', run: Run, life: Life, budgetFired: boolean): WorkspaceStdioOutcome {
    if (run.toolLoop.signal?.aborted === true) {
        return 'stopped';
    }
    const calling = run.purpose === 'call';
    if (life.refused !== null) {
        return calling ? 'failed' : life.refused;
    }
    switch (life.end) {
        case 'killed':
        case 'changed':
            return phase === 'use' && calling ? 'ended' : 'changed';
        case 'closed':
        case 'failed':
        case 'idle':
            return phase === 'use' && calling ? 'ended' : 'failed';
        case 'expired':
            return calling ? 'failed' : 'timedOut';
        case 'stopped':
            return 'stopped';
        case 'sealed':
            return 'sealed';
        default:
            return budgetFired && !calling ? 'timedOut' : 'failed';
    }
}

type Rst = typeof import('../utility/runServerTools');

function refusalOutcome(code: string): Refusal | null {
    switch (code) {
        case 'not-installed': return 'notInstalled';
        case 'not-allowed': return 'notAllowed';
        case 'too-many': return 'hostBusy';
        default: return null;
    }
}

function createEntry(
    key: string, wsId: string, url: string, entryId: string, hash: string, spawnHash: string,
    spec: WorkspaceStdioSpec, rst: Rst, loadShell: (() => Promise<ShellModule>) | undefined, node: boolean, startMs: number,
): Pending {
    const life: Life = { key, ctl: new AbortController(), end: null, bound: null, idle: null, link: null, refused: null };
    if (node) {
        // Stopped for every page only when the server record changed; `kill()` reads this.
        life.link = createNodeProgramLink({ owners: [`ws:${wsId}`], endForAll: () => life.end === 'killed' || life.end === 'changed' });
    }
    const waiters: AbortSignal[] = [];
    const pending: Pending = { state: 'pending', key, wsId, url, entryId, spawnHash, life, waiters, promise: Promise.resolve() };
    entries.set(key, pending);
    life.bound = setTimeout(() => detach('MCP: a workspace server start bound failed', () => endEntry(life, 'expired')), startMs);
    pending.promise = (async () => {
        try {
            const client = await spawnStdioClient(url, spec.command, spec.args, commandEnvOf(spec), {
                client: { oauth: 'off' },
                signal: life.ctl.signal,
                loadShell: loadShell ?? life.link?.loadShell,
                beforeCreate: () => {
                    const waitersGone = !waiters.some((signal) => !signal.aborted);
                    const ok = entries.get(key)?.life === life && !waitersGone && rst.stdioDefHashNow(entryId) === hash;
                    if (!ok) {
                        endEntry(life, waitersGone ? 'stopped' : 'changed');
                    }
                    return ok;
                },
                onClose: () => endEntry(life, 'closed'),
            }, startMs);
            if (life.end !== null) {
                detach('MCP: a workspace server client could not be closed', () => client.destroy());
                return;
            }
            const live: Live = { state: 'live', key, wsId, url, entryId, spawnHash, life, client, inFlight: 0 };
            entries.set(key, live);
            noteProgramStarted(url);
            life.ctl.signal.addEventListener('abort', () => detach('MCP: a workspace server client could not be closed', () => client.destroy()), { once: true });
            armIdle(live);
        }
        catch (error) {
            if (error instanceof NodeProgramRefusal) {
                life.refused = refusalOutcome(error.code);
            }
            if (!(error instanceof StdioStartCancelled)) {
                console.warn('MCP: a workspace server program did not start:', error);
            }
            endEntry(life, 'failed');
        }
        finally {
            if (life.bound !== null) {
                clearTimeout(life.bound);
                life.bound = null;
            }
        }
    })();
    return pending;
}

/** The live entry once the start settled, or null: the waiter's own Stop, the entry's end or a start that failed. */
async function join(pending: Pending, waitSignal: AbortSignal): Promise<Live | null> {
    pending.waiters.push(waitSignal);
    const link = linkedAbort(waitSignal, pending.life.ctl.signal);
    let raced: RaceOutcome<void>;
    try {
        raced = await raceAbort(link.signal, pending.promise, { label: 'MCP: a workspace server start was abandoned by a waiter' });
    }
    finally {
        link.dispose();
    }
    if (raced.settled) {
        const current = entries.get(pending.key);
        if (current?.state === 'live' && current.life === pending.life) {
            return current;
        }
    }
    return null;
}

async function useEntry<T>(live: Live, run: Run, waitSignal: AbortSignal, budgetFired: () => boolean, fn: (client: MCPClient) => Promise<T>): Promise<WorkspaceStdioUse<T>> {
    live.inFlight++;
    if (live.life.idle !== null) {
        clearTimeout(live.life.idle);
        live.life.idle = null;
    }
    const link = linkedAbort(waitSignal, live.life.ctl.signal);
    try {
        const raced = await raceAbort(link.signal, () => fn(live.client), { label: 'MCP: a workspace server call was abandoned' });
        if (raced.settled) {
            return { ok: true, value: raced.value };
        }
        return fail(endOutcome('use', run, live.life, budgetFired()));
    }
    catch {
        return fail(run.toolLoop.signal?.aborted === true ? 'stopped' : run.purpose === 'call' ? 'threw' : 'failed');
    }
    finally {
        link.dispose();
        live.inFlight--;
        if (live.inFlight === 0 && entries.get(live.key) === live) {
            armIdle(live);
        }
    }
}

/**
 * Runs `fn` on the program of the workspace server `url`, starting it when the run's workspace has none.
 * a. Off the desktop and off a Node server with programs on, nothing is asked or read. b. The run binding: a call needs the workspace of its run and the
 * advertised tool, a listing its own workspace. c. The record, the enable, the stamp and the secrets are resolved.
 * d. On the desktop the program must be built in or on the user's list, asked before the workspace admits the spawn.
 * e. The run, the stamp, the definition and the restore seal are rechecked in one
 * synchronous step with f, which hands out, joins or creates the entry. No entry is read before d.
 */
async function runOnEntry<T>(url: string, run: Run, seams: WorkspaceStdioSeams, fn: (client: MCPClient) => Promise<T>): Promise<WorkspaceStdioUse<T>> {
    const toolLoop = run.toolLoop;
    const native = seams.desktop ?? stdioSpawnRefusal() === null;
    // Asked only where this build cannot start programs itself, so the desktop gets no await here.
    const node = !native && await nodeProgramState() === 'on';
    if (!native && !node) {
        return fail('desktop');
    }
    const parsed = parseWorkspaceServerUrl(url);
    if (parsed === null || parsed.kind !== 'stdio') {
        return fail('changed');
    }
    let workspaceId: string;
    if (run.purpose === 'call') {
        const bound = libraryScopeOf(toolLoop);
        if (typeof bound !== 'string' || bound === '' || run.methodName === undefined || toolLoop.advertised?.has(advertisedToolKey(run.methodName, url)) !== true) {
            return fail('changed');
        }
        workspaceId = bound;
    }
    else {
        if (run.workspaceId === undefined || runWorkspaceOf(toolLoop) !== run.workspaceId) {
            return fail('changed');
        }
        workspaceId = run.workspaceId;
    }

    const rst = await import('../utility/runServerTools');
    const resolved: WorkspaceStdioResolution = await rst.resolveWorkspaceStdio({
        workspaceId, entryId: parsed.id, hash: parsed.hash, stamp: run.stamp, signal: toolLoop.signal, readKey: seams.connectionKey,
    });
    if (resolved.kind !== 'ready') {
        return fail(resolved.kind);
    }

    // Read on every run, so a program taken off the list is not used by a later one. The Node server decides for itself.
    if (native && !await programListed(resolved.spec.command)) {
        return fail(run.purpose === 'call' ? 'failed' : 'notAllowed');
    }

    // The Node server can compute only the hash of what it starts, so that hash is the admission key there.
    const spawnHash = node
        ? await stdioSpecHash({ command: resolved.spec.command, args: resolved.spec.args, env: commandEnvOf(resolved.spec) })
        : resolved.spawnHash;
    if (node) {
        // A program that ended while nothing was awaited is replaced by a new start.
        const known = entries.get(entryKey(workspaceId, url));
        if (known?.state === 'live' && known.life.link !== null && known.life.link.quietFor() >= NODE_PROGRAM_QUIET_MS) {
            await known.life.link.check();
        }
    }

    const runSignal = toolLoop.signal ?? new AbortController().signal;
    const admission = await admitWorkspaceStdio({
        workspaceId, workspaceName: resolved.workspaceName, entryId: parsed.id, serverName: resolved.serverName,
        url, consent: consentViewOf(resolved.spec), spawnHash, signal: runSignal, toolLoop,
    });
    if (admission !== 'admitted') {
        return fail(admission);
    }
    const startMs = programStartMs(url, await readMcpLimits());

    if (runSignal.aborted) {
        return fail('stopped');
    }
    // A spawn consent answered after the run's page can no longer save starts no call; a listing is not a model call.
    if (run.purpose === 'call' && dispatchGateOf(toolLoop) === 'stop') {
        return fail('stopped');
    }
    const now = readServerStamp(parsed.id, workspaceId);
    if (now.epoch !== resolved.stamp.epoch || now.wsEpoch !== resolved.stamp.wsEpoch || rst.stdioDefHashNow(parsed.id) !== parsed.hash) {
        return fail('changed');
    }
    if (workspaceStdioSealed()) {
        return fail('sealed');
    }

    // The listing budget starts here, after the consent: a prompt left open does not use it up.
    let budget: { ctl: AbortController, timer: Timer } | null = null;
    if (run.purpose === 'list' && run.budgetMs !== undefined) {
        const ctl = new AbortController();
        budget = { ctl, timer: setTimeout(() => detach('MCP: a workspace server listing budget failed', () => ctl.abort()), run.budgetMs) };
    }
    const waitLink = linkedAbort(toolLoop.signal, budget?.ctl.signal);
    const budgetFired = () => budget?.ctl.signal.aborted === true;
    try {
        const key = entryKey(workspaceId, url);
        let current = entries.get(key);
        if (current !== undefined && current.spawnHash !== spawnHash) {
            endEntry(current.life, 'changed');
            current = undefined;
        }
        let live: Live;
        if (current?.state === 'live') {
            live = current;
        }
        else {
            const pending = current ?? createEntry(key, workspaceId, url, parsed.id, parsed.hash, spawnHash, resolved.spec, rst, seams.loadShell, node, startMs);
            const joined = await join(pending, waitLink.signal);
            if (joined === null) {
                return fail(endOutcome('join', run, pending.life, budgetFired()));
            }
            live = joined;
        }
        return await useEntry(live, run, waitLink.signal, budgetFired, fn);
    }
    finally {
        if (budget !== null) {
            clearTimeout(budget.timer);
        }
        waitLink.dispose();
    }
}

/** The tools of a workspace stdio server for a listing. `budgetMs` is armed after the consent. */
export async function listWorkspaceStdio(
    url: string,
    run: { toolLoop: ToolLoopState, workspaceId: string, stamp: ServerStamp, budgetMs: number },
    seams: WorkspaceStdioSeams = {},
): Promise<WorkspaceStdioListing> {
    const used = await runOnEntry(url, { ...run, purpose: 'list' }, seams, (client) => client.getToolList());
    return used.ok === false ? { kind: used.why } : { kind: 'tools', tools: used.value };
}

/** One tool call on the calling workspace's program. The start is bound by the owner; a call has no other budget. */
export async function callWorkspaceStdio(
    url: string,
    methodName: string,
    args: unknown,
    toolLoop: ToolLoopState,
    seams: WorkspaceStdioSeams = {},
): Promise<WorkspaceStdioUse<RPCToolCallContent[]>> {
    return await runOnEntry(url, { toolLoop, purpose: 'call', methodName }, seams, (client) => client.callTool(methodName, args));
}
