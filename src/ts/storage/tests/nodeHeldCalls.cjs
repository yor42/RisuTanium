// Preload for the Node server's blocked-folder tests (`node --require <this file>
// server.cjs`, with stdin piped). A held call occupies one real thread of the
// server's pool: it reads one byte from stdin with the asynchronous `fs.read`,
// which blocks without using the processor until the test writes a byte or ends
// stdin. The marker file `hold-calls.json` in the server's working directory is
// read on every use:
//   ids   workspace ids: an `fs.promises.lstat` of a folder with that name is
//         held before it runs, and `HELD <id>` is printed
//   jobs  the number of plain reads to have started since the server started,
//         each printed as `HELD job`
// A held read that ends prints `RELEASED <name> <bytes read or error code>`.
// With RISU_TEST_STALL_MS set, a timer of exactly 15000 ms runs that long
// instead. Nothing here uses the pool before a marker asks for it, so the server
// still sizes the pool itself.
const fs = require('fs')
const path = require('path')

const markerPath = path.join(process.cwd(), 'hold-calls.json')
const wanted = () => {
    try {
        return JSON.parse(fs.readFileSync(markerPath, 'utf-8'))
    } catch {
        return {}
    }
}
const holdThread = (name) => {
    console.log(`HELD ${name}`)
    return new Promise((resolve) => fs.read(0, Buffer.alloc(1), 0, 1, null, (error, bytesRead) => {
        console.log(`RELEASED ${name} ${error ? error.code : bytesRead}`)
        resolve()
    }))
}

const originalLstat = fs.promises.lstat
fs.promises.lstat = async function (target, ...rest) {
    const name = path.basename(String(target))
    if ((wanted().ids ?? []).includes(name)) {
        await holdThread(name)
    }
    return originalLstat.call(this, target, ...rest)
}

let jobs = 0
setInterval(() => {
    const count = wanted().jobs ?? 0
    while (jobs < count) {
        jobs += 1
        holdThread('job')
    }
}, 20).unref()

const stallMs = Number(process.env.RISU_TEST_STALL_MS || 0)
if (stallMs > 0) {
    globalThis.setTimeout = new Proxy(globalThis.setTimeout, {
        apply: (target, thisArg, [callback, ms, ...args]) => Reflect.apply(target, thisArg, [callback, ms === 15000 ? stallMs : ms, ...args]),
    })
}
