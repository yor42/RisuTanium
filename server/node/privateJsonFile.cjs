// One private JSON file of the Node server's `save/` directory, used by push.cjs
// and pushReminders.cjs. A read gives the raw bytes; a write is a temp (0600),
// fsync, rename and directory sync in one synchronous turn, so the file is
// either the old or the new one. Judging the bytes is the caller's work.
'use strict';

const crypto = require('crypto');
const path = require('path');

// The directory cannot be opened or synced on this platform.
const DIR_SYNC_UNSUPPORTED = ['EISDIR', 'EPERM', 'EINVAL'];

// Never the message of an error: it can quote a request or an address. A timeout
// has a number as its code, which says less than its name.
function describeError(error) {
    return (typeof error?.code === 'string' ? error.code : error?.name) ?? 'unknown error';
}

// `label` names the file's temps in log lines.
function createPrivateJsonFile({ fs, saveDir, name, label, limitBytes, randomBytes = crypto.randomBytes, log = () => {} }) {
    const filePath = path.join(saveDir, name);
    const tempPattern = new RegExp(`^${name.replaceAll('.', '\\.')}\\.tmp-[0-9a-f]{16}$`);

    function sweepTemps() {
        try {
            for (const entry of fs.readdirSync(saveDir)) {
                if (tempPattern.test(entry)) {
                    fs.unlinkSync(path.join(saveDir, entry));
                }
            }
        } catch (error) {
            log(`Could not remove a leftover ${label} temp: ${describeError(error)}`);
        }
    }

    // `{state: 'absent'}`, `{state: 'unusable'}` for something that is not a
    // file or is over the limit, or `{state: 'ok', bytes}`. Throws the
    // filesystem's error when the file cannot be inspected.
    function read() {
        try {
            const stats = fs.statSync(filePath);
            if (!stats.isFile() || stats.size > limitBytes) {
                return { state: 'unusable' };
            }
            return { state: 'ok', bytes: fs.readFileSync(filePath) };
        } catch (error) {
            if (error?.code === 'ENOENT') {
                return { state: 'absent' };
            }
            throw error;
        }
    }

    function syncDirectory() {
        let fd;
        try {
            fd = fs.openSync(saveDir, 'r');
            fs.fsyncSync(fd);
        } catch (error) {
            // The rename has committed the write; only its durability is unknown.
            if (!DIR_SYNC_UNSUPPORTED.includes(error?.code)) {
                log(`Could not sync the save folder after writing ${name}: ${describeError(error)}`);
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

    function removeTemp(tmp) {
        try {
            fs.unlinkSync(tmp);
        } catch (error) {
            if (error?.code !== 'ENOENT') {
                log(`Could not remove a ${label} temp: ${describeError(error)}`);
            }
        }
    }

    // Replaces the file with `bytes`, or throws and leaves the old one. `check`
    // runs right before the rename; when it answers false nothing is replaced
    // and the answer is false.
    function write(bytes, check) {
        const tmp = path.join(saveDir, `${name}.tmp-${randomBytes(8).toString('hex')}`);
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
            if (check !== undefined && !check()) {
                removeTemp(tmp);
                return false;
            }
            fs.renameSync(tmp, filePath);
        } catch (error) {
            removeTemp(tmp);
            throw error;
        }
        syncDirectory();
        return true;
    }

    return { filePath, sweepTemps, read, write };
}

module.exports = {
    createPrivateJsonFile,
    describeError,
};
