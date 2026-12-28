// Browser push of the Node server: the `/api/push` routes of server.cjs and the
// sending of a push when a scheduled run stores a waiting question, or a
// blocked step of a schedule set to notify. `save/__push.json`:
// `{"v":1,"privateKey",
//   "devices":[{id,name,keyHash,endpoint,p256dh,auth,addedAt,texts}],...unknown members}`.
// The public key is derived from `privateKey`. `keyHash` is the sign-in key that
// added or last refreshed the device; a device of a key that is not on the list
// gets nothing and stays in the file. Unknown members are kept.
//
// No copy is held in memory: each operation reads the file and writes it in one
// synchronous turn, temp (0600), fsync, rename, directory sync. A file that
// cannot be parsed, has another version or a wrong shape is `unreadable`: it is
// kept byte for byte, nothing is sent and no route changes it. An I/O error is
// not `unreadable`: the next call reads again.
//
// A push is sent after the turn that stored the record, so a slow or failing
// push service never delays or changes the answer to the runner. No private
// key, full address, browser key or token reaches a log line or an answer, and no
// device name or text a log line, which names only the push service's host.
'use strict';

const crypto = require('crypto');
const path = require('path');
const { encryptContent, generatePrivateKey, isPublicKey, publicKeyOf, vapidHeader } = require('./pushCrypto.cjs');
const { isKindAllowed, literalHostKind } = require('./proxyPolicy.cjs');

const FILE_NAME = '__push.json';
const TEMP_RE = /^__push\.json\.tmp-[0-9a-f]{16}$/;
// The directory cannot be opened or synced on this platform.
const DIR_SYNC_UNSUPPORTED = ['EISDIR', 'EPERM', 'EINVAL'];
const FILE_LIMIT_BYTES = 1024 * 1024;
const BODY_LIMIT_BYTES = 16 * 1024;
const URL_LIMIT = 2048;
const NAME_LIMIT = 60;
const TEXT_LIMIT = 200;
const WAITING_LIMIT = 200;
const SEND_TIMEOUT_MS = 10 * 1000;
const RETRY_DELAYS_MS = Object.freeze([10 * 1000, 60 * 1000, 5 * 60 * 1000]);
const DAY_MS = 24 * 60 * 60 * 1000;
const TEST_MS = 60 * 1000;
const NOTICE_NAME_MAX = 60;
const HEX_ID = /^[0-9a-f]{32}$/;
const HEX_HASH = /^[0-9a-f]{64}$/;
const PRIVATE_KEY_TEXT = /^[A-Za-z0-9_-]{43}$/;
const P256DH_TEXT = /^[A-Za-z0-9_-]{87}$/;
const AUTH_TEXT = /^[A-Za-z0-9_-]{22}$/;

// Only public addresses, whatever the proxy of this server allows.
const PUSH_POLICY = Object.freeze({ allowLoopback: false, allowPrivate: false, allowPublic: true });

const ERRORS = {
    'push-bad-request': [400, 'The request is not valid.'],
    'push-unreadable': [409, 'The stored push devices cannot be read and are kept.'],
    'push-key-changed': [409, 'The push key of this server changed.'],
    'push-device-gone': [404, 'The device is not on the list.'],
    'push-io': [500, 'The stored push devices could not be accessed.'],
    'push-write-failed': [500, 'The push devices could not be written.'],
};

function failure(code) {
    const [status, error] = ERRORS[code];
    return { status, body: { error, code } };
}

const ok = (body) => ({ status: 200, body });

// Carries an error code to the route's answer; its message names no stored value.
class PushError extends Error {
    constructor(code, message) {
        super(message);
        this.name = 'PushError';
        this.code = code;
    }
}

function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// Never the message of an error: it can quote a request or an address. A timeout
// has a number as its code, which says less than its name.
function describeError(error) {
    return (typeof error?.code === 'string' ? error.code : error?.name) ?? 'unknown error';
}

function isText(value, limit) {
    return typeof value === 'string' && value.length > 0 && [...value].length <= limit;
}

function isStoredDevice(device) {
    return isPlainObject(device)
        && typeof device.id === 'string' && HEX_ID.test(device.id)
        && typeof device.name === 'string'
        && typeof device.keyHash === 'string' && HEX_HASH.test(device.keyHash)
        && typeof device.endpoint === 'string'
        && typeof device.p256dh === 'string' && P256DH_TEXT.test(device.p256dh)
        && typeof device.auth === 'string' && AUTH_TEXT.test(device.auth)
        && Number.isFinite(device.addedAt)
        && isPlainObject(device.texts) && typeof device.texts.waiting === 'string' && typeof device.texts.blocked === 'string';
}

// The derived public key, or null when `privateKey` is not a key.
function publicKeyOfText(privateKey) {
    if (typeof privateKey !== 'string' || !PRIVATE_KEY_TEXT.test(privateKey)) {
        return null;
    }
    try {
        return publicKeyOf(Buffer.from(privateKey, 'base64url')).toString('base64url');
    } catch {
        return null;
    }
}

function isHttpsAddress(endpoint) {
    try {
        return new URL(endpoint).protocol === 'https:';
    } catch {
        return false;
    }
}

// Whether `endpoint` may be stored. A name is judged when it is connected.
function isAllowedEndpoint(endpoint) {
    if (typeof endpoint !== 'string' || endpoint.length > URL_LIMIT || !isHttpsAddress(endpoint)) {
        return false;
    }
    const url = new URL(endpoint);
    const kind = literalHostKind(url.hostname);
    return url.username === '' && url.password === '' && (kind === null || isKindAllowed(kind, PUSH_POLICY));
}

// The members every add and refresh send, or null.
function readSubscription(body) {
    if (!isPlainObject(body)) {
        return null;
    }
    const { key, endpoint, p256dh, auth, texts } = body;
    if (typeof key !== 'string' || !isAllowedEndpoint(endpoint)
        || typeof p256dh !== 'string' || !P256DH_TEXT.test(p256dh) || !isPublicKey(Buffer.from(p256dh, 'base64url'))
        || typeof auth !== 'string' || !AUTH_TEXT.test(auth)
        || !isPlainObject(texts) || !isText(texts.waiting, TEXT_LIMIT) || !isText(texts.blocked, TEXT_LIMIT)) {
        return null;
    }
    return { key, endpoint, p256dh, auth, texts: { waiting: texts.waiting, blocked: texts.blocked } };
}

// The first line of a schedule's message, cut as the page's `noticeName` cuts it.
function noticeName(text) {
    if (typeof text !== 'string') {
        return '';
    }
    const first = text.split(/\r\n|\r|\n/, 1)[0].trim();
    const points = [...first];
    return points.length > NOTICE_NAME_MAX ? `${points.slice(0, NOTICE_NAME_MAX).join('')}…` : first;
}

function listedOf(device) {
    return { id: device.id, name: device.name, addedAt: device.addedAt };
}

// `requestChecked` is the server's checked transport; `isKnownKey` tells whether
// a sign-in key is on the list.
function createPush({ fs, saveDir, requestChecked, isKnownKey, log = () => {}, randomBytes = crypto.randomBytes, wallNow = Date.now, timers = { setTimeout } }) {
    const filePath = path.join(saveDir, FILE_NAME);
    let waiting = 0;
    let unreadableLogged = false;

    function sweepTemps() {
        try {
            for (const name of fs.readdirSync(saveDir)) {
                if (TEMP_RE.test(name)) {
                    fs.unlinkSync(path.join(saveDir, name));
                }
            }
        } catch (error) {
            log(`Could not remove a leftover push temp: ${describeError(error)}`);
        }
    }

    function unreadable() {
        if (!unreadableLogged) {
            unreadableLogged = true;
            log(`${FILE_NAME} cannot be read. It is kept and no push is sent.`);
        }
        return { state: 'unreadable' };
    }

    // `{state: 'absent'}`, `{state: 'unreadable'}` or `{state: 'ok', doc, publicKey}`;
    // throws a `push-io` PushError when the file cannot be inspected.
    function readStore() {
        let bytes;
        try {
            const stats = fs.statSync(filePath);
            if (!stats.isFile() || stats.size > FILE_LIMIT_BYTES) {
                return unreadable();
            }
            bytes = fs.readFileSync(filePath);
        } catch (error) {
            if (error?.code === 'ENOENT') {
                return { state: 'absent' };
            }
            throw new PushError('push-io', `Could not read ${FILE_NAME}: ${describeError(error)}`);
        }
        let doc;
        try {
            doc = JSON.parse(bytes.toString('utf8'));
        } catch {
            return unreadable();
        }
        if (!isPlainObject(doc) || doc.v !== 1 || !Array.isArray(doc.devices) || !doc.devices.every(isStoredDevice)) {
            return unreadable();
        }
        const publicKey = publicKeyOfText(doc.privateKey);
        if (publicKey === null) {
            return unreadable();
        }
        unreadableLogged = false;
        return { state: 'ok', doc, publicKey };
    }

    function syncDirectory() {
        let fd;
        try {
            fd = fs.openSync(saveDir, 'r');
            fs.fsyncSync(fd);
        } catch (error) {
            // The rename has committed the write; only its durability is unknown.
            if (!DIR_SYNC_UNSUPPORTED.includes(error?.code)) {
                log(`Could not sync the save folder after writing ${FILE_NAME}: ${describeError(error)}`);
            }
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

    // Replaces the file with `doc`, or throws a `push-write-failed` PushError
    // and leaves the old one. A document this module would refuse to read is
    // never written.
    function writeStore(doc) {
        const bytes = Buffer.from(JSON.stringify(doc), 'utf8');
        if (bytes.length > FILE_LIMIT_BYTES) {
            throw new PushError('push-write-failed', `${FILE_NAME} would be too large.`);
        }
        const tmp = path.join(saveDir, `${FILE_NAME}.tmp-${randomBytes(8).toString('hex')}`);
        try {
            const fd = fs.openSync(tmp, 'wx', 0o600);
            try {
                let offset = 0;
                while (offset < bytes.length) {
                    offset += fs.writeSync(fd, bytes, offset, bytes.length - offset);
                }
                fs.fsyncSync(fd);
            } finally {
                fs.closeSync(fd);
            }
            fs.renameSync(tmp, filePath);
        } catch (error) {
            try {
                fs.unlinkSync(tmp);
            } catch (unlinkError) {
                if (unlinkError?.code !== 'ENOENT') {
                    log(`Could not remove a push temp: ${describeError(unlinkError)}`);
                }
            }
            throw new PushError('push-write-failed', `Could not write ${FILE_NAME}: ${describeError(error)}`);
        }
        syncDirectory();
    }

    function answerFailure(error) {
        if (error instanceof PushError) {
            log(error.message);
            return failure(error.code);
        }
        throw error;
    }

    function guarded(run) {
        try {
            return run();
        } catch (error) {
            return answerFailure(error);
        }
    }

    function list() {
        return guarded(() => {
            const store = readStore();
            if (store.state === 'unreadable') {
                return ok({ state: 'unreadable', devices: [] });
            }
            return ok({ state: 'ok', devices: store.state === 'ok' ? store.doc.devices.map(listedOf) : [] });
        });
    }

    function publicKey() {
        return guarded(() => {
            const store = readStore();
            if (store.state === 'unreadable') {
                return failure('push-unreadable');
            }
            if (store.state === 'ok') {
                return ok({ publicKey: store.publicKey });
            }
            const privateKey = generatePrivateKey().toString('base64url');
            writeStore({ v: 1, privateKey, devices: [] });
            return ok({ publicKey: publicKeyOfText(privateKey) });
        });
    }

    // The store of a request that names the key it subscribed with: `{store}`, or
    // `{refusal}` before any device is looked at.
    function storeForKey(key) {
        const store = readStore();
        if (store.state === 'unreadable') {
            return { refusal: failure('push-unreadable') };
        }
        if (store.state === 'absent' || store.publicKey !== key) {
            return { refusal: failure('push-key-changed') };
        }
        return { store };
    }

    // Writes `updated` in place of `device`, only when something changed.
    function replaceDevice(doc, device, updated) {
        if (JSON.stringify(updated) !== JSON.stringify(device)) {
            writeStore({ ...doc, devices: doc.devices.map((other) => (other === device ? updated : other)) });
        }
    }

    function updatedDevice(device, subscription, keyHash) {
        const { endpoint, p256dh, auth, texts } = subscription;
        return { ...device, keyHash, endpoint, p256dh, auth, texts: { ...device.texts, ...texts } };
    }

    function add(body, keyHash) {
        return guarded(() => {
            const subscription = readSubscription(body);
            if (subscription === null || !isText(body.name, NAME_LIMIT)) {
                return failure('push-bad-request');
            }
            const { store, refusal } = storeForKey(subscription.key);
            if (refusal !== undefined) {
                return refusal;
            }
            const { doc } = store;
            const same = doc.devices.find((device) => device.endpoint === subscription.endpoint);
            if (same !== undefined) {
                replaceDevice(doc, same, updatedDevice(same, subscription, keyHash));
                return ok({ id: same.id });
            }
            const { endpoint, p256dh, auth, texts } = subscription;
            const id = randomBytes(16).toString('hex');
            writeStore({ ...doc, devices: [...doc.devices, { id, name: body.name, keyHash, endpoint, p256dh, auth, addedAt: wallNow(), texts }] });
            return ok({ id });
        });
    }

    // Never creates an entry: a removed device does not come back this way.
    function refresh(id, body, keyHash) {
        return guarded(() => {
            const subscription = readSubscription(body);
            if (subscription === null || !HEX_ID.test(id)) {
                return failure('push-bad-request');
            }
            const { store, refusal } = storeForKey(subscription.key);
            if (refusal !== undefined) {
                return refusal;
            }
            const device = store.doc.devices.find((other) => other.id === id);
            if (device === undefined) {
                return failure('push-device-gone');
            }
            replaceDevice(store.doc, device, updatedDevice(device, subscription, keyHash));
            return ok({ ok: true });
        });
    }

    // The stored device `id` for a route that changes or tests it: `{store, device}`
    // or `{refusal}`.
    function findDevice(id) {
        const store = readStore();
        if (store.state === 'unreadable') {
            return { refusal: failure('push-unreadable') };
        }
        const device = store.state === 'ok' ? store.doc.devices.find((other) => other.id === id) : undefined;
        return device === undefined ? { refusal: failure('push-device-gone') } : { store, device };
    }

    function rename(id, body) {
        return guarded(() => {
            if (!HEX_ID.test(id) || !isPlainObject(body) || !isText(body.name, NAME_LIMIT)) {
                return failure('push-bad-request');
            }
            const { store, device, refusal } = findDevice(id);
            if (refusal !== undefined) {
                return refusal;
            }
            replaceDevice(store.doc, device, { ...device, name: body.name });
            return ok({ ok: true });
        });
    }

    function remove(id) {
        return guarded(() => {
            if (!HEX_ID.test(id)) {
                return failure('push-bad-request');
            }
            const store = readStore();
            if (store.state === 'unreadable') {
                return failure('push-unreadable');
            }
            const devices = store.state === 'ok' ? store.doc.devices.filter((device) => device.id !== id) : [];
            const removed = store.state === 'ok' && devices.length !== store.doc.devices.length;
            if (removed) {
                writeStore({ ...store.doc, devices });
            }
            return ok({ removed });
        });
    }

    // Removes a device the push service has given up, unless it was subscribed
    // anew while the push was on its way.
    function removeGone(id, endpoint) {
        const store = readStore();
        if (store.state !== 'ok') {
            return;
        }
        const devices = store.doc.devices.filter((device) => device.id !== id || device.endpoint !== endpoint);
        if (devices.length !== store.doc.devices.length) {
            writeStore({ ...store.doc, devices });
        }
    }

    // One try. `{result: 'sent' | 'gone' | 'blocked' | 'busy' | 'refused' | 'unreachable', detail}`,
    // `detail` being a status or an error code.
    async function sendOnce(privateKeyText, device, message) {
        const { endpoint } = device;
        if (!isHttpsAddress(endpoint)) {
            return { result: 'blocked', detail: 'not-https' };
        }
        const privateKey = Buffer.from(privateKeyText, 'base64url');
        const body = encryptContent({
            plaintext: Buffer.from(JSON.stringify(message.content), 'utf8'),
            publicKey: Buffer.from(device.p256dh, 'base64url'),
            auth: Buffer.from(device.auth, 'base64url'),
        });
        const headers = {
            'content-encoding': 'aes128gcm',
            'content-type': 'application/octet-stream',
            ttl: String(Math.max(0, Math.ceil((message.endsAt - wallNow()) / 1000))),
            urgency: message.urgency,
            authorization: vapidHeader({ privateKey, endpoint, nowMs: wallNow() }),
        };
        let response;
        try {
            response = await requestChecked(endpoint, {
                method: 'POST',
                headers,
                body,
                signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
                policy: PUSH_POLICY,
                maxRedirects: 0,
            });
        } catch (error) {
            const blocked = error?.code === 'PROXY_DESTINATION_BLOCKED' || error?.code === 'PROXY_URL_INVALID';
            return { result: blocked ? 'blocked' : 'unreachable', detail: describeError(error) };
        }
        response.body.destroy();
        const { status } = response;
        let result = 'refused';
        if (status >= 200 && status < 300) {
            result = 'sent';
        } else if (status === 404 || status === 410) {
            result = 'gone';
        } else if (status === 429 || status >= 500) {
            result = 'busy';
        }
        return { result, detail: status };
    }

    const shortId = (device) => device.id.slice(0, 8);
    const hostOf = (endpoint) => {
        try {
            return new URL(endpoint).hostname;
        } catch {
            return 'an invalid address';
        }
    };

    // Ends every failure of a send in one log line, so that nothing behind a hook
    // can end the process.
    function run(task) {
        Promise.resolve().then(task).catch((error) => log(`A push could not be handled: ${error instanceof PushError ? error.message : describeError(error)}`));
    }

    // The next try of `job`: the device is read again, and one that was removed,
    // subscribed anew or signed out ends it.
    async function deliver(job) {
        let again = false;
        try {
            if (job.tries > 0 && wallNow() >= job.notice.endsAt) {
                return;
            }
            const store = readStore();
            const device = store.state === 'ok'
                ? store.doc.devices.find((other) => other.id === job.id && other.endpoint === job.endpoint
                    && other.p256dh === job.p256dh && other.auth === job.auth)
                : undefined;
            if (device === undefined || !isKnownKey(device.keyHash)) {
                return;
            }
            const { notice } = job;
            const outcome = await sendOnce(store.doc.privateKey, device, {
                content: { v: 1, title: device.texts[notice.kind], body: notice.body, tag: notice.tag, open: notice.open },
                endsAt: notice.endsAt,
                urgency: notice.urgency,
            });
            if (outcome.result === 'sent') {
                return;
            }
            log(`Device ${shortId(device)}, ${hostOf(device.endpoint)}: ${outcome.result} (${outcome.detail}).`);
            if (outcome.result === 'gone') {
                removeGone(job.id, job.endpoint);
                return;
            }
            const delay = RETRY_DELAYS_MS[job.tries];
            if ((outcome.result === 'busy' || outcome.result === 'unreachable') && delay !== undefined && wallNow() + delay < notice.endsAt) {
                again = true;
                const timer = timers.setTimeout(() => run(() => deliver({ ...job, tries: job.tries + 1 })), delay);
                timer?.unref?.();
            }
        } finally {
            if (!again) {
                waiting -= 1;
            }
        }
    }

    // Queues one push per device of a signed-in key. `notice.kind` names the
    // device's own title, `waiting` or `blocked`.
    function dispatch(notice) {
        const store = readStore();
        if (store.state !== 'ok') {
            return;
        }
        for (const device of store.doc.devices) {
            if (!isKnownKey(device.keyHash)) {
                continue;
            }
            if (waiting >= WAITING_LIMIT) {
                log(`Device ${shortId(device)}: too many pushes are waiting, one was dropped.`);
                continue;
            }
            waiting += 1;
            const { id, endpoint, p256dh, auth } = device;
            run(() => deliver({ id, endpoint, p256dh, auth, notice, tries: 0 }));
        }
    }

    // A waiting question was stored. Only the first line of the schedule's message
    // is read from it, never the call it asks about.
    function questionStored({ key, firstQuestion, expires, blob }) {
        setImmediate(() => run(() => dispatch({
            kind: 'waiting',
            body: noticeName(blob?.text),
            tag: firstQuestion > 1 ? `risu-pause-${key}#${firstQuestion}` : `risu-pause-${key}`,
            open: `pause:${key}`,
            endsAt: expires,
            urgency: 'high',
        })));
    }

    // An outbox record was stored. Only a schedule set to notify with a blocked
    // step sends; the reasons stay in the app.
    function recordStored(header) {
        setImmediate(() => run(() => {
            const blob = header?.blob;
            const tools = blob?.tools;
            if (!isPlainObject(tools) || tools.policy !== 'notify' || !Array.isArray(tools.exceptions) || tools.exceptions.length === 0) {
                return;
            }
            dispatch({
                kind: 'blocked',
                body: noticeName(blob.text),
                tag: `risu-tools-${header.key}`,
                open: `blocked:${typeof blob.conversationId === 'string' ? blob.conversationId : ''}`,
                endsAt: wallNow() + DAY_MS,
                urgency: 'normal',
            });
        }));
    }

    // One try with no retry. A device whose sign-in is gone is sent nothing.
    async function test(id, body) {
        try {
            if (!HEX_ID.test(id) || !isPlainObject(body) || !isText(body.text, TEXT_LIMIT)) {
                return failure('push-bad-request');
            }
            const { store, device, refusal } = findDevice(id);
            if (refusal !== undefined) {
                return refusal;
            }
            if (!isKnownKey(device.keyHash)) {
                return ok({ result: 'signed-out' });
            }
            const outcome = await sendOnce(store.doc.privateKey, device, {
                content: { v: 1, title: body.text, body: '', tag: 'risu-push-test', open: '' },
                endsAt: wallNow() + TEST_MS,
                urgency: 'high',
            });
            if (outcome.result !== 'sent') {
                log(`Device ${shortId(device)}, ${hostOf(device.endpoint)}: test ${outcome.result} (${outcome.detail}).`);
            }
            if (outcome.result === 'gone') {
                removeGone(device.id, device.endpoint);
            }
            return ok({ result: outcome.result });
        } catch (error) {
            return answerFailure(error);
        }
    }

    return { sweepTemps, list, publicKey, add, refresh, rename, remove, test, questionStored, recordStored };
}

module.exports = {
    BODY_LIMIT_BYTES,
    FILE_LIMIT_BYTES,
    PUSH_POLICY,
    WAITING_LIMIT,
    createPush,
};
