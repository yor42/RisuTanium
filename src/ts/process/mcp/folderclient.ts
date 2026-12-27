import { language } from "src/lang";
import { MCPClientLike } from "./internalmcp";
import type { MCPTool, RPCToolCallContent } from "./mcplib";
import type { RunSubject } from "../chatOrigin";
import { DBState } from "src/ts/stores.svelte";
import { attachResultImages, type ResultImage } from "../request/toolResultImages";
import { PICTURE_FAILURE_TEXT, pictureMaxPixels, readPicture, sniffPicture, type PictureType } from "../dynamicutils/pictureFile";
import { denyListedToolContent, folderPolicyWorkspaceIdOf, refusedToolContent, tagStepResult, type StepTag, type ToolLoopGrantEntry, type ToolLoopState, type ToolStepUndo } from "../request/toolLoop";
import { decodeWorkspaceBytes } from "../utility/workspace/textGuard";
import { filterDeniedPaths, getWorkspacePolicyView, type WorkspacePolicyView } from "../utility/workspace/workspacePolicy";
import { createFolderBackend, type FolderCode, type FolderListEntry, type FolderWalkEntry } from "./folder/folderBackend";
import { haltAutoCreate } from "./folder/folderAutoCreate";
import { floorRefuses } from "./folder/folderFloor";
import type { JournaledWriteResult } from "./folder/folderUndo";
import {
    FOLDER_AUTO_CREATE_REFUSED_TEXT, FOLDER_COPY_FAILED_TEXT, FOLDER_GRANT_ARG, FOLDER_UNKNOWN_TEXT, FOLDER_UNVERIFIABLE_WRITE_TEXT, FOLDER_UNVERIFIED_TEXT, FOLDER_UNVERIFIED_UNDO_TEXT, FOLDER_WRITE_NAMES, folderAddressOf, folderArgString, folderArgsJson, folderChangedKey,
    folderCodeTag, folderPathArg, folderPlainContent, folderSharedCodeContent, folderTargetOf, folderToolRightsAllow, folderWriteCodeContent, folderWriteRightOf,
    noteFolderChanged, takeFolderAuthority, type FolderBinding, type FolderTarget,
} from "./folder/folderApproval";
import { NOT_APPROVED } from "./risuaccess/approvalBinding";
import { SEARCH_LINE_MAX, SEARCH_MATCH_MAX } from "./workspaceclient";

/** At most this many UTF-8 bytes of file text come back from one `folder_read` call. */
const READ_MAX_BYTES = 64 * 1024;
/** One file read, and all files of one read call, are at most this many bytes. */
const READ_FILE_BYTES = 5 * 1024 * 1024;
/** The most entries one `folder_list` asks the native side for. */
const FOLDER_LIST_CAP = 1000;
/** The walk of one `folder_search`. */
const SEARCH_WALK = { maxFiles: 5000, maxBytes: 32 * 1024 * 1024, ms: 5000 };
/** The most files one `folder_read_many` of a search names. */
const SEARCH_BATCH = 256;

const stringProp = (description: string) => ({ type: 'string', description });
const pageProp = { type: 'integer', description: 'First PDF page to show as a picture, starting at 1; up to 3 pages are shown.' };

/**
 * The read tools of the folder client. They are not advertised by this client or by any module: the client lists none, and a
 * run advertises them only when the run owns a consented folder. "Real folder you work in": names are exact, so a
 * model lists first and then uses the names exactly as listed.
 */
export const FOLDER_READ_TOOLS: readonly MCPTool[] = [
    {
        name: 'folder_list',
        description: 'List a directory of the real folder you work in. Names are exact: list first, then use the names exactly as listed.',
        inputSchema: { type: 'object', properties: { dir: stringProp('Directory to list, e.g. "notes". Omit for the top of the folder.') } },
    },
    {
        name: 'folder_read',
        description: 'Read a text file or a PDF of the real folder you work in, by line range, or see a picture (PNG, JPEG, WebP or GIF). A PDF is read as its text, with a mark before each page; `page` shows its pages as pictures, as does a PDF without text. Names are exact: list first. At most 64 KiB of text come back per call.',
        inputSchema: {
            type: 'object',
            properties: {
                path: stringProp('Path of the file, exactly as listed.'),
                offset: { type: 'integer', description: 'First line to return, starting at 1.' },
                limit: { type: 'integer', description: 'Number of lines to return.' },
                page: pageProp,
            },
            required: ['path'],
        },
    },
    {
        name: 'folder_search',
        description: 'Find lines containing a piece of text (plain substring, not a pattern) in the text files of the real folder you work in. PDFs are not searched. Names are exact: list first.',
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
 * approval the gate recorded for the very arguments it was called with. "Real folder you work in": names are exact.
 */
export const FOLDER_WRITE_TOOLS: readonly MCPTool[] = [
    {
        name: 'folder_write',
        description: 'Create a file in the real folder you work in, or replace the whole text of an existing one. Names are exact: list first.',
        inputSchema: { type: 'object', properties: { path: stringProp('Path of the file.'), text: stringProp('The new text of the file.') }, required: ['path', 'text'] },
    },
    {
        name: 'folder_edit',
        description: 'Replace text in an existing text file of the real folder you work in. old_text must match exactly once unless replace_all is true. Names are exact: list first.',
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
        description: 'Move or rename a file of the real folder you work in. It keeps its content and never replaces an existing file. Names are exact: list first.',
        inputSchema: {
            type: 'object',
            properties: { from: stringProp('Current path, exactly as listed.'), to: stringProp('New path.') },
            required: ['from', 'to'],
        },
    },
    {
        name: 'folder_delete',
        description: 'Delete a file of the real folder you work in. A copy is kept for Undo when the file is 5 MiB or smaller. Names are exact: list first.',
        inputSchema: { type: 'object', properties: { path: stringProp('Path of the file, exactly as listed.') }, required: ['path'] },
    },
];

/** The alias property every grant tool requires, added first: the call names the granted folder by it. */
const grantFolderProp = { [FOLDER_GRANT_ARG]: stringProp('The granted folder, by the name it was given to you.') };

function grantSchema(properties: Record<string, unknown>, required: readonly string[]) {
    return { type: 'object', properties: { ...grantFolderProp, ...properties }, required: [FOLDER_GRANT_ARG, ...required] };
}

/**
 * The tools a run that holds assistant folder grants uses: the same seven names, each taking the alias of the folder it acts
 * on. Nothing advertises them in this client; the run that holds the grants lists them. A grant's journaled change is offered
 * for Undo in the step list and the assistant access manager; no description mentions Undo, because a Once change has none.
 */
export const FOLDER_GRANT_TOOLS: readonly MCPTool[] = [
    {
        name: 'folder_list',
        description: 'List a directory of a folder you were granted. Names are exact: list first, then use the names exactly as listed.',
        inputSchema: grantSchema({ dir: stringProp('Directory to list, e.g. "notes". Omit for the top of the folder.') }, []),
    },
    {
        name: 'folder_read',
        description: 'Read a text file or a PDF of a folder you were granted, by line range, or see a picture (PNG, JPEG, WebP or GIF). A PDF is read as its text, with a mark before each page; `page` shows its pages as pictures, as does a PDF without text. Names are exact: list first. At most 64 KiB of text come back per call.',
        inputSchema: grantSchema({
            path: stringProp('Path of the file, exactly as listed.'),
            offset: { type: 'integer', description: 'First line to return, starting at 1.' },
            limit: { type: 'integer', description: 'Number of lines to return.' },
            page: pageProp,
        }, ['path']),
    },
    {
        name: 'folder_search',
        description: 'Find lines containing a piece of text (plain substring, not a pattern) in the text files of a folder you were granted. PDFs are not searched. Names are exact: list first.',
        inputSchema: grantSchema({
            query: stringProp('Text to look for.'),
            path_prefix: stringProp('Only search inside this directory.'),
            case_sensitive: { type: 'boolean', description: 'Match case. Default false.' },
        }, ['query']),
    },
    {
        name: 'folder_write',
        description: 'Create a file in a folder you were granted, or replace the whole text of an existing one. Names are exact: list first.',
        inputSchema: grantSchema({ path: stringProp('Path of the file.'), text: stringProp('The new text of the file.') }, ['path', 'text']),
    },
    {
        name: 'folder_edit',
        description: 'Replace text in an existing text file of a folder you were granted. old_text must match exactly once unless replace_all is true. Names are exact: list first.',
        inputSchema: grantSchema({
            path: stringProp('Path of the file, exactly as listed.'),
            old_text: stringProp('The text to replace.'),
            new_text: stringProp('The replacement text.'),
            replace_all: { type: 'boolean', description: 'Replace every match. Default false.' },
        }, ['path', 'old_text', 'new_text']),
    },
    {
        name: 'folder_move',
        description: 'Move or rename a file of a folder you were granted. It keeps its content and never replaces an existing file. Names are exact: list first.',
        inputSchema: grantSchema({ from: stringProp('Current path, exactly as listed.'), to: stringProp('New path.') }, ['from', 'to']),
    },
    {
        name: 'folder_delete',
        description: 'Delete a file of a folder you were granted. Names are exact: list first.',
        inputSchema: grantSchema({ path: stringProp('Path of the file, exactly as listed.') }, ['path']),
    },
];

type ToolResult = Record<string, unknown>;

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

/**
 * The model's answer to a coded refusal of the native side. A missing name and a name that differs only in case or form
 * read alike, a link, floor or invalid name reads like a deny rule, and no text names a path.
 */
function codedReply(name: string, code: FolderCode): RPCToolCallContent[] {
    return tagStepResult(codedContent(name, code), codedTag(code));
}

/** The step tag of a coded refusal, carrying the code itself so an unattended run can map it; the tag lives in memory only. */
function codedTag(code: FolderCode): StepTag {
    return { ...folderCodeTag(code), code };
}

/** A refusal of a path the floor or the deny rules cover, before any native call: the step list shows the floor. */
function floorRefusal(name: string): RPCToolCallContent[] {
    return tagStepResult(denyListedToolContent(name), { outcome: 'refused', reason: 'floor' });
}

function codedContent(name: string, code: FolderCode): RPCToolCallContent[] {
    const shared = folderSharedCodeContent(name, code);
    if (shared !== null) {
        return shared;
    }
    switch (code) {
        case 'changed':
        case 'unverifiable':
            return folderPlainContent(FOLDER_UNVERIFIABLE_WRITE_TEXT);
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
    return folderPathArg(args, key, true);
}

/** The normalized path a required argument names, or `null` when it is missing, not a string or does not normalize. */
function requiredPath(args: unknown, key: string): string | null {
    return folderPathArg(args, key, false);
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

/** Where `%PDF-` starts within the first 1024 bytes, or -1. The bytes say what a file is, never its name. */
function pdfHeaderAt(bytes: Uint8Array): number {
    return new TextDecoder('latin1').decode(bytes.subarray(0, 1028)).indexOf('%PDF-')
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

/**
 * The workspace deny rules that hide names from a folder call: the run workspace's view for a workspace folder, none for a grant.
 * A grant has no workspace, and a view of no workspace denies everything, so a grant must never reach the policy store.
 */
function folderDenyViewOf(target: FolderTarget): WorkspacePolicyView | null {
    if (target.kind !== 'root') {
        return null;
    }
    const policyId = folderPolicyWorkspaceIdOf(target.folder);
    return policyId === undefined ? null : getWorkspacePolicyView(policyId);
}

async function listTool(target: FolderTarget, name: string, args: unknown): Promise<RPCToolCallContent[]> {
    const dir = optionalDir(args, 'dir');
    if (dir === null || floorRefuses('list', dir)) {
        return floorRefusal(name);
    }
    const result = await createFolderBackend().list(folderAddressOf(target), dir, FOLDER_LIST_CAP);
    if (result.ok === false) {
        return codedReply(name, result.code);
    }
    // Read after the native list returns, so a deny rule added, or a workspace removed or made unreadable, during that call still hides what it names.
    const view = folderDenyViewOf(target);
    const addressed = result.entries.map((entry) => ({ entry, path: dir === '' ? entry.name : `${dir}/${entry.name}` }));
    const unfloored = addressed.filter(({ entry, path }) => !floorRefuses(entry.kind === 'dir' ? 'list' : 'read', path));
    const allowed = view === null ? unfloored : filterDeniedPaths(view, unfloored);
    const visible = view !== null && pathRulesExist(view) ? allowed.filter(({ entry }) => entry.unaddressable !== true) : allowed;
    const entries = visible.map(({ entry }) => entry).sort(byName).map((entry: FolderListEntry) => {
        const shown: ToolResult = { name: entry.name, kind: entry.kind, size: entry.size };
        if (entry.link) {
            shown.link = true;
        }
        if (entry.kind === 'file' && entry.size > READ_FILE_BYTES) {
            shown.large = true;
        }
        if (entry.unaddressable) {
            shown.unaddressable = true;
        }
        return shown;
    });
    return asContent({ dir, entries, truncated: result.truncated });
}

/** Said with every picture: it is not part of what is remembered, so it is true in the reply and in every later one. */
const PICTURE_ONCE_NOTE = 'Pictures are attached only in the reply that opened them; read the file again to see them.';
const NO_SIGHT_TEXT = 'This model is not marked as able to see images (hasImageInput).';

function stoppedRefusal(text: string, code: string): RPCToolCallContent[] {
    return tagStepResult(asContent(fail(text, code)), { outcome: 'stopped' });
}

/** A picture file: what it is, and the picture itself when the request shows pictures. */
async function pictureResult(path: string, size: number, bytes: Uint8Array, type: PictureType, showsImages: boolean, signal?: AbortSignal): Promise<RPCToolCallContent[]> {
    if (!showsImages) {
        return asContent({ path, type, size, note: `${NO_SIGHT_TEXT} The picture cannot be shown.` });
    }
    const { decodePicture } = await import('../dynamicutils/pictureCodec');
    const read = await readPicture(bytes, type, { maxPixels: pictureMaxPixels(DBState.db?.attachedImageSize), decode: decodePicture, signal });
    if (read.ok === false) {
        return read.code === 'image-stopped' ? stoppedRefusal(PICTURE_FAILURE_TEXT[read.code], read.code) : asContent(fail(PICTURE_FAILURE_TEXT[read.code], read.code));
    }
    return attachResultImages(
        asContent({ path, type, size, width: read.width, height: read.height, note: PICTURE_ONCE_NOTE }),
        [{ label: path, mimeType: read.mimeType, data: read.data }],
    );
}

type PdfPageAnswer =
    | { ok: true, total: number, note: string, images: ResultImage[] }
    /** `keepsText`: only the drawing failed, so a PDF that also has text still answers with it. */
    | { ok: false, refusal: RPCToolCallContent[], keepsText: boolean }

/** The pages of a PDF as pictures, from page `first`, with the sentence that says which they are. */
async function pdfPagePictures(path: string, bytes: Uint8Array, first: number, signal?: AbortSignal): Promise<PdfPageAnswer> {
    const [{ renderPdfPages }, { makePageSurface }, { PDF_FAILURE_TEXT }] = await Promise.all([
        import('../dynamicutils/pdfPictures'),
        import('../dynamicutils/pictureCodec'),
        import('../dynamicutils/pdfText'),
    ]);
    const rendered = await renderPdfPages(bytes, first, { maxPixels: pictureMaxPixels(DBState.db?.attachedImageSize), surface: makePageSurface, signal });
    if (rendered.ok === false) {
        if (rendered.code === 'pdf-no-page') {
            return { ok: false, keepsText: false, refusal: asContent(fail(`The PDF has ${rendered.total} pages; there is no page ${first}.`, rendered.code)) };
        }
        const text = PDF_FAILURE_TEXT[rendered.code];
        return rendered.code === 'pdf-stopped'
            ? { ok: false, keepsText: false, refusal: stoppedRefusal(text, rendered.code) }
            : { ok: false, keepsText: true, refusal: asContent(fail(text, rendered.code)) };
    }
    const last = first + rendered.pages.length - 1;
    const which = last === first ? `Page ${first} of ${rendered.total} is shown as a picture.` : `Pages ${first} to ${last} of ${rendered.total} are shown as pictures.`;
    const next = last < rendered.total ? ` For the next pages, call folder_read with page ${last + 1}.` : '';
    return {
        ok: true,
        total: rendered.total,
        note: `${which}${next} ${PICTURE_ONCE_NOTE}`,
        images: rendered.pages.map((page) => ({ label: `${path} page ${page.number}`, mimeType: page.mimeType, data: page.data })),
    };
}

async function readTool(target: FolderTarget, name: string, args: unknown, signal?: AbortSignal, showsImages = false): Promise<RPCToolCallContent[]> {
    const rel = requiredPath(args, 'path');
    if (rel === null || floorRefuses('read', rel)) {
        return floorRefusal(name);
    }
    const offset = argInteger(args, 'offset');
    const limit = argInteger(args, 'limit');
    if ((offset !== undefined && offset < 1) || (limit !== undefined && limit < 1)) {
        return asContent(fail('"offset" and "limit" must be at least 1.'));
    }
    const page = argInteger(args, 'page');
    if (page !== undefined && page < 1) {
        return asContent(fail('"page" must be at least 1.'));
    }
    const result = await createFolderBackend().readMany(folderAddressOf(target), [rel], { perFile: READ_FILE_BYTES, total: READ_FILE_BYTES });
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
    const pictureType = sniffPicture(file.bytes);
    if (pictureType !== null) {
        return await pictureResult(rel, file.size, file.bytes, pictureType, showsImages, signal);
    }
    // A file that decodes as text reads as that text, except one that opens with the PDF header.
    const headerAt = pdfHeaderAt(file.bytes);
    const decoded = headerAt === 0 ? null : decodeWorkspaceBytes(file.bytes);
    let text: string;
    const pdf: ToolResult = {};
    let pageImages: ResultImage[] = [];
    if (decoded?.ok === true) {
        text = decoded.text;
    } else if (headerAt < 0) {
        return asContent(fail('The file is not text.', 'binary'));
    } else {
        const { PDF_FAILURE_TEXT, readPdfTextCached } = await import('../dynamicutils/pdfText');
        const read = await readPdfTextCached(file.bytes, file.sha256, { signal });
        if (read.ok === false) {
            if (read.code === 'pdf-no-text') {
                if (!showsImages) {
                    return asContent(fail(`${PDF_FAILURE_TEXT[read.code]} ${NO_SIGHT_TEXT}`, read.code));
                }
                const shown = await pdfPagePictures(rel, file.bytes, page ?? 1, signal);
                if (shown.ok === false) {
                    return shown.refusal;
                }
                return attachResultImages(asContent({ path: rel, size: file.size, pdfPages: shown.total, note: shown.note }), shown.images);
            }
            const refusal = asContent(fail(PDF_FAILURE_TEXT[read.code], read.code));
            return read.code === 'pdf-stopped' ? tagStepResult(refusal, { outcome: 'stopped' }) : refusal;
        }
        text = read.text;
        pdf.pdfPages = read.pages;
        if (read.cut) {
            pdf.pdfCut = true;
        }
        if (page !== undefined) {
            if (!showsImages) {
                pdf.note = `${NO_SIGHT_TEXT} The pages cannot be shown as pictures.`;
            } else {
                const shown = await pdfPagePictures(rel, file.bytes, page, signal);
                if (shown.ok === true) {
                    pdf.note = shown.note;
                    pageImages = shown.images;
                } else if (shown.keepsText) {
                    pdf.note = 'The pages could not be shown as pictures.';
                } else {
                    return shown.refusal;
                }
            }
        }
    }
    const lines = splitLines(text);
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
    return attachResultImages(asContent({
        path: rel,
        size: file.size,
        totalLines: lines.length,
        startLine: kept.length === 0 ? 0 : startIndex + 1,
        endLine,
        text: kept.join('\n'),
        truncated: cutLine || (kept.length > 0 && endLine < Math.min(lines.length, limit === undefined ? lines.length : startIndex + limit)),
        ...pdf,
    }), pageImages);
}

async function searchTool(target: FolderTarget, name: string, args: unknown): Promise<RPCToolCallContent[]> {
    const query = folderArgString(args, 'query');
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
    const walked = await backend.walk(folderAddressOf(target), prefix, SEARCH_WALK);
    if (walked.ok === false) {
        return codedReply(name, walked.code);
    }
    // Floor, deny, unaddressable and large names are dropped before any file is read, so none reaches the wire. The view is read
    // after the native walk returns, so a deny rule added, or a workspace removed, during that call still hides what it names.
    const view = folderDenyViewOf(target);
    const floored = walked.files.filter((file: FolderWalkEntry) => !floorRefuses('read', file.rel)).map((file) => ({ ...file, path: file.rel }));
    const candidates = (view === null ? floored : filterDeniedPaths(view, floored))
        .filter((file) => file.unaddressable !== true && file.size <= READ_FILE_BYTES)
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
        const read = await backend.readMany(folderAddressOf(target), batch, { perFile: READ_FILE_BYTES, total: remaining });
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
            // PDFs are not searched, also one whose bytes all decode as text.
            const decoded = pdfHeaderAt(file.bytes) === 0 ? null : decodeWorkspaceBytes(file.bytes);
            if (decoded?.ok !== true) {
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

const HANDLERS: Readonly<Record<string, (target: FolderTarget, name: string, args: unknown, signal?: AbortSignal, showsImages?: boolean) => Promise<RPCToolCallContent[]>>> = {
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
    return tagStepResult(folderPlainContent(FOLDER_UNKNOWN_TEXT), { outcome: 'error' });
}

/**
 * Runs one approved folder write. It writes only what the gate's binding holds, through the journal, and only when the
 * binding is the one recorded for this very arguments object, for this tool and this folder, and the arguments still read the
 * same. The live arguments are never read for content. A workspace folder's write goes through the journal. A grant's write
 * needs the binding to carry the live entry's alias, handle and root key, the right its op needs, and an `off` undo mode when
 * the grant is Once (a Once change is never journaled); it goes through `folderGrantWrite`, which journals a Session or
 * Remembered change under the grant's subject and re-checks the subject right before the native call. Nothing here throws.
 */
async function writeTool(target: FolderTarget, name: string, args: unknown, toolLoop: ToolLoopState): Promise<RPCToolCallContent[]> {
    const binding = takeFolderAuthority(args);
    const refused = () => tagStepResult(folderPlainContent(NOT_APPROVED), { outcome: 'error' });
    if (binding === null || binding.tool !== name || folderArgsJson(args) !== binding.argsJson) {
        return refused();
    }
    if (target.kind === 'root') {
        if (binding.alias !== null || binding.handle !== null) {
            return refused();
        }
    } else {
        const { entry } = target;
        if (binding.alias !== entry.alias || binding.handle !== entry.handle || binding.rootKey !== entry.rootKey || (binding.undo !== 'off' && entry.duration === 'once') || !entry.rights.includes(folderWriteRightOf(binding.op))) {
            return refused();
        }
    }
    // An automatic create is honoured only for a new file of a grant that is not Once, armed at `run_open`, with an Undo copy
    // kept; anything else carrying the mark is a binding the gate would never build and is refused before any native call.
    let autoEntry: ToolLoopGrantEntry | null = null;
    if (binding.auto === true) {
        if (target.kind !== 'grant' || binding.op !== 'create' || binding.undo !== 'keep' || target.entry.duration === 'once' || (target.entry.auto ?? 0) <= 0) {
            return refused();
        }
        autoEntry = target.entry;
    }
    try {
        const { folderGrantWrite, folderRootKey, journaledWrite } = await import("./folder/folderUndo");
        if (target.kind === 'root' && binding.rootKey !== await folderRootKey(target.folder.canon)) {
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
        const signal = toolLoop.signal ?? new AbortController().signal;
        let result: JournaledWriteResult;
        if (target.kind === 'root') {
            result = await journaledWrite({
                ws: target.folder.workspaceId,
                conv: toolLoop.conversation?.key ?? null,
                run,
                canon: target.folder.canon,
                op,
                undo: binding.undo,
                signal,
            });
        } else {
            const { folderGrantSubjectHolds } = await import("./folder/folderGrants");
            const { entry } = target;
            result = await folderGrantWrite({
                handle: entry.handle,
                rootKey: entry.rootKey,
                sub: entry.sub,
                conv: toolLoop.conversation?.key ?? null,
                run,
                op,
                undo: binding.undo,
                signal,
                holds: () => folderGrantSubjectHolds(entry.sub),
                ...(autoEntry === null ? {} : { auto: true as const }),
            });
        }
        if (result.ok === true) {
            const undo: ToolStepUndo | undefined = result.entryId === null || !result.settled || run === null
                ? undefined
                : target.kind === 'root'
                    ? { id: result.entryId, ws: target.folder.workspaceId, run }
                    : { kind: 'grant', id: result.entryId, sub: { kind: target.entry.sub.kind, id: target.entry.sub.id }, rootKey: target.entry.rootKey, run, alias: target.entry.alias };
            const tag: StepTag = undo === undefined ? { outcome: 'ran' } : { outcome: 'ran', undo };
            if (result.verified === false) {
                // The write landed but its read-back could not be confirmed: its step keeps the undo id, and the user is told.
                const { queueNotice } = await import("src/ts/alertPrompts");
                queueNotice(language.utility.workspaces.folderWriteUnverified);
                return tagStepResult(folderPlainContent(binding.undo === 'off' ? FOLDER_UNVERIFIED_TEXT : FOLDER_UNVERIFIED_UNDO_TEXT), tag);
            }
            return tagStepResult(asContent(writeSuccess(binding)), tag);
        }
        switch (result.kind) {
            case 'code':
                if (autoEntry !== null && result.code === 'invalid') {
                    // The native count or rules disagree with the page's mirror: nothing was written, the entry asks for the rest
                    // of the reply (MC-15510), and the refusal is not an error of the call.
                    haltAutoCreate(autoEntry);
                    return tagStepResult(folderPlainContent(FOLDER_AUTO_CREATE_REFUSED_TEXT), { outcome: 'refused' });
                }
                if (result.code === 'changed') {
                    noteFolderChanged(toolLoop, folderChangedKey(target, binding.rels[0]));
                }
                return tagStepResult(folderWriteCodeContent(name, result.code), codedTag(result.code));
            case 'copy-failed': {
                const { queueNotice } = await import("src/ts/alertPrompts");
                queueNotice(language.utility.workspaces.folderUndoCopyFailed);
                return tagStepResult(folderPlainContent(FOLDER_COPY_FAILED_TEXT), { outcome: 'error' });
            }
            case 'stopped':
                return tagStepResult(folderPlainContent(`Stopped before ${name} ran.`), { outcome: 'stopped' });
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
        this.serverInfo.instructions = "Read the text files and PDFs of the real folder this workspace is bound to.";
    }

    async getToolList(): Promise<MCPTool[]> {
        return [];
    }

    async callTool(toolName: string, args: unknown, ctx?: { subject?: RunSubject, toolLoop?: ToolLoopState, showsImages?: boolean }): Promise<RPCToolCallContent[]> {
        const target = folderTargetOf(ctx?.toolLoop, args);
        if (target === null) {
            return refusedToolContent(toolName);
        }
        if (target.kind === 'grant') {
            // A grant call is held to its subject and its rights here too, so a caller that skips the gate still reaches no native call.
            const { folderGrantSubjectHolds } = await import("./folder/folderGrants");
            if (!folderGrantSubjectHolds(target.entry.sub)) {
                return tagStepResult(refusedToolContent(toolName), codedTag('grant-expired'));
            }
            if (!folderToolRightsAllow(toolName, target.entry.rights)) {
                return tagStepResult(folderWriteCodeContent(toolName, 'no-right'), codedTag('no-right'));
            }
        }
        if (FOLDER_WRITE_NAMES.has(toolName) && ctx?.toolLoop) {
            return await writeTool(target, toolName, args, ctx.toolLoop);
        }
        const handler = Object.hasOwn(HANDLERS, toolName) ? HANDLERS[toolName] : undefined;
        if (!handler) {
            return refusedToolContent(toolName);
        }
        try {
            return await handler(target, toolName, args, ctx?.toolLoop?.signal ?? undefined, ctx?.showsImages === true);
        } catch {
            return asContent(fail('The folder could not be read.', 'io'));
        }
    }
}
