// The reminders the Node server sends by browser push: the
// `/api/push/reminders` routes of server.cjs and the timer that sends each one
// when it falls due. `save/__push-reminders.json`:
// `{"v":1,"epoch","items":[{id,rev,hash,base,due,slot,text,conversationId,state,reason,at}],...unknown members}`.
// `state` is waiting, sent, missed (with `reason` off or too-late) or gone. A
// gone entry is what a delete leaves and holds only id, base, state and at.
// `text` is kept only while an entry waits. `epoch` changes at each restore.
//
// No copy is held in memory: each change reads the file, decides and writes in
// one synchronous turn, and reads the bytes again right before the rename, so a
// second process is not overwritten. A file that cannot be parsed, has another
// version or a wrong shape is `unreadable`: it is kept byte for byte, nothing
// is sent and only a restore moves it aside. An I/O error is not `unreadable`:
// the next call reads again. Unknown members are kept.
//
// Writes need no lock; only the holder of the schedule lease sends. No reminder
// text, id or conversation id reaches a log line, and no text reaches an answer.
'use strict';

const crypto = require('crypto');
const path = require('path');
const { createPrivateJsonFile, describeError } = require('./privateJsonFile.cjs');

const FILE_NAME = '__push-reminders.json';
const FILE_LIMIT_BYTES = 1024 * 1024;
const BODY_LIMIT_BYTES = 256 * 1024;
const TEXT_LIMIT = 500;
const ID_LIMIT = 200;
const DAY_MS = 24 * 60 * 60 * 1000;
const GONE_KEPT_MS = 30 * DAY_MS;
const RETRY_ROUND_MS = 15 * 60 * 1000;
const MAX_WAIT_MS = 60 * 1000;
// The wait while something is overdue and another process holds the lease.
const CONTENDER_WAIT_MS = 10 * 1000;
const MIN_WAIT_MS = 1000;
const WRITE_ATTEMPTS = 3;
const HEX_HASH = /^[0-9a-f]{64}$/;
const SLOT_TEXT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const STATES = ['waiting', 'sent', 'missed', 'gone'];
// Members that only a version of a reminder has; a gone entry drops them.
const VERSION_MEMBERS = ['rev', 'hash', 'due', 'slot', 'text', 'conversationId', 'reason'];

const ERRORS = {
    'push-bad-request': [400, 'The request is not valid.'],
    'push-reminders-replaced': [409, 'A backup was restored on this server.'],
    'push-reminders-unreadable': [409, 'The stored reminders cannot be read and are kept.'],
    'push-reminders-write-failed': [500, 'The reminders could not be written.'],
    'push-io': [500, 'The stored reminders could not be accessed.'],
};

function failure(code) {
    const [status, error] = ERRORS[code];
    return { status, body: { error, code } };
}

const ok = (body) => ({ status: 200, body });

function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isText(value, limit) {
    return typeof value === 'string' && value.length > 0 && [...value].length <= limit;
}

function isBase(value) {
    return value === null || (typeof value === 'string' && [...value].length <= ID_LIMIT);
}

function isStoredItem(item) {
    if (!isPlainObject(item) || !isText(item.id, ID_LIMIT) || !STATES.includes(item.state)
        || !isBase(item.base) || !Number.isFinite(item.at)) {
        return false;
    }
    if (item.state === 'gone') {
        return true;
    }
    if (!Number.isFinite(item.rev) || typeof item.hash !== 'string' || !HEX_HASH.test(item.hash) || !Number.isFinite(item.due)) {
        return false;
    }
    return item.state !== 'waiting'
        || (typeof item.slot === 'string' && typeof item.text === 'string' && typeof item.conversationId === 'string');
}

function readPut(put) {
    if (!isPlainObject(put) || !isText(put.id, ID_LIMIT) || !Number.isFinite(put.rev)
        || typeof put.hash !== 'string' || !HEX_HASH.test(put.hash) || !Number.isFinite(put.due)
        || typeof put.slot !== 'string' || !SLOT_TEXT.test(put.slot)
        || !isText(put.text, TEXT_LIMIT) || !isText(put.conversationId, ID_LIMIT)) {
        return null;
    }
    const { id, rev, hash, due, slot, text, conversationId } = put;
    return { id, rev, hash, due, slot, text, conversationId };
}

// The body of a write with its three lists, or null.
function readWrite(body) {
    if (!isPlainObject(body) || typeof body.epoch !== 'string' || !isBase(body.base)) {
        return null;
    }
    const { epoch, base, gone = [], drop = [], put = [] } = body;
    if (!Array.isArray(gone) || !gone.every((id) => isText(id, ID_LIMIT))
        || !Array.isArray(drop) || !drop.every((entry) => isPlainObject(entry) && isText(entry.id, ID_LIMIT) && (entry.rev === null || Number.isFinite(entry.rev)))
        || !Array.isArray(put)) {
        return null;
    }
    const puts = put.map(readPut);
    return puts.includes(null) ? null : { epoch, base, gone, drop, put: puts };
}

function goneEntry(old, id, base, at) {
    const kept = { ...old };
    for (const name of VERSION_MEMBERS) {
        delete kept[name];
    }
    return { ...kept, id, base, state: 'gone', at };
}

// `items` after the gone, drop and put of `change`, in that order, with the
// puts that were refused. An entry of another `base` counts as absent for a put.
function applyChange(items, change, now) {
    const list = [...items];
    const refused = [];
    const indexOf = (id) => list.findIndex((item) => item.id === id);
    const set = (at, item) => {
        if (at < 0) {
            list.push(item);
        } else {
            list[at] = item;
        }
    };
    for (const id of change.gone) {
        const at = indexOf(id);
        if (at < 0 || list[at].state !== 'gone' || list[at].base !== change.base) {
            set(at, goneEntry(at < 0 ? {} : list[at], id, change.base, now));
        }
    }
    for (const { id, rev } of change.drop) {
        const at = indexOf(id);
        if (at >= 0 && (list[at].rev ?? null) === rev) {
            list.splice(at, 1);
        }
    }
    for (const put of change.put) {
        const at = indexOf(put.id);
        const old = at >= 0 && list[at].base === change.base ? list[at] : null;
        const waiting = { ...put, base: change.base, state: 'waiting', at: now };
        if (old === null) {
            set(at, waiting);
        } else if (old.state === 'gone') {
            refused.push({ id: put.id, reason: 'gone' });
        } else if (put.rev < old.rev || (put.rev === old.rev && put.hash !== old.hash)) {
            refused.push({ id: put.id, reason: 'older' });
        } else if (put.rev !== old.rev || old.state !== 'sent') {
            const next = { ...old, ...waiting };
            delete next.reason;
            const same = Object.keys(put).every((name) => old[name] === put[name]) && old.state === 'waiting';
            if (!same) {
                list[at] = next;
            }
        }
    }
    return { items: list, refused };
}

function listedOf(item) {
    const { id, rev, hash, base, due, state, at, reason } = item;
    return { id, rev, hash, base, due, state, at, reason };
}

// `push` is the module of push.cjs; `lease` is the schedule lease.
function createPushReminders({ fs, saveDir, push, lease, log = () => {}, randomBytes = crypto.randomBytes, wallNow = Date.now, timers = { setTimeout, clearTimeout } }) {
    const file = createPrivateJsonFile({ fs, saveDir, name: FILE_NAME, label: 'reminder', limitBytes: FILE_LIMIT_BYTES, randomBytes, log });
    // Rounds on their way, by id, rev and due time.
    const inFlight = new Set();
    // A round that failed waits: `id -> {rev, due, at}`.
    const retries = new Map();
    // Results that could not be written: `id -> {rev, state, reason}`.
    const pending = new Map();
    let timer = null;
    let unreadableLogged = false;

    function unreadable() {
        if (!unreadableLogged) {
            unreadableLogged = true;
            log(`${FILE_NAME} cannot be read. It is kept and no reminder is sent.`);
        }
        return { state: 'unreadable' };
    }

    // `{state: 'absent'}`, `{state: 'unreadable'}` or `{state: 'ok', doc, bytes}`;
    // throws when the file cannot be inspected.
    function readStore() {
        const found = file.read();
        if (found.state === 'absent') {
            return found;
        }
        if (found.state !== 'ok') {
            return unreadable();
        }
        let doc;
        try {
            doc = JSON.parse(found.bytes.toString('utf8'));
        } catch {
            return unreadable();
        }
        if (!isPlainObject(doc) || doc.v !== 1 || typeof doc.epoch !== 'string'
            || !Array.isArray(doc.items) || !doc.items.every(isStoredItem)) {
            return unreadable();
        }
        unreadableLogged = false;
        return { state: 'ok', doc, bytes: found.bytes };
    }

    function isUnchanged(store) {
        const found = file.read();
        return store.state === 'absent' ? found.state === 'absent' : found.state === 'ok' && found.bytes.equals(store.bytes);
    }

    // Reads the file, asks `decide(store)` for `{doc, result}` and writes `doc`,
    // or nothing when it is null. It starts over when another process wrote in
    // between, and throws when the file cannot be written.
    function commit(decide) {
        for (let attempt = 0; attempt < WRITE_ATTEMPTS; attempt++) {
            const store = readStore();
            const { doc, result } = decide(store);
            if (doc === null) {
                return result;
            }
            const now = wallNow();
            const items = doc.items.filter((item) => item.state !== 'gone' || now - item.at < GONE_KEPT_MS);
            const bytes = Buffer.from(JSON.stringify({ ...doc, items }), 'utf8');
            if (bytes.length > FILE_LIMIT_BYTES) {
                throw new Error('too large');
            }
            if (file.write(bytes, () => isUnchanged(store))) {
                return result;
            }
        }
        throw new Error('changed by another process');
    }

    function arm(delay) {
        if (timer !== null) {
            timers.clearTimeout(timer);
        }
        timer = timers.setTimeout(tick, delay);
        timer?.unref?.();
    }

    function answerOf(doc) {
        return { state: 'ok', epoch: doc?.epoch ?? '', devices: push.reminderDevices(), items: (doc?.items ?? []).map(listedOf) };
    }

    // The answer of a route, or the refusal for an error. Only the codes of the
    // errors are logged.
    function guarded(run, code) {
        try {
            return run();
        } catch (error) {
            const refusal = error?.code === 'push-io' ? 'push-io' : code;
            log(`${FILE_NAME}: ${refusal}, ${describeError(error)}`);
            return failure(refusal);
        }
    }

    function list() {
        return guarded(() => {
            const store = readStore();
            if (store.state === 'unreadable') {
                return ok({ state: 'unreadable', epoch: '', devices: push.reminderDevices(), items: [] });
            }
            return ok(answerOf(store.doc));
        }, 'push-io');
    }

    function write(body) {
        return guarded(() => {
            const change = readWrite(body);
            if (change === null) {
                return failure('push-bad-request');
            }
            // Read first: a device list that cannot be read stops the write.
            const devices = push.reminderDevices();
            const answer = commit((store) => {
                if (store.state === 'unreadable') {
                    return { doc: null, result: failure('push-reminders-unreadable') };
                }
                const doc = store.doc ?? { v: 1, epoch: '', items: [] };
                if (change.epoch !== doc.epoch) {
                    return { doc: null, result: failure('push-reminders-replaced') };
                }
                const { items, refused } = applyChange(doc.items, change, wallNow());
                const changed = JSON.stringify(items) !== JSON.stringify(doc.items);
                return {
                    doc: changed ? { ...doc, items } : null,
                    result: ok({ state: 'ok', epoch: doc.epoch, devices, items: items.map(listedOf), refused }),
                };
            });
            if (answer.status === 200) {
                arm(MIN_WAIT_MS);
            }
            return answer;
        }, 'push-reminders-write-failed');
    }

    // Empties the list under a new epoch, so that nothing of replaced data is
    // sent and a page from before is refused. An unreadable file is moved aside.
    function clear() {
        return guarded(() => {
            let moved = false;
            if (readStore().state === 'unreadable') {
                fs.renameSync(file.filePath, path.join(saveDir, `${FILE_NAME}.kept-${randomBytes(8).toString('hex')}`));
                moved = true;
            }
            const epoch = commit((store) => {
                if (store.state === 'unreadable') {
                    throw new Error('unreadable');
                }
                if (store.state === 'absent' && !moved && !push.hasStore()) {
                    return { doc: null, result: '' };
                }
                const fresh = randomBytes(16).toString('hex');
                return { doc: { ...(store.doc ?? { v: 1 }), epoch: fresh, items: [] }, result: fresh };
            });
            retries.clear();
            pending.clear();
            return ok({ epoch });
        }, 'push-reminders-write-failed');
    }

    // Writes how a round ended into the entry, if it still waits in the version
    // that was sent. A result that cannot be written is kept for the next tick,
    // so that nothing is sent again meanwhile.
    function settle(id, result) {
        try {
            commit((store) => {
                const at = store.state === 'ok' ? store.doc.items.findIndex((item) => item.id === id) : -1;
                const item = at < 0 ? null : store.doc.items[at];
                if (item === null || item.rev !== result.rev || item.state !== 'waiting') {
                    return { doc: null, result: null };
                }
                const ended = { ...item, state: result.state, at: wallNow() };
                delete ended.text;
                if (result.reason !== undefined) {
                    ended.reason = result.reason;
                }
                return { doc: { ...store.doc, items: store.doc.items.map((other, index) => (index === at ? ended : other)) }, result: null };
            });
            pending.delete(id);
        } catch (error) {
            pending.set(id, result);
            log(`${FILE_NAME}: a result could not be written, ${describeError(error)}`);
        }
    }

    // Whether a push of this version may still go out: this process sends, and
    // the entry is neither edited, deleted nor gone with a restore. A version
    // already stored as sent goes on to the other devices.
    function stillWanted(entry) {
        if (!lease.isHolder()) {
            return false;
        }
        const store = readStore();
        return store.state === 'ok' && store.doc.items.some((item) => item.id === entry.id
            && item.rev === entry.rev && item.due === entry.due && item.state !== 'gone');
    }

    function startRound(entry, key) {
        const { id, rev, slot, due, text, conversationId } = entry;
        inFlight.add(key);
        push.remind({
            tag: `rem:${id}:${slot}:${rev}`,
            open: `remind:${conversationId}`,
            endsAt: due + DAY_MS,
            urgency: 'high',
            text,
            slot,
            due,
            stillWanted: () => stillWanted(entry),
        }).then((answer) => {
            inFlight.delete(key);
            if (answer === 'accepted') {
                settle(id, { rev, state: 'sent' });
            } else if (answer === 'off') {
                settle(id, { rev, state: 'missed', reason: 'off' });
            } else if (answer === 'failed' || answer === 'unknown') {
                retries.set(id, { rev, due, at: wallNow() + RETRY_ROUND_MS });
            }
        }).catch((error) => {
            inFlight.delete(key);
            log(`A reminder could not be sent: ${describeError(error)}`);
        });
    }

    // The time the entry may be tried again, 0 when it does not wait.
    function retryAt(entry) {
        const retry = retries.get(entry.id);
        return retry !== undefined && retry.rev === entry.rev && retry.due === entry.due ? retry.at : 0;
    }

    function waitFor(items, now) {
        let delay = MAX_WAIT_MS;
        for (const entry of items) {
            if (entry.state !== 'waiting') {
                continue;
            }
            const next = Math.max(entry.due, retryAt(entry));
            if (next > now) {
                delay = Math.min(delay, next - now);
            } else if (!lease.isHolder()) {
                delay = Math.min(delay, CONTENDER_WAIT_MS);
            }
        }
        return Math.max(MIN_WAIT_MS, delay);
    }

    function sendDue(items, now) {
        for (const entry of items) {
            const key = `${entry.id}\n${entry.rev}\n${entry.due}`;
            if (entry.state !== 'waiting' || entry.due > now || inFlight.has(key) || pending.get(entry.id)?.rev === entry.rev) {
                continue;
            }
            if (now - entry.due > DAY_MS) {
                settle(entry.id, { rev: entry.rev, state: 'missed', reason: 'too-late' });
            } else if (retryAt(entry) <= now) {
                startRound(entry, key);
            }
        }
    }

    // One look at the list. The file is the sign that this server sends
    // reminders: without it no lease is taken.
    function tick() {
        let delay = MAX_WAIT_MS;
        try {
            if (file.read().state === 'absent') {
                return;
            }
            lease.ensure();
            for (const [id, result] of [...pending]) {
                settle(id, result);
            }
            // Read after the kept results are in, so that none is sent again.
            const store = readStore();
            if (store.state !== 'ok') {
                return;
            }
            const now = wallNow();
            if (lease.isHolder()) {
                sendDue(store.doc.items, now);
            }
            delay = waitFor(store.doc.items, now);
        } catch (error) {
            log(`The reminder timer could not run: ${describeError(error)}`);
        } finally {
            arm(delay);
        }
    }

    // A device turned push on: what waits for one is tried now.
    function wake() {
        retries.clear();
        tick();
    }

    return { sweepTemps: file.sweepTemps, list, write, clear, start: tick, tick, wake };
}

module.exports = {
    BODY_LIMIT_BYTES,
    FILE_LIMIT_BYTES,
    createPushReminders,
};
