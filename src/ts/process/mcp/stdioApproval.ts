import { getAppStore } from "src/ts/storage/store/appStore";
import { alertError, alertStdioConsent, waitUnreadNotice, type StdioConsentView } from "src/ts/alert";
import { language } from "src/lang";
import { isTauri } from "src/ts/platform";
import { detach, raceAbort } from "../abortRace";
import type { ToolLoopState } from "../request/toolLoop";
import type { KeptSealedClear, KeptSealedOptions } from "./toolGrants";
import { isNodeProgramsPage, nodeApprove, nodeApproved, nodeListApprovals, nodeRestoreClear, nodeRevoke, nodeSetRunPrograms, type NodeApprovalChoice } from "./nodePrograms";
import { auditSpawnDecision, auditSpawnRevoked } from "./toolAudit";
import { formatStdioConsent, formatWorkspaceStdioConsent, stdioSpecHash, type StdioSpec, type WorkspaceStdioConsentView } from "./stdioSpec";

/**
 * The approvals of the desktop live only in this byte-store key: never in the database, a module, `.bin` or `.risum`.
 * On a Node server page they are the server's: admission, list and revoke ask it, and the page's file is not used.
 */
export const MCP_STDIO_APPROVALS_KEY = 'consent/mcp-stdio-approvals.json';

const FORMAT_VERSION = 1;

export type StdioOwner = {
    moduleId: string;
    moduleName: string;
};

type Approvals = Record<string, Record<string, { at: number }>>;

/**
 * `loaded`: the stored value was absent or readable, and approvals are persisted.
 * `unwritable`: it could not be read (it threw, did not parse, or is a newer format). The stored bytes are kept
 * as they are and never written for the rest of the page; approvals hold in memory only.
 */
type ApprovalState = {
    mode: 'loaded' | 'unwritable';
    approvals: Approvals;
    noticeShown: boolean;
};

let statePromise: Promise<ApprovalState> | null = null;
let writeChain: Promise<void> = Promise.resolve();
const asks = new Map<string, Promise<boolean>>();
const declined = new Set<string>();
/** "This session" answers, by owner key and hash: in memory only, never in the approvals file or the rows-only check. */
const sessionGrants = new Set<string>();
const workspaceAsks = new Map<string, Promise<AskOutcome | 'failed'>>();
const declinedWs = new Map<string, { workspaceId: string, entryId: string }>();
const sealListeners = new Set<() => void>();
/** Set by the restore's clear; while set no workspace row matches and no workspace answer is stored. */
let workspaceSealed = false;

/** A map without a prototype, so a module id such as `__proto__` is an ordinary key. */
function emptyMap<T>(): Record<string, T> {
    return Object.create(null) as Record<string, T>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The approvals of a v1 file, or `null` when the bytes are not a v1 file of the expected shape. */
function decodeApprovals(bytes: Uint8Array): Approvals | null {
    let data: unknown;
    try {
        data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    } catch {
        return null;
    }
    if (!isRecord(data) || data.v !== FORMAT_VERSION || !isRecord(data.approvals)) {
        return null;
    }
    const approvals = emptyMap<Approvals[string]>();
    for (const [moduleId, hashes] of Object.entries(data.approvals)) {
        if (!isRecord(hashes)) {
            return null;
        }
        const entry = emptyMap<{ at: number }>();
        for (const [hash, meta] of Object.entries(hashes)) {
            if (!isRecord(meta)) {
                return null;
            }
            entry[hash] = { at: typeof meta.at === 'number' ? meta.at : 0 };
        }
        approvals[moduleId] = entry;
    }
    return approvals;
}

function loadState(): Promise<ApprovalState> {
    statePromise ??= (async (): Promise<ApprovalState> => {
        try {
            const store = await getAppStore();
            const { bytes } = await store.read(MCP_STDIO_APPROVALS_KEY);
            if (bytes === null) {
                return { mode: 'loaded', approvals: emptyMap(), noticeShown: false };
            }
            const approvals = decodeApprovals(bytes);
            if (approvals === null) {
                return { mode: 'unwritable', approvals: emptyMap(), noticeShown: false };
            }
            return { mode: 'loaded', approvals, noticeShown: false };
        } catch (error) {
            console.error('MCP: Failed to read the stdio approvals:', error);
            return { mode: 'unwritable', approvals: emptyMap(), noticeShown: false };
        }
    })();
    return statePromise;
}

function persist(state: ApprovalState) {
    if (state.mode !== 'loaded') {
        return;
    }
    writeChain = writeChain.then(async () => {
        try {
            const bytes = new TextEncoder().encode(JSON.stringify({ v: FORMAT_VERSION, approvals: state.approvals }));
            const store = await getAppStore();
            await store.write(MCP_STDIO_APPROVALS_KEY, bytes, 'unconditional');
        } catch (error) {
            console.error('MCP: Failed to save the stdio approvals:', error);
        }
    });
}

function isApprovedIn(state: ApprovalState, moduleId: string, hash: string) {
    return Object.prototype.hasOwnProperty.call(state.approvals[moduleId] ?? {}, hash);
}

export async function isStdioApproved(moduleId: string, hash: string): Promise<boolean> {
    return isApprovedIn(await loadState(), moduleId, hash);
}

/** A module's owner key on a Node server. The desktop's file names a module by its id alone. */
const MODULE_OWNER_PREFIX = 'mod:';

/** The key of a workspace's rows in the approvals file; a module id that starts with `ws:` shares the prefix and is cleared with them. */
const WORKSPACE_OWNER_PREFIX = 'ws:';

function approvalsLocation(): string {
    return isTauri ? `${MCP_STDIO_APPROVALS_KEY} (app data folder)` : MCP_STDIO_APPROVALS_KEY;
}

/** A consent question: who answers (the row's owner key), what is approved (the hash), what the user reads and what the log names. */
type AskTarget = {
    ownerKey: string;
    hash: string;
    prompt: string;
    url: string;
    /** The workspace that answers; null for a module. A workspace answer is never stored while the restore seal is set. */
    ws: string | null;
    toolLoop?: ToolLoopState;
};

/** What the person chose: `once` admits this start only, `session` until the page reloads, `remember` stores a row. */
type StdioChoice = 'once' | 'session' | 'remember' | 'declined';

/** A choice, or `sealed`: the answer landed after the restore seal, so it admits and stores nothing. */
type AskOutcome = StdioChoice | 'sealed';

/**
 * The prompt's two parts. The formatters put the question last, after a blank line, and no locale's question holds a
 * blank line (pinned in stdioConsentPrompt.svelte.test.ts), so the last blank line is the one before the question and
 * nothing a module or workspace names can move it.
 */
function promptViewOf(prompt: string): StdioConsentView {
    const split = prompt.lastIndexOf('\n\n');
    return split < 0 ? { details: prompt, question: '' } : { details: prompt.slice(0, split), question: prompt.slice(split + 2) };
}

/**
 * Remember, This session and Once start the program; Decline, Escape, Back, a withdrawn prompt and any other answer
 * decline. Each accepting answer is matched by name, so nothing the dialog returns can reach Remember by default.
 */
async function promptStdioConsent(prompt: string): Promise<StdioChoice> {
    const answer: unknown = await alertStdioConsent(promptViewOf(prompt));
    switch (answer) {
        case 'remember': return 'remember';
        case 'session': return 'session';
        case 'once': return 'once';
        default: return 'declined';
    }
}

function sessionKey(ownerKey: string, hash: string): string {
    return `${ownerKey}\u0000${hash}`;
}

/** Applies an answer: a workspace answer that lands after the restore seal stores nothing and admits nothing. */
function recordStdioConsent(state: ApprovalState, target: AskTarget, choice: StdioChoice): AskOutcome {
    if (choice === 'declined') {
        return choice;
    }
    if (target.ws !== null && workspaceSealed) {
        // The restore cleared the workspace rows while this prompt was open: its answer must not bring one back,
        // and no answer admits a workspace start after the seal.
        return 'sealed';
    }
    if (choice === 'once') {
        return choice;
    }
    if (choice === 'session') {
        sessionGrants.add(sessionKey(target.ownerKey, target.hash));
    }
    else {
        (state.approvals[target.ownerKey] ??= emptyMap<{ at: number }>())[target.hash] = { at: Date.now() };
        persist(state);
    }
    return choice;
}

function isGranted(state: ApprovalState, ownerKey: string, hash: string): boolean {
    return isApprovedIn(state, ownerKey, hash) || sessionGrants.has(sessionKey(ownerKey, hash));
}

/** The approval log value of an answer; a sealed answer is logged by what was chosen. */
function auditedDecision(choice: StdioChoice): 'once' | 'session' | 'always' | 'deny' {
    switch (choice) {
        case 'once': return 'once';
        case 'session': return 'session';
        case 'remember': return 'always';
        case 'declined': return 'deny';
    }
}

async function ask(state: ApprovalState, target: AskTarget): Promise<AskOutcome> {
    // A prompt shown while a notice is up would replace it unseen, including the unreadable-approvals notice of an earlier ask.
    await waitUnreadNotice();
    const choice = await promptStdioConsent(target.prompt);
    const outcome = recordStdioConsent(state, target, choice);
    auditSpawnDecision({ url: target.url, dec: auditedDecision(choice), ws: target.ws, toolLoop: target.toolLoop });
    // The notice follows the answered prompt; an ask started after it waits for it to be read first. An ask
    // already waiting on this prompt's answer can still cover it: the notice is informational and is lost
    // for the page only in that case.
    if (state.mode === 'unwritable' && !state.noticeShown) {
        state.noticeShown = true;
        alertError(language.alerts.mcpStdioApprovalsUnreadable(approvalsLocation()));
    }
    return outcome;
}

/** Whether an answer starts the program: any of the three accepting buttons, and never a sealed or declined answer. */
function admits(outcome: AskOutcome): boolean {
    return outcome === 'once' || outcome === 'session' || outcome === 'remember';
}

/** Sends an accepting answer to the Node server. One step on the write chain, so a restore's clear is sent after it. */
async function sendNodeApproval(ownerKey: string, hash: string, choice: NodeApprovalChoice): Promise<boolean> {
    const step = writeChain.then(async (): Promise<boolean> => {
        try {
            await nodeApprove(ownerKey, hash, choice);
            return true;
        } catch (error) {
            console.error('MCP: Failed to send a stdio approval:', error);
            return false;
        }
    });
    writeChain = step.then(() => undefined);
    return await step;
}

/** A schedule's own owner on a Node server. */
const RUN_OWNER_PREFIX = 'run:';

/**
 * Stores or takes back what the runs of a schedule may start on a Node server, which keeps the yes of `hashes` for this
 * schedule and drops its others; `add` also stores the missing ones. False when the server did not take it; true with no
 * request on a page that has no such server. A step on the write chain, so a restore's clear is sent after it; while the
 * restore seal is set nothing is added.
 */
export async function setRunPrograms(scheduleId: string, hashes: readonly string[], add: boolean): Promise<boolean> {
    if (!isNodeProgramsPage()) {
        return true;
    }
    if (add && workspaceSealed) {
        return false;
    }
    const step = writeChain.then(async (): Promise<boolean> => {
        try {
            await nodeSetRunPrograms(`${RUN_OWNER_PREFIX}${scheduleId}`, hashes, add);
            return true;
        } catch (error) {
            console.error('MCP: Failed to set the programs of a schedule:', error);
            return false;
        }
    });
    writeChain = step.then(() => undefined);
    return await step;
}

/**
 * `ask` for a Node server page: an accepting answer is sent to the server, and `failed` says it did not take it. An answer
 * that lands after the restore seal is `sealed` for every owner and is not sent.
 */
async function askOnNode(target: AskTarget): Promise<AskOutcome | 'failed'> {
    await waitUnreadNotice();
    const choice = await promptStdioConsent(target.prompt);
    let outcome: AskOutcome | 'failed' = choice;
    if (choice !== 'declined') {
        if (workspaceSealed) {
            outcome = 'sealed';
        }
        else if (!await sendNodeApproval(target.ownerKey, target.hash, choice)) {
            outcome = 'failed';
        }
    }
    auditSpawnDecision({ url: target.url, dec: auditedDecision(choice), ws: target.ws, toolLoop: target.toolLoop });
    return outcome;
}

/**
 * The module branch of `admitStdio` on a Node server page: a remembered or session yes of any owner on the server admits,
 * else the first owner is asked. It throws when the server cannot be asked, before any prompt.
 */
async function admitStdioOnNode(spec: StdioSpec, hash: string, owners: readonly StdioOwner[], url: string): Promise<boolean> {
    if (workspaceSealed) {
        return false;
    }
    if (await nodeApproved(owners.map((owner) => `${MODULE_OWNER_PREFIX}${owner.moduleId}`), hash)) {
        return true;
    }
    const ownerKey = `${MODULE_OWNER_PREFIX}${owners[0].moduleId}`;
    const askKey = `${ownerKey}\u0000${hash}`;
    if (declined.has(askKey)) {
        return false;
    }
    let pending = asks.get(askKey);
    if (!pending) {
        pending = askOnNode({ ownerKey, hash, prompt: formatStdioConsent(owners[0].moduleName, spec, true), url, ws: null }).then((outcome) => {
            if (outcome === 'failed') {
                throw new Error('MCP: the server did not take the answer to the consent question');
            }
            if (outcome === 'declined') {
                declined.add(askKey);
                return false;
            }
            return admits(outcome);
        }).finally(() => {
            asks.delete(askKey);
        });
        asks.set(askKey, pending);
    }
    return await pending;
}

/**
 * Whether a program named by a module may start. A spec approved for any owner module (by id and spec hash,
 * stored or granted for this session) is admitted; otherwise the first owner is asked, concurrent asks share
 * one prompt, and a decline is remembered for the page. An answer of "Once" admits only the callers waiting on
 * that prompt: the next call asks again. A spec with no owner is never admitted. `url` is the module's MCP URL, named in
 * the approval log by its spec hash.
 */
export async function admitStdio(spec: StdioSpec, owners: readonly StdioOwner[], url: string): Promise<boolean> {
    if (owners.length === 0) {
        return false;
    }
    const hash = await stdioSpecHash(spec);
    if (isNodeProgramsPage()) {
        return await admitStdioOnNode(spec, hash, owners, url);
    }
    const state = await loadState();
    if (owners.some((owner) => isGranted(state, owner.moduleId, hash))) {
        return true;
    }
    const first = owners[0];
    const askKey = `${first.moduleId}\u0000${hash}`;
    if (declined.has(askKey)) {
        return false;
    }
    let pending = asks.get(askKey);
    if (!pending) {
        pending = ask(state, {
            ownerKey: first.moduleId, hash, prompt: formatStdioConsent(first.moduleName, spec), url, ws: null,
        }).then((outcome) => {
            const accepted = admits(outcome);
            if (!accepted) {
                declined.add(askKey);
            }
            return accepted;
        }).finally(() => {
            asks.delete(askKey);
        });
        asks.set(askKey, pending);
    }
    return await pending;
}

/** `failed`: a Node server could not be asked or did not take the answer. */
export type WorkspaceStdioAdmission = 'admitted' | 'declined' | 'declinedEarlier' | 'stopped' | 'sealed' | 'failed';

export type WorkspaceStdioAdmitInput = {
    workspaceId: string;
    /** Null for a run without a workspace. */
    workspaceName: string | null;
    /** The server record's id, kept with the decline so a later reset can name it. */
    entryId: string;
    serverName: string;
    /** The `wsmcp:stdio/<id>/<hash>` URL, named in the approval log. */
    url: string;
    consent: WorkspaceStdioConsentView;
    spawnHash: string;
    signal: AbortSignal;
    toolLoop?: ToolLoopState;
};

/**
 * Whether the program of a workspace server may start for this workspace. The restore seal is checked before any row is
 * looked at, so while it is set no workspace row matches and nothing is asked. Otherwise the row `ws:<id>` + spawn hash
 * admits; an earlier decline on this page answers `declinedEarlier` with no prompt; else the workspace is asked, and
 * concurrent asks for the same workspace and spawn share one prompt. A waiter whose own signal fires gets `stopped`
 * while the prompt stays; its answer is still stored (Remember, This session) and logged. "Once" admits the waiters that
 * are still waiting and leaves nothing behind.
 */
export async function admitWorkspaceStdio(input: WorkspaceStdioAdmitInput): Promise<WorkspaceStdioAdmission> {
    const node = isNodeProgramsPage();
    // Null on a Node server page, where the page's file is not read.
    const state = node ? null : await loadState();
    if (workspaceSealed) {
        return 'sealed';
    }
    if (input.signal.aborted) {
        return 'stopped';
    }
    const ownerKey = `${WORKSPACE_OWNER_PREFIX}${input.workspaceId}`;
    if (state !== null) {
        if (isGranted(state, ownerKey, input.spawnHash)) {
            return 'admitted';
        }
    }
    else {
        const asked = await raceAbort(input.signal, () => nodeApproved([ownerKey], input.spawnHash).then(
            (approved) => ({ approved }),
            () => null,
        ), { label: 'MCP: a workspace stdio approval question was abandoned by Stop' });
        if (!asked.settled) {
            return 'stopped';
        }
        if (asked.value === null) {
            return 'failed';
        }
        if (asked.value.approved) {
            return 'admitted';
        }
    }
    const askKey = `${ownerKey}\u0000${input.spawnHash}`;
    if (declinedWs.has(askKey)) {
        return 'declinedEarlier';
    }
    let pending = workspaceAsks.get(askKey);
    if (!pending) {
        const target: AskTarget = {
            ownerKey, hash: input.spawnHash, url: input.url, ws: input.workspaceId, toolLoop: input.toolLoop,
            prompt: formatWorkspaceStdioConsent(input.workspaceName, input.serverName, input.consent, node),
        };
        const answer: Promise<AskOutcome | 'failed'> = state === null ? askOnNode(target) : ask(state, target);
        pending = answer.then((outcome) => {
            if (outcome === 'declined') {
                declinedWs.set(askKey, { workspaceId: input.workspaceId, entryId: input.entryId });
            }
            return outcome;
        }).finally(() => {
            workspaceAsks.delete(askKey);
        });
        workspaceAsks.set(askKey, pending);
    }
    const raced = await raceAbort(input.signal, pending, { label: 'MCP: a workspace stdio consent was abandoned by Stop' });
    if (!raced.settled) {
        return 'stopped';
    }
    return raced.value === 'declined' || raced.value === 'sealed' || raced.value === 'failed' ? raced.value : 'admitted';
}

/** Forgets the page's decline of a workspace server, so the next use asks again. */
export function resetWorkspaceStdioDecline(target: { workspaceId: string, entryId: string }): void {
    for (const [key, value] of [...declinedWs]) {
        if (value.workspaceId === target.workspaceId && value.entryId === target.entryId) {
            declinedWs.delete(key);
        }
    }
}

/** Whether the page holds a decline of this workspace server; read-only, so admission is unchanged. */
export function workspaceStdioDeclined(target: { workspaceId: string, entryId: string }): boolean {
    for (const value of declinedWs.values()) {
        if (value.workspaceId === target.workspaceId && value.entryId === target.entryId) {
            return true;
        }
    }
    return false;
}

export function workspaceStdioSealed(): boolean {
    return workspaceSealed;
}

/**
 * Runs `listener` synchronously, right after the restore seal is set. The workspace stdio owner ends every program it holds
 * from here, so the owner needs no import of this file's callers. The returned function removes the listener.
 */
export function onWorkspaceStdioSealed(listener: () => void): () => void {
    sealListeners.add(listener);
    return () => { sealListeners.delete(listener); };
}

export type WorkspaceStdioClear =
    | { ok: true, release: () => void, kept?: string }
    | { ok: false, detail: string };

/**
 * The restore's clear of the workspace rows. Seals first and synchronously, so nothing matches and no workspace answer is
 * stored from that moment, and tells the seal listeners; then one step on the write chain:
 * - no `ws:` row: no write (an absent file stays absent);
 * - `ws:` rows: the file is rewritten as v1 without them, and only after the write returned are they dropped from memory;
 * - a file this build cannot read: its bytes stay untouched, and the location is returned as `kept`;
 * - a write that throws: nothing changes, the seal is lifted and the result is `ok:false`.
 * `release()` lifts the seal after a stopped restore; a landed restore keeps it until the page reloads. Never rejects.
 *
 * On a Node server page the server's approvals are cleared first, which also ends its programs, and `removed` covers both.
 * A clear that fails is this function's failure.
 *
 * With `{ onFailure: 'keep-sealed' }` a failure keeps the seal and returns `release`, and the result also says whether a
 * `ws:` row was removed. This store has no fresh read, so that is the memo's answer.
 */
export async function clearWorkspaceStdioApprovalsForRestore(): Promise<WorkspaceStdioClear>;
export async function clearWorkspaceStdioApprovalsForRestore(options: KeptSealedOptions): Promise<KeptSealedClear>;
export async function clearWorkspaceStdioApprovalsForRestore(options?: KeptSealedOptions): Promise<WorkspaceStdioClear | KeptSealedClear> {
    const keepSealed = options !== undefined;
    // By the page alone, never by caps or page mode: a yes on the server must not outlive a restore.
    const node = isNodeProgramsPage();
    workspaceSealed = true;
    // The same prefix rule as the rows, applied at seal time: a stopped restore revives no session grant.
    for (const grant of [...sessionGrants]) {
        if (grant.startsWith(WORKSPACE_OWNER_PREFIX)) {
            sessionGrants.delete(grant);
        }
    }
    for (const listener of [...sealListeners]) {
        detach('MCP: a workspace stdio seal listener failed', listener);
    }
    const release = () => { workspaceSealed = false; };
    const step = writeChain.then(async (): Promise<WorkspaceStdioClear | KeptSealedClear> => {
        try {
            const removedOnServer = node ? await nodeRestoreClear() : false;
            const state = await loadState();
            if (state.mode === 'unwritable') {
                return keepSealed
                    ? { ok: true, release, removed: removedOnServer, kept: approvalsLocation() }
                    : { ok: true, release, kept: approvalsLocation() };
            }
            const workspaceOwners = Object.keys(state.approvals).filter((owner) => owner.startsWith(WORKSPACE_OWNER_PREFIX));
            if (workspaceOwners.length === 0) {
                return keepSealed ? { ok: true, release, removed: removedOnServer } : { ok: true, release };
            }
            const kept = emptyMap<Approvals[string]>();
            for (const [owner, hashes] of Object.entries(state.approvals)) {
                if (!owner.startsWith(WORKSPACE_OWNER_PREFIX)) {
                    kept[owner] = hashes;
                }
            }
            const bytes = new TextEncoder().encode(JSON.stringify({ v: FORMAT_VERSION, approvals: kept }));
            const store = await getAppStore();
            await store.write(MCP_STDIO_APPROVALS_KEY, bytes, 'unconditional');
            for (const owner of workspaceOwners) {
                delete state.approvals[owner];
            }
            return keepSealed ? { ok: true, release, removed: true } : { ok: true, release };
        } catch (error) {
            console.error('MCP: Failed to clear the workspace stdio approvals:', error);
            const detail = error instanceof Error ? error.message : String(error);
            return keepSealed ? { ok: false, detail, release } : { ok: false, detail };
        }
    });
    writeChain = step.then(() => undefined);
    const result = await step;
    if (!result.ok && !keepSealed) {
        release();
    }
    return result;
}

export type StdioApprovalRow = { ownerKey: string, hash: string, at: number };

/** `unwritable` lists no rows: answers held in memory for an unreadable file are not shown and end at reload. */
export type StdioApprovalSnapshot =
    | { mode: 'loaded', rows: StdioApprovalRow[] }
    | { mode: 'unwritable' };

/**
 * The stored rows as a fresh array, from the loaded state; an absent file is `loaded` with no rows. On a Node server page
 * they are the server's rows, with its owner keys (`ws:`, `mod:`), and it rejects when the server cannot be asked.
 */
export async function listStdioApprovals(): Promise<StdioApprovalSnapshot> {
    if (isNodeProgramsPage()) {
        const listed = await nodeListApprovals();
        return listed.unreadable
            ? { mode: 'unwritable' }
            : { mode: 'loaded', rows: listed.rows.map((row) => ({ ownerKey: row.owner, hash: row.hash, at: row.at })) };
    }
    const state = await loadState();
    if (state.mode === 'unwritable') {
        return { mode: 'unwritable' };
    }
    const rows: StdioApprovalRow[] = [];
    for (const [ownerKey, hashes] of Object.entries(state.approvals)) {
        for (const [hash, meta] of Object.entries(hashes)) {
            rows.push({ ownerKey, hash, at: meta.at });
        }
    }
    return { mode: 'loaded', rows };
}

export type StdioRevokeResult = { ok: true } | { ok: false, reason: 'unwritable' | 'failed' };

/** The server's revoke, logged only after the server confirmed it; `ws` is null for a module. */
async function revokeOnNode(ownerKey: string, hash: string, audit: { url: string | null }): Promise<StdioRevokeResult> {
    const step = writeChain.then(async (): Promise<StdioRevokeResult> => {
        const result = await nodeRevoke(ownerKey, hash);
        if (result !== 'ok') {
            return { ok: false, reason: result === 'unreadable' ? 'unwritable' : 'failed' };
        }
        auditSpawnRevoked({ url: audit.url, ws: ownerKey.startsWith(WORKSPACE_OWNER_PREFIX) ? ownerKey.slice(WORKSPACE_OWNER_PREFIX.length) : null });
        return { ok: true };
    });
    writeChain = step.then(() => undefined);
    return await step;
}

/**
 * Removes one row. One step on the write chain, like the restore's clear:
 * - a file this build cannot read: no write, no memory change, `unwritable`;
 * - no such row: `ok` with no write and no log entry;
 * - otherwise the file is rewritten as v1 without the row, and only after the write returned is the row dropped from live
 *   memory: the target hash, and its owner only when live memory holds no other hash for it (a Remember of another hash
 *   for the same owner can land while the write is awaited, and must survive);
 * - a write that throws: nothing changes and the result is `failed`.
 * Session grants, declines and the seal are not touched. `audit.url` names the program in the approval log. Never rejects.
 */
export async function revokeStdioApproval(ownerKey: string, hash: string, audit: { url: string | null }): Promise<StdioRevokeResult> {
    if (isNodeProgramsPage()) {
        return await revokeOnNode(ownerKey, hash, audit);
    }
    const step = writeChain.then(async (): Promise<StdioRevokeResult> => {
        try {
            const state = await loadState();
            if (state.mode === 'unwritable') {
                return { ok: false, reason: 'unwritable' };
            }
            if (!isApprovedIn(state, ownerKey, hash)) {
                return { ok: true };
            }
            // The snapshot is used only for encoding; live memory is changed separately below.
            const next = emptyMap<Approvals[string]>();
            for (const [owner, hashes] of Object.entries(state.approvals)) {
                const kept = emptyMap<{ at: number }>();
                for (const [rowHash, meta] of Object.entries(hashes)) {
                    if (!(owner === ownerKey && rowHash === hash)) {
                        kept[rowHash] = meta;
                    }
                }
                if (owner !== ownerKey || Object.keys(kept).length > 0) {
                    next[owner] = kept;
                }
            }
            const bytes = new TextEncoder().encode(JSON.stringify({ v: FORMAT_VERSION, approvals: next }));
            const store = await getAppStore();
            await store.write(MCP_STDIO_APPROVALS_KEY, bytes, 'unconditional');
            const live = state.approvals[ownerKey];
            if (live !== undefined) {
                delete live[hash];
                if (Object.keys(live).length === 0) {
                    delete state.approvals[ownerKey];
                }
            }
            auditSpawnRevoked({ url: audit.url, ws: ownerKey.startsWith(WORKSPACE_OWNER_PREFIX) ? ownerKey.slice(WORKSPACE_OWNER_PREFIX.length) : null });
            return { ok: true };
        } catch (error) {
            console.error('MCP: Failed to revoke a stdio approval:', error);
            return { ok: false, reason: 'failed' };
        }
    });
    writeChain = step.then(() => undefined);
    return await step;
}

/** Forgets the loaded state, the write chain, the asks and declines and the seal flag between tests; the seal listeners stay. */
export function resetStdioApprovalsForTests(): void {
    statePromise = null;
    writeChain = Promise.resolve();
    workspaceSealed = false;
    asks.clear();
    declined.clear();
    sessionGrants.clear();
    workspaceAsks.clear();
    declinedWs.clear();
}
