// Preload for the Node server's schedule-state write-error tests (`node --require
// <this file> server.cjs`). The schedule modules do synchronous I/O, so this wraps
// the sync fs calls. While a marker file exists in the server's working directory,
// the matching call on a `__schedule-state.json.tmp-*` file in the save directory
// is rejected with the error code the marker holds (default ENOSPC). Markers are
// read on every call, so a test switches a fault on and off without a restart:
//   inject-schedule-temp-write-fail   writeSync of the state temp file
//   inject-schedule-rename-fail       renameSync of the state temp file into place
const fs = require('fs')
const path = require('path')

const tempWriteMarker = path.join(process.cwd(), 'inject-schedule-temp-write-fail')
const renameMarker = path.join(process.cwd(), 'inject-schedule-rename-fail')
const isStateTempName = (name) => /^__schedule-state\.json\.tmp-[0-9a-f]{16}$/.test(name)
const markerCode = (marker) => fs.readFileSync(marker, 'utf-8').trim() || 'ENOSPC'
const injectedError = (code, what) => Object.assign(new Error(`${code}: injected ${what} failure`), { code })

// fd -> path of the state temp files opened through openSync, so writeSync (which
// only receives the descriptor) can be matched to a temp file.
const stateTempFds = new Map()

const originalOpenSync = fs.openSync
fs.openSync = function (file, ...rest) {
    const fd = originalOpenSync.call(this, file, ...rest)
    if (isStateTempName(path.basename(String(file)))) stateTempFds.set(fd, String(file))
    return fd
}

const originalCloseSync = fs.closeSync
fs.closeSync = function (fd, ...rest) {
    stateTempFds.delete(fd)
    return originalCloseSync.call(this, fd, ...rest)
}

const originalWriteSync = fs.writeSync
fs.writeSync = function (fd, ...rest) {
    if (stateTempFds.has(fd) && fs.existsSync(tempWriteMarker)) {
        throw injectedError(markerCode(tempWriteMarker), 'schedule temp write')
    }
    return originalWriteSync.call(this, fd, ...rest)
}

const originalRenameSync = fs.renameSync
fs.renameSync = function (from, to) {
    if (isStateTempName(path.basename(String(from))) && fs.existsSync(renameMarker)) {
        throw injectedError(markerCode(renameMarker), 'schedule rename')
    }
    return originalRenameSync.call(this, from, to)
}
