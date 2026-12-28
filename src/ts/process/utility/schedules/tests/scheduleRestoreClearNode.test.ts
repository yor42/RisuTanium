// @vitest-environment happy-dom
/**
 * R-T5r: the restore step composed with the Node arm store, over the real clear of both stores. On a Node page the state clear
 * goes to the server's schedule file, here the real server modules behind a route-shaped transport. The mutants "a Node failure
 * keeps the seal", "a Node failure answers ok:true", "the Node clear runs before the state clear" and "the Node clear empties
 * the ledger or the switch" turn these red.
 *
 * The reminders the server sends are cleared over the real reminder module behind the runner transport. The mutant "the server
 * clear is skipped without a schedule file" turns T20 red.
 */
import { createRequire } from 'node:module'
import * as nodeFs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createMemoryByteStore, type MemoryByteStore } from '../../../files/tests/memoryByteStore'
import { FakeLockManagerCore, FakeTabLockManagerView } from '../../../../storage/tests/fakeWebLocks'
import {
    cleanupTempDirs, createStateRig, readStateText, stateModule, writeStateDoc, type StateRig,
} from '../../../../storage/tests/scheduleTestHarness'

const rig = vi.hoisted(() => ({ kind: 'node' as 'node' | 'tauri', store: null as unknown }))

vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return {
        AppStoreUnavailableError,
        getAppStore: async () => rig.store,
        getAppStoreKind: async () => rig.kind,
    }
})
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: {} },
        selectedCharID: writable(-1),
        selIdState: { selId: -1 },
        alertStore: writable({ type: 'none', msg: '' }),
        MobileGUI: writable(false),
        loadedStore: writable(false),
    } as unknown as typeof import('src/ts/stores.svelte')
})

import { setNodeRunnerTransportForTests } from '../nodeRunnerTransport'
import { REMIND_NODE_KEY, REMIND_NODE_LOCK } from '../remindArmsLocal'
import { disarmSchedulesForRestore } from '../scheduleRestoreClear'
import { SCHEDULE_STATE_KEY, resetScheduleStateForTests, scheduleStateSealed } from '../scheduleState'
import { resetNodeScheduleForTests, setNodeScheduleTransportForTests } from '../scheduleStateNode'

class FakeStorage {
    private map = new Map<string, string>()
    sets: string[] = []
    get length(): number {
        return this.map.size
    }
    key(index: number): string | null {
        return [...this.map.keys()][index] ?? null
    }
    getItem(key: string): string | null {
        return this.map.get(key) ?? null
    }
    setItem(key: string, value: string): void {
        this.sets.push(key)
        this.map.set(key, value)
    }
    removeItem(key: string): void {
        this.map.delete(key)
    }
    clear(): void {
        this.map.clear()
    }
}

const NODE_STORE = {
    v: 1,
    arms: { a: { hv: 1, hash: 'h', at: 1, stamp: null } },
    ledger: { a: { slot: '2030-01-01T09:00', state: 'notified', at: 2, rev: 1 } },
    remind: { notify: false },
    future: { y: [1] },
}

let memory: FakeStorage
let state: MemoryByteStore
let server: StateRig
/** What the transport does with a PUT: pass it to the real server module, or answer as a server held by another process. */
let putMode: 'real' | 'locked'
const puts: unknown[] = []

function answer(status: number, body: unknown): Response {
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

/** A route-shaped fetch over the real server state module: what `server.cjs` does with these two routes, without a socket. */
async function routeFetch(url: string, init: RequestInit): Promise<Response> {
    const target = new URL(url, 'http://page.invalid')
    if (target.pathname === '/api/caps') {
        return answer(200, { scheduleState: 1 })
    }
    if (init.method === 'PUT') {
        const body: unknown = JSON.parse(String(init.body))
        puts.push(body)
        if (putMode === 'locked') {
            return answer(423, { error: 'schedule-lock', code: 'schedule-lock', kind: 'restore-clear', reason: 'not-holder' })
        }
        const parsed = stateModule.parsePutBody(body)
        const result = 'ok' in parsed ? server.state.put(parsed.value) : parsed
        return answer(result.status, result.body)
    }
    const query = stateModule.parseReadQuery(Object.fromEntries(target.searchParams))
    const result = 'ok' in query ? server.state.read(query.value) : query
    return answer(result.status, result.body)
}

function serverFile(): { rev: number, doc: Record<string, unknown> } {
    return JSON.parse(readStateText(server.dir)) as { rev: number, doc: Record<string, unknown> }
}

function installLocks(value: unknown): void {
    Object.defineProperty(globalThis.navigator, 'locks', { value, configurable: true, writable: true })
}

function nodeStored(): Record<string, unknown> | null {
    const text = memory.getItem(REMIND_NODE_KEY)
    return text === null ? null : JSON.parse(text) as Record<string, unknown>
}

function stateFile(): unknown {
    const bytes = state.files.get(SCHEDULE_STATE_KEY)
    return bytes === undefined ? undefined : JSON.parse(new TextDecoder().decode(bytes))
}

beforeEach(async () => {
    memory = new FakeStorage()
    Object.defineProperty(globalThis, 'localStorage', { value: memory, configurable: true, writable: true })
    rig.kind = 'node'
    state = createMemoryByteStore()
    rig.store = state
    server = createStateRig()
    putMode = 'real'
    puts.length = 0
    installLocks(new FakeTabLockManagerView(new FakeLockManagerCore(), 'A'))
    resetScheduleStateForTests()
    resetNodeScheduleForTests()
    setNodeScheduleTransportForTests({ fetch: routeFetch, authHeader: async () => 'auth', sleep: async () => { } })
    await import('src/ts/storage/store/appStore')
})

afterEach(() => {
    resetScheduleStateForTests()
    resetNodeScheduleForTests()
    cleanupTempDirs()
    vi.restoreAllMocks()
    installLocks(undefined)
})

describe('disarmSchedulesForRestore with a Node arm store', () => {
    test('it empties the arms of both stores, keeps the ledger, the switch and unknown members, and holds one seal until released', async () => {
        memory.setItem(REMIND_NODE_KEY, JSON.stringify(NODE_STORE))
        writeStateDoc(server.dir, 4, { v: 1, arms: { s: { hv: 1, hash: 'h', at: 1 } }, ledger: { s: 1 }, restoreGen: 2 })

        const result = await disarmSchedulesForRestore()

        expect(result.ok).toBe(true)
        expect(nodeStored()).toEqual({ ...NODE_STORE, arms: {} })
        expect(serverFile()).toMatchObject({ rev: 5, doc: { v: 1, arms: {}, ledger: { s: 1 }, restoreGen: 3 } })
        expect(stateFile()).toBeUndefined()
        expect(scheduleStateSealed()).toBe(true)
        if (result.ok) {
            result.release()
        }
        expect(scheduleStateSealed()).toBe(false)
    })

    test('(CG) no pick of an arm survives the clear', async () => {
        writeStateDoc(server.dir, 1, { v: 1, arms: { s: { hv: 1, hash: 'h', at: 1, auth: { tools: true, files: false, services: [{ id: 'srv-1', hash: 'a'.repeat(64) }] } } } })

        const result = await disarmSchedulesForRestore()

        expect(result.ok).toBe(true)
        expect(serverFile().doc.arms).toEqual({})
        expect(readStateText(server.dir)).not.toContain('srv-1')
        if (result.ok) {
            result.release()
        }
    })

    test('the seal is already set when the Node clear runs', async () => {
        memory.setItem(REMIND_NODE_KEY, JSON.stringify(NODE_STORE))
        const seen: boolean[] = []
        const view = new FakeTabLockManagerView(new FakeLockManagerCore(), 'A')
        installLocks({
            request: (name: string, options: { mode?: 'exclusive' }, callback: (lock: unknown) => Promise<unknown>) => {
                expect(name).toBe(REMIND_NODE_LOCK)
                return view.request(name, options, async (lock) => {
                    seen.push(scheduleStateSealed())
                    return await callback(lock)
                })
            },
        })

        await disarmSchedulesForRestore()

        expect(seen).toEqual([true])
    })

    test('a Node clear that fails answers ok:false with its detail, lifts the seal and leaves the state file cleared', async () => {
        memory.setItem(REMIND_NODE_KEY, JSON.stringify(NODE_STORE))
        writeStateDoc(server.dir, 1, { v: 1, arms: { s: { hv: 1, hash: 'h', at: 1 } } })
        installLocks({ request: async () => { throw new Error('lock refused') } })
        vi.spyOn(console, 'error').mockImplementation(() => { })

        const result = await disarmSchedulesForRestore()

        expect(result).toEqual({ ok: false, detail: 'lock refused' })
        expect(scheduleStateSealed()).toBe(false)
        expect(serverFile().doc).toEqual({ v: 1, arms: {}, restoreGen: 1 })
        expect(nodeStored()).toEqual(NODE_STORE)
    })

    test('a state clear the server refuses answers ok:false with the lock detail and leaves the Node store untouched', async () => {
        memory.setItem(REMIND_NODE_KEY, JSON.stringify(NODE_STORE))
        writeStateDoc(server.dir, 1, { v: 1, arms: { s: { hv: 1, hash: 'h', at: 1 } } })
        putMode = 'locked'
        vi.spyOn(console, 'error').mockImplementation(() => { })
        const writesBefore = memory.sets.length

        const result = await disarmSchedulesForRestore()

        expect(result).toEqual({ ok: false, detail: 'schedule-lock' })
        expect(scheduleStateSealed()).toBe(false)
        expect(memory.sets.length).toBe(writesBefore)
        expect(nodeStored()).toEqual(NODE_STORE)
        expect(serverFile().doc).toEqual({ v: 1, arms: { s: { hv: 1, hash: 'h', at: 1 } } })
    })

    test('with no server file the clear sends no PUT, answers ok and creates nothing', async () => {
        const result = await disarmSchedulesForRestore()

        expect(result.ok).toBe(true)
        expect(puts).toEqual([])
        expect(stateFile()).toBeUndefined()
    })

    test('a Node page never reads the byte-store key of the state file', async () => {
        const reads: string[] = []
        const read = state.read.bind(state)
        state.read = async (key) => { reads.push(key); return await read(key) }

        await disarmSchedulesForRestore()

        expect(reads).not.toContain(SCHEDULE_STATE_KEY)
    })

    test('an unreadable Node store is kept byte for byte and the step still answers ok', async () => {
        const bytes = JSON.stringify({ v: 2, arms: { a: 1 } })
        memory.setItem(REMIND_NODE_KEY, bytes)

        const result = await disarmSchedulesForRestore()

        expect(result.ok).toBe(true)
        expect(memory.getItem(REMIND_NODE_KEY)).toBe(bytes)
    })

    test.each([
        ['a Tauri page', () => { rig.kind = 'tauri' }],
        ['a page without Web Locks', () => { installLocks(undefined) }],
    ])('%s: the Node clear is a no-op and the step answers ok', async (_name, arrange) => {
        memory.setItem(REMIND_NODE_KEY, JSON.stringify(NODE_STORE))
        arrange()
        const writesBefore = memory.sets.length

        const result = await disarmSchedulesForRestore()

        expect(result.ok).toBe(true)
        expect(memory.sets.length).toBe(writesBefore)
        expect(nodeStored()).toEqual(NODE_STORE)
    })

    test('with no Node key it writes nothing to the Node store', async () => {
        const result = await disarmSchedulesForRestore()

        expect(result.ok).toBe(true)
        expect(memory.sets).toEqual([])
    })
})

describe('the clear of the reminders the server sends', () => {
    type Answer = { status: number, body: Record<string, unknown> }
    type Server = { write(body: unknown): Answer, clear(): Answer }
    const { createPushReminders } = createRequire(import.meta.url)('../../../../../../server/node/pushReminders.cjs') as {
        createPushReminders(options: Record<string, unknown>): Server
    }
    let dir: string
    let reminders: Server
    let reply: 'real' | 'error' | 'offline' | 'no-route'
    const asked: string[] = []

    const doc = () => JSON.parse(nodeFs.readFileSync(join(dir, '__push-reminders.json'), 'utf8')) as { epoch: string, items: unknown[] }

    beforeEach(() => {
        dir = nodeFs.mkdtempSync(join(tmpdir(), 'risu-remind-restore-'))
        reminders = createPushReminders({
            fs: nodeFs, saveDir: dir, push: { reminderDevices: () => [], hasStore: () => true },
            lease: { ensure: () => undefined, isHolder: () => false }, log: () => { }, timers: { setTimeout: () => 1, clearTimeout: () => { } },
        })
        vi.stubGlobal('__NODE__', true)
        reply = 'real'
        asked.length = 0
        setNodeRunnerTransportForTests({
            authHeader: async () => 'auth',
            sleep: async () => { },
            fetch: async (url, init) => {
                asked.push(`${init.method} ${url}`)
                if (reply === 'offline') {
                    throw new TypeError('offline')
                }
                const answered = reply === 'error' ? { status: 500, body: { code: 'push-reminders-write-failed' } }
                    : reply === 'no-route' ? { status: 404, body: {} } : reminders.clear()
                return { status: answered.status, text: async () => JSON.stringify(answered.body) } as unknown as Response
            },
        })
        vi.spyOn(console, 'error').mockImplementation(() => { })
    })

    afterEach(() => {
        vi.unstubAllGlobals()
        setNodeRunnerTransportForTests(null)
        nodeFs.rmSync(dir, { recursive: true, force: true })
    })

    test('T20 a server without a schedule file is asked to clear too, under the seal, and its list is emptied', async () => {
        reminders.write({ epoch: '', base: 'stamp-1', gone: ['a'] })
        expect(doc().items).toHaveLength(1)

        const result = await disarmSchedulesForRestore()

        expect(result.ok).toBe(true)
        expect(puts).toEqual([])
        expect(asked).toEqual(['POST /api/push/reminders/clear'])
        expect(doc().items).toEqual([])
        expect(doc().epoch).toMatch(/^[0-9a-f]{32}$/)
        expect(scheduleStateSealed()).toBe(true)
        if (result.ok) {
            result.release()
        }
    })

    test.each([
        ['a server error', 'error', 'push-reminders-write-failed'],
        ['no answer', 'offline', 'push-reminders-unreachable'],
    ] as const)('T21 %s stops the restore with its detail and lifts the seal', async (_name, how, detail) => {
        reply = how

        const result = await disarmSchedulesForRestore()

        expect(result).toEqual({ ok: false, detail })
        expect(scheduleStateSealed()).toBe(false)
    })

    test('T21 a server without the route has nothing to clear', async () => {
        reply = 'no-route'
        const result = await disarmSchedulesForRestore()
        expect(result.ok).toBe(true)
        if (result.ok) {
            result.release()
        }
    })

    test('T21 a page that is no Node page asks nothing', async () => {
        vi.stubGlobal('__NODE__', false)
        const result = await disarmSchedulesForRestore()
        expect(result.ok).toBe(true)
        expect(asked).toEqual([])
        if (result.ok) {
            result.release()
        }
    })
})
