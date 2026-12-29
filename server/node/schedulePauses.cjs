// The waiting calls of paused scheduled runs, `save/__schedule-pauses/<key>.json`,
// one file per call: `{"v":1,"epoch","restoreGen","storedAt","expires",
// "state","question","firstQuestion"?,"answer"?,"claim"?,"pause"}`. The key is
// the outbox key the run's landing record will use. `state` is `waiting`,
// `answered`, `resuming` (the approved change is being made) or `continuing`
// (the run goes on after the answer). `pause.run`, what the run did so far, is
// checked only when it is written: a reader that cannot use it treats it as
// absent and the entry stays readable. `pause.cards`, the suggestions the run
// made so far, is `{readsEpoch, member}`; what `member` holds is not looked
// at. The finish of a call appends the landing record and, when there are
// suggestions, a second record of kind `cards` for them. Every mutation is one
// synchronous JS turn,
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
//
// `onStored` hears of each question after it is on disk. It runs in the turn of
// the request and its failure changes nothing about the answer.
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
const STATES = ['waiting', 'answered', 'resuming', 'continuing'];
const HASH_PATTERN = /^[0-9a-f]{64}$/;
// The number of questions one run may ask.
const RUN_ASKED_MAX = 3;
const HOUR_MS = 60 * 60 * 1000;
const PAUSE_LIMITS = Object.freeze({
    count: 8,
    argsBytes: 128 * 1024,
    viewBytes: 64 * 1024,
    groupBytes: 28 * 1024,
    runBytes: 16 * 1024,
    cardsBytes: 512 * 1024,
    fileBytes: 1024 * 1024,
    minMs: HOUR_MS,
    maxMs: 7 * 24 * HOUR_MS,
});
// The whole body of a create or again request, `cards` included.
const REQUEST_LIMIT = (256 + 16 + 512) * 1024;
// Twin of the page's `schedRecordKey`: its namespace, and the attempt of the
// key of a run's suggestion-cards record.
const RECORD_NAMESPACE = Buffer.from('bfea0ad833435ccf81b463097c527e49', 'hex');
const CARDS_ATTEMPT = 11;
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

// One row of `run` with exactly the listed members, or null. A call to an
// outside server has `server` and, for several calls, `count`; a file change
// has `path`.
function readRow(row) {
    if (!isPlainObject(row) || typeof row.tool !== 'string' || row.tool === '') {
        return null;
    }
    const { tool, outcome, server, count, path: from, to, args, made, byAnswer } = row;
    if (outcome === 'called') {
        if (typeof server !== 'string' || (count !== undefined && (!Number.isSafeInteger(count) || count < 1))) {
            return null;
        }
        return { tool, server, outcome, ...(count === undefined ? {} : { count }) };
    }
    if ((outcome !== 'ran' && outcome !== 'denied') || typeof from !== 'string'
        || (to !== undefined && typeof to !== 'string')
        || (args !== undefined && (outcome !== 'ran' || typeof args !== 'string' || !HASH_PATTERN.test(args)))
        || (made !== undefined && made !== true) || (byAnswer !== undefined && byAnswer !== true)) {
        return null;
    }
    return {
        tool,
        path: from,
        ...(to === undefined ? {} : { to }),
        outcome,
        ...(args === undefined ? {} : { args }),
        ...(made === undefined ? {} : { made }),
        ...(byAnswer === undefined ? {} : { byAnswer }),
    };
}

// The `run` member with exactly the listed members, or null when it cannot be
// used. A write limits `asked`; a read takes any question number.
function readRun(value, askedMax = Number.MAX_SAFE_INTEGER) {
    if (!isPlainObject(value)) {
        return null;
    }
    const { asked, rounds, covers, rows } = value;
    if (!Number.isSafeInteger(asked) || asked < 1 || asked > askedMax || !isCount(rounds) || !isCount(covers) || !Array.isArray(rows)) {
        return null;
    }
    const read = rows.map(readRow);
    return read.includes(null) ? null : { asked, rounds, covers, rows: read };
}

// The `cards` member with exactly these two members, or null.
function readCards(value) {
    if (!isPlainObject(value) || Object.keys(value).length !== 2) {
        return null;
    }
    const { readsEpoch, member } = value;
    return typeof readsEpoch === 'string' && isPlainObject(member) ? { readsEpoch, member } : null;
}

function cardsKeyOf(blob) {
    const hash = crypto.createHash('sha1')
        .update(RECORD_NAMESPACE)
        .update(`${blob.id}\n${blob.slot}\n${blob.slotAt}\n${CARDS_ATTEMPT}`, 'utf8')
        .digest();
    hash[6] = (hash[6] & 0x0f) | 0x50;
    hash[8] = (hash[8] & 0x3f) | 0x80;
    const hex = hash.toString('hex', 0, 16);
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

// The outbox record of the suggestions of the run whose entry is `key`, as the
// page's `cardsHeader` writes it. `createdAt` is the time of the first question,
// which orders the run among others. A record of a run without a reply has
// blob `v: 2` and `replied: false`: a page stores its suggestions and makes
// none, and a page that only knows `v: 1` keeps it unread.
function cardsRequest(key, entry, cards, replied, at) {
    const { blob, arm, assistant } = entry.pause;
    const body = Buffer.from(JSON.stringify(cards.member), 'utf8');
    const header = JSON.stringify({
        v: 1, kind: 'cards', key: cardsKeyOf(blob), restoreGen: entry.restoreGen, at, needs: ['cards'], bodyBytes: body.length,
        blob: {
            kind: 'sched-cards', v: replied ? 1 : 2, conversationId: blob.conversationId, reply: key, schedule: blob.id,
            armHash: arm.hash, assistantId: assistant, readsEpoch: cards.readsEpoch, createdAt: entry.storedAt,
            ...(replied ? {} : { replied: false }),
        },
    });
    return { header, body64: body.toString('base64') };
}

// The `pause` member of a create or again request with exactly the listed
// members, or null when a listed member is missing or of another shape.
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
    const run = value.run === undefined ? undefined : readRun(value.run, RUN_ASKED_MAX);
    if (run === null) {
        return null;
    }
    const cards = value.cards === undefined ? undefined : readCards(value.cards);
    if (cards === null) {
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
        ...(run === undefined ? {} : { run }),
        ...(cards === undefined ? {} : { cards }),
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
    if (value.state === 'resuming' || value.state === 'continuing') {
        return (value.state === 'continuing' || answer.d === 'once') && isPlainObject(value.claim) && typeof value.claim.id === 'string';
    }
    return value.claim === undefined;
}

// `transaction` runs a synchronous function in the server's revision queue, so
// that what is read there is never a revision that is taken back later.
// `grantsRevision` and `epochOf(assistant)` are the values of now.
function createSchedulePauses({ fs, saveDir, lease, state, outbox, transaction, grantsRevision, epochOf, log = () => {}, randomBytes = crypto.randomBytes, wallNow = Date.now, limits = PAUSE_LIMITS, onStored = () => {} }) {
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

    // Tells `onStored` of the question `entry` when `answer` says it was stored.
    function announce(answer, key, entry) {
        if (answer.status === 200 && answer.body.stored === true) {
            try {
                onStored({ key, firstQuestion: entry.firstQuestion ?? 1, expires: entry.expires, blob: entry.pause.blob });
            } catch (error) {
                log(`Could not announce a stored waiting call: ${describeError(error)}`);
            }
        }
        return answer;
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

    const tooLarge = (pause) => {
        const group = jsonBytes(pause.blob) + jsonBytes(pause.tools) + (pause.external === undefined ? 0 : jsonBytes(pause.external));
        return Buffer.byteLength(pause.ask.args, 'utf8') > limits.argsBytes || jsonBytes(pause.ask.view) > limits.viewBytes || group > limits.groupBytes
            || (pause.run !== undefined && jsonBytes(pause.run) > limits.runBytes)
            || (pause.cards !== undefined && jsonBytes(pause.cards) > limits.cardsBytes);
    };

    const sizeRefusal = () => failure(413, 'schedule-pause-too-large', 'The call is too large to wait.');

    // The deadline of a question asked now, `hours` from here within the limits.
    const deadline = (now, hours) => now + Math.min(limits.maxMs, Math.max(limits.minMs, Math.floor(hours * HOUR_MS)));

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
            if (tooLarge(pause)) {
                return sizeRefusal();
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
            const entry = { v: 1, epoch: view.epoch, restoreGen: view.g, storedAt: now, expires: deadline(now, hours), state: 'waiting', question: 1, pause };
            return announce(stored(key, entry), key, entry);
        });
    }

    // Without the arguments, the card view, `run` and `cards`; an unreadable
    // entry gives its key and class only.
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
                const { run, cards, ...pause } = read.entry.pause;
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
            // A Deny goes on without a resume, and only when `run` says what
            // the run did.
            const goesOn = entry.state === 'answered' && entry.answer.d === 'deny' && readRun(entry.pause.run) !== null;
            if (entry.state !== 'answered' || (entry.answer.d !== 'once' && !goesOn) || expired(entry)) {
                return stateRefusal();
            }
            return stored(key, { ...entry, state: goesOn ? 'continuing' : 'resuming', claim: { id, at: wallNow() } });
        }));
    }

    // The approved change is done and the run goes on. No deadline applies: the
    // change has already been made.
    function proceed(key, request, recheck = () => null) {
        const id = isPlainObject(request) ? request.claim : undefined;
        if (typeof key !== 'string' || !KEY_PATTERN.test(key) || typeof id !== 'string' || !CLAIM_PATTERN.test(id)) {
            return Promise.resolve(badRequest('A continue names its key and claim id.'));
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
            if ((entry.state !== 'resuming' && entry.state !== 'continuing') || entry.claim.id !== id) {
                return stateRefusal();
            }
            return entry.state === 'continuing' ? existing() : stored(key, { ...entry, state: 'continuing' });
        }));
    }

    // The next question of a run that went on, under the same key.
    function again(key, request, recheck = () => null) {
        const { claim: id, hours } = isPlainObject(request) ? request : {};
        if (typeof key !== 'string' || !KEY_PATTERN.test(key) || typeof id !== 'string' || !CLAIM_PATTERN.test(id)
            || typeof hours !== 'number' || !Number.isFinite(hours)) {
            return Promise.resolve(badRequest('An again names its key, claim id and hours.'));
        }
        const pause = readPause(request.pause);
        if (pause === null || pause.run === undefined) {
            return Promise.resolve(badRequest('pause is not a further waiting call.'));
        }
        if (tooLarge(pause)) {
            return Promise.resolve(sizeRefusal());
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
            // A repeat of a stored question, whatever happened to it since.
            if (JSON.stringify(entry.pause) === JSON.stringify(pause)) {
                return existing();
            }
            if (entry.state !== 'continuing' || entry.claim.id !== id) {
                return stateRefusal();
            }
            const before = readRun(entry.pause.run);
            if (before === null || pause.run.asked !== before.asked + 1) {
                return stateRefusal();
            }
            const { answer: spent, claim: used, ...rest } = entry;
            const question = entry.question + 1;
            const next = { ...rest, state: 'waiting', question, firstQuestion: question, expires: deadline(wallNow(), hours), pause };
            return announce(stored(key, next), key, next);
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
        if (!isPlainObject(header) || header.key !== key || header.kind !== 'reply'
            || !Array.isArray(header.needs) || !header.needs.includes('paused-call')
            || (header.bodyBytes !== 0 && !header.needs.includes('paused-run'))) {
            return { refusal: badRequest('header must be a reply of this key that needs paused-call, and paused-run for a body.') };
        }
        return { header };
    }

    // Appends the record of a run's suggestions. A refusal or a failure loses
    // them and changes nothing about the finish: its reply is already kept.
    function appendCards(key, entry, cards, replied, at) {
        if (cards === null) {
            return;
        }
        try {
            const answer = outbox.append(cardsRequest(key, entry, cards, replied, at));
            if (answer.status !== 200) {
                log(`Could not store the suggestions of a paused run: ${answer.status} ${answer.body?.code}`);
            }
        } catch (error) {
            log(`Could not store the suggestions of a paused run: ${describeError(error)}`);
        }
    }

    // Appends the landing record, then the record of the run's suggestions (the
    // ones handed over, else the entry's), and removes the entry, all in one
    // turn. The answer is the landing record's. A repeat that finds the landing
    // record or no entry writes no suggestions.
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
            const held = entry.state === 'resuming' || entry.state === 'continuing' ? entry.claim.id : null;
            const call = isPlainObject(landing.header.blob) ? landing.header.blob.call : undefined;
            const deniedByUser = isPlainObject(call) && call.outcome === 'denied' && call.reason === 'user';
            const hasBody = landing.header.bodyBytes !== 0;
            if (request.claim !== held || (deniedByUser && entry.answer?.d !== 'deny') || (hasBody && entry.state !== 'continuing')) {
                return stateRefusal();
            }
            const appended = outbox.append({ header: request.header, body64: hasBody ? request.body64 : '' });
            if (appended.status === 200) {
                appendCards(key, entry, readCards(request.cards) ?? readCards(entry.pause.cards), hasBody, landing.header.at);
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

    return { create, list, readOne, answer, claim, proceed, again, finish, remove, releaseEntry };
}

module.exports = {
    PAUSE_DIR,
    PAUSE_LIMITS,
    REQUEST_LIMIT,
    createSchedulePauses,
};
