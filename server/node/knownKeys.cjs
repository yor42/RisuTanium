// The known public-key hashes, `save/__known_public_key_hashes.json`: a JSON
// array of sha256 hex strings, one per browser key allowed to authenticate.
// Login, runner enrol and runner unpair share this one writer. A write is a
// temp file, an fsync and a rename, and the in-memory list changes only after
// the rename, so a failed write leaves both the file and the list as they were.
'use strict';

const path = require('path');
const crypto = require('crypto');

const KEYS_NAME = '__known_public_key_hashes.json';

function describeError(error) {
    return error?.code ?? error?.message ?? String(error);
}

function writeAll(fs, fd, buffer) {
    let offset = 0;
    while (offset < buffer.length) {
        offset += fs.writeSync(fd, buffer, offset, buffer.length - offset);
    }
}

function createKnownKeys({ fs, saveDir, randomBytes = crypto.randomBytes, log = () => {} }) {
    const filePath = path.join(saveDir, KEYS_NAME);
    let hashes = [];

    // A missing file is an empty list; a file that does not hold a JSON array
    // throws, so a server never starts with keys it cannot read.
    function load() {
        if (!fs.existsSync(filePath)) {
            hashes = [];
            return;
        }
        const parsed = JSON.parse(fs.readFileSync(filePath).toString('utf8'));
        if (!Array.isArray(parsed)) {
            throw new Error(`${KEYS_NAME} must hold a JSON array.`);
        }
        hashes = parsed;
    }

    function includes(hash) {
        return hashes.includes(hash);
    }

    function list() {
        return [...hashes];
    }

    // Writes the whole list; throws on any failure with the memory unchanged
    // and the temp removed.
    function replace(next) {
        if (!Array.isArray(next) || !next.every((hash) => typeof hash === 'string')) {
            throw new TypeError('The known keys must be an array of strings.');
        }
        const copy = [...next];
        const tmp = `${filePath}.tmp-${randomBytes(8).toString('hex')}`;
        let fd;
        try {
            fd = fs.openSync(tmp, 'wx', 0o600);
            try {
                writeAll(fs, fd, Buffer.from(JSON.stringify(copy), 'utf8'));
                fs.fsyncSync(fd);
            } finally {
                const open = fd;
                fd = undefined;
                fs.closeSync(open);
            }
            fs.renameSync(tmp, filePath);
        } catch (error) {
            try {
                fs.unlinkSync(tmp);
            } catch (cleanup) {
                if (cleanup?.code !== 'ENOENT') {
                    log(`Could not remove ${path.basename(tmp)}: ${describeError(cleanup)}`);
                }
            }
            throw error;
        }
        hashes = copy;
    }

    return { load, includes, list, replace };
}

module.exports = {
    KEYS_NAME,
    createKnownKeys,
};
