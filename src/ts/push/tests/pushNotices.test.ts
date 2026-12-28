// @vitest-environment jsdom

/**
 * The page's side of a notice. REAL: the notices module, the watcher, the answer flow and the question window's caller, and
 * the real `public/push-sw.js` on the same registration as the page. FAKE: the registration's list (which replaces by tag),
 * the alerts and the server's routes.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const alerts = vi.hoisted(() => ({ said: [] as string[], asked: 0 }))
const conversations = vi.hoisted(() => ({ opened: [] as Array<string | null> }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
vi.mock('src/ts/alert', () => ({
    alertToast: (text: string) => { alerts.said.push(text) },
    alertPausedCall: async () => { alerts.asked += 1; return 'later' },
}))
vi.mock('src/ts/process/utility/schedules/conversationOpen', () => ({
    openNoticeConversation: async (id: string | null) => { conversations.opened.push(id) },
}))

import { setNodeRunnerTransportForTests } from 'src/ts/process/utility/schedules/nodeRunnerTransport'
import { bindPauseWatcher, resetPausedQuestionsForTests } from 'src/ts/process/utility/schedules/pausedQuestions.svelte'
import { answerQuestion } from 'src/ts/process/utility/schedules/pauseAnswer'
import { buildPauseEntry } from 'src/ts/process/utility/schedules/pausedCall'
import { closeEndedNotices, openNoticeLink, openTarget, showThroughWorker } from '../pushNotices'

type Notice = { title: string, tag: string, data: { open: string, at: number }, body?: string, closed: boolean, close: () => void }

/** A registration whose list replaces a notice of the same tag, as browsers do. */
const list: Notice[] = []
let hasRegistration = true
let showFails = false
const registration = {
    showNotification: async (title: string, options: { tag?: string, body?: string, data: Notice['data'] }) => {
        if (showFails) {
            throw new Error('refused')
        }
        const at = list.findIndex((each) => each.tag !== '' && each.tag === options.tag)
        const notice: Notice = {
            title, tag: options.tag ?? '', body: options.body, data: options.data, closed: false,
            close() {
                this.closed = true
                list.splice(list.indexOf(this), 1)
            },
        }
        if (at >= 0) {
            list.splice(at, 1, notice)
        } else {
            list.push(notice)
        }
    },
    getNotifications: async (filter?: { tag: string }) => list.filter((each) => filter === undefined || each.tag === filter.tag),
}

const KEY = '01234567-89ab-cdef-0123-456789abcdef'
const posts: string[] = []
const gets: string[] = []

beforeEach(() => {
    list.length = 0
    hasRegistration = true
    showFails = false
    alerts.said.length = 0
    alerts.asked = 0
    conversations.opened.length = 0
    posts.length = 0
    gets.length = 0
    Object.defineProperty(navigator, 'serviceWorker', { value: { getRegistration: async () => hasRegistration ? registration : undefined }, configurable: true })
    setNodeRunnerTransportForTests({
        authHeader: async () => 'auth',
        fetch: async (url, init) => {
            (init.method === 'GET' ? gets : posts).push(url)
            return { status: 404, text: async () => '{}' } as unknown as Response
        },
    })
    resetPausedQuestionsForTests()
    history.replaceState(null, '', '/')
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

afterEach(() => {
    setNodeRunnerTransportForTests(null)
    resetPausedQuestionsForTests()
    Reflect.deleteProperty(navigator, 'serviceWorker')
    vi.restoreAllMocks()
})

/** The watcher's part that a press reaches: the real answer flow. */
function bindAnswerFlow(): () => void {
    return bindPauseWatcher({ read: () => { }, answer: (key) => { void answerQuestion(key) } })
}

const source = readFileSync(resolve(__dirname, '../../../../public/push-sw.js'), 'utf8')

async function workerPush(payload: Record<string, unknown>): Promise<void> {
    const listeners = new Map<string, (event: unknown) => void>()
    new Function('self', source)({
        addEventListener: (type: string, listener: (event: unknown) => void) => { listeners.set(type, listener) },
        registration,
    })
    let work: Promise<unknown> = Promise.resolve()
    listeners.get('push')?.({ data: { json: () => payload }, waitUntil: (promise: Promise<unknown>) => { work = promise } })
    await work
}

const pushed = () => workerPush({ v: 1, title: 'Push title', body: 'Tidy', tag: `risu-pause-${KEY}`, open: `pause:${KEY}` })
const paged = () => showThroughWorker('Page title', { body: 'Tidy', tag: `risu-pause-${KEY}` }, `pause:${KEY}`)

describe('the page\'s notice and the push on one registration', () => {
    test('the later one replaces the earlier one, in either order', async () => {
        await pushed()
        await paged()
        expect(list.map((each) => each.title)).toEqual(['Page title'])

        await pushed()
        expect(list.map((each) => each.title)).toEqual(['Push title'])
    })

    test('a page notice has the push\'s shape and its close closes what carries the tag', async () => {
        const shown = await paged()
        expect(list[0]).toMatchObject({ tag: `risu-pause-${KEY}`, body: 'Tidy', data: { open: `pause:${KEY}` } })
        expect(list[0].data.at).toBeGreaterThan(0)

        shown?.close()
        await vi.waitFor(() => expect(list).toHaveLength(0))
    })

    test.each([
        ['no registration', () => { hasRegistration = false }],
        ['a refused notice', () => { showFails = true }],
        ['no service worker', () => { Reflect.deleteProperty(navigator, 'serviceWorker') }],
    ])('%s gives null', async (_name, arrange) => {
        arrange()
        expect(await paged()).toBeNull()
        expect(list).toHaveLength(0)
    })
})

describe('notices of questions that ended', () => {
    const add = async (tag: string, at: number) => registration.showNotification('t', { tag, data: { open: '', at } })

    test('closes those of no waiting question, except ones that arrived less than ten seconds ago', async () => {
        const now = Date.now()
        await add('risu-pause-waiting', now - 60_000)
        await add('risu-pause-ended', now - 60_000)
        await add('risu-pause-fresh', now - 5_000)
        await add('risu-tools-x', now - 60_000)

        await closeEndedNotices(new Set(['risu-pause-waiting']))

        expect(list.map((each) => each.tag)).toEqual(['risu-pause-waiting', 'risu-pause-fresh', 'risu-tools-x'])
    })
})

/** The read of a waiting question as the server answers it, around the entry the runner's own builder makes. */
function waitingBody(): Record<string, unknown> {
    const pause = buildPauseEntry({
        blob: { kind: 'sched', v: 1, id: 'item-1', slot: '2026-12-25T10:00', slotAt: 1, conversationId: 'c', stamp: 's', text: 'Tidy' },
        arm: { hash: 'h'.repeat(64), at: 10 }, itemAt: 20, assistant: '11111111-2222-4333-8444-555555555555',
        call: { name: 'folder_write', url: 'internal:folder', args: { path: 'a.txt', content: 'b' }, pre: 'absent' },
        request: { summary: 'write a.txt', kind: 'mutating', view: { action: [], instructionTarget: false, replacement: null, offerAlways: false } },
        report: { ran: 0, policy: 'deny', rows: [], overflow: 0, undo: null }, external: null,
    })
    return { class: 'live', state: 'waiting', question: 1, firstQuestion: 1, expired: false, expires: Date.now() + 3_600_000, auth: { epoch: 'a'.repeat(32), grants: 1 }, pause }
}

describe('a press', () => {
    test('a waiting question opens its window, and nothing is sent without a press in it', async () => {
        bindAnswerFlow()
        setNodeRunnerTransportForTests({
            authHeader: async () => 'auth',
            fetch: async (url, init) => {
                (init.method === 'GET' ? gets : posts).push(url)
                return { status: 200, text: async () => JSON.stringify(waitingBody()) } as unknown as Response
            },
        })

        await openTarget(`pause:${KEY}`)

        await vi.waitFor(() => expect(alerts.asked).toBe(1), { timeout: 8000 })
        expect(posts).toEqual([])
    })

    test('an ended question says so and sends no answer', async () => {
        bindAnswerFlow()
        setNodeRunnerTransportForTests({
            authHeader: async () => 'auth',
            fetch: async (url, init) => {
                (init.method === 'GET' ? gets : posts).push(url)
                return { status: 404, text: async () => JSON.stringify({ code: 'pause-gone' }) } as unknown as Response
            },
        })

        await openTarget(`pause:${KEY}`)

        await vi.waitFor(() => expect(alerts.said.length).toBe(1))
        expect(gets).toEqual([`/api/schedule/pauses/${KEY}`])
        expect(posts).toEqual([])
    })

    test.each(['pause:nope', 'pause:', 'else:x', '', `answer:${KEY}`])('%j does nothing', async (open) => {
        bindAnswerFlow()
        await openTarget(open)
        await new Promise((done) => setTimeout(done, 0))
        expect(gets).toEqual([])
        expect(posts).toEqual([])
        expect(conversations.opened).toEqual([])
    })

    test.each([['blocked:c1', 'c1'], ['blocked:', null], ['remind:c1', 'c1'], ['remind:', null]])('%j opens that conversation', async (open, id) => {
        await openTarget(open)
        expect(conversations.opened).toEqual([id])
    })

    test('the address of a press is read once, taken out of the address and keeps the history state', async () => {
        history.replaceState({ depth: 2 }, '', `/?a=1#risu-notice=${encodeURIComponent('blocked:c1')}`)

        await openNoticeLink()
        await openNoticeLink()

        expect(conversations.opened).toEqual(['c1'])
        expect(location.hash).toBe('')
        expect(location.search).toBe('?a=1')
        expect(history.state).toEqual({ depth: 2 })
    })

    test.each(['#import=x', '#risu-notice=%E0%A4%A', ''])('the address %j opens nothing', async (hash) => {
        history.replaceState(null, '', `/${hash}`)
        await openNoticeLink()
        expect(conversations.opened).toEqual([])
        expect(posts).toEqual([])
    })
})
