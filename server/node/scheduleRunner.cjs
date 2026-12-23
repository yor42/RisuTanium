// The schedule runner supervisor: an operator-started process that runs headless
// Chrome or Chromium at `<URL>/#risu-runner`, pairs that page as the schedule
// runner and restarts the browser when it exits or stops responding. The server
// never starts it (it only reads the code file this process asks for), and it
// imports nothing from `src`: Node built-ins only.
//
// Security invariants:
// - The pairing code exists only as `Runtime.callFunctionOn` `arguments[0].value`.
//   It is never in argv, the environment, a URL, an evaluated expression, a log
//   line or a file this process writes.
// - The browser is driven through a pipe (`--remote-debugging-pipe`), never a
//   port, and always keeps its sandbox. Certificate errors are skipped only for
//   the server's own key, by SPKI pin.
// - Chromium's stderr is not read: nothing from it reaches the log.
//
// Exit codes: 1 gave up after repeated browser failures; 2 a setting was
// refused; 3 the browser could not confirm its sandbox (Docker runner); 4 the
// runner was unpaired or replaced; 129, 130 and 143 are SIGHUP, SIGINT and SIGTERM.
'use strict';

const childProcess = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { StringDecoder } = require('string_decoder');

const DEFAULT_PORT = 6001;
const SNAPSHOT_MS = 10000;
const STALL_MS = 180000;
const FAILED_EVALUATES = 3;
const NAVIGATE_RETRY_MS = 5000;
const GOOD_RUN_MS = 600000;
const GIVE_UP_AT = 11;
const BACKOFF_SECONDS = Object.freeze([1, 5, 30, 300]);
const ENROL_SPACING_MS = 60000;
const ENROL_FAILURE_WAIT_MS = 600000;
const ENROL_FAILURES = 3;
const CODE_POLL_MS = 2000;
const CODE_WAIT_MS = 60000;
const EVALUATE_TIMEOUT_MS = 15000;
const PROBE_TIMEOUT_MS = 20000;
const ENROL_CALL_TIMEOUT_MS = 120000;
const NAVIGATE_TIMEOUT_MS = 30000;
const PAGE_WAIT_MS = 30000;
const CODE_PATTERN = /^[0-9a-f]{64}$/;
const REQUEST_NAME = '__schedule-runner-code.request';
const CODE_NAME = '__schedule-runner-code';
const PAIRED_NAME = '.paired';
const PID_NAME = '.supervisor.pid';
const PAIRED_STATES = Object.freeze(['booting', 'running', 'parked', 'reloading']);
const CHROMIUM_STDIO = Object.freeze(['ignore', 'ignore', 'ignore', 'pipe', 'pipe']);
const SIGNALS = Object.freeze([['SIGTERM', 15], ['SIGINT', 2], ['SIGHUP', 1]]);
const SANDBOX_CHECK_MS = 60000;
const SANDBOX_POLL_MS = 500;
const SANDBOX_RETRY_MS = 5000;
const PREVIOUS_EXIT_WAIT_MS = 5000;
const DROP_ID_MAX = 2147483647;
const SINGLETON_NAMES = Object.freeze(['SingletonLock', 'SingletonSocket', 'SingletonCookie']);
// CapEff bits the root supervisor needs to hand the profile to the browser's user and to start the browser as that user.
const REQUIRED_CAPS = Object.freeze([['CHOWN', 0], ['DAC_OVERRIDE', 1], ['KILL', 5], ['SETGID', 6], ['SETUID', 7]]);
const DROP_ENV_KEYS = Object.freeze(['PATH', 'LANG', 'LC_ALL', 'LANGUAGE', 'TZ']);

const LINE_UNPAIRED = 'The schedule runner was unpaired, or another runner was paired in its place, so the supervisor stopped. To pair this runner again, start the supervisor again.';
const LINE_UNBOUND = 'The server knows this profile\'s key but has not paired it, so this profile cannot be paired. Start the supervisor with a new, empty profile folder (RISU_RUNNER_PROFILE).';
const LINE_GIVE_UP = 'The runner\'s browser failed 11 times without 10 minutes of normal running, so the supervisor stopped.';
const LINE_OLD_DIST = 'The served app is older than this supervisor: rebuild it (pnpm build).';
const LINE_SANDBOX = 'The browser could not confirm its sandbox, so the supervisor stopped. See server/node/readme.md, Docker runner.';
const LINE_SANDBOX_OK = 'The browser confirmed its sandbox.';
const LINE_PRE_PAIRING = 'Pairing this browser as the schedule runner. Scheduled runs skip any connection that uses a `${NAME}` key from the server\'s environment: give those connections a key of their own. To unpair this runner, send `DELETE /api/schedule/runner` from a logged-in browser; a running supervisor then stops.';

const REFUSALS = Object.freeze({
    'url-invalid': 'RISU_RUNNER_URL is not a valid http or https address. Set it to the server\'s address, for example https://127.0.0.1:6001.',
    'url-not-secure': 'RISU_RUNNER_URL uses http with a host other than this computer. The browser treats that page as not secure, so the runner would not work. Use https, or http://127.0.0.1.',
    'tz-invalid': 'RISU_RUNNER_TZ is not a time zone name this system knows. Use a name such as Europe/Berlin.',
    'browser-missing': 'No Chromium or Chrome was found. Install one, or set RISU_RUNNER_BROWSER to its file.',
    'cert-unreadable': 'RISU_RUNNER_CERT could not be read as a certificate, so the server\'s key cannot be pinned. Point it at the server\'s certificate file.',
    'profile-mode': 'The profile folder can be read by other users, and it holds the runner\'s key. Make it private (chmod 700) or set RISU_RUNNER_PROFILE to a new folder.',
    'profile-in-save': 'The profile folder is the save folder or inside it. It holds the runner\'s key and must lie outside. Set RISU_RUNNER_PROFILE to another folder.',
    'profile-unusable': 'The profile folder could not be created or read. Check RISU_RUNNER_PROFILE.',
    'root-without-user': 'The supervisor will not run as root, because the browser keeps its sandbox on. Start it as the user that runs the server.',
    'already-running': 'Another supervisor is already using this profile folder. Stop it first, or use another RISU_RUNNER_PROFILE.',
    'drop-user-invalid': 'RISU_RUNNER_CHROMIUM_UID and RISU_RUNNER_CHROMIUM_GID must both be whole numbers from 1 to 2147483647, and they are used only when the supervisor runs as root on Linux or macOS.',
    'caps-missing': 'The supervisor needs these Linux capabilities to run the browser as another user, and some are missing. Start the container with its default capabilities, or add the missing ones back.',
});

function describeError(error) {
    return error?.code ?? 'error';
}

function pathFlavor(platform) {
    return platform === 'win32' ? path.win32 : path.posix;
}

function refuse(reason, detail) {
    return { ok: false, reason, message: detail ? `${REFUSALS[reason]} Missing: ${detail}.` : REFUSALS[reason] };
}

function safeText(value) {
    return String(value ?? '').replace(/[^\x20-\x7e]/g, '?').slice(0, 40);
}

// --- sandbox verdict, capabilities, Singleton files ------------------------

function sandboxLine(cause) {
    return `${LINE_SANDBOX} Cause: ${cause}.`;
}

/** True only for the page text of chrome://sandbox that shows the namespace layer, the seccomp layer and the verdict line. */
function sandboxVerdict(text) {
    if (typeof text !== 'string') {
        return false;
    }
    const lines = text.split(/\r?\n/).map((line) => line.trim());
    return lines.includes('Layer 1 Sandbox\tNamespace')
        && lines.includes('Seccomp-BPF sandbox\tYes')
        && lines.includes('You are adequately sandboxed.');
}

/**
 * True once the page text of chrome://sandbox carries its closing verdict line, whichever way it reads. The page fills
 * its table after the heading is already readable, so text without that line is a page still loading, not an answer.
 */
function sandboxPageComplete(text) {
    return typeof text === 'string' && text.split(/\r?\n/).some((line) => /^you are (?:not )?adequately sandboxed\.?$/i.test(line.trim()));
}

/** The names of the required capabilities that the CapEff line of /proc/self/status lacks; a missing line lacks all of them. */
function missingCaps(text) {
    const match = /^CapEff:\s*([0-9a-fA-F]+)\s*$/m.exec(typeof text === 'string' ? text : '');
    const effective = match === null ? 0n : BigInt('0x' + match[1]);
    return REQUIRED_CAPS.filter(([, bit]) => ((effective >> BigInt(bit)) & 1n) === 0n).map(([name]) => name);
}

/** Removes the three Singleton files of a Chromium profile, whatever their state; every error is ignored. */
function clearProfileLocks(profile, fsImpl) {
    for (const name of SINGLETON_NAMES) {
        try {
            fsImpl.unlinkSync(path.posix.join(profile, name));
        } catch { /* absent, or not ours to remove: the browser's own check decides */ }
    }
}

function dropId(text) {
    if (!/^[1-9][0-9]{0,9}$/.test(text)) {
        return null;
    }
    const value = Number(text);
    return value <= DROP_ID_MAX ? value : null;
}

// --- settings -------------------------------------------------------------

/** A profile folder other users can read or enter is refused on POSIX; Windows modes are not checked. */
function profileRefusal(statMode, platform) {
    if (platform === 'win32') {
        return null;
    }
    return (statMode & 0o077) === 0 ? null : 'profile-mode';
}

// The path with every existing ancestor resolved through links. The nearest
// existing ancestor is resolved and the missing tail appended; a failure to
// resolve even the root leaves the plain absolute path.
function resolveReal(target, { realpath, platform }) {
    const P = pathFlavor(platform);
    const absolute = P.resolve(target);
    const tail = [];
    let current = absolute;
    for (;;) {
        try {
            return P.join(realpath(current), ...tail.reverse());
        } catch {
            const parent = P.dirname(current);
            if (parent === current) {
                return absolute;
            }
            tail.push(P.basename(current));
            current = parent;
        }
    }
}

/** Whether `profile` is `save` or lies inside it, on real paths, case-folded where the file system usually is. */
function profileInSave(profile, save, { realpath, platform }) {
    const P = pathFlavor(platform);
    const fold = (value) => (platform === 'win32' || platform === 'darwin' ? value.toLowerCase() : value);
    const inner = fold(resolveReal(profile, { realpath, platform }));
    const outer = fold(resolveReal(save, { realpath, platform }));
    const relative = P.relative(outer, inner);
    return relative === '' || (relative !== '..' && !relative.startsWith('..' + P.sep) && !P.isAbsolute(relative));
}

function spkiHash(pem) {
    const der = new crypto.X509Certificate(pem).publicKey.export({ type: 'spki', format: 'der' });
    return crypto.createHash('sha256').update(der).digest('base64');
}

function browserCandidates(platform, env) {
    if (platform === 'win32') {
        return [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA]
            .filter((base) => typeof base === 'string' && base !== '')
            .map((base) => path.win32.join(base, 'Google', 'Chrome', 'Application', 'chrome.exe'));
    }
    if (platform === 'darwin') {
        return ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium'];
    }
    return ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/snap/bin/chromium'];
}

const LOOPBACK_HOSTS = Object.freeze(['127.0.0.1', '[::1]', 'localhost']);

/**
 * Reads the settings from the environment. `deps`: `cwd`, `platform`, `exists(path)`, `stat(path)` (null when absent),
 * `geteuid()` (null where there is none), `readFile(path)`, `realpath(path)` and `procStatus()` (the text of
 * /proc/self/status; null where there is none). Returns `{ ok: true, settings }` or
 * `{ ok: false, reason, message }`.
 */
function parseSettings(env, deps) {
    const { cwd, platform } = deps;
    const P = pathFlavor(platform);
    const isRoot = platform !== 'win32' && typeof deps.geteuid === 'function' && deps.geteuid() === 0;
    const uidText = env.RISU_RUNNER_CHROMIUM_UID || '';
    const gidText = env.RISU_RUNNER_CHROMIUM_GID || '';
    let dropUser = null;
    if (uidText !== '' || gidText !== '') {
        const uid = dropId(uidText);
        const gid = dropId(gidText);
        if (!isRoot || uid === null || gid === null) {
            return refuse('drop-user-invalid');
        }
        dropUser = { uid, gid };
        if (platform === 'linux' && typeof deps.procStatus === 'function') {
            let status = '';
            try {
                status = deps.procStatus();
            } catch { /* unreadable: treated as no capabilities */ }
            const missing = missingCaps(status);
            if (missing.length > 0) {
                return refuse('caps-missing', missing.join(', '));
            }
        }
    } else if (isRoot) {
        return refuse('root-without-user');
    }
    const serverCert = P.join(cwd, 'server', 'node', 'ssl', 'certificate', 'server.crt');
    const serverKey = P.join(cwd, 'server', 'node', 'ssl', 'certificate', 'server.key');
    const port = Number(env.PORT);
    const portText = Number.isInteger(port) && port > 0 && port < 65536 ? String(port) : String(DEFAULT_PORT);
    const serverServesHttps = deps.exists(serverCert) && deps.exists(serverKey);
    const rawUrl = env.RISU_RUNNER_URL
        ? env.RISU_RUNNER_URL
        : `${serverServesHttps ? 'https' : 'http'}://127.0.0.1:${portText}`;
    let parsed;
    try {
        parsed = new URL(rawUrl);
    } catch {
        return refuse('url-invalid');
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return refuse('url-invalid');
    }
    if (parsed.protocol === 'http:' && !LOOPBACK_HOSTS.includes(parsed.hostname)) {
        return refuse('url-not-secure');
    }
    const https = parsed.protocol === 'https:';
    const url = parsed.origin + parsed.pathname.replace(/\/+$/, '');

    let browser = env.RISU_RUNNER_BROWSER ? P.resolve(cwd, env.RISU_RUNNER_BROWSER) : null;
    if (browser === null) {
        browser = browserCandidates(platform, env).find((candidate) => deps.exists(candidate)) ?? null;
    }
    if (browser === null || !deps.exists(browser)) {
        return refuse('browser-missing');
    }

    let tz;
    if (env.RISU_RUNNER_TZ) {
        try {
            new Intl.DateTimeFormat('en-US', { timeZone: env.RISU_RUNNER_TZ });
        } catch {
            return refuse('tz-invalid');
        }
        tz = env.RISU_RUNNER_TZ;
    }

    let spki;
    if (https) {
        const certPath = env.RISU_RUNNER_CERT ? P.resolve(cwd, env.RISU_RUNNER_CERT) : serverCert;
        if (env.RISU_RUNNER_CERT || deps.exists(certPath)) {
            try {
                spki = spkiHash(deps.readFile(certPath, 'utf8'));
            } catch {
                return refuse('cert-unreadable');
            }
        }
    }

    const profile = P.resolve(cwd, env.RISU_RUNNER_PROFILE || 'runner-profile');
    const save = P.resolve(cwd, env.RISU_RUNNER_SAVE || 'save');
    if (profileInSave(profile, save, { realpath: deps.realpath, platform })) {
        return refuse('profile-in-save');
    }
    const existing = deps.stat(profile);
    if (existing !== null) {
        if (typeof existing.isDirectory === 'function' && !existing.isDirectory()) {
            return refuse('profile-unusable');
        }
        const reason = profileRefusal(existing.mode, platform);
        if (reason !== null) {
            return refuse(reason);
        }
    }

    return {
        ok: true,
        settings: {
            url,
            navUrl: `${url}/#risu-runner`,
            https,
            browser,
            profile,
            save,
            tz,
            spki,
            platform,
            dropUser,
            requestPath: P.join(save, REQUEST_NAME),
            codePath: P.join(save, CODE_NAME),
            pairedPath: P.join(profile, PAIRED_NAME),
            pidPath: P.join(profile, PID_NAME),
        },
    };
}

/** The settings dependencies for this process. */
function realDeps() {
    return {
        cwd: process.cwd(),
        platform: process.platform,
        exists: (target) => fs.existsSync(target),
        stat: (target) => {
            try {
                return fs.statSync(target);
            } catch {
                return null;
            }
        },
        geteuid: typeof process.geteuid === 'function' ? () => process.geteuid() : null,
        readFile: (target, encoding) => fs.readFileSync(target, encoding),
        realpath: (target) => fs.realpathSync.native(target),
        procStatus: process.platform === 'linux' ? () => fs.readFileSync('/proc/self/status', 'latin1') : null,
    };
}

/**
 * Creates the profile folder private to its owner and, with a drop user, hands it to that user when the owner differs.
 * Returns null, or a refusal reason.
 */
function ensureProfileDir(profile, platform, fsImpl, dropUser = null) {
    try {
        fsImpl.mkdirSync(profile, { recursive: true, mode: 0o700 });
        const stat = fsImpl.statSync(profile);
        if (dropUser !== null && (stat.uid !== dropUser.uid || stat.gid !== dropUser.gid)) {
            fsImpl.chownSync(profile, dropUser.uid, dropUser.gid);
        }
        return profileRefusal(stat.mode, platform);
    } catch {
        return 'profile-unusable';
    }
}

function chromiumArgs(settings) {
    const args = [
        '--headless=new',
        '--remote-debugging-pipe',
        `--user-data-dir=${settings.profile}`,
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-background-networking',
        '--disable-component-update',
        '--disable-background-timer-throttling',
        '--disable-renderer-backgrounding',
        '--disable-backgrounding-occluded-windows',
        '--disk-cache-size=1',
        '--media-cache-size=1',
    ];
    if (settings.https && settings.spki) {
        args.push(`--ignore-certificate-errors-spki-list=${settings.spki}`);
    }
    args.push('about:blank');
    return args;
}

/** Fd 0 to 2 are ignored (Chromium's own output never reaches the log); fd 3 and 4 are the debugging pipe. */
function spawnOptions(settings, env) {
    let childEnv = { ...env };
    if (settings.dropUser) {
        // The browser runs as another user: it gets a short allowlist and a home inside the profile, never the server's secrets.
        childEnv = {};
        for (const key of DROP_ENV_KEYS) {
            if (env[key] !== undefined) {
                childEnv[key] = env[key];
            }
        }
        childEnv.HOME = settings.profile;
        childEnv.XDG_CONFIG_HOME = path.posix.join(settings.profile, '.config');
        childEnv.XDG_CACHE_HOME = path.posix.join(settings.profile, '.cache');
    }
    if (settings.tz) {
        childEnv.TZ = settings.tz;
    }
    const options = {
        stdio: [...CHROMIUM_STDIO],
        env: childEnv,
        detached: settings.platform !== 'win32',
        windowsHide: true,
    };
    if (settings.dropUser) {
        options.uid = settings.dropUser.uid;
        options.gid = settings.dropUser.gid;
    }
    return options;
}

const WIN_KILL_WAIT_MS = 3000;
const WIN_KILL_POLL_MS = 50;
const WIN_FALLBACK_ROOT = 'C:\\Windows';

function pidAlive(kill, pid) {
    try {
        kill(pid, 0);
        return true;
    } catch (error) {
        return error?.code === 'EPERM';
    }
}

/**
 * Windows: `taskkill /T /F /PID` runs detached, with no console of its own, so a closing console window cannot cut it
 * short and it keeps working after this process is gone. The wait for the browser root is bounded below the console
 * close grace. taskkill is resolved under SystemRoot, never by name. Node reports a command that cannot start as a child
 * without a pid (the error arrives later), not as a throw; both, and a root that outlives the bounded wait, fall back to
 * killing the root directly.
 */
function createKillTree({ platform, kill, spawn, waitSync, systemRoot }) {
    return function killTree(pid) {
        if (!Number.isInteger(pid) || pid <= 0) {
            return;
        }
        if (platform !== 'win32') {
            try {
                kill(-pid, 'SIGKILL');
            } catch { /* the tree is already gone */ }
            return;
        }
        const killRoot = () => {
            try {
                kill(pid, 'SIGKILL');
            } catch { /* the root is already gone */ }
        };
        const taskkill = (systemRoot || WIN_FALLBACK_ROOT) + '\\System32\\taskkill.exe';
        try {
            const killer = spawn(taskkill, ['/T', '/F', '/PID', String(pid)], { stdio: 'ignore', windowsHide: true, detached: true });
            killer.on?.('error', () => {});
            killer.unref();
            if (!Number.isInteger(killer.pid)) {
                // taskkill could not start: the root alone is better than nothing.
                killRoot();
                return;
            }
        } catch {
            killRoot();
            return;
        }
        // Killing the root while taskkill is pending would hide the children from its tree walk, so only wait.
        let waited = 0;
        for (; waited < WIN_KILL_WAIT_MS && pidAlive(kill, pid); waited += WIN_KILL_POLL_MS) {
            waitSync(WIN_KILL_POLL_MS);
        }
        if (waited >= WIN_KILL_WAIT_MS && pidAlive(kill, pid)) {
            killRoot();
        }
    };
}

// --- pid file -------------------------------------------------------------

function pidIsAlive(pid) {
    try {
        process.kill(pid, 0);
        return true;
    } catch (error) {
        return error?.code === 'EPERM';
    }
}

/**
 * Field 22 of a /proc/<pid>/stat line (the start time in clock ticks since boot), as digits, or null. The command name
 * is parenthesised and may hold spaces and ")", so the fields are counted after the last ")": element 0 there is field 3.
 */
function startTimeFromStat(text) {
    if (typeof text !== 'string') {
        return null;
    }
    const close = text.lastIndexOf(')');
    if (close < 0) {
        return null;
    }
    const field = text.slice(close + 1).trim().split(/\s+/)[19];
    return typeof field === 'string' && /^[0-9]+$/.test(field) ? field : null;
}

/** The pid file's text as `{ pid, start }`. The pid reads as it always did (parseInt), so a one-line file has no start. */
function parsePidFile(text) {
    const pid = Number.parseInt(text, 10);
    const second = String(text).trim().split(/\s+/)[1];
    return { pid, start: typeof second === 'string' && /^[0-9]+$/.test(second) ? second : null };
}

const defaultReadStat = process.platform === 'win32' ? null : (target) => fs.readFileSync('/proc/' + target + '/stat', 'latin1');

/**
 * Creates `<profile>/.supervisor.pid` exclusively; a live holder refuses, a stale file is replaced. The file holds
 * `<pid> <start time>` where `readStat(pid)` (the text of /proc/<pid>/stat) can be read, else `<pid>`. A live pid counts
 * as the holder unless the file records a start time and the pid's readable start time differs: that pid then belongs to
 * another process, for example a pid that a restarted container handed out again.
 */
function acquirePidFile(pidPath, { fsImpl = fs, pid = process.pid, isAlive = pidIsAlive, readStat = defaultReadStat } = {}) {
    let ownStart = null;
    if (readStat !== null) {
        try {
            ownStart = startTimeFromStat(readStat(pid));
        } catch { /* no /proc here: the file holds the pid alone */ }
    }
    const content = ownStart === null ? String(pid) : `${pid} ${ownStart}`;
    function otherStartDiffers(holder) {
        if (holder.start === null || readStat === null) {
            return false;
        }
        try {
            const current = startTimeFromStat(readStat(holder.pid));
            return current !== null && current !== holder.start;
        } catch {
            return false;
        }
    }
    for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
            fsImpl.writeFileSync(pidPath, content, { flag: 'wx', mode: 0o600 });
            return {
                ok: true,
                release() {
                    try {
                        if (fsImpl.readFileSync(pidPath, 'utf8').trim() === content) {
                            fsImpl.unlinkSync(pidPath);
                        }
                    } catch { /* already gone */ }
                },
            };
        } catch (error) {
            if (error?.code !== 'EEXIST') {
                return refuse('profile-unusable');
            }
        }
        let holder = { pid: NaN, start: null };
        try {
            holder = parsePidFile(fsImpl.readFileSync(pidPath, 'utf8'));
        } catch { /* unreadable: treated as stale */ }
        if (Number.isInteger(holder.pid) && holder.pid > 0 && holder.pid !== pid && isAlive(holder.pid) && !otherStartDiffers(holder)) {
            return refuse('already-running');
        }
        try {
            fsImpl.unlinkSync(pidPath);
        } catch { /* a racing supervisor removed it */ }
    }
    return refuse('already-running');
}

// --- debugging pipe -------------------------------------------------------

/**
 * Frames CDP messages over the pipe (NUL-delimited JSON), keeps an id map with per-call timeouts and dispatches events.
 * A failed call carries the method and the protocol error code, never the message or the parameters: a call may carry
 * the pairing code.
 */
function createCdp(writable, readable, options = {}) {
    const setTimer = options.setTimeout ?? setTimeout;
    const clearTimer = options.clearTimeout ?? clearTimeout;
    const decoder = new StringDecoder('utf8');
    const pending = new Map();
    const listeners = new Map();
    let buffer = '';
    let nextId = 1;
    let closed = false;

    function dispatch(text) {
        let message;
        try {
            message = JSON.parse(text);
        } catch {
            return;
        }
        if (message === null || typeof message !== 'object') {
            return;
        }
        if (typeof message.id === 'number') {
            const call = pending.get(message.id);
            if (call === undefined) {
                return;
            }
            pending.delete(message.id);
            clearTimer(call.timer);
            if (message.error) {
                const error = new Error(`${call.method} failed`);
                error.cdpCode = message.error.code;
                call.reject(error);
            } else {
                call.resolve(message.result ?? {});
            }
        } else if (typeof message.method === 'string') {
            for (const handler of [...(listeners.get(message.method) ?? [])]) {
                handler(message.params ?? {}, message.sessionId);
            }
        }
    }

    readable.on('data', (chunk) => {
        buffer += typeof chunk === 'string' ? chunk : decoder.write(chunk);
        let index = buffer.indexOf('\0');
        while (index >= 0) {
            const text = buffer.slice(0, index);
            buffer = buffer.slice(index + 1);
            if (text !== '') {
                dispatch(text);
            }
            index = buffer.indexOf('\0');
        }
    });

    function close() {
        if (closed) {
            return;
        }
        closed = true;
        for (const [id, call] of pending) {
            pending.delete(id);
            clearTimer(call.timer);
            call.reject(new Error(`${call.method} cancelled`));
        }
    }

    // A browser that dies resets its pipes; an unhandled socket error would end the supervisor itself.
    for (const stream of [readable, writable]) {
        if (typeof stream?.on === 'function') {
            stream.on('error', close);
        }
    }

    return {
        send(method, params = {}, { sessionId, timeoutMs = NAVIGATE_TIMEOUT_MS } = {}) {
            return new Promise((resolve, reject) => {
                if (closed) {
                    reject(new Error(`${method} cancelled`));
                    return;
                }
                const id = nextId;
                nextId += 1;
                const timer = setTimer(() => {
                    pending.delete(id);
                    reject(new Error(`${method} timed out`));
                }, timeoutMs);
                pending.set(id, { method, resolve, reject, timer });
                const message = { id, method, params };
                if (sessionId !== undefined) {
                    message.sessionId = sessionId;
                }
                try {
                    writable.write(JSON.stringify(message) + '\0');
                } catch {
                    pending.delete(id);
                    clearTimer(timer);
                    reject(new Error(`${method} could not be sent`));
                }
            });
        },
        on(method, handler) {
            const list = listeners.get(method) ?? [];
            list.push(handler);
            listeners.set(method, list);
            return () => {
                const current = listeners.get(method) ?? [];
                const at = current.indexOf(handler);
                if (at >= 0) {
                    current.splice(at, 1);
                }
            };
        },
        close,
    };
}

// --- restart and hang rules ----------------------------------------------

/**
 * Counted restarts and the backoff position reset only after 10 minutes of continuous `running` on one `bootId`; the
 * 11th counted restart is a give-up. Ticks alone never reset anything.
 */
function createRestartPolicy({ now }) {
    let count = 0;
    let index = 0;
    let streakStart = null;
    let streakBoot = null;
    return {
        observe(snapshot) {
            if (snapshot === null || snapshot === 'error' || snapshot.state !== 'running') {
                streakStart = null;
                streakBoot = null;
                return;
            }
            if (streakStart === null || snapshot.bootId !== streakBoot) {
                streakStart = now();
                streakBoot = snapshot.bootId;
                return;
            }
            if (now() - streakStart >= GOOD_RUN_MS) {
                count = 0;
                index = 0;
            }
        },
        noteRestart() {
            streakStart = null;
            streakBoot = null;
            count += 1;
            if (count >= GIVE_UP_AT) {
                return { giveUp: true };
            }
            const delayMs = BACKOFF_SECONDS[Math.min(index, BACKOFF_SECONDS.length - 1)] * 1000;
            index += 1;
            return { delayMs };
        },
    };
}

/**
 * `observe(snapshot | null | 'error')` returns `'ok'` or `'restart'`. No tick change within one `bootId` for 180 s, or 3
 * failed evaluates in a row, restart; a new `bootId` is progress. `null` (no hooks yet) counts as one boot with no tick.
 */
function createHangMonitor({ now }) {
    let seen = false;
    let bootId = null;
    let tick = null;
    let changedAt = 0;
    let failures = 0;
    return {
        observe(snapshot) {
            if (snapshot === 'error') {
                failures += 1;
                return failures >= FAILED_EVALUATES ? 'restart' : 'ok';
            }
            failures = 0;
            const nextBoot = snapshot === null ? null : snapshot.bootId;
            const nextTick = snapshot === null ? null : snapshot.tick;
            if (!seen || nextBoot !== bootId || nextTick !== tick) {
                seen = true;
                bootId = nextBoot;
                tick = nextTick;
                changedAt = now();
                return 'ok';
            }
            return now() - changedAt >= STALL_MS ? 'restart' : 'ok';
        },
    };
}

// --- pairing --------------------------------------------------------------

/**
 * Whether and how to enrol, from one page snapshot. Pure. `'exit-unbound'` and `'exit-unpaired'` are chosen by the
 * page's reason only: reason `''` is a key the server knows but has not bound, any other reason a key that was removed.
 * `pairedThisRun` only chooses between enrol and probe.
 */
function decideEnrol(snapshot, { pairedThisRun }) {
    if (snapshot === null || snapshot === 'error') {
        return 'wait';
    }
    if (snapshot.state === 'unpaired') {
        return snapshot.reason === '' ? 'exit-unbound' : 'exit-unpaired';
    }
    if (typeof snapshot.awaitingCode !== 'boolean') {
        return 'wait';
    }
    if (snapshot.awaitingCode) {
        return pairedThisRun ? 'probe' : 'enrol';
    }
    return 'wait';
}

function readCodeFile(fsImpl, codePath) {
    try {
        const text = String(fsImpl.readFileSync(codePath, 'utf8')).trim();
        return text;
    } catch {
        return null;
    }
}

/**
 * One pairing attempt: asks the server for a code, waits for a fresh one and hands it to the page as the single argument
 * of one `callFunctionOn`. Returns `{ ok: true }`, `{ ok: false, pending: true }` (a request is already waiting) or
 * `{ ok: false }`. No log line or error from here carries the code.
 */
async function enrolStep({ cdp, sessionId, settings, fsImpl, now, sleep, log }) {
    if (!fsImpl.existsSync(settings.pairedPath)) {
        log(LINE_PRE_PAIRING);
    }
    const before = readCodeFile(fsImpl, settings.codePath);
    try {
        fsImpl.writeFileSync(settings.requestPath, '', { flag: 'wx', mode: 0o600 });
    } catch (error) {
        if (error?.code === 'EEXIST') {
            log('A pairing request is already waiting for the server; waiting.');
            return { ok: false, pending: true };
        }
        log(`Could not ask the server for a pairing code (${describeError(error)}).`);
        return { ok: false };
    }
    const startedAt = now();
    let code = null;
    for (;;) {
        const seen = readCodeFile(fsImpl, settings.codePath);
        if (seen !== null && CODE_PATTERN.test(seen) && seen !== before) {
            code = seen;
            break;
        }
        if (now() - startedAt >= CODE_WAIT_MS) {
            try {
                fsImpl.unlinkSync(settings.requestPath);
            } catch { /* the server already took it */ }
            log('The server did not answer the pairing request in time.');
            return { ok: false };
        }
        await sleep(CODE_POLL_MS);
    }
    let objectId;
    try {
        const holder = await cdp.send('Runtime.evaluate', { expression: 'globalThis.__risuRunner', returnByValue: false }, { sessionId, timeoutMs: EVALUATE_TIMEOUT_MS });
        objectId = holder?.result?.objectId;
        if (typeof objectId !== 'string') {
            code = null;
            log('The runner page is not ready to be paired.');
            return { ok: false };
        }
        const answer = await cdp.send('Runtime.callFunctionOn', {
            objectId,
            functionDeclaration: 'function(c){return this.enrol(c)}',
            arguments: [{ value: code }],
            awaitPromise: true,
            returnByValue: true,
        }, { sessionId, timeoutMs: ENROL_CALL_TIMEOUT_MS });
        code = null;
        if (answer?.exceptionDetails || answer?.result?.value?.ok !== true) {
            log('The server did not accept the pairing.');
            return { ok: false };
        }
    } catch {
        code = null;
        log('The pairing request to the page failed.');
        return { ok: false };
    } finally {
        code = null;
        if (typeof objectId === 'string') {
            cdp.send('Runtime.releaseObject', { objectId }, { sessionId, timeoutMs: EVALUATE_TIMEOUT_MS }).catch(() => {});
        }
    }
    try {
        fsImpl.writeFileSync(settings.pairedPath, '', { flag: 'wx', mode: 0o600 });
    } catch { /* already marked */ }
    log('Paired as the schedule runner.');
    return { ok: true };
}

// --- signals --------------------------------------------------------------

/** SIGTERM, SIGINT and SIGHUP kill the browser tree, remove the own pid file and exit 143, 130 and 129. */
function installSupervisorSignals({ proc, killTree, cleanup, exit }) {
    let done = false;
    for (const [name, number] of SIGNALS) {
        proc.on(name, () => {
            if (done) {
                return;
            }
            done = true;
            try {
                killTree();
            } catch { /* already gone */ }
            try {
                cleanup();
            } catch { /* already gone */ }
            exit(128 + number);
        });
    }
}

// --- the loop -------------------------------------------------------------

const SNAPSHOT_EXPRESSION = '(() => { const r = globalThis.__risuRunner; return r ? { tick: r.tick, bootId: r.bootId, state: r.state, reason: r.reason, awaitingCode: r.awaitingCode, visible: document.visibilityState } : null })()';
const PROBE_EXPRESSION = 'fetch(\'/api/test_auth\').then(r => r.json()).then(b => b.status)';
const SANDBOX_EXPRESSION = 'document.body ? document.body.innerText : \'\'';

class Stop extends Error {
    constructor(code) {
        super('stop');
        this.code = code;
    }
}

/**
 * The supervisor loop. `deps`: `settings`, `spawn`, `killTree(pid)`, `fsImpl`, `now()`, `sleep(ms)`, `log(line)`, `proc`
 * (signal source), `exit(code)`, `env`, `releasePid()`, optional `timers` for the pipe. Returns the exit code.
 */
async function runSupervisor(deps) {
    const { settings, log, now, sleep } = deps;
    const policy = createRestartPolicy({ now });
    const run = { pairedThisRun: false, oldDistLogged: false, enrolFailures: 0, nextEnrolAt: 0 };
    let current = null;
    let stopped = false;
    // The life of the browser spawned last, so the next spawn can wait for its exit.
    let lastLife = null;

    function killCurrent() {
        const holder = current;
        current = null;
        if (holder !== null) {
            deps.killTree(holder.pid);
        }
    }

    function checkStop() {
        if (stopped) {
            throw new Stop(0);
        }
    }

    function terminate(code, line) {
        stopped = true;
        killCurrent();
        if (line) {
            log(line);
        }
        if (deps.releasePid) {
            deps.releasePid();
        }
        deps.exit(code);
        throw new Stop(code);
    }

    installSupervisorSignals({
        proc: deps.proc,
        killTree: killCurrent,
        cleanup: () => deps.releasePid && deps.releasePid(),
        exit: (code) => {
            stopped = true;
            deps.exit(code);
        },
    });
    deps.proc.on('exit', killCurrent);

    async function evaluateSnapshot(cdp, sessionId) {
        const answer = await cdp.send('Runtime.evaluate', { expression: SNAPSHOT_EXPRESSION, returnByValue: true }, { sessionId, timeoutMs: EVALUATE_TIMEOUT_MS });
        if (answer.exceptionDetails) {
            throw new Error('evaluate failed');
        }
        const value = answer.result?.value;
        return value !== null && typeof value === 'object' ? value : null;
    }

    async function attemptEnrol(cdp, sessionId) {
        if (now() < run.nextEnrolAt) {
            return;
        }
        run.nextEnrolAt = now() + ENROL_SPACING_MS;
        const result = await enrolStep({ cdp, sessionId, settings, fsImpl: deps.fsImpl, now, sleep, log });
        if (result.ok) {
            run.pairedThisRun = true;
            run.enrolFailures = 0;
        } else if (!result.pending) {
            run.enrolFailures += 1;
            if (run.enrolFailures >= ENROL_FAILURES) {
                log('Pairing failed 3 times in a row; trying again in 10 minutes.');
                run.nextEnrolAt = now() + ENROL_FAILURE_WAIT_MS;
                run.enrolFailures = 0;
            }
        }
    }

    async function findPage(cdp, life) {
        let found = null;
        const off = cdp.on('Target.targetCreated', (params) => {
            if (params.targetInfo?.type === 'page' && found === null) {
                found = params.targetInfo.targetId;
            }
        });
        try {
            await cdp.send('Target.setDiscoverTargets', { discover: true });
            const targets = await cdp.send('Target.getTargets');
            const page = (targets.targetInfos ?? []).find((info) => info.type === 'page');
            if (page) {
                return page.targetId;
            }
            const waitedFrom = now();
            while (found === null && !life.exited && now() - waitedFrom < PAGE_WAIT_MS) {
                await Promise.race([sleep(500), life.exitedPromise]);
            }
            return found;
        } finally {
            off();
        }
    }

    async function drive(cdp, life) {
        const targetId = await findPage(cdp, life);
        if (targetId === null) {
            return 'no-page';
        }
        const attached = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
        const sessionId = attached.sessionId;
        cdp.on('Inspector.targetCrashed', (params, sid) => {
            if (sid === undefined || sid === sessionId) {
                life.crashed = true;
            }
        });
        await cdp.send('Inspector.enable', {}, { sessionId });

        let navigateLogged = false;
        for (;;) {
            checkStop();
            let answer = null;
            try {
                answer = await cdp.send('Page.navigate', { url: settings.navUrl }, { sessionId, timeoutMs: NAVIGATE_TIMEOUT_MS });
            } catch { /* retried below */ }
            if (answer !== null && !answer.errorText) {
                break;
            }
            if (life.exited) {
                return 'exit';
            }
            if (!navigateLogged) {
                log('The server did not answer yet, or its certificate was refused; retrying every 5 seconds.');
                navigateLogged = true;
            }
            await Promise.race([sleep(NAVIGATE_RETRY_MS), life.exitedPromise]);
        }

        const monitor = createHangMonitor({ now });
        let lastKey = '';
        for (;;) {
            checkStop();
            if (life.exited) {
                return 'exit';
            }
            if (life.crashed) {
                return 'crashed';
            }
            let snapshot;
            try {
                snapshot = await evaluateSnapshot(cdp, sessionId);
            } catch (error) {
                if (error instanceof Stop) {
                    throw error;
                }
                if (life.exited) {
                    return 'exit';
                }
                snapshot = 'error';
            }
            checkStop();
            policy.observe(snapshot);
            if (monitor.observe(snapshot) === 'restart') {
                return snapshot === 'error' ? 'unresponsive' : 'stalled';
            }
            if (snapshot !== null && snapshot !== 'error') {
                const boot = safeText(snapshot.bootId).slice(0, 8);
                const key = `${safeText(snapshot.state)}|${safeText(snapshot.reason)}|${boot}`;
                if (key !== lastKey) {
                    lastKey = key;
                    const reason = safeText(snapshot.reason);
                    log(`Runner page: ${safeText(snapshot.state)}${reason ? ` (${reason})` : ''}, boot ${boot}, ${safeText(snapshot.visible)}.`);
                }
                const action = decideEnrol(snapshot, { pairedThisRun: run.pairedThisRun });
                if (action === 'wait' && typeof snapshot.awaitingCode !== 'boolean' && snapshot.state !== 'unpaired' && !run.oldDistLogged) {
                    run.oldDistLogged = true;
                    log(LINE_OLD_DIST);
                }
                if (action === 'exit-unbound') {
                    terminate(4, LINE_UNBOUND);
                } else if (action === 'exit-unpaired') {
                    terminate(4, LINE_UNPAIRED);
                } else if (action === 'enrol') {
                    await attemptEnrol(cdp, sessionId);
                } else if (action === 'probe') {
                    let status = null;
                    try {
                        const answer = await cdp.send('Runtime.evaluate', { expression: PROBE_EXPRESSION, awaitPromise: true, returnByValue: true }, { sessionId, timeoutMs: PROBE_TIMEOUT_MS });
                        status = typeof answer.result?.value === 'string' ? answer.result.value : null;
                    } catch { /* retried on the next snapshot */ }
                    checkStop();
                    if (status === 'unset') {
                        await attemptEnrol(cdp, sessionId);
                    } else if (status !== null) {
                        terminate(4, LINE_UNPAIRED);
                    }
                }
                if (PAIRED_STATES.includes(snapshot.state)) {
                    run.pairedThisRun = true;
                }
            }
            checkStop();
            await Promise.race([sleep(SNAPSHOT_MS), life.exitedPromise]);
        }
    }

    function makeLife(child) {
        const life = { exited: false, crashed: false, exitedPromise: null, exitCode: null, exitSignal: null };
        life.exitedPromise = new Promise((resolve) => {
            const done = () => {
                life.exited = true;
                // A pid whose exit was seen may already belong to another process; never tree-kill it on Windows.
                if (settings.platform === 'win32' && current !== null && current.child === child) {
                    current = null;
                }
                resolve();
            };
            child.once('exit', (code, signal) => {
                life.exitCode = typeof code === 'number' ? code : null;
                life.exitSignal = typeof signal === 'string' ? signal : null;
                done();
            });
            child.once('error', done);
        });
        lastLife = life;
        return life;
    }

    // With a drop user the browser's Singleton files are cleared before every spawn: a restarted container keeps the
    // profile volume but not the old hostname, and the browser would take the stale lock for a live one. They are cleared
    // only once the previous browser has exited, so a browser still running never loses its lock.
    async function clearLocks() {
        if (!settings.dropUser) {
            return;
        }
        if (lastLife !== null && !lastLife.exited) {
            const exited = await Promise.race([lastLife.exitedPromise.then(() => true), deps.sleep(PREVIOUS_EXIT_WAIT_MS).then(() => false)]);
            if (!exited) {
                return;
            }
        }
        clearProfileLocks(settings.profile, deps.fsImpl);
    }

    function exitCause(life) {
        if (life.exitCode !== null) {
            return `exited with code ${life.exitCode}`;
        }
        if (life.exitSignal !== null) {
            return `stopped by signal ${life.exitSignal}`;
        }
        return 'exited';
    }

    /** One start of the browser on chrome://sandbox. Returns `{ ok: true }` or `{ ok: false, cause, timeout? }`. */
    async function sandboxAttempt() {
        await clearLocks();
        checkStop();
        let child;
        try {
            child = deps.spawn(settings.browser, chromiumArgs(settings), spawnOptions(settings, deps.env));
        } catch {
            return { ok: false, cause: 'the browser could not be started' };
        }
        const life = makeLife(child);
        current = { pid: child.pid, child };
        const cdp = createCdp(child.stdio[3], child.stdio[4], deps.timers);
        life.exitedPromise.then(() => cdp.close());
        try {
            const created = await cdp.send('Target.createTarget', { url: 'chrome://sandbox' });
            const attached = await cdp.send('Target.attachToTarget', { targetId: created.targetId, flatten: true });
            const sessionId = attached.sessionId;
            const startedAt = now();
            for (;;) {
                checkStop();
                let text = '';
                try {
                    const answer = await cdp.send('Runtime.evaluate', { expression: SANDBOX_EXPRESSION, returnByValue: true }, { sessionId, timeoutMs: EVALUATE_TIMEOUT_MS });
                    text = typeof answer.result?.value === 'string' ? answer.result.value : '';
                } catch (error) {
                    if (error instanceof Stop) {
                        throw error;
                    }
                }
                checkStop();
                // Text without the closing verdict line is a partial render: keep polling inside the same bound.
                if (sandboxPageComplete(text)) {
                    if (!sandboxVerdict(text)) {
                        return { ok: false, cause: 'the check answered no' };
                    }
                    log(LINE_SANDBOX_OK);
                    killCurrent();
                    if (!life.exited) {
                        await Promise.race([life.exitedPromise, sleep(PREVIOUS_EXIT_WAIT_MS)]);
                    }
                    return { ok: true };
                }
                if (life.exited) {
                    return { ok: false, cause: exitCause(life) };
                }
                if (now() - startedAt >= SANDBOX_CHECK_MS) {
                    return { ok: false, cause: 'no answer in 60 s', timeout: true };
                }
                await Promise.race([sleep(SANDBOX_POLL_MS), life.exitedPromise]);
            }
        } catch (error) {
            if (error instanceof Stop) {
                throw error;
            }
            // A reset pipe is seen before the exit event: give the exit a moment so the cause names the exit.
            if (!life.exited) {
                await Promise.race([life.exitedPromise, sleep(SANDBOX_POLL_MS)]);
            }
            return { ok: false, cause: life.exited ? exitCause(life) : 'the browser did not answer' };
        } finally {
            cdp.close();
            killCurrent();
        }
    }

    // The browser must confirm its sandbox before the first life; a failure stops the supervisor with 3 and counts no
    // restart. A check that gets no answer is tried once more.
    async function sandboxPreflight() {
        for (let attempt = 1; ; attempt += 1) {
            const result = await sandboxAttempt();
            checkStop();
            if (result.ok) {
                return;
            }
            if (result.timeout && attempt === 1) {
                await sleep(SANDBOX_RETRY_MS);
                checkStop();
                continue;
            }
            terminate(3, sandboxLine(result.cause));
        }
    }

    async function runLife() {
        if (settings.dropUser) {
            await clearLocks();
            checkStop();
        }
        let child;
        try {
            child = deps.spawn(settings.browser, chromiumArgs(settings), spawnOptions(settings, deps.env));
        } catch {
            return 'spawn-failed';
        }
        const life = makeLife(child);
        current = { pid: child.pid, child };
        let cdp = null;
        try {
            cdp = createCdp(child.stdio[3], child.stdio[4], deps.timers);
            life.exitedPromise.then(() => cdp.close());
            return await drive(cdp, life);
        } catch (error) {
            if (error instanceof Stop) {
                throw error;
            }
            return life.exited ? 'exit' : 'error';
        } finally {
            if (cdp !== null) {
                cdp.close();
            }
            if (current !== null && (!life.exited || settings.platform !== 'win32')) {
                killCurrent();
            }
            current = null;
        }
    }

    try {
        if (settings.dropUser && settings.platform === 'linux') {
            await sandboxPreflight();
        }
        for (;;) {
            const cause = await runLife();
            checkStop();
            const next = policy.noteRestart();
            if (next.giveUp) {
                terminate(1, LINE_GIVE_UP);
            }
            log(`The runner's browser stopped (${cause}); starting it again in ${next.delayMs / 1000} s.`);
            await sleep(next.delayMs);
            checkStop();
        }
    } catch (error) {
        if (error instanceof Stop) {
            return error.code;
        }
        throw error;
    }
}

// --- command line ---------------------------------------------------------

function timestamp() {
    return new Date().toISOString();
}

function main() {
    const deps = realDeps();
    const parsed = parseSettings(process.env, deps);
    const fail = (result) => {
        console.error(`The supervisor did not start (${result.reason}): ${result.message}`);
        process.exit(2);
    };
    if (!parsed.ok) {
        fail(parsed);
        return;
    }
    const { settings } = parsed;
    const profileProblem = ensureProfileDir(settings.profile, settings.platform, fs, settings.dropUser);
    if (profileProblem !== null) {
        fail(refuse(profileProblem));
        return;
    }
    const pid = acquirePidFile(settings.pidPath);
    if (!pid.ok) {
        fail(pid);
        return;
    }
    const killTree = createKillTree({
        platform: settings.platform,
        kill: (target, signal) => process.kill(target, signal),
        spawn: childProcess.spawn,
        waitSync: (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms),
        systemRoot: process.env.SystemRoot,
    });
    runSupervisor({
        settings,
        spawn: childProcess.spawn,
        killTree,
        fsImpl: fs,
        now: () => Date.now(),
        sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
        log: (line) => console.log(`${timestamp()} ${line}`),
        proc: process,
        exit: (code) => process.exit(code),
        env: process.env,
        releasePid: () => pid.release(),
    }).then((code) => process.exit(code), (error) => {
        console.error(`The supervisor stopped on an unexpected error (${describeError(error)}).`);
        pid.release();
        process.exit(1);
    });
}

module.exports = {
    LINE_GIVE_UP,
    LINE_OLD_DIST,
    LINE_PRE_PAIRING,
    LINE_SANDBOX,
    LINE_SANDBOX_OK,
    LINE_UNBOUND,
    LINE_UNPAIRED,
    REFUSALS,
    acquirePidFile,
    chromiumArgs,
    clearProfileLocks,
    createCdp,
    createHangMonitor,
    createKillTree,
    createRestartPolicy,
    decideEnrol,
    enrolStep,
    ensureProfileDir,
    installSupervisorSignals,
    missingCaps,
    parsePidFile,
    parseSettings,
    profileInSave,
    profileRefusal,
    realDeps,
    runSupervisor,
    sandboxVerdict,
    sandboxPageComplete,
    spawnOptions,
    spkiHash,
    startTimeFromStat,
};

if (require.main === module) {
    main();
}
