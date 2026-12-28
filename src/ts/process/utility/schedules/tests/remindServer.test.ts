// @vitest-environment happy-dom
/**
 * The Node page's view of the server's reminders. REAL: the module, the request transport and, behind a route-shaped fetch,
 * the server's push and reminder modules over a temporary save folder. Reminder entries come from `buildRemindItem` and
 * `remindArmHash`. FAKE: the page kind, the baseline stamp, the restore seal and the browser's `localStorage`.
 */
import { createRequire } from 'node:module'
import * as nodeFs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { FakeStorage } from './remindFixtures'

const rig = vi.hoisted(() => ({ sealed: false, stamp: 'stamp-1' as string | null, known: true }))

vi.mock('src/ts/storage/store2/baselineStamp', () => ({
    currentBaselineStamp: () => (rig.known ? { known: true, stamp: rig.stamp } : { known: false }),
}))
vi.mock('../scheduleState', async (importOriginal) => ({
    ...await importOriginal<typeof import('../scheduleState')>(),
    scheduleStateSealed: () => rig.sealed,
}))

import { setNodeRunnerTransportForTests } from '../nodeRunnerTransport'
import { remindArmHash } from '../remindArm'
import { buildRemindItem, readRemindFields } from '../remindRule'
import {
    clearServerReminders, forgetRememberedGone, lastServerView, putServerReminder, readRememberedGone, readServerReminders,
    rememberRemindGone, resetRemindServerForTests, sendServerGone, serverConfirms, serverEntry, serverPart, serverStanding,
    writeServerReminders, type ReadableView, type RemindPut, type ServerItem, type ServerView,
} from '../remindServer'

type Answer = { status: number, body: Record<string, unknown> }
type Server = { list(): Answer, write(body: unknown): Answer, clear(): Answer }
type Push = { add(body: unknown, keyHash: string): Answer, publicKey(): Answer }

const requireCjs = createRequire(import.meta.url)
const SERVER_DIR = '../../../../../../server/node'
const { createPush } = requireCjs(`${SERVER_DIR}/push.cjs`) as { createPush(options: Record<string, unknown>): Push }
const { createPushReminders } = requireCjs(`${SERVER_DIR}/pushReminders.cjs`) as {
    createPushReminders(options: Record<string, unknown>): Server
}
const { createBrowser } = requireCjs('../../../../storage/tests/nodePushFake.cjs') as { createBrowser(): { p256dh: string, authText: string } }

const NOW = Date.parse('2026-12-28T12:00:00Z')
const HOUR = 3_600_000
const KEY = 'a'.repeat(64)

let dir: string
let push: Push
let server: Server
let memory: FakeStorage
/** `real` passes to the server modules; the others stand for what a transport or a server can answer instead. */
let mode: 'real' | 'hang' | 'offline' | 'no-route' | 'error'
const requests: { method: string, path: string, body: Record<string, unknown> | null }[] = []

async function routeFetch(path: string, init: RequestInit): Promise<Response> {
    const body = typeof init.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : null
    requests.push({ method: init.method ?? 'GET', path, body })
    if (mode === 'hang') {
        return new Promise<Response>(() => { })
    }
    if (mode === 'offline') {
        throw new TypeError('offline')
    }
    const answer = mode === 'no-route' ? { status: 404, body: {} }
        : mode === 'error' ? { status: 500, body: { code: 'push-io' } }
            : init.method === 'GET' ? server.list() : path.endsWith('/clear') ? server.clear() : server.write(body)
    return { status: answer.status, text: async () => JSON.stringify(answer.body) } as unknown as Response
}

function addDevice(reminders = true): void {
    const browser = createBrowser()
    const reply = push.add({
        key: push.publicKey().body.publicKey, endpoint: 'https://push.test/send/1', p256dh: browser.p256dh, auth: browser.authText,
        name: 'Chrome, Android', texts: { waiting: 'w', blocked: 'b' }, reminders,
    }, KEY)
    expect(reply.status).toBe(200)
}

/** A put as the page builds it. */
async function putOf(id: string, updatedAt = 1000, text = 'Bread'): Promise<RemindPut> {
    const raw = buildRemindItem({ id, conversationId: 'conv-1', date: '2026-12-28', h: 15, m: 0, zone: 'UTC', text, now: updatedAt })
    const fields = readRemindFields(raw)
    const hash = await remindArmHash(raw)
    if (fields === null || hash === null) {
        throw new Error('not readable')
    }
    return { id, rev: updatedAt, hash, due: NOW + 3 * HOUR, slot: fields.slot, text, conversationId: 'conv-1' }
}

const file = () => join(dir, '__push-reminders.json')
const stored = () => JSON.parse(nodeFs.readFileSync(file(), 'utf8')) as { epoch: string, items: ServerItem[] }

beforeEach(() => {
    dir = nodeFs.mkdtempSync(join(tmpdir(), 'risu-remind-page-'))
    push = createPush({
        fs: nodeFs, saveDir: dir, requestChecked: async () => { throw new Error('no network') },
        isKnownKey: (hash: string) => hash === KEY, log: () => { }, wallNow: () => NOW,
        timers: { setTimeout: () => ({ unref() { } }) },
    })
    server = createPushReminders({
        fs: nodeFs, saveDir: dir, push, lease: { ensure: () => undefined, isHolder: () => false }, log: () => { },
        wallNow: () => NOW, timers: { setTimeout: () => 1, clearTimeout: () => { } },
    })
    memory = new FakeStorage()
    Object.defineProperty(globalThis, 'localStorage', { value: memory, configurable: true, writable: true })
    vi.stubGlobal('__NODE__', true)
    Object.assign(rig, { sealed: false, stamp: 'stamp-1', known: true })
    mode = 'real'
    requests.length = 0
    resetRemindServerForTests()
    setNodeRunnerTransportForTests({ fetch: routeFetch, authHeader: async () => 'auth', sleep: async () => { } })
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    setNodeRunnerTransportForTests(null)
    vi.restoreAllMocks()
    nodeFs.rmSync(dir, { recursive: true, force: true })
})

describe('reading the server', () => {
    test('a page that is no Node page asks nothing', async () => {
        vi.stubGlobal('__NODE__', false)
        expect(await readServerReminders()).toEqual({ kind: 'none' })
        expect(await writeServerReminders({ gone: ['x'] })).toEqual({ ok: false, reason: 'unavailable' })
        expect(await clearServerReminders()).toEqual({ ok: true })
        expect(requests).toEqual([])
    })

    test('callers share one request and its answer is reused for 10 seconds; a press asks anew', async () => {
        vi.useFakeTimers({ toFake: ['Date'] })
        await Promise.all([readServerReminders(), readServerReminders()])
        expect(requests).toHaveLength(1)
        vi.setSystemTime(Date.now() + 9_000)
        await readServerReminders()
        expect(requests).toHaveLength(1)
        await readServerReminders({ fresh: true })
        expect(requests).toHaveLength(2)
        vi.setSystemTime(Date.now() + 10_000)
        await readServerReminders()
        expect(requests).toHaveLength(3)
    })

    test('a server that does not answer is failed after 5 seconds for every caller', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
        mode = 'hang'
        const seen: ServerView[] = []
        void readServerReminders().then((view) => seen.push(view))
        await vi.advanceTimersByTimeAsync(2_000)
        void readServerReminders().then((view) => seen.push(view))
        await vi.advanceTimersByTimeAsync(3_000)
        expect(seen).toEqual([{ kind: 'failed', last: null }, { kind: 'failed', last: null }])
    })

    test('a server without the route is none, and a later failure counts it as saying nothing', async () => {
        mode = 'no-route'
        expect(await readServerReminders({ fresh: true })).toEqual({ kind: 'none' })
        mode = 'offline'
        const view = await readServerReminders({ fresh: true })
        expect(serverPart(view, 'x')).toBe('no')
    })

    test('a failed read keeps the last readable answer', async () => {
        addDevice()
        const good = await readServerReminders()
        mode = 'error'
        expect(await readServerReminders({ fresh: true })).toEqual({ kind: 'failed', last: good })
        expect(lastServerView()).toEqual(good)
    })

    test('an answer to an earlier request never replaces the view of a later one', async () => {
        let release: () => void = () => { }
        const gate = new Promise<void>((resolve) => { release = resolve })
        setNodeRunnerTransportForTests({
            authHeader: async () => 'auth',
            fetch: async (path, init) => {
                const response = await routeFetch(path, init)
                if (requests.length === 1) {
                    await gate
                }
                return response
            },
        })
        const first = readServerReminders({ fresh: true })
        await vi.waitFor(() => expect(requests).toHaveLength(1))
        addDevice()
        await readServerReminders({ fresh: true })
        release()
        await first
        expect(lastServerView()).toMatchObject({ kind: 'ok', devices: [{ name: 'Chrome, Android' }] })
    })

    test('an unknown baseline: a view with a device counts as failed, an empty one counts, and nothing is written', async () => {
        rig.known = false
        expect(await readServerReminders({ fresh: true })).toMatchObject({ kind: 'ok', devices: [], items: [] })
        addDevice()
        expect((await readServerReminders({ fresh: true })).kind).toBe('failed')
        requests.length = 0
        expect(await writeServerReminders({ gone: ['x'] })).toEqual({ ok: false, reason: 'failed' })
        expect(requests).toEqual([])
    })
})

describe('writing', () => {
    test('a put carries the epoch and the baseline, and one entry the server would refuse does not stop the others', async () => {
        const good = await putOf('a')
        const written = await writeServerReminders({ put: [{ ...await putOf('b'), id: 'x'.repeat(201) }, good] })
        expect(written).toMatchObject({ ok: true, refused: [] })
        expect(requests.at(-1)?.body).toMatchObject({ epoch: '', base: 'stamp-1' })
        expect(stored().items.map((item) => item.id)).toEqual(['a'])
        expect(await putServerReminder({ ...good, conversationId: 'c'.repeat(201) })).toEqual({ ok: false, reason: 'failed' })
    })

    test('a baseline no restore stamped is sent as null', async () => {
        rig.stamp = null
        expect(await putServerReminder(await putOf('a'))).toEqual({ ok: true })
        expect(requests.at(-1)?.body).toHaveProperty('base', null)
    })

    test('the server refuses a deleted and an older version', async () => {
        await putServerReminder(await putOf('a', 2000))
        expect(await putServerReminder(await putOf('a', 1000))).toEqual({ ok: false, reason: 'older' })
        expect(await sendServerGone(['a'])).toBe(true)
        expect(await putServerReminder(await putOf('a', 3000))).toEqual({ ok: false, reason: 'gone' })
        expect(await sendServerGone([])).toBe(true)
        mode = 'error'
        expect(await sendServerGone(['a'])).toBe(false)
    })

    test('nothing is sent while a restore holds the seal', async () => {
        rig.sealed = true
        expect(await writeServerReminders({ gone: ['a'] })).toEqual({ ok: false, reason: 'sealed' })
        expect(requests).toEqual([])
    })
})

describe('T22. the epoch', () => {
    test('a page of the first epoch is refused after a clear and never takes the new one', async () => {
        await putServerReminder(await putOf('a'))
        await readServerReminders({ fresh: true })
        expect(server.clear().status).toBe(200)
        const epoch = stored().epoch

        expect((await readServerReminders({ fresh: true })).kind).toBe('replaced')
        expect((await readServerReminders({ fresh: true })).kind).toBe('replaced')
        requests.length = 0
        expect(await putServerReminder(await putOf('a', 2000))).toEqual({ ok: false, reason: 'replaced' })
        expect(requests).toEqual([])
        expect(stored()).toMatchObject({ epoch, items: [] })
    })

    test('a write the server refuses for its epoch makes the page replaced', async () => {
        await putServerReminder(await putOf('a'))
        server.clear()
        expect(await putServerReminder(await putOf('a', 2000))).toEqual({ ok: false, reason: 'replaced' })
        expect((await readServerReminders()).kind).toBe('replaced')
    })

    test('the page that clears takes the new epoch from its own clear', async () => {
        await putServerReminder(await putOf('a'))
        rig.sealed = true
        expect(await clearServerReminders()).toEqual({ ok: true })
        rig.sealed = false
        expect(await putServerReminder(await putOf('b'))).toEqual({ ok: true })
        expect(stored().items.map((item) => item.id)).toEqual(['b'])
        expect((await readServerReminders({ fresh: true })).kind).toBe('ok')
    })

    test('an unreadable answer has no epoch to compare', async () => {
        await putServerReminder(await putOf('a'))
        server.clear()
        resetRemindServerForTests()
        const good = nodeFs.readFileSync(file())
        await readServerReminders({ fresh: true })
        nodeFs.writeFileSync(file(), '{')
        expect((await readServerReminders({ fresh: true })).kind).toBe('unreadable')
        nodeFs.writeFileSync(file(), good)
        expect((await readServerReminders({ fresh: true })).kind).toBe('ok')
    })
})

describe('what an entry means', () => {
    const item = { id: 'a', updatedAt: 1000 }
    const HASH = 'h'
    const entry = (more: Partial<ServerItem> = {}): ServerItem => ({ id: 'a', base: 'stamp-1', state: 'waiting', at: 1, rev: 1000, hash: HASH, due: 5, ...more })
    const ok = (items: ServerItem[], devices = 0): ReadableView => ({
        kind: 'ok', base: 'stamp-1', items, devices: Array.from({ length: devices }, (_, n) => ({ id: `${n}`, name: 'd', reminders: true })),
    })
    const failed = (last: ReadableView | null): ServerView => ({ kind: 'failed', last })

    test.each([
        ['no entry', ok([]), 'none'],
        ['another base', ok([entry({ base: 'stamp-0' })]), 'none'],
        ['an older version', ok([entry({ rev: 999 })]), 'none'],
        ['a newer version', ok([entry({ rev: 1001 })]), 'changed'],
        ['the same version, another definition', ok([entry({ hash: 'other' })]), 'changed'],
        ['a deleted one', ok([{ id: 'a', base: 'stamp-1', state: 'gone', at: 1 }]), 'deleted'],
        ['waiting', ok([entry()]), 'waiting'],
        ['sent', ok([entry({ state: 'sent' })]), 'sent'],
        ['missed', ok([entry({ state: 'missed', reason: 'off' })]), 'missed'],
    ] as const)('%s is %s, and after a failed read only what waiting cannot undo stays', (_name, view, standing) => {
        expect(serverStanding(view, item, HASH)).toBe(standing)
        const kept = standing === 'none' || standing === 'waiting' ? 'unknown' : standing
        expect(serverStanding(failed(view), item, HASH)).toBe(kept)
    })

    test('the other views', () => {
        expect(serverStanding(failed(null), item, HASH)).toBe('unknown')
        expect(serverStanding({ kind: 'replaced', last: ok([entry()]) }, item, HASH)).toBe('replaced')
        expect(serverStanding({ kind: 'none' }, item, HASH)).toBe('none')
        expect(serverStanding({ kind: 'unreadable', devices: [] }, item, HASH)).toBe('none')
    })

    test.each<[string, ServerView, 'no' | 'yes' | 'down']>([
        ['not a Node page', { kind: 'none' }, 'no'],
        ['no device and no entry', ok([]), 'no'],
        ['a device', ok([], 1), 'yes'],
        ['an entry', ok([entry()]), 'yes'],
        ['an unreadable file', { kind: 'unreadable', devices: [] }, 'no'],
        ['failed after nothing', failed(ok([])), 'no'],
        ['failed after a device', failed(ok([], 1)), 'down'],
        ['failed with no answer yet', failed(null), 'down'],
        ['replaced', { kind: 'replaced', last: ok([]) }, 'down'],
    ])('%s: a press involves the server: %s', (_name, view, part) => {
        expect(serverPart(view, 'a')).toBe(part)
    })

    test('the server confirms any version of this baseline, not a deleted one, and only in an answer just read', () => {
        expect(serverConfirms(ok([entry({ state: 'missed', rev: 5 })]), 'a')).toBe(true)
        expect(serverConfirms(ok([entry({ base: 'stamp-0' })]), 'a')).toBe(false)
        expect(serverConfirms(ok([{ id: 'a', base: 'stamp-1', state: 'gone', at: 1 }]), 'a')).toBe(false)
        expect(serverConfirms(failed(ok([entry()])), 'a')).toBe(false)
        expect(serverEntry(failed(ok([entry()])), 'a')).toEqual(entry())
        expect(serverEntry(ok([entry({ base: 'stamp-0' })]), 'a')).toBeNull()
    })
})

describe('the kept deletes', () => {
    test('one key per id with the baseline; a key another write changed is not dropped', () => {
        rememberRemindGone(['a', 'b'])
        expect(memory.getItem('risutanium.remind.gone.v1:a')).toBe('"stamp-1"')
        const read = readRememberedGone()
        expect(read).toEqual([{ id: 'a', base: 'stamp-1' }, { id: 'b', base: 'stamp-1' }])
        rig.stamp = null
        rememberRemindGone(['b'])
        forgetRememberedGone(read)
        expect(readRememberedGone()).toEqual([{ id: 'b', base: null }])
    })

    test('nothing is kept under an unknown baseline', () => {
        rig.known = false
        rememberRemindGone(['a'])
        expect(readRememberedGone()).toEqual([])
    })

    test('a browser that refuses to keep them does not throw', () => {
        memory.failSet = new Error('quota')
        expect(() => rememberRemindGone(['a'])).not.toThrow()
    })
})
