// The Node assistant workspace engine: every file operation the workspace
// routes answer, over one folder per workspace id under a real root the caller
// already checked. It mirrors the desktop folder engine (grammar, resolution,
// codes, caps) with `fs.promises`, so a gated walk can hold the queue and a big
// hash never blocks the server.
//
// Every method resolves to `{ok:true, ...}` or `{ok:false, code}` and never
// rejects. Argument checks are pure (no fs call, no `isOn` call) and run first;
// the operation then waits in one serial queue per workspace, where the switch
// (`isOn`) is read when the operation leaves the queue. A running operation
// completes; a queued one answers `not-consented`.
//
// Nothing outside `<realRoot>/<id>/` is read, written or removed, and no link
// (symbolic link, junction, hard-linked file) is followed or written through:
// each path is walked with `lstat`, its real path must equal the expected
// spelling, each name below the workspace folder must have the letter case its
// folder lists, and an open file's identity must equal the walked one. A write
// commits with one `rename`; the reply follows it, and nothing after the
// rename can turn a committed write into an error code.
//
// Every file call passes one gate: at most `PLACES` are out for all folders
// together, at most one per folder, so a folder that does not answer cannot take
// the threads the rest of the server needs. A call out for `STALL_MS` is
// overdue, and its folder is blocked until it returns: other work there answers
// `io`, a queued operation included, and never runs later. With every place
// overdue, every folder is blocked. An operation whose own call is out waits for
// the real result. Only closing a handle, removing a temp, `ensureFolder`, the
// entry checks of `scanRoot`, `usage` and the start sweep answer before their
// call returns. One exception to the limit: for a directory with a name that is
// not valid text, the typed listing of `entriesOf` lets Node itself look up all
// entries whose type the file system does not report, at once.
'use strict';

const nodeCrypto = require('crypto');
const nodePath = require('path');

const MIB = 1024 * 1024;
const LIMITS = Object.freeze({
    SEGMENT: 255,
    PATH: 1024,
    DEPTH: 32,
    WRITE_MAX: 5 * MIB,
    PER_FILE_MAX: 5 * MIB,
    TOTAL_MAX: 16 * MIB,
    MAX_RELS: 256,
    LIST_CAP: 5000,
    WALK_FILES: 10000,
    WALK_BYTES: 32 * MIB,
    WALK_MS: 5000,
    LARGE: MIB,
});

const CODES = Object.freeze([
    'invalid',
    'not-consented',
    'root-missing',
    'link',
    'not-exact',
    'not-found',
    'changed',
    'in-use',
    'read-only',
    'unsupported-fs',
    'too-large',
    'io',
    'workspace-full',
]);

const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const TOKEN_RE = /^[0-9a-f]{16}$/;
const TEMP_RE = /^\.rt-[0-9a-f]{16}\.tmp$/;
const HASH_RE = /^[0-9a-f]{64}$/;
const TRASH_RE = /^\.trash-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-[0-9a-f]{16}$/;
const FORBIDDEN_RE = /[\u0000-\u001f\u007f\\<>:"|?*]/;
const RESERVED_STEMS = ['con', 'prn', 'aux', 'nul', 'conin$', 'conout$'];
const CHUNK = 64 * 1024;
const FRAME_VERSION = 1;
const PLACES = 2;
const STALL_MS = 15000;

class Refusal extends Error {
    constructor(code) {
        super(code);
        this.name = 'Refusal';
        this.code = code;
    }
}

function refuse(code) {
    return new Refusal(code);
}

function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function matches(pattern, value) {
    return typeof value === 'string' && pattern.test(value);
}

function isWorkspaceId(value) {
    return matches(ID_RE, value);
}

// The loose `.rt-...tmp` shape the page's temps have; list and walk hide it.
function isWriteTemp(name) {
    return name.startsWith('.rt-') && name.endsWith('.tmp');
}

// A name that is not well-formed text, or holds the replacement character a
// lossy decode leaves. A name that holds it but that `lstat` resolves is
// ordinary text, so callers treat a name as unaddressable only when this holds
// and `lstat` cannot resolve it (an ill-formed name never resolves by text).
function isLossy(name) {
    return !name.isWellFormed() || name.includes('�');
}

function isReservedStem(stem) {
    const lower = stem.toLowerCase();
    if (RESERVED_STEMS.includes(lower)) {
        return true;
    }
    for (const device of ['com', 'lpt']) {
        if (lower.startsWith(device)) {
            const digit = [...lower.slice(device.length)];
            if (digit.length === 1 && /^[1-9¹²³]$/.test(digit[0])) {
                return true;
            }
        }
    }
    return false;
}

function validSegment(segment) {
    if (segment === '' || segment === '.' || segment === '..') {
        return false;
    }
    if (Buffer.byteLength(segment, 'utf8') > LIMITS.SEGMENT) {
        return false;
    }
    if (FORBIDDEN_RE.test(segment)) {
        return false;
    }
    if (segment.endsWith('.') || segment.endsWith(' ')) {
        return false;
    }
    return !isReservedStem(segment.split('.')[0]);
}

function splitRel(rel) {
    if (typeof rel !== 'string' || !rel.isWellFormed() || rel.normalize('NFC') !== rel) {
        throw refuse('invalid');
    }
    if (rel === '') {
        return [];
    }
    if (Buffer.byteLength(rel, 'utf8') > LIMITS.PATH) {
        throw refuse('invalid');
    }
    const segments = rel.split('/');
    if (segments.length > LIMITS.DEPTH || !segments.every(validSegment)) {
        throw refuse('invalid');
    }
    return segments;
}

// A file path: at least one segment.
function parseRel(rel) {
    const segments = splitRel(rel);
    if (segments.length === 0) {
        throw refuse('invalid');
    }
    return segments;
}

// A directory path: the empty string is the workspace root.
function parseDir(dir) {
    return splitRel(dir);
}

function requireId(id) {
    if (!isWorkspaceId(id)) {
        throw refuse('invalid');
    }
}

function checkToken(token) {
    if (!matches(TOKEN_RE, token)) {
        throw refuse('invalid');
    }
}

function requireTemp(tmp) {
    if (!matches(TEMP_RE, tmp)) {
        throw refuse('invalid');
    }
}

function requireHash(hash) {
    if (!matches(HASH_RE, hash)) {
        throw refuse('invalid');
    }
}

function fileSegments(rel) {
    const segments = parseRel(rel);
    if (isWriteTemp(segments[segments.length - 1])) {
        throw refuse('invalid');
    }
    return segments;
}

function requireBytes(body) {
    if (!(body instanceof Uint8Array)) {
        throw refuse('invalid');
    }
    if (body.length > LIMITS.WRITE_MAX) {
        throw refuse('too-large');
    }
}

function clampCount(value, max) {
    if (!Number.isInteger(value) || value < 0) {
        throw refuse('invalid');
    }
    return Math.min(value, max);
}

// `x-risu-folder-args` of a write: URI-encoded JSON whose `size` is the body length.
function parseWriteArgs(headerValue, bodyLength) {
    let raw;
    try {
        raw = JSON.parse(decodeURIComponent(headerValue));
    } catch {
        return { ok: false, code: 'invalid' };
    }
    if (!isPlainObject(raw) || typeof raw.rel !== 'string' || typeof raw.expectPreHash !== 'string' || typeof raw.tmp !== 'string') {
        return { ok: false, code: 'invalid' };
    }
    if (!Number.isInteger(raw.size) || raw.size !== bodyLength) {
        return { ok: false, code: 'invalid' };
    }
    const args = { root: raw.root, rel: raw.rel, expectPreHash: raw.expectPreHash, tmp: raw.tmp };
    if (raw.mode !== undefined) {
        args.mode = raw.mode;
    }
    return { ok: true, args };
}

// 'dir' | 'file' | 'link' | 'other'. A symbolic link, a junction and a regular
// file with another name for its bytes are `link`; `other` (FIFO, socket,
// device) is refused like a link by every operation and skipped by listings.
// A directory is never judged by `nlink`.
function classify(st) {
    if (st.isSymbolicLink()) return 'link';
    if (st.isDirectory()) return 'dir';
    if (!st.isFile()) return 'other';
    return st.nlink > 1n ? 'link' : 'file';
}

function sameIdentity(a, b) {
    return a.dev === b.dev && a.ino === b.ino;
}

// null when `actual` is exactly `expected`; `not-exact` when only the spelling
// differs; `link` when it is a different place.
function checkReal(actual, expected) {
    if (actual === expected) {
        return null;
    }
    if (actual.normalize('NFC').toLowerCase() === expected.normalize('NFC').toLowerCase()) {
        return 'not-exact';
    }
    return 'link';
}

// What an unexpected fs error means. `where` names the call that failed when
// the code depends on it.
function codeOf(error, write, where) {
    const code = error?.code;
    if (code === 'EACCES' || code === 'EROFS') return 'read-only';
    if (code === 'EPERM' || code === 'EBUSY') return 'in-use';
    if (code === 'ENOSPC' || code === 'EDQUOT') return 'io';
    if (where === 'rename' && (code === 'EXDEV' || code === 'ENOTSUP' || code === 'EOPNOTSUPP')) return 'unsupported-fs';
    if (code === 'ELOOP') return 'link';
    if (code === 'ENOENT') return write ? 'changed' : 'not-found';
    return 'io';
}

// `name` with the case of its first ASCII letter changed, or `name` itself
// when it has none. A disk that ignores letter case finds the same entry by it.
function otherSpelling(name) {
    return name.replace(/[A-Za-z]/, (letter) => (letter < 'a' ? letter.toLowerCase() : letter.toUpperCase()));
}

function toHex(buffer) {
    return buffer.toString('hex');
}

// The only holder of `fs.promises`. A call is keyed by the first segment of its
// path below the root: the workspace id, `''` for the root itself, or a trash
// folder's name. A call refused here was never started and never will be.
function createCallGate({ fs, path, realRoot, log }) {
    const raw = fs.promises;
    // The calls out, by key.
    const out = new Map();
    // The calls not started yet, oldest first.
    const line = new Set();
    // The answers that are given up once their folder is blocked.
    const waits = new Set();

    const keyOf = (target) => path.relative(realRoot, target).split(path.sep)[0];
    const allOverdue = () => out.size === PLACES && [...out.values()].every((call) => call.overdue);
    const blocked = (key) => out.get(key)?.overdue === true || allOverdue();

    function pump() {
        for (const entry of line) {
            if (out.size === PLACES) {
                return;
            }
            if (!out.has(entry.key)) {
                line.delete(entry);
                start(entry);
            }
        }
    }

    // Removes and refuses every entry of `set` whose folder is blocked. A
    // patient call keeps its place in the line.
    function refuseBlocked(set) {
        for (const entry of set) {
            if (!entry.patient && blocked(entry.key)) {
                set.delete(entry);
                entry.reject(refuse('io'));
            }
        }
    }

    // The clock starts with the call; time in the line does not count.
    function start({ key, run, resolve, reject }) {
        const call = { overdue: false };
        out.set(key, call);
        const timer = setTimeout(() => {
            call.overdue = true;
            if (isWorkspaceId(key)) {
                log(`A file call in workspace ${key} has not answered for ${STALL_MS / 1000} s; further work there is refused until it does.`);
            }
            if (allOverdue()) {
                log('Folder work is refused for every workspace until a file call returns.');
            }
            refuseBlocked(line);
            refuseBlocked(waits);
        }, STALL_MS);
        const back = () => {
            clearTimeout(timer);
            out.delete(key);
            if (call.overdue && isWorkspaceId(key)) {
                log(`Workspace ${key} answered again.`);
            }
            pump();
        };
        run().then((value) => {
            resolve(value);
            back();
        }, (error) => {
            reject(error);
            back();
        });
    }

    // A patient call is never refused: it stays in the line until its turn.
    function ask(key, run, patient = false) {
        if (!patient && blocked(key)) {
            return Promise.reject(refuse('io'));
        }
        return new Promise((resolve, reject) => {
            line.add({ key, run, patient, resolve, reject });
            pump();
        });
    }

    // The result of `promise`, or `io` as soon as the folder is blocked. A later
    // result of `promise` is ignored. `gaveUp` runs at the refusal itself, before
    // anything else can.
    function until(key, promise, gaveUp) {
        return new Promise((resolve, reject) => {
            const wait = {
                key,
                reject: (error) => {
                    gaveUp?.();
                    reject(error);
                },
            };
            waits.add(wait);
            promise.then(resolve, reject).finally(() => waits.delete(wait));
            if (blocked(key)) {
                waits.delete(wait);
                wait.reject(refuse('io'));
            }
        });
    }

    // Cleanup runs before any later call of its folder, but its caller does not
    // wait for a folder that is blocked.
    const patient = (key, run) => until(key, ask(key, run, true));
    const gated = (name) => (target, ...rest) => ask(keyOf(target), () => raw[name](target, ...rest));

    function wrapHandle(key, handle) {
        const through = (name) => (...args) => ask(key, () => handle[name](...args));
        return {
            stat: through('stat'),
            read: through('read'),
            write: through('write'),
            chmod: through('chmod'),
            sync: through('sync'),
            close: () => patient(key, () => handle.close()),
        };
    }

    return {
        fsp: {
            lstat: gated('lstat'),
            realpath: gated('realpath'),
            readdir: gated('readdir'),
            mkdir: gated('mkdir'),
            rename: gated('rename'),
            unlink: gated('unlink'),
            rmdir: gated('rmdir'),
            open: (target, ...rest) => {
                const key = keyOf(target);
                return ask(key, async () => wrapHandle(key, await raw.open(target, ...rest)));
            },
        },
        orBlocked: (target, promise, gaveUp) => until(keyOf(target), promise, gaveUp),
        unlinkPatient: (target) => patient(keyOf(target), () => raw.unlink(target)),
    };
}

function createWorkspaceEngine(options) {
    const {
        fs,
        realRoot,
        caps,
        isOn,
        platform = process.platform,
        path = nodePath,
        randomBytes = nodeCrypto.randomBytes,
        now = Date.now,
        log: logSink = () => {},
        tallies = new Map(),
    } = options;
    // A failing log sink must never turn a committed operation into a rejection.
    const log = (line) => {
        try {
            logSink(line);
        } catch {
            // Logging is best effort.
        }
    };
    const { fsp, orBlocked, unlinkPatient } = createCallGate({ fs, path, realRoot, log });
    const folderOf = (id) => path.join(realRoot, id);
    const win32 = platform === 'win32';
    const NOFOLLOW = fs.constants.O_NOFOLLOW ?? 0;
    const NONBLOCK = fs.constants.O_NONBLOCK ?? 0;
    const READ_FLAGS = fs.constants.O_RDONLY | NONBLOCK | NOFOLLOW;
    const CREATE_FLAGS = fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | NOFOLLOW;

    function failed(error, write) {
        if (error instanceof Refusal) {
            return { ok: false, code: error.code };
        }
        const code = codeOf(error, write);
        if (code === 'io') {
            log(`Workspace fs error (${error?.code ?? 'unknown'}): ${error?.message ?? error}`);
        }
        return { ok: false, code };
    }

    // Every public method resolves; a pure-phase refusal never reaches the queue.
    function guarded(method, write) {
        return async (...args) => {
            try {
                return await method(...args);
            } catch (error) {
                return failed(error, write);
            }
        };
    }

    // The folders with an operation running, each with the starts of the
    // operations waiting behind it, oldest first.
    const queues = new Map();

    // Resolves when the operation may run; rejects, and leaves the queue, when
    // the folder is blocked while it waits.
    function turnOf(id) {
        const queue = queues.get(id);
        if (queue === undefined) {
            queues.set(id, new Set());
            return Promise.resolve();
        }
        let start;
        const turn = new Promise((resolve) => {
            start = resolve;
        });
        queue.add(start);
        return orBlocked(folderOf(id), turn, () => queue.delete(start));
    }

    function passTurn(id) {
        const queue = queues.get(id);
        const [next] = queue;
        if (next === undefined) {
            queues.delete(id);
            return;
        }
        queue.delete(next);
        next();
    }

    // A refused operation reads no switch, runs nothing and is not kept.
    function enqueue(id, gated, task, write) {
        return turnOf(id).then(async () => {
            try {
                if (gated && !isOn(id)) {
                    return { ok: false, code: 'not-consented' };
                }
                try {
                    return await task();
                } catch (error) {
                    return failed(error, write);
                }
            } finally {
                passTurn(id);
            }
        }, (error) => failed(error, write));
    }

    // ---- resolution ----

    function lstatBig(target) {
        return fsp.lstat(target, { bigint: true });
    }

    async function lstatOrNull(target) {
        try {
            return await lstatBig(target);
        } catch (error) {
            if (error?.code === 'ENOENT') {
                return null;
            }
            throw error;
        }
    }

    async function closeQuiet(handle) {
        try {
            await handle.close();
        } catch {
            // The handle is gone either way.
        }
    }

    async function unlinkQuiet(target) {
        try {
            await unlinkPatient(target);
        } catch {
            // Best effort; a leftover temp is hidden and swept at start.
        }
    }

    async function renameTo(from, to) {
        try {
            await fsp.rename(from, to);
        } catch (error) {
            throw refuse(codeOf(error, true, 'rename'));
        }
    }

    // On Linux the real path repeats the spelling it was asked for, also on a
    // disk that ignores letter case (a Windows drive in WSL, a mounted share).
    // There the folder's listing decides. It is read only when another spelling
    // answers too, or when the name has no letter to try, so a disk that
    // respects case costs one `lstat` per level. Requested names are always
    // composed (NFC), so a listed name is composed before it is compared.
    async function verifyNames(target, listings) {
        const [id, ...names] = path.relative(realRoot, target).split(path.sep);
        let dir = path.join(realRoot, id);
        for (const name of names) {
            if ((await lstatOrNull(path.join(dir, otherSpelling(name)))) !== null) {
                if (!listings.has(dir)) {
                    listings.set(dir, new Set((await fsp.readdir(dir)).map((listed) => listed.normalize('NFC'))));
                }
                if (!listings.get(dir).has(name)) {
                    throw refuse('not-exact');
                }
            }
            dir = path.join(dir, name);
        }
    }

    // `listings` keeps the listings of one read of many files. Everything else
    // reads them anew, because it may have made a folder itself.
    async function verifyReal(target, listings = new Map()) {
        const code = checkReal(await fsp.realpath(target), target);
        if (code !== null) {
            throw refuse(code);
        }
        // Windows names the real spelling itself.
        if (!win32) {
            await verifyNames(target, listings);
        }
    }

    async function requireAbsent(target) {
        if ((await lstatOrNull(target)) !== null) {
            throw refuse('changed');
        }
    }

    async function workspaceDir(id) {
        const folder = path.join(realRoot, id);
        const st = await lstatOrNull(folder);
        if (st === null) {
            throw refuse('root-missing');
        }
        if (classify(st) !== 'dir') {
            throw refuse('link');
        }
        return folder;
    }

    // Walks the existing directory levels below `base` one `lstat` at a time and
    // returns the deepest existing directory plus the segments still missing.
    // `read`: a missing level is `not-found`; `write`: `changed`; `create`
    // reports it for `makeLevels`.
    async function walkExisting(base, segments, mode) {
        let current = base;
        for (let index = 0; index < segments.length; index += 1) {
            const next = path.join(current, segments[index]);
            const st = await lstatOrNull(next);
            if (st === null) {
                if (mode !== 'create') {
                    throw refuse(mode === 'read' ? 'not-found' : 'changed');
                }
                return { dir: current, missing: segments.slice(index) };
            }
            const kind = classify(st);
            if (kind === 'file') {
                throw refuse(mode === 'read' ? 'not-found' : 'changed');
            }
            if (kind !== 'dir') {
                throw refuse('link');
            }
            current = next;
        }
        return { dir: current, missing: [] };
    }

    async function walkParents(base, segments, mode) {
        return (await walkExisting(base, segments, mode)).dir;
    }

    // Makes each missing level (`mkdir`, then `lstat` must show a directory).
    // `anchor` is the pre-existing directory whose entry list changed.
    async function makeLevels(anchor, missing) {
        let current = anchor;
        const made = [];
        for (const segment of missing) {
            const next = path.join(current, segment);
            try {
                await fsp.mkdir(next);
            } catch (error) {
                throw error?.code === 'EEXIST' ? refuse('changed') : error;
            }
            made.push(next);
            const st = await lstatOrNull(next);
            if (st === null || classify(st) !== 'dir') {
                throw refuse('changed');
            }
            current = next;
        }
        return { dir: current, made, anchor };
    }

    // The existing regular file `segments` names, proved by `lstat`, real path and name.
    async function resolveFile(base, segments, write, listings) {
        const parent = await walkParents(base, segments.slice(0, -1), write ? 'write' : 'read');
        const full = path.join(parent, segments[segments.length - 1]);
        const st = await lstatOrNull(full);
        if (st === null) {
            throw refuse(write ? 'changed' : 'not-found');
        }
        const kind = classify(st);
        if (kind === 'dir') {
            throw refuse('invalid');
        }
        if (kind !== 'file') {
            throw refuse('link');
        }
        await verifyReal(full, listings);
        return { full, st, parent };
    }

    // Opens without following a link and proves the handle is the walked file.
    async function openVerified(full, walked) {
        const handle = await fsp.open(full, READ_FLAGS);
        try {
            const st = await handle.stat({ bigint: true });
            if (!st.isFile()) {
                throw refuse('invalid');
            }
            if (!sameIdentity(walked, st)) {
                throw refuse('changed');
            }
            return { handle, st };
        } catch (error) {
            await closeQuiet(handle);
            throw error;
        }
    }

    // sha256 of everything the handle holds; `limit` bounds the bytes read.
    async function digest(handle, limit, keep) {
        const hash = nodeCrypto.createHash('sha256');
        const chunks = [];
        const buffer = Buffer.alloc(CHUNK);
        let size = 0;
        for (;;) {
            const { bytesRead } = await handle.read(buffer, 0, CHUNK, null);
            if (bytesRead === 0) {
                break;
            }
            size += bytesRead;
            if (size > limit) {
                throw refuse('too-large');
            }
            hash.update(buffer.subarray(0, bytesRead));
            if (keep) {
                chunks.push(Buffer.from(buffer.subarray(0, bytesRead)));
            }
        }
        return { hash: hash.digest('hex'), size, bytes: keep ? Buffer.concat(chunks) : null };
    }

    // A fresh walk, open and hash of `full`; anything but `expected` is `changed`.
    async function verifyHash(full, expected) {
        const st = await lstatOrNull(full);
        if (st === null) {
            throw refuse('changed');
        }
        const kind = classify(st);
        if (kind !== 'file') {
            throw refuse(kind === 'dir' ? 'changed' : 'link');
        }
        const opened = await openVerified(full, st);
        let found;
        try {
            found = await digest(opened.handle, Infinity, false);
        } finally {
            await closeQuiet(opened.handle);
        }
        if (found.hash !== expected) {
            throw refuse('changed');
        }
    }

    // ---- durability ----

    // Never throws: a directory that cannot be opened or synced is `false`.
    async function syncDir(full) {
        let handle = null;
        try {
            handle = await fsp.open(full, 'r');
            await handle.sync();
            return true;
        } catch {
            return false;
        } finally {
            if (handle !== null) {
                await closeQuiet(handle);
            }
        }
    }

    // Everything after the commit rename runs here, each step guarded on its
    // own: a failing step can only set `flushed:false`, never skip the steps
    // after it, and a failed tally update drops the tally so the next cap check
    // counts again.
    async function afterCommit(id, update, dirs) {
        let flushed = true;
        try {
            update();
        } catch (error) {
            log(`Workspace tally update failed: ${error?.message ?? error}`);
            tallies.delete(id);
            flushed = false;
        }
        for (const dir of new Set(dirs)) {
            try {
                flushed = (await syncDir(dir)) && flushed;
            } catch (error) {
                log(`Workspace directory sync failed: ${error?.message ?? error}`);
                flushed = false;
            }
        }
        return flushed;
    }

    // Every directory whose entry list a create or move made changed: the
    // pre-existing ancestor and each level made below it, else the parent.
    function syncSet(walked) {
        return walked.made.length > 0 ? [walked.anchor, ...walked.made] : [walked.dir];
    }

    // Creates the temp beside the target, proves where it really is, writes,
    // sets the exact mode and syncs. A failure after it exists removes it; a
    // name that already existed is `io` and is never removed.
    async function stage(parent, tmp, body, openMode, exactMode) {
        const tmpFull = path.join(parent, tmp);
        if ((await lstatOrNull(tmpFull)) !== null) throw refuse('io');
        let handle = await fsp.open(tmpFull, CREATE_FLAGS, openMode);
        let mine = false;
        try {
            if ((await fsp.realpath(tmpFull)) !== path.join(parent, tmp)) throw refuse('changed');
            mine = true;
            let offset = 0;
            while (offset < body.length) {
                const { bytesWritten } = await handle.write(body, offset, body.length - offset, null);
                offset += bytesWritten;
            }
            if (exactMode !== null && !win32) {
                await handle.chmod(exactMode);
            }
            await handle.sync();
            const closing = handle;
            handle = null;
            await closing.close();
        } catch (error) {
            if (handle !== null) {
                await closeQuiet(handle);
            }
            if (mine) await unlinkQuiet(tmpFull);
            throw error;
        }
        return tmpFull;
    }

    // ---- caps ----

    async function recount(id) {
        const total = { files: 0, bytes: 0 };
        const pending = [path.join(realRoot, id)];
        while (pending.length > 0) {
            const dir = pending.pop();
            let dirents;
            try {
                dirents = await entriesOf(dir);
            } catch (error) {
                if (error?.code === 'ENOENT' && dir !== path.join(realRoot, id)) {
                    continue;
                }
                throw error?.code === 'ENOENT' ? refuse('root-missing') : error;
            }
            for (const dirent of dirents) {
                const full = path.join(dir, dirent.name);
                const st = await lstatOrNull(full);
                // Where no lstat resolves the name, only a typed entry can be a directory.
                if (isWriteTemp(dirent.name) && !(st === null ? dirent.isDirectory?.() : st.isDirectory())) {
                    continue;
                }
                if (st === null) {
                    // A name no lstat can resolve (not valid text) is counted by its
                    // dirent type with size 0; a name that resolves counts its bytes.
                    if (isLossy(dirent.name)) {
                        if (dirent.isFile()) {
                            total.files += 1;
                        } else if (dirent.isDirectory()) {
                            pending.push(full);
                        }
                    }
                    continue;
                }
                if (st.isDirectory()) {
                    pending.push(full);
                } else if (st.isFile()) {
                    total.files += 1;
                    total.bytes += Number(st.size);
                }
            }
        }
        return total;
    }

    async function tallyOf(id) {
        let tally = tallies.get(id);
        if (tally === undefined) {
            tally = await recount(id);
            tallies.set(id, tally);
        }
        return tally;
    }

    // Refuses only an operation that grows a dimension past its cap, and only
    // after one fresh count (which also sees host-added files) still says so.
    async function checkCap(id, dFiles, dBytes) {
        let tally = await tallyOf(id);
        const over = (t) => (dFiles > 0 && t.files + dFiles > caps.maxFiles) || (dBytes > 0 && t.bytes + dBytes > caps.maxBytes);
        if (!over(tally)) {
            return;
        }
        tally = await recount(id);
        tallies.set(id, tally);
        if (over(tally)) {
            throw refuse('workspace-full');
        }
    }

    function adjustTally(id, dFiles, dBytes) {
        const tally = tallies.get(id);
        if (tally === undefined) {
            return;
        }
        if (tally.files + dFiles < 0 || tally.bytes + dBytes < 0) {
            // The tally missed files the host added; the next check counts again.
            tallies.delete(id);
            return;
        }
        tally.files += dFiles;
        tally.bytes += dBytes;
    }

    // ---- reads ----

    function listEntryOf(dirent) {
        if (dirent.isDirectory()) {
            return { name: dirent.name, kind: 'dir', size: 0, unaddressable: true };
        }
        if (dirent.isFile()) {
            return { name: dirent.name, kind: 'file', size: 0, unaddressable: true };
        }
        if (dirent.isSymbolicLink()) {
            return { name: dirent.name, kind: 'file', size: 0, link: true, unaddressable: true };
        }
        return null;
    }

    // Names only, because a typed listing can itself start one `lstat` per entry
    // past the gate. Types are asked for only where a lossy name needs them.
    async function entriesOf(dir) {
        const names = await fsp.readdir(dir);
        return names.some(isLossy) ? fsp.readdir(dir, { withFileTypes: true }) : names.map((name) => ({ name }));
    }

    async function sortedDirents(dir) {
        const dirents = await entriesOf(dir);
        return dirents.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    }

    async function listTask(id, segments, cap) {
        const base = await workspaceDir(id);
        const dir = await walkParents(base, segments, 'read');
        await verifyReal(dir);
        const entries = [];
        let truncated = false;
        for (const dirent of await sortedDirents(dir)) {
            const name = dirent.name;
            if (isWriteTemp(name)) {
                continue;
            }
            let entry;
            const st = name.isWellFormed() ? await lstatOrNull(path.join(dir, name)) : null;
            if (st === null && isLossy(name)) {
                entry = listEntryOf(dirent);
            } else {
                const kind = st === null ? 'other' : classify(st);
                if (kind === 'file') {
                    entry = { name, kind: 'file', size: Number(st.size) };
                    if (entry.size > LIMITS.LARGE) {
                        entry.large = true;
                    }
                } else if (kind === 'dir') {
                    entry = { name, kind: 'dir', size: 0 };
                } else if (kind === 'link') {
                    entry = { name, kind: 'file', size: 0, link: true };
                } else {
                    entry = null;
                }
                if (entry !== null && !validSegment(name)) {
                    entry.unaddressable = true;
                }
            }
            if (entry === null) {
                continue;
            }
            if (entries.length >= cap) {
                truncated = true;
                break;
            }
            entries.push(entry);
        }
        return { ok: true, entries, truncated };
    }

    async function visit(dir, parts, state) {
        let dirents;
        try {
            dirents = await sortedDirents(dir);
        } catch (error) {
            if (error?.code === 'ENOENT') {
                return;
            }
            throw error;
        }
        for (const dirent of dirents) {
            if (state.truncated) {
                return;
            }
            if (now() >= state.deadline) {
                state.truncated = true;
                return;
            }
            const name = dirent.name;
            if (isWriteTemp(name) || !name.isWellFormed() || !validSegment(name)) {
                continue;
            }
            const here = path.join(dir, name);
            const st = await lstatOrNull(here);
            if (st === null) {
                continue;
            }
            const kind = classify(st);
            if (kind === 'file') {
                const size = Number(st.size);
                if (state.files.length >= state.limits.maxFiles || state.bytes + size > state.limits.maxBytes) {
                    state.truncated = true;
                    return;
                }
                state.bytes += size;
                const file = { rel: [...parts, name].join('/'), size };
                if (size > LIMITS.LARGE) {
                    file.large = true;
                }
                state.files.push(file);
            } else if (kind === 'dir') {
                const fold = name.toLowerCase();
                if (fold === '.git' || fold === 'node_modules' || parts.length + 1 >= LIMITS.DEPTH) {
                    continue;
                }
                let real;
                try {
                    real = await fsp.realpath(here);
                } catch (error) {
                    if (error?.code === 'ENOENT') {
                        continue;
                    }
                    throw error;
                }
                const code = checkReal(real, here);
                if (code !== null) {
                    throw refuse(code);
                }
                await visit(here, [...parts, name], state);
            }
        }
    }

    async function walkTask(id, segments, limits) {
        const base = await workspaceDir(id);
        const dir = await walkParents(base, segments, 'read');
        await verifyReal(dir);
        const state = { limits, deadline: now() + limits.ms, files: [], bytes: 0, truncated: false };
        await visit(dir, segments, state);
        return { ok: true, files: state.files, truncated: state.truncated };
    }

    async function hashTask(id, segments) {
        const base = await workspaceDir(id);
        const target = await resolveFile(base, segments, false);
        const opened = await openVerified(target.full, target.st);
        try {
            const found = await digest(opened.handle, Infinity, false);
            return {
                ok: true,
                hash: found.hash,
                size: found.size,
                mode: win32 ? null : Number(opened.st.mode & 0o777n),
            };
        } finally {
            await closeQuiet(opened.handle);
        }
    }

    // One entry of read-many: bytes, or `null` when the total ran out.
    async function readOne(base, segments, perFile, remaining, listings) {
        const target = await resolveFile(base, segments, false, listings);
        const opened = await openVerified(target.full, target.st);
        try {
            const size = Number(opened.st.size);
            if (size > perFile) {
                throw refuse('too-large');
            }
            if (size > remaining) {
                return null;
            }
            const found = await digest(opened.handle, perFile, true);
            return found.size > remaining ? null : found;
        } finally {
            await closeQuiet(opened.handle);
        }
    }

    async function readManyTask(id, rels, budget) {
        const base = await workspaceDir(id);
        const entries = [];
        const parts = [];
        const listings = new Map();
        let used = 0;
        let truncated = false;
        for (const rel of rels) {
            if (truncated) {
                entries.push({ rel, code: 'too-large' });
                continue;
            }
            try {
                const found = await readOne(base, parseRel(rel), budget.perFile, budget.total - used, listings);
                if (found === null) {
                    truncated = true;
                    entries.push({ rel, code: 'too-large' });
                } else {
                    entries.push({ rel, size: found.size, sha256: found.hash, offset: used, len: found.size });
                    parts.push(found.bytes);
                    used += found.size;
                }
            } catch (error) {
                const reply = failed(error, false);
                if (reply.code === 'root-missing') {
                    throw error;
                }
                entries.push({ rel, code: reply.code });
            }
        }
        const header = Buffer.from(JSON.stringify({ v: FRAME_VERSION, files: entries, truncated }), 'utf8');
        const length = Buffer.alloc(4);
        length.writeUInt32LE(header.length, 0);
        return { ok: true, frame: Buffer.concat([length, header, ...parts]) };
    }

    // ---- writes ----

    async function createTask(id, segments, tmp, body, mode) {
        const base = await workspaceDir(id);
        const existing = await walkExisting(base, segments.slice(0, -1), 'create');
        await verifyReal(existing.dir);
        if (existing.missing.length === 0) {
            if ((await lstatOrNull(path.join(existing.dir, segments[segments.length - 1]))) !== null) {
                throw refuse('changed');
            }
        }
        await checkCap(id, 1, body.length);
        const walked = await makeLevels(existing.dir, existing.missing);
        await verifyReal(walked.dir);
        const target = path.join(walked.dir, segments[segments.length - 1]);
        const tmpFull = await stage(walked.dir, tmp, body, mode ?? 0o666, mode);
        try {
            await requireAbsent(target);
            await renameTo(tmpFull, target);
        } catch (error) {
            await unlinkQuiet(tmpFull);
            throw error;
        }
        const flushed = await afterCommit(id, () => adjustTally(id, 1, body.length), syncSet(walked));
        return { ok: true, flushed };
    }

    // The target precheck of replace and delete: a file without owner write is
    // `read-only`.
    async function writableTarget(base, segments) {
        const target = await resolveFile(base, segments, true);
        if ((target.st.mode & 0o200n) === 0n) {
            throw refuse('read-only');
        }
        return target;
    }

    async function replaceTask(id, segments, tmp, body, expected) {
        const base = await workspaceDir(id);
        const existing = await writableTarget(base, segments);
        const growth = body.length - Number(existing.st.size);
        await checkCap(id, 0, growth);
        const exact = win32 ? null : Number(existing.st.mode & 0o777n);
        const tmpFull = await stage(existing.parent, tmp, body, exact ?? 0o666, exact);
        try {
            await verifyHash(existing.full, expected);
            await renameTo(tmpFull, existing.full);
        } catch (error) {
            await unlinkQuiet(tmpFull);
            throw error;
        }
        const flushed = await afterCommit(id, () => adjustTally(id, 0, growth), [existing.parent]);
        return { ok: true, flushed };
    }

    async function moveTask(id, from, to, expected) {
        const base = await workspaceDir(id);
        const source = await resolveFile(base, from, true);
        const destParent = await walkExisting(base, to.slice(0, -1), 'create');
        await verifyReal(destParent.dir);
        const walked = await makeLevels(destParent.dir, destParent.missing);
        await verifyReal(walked.dir);
        const destination = path.join(walked.dir, to[to.length - 1]);
        await requireAbsent(destination);
        await verifyHash(source.full, expected);
        await renameTo(source.full, destination);
        const flushed = await afterCommit(id, () => {}, [source.parent, ...syncSet(walked)]);
        return { ok: true, flushed };
    }

    async function deleteTask(id, segments, expected) {
        const base = await workspaceDir(id);
        const existing = await writableTarget(base, segments);
        await verifyHash(existing.full, expected);
        await fsp.unlink(existing.full);
        const flushed = await afterCommit(id, () => adjustTally(id, -1, -Number(existing.st.size)), [existing.parent]);
        return { ok: true, flushed };
    }

    async function removeTempTask(id, segments, tmp) {
        const gone = { ok: true, removed: false, flushed: true };
        const base = await workspaceDir(id);
        let dir;
        try {
            dir = await walkParents(base, segments, 'read');
        } catch (error) {
            if (error instanceof Refusal && error.code === 'not-found') {
                return gone;
            }
            throw error;
        }
        const full = path.join(dir, tmp);
        const st = await lstatOrNull(full);
        if (st === null) {
            return gone;
        }
        const kind = classify(st);
        if (kind === 'dir') {
            throw refuse('invalid');
        }
        if (kind !== 'file') {
            throw refuse('link');
        }
        await verifyReal(dir);
        try {
            await fsp.unlink(full);
        } catch (error) {
            if (error?.code === 'ENOENT') {
                return gone;
            }
            throw error;
        }
        const flushed = await afterCommit(id, () => {}, [dir]);
        return { ok: true, removed: true, flushed };
    }

    // ---- workspace folder lifecycle ----

    // Removes a path without following a link: a link or file is unlinked, a
    // directory emptied and removed.
    async function removeTree(full) {
        const st = await fsp.lstat(full, { bigint: true });
        if (st.isDirectory()) {
            for (const name of await fsp.readdir(full)) {
                await removeTree(path.join(full, name));
            }
            await fsp.rmdir(full);
        } else {
            await fsp.unlink(full);
        }
    }

    async function ensureFolderTask(id) {
        const folder = path.join(realRoot, id);
        try {
            await fsp.mkdir(folder);
            return { ok: true, created: true };
        } catch (error) {
            if (error?.code === 'ENOENT') {
                throw refuse('root-missing');
            }
            if (error?.code !== 'EEXIST') {
                throw error;
            }
        }
        const st = await lstatOrNull(folder);
        if (st === null) {
            throw refuse('changed');
        }
        if (classify(st) !== 'dir') {
            throw refuse('link');
        }
        return { ok: true, created: false };
    }

    async function usageTask(id) {
        const tally = await tallyOf(id);
        return { ok: true, files: tally.files, bytes: tally.bytes };
    }

    // Renames the folder out of the way, so nothing reads it while it is
    // emptied; the emptying itself runs after the reply (`cleanup`), and the
    // next start's sweep finishes it if it is interrupted.
    async function trashWorkspace(id) {
        const folder = path.join(realRoot, id);
        if ((await lstatOrNull(folder)) === null) {
            return { ok: true, folder: 'absent', cleanup: Promise.resolve() };
        }
        const trash = path.join(realRoot, `.trash-${id}-${toHex(randomBytes(8))}`);
        await renameTo(folder, trash);
        tallies.delete(id);
        const cleanup = removeTree(trash).catch((error) => {
            log(`Workspace trash cleanup failed: ${error?.message ?? error}`);
        });
        return { ok: true, folder: 'removed', cleanup };
    }

    // ---- root scan and start sweep ----

    async function scanRoot() {
        const folders = [];
        const unknown = [];
        for (const dirent of await sortedDirents(realRoot)) {
            const name = dirent.name;
            if (matches(TRASH_RE, name)) {
                continue;
            }
            const full = path.join(realRoot, name);
            let kind;
            try {
                const st = await orBlocked(full, lstatOrNull(full));
                if (st === null) {
                    continue;
                }
                kind = classify(st);
            } catch (error) {
                if (!(error instanceof Refusal)) {
                    throw error;
                }
                // A folder that does not answer is listed, not treated as missing.
                kind = 'dir';
            }
            if (isWorkspaceId(name) && kind === 'dir') {
                folders.push(name);
            } else {
                unknown.push(name);
            }
        }
        return { ok: true, folders, unknown };
    }

    // A blocked folder ends the whole walk of that folder with its refusal.
    async function sweepTemps(dir, counts) {
        for (const name of await orBlocked(dir, fsp.readdir(dir))) {
            const full = path.join(dir, name);
            try {
                const st = await orBlocked(full, lstatOrNull(full));
                if (st === null) {
                    continue;
                }
                if (st.isDirectory()) {
                    await sweepTemps(full, counts);
                } else if (st.isFile() && matches(TEMP_RE, name)) {
                    await orBlocked(full, fsp.unlink(full));
                    counts.temps += 1;
                }
            } catch (error) {
                if (error instanceof Refusal) {
                    throw error;
                }
                log(`Workspace sweep skipped ${name}: ${error?.message ?? error}`);
            }
        }
    }

    // Finishes interrupted trash removals and removes leftover write temps.
    // Only the full shapes are touched, only real directories are entered, and
    // nothing else at the root is.
    async function sweepAtStart() {
        const counts = { trash: 0, temps: 0 };
        for (const name of await orBlocked(realRoot, fsp.readdir(realRoot))) {
            const full = path.join(realRoot, name);
            try {
                const st = await orBlocked(full, lstatOrNull(full));
                if (st === null || !st.isDirectory()) {
                    continue;
                }
                if (matches(TRASH_RE, name)) {
                    await orBlocked(full, removeTree(full));
                    counts.trash += 1;
                } else if (isWorkspaceId(name)) {
                    await sweepTemps(full, counts);
                }
            } catch (error) {
                log(`Workspace sweep skipped ${name}: ${error?.message ?? error}`);
            }
        }
        return { ok: true, trash: counts.trash, temps: counts.temps };
    }

    // ---- public methods ----

    return {
        check: guarded(async (id) => {
            requireId(id);
            return enqueue(id, true, async () => {
                await workspaceDir(id);
                return { ok: true };
            }, false);
        }, false),

        list: guarded(async (id, dir, cap) => {
            requireId(id);
            const segments = parseDir(dir);
            if (!Number.isInteger(cap)) {
                throw refuse('invalid');
            }
            const bounded = Math.max(1, Math.min(cap, LIMITS.LIST_CAP));
            return enqueue(id, true, () => listTask(id, segments, bounded), false);
        }, false),

        walk: guarded(async (id, prefix, request) => {
            requireId(id);
            const segments = parseDir(prefix);
            if (!isPlainObject(request)) {
                throw refuse('invalid');
            }
            const limits = {
                maxFiles: clampCount(request.maxFiles, LIMITS.WALK_FILES),
                maxBytes: clampCount(request.maxBytes, LIMITS.WALK_BYTES),
                ms: clampCount(request.ms, LIMITS.WALK_MS),
            };
            return enqueue(id, true, () => walkTask(id, segments, limits), false);
        }, false),

        hash: guarded(async (id, rel) => {
            requireId(id);
            const segments = parseRel(rel);
            return enqueue(id, true, () => hashTask(id, segments), false);
        }, false),

        readMany: guarded(async (id, rels, request) => {
            requireId(id);
            if (!Array.isArray(rels) || rels.length > LIMITS.MAX_RELS || !rels.every((rel) => typeof rel === 'string')) {
                throw refuse('invalid');
            }
            if (!isPlainObject(request)) {
                throw refuse('invalid');
            }
            const budget = {
                perFile: clampCount(request.perFile, LIMITS.PER_FILE_MAX),
                total: clampCount(request.total, LIMITS.TOTAL_MAX),
            };
            return enqueue(id, true, () => readManyTask(id, rels, budget), false);
        }, false),

        write: guarded(async (id, args, body) => {
            requireId(id);
            if (!isPlainObject(args)) {
                throw refuse('invalid');
            }
            const create = args.expectPreHash === 'absent';
            if (!create) {
                requireHash(args.expectPreHash);
            }
            let mode = null;
            if (args.mode !== undefined) {
                if (!create || !Number.isInteger(args.mode) || args.mode < 0 || args.mode > 0o777) {
                    throw refuse('invalid');
                }
                mode = args.mode;
            }
            requireTemp(args.tmp);
            const segments = fileSegments(args.rel);
            requireBytes(body);
            if (create) {
                return enqueue(id, true, () => createTask(id, segments, args.tmp, body, mode), true);
            }
            return enqueue(id, true, () => replaceTask(id, segments, args.tmp, body, args.expectPreHash), true);
        }, true),

        move: guarded(async (id, change) => {
            requireId(id);
            if (!isPlainObject(change)) {
                throw refuse('invalid');
            }
            requireHash(change.expectPreHash);
            checkToken(change.token);
            const from = fileSegments(change.from);
            const to = fileSegments(change.to);
            if (change.from === change.to) {
                throw refuse('invalid');
            }
            return enqueue(id, true, () => moveTask(id, from, to, change.expectPreHash), true);
        }, true),

        delete: guarded(async (id, removal) => {
            requireId(id);
            if (!isPlainObject(removal)) {
                throw refuse('invalid');
            }
            requireHash(removal.expectPreHash);
            checkToken(removal.token);
            const segments = fileSegments(removal.rel);
            return enqueue(id, true, () => deleteTask(id, segments, removal.expectPreHash), true);
        }, true),

        removeTemp: guarded(async (id, temp) => {
            requireId(id);
            if (!isPlainObject(temp)) {
                throw refuse('invalid');
            }
            checkToken(temp.token);
            requireTemp(temp.tmp);
            const segments = parseDir(temp.dir);
            return enqueue(id, true, () => removeTempTask(id, segments, temp.tmp), true);
        }, true),

        ensureFolder: guarded(async (id) => {
            requireId(id);
            return orBlocked(folderOf(id), enqueue(id, false, () => ensureFolderTask(id), true));
        }, true),

        usage: guarded(async (id) => {
            requireId(id);
            return orBlocked(folderOf(id), enqueue(id, false, () => usageTask(id), false));
        }, false),

        removeWorkspace: guarded(async (id) => {
            requireId(id);
            return enqueue(id, false, () => trashWorkspace(id), true);
        }, true),

        scanRoot: guarded(scanRoot, false),
        sweepAtStart: guarded(sweepAtStart, false),
    };
}

module.exports = { createWorkspaceEngine, isWorkspaceId, parseWriteArgs, CODES, LIMITS };
