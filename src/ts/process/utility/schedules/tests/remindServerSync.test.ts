// @vitest-environment happy-dom
/**
 * The start pass and the deletes told later. REAL: both modules, the request transport, the Node arm store and, behind a
 * route-shaped fetch, the server's push and reminder modules over a temporary save folder. Items come from `buildRemindItem`
 * through the list, server entries from a put the page's own code built. FAKE: the page kind, the baseline stamp, the zone,
 * the tree-replaced mark, the restore seal, `localStorage` and Web Locks.
 */
import { createRequire } from 'node:module'
import * as nodeFs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { FakeLockManagerCore, FakeTabLockManagerView } from '../../../../storage/tests/fakeWebLocks'
import { FakeStorage, utc } from './remindFixtures'

const rig = vi.hoisted(() => ({
    sealed: false, replaced: false, stamp: 'stamp-1', known: true, zone: 'UTC', db: {} as { utilitySchedules?: unknown },
}))

vi.mock('src/ts/platform', () => ({ isNodeServer: true, isTauri: false, isMobile: false, isIOS: () => false }))
vi.mock('src/ts/storage/store2/baselineStamp', () => ({
    currentBaselineStamp: () => (rig.known ? { known: true, stamp: rig.stamp } : { known: false }),
}))
vi.mock('src/ts/storage/store2/saveLoop', () => ({ isSaveLoopTreeReplaced: () => rig.replaced }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStoreKind: async () => 'node', getAppStore: async () => null }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { get db() { return rig.db } }, selIdState: { selId: -1 } }))
vi.mock('src/ts/android/remindHost', () => ({ subscribeRemindNative: () => () => { } }))
vi.mock('../scheduleState', async (importOriginal) => ({
    ...await importOriginal<typeof import('../scheduleState')>(),
    scheduleStateSealed: () => rig.sealed,
}))
vi.mock('../remindRuntime', async (importOriginal) => ({
    ...await importOriginal<typeof import('../remindRuntime')>(),
    localZone: () => rig.zone,
}))

import type { JsonObject } from 'src/ts/storage/blockFrame'
import { writePushMark } from 'src/ts/push/pushMark'
import { setNodeRunnerTransportForTests } from '../nodeRunnerTransport'
import { remindArmHash } from '../remindArm'
import { writeNodeArm } from '../remindArmsLocal'
import { readRememberedGone, rememberRemindGone, resetRemindServerForTests, type ServerItem } from '../remindServer'
import { planRemindPass, remindPutOf, resetRemindSyncForTests, runRemindPass, serverReaches, tellLater, type RemindPassInput } from '../remindServerSync'
import { buildRemindItem } from '../remindRule'
import { makeArm } from '../scheduleArmHash'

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

const NOW = utc('2026-12-28T12:00:00Z')
const KEY = 'a'.repeat(64)

let dir: string
let push: Push
let server: Server
let memory: FakeStorage
let down: boolean
/** The bodies of the writes, in order. */
let writes: { gone: string[], drop: { id: string }[], put: { id: string, rev: number, due: number, text: string }[] }[]
let reads: number

async function routeFetch(path: string, init: RequestInit): Promise<Response> {
    if (down) {
        throw new TypeError('offline')
    }
    let answer: Answer
    if (init.method === 'GET') {
        reads += 1
        answer = server.list()
    } else {
        const body = JSON.parse(String(init.body)) as (typeof writes)[number]
        writes.push(body)
        answer = path.endsWith('/clear') ? server.clear() : server.write(body)
    }
    return { status: answer.status, text: async () => JSON.stringify(answer.body) } as unknown as Response
}

function addDevice(reminders = true): void {
    const browser = createBrowser()
    expect(push.add({
        key: push.publicKey().body.publicKey, endpoint: 'https://push.test/send/1', p256dh: browser.p256dh, auth: browser.authText,
        name: 'phone', texts: { waiting: 'w', blocked: 'b' }, reminders,
    }, KEY).status).toBe(200)
}

function remind(id: string, options: { made?: number, date?: string, zone?: string, text?: string, conversationId?: string } = {}): JsonObject {
    return buildRemindItem({
        id, conversationId: options.conversationId ?? 'conv-1', date: options.date ?? '2026-12-28', h: 15, m: 0,
        zone: options.zone ?? 'UTC', text: options.text ?? `text ${id}`, now: options.made ?? 1000,
    })
}

const list = (...items: JsonObject[]) => { rig.db = { utilitySchedules: items } }

async function confirmHere(raw: JsonObject): Promise<void> {
    const hash = await remindArmHash(raw)
    expect((await writeNodeArm(String(raw.id), makeArm(hash as string, NOW))).ok).toBe(true)
}

/** Stores the server's entry for `raw` as a page of the baseline `base` would, then forgets the request. */
async function serverHas(raw: JsonObject, zone = 'UTC', base = 'stamp-1'): Promise<void> {
    const put = remindPutOf(raw, await remindArmHash(raw), zone)
    const doc = server.list().body as { epoch: string }
    expect(server.write({ epoch: doc.epoch, base, put: [put] }).status).toBe(200)
}

const file = () => join(dir, '__push-reminders.json')
const entries = (): Record<string, ServerItem> => Object.fromEntries(
    (JSON.parse(nodeFs.readFileSync(file(), 'utf8')) as { items: ServerItem[] }).items.map((item) => [item.id, item]))
const puts = () => writes.flatMap((body) => body.put.map((put) => put.id))
const drops = () => writes.flatMap((body) => body.drop.map((drop) => drop.id))

function installLocks(value: unknown): void {
    Object.defineProperty(globalThis.navigator, 'locks', { value, configurable: true, writable: true })
}

/** A browser with push on and a device with reminders on at the server. */
function pushOn(): void {
    writePushMark({ id: 'd', key: 'k' })
    addDevice()
}

beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    vi.setSystemTime(NOW)
    dir = nodeFs.mkdtempSync(join(tmpdir(), 'risu-remind-pass-'))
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
    installLocks(new FakeTabLockManagerView(new FakeLockManagerCore(), 'A'))
    vi.stubGlobal('__NODE__', true)
    Object.assign(rig, { sealed: false, replaced: false, stamp: 'stamp-1', known: true, zone: 'UTC', db: {} })
    down = false
    writes = []
    reads = 0
    resetRemindServerForTests()
    resetRemindSyncForTests()
    setNodeRunnerTransportForTests({ fetch: routeFetch, authHeader: async () => 'auth', sleep: async () => { } })
    vi.spyOn(console, 'error').mockImplementation(() => { })
    await import('src/ts/storage/store/appStore')
})

afterEach(() => {
    resetRemindSyncForTests()
    vi.useRealTimers()
    vi.unstubAllGlobals()
    setNodeRunnerTransportForTests(null)
    installLocks(undefined)
    vi.restoreAllMocks()
    nodeFs.rmSync(dir, { recursive: true, force: true })
})

describe('the put the page builds', () => {
    test('text is cut to 500 code points and an entry the server would refuse is none', async () => {
        const long = remind('a', { text: '\u{1F35E}'.repeat(600) })
        const put = remindPutOf(long, await remindArmHash(long), 'UTC')
        expect(Array.from(put?.text ?? '')).toHaveLength(500)
        expect(put).toMatchObject({ id: 'a', rev: 1000, slot: '2026-12-28T15:00', due: utc('2026-12-28T15:00:00Z') })
        expect(remindPutOf(remind('i'.repeat(201)), 'h', 'UTC')).toBeNull()
        expect(remindPutOf(remind('a', { conversationId: 'c'.repeat(201) }), 'h', 'UTC')).toBeNull()
        expect(remindPutOf(remind('a'), null, 'UTC')).toBeNull()
    })
})

describe('the plan of a pass', () => {
    const put = { id: 'mine', rev: 1, hash: 'h', due: NOW + 1000, slot: '2026-12-28T15:00', text: 't', conversationId: 'c' }
    const input = (more: Partial<RemindPassInput> = {}): RemindPassInput => ({
        now: NOW, pageStart: true, pushHere: true, stamp: { known: true, stamp: 'stamp-1' },
        view: {
            kind: 'ok', base: 'stamp-1', devices: [{ id: 'd', name: 'phone', reminders: false }],
            items: [{ id: 'old', base: 'stamp-0', state: 'waiting', at: 1, rev: 7 }],
        },
        items: [{ put, confirmedHere: true }],
        remembered: [{ id: 'deleted', base: 'stamp-1' }, { id: 'before', base: 'stamp-0' }],
        ...more,
    })

    test('it names what to tell, to forget, to drop and to put, also to devices with reminders off', () => {
        expect(planRemindPass(input())).toEqual({
            gone: ['deleted'], forget: [{ id: 'before', base: 'stamp-0' }], drop: [{ id: 'old', rev: 7 }], put: [put],
        })
    })

    test('an unknown baseline plans nothing, and a list that cannot be read only the kept deletes', () => {
        expect(planRemindPass(input({ stamp: { known: false } }))).toEqual({ gone: [], forget: [], drop: [], put: [] })
        expect(planRemindPass(input({ items: null }))).toEqual({ gone: ['deleted'], forget: [{ id: 'before', base: 'stamp-0' }], drop: [], put: [] })
    })
})

describe('T23. the pass uploads only what is confirmed', () => {
    test('a reminder this browser confirmed goes up with push on here; an imported one never', async () => {
        pushOn()
        const mine = remind('mine')
        list(mine, remind('imported'))
        await confirmHere(mine)

        await runRemindPass()

        expect(puts()).toEqual(['mine'])
        expect(Object.keys(entries())).toEqual(['mine'])
    })

    test('a confirmation of another version, or of another baseline, is none', async () => {
        pushOn()
        const edited = remind('edited')
        await confirmHere(edited)
        const old = remind('old')
        await confirmHere(old)
        list({ ...edited, text: 'changed since' })
        await runRemindPass()
        expect(puts()).toEqual([])

        list(old)
        rig.stamp = 'stamp-2'
        await runRemindPass()
        expect(puts()).toEqual([])
    })

    test.each([
        ['push off here', () => { addDevice() }],
        ['no device anywhere', () => { writePushMark({ id: 'd', key: 'k' }) }],
    ])('nothing is put with %s', async (_name, arrange) => {
        arrange()
        const mine = remind('mine')
        list(mine)
        await confirmHere(mine)

        await runRemindPass({ pageStart: true })

        expect(writes).toEqual([])
    })

    test('a reminder that is due is not put', async () => {
        pushOn()
        const past = remind('past', { date: '2026-12-27' })
        list(past)
        await confirmHere(past)
        await runRemindPass()
        expect(puts()).toEqual([])
    })

    test('a newer version confirmed here replaces the server\'s older one', async () => {
        pushOn()
        await serverHas(remind('a', { text: 'old text' }))
        const newer = { ...remind('a'), updatedAt: 2000 }
        list(newer)
        await confirmHere(newer)
        await runRemindPass()
        expect(entries().a).toMatchObject({ rev: 2000 })
    })

    test('a long id is left out and the others go up', async () => {
        pushOn()
        const good = remind('good')
        const odd = remind('i'.repeat(201))
        list(odd, good)
        await confirmHere(odd)
        await confirmHere(good)
        await runRemindPass()
        expect(puts()).toEqual(['good'])
        expect(Object.keys(entries())).toEqual(['good'])
    })
})

describe('T24. the pass removes no entry of the same baseline', () => {
    test('not confirmed here, older or newer than the item, or not in the list for any time', async () => {
        pushOn()
        await serverHas(remind('unconfirmed'))
        await serverHas(remind('older'))
        await serverHas({ ...remind('newer'), updatedAt: 9000 })
        await serverHas(remind('unlisted'))
        list(remind('unconfirmed'), { ...remind('older'), updatedAt: 5000 }, remind('newer'))
        vi.setSystemTime(NOW + 100 * 24 * 3_600_000)

        await runRemindPass({ pageStart: true })

        expect(writes).toEqual([])
        expect(Object.keys(entries()).sort()).toEqual(['newer', 'older', 'unconfirmed', 'unlisted'])
    })
})

describe('T25. the due time follows the page\'s clock', () => {
    test('a server-confirmed item gets the new due time, also on a page without a browser store', async () => {
        await serverHas(remind('a'), 'UTC')
        list(remind('a'))
        installLocks(undefined)
        rig.zone = 'Europe/Berlin'

        await runRemindPass()

        expect(puts()).toEqual(['a'])
        expect(entries().a.due).toBe(utc('2026-12-28T14:00:00Z'))
        writes = []
        await runRemindPass()
        expect(writes).toEqual([])
    })
})

describe('T26. entries of replaced data', () => {
    async function seeded(): Promise<void> {
        await serverHas(remind('old'), 'UTC', 'stamp-0')
        const epoch = (server.list().body as { epoch: string }).epoch
        server.write({ epoch, base: 'stamp-0', gone: ['deleted'] })
        await serverHas(remind('now'))
    }

    test('a page start drops them, a gone one too; a later pass does not', async () => {
        await seeded()

        await runRemindPass()
        expect(writes).toEqual([])

        await runRemindPass({ pageStart: true })
        expect(drops()).toEqual(['old', 'deleted'])
        expect(Object.keys(entries())).toEqual(['now'])
    })

    test.each([
        ['an unknown baseline', () => { rig.known = false }],
        ['a list that is not an array', () => { rig.db = { utilitySchedules: { not: 'a list' } } }],
        ['a replaced tree', () => { rig.replaced = true }],
        ['a restore under way', () => { rig.sealed = true }],
    ])('%s: no put and no drop', async (_name, arrange) => {
        await seeded()
        pushOn()
        const mine = remind('mine')
        list(mine)
        await confirmHere(mine)
        arrange()

        await runRemindPass({ pageStart: true })

        expect(writes).toEqual([])
        expect(Object.keys(entries()).sort()).toEqual(['deleted', 'now', 'old'])
    })

    test('a page that is no Node page asks nothing', async () => {
        vi.stubGlobal('__NODE__', false)
        await runRemindPass({ pageStart: true })
        await tellLater()
        expect(reads).toBe(0)
    })
})

describe('T52. a delete the server was not told', () => {
    test('in one pass the delete goes first and the deleted item is not put again', async () => {
        pushOn()
        const deleted = remind('deleted')
        const kept = remind('kept')
        await serverHas(remind('deleted', { made: 500 }))
        list(deleted, kept)
        await confirmHere(deleted)
        await confirmHere(kept)
        rememberRemindGone(['deleted'])

        await runRemindPass({ pageStart: true })

        expect(writes).toHaveLength(1)
        expect(writes[0].gone).toEqual(['deleted'])
        expect(puts()).toEqual(['kept'])
        expect(entries().deleted.state).toBe('gone')
    })

    test('a delete of an entry from another baseline keeps its gone mark against the drop of the same pass', async () => {
        await serverHas(remind('a'), 'UTC', 'stamp-0')
        addDevice()
        const epoch = (server.list().body as { epoch: string }).epoch
        server.write({ epoch, base: 'stamp-0', gone: ['a'] })
        rememberRemindGone(['a'])

        await runRemindPass({ pageStart: true })

        expect(entries().a).toMatchObject({ state: 'gone', base: 'stamp-1' })
    })

    test('it stays while the server does not answer, and is told a minute later', async () => {
        await serverHas(remind('a'))
        rememberRemindGone(['a'])
        down = true

        await tellLater()
        expect(readRememberedGone()).toHaveLength(1)

        down = false
        await vi.advanceTimersByTimeAsync(60_000)
        await vi.waitFor(() => expect(readRememberedGone()).toEqual([]))
        expect(entries().a.state).toBe('gone')
        reads = 0
        await vi.advanceTimersByTimeAsync(180_000)
        expect(reads).toBe(0)
    })

    test('a write the server refuses keeps it', async () => {
        await serverHas(remind('a'))
        rememberRemindGone(['a'])
        const write = server.write
        server.write = () => ({ status: 500, body: { code: 'push-reminders-write-failed' } })
        await tellLater()
        expect(readRememberedGone()).toHaveLength(1)
        server.write = write
    })

    test('under another baseline it is removed unsent', async () => {
        await serverHas(remind('a'))
        rememberRemindGone(['a'])
        rig.stamp = 'stamp-2'

        await tellLater()

        expect(writes).toEqual([])
        expect(readRememberedGone()).toEqual([])
    })

    test('with no device and no entry there is nothing to tell, and the server gets no file', async () => {
        rememberRemindGone(['a'])

        await tellLater()

        expect(writes).toEqual([])
        expect(readRememberedGone()).toEqual([])
        expect(nodeFs.existsSync(file())).toBe(false)
    })

    test('more than one write when there are many, each delete dropped as it is told', async () => {
        addDevice()
        const ids = Array.from({ length: 120 }, (_, n) => `id-${n}`)
        rememberRemindGone(ids)

        await tellLater()

        expect(writes.map((body) => body.gone.length)).toEqual([50, 50, 20])
        expect(readRememberedGone()).toEqual([])
        expect(Object.keys(entries())).toHaveLength(120)
    })
})

describe('whether a reminder would reach a device', () => {
    test('a device with its switch on, in the last readable answer', async () => {
        expect(serverReaches()).toBe(false)
        addDevice(false)
        await runRemindPass()
        expect(serverReaches()).toBe(false)
        addDevice(true)
        await runRemindPass()
        expect(serverReaches()).toBe(true)
        down = true
        await runRemindPass()
        expect(serverReaches()).toBe(true)
    })
})

// Last: the reload leaves new module instances behind for any dynamic import after it.
describe('T52. a kept delete after a reload', () => {
    test('it survives a reload, works without Web Locks and is told in the write of the next puts, before them', async () => {
        await serverHas(remind('deleted'))
        rememberRemindGone(['deleted'])
        vi.resetModules()
        const reloaded = await import('../remindServerSync')
        const transport = await import('../nodeRunnerTransport')
        transport.setNodeRunnerTransportForTests({ fetch: routeFetch, authHeader: async () => 'auth', sleep: async () => { } })
        installLocks(undefined)
        addDevice()

        await reloaded.tellLater()

        expect(entries().deleted.state).toBe('gone')
        expect(readRememberedGone()).toEqual([])
        reloaded.resetRemindSyncForTests()
        transport.setNodeRunnerTransportForTests(null)
    })
})
