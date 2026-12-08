import { language } from "src/lang";
import { MCPClientLike } from "./internalmcp";
import type { MCPTool, RPCToolCallContent } from "./mcplib";
import type { RunSubject } from "../chatOrigin";
import { denyListedToolContent, FOLDER_NO_EXACT_FILE_TEXT, folderMissingToolContent, refusedToolContent, tagStepResult, type ToolLoopFolder, type ToolLoopState } from "../request/toolLoop";
import { normalizeWorkspacePath } from "../utility/workspace/paths";
import { decodeWorkspaceBytes } from "../utility/workspace/textGuard";
import { filterDeniedPaths, getWorkspacePolicyView, type WorkspacePolicyView } from "../utility/workspace/workspacePolicy";
import { createFolderBackend, type FolderCode, type FolderListEntry, type FolderWalkEntry } from "./folder/folderBackend";
import { floorRefuses } from "./folder/folderFloor";
import {
    FOLDER_COPY_FAILED_TEXT, FOLDER_UNKNOWN_TEXT, FOLDER_WRITE_NAMES, folderArgsJson, folderCodeTag, folderWriteCodeContent, takeFolderAuthority,
    type FolderBinding,
} from "./folder/folderApproval";
import { NOT_APPROVED } from "./risuaccess/approvalBinding";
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

/**
 * The write tools of the folder client. A run advertises them with the read tools, and each one acts only through the
 * approval the gate recorded for the very arguments it was called with. "Real folder on this computer": names are exact.
 */
export const FOLDER_WRITE_TOOLS: readonly MCPTool[] = [
    {
        name: 'folder_write',
        description: 'Create a file in the real folder on this computer, or replace the whole text of an existing one. Names are exact: list first.',
        inputSchema: { type: 'object', properties: { path: stringProp('Path of the file.'), text: stringProp('The new text of the file.') }, required: ['path', 'text'] },
    },
    {
        name: 'folder_edit',
        description: 'Replace text in an existing text file of the real folder on this computer. old_text must match exactly once unless replace_all is true. Names are exact: list first.',
        inputSchema: {
            type: 'object',
            properties: {
                path: stringProp('Path of the file, exactly as listed.'),
                old_text: stringProp('The text to replace.'),
                new_text: stringProp('The replacement text.'),
                replace_all: { type: 'boolean', description: 'Replace every match. Default false.' },
            },
            required: ['path', 'old_text', 'new_text'],
        },
    },
    {
        name: 'folder_move',
        description: 'Move or rename a file of the real folder on this computer. It keeps its content and never replaces an existing file. Names are exact: list first.',
        inputSchema: {
            type: 'object',
            properties: { from: stringProp('Current path, exactly as listed.'), to: stringProp('New path.') },
            required: ['from', 'to'],
        },
    },
    {
        name: 'folder_delete',
        description: 'Delete a file of the real folder on this computer. A copy is kept for Undo when the file is 5 MiB or smaller. Names are exact: list first.',
        inputSchema: { type: 'object', properties: { path: stringProp('Path of the file, exactly as listed.') }, required: ['path'] },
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
    return tagStepResult(codedContent(name, code), folderCodeTag(code));
}

/** A refusal of a path the floor or the deny rules cover, before any native call: the step list shows the floor. */
function floorRefusal(name: string): RPCToolCallContent[] {
    return tagStepResult(denyListedToolContent(name), { outcome: 'refused', reason: 'floor' });
}

function codedContent(name: string, code: FolderCode): RPCToolCallContent[] {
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
        return floorRefusal(name);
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
        return floorRefusal(name);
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
        return codedReply(name, 'unverifiable');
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
        return floorRefusal(name);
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

/** What a write that happened tells the model: the path and size, never the content. */
function writeSuccess(binding: FolderBinding): ToolResult {
    const [path, to] = binding.rels;
    switch (binding.tool) {
        case 'folder_write':
            return { path, size: binding.afterBytes?.length ?? 0, created: binding.op === 'create' };
        case 'folder_edit':
            return { path, size: binding.afterBytes?.length ?? 0, replacements: binding.replacements ?? 0 };
        case 'folder_move':
            return { from: path, to };
        default:
            return { path, deleted: true };
    }
}

/** A failed call of the write path whose outcome is not known to the page. */
function unknownOutcome(): RPCToolCallContent[] {
    return tagStepResult(plainText(FOLDER_UNKNOWN_TEXT), { outcome: 'error' });
}

/**
 * Runs one approved folder write. It writes only what the gate's binding holds, through the journal, and only when the
 * binding is the one recorded for this very arguments object, for this tool and this root, and the arguments still read the
 * same. The live arguments are never read for content. Nothing here throws.
 */
async function writeTool(folder: ToolLoopFolder, name: string, args: unknown, toolLoop: ToolLoopState): Promise<RPCToolCallContent[]> {
    const binding = takeFolderAuthority(args);
    const refused = () => tagStepResult(plainText(NOT_APPROVED), { outcome: 'error' });
    if (binding === null || binding.tool !== name || folderArgsJson(args) !== binding.argsJson) {
        return refused();
    }
    try {
        const { folderRootKey, journaledWrite } = await import("./folder/folderUndo");
        if (binding.rootKey !== await folderRootKey(folder.canon)) {
            return refused();
        }
        const { auditRunId } = await import("./toolAudit");
        const run = auditRunId(toolLoop);
        const [rel, to] = binding.rels;
        const op = binding.op === 'create'
            ? { op: 'create' as const, rel, bytes: binding.afterBytes as Uint8Array }
            : binding.op === 'replace'
                ? { op: 'replace' as const, rel, bytes: binding.afterBytes as Uint8Array, preHash: binding.preHash, preImage: binding.preImage ?? undefined }
                : binding.op === 'delete'
                    ? { op: 'delete' as const, rel, preHash: binding.preHash, preImage: binding.preImage ?? undefined }
                    : { op: 'move' as const, rel, to, preHash: binding.preHash, preImage: binding.preImage ?? undefined };
        const result = await journaledWrite({
            ws: folder.workspaceId,
            conv: toolLoop.conversation?.key ?? null,
            run,
            canon: folder.canon,
            op,
            undo: binding.undo,
            signal: toolLoop.signal ?? new AbortController().signal,
        });
        if (result.ok === true) {
            const undo = result.entryId !== null && result.settled && run !== null
                ? { id: result.entryId, ws: folder.workspaceId, run }
                : undefined;
            return tagStepResult(asContent(writeSuccess(binding)), undo === undefined ? { outcome: 'ran' } : { outcome: 'ran', undo });
        }
        switch (result.kind) {
            case 'code':
                return tagStepResult(folderWriteCodeContent(name, result.code), folderCodeTag(result.code));
            case 'copy-failed': {
                const { queueNotice } = await import("src/ts/alertPrompts");
                queueNotice(language.utility.workspaces.folderUndoCopyFailed);
                return tagStepResult(plainText(FOLDER_COPY_FAILED_TEXT), { outcome: 'error' });
            }
            case 'stopped':
                return tagStepResult(plainText(`Stopped before ${name} ran.`), { outcome: 'stopped' });
            default:
                return unknownOutcome();
        }
    } catch {
        return unknownOutcome();
    }
}

/**
 * The read and write tools a Utility run uses on its consented folder. The folder is the one the run is bound to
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
        if (FOLDER_WRITE_NAMES.has(toolName) && ctx?.toolLoop) {
            return await writeTool(folder, toolName, args, ctx.toolLoop);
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
