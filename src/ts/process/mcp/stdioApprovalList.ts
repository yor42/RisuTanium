import { DBState } from "../../stores.svelte";
import { isModuleStub } from "../../storage/moduleStub";
import { prepareStdioAccess, resolveWorkspaceStdio, workspaceStdioCandidates, type WorkspaceStdioCandidate } from "../utility/runServerTools";
import { LOOSE_SCOPE } from "../utility/library/looseRun";
import { readSchedules } from "../utility/schedules/scheduleList";
import { connectionKey } from "../../connections/keyAccess";
import { defHash } from "./library/mcpServerHash";
import { readServerList, type McpServerRecord } from "./library/mcpServerRecord";
import { refreshLooseTools } from "../utility/library/looseTools.svelte";
import { language } from "src/lang";
import { isNodeProgramsPage } from "./nodePrograms";
import { listStdioApprovals, type StdioApprovalRow } from "./stdioApproval";
import { commandEnvOf, consentViewOf, parseMcpUrl, programDetailLines, quoteForConsent, stdioSpecHash, type WorkspaceStdioSpec } from "./stdioSpec";
import { buildWorkspaceServerUrl, isWorkspaceServerUrl } from "./workspaceServerUrl";

/** The prefix of a workspace's rows in the approvals file; the engine and the restore's clear apply the same rule. */
const WORKSPACE_OWNER_PREFIX = 'ws:';
/** A Node server's rows name a module with this prefix; the approvals file of the desktop names it by id alone. */
const NODE_MODULE_OWNER_PREFIX = 'mod:';
/** A Node server's rows name a schedule with this prefix. */
const NODE_RUN_OWNER_PREFIX = 'run:';
/** How much of a schedule's message names its group. */
const SCHEDULE_NAME_MAX = 80;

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
    kind: 'module' | 'workspace' | 'schedule';
    /** The module or workspace name, or the start of the schedule's message; null when it no longer exists. */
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

/**
 * What a local program server of the library starts with, and the hash a Node server computes for that start. Null when
 * its definition is no longer the one `defHash` names, or a secret value it needs cannot be read. The result holds the
 * secret values, so the caller drops it at once.
 */
export async function libraryProgram(
    id: string,
    defHash: string,
    readKey: Parameters<typeof prepareStdioAccess>[0]['readKey'],
): Promise<{ spec: WorkspaceStdioSpec, hash: string } | null> {
    const access = await prepareStdioAccess({ id, hash: defHash, stopped: () => false, stale: () => false, readKey });
    if (access.ok === false) {
        return null;
    }
    const { spec } = access;
    return { spec, hash: await stdioSpecHash({ command: spec.command, args: spec.args, env: commandEnvOf(spec) }) };
}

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
async function resolveWorkspaceRows(workspaceId: string, rows: StdioApprovalRow[], seams: RememberedListingSeams, node: boolean): Promise<RememberedRow[]> {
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
            // A Node server keys its rows by the hash of what it starts.
            const spawnHash = node
                ? await stdioSpecHash({ command: result.spec.command, args: result.spec.args, env: commandEnvOf(result.spec) })
                : result.spawnHash;
            if (auditUrl !== null && !matched.has(spawnHash)) {
                matched.set(spawnHash, { serverName: result.serverName, program: quoteForConsent(result.spec.command), lines: programDetailLines(consentViewOf(result.spec)), auditUrl });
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

/** The schedules of the database as owners, each with the id and the name its group takes. */
function schedulesOf(): ReadonlyArray<{ id: string, name: string | null }> {
    const read = readSchedules(DBState.db.utilitySchedules);
    if (read.kind !== 'list') {
        return [];
    }
    return read.items.flatMap((view) => {
        if (view.status === 'unreadable') {
            return [];
        }
        const text = view.raw.text;
        const name = typeof text === 'string' ? Array.from(text).slice(0, SCHEDULE_NAME_MAX).join('') : '';
        return [{ id: view.envelope.id, name: name === '' ? null : name }];
    });
}

/**
 * The rows of one schedule, named by the local programs of the server library: those without secrets first, the others only
 * while some row is still unmatched. A secret value is used for the hash alone.
 */
async function resolveScheduleRows(rows: StdioApprovalRow[], seams: RememberedListingSeams): Promise<RememberedRow[]> {
    const matched = new Map<string, Identified>();
    let failedRead = false;
    const unmatched = () => rows.some((row) => !matched.has(row.hash));
    const list = readServerList(DBState.db.utilityMcpServers);
    const programs = list.ok === false ? [] : list.entries.flatMap((entry) =>
        entry.read.ok && !entry.shared && entry.read.record.kind === 'stdio' ? [entry.read.record] : []);
    failedRead = list.ok === false;
    const hasSecrets = (record: McpServerRecord) => (record.secrets ?? []).some((slot) => slot.use === 'env');

    const attempt = async (record: McpServerRecord) => {
        try {
            const definition = defHash(record);
            const found = await libraryProgram(record.id, definition, seams.readKey ?? connectionKey);
            const auditUrl = buildWorkspaceServerUrl({ kind: 'stdio', id: record.id, hash: definition });
            if (found === null) {
                failedRead = true;
                return;
            }
            if (auditUrl !== null && !matched.has(found.hash)) {
                matched.set(found.hash, { serverName: record.name, program: quoteForConsent(found.spec.command), lines: programDetailLines(consentViewOf(found.spec)), auditUrl });
            }
        } catch {
            failedRead = true;
        }
    };

    for (const record of programs.filter((item) => !hasSecrets(item))) {
        await attempt(record);
    }
    for (const record of programs.filter(hasSecrets)) {
        if (!unmatched()) {
            break;
        }
        await attempt(record);
    }
    return rows.map((row) => {
        const identified = matched.get(row.hash);
        return identified !== undefined ? currentRow(row, identified) : unmatchedRow(row, failedRead ? 'unidentified' : 'notSetUp');
    });
}

/**
 * The remembered programs, grouped by owner: modules first, then workspaces, then a Node server's schedules, each in database
 * order, owners that no longer exist last; rows newest first. Rows are named by re-hashing the current configs, because the file keeps only a hash.
 * Reads `DBState.db` and, for a workspace row no secret-free server matched, the vault, so call it from an event or a
 * mount and never from a tracked context. A row that cannot be resolved stays listed; it rejects only when a Node server's
 * list cannot be read.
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
    // The programs of chats without a workspace are listed beside the workspaces', from the user's own list.
    if (byOwner.has(`${WORKSPACE_OWNER_PREFIX}${LOOSE_SCOPE}`)) {
        await refreshLooseTools();
    }
    const workspaces = [...workspacesOf(), { id: LOOSE_SCOPE, name: language.utility.looseTools.scopeName }];
    const node = isNodeProgramsPage();
    const schedules = node ? schedulesOf() : [];
    const ranked = [...byOwner].map(([ownerKey, rows], order) => {
        const kind: RememberedGroup['kind'] = ownerKey.startsWith(WORKSPACE_OWNER_PREFIX) ? 'workspace'
            : node && ownerKey.startsWith(NODE_RUN_OWNER_PREFIX) ? 'schedule' : 'module';
        const ownerId = kind === 'workspace' ? ownerKey.slice(WORKSPACE_OWNER_PREFIX.length)
            : kind === 'schedule' ? ownerKey.slice(NODE_RUN_OWNER_PREFIX.length)
                : node && ownerKey.startsWith(NODE_MODULE_OWNER_PREFIX) ? ownerKey.slice(NODE_MODULE_OWNER_PREFIX.length)
                    : ownerKey;
        const owners: readonly unknown[] = kind === 'workspace' ? workspaces : kind === 'schedule' ? schedules : modules;
        const index = owners.findIndex((item) => idOf(item) === ownerId);
        return { ownerKey, rows, order, kind, ownerId, index, owner: index < 0 ? undefined : owners[index] };
    }).sort((a, b) => {
        const rank = (item: { kind: RememberedGroup['kind'], index: number }) => item.index < 0 ? 3 : item.kind === 'module' ? 0 : item.kind === 'workspace' ? 1 : 2;
        return rank(a) - rank(b) || (rank(a) === 3 ? a.order - b.order : a.index - b.index);
    });
    const groups: RememberedGroup[] = [];
    for (const item of ranked) {
        const owner = item.owner;
        const ownerName = owner === undefined ? null : nameOf(owner);
        let rows: RememberedRow[];
        if (item.kind === 'schedule') {
            rows = await resolveScheduleRows(item.rows, seams);
        }
        else if (item.kind === 'workspace') {
            rows = owner === undefined
                ? item.rows.map((row) => unmatchedRow(row, 'notSetUp'))
                : await resolveWorkspaceRows(item.ownerId, item.rows, seams, node);
        }
        else {
            rows = [];
            for (const row of item.rows) {
                rows.push(await resolveModuleRow(owner, row));
            }
        }
        // A module group is named by the module's id on both kinds of page; its rows keep the key a revoke needs.
        groups.push({ ownerKey: item.kind === 'module' ? item.ownerId : item.ownerKey, kind: item.kind, ownerName, rows });
    }
    return { mode: 'loaded', groups };
}
