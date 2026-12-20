import { DBState } from "../../stores.svelte";
import { isModuleStub } from "../../storage/moduleStub";
import { resolveWorkspaceStdio, workspaceStdioCandidates, type WorkspaceStdioCandidate } from "../utility/runServerTools";
import { listStdioApprovals, type StdioApprovalRow } from "./stdioApproval";
import { consentViewOf, parseMcpUrl, programDetailLines, quoteForConsent, stdioSpecHash } from "./stdioSpec";
import { buildWorkspaceServerUrl, isWorkspaceServerUrl } from "./workspaceServerUrl";

/** The prefix of a workspace's rows in the approvals file; the engine and the restore's clear apply the same rule. */
const WORKSPACE_OWNER_PREFIX = 'ws:';

/**
 * `current`: a config in the app today produces this row's hash, so its program is shown.
 * `notSetUp`: nothing current matches it.
 * `unidentified`: nothing matched and a secret a candidate needs could not be read, so it may still be current.
 * `notLoaded`: the row's module is an unloaded stub, so its program is not read.
 */
export type RememberedStatus = 'current' | 'notSetUp' | 'unidentified' | 'notLoaded';

export type RememberedRow = {
    ownerKey: string;
    hash: string;
    at: number;
    status: RememberedStatus;
    /** The server's name for a workspace row that is `current`; null otherwise. */
    serverName: string | null;
    /** The command as the prompt quotes it, for a button's accessible name; null unless `current`. */
    program: string | null;
    /** The program as the consent prompt shows it; empty unless `current`. It never holds a secret value. */
    lines: string[];
    /** The URL the approval log names the program by; null when the row is not `current`. */
    auditUrl: string | null;
};

export type RememberedGroup = {
    ownerKey: string;
    kind: 'module' | 'workspace';
    /** The module or workspace name; null when it no longer exists. */
    ownerName: string | null;
    rows: RememberedRow[];
};

export type RememberedListing =
    | { mode: 'unwritable' }
    | { mode: 'loaded', groups: RememberedGroup[] };

export type RememberedListingSeams = {
    readKey?: Parameters<typeof resolveWorkspaceStdio>[0]['readKey'];
};

type Identified = { serverName: string | null, program: string, lines: string[], auditUrl: string };

function unmatchedRow(row: StdioApprovalRow, status: RememberedStatus): RememberedRow {
    return { ownerKey: row.ownerKey, hash: row.hash, at: row.at, status, serverName: null, program: null, lines: [], auditUrl: null };
}

function currentRow(row: StdioApprovalRow, identified: Identified): RememberedRow {
    return { ownerKey: row.ownerKey, hash: row.hash, at: row.at, status: 'current', ...identified };
}

function modulesOf(): readonly unknown[] {
    const modules: unknown = DBState.db.modules;
    return Array.isArray(modules) ? modules : [];
}

function workspacesOf(): readonly unknown[] {
    const workspaces: unknown = DBState.db.utilityWorkspaces;
    return Array.isArray(workspaces) ? workspaces : [];
}

function idOf(value: unknown): unknown {
    return typeof value === 'object' && value !== null ? (value as { id?: unknown }).id : undefined;
}

function nameOf(value: unknown): string | null {
    const name = typeof value === 'object' && value !== null ? (value as { name?: unknown }).name : undefined;
    return typeof name === 'string' ? name : null;
}

/** One module row, never rejecting: a module whose config cannot be read is a program that is no longer set up. */
async function resolveModuleRow(module: unknown, row: StdioApprovalRow): Promise<RememberedRow> {
    try {
        if (module === undefined) {
            return unmatchedRow(row, 'notSetUp');
        }
        if (isModuleStub(module)) {
            // The entry says whether the module has an MCP server; its URL is in the body, which is never loaded here.
            return unmatchedRow(row, (module as { mcp?: unknown }).mcp === true ? 'notLoaded' : 'notSetUp');
        }
        const mcp = (module as { mcp?: { url?: unknown } }).mcp;
        const url = mcp?.url;
        if (typeof url !== 'string' || isWorkspaceServerUrl(url)) {
            return unmatchedRow(row, 'notSetUp');
        }
        const parsed = parseMcpUrl(url);
        if (parsed.kind !== 'stdio-spawn' || await stdioSpecHash(parsed.spec) !== row.hash) {
            return unmatchedRow(row, 'notSetUp');
        }
        const lines = programDetailLines({ command: parsed.spec.command, args: parsed.spec.args, plainEnv: Object.entries(parsed.spec.env), secretNames: [] });
        return currentRow(row, { serverName: null, program: quoteForConsent(parsed.spec.command), lines, auditUrl: url });
    } catch {
        return unmatchedRow(row, 'notSetUp');
    }
}

/**
 * The rows of one workspace. Servers without secret slots are tried first and never read a secret; the servers with
 * `env` secret slots are tried only while some row is still unmatched. Only the server's name and the prompt's own lines
 * are kept from a resolution: the result, and the secrets in it, are dropped at once.
 */
async function resolveWorkspaceRows(workspaceId: string, rows: StdioApprovalRow[], seams: RememberedListingSeams): Promise<RememberedRow[]> {
    const matched = new Map<string, Identified>();
    let failedRead = false;
    const unmatched = () => rows.some((row) => !matched.has(row.hash));

    const attempt = async (candidate: WorkspaceStdioCandidate) => {
        try {
            const result = await resolveWorkspaceStdio({
                workspaceId, entryId: candidate.entryId, hash: candidate.defHash, signal: null, readKey: seams.readKey,
            });
            if (result.kind !== 'ready') {
                failedRead = true;
                return;
            }
            const auditUrl = buildWorkspaceServerUrl({ kind: 'stdio', id: candidate.entryId, hash: candidate.defHash });
            if (auditUrl !== null && !matched.has(result.spawnHash)) {
                matched.set(result.spawnHash, { serverName: result.serverName, program: quoteForConsent(result.spec.command), lines: programDetailLines(consentViewOf(result.spec)), auditUrl });
            }
        } catch {
            failedRead = true;
        }
    };

    let candidates: WorkspaceStdioCandidate[] = [];
    try {
        candidates = workspaceStdioCandidates(workspaceId);
    } catch {
        failedRead = true;
    }
    for (const candidate of candidates.filter((item) => !item.envSecrets)) {
        await attempt(candidate);
    }
    for (const candidate of candidates.filter((item) => item.envSecrets)) {
        if (!unmatched()) {
            break;
        }
        await attempt(candidate);
    }
    return rows.map((row) => {
        const identified = matched.get(row.hash);
        return identified !== undefined ? currentRow(row, identified) : unmatchedRow(row, failedRead ? 'unidentified' : 'notSetUp');
    });
}

/**
 * The remembered programs, grouped by owner: modules first, then workspaces, each in database order, owners that no longer
 * exist last; rows newest first. Rows are named by re-hashing the current configs, because the file keeps only a hash.
 * Reads `DBState.db` and, for a workspace row no secret-free server matched, the vault, so call it from an event or a
 * mount and never from a tracked context. Never rejects: a row that cannot be resolved stays listed.
 */
export async function listRememberedPrograms(seams: RememberedListingSeams = {}): Promise<RememberedListing> {
    const snapshot = await listStdioApprovals();
    if (snapshot.mode === 'unwritable') {
        return { mode: 'unwritable' };
    }
    const byOwner = new Map<string, StdioApprovalRow[]>();
    for (const row of [...snapshot.rows].sort((a, b) => b.at - a.at)) {
        const list = byOwner.get(row.ownerKey) ?? [];
        list.push(row);
        byOwner.set(row.ownerKey, list);
    }
    const modules = modulesOf();
    const workspaces = workspacesOf();
    const ranked = [...byOwner].map(([ownerKey, rows], order) => {
        const isWorkspace = ownerKey.startsWith(WORKSPACE_OWNER_PREFIX);
        const ownerId = isWorkspace ? ownerKey.slice(WORKSPACE_OWNER_PREFIX.length) : ownerKey;
        const index = (isWorkspace ? workspaces : modules).findIndex((item) => idOf(item) === ownerId);
        return { ownerKey, rows, order, isWorkspace, ownerId, index };
    }).sort((a, b) => {
        const rank = (item: { isWorkspace: boolean, index: number }) => item.index < 0 ? 2 : item.isWorkspace ? 1 : 0;
        return rank(a) - rank(b) || (rank(a) === 2 ? a.order - b.order : a.index - b.index);
    });
    const groups: RememberedGroup[] = [];
    for (const item of ranked) {
        const owner = item.index < 0 ? undefined : (item.isWorkspace ? workspaces : modules)[item.index];
        const ownerName = owner === undefined ? null : nameOf(owner);
        let rows: RememberedRow[];
        if (item.isWorkspace) {
            rows = owner === undefined
                ? item.rows.map((row) => unmatchedRow(row, 'notSetUp'))
                : await resolveWorkspaceRows(item.ownerId, item.rows, seams);
        }
        else {
            rows = [];
            for (const row of item.rows) {
                rows.push(await resolveModuleRow(owner, row));
            }
        }
        groups.push({ ownerKey: item.ownerKey, kind: item.isWorkspace ? 'workspace' : 'module', ownerName, rows });
    }
    return { mode: 'loaded', groups };
}
