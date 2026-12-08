import { MCPClientLike } from "./internalmcp";
import type { MCPTool, RPCToolCallContent } from "./mcplib";
import type { RunSubject } from "../chatOrigin";
import { denyListedToolContent, FOLDER_NO_EXACT_FILE_TEXT, folderMissingToolContent, refusedToolContent, type ToolLoopFolder, type ToolLoopState } from "../request/toolLoop";
import { normalizeWorkspacePath } from "../utility/workspace/paths";
import { decodeWorkspaceBytes } from "../utility/workspace/textGuard";
import { filterDeniedPaths, getWorkspacePolicyView, type WorkspacePolicyView } from "../utility/workspace/workspacePolicy";
import { createFolderBackend, type FolderCode, type FolderListEntry, type FolderWalkEntry } from "./folder/folderBackend";
import { floorRefuses } from "./folder/folderFloor";
import { SEARCH_LINE_MAX, SEARCH_MATCH_MAX } from "./workspaceclient";

/** At most this many UTF-8 bytes of file text come back from one `folder_read` call. */
const READ_MAX_BYTES = 64 * 1024;
/** One file read, and all files of one read call, are at most this many bytes. */
const READ_FILE_BYTES = 1024 * 1024;
/** The most entries one `folder_list` asks the native side for. */
const FOLDER_LIST_CAP = 1000;
/** The walk of one `folder_search`. */
const SEARCH_WALK = { maxFiles: 5000, maxBytes: 32 * 1024 * 1024, ms: 5000 };
/** The most files one `folder_read_many` of a search names. */
const SEARCH_BATCH = 256;

/** What the model is told when the native side could not check a file safely, or the file changed under a read. */
const FOLDER_UNVERIFIABLE_TEXT = 'The file could not be checked safely; nothing was done.';

const stringProp = (description: string) => ({ type: 'string', description });

/**
 * The read tools of the folder client. They are not advertised by this client or by any module: the client lists none, and a
 * run advertises them only when the run owns a consented folder. "Real folder on this computer": names are exact, so a
 * model lists first and then uses the names exactly as listed.
 */
export const FOLDER_READ_TOOLS: readonly MCPTool[] = [
    {
        name: 'folder_list',
        description: 'List a directory of the real folder on this computer. Names are exact: list first, then use the names exactly as listed.',
        inputSchema: { type: 'object', properties: { dir: stringProp('Directory to list, e.g. "notes". Omit for the top of the folder.') } },
    },
    {
        name: 'folder_read',
        description: 'Read a text file of the real folder on this computer, by line range. Names are exact: list first. At most 64 KiB of text come back per call.',
        inputSchema: {
            type: 'object',
            properties: {
                path: stringProp('Path of the file, exactly as listed.'),
                offset: { type: 'integer', description: 'First line to return, starting at 1.' },
                limit: { type: 'integer', description: 'Number of lines to return.' },
            },
            required: ['path'],
        },
    },
    {
        name: 'folder_search',
        description: 'Find lines containing a piece of text (plain substring, not a pattern) in the text files of the real folder on this computer. Names are exact: list first.',
        inputSchema: {
            type: 'object',
            properties: {
                query: stringProp('Text to look for.'),
                path_prefix: stringProp('Only search inside this directory.'),
                case_sensitive: { type: 'boolean', description: 'Match case. Default false.' },
            },
            required: ['query'],
        },
    },
];

type ToolResult = Record<string, unknown>;

function argString(args: unknown, key: string): string | undefined {
    const value = args && typeof args === 'object' ? (args as Record<string, unknown>)[key] : undefined;
    return typeof value === 'string' ? value : undefined;
}

function argInteger(args: unknown, key: string): number | undefined {
    const value = args && typeof args === 'object' ? (args as Record<string, unknown>)[key] : undefined;
    return typeof value === 'number' && Number.isInteger(value) ? value : undefined;
}

function argFlag(args: unknown, key: string): boolean {
    return args && typeof args === 'object' && (args as Record<string, unknown>)[key] === true;
}

function fail(error: string, code?: string): ToolResult {
    return code ? { error, code } : { error };
}

function asContent(result: ToolResult): RPCToolCallContent[] {
    return [{ type: 'text', text: JSON.stringify(result) }];
}

function plainText(text: string): RPCToolCallContent[] {
    return [{ type: 'text', text }];
}

/**
 * The model's answer to a coded refusal of the native side. A missing name and a name that differs only in case or form
 * read alike, a link, floor or invalid name reads like a deny rule, and no text names a path.
 */
function codedReply(name: string, code: FolderCode): RPCToolCallContent[] {
    switch (code) {
        case 'not-found':
        case 'not-exact':
            return plainText(FOLDER_NO_EXACT_FILE_TEXT);
        case 'link':
        case 'floor':
        case 'invalid':
            return denyListedToolContent(name);
        case 'root-missing':
            return folderMissingToolContent(name);
        case 'not-consented':
        case 'folder-unsupported':
            return refusedToolContent(name);
        case 'changed':
        case 'unverifiable':
            return plainText(FOLDER_UNVERIFIABLE_TEXT);
        case 'too-large':
            return asContent(fail('The file is too large to read.', code));
        default:
            return asContent(fail('The folder could not be read.', 'io'));
    }
}

/**
 * The normalized directory an optional argument names: left out, not a string, `''`, `'.'` or only slashes is the root (`''`).
 * It is read exactly as the gate reads it, so the path the gate judged is the path sent. `null` when it does not normalize.
 */
function optionalDir(args: unknown, key: string): string | null {
    const raw = argString(args, key);
    if (raw === undefined) {
        return '';
    }
    const stripped = raw.replace(/\/+$/, '');
    if (stripped === '' || stripped === '.') {
        return '';
    }
    const normalized = normalizeWorkspacePath(stripped);
    return normalized.ok ? normalized.path : null;
}

/** The normalized path a required argument names, or `null` when it is missing, not a string or does not normalize. */
function requiredPath(args: unknown, key: string): string | null {
    const raw = argString(args, key);
    if (raw === undefined) {
        return null;
    }
    const normalized = normalizeWorkspacePath(raw);
    return normalized.ok ? normalized.path : null;
}

function splitLines(text: string): string[] {
    if (text === '') {
        return [];
    }
    const lines = text.split('\n');
    if (text.endsWith('\n')) {
        lines.pop();
    }
    return lines;
}

const encoder = new TextEncoder();

function cutToBytes(text: string, maxBytes: number): string {
    let cut = text;
    while (cut.length > 0 && encoder.encode(cut).length > maxBytes) {
        cut = cut.slice(0, Math.max(0, Math.floor(cut.length * 0.9) - 1));
    }
    const last = cut.charCodeAt(cut.length - 1);
    return last >= 0xD800 && last <= 0xDBFF ? cut.slice(0, -1) : cut;
}

function byName<T extends { readonly name: string }>(a: T, b: T): number {
    return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
}

function byRel<T extends { readonly rel: string }>(a: T, b: T): number {
    return a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0;
}

/** Whether the workspace's deny paths hide names the native side cannot address: with any path rule, such a name cannot be judged. */
function pathRulesExist(view: WorkspacePolicyView): boolean {
    return view.denyAllPaths || view.denyPaths.length > 0;
}

async function listTool(folder: ToolLoopFolder, name: string, args: unknown): Promise<RPCToolCallContent[]> {
    const dir = optionalDir(args, 'dir');
    if (dir === null || floorRefuses('list', dir)) {
        return denyListedToolContent(name);
    }
    const result = await createFolderBackend().list(folder.canon, dir, FOLDER_LIST_CAP);
    if (result.ok === false) {
        return codedReply(name, result.code);
    }
    const view = getWorkspacePolicyView(folder.workspaceId);
    const addressed = result.entries.map((entry) => ({ entry, path: dir === '' ? entry.name : `${dir}/${entry.name}` }));
    const unfloored = addressed.filter(({ entry, path }) => !floorRefuses(entry.kind === 'dir' ? 'list' : 'read', path));
    const allowed = filterDeniedPaths(view, unfloored);
    const visible = pathRulesExist(view) ? allowed.filter(({ entry }) => entry.unaddressable !== true) : allowed;
    const entries = visible.map(({ entry }) => entry).sort(byName).map((entry: FolderListEntry) => {
        const shown: ToolResult = { name: entry.name, kind: entry.kind, size: entry.size };
        if (entry.link) {
            shown.link = true;
        }
        if (entry.large) {
            shown.large = true;
        }
        if (entry.unaddressable) {
            shown.unaddressable = true;
        }
        return shown;
    });
    return asContent({ dir, entries, truncated: result.truncated });
}

async function readTool(folder: ToolLoopFolder, name: string, args: unknown): Promise<RPCToolCallContent[]> {
    const rel = requiredPath(args, 'path');
    if (rel === null || floorRefuses('read', rel)) {
        return denyListedToolContent(name);
    }
    const offset = argInteger(args, 'offset');
    const limit = argInteger(args, 'limit');
    if ((offset !== undefined && offset < 1) || (limit !== undefined && limit < 1)) {
        return asContent(fail('"offset" and "limit" must be at least 1.'));
    }
    const result = await createFolderBackend().readMany(folder.canon, [rel], { perFile: READ_FILE_BYTES, total: READ_FILE_BYTES });
    if (result.ok === false) {
        return codedReply(name, result.code);
    }
    const file = result.files[0];
    if (file === undefined || file.rel !== rel) {
        return plainText(FOLDER_UNVERIFIABLE_TEXT);
    }
    if (file.ok === false) {
        return codedReply(name, file.code);
    }
    const decoded = decodeWorkspaceBytes(file.bytes);
    if (decoded.ok === false) {
        return asContent(fail('The file is not text.', 'binary'));
    }
    const lines = splitLines(decoded.text);
    const startIndex = (offset ?? 1) - 1;
    const wanted = lines.slice(startIndex, limit === undefined ? undefined : startIndex + limit);
    const kept: string[] = [];
    let bytes = 0;
    let cutLine = false;
    for (const line of wanted) {
        const lineBytes = encoder.encode(line).length + (kept.length > 0 ? 1 : 0);
        if (bytes + lineBytes > READ_MAX_BYTES) {
            if (kept.length === 0) {
                kept.push(cutToBytes(line, READ_MAX_BYTES));
                cutLine = true;
            }
            break;
        }
        kept.push(line);
        bytes += lineBytes;
    }
    const endLine = kept.length === 0 ? 0 : startIndex + kept.length;
    return asContent({
        path: rel,
        size: file.size,
        totalLines: lines.length,
        startLine: kept.length === 0 ? 0 : startIndex + 1,
        endLine,
        text: kept.join('\n'),
        truncated: cutLine || (kept.length > 0 && endLine < Math.min(lines.length, limit === undefined ? lines.length : startIndex + limit)),
    });
}

async function searchTool(folder: ToolLoopFolder, name: string, args: unknown): Promise<RPCToolCallContent[]> {
    const query = argString(args, 'query');
    if (query === undefined || query === '') {
        return asContent(fail('"query" must be a non-empty string.'));
    }
    const prefix = optionalDir(args, 'path_prefix');
    if (prefix === null || floorRefuses('walk', prefix)) {
        return denyListedToolContent(name);
    }
    const caseSensitive = argFlag(args, 'case_sensitive');
    const needle = caseSensitive ? query : query.toLowerCase();
    const backend = createFolderBackend();
    const walked = await backend.walk(folder.canon, prefix, SEARCH_WALK);
    if (walked.ok === false) {
        return codedReply(name, walked.code);
    }
    // Floor, deny, unaddressable and large names are dropped before any file is read, so none reaches the wire.
    const view = getWorkspacePolicyView(folder.workspaceId);
    const candidates = filterDeniedPaths(view, walked.files.filter((file: FolderWalkEntry) => !floorRefuses('read', file.rel)).map((file) => ({ ...file, path: file.rel })))
        .filter((file) => file.unaddressable !== true && file.large !== true)
        .sort(byRel);
    const matches: { path: string, line: number, text: string }[] = [];
    let truncated = walked.truncated;
    let remaining = SEARCH_WALK.maxBytes;
    scan: for (let start = 0; start < candidates.length; start += SEARCH_BATCH) {
        if (remaining <= 0) {
            truncated = true;
            break;
        }
        const batch = candidates.slice(start, start + SEARCH_BATCH).map((file) => file.rel);
        const read = await backend.readMany(folder.canon, batch, { perFile: READ_FILE_BYTES, total: remaining });
        if (read.ok === false) {
            return codedReply(name, read.code);
        }
        if (read.truncated) {
            truncated = true;
        }
        for (let index = 0; index < batch.length; index++) {
            const file = read.files[index];
            if (file === undefined || file.rel !== batch[index] || file.ok === false) {
                continue;
            }
            remaining -= file.bytes.length;
            const decoded = decodeWorkspaceBytes(file.bytes);
            if (decoded.ok === false) {
                continue;
            }
            const lines = splitLines(decoded.text);
            for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
                const haystack = caseSensitive ? lines[lineIndex] : lines[lineIndex].toLowerCase();
                if (!haystack.includes(needle)) {
                    continue;
                }
                if (matches.length >= SEARCH_MATCH_MAX) {
                    truncated = true;
                    break scan;
                }
                matches.push({ path: file.rel, line: lineIndex + 1, text: lines[lineIndex].slice(0, SEARCH_LINE_MAX) });
            }
        }
    }
    return asContent({ matches, truncated });
}

const HANDLERS: Readonly<Record<string, (folder: ToolLoopFolder, name: string, args: unknown) => Promise<RPCToolCallContent[]>>> = {
    folder_list: listTool,
    folder_read: readTool,
    folder_search: searchTool,
};

/**
 * The read tools a Utility run uses on its consented folder. The folder is the one the run is bound to
 * (`toolLoop.folder`), never one named in the arguments or read from a store, and every access goes through the native
 * backend. The client lists no tool: a module that merely names this URL gains none. A call without a bound folder, and a
 * tool this client does not run, is refused with no native call. Nothing here throws.
 */
export class FolderClient extends MCPClientLike {
    constructor() {
        super("internal:folder");
        this.serverInfo.serverInfo.name = "Folder";
        this.serverInfo.serverInfo.version = "1.0.0";
        this.serverInfo.instructions = "Read the text files of the real folder this workspace is bound to.";
    }

    async getToolList(): Promise<MCPTool[]> {
        return [];
    }

    async callTool(toolName: string, args: unknown, ctx?: { subject?: RunSubject, toolLoop?: ToolLoopState }): Promise<RPCToolCallContent[]> {
        const folder = ctx?.toolLoop?.folder;
        if (!folder) {
            return refusedToolContent(toolName);
        }
        const handler = Object.hasOwn(HANDLERS, toolName) ? HANDLERS[toolName] : undefined;
        if (!handler) {
            return refusedToolContent(toolName);
        }
        try {
            return await handler(folder, toolName, args);
        } catch {
            return asContent(fail('The folder could not be read.', 'io'));
        }
    }
}
