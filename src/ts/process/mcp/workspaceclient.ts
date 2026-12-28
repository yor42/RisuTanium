import { MCPClientLike } from "./internalmcp";
import type { MCPTool, RPCToolCallContent } from "./mcplib";
import type { RunSubject } from "../chatOrigin";
import type { ToolLoopState } from "../request/toolLoop";
import { readLibraryList } from "../utility/library/libraryRecord";
import { resolveRunSkill, runSkillCandidates } from "../utility/library/runSkills";
import { libraryScopeOf, LOOSE_SCOPE } from "../utility/library/looseRun";
import { bundledFor } from "../../skills/registry";
import { DBState } from "../../stores.svelte";
import { normalizeWorkspacePath } from "../utility/workspace/paths";
import { filterDeniedPaths, getWorkspacePolicyView } from "../utility/workspace/workspacePolicy";
import { commitWorkspaceChange, hasWorkspace, listFiles, readText, readWorkspaceFiles, statFile, type WorkspaceLimits, type WorkspaceOp } from "../utility/workspace/workspaceModel.svelte";
import { readWorkspaceLimits } from "../utility/workspace/workspaceLimits";
import { pictureOf, pictureTypeOf } from "../utility/workspace/workspacePictures";
import { pictureResult } from "./pictureAnswer";

/** At most this many UTF-8 bytes of file text come back from one `read_file` call. */
export const READ_FILE_MAX_BYTES = 64 * 1024;
/** At most this many matches come back from one `search_files` call, each cut to `SEARCH_LINE_MAX` characters. */
export const SEARCH_MATCH_MAX = 200;
export const SEARCH_LINE_MAX = 300;
/** At most this many files come back from one `list_files` call. */
export const LIST_FILES_MAX = 500;

const stringProp = (description: string) => ({ type: 'string', description });

/**
 * The tools of the workspace client. A Utility run that owns a workspace advertises exactly these with the URL
 * `internal:workspace`; the client itself lists none, so a role-play module that names the URL gets no tools.
 */
export const WORKSPACE_TOOLS: readonly MCPTool[] = [
    {
        name: 'list_files',
        description: 'List the files of the workspace, optionally only those under a directory. A picture says its type. At most 500 per call: an answer with nextOffset has more.',
        inputSchema: { type: 'object', properties: { dir: stringProp('Directory to list, e.g. "notes". Omit for every file.'), offset: { type: 'integer', description: 'First file to return, starting at 1.' } } },
    },
    {
        name: 'read_file',
        description: 'Read a text file of the workspace, by line range, or see a picture (PNG, JPEG, WebP or GIF). At most 64 KiB of text come back per call; a skill\'s SKILL.md is read with this tool too.',
        inputSchema: {
            type: 'object',
            properties: {
                path: stringProp('Path of the file.'),
                offset: { type: 'integer', description: 'First line to return, starting at 1.' },
                limit: { type: 'integer', description: 'Number of lines to return.' },
            },
            required: ['path'],
        },
    },
    {
        name: 'search_files',
        description: 'Find lines containing a piece of text (plain substring, not a pattern) in the workspace files. Pictures are not searched.',
        inputSchema: {
            type: 'object',
            properties: {
                query: stringProp('Text to look for.'),
                path_prefix: stringProp('Only search paths that start with this prefix.'),
                case_sensitive: { type: 'boolean', description: 'Match case. Default false.' },
            },
            required: ['query'],
        },
    },
    {
        name: 'write_file',
        description: 'Create a file or replace the whole text of an existing one.',
        inputSchema: { type: 'object', properties: { path: stringProp('Path of the file.'), text: stringProp('The new text of the file.') }, required: ['path', 'text'] },
    },
    {
        name: 'edit_file',
        description: 'Replace text in an existing file. old_text must match exactly once unless replace_all is true.',
        inputSchema: {
            type: 'object',
            properties: {
                path: stringProp('Path of the file.'),
                old_text: stringProp('The text to replace.'),
                new_text: stringProp('The replacement text.'),
                replace_all: { type: 'boolean', description: 'Replace every match. Default false.' },
            },
            required: ['path', 'old_text', 'new_text'],
        },
    },
    {
        name: 'delete_file',
        description: 'Delete a file. This cannot be undone.',
        inputSchema: { type: 'object', properties: { path: stringProp('Path of the file.') }, required: ['path'] },
    },
    {
        name: 'move_file',
        description: 'Move or rename a file. It keeps its text. An existing destination is replaced only when overwrite is true.',
        inputSchema: {
            type: 'object',
            properties: {
                from: stringProp('Current path.'),
                to: stringProp('New path.'),
                overwrite: { type: 'boolean', description: 'Replace an existing destination. Default false.' },
            },
            required: ['from', 'to'],
        },
    },
];

/**
 * The tool that reads a library skill enabled for the workspace. It is advertised beside `WORKSPACE_TOOLS` only when the
 * workspace has at least one such skill, and it is not a file tool: its paths name files inside a skill, never workspace files.
 */
export const READ_SKILL_TOOL: MCPTool = {
    name: 'read_skill',
    description: 'Read a library skill enabled for this workspace: its SKILL.md, or another of its files by path. Use the name exactly as the skill list shows it. At most 64 KiB of text come back per call; its scripts are never run.',
    inputSchema: {
        type: 'object',
        properties: {
            name: stringProp('Name of the skill, as the skill list shows it.'),
            path: stringProp('Path of a file inside the skill. Default "SKILL.md".'),
        },
        required: ['name'],
    },
};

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

function pathArg(args: unknown, key: string): { path: string } | { error: ToolResult } {
    const raw = argString(args, key);
    if (raw === undefined) {
        return { error: fail(`"${key}" must be a string.`) };
    }
    const normalized = normalizeWorkspacePath(raw);
    if (normalized.ok === false) {
        return { error: fail(`The path "${raw}" is not allowed (${normalized.reason}).`, 'bad-path') };
    }
    return { path: normalized.path };
}

/** The text of a file, or the error to answer with. A damaged file never reads as empty. */
function textOfFile(workspaceId: string, path: string): { text: string } | { error: ToolResult } {
    const read = readText(workspaceId, path);
    if (read.state === 'ok') {
        return { text: read.text };
    }
    if (read.state === 'damaged') {
        return { error: fail(`"${path}" is damaged and its text could not be read. It can be replaced with write_file or deleted.`, 'damaged') };
    }
    return { error: fail(`"${path}" does not exist.`, 'not-found') };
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

function listTool(workspaceId: string, args: unknown): ToolResult {
    const rawDir = argString(args, 'dir');
    let prefix = '';
    if (rawDir !== undefined && rawDir !== '' && rawDir !== '/' && rawDir !== '.') {
        const dir = normalizeWorkspacePath(rawDir.replace(/\/+$/, ''));
        if (dir.ok === false) {
            return fail(`The directory "${rawDir}" is not allowed (${dir.reason}).`, 'bad-path');
        }
        prefix = `${dir.path}/`;
    }
    const offset = argInteger(args, 'offset');
    if (offset !== undefined && offset < 1) {
        return fail('"offset" must be at least 1.');
    }
    const files = filterDeniedPaths(getWorkspacePolicyView(workspaceId), listFiles(workspaceId).filter(file => file.path.startsWith(prefix)))
        .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
        .map(file => file.placeholder
            ? { path: file.path, size: file.size, mtime: file.mtime, damaged: true }
            : { path: file.path, size: file.size, mtime: file.mtime });
    const start = (offset ?? 1) - 1;
    const page = files.slice(start, start + LIST_FILES_MAX).map(file => {
        const read = readText(workspaceId, file.path);
        const type = read.state === 'ok' ? pictureTypeOf(read.text) : null;
        return type === null ? file : { ...file, type };
    });
    if (files.length <= LIST_FILES_MAX) {
        return { files: page };
    }
    const next = start + page.length;
    return next < files.length ? { files: page, total: files.length, nextOffset: next + 1 } : { files: page, total: files.length };
}

/** A picture answers as the picture itself (or what it is), whatever line range was asked for; its stored text never leaves. */
async function readTool(workspaceId: string, args: unknown, signal: AbortSignal | null, showsImages: boolean): Promise<ToolResult | RPCToolCallContent[]> {
    const target = pathArg(args, 'path');
    if ('error' in target) {
        return target.error;
    }
    const content = textOfFile(workspaceId, target.path);
    if ('error' in content) {
        return content.error;
    }
    const picture = pictureOf(content.text);
    if (picture !== null) {
        return await pictureResult(target.path, picture.bytes.length, picture.bytes, picture.type, showsImages, signal ?? undefined);
    }
    const lines = splitLines(content.text);
    const offset = argInteger(args, 'offset');
    const limit = argInteger(args, 'limit');
    if ((offset !== undefined && offset < 1) || (limit !== undefined && limit < 1)) {
        return fail('"offset" and "limit" must be at least 1.');
    }
    const startIndex = (offset ?? 1) - 1;
    const wanted = lines.slice(startIndex, limit === undefined ? undefined : startIndex + limit);
    const kept: string[] = [];
    let bytes = 0;
    let cutLine = false;
    for (const line of wanted) {
        const lineBytes = encoder.encode(line).length + (kept.length > 0 ? 1 : 0);
        if (bytes + lineBytes > READ_FILE_MAX_BYTES) {
            if (kept.length === 0) {
                kept.push(cutToBytes(line, READ_FILE_MAX_BYTES));
                cutLine = true;
            }
            break;
        }
        kept.push(line);
        bytes += lineBytes;
    }
    const endLine = kept.length === 0 ? 0 : startIndex + kept.length;
    return {
        path: target.path,
        size: statFile(workspaceId, target.path)?.size ?? 0,
        totalLines: lines.length,
        startLine: kept.length === 0 ? 0 : startIndex + 1,
        endLine,
        text: kept.join('\n'),
        truncated: cutLine || (kept.length > 0 && endLine < Math.min(lines.length, limit === undefined ? lines.length : startIndex + limit)),
    };
}

function searchTool(workspaceId: string, args: unknown): ToolResult {
    const query = argString(args, 'query');
    if (query === undefined || query === '') {
        return fail('"query" must be a non-empty string.');
    }
    const caseSensitive = argFlag(args, 'case_sensitive');
    const prefix = argString(args, 'path_prefix') ?? '';
    const needle = caseSensitive ? query : query.toLowerCase();
    const matches: { path: string, line: number, text: string }[] = [];
    const damaged: string[] = [];
    let truncated = false;
    const files = filterDeniedPaths(getWorkspacePolicyView(workspaceId), readWorkspaceFiles(workspaceId).filter(file => file.path.startsWith(prefix)))
        .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
    scan: for (const file of files) {
        if (file.text === undefined) {
            damaged.push(file.path);
            continue;
        }
        if (pictureTypeOf(file.text) !== null) {
            continue;
        }
        const lines = splitLines(file.text);
        for (let index = 0; index < lines.length; index++) {
            const haystack = caseSensitive ? lines[index] : lines[index].toLowerCase();
            if (!haystack.includes(needle)) {
                continue;
            }
            if (matches.length >= SEARCH_MATCH_MAX) {
                truncated = true;
                break scan;
            }
            matches.push({ path: file.path, line: index + 1, text: lines[index].slice(0, SEARCH_LINE_MAX) });
        }
    }
    return damaged.length > 0 ? { matches, truncated, damaged } : { matches, truncated };
}

function commit(workspaceId: string, ops: WorkspaceOp[], limits?: WorkspaceLimits): ToolResult | undefined {
    const result = commitWorkspaceChange(workspaceId, ops, undefined, limits);
    return result.ok === true ? undefined : fail(result.error.detail, result.error.code);
}

/**
 * The arguments are all taken before the limits are read: the caller compared them with what was approved, and they must
 * not be read again after a wait.
 */
async function writeTool(workspaceId: string, args: unknown, signal: AbortSignal | null): Promise<ToolResult> {
    const target = pathArg(args, 'path');
    if ('error' in target) {
        return target.error;
    }
    const text = argString(args, 'text');
    if (text === undefined) {
        return fail('"text" must be a string.');
    }
    const limits = await readWorkspaceLimits();
    if (signal?.aborted) {
        return fail('The run was stopped. Nothing was written.');
    }
    const created = statFile(workspaceId, target.path) === undefined;
    const failure = commit(workspaceId, [{ kind: 'write', path: target.path, text }], limits);
    if (failure) {
        return failure;
    }
    return { path: target.path, size: statFile(workspaceId, target.path)?.size ?? 0, created };
}

async function editTool(workspaceId: string, args: unknown, signal: AbortSignal | null): Promise<ToolResult> {
    const target = pathArg(args, 'path');
    if ('error' in target) {
        return target.error;
    }
    const oldText = argString(args, 'old_text');
    const newText = argString(args, 'new_text');
    if (oldText === undefined || oldText === '' || newText === undefined) {
        return fail('"old_text" must be a non-empty string and "new_text" a string.');
    }
    const replaceAll = argFlag(args, 'replace_all');
    const limits = await readWorkspaceLimits();
    if (signal?.aborted) {
        return fail('The run was stopped. Nothing was written.');
    }
    const content = textOfFile(workspaceId, target.path);
    if ('error' in content) {
        return content.error;
    }
    if (pictureTypeOf(content.text) !== null) {
        return fail(`"${target.path}" is a picture, so its text cannot be edited. Replace it with write_file or delete it.`, 'picture');
    }
    const pieces = content.text.split(oldText);
    const replacements = pieces.length - 1;
    if (replacements === 0) {
        return fail(`"old_text" was not found in "${target.path}".`, 'no-match');
    }
    if (replacements > 1 && !replaceAll) {
        return fail(`"old_text" matches ${replacements} times in "${target.path}"; make it unique or set replace_all.`, 'ambiguous-match');
    }
    const failure = commit(workspaceId, [{ kind: 'write', path: target.path, text: pieces.join(newText) }], limits);
    if (failure) {
        return failure;
    }
    return { path: target.path, size: statFile(workspaceId, target.path)?.size ?? 0, replacements };
}

function deleteTool(workspaceId: string, args: unknown): ToolResult {
    const target = pathArg(args, 'path');
    if ('error' in target) {
        return target.error;
    }
    return commit(workspaceId, [{ kind: 'delete', path: target.path }]) ?? { path: target.path, deleted: true };
}

function moveTool(workspaceId: string, args: unknown): ToolResult {
    const from = pathArg(args, 'from');
    if ('error' in from) {
        return from.error;
    }
    const to = pathArg(args, 'to');
    if ('error' in to) {
        return to.error;
    }
    const ops: WorkspaceOp[] = [];
    if (argFlag(args, 'overwrite') && from.path !== to.path && statFile(workspaceId, to.path) !== undefined) {
        ops.push({ kind: 'delete', path: to.path });
    }
    ops.push({ kind: 'move', from: from.path, to: to.path });
    return commit(workspaceId, ops) ?? { from: from.path, to: to.path };
}

/**
 * `read_skill`: the candidates are read live from the workspace config at call time, so the model can only reach a skill
 * enabled now. A bundled skill has no file but SKILL.md (its text after the frontmatter); a user skill reads one member of its zip.
 * Exported so the Utility composer's `/skill` pin reads through this same live gate, never around it.
 */
export async function readSkillTool(workspaceId: string, args: unknown): Promise<ToolResult> {
    const name = argString(args, 'name');
    if (name === undefined || name === '') {
        return fail('"name" must be a non-empty string.');
    }
    const resolved = resolveRunSkill(runSkillCandidates(workspaceId), name);
    if ('error' in resolved) {
        if (resolved.error === 'ambiguous') {
            return { error: `More than one enabled skill is named "${name}"; use one of the qualified names.`, code: 'ambiguous', candidates: resolved.candidates };
        }
        return fail(`No skill "${name}" is enabled for this ${workspaceId === LOOSE_SCOPE ? 'chat' : 'workspace'}.`, 'not-found');
    }
    const skill = resolved.skill;
    const rawPath = argString(args, 'path') ?? 'SKILL.md';
    const normalized = normalizeWorkspacePath(rawPath);
    if (normalized.ok === false) {
        return fail(`The path "${rawPath}" is not allowed (${normalized.reason}).`, 'bad-path');
    }
    const path = normalized.path;
    if (skill.src === 'bundled') {
        const bundled = bundledFor('workspace').find(candidate => candidate.name === skill.id);
        if (bundled === undefined || path !== 'SKILL.md') {
            return fail(`The skill "${skill.label}" has no file "${path}".`, 'not-found');
        }
        const text = cutToBytes(bundled.body, READ_FILE_MAX_BYTES);
        return { name: skill.label, path, text, truncated: text.length < bundled.body.length };
    }
    const list = readLibraryList(DBState.db.utilityLibrary);
    const found = list.ok ? list.entries.find(entry => entry.read.ok && entry.read.record.id === skill.id) : undefined;
    if (found === undefined || found.read.ok === false) {
        return fail(`The skill "${skill.label}" is missing from the library.`, 'missing');
    }
    // Loaded on first use: the zip reader pulls in the app store, which the tool list and the gate never need.
    const { readLibraryFile } = await import("../utility/library/libraryRead");
    const read = await readLibraryFile(found.read.record, path, READ_FILE_MAX_BYTES);
    if (read.ok === false) {
        switch (read.reason) {
            case 'no-such-file':
                return fail(`The skill "${skill.label}" has no file "${path}".`, 'not-found');
            case 'missing':
                return fail(`The files of the skill "${skill.label}" are missing.`, 'missing');
            case 'damaged':
                return fail(`The files of the skill "${skill.label}" are damaged and could not be read.`, 'damaged');
            default:
                return fail(`The skill "${skill.label}" could not be read.`, 'read-failed');
        }
    }
    const text = cutToBytes(read.text, READ_FILE_MAX_BYTES);
    return { name: skill.label, path, text, truncated: read.truncated || text.length < read.text.length };
}

const HANDLERS: Readonly<Record<string, (workspaceId: string, args: unknown, signal: AbortSignal | null, showsImages: boolean) => ToolResult | Promise<ToolResult | RPCToolCallContent[]>>> = {
    list_files: listTool,
    read_file: readTool,
    search_files: searchTool,
    write_file: writeTool,
    edit_file: editTool,
    delete_file: deleteTool,
    move_file: moveTool,
    read_skill: readSkillTool,
};

function asContent(result: ToolResult): RPCToolCallContent[] {
    return [{ type: 'text', text: JSON.stringify(result) }];
}

/**
 * The tools a Utility run uses on its own workspace. The workspace is the one the run is bound to
 * (`toolLoop.workspace`), never one named in the arguments, and every access goes through the workspace model.
 * Failures are answered as `{error}` results so the model can react; nothing here throws.
 */
export class WorkspaceClient extends MCPClientLike {
    constructor() {
        super("internal:workspace");
        this.serverInfo.serverInfo.name = "Workspace";
        this.serverInfo.serverInfo.version = "1.0.0";
        this.serverInfo.instructions = "Read and edit the text files of the workspace this conversation is bound to.";
    }

    // The run advertises `WORKSPACE_TOOLS` itself; a module that merely names this URL must not gain tools.
    async getToolList(): Promise<MCPTool[]> {
        return [];
    }

    async callTool(toolName: string, args: any, ctx?: { subject?: RunSubject, toolLoop?: ToolLoopState, showsImages?: boolean }): Promise<RPCToolCallContent[]> {
        const workspaceId = ctx?.toolLoop?.workspace?.id;
        if (!workspaceId && toolName === 'read_skill' && libraryScopeOf(ctx?.toolLoop) === LOOSE_SCOPE) {
            // A run without a workspace reads the skills of the user's own list, and nothing else of this client.
            return asContent(await readSkillTool(LOOSE_SCOPE, args));
        }
        if (!workspaceId) {
            return asContent(fail('No workspace is bound to this run.'));
        }
        if (!hasWorkspace(workspaceId)) {
            return asContent(fail('The workspace no longer exists.'));
        }
        const handler = Object.hasOwn(HANDLERS, toolName) ? HANDLERS[toolName] : undefined;
        if (!handler) {
            return asContent(fail(`Unknown workspace tool: ${toolName}`));
        }
        try {
            const answer = await handler(workspaceId, args, ctx?.toolLoop?.signal ?? null, ctx?.showsImages === true);
            return Array.isArray(answer) ? answer : asContent(answer);
        } catch (error) {
            return asContent(fail(`${toolName} failed: ${error instanceof Error ? error.message : String(error)}`));
        }
    }
}
