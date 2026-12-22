// The Node workspace root check and the workspace switch file.
//
// `checkWorkspaceRoot` decides, on resolved real paths, whether a directory may
// hold the assistant workspaces: never the save directory, the served `dist`
// directory or the server code, nor a place inside or above them (the one
// exception is `<save>/__workspaces`). `prepareWorkspaceRoot` runs that check
// around the creation of the root and a write probe. `createWorkspaceState`
// owns `save/__workspace-state.json`:
// `{"v":1,"on":{<uuid>:{at,epoch,...}},...unknown members}`.
//
// Memory changes only after the state file's rename returned, so an answer
// never runs ahead of the disk. A file this build cannot read whole is
// `unreadable` and is kept as it is: only an I/O error, a newer version or a
// damaged file lands there, and nothing is ever written over it. No function
// the module-load wiring calls throws. Every filesystem call goes through an
// injected seam.
'use strict';

const nodePath = require('path');
const nodeCrypto = require('crypto');

const STATE_NAME = '__workspace-state.json';
const STATE_LIMIT_BYTES = 4 * 1024 * 1024;
const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const EPOCH_RE = /^[0-9a-f]{32}$/;
const TEMP_RE = /^__workspace-state\.json\.tmp-[0-9a-f]{16}$/;
// The directory cannot be opened or synced on this platform; the rename still
// committed the write.
const DIR_SYNC_UNSUPPORTED = ['EISDIR', 'EPERM', 'EINVAL'];

function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function noop() {}

function causeOf(error) {
    return error?.code ?? error?.message ?? String(error);
}

// A log sink that never throws.
function safeLog(log) {
    return (line) => {
        try {
            log(line);
        } catch {
            // Logging is best effort.
        }
    };
}

// ---- root check ----

// The real path of `target`. A missing path resolves through its nearest
// existing parent; a dangling link and every other error refuse (throw).
function resolveReal(target, { realpath, lstat, path }) {
    try {
        return realpath(target);
    } catch (error) {
        if (error?.code !== 'ENOENT') {
            throw error;
        }
    }
    let entry = true;
    try {
        lstat(target);
    } catch (error) {
        if (error?.code !== 'ENOENT') {
            throw error;
        }
        entry = false;
    }
    if (entry) {
        const dangling = new Error(`${target} is a link to a missing place`);
        dangling.code = 'DANGLING';
        throw dangling;
    }
    const parent = path.dirname(target);
    if (parent === target) {
        const missing = new Error(`${target} does not exist`);
        missing.code = 'ENOENT';
        throw missing;
    }
    return path.join(resolveReal(parent, { realpath, lstat, path }), path.basename(target));
}

const PLACE_NAMES = { save: 'the save directory', dist: 'the served dist directory', code: 'the server code directory' };

function checkWorkspaceRoot({ root, savePath, distPath, codeDir, platform, path, realpath, lstat }) {
    try {
        const seams = { realpath, lstat, path };
        const fold = platform === 'win32' || platform === 'darwin';
        const normalize = (value) => {
            let text = path.normalize(value);
            const top = path.parse(text).root;
            while (text !== top && text.length > 1 && (text.endsWith(path.sep) || text.endsWith('/'))) {
                text = text.slice(0, -1);
            }
            return fold ? text.toLowerCase() : text;
        };
        const inside = (a, b) => a !== b && a.startsWith(b.endsWith(path.sep) ? b : b + path.sep);
        const R = normalize(resolveReal(root, seams));
        const S = normalize(resolveReal(savePath, seams));
        const D = normalize(resolveReal(distPath, seams));
        const C = normalize(resolveReal(codeDir, seams));
        if (R === S || inside(R, S)) {
            if (R === normalize(path.join(S, '__workspaces'))) {
                return { ok: true };
            }
            return { ok: false, rule: 'inside-save', cause: 'the root is the save directory or lies inside it' };
        }
        for (const [rule, place] of [['save', S], ['dist', D], ['code', C]]) {
            if (R === place || inside(R, place) || inside(place, R)) {
                return { ok: false, rule, cause: `the root is, contains or lies inside ${PLACE_NAMES[rule]}` };
            }
        }
        return { ok: true };
    } catch (error) {
        return { ok: false, rule: 'resolve', cause: causeOf(error) };
    }
}

// check, mkdir, one realpath, the check again on that value, then a write
// probe. A refusal logs one line and the server runs without the workspace.
function prepareWorkspaceRoot(options) {
    const { root, savePath, distPath, codeDir, platform, path, realpath, lstat, mkdirSync, openSync, closeSync, unlinkSync, randomBytes } = options;
    const log = safeLog(options.log ?? (() => {}));
    const refused = (rule, cause) => {
        log(`Workspace root refused (${rule}): ${cause}. Fix RISU_WORKSPACE_ROOT and restart the server; the server runs without the workspace.`);
        return { ok: false };
    };
    try {
        const seams = { savePath, distPath, codeDir, platform, path, realpath, lstat };
        const first = checkWorkspaceRoot({ root, ...seams });
        if (!first.ok) {
            return refused(first.rule, first.cause);
        }
        mkdirSync(root, { recursive: true });
        const realRoot = realpath(root);
        const again = checkWorkspaceRoot({ root: realRoot, ...seams });
        if (!again.ok) {
            return refused(again.rule, again.cause);
        }
        const probe = path.join(realRoot, `.rt-probe-${randomBytes(8).toString('hex')}`);
        const fd = openSync(probe, 'wx');
        try {
            closeSync(fd);
        } finally {
            unlinkSync(probe);
        }
        return { ok: true, realRoot };
    } catch (error) {
        return refused('resolve', causeOf(error));
    }
}

// ---- switch state ----

function copyMap(source) {
    const copy = {};
    for (const key of Object.keys(source)) {
        // defineProperty keeps a member named `__proto__` an own member.
        Object.defineProperty(copy, key, { value: source[key], enumerable: true, writable: true, configurable: true });
    }
    return copy;
}

function withMember(source, key, value) {
    const copy = copyMap(source);
    Object.defineProperty(copy, key, { value, enumerable: true, writable: true, configurable: true });
    return copy;
}

function withoutMember(source, key) {
    const copy = copyMap(source);
    delete copy[key];
    return copy;
}

function validEpoch(row) {
    return typeof row?.epoch === 'string' && EPOCH_RE.test(row.epoch);
}

// Junk first, then rows, then the unknown top-level members, built as text so a
// `__proto__` member survives and no key is written twice.
function encodeStateFile(rows, junk, extra) {
    const members = [];
    for (const map of [junk, rows]) {
        for (const key of Object.keys(map)) {
            members.push(`${JSON.stringify(key)}:${JSON.stringify(map[key])}`);
        }
    }
    let text = `{"v":1,"on":{${members.join(',')}}`;
    for (const key of Object.keys(extra)) {
        if (key === 'v' || key === 'on') {
            continue;
        }
        text += `,${JSON.stringify(key)}:${JSON.stringify(extra[key])}`;
    }
    return `${text}}`;
}

function createWorkspaceState(options) {
    const { fs, saveDir, path = nodePath, randomBytes = nodeCrypto.randomBytes, now = Date.now } = options;
    const log = safeLog(options.log ?? (() => {}));
    const file = path.join(saveDir, STATE_NAME);
    let mode = 'ok';
    let rows = {};
    let junk = {};
    let extra = {};
    let dirSyncWarned = false;
    let serial = Promise.resolve();

    const unreadableAnswer = () => ({ ok: false, status: 409, body: { ok: false, code: 'state-unreadable' } });
    const writeFailed = () => ({ ok: false, status: 500, body: { ok: false, code: 'workspace-state-write-failed' } });

    function goUnreadable(why) {
        mode = 'unreadable';
        rows = {};
        junk = {};
        extra = {};
        log(`Workspace state: ${STATE_NAME} cannot be read (${why}); it is kept as it is, every workspace stays off and switch changes are refused until it is fixed or removed.`);
    }

    function readFile() {
        let stats;
        try {
            stats = fs.statSync(file);
        } catch (error) {
            if (error?.code === 'ENOENT') {
                return;
            }
            goUnreadable(causeOf(error));
            return;
        }
        if (!stats.isFile()) {
            goUnreadable('not a regular file');
            return;
        }
        if (stats.size > STATE_LIMIT_BYTES) {
            goUnreadable('larger than 4 MiB');
            return;
        }
        let bytes;
        try {
            bytes = fs.readFileSync(file);
        } catch (error) {
            goUnreadable(causeOf(error));
            return;
        }
        if (bytes.length > STATE_LIMIT_BYTES) {
            goUnreadable('larger than 4 MiB');
            return;
        }
        let parsed;
        try {
            parsed = JSON.parse(bytes.toString('utf8'));
        } catch {
            goUnreadable('not valid JSON');
            return;
        }
        if (!isPlainObject(parsed) || parsed.v !== 1 || !isPlainObject(parsed.on)) {
            goUnreadable(isPlainObject(parsed) && parsed.v !== 1 ? 'another version' : 'unexpected shape');
            return;
        }
        for (const key of Object.keys(parsed.on)) {
            const value = parsed.on[key];
            if (ID_RE.test(key) && isPlainObject(value)) {
                Object.defineProperty(rows, key, { value: copyMap(value), enumerable: true, writable: true, configurable: true });
            } else {
                Object.defineProperty(junk, key, { value, enumerable: true, writable: true, configurable: true });
            }
        }
        for (const key of Object.keys(parsed)) {
            if (key !== 'v' && key !== 'on') {
                Object.defineProperty(extra, key, { value: parsed[key], enumerable: true, writable: true, configurable: true });
            }
        }
    }

    function sweepTemps() {
        try {
            for (const name of fs.readdirSync(saveDir)) {
                if (TEMP_RE.test(name)) {
                    fs.unlinkSync(path.join(saveDir, name));
                }
            }
        } catch (error) {
            log(`Workspace state: could not remove leftover temporary files (${causeOf(error)}).`);
        }
    }

    function syncDirectory() {
        let fd = null;
        try {
            fd = fs.openSync(saveDir, 'r');
            fs.fsyncSync(fd);
        } catch (error) {
            const code = error?.code;
            if (DIR_SYNC_UNSUPPORTED.includes(code)) {
                if (!dirSyncWarned) {
                    dirSyncWarned = true;
                    log(`Workspace state: the save directory cannot be synced on this platform (${code}); switch writes are committed at the rename.`);
                }
            } else {
                log(`Workspace state: could not sync the save directory (${causeOf(error)}); the switch is committed at the rename.`);
            }
        } finally {
            if (fd !== null) {
                try {
                    fs.closeSync(fd);
                } catch {
                    // Nothing to undo after the rename.
                }
            }
        }
    }

    // One write: temp, fsync, rename. Memory takes the new maps only after the
    // rename returned. Throws before it; nothing after it can.
    function commit(nextRows, nextJunk) {
        const buffer = Buffer.from(encodeStateFile(nextRows, nextJunk, extra), 'utf8');
        const tmp = path.join(saveDir, `${STATE_NAME}.tmp-${randomBytes(8).toString('hex')}`);
        let fd = null;
        try {
            fd = fs.openSync(tmp, 'wx', 0o600);
            let written = 0;
            while (written < buffer.length) {
                written += fs.writeSync(fd, buffer, written, buffer.length - written);
            }
            fs.fsyncSync(fd);
            const open = fd;
            fd = null;
            fs.closeSync(open);
            fs.renameSync(tmp, file);
        } catch (error) {
            if (fd !== null) {
                try {
                    fs.closeSync(fd);
                } catch {
                    // The write already failed.
                }
            }
            try {
                fs.unlinkSync(tmp);
            } catch {
                // The temp may never have been created.
            }
            throw error;
        }
        rows = nextRows;
        junk = nextJunk;
        syncDirectory();
    }

    function tryCommit(nextRows, nextJunk) {
        try {
            commit(nextRows, nextJunk);
            return null;
        } catch (error) {
            log(`Workspace state: the switch file could not be written (${causeOf(error)}).`);
            return writeFailed();
        }
    }

    function load() {
        try {
            readFile();
            sweepTemps();
            if (mode !== 'ok') {
                return;
            }
            const lacking = Object.keys(rows).filter((id) => !validEpoch(rows[id]));
            if (lacking.length === 0) {
                return;
            }
            let minted = rows;
            for (const id of lacking) {
                minted = withMember(minted, id, withMember(rows[id], 'epoch', randomBytes(16).toString('hex')));
            }
            try {
                commit(minted, junk);
            } catch (error) {
                log(`Workspace state: could not save the start-up epochs (${causeOf(error)}); those switches have no epoch until the next turn-on or restart.`);
            }
        } catch (error) {
            goUnreadable(causeOf(error));
        }
    }

    // One mutation at a time. A rejection answers 500 for that call only and
    // never stops the queue.
    function enqueue(task) {
        const run = serial.then(() => task());
        serial = run.then(noop, noop);
        return run.catch((error) => {
            log(`Workspace state: a switch change failed (${causeOf(error)}).`);
            return { ok: false, status: 500, body: { ok: false, code: 'workspace-io' } };
        });
    }

    const hasRow = (id) => Object.hasOwn(rows, id);

    return {
        load,
        isOn: (id) => mode === 'ok' && hasRow(id),
        bound() {
            if (mode !== 'ok') {
                return { on: [], epochs: {} };
            }
            const epochs = {};
            for (const id of Object.keys(rows)) {
                if (validEpoch(rows[id])) {
                    epochs[id] = rows[id].epoch;
                }
            }
            return { on: Object.keys(rows), epochs };
        },
        switchOn: (id, ensure) => enqueue(async () => {
            if (mode !== 'ok') {
                return unreadableAnswer();
            }
            const ensured = await ensure();
            if (ensured?.ok !== true) {
                return { ok: false, status: 409, body: { ok: false, code: ensured?.code ?? 'io' } };
            }
            const existing = hasRow(id) ? rows[id] : null;
            if (existing !== null && validEpoch(existing)) {
                return { ok: true };
            }
            let row = existing === null ? {} : copyMap(existing);
            row = withMember(row, 'at', existing?.at ?? now());
            row = withMember(row, 'epoch', randomBytes(16).toString('hex'));
            return tryCommit(withMember(rows, id, row), withoutMember(junk, id)) ?? { ok: true };
        }),
        switchOff: (id) => enqueue(async () => {
            if (mode !== 'ok') {
                return unreadableAnswer();
            }
            if (!hasRow(id)) {
                return { ok: true };
            }
            return tryCommit(withoutMember(rows, id), junk) ?? { ok: true };
        }),
        dropRow: (id) => enqueue(async () => {
            if (mode !== 'ok' || !hasRow(id)) {
                return { ok: true };
            }
            return tryCommit(withoutMember(rows, id), junk) ?? { ok: true };
        }),
        clearAll: () => enqueue(async () => {
            if (mode !== 'ok') {
                return unreadableAnswer();
            }
            const off = Object.keys(rows).length;
            if (off === 0 && Object.keys(junk).length === 0) {
                return { ok: true, off };
            }
            return tryCommit({}, {}) ?? { ok: true, off };
        }),
    };
}

module.exports = { STATE_NAME, checkWorkspaceRoot, prepareWorkspaceRoot, createWorkspaceState };
