// @vitest-environment node
/**
 * The push module of the Node server (`server/node/push.cjs`) over a real save directory, with a transport, clock and timers of the
 * test: the stored file, the routes' rules, what a push holds and what happens to each answer of a push service. No request leaves
 * the process. Questions and records come from the real producers (`buildPauseEntry`, `toolsMember`, `exceptionReportHeader`).
 */
import { createRequire } from 'node:module'
import * as nodeFs from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { buildPauseEntry } from '../../process/utility/schedules/pausedCall'
import { noticeName } from '../../process/utility/schedules/runCopy'
import { schedRecordKey } from '../../process/utility/schedules/scheduleRecordKey'
import { exceptionReportHeader, toolsMember, type ToolExceptionRow } from '../../process/utility/schedules/schedTools'

type Answer = { status: number, body: Record<string, unknown> }
type Sent = { url: string, arg: { method: string, headers: Record<string, string>, body: Buffer, policy: unknown, maxRedirects: number, signal: AbortSignal } }
type Device = { id: string, name: string, addedAt: number }
type Push = {
    sweepTemps(): void
    list(): Answer
    publicKey(): Answer
    add(body: unknown, keyHash: string): Answer
    refresh(id: string, body: unknown, keyHash: string): Answer
    rename(id: string, body: unknown): Answer
    remove(id: string): Answer
    test(id: string, body: unknown): Promise<Answer>
    questionStored(question: { key: string, firstQuestion: number, expires: number, blob: unknown }): void
    recordStored(header: unknown): void
}
type Fake = {
    createBrowser(): Browser
    decrypt(browser: Browser, body: Buffer): string
}
type Browser = { p256dh: string, authText: string }
type FileDoc = { v: number, privateKey: string, devices: Array<Record<string, unknown>> } & Record<string, unknown>

const requireCjs = createRequire(import.meta.url)
const SERVER = '../../../../server/node'
const { createPush, PUSH_POLICY, FILE_LIMIT_BYTES, WAITING_LIMIT } = requireCjs(`${SERVER}/push.cjs`) as {
    createPush(options: Record<string, unknown>): Push
    PUSH_POLICY: Record<string, unknown>
    FILE_LIMIT_BYTES: number
    WAITING_LIMIT: number
}
const { createBrowser, decrypt } = requireCjs('./nodePushFake.cjs') as Fake

const HASH = 'a'.repeat(64)
const OTHER_HASH = 'b'.repeat(64)
const HOUR = 3_600_000
const NOW = 1_800_000_000_000
const ADDRESS = 'https://push.test/send/1'
const KEY = schedRecordKey('item-1', '2026-12-25T10:00', 1_000_000, 6)

const dirs: string[] = []
afterEach(() => {
    for (const dir of dirs.splice(0)) {
        nodeFs.rmSync(dir, { recursive: true, force: true })
    }
})

function tempDir(): string {
    const dir = nodeFs.mkdtempSync(join(tmpdir(), 'risu-push-'))
    dirs.push(dir)
    return dir
}

type Reply = number | Error | 'hang' | Promise<number>
type Timer = { ms: number, fire: () => void }

function errorWithCode(code: string, name = 'Error'): Error {
    return Object.assign(new Error(code), { code, name })
}

function pushRig(options: { dir?: string, fs?: unknown } = {}) {
    const dir = options.dir ?? tempDir()
    const sent: Sent[] = []
    const timers: Timer[] = []
    const logs: string[] = []
    const known = new Set([HASH])
    const now = { value: NOW }
    const answer: { reply: (url: string, n: number) => Reply } = { reply: () => 201 }
    const push = createPush({
        fs: options.fs ?? nodeFs,
        saveDir: dir,
        requestChecked: async (url: string, arg: Sent['arg']) => {
            sent.push({ url, arg })
            const reply = answer.reply(url, sent.length)
            if (reply === 'hang') {
                return new Promise(() => {})
            }
            if (reply instanceof Error) {
                throw reply
            }
            return { status: await reply, body: { destroy() {} } }
        },
        isKnownKey: (hash: string) => known.has(hash),
        log: (message: string) => logs.push(message),
        wallNow: () => now.value,
        timers: { setTimeout: (fire: () => void, ms: number) => { timers.push({ fire, ms }); return { unref() {} } } },
    })
    const file = join(dir, '__push.json')
    const settle = async () => {
        for (let index = 0; index < 6; index++) {
            await new Promise<void>((done) => setImmediate(done))
        }
    }
    return {
        dir, push, sent, timers, logs, known, now, answer, file, settle,
        read: () => JSON.parse(nodeFs.readFileSync(file, 'utf8')) as FileDoc,
        key: () => push.publicKey().body.publicKey as string,
        temps: () => nodeFs.readdirSync(dir).filter((name) => name.includes('.tmp-')),
        /** Adds a device and gives its id and browser keys. */
        add(address = ADDRESS, hash = HASH, extra: Record<string, unknown> = {}) {
            const browser = createBrowser()
            const reply = push.add(subscription(this.key(), browser, address, extra), hash)
            expect(reply.status).toBe(200)
            return { id: reply.body.id as string, browser }
        },
    }
}

function subscription(key: string, browser: Browser, address = ADDRESS, extra: Record<string, unknown> = {}) {
    return { key, endpoint: address, p256dh: browser.p256dh, auth: browser.authText, name: 'Chrome, Android', texts: { waiting: 'A run waits', blocked: 'A step was blocked' }, ...extra }
}

/** The message a run started with, as the entry builder stores it. */
function blobOf(text: string) {
    const entry = buildPauseEntry({
        blob: { kind: 'sched', v: 1, id: 'item', slot: '2026-12-25T10:00', slotAt: 1_000_000, conversationId: 'conversation-7', stamp: 's', text },
        arm: { hash: 'h'.repeat(64), at: 10 },
        itemAt: 20,
        assistant: '11111111-2222-4333-8444-555555555555',
        call: { name: 'folder_write', url: 'internal:folder', args: { path: 'SECRET-FILE.txt', content: 'SECRET-ARGUMENT' }, pre: 'absent' },
        request: { summary: 'write SECRET-FILE.txt', kind: 'mutating', view: { action: [], instructionTarget: false, replacement: null, offerAlways: false } },
        report: { ran: 0, policy: 'deny', rows: [], overflow: 0, undo: null },
        external: null,
    })
    if (entry === null) {
        throw new Error('the entry builder refused')
    }
    return entry.blob
}

const ROWS: ToolExceptionRow[] = [
    { tool: 'delete_everything', cap: 'folder-delete', outcome: 'denied', reason: 'class', n: 1 },
    { tool: 'mail_send', cap: 'free', outcome: 'skipped', reason: 'services-off', n: 2 },
    { tool: 'folder_move', cap: 'folder-write', outcome: 'denied', reason: 'change-limit', n: 1 },
]

/** The parsed header of an exception report, built by the runner's own builders. */
function recordOf(policy: 'deny' | 'notify' | 'skip', rows: ToolExceptionRow[] = ROWS, blob: Record<string, unknown> = blobOf('Tidy the folder\nSECRET-SECOND-LINE')) {
    const member = toolsMember({ ran: 1, policy, rows, overflow: 0, undo: null })
    return JSON.parse(exceptionReportHeader(blob, KEY, 0, NOW, member)) as { key: string, blob: Record<string, unknown> }
}

describe('A11. the stored file', () => {
    test('nothing is created by reading; the first key request creates the file with mode 0600', () => {
        const opened: unknown[][] = []
        const rig = pushRig({ fs: { ...nodeFs, openSync: (...args: Parameters<typeof nodeFs.openSync>) => {
            opened.push(args)
            return nodeFs.openSync(...args)
        } } })
        expect(rig.push.list()).toEqual({ status: 200, body: { state: 'ok', devices: [] } })
        expect(rig.push.remove('0'.repeat(32))).toEqual({ status: 200, body: { removed: false } })
        expect(nodeFs.existsSync(rig.file)).toBe(false)

        const key = rig.key()
        expect(Buffer.from(key, 'base64url')).toHaveLength(65)
        expect(rig.read()).toEqual({ v: 1, privateKey: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/), devices: [] })
        expect(rig.key()).toBe(key)
        expect(opened.filter(([, flags]) => flags === 'wx').map(([, , mode]) => mode)).toEqual([0o600])
        if (process.platform !== 'win32') {
            expect(nodeFs.statSync(rig.file).mode & 0o777).toBe(0o600)
        }
        expect(rig.temps()).toEqual([])
    })

    const good = () => {
        const rig = pushRig()
        rig.add()
        return rig.read()
    }
    test.each<[string, (doc: FileDoc) => string]>([
        ['not JSON', () => '{not json'],
        ['a newer version', (doc) => JSON.stringify({ ...doc, v: 2 })],
        ['one bad device', (doc) => JSON.stringify({ ...doc, devices: [...doc.devices, { ...doc.devices[0], auth: 'short' }] })],
        ['a key that is not one', (doc) => JSON.stringify({ ...doc, privateKey: Buffer.alloc(32).toString('base64url') })],
        ['larger than 1 MiB', (doc) => JSON.stringify({ ...doc, pad: 'x'.repeat(FILE_LIMIT_BYTES) })],
    ])('a file that is %s is kept byte for byte, sends nothing and no route changes it', async (_name, broken) => {
        const rig = pushRig()
        const content = broken(good())
        nodeFs.writeFileSync(rig.file, content)
        const browser = createBrowser()
        const id = '1'.repeat(32)

        expect(rig.push.list()).toEqual({ status: 200, body: { state: 'unreadable', devices: [] } })
        const replies = [
            rig.push.publicKey(),
            rig.push.add(subscription('k', browser), HASH),
            rig.push.refresh(id, subscription('k', browser), HASH),
            rig.push.rename(id, { name: 'x' }),
            rig.push.remove(id),
            await rig.push.test(id, { text: 't' }),
        ]
        for (const reply of replies) {
            expect(reply).toMatchObject({ status: 409, body: { code: 'push-unreadable' } })
        }
        rig.push.questionStored({ key: KEY, firstQuestion: 1, expires: NOW + HOUR, blob: blobOf('x') })
        await rig.settle()

        expect(rig.sent).toEqual([])
        expect(nodeFs.readFileSync(rig.file, 'utf8')).toBe(content)
        expect(rig.logs).toHaveLength(1)
    })

    test.each(['writeSync', 'renameSync'] as const)('a failed %s keeps the old bytes and leaves no temp', (operation) => {
        const fault = { on: false }
        const fs = { ...nodeFs, [operation]: (...args: unknown[]) => {
            if (fault.on) {
                throw errorWithCode('ENOSPC')
            }
            return (nodeFs[operation] as (...all: unknown[]) => unknown)(...args)
        } }
        const rig = pushRig({ fs })
        const { id } = rig.add()
        const before = nodeFs.readFileSync(rig.file, 'utf8')
        fault.on = true

        expect(rig.push.rename(id, { name: 'other' })).toMatchObject({ status: 500, body: { code: 'push-write-failed' } })
        expect(nodeFs.readFileSync(rig.file, 'utf8')).toBe(before)
        expect(rig.temps()).toEqual([])
    })

    test('an add that would pass 1 MiB is refused, and the old file stays readable', () => {
        const rig = pushRig()
        rig.add()
        const doc = rig.read()
        nodeFs.writeFileSync(rig.file, JSON.stringify({ ...doc, pad: 'x'.repeat(FILE_LIMIT_BYTES - JSON.stringify(doc).length - 100) }))
        const before = nodeFs.readFileSync(rig.file, 'utf8')

        expect(rig.push.add(subscription(rig.key(), createBrowser(), 'https://push.test/send/2'), HASH)).toMatchObject({ status: 500, body: { code: 'push-write-failed' } })
        expect(nodeFs.readFileSync(rig.file, 'utf8')).toBe(before)
        expect(rig.push.list()).toMatchObject({ body: { state: 'ok' } })
    })

    test('a file that cannot be read is push-io, is not remembered and is kept', () => {
        const fault = { on: false }
        const fs = { ...nodeFs, readFileSync: (...args: Parameters<typeof nodeFs.readFileSync>) => {
            if (fault.on) {
                throw errorWithCode('EACCES')
            }
            return nodeFs.readFileSync(...args)
        } }
        const rig = pushRig({ fs })
        rig.add()
        fault.on = true
        expect(rig.push.list()).toMatchObject({ status: 500, body: { code: 'push-io' } })
        expect(rig.push.publicKey()).toMatchObject({ status: 500, body: { code: 'push-io' } })
        fault.on = false
        expect(rig.push.list()).toMatchObject({ status: 200, body: { state: 'ok' } })
    })

    test('unknown members of the file and of a device stay on every rewrite', () => {
        const rig = pushRig()
        const { id } = rig.add()
        const doc = rig.read()
        nodeFs.writeFileSync(rig.file, JSON.stringify({ ...doc, later: { a: 1 }, devices: [{ ...doc.devices[0], future: 'kept', texts: { waiting: 'w', blocked: 'b', extra: 'x' } }] }))

        expect(rig.push.rename(id, { name: 'Renamed' }).status).toBe(200)
        expect(rig.push.refresh(id, subscription(rig.key(), createBrowser()), HASH).status).toBe(200)
        rig.add('https://push.test/send/2')

        const after = rig.read()
        expect(after.later).toEqual({ a: 1 })
        expect(after.devices[0]).toMatchObject({ future: 'kept', name: 'Renamed', texts: { extra: 'x' } })
    })

    test('two instances on one folder see each other\'s device', () => {
        const first = pushRig()
        first.add()
        const second = pushRig({ dir: first.dir })
        second.add('https://push.test/send/2')
        expect((first.push.list().body.devices as Device[])).toHaveLength(2)
    })

    test('only a temp of exactly the push shape is removed at the start', () => {
        const rig = pushRig()
        const names = [`__push.json.tmp-${'0'.repeat(16)}`, `__push.json.tmp-${'0'.repeat(15)}`, '__push.json', '__other.json.tmp-0000000000000000']
        for (const name of names) {
            nodeFs.writeFileSync(join(rig.dir, name), 'x')
        }
        rig.push.sweepTemps()
        expect(nodeFs.readdirSync(rig.dir).sort()).toEqual(names.slice(1).sort())
    })
})

describe('A12. adding and refreshing a device', () => {
    test('a refresh never creates an entry', () => {
        const rig = pushRig()
        const { id } = rig.add()
        expect(rig.push.remove(id)).toEqual({ status: 200, body: { removed: true } })
        expect(rig.push.refresh(id, subscription(rig.key(), createBrowser()), HASH)).toMatchObject({ status: 404, body: { code: 'push-device-gone' } })
        expect(rig.read().devices).toEqual([])
    })

    test('a key that is not the server\'s, or no file, is 409 before any 404, and stores nothing', () => {
        const rig = pushRig()
        const browser = createBrowser()
        const id = '2'.repeat(32)
        for (const run of [() => rig.push.add(subscription('not-the-key', browser), HASH), () => rig.push.refresh(id, subscription('not-the-key', browser), HASH)]) {
            expect(run()).toMatchObject({ status: 409, body: { code: 'push-key-changed' } })
        }
        expect(nodeFs.existsSync(rig.file)).toBe(false)

        rig.key()
        const before = nodeFs.readFileSync(rig.file, 'utf8')
        expect(rig.push.refresh(id, subscription('not-the-key', browser), HASH)).toMatchObject({ status: 409 })
        expect(rig.push.add(subscription('not-the-key', browser), HASH)).toMatchObject({ status: 409 })
        expect(nodeFs.readFileSync(rig.file, 'utf8')).toBe(before)
    })

    test('the same address is one device that keeps its id, name and date; an unchanged one is not rewritten', () => {
        const rig = pushRig()
        const { id } = rig.add()
        const first = rig.read().devices[0]
        rig.now.value += HOUR
        const browser = createBrowser()
        const again = rig.push.add(subscription(rig.key(), browser, ADDRESS, { name: 'Another name' }), OTHER_HASH)

        expect(again).toEqual({ status: 200, body: { id } })
        expect(rig.read().devices).toEqual([{ ...first, keyHash: OTHER_HASH, p256dh: browser.p256dh, auth: browser.authText }])
        const before = nodeFs.statSync(rig.file).mtimeMs
        nodeFs.utimesSync(rig.file, 1, 1)
        rig.push.refresh(id, subscription(rig.key(), browser), OTHER_HASH)
        expect(nodeFs.statSync(rig.file).mtimeMs).toBe(1000)
        expect(before).toBeGreaterThan(1000)
    })

    test.each<[string, (value: Record<string, unknown>) => Record<string, unknown>]>([
        ['http', (value) => ({ ...value, endpoint: 'http://push.test/send/1' })],
        ['a user name', (value) => ({ ...value, endpoint: 'https://me@push.test/send/1' })],
        ['a long address', (value) => ({ ...value, endpoint: `https://push.test/${'x'.repeat(2048)}` })],
        ['a short browser key', (value) => ({ ...value, p256dh: 'abc' })],
        ['a short secret', (value) => ({ ...value, auth: 'abc' })],
        ['an empty name', (value) => ({ ...value, name: '' })],
        ['a long name', (value) => ({ ...value, name: 'n'.repeat(61) })],
        ['a long text', (value) => ({ ...value, texts: { waiting: 'w'.repeat(201), blocked: 'b' } })],
        ['a missing text', (value) => ({ ...value, texts: { waiting: 'w' } })],
    ])('an add with %s is refused and stores nothing', (_name, edit) => {
        const rig = pushRig()
        const body = subscription(rig.key(), createBrowser())
        expect(rig.push.add(edit(body), HASH)).toMatchObject({ status: 400, body: { code: 'push-bad-request' } })
        expect(rig.read().devices).toEqual([])
    })
})

describe('A5 and A6. what a push holds', () => {
    test.each([
        ['a plain message', 'Tidy the folder'],
        ['a message of many lines', 'First line\r\nSECRET-SECOND-LINE\nthird'],
        ['a long message', `${'long '.repeat(30)}tail`],
        ['a message of emoji', `${'\u{1F600}'.repeat(70)}`],
        ['an empty message', ''],
    ])('a question of %s: exactly five fields, the name as the page names it', async (_name, text) => {
        const rig = pushRig()
        const { browser } = rig.add()
        rig.push.questionStored({ key: KEY, firstQuestion: 1, expires: NOW + 2 * HOUR, blob: blobOf(text) })
        await rig.settle()

        expect(rig.sent).toHaveLength(1)
        const [{ url, arg }] = rig.sent
        const content = JSON.parse(decrypt(browser, arg.body)) as Record<string, unknown>
        expect(content).toEqual({ v: 1, title: 'A run waits', body: noticeName(text), tag: `risu-pause-${KEY}`, open: `pause:${KEY}` })
        expect(arg.body.toString('latin1')).not.toMatch(/SECRET/)
        expect(url).toBe(ADDRESS)
        expect(arg).toMatchObject({ method: 'POST', maxRedirects: 0, policy: PUSH_POLICY })
        expect(arg.headers).toMatchObject({ 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: '7200', urgency: 'high' })
    })

    test('a later question has its own tag, and one that is over is sent with a life of 0', async () => {
        const rig = pushRig()
        const { browser } = rig.add()
        rig.push.questionStored({ key: KEY, firstQuestion: 2, expires: NOW - 1, blob: blobOf('x') })
        await rig.settle()
        expect(JSON.parse(decrypt(browser, rig.sent[0].arg.body))).toMatchObject({ tag: `risu-pause-${KEY}#2`, open: `pause:${KEY}` })
        expect(rig.sent[0].arg.headers.ttl).toBe('0')
    })

    test('a blocked step: the name alone, no reason or tool name, 24 hours, normal urgency', async () => {
        const rig = pushRig()
        const { browser } = rig.add()
        rig.push.recordStored(recordOf('notify'))
        await rig.settle()

        expect(rig.sent).toHaveLength(1)
        const text = decrypt(browser, rig.sent[0].arg.body)
        expect(JSON.parse(text)).toEqual({ v: 1, title: 'A step was blocked', body: 'Tidy the folder', tag: `risu-tools-${KEY}`, open: 'blocked:conversation-7' })
        for (const word of ['class', 'services-off', 'change-limit', 'delete_everything', 'mail_send', 'folder_move', 'SECRET']) {
            expect(text).not.toContain(word)
        }
        expect(rig.sent[0].arg.headers).toMatchObject({ ttl: '86400', urgency: 'normal' })
    })

    test.each<[string, unknown]>([
        ['a deny schedule', recordOf('deny')],
        ['a skip schedule', recordOf('skip')],
        ['no blocked step', recordOf('notify', [])],
        ['a tools member that is text', { key: KEY, blob: { tools: 'x' } }],
        ['exceptions that are no list', { key: KEY, blob: { tools: { policy: 'notify', exceptions: {} } } }],
        ['no tools member', { key: KEY, blob: { text: 'x' } }],
    ])('%s sends nothing', async (_name, header) => {
        const rig = pushRig()
        rig.add()
        rig.push.recordStored(header)
        await rig.settle()
        expect(rig.sent).toEqual([])
        expect(rig.logs).toEqual([])
    })

    test('the hook does nothing in the caller\'s turn, and a broken input only logs', async () => {
        const rig = pushRig()
        rig.add()
        rig.push.questionStored({ key: KEY, firstQuestion: 1, expires: NOW + HOUR, blob: null })
        expect(rig.sent).toEqual([])
        rig.push.recordStored(null)
        await rig.settle()
        expect(rig.sent).toHaveLength(1)
    })
})

describe('a hook never fails its caller', () => {
    test('a file that cannot be read only logs', async () => {
        const fs = { ...nodeFs, statSync: () => { throw errorWithCode('EACCES') } }
        const rig = pushRig({ fs })
        expect(() => rig.push.questionStored({ key: KEY, firstQuestion: 1, expires: NOW + HOUR, blob: blobOf('x') })).not.toThrow()
        expect(() => rig.push.recordStored(recordOf('notify'))).not.toThrow()
        await rig.settle()
        expect(rig.sent).toEqual([])
        expect(rig.logs).toHaveLength(2)
    })
})

const question = (rig: ReturnType<typeof pushRig>, expires = NOW + 24 * HOUR) =>
    rig.push.questionStored({ key: KEY, firstQuestion: 1, expires, blob: blobOf('Tidy the folder') })

describe('A7. retries and the queue', () => {
    test('a busy or unreachable service is tried again after 10 s, 60 s and 5 min, then no more', async () => {
        const rig = pushRig()
        rig.add()
        const replies: Reply[] = [500, errorWithCode('ECONNREFUSED'), 429, 503]
        rig.answer.reply = (_url, n) => replies[n - 1]
        question(rig)
        await rig.settle()
        for (const [index, delay] of [10_000, 60_000, 300_000].entries()) {
            expect(rig.timers[index].ms).toBe(delay)
            rig.timers[index].fire()
            await rig.settle()
        }
        expect(rig.sent).toHaveLength(4)
        expect(rig.timers).toHaveLength(3)
        expect(rig.logs).toHaveLength(4)
        expect(rig.read().devices).toHaveLength(1)
    })

    test('a retry that would come after the notice\'s end is not made', async () => {
        const rig = pushRig()
        rig.add()
        rig.answer.reply = () => 500
        question(rig, NOW + 30_000)
        await rig.settle()
        rig.timers[0].fire()
        await rig.settle()
        expect(rig.sent).toHaveLength(2)
        expect(rig.timers).toHaveLength(1)
    })

    test('a retry that fires after the notice\'s end sends nothing', async () => {
        const rig = pushRig()
        rig.add()
        rig.answer.reply = () => 500
        question(rig, NOW + HOUR)
        await rig.settle()
        rig.now.value = NOW + 2 * HOUR
        rig.timers[0].fire()
        await rig.settle()
        expect(rig.sent).toHaveLength(1)
    })

    test.each<[string, (rig: ReturnType<typeof pushRig>, id: string) => void]>([
        ['was removed', (rig, id) => { rig.push.remove(id) }],
        ['was subscribed anew', (rig, id) => { rig.push.refresh(id, subscription(rig.key(), createBrowser(), 'https://push.test/send/new'), HASH) }],
        ['lost its sign-in', (rig) => { rig.known.clear() }],
    ])('a retry ends when the device %s', async (_name, change) => {
        const rig = pushRig()
        const { id } = rig.add()
        rig.answer.reply = () => 500
        question(rig)
        await rig.settle()
        change(rig, id)
        rig.timers[0].fire()
        await rig.settle()
        expect(rig.sent).toHaveLength(1)
        expect(rig.timers).toHaveLength(1)
    })

    test('at most 200 pushes wait; one more is dropped with a log line, and room comes back', async () => {
        expect(WAITING_LIMIT).toBe(200)
        const rig = pushRig()
        rig.add()
        let release: (status: number) => void = () => {}
        const held = new Promise<number>((done) => { release = done })
        rig.answer.reply = () => held
        for (let index = 0; index < 201; index++) {
            question(rig)
        }
        await rig.settle()
        expect(rig.sent).toHaveLength(200)
        expect(rig.logs).toEqual([expect.stringContaining('dropped')])

        release(201)
        await rig.settle()
        question(rig)
        await rig.settle()
        expect(rig.sent).toHaveLength(201)
    })
})

describe('A8. answers of a push service', () => {
    test.each([404, 410])('%i removes that device only', async (status) => {
        const rig = pushRig()
        rig.add()
        rig.add('https://push.test/send/2')
        rig.answer.reply = (url) => (url === ADDRESS ? status : 201)
        question(rig)
        await rig.settle()
        expect(rig.read().devices.map((device) => device.endpoint)).toEqual(['https://push.test/send/2'])
        expect(rig.sent).toHaveLength(2)
    })

    test.each([201, 302, 400, 403, 413, 429, 500])('%i removes no device', async (status) => {
        const rig = pushRig()
        rig.add()
        rig.answer.reply = () => status
        question(rig)
        await rig.settle()
        expect(rig.read().devices).toHaveLength(1)
        expect(rig.timers).toHaveLength(status === 429 || status === 500 ? 1 : 0)
    })

    test.each(['PROXY_DESTINATION_BLOCKED', 'PROXY_URL_INVALID'])('%s is not tried again and the device stays', async (code) => {
        const rig = pushRig()
        rig.add()
        rig.answer.reply = () => errorWithCode(code)
        question(rig)
        await rig.settle()
        expect(rig.timers).toEqual([])
        expect(rig.read().devices).toHaveLength(1)
    })

    test('an address changed while the push was on its way is not removed', async () => {
        const rig = pushRig()
        const { id } = rig.add()
        let release: (status: number) => void = () => {}
        rig.answer.reply = () => new Promise<number>((done) => { release = done })
        question(rig)
        await rig.settle()
        rig.push.refresh(id, subscription(rig.key(), createBrowser(), 'https://push.test/send/new'), HASH)
        release(410)
        await rig.settle()
        expect(rig.read().devices).toHaveLength(1)
    })

    test('a device of a key that is not on the list gets nothing and stays', async () => {
        const rig = pushRig()
        rig.add(ADDRESS, OTHER_HASH)
        rig.add('https://push.test/send/2')
        question(rig)
        await rig.settle()
        expect(rig.sent.map((entry) => entry.url)).toEqual(['https://push.test/send/2'])
        expect(rig.read().devices).toHaveLength(2)
    })

    test('a removal that cannot be written only logs, and the next push still goes', async () => {
        const fault = { on: false }
        const fs = { ...nodeFs, renameSync: (from: string, to: string) => {
            if (fault.on) {
                throw errorWithCode('ENOSPC')
            }
            nodeFs.renameSync(from, to)
        } }
        const rig = pushRig({ fs })
        rig.add()
        rig.answer.reply = () => 410
        fault.on = true
        question(rig)
        await rig.settle()
        expect(rig.read().devices).toHaveLength(1)
        expect(rig.logs.join()).toContain('ENOSPC')
        rig.answer.reply = () => 201
        question(rig)
        await rig.settle()
        expect(rig.sent).toHaveLength(2)
    })

    test('a file that cannot be read at a retry only logs', async () => {
        const fault = { on: false }
        const fs = { ...nodeFs, readFileSync: (...args: Parameters<typeof nodeFs.readFileSync>) => {
            if (fault.on) {
                throw errorWithCode('EACCES')
            }
            return nodeFs.readFileSync(...args)
        } }
        const rig = pushRig({ fs })
        rig.add()
        rig.answer.reply = () => 500
        question(rig)
        await rig.settle()
        fault.on = true
        rig.timers[0].fire()
        await rig.settle()
        expect(rig.sent).toHaveLength(1)
        expect(rig.logs.join()).toContain('EACCES')
    })

    test.each<[string, Reply, string]>([
        ['201', 201, 'sent'],
        ['404', 404, 'gone'],
        ['410', 410, 'gone'],
        ['429', 429, 'busy'],
        ['503', 503, 'busy'],
        ['403', 403, 'refused'],
        ['302', 302, 'refused'],
        ['a blocked address', errorWithCode('PROXY_DESTINATION_BLOCKED'), 'blocked'],
        ['no connection', errorWithCode('ECONNREFUSED'), 'unreachable'],
        ['a timeout', errorWithCode('ABORT_ERR', 'TimeoutError'), 'unreachable'],
    ])('the test route on %s answers %s after one try', async (_name, reply, result) => {
        const rig = pushRig()
        const { id, browser } = rig.add()
        rig.answer.reply = () => reply
        expect(await rig.push.test(id, { text: 'It works' })).toEqual({ status: 200, body: { result } })
        expect(rig.sent).toHaveLength(1)
        expect(rig.timers).toEqual([])
        expect(rig.read().devices).toHaveLength(result === 'gone' ? 0 : 1)
        expect(rig.sent[0].arg.headers).toMatchObject({ ttl: '60', urgency: 'high' })
        expect(JSON.parse(decrypt(browser, rig.sent[0].arg.body))).toEqual({ v: 1, title: 'It works', body: '', tag: 'risu-push-test', open: '' })
    })

    test('a push service that never answers is given up after 10 seconds', async () => {
        const rig = pushRig()
        const { id } = rig.add()
        const limit = new AbortController()
        const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(limit.signal)
        try {
            rig.answer.reply = () => new Promise<number>((_resolve, reject) => {
                const { signal } = rig.sent[0].arg
                signal.addEventListener('abort', () => reject(signal.reason))
            })
            const result = rig.push.test(id, { text: 'It works' })
            limit.abort(new DOMException('late', 'TimeoutError'))
            expect(await result).toEqual({ status: 200, body: { result: 'unreachable' } })
            expect(timeout.mock.calls).toEqual([[10_000]])
            expect(rig.logs.join('\n')).toContain('unreachable (TimeoutError)')
        } finally {
            timeout.mockRestore()
        }
    })

    test('the test of a device whose sign-in is gone sends nothing; an unknown or bad id and text are refused', async () => {
        const rig = pushRig()
        const { id } = rig.add(ADDRESS, OTHER_HASH)
        expect(await rig.push.test(id, { text: 't' })).toEqual({ status: 200, body: { result: 'signed-out' } })
        expect(await rig.push.test('3'.repeat(32), { text: 't' })).toMatchObject({ status: 404 })
        expect(await rig.push.test('../x', { text: 't' })).toMatchObject({ status: 400 })
        expect(await rig.push.test(id, { text: '' })).toMatchObject({ status: 400 })
        expect(await rig.push.test(id, { text: 't'.repeat(201) })).toMatchObject({ status: 400 })
        expect(rig.sent).toEqual([])
    })

    test('a stored http address is blocked without a request', async () => {
        const rig = pushRig()
        const { id } = rig.add()
        const doc = rig.read()
        nodeFs.writeFileSync(rig.file, JSON.stringify({ ...doc, devices: [{ ...doc.devices[0], endpoint: 'http://push.test/send/1' }] }))
        expect(await rig.push.test(id, { text: 't' })).toEqual({ status: 200, body: { result: 'blocked' } })
        question(rig)
        await rig.settle()
        expect(rig.sent).toEqual([])
    })
})

describe('A14. the destination rule', () => {
    test('the policy is frozen, public only', () => {
        expect(Object.isFrozen(PUSH_POLICY)).toBe(true)
        expect({ ...PUSH_POLICY }).toEqual({ allowLoopback: false, allowPrivate: false, allowPublic: true })
    })

    test('neither push module reads an environment variable', () => {
        for (const name of ['push.cjs', 'pushCrypto.cjs']) {
            const source = nodeFs.readFileSync(resolve(import.meta.dirname, SERVER, name), 'utf8')
            expect(source).not.toContain('process.env')
        }
    })
})
