// The local MCP programs of this server, for the `/api/mcp-programs/*` routes of
// server.cjs. A started program has the server's own rights: it can read and
// change the save folder, saved keys included, and it is not sandboxed. The
// owner of the server turns this on with `RISU_MCP_PROGRAMS=1`; that setting is
// the boundary against a page that misbehaves. A yes proves only that a signed-in
// page that is not the schedule runner reported one for exactly this command,
// these arguments, this environment and this owner, not that a person pressed a
// button. `start` alone spawns a program, after the setting and a yes.
//
// An owner is `ws:<workspace id>`, `mod:<module id>` or `run:<schedule id>`; the
// prefix is always present. `run:` is a schedule's own yes. The schedule
// runner's key starts programs for `run:` owners only, and reaches only the
// programs started so; a page's key never reaches those. Only a key that is not
// the runner's gives or takes such a yes (`setRun`). The yes stays in this file
// and is never read from the schedule's confirmation: the runner's key can write
// that file.
//
// A remembered yes is in `save/__mcp-programs.json`:
// `{"v":1,"entries":[{owner,hash,at}]}`, with no command and no value. A file
// that cannot be parsed, has another version or a wrong shape admits nothing and
// is kept; the next Remember, yes of a schedule or restore clear renames it aside.
// An I/O error admits nothing and the next call reads again.
//
// The names the user added besides the built-in ones are in
// `save/__mcp-own-programs.json`: `{"v":1,"programs":[...]}`. It is read at
// every use. A file that cannot be read admits nothing and is never written or
// renamed, and a restore clear does not touch it.
//
// The server is the one client of a program. Pages are followers: each sends
// numbered messages and fetches its own numbered answers. A program is
// initialized once, and its requests are answered here.
//
// No argument, variable, path, message or system error text reaches a log line
// or an answer (the own list's answers hold the user's own entries). No function the module-load wiring calls throws.
'use strict';

const nodeCrypto = require('crypto');
const path = require('path');
const { PROGRAMS, programHash, checkOwnProgram, resolveLaunch, childEnv } = require('./mcpProgramLaunch.cjs');

const FILE_NAME = '__mcp-programs.json';
const UNREADABLE_NAME = `${FILE_NAME}.unreadable`;
const TEMP_RE = /^__mcp-programs\.json\.tmp-[0-9a-f]{16}$/;
const OWN_FILE_NAME = '__mcp-own-programs.json';
const OWN_TEMP_RE = /^__mcp-own-programs\.json\.tmp-[0-9a-f]{16}$/;
const OWN_FILE_LIMIT_BYTES = 256 * 1024;
const OWN_LIST_LIMIT = 100;
const DIR_SYNC_UNSUPPORTED = ['EISDIR', 'EPERM', 'EINVAL'];
const HASH_RE = /^[0-9a-f]{64}$/;
const OWNER_RE = /^(ws|mod|run):[\s\S]+$/;
const RUN_PREFIX = 'run:';
const ID_LIMIT = 1024;

const ONCE_MS = 60 * 1000;
const SESSION_GRANT_LIMIT = 500;
const PROGRAM_LIMIT = 16;
// Without contact from any follower; also the age at which a follower is dropped.
const GONE_MS = 2 * 60 * 1000;
const IDLE_MS = 30 * 60 * 1000;
// Longer than the longest start a page can be set to wait for (600 s), so the page's own setting decides.
const START_MS = 11 * 60 * 1000;
const ENDED_KEEP_MS = 30 * 1000;
const SWEEP_MS = 5 * 1000;
const WAIT_LIMIT_MS = 20 * 1000;
const LINE_LIMIT_BYTES = 16 * 1024 * 1024;
const QUEUE_LIMIT_BYTES = 32 * 1024 * 1024;
const STDIN_LIMIT_BYTES = 32 * 1024 * 1024;
// How many of a follower's latest message numbers are remembered.
const SEEN_LIMIT = 1024;
const EXIT_DRAIN_MS = 1000;
const TASKKILL_TIMEOUT_MS = 5000;

const ERRORS = {
    'bad-request': 400,
    'off': 404,
    'gone': 404,
    'approval-needed': 403,
    'not-allowed': 403,
    'not-installed': 409,
    'unreadable': 409,
    'busy': 429,
    'too-many': 429,
    'io': 500,
    'start-failed': 502,
};

function refusal(code) {
    return { status: ERRORS[code], body: { ok: false, code } };
}

function ok(body = { ok: true }) {
    return { status: 200, body };
}

function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isId(value) {
    return typeof value === 'string' && value !== '' && value.length <= ID_LIMIT;
}

// A test of the pattern alone would accept a one-element array, and a stored one
// makes the file unreadable at the next start.
function isHash(value) {
    return typeof value === 'string' && HASH_RE.test(value);
}

function isOwner(value) {
    return isId(value) && OWNER_RE.test(value);
}

// Exactly one workspace or schedule owner, or one or more module owners.
function isOwnerList(value) {
    if (!Array.isArray(value) || value.length === 0 || !value.every(isOwner)) {
        return false;
    }
    return value.every((owner) => owner.startsWith('mod:')) || value.length === 1;
}

function isPairList(value) {
    if (!Array.isArray(value)) {
        return false;
    }
    const names = new Set();
    for (const pair of value) {
        if (!Array.isArray(pair) || pair.length !== 2 || typeof pair[0] !== 'string' || typeof pair[1] !== 'string'
            || names.has(pair[0])) {
            return false;
        }
        names.add(pair[0]);
    }
    return true;
}

function isStoredEntry(entry) {
    return isPlainObject(entry) && typeof entry.owner === 'string' && typeof entry.hash === 'string' && Number.isFinite(entry.at);
}

// Only `error.code`: a system message can quote an argument or a value.
function codeOf(error) {
    return typeof error?.code === 'string' ? error.code : 'unknown';
}

function grantKey(page, owner, hash) {
    return JSON.stringify([page, owner, hash]);
}

// A workspace has its own process; modules that name one program share it. Each
// run of a schedule has its own too, because runs can overlap and the end of one
// must not end another's program.
function programKey(owners, hash, follower) {
    if (owners[0].startsWith(RUN_PREFIX)) {
        return JSON.stringify([owners[0], hash, follower]);
    }
    return owners[0].startsWith('ws:') ? JSON.stringify([owners[0], hash]) : JSON.stringify(['mod', hash]);
}

// The rules of the page's `classifyStdioLine`: anything that is not a JSON-RPC
// 2.0 request or response with an id is ignored.
function classifyLine(line) {
    const text = line.trim();
    if (text === '') {
        return null;
    }
    let data;
    try {
        data = JSON.parse(text);
    } catch {
        return null;
    }
    if (!isPlainObject(data) || data.jsonrpc !== '2.0') {
        return null;
    }
    if (typeof data.id !== 'string' && typeof data.id !== 'number') {
        return null;
    }
    if (typeof data.method === 'string') {
        return { kind: 'request', message: data, text };
    }
    if ('method' in data || !('result' in data || 'error' in data)) {
        return null;
    }
    return { kind: 'response', message: data, text };
}

function createMcpPrograms(deps) {
    const {
        enabled, saveDir, fs, spawn, spawnSync, kill, env, platform, execPath, homedir, tmpdir,
        now = Date.now, setInterval: startTimer = setInterval, clearInterval: stopTimer = clearInterval,
        randomBytes = nodeCrypto.randomBytes, goneMs = GONE_MS,
    } = deps;
    const file = path.join(saveDir, FILE_NAME);
    const ownFile = path.join(saveDir, OWN_FILE_NAME);
    // `state` is null until the file has been read; `unreadable` latches.
    let state = null;
    let unreadable = false;
    let dirSyncWarned = false;
    let timer = null;
    // Grants of this run: `once` maps a key to its expiry.
    const once = new Map();
    const session = new Map();
    const programs = new Map();
    // Only programs that have not ended.
    const byKey = new Map();

    function log(line) {
        try {
            deps.log(line);
        } catch {
            // Logging is best effort.
        }
    }

    // True when `state` or `unreadable` says what the file holds.
    function ensureLoaded() {
        if (state !== null || unreadable) {
            return true;
        }
        let text;
        try {
            text = fs.readFileSync(file, 'utf8');
        } catch (error) {
            if (error?.code === 'ENOENT') {
                state = { v: 1, entries: [] };
                return true;
            }
            log(`${FILE_NAME} could not be read (${codeOf(error)}).`);
            return false;
        }
        let parsed = null;
        try {
            parsed = JSON.parse(text);
        } catch {
            // Handled below.
        }
        if (!isPlainObject(parsed) || parsed.v !== 1 || !Array.isArray(parsed.entries) || !parsed.entries.every(isStoredEntry)) {
            unreadable = true;
            log(`${FILE_NAME} cannot be read; it is kept as it is and admits nothing.`);
        } else {
            state = parsed;
        }
        return true;
    }

    function syncDirectory() {
        let fd = null;
        try {
            fd = fs.openSync(saveDir, 'r');
            fs.fsyncSync(fd);
        } catch (error) {
            if (!DIR_SYNC_UNSUPPORTED.includes(error?.code) && !dirSyncWarned) {
                dirSyncWarned = true;
                log(`The save directory could not be synced (${codeOf(error)}).`);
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

    // Temp, fsync, rename. False leaves the file as it was.
    function replaceFile(name, value) {
        const buffer = Buffer.from(JSON.stringify(value), 'utf8');
        const tmp = path.join(saveDir, `${name}.tmp-${randomBytes(8).toString('hex')}`);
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
            fs.renameSync(tmp, path.join(saveDir, name));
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
            log(`${name} could not be written (${codeOf(error)}).`);
            return false;
        }
        syncDirectory();
        return true;
    }

    // Memory changes after the file did.
    function writeEntries(entries) {
        const next = { v: 1, entries };
        if (!replaceFile(FILE_NAME, next)) {
            return false;
        }
        state = next;
        return true;
    }

    // The user's own names that follow the rules, or null for a file that cannot
    // be read now.
    function readOwnList() {
        let bytes;
        try {
            bytes = fs.readFileSync(ownFile);
        } catch (error) {
            if (error?.code === 'ENOENT') {
                return [];
            }
            log(`${OWN_FILE_NAME} could not be read (${codeOf(error)}).`);
            return null;
        }
        let parsed = null;
        if (bytes.length <= OWN_FILE_LIMIT_BYTES) {
            try {
                parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
            } catch {
                // Handled below.
            }
        }
        if (!isPlainObject(parsed) || parsed.v !== 1 || !Array.isArray(parsed.programs)) {
            log(`${OWN_FILE_NAME} cannot be read; it is kept as it is and admits nothing.`);
            return null;
        }
        const programs = [];
        for (const entry of parsed.programs) {
            if (typeof entry !== 'string' || programs.includes(entry)) {
                continue;
            }
            const checked = checkOwnProgram(entry, platform === 'win32');
            if (checked.ok && checked.program === entry) {
                programs.push(entry);
            }
        }
        return programs;
    }

    // What adding `text` would do: the entry and the list it joins, or the reason
    // it cannot be added.
    function judgeOwn(text) {
        const checked = checkOwnProgram(text, platform === 'win32');
        if (!checked.ok) {
            return { reason: checked.reason };
        }
        const programs = readOwnList();
        if (programs === null) {
            return { reason: 'unreadable' };
        }
        if (programs.includes(checked.program)) {
            return { reason: 'duplicate' };
        }
        if (programs.length >= OWN_LIST_LIMIT) {
            return { reason: 'full' };
        }
        return { program: checked.program, programs };
    }

    function ownList() {
        if (!enabled) {
            return refusal('off');
        }
        const programs = readOwnList();
        return ok(programs === null ? { programs: [], unreadable: true } : { programs, unreadable: false });
    }

    // Judges only: the page asks before its warning and then adds.
    function ownCheck(body) {
        if (!enabled) {
            return refusal('off');
        }
        if (!isPlainObject(body) || typeof body.program !== 'string') {
            return refusal('bad-request');
        }
        const judged = judgeOwn(body.program);
        return ok(judged.reason === undefined ? { ok: true, program: judged.program } : { ok: false, reason: judged.reason });
    }

    function ownAdd(body) {
        if (!enabled) {
            return refusal('off');
        }
        if (!isPlainObject(body) || typeof body.program !== 'string') {
            return refusal('bad-request');
        }
        const judged = judgeOwn(body.program);
        if (judged.reason !== undefined) {
            return ok({ ok: false, reason: judged.reason });
        }
        return ok(replaceFile(OWN_FILE_NAME, { v: 1, programs: [...judged.programs, judged.program] })
            ? { ok: true, program: judged.program }
            : { ok: false, reason: 'not-saved' });
    }

    function ownRemove(body) {
        if (!enabled) {
            return refusal('off');
        }
        if (!isPlainObject(body) || typeof body.program !== 'string') {
            return refusal('bad-request');
        }
        const programs = readOwnList();
        if (programs === null) {
            return ok({ ok: false, reason: 'unreadable' });
        }
        if (programs.includes(body.program)
            && !replaceFile(OWN_FILE_NAME, { v: 1, programs: programs.filter((entry) => entry !== body.program) })) {
            return ok({ ok: false, reason: 'not-saved' });
        }
        return ok();
    }

    function setAside() {
        try {
            fs.renameSync(file, path.join(saveDir, UNREADABLE_NAME));
        } catch (error) {
            log(`${FILE_NAME} could not be set aside (${codeOf(error)}).`);
            return false;
        }
        unreadable = false;
        state = { v: 1, entries: [] };
        return true;
    }

    function load() {
        try {
            for (const name of fs.readdirSync(saveDir)) {
                if (TEMP_RE.test(name) || OWN_TEMP_RE.test(name)) {
                    fs.unlinkSync(path.join(saveDir, name));
                }
            }
        } catch (error) {
            log(`Could not remove leftover temporary files (${codeOf(error)}).`);
        }
        ensureLoaded();
    }

    function isRemembered(owner, hash) {
        return ensureLoaded() && !unreadable && state.entries.some((entry) => entry.owner === owner && entry.hash === hash);
    }

    // A yes that stays: remembered, or given for this page's session.
    function isStanding(page, owners, hash) {
        return owners.some((owner) => session.has(grantKey(page, owner, hash)) || isRemembered(owner, hash));
    }

    // The key of a live single-use yes of one of the owners, or null.
    function onceFor(page, owners, hash) {
        for (const owner of owners) {
            const key = grantKey(page, owner, hash);
            const expires = once.get(key);
            if (expires !== undefined) {
                if (now() < expires) {
                    return key;
                }
                once.delete(key);
            }
        }
        return null;
    }

    function keep(grants, key, value) {
        grants.delete(key);
        grants.set(key, value);
        if (grants.size > SESSION_GRANT_LIMIT) {
            grants.delete(grants.keys().next().value);
        }
    }

    function approved(body) {
        if (!enabled) {
            return refusal('off');
        }
        if (!isPlainObject(body) || !isId(body.page) || !isOwnerList(body.owners) || !isHash(body.hash)) {
            return refusal('bad-request');
        }
        return ok({ approved: isStanding(body.page, body.owners, body.hash) });
    }

    function approve(body) {
        if (!enabled) {
            return refusal('off');
        }
        // A schedule's yes comes from `setRun` alone, so there is no single-use or
        // session yes for a run.
        if (!isPlainObject(body) || !isId(body.page) || !isOwner(body.owner) || body.owner.startsWith(RUN_PREFIX)
            || !isHash(body.hash) || !['once', 'session', 'remember'].includes(body.choice)) {
            return refusal('bad-request');
        }
        const key = grantKey(body.page, body.owner, body.hash);
        if (body.choice === 'once') {
            keep(once, key, now() + ONCE_MS);
            return ok();
        }
        if (body.choice === 'session') {
            keep(session, key, true);
            return ok();
        }
        if (!ensureLoaded() || (unreadable && !setAside())) {
            return refusal('io');
        }
        const entries = state.entries.filter((entry) => !(entry.owner === body.owner && entry.hash === body.hash));
        entries.push({ owner: body.owner, hash: body.hash, at: now() });
        return writeEntries(entries) ? ok() : refusal('io');
    }

    // Replaces the rows of one schedule in one write: rows of `hashes` stay with
    // their time and the rest of that owner's go; `add` also stores the missing
    // ones. A removal works while programs are off, as `revoke` does.
    function setRun(body) {
        if (!isPlainObject(body) || !isOwner(body.owner) || !body.owner.startsWith(RUN_PREFIX)
            || !Array.isArray(body.hashes) || !body.hashes.every(isHash) || typeof body.add !== 'boolean') {
            return refusal('bad-request');
        }
        if (body.add && !enabled) {
            return refusal('off');
        }
        if (!ensureLoaded()) {
            return refusal('io');
        }
        if (unreadable) {
            // The file admits nothing, so there is nothing to take back.
            if (!body.add) {
                return ok();
            }
            if (!setAside()) {
                return refusal('io');
            }
        }
        const wanted = new Set(body.hashes);
        const entries = state.entries.filter((entry) => entry.owner !== body.owner || wanted.has(entry.hash));
        if (body.add) {
            for (const hash of wanted) {
                if (!entries.some((entry) => entry.owner === body.owner && entry.hash === hash)) {
                    entries.push({ owner: body.owner, hash, at: now() });
                }
            }
        }
        const unchanged = entries.length === state.entries.length && entries.every((entry, index) => entry === state.entries[index]);
        return unchanged || writeEntries(entries) ? ok() : refusal('io');
    }

    function list() {
        if (!ensureLoaded()) {
            return refusal('io');
        }
        if (unreadable) {
            return ok({ rows: [], unreadable: true });
        }
        return ok({ rows: state.entries.map(({ owner, hash, at }) => ({ owner, hash, at })), unreadable: false });
    }

    function revoke(body) {
        if (!isPlainObject(body) || !isOwner(body.owner) || !isHash(body.hash)) {
            return refusal('bad-request');
        }
        if (!ensureLoaded()) {
            return refusal('io');
        }
        if (unreadable) {
            return refusal('unreadable');
        }
        const entries = state.entries.filter((entry) => !(entry.owner === body.owner && entry.hash === body.hash));
        if (entries.length !== state.entries.length && !writeEntries(entries)) {
            return refusal('io');
        }
        return ok();
    }

    // The file first; only then are the grants of this run dropped and every
    // program, starting ones included, ended.
    function restoreClear() {
        if (!ensureLoaded()) {
            return refusal('io');
        }
        let removed = 0;
        if (unreadable) {
            if (!setAside() || !writeEntries([])) {
                return refusal('io');
            }
        } else if (state.entries.length > 0) {
            removed = state.entries.length;
            if (!writeEntries([])) {
                return refusal('io');
            }
        }
        once.clear();
        session.clear();
        for (const program of [...programs.values()]) {
            end(program);
        }
        return ok({ ok: true, removed });
    }

    function runningCount() {
        return byKey.size;
    }

    // The program unused longest that is not answering a call, or undefined. A
    // run's program is never ended for another start.
    function evictable() {
        let victim;
        for (const program of byKey.values()) {
            if (!program.forRun && program.pending.size === 0 && (victim === undefined || program.lastUse < victim.lastUse)) {
                victim = program;
            }
        }
        return victim;
    }

    function ensureTimer() {
        if (timer === null) {
            timer = startTimer(sweep, SWEEP_MS);
            timer?.unref?.();
        }
    }

    function killRoot(program) {
        if (program.exited) {
            return;
        }
        try {
            kill(program.child.pid, 'SIGKILL');
        } catch {
            // The root is already gone.
        }
    }

    function taskkillPath() {
        return `${env.SystemRoot || env.SYSTEMROOT || 'C:\\Windows'}\\System32\\taskkill.exe`;
    }

    // Ends the program and what it started, without blocking the server.
    function stopTree(program) {
        const pid = program.child.pid;
        if (!Number.isInteger(pid) || pid <= 0) {
            return;
        }
        if (platform !== 'win32') {
            try {
                kill(-pid, 'SIGKILL');
            } catch {
                // The group is already gone.
            }
            return;
        }
        // The pid of a root that exited may belong to another process by now.
        if (program.exited) {
            return;
        }
        try {
            const killer = spawn(taskkillPath(), ['/T', '/F', '/PID', String(pid)], { stdio: 'ignore', windowsHide: true });
            killer.on('error', () => killRoot(program));
            killer.on('exit', (code) => {
                if (code !== 0) {
                    killRoot(program);
                }
            });
        } catch {
            killRoot(program);
        }
    }

    // The exit hook: everything synchronous, one taskkill for all trees on Windows.
    function stopAll() {
        const live = [...programs.values()].filter((program) => !program.ended && Number.isInteger(program.child.pid));
        if (platform !== 'win32') {
            for (const program of live) {
                stopTree(program);
            }
            return;
        }
        const running = live.filter((program) => !program.exited);
        if (running.length === 0) {
            return;
        }
        let result;
        try {
            const pids = running.flatMap((program) => ['/PID', String(program.child.pid)]);
            result = spawnSync(taskkillPath(), ['/T', '/F', ...pids], { stdio: 'ignore', windowsHide: true, timeout: TASKKILL_TIMEOUT_MS });
        } catch {
            result = null;
        }
        if (result === null || result === undefined || result.error !== undefined || result.status !== 0) {
            for (const program of running) {
                killRoot(program);
            }
        }
    }

    function settleStart(program, started) {
        if (program.settle !== null) {
            program.settle(started);
            program.settle = null;
        }
    }

    function wake(follower) {
        follower.wake?.();
    }

    function end(program) {
        if (program.ended) {
            return;
        }
        program.ended = true;
        program.endedAt = now();
        if (byKey.get(program.key) === program) {
            byKey.delete(program.key);
        }
        stopTree(program);
        program.partial = [];
        program.partialBytes = 0;
        program.pending.clear();
        program.init.waiters = [];
        settleStart(program, false);
        for (const follower of program.followers.values()) {
            wake(follower);
        }
    }

    function dropFollower(program, follower) {
        program.followers.delete(follower.id);
        for (const [key, waiting] of program.pending) {
            if (waiting.follower === follower.id) {
                program.pending.delete(key);
            }
        }
        program.init.waiters = program.init.waiters.filter((waiter) => waiter.follower !== follower.id);
        wake(follower);
    }

    function sweep() {
        const t = now();
        for (const program of [...programs.values()]) {
            if (program.ended) {
                if (t - program.endedAt >= ENDED_KEEP_MS) {
                    programs.delete(program.id);
                }
                continue;
            }
            // A held poll is contact for as long as it is held.
            for (const follower of program.followers.values()) {
                if (follower.wake !== null) {
                    follower.lastHeard = t;
                    program.lastContact = t;
                }
            }
            if (t - program.lastContact >= goneMs) {
                end(program);
            } else if (program.init.result === undefined && t - program.spawnedAt >= START_MS) {
                end(program);
            } else if (program.pending.size === 0 && t - program.lastUse >= IDLE_MS) {
                end(program);
            } else {
                for (const follower of [...program.followers.values()]) {
                    if (t - follower.lastHeard >= goneMs) {
                        dropFollower(program, follower);
                    }
                }
            }
        }
        if (programs.size === 0 && timer !== null) {
            stopTimer(timer);
            timer = null;
        }
    }

    // Queues one answer for the follower that asked. An answer that does not fit
    // becomes an error for that call.
    function deliver(program, followerId, id, text) {
        const follower = program.followers.get(followerId);
        if (follower === undefined) {
            return;
        }
        let answer = text;
        if (follower.queuedBytes + Buffer.byteLength(answer) > QUEUE_LIMIT_BYTES) {
            answer = JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32000, message: 'The answer is too large to wait for.' } });
        }
        const bytes = Buffer.byteLength(answer);
        follower.queue.push({ n: follower.nextN++, text: answer, bytes });
        follower.queuedBytes += bytes;
        wake(follower);
    }

    function writeToProgram(program, message) {
        program.child.stdin.write(`${JSON.stringify(message)}\n`);
    }

    function handleLine(program, line) {
        const parsed = classifyLine(line);
        if (parsed === null) {
            return;
        }
        const { message } = parsed;
        if (parsed.kind === 'request') {
            if (program.child.stdin.writableLength > STDIN_LIMIT_BYTES) {
                return;
            }
            writeToProgram(program, message.method === 'ping'
                ? { jsonrpc: '2.0', id: message.id, result: {} }
                : { jsonrpc: '2.0', id: message.id, error: { code: -32601, message: 'Method not found' } });
            return;
        }
        const key = JSON.stringify(message.id);
        const waiting = program.pending.get(key);
        const init = program.init;
        if (init.sentKey !== null && init.sentKey === key) {
            init.sentKey = null;
            program.pending.delete(key);
            const failed = 'error' in message;
            if (!failed) {
                init.result = message.result;
            }
            if (waiting !== undefined) {
                program.lastUse = now();
                deliver(program, waiting.follower, message.id, parsed.text);
            }
            for (const waiter of init.waiters) {
                const answer = failed
                    ? { jsonrpc: '2.0', id: waiter.id, error: message.error }
                    : { jsonrpc: '2.0', id: waiter.id, result: message.result };
                deliver(program, waiter.follower, waiter.id, JSON.stringify(answer));
            }
            init.waiters = [];
            return;
        }
        if (waiting === undefined) {
            return;
        }
        program.pending.delete(key);
        program.lastUse = now();
        deliver(program, waiting.follower, message.id, parsed.text);
    }

    // Splits the output at newlines before decoding, so a character that arrives
    // in two chunks is decoded whole.
    function handleOutput(program, chunk) {
        let from = 0;
        while (!program.ended) {
            const at = chunk.indexOf(10, from);
            const part = chunk.subarray(from, at === -1 ? chunk.length : at);
            if (program.partialBytes + part.length > LINE_LIMIT_BYTES) {
                log('A program wrote a line that is too long and was stopped.');
                end(program);
                return;
            }
            if (at === -1) {
                if (part.length > 0) {
                    program.partial.push(part);
                    program.partialBytes += part.length;
                }
                return;
            }
            const line = Buffer.concat([...program.partial, part]).toString('utf8');
            program.partial = [];
            program.partialBytes = 0;
            handleLine(program, line);
            from = at + 1;
        }
    }

    // The one place a program is spawned. Its callers have checked the setting
    // and a yes for the hash of exactly these values.
    function spawnProgram(launch, pairs, key, forRun) {
        let cwd = tmpdir;
        try {
            if (fs.statSync(homedir).isDirectory()) {
                cwd = homedir;
            }
        } catch {
            // The temp folder.
        }
        let child;
        try {
            child = spawn(launch.file, launch.args, {
                shell: false,
                cwd,
                env: childEnv(env, pairs, { platform, execPath }),
                stdio: ['pipe', 'pipe', 'ignore'],
                windowsHide: true,
                detached: platform !== 'win32',
            });
        } catch (error) {
            log(`A program could not be started (${codeOf(error)}).`);
            return null;
        }
        const t = now();
        let settle;
        const started = new Promise((resolve) => {
            settle = resolve;
        });
        const program = {
            id: randomBytes(16).toString('hex'), key, forRun, child, started, settle,
            followers: new Map(), pending: new Map(),
            init: { result: undefined, sentKey: null, waiters: [], notified: false },
            spawnedAt: t, lastContact: t, lastUse: t,
            ended: false, endedAt: 0, exited: false, partial: [], partialBytes: 0,
        };
        let running = false;
        child.once('spawn', () => {
            running = true;
            settleStart(program, true);
        });
        child.on('error', (error) => {
            if (!running) {
                log(`A program could not be started (${codeOf(error)}).`);
                end(program);
                programs.delete(program.id);
            }
        });
        child.on('exit', () => {
            program.exited = true;
            // A root that exits by itself leaves its group behind.
            if (platform !== 'win32' && !program.ended) {
                stopTree(program);
            }
            // `close` follows once the output is drained; a child that holds it
            // open must not keep the program listed.
            setTimeout(() => end(program), EXIT_DRAIN_MS).unref?.();
        });
        child.on('close', () => {
            if (running) {
                end(program);
            }
        });
        // A program that is gone or closed its input must not end the server.
        child.stdin?.on('error', () => undefined);
        child.stdout?.on('error', () => undefined);
        child.stdout?.on('data', (chunk) => {
            if (!program.ended) {
                handleOutput(program, chunk);
            }
        });
        programs.set(program.id, program);
        byKey.set(key, program);
        ensureTimer();
        return program;
    }

    function addFollower(program, id) {
        let follower = program.followers.get(id);
        if (follower === undefined) {
            follower = { id, queue: [], queuedBytes: 0, nextN: 1, seen: new Set(), lastHeard: 0, wake: null };
            program.followers.set(id, follower);
        }
        follower.lastHeard = now();
        program.lastContact = follower.lastHeard;
    }

    // `runner` says the request carries the schedule runner's key. The route sets
    // it from the verified key; the body is never asked.
    async function start(body, { runner = false } = {}) {
        // Before the request is read: nothing of it matters while this is off.
        if (!enabled) {
            return refusal('off');
        }
        if (!isPlainObject(body) || !isId(body.page) || !isId(body.follower) || !isOwnerList(body.owners)
            || typeof body.command !== 'string' || !Array.isArray(body.args) || !body.args.every((arg) => typeof arg === 'string')
            || !isPairList(body.env)) {
            return refusal('bad-request');
        }
        // The runner starts for a schedule, and only the runner does.
        const forRun = body.owners[0].startsWith(RUN_PREFIX);
        if (runner !== forRun) {
            return refusal('bad-request');
        }
        const args = [...body.args];
        const pairs = body.env.map(([name, value]) => [name, value]);
        // Read at every start, so a removed program does not start again.
        const ownPrograms = PROGRAMS.includes(body.command) ? [] : readOwnList() ?? [];
        const launch = resolveLaunch(body.command, args, { platform, execPath, env, fs, ownPrograms });
        if (typeof launch === 'string') {
            return refusal(launch);
        }
        // No await from here to the spawn: a restore clear cannot come between a
        // yes and the program it admits.
        const hash = programHash(body.command, args, pairs);
        // A run has only the stored yes of its own schedule.
        const standing = forRun ? isRemembered(body.owners[0], hash) : isStanding(body.page, body.owners, hash);
        const single = standing || forRun ? null : onceFor(body.page, body.owners, hash);
        if (!standing && single === null) {
            return refusal('approval-needed');
        }
        const key = programKey(body.owners, hash, body.follower);
        let program = byKey.get(key);
        if (program === undefined && runningCount() >= PROGRAM_LIMIT) {
            // Nobody is there to notice a program ended for an unattended run.
            const victim = forRun ? undefined : evictable();
            if (victim === undefined) {
                return refusal('too-many');
            }
            end(victim);
        }
        if (single !== null) {
            once.delete(single);
        }
        if (program === undefined) {
            program = spawnProgram(launch, pairs, key, forRun);
            if (program === null) {
                return refusal('start-failed');
            }
        }
        addFollower(program, body.follower);
        if (!(await program.started) || program.ended) {
            return refusal('start-failed');
        }
        return ok({ program: program.id });
    }

    // The program and follower of a request, when both are still known. To a
    // caller of the other kind the program is unknown.
    function followerOf(body, runner) {
        const program = programs.get(body.program);
        const follower = program?.followers.get(body.follower);
        return follower === undefined || program.forRun !== runner ? null : { program, follower };
    }

    function send(body, { runner = false } = {}) {
        if (!isPlainObject(body) || !Number.isSafeInteger(body.n) || body.n < 0 || !isPlainObject(body.message)) {
            return refusal('bad-request');
        }
        const found = followerOf(body, runner);
        if (found === null || found.program.ended) {
            return refusal('gone');
        }
        const { program, follower } = found;
        follower.lastHeard = now();
        program.lastContact = follower.lastHeard;
        const { message, n } = body;
        if (follower.seen.has(n)) {
            return ok();
        }
        if (program.child.stdin.writableLength > STDIN_LIMIT_BYTES) {
            return refusal('busy');
        }
        follower.seen.add(n);
        if (follower.seen.size > SEEN_LIMIT) {
            follower.seen.delete(follower.seen.values().next().value);
        }
        program.lastUse = now();
        const hasId = typeof message.id === 'string' || typeof message.id === 'number';
        const init = program.init;
        if (message.method === 'initialize' && hasId) {
            if (init.result !== undefined) {
                deliver(program, follower.id, message.id, JSON.stringify({ jsonrpc: '2.0', id: message.id, result: init.result }));
            } else if (init.sentKey !== null) {
                init.waiters.push({ follower: follower.id, id: message.id });
            } else {
                init.sentKey = JSON.stringify(message.id);
                program.pending.set(init.sentKey, { follower: follower.id });
                writeToProgram(program, message);
            }
            return ok();
        }
        if (message.method === 'notifications/initialized' && !hasId) {
            if (!init.notified) {
                init.notified = true;
                writeToProgram(program, message);
            }
            return ok();
        }
        if (typeof message.method === 'string' && hasId) {
            program.pending.set(JSON.stringify(message.id), { follower: follower.id });
        }
        writeToProgram(program, message);
        return ok();
    }

    async function follow(body, { runner = false } = {}) {
        if (!isPlainObject(body) || !Number.isSafeInteger(body.after) || body.after < 0
            || !Number.isFinite(body.waitMs) || body.waitMs < 0) {
            return refusal('bad-request');
        }
        const found = followerOf(body, runner);
        if (found === null) {
            return refusal('gone');
        }
        const { program, follower } = found;
        const heard = () => {
            follower.lastHeard = now();
            program.lastContact = follower.lastHeard;
        };
        heard();
        // `after` confirms what the page has; the rest is sent again.
        follower.queue = follower.queue.filter((item) => item.n > body.after);
        follower.queuedBytes = follower.queue.reduce((total, item) => total + item.bytes, 0);
        wake(follower);
        const waitMs = Math.min(body.waitMs, WAIT_LIMIT_MS);
        if (follower.queue.length === 0 && !program.ended && waitMs > 0) {
            await new Promise((resolve) => {
                const done = () => {
                    clearTimeout(held);
                    if (follower.wake === done) {
                        follower.wake = null;
                    }
                    resolve();
                };
                const held = setTimeout(done, waitMs);
                follower.wake = done;
            });
        }
        heard();
        if (program.followers.get(follower.id) !== follower) {
            return refusal('gone');
        }
        const messages = follower.queue.map(({ n, text }) => ({ n, text }));
        return ok(program.ended ? { messages, ended: true } : { messages });
    }

    // `now` ends the program for everybody; without it the follower only leaves.
    function stop(body, { runner = false } = {}) {
        if (!isPlainObject(body) || typeof body.now !== 'boolean') {
            return refusal('bad-request');
        }
        const program = programs.get(body.program);
        if (program === undefined) {
            return ok();
        }
        if (program.forRun !== runner) {
            return refusal('gone');
        }
        if (body.now) {
            end(program);
            return ok();
        }
        const follower = program.followers.get(body.follower);
        if (follower !== undefined) {
            program.lastContact = now();
            dropFollower(program, follower);
        }
        return ok();
    }

    return { load, approved, approve, setRun, start, send, follow, stop, list, revoke, restoreClear, ownList, ownCheck, ownAdd, ownRemove, stopAll, sweep };
}

module.exports = { createMcpPrograms, FILE_NAME, OWN_FILE_NAME };
