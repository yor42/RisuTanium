// The server-owned schedule file, `save/__schedule-state.json`:
// `{"v":1,"rev":n,"doc":{...},...unknown members}`. One writer at a time (the
// lease holder), compare-and-set on `rev`, and every write one synchronous JS
// turn, so a request, a lease tick and a signal handler never interleave
// inside it. Nothing here is asynchronous and `put` and `read` never return a
// thenable.
//
// A file this build cannot read whole is `unreadable` and is kept; a
// filesystem error is never mistaken for it, because only a restore may
// replace an unreadable file and an error must not let that happen.
'use strict';

const path = require('path');
const crypto = require('crypto');

const STATE_NAME = '__schedule-state.json';
const STATE_LIMIT_BYTES = 4 * 1024 * 1024;
const SWEEP_PATTERN = /^__schedule(?:-state\.json|\.lock)\.tmp-[0-9a-f]{16}$/;
const WRITE_ID_PATTERN = /^[0-9a-f]{32}$/;
const WRITE_ID_CAP = 64;
const KINDS = ['change', 'notice', 'restore-clear'];
// The directory cannot be opened or synced on this platform; the rename still
// happened, so the answer says only that the flush is unconfirmed.
const DIR_SYNC_UNSUPPORTED = ['EISDIR', 'EPERM', 'EINVAL'];

class StateIoError extends Error {
    constructor(code, message) {
        super(message ?? code);
        this.name = 'StateIoError';
        this.code = code;
    }
}

function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// Members after `doc` keep their order; an unknown member survives every write.
function encodeStateFile({ rev, doc, extra }) {
    let text = `{"v":1,"rev":${JSON.stringify(rev)},"doc":${JSON.stringify(doc)}`;
    for (const key of Object.keys(extra ?? {})) {
        if (key === 'v' || key === 'rev' || key === 'doc') {
            continue;
        }
        text += `,${JSON.stringify(key)}:${JSON.stringify(extra[key])}`;
    }
    return `${text}}`;
}

// Classifies the file: `absent`, `unreadable` (kept as it is) or `ok`. A
// filesystem error throws StateIoError instead, and is never `unreadable`.
function decodeStateFile(fs, filePath, limitBytes) {
    let stats;
    try {
        stats = fs.statSync(filePath);
    } catch (error) {
        if (error?.code === 'ENOENT') {
            return { mode: 'absent', rev: 0, doc: null, extra: {} };
        }
        throw new StateIoError(error?.code ?? 'EIO', `Could not stat the schedule file: ${error?.message ?? error}`);
    }
    if (!stats.isFile()) {
        throw new StateIoError('ENOTFILE', 'The schedule file is not a regular file.');
    }
    if (stats.size > limitBytes) {
        return { mode: 'unreadable', rev: 0, doc: null, extra: {} };
    }
    let bytes;
    try {
        bytes = fs.readFileSync(filePath);
    } catch (error) {
        throw new StateIoError(error?.code ?? 'EIO', `Could not read the schedule file: ${error?.message ?? error}`);
    }
    if (bytes.length > limitBytes) {
        return { mode: 'unreadable', rev: 0, doc: null, extra: {} };
    }
    let parsed;
    try {
        parsed = JSON.parse(bytes.toString('utf8'));
    } catch {
        return { mode: 'unreadable', rev: 0, doc: null, extra: {} };
    }
    if (!isPlainObject(parsed) || parsed.v !== 1 || !Number.isSafeInteger(parsed.rev) || parsed.rev < 1 || !isPlainObject(parsed.doc)) {
        return { mode: 'unreadable', rev: 0, doc: null, extra: {} };
    }
    const extra = {};
    for (const key of Object.keys(parsed)) {
        if (key !== 'v' && key !== 'rev' && key !== 'doc') {
            // defineProperty keeps a member named `__proto__` an own member.
            Object.defineProperty(extra, key, { value: parsed[key], enumerable: true, writable: true, configurable: true });
        }
    }
    return { mode: 'ok', rev: parsed.rev, doc: parsed.doc, extra };
}

// The doc's restore generation as the outbox reads it: a safe integer of at
// least 0, otherwise 0 (an absent or unreadable doc gives 0).
function restoreGenOf(doc) {
    const value = isPlainObject(doc) ? doc.restoreGen : undefined;
    return Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

// The server-owned wrapper member that renews on every restore clear; a build
// that does not know it copies it as an unknown member.
function outboxEpochOf(extra) {
    const value = isPlainObject(extra) ? extra.outboxEpoch : undefined;
    return typeof value === 'string' ? value : '';
}

function badRequest(error) {
    return { status: 400, body: { error, code: 'schedule-bad-request' } };
}

function parsePutBody(body) {
    if (!isPlainObject(body)) {
        return badRequest('The request body must be a JSON object.');
    }
    const { kind, ifRev, writeId, doc, replaceUnreadable } = body;
    if (!KINDS.includes(kind)) {
        return badRequest('kind must be change, notice or restore-clear.');
    }
    if (!Number.isSafeInteger(ifRev) || ifRev < 0) {
        return badRequest('ifRev must be a non-negative integer.');
    }
    if (typeof writeId !== 'string' || !WRITE_ID_PATTERN.test(writeId)) {
        return badRequest('writeId must be 32 lowercase hex characters.');
    }
    if (!isPlainObject(doc)) {
        return badRequest('doc must be a JSON object.');
    }
    if (replaceUnreadable !== undefined && !(replaceUnreadable === true && kind === 'restore-clear')) {
        return badRequest('replaceUnreadable is allowed only as true on a restore-clear.');
    }
    return { ok: true, value: { kind, ifRev, writeId, doc, replaceUnreadable: replaceUnreadable === true } };
}

function parseReadQuery(query) {
    const source = isPlainObject(query) ? query : {};
    let since;
    if (source.since !== undefined) {
        if (typeof source.since !== 'string' || !/^\d+$/.test(source.since) || !Number.isSafeInteger(Number(source.since))) {
            return badRequest('since must be a non-negative integer.');
        }
        since = Number(source.since);
    }
    let writeId;
    if (source.writeId !== undefined) {
        if (typeof source.writeId !== 'string' || !WRITE_ID_PATTERN.test(source.writeId)) {
            return badRequest('writeId must be 32 lowercase hex characters.');
        }
        writeId = source.writeId;
    }
    return { ok: true, value: { since, writeId } };
}

function writeAll(fs, fd, buffer) {
    let offset = 0;
    while (offset < buffer.length) {
        offset += fs.writeSync(fd, buffer, offset, buffer.length - offset);
    }
}

function describeError(error) {
    return error?.code ?? error?.message ?? String(error);
}

function createScheduleState({ fs, saveDir, lease, limitBytes = STATE_LIMIT_BYTES, log = () => {}, randomBytes = crypto.randomBytes }) {
    const filePath = path.join(saveDir, STATE_NAME);
    // `loaded` marks the memory below as valid for the current holdership; every
    // way holdership can have been disturbed clears it.
    const memory = {
        loaded: false,
        mode: 'absent',
        rev: 0,
        doc: null,
        extra: {},
        maxSeenRev: 0,
        writeIds: new Map(),
        warnedNoDirSync: false,
        loadGeneration: 0,
        acquisitions: 0,
    };
    const loggedCodes = new Set();

    function decodeDisk() {
        return decodeStateFile(fs, filePath, limitBytes);
    }

    function logOnce(code, message) {
        if (!loggedCodes.has(code)) {
            loggedCodes.add(code);
            log(message);
        }
    }

    function loadSync() {
        memory.loadGeneration += 1;
        try {
            const decoded = decodeDisk();
            memory.mode = decoded.mode;
            memory.maxSeenRev = Math.max(memory.maxSeenRev, decoded.rev);
            // Without a readable file the rev stays the highest this process has
            // seen, so a rev never repeats and `?since` stays sound.
            memory.rev = decoded.mode === 'ok' ? decoded.rev : memory.maxSeenRev;
            memory.doc = decoded.doc;
            memory.extra = decoded.extra;
            memory.loaded = true;
        } catch (error) {
            memory.loaded = false;
            logOnce(describeError(error), `Could not load the schedule file: ${describeError(error)}`);
        }
    }

    // Only a holder removes temps: a contender could otherwise delete a live
    // holder's temp between its write and its rename.
    function sweepTemps() {
        let names;
        try {
            names = fs.readdirSync(saveDir);
        } catch (error) {
            log(`Could not list the save directory to sweep schedule temps: ${describeError(error)}`);
            return;
        }
        for (const name of names) {
            if (!SWEEP_PATTERN.test(name)) {
                continue;
            }
            try {
                fs.unlinkSync(path.join(saveDir, name));
            } catch (error) {
                log(`Could not remove the leftover ${name}: ${describeError(error)}`);
            }
        }
    }

    lease.setCallbacks({
        onAcquired() {
            memory.acquisitions += 1;
            memory.loaded = false;
            loadSync();
            sweepTemps();
        },
        onRegained() {
            loadSync();
        },
        onLost() {
            memory.loaded = false;
        },
    });

    function memoryValid() {
        return lease.isHolder() && memory.loaded;
    }

    function ioFailure(error) {
        return { status: 500, body: { error: `The schedule file could not be read: ${describeError(error)}`, code: 'schedule-io' } };
    }

    // The current view: memory for a valid holder, the disk otherwise. Off the
    // holder an absent or unreadable file reports rev 0.
    function view() {
        if (memoryValid()) {
            return { mode: memory.mode, rev: memory.rev, doc: memory.doc };
        }
        const decoded = decodeDisk();
        return { mode: decoded.mode, rev: decoded.mode === 'ok' ? decoded.rev : 0, doc: decoded.doc };
    }

    // What the outbox needs of the doc: its mode, restore generation and
    // epoch. Memory for a valid holder, the disk otherwise; throws
    // StateIoError like `view`.
    function outboxView() {
        if (memoryValid()) {
            return { mode: memory.mode, g: restoreGenOf(memory.doc), epoch: outboxEpochOf(memory.extra) };
        }
        const decoded = decodeDisk();
        return { mode: decoded.mode, g: restoreGenOf(decoded.doc), epoch: outboxEpochOf(decoded.extra) };
    }

    function read({ since, writeId } = {}) {
        try {
            if (writeId !== undefined) {
                const applied = memory.writeIds.has(writeId);
                if (applied) {
                    return { status: 200, body: { applied: true, rev: memory.writeIds.get(writeId), holder: lease.isHolder() } };
                }
                const current = view();
                return { status: 200, body: { applied: false, rev: current.rev, holder: lease.isHolder() } };
            }
            const current = view();
            if (since !== undefined && since === current.rev) {
                return { status: 200, body: { same: true } };
            }
            return {
                status: 200,
                body: { mode: current.mode, rev: current.rev, doc: current.mode === 'ok' ? current.doc : null, holder: lease.isHolder() },
            };
        } catch (error) {
            if (error instanceof StateIoError) {
                return ioFailure(error);
            }
            throw error;
        }
    }

    function recordWriteId(writeId, rev) {
        memory.writeIds.delete(writeId);
        memory.writeIds.set(writeId, rev);
        while (memory.writeIds.size > WRITE_ID_CAP) {
            memory.writeIds.delete(memory.writeIds.keys().next().value);
        }
    }

    // Opens and syncs the save directory so the rename itself is durable. A
    // platform that cannot do it answers `false` (warned once); any other error
    // throws.
    function syncDirectory() {
        let fd;
        try {
            fd = fs.openSync(saveDir, 'r');
            fs.fsyncSync(fd);
            return true;
        } catch (error) {
            if (DIR_SYNC_UNSUPPORTED.includes(error?.code)) {
                if (!memory.warnedNoDirSync) {
                    memory.warnedNoDirSync = true;
                    log(`The save directory cannot be synced on this platform (${error.code}); schedule writes report flushed:false.`);
                }
                return false;
            }
            throw error;
        } finally {
            if (fd !== undefined) {
                try {
                    fs.closeSync(fd);
                } catch (error) {
                    log(`Could not close the save directory handle: ${describeError(error)}`);
                }
            }
        }
    }

    function flushOutcome(rev) {
        try {
            return { flushed: syncDirectory() };
        } catch (error) {
            log(`Could not sync the save directory: ${describeError(error)}`);
            return {
                failure: { status: 500, body: { error: 'The schedule write was applied but could not be flushed.', code: 'schedule-flush-failed', rev, applied: true } },
            };
        }
    }

    function removeTemp(tmp) {
        if (tmp === null) {
            return;
        }
        try {
            fs.unlinkSync(tmp);
        } catch (error) {
            if (error?.code !== 'ENOENT') {
                log(`Could not remove ${path.basename(tmp)}: ${describeError(error)}`);
            }
        }
    }

    // The last check before a rename, in the same turn: the file on disk must
    // still be what memory holds (the own-nonce rule: a lock with this process's
    // nonce does not prove nobody else wrote), and the lock must still be this
    // process's and inside its fence. Returns a refusal or null.
    function guard(kind, tmp) {
        let disk;
        try {
            disk = decodeDisk();
        } catch (error) {
            removeTemp(tmp);
            if (error instanceof StateIoError) {
                return ioFailure(error);
            }
            throw error;
        }
        const check = lease.writeCheck();
        if (check === 'foreign') {
            memory.loaded = false;
            removeTemp(tmp);
            return lockRefusal(kind, 'lost');
        }
        if (check === 'fenced') {
            memory.loaded = false;
            removeTemp(tmp);
            return lockRefusal(kind, 'fenced');
        }
        if (check === 'io-error') {
            removeTemp(tmp);
            return { status: 500, body: { error: 'The schedule lock could not be checked.', code: 'schedule-lock-io' } };
        }
        const same = disk.mode === memory.mode
            && (disk.mode !== 'ok' || (disk.rev === memory.rev && outboxEpochOf(disk.extra) === outboxEpochOf(memory.extra)));
        if (!same) {
            removeTemp(tmp);
            loadSync();
            if (!memory.loaded) {
                return { status: 500, body: { error: 'The schedule file could not be read.', code: 'schedule-io' } };
            }
            return { status: 409, body: { error: 'The schedule file changed.', code: 'schedule-rev', rev: memory.rev, mode: memory.mode } };
        }
        return null;
    }

    function lockRefusal(kind, reason) {
        return { status: 423, body: { error: 'schedule-lock', code: 'schedule-lock', kind, reason } };
    }

    // Takes the lock if needed and loads the memory: a refusal answer, or null
    // when this process is the holder with valid memory.
    function holderReady(kind) {
        const ensured = lease.ensure();
        if (ensured.ioError) {
            return { status: 500, body: { error: 'The schedule lock could not be taken.', code: 'schedule-lock-io' } };
        }
        if (!lease.isHolder()) {
            if (lease.state() === 'holder') {
                memory.loaded = false;
                return lockRefusal(kind, 'fenced');
            }
            return lockRefusal(kind, 'not-holder');
        }
        if (!memory.loaded) {
            loadSync();
            if (!memory.loaded) {
                return { status: 500, body: { error: 'The schedule file could not be read.', code: 'schedule-io' } };
            }
        }
        return null;
    }

    function put(value) {
        const { kind, ifRev, writeId, doc, replaceUnreadable } = value;

        // A restore-clear of a missing file has nothing to clear and takes no lock.
        if (kind === 'restore-clear') {
            let current;
            try {
                current = view();
            } catch (error) {
                if (error instanceof StateIoError) {
                    return ioFailure(error);
                }
                throw error;
            }
            if (current.mode === 'absent') {
                return { status: 200, body: { rev: current.rev, written: false } };
            }
        }

        const notReady = holderReady(kind);
        if (notReady !== null) {
            return notReady;
        }
        if (ifRev !== memory.rev) {
            return { status: 409, body: { error: 'The schedule file is at another revision.', code: 'schedule-rev', rev: memory.rev, mode: memory.mode } };
        }
        if (memory.mode === 'unreadable' && !replaceUnreadable) {
            return { status: 409, body: { error: 'The schedule file cannot be read and is kept.', code: 'schedule-unreadable' } };
        }

        const nextRev = memory.rev + 1;
        // A copy, never memory itself: memory takes it only at the rename. A
        // restore clear, or any put over a doc that was not readable, renews
        // the epoch, so every record present before it lists as dropped.
        const nextExtra = {};
        if (memory.mode === 'ok') {
            for (const key of Object.keys(memory.extra)) {
                // defineProperty keeps a member named `__proto__` an own member.
                Object.defineProperty(nextExtra, key, { value: memory.extra[key], enumerable: true, writable: true, configurable: true });
            }
        }
        const renewsEpoch = kind === 'restore-clear' || memory.mode !== 'ok';
        if (renewsEpoch) {
            nextExtra.outboxEpoch = randomBytes(16).toString('hex');
        }
        const text = encodeStateFile({ rev: nextRev, doc, extra: nextExtra });
        const bytes = Buffer.from(text, 'utf8');
        if (bytes.length > limitBytes) {
            return { status: 413, body: { error: 'The schedule file would be too large.', code: 'schedule-too-large' } };
        }

        if (kind !== 'restore-clear' && memory.mode === 'ok' && JSON.stringify(doc) === JSON.stringify(memory.doc)) {
            const refusal = guard(kind, null);
            if (refusal !== null) {
                return refusal;
            }
            recordWriteId(writeId, memory.rev);
            const outcome = flushOutcome(memory.rev);
            if (outcome.failure) {
                return outcome.failure;
            }
            return { status: 200, body: { rev: memory.rev, flushed: outcome.flushed, unchanged: true } };
        }

        const tmp = path.join(saveDir, `${STATE_NAME}.tmp-${randomBytes(8).toString('hex')}`);
        try {
            const fd = fs.openSync(tmp, 'wx', 0o600);
            try {
                writeAll(fs, fd, bytes);
                fs.fsyncSync(fd);
            } finally {
                fs.closeSync(fd);
            }
        } catch (error) {
            log(`Could not write the schedule temp: ${describeError(error)}`);
            removeTemp(tmp);
            return { status: 500, body: { error: 'The schedule file could not be written.', code: 'schedule-write-failed' } };
        }

        const refusal = guard(kind, tmp);
        if (refusal !== null) {
            return refusal;
        }

        try {
            fs.renameSync(tmp, filePath);
        } catch (error) {
            log(`Could not replace the schedule file: ${describeError(error)}`);
            removeTemp(tmp);
            return { status: 500, body: { error: 'The schedule file could not be written.', code: 'schedule-write-failed' } };
        }

        // The rename is the commit point: memory advances here and nowhere
        // earlier, so a failed write never leaves memory ahead of the file.
        memory.extra = nextExtra;
        memory.mode = 'ok';
        memory.rev = nextRev;
        memory.doc = doc;
        memory.maxSeenRev = Math.max(memory.maxSeenRev, nextRev);
        recordWriteId(writeId, nextRev);

        const outcome = flushOutcome(nextRev);
        if (outcome.failure) {
            return outcome.failure;
        }
        return { status: 200, body: { rev: nextRev, flushed: outcome.flushed } };
    }

    return {
        read,
        put,
        loadSync,
        sweepTemps,
        isLoaded: () => memory.loaded,
        outboxView,
        holderReady,
        guardWrite: guard,
        loadGeneration: () => memory.loadGeneration,
        acquisitionCount: () => memory.acquisitions,
    };
}

module.exports = {
    STATE_NAME,
    STATE_LIMIT_BYTES,
    SWEEP_PATTERN,
    StateIoError,
    encodeStateFile,
    decodeStateFile,
    restoreGenOf,
    outboxEpochOf,
    parsePutBody,
    parseReadQuery,
    createScheduleState,
};
