// The waiting calls of paused scheduled runs, `save/__schedule-pauses/<key>.json`,
// one file per call: `{"v":1,"epoch","restoreGen","storedAt","expires",
// "state","question","answer"?,"claim"?,"pause"}`. The key is the outbox key the
// run's landing record will use. Every mutation is one synchronous JS turn,
// written temp, fsync, lease guard, rename, directory sync, and an answer of 200
// means it is on disk (or the platform cannot sync a directory, reported as
// `flushed:false`).
//
// An entry whose key is in the outbox has landed: every route treats it as
// absent and removes it, only after the outbox directory has synced. When that
// record was dropped by a restore or cannot be read, `create` refuses instead
// and touches neither file. An entry a restore or a replaced schedule file left
// behind is `dropped` and stays until a viewer deletes it. One this build cannot
// read whole is `unreadable`: it is kept byte for byte and never acted on.
//
// An approval counts only while the permissions of the moment it was given still
// hold: the grants file's revision and the folder-switch epoch of the assistant.
// An `answered` entry whose approval no longer matches reads as `waiting` with
// the next question number. Nothing is written when the permissions change.
'use strict';

const path = require('path');
const crypto = require('crypto');
const { StateIoError } = require('./scheduleState.cjs');
const { KEY_PATTERN, OUTBOX_LIMITS, OutboxIoError } = require('./scheduleOutbox.cjs');

const PAUSE_DIR = '__schedule-pauses';
const ENTRY_NAME_PATTERN = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.json$/;
const TEMP_NAME_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.json\.tmp-[0-9a-f]{16}$/;
const CLAIM_PATTERN = /^[0-9a-zA-Z-]{1,64}$/;
const PRE_PATTERN = /^(?:absent|[0-9a-f]{64})$/;
const STATES = ['waiting', 'answered', 'resuming'];
const HOUR_MS = 60 * 60 * 1000;
const PAUSE_LIMITS = Object.freeze({
    count: 8,
    argsBytes: 128 * 1024,
    viewBytes: 64 * 1024,
    groupBytes: 28 * 1024,
    fileBytes: 1024 * 1024,
    minMs: HOUR_MS,
    maxMs: 7 * 24 * HOUR_MS,
});
const REQUEST_LIMIT = 256 * 1024;
const DIR_SYNC_UNSUPPORTED = ['EISDIR', 'EPERM', 'EINVAL'];

class PauseIoError extends Error {
    constructor(code, message) {
        super(message ?? code);
        this.name = 'PauseIoError';
        this.code = code;
    }
}

function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isCount(value) {
    return Number.isSafeInteger(value) && value >= 0;
}

function describeError(error) {
    return error?.code ?? error?.message ?? String(error);
}

function failure(status, code, error, extra = {}) {
    return { status, body: { error, code, ...extra } };
}

const badRequest = (error) => failure(400, 'schedule-pause-bad-request', error);
const notFound = () => failure(404, 'schedule-pause-not-found', 'No such waiting call.');
const stateRefusal = () => failure(409, 'pause-state', 'The waiting call is in another state.');
const conflict = () => failure(409, 'schedule-pause-conflict', 'A different waiting call is stored under this key.');
const unreadableSchedule = () => failure(409, 'schedule-unreadable', 'The schedule file cannot be read and is kept.');
const staleRefusal = () => failure(409, 'schedule-outbox-stale', 'The call belongs to an earlier restore generation.');
const flushRefusal = () => failure(500, 'schedule-pause-flush-failed', 'The change was applied but could not be flushed.', { applied: true });
const writeRefusal = () => failure(500, 'schedule-pause-write-failed', 'The waiting call could not be written.');

function writeAll(fs, fd, buffer) {
    let offset = 0;
    while (offset < buffer.length) {
        offset += fs.writeSync(fd, buffer, offset, buffer.length - offset);
    }
}

function jsonBytes(value) {
    return Buffer.byteLength(JSON.stringify(value), 'utf8');
}

// The `pause` member of a create request with exactly the listed members, or
// null when a listed member is missing or of another shape.
function readPause(value) {
    if (!isPlainObject(value)) {
        return null;
    }
    const { blob, arm, itemAt, assistant, ask, tools, external } = value;
    if (!isPlainObject(blob) || !isPlainObject(tools) || !isCount(itemAt)
        || (external !== undefined && !isPlainObject(external))
        || typeof assistant !== 'string' || !KEY_PATTERN.test(assistant)
        || !isPlainObject(arm) || typeof arm.hash !== 'string' || arm.hash === '' || !isCount(arm.at)
        || !isPlainObject(ask)) {
        return null;
    }
    const { tool, url, args, pre, summary, kind, view } = ask;
    if (typeof tool !== 'string' || tool === '' || url !== 'internal:folder' || typeof args !== 'string'
        || typeof pre !== 'string' || !PRE_PATTERN.test(pre) || typeof summary !== 'string' || typeof kind !== 'string'
        || !isPlainObject(view)) {
        return null;
    }
    try {
        JSON.parse(args);
    } catch {
        return null;
    }
    return {
        blob,
        arm: { hash: arm.hash, at: arm.at },
        itemAt,
        assistant,
        ask: { tool, url, args, pre, summary, kind, view },
        tools,
        ...(external === undefined ? {} : { external }),
    };
}

// Whether `value` is an entry this build can act on.
function validEntry(value) {
    if (!isPlainObject(value) || value.v !== 1 || !STATES.includes(value.state)
        || typeof value.epoch !== 'string' || !isCount(value.restoreGen) || !isCount(value.storedAt)
        || !isCount(value.expires) || !Number.isSafeInteger(value.question) || value.question < 1
        || !isPlainObject(value.pause) || !isPlainObject(value.pause.ask) || typeof value.pause.assistant !== 'string') {
        return false;
    }
    if (value.state === 'waiting') {
        return value.answer === undefined && value.claim === undefined;
    }
    const answer = value.answer;
    if (!isPlainObject(answer) || (answer.d !== 'once' && answer.d !== 'deny') || !isCount(answer.at)) {
        return false;
    }
    if (answer.d === 'once' && (!isPlainObject(answer.auth) || typeof answer.auth.epoch !== 'string' || !isCount(answer.auth.grants))) {
        return false;
    }
    if (value.state === 'resuming') {
        return answer.d === 'once' && isPlainObject(value.claim) && typeof value.claim.id === 'string';
    }
    return value.claim === undefined;
}

// `transaction` runs a synchronous function in the server's revision queue, so
// that what is read there is never a revision that is taken back later.
// `grantsRevision` and `epochOf(assistant)` are the values of now.
function createSchedulePauses({ fs, saveDir, lease, state, outbox, transaction, grantsRevision, epochOf, log = () => {}, randomBytes = crypto.randomBytes, wallNow = Date.now, limits = PAUSE_LIMITS }) {
    const dir = path.join(saveDir, PAUSE_DIR);
    let warnedNoDirSync = false;
    let sweptAcquisition = -1;
    let dirReady = false;

    function entryPath(key) {
        return path.join(dir, `${key}.json`);
    }

    function guarded(run) {
        try {
            return run();
        } catch (error) {
            if (error instanceof PauseIoError || error instanceof OutboxIoError || error instanceof StateIoError) {
                return failure(500, 'schedule-io', `The waiting calls could not be read: ${describeError(error)}`);
            }
            throw error;
        }
    }

    function removeTemp(tmp) {
        try {
            fs.unlinkSync(tmp);
        } catch (error) {
            if (error?.code !== 'ENOENT') {
                log(`Could not remove ${path.basename(tmp)}: ${describeError(error)}`);
            }
        }
    }

    // False on a platform that cannot sync a directory (warned once); any other
    // error throws.
    function syncDirectory(target) {
        let fd;
        try {
            fd = fs.openSync(target, 'r');
            fs.fsyncSync(fd);
            return true;
        } catch (error) {
            if (DIR_SYNC_UNSUPPORTED.includes(error?.code)) {
                if (!warnedNoDirSync) {
                    warnedNoDirSync = true;
                    log(`The waiting-call directory cannot be synced on this platform (${error.code}); writes report flushed:false.`);
                }
                return false;
            }
            throw error;
        } finally {
            if (fd !== undefined) {
                try {
                    fs.closeSync(fd);
                } catch (error) {
                    log(`Could not close a directory handle: ${describeError(error)}`);
                }
            }
        }
    }

    // `{flushed}`, or null after a failure was logged.
    function flushPauses() {
        try {
            return { flushed: syncDirectory(dir) };
        } catch (error) {
            log(`Could not sync the waiting-call directory: ${describeError(error)}`);
            return null;
        }
    }

    // Takes the lock if needed: a refusal, or null when this process may write.
    function writerReady() {
        const notReady = state.holderReady('pause');
        if (notReady !== null) {
            return notReady;
        }
        const check = lease.writeCheck();
        if (check !== 'own') {
            return check === 'io-error'
                ? failure(500, 'schedule-lock-io', 'The schedule lock could not be checked.')
                : { status: 423, body: { error: 'schedule-lock', code: 'schedule-lock', kind: 'pause', reason: check === 'fenced' ? 'fenced' : 'lost' } };
        }
        if (sweptAcquisition !== state.acquisitionCount()) {
            sweptAcquisition = state.acquisitionCount();
            sweepTemps();
        }
        return null;
    }

    // Only a holder removes temps: a contender could otherwise delete a live
    // holder's temp between its write and its rename.
    function sweepTemps() {
        for (const name of fileNames()) {
            if (TEMP_NAME_PATTERN.test(name)) {
                removeTemp(path.join(dir, name));
            }
        }
    }

    function fileNames() {
        try {
            return fs.readdirSync(dir).sort();
        } catch (error) {
            if (error?.code === 'ENOENT') {
                dirReady = false;
                return [];
            }
            throw new PauseIoError(error?.code ?? 'EIO', `Could not list the waiting calls: ${describeError(error)}`);
        }
    }

    // Removes the entry of a landed key: the outbox directory syncs first, so
    // that the record which proves it landed cannot be lost after the entry. The
    // answer is `done`, `sync-failed` (nothing was touched) or `not-removed`.
    function releaseLanded(key) {
        if (!lease.isHolder() || !state.isLoaded() || lease.writeCheck() !== 'own') {
            return 'not-removed';
        }
        try {
            outbox.syncDir();
        } catch (error) {
            log(`Could not sync the outbox directory: ${describeError(error)}`);
            return 'sync-failed';
        }
        try {
            fs.unlinkSync(entryPath(key));
        } catch (error) {
            if (error?.code !== 'ENOENT') {
                log(`Could not remove a landed waiting call: ${describeError(error)}`);
                return 'not-removed';
            }
        }
        // Also when the file was already gone: an earlier removal may not be
        // on disk yet.
        try {
            syncDirectory(dir);
        } catch (error) {
            if (error?.code !== 'ENOENT') {
                log(`Could not sync the waiting-call directory: ${describeError(error)}`);
                return 'not-removed';
            }
        }
        return 'done';
    }

    // False only when no entry file of `key` is there.
    function mayHaveEntry(key) {
        try {
            fs.statSync(entryPath(key));
            return true;
        } catch (error) {
            return error?.code !== 'ENOENT';
        }
    }

    // Whether the outbox consume may remove the record of `key`. A record with no
    // waiting call depends on no directory sync. A landing record is released
    // even when its entry file is gone: the removal may not be on disk yet.
    function releaseEntry(key, landing) {
        try {
            if (!landing && !mayHaveEntry(key)) {
                return true;
            }
            return releaseLanded(key) === 'done';
        } catch (error) {
            log(`Could not release a landed waiting call: ${describeError(error)}`);
            return false;
        }
    }

    function voidedAnswer(entry) {
        return entry.answer.auth.grants !== grantsRevision() || entry.answer.auth.epoch !== epochOf(entry.pause.assistant);
    }

    // The entry as every route reads it: a voided approval is no answer, and the
    // next question is asked.
    function settle(entry) {
        if (entry.state === 'answered' && entry.answer.d === 'once' && voidedAnswer(entry)) {
            const { answer, ...rest } = entry;
            return { ...rest, state: 'waiting', question: entry.question + 1 };
        }
        return entry;
    }

    // `{kind}` with `kind` `absent`, `unreadable` or `ok`; `ok` carries the
    // stored entry and its settled reading. A filesystem error throws.
    function load(key) {
        let bytes;
        try {
            const stats = fs.statSync(entryPath(key));
            if (!stats.isFile() || stats.size > limits.fileBytes) {
                return { kind: 'unreadable' };
            }
            bytes = fs.readFileSync(entryPath(key));
        } catch (error) {
            if (error?.code === 'ENOENT') {
                return { kind: 'absent' };
            }
            throw new PauseIoError(error?.code ?? 'EIO', `Could not read a waiting call: ${describeError(error)}`);
        }
        let stored;
        try {
            stored = JSON.parse(bytes.toString('utf8'));
        } catch {
            return { kind: 'unreadable' };
        }
        if (!validEntry(stored)) {
            return { kind: 'unreadable' };
        }
        return { kind: 'ok', stored, entry: settle(stored) };
    }

    function isDropped(entry, view) {
        return view.mode === 'absent' || entry.epoch !== view.epoch || entry.restoreGen !== view.g;
    }

    const expired = (entry) => wallNow() >= entry.expires;

    function computed(key, entry, view) {
        const out = { key, class: isDropped(entry, view) ? 'dropped' : 'live', expired: expired(entry) };
        if (entry.state === 'resuming') {
            out.voided = voidedAnswer(entry);
        }
        return out;
    }

    // Writes `entry`: `{flushed}`, or `{answer}` with the refusal.
    function writeEntry(key, entry) {
        const bytes = Buffer.from(JSON.stringify(entry), 'utf8');
        const tmp = path.join(dir, `${key}.json.tmp-${randomBytes(8).toString('hex')}`);
        try {
            if (!dirReady) {
                try {
                    fs.mkdirSync(dir, { mode: 0o700 });
                } catch (error) {
                    if (error?.code !== 'EEXIST') {
                        throw error;
                    }
                }
                syncDirectory(saveDir);
                dirReady = true;
            }
            const fd = fs.openSync(tmp, 'wx', 0o600);
            try {
                writeAll(fs, fd, bytes);
                fs.fsyncSync(fd);
            } finally {
                fs.closeSync(fd);
            }
        } catch (error) {
            log(`Could not write the waiting-call temp: ${describeError(error)}`);
            dirReady = false;
            removeTemp(tmp);
            return { answer: writeRefusal() };
        }
        const guardRefusal = state.guardWrite('pause', tmp);
        if (guardRefusal !== null) {
            return { answer: guardRefusal };
        }
        try {
            fs.renameSync(tmp, entryPath(key));
        } catch (error) {
            log(`Could not store the waiting call: ${describeError(error)}`);
            removeTemp(tmp);
            return { answer: writeRefusal() };
        }
        const outcome = flushPauses();
        return outcome === null ? { answer: flushRefusal() } : outcome;
    }

    function stored(key, entry) {
        const written = writeEntry(key, entry);
        return written.answer ?? { status: 200, body: { stored: true, flushed: written.flushed } };
    }

    // A repeat of a change already made: the first try may have failed at the
    // directory sync, so it syncs again before it answers 200.
    function existing() {
        const outcome = flushPauses();
        return outcome === null ? flushRefusal() : { status: 200, body: { exists: true, flushed: outcome.flushed } };
    }

    // A landed key answers as absent and its entry is removed.
    function landed(key) {
        if (!outbox.has(key)) {
            return false;
        }
        releaseLanded(key);
        return true;
    }

    function liveCount() {
        const view = state.outboxView();
        let count = 0;
        for (const name of fileNames()) {
            const match = ENTRY_NAME_PATTERN.exec(name);
            if (match === null || landed(match[1])) {
                continue;
            }
            const read = load(match[1]);
            if (read.kind === 'unreadable' || (read.kind === 'ok' && !isDropped(read.entry, view))) {
                count += 1;
            }
        }
        return count;
    }

    function create(request, recheck = () => null) {
        return guarded(() => {
            if (!isPlainObject(request)) {
                return badRequest('The request body must be a JSON object.');
            }
            const { key, restoreGen, hours } = request;
            if (typeof key !== 'string' || !KEY_PATTERN.test(key)) {
                return badRequest('The key is malformed.');
            }
            if (!isCount(restoreGen) || typeof hours !== 'number' || !Number.isFinite(hours)) {
                return badRequest('restoreGen and hours must be numbers.');
            }
            const pause = readPause(request.pause);
            if (pause === null) {
                return badRequest('pause is not a waiting call.');
            }
            const group = jsonBytes(pause.blob) + jsonBytes(pause.tools) + (pause.external === undefined ? 0 : jsonBytes(pause.external));
            if (Buffer.byteLength(pause.ask.args, 'utf8') > limits.argsBytes || jsonBytes(pause.ask.view) > limits.viewBytes || group > limits.groupBytes) {
                return failure(413, 'schedule-pause-too-large', 'The call is too large to wait.');
            }
            const refusal = recheck() ?? writerReady();
            if (refusal !== null) {
                return refusal;
            }
            const view = state.outboxView();
            if (view.mode === 'unreadable') {
                return unreadableSchedule();
            }
            if (view.mode === 'absent' || restoreGen !== view.g) {
                return staleRefusal();
            }
            const recorded = outbox.classOf(key);
            if (recorded === 'deliver') {
                if (releaseLanded(key) === 'sync-failed') {
                    return flushRefusal();
                }
                return { status: 200, body: { exists: true } };
            }
            // A record that a restore dropped, or that cannot be read, is not a
            // landed one: no call may wait under its key.
            if (recorded !== null) {
                return conflict();
            }
            const read = load(key);
            if (read.kind !== 'absent') {
                const same = read.kind === 'ok' && !isDropped(read.entry, view) && JSON.stringify(read.stored.pause) === JSON.stringify(pause);
                return same ? existing() : conflict();
            }
            if (liveCount() >= limits.count) {
                return failure(409, 'schedule-pause-full', 'Too many calls are waiting.');
            }
            const now = wallNow();
            const wait = Math.min(limits.maxMs, Math.max(limits.minMs, Math.floor(hours * HOUR_MS)));
            return stored(key, { v: 1, epoch: view.epoch, restoreGen: view.g, storedAt: now, expires: now + wait, state: 'waiting', question: 1, pause });
        });
    }

    // Without the arguments and the card view; an unreadable entry gives its key
    // and class only.
    function list() {
        return guarded(() => {
            const view = state.outboxView();
            if (view.mode === 'unreadable') {
                return unreadableSchedule();
            }
            const items = [];
            for (const name of fileNames()) {
                const match = ENTRY_NAME_PATTERN.exec(name);
                if (match === null || landed(match[1])) {
                    continue;
                }
                const key = match[1];
                const read = load(key);
                if (read.kind === 'absent') {
                    continue;
                }
                if (read.kind === 'unreadable') {
                    items.push({ key, class: 'unreadable' });
                    continue;
                }
                const { pause } = read.entry;
                const { args, view: card, ...ask } = pause.ask;
                items.push({ ...read.entry, pause: { ...pause, ask }, ...computed(key, read.entry, view) });
            }
            return { status: 200, body: { restoreGen: view.g, items } };
        });
    }

    // One entry in full, with the values an approval must send back.
    function readOne(key) {
        return transaction(() => guarded(() => {
            if (typeof key !== 'string' || !KEY_PATTERN.test(key)) {
                return badRequest('The key is malformed.');
            }
            const view = state.outboxView();
            if (view.mode === 'unreadable') {
                return unreadableSchedule();
            }
            if (landed(key)) {
                return notFound();
            }
            const read = load(key);
            if (read.kind === 'absent') {
                return notFound();
            }
            if (read.kind === 'unreadable') {
                return { status: 200, body: { key, class: 'unreadable' } };
            }
            const auth = { epoch: epochOf(read.entry.pause.assistant), grants: grantsRevision() };
            return { status: 200, body: { ...read.entry, ...computed(key, read.entry, view), auth } };
        }));
    }

    // The checks shared by answer and claim: `{refusal}` or `{entry}`, a live
    // entry. Runs inside the synchronous turn that then writes.
    function liveEntry(key) {
        const view = state.outboxView();
        if (view.mode === 'unreadable') {
            return { refusal: unreadableSchedule() };
        }
        if (landed(key)) {
            return { refusal: notFound() };
        }
        const read = load(key);
        if (read.kind === 'absent') {
            return { refusal: notFound() };
        }
        if (read.kind === 'unreadable' || isDropped(read.entry, view)) {
            return { refusal: stateRefusal() };
        }
        return { entry: read.entry };
    }

    function answer(key, request) {
        const { question, d, auth } = isPlainObject(request) ? request : {};
        if (typeof key !== 'string' || !KEY_PATTERN.test(key)) {
            return Promise.resolve(badRequest('The key is malformed.'));
        }
        if (!Number.isSafeInteger(question) || question < 1 || (d !== 'once' && d !== 'deny')
            || (d === 'once' && !isPlainObject(auth))) {
            return Promise.resolve(badRequest('An answer names its question, once or deny, and for once the auth shown.'));
        }
        return transaction(() => guarded(() => {
            const refusal = writerReady();
            if (refusal !== null) {
                return refusal;
            }
            const found = liveEntry(key);
            if (found.refusal !== undefined) {
                return found.refusal;
            }
            const { entry } = found;
            if (entry.state !== 'waiting' && entry.question === question && entry.answer.d === d) {
                return existing();
            }
            if (entry.state !== 'waiting' || entry.question !== question || expired(entry)) {
                return stateRefusal();
            }
            if (d === 'deny') {
                return stored(key, { ...entry, state: 'answered', answer: { d, at: wallNow() } });
            }
            const epoch = epochOf(entry.pause.assistant);
            if (epoch === null) {
                return failure(409, 'pause-folder-off', 'The assistant\'s folder is off.');
            }
            const grants = grantsRevision();
            if (auth.epoch !== epoch || auth.grants !== grants) {
                return stateRefusal();
            }
            return stored(key, { ...entry, state: 'answered', answer: { d, at: wallNow(), auth: { epoch, grants } } });
        }));
    }

    function claim(key, request, recheck = () => null) {
        const id = isPlainObject(request) ? request.claim : undefined;
        if (typeof key !== 'string' || !KEY_PATTERN.test(key) || typeof id !== 'string' || !CLAIM_PATTERN.test(id)) {
            return Promise.resolve(badRequest('A claim names its key and claim id.'));
        }
        return transaction(() => guarded(() => {
            const refusal = recheck() ?? writerReady();
            if (refusal !== null) {
                return refusal;
            }
            const found = liveEntry(key);
            if (found.refusal !== undefined) {
                return found.refusal;
            }
            const { entry } = found;
            if (entry.state === 'resuming') {
                return entry.claim.id === id && !expired(entry) ? existing() : stateRefusal();
            }
            if (entry.state !== 'answered' || entry.answer.d !== 'once' || expired(entry)) {
                return stateRefusal();
            }
            return stored(key, { ...entry, state: 'resuming', claim: { id, at: wallNow() } });
        }));
    }

    // The landing header of the finish request, or a refusal.
    function readLanding(key, request) {
        if (!isPlainObject(request) || (request.claim !== null && typeof request.claim !== 'string') || typeof request.header !== 'string'
            || Buffer.byteLength(request.header, 'utf8') > OUTBOX_LIMITS.headerBytes) {
            return { refusal: badRequest('A finish names a claim or null and a header line.') };
        }
        let header;
        try {
            header = JSON.parse(request.header);
        } catch {
            return { refusal: badRequest('header must be JSON.') };
        }
        if (!isPlainObject(header) || header.key !== key || header.kind !== 'reply' || header.bodyBytes !== 0
            || !Array.isArray(header.needs) || !header.needs.includes('paused-call')) {
            return { refusal: badRequest('header must be an empty reply of this key that needs paused-call.') };
        }
        return { header };
    }

    // Appends the landing record and then removes the entry, in one turn.
    function finish(key, request, recheck = () => null) {
        return guarded(() => {
            if (typeof key !== 'string' || !KEY_PATTERN.test(key)) {
                return badRequest('The key is malformed.');
            }
            const landing = readLanding(key, request);
            if (landing.refusal !== undefined) {
                return landing.refusal;
            }
            const refusal = recheck() ?? writerReady();
            if (refusal !== null) {
                return refusal;
            }
            if (outbox.has(key)) {
                if (releaseLanded(key) === 'sync-failed') {
                    return flushRefusal();
                }
                return { status: 200, body: { exists: true } };
            }
            const view = state.outboxView();
            if (view.mode === 'unreadable') {
                return unreadableSchedule();
            }
            const read = load(key);
            if (read.kind === 'absent') {
                return { status: 200, body: { absent: true } };
            }
            if (read.kind === 'unreadable') {
                return stateRefusal();
            }
            const { entry } = read;
            if (isDropped(entry, view)) {
                return staleRefusal();
            }
            const held = entry.state === 'resuming' ? entry.claim.id : null;
            const call = isPlainObject(landing.header.blob) ? landing.header.blob.call : undefined;
            const deniedByUser = isPlainObject(call) && call.outcome === 'denied' && call.reason === 'user';
            if (request.claim !== held || (deniedByUser && entry.answer?.d !== 'deny')) {
                return stateRefusal();
            }
            const appended = outbox.append({ header: request.header, body64: '' });
            if (appended.status === 200) {
                releaseLanded(key);
            }
            return appended;
        });
    }

    // A viewer removes a dropped entry after it showed its notice.
    function remove(key) {
        return guarded(() => {
            if (typeof key !== 'string' || !KEY_PATTERN.test(key)) {
                return badRequest('The key is malformed.');
            }
            const refusal = writerReady() ?? state.guardWrite('pause', null);
            if (refusal !== null) {
                return refusal;
            }
            const view = state.outboxView();
            if (view.mode === 'unreadable') {
                return unreadableSchedule();
            }
            const absent = { status: 200, body: { result: 'absent' } };
            if (landed(key)) {
                return absent;
            }
            const read = load(key);
            if (read.kind === 'absent') {
                return absent;
            }
            if (read.kind === 'unreadable' || !isDropped(read.entry, view)) {
                return stateRefusal();
            }
            try {
                fs.unlinkSync(entryPath(key));
            } catch (error) {
                if (error?.code === 'ENOENT') {
                    return absent;
                }
                log(`Could not remove the waiting call: ${describeError(error)}`);
                return writeRefusal();
            }
            const outcome = flushPauses();
            return outcome === null ? flushRefusal() : { status: 200, body: { result: 'removed', flushed: outcome.flushed } };
        });
    }

    return { create, list, readOne, answer, claim, finish, remove, releaseEntry };
}

module.exports = {
    PAUSE_DIR,
    PAUSE_LIMITS,
    REQUEST_LIMIT,
    createSchedulePauses,
};
