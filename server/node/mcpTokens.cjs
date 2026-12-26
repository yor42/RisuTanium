// The newest refresh token of each MCP sign-in, for the `/api/mcp-oauth/*` routes
// of server.cjs. `save/__mcp-tokens.json`:
// `{"v":1,"entries":[{id,url,clientId,tokenUrl,at,refresh,t,dead?,known?}],...unknown members}`.
//
// An entry belongs to one sign-in: `id`, `url`, `clientId`, `tokenUrl` and `at`
// all match, so a stale page or a restored backup never overwrites a newer
// sign-in. A dead entry holds `dead`, the SHA-256 of the saved token that was
// last refused, and an empty `refresh`. The client secret is never stored and
// access tokens stay in memory.
//
// `known` holds the SHA-256 of up to 1024 refresh tokens that a saved copy may
// hold: those a caller sent and those a page was handed. A token only this
// server has seen is not listed. A page's token that is neither the stored one
// nor listed is foreign, possibly newer than the stored one: `sync` leaves it,
// and `token` tries it first and ignores the cached access token. It is listed
// only once it has renewed or been refused.
//
// A renewed token, and the hash of a token handed to a page, are in the file
// before the answer. If the file cannot be written, memory keeps them and
// every later call writes again. `token` and `forget` run one at a time per
// id, and a renewal does not stop because its caller went away.
//
// A file that cannot be parsed, has another version or a wrong shape is
// `unreadable` and kept as it is; a new sign-in renames it aside and starts a
// fresh one. An I/O error is not `unreadable`: the next call reads again.
//
// No token, secret, id, address or provider message reaches a log line or an
// error answer. No function the module-load wiring calls throws.
'use strict';

const nodeCrypto = require('crypto');
const path = require('path');
const zlib = require('zlib');

const FILE_NAME = '__mcp-tokens.json';
const UNREADABLE_NAME = `${FILE_NAME}.unreadable`;
const TEMP_RE = /^__mcp-tokens\.json\.tmp-[0-9a-f]{16}$/;
// The directory cannot be opened or synced on this platform; the rename still
// committed the write.
const DIR_SYNC_UNSUPPORTED = ['EISDIR', 'EPERM', 'EINVAL'];
const EXPIRY_MARGIN_MS = 30_000;
const SWEEP_AGE_MS = 24 * 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 30_000;
const ANSWER_LIMIT_BYTES = 64 * 1024;
const SYNC_ITEM_LIMIT = 64;
const URL_LIMIT = 2048;
const CLIENT_ID_LIMIT = 1024;
const TEXT_LIMIT = 8192;
const KNOWN_LIMIT = 1024;
const DECODERS = new Map([['gzip', zlib.gunzipSync], ['deflate', zlib.inflateSync], ['br', zlib.brotliDecompressSync]]);

const ERRORS = {
    'mcp-oauth-bad-request': [400, 'The request is not valid.'],
    'mcp-oauth-dead': [409, 'The sign-in has ended.'],
    'mcp-oauth-refused': [409, 'The sign-in client was refused.'],
    'mcp-oauth-unreadable': [409, 'The stored sign-ins cannot be read.'],
    'mcp-oauth-unavailable': [502, 'The sign-in could not be renewed.'],
    'mcp-oauth-io': [500, 'The stored sign-ins could not be accessed.'],
};

function failure(code) {
    const [status, error] = ERRORS[code];
    return { status, body: { error, code } };
}

function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isText(value, limit) {
    return typeof value === 'string' && value.length <= limit;
}

// The five fields that name a sign-in. `refresh` may be empty (`sync`).
function isSignIn(item) {
    return isPlainObject(item)
        && isText(item.id, TEXT_LIMIT) && item.id !== ''
        && isText(item.url, URL_LIMIT)
        && isText(item.clientId, CLIENT_ID_LIMIT)
        && isText(item.tokenUrl, TEXT_LIMIT)
        && Number.isFinite(item.at)
        && isText(item.refresh, TEXT_LIMIT);
}

function identityOf(item) {
    return JSON.stringify([item.id, item.url, item.clientId, item.tokenUrl, item.at]);
}

function isStoredEntry(entry) {
    return isPlainObject(entry)
        && typeof entry.id === 'string'
        && typeof entry.url === 'string'
        && typeof entry.clientId === 'string'
        && typeof entry.tokenUrl === 'string'
        && Number.isFinite(entry.at)
        && typeof entry.refresh === 'string'
        && Number.isFinite(entry.t)
        && (entry.dead === undefined || typeof entry.dead === 'string')
        && (entry.known === undefined || (Array.isArray(entry.known) && entry.known.every((hash) => typeof hash === 'string')));
}

function hashOf(token) {
    return nodeCrypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

// Lists the token in `known`, oldest dropped first. True when the list changed.
function remember(entry, token) {
    if (token === '') {
        return false;
    }
    const hash = hashOf(token);
    const known = entry.known ?? [];
    if (known.includes(hash)) {
        return false;
    }
    entry.known = [...known, hash].slice(-KNOWN_LIMIT);
    return true;
}

// A token this sign-in's live entry has not seen.
function isForeign(entry, token) {
    return entry !== undefined && entry.refresh !== '' && token !== '' && token !== entry.refresh
        && !(entry.known ?? []).includes(hashOf(token));
}

function parseJsonObject(text) {
    let value;
    try {
        value = JSON.parse(text);
    } catch {
        return null;
    }
    return isPlainObject(value) ? value : null;
}

// The page's `parseTokenResponse` rules; a test holds the two equal.
function parseTokenAnswer(status, contentType, text) {
    const isJson = contentType !== null && /(^|[/+])json\b/i.test(contentType.split(';')[0].trim());
    if (status >= 200 && status < 300) {
        if (!isJson) {
            return { ok: false, error: 'malformed' };
        }
        const body = parseJsonObject(text);
        if (body === null || typeof body.access_token !== 'string' || body.access_token === '') {
            return { ok: false, error: 'malformed' };
        }
        const rawType = body.token_type;
        if (rawType !== undefined && (typeof rawType !== 'string' || rawType.toLowerCase() !== 'bearer')) {
            return { ok: false, error: 'malformed' };
        }
        const tokenType = typeof rawType === 'string' ? rawType : 'Bearer';
        const parsed = { ok: true, accessToken: body.access_token, tokenType };
        if (typeof body.refresh_token === 'string' && body.refresh_token !== '') {
            parsed.refreshToken = body.refresh_token;
        }
        if (typeof body.expires_in === 'number' && Number.isFinite(body.expires_in) && body.expires_in > 0) {
            parsed.expiresIn = body.expires_in;
        }
        return parsed;
    }
    if ((status === 400 || status === 401) && isJson) {
        const body = parseJsonObject(text);
        if (body !== null && body.error === 'invalid_grant') {
            return { ok: false, error: 'invalid_grant' };
        }
        if (body !== null && body.error === 'invalid_client') {
            return { ok: false, error: 'invalid_client' };
        }
    }
    return { ok: false, error: 'other' };
}

function createMcpTokens(deps) {
    const { fs, saveDir, requestChecked, policy, maxRedirects, randomBytes = nodeCrypto.randomBytes, now = Date.now, timeoutMs = REQUEST_TIMEOUT_MS } = deps;
    const file = path.join(saveDir, FILE_NAME);
    // `state` is null until the file has been read; `unreadable` latches.
    let state = null;
    let unreadable = false;
    let dirty = false;
    let dirSyncWarned = false;
    const queues = new Map();
    // identity -> {id, at, token, expiresAt, lifetimeMs}
    const cache = new Map();

    function log(line) {
        try {
            deps.log(line);
        } catch {
            // Logging is best effort.
        }
    }

    const codeOf = (error) => error?.code ?? error?.name ?? 'unknown';

    function latchUnreadable(why) {
        unreadable = true;
        log(`${FILE_NAME} cannot be read (${why}); it is kept as it is until a new sign-in replaces it.`);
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
        const parsed = parseJsonObject(text);
        if (parsed === null) {
            latchUnreadable('not a JSON object');
        } else if (parsed.v !== 1) {
            latchUnreadable('another version');
        } else if (!Array.isArray(parsed.entries) || !parsed.entries.every(isStoredEntry)) {
            latchUnreadable('unexpected shape');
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

    // Writes memory to the file: temp, fsync, rename. False leaves `dirty` set.
    function flush() {
        const buffer = Buffer.from(JSON.stringify(state), 'utf8');
        const tmp = path.join(saveDir, `${FILE_NAME}.tmp-${randomBytes(8).toString('hex')}`);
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
            fs.renameSync(tmp, file);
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
            dirty = true;
            log(`${FILE_NAME} could not be written (${codeOf(error)}).`);
            return false;
        }
        dirty = false;
        syncDirectory();
        return true;
    }

    function retryWrite() {
        if (dirty && state !== null) {
            flush();
        }
    }

    function load() {
        try {
            for (const name of fs.readdirSync(saveDir)) {
                if (TEMP_RE.test(name)) {
                    fs.unlinkSync(path.join(saveDir, name));
                }
            }
        } catch (error) {
            log(`Could not remove leftover temporary files (${codeOf(error)}).`);
        }
        ensureLoaded();
    }

    function queued(id, job) {
        const previous = queues.get(id) ?? Promise.resolve();
        const result = previous.then(job, job);
        const tail = result.then(() => undefined, () => undefined);
        queues.set(id, tail);
        tail.then(() => {
            if (queues.get(id) === tail) {
                queues.delete(id);
            }
        });
        return result;
    }

    function entryFor(identity) {
        return state.entries.find((entry) => identityOf(entry) === identity);
    }

    // `tokens`: those a saved copy may hold, listed in the same write.
    function store(item, refresh, dead, tokens = []) {
        let entry = entryFor(identityOf(item));
        if (entry === undefined) {
            entry = { id: item.id, url: item.url, clientId: item.clientId, tokenUrl: item.tokenUrl, at: item.at };
            state.entries.push(entry);
        }
        entry.refresh = refresh;
        entry.t = now();
        if (dead === undefined) {
            delete entry.dead;
        } else {
            entry.dead = dead;
        }
        for (const token of tokens) {
            remember(entry, token);
        }
        flush();
    }

    // Writes only when a token was new to the list.
    function listTokens(entry, tokens) {
        if (tokens.filter((token) => remember(entry, token)).length > 0) {
            flush();
        }
    }

    // The provider's answer. Neither the bytes received nor the decoded text may
    // pass the limit.
    async function readAnswer(response) {
        const encoding = String(response.headers['content-encoding'] ?? 'identity').toLowerCase();
        const decode = DECODERS.get(encoding);
        if (decode === undefined && encoding !== 'identity') {
            response.body.destroy();
            throw Object.assign(new Error('encoded answer'), { code: 'ENCODED_ANSWER' });
        }
        const chunks = [];
        let size = 0;
        for await (const chunk of response.body) {
            size += chunk.length;
            if (size > ANSWER_LIMIT_BYTES) {
                response.body.destroy();
                throw Object.assign(new Error('large answer'), { code: 'ANSWER_TOO_LARGE' });
            }
            chunks.push(chunk);
        }
        const received = Buffer.concat(chunks);
        const plain = decode === undefined ? received : decode(received, { maxOutputLength: ANSWER_LIMIT_BYTES });
        return plain.toString('utf8');
    }

    // One refresh request: the fields of the page's `refreshForm`, the destination
    // and redirect rules of `/proxy-library`, no `${NAME}` substitution and
    // nothing taken from the caller's request.
    async function spend(item, secret, refreshToken, signal) {
        const form = new URLSearchParams();
        form.set('grant_type', 'refresh_token');
        form.set('refresh_token', refreshToken);
        form.set('client_id', item.clientId);
        if (secret !== '') {
            form.set('client_secret', secret);
        }
        if (item.url !== '') {
            form.set('resource', item.url);
        }
        const response = await requestChecked(item.tokenUrl, {
            method: 'POST',
            headers: {
                accept: 'application/json',
                'content-type': 'application/x-www-form-urlencoded',
                'accept-encoding': 'identity',
                'user-agent': 'node',
            },
            body: Buffer.from(form.toString(), 'utf8'),
            signal,
            policy,
            maxRedirects,
            sameOriginOnly: true,
        });
        const text = await readAnswer(response);
        const contentType = response.headers['content-type'] ?? null;
        return { status: response.status, parsed: parseTokenAnswer(response.status, contentType, text) };
    }

    function answerFor(cached, minted, refresh, withRefresh) {
        const body = {
            token: cached.token,
            minted,
            expiresInMs: cached.expiresAt === null ? null : Math.max(0, cached.expiresAt - now()),
            lifetimeMs: cached.lifetimeMs,
        };
        if (withRefresh) {
            body.refresh = refresh;
        }
        return { status: 200, body };
    }

    function isFresh(cached) {
        return cached.expiresAt === null || now() < cached.expiresAt - Math.min(EXPIRY_MARGIN_MS, cached.lifetimeMs / 2);
    }

    async function renew(item, secret, stale, withRefresh) {
        if (!ensureLoaded()) {
            return failure('mcp-oauth-io');
        }
        if (unreadable) {
            return failure('mcp-oauth-unreadable');
        }
        retryWrite();
        const identity = identityOf(item);
        const entry = entryFor(identity);
        if (entry?.dead !== undefined && entry.dead === hashOf(item.refresh)) {
            return failure('mcp-oauth-dead');
        }
        const foreign = isForeign(entry, item.refresh);
        const cached = cache.get(identity);
        const reuse = cached !== undefined && entry !== undefined && !foreign && cached.token !== stale && isFresh(cached);
        if (entry !== undefined && entry.refresh !== '' && !foreign) {
            listTokens(entry, reuse && withRefresh ? [item.refresh, entry.refresh] : [item.refresh]);
        }
        if (reuse) {
            return answerFor(cached, false, entry.refresh, withRefresh);
        }

        const candidates = [];
        if (entry !== undefined && entry.refresh !== '') {
            candidates.push(entry.refresh);
        }
        if (!candidates.includes(item.refresh)) {
            if (foreign) {
                candidates.unshift(item.refresh);
            } else {
                candidates.push(item.refresh);
            }
        }
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(Object.assign(new Error('timed out'), { name: 'AbortError' })), timeoutMs);
        try {
            for (const candidate of candidates) {
                const { status, parsed } = await spend(item, secret, candidate, controller.signal);
                if (parsed.ok) {
                    const refresh = parsed.refreshToken ?? candidate;
                    store(item, refresh, undefined, withRefresh ? [item.refresh, refresh] : [item.refresh]);
                    const lifetimeMs = (parsed.expiresIn ?? 0) * 1000;
                    const fresh = {
                        id: item.id,
                        at: item.at,
                        token: parsed.accessToken,
                        expiresAt: parsed.expiresIn === undefined ? null : now() + lifetimeMs,
                        lifetimeMs,
                    };
                    cache.set(identity, fresh);
                    return answerFor(fresh, true, refresh, withRefresh);
                }
                if (parsed.error !== 'invalid_grant') {
                    log(`A renewal failed: the provider answered ${status}.`);
                    return failure(parsed.error === 'invalid_client' ? 'mcp-oauth-refused' : 'mcp-oauth-unavailable');
                }
                if (foreign && candidate === item.refresh) {
                    listTokens(entry, [item.refresh]);
                }
            }
        } catch (error) {
            log(`A renewal failed: ${codeOf(error)}.`);
            return failure('mcp-oauth-unavailable');
        } finally {
            clearTimeout(timer);
        }
        log('A renewal failed: the provider ended the sign-in.');
        cache.delete(identity);
        store(item, '', hashOf(item.refresh));
        return failure('mcp-oauth-dead');
    }

    // `body`: a sign-in with a non-empty `refresh`, `secret` (may be empty) and an
    // optional `stale` access token. `withRefresh` adds the refresh token to the
    // answer.
    function token(body, { withRefresh }) {
        if (!isSignIn(body) || body.refresh === '' || !isText(body.secret, TEXT_LIMIT)
            || (body.stale !== undefined && !isText(body.stale, TEXT_LIMIT))) {
            return Promise.resolve(failure('mcp-oauth-bad-request'));
        }
        const item = { id: body.id, url: body.url, clientId: body.clientId, tokenUrl: body.tokenUrl, at: body.at, refresh: body.refresh };
        return queued(item.id, () => renew(item, body.secret, body.stale, withRefresh));
    }

    // Answers only where the page must change something: a different live token
    // where the one it sent is empty or listed, or that the token it sent is
    // dead. `sweep` also drops the entries the page did not name that are older
    // than a day.
    function sync(body) {
        if (!isPlainObject(body) || !Array.isArray(body.entries) || body.entries.length > SYNC_ITEM_LIMIT
            || !body.entries.every(isSignIn) || typeof body.sweep !== 'boolean') {
            return failure('mcp-oauth-bad-request');
        }
        if (!ensureLoaded()) {
            return failure('mcp-oauth-io');
        }
        if (unreadable) {
            return failure('mcp-oauth-unreadable');
        }
        retryWrite();
        const changes = [];
        const named = new Set();
        let listed = false;
        for (const item of body.entries) {
            const identity = identityOf(item);
            named.add(identity);
            const entry = entryFor(identity);
            if (entry === undefined) {
                continue;
            }
            if (entry.dead !== undefined) {
                if (item.refresh !== '' && entry.dead === hashOf(item.refresh)) {
                    changes.push({ id: item.id, dead: true });
                }
            } else if (entry.refresh !== '' && !isForeign(entry, item.refresh)) {
                listed = remember(entry, item.refresh) || listed;
                if (entry.refresh !== item.refresh) {
                    listed = remember(entry, entry.refresh) || listed;
                    changes.push({ id: item.id, refresh: entry.refresh });
                }
            }
        }
        if (body.sweep) {
            const cutoff = now() - SWEEP_AGE_MS;
            const kept = state.entries.filter((entry) => named.has(identityOf(entry)) || entry.t >= cutoff);
            if (kept.length !== state.entries.length) {
                for (const entry of state.entries) {
                    if (!kept.includes(entry)) {
                        cache.delete(identityOf(entry));
                    }
                }
                state.entries = kept;
                listed = true;
            }
        }
        if (listed) {
            flush();
        }
        return { status: 200, body: { entries: changes } };
    }

    function dropSignIns(id, keepAt, signIn) {
        if (!ensureLoaded()) {
            return failure('mcp-oauth-io');
        }
        if (unreadable) {
            if (!signIn) {
                return failure('mcp-oauth-unreadable');
            }
            try {
                fs.renameSync(file, path.join(saveDir, UNREADABLE_NAME));
            } catch (error) {
                log(`${FILE_NAME} could not be set aside (${codeOf(error)}).`);
                return failure('mcp-oauth-io');
            }
            unreadable = false;
            state = { v: 1, entries: [] };
            flush();
            return { status: 200, body: { ok: true } };
        }
        const dropped = (other) => other.id === id && other.at !== keepAt;
        for (const [identity, cached] of cache) {
            if (dropped(cached)) {
                cache.delete(identity);
            }
        }
        const kept = state.entries.filter((entry) => !dropped(entry));
        if (kept.length !== state.entries.length) {
            state.entries = kept;
            dirty = true;
        }
        if (dirty && !flush()) {
            return failure('mcp-oauth-io');
        }
        return { status: 200, body: { ok: true } };
    }

    // Drops every sign-in of `id` but the one made at `keepAt`. With `signIn`, an
    // unreadable file is renamed aside and replaced.
    function forget(body) {
        if (!isPlainObject(body) || !isText(body.id, TEXT_LIMIT) || body.id === ''
            || (body.keepAt !== undefined && !Number.isFinite(body.keepAt))
            || (body.signIn !== undefined && body.signIn !== true)) {
            return Promise.resolve(failure('mcp-oauth-bad-request'));
        }
        return queued(body.id, () => dropSignIns(body.id, body.keepAt, body.signIn === true));
    }

    return { load, token, sync, forget };
}

module.exports = { createMcpTokens, parseTokenAnswer, failure };
