// The schedule runner's pairing: one browser key bound as "the runner".
//
// The supervisor asks for a code by creating `save/__schedule-runner-code.request`;
// the holder mints a 32-byte code, writes its hex to `save/__schedule-runner-code`
// and keeps only its sha256 and a monotonic expiry in memory. The runner enrols
// over a loopback socket with that code and its public-key hash. Enrol and
// unpair write the known keys before the binding `save/__schedule-runner.json`,
// so a fault or crash between the two writes converges on a retry. Every
// in-memory change follows its rename or unlink.
'use strict';

const path = require('path');
const crypto = require('crypto');

const BINDING_NAME = '__schedule-runner.json';
const CODE_NAME = '__schedule-runner-code';
const REQUEST_NAME = '__schedule-runner-code.request';
const TEMP_NAME_PATTERN = /^__schedule-runner(?:\.json|-code)\.tmp-[0-9a-f]{16}$/;
const HASH_PATTERN = /^[0-9a-f]{64}$/;
const ZONE_PATTERN = /^[A-Za-z0-9_+\-/]+$/;
const CODE_TTL_MS = 600000;
const BINDING_LIMIT_BYTES = 64 * 1024;
const DIR_SYNC_UNSUPPORTED = ['EISDIR', 'EPERM', 'EINVAL'];

class BindingIoError extends Error {
    constructor(code, message) {
        super(message ?? code);
        this.name = 'BindingIoError';
        this.code = code;
    }
}

function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function describeError(error) {
    return error?.code ?? error?.message ?? String(error);
}

function writeAll(fs, fd, buffer) {
    let offset = 0;
    while (offset < buffer.length) {
        offset += fs.writeSync(fd, buffer, offset, buffer.length - offset);
    }
}

function ipv4Loopback(text) {
    const match = /^127\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(text);
    return match !== null && match.slice(1).every((octet) => Number(octet) <= 255);
}

// The socket's peer address, never a proxy-supplied one.
function isLoopbackSocket(remoteAddress) {
    if (typeof remoteAddress !== 'string') {
        return false;
    }
    const text = remoteAddress.toLowerCase();
    if (text === '::1') {
        return true;
    }
    if (text.startsWith('::ffff:')) {
        return ipv4Loopback(text.slice('::ffff:'.length));
    }
    return ipv4Loopback(text);
}

function sha256(buffer) {
    return crypto.createHash('sha256').update(buffer).digest();
}

const REFUSED = Object.freeze({ status: 400, body: Object.freeze({ error: 'Pairing refused', code: 'schedule-enrol-refused' }) });
const REPLACED = Object.freeze({ status: 403, body: Object.freeze({ error: 'Runner replaced', code: 'replaced' }) });

function refused() {
    return { status: REFUSED.status, body: { ...REFUSED.body } };
}

function replaced() {
    return { status: REPLACED.status, body: { ...REPLACED.body } };
}

function createRunnerBinding({ fs, saveDir, lease, state, knownKeys, monoNow, wallNow = Date.now, randomBytes = crypto.randomBytes, timers = { setTimeout, clearTimeout }, pollMs = 10000, log = () => {} }) {
    const bindingPath = path.join(saveDir, BINDING_NAME);
    const codePath = path.join(saveDir, CODE_NAME);
    const requestPath = path.join(saveDir, REQUEST_NAME);
    const loggedCodes = new Set();
    // `{hash: Buffer, expiresAt}` for the code minted in this acquisition.
    let held = null;
    let lastBeat = null;
    let seenAcquisition = -1;
    let timer = null;

    function logOnce(code, message) {
        if (!loggedCodes.has(code)) {
            loggedCodes.add(code);
            log(message);
        }
    }

    function unlinkQuietly(target) {
        try {
            fs.unlinkSync(target);
        } catch (error) {
            if (error?.code !== 'ENOENT') {
                log(`Could not remove ${path.basename(target)}: ${describeError(error)}`);
            }
        }
    }

    function syncDirectory() {
        let fd;
        try {
            fd = fs.openSync(saveDir, 'r');
            fs.fsyncSync(fd);
        } catch (error) {
            if (!DIR_SYNC_UNSUPPORTED.includes(error?.code)) {
                throw error;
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

    // temp (wx, 0600), write, fsync, close, rename; the temp is removed when
    // any step fails.
    function writeAtomic(target, prefix, bytes) {
        const tmp = path.join(saveDir, `${prefix}.tmp-${randomBytes(8).toString('hex')}`);
        let fd;
        try {
            fd = fs.openSync(tmp, 'wx', 0o600);
            try {
                writeAll(fs, fd, bytes);
                fs.fsyncSync(fd);
            } finally {
                const open = fd;
                fd = undefined;
                fs.closeSync(open);
            }
            fs.renameSync(tmp, target);
        } catch (error) {
            unlinkQuietly(tmp);
            throw error;
        }
    }

    // Temps and a leftover code file go only when this process has just become
    // the holder, so a code never outlives the acquisition that minted it.
    function syncAcquisition() {
        const count = state.acquisitionCount();
        if (count === seenAcquisition) {
            return;
        }
        seenAcquisition = count;
        held = null;
        let names;
        try {
            names = fs.readdirSync(saveDir);
        } catch (error) {
            log(`Could not list the save folder to sweep pairing files: ${describeError(error)}`);
            return;
        }
        for (const name of names) {
            if (name === CODE_NAME || TEMP_NAME_PATTERN.test(name)) {
                unlinkQuietly(path.join(saveDir, name));
            }
        }
    }

    // `{state: 'absent'}`, `{state: 'unreadable'}` or `{state: 'ok', keyHash}`;
    // throws BindingIoError when the file cannot be inspected.
    function readBinding() {
        let stats;
        try {
            stats = fs.statSync(bindingPath);
        } catch (error) {
            if (error?.code === 'ENOENT') {
                return { state: 'absent' };
            }
            throw new BindingIoError(error?.code ?? 'EIO', `Could not stat the runner binding: ${describeError(error)}`);
        }
        if (!stats.isFile()) {
            throw new BindingIoError('ENOTFILE', 'The runner binding is not a regular file.');
        }
        if (stats.size > BINDING_LIMIT_BYTES) {
            logOnce('binding-unreadable', 'The runner binding file is unreadable and is kept.');
            return { state: 'unreadable' };
        }
        let text;
        try {
            text = fs.readFileSync(bindingPath).toString('utf8');
        } catch (error) {
            if (error?.code === 'ENOENT') {
                return { state: 'absent' };
            }
            throw new BindingIoError(error?.code ?? 'EIO', `Could not read the runner binding: ${describeError(error)}`);
        }
        let parsed;
        try {
            parsed = JSON.parse(text);
        } catch {
            parsed = null;
        }
        if (!isPlainObject(parsed) || parsed.v !== 1 || typeof parsed.keyHash !== 'string' || !HASH_PATTERN.test(parsed.keyHash)) {
            logOnce('binding-unreadable', 'The runner binding file is unreadable and is kept.');
            return { state: 'unreadable' };
        }
        return { state: 'ok', keyHash: parsed.keyHash };
    }

    // Never throws: capability reporting must not fail on a bad binding file.
    function scheduleRunnerPaired() {
        try {
            return readBinding().state === 'ok';
        } catch (error) {
            logOnce(`paired:${describeError(error)}`, `Could not read the runner binding: ${describeError(error)}`);
            return false;
        }
    }

    // Throws BindingIoError, so a runner-only or viewer-only route fails closed.
    function isRunnerKey(keyHash) {
        const binding = readBinding();
        return binding.state === 'ok' && typeof keyHash === 'string' && binding.keyHash === keyHash;
    }

    function mint() {
        const ensured = lease.ensure();
        if (ensured.ioError || !lease.isHolder()) {
            return;
        }
        syncAcquisition();
        held = null;
        try {
            fs.unlinkSync(requestPath);
        } catch (error) {
            log(`Could not remove the pairing request: ${describeError(error)}`);
            return;
        }
        const raw = randomBytes(32);
        try {
            writeAtomic(codePath, CODE_NAME, Buffer.from(raw.toString('hex'), 'utf8'));
        } catch (error) {
            log(`Could not write the pairing code file: ${describeError(error)}`);
            return;
        }
        held = { hash: sha256(raw), expiresAt: monoNow() + CODE_TTL_MS };
    }

    function pollOnce() {
        if (lease.isHolder()) {
            syncAcquisition();
        }
        if (fs.existsSync(requestPath)) {
            mint();
        }
    }

    function poll() {
        timer = null;
        try {
            pollOnce();
        } catch (error) {
            log(`The pairing check failed: ${describeError(error)}`);
        }
        arm();
    }

    function arm() {
        if (timer !== null) {
            return;
        }
        timer = timers.setTimeout(poll, pollMs);
        if (typeof timer?.unref === 'function') {
            timer.unref();
        }
    }

    function start() {
        arm();
    }

    function stop() {
        if (timer !== null) {
            timers.clearTimeout(timer);
            timer = null;
        }
    }

    function codeMatches(code) {
        if (held === null || monoNow() >= held.expiresAt) {
            return false;
        }
        return crypto.timingSafeEqual(sha256(Buffer.from(code, 'hex')), held.hash);
    }

    function writerRefusal() {
        const notReady = state.holderReady('runner');
        if (notReady !== null) {
            return notReady;
        }
        const check = lease.writeCheck();
        if (check === 'own') {
            return null;
        }
        if (check === 'io-error') {
            return { status: 500, body: { error: 'The schedule lock could not be checked.', code: 'schedule-lock-io' } };
        }
        return { status: 423, body: { error: 'schedule-lock', code: 'schedule-lock', kind: 'runner', reason: check === 'fenced' ? 'fenced' : 'lost' } };
    }

    // `keyHash` is the sha256 of `publicKey`, computed by the route. Every
    // refusal and every failure after the code is consumed answers the same
    // 400; a wrong code leaves the held one usable.
    function enrol({ remoteAddress, code, publicKey, keyHash }) {
        if (lease.isHolder()) {
            syncAcquisition();
        }
        if (!isPlainObject(publicKey) || typeof keyHash !== 'string' || !HASH_PATTERN.test(keyHash)) {
            return refused();
        }
        if (!isLoopbackSocket(remoteAddress) || typeof code !== 'string' || !HASH_PATTERN.test(code) || !codeMatches(code)) {
            return refused();
        }
        held = null;
        try {
            unlinkQuietly(codePath);
            if (writerRefusal() !== null) {
                return refused();
            }
            const previous = readBinding();
            let oldHash = null;
            if (previous.state === 'ok') {
                oldHash = previous.keyHash;
            } else if (previous.state === 'unreadable') {
                log('An unreadable runner binding is being replaced; the previously bound key cannot be removed.');
            }
            const before = knownKeys.list();
            const next = before.filter((hash) => oldHash === null || oldHash === keyHash || hash !== oldHash);
            if (!next.includes(keyHash)) {
                next.push(keyHash);
            }
            if (next.length !== before.length || next.some((hash, index) => hash !== before[index])) {
                knownKeys.replace(next);
            }
            writeAtomic(bindingPath, BINDING_NAME, Buffer.from(JSON.stringify({ v: 1, keyHash, pairedAt: wallNow() }), 'utf8'));
            syncDirectory();
            lastBeat = null;
            return { status: 200, body: { ok: true } };
        } catch (error) {
            log(`Pairing failed after the code was consumed: ${describeError(error)}`);
            return refused();
        }
    }

    // Null when the caller is the bound, known runner key; the 403 answer for
    // every other caller (the same bytes whether or not the key was ever
    // known). Throws BindingIoError.
    function heartbeatRefusal(keyHash) {
        if (isRunnerKey(keyHash) && knownKeys.includes(keyHash)) {
            return null;
        }
        return replaced();
    }

    function beat(keyHash, zone) {
        const refusal = heartbeatRefusal(keyHash);
        if (refusal !== null) {
            return refusal;
        }
        if (typeof zone !== 'string' || zone.length === 0 || zone.length > 64 || !ZONE_PATTERN.test(zone)) {
            return { status: 400, body: { error: 'The time zone is malformed.', code: 'schedule-runner-zone' } };
        }
        lastBeat = { at: monoNow(), zone };
        return { status: 204, body: null };
    }

    function status(keyHash) {
        const binding = readBinding();
        if (binding.state !== 'ok') {
            return { paired: false, isMe: false, heartbeatAgeMs: null, zone: null, holder: false };
        }
        return {
            paired: true,
            holder: lease.isHolder(),
            isMe: typeof keyHash === 'string' && keyHash === binding.keyHash,
            heartbeatAgeMs: lastBeat === null ? null : Math.max(0, monoNow() - lastBeat.at),
            zone: lastBeat === null ? null : lastBeat.zone,
        };
    }

    // The route has already refused the runner key. The known keys lose the
    // bound hash (every occurrence) before the binding goes, so a crash in
    // between leaves a binding that names an unknown key and a retry converges.
    function unpair() {
        const refusal = writerRefusal();
        if (refusal !== null) {
            return refusal;
        }
        const binding = readBinding();
        if (binding.state === 'absent') {
            return { status: 200, body: { result: 'absent' } };
        }
        try {
            if (binding.state === 'ok') {
                const before = knownKeys.list();
                const next = before.filter((hash) => hash !== binding.keyHash);
                if (next.length !== before.length) {
                    knownKeys.replace(next);
                }
            } else {
                log('An unreadable runner binding is removed by unpair; the previously bound key stays known.');
            }
            try {
                fs.unlinkSync(bindingPath);
            } catch (error) {
                if (error?.code !== 'ENOENT') {
                    throw error;
                }
            }
            syncDirectory();
        } catch (error) {
            log(`Could not unpair the runner: ${describeError(error)}`);
            return { status: 500, body: { error: 'The runner could not be unpaired.', code: 'schedule-runner-write-failed' } };
        }
        lastBeat = null;
        return { status: 200, body: { result: 'removed' } };
    }

    return {
        start,
        stop,
        pollOnce,
        enrol,
        scheduleRunnerPaired,
        isRunnerKey,
        heartbeatRefusal,
        beat,
        status,
        unpair,
        // Test seam: only the hash and expiry of the held code.
        heldSnapshot: () => (held === null ? null : { hash: held.hash.toString('hex'), expiresAt: held.expiresAt }),
    };
}

module.exports = {
    BINDING_NAME,
    CODE_NAME,
    REQUEST_NAME,
    BindingIoError,
    isLoopbackSocket,
    createRunnerBinding,
};
