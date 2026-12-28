// @vitest-environment node
/**
 * The reminder module of the Node server (`server/node/pushReminders.cjs`) with the real push module and, where leases matter,
 * the real schedule lease, over a real save directory. The transport, clocks and timers are the test's, so no request leaves the
 * process and nothing waits. Reminder items come from `buildRemindItem` and hashes from `remindArmHash`; devices are added by the
 * push module.
 */
import { createRequire } from 'node:module'
import * as nodeFs from 'node:fs'
import { randomBytes } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, test } from 'vitest'
import { remindArmHash } from '../../process/utility/schedules/remindArm'
import { buildRemindItem, readRemindFields } from '../../process/utility/schedules/remindRule'

type Answer = { status: number, body: Record<string, unknown> }
type Item = { id: string, rev?: number, hash?: string, base: string | null, due?: number, state: string, reason?: string, at: number } & Record<string, unknown>
type FileDoc = { v: number, epoch: string, items: Item[] } & Record<string, unknown>
type Sent = { url: string, arg: { headers: Record<string, string>, body: Buffer } }
type Browser = { p256dh: string, authText: string }
type Timer = { ms: number, fire: () => void }
type Notice = { tag: string, open: string, endsAt: number, urgency: string, text: string, slot: string, due: number }
type Push = {
    add(body: unknown, keyHash: string): Answer
    publicKey(): Answer
    remind(notice: Notice): Promise<string>
    questionStored(question: { key: string, firstQuestion: number, expires: number, blob: unknown }): void
}
type Reminders = {
    list(): Answer
    write(body: unknown): Answer
    clear(): Answer
    start(): void
    tick(): void
    wake(): void
}
type Lease = { ensure(): unknown, isHolder(): boolean, state(): string, tick(): void }

const requireCjs = createRequire(import.meta.url)
const SERVER = '../../../../server/node'
const { createPush, WAITING_LIMIT } = requireCjs(`${SERVER}/push.cjs`) as {
    createPush(options: Record<string, unknown>): Push
    WAITING_LIMIT: number
}
const { createPushReminders, FILE_LIMIT_BYTES } = requireCjs(`${SERVER}/pushReminders.cjs`) as {
    createPushReminders(options: Record<string, unknown>): Reminders
    FILE_LIMIT_BYTES: number
}
const { createScheduleLease, encodeLock } = requireCjs(`${SERVER}/scheduleLease.cjs`) as {
    createScheduleLease(options: Record<string, unknown>): Lease
    encodeLock(lock: Record<string, unknown>): string
}
const { createBrowser, decrypt } = requireCjs('./nodePushFake.cjs') as {
    createBrowser(): Browser
    decrypt(browser: Browser, body: Buffer): string
}

const HASH = 'a'.repeat(64)
const OTHER_HASH = 'b'.repeat(64)
const NOW = 1_800_000_000_000
const MINUTE = 60_000
const HOUR = 60 * MINUTE

const dirs: string[] = []
afterEach(() => {
    for (const dir of dirs.splice(0)) {
        nodeFs.rmSync(dir, { recursive: true, force: true })
    }
})

function tempDir(): string {
    const dir = nodeFs.mkdtempSync(join(tmpdir(), 'risu-remind-'))
    dirs.push(dir)
    return dir
}

type Reply = number | Error | 'hang' | Promise<number>

function errorWithCode(code: string): Error {
    return Object.assign(new Error(code), { code })
}

interface RigOptions {
    dir?: string
    fs?: unknown
    /** A real lease on the folder, on a monotonic clock of the test; otherwise this process always holds. */
    realLease?: { mono: { value: number } }
    now?: { value: number }
    known?: Set<string>
}

function rig(options: RigOptions = {}) {
    const dir = options.dir ?? tempDir()
    const fs = options.fs ?? nodeFs
    const now = options.now ?? { value: NOW }
    const known = options.known ?? new Set([HASH])
    const logs: string[] = []
    const sent: Sent[] = []
    const retries: Timer[] = []
    const ticks = new Map<number, Timer>()
    let nextTimer = 0
    const answer: { reply: (url: string, n: number) => Reply } = { reply: () => 201 }
    const push = createPush({
        fs: nodeFs,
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
        timers: { setTimeout: (fire: () => void, ms: number) => { retries.push({ fire, ms }); return { unref() {} } } },
    })
    const asked: Notice[] = []
    const realRemind = push.remind
    push.remind = (notice) => {
        asked.push(notice)
        return realRemind(notice)
    }
    const lease: Lease = options.realLease === undefined
        ? { ensure: () => undefined, isHolder: () => true, state: () => 'holder', tick: () => undefined }
        : createScheduleLease({
            fs: nodeFs, saveDir: dir, monoNow: () => options.realLease!.mono.value, randomBytes, autoTimers: false,
            log: (message: string) => logs.push(message),
        })
    const reminders = createPushReminders({
        fs, saveDir: dir, push, lease,
        log: (message: string) => logs.push(message),
        wallNow: () => now.value,
        timers: {
            setTimeout: (fire: () => void, ms: number) => { nextTimer += 1; ticks.set(nextTimer, { fire, ms }); return nextTimer },
            clearTimeout: (handle: number) => { ticks.delete(handle) },
        },
    })
    const file = join(dir, '__push-reminders.json')
    const settle = async () => {
        for (let index = 0; index < 8; index++) {
            await new Promise<void>((done) => setImmediate(done))
        }
    }
    const read = () => JSON.parse(nodeFs.readFileSync(file, 'utf8')) as FileDoc
    const devices: Browser[] = []
    return {
        dir, push, lease, reminders, sent, asked, retries, logs, known, now, answer, file, settle, read, ticks,
        /** The one armed tick. */
        armed: (): Timer => {
            expect(ticks.size).toBe(1)
            return [...ticks.values()][0]
        },
        async tick() {
            reminders.tick()
            await settle()
        },
        /** Fires every retry the push module waits for, the clock moving with each. */
        async runRetries() {
            while (retries.length > 0) {
                const timer = retries.shift()!
                now.value += timer.ms
                timer.fire()
                await settle()
            }
        },
        /** Adds a device through the push module; `extra` are members of the subscription. */
        device(n: number, keyHash = HASH, extra: Record<string, unknown> = {}) {
            const browser = createBrowser()
            devices[n] = browser
            const body = {
                key: push.publicKey().body.publicKey, endpoint: `https://push.test/send/${n}`, p256dh: browser.p256dh, auth: browser.authText,
                name: `device ${n}`, texts: { waiting: 'A run waits', blocked: 'A step was blocked' }, ...extra,
            }
            const reply = push.add(body, keyHash)
            expect(reply.status).toBe(200)
            return reply.body.id as string
        },
        content: (index: number) => {
            const message = sent[index]
            const device = Number(message.url.split('/').pop())
            return JSON.parse(decrypt(devices[device], message.arg.body)) as { v: number, title: string, body: string, tag: string, open: string }
        },
        temps: () => nodeFs.readdirSync(dir).filter((name) => name.includes('.tmp-')),
        bytes: () => nodeFs.readFileSync(file, 'utf8'),
    }
}

type Rig = ReturnType<typeof rig>

interface Made {
    id: string
    due: number
    text?: string
    updatedAt?: number
    date?: string
    h?: number
}

/** A `put` as the page builds it: from the reminder item and its hash. */
async function putOf({ id, due, text = 'Take the bread out', updatedAt = 1000, date = '2026-12-28', h = 15 }: Made) {
    const item = buildRemindItem({ id, conversationId: 'conversation-7', date, h, m: 0, zone: 'Europe/Berlin', text, now: updatedAt })
    const fields = readRemindFields(item)
    const hash = await remindArmHash(item)
    if (fields === null || hash === null) {
        throw new Error('the reminder is not readable')
    }
    return { id: fields.id, rev: fields.updatedAt, hash, due, slot: fields.slot, text: fields.text, conversationId: fields.conversationId }
}

const writeBody = (body: Record<string, unknown>, epoch = '', base: string | null = 'stamp-1') => ({ epoch, base, ...body })

function refusedOf(reply: Answer) {
    return reply.body.refused
}

const itemsOf = (r: Rig): Record<string, Item> => Object.fromEntries(r.read().items.map((item) => [item.id, item]))

async function stored(r: Rig, made: Made[]) {
    const puts = await Promise.all(made.map(putOf))
    const reply = r.reminders.write(writeBody({ put: puts }))
    expect(reply.status).toBe(200)
    return puts
}

describe('T3. put, gone and drop', () => {
    test('a lower rev or the same rev with another definition is older; a higher rev replaces; a same rev moves the due time', async () => {
        const r = rig()
        await stored(r, [{ id: 'x', due: NOW + HOUR, updatedAt: 2000 }])

        const older = r.reminders.write(writeBody({ put: [await putOf({ id: 'x', due: NOW + 2 * HOUR, updatedAt: 1500 })] }))
        expect(refusedOf(older)).toEqual([{ id: 'x', reason: 'older' }])
        const other = r.reminders.write(writeBody({ put: [await putOf({ id: 'x', due: NOW + 2 * HOUR, updatedAt: 2000, text: 'Something else' })] }))
        expect(refusedOf(other)).toEqual([{ id: 'x', reason: 'older' }])
        expect(itemsOf(r).x).toMatchObject({ rev: 2000, due: NOW + HOUR, text: 'Take the bread out' })

        r.now.value += MINUTE
        expect(refusedOf(r.reminders.write(writeBody({ put: [await putOf({ id: 'x', due: NOW + 3 * HOUR, updatedAt: 2000 })] })))).toEqual([])
        expect(itemsOf(r).x).toMatchObject({ rev: 2000, due: NOW + 3 * HOUR, at: NOW + MINUTE })

        r.reminders.write(writeBody({ put: [await putOf({ id: 'x', due: NOW + 4 * HOUR, updatedAt: 3000, text: 'Newer' })] }))
        expect(itemsOf(r).x).toMatchObject({ rev: 3000, text: 'Newer', state: 'waiting' })
    })

    test('an unchanged put writes nothing', async () => {
        const r = rig()
        const [put] = await stored(r, [{ id: 'x', due: NOW + HOUR }])
        const before = r.bytes()
        r.now.value += MINUTE
        r.reminders.write(writeBody({ put: [put] }))
        expect(r.bytes()).toBe(before)
    })

    test('a sent entry stays on the same rev and waits again on a higher one; a missed one is turned on again', async () => {
        const r = rig()
        r.device(1)
        const [put] = await stored(r, [{ id: 'x', due: NOW - MINUTE }])
        await r.tick()
        expect(itemsOf(r).x.state).toBe('sent')
        r.reminders.write(writeBody({ put: [{ ...put, due: NOW + HOUR }] }))
        expect(itemsOf(r).x).toMatchObject({ state: 'sent', due: NOW - MINUTE })
        r.reminders.write(writeBody({ put: [await putOf({ id: 'x', due: NOW + HOUR, updatedAt: 2000 })] }))
        expect(itemsOf(r).x).toMatchObject({ state: 'waiting', rev: 2000 })

        const missed = r.read()
        missed.items = [{ ...missed.items[0], state: 'missed', reason: 'off' }]
        delete missed.items[0].text
        nodeFs.writeFileSync(r.file, JSON.stringify(missed))
        r.reminders.write(writeBody({ put: [await putOf({ id: 'x', due: NOW + HOUR, updatedAt: 2000 })] }))
        expect(itemsOf(r).x).toMatchObject({ state: 'waiting' })
        expect(itemsOf(r).x.reason).toBeUndefined()
    })

    test('a gone entry refuses a newer put, takes any id, and is removed 30 days later at the next write', async () => {
        const r = rig()
        await stored(r, [{ id: 'x', due: NOW + HOUR }])
        r.reminders.write(writeBody({ gone: ['x', 'never-seen'] }))
        expect(itemsOf(r).x).toEqual({ id: 'x', base: 'stamp-1', state: 'gone', at: NOW })
        expect(itemsOf(r)['never-seen']).toMatchObject({ state: 'gone' })

        const refused = r.reminders.write(writeBody({ put: [await putOf({ id: 'x', due: NOW + HOUR, updatedAt: 9000 })] }))
        expect(refusedOf(refused)).toEqual([{ id: 'x', reason: 'gone' }])
        expect(itemsOf(r).x.state).toBe('gone')

        r.now.value += 30 * 24 * HOUR
        await stored(r, [{ id: 'other', due: r.now.value + HOUR }])
        expect(Object.keys(itemsOf(r))).toEqual(['other'])
    })

    test('an entry of another base counts as absent for a put, also a gone one', async () => {
        const r = rig()
        await stored(r, [{ id: 'x', due: NOW + HOUR, updatedAt: 5000 }])
        r.reminders.write(writeBody({ gone: ['y'] }))
        const puts = [await putOf({ id: 'x', due: NOW + HOUR, updatedAt: 1000 }), await putOf({ id: 'y', due: NOW + HOUR })]
        expect(refusedOf(r.reminders.write(writeBody({ put: puts }, '', 'stamp-2')))).toEqual([])
        expect(itemsOf(r).x).toMatchObject({ rev: 1000, base: 'stamp-2', state: 'waiting' })
        expect(itemsOf(r).y).toMatchObject({ base: 'stamp-2', state: 'waiting' })
    })

    test('a drop removes only the named version, and null names a gone entry', async () => {
        const r = rig()
        await stored(r, [{ id: 'x', due: NOW + HOUR }])
        r.reminders.write(writeBody({ gone: ['y'] }))
        r.reminders.write(writeBody({ drop: [{ id: 'x', rev: 999 }, { id: 'y', rev: 1000 }] }))
        expect(Object.keys(itemsOf(r)).sort()).toEqual(['x', 'y'])
        r.reminders.write(writeBody({ drop: [{ id: 'x', rev: 1000 }, { id: 'y', rev: null }] }))
        expect(r.read().items).toEqual([])
    })

    test('unknown members of the file and of an entry stay on every rewrite', async () => {
        const r = rig()
        await stored(r, [{ id: 'x', due: NOW + HOUR }, { id: 'y', due: NOW + HOUR }])
        const doc = r.read()
        nodeFs.writeFileSync(r.file, JSON.stringify({ ...doc, later: 1, items: doc.items.map((item) => ({ ...item, extra: 'kept' })) }))

        r.reminders.write(writeBody({ put: [await putOf({ id: 'x', due: NOW + HOUR, updatedAt: 2000 })], gone: ['y'] }))
        expect(r.read().later).toBe(1)
        expect(r.read().items.map((item) => item.extra)).toEqual(['kept', 'kept'])
        r.reminders.clear()
        expect(r.read().later).toBe(1)
    })

    test('a body that is not a write is refused and nothing is created', async () => {
        const r = rig()
        const put = await putOf({ id: 'x', due: NOW })
        const bad: unknown[] = [
            null, [], { base: null }, { epoch: '' }, writeBody({ put: {} }), writeBody({ gone: [1] }),
            writeBody({ drop: [{ id: 'x' }] }),
            writeBody({ put: [{ ...put, text: 'x'.repeat(501) }] }),
            writeBody({ put: [{ ...put, id: 'i'.repeat(201) }] }),
            writeBody({ put: [{ ...put, conversationId: 'c'.repeat(201) }] }),
            writeBody({ put: [{ ...put, hash: 'h' }] }),
            writeBody({ put: [{ ...put, slot: '2026-12-28 15:00' }] }),
            writeBody({ put: [{ ...put, due: 'soon' }] }),
            writeBody({}, '', 'b'.repeat(201)),
        ]
        for (const body of bad) {
            expect(r.reminders.write(body)).toMatchObject({ status: 400, body: { code: 'push-bad-request' } })
        }
        expect(nodeFs.existsSync(r.file)).toBe(false)
        const longest = { ...put, text: '\u{1F600}'.repeat(500) }
        expect(r.reminders.write(writeBody({ put: [longest] })).status).toBe(200)
    })

    test('a write that would pass 1 MiB is refused and the old file stays', async () => {
        const r = rig()
        await stored(r, [{ id: 'x', due: NOW + HOUR }])
        const doc = r.read()
        nodeFs.writeFileSync(r.file, JSON.stringify({ ...doc, pad: 'x'.repeat(FILE_LIMIT_BYTES - JSON.stringify(doc).length - 100) }))
        const before = r.bytes()
        expect(r.reminders.write(writeBody({ put: [await putOf({ id: 'y', due: NOW + HOUR })] }))).toMatchObject({ status: 500, body: { code: 'push-reminders-write-failed' } })
        expect(r.bytes()).toBe(before)
        expect(r.reminders.list()).toMatchObject({ body: { state: 'ok' } })
    })
})

describe('T4. an unreadable file is kept', () => {
    const good = async () => {
        const r = rig()
        await stored(r, [{ id: 'x', due: NOW - MINUTE }])
        return r.read()
    }
    test.each<[string, (doc: FileDoc) => string]>([
        ['not JSON', () => '{not json'],
        ['a newer version', (doc) => JSON.stringify({ ...doc, v: 2 })],
        ['items that are not a list', (doc) => JSON.stringify({ ...doc, items: {} })],
        ['an epoch that is not text', (doc) => JSON.stringify({ ...doc, epoch: 1 })],
        ['an unknown state', (doc) => JSON.stringify({ ...doc, items: [{ ...doc.items[0], state: 'sending' }] })],
        ['an entry without a hash', (doc) => JSON.stringify({ ...doc, items: [{ ...doc.items[0], hash: undefined }] })],
        ['larger than 1 MiB', (doc) => JSON.stringify({ ...doc, pad: 'x'.repeat(FILE_LIMIT_BYTES) })],
    ])('a file that is %s sends nothing and takes no write', async (_name, broken) => {
        const r = rig()
        r.device(1)
        const content = broken(await good())
        nodeFs.writeFileSync(r.file, content)

        expect(r.reminders.list()).toEqual({ status: 200, body: { state: 'unreadable', epoch: '', devices: [expect.objectContaining({ name: 'device 1' })], items: [] } })
        const put = await putOf({ id: 'y', due: NOW })
        for (const body of [writeBody({ put: [put] }), writeBody({ gone: ['x'] })]) {
            expect(r.reminders.write(body)).toMatchObject({ status: 409, body: { code: 'push-reminders-unreadable' } })
        }
        await r.tick()
        await r.tick()

        expect(r.sent).toEqual([])
        expect(r.bytes()).toBe(content)
        expect(r.logs).toHaveLength(1)
    })
})

describe('T5. a write that fails keeps the old file', () => {
    test.each(['writeSync', 'fsyncSync', 'renameSync'] as const)('a failed %s', async (operation) => {
        const fault = { on: false }
        const fs = { ...nodeFs, [operation]: (...args: unknown[]) => {
            if (fault.on) {
                throw errorWithCode('ENOSPC')
            }
            return (nodeFs[operation] as (...all: unknown[]) => unknown)(...args)
        } }
        const r = rig({ fs })
        await stored(r, [{ id: 'x', due: NOW + HOUR }])
        const before = r.bytes()
        fault.on = true

        expect(r.reminders.write(writeBody({ gone: ['x'] }))).toMatchObject({ status: 500, body: { code: 'push-reminders-write-failed' } })
        expect(r.reminders.clear()).toMatchObject({ status: 500, body: { code: 'push-reminders-write-failed' } })
        expect(r.bytes()).toBe(before)
        expect(r.temps()).toEqual([])
    })

    test('a file that cannot be read is an I/O error and not unreadable', async () => {
        const fault = { on: false }
        const fs = { ...nodeFs, readFileSync: (...args: Parameters<typeof nodeFs.readFileSync>) => {
            if (fault.on) {
                throw errorWithCode('EACCES')
            }
            return nodeFs.readFileSync(...args)
        } }
        const r = rig({ fs })
        await stored(r, [{ id: 'x', due: NOW + HOUR }])
        fault.on = true
        expect(r.reminders.list()).toMatchObject({ status: 500, body: { code: 'push-io' } })
        expect(r.reminders.write(writeBody({ gone: ['x'] }))).toMatchObject({ status: 500, body: { code: 'push-reminders-write-failed' } })
        await r.tick()
        fault.on = false
        expect(r.reminders.list()).toMatchObject({ status: 200, body: { state: 'ok' } })
    })
})

describe('T6. a round that reaches no one', () => {
    test('stays waiting; a later round sends with the due line, and it is never sent in between', async () => {
        const r = rig()
        r.device(1)
        r.device(2)
        await stored(r, [{ id: 'x', due: NOW }])
        r.answer.reply = () => errorWithCode('ECONNRESET')
        await r.tick()
        expect(itemsOf(r).x.state).toBe('waiting')
        await r.runRetries()
        expect(r.sent).toHaveLength(8)
        expect(itemsOf(r).x.state).toBe('waiting')

        const tries = r.sent.length
        await r.tick()
        expect(r.sent).toHaveLength(tries)

        r.answer.reply = () => 201
        r.now.value += 15 * MINUTE
        await r.tick()
        expect(r.sent).toHaveLength(tries + 2)
        expect(itemsOf(r).x.state).toBe('sent')
        expect(itemsOf(r).x.text).toBeUndefined()
        expect(r.content(tries).body).toBe('Take the bread out\n(due 2026-12-28 15:00)')
    })

    test('a device dropped at the queue limit is a failure', async () => {
        const r = rig()
        r.device(1)
        r.answer.reply = () => 'hang'
        for (let n = 0; n < WAITING_LIMIT; n++) {
            r.push.questionStored({ key: `k${n}`, firstQuestion: 1, expires: NOW + HOUR, blob: { text: 'q' } })
        }
        await r.settle()
        const notice: Notice = { tag: 't', open: 'remind:c', endsAt: NOW + HOUR, urgency: 'high', text: 't', slot: '2026-12-28T15:00', due: NOW }
        await expect(r.push.remind(notice)).resolves.toBe('failed')
    })
})

describe('T7. one accepting device ends the reminder', () => {
    test('sent once; the busy device gets its retries and no second round follows', async () => {
        const r = rig()
        r.device(1)
        r.device(2)
        r.answer.reply = (url) => (url.endsWith('/1') ? 201 : 503)
        await stored(r, [{ id: 'x', due: NOW }])
        await r.tick()
        expect(itemsOf(r).x.state).toBe('sent')
        expect(r.sent).toHaveLength(2)
        await r.runRetries()
        expect(r.sent.filter((push) => push.url.endsWith('/1'))).toHaveLength(1)
        expect(r.sent.filter((push) => push.url.endsWith('/2'))).toHaveLength(4)
        r.now.value += HOUR
        await r.tick()
        expect(r.sent).toHaveLength(5)
    })
})

describe('T8 and T9. a result that cannot be written', () => {
    function failingRig(dir?: string) {
        const fault = { on: false }
        const fs = { ...nodeFs, renameSync: (...args: Parameters<typeof nodeFs.renameSync>) => {
            if (fault.on && String(args[1]).endsWith('__push-reminders.json')) {
                throw errorWithCode('ENOSPC')
            }
            return nodeFs.renameSync(...args)
        } }
        return { r: rig({ fs, dir }), fault }
    }

    test('T8. is not sent again by this process and is written at the next tick', async () => {
        const { r, fault } = failingRig()
        r.device(1)
        await stored(r, [{ id: 'x', due: NOW }])
        fault.on = true
        await r.tick()
        await r.tick()
        expect(r.sent).toHaveLength(1)
        expect(itemsOf(r).x.state).toBe('waiting')
        fault.on = false
        await r.tick()
        expect(r.sent).toHaveLength(1)
        expect(itemsOf(r).x.state).toBe('sent')
    })

    test('T9. a new process sends once more, with the same tag', async () => {
        const { r, fault } = failingRig()
        r.device(1)
        await stored(r, [{ id: 'x', due: NOW }])
        fault.on = true
        await r.tick()

        const next = rig({ dir: r.dir })
        await next.tick()
        expect(next.sent).toHaveLength(1)
        expect(next.asked[0].tag).toBe(r.asked[0].tag)
        expect(next.asked[0].tag).toBe('rem:x:2026-12-28T15:00:1000')
        expect(itemsOf(next).x.state).toBe('sent')
    })
})

describe('T10. two processes on one folder', () => {
    test('only the holder sends; the other one\'s reminder is sent within a minute; after a takeover the other sends', async () => {
        const mono = { value: 0 }
        const first = rig({ realLease: { mono } })
        first.device(1)
        const second = rig({ dir: first.dir, realLease: { mono }, now: first.now })
        first.reminders.start()
        second.reminders.start()
        // Nothing to send yet: the first process still looks again within a minute.
        expect(first.armed().ms).toBeLessThanOrEqual(MINUTE)

        const put = await putOf({ id: 'x', due: NOW })
        expect(second.reminders.write(writeBody({ put: [put] })).status).toBe(200)
        first.armed().fire()
        await first.settle()
        expect(first.lease.state()).toBe('holder')
        await second.tick()
        expect(second.lease.state()).toBe('contender')
        expect(first.sent).toHaveLength(1)
        expect(second.sent).toHaveLength(0)
        expect(second.asked).toHaveLength(0)

        await stored(second, [{ id: 'y', due: NOW }])
        await second.tick()
        expect(second.asked).toHaveLength(0)
        first.armed().fire()
        await first.settle()
        expect(first.sent).toHaveLength(2)

        mono.value += 4 * MINUTE
        second.lease.tick()
        expect(second.lease.state()).toBe('holder')
        await stored(second, [{ id: 'z', due: NOW }])
        await second.tick()
        expect(second.sent).toHaveLength(1)
    })
})

describe('T11. an edit, a delete or a restore stops the retries', () => {
    test.each<[string, (r: Rig) => Promise<void>]>([
        ['an edit', async (r) => { await stored(r, [{ id: 'x', due: NOW + HOUR, updatedAt: 2000 }]) }],
        ['a delete', async (r) => { r.reminders.write(writeBody({ gone: ['x'] })) }],
        ['a restore', async (r) => { r.reminders.clear() }],
        ['a moved due time', async (r) => { await stored(r, [{ id: 'x', due: NOW + HOUR }]) }],
    ])('%s', async (_name, change) => {
        const r = rig()
        r.device(1)
        r.answer.reply = () => 503
        await stored(r, [{ id: 'x', due: NOW }])
        await r.tick()
        expect(r.sent).toHaveLength(1)
        await change(r)
        await r.runRetries()
        expect(r.sent).toHaveLength(1)
    })

    test('a process that lost the lease retries no more', async () => {
        const mono = { value: 0 }
        const first = rig({ realLease: { mono } })
        first.device(1)
        first.answer.reply = () => 503
        await stored(first, [{ id: 'x', due: NOW }])
        await first.tick()
        expect(first.sent).toHaveLength(1)

        const second = rig({ dir: first.dir, realLease: { mono }, now: first.now })
        await second.tick()
        mono.value += 4 * MINUTE
        second.lease.tick()
        expect(second.lease.state()).toBe('holder')

        await first.runRetries()
        expect(first.sent).toHaveLength(1)
    })

    test('a moved due time is tried at that time, without the wait after a failed round', async () => {
        const r = rig()
        r.device(1)
        r.answer.reply = () => 403
        await stored(r, [{ id: 'x', due: NOW }])
        await r.tick()
        expect(r.sent).toHaveLength(1)

        await stored(r, [{ id: 'x', due: NOW + MINUTE }])
        r.answer.reply = () => 201
        r.now.value += MINUTE
        await r.tick()
        expect(r.sent).toHaveLength(2)
        expect(itemsOf(r).x.state).toBe('sent')
    })

    test('a version accepted after an edit does not mark the edited reminder sent, and it is sent', async () => {
        const r = rig()
        r.device(1)
        const accept: { run: ((status: number) => void) | null } = { run: null }
        r.answer.reply = () => new Promise<number>((done) => { accept.run = done })
        await stored(r, [{ id: 'x', due: NOW }])
        await r.tick()
        expect(r.sent).toHaveLength(1)

        await stored(r, [{ id: 'x', due: NOW, updatedAt: 2000, text: 'Newer' }])
        accept.run!(201)
        await r.settle()
        expect(itemsOf(r).x).toMatchObject({ rev: 2000, state: 'waiting', text: 'Newer' })

        r.answer.reply = () => 201
        await r.tick()
        expect(r.sent).toHaveLength(2)
        expect(itemsOf(r).x.state).toBe('sent')
    })
})

describe('T12. the reminder switch', () => {
    test('a switched-off device gets none and the others do', async () => {
        const r = rig()
        r.device(1, HASH, { reminders: false })
        r.device(2)
        await stored(r, [{ id: 'x', due: NOW }])
        await r.tick()
        expect(r.sent.map((push) => push.url)).toEqual(['https://push.test/send/2'])
        expect(itemsOf(r).x.state).toBe('sent')
    })

    test('all switches off is missed at once, also beside a signed-out device whose switch is on', async () => {
        const r = rig()
        r.device(1, HASH, { reminders: false })
        r.device(2, OTHER_HASH)
        await stored(r, [{ id: 'x', due: NOW }])
        await r.tick()
        expect(r.sent).toEqual([])
        expect(itemsOf(r).x).toMatchObject({ state: 'missed', reason: 'off' })
        expect(itemsOf(r).x.text).toBeUndefined()
    })

    test('a refresh that sends no switch keeps it, and one that sends it changes it', () => {
        const r = rig()
        r.device(1, HASH, { reminders: false })
        const list = () => r.reminders.list().body.devices
        expect(list()).toEqual([{ id: expect.any(String), name: 'device 1', reminders: false }])
        r.device(1)
        expect(list()).toMatchObject([{ reminders: false }])
        r.device(1, HASH, { reminders: true })
        expect(list()).toMatchObject([{ reminders: true }])
    })

    test('an unreadable push file leaves the reminder waiting', async () => {
        const r = rig()
        r.device(1, HASH, { reminders: false })
        await stored(r, [{ id: 'x', due: NOW }])
        nodeFs.writeFileSync(join(r.dir, '__push.json'), '{broken')
        await r.tick()
        expect(itemsOf(r).x.state).toBe('waiting')
        expect(r.reminders.list()).toMatchObject({ body: { devices: [] } })
    })
})

describe('T13. device entries and texts', () => {
    test('an entry of the build before reminders loads and gets the English title; {due} in a reminder stays as typed', async () => {
        const r = rig()
        // The members that build's `add` writes: no `reminders`, no reminder texts.
        r.device(1)
        const file = JSON.parse(nodeFs.readFileSync(join(r.dir, '__push.json'), 'utf8')) as { devices: Array<Record<string, unknown>> }
        expect(Object.keys(file.devices[0]).sort()).toEqual(['addedAt', 'auth', 'endpoint', 'id', 'keyHash', 'name', 'p256dh', 'texts'])

        await stored(r, [{ id: 'x', due: NOW - HOUR, text: 'write {due} and {text} down' }])
        await r.tick()
        expect(r.content(0)).toEqual({
            v: 1, title: 'Reminder', body: 'write {due} and {text} down\n(due 2026-12-28 15:00)',
            tag: 'rem:x:2026-12-28T15:00:1000', open: 'remind:conversation-7',
        })
        expect(r.sent[0].arg.headers.urgency).toBe('high')
        expect(r.sent[0].arg.headers.ttl).toBe(String(23 * 3600))
    })

    test('a device with texts gets its title, and no due line up to 5 minutes late', async () => {
        const r = rig()
        r.device(1, HASH, { texts: { waiting: 'w', blocked: 'b', remind: 'Erinnerung', remindLate: '{text} (fällig {due})' } })
        await stored(r, [{ id: 'x', due: NOW - 5 * MINUTE }])
        await r.tick()
        expect(r.content(0)).toMatchObject({ title: 'Erinnerung', body: 'Take the bread out' })
        await stored(r, [{ id: 'y', due: NOW - 6 * MINUTE }])
        await r.tick()
        expect(r.content(1).body).toBe('Take the bread out (fällig 2026-12-28 15:00)')
    })

    test.each([['a switch that is not a boolean', { reminders: 'no' }], ['a long reminder title', { texts: { waiting: 'w', blocked: 'b', remind: 'x'.repeat(201) } }]])('%s is refused', (_name, extra) => {
        const r = rig()
        const browser = createBrowser()
        const body = { key: r.push.publicKey().body.publicKey, endpoint: 'https://push.test/send/1', p256dh: browser.p256dh, auth: browser.authText, name: 'x', texts: { waiting: 'w', blocked: 'b' }, ...extra }
        expect(r.push.add(body, HASH)).toMatchObject({ status: 400 })
    })
})

describe('T14. the timer', () => {
    test('a clock jump or a sleeping computer is caught within one tick, and the wait is never over a minute', async () => {
        const r = rig()
        r.device(1)
        r.reminders.start()
        await stored(r, [{ id: 'x', due: NOW + 2 * HOUR }])
        r.armed().fire()
        await r.settle()
        expect(r.armed().ms).toBe(MINUTE)
        expect(r.sent).toEqual([])

        r.now.value += 3 * HOUR
        r.armed().fire()
        await r.settle()
        expect(r.sent).toHaveLength(1)
        expect(r.armed().ms).toBeLessThanOrEqual(MINUTE)
    })

    test('a due time within the minute is waited for exactly, and at least a second', async () => {
        const r = rig()
        await stored(r, [{ id: 'x', due: NOW + 5000 }])
        await r.tick()
        expect(r.armed().ms).toBe(5000)
        r.now.value += 4999
        await r.tick()
        expect(r.armed().ms).toBe(1000)
    })
})

describe('T15. clear', () => {
    test('empties the list under a new epoch, and a write under the old one is refused', async () => {
        const r = rig()
        r.device(1)
        const [put] = await stored(r, [{ id: 'x', due: NOW + HOUR }])
        const reply = r.reminders.clear()
        expect(reply).toEqual({ status: 200, body: { epoch: expect.stringMatching(/^[0-9a-f]{32}$/) } })
        expect(r.read()).toMatchObject({ epoch: reply.body.epoch, items: [] })
        expect(r.reminders.write(writeBody({ put: [put] }))).toMatchObject({ status: 409, body: { code: 'push-reminders-replaced' } })
        expect(r.read().items).toEqual([])
        expect(r.reminders.write(writeBody({ put: [put] }, reply.body.epoch as string)).status).toBe(200)
        const again = r.reminders.clear()
        expect(again.body.epoch).not.toBe(reply.body.epoch)
    })

    test('creates the list on a server that has push and no list yet', () => {
        const r = rig()
        r.device(1)
        const reply = r.reminders.clear()
        expect(reply.body.epoch).toMatch(/^[0-9a-f]{32}$/)
        expect(r.read()).toEqual({ v: 1, epoch: reply.body.epoch, items: [] })
    })

    test('writes nothing on a server that never had push', () => {
        const r = rig()
        expect(r.reminders.clear()).toEqual({ status: 200, body: { epoch: '' } })
        expect(nodeFs.readdirSync(r.dir)).toEqual([])
    })

    test('moves an unreadable file aside, byte for byte, also without a push file', () => {
        const r = rig()
        nodeFs.writeFileSync(r.file, '{broken')
        const reply = r.reminders.clear()
        expect(reply.status).toBe(200)
        const kept = nodeFs.readdirSync(r.dir).filter((name) => /^__push-reminders\.json\.kept-[0-9a-f]{16}$/.test(name))
        expect(kept).toHaveLength(1)
        expect(nodeFs.readFileSync(join(r.dir, kept[0]), 'utf8')).toBe('{broken')
        expect(r.read()).toEqual({ v: 1, epoch: reply.body.epoch, items: [] })
    })
})

describe('T48. a reminder with no one to send to waits', () => {
    test.each<[string, (r: Rig) => void]>([
        ['no push file', () => {}],
        ['no device', (r) => { r.push.publicKey() }],
        ['only a signed-out device', (r) => { r.device(1, OTHER_HASH) }],
        ['one device that the push service gave up', (r) => { r.device(1); r.answer.reply = () => 410 }],
    ])('%s: waiting past the due time, missed after 24 hours', async (_name, prepare) => {
        const r = rig()
        prepare(r)
        await stored(r, [{ id: 'x', due: NOW }])
        await r.tick()
        await r.tick()
        r.now.value += 24 * HOUR
        await r.tick()
        expect(itemsOf(r).x.state).toBe('waiting')
        r.now.value += 1
        await r.tick()
        expect(itemsOf(r).x).toMatchObject({ state: 'missed', reason: 'too-late' })
        expect(itemsOf(r).x.text).toBeUndefined()
    })

    test('a given-up device is not a failed round: the next look finds the switched-off one and misses it', async () => {
        const r = rig()
        r.device(1)
        r.device(2, HASH, { reminders: false })
        r.answer.reply = () => 410
        await stored(r, [{ id: 'x', due: NOW }])
        await r.tick()
        expect(itemsOf(r).x.state).toBe('waiting')
        await r.tick()
        expect(itemsOf(r).x).toMatchObject({ state: 'missed', reason: 'off' })
    })

    test('a device that turns push on later gets it at the next look, with the due time', async () => {
        const r = rig()
        await stored(r, [{ id: 'x', due: NOW }])
        await r.tick()
        r.now.value += HOUR
        r.device(1)
        await r.tick()
        expect(r.content(0).body).toBe('Take the bread out\n(due 2026-12-28 15:00)')
    })

    test('a wake forgets the wait after a failed round', async () => {
        const r = rig()
        r.device(1)
        r.answer.reply = () => 403
        await stored(r, [{ id: 'x', due: NOW }])
        await r.tick()
        await r.tick()
        expect(r.sent).toHaveLength(1)
        r.answer.reply = () => 201
        r.reminders.wake()
        await r.settle()
        expect(itemsOf(r).x.state).toBe('sent')
    })
})

describe('T50. a second process writes between the read and the rename', () => {
    test('both changes are in the file', async () => {
        const other: { run: (() => void) | null } = { run: null }
        const fs = { ...nodeFs, fsyncSync: (fd: number) => {
            nodeFs.fsyncSync(fd)
            const run = other.run
            other.run = null
            run?.()
        } }
        const first = rig({ fs })
        const second = rig({ dir: first.dir })
        await stored(first, [{ id: 'x', due: NOW + HOUR }])
        const theirs = await putOf({ id: 'y', due: NOW + HOUR })
        other.run = () => {
            expect(second.reminders.write(writeBody({ put: [theirs] })).status).toBe(200)
        }

        expect(first.reminders.write(writeBody({ gone: ['x'] })).status).toBe(200)
        expect(itemsOf(first).x.state).toBe('gone')
        expect(itemsOf(first).y.state).toBe('waiting')
        expect(first.temps()).toEqual([])
    })

    test('a file that changes at every try is a failed write', async () => {
        let other = 0
        const fault = { on: false }
        const dir = tempDir()
        const fs = { ...nodeFs, fsyncSync: (fd: number) => {
            nodeFs.fsyncSync(fd)
            if (fault.on) {
                other += 1
                nodeFs.writeFileSync(join(dir, '__push-reminders.json'), JSON.stringify({ v: 1, epoch: '', items: [], n: other }))
            }
        } }
        const r = rig({ fs, dir })
        await stored(r, [{ id: 'x', due: NOW + HOUR }])
        fault.on = true
        expect(r.reminders.write(writeBody({ gone: ['x'] }))).toMatchObject({ status: 500, body: { code: 'push-reminders-write-failed' } })
        expect(other).toBe(3)
        expect(r.temps()).toEqual([])
    })
})

describe('T51. the lease and the start', () => {
    test('an old lock file is taken notice of at the start, writes work at once and sending begins after the stale period', async () => {
        const mono = { value: 0 }
        const seeded = rig()
        seeded.device(1)
        await stored(seeded, [{ id: 'seed', due: NOW + HOUR }])
        nodeFs.writeFileSync(join(seeded.dir, '__schedule.lock'), encodeLock({ nonce: 'n'.repeat(32), lockBeat: 5, refreshMs: 60000, staleMs: 180000, pid: 1, host: 'gone', startedAt: 1 }))

        const r = rig({ dir: seeded.dir, realLease: { mono }, now: seeded.now })
        r.reminders.start()
        expect(r.lease.state()).toBe('contender')
        expect(r.armed().ms).toBeLessThanOrEqual(MINUTE)

        const epoch = r.reminders.clear().body.epoch as string
        const puts = [await putOf({ id: 'x', due: NOW }), await putOf({ id: 'y', due: NOW })]
        expect(r.reminders.write(writeBody({ put: puts }, epoch)).status).toBe(200)
        expect(r.reminders.write(writeBody({ gone: ['y'] }, epoch)).status).toBe(200)
        await r.tick()
        expect(r.asked).toHaveLength(0)
        // Something overdue and another holder: the next look comes soon.
        expect(r.armed().ms).toBeLessThanOrEqual(10_000)

        mono.value += 3 * MINUTE
        r.lease.tick()
        expect(r.lease.state()).toBe('holder')
        await r.tick()
        expect(r.asked.map((notice) => notice.tag)).toEqual(['rem:x:2026-12-28T15:00:1000'])
    })

    test('without the list no lock file appears', async () => {
        const mono = { value: 0 }
        const r = rig({ realLease: { mono } })
        r.reminders.start()
        r.armed().fire()
        await r.settle()
        expect(r.lease.state()).toBe('idle')
        expect(nodeFs.existsSync(join(r.dir, '__schedule.lock'))).toBe(false)
    })
})
