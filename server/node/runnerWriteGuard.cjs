'use strict';
// The server's backstop for the schedule runner key: the runner page only reads
// storage, so a storage write from the runner's key is refused before it takes a
// lock or touches a file. Any other key, and a request with no verified key,
// passes untouched. An unreadable binding means "not the runner" for storage
// (the no-commit mode of the runner page is the primary rule, and an attended
// save must not stop over a bad binding file); substitution asks the same
// question and fails closed instead.

const KEY_NAME_PATTERN = /^(?:[0-9a-fA-F]{2})+$/;

// The UTF-8 key name of a hex file name, or null when the hex is not whole,
// does not decode, or does not survive the round trip back to the same bytes.
function decodeKeyName(hex) {
    if (typeof hex !== 'string' || !KEY_NAME_PATTERN.test(hex)) {
        return null;
    }
    const bytes = Buffer.from(hex, 'hex');
    const name = new TextDecoder('utf-8', { fatal: true });
    let decoded;
    try {
        decoded = name.decode(bytes);
    } catch {
        return null;
    }
    if (!Buffer.from(decoded, 'utf-8').equals(bytes)) {
        return null;
    }
    return decoded;
}

// The only storage keys a runner may write or remove: the approval log and the
// folder undo journal an unattended tool run produces. Everything else, and
// every other route (upload, touch, export), stays refused.
const RUNNER_TOOL_KEYS = [
    (name) => name === 'consent/tool-audit.json',
    (name) => name.startsWith('consent/folder-undo/') && name.length > 'consent/folder-undo/'.length,
];

function isAllowed(allow, name) {
    return allow.some((entry) => (typeof entry === 'function' ? entry(name) === true : entry === name));
}

// `isRunnerKey(keyHash)` may throw; `isIoError(error)` says whether the throw is
// the binding's own I/O error (anything else is rethrown). `log` is given one
// line per distinct failure.
function createRunnerWriteGuard({ isRunnerKey, isIoError, log }) {
    const logged = new Set();
    function logOnce(key, message) {
        if (logged.has(key)) {
            return;
        }
        logged.add(key);
        log(message);
    }

    // 'runner', 'other' or 'unreadable' for the key hash of a verified request.
    function callerRole(req) {
        const keyHash = req?.authKeyHash;
        if (typeof keyHash !== 'string' || keyHash === '') {
            return 'other';
        }
        try {
            return isRunnerKey(keyHash) ? 'runner' : 'other';
        } catch (error) {
            if (!isIoError(error)) {
                throw error;
            }
            logOnce(`binding:${error.code ?? error.message}`, `Runner write guard: could not read the runner binding: ${error.message}`);
            return 'unreadable';
        }
    }

    // True after the 403 was sent. `names` is the hex file names of the
    // request, or null for a route that names none; the runner is refused on
    // a null, on a name that does not decode, and on any name `allow` does not
    // list, and a batch is refused whole.
    function refuseRunnerWrite(req, res, names, { allow = [] } = {}) {
        if (callerRole(req) !== 'runner') {
            return false;
        }
        if (names !== null && names.length > 0 && names.every((name) => {
            const decoded = decodeKeyName(name);
            return decoded !== null && isAllowed(allow, decoded);
        })) {
            return false;
        }
        res.status(403).send({ error: 'The schedule runner may not write storage.', code: 'runner-read-only' });
        return true;
    }

    return { callerRole, refuseRunnerWrite };
}

module.exports = { decodeKeyName, createRunnerWriteGuard, RUNNER_TOOL_KEYS };
