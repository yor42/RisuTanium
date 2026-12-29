// The schedule outbox, `save/__schedule-outbox/<key>.rec`: one file per reply,
// report, conversation summary, checklist or set of suggestion cards, never
// rewritten. The runner page produces each record, except the suggestion cards
// of a paused run, which `schedulePauses.cjs` builds at its landing. A
// record is three parts, `\n` separated: the server line
// `{"v":1,"epoch":"...","storedAt":ms}`, the runner's header line exactly as
// posted, and the body as raw UTF-8. Every mutation is one synchronous JS turn,
// committed by a rename (append) or an unlink (consume), and the in-memory
// totals advance only at that point.
//
// A record this build cannot read whole is `unreadable` and is kept; a record
// written before the doc's current epoch or restore generation is `dropped`
// and stays on disk until a viewer's drain consumes it.
//
// A page takes a record before it acts on it, and another page is refused while
// the take lasts. A take is held in memory only: it ends by itself, and a restart
// of the server forgets it.
'use strict';

const path = require('path');
const crypto = require('crypto');
const { StateIoError, restoreGenOf } = require('./scheduleState.cjs');

const OUTBOX_DIR = '__schedule-outbox';
const KEY_SOURCE = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const KEY_PATTERN = new RegExp(`^${KEY_SOURCE}$`);
const REC_NAME_PATTERN = new RegExp(`^(${KEY_SOURCE})\\.rec$`);
const TEMP_NAME_PATTERN = new RegExp(`^${KEY_SOURCE}\\.rec\\.tmp-[0-9a-f]{16}$`);
const CLASSES = ['deliver', 'dropped', 'unreadable'];
// Twin of `HARD_TURN_BYTES` in the page's conversation model.
const HARD_TURN_BYTES = 4 * 1024 * 1024 - 64 * 1024;
const OUTBOX_LIMITS = Object.freeze({
    count: 256,
    bytes: 64 * 1024 * 1024,
    headerBytes: 32 * 1024,
    bodyBytes: HARD_TURN_BYTES,
    rangeBytes: 64 * 1024,
    headFirst: 4 * 1024,
    headMax: 40 * 1024,
});
// How long a take lasts after its holder last asked for it.
const TAKE_MS = 60_000;
const TAKER_PATTERN = new RegExp(`^${KEY_SOURCE}$`, 'i');
const MAX_RECORD_BYTES = OUTBOX_LIMITS.headMax + OUTBOX_LIMITS.bodyBytes;
const REQUEST_LIMIT = 6 * 1024 * 1024;
// Header `needs` tokens this build understands; a record naming any other is
// kept unread (an additive path for later record kinds).
const KNOWN_NEEDS = ['tool-outcomes', 'external-transfer', 'paused-call', 'paused-run', 'summary', 'checklist', 'cards'];
const DIR_SYNC_UNSUPPORTED = ['EISDIR', 'EPERM', 'EINVAL'];
const BASE64_PATTERN = /^[A-Za-z0-9+/]*={0,2}$/;

class OutboxIoError extends Error {
    constructor(code, message) {
        super(message ?? code);
        this.name = 'OutboxIoError';
        this.code = code;
    }
}

function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function describeError(error) {
    return error?.code ?? error?.message ?? String(error);
}

function failure(status, code, error, extra = {}) {
    return { status, body: { error, code, ...extra } };
}

function writeAll(fs, fd, buffer) {
    let offset = 0;
    while (offset < buffer.length) {
        offset += fs.writeSync(fd, buffer, offset, buffer.length - offset);
    }
}

// The whole record: the server line, the header line as posted, the body.
function encodeRecord({ epoch, storedAt, headerLine, body }) {
    const head = `${JSON.stringify({ v: 1, epoch, storedAt })}\n${headerLine}\n`;
    return Buffer.concat([Buffer.from(head, 'utf8'), body]);
}

function validNeeds(needs) {
    return Array.isArray(needs) && needs.every((token) => typeof token === 'string' && KNOWN_NEEDS.includes(token));
}

// A record kind this build reads: a reply, an exception report that carries only
// the tool outcomes (no body), the summary of a long conversation (its text as
// the body), a checklist a run changed (the list in the header, no body), or the
// suggestion cards of a run (the cards as the body). The last four name the
// token that says so.
function validKind(header) {
    if (header.kind === 'reply') {
        return true;
    }
    if (header.kind === 'summary') {
        return Array.isArray(header.needs)
            && header.needs.includes('summary')
            && header.bodyBytes > 0;
    }
    if (header.kind === 'checklist') {
        return Array.isArray(header.needs)
            && header.needs.includes('checklist')
            && header.bodyBytes === 0;
    }
    if (header.kind === 'cards') {
        return Array.isArray(header.needs)
            && header.needs.includes('cards')
            && header.bodyBytes > 0;
    }
    return header.kind === 'exception-report'
        && Array.isArray(header.needs)
        && header.needs.includes('tool-outcomes')
        && header.bodyBytes === 0;
}

// Splits the read prefix at its first two newlines; null when they are not
// both inside `limit` bytes.
function splitHead(bytes, limit) {
    const first = bytes.indexOf(10);
    if (first < 0) {
        return null;
    }
    const second = bytes.indexOf(10, first + 1);
    if (second < 0 || second >= limit) {
        return null;
    }
    return {
        serverText: bytes.toString('utf8', 0, first),
        headerText: bytes.toString('utf8', first + 1, second),
        headLen: second + 1,
    };
}

// `head` is `{size, bytes}`: the file size and a prefix of it. Answers
// `{class, header?, headLen?}`; `deliver` only on a readable doc, an equal
// epoch and an equal restore generation.
function classifyRecord(head, context, fileKey, limits = OUTBOX_LIMITS) {
    const unreadable = { class: 'unreadable' };
    const lines = splitHead(head.bytes, limits.headMax);
    if (lines === null) {
        return unreadable;
    }
    let server;
    let header;
    try {
        server = JSON.parse(lines.serverText);
        header = JSON.parse(lines.headerText);
    } catch {
        return unreadable;
    }
    if (!isPlainObject(server) || !isPlainObject(header)) {
        return unreadable;
    }
    if (server.v !== 1 || header.v !== 1 || !validKind(header) || typeof server.epoch !== 'string') {
        return unreadable;
    }
    if (header.needs !== undefined && !validNeeds(header.needs)) {
        return unreadable;
    }
    if (header.key !== fileKey) {
        return unreadable;
    }
    if (!Number.isSafeInteger(header.bodyBytes) || header.bodyBytes < 0 || head.size !== lines.headLen + header.bodyBytes) {
        return unreadable;
    }
    const deliver = context.docMode === 'ok' && server.epoch === context.epoch && restoreGenOf(header) === context.g;
    return { class: deliver ? 'deliver' : 'dropped', header, headLen: lines.headLen };
}

function parseDecimal(value) {
    if (typeof value === 'number') {
        return Number.isSafeInteger(value) && value >= 0 ? value : null;
    }
    if (typeof value === 'string' && /^\d+$/.test(value) && Number.isSafeInteger(Number(value))) {
        return Number(value);
    }
    return null;
}

// `releaseEntry(key, landing)` removes a waiting call whose record is about to be
// consumed; false keeps the record. `landing` says the record names a paused call.
// `onStored(header)` hears of each record after it is on disk; its failure
// changes nothing about the answer.
function createScheduleOutbox({ fs, saveDir, lease, state, log = () => {}, randomBytes = crypto.randomBytes, wallNow = Date.now, limits = OUTBOX_LIMITS, releaseEntry = () => true, onStored = () => {}, monoNow = () => performance.now() }) {
    const dir = path.join(saveDir, OUTBOX_DIR);
    const maxRecordBytes = limits.headMax + limits.bodyBytes;
    const loggedCodes = new Set();
    let warnedNoDirSync = false;
    // `{count, bytes, gen}` for the holder's memory generation; null when none.
    let memo = null;
    let sweptAcquisition = -1;
    // The directory is known to exist; cleared by a listing that finds it
    // missing and by a failed temp write.
    let dirReady = false;
    // Key to the page that holds it and when the hold ends.
    const takes = new Map();

    function logOnce(code, message) {
        if (!loggedCodes.has(code)) {
            loggedCodes.add(code);
            log(message);
        }
    }

    function recordPath(key) {
        return path.join(dir, `${key}.rec`);
    }

    function ioAnswer(error) {
        return failure(500, 'schedule-io', `The schedule outbox could not be read: ${describeError(error)}`);
    }

    function guarded(run) {
        try {
            return run();
        } catch (error) {
            if (error instanceof OutboxIoError || error instanceof StateIoError) {
                return ioAnswer(error);
            }
            throw error;
        }
    }

    function holderValid() {
        return lease.isHolder() && state.isLoaded();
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

    // Opens and syncs a directory. A platform that cannot do it answers
    // `false` (warned once); any other error throws.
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
                    log(`The schedule outbox directory cannot be synced on this platform (${error.code}); outbox writes report flushed:false.`);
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

    function flushOutcome() {
        try {
            return { flushed: syncDirectory(dir) };
        } catch (error) {
            log(`Could not sync the schedule outbox directory: ${describeError(error)}`);
            return { failure: failure(500, 'schedule-outbox-flush-failed', 'The outbox change was applied but could not be flushed.', { applied: true }) };
        }
    }

    function has(key) {
        try {
            fs.statSync(recordPath(key));
            return true;
        } catch (error) {
            if (error?.code === 'ENOENT') {
                return false;
            }
            throw new OutboxIoError(error?.code ?? 'EIO', `Could not stat an outbox record: ${describeError(error)}`);
        }
    }

    // Null when no record of `key` is there, else the class of the record for
    // the current state view. A real read failure throws, as `has` does.
    function classOf(key) {
        const head = readHead(key);
        return head === null ? null : classifyRecord(head, contextOf(state.outboxView()), key, limits).class;
    }

    // Record names in the outbox directory; a missing directory means no
    // records, any other error is an I/O error.
    function recordNames() {
        let names;
        try {
            names = fs.readdirSync(dir);
        } catch (error) {
            if (error?.code === 'ENOENT') {
                dirReady = false;
                return [];
            }
            throw new OutboxIoError(error?.code ?? 'EIO', `Could not list the outbox: ${describeError(error)}`);
        }
        dirReady = true;
        return names.filter((name) => REC_NAME_PATTERN.test(name)).sort();
    }

    function scanTotals() {
        let count = 0;
        let bytes = 0;
        for (const name of recordNames()) {
            let stats;
            try {
                stats = fs.statSync(path.join(dir, name));
            } catch (error) {
                if (error?.code === 'ENOENT') {
                    continue;
                }
                throw new OutboxIoError(error?.code ?? 'EIO', `Could not stat an outbox record: ${describeError(error)}`);
            }
            count += 1;
            bytes += stats.size;
        }
        return { count, bytes };
    }

    // Only a holder removes temps, and only after an acquisition: a contender
    // could otherwise delete a live holder's temp between its write and rename.
    function sweepTemps() {
        let names;
        try {
            names = fs.readdirSync(dir);
        } catch (error) {
            if (error?.code !== 'ENOENT') {
                log(`Could not list the outbox to sweep temps: ${describeError(error)}`);
            }
            return;
        }
        for (const name of names) {
            if (TEMP_NAME_PATTERN.test(name)) {
                removeTemp(path.join(dir, name));
            }
        }
    }

    // The holder keeps the totals for the doc generation it loaded and
    // recomputes them after any reload; off the holder the disk is scanned.
    function totals() {
        if (!holderValid()) {
            memo = null;
            return scanTotals();
        }
        const gen = state.loadGeneration();
        if (memo !== null && memo.gen === gen) {
            return memo;
        }
        const acquisition = state.acquisitionCount();
        if (sweptAcquisition !== acquisition) {
            sweptAcquisition = acquisition;
            sweepTemps();
        }
        memo = { ...scanTotals(), gen };
        return memo;
    }

    function full() {
        try {
            const current = totals();
            return current.count >= limits.count || current.bytes >= limits.bytes;
        } catch (error) {
            logOnce(`full:${describeError(error)}`, `Could not read the schedule outbox totals: ${describeError(error)}`);
            return true;
        }
    }

    function readUpTo(fd, length) {
        const buffer = Buffer.alloc(length);
        let filled = 0;
        while (filled < length) {
            const read = fs.readSync(fd, buffer, filled, length - filled, filled);
            if (read === 0) {
                break;
            }
            filled += read;
        }
        return buffer.subarray(0, filled);
    }

    // The size and a prefix of a record, 4 KiB first and then up to 40 KiB when
    // the second newline has not appeared. Null when the record is absent.
    function readHead(key) {
        let fd;
        try {
            try {
                fd = fs.openSync(recordPath(key), 'r');
            } catch (error) {
                if (error?.code === 'ENOENT') {
                    return null;
                }
                throw error;
            }
            const stats = fs.fstatSync(fd);
            if (!stats.isFile()) {
                return { size: stats.size, bytes: Buffer.alloc(0) };
            }
            let bytes = readUpTo(fd, Math.min(limits.headFirst, stats.size));
            if (splitHead(bytes, limits.headMax) === null && stats.size > bytes.length) {
                bytes = readUpTo(fd, Math.min(limits.headMax, stats.size));
            }
            return { size: stats.size, bytes };
        } catch (error) {
            throw new OutboxIoError(error?.code ?? 'EIO', `Could not read an outbox record: ${describeError(error)}`);
        } finally {
            if (fd !== undefined) {
                try {
                    fs.closeSync(fd);
                } catch (error) {
                    log(`Could not close an outbox record: ${describeError(error)}`);
                }
            }
        }
    }

    function contextOf(view) {
        return { docMode: view.mode, g: view.g, epoch: view.epoch };
    }

    function lockRefusal(reason) {
        return { status: 423, body: { error: 'schedule-lock', code: 'schedule-lock', kind: 'outbox', reason } };
    }

    // Holder with a valid memory and a lock that is this process's and inside
    // its fence; otherwise the refusal answer.
    function writerReady() {
        const notReady = state.holderReady('outbox');
        if (notReady !== null) {
            return notReady;
        }
        const check = lease.writeCheck();
        if (check === 'own') {
            return null;
        }
        if (check === 'io-error') {
            return failure(500, 'schedule-lock-io', 'The schedule lock could not be checked.');
        }
        return lockRefusal(check === 'fenced' ? 'fenced' : 'lost');
    }

    function parseAppend(request) {
        const bad = (error) => ({ ok: false, answer: failure(400, 'schedule-outbox-bad-request', error) });
        if (!isPlainObject(request)) {
            return bad('The request body must be a JSON object.');
        }
        const { header: headerLine, body64 } = request;
        if (typeof headerLine !== 'string' || /[\n\r]/.test(headerLine) || Buffer.byteLength(headerLine, 'utf8') > limits.headerBytes) {
            return bad('header must be one line of JSON of at most 32 KiB.');
        }
        let header;
        try {
            header = JSON.parse(headerLine);
        } catch {
            return bad('header must be JSON.');
        }
        if (!isPlainObject(header)) {
            return bad('header must be a JSON object.');
        }
        if (typeof header.key !== 'string' || !KEY_PATTERN.test(header.key)) {
            return { ok: false, answer: failure(400, 'schedule-outbox-key', 'The record key is malformed.') };
        }
        if (header.v !== 1 || (header.kind !== 'reply' && header.kind !== 'exception-report' && header.kind !== 'summary' && header.kind !== 'checklist' && header.kind !== 'cards')) {
            return bad('header v must be 1 and kind reply, exception-report, summary, checklist or cards.');
        }
        for (const member of ['restoreGen', 'at', 'bodyBytes']) {
            if (!Number.isSafeInteger(header[member]) || header[member] < 0) {
                return bad(`header ${member} must be a non-negative integer.`);
            }
        }
        if (!isPlainObject(header.blob)) {
            return bad('header blob must be a JSON object.');
        }
        if (header.needs !== undefined && !validNeeds(header.needs)) {
            return bad('header needs names a token this build does not know.');
        }
        if (!validKind(header)) {
            return bad('An exception-report needs tool-outcomes and no body; a summary needs summary and a body; a checklist needs checklist and no body; cards need cards and a body.');
        }
        if (header.bodyBytes > limits.bodyBytes) {
            return { ok: false, answer: failure(413, 'schedule-outbox-too-large', 'The reply is too large for the outbox.') };
        }
        if (typeof body64 !== 'string' || body64.length !== 4 * Math.ceil(header.bodyBytes / 3) || !BASE64_PATTERN.test(body64)) {
            return bad('body64 must be the base64 of exactly bodyBytes bytes.');
        }
        const body = Buffer.from(body64, 'base64');
        if (body.length !== header.bodyBytes) {
            return bad('body64 must be the base64 of exactly bodyBytes bytes.');
        }
        return { ok: true, value: { header, headerLine, key: header.key, body } };
    }

    function appendOnce(request) {
        const parsed = parseAppend(request);
        if (!parsed.ok) {
            return parsed.answer;
        }
        const { header, headerLine, key, body } = parsed.value;

        const refusal = writerReady();
        if (refusal !== null) {
            return refusal;
        }

        const target = recordPath(key);
        const payload = Buffer.concat([Buffer.from(`${headerLine}\n`, 'utf8'), body]);
        let existing = null;
        try {
            existing = fs.statSync(target);
        } catch (error) {
            if (error?.code !== 'ENOENT') {
                throw new OutboxIoError(error?.code ?? 'EIO', `Could not stat the outbox record: ${describeError(error)}`);
            }
        }
        if (existing !== null) {
            const conflict = failure(409, 'schedule-outbox-conflict', 'A different record is stored under this key.');
            if (!existing.isFile() || existing.size > maxRecordBytes) {
                return conflict;
            }
            let bytes;
            try {
                bytes = fs.readFileSync(target);
            } catch (error) {
                throw new OutboxIoError(error?.code ?? 'EIO', `Could not read the outbox record: ${describeError(error)}`);
            }
            const firstNewline = bytes.indexOf(10);
            if (firstNewline >= 0 && bytes.subarray(firstNewline + 1).equals(payload)) {
                return { status: 200, body: { exists: true } };
            }
            return conflict;
        }

        const view = state.outboxView();
        if (view.mode === 'unreadable') {
            return failure(409, 'schedule-unreadable', 'The schedule file cannot be read and is kept.');
        }
        if (view.mode === 'absent' || header.restoreGen !== view.g) {
            return failure(409, 'schedule-outbox-stale', 'The reply belongs to an earlier restore generation.');
        }

        const record = encodeRecord({ epoch: view.epoch, storedAt: wallNow(), headerLine, body });
        const current = totals();
        if (current.count + 1 > limits.count || current.bytes + record.length > limits.bytes) {
            return failure(409, 'schedule-outbox-full', 'The schedule outbox is full.');
        }

        const tmp = path.join(dir, `${key}.rec.tmp-${randomBytes(8).toString('hex')}`);
        try {
            if (!dirReady) {
                let created = true;
                try {
                    fs.mkdirSync(dir, { mode: 0o700 });
                } catch (error) {
                    if (error?.code !== 'EEXIST') {
                        throw error;
                    }
                    created = false;
                }
                if (created) {
                    syncDirectory(saveDir);
                }
                dirReady = true;
            }
            const fd = fs.openSync(tmp, 'wx', 0o600);
            try {
                writeAll(fs, fd, record);
                fs.fsyncSync(fd);
            } finally {
                fs.closeSync(fd);
            }
        } catch (error) {
            log(`Could not write the outbox temp: ${describeError(error)}`);
            dirReady = false;
            removeTemp(tmp);
            return failure(500, 'schedule-outbox-write-failed', 'The outbox record could not be written.');
        }

        const guardRefusal = state.guardWrite('outbox', tmp);
        if (guardRefusal !== null) {
            return guardRefusal;
        }

        try {
            fs.renameSync(tmp, target);
        } catch (error) {
            log(`Could not store the outbox record: ${describeError(error)}`);
            removeTemp(tmp);
            return failure(500, 'schedule-outbox-write-failed', 'The outbox record could not be written.');
        }
        // The rename is the commit point: the totals advance here only.
        current.count += 1;
        current.bytes += record.length;

        const outcome = flushOutcome();
        if (outcome.failure) {
            return outcome.failure;
        }
        try {
            onStored(header);
        } catch (error) {
            log(`Could not announce a stored record: ${describeError(error)}`);
        }
        return { status: 200, body: { stored: true, flushed: outcome.flushed } };
    }

    function append(request) {
        return guarded(() => appendOnce(request));
    }

    function parseList(query) {
        const source = isPlainObject(query) ? query : {};
        const bad = (error) => ({ ok: false, answer: failure(400, 'schedule-outbox-bad-request', error) });
        let cursor;
        if (source.cursor !== undefined) {
            if (typeof source.cursor !== 'string' || !KEY_PATTERN.test(source.cursor)) {
                return { ok: false, answer: failure(400, 'schedule-outbox-key', 'The cursor is malformed.') };
            }
            cursor = source.cursor;
        }
        let limit = 64;
        if (source.limit !== undefined) {
            const parsed = parseDecimal(source.limit);
            if (parsed === null || parsed < 1 || parsed > 256) {
                return bad('limit must be an integer from 1 to 256.');
            }
            limit = parsed;
        }
        let wanted;
        if (source.class !== undefined) {
            if (typeof source.class !== 'string' || !CLASSES.includes(source.class)) {
                return bad('class must be deliver, dropped or unreadable.');
            }
            wanted = source.class;
        }
        return { ok: true, value: { cursor, limit, wanted } };
    }

    function list(query) {
        return guarded(() => {
            const parsed = parseList(query);
            if (!parsed.ok) {
                return parsed.answer;
            }
            const { cursor, limit, wanted } = parsed.value;
            const view = state.outboxView();
            if (view.mode === 'unreadable') {
                return failure(409, 'schedule-unreadable', 'The schedule file cannot be read and is kept.');
            }
            const context = contextOf(view);
            const names = recordNames().filter((name) => cursor === undefined || name.slice(0, -'.rec'.length) > cursor);
            const items = [];
            let visited = 0;
            for (const name of names) {
                if (items.length >= limit) {
                    break;
                }
                visited += 1;
                const key = name.slice(0, -'.rec'.length);
                const head = readHead(key);
                if (head === null) {
                    continue;
                }
                const classified = classifyRecord(head, context, key, limits);
                if (wanted !== undefined && classified.class !== wanted) {
                    continue;
                }
                const item = { key, class: classified.class };
                if (classified.header !== undefined) {
                    item.header = classified.header;
                }
                items.push(item);
            }
            const next = items.length >= limit && visited < names.length ? items[items.length - 1].key : null;
            return { status: 200, body: { restoreGen: view.g, items, next } };
        });
    }

    function readBody({ key, offset, len }) {
        return guarded(() => {
            if (typeof key !== 'string' || !KEY_PATTERN.test(key)) {
                return failure(400, 'schedule-outbox-key', 'The record key is malformed.');
            }
            const start = parseDecimal(offset);
            const length = parseDecimal(len);
            if (start === null || length === null || length < 1 || length > limits.rangeBytes) {
                return failure(400, 'schedule-outbox-bad-request', 'offset and len must be integers, len from 1 to 64 KiB.');
            }
            const head = readHead(key);
            if (head === null) {
                return failure(404, 'schedule-outbox-not-found', 'No such outbox record.');
            }
            const classified = classifyRecord(head, { docMode: 'absent', g: 0, epoch: '' }, key, limits);
            if (classified.class === 'unreadable') {
                return failure(409, 'schedule-outbox-unreadable', 'The outbox record cannot be read and is kept.');
            }
            const total = classified.header.bodyBytes;
            if (start > total) {
                return failure(400, 'schedule-outbox-bad-request', 'offset is beyond the body.');
            }
            const want = Math.min(length, total - start);
            let b64 = '';
            if (want > 0) {
                let fd;
                try {
                    fd = fs.openSync(recordPath(key), 'r');
                    const buffer = Buffer.alloc(want);
                    let filled = 0;
                    while (filled < want) {
                        const read = fs.readSync(fd, buffer, filled, want - filled, classified.headLen + start + filled);
                        if (read === 0) {
                            break;
                        }
                        filled += read;
                    }
                    b64 = buffer.subarray(0, filled).toString('base64');
                } catch (error) {
                    if (error?.code === 'ENOENT') {
                        return failure(404, 'schedule-outbox-not-found', 'No such outbox record.');
                    }
                    throw new OutboxIoError(error?.code ?? 'EIO', `Could not read an outbox record: ${describeError(error)}`);
                } finally {
                    if (fd !== undefined) {
                        try {
                            fs.closeSync(fd);
                        } catch (error) {
                            log(`Could not close an outbox record: ${describeError(error)}`);
                        }
                    }
                }
            }
            return { status: 200, body: { b64, total } };
        });
    }

    function consume({ key, as, restoreGen }) {
        return guarded(() => {
            if (typeof key !== 'string' || !KEY_PATTERN.test(key)) {
                return failure(400, 'schedule-outbox-key', 'The record key is malformed.');
            }
            if (as !== 'deliver' && as !== 'dropped') {
                return failure(400, 'schedule-outbox-bad-request', 'as must be deliver or dropped.');
            }
            let expectedGen = null;
            if (as === 'deliver') {
                expectedGen = parseDecimal(restoreGen);
                if (expectedGen === null) {
                    return failure(400, 'schedule-outbox-bad-request', 'restoreGen must be a non-negative integer.');
                }
            }

            const notReady = state.holderReady('outbox');
            if (notReady !== null) {
                return notReady;
            }
            const guardRefusal = state.guardWrite('outbox', null);
            if (guardRefusal !== null) {
                return guardRefusal;
            }
            const view = state.outboxView();
            if (view.mode === 'unreadable') {
                return failure(409, 'schedule-unreadable', 'The schedule file cannot be read and is kept.');
            }
            const dropped = () => failure(409, 'schedule-outbox-dropped', 'The record was dropped by a restore.');
            if (expectedGen !== null && expectedGen !== view.g) {
                return dropped();
            }
            const head = readHead(key);
            if (head === null) {
                return { status: 200, body: { result: 'absent' } };
            }
            const classified = classifyRecord(head, contextOf(view), key, limits);
            if (classified.class === 'unreadable') {
                return failure(409, 'schedule-outbox-unreadable', 'The outbox record cannot be read and is kept.');
            }
            if (as === 'deliver' && classified.class === 'dropped') {
                return dropped();
            }
            if (as === 'dropped' && classified.class === 'deliver') {
                return failure(409, 'schedule-outbox-deliverable', 'The record is still deliverable.');
            }
            // The record never leaves while its waiting call stays.
            if (!releaseEntry(key, classified.header.needs?.includes('paused-call') === true)) {
                return failure(500, 'schedule-outbox-write-failed', 'The outbox record could not be removed.');
            }
            try {
                fs.unlinkSync(recordPath(key));
            } catch (error) {
                if (error?.code === 'ENOENT') {
                    return { status: 200, body: { result: 'absent' } };
                }
                log(`Could not remove the outbox record: ${describeError(error)}`);
                return failure(500, 'schedule-outbox-write-failed', 'The outbox record could not be removed.');
            }
            takes.delete(key);
            if (memo !== null && memo.gen === state.loadGeneration()) {
                memo.count -= 1;
                memo.bytes -= head.size;
            }
            const outcome = flushOutcome();
            if (outcome.failure) {
                return outcome.failure;
            }
            return { status: 200, body: { result: 'removed', flushed: outcome.flushed } };
        });
    }

    // One synchronous turn, with the guards of `consume(as: 'deliver')`. `by`
    // names the page; `free` lets its hold go.
    function take({ key, by, restoreGen, free }) {
        return guarded(() => {
            if (typeof key !== 'string' || !KEY_PATTERN.test(key)) {
                return failure(400, 'schedule-outbox-key', 'The record key is malformed.');
            }
            if (typeof by !== 'string' || !TAKER_PATTERN.test(by) || (free !== undefined && typeof free !== 'boolean')) {
                return failure(400, 'schedule-outbox-bad-request', 'by must be a UUID and free a boolean.');
            }
            const expectedGen = parseDecimal(restoreGen);
            if (expectedGen === null) {
                return failure(400, 'schedule-outbox-bad-request', 'restoreGen must be a non-negative integer.');
            }
            const notReady = state.holderReady('outbox');
            if (notReady !== null) {
                return notReady;
            }
            const guardRefusal = state.guardWrite('outbox', null);
            if (guardRefusal !== null) {
                return guardRefusal;
            }
            const view = state.outboxView();
            if (view.mode === 'unreadable') {
                return failure(409, 'schedule-unreadable', 'The schedule file cannot be read and is kept.');
            }
            const dropped = () => failure(409, 'schedule-outbox-dropped', 'The record was dropped by a restore.');
            if (expectedGen !== view.g) {
                return dropped();
            }
            const head = readHead(key);
            if (head === null) {
                return { status: 200, body: { result: 'absent' } };
            }
            const classified = classifyRecord(head, contextOf(view), key, limits);
            if (classified.class === 'unreadable') {
                return failure(409, 'schedule-outbox-unreadable', 'The outbox record cannot be read and is kept.');
            }
            if (classified.class === 'dropped') {
                return dropped();
            }
            const now = monoNow();
            const holder = takes.get(key);
            if (free === true) {
                if (holder !== undefined && holder.by === by) {
                    takes.delete(key);
                }
                return { status: 200, body: { result: 'free' } };
            }
            if (holder !== undefined && holder.by !== by && now < holder.until) {
                return { status: 200, body: { result: 'busy' } };
            }
            takes.set(key, { by, until: now + TAKE_MS });
            return { status: 200, body: { result: 'taken' } };
        });
    }

    return {
        append,
        list,
        readBody,
        consume,
        take,
        has,
        classOf,
        // Throws on a real failure; false where the platform cannot do it.
        syncDir: () => syncDirectory(dir),
        full,
        totals: () => {
            const { count, bytes } = totals();
            return { count, bytes };
        },
    };
}

module.exports = {
    OUTBOX_DIR,
    KEY_PATTERN,
    OUTBOX_LIMITS,
    MAX_RECORD_BYTES,
    REQUEST_LIMIT,
    KNOWN_NEEDS,
    TEMP_NAME_PATTERN,
    OutboxIoError,
    encodeRecord,
    classifyRecord,
    createScheduleOutbox,
};
