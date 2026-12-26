// @vitest-environment jsdom

/**
 * The watcher of the waiting questions and its notifications. REAL: the watcher, the notification module, the state module, the
 * transport, the server's own modules of the waiting calls behind a route-shaped fetch, and the entry builder. FAKE: the clock,
 * the page's visibility, `Notification`, the answer of the page check (`pagePostsHere`), the intake and the answer window.
 */
import { createRequire } from 'node:module'
import { writeFileSync, readFileSync, unlinkSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const page = vi.hoisted(() => ({ posts: true, threw: 0 }))
const answering = vi.hoisted(() => ({ calls: [] as string[], release: null as (() => void) | null }))

vi.mock('src/ts/storage/store/appStore', async () => {
    const { rig } = await import('./scheduledRunRig')
    return {
        AppStoreUnavailableError: class extends Error { },
        getAppStore: async () => rig.store,
        getAppStoreKind: async () => rig.kind,
    }
})
vi.mock('../../../../stores.svelte', () => ({ DBState: { db: { utilitySchedules: [] as unknown[] } }, selIdState: { selId: -1 } }))
vi.mock('../pageCanNotify', () => ({
    pagePostsHere: () => page.posts,
    markNotificationThrew: () => { page.threw += 1 },
}))
vi.mock('../pauseAnswer', () => ({
    answerQuestion: async (key: string): Promise<void> => {
        answering.calls.push(key)
        await new Promise<void>((done) => { answering.release = done })
    },
}))

import { language } from 'src/lang'
import { resetToastHostForTests, toastHost } from 'src/ts/toast/toastHost.svelte'
import {
    cleanupTempDirs, createOutboxRig, createRandom, writeStateDoc,
} from '../../../../storage/tests/scheduleTestHarness'
import { DBState } from '../../../../stores.svelte'
import { setNodeRunnerTransportForTests } from '../nodeRunnerTransport'
import { noteNodeStateRevision } from '../nodeStateRevision'
import { buildPauseEntry } from '../pausedCall'
import { answerPausedQuestion, pausedQuestions, requestPauseRead, resetPausedQuestionsForTests } from '../pausedQuestions.svelte'
import { startPauseWatch } from '../pauseWatch'
import { createRun } from '../runCommands'
import { registerIntake, resetHostLifecycleForTests } from '../scheduleHostLifecycle'
import { schedRecordKey } from '../scheduleRecordKey'
import { NOW, buildWorld } from './runCommandsFixture'

type Answer = { status: number, body: Record<string, unknown> }
type Pauses = {
    create(request: unknown): Answer
    list(): Answer
    answer(key: string, request: unknown): Promise<Answer>
}

const requireCjs = createRequire(import.meta.url)
const SERVER_DIR = '../../../../../../server/node'
const { createSchedulePauses } = requireCjs(`${SERVER_DIR}/schedulePauses.cjs`) as { createSchedulePauses(options: Record<string, unknown>): Pauses }

const ASSISTANT = '11111111-2222-4333-8444-555555555555'
const HOUR = 3_600_000
const AUTH = { epoch: 'a'.repeat(32), grants: 3 }
const NAME = 'Tidy the notes'
const keyOf = (n: number) => schedRecordKey(`item-${n}`, '2026-12-25T10:00', 1_000_000 + n, 6)

let pauses: Pauses
let saveDir: string
let now: { value: number }
let urls: string[]
let listFails: boolean
let gate: Promise<void> | null
let visibility: DocumentVisibilityState
const stops: Array<() => void> = []
const posted: Array<{ title: string, body: string, tag: string, closed: boolean, onclick: (() => void) | null }> = []
let constructorThrows = false
const intake = vi.fn(async (_trigger: string) => null)

class FakeNotification {
    static permission = 'granted'
    closed = false
    onclick: (() => void) | null = null
    title: string
    body: string
    tag: string
    constructor(title: string, options: { body: string, tag: string }) {
        if (constructorThrows) {
            throw new TypeError('Illegal constructor')
        }
        this.title = title
        this.body = options.body
        this.tag = options.tag
        posted.push(this)
    }
    close(): void {
        this.closed = true
    }
}

function serverModules(): void {
    const rig = createOutboxRig()
    writeStateDoc(rig.dir, 1, { restoreGen: 0 }, { outboxEpoch: 'e'.repeat(32) })
    const pauseDir = resolve(rig.dir, '__schedule-pauses')
    const PAUSE_FD = -77
    const base = rig.rec.fs
    const fs: typeof base = {
        ...base,
        openSync: (target, flags, mode) => (resolve(target) === pauseDir && flags === 'r' ? PAUSE_FD : base.openSync(target, flags, mode)),
        fsyncSync: (fd) => { if (fd !== PAUSE_FD) { base.fsyncSync(fd) } },
        closeSync: (fd) => { if (fd !== PAUSE_FD) { base.closeSync(fd) } },
    }
    let tail: Promise<unknown> = Promise.resolve()
    const transaction = <T,>(fn: () => T | Promise<T>): Promise<T> => {
        const result = tail.then(fn, fn)
        tail = result.then(() => undefined, () => undefined)
        return result
    }
    saveDir = rig.dir
    pauses = createSchedulePauses({
        fs, saveDir: rig.dir, lease: rig.lease, state: rig.state, outbox: rig.outbox, transaction, randomBytes: createRandom(5),
        grantsRevision: () => AUTH.grants, epochOf: () => AUTH.epoch, wallNow: () => now.value,
    })
}

/** Stores one waiting call of schedule `item-<n>` through the real entry builder and create. */
function ask(n: number, hours = 24): string {
    const entry = buildPauseEntry({
        blob: { kind: 'sched', v: 1, id: `item-${n}`, slot: '2026-12-25T10:00', slotAt: 1_000_000 + n, conversationId: 'c', stamp: 's', text: `${NAME}\nsecond line` },
        arm: { hash: 'h'.repeat(64), at: 10 }, itemAt: 20, assistant: ASSISTANT,
        call: { name: 'folder_write', url: 'internal:folder', args: { path: 'private-notes.txt', content: 'SECRET-CONTENT' }, pre: 'absent' },
        request: { summary: 'write private-notes.txt', kind: 'mutating', view: { action: [], instructionTarget: false, replacement: null, offerAlways: false } },
        report: { ran: 0, policy: 'deny', rows: [], overflow: 0, undo: null }, external: null,
    })
    if (entry === null) {
        throw new Error('the entry builder refused')
    }
    const key = keyOf(n)
    expect(pauses.create({ key, restoreGen: 0, hours, pause: entry }).status).toBe(200)
    return key
}

/** The entry as a landing leaves it: gone. */
function land(key: string): void {
    unlinkSync(join(saveDir, '__schedule-pauses', `${key}.json`))
}

/** What a newer writer's edit of a stored entry would leave. */
function editEntry(key: string, edit: (entry: Record<string, unknown>) => void): void {
    const file = join(saveDir, '__schedule-pauses', `${key}.json`)
    const entry = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
    edit(entry)
    writeFileSync(file, JSON.stringify(entry))
}

async function routeFetch(url: string): Promise<Response> {
    urls.push(url)
    if (url !== '/api/schedule/pauses') {
        return { status: 404, text: async () => '{}' } as unknown as Response
    }
    if (gate !== null) {
        await gate
    }
    if (listFails) {
        return { status: 500, text: async () => '{}' } as unknown as Response
    }
    const result = pauses.list()
    return { status: result.status, text: async () => JSON.stringify(result.body) } as unknown as Response
}

const flush = async (): Promise<void> => {
    for (let round = 0; round < 6; round++) {
        await vi.advanceTimersByTimeAsync(0)
    }
}
const advance = async (ms: number): Promise<void> => {
    await vi.advanceTimersByTimeAsync(ms)
    await flush()
}
const reads = (): number => urls.filter((url) => url === '/api/schedule/pauses').length
const otherRequests = (): string[] => urls.filter((url) => url !== '/api/schedule/pauses')

function setVisibility(next: DocumentVisibilityState): void {
    visibility = next
    document.dispatchEvent(new Event('visibilitychange'))
}

function start(): () => void {
    const stop = startPauseWatch()
    stops.push(stop)
    return stop
}

/** A schedule of the list, shaped like the card's own run item. */
const item = (id: string, extra: Record<string, unknown> = {}) => ({
    v: 1, id, action: 'run', target: { kind: 'utility', conversationId: 'c' },
    trigger: { kind: 'wall', time: { h: 9, m: 30 }, repeat: { kind: 'daily' } },
    createdAt: 1, updatedAt: 1, text: NAME, run: { presetId: 'p' }, tools: true, onException: 'deny', ...extra,
})

function schedules(...list: unknown[]): void {
    (DBState.db as unknown as { utilitySchedules: unknown[] }).utilitySchedules = list
}

beforeEach(() => {
    now = { value: 1_800_000_000_000 }
    urls = []
    listFails = false
    gate = null
    visibility = 'visible'
    posted.length = 0
    constructorThrows = false
    page.posts = true
    page.threw = 0
    answering.calls.length = 0
    answering.release = null
    intake.mockClear()
    localStorage.clear()
    schedules()
    serverModules()
    resetToastHostForTests()
    resetPausedQuestionsForTests()
    resetHostLifecycleForTests()
    registerIntake(intake)
    vi.stubGlobal('Notification', FakeNotification)
    setNodeRunnerTransportForTests({ fetch: routeFetch, authHeader: async () => 'auth' })
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility)
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
})

afterEach(() => {
    for (const stop of stops.splice(0)) {
        stop()
    }
    vi.useRealTimers()
    setNodeRunnerTransportForTests(null)
    resetToastHostForTests()
    resetPausedQuestionsForTests()
    resetHostLifecycleForTests()
    cleanupTempDirs()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
})

describe('T18 a hidden page', () => {
    test('with a schedule that pauses it reads once a minute and starts nothing else', async () => {
        schedules(item('item-1', { onException: 'pause' }))
        visibility = 'hidden'
        start()
        await flush()
        expect(reads()).toBe(1)
        await advance(59_000)
        expect(reads()).toBe(1)
        await advance(1_000)
        expect(reads()).toBe(2)
        await advance(60_000)
        expect(reads()).toBe(3)
        expect(intake).not.toHaveBeenCalled()
        expect(otherRequests()).toEqual([])
    })

    test('a known question that lands while hidden asks no intake', async () => {
        const key = ask(1)
        visibility = 'hidden'
        start()
        await flush()
        expect(pausedQuestions.rows).toHaveLength(1)
        land(key)
        await advance(60_000)
        expect(pausedQuestions.rows).toEqual([])
        expect(intake).not.toHaveBeenCalled()
        expect(otherRequests()).toEqual([])
    })

    test('with no such schedule and no question it asks nothing', async () => {
        schedules(item('item-1'), item('item-2', { onException: 'pause', paused: true }))
        start()
        await flush()
        setVisibility('hidden')
        const before = reads()
        await advance(300_000)
        expect(reads()).toBe(before)
    })

    test('a schedule set to pause after the start makes the hidden page read', async () => {
        // The command's own world: its conversations, presets and arm store, with no schedule yet.
        vi.stubGlobal('safeStructuredClone', structuredClone)
        buildWorld()
        start()
        await flush()
        const created = await createRun(
            {
                conversationId: 'c3', text: NAME, h: 13, m: 0, repeat: { kind: 'daily' },
                authority: { tools: true, files: true, onException: 'pause', pauseHours: 24 },
            },
            { now: () => NOW, zone: () => 'UTC', newId: () => 'run1' },
        )
        expect(created).toMatchObject({ ok: true })
        setVisibility('hidden')
        const before = reads()
        await advance(60_000)
        expect(reads()).toBe(before + 1)
    })

    test('once the schedule is deleted there is no request after the next tick', async () => {
        schedules(item('item-1', { onException: 'pause' }))
        visibility = 'hidden'
        start()
        await flush()
        schedules()
        await advance(60_000)
        const after = reads()
        await advance(300_000)
        expect(reads()).toBe(after)
    })

    test('a question with no pause schedule keeps the hidden page reading, and a read does not put the tick off', async () => {
        ask(1)
        start()
        await flush()
        setVisibility('hidden')
        const before = reads()
        await advance(40_000)
        requestPauseRead()
        await flush()
        expect(reads()).toBe(before + 1)
        await advance(20_000)
        expect(reads()).toBe(before + 2)
    })
})

describe('a visible page', () => {
    test('reads every ten seconds with a known question and not at all without one', async () => {
        start()
        await flush()
        await advance(60_000)
        expect(reads()).toBe(1)
        ask(1)
        noteNodeStateRevision()
        await flush()
        expect(reads()).toBe(2)
        await advance(9_000)
        expect(reads()).toBe(2)
        await advance(1_000)
        expect(reads()).toBe(3)
    })

    test('reads when it becomes visible again, and a revision while hidden asks nothing', async () => {
        start()
        await flush()
        setVisibility('hidden')
        noteNodeStateRevision()
        await flush()
        expect(reads()).toBe(1)
        setVisibility('visible')
        await flush()
        expect(reads()).toBe(2)
    })

    test('a call made while a read runs is answered by one more read', async () => {
        let release: () => void = () => { }
        gate = new Promise<void>((done) => { release = done })
        start()
        await flush()
        ask(1)
        requestPauseRead()
        requestPauseRead()
        gate = null
        release()
        await flush()
        expect(reads()).toBe(2)
        expect(pausedQuestions.rows).toHaveLength(1)
    })

    test('stopping ends the listeners and the timer, and a read still running shows nothing and starts no timer', async () => {
        ask(1)
        let release: () => void = () => { }
        gate = new Promise<void>((done) => { release = done })
        const stop = start()
        await flush()
        stop()
        gate = null
        release()
        await flush()
        expect(pausedQuestions.rows).toEqual([])
        expect(toastHost.tasks).toHaveLength(0)
        expect(posted).toHaveLength(0)
        noteNodeStateRevision()
        setVisibility('visible')
        await advance(300_000)
        expect(reads()).toBe(1)
    })

    test('the window of one question is opened once at a time, and a read follows it', async () => {
        const key = ask(1)
        start()
        await flush()
        answerPausedQuestion(key)
        answerPausedQuestion(key)
        await vi.waitFor(() => { expect(answering.release).not.toBeNull() })
        expect(answering.calls).toEqual([key])
        const before = reads()
        answering.release?.()
        await flush()
        expect(reads()).toBe(before + 1)
    })

    test('the rows carry the schedule, the state and the end of the question', async () => {
        const key = ask(1)
        expect((await pauses.answer(key, { question: 1, d: 'deny' })).status).toBe(200)
        start()
        await flush()
        expect(pausedQuestions.rows).toEqual([{
            key, id: 'item-1', name: NAME, slot: '2026-12-25T10:00', slotAt: 1_000_001, state: 'answered', answer: { d: 'deny', at: now.value }, question: 1, firstQuestion: 1, expired: false,
            expires: now.value + 24 * HOUR,
        }])
    })
})

describe('T19 one notification per question', () => {
    test('two watchers and a reload post one, with the name only', async () => {
        const key = ask(1)
        const first = start()
        const second = start()
        await flush()
        expect(posted).toHaveLength(1)
        expect(posted[0]).toMatchObject({ title: language.scheduledRuns.pauseNotice(1), body: NAME, tag: `risu-pause-${key}` })
        expect(`${posted[0].title} ${posted[0].body}`).not.toMatch(/private-notes|SECRET-CONTENT/)
        first()
        second()
        start()
        await flush()
        expect(posted).toHaveLength(1)
    })

    test('a question asked again posts none', async () => {
        const key = ask(1)
        const stop = start()
        await flush()
        stop()
        editEntry(key, (entry) => { entry.question = 2 })
        start()
        await flush()
        expect(pausedQuestions.rows[0].question).toBe(2)
        expect(posted).toHaveLength(1)
    })

    test('an expired question and an answered one post none', async () => {
        const answered = ask(1)
        expect((await pauses.answer(answered, { question: 1, d: 'once', auth: AUTH })).status).toBe(200)
        ask(2, 1)
        now.value += 2 * HOUR
        start()
        await flush()
        expect(pausedQuestions.rows).toHaveLength(2)
        expect(posted).toHaveLength(0)
    })

    test('a page that does not post here posts none and remembers nothing', async () => {
        ask(1)
        page.posts = false
        start()
        await flush()
        expect(posted).toHaveLength(0)
        expect(localStorage.getItem('risu-pause-notified')).toBeNull()
    })

    test('the notification is closed when the question no longer waits, and a click opens the question', async () => {
        const key = ask(1)
        start()
        await flush()
        const focus = vi.spyOn(window, 'focus').mockImplementation(() => { })
        posted[0].onclick?.()
        await vi.waitFor(() => { expect(answering.calls).toEqual([key]) })
        expect(focus).toHaveBeenCalled()
        posted[0].closed = false
        expect((await pauses.answer(key, { question: 1, d: 'deny' })).status).toBe(200)
        await advance(10_000)
        expect(posted[0].closed).toBe(true)
    })

    test('the last 64 keys are kept', async () => {
        localStorage.setItem('risu-pause-notified', JSON.stringify(Array.from({ length: 64 }, (_, n) => `old-${n}`)))
        const key = ask(1)
        start()
        await flush()
        const stored = JSON.parse(localStorage.getItem('risu-pause-notified') ?? '[]') as string[]
        expect(stored).toHaveLength(64)
        expect(stored[63]).toBe(key)
        expect(stored[0]).toBe('old-1')
    })
})

describe('T20 a notification that could not be made', () => {
    test('does not count as posted', async () => {
        ask(1)
        constructorThrows = true
        const stop = start()
        await flush()
        expect(page.threw).toBeGreaterThan(0)
        expect(localStorage.getItem('risu-pause-notified')).toBeNull()
        stop()
        constructorThrows = false
        start()
        await flush()
        expect(posted).toHaveLength(1)
    })
})

describe('T21 a question that disappears', () => {
    test('asks the intake once while the page is visible', async () => {
        const key = ask(1)
        start()
        await flush()
        expect(intake).not.toHaveBeenCalled()
        land(key)
        await advance(10_000)
        expect(pausedQuestions.rows).toEqual([])
        expect(intake.mock.calls).toEqual([['report']])
        await advance(60_000)
        expect(intake).toHaveBeenCalledTimes(1)
    })

    test('a failed read keeps the rows and the notice, and asks no intake', async () => {
        ask(1)
        start()
        await flush()
        listFails = true
        await advance(10_000)
        expect(reads()).toBe(2)
        expect(pausedQuestions.rows).toHaveLength(1)
        expect(toastHost.tasks).toHaveLength(1)
        expect(intake).not.toHaveBeenCalled()
    })
})
