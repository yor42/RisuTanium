// The schedule lease: `save/__schedule.lock` names at most one live holder of
// the server-owned schedule file. It is a lease on raw bytes and a monotonic
// clock, not on wall time: a contender takes a lock over only after it has seen
// the same bytes for a whole stale period, and a holder stops writing before
// that period can have elapsed for anyone watching it (the self-fence).
//
// Everything here is synchronous and injected (fs, clocks, random source,
// timers), so a holder's check-then-rename runs in one JS turn and tests drive
// each transition deterministically. No entry point throws: a filesystem error
// leaves the lease where it was and is logged.
'use strict';

const os = require('os');
const path = require('path');

const LOCK_NAME = '__schedule.lock';
const LOCK_TEMP_PATTERN = /^__schedule\.lock\.tmp-[0-9a-f]{16}$/;
const DEFAULT_PERIODS = Object.freeze({ refreshMs: 60000, staleMs: 180000, pollMs: 30000 });
// A contender honours the stale period a lock declares, up to this bound, so a
// holder with a longer period is not taken over early and a hostile lock cannot
// park the schedule forever.
const DECLARED_STALE_CAP_MS = 1800000;
const DEFAULT_TRIGGER_NAMES = Object.freeze(['__schedule-state.json', '__schedule-runner.json', '__schedule-runner-code.request']);

function describeError(error) {
    return error?.code ?? error?.message ?? String(error);
}

function noop() {}

// The lock's content. `pid`, `host` and `startedAt` are diagnostics for a
// person reading the file; no rule ever judges them.
function encodeLock({ nonce, lockBeat, refreshMs, staleMs, pid, host, startedAt }) {
    return JSON.stringify({ v: 1, nonce, lockBeat, refreshMs, staleMs, pid, host, startedAt });
}

function parseLock(buffer) {
    try {
        const parsed = JSON.parse(Buffer.isBuffer(buffer) ? buffer.toString('utf8') : String(buffer));
        if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
            return parsed;
        }
    } catch {
        // Not JSON: not a lock this build understands.
    }
    return null;
}

// The stale period a v1 lock declares, or null for anything else (empty,
// garbage, another version, a period that is not a positive safe integer).
function parseDeclaredStaleMs(buffer) {
    const parsed = parseLock(buffer);
    if (parsed === null || parsed.v !== 1) {
        return null;
    }
    const declared = parsed.staleMs;
    return Number.isSafeInteger(declared) && declared > 0 ? declared : null;
}

function nonceOf(buffer) {
    const parsed = parseLock(buffer);
    if (parsed === null || parsed.v !== 1 || typeof parsed.nonce !== 'string' || parsed.nonce === '') {
        return null;
    }
    return parsed.nonce;
}

// A stale period under two refresh periods leaves no room for one missed
// refresh, so the defaults replace the configured set.
function resolvePeriods({ refreshMs, staleMs, pollMs }, log = noop) {
    if (staleMs < 2 * refreshMs) {
        log(`The schedule lock periods (refresh ${refreshMs} ms, stale ${staleMs} ms) leave no room for a missed refresh; using the defaults.`);
        return { ...DEFAULT_PERIODS };
    }
    return { refreshMs, staleMs, pollMs };
}

function writeAll(fs, fd, buffer) {
    let offset = 0;
    while (offset < buffer.length) {
        offset += fs.writeSync(fd, buffer, offset, buffer.length - offset);
    }
}

function createScheduleLease(options) {
    const {
        fs,
        saveDir,
        monoNow,
        wallNow = Date.now,
        randomBytes,
        hostname = '',
        pid = 0,
        timers = { setTimeout, clearTimeout },
        autoTimers = true,
        log = noop,
        triggerNames = DEFAULT_TRIGGER_NAMES,
    } = options;
    const periods = options.periods ?? DEFAULT_PERIODS;
    const { refreshMs, staleMs, pollMs } = periods;
    // A holder that has not confirmed its lock for this long stops writing: a
    // contender watching it cannot yet have counted a whole stale period.
    const fenceMs = staleMs - refreshMs;
    const lockPath = path.join(saveDir, LOCK_NAME);

    let currentState = 'idle';
    let nonce = null;
    let lockBeat = 0;
    let lastConfirmed = 0;
    let fencePassed = false;
    let lastBytes = null;
    let firstSeen = 0;
    let timer = null;
    let callbacks = {};

    function newNonce() {
        return randomBytes(16).toString('hex');
    }

    function newTempPath() {
        return path.join(saveDir, `${LOCK_NAME}.tmp-${randomBytes(8).toString('hex')}`);
    }

    function lockContent(forNonce, beat) {
        return encodeLock({
            nonce: forNonce,
            lockBeat: beat,
            refreshMs,
            staleMs,
            pid,
            host: hostname,
            startedAt: wallNow(),
        });
    }

    // Creates `target` exclusively with durable content.
    function writeNew(target, content) {
        const fd = fs.openSync(target, 'wx', 0o600);
        try {
            writeAll(fs, fd, Buffer.from(content, 'utf8'));
            fs.fsyncSync(fd);
        } finally {
            fs.closeSync(fd);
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

    function clearTimer() {
        if (timer !== null) {
            timers.clearTimeout(timer);
            timer = null;
        }
    }

    // One pending timer at most: it is cleared before any new one is set, so a
    // transition inside a tick and the tick's own re-arm leave exactly one.
    function arm() {
        clearTimer();
        if (!autoTimers) {
            return;
        }
        let delay = 0;
        if (currentState === 'holder') {
            delay = refreshMs;
        } else if (currentState === 'contender') {
            delay = pollMs;
        } else {
            return;
        }
        timer = timers.setTimeout(tick, delay);
        if (timer !== null && typeof timer === 'object' && typeof timer.unref === 'function') {
            timer.unref();
        }
    }

    function fire(name, ...args) {
        try {
            callbacks[name]?.(...args);
        } catch (error) {
            log(`The schedule lease callback ${name} failed: ${describeError(error)}`);
        }
    }

    // First sight of a lock's bytes: the stale count starts here.
    function noteLockBytes() {
        try {
            lastBytes = Buffer.from(fs.readFileSync(lockPath));
        } catch {
            lastBytes = null;
        }
        firstSeen = monoNow();
    }

    function becomeHolder(ownNonce) {
        nonce = ownNonce;
        lockBeat = 1;
        lastConfirmed = monoNow();
        fencePassed = false;
        currentState = 'holder';
        lastBytes = null;
        arm();
        fire('onAcquired');
    }

    function becomeContender() {
        currentState = 'contender';
        nonce = null;
        fencePassed = false;
        noteLockBytes();
        arm();
    }

    function loseHolder() {
        becomeContender();
        fire('onLost');
    }

    // Takes an absent lock exclusively: the temp is fully written first and then
    // hard-linked into place, so the lock never exists half written and only one
    // contender wins. Returns 'holder', 'contender' or 'io-error'; on 'holder'
    // the returned nonce is the lock's.
    function acquireAbsent() {
        const ownNonce = newNonce();
        const tmp = newTempPath();
        try {
            writeNew(tmp, lockContent(ownNonce, 1));
        } catch (error) {
            log(`Could not write the schedule lock temp: ${describeError(error)}`);
            unlinkQuietly(tmp);
            return { result: 'io-error' };
        }
        try {
            fs.linkSync(tmp, lockPath);
        } catch (error) {
            unlinkQuietly(tmp);
            if (error?.code === 'EEXIST') {
                return { result: 'contender' };
            }
            // No hard links here: create the lock itself exclusively.
            try {
                writeNew(lockPath, lockContent(ownNonce, 1));
            } catch (fallbackError) {
                if (fallbackError?.code === 'EEXIST') {
                    return { result: 'contender' };
                }
                log(`Could not create the schedule lock: ${describeError(fallbackError)}`);
                return { result: 'io-error' };
            }
            return { result: 'holder', nonce: ownNonce };
        }
        unlinkQuietly(tmp);
        return { result: 'holder', nonce: ownNonce };
    }

    // Acquires from idle or from a poll that found the lock absent.
    function tryAcquire() {
        const acquired = acquireAbsent();
        if (acquired.result === 'holder') {
            becomeHolder(acquired.nonce);
        } else if (acquired.result === 'contender') {
            becomeContender();
        }
        return acquired.result;
    }

    function startIfTriggered() {
        try {
            if (currentState !== 'idle') {
                return;
            }
            if (!triggerNames.some((name) => fs.existsSync(path.join(saveDir, name)))) {
                return;
            }
            tryAcquire();
        } catch (error) {
            log(`Could not start the schedule lease: ${describeError(error)}`);
        }
    }

    function ensure() {
        try {
            if (currentState === 'idle') {
                const result = tryAcquire();
                if (result === 'io-error') {
                    return { state: currentState, ioError: true };
                }
            }
            return { state: currentState, ioError: false };
        } catch (error) {
            log(`Could not acquire the schedule lease: ${describeError(error)}`);
            return { state: currentState, ioError: true };
        }
    }

    function refresh() {
        const tmp = newTempPath();
        try {
            writeNew(tmp, lockContent(nonce, lockBeat + 1));
        } catch (error) {
            log(`Could not write the schedule lock refresh: ${describeError(error)}`);
            unlinkQuietly(tmp);
            return;
        }
        let bytes;
        try {
            bytes = fs.readFileSync(lockPath);
        } catch (error) {
            unlinkQuietly(tmp);
            if (error?.code === 'ENOENT') {
                loseHolder();
            } else {
                log(`Could not read the schedule lock: ${describeError(error)}`);
            }
            return;
        }
        if (nonceOf(bytes) !== nonce) {
            unlinkQuietly(tmp);
            loseHolder();
            return;
        }
        try {
            fs.renameSync(tmp, lockPath);
        } catch (error) {
            log(`Could not refresh the schedule lock: ${describeError(error)}`);
            unlinkQuietly(tmp);
            return;
        }
        // Judged before the confirmation time moves, so a refresh that arrives
        // after the fence still tells the state to reload.
        if (monoNow() - lastConfirmed >= fenceMs) {
            fencePassed = true;
        }
        lockBeat += 1;
        lastConfirmed = monoNow();
        if (fencePassed) {
            fencePassed = false;
            fire('onRegained');
        }
    }

    function takeOver(bytes) {
        const takenNonce = newNonce();
        const tmp = newTempPath();
        try {
            writeNew(tmp, lockContent(takenNonce, 1));
            fs.renameSync(tmp, lockPath);
        } catch (error) {
            log(`Could not take over the schedule lock: ${describeError(error)}`);
            unlinkQuietly(tmp);
            return;
        }
        let back;
        try {
            back = fs.readFileSync(lockPath);
        } catch (error) {
            log(`Could not confirm the schedule lock takeover: ${describeError(error)}`);
            return;
        }
        if (nonceOf(back) === takenNonce) {
            becomeHolder(takenNonce);
            return;
        }
        lastBytes = Buffer.from(back);
        firstSeen = monoNow();
    }

    function poll() {
        let bytes;
        try {
            bytes = fs.readFileSync(lockPath);
        } catch (error) {
            if (error?.code === 'ENOENT') {
                tryAcquire();
            } else {
                log(`Could not read the schedule lock: ${describeError(error)}`);
            }
            return;
        }
        if (lastBytes === null || !bytes.equals(lastBytes)) {
            lastBytes = Buffer.from(bytes);
            firstSeen = monoNow();
            return;
        }
        // An empty, unparseable or newer-version lock declares nothing, so the
        // contender's own period applies. Only the raw bytes and the monotonic
        // clock decide; host, pid, startedAt and mtime are never read.
        const declared = parseDeclaredStaleMs(bytes) ?? staleMs;
        const staleFor = Math.max(staleMs, Math.min(declared, DECLARED_STALE_CAP_MS));
        if (monoNow() - firstSeen >= staleFor) {
            takeOver(bytes);
        }
    }

    function tick() {
        try {
            if (currentState === 'holder') {
                refresh();
            } else if (currentState === 'contender') {
                poll();
            }
        } catch (error) {
            log(`The schedule lease tick failed: ${describeError(error)}`);
        } finally {
            arm();
        }
    }

    function pastFence() {
        return monoNow() - lastConfirmed >= fenceMs;
    }

    // Run by every write immediately before its rename, in the same JS turn.
    function writeCheck() {
        try {
            if (currentState !== 'holder') {
                return 'foreign';
            }
            let bytes;
            try {
                bytes = fs.readFileSync(lockPath);
            } catch (error) {
                if (error?.code === 'ENOENT') {
                    loseHolder();
                    return 'foreign';
                }
                log(`Could not read the schedule lock: ${describeError(error)}`);
                return 'io-error';
            }
            if (nonceOf(bytes) !== nonce) {
                loseHolder();
                return 'foreign';
            }
            if (pastFence()) {
                fencePassed = true;
                return 'fenced';
            }
            return 'own';
        } catch (error) {
            log(`The schedule lock check failed: ${describeError(error)}`);
            return 'io-error';
        }
    }

    function isHolder() {
        if (currentState !== 'holder') {
            return false;
        }
        if (pastFence()) {
            fencePassed = true;
            return false;
        }
        return true;
    }

    // Removes the lock only when it carries this process's own nonce.
    function releaseSync() {
        try {
            clearTimer();
            if (nonce === null) {
                return;
            }
            let bytes;
            try {
                bytes = fs.readFileSync(lockPath);
            } catch (error) {
                if (error?.code !== 'ENOENT') {
                    log(`Could not read the schedule lock to release it: ${describeError(error)}`);
                }
                return;
            }
            if (nonceOf(bytes) === nonce) {
                fs.unlinkSync(lockPath);
            }
        } catch (error) {
            log(`Could not release the schedule lock: ${describeError(error)}`);
        }
    }

    return {
        setCallbacks(next) {
            callbacks = { ...next };
        },
        startIfTriggered,
        ensure,
        tick,
        writeCheck,
        isHolder,
        state: () => currentState,
        releaseSync,
        stop: clearTimer,
    };
}

// Releases the lock on every way the process ends that this code can see. A
// signal handler replaces the default action, so it always exits itself, with
// the conventional 128 + signal number. SIGHUP covers a closed terminal and,
// on Windows, a closed console window.
function installReleaseOnSignals({ proc, lease, exit }) {
    const release = () => {
        try {
            lease.releaseSync();
        } catch {
            // releaseSync contains its own errors; a throw must not skip the exit.
        }
    };
    for (const name of ['SIGTERM', 'SIGINT', 'SIGHUP']) {
        proc.on(name, () => {
            release();
            exit(128 + os.constants.signals[name]);
        });
    }
    proc.on('exit', release);
}

module.exports = {
    LOCK_NAME,
    LOCK_TEMP_PATTERN,
    DEFAULT_PERIODS,
    DECLARED_STALE_CAP_MS,
    encodeLock,
    parseDeclaredStaleMs,
    resolvePeriods,
    createScheduleLease,
    installReleaseOnSignals,
};
