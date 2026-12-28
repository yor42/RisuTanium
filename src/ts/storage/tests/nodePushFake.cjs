// Test support for the browser push of the Node server.
//
// Loaded with `--require` into a server child, it replaces `https.request` for
// the host `push.test` alone: the lookup the server passed runs first (so the
// production address check still judges the name), and the request then goes to
// the fake service of the test on 127.0.0.1:RISU_PUSH_FAKE_PORT. It refuses a
// request with no lookup. Without that variable it changes nothing.
//
// A test process requires it for a browser's side of RFC 8291 and RFC 8292.
const crypto = require('node:crypto')
const http = require('node:http')
const https = require('node:https')
const { EventEmitter } = require('node:events')

const HOST = 'push.test'
const port = Number(process.env.RISU_PUSH_FAKE_PORT || 0)

function fakeRequest(url, options, callback) {
    const outer = new EventEmitter()
    let inner
    outer.setTimeout = () => outer
    outer.destroy = (error) => {
        inner?.destroy()
        if (error) {
            process.nextTick(() => outer.emit('error', error))
        }
        return outer
    }
    outer.end = (body) => {
        if (typeof options.lookup !== 'function') {
            process.nextTick(() => outer.emit('error', new Error('no checked lookup (test push fake)')))
            return outer
        }
        options.lookup(url.hostname, {}, (error) => {
            if (error) {
                outer.emit('error', error)
                return
            }
            inner = http.request({ host: '127.0.0.1', port, method: options.method, path: url.pathname + url.search, headers: options.headers }, callback)
            inner.on('error', (innerError) => outer.emit('error', innerError))
            inner.end(body)
        })
        return outer
    }
    return outer
}

if (port > 0) {
    const realRequest = https.request
    https.request = function pushFakeRequest(url, options, callback) {
        if (!(url instanceof URL) || url.hostname !== HOST) {
            return realRequest.apply(this, arguments)
        }
        return fakeRequest(url, options, callback)
    }
}

// A browser's subscription keys.
function createBrowser() {
    const ecdh = crypto.createECDH('prime256v1')
    ecdh.generateKeys()
    const auth = crypto.randomBytes(16)
    return {
        ecdh,
        auth,
        p256dh: ecdh.getPublicKey().toString('base64url'),
        authText: auth.toString('base64url'),
    }
}

const derive = (ikm, salt, info, length) => Buffer.from(crypto.hkdfSync('sha256', ikm, salt, info, length))

// The plain text of one `aes128gcm` push body as `browser` reads it.
function decrypt(browser, body) {
    const salt = body.subarray(0, 16)
    const senderPublic = body.subarray(21, 21 + body[20])
    const record = body.subarray(21 + body[20])
    const shared = browser.ecdh.computeSecret(senderPublic)
    const info = Buffer.concat([Buffer.from('WebPush: info\0'), browser.ecdh.getPublicKey(), senderPublic])
    const ikm = derive(shared, browser.auth, info, 32)
    const decipher = crypto.createDecipheriv('aes-128-gcm', derive(ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16), derive(ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12))
    decipher.setAuthTag(record.subarray(record.length - 16))
    const plain = Buffer.concat([decipher.update(record.subarray(0, record.length - 16)), decipher.final()])
    if (plain[plain.length - 1] !== 2) {
        throw new Error('not a last record')
    }
    return plain.subarray(0, plain.length - 1).toString('utf8')
}

// `{claims, publicKey}` of a `vapid t=..., k=...` value whose signature
// verifies under `k`; throws otherwise.
function verifyVapid(authorization) {
    const match = /^vapid t=([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+), k=([A-Za-z0-9_-]+)$/.exec(authorization)
    if (match === null) {
        throw new Error('not a vapid value')
    }
    const [, header, claims, signature, publicKey] = match
    const point = Buffer.from(publicKey, 'base64url')
    const key = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: point.subarray(1, 33).toString('base64url'), y: point.subarray(33).toString('base64url') }, format: 'jwk' })
    const valid = crypto.verify('sha256', Buffer.from(`${header}.${claims}`), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url'))
    if (!valid) {
        throw new Error('the signature does not verify')
    }
    return { claims: JSON.parse(Buffer.from(claims, 'base64url').toString('utf8')), publicKey }
}

// A push service on 127.0.0.1. `answer(n, request)` gives the status (and
// headers) of the n-th request, or null to leave it unanswered; `received`
// holds what arrived.
async function startFakeService(answer = () => 201) {
    const received = []
    const server = http.createServer((request, response) => {
        const chunks = []
        request.on('data', (chunk) => chunks.push(chunk))
        request.on('end', () => {
            const entry = { method: request.method, path: request.url, headers: request.headers, body: Buffer.concat(chunks) }
            received.push(entry)
            const reply = service.answer(received.length, entry)
            if (reply === null) {
                return
            }
            const { status, headers } = typeof reply === 'number' ? { status: reply, headers: {} } : reply
            response.writeHead(status, headers)
            response.end()
        })
    })
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    const service = {
        answer,
        received,
        port: server.address().port,
        async stop() {
            server.closeAllConnections()
            await new Promise((resolve) => server.close(() => resolve()))
        },
    }
    return service
}

module.exports = { createBrowser, decrypt, verifyVapid, startFakeService }
