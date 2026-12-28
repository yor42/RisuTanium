/**
 * Turning push on and off, the page-start check and the device routes. REAL: the client, the mark, the request transport and
 * the language table. FAKE: the browser's permission, service worker, push manager, Web Locks and the server's answers.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const platform = vi.hoisted(() => ({ ios: false }))
vi.mock('src/ts/platform', () => ({ isIOS: () => platform.ios, isMobile: false, isTauri: false, isNodeServer: true }))
vi.mock('src/ts/storage/store/appStore', () => ({ nodeRequestAuth: async () => async () => 'auth', getAppStoreKind: async () => 'node' }))

import { changeLanguage, language } from 'src/lang'
import { setNodeRunnerTransportForTests } from 'src/ts/process/utility/schedules/nodeRunnerTransport'
import { REMIND_NODE_KEY } from 'src/ts/process/utility/schedules/remindArmsLocal'
import { resetToastHostForTests, toastHost } from 'src/ts/toast/toastHost.svelte'
import {
    checkPush, defaultDeviceName, listPushDevices, pushBlocker, removePushDevice, renamePushDevice, testPushDevice, turnPushOff, turnPushOn,
} from '../pushClient'
import { readPushMark, writePushMark } from '../pushMark'

const keyText = (n: number): string => Buffer.from(Array.from({ length: 65 }, (_, i) => (i === 0 ? 4 : n + i))).toString('base64url')
const KEY_A = keyText(1)
const KEY_B = keyText(7)
const ID = 'd'.repeat(32)

type Call = { method: string, url: string, body: Record<string, unknown> | null }
const calls: Call[] = []
const events: string[] = []
/** What the fake server answers, by `METHOD path`; a function sees the request. */
let answers: Record<string, (call: Call) => { status: number, body?: unknown }>
let serverKey = KEY_A

let subscription: FakeSubscription | null
let registration: FakeRegistration | null
let subscribeFails = false
let registerFails: Error | null = null
let permission: NotificationPermission
let promptAnswer: NotificationPermission
let subscribeCount = 0

class FakeSubscription {
    ended = false
    constructor(public key: string, public endpoint: string) { }
    get options() {
        return { applicationServerKey: Uint8Array.from(Buffer.from(this.key, 'base64url')).buffer }
    }
    toJSON() {
        return { endpoint: this.endpoint, keys: { p256dh: 'p'.repeat(87), auth: 'a'.repeat(22) } }
    }
    async unsubscribe() {
        events.push('unsubscribe')
        this.ended = true
        if (subscription === this) {
            subscription = null
        }
        return true
    }
}

class FakeRegistration {
    pushManager = {
        getSubscription: async () => subscription,
        subscribe: async (options: { applicationServerKey: Uint8Array }) => {
            events.push('subscribe')
            subscribeCount += 1
            if (subscribeFails) {
                throw new Error('AbortError')
            }
            const key = Buffer.from(options.applicationServerKey).toString('base64url')
            subscription = new FakeSubscription(key, `https://push.example/${subscribeCount}`)
            return subscription
        },
    }
    async unregister() {
        events.push('unregister')
        registration = null
        return true
    }
}

const container = {
    register: vi.fn(async (url: string, options: { scope: string }) => {
        events.push(`register ${url} ${options.scope}`)
        if (registerFails !== null) {
            throw registerFails
        }
        registration ??= new FakeRegistration()
        return registration
    }),
    getRegistration: vi.fn(async () => registration ?? undefined),
    get ready() {
        return Promise.resolve(registration ?? new FakeRegistration())
    },
}

let lockTail: Promise<unknown> = Promise.resolve()
const locks = {
    request: <T,>(_name: string, run: () => Promise<T>): Promise<T> => {
        const result = lockTail.then(run, run)
        lockTail = result.then(() => undefined, () => undefined)
        return result
    },
}

const requestPermission = vi.fn(async () => {
    events.push('permission')
    permission = promptAnswer
    return permission
})

function defaultAnswers(): typeof answers {
    return {
        'POST /api/push/key': () => ({ status: 200, body: { publicKey: serverKey } }),
        'POST /api/push/devices': (call) => call.body?.key === serverKey
            ? { status: 200, body: { id: ID } }
            : { status: 409, body: { code: 'push-key-changed' } },
        [`POST /api/push/devices/${ID}`]: (call) => call.body?.key === serverKey
            ? { status: 200, body: { ok: true } }
            : { status: 409, body: { code: 'push-key-changed' } },
        [`DELETE /api/push/devices/${ID}`]: () => ({ status: 200, body: { removed: true } }),
    }
}

async function routeFetch(url: string, init: RequestInit): Promise<Response> {
    const call: Call = { method: init.method ?? 'GET', url, body: typeof init.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : null }
    calls.push(call)
    events.push(`${call.method} ${url}`)
    const answer = answers[`${call.method} ${url}`]?.(call) ?? { status: 404, body: null }
    return { status: answer.status, text: async () => JSON.stringify(answer.body ?? null) } as unknown as Response
}

const requests = (): string[] => calls.map((call) => `${call.method} ${call.url}`)

beforeEach(() => {
    vi.stubGlobal('safeStructuredClone', (v: unknown) => JSON.parse(JSON.stringify(v)))
    calls.length = 0
    events.length = 0
    serverKey = KEY_A
    subscription = null
    registration = null
    subscribeFails = false
    registerFails = null
    permission = 'default'
    promptAnswer = 'granted'
    subscribeCount = 0
    platform.ios = false
    lockTail = Promise.resolve()
    answers = defaultAnswers()
    resetToastHostForTests()
    localStorage.clear()
    container.register.mockClear()
    container.getRegistration.mockClear()
    requestPermission.mockClear()
    vi.stubGlobal('Notification', { get permission() { return permission }, requestPermission })
    vi.stubGlobal('PushManager', class { })
    vi.stubGlobal('isSecureContext', true)
    Object.defineProperty(navigator, 'serviceWorker', { value: container, configurable: true })
    Object.defineProperty(navigator, 'locks', { value: locks, configurable: true })
    setNodeRunnerTransportForTests({ fetch: routeFetch, authHeader: async () => 'auth' })
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

afterEach(() => {
    changeLanguage('en')
    setNodeRunnerTransportForTests(null)
    Reflect.deleteProperty(navigator, 'serviceWorker')
    Reflect.deleteProperty(navigator, 'locks')
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
})

/** A browser that turned push on earlier: the mark, the worker, a subscription and the granted permission. */
function turnedOn(key = KEY_A): void {
    permission = 'granted'
    registration = new FakeRegistration()
    subscription = new FakeSubscription(key, 'https://push.example/0')
    writePushMark({ id: ID, key })
}

const nothingLeft = (): void => {
    expect(registration).toBeNull()
    expect(subscription).toBeNull()
    expect(readPushMark()).toBeNull()
}

describe('turning push on', () => {
    test('asks for the permission first, then registers, takes the key, subscribes, stores the device and writes the mark', async () => {
        expect(await turnPushOn('Chrome, Android')).toEqual({ ok: true })

        expect(events).toEqual(['permission', 'register /push-sw.js /', 'POST /api/push/key', 'subscribe', 'POST /api/push/devices'])
        expect(calls[1].body).toEqual({
            key: KEY_A, endpoint: 'https://push.example/1', p256dh: 'p'.repeat(87), auth: 'a'.repeat(22), name: 'Chrome, Android',
            texts: {
                waiting: language.scheduledRuns.pauseNotice(1), blocked: language.scheduledRuns.toolsBlocked,
                remind: language.reminders.notificationTitle, remindLate: '{text}\n(due {due})',
            },
            reminders: true,
        })
        expect(readPushMark()).toEqual({ id: ID, key: KEY_A })
    })

    test('the permission question is made at the call itself, before any wait', () => {
        void turnPushOn()
        expect(requestPermission).toHaveBeenCalledTimes(1)
    })

    test.each([
        ['default', 'dismissed'],
        ['denied', 'denied'],
    ] as const)('a prompt that ends with %s stops there', async (answer, reason) => {
        promptAnswer = answer
        expect(await turnPushOn()).toEqual({ ok: false, reason })
        expect(events).toEqual(['permission'])
        nothingLeft()
    })

    test.each([
        ['plain http', () => vi.stubGlobal('isSecureContext', false), 'needsHttps'],
        ['an iPhone tab', () => { platform.ios = true; vi.stubGlobal('PushManager', undefined) }, 'needsHomeScreen'],
        ['no push manager', () => vi.stubGlobal('PushManager', undefined), 'unsupported'],
        ['no service worker', () => { Object.defineProperty(navigator, 'serviceWorker', { value: undefined, configurable: true }) }, 'unsupported'],
        ['a blocked permission', () => { permission = 'denied' }, 'denied'],
    ] as const)('%s gives its own reason and asks nothing', async (_name, arrange, reason) => {
        arrange()
        expect(pushBlocker()).toBe(reason)
        expect(await turnPushOn()).toEqual({ ok: false, reason })
        expect(events).toEqual([])
    })

    test('a browser that can has no reason', () => {
        expect(pushBlocker()).toBeNull()
    })

    test.each([
        ['an untrusted certificate', () => { registerFails = Object.assign(new Error('x'), { name: 'SecurityError' }) }, 'certificate'],
        ['a worker that does not register', () => { registerFails = new Error('x') }, 'subscribeFailed'],
        ['a subscribe that fails', () => { subscribeFails = true }, 'subscribeFailed'],
        ['a server that cannot save', () => { answers['POST /api/push/devices'] = () => ({ status: 500, body: { code: 'push-write-failed' } }) }, 'saveFailed'],
        ['an unreadable server file', () => { answers['POST /api/push/key'] = () => ({ status: 409, body: { code: 'push-unreadable' } }) }, 'unreadable'],
    ] as const)('%s leaves no subscription, no worker and no mark', async (_name, arrange, reason) => {
        arrange()
        expect(await turnPushOn()).toEqual({ ok: false, reason })
        nothingLeft()
    })

    test('a subscribe that never ends gives subscribeFailed after its limit', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
        try {
            class Hanging extends FakeRegistration {
                pushManager = { getSubscription: async () => null, subscribe: () => new Promise<FakeSubscription>(() => { }) }
            }
            registration = new Hanging()
            const result = turnPushOn()
            await vi.advanceTimersByTimeAsync(30_000)
            expect(await result).toEqual({ ok: false, reason: 'subscribeFailed' })
        } finally {
            vi.useRealTimers()
        }
    })

    test('a key that changed between the key request and the add is taken again once', async () => {
        const keys = [KEY_A, KEY_B]
        answers['POST /api/push/key'] = () => ({ status: 200, body: { publicKey: keys.shift() ?? KEY_B } })
        serverKey = KEY_B

        expect(await turnPushOn()).toEqual({ ok: true })
        expect(readPushMark()).toEqual({ id: ID, key: KEY_B })
        expect(events.filter((each) => each === 'subscribe' || each === 'unsubscribe')).toEqual(['subscribe', 'unsubscribe', 'subscribe'])
    })
})

describe('the reminder switch and texts', () => {
    const stored = (value: unknown) => localStorage.setItem(REMIND_NODE_KEY, typeof value === 'string' ? value : JSON.stringify(value))

    test.each([
        ['no store yet', () => { }, true],
        ['the switch off', () => stored({ v: 1, remind: { notify: false } }), false],
        ['the switch on', () => stored({ v: 1, remind: { notify: true } }), true],
    ] as const)('%s: the add and the refresh carry it, with the reminder texts', async (_name, arrange, expected) => {
        arrange()
        await turnPushOn()
        await checkPush()

        const sent = calls.filter((call) => call.url.startsWith('/api/push/devices'))
        expect(sent).toHaveLength(2)
        for (const call of sent) {
            expect(call.body?.reminders).toBe(expected)
            expect(call.body?.texts).toMatchObject({ remind: language.reminders.notificationTitle, remindLate: '{text}\n(due {due})' })
        }
    })

    test.each([
        ['an unreadable store', '{'],
        ['an unreadable switch', { v: 1, remind: { notify: 'yes' } }],
    ])('%s leaves the switch out', async (_name, value) => {
        stored(value)
        await turnPushOn()
        await checkPush()

        const sent = calls.filter((call) => call.url.startsWith('/api/push/devices'))
        expect(sent).toHaveLength(2)
        for (const call of sent) {
            expect(call.body).not.toHaveProperty('reminders')
        }
    })
})

describe('turning push off', () => {
    test('ends it here and then deletes the device', async () => {
        turnedOn()
        await turnPushOff()
        nothingLeft()
        expect(events).toEqual(['unsubscribe', 'unregister', `DELETE /api/push/devices/${ID}`])
    })

    test('works when the server cannot be reached', async () => {
        turnedOn()
        setNodeRunnerTransportForTests({ fetch: async () => { throw new TypeError('offline') }, authHeader: async () => 'auth' })
        await turnPushOff()
        nothingLeft()
    })
})

describe('the check of a page start', () => {
    test('without a mark it does nothing', async () => {
        expect(await checkPush()).toBe('off')
        expect(events).toEqual([])
        expect(container.getRegistration).not.toHaveBeenCalled()
    })

    test('a refresh updates the texts of the current language and registers nothing', async () => {
        turnedOn()
        changeLanguage('ko')

        expect(await checkPush()).toBe('on')

        expect(requests()).toEqual([`POST /api/push/devices/${ID}`])
        expect(calls[0].body).toMatchObject({ key: KEY_A, texts: { waiting: language.scheduledRuns.pauseNotice(1), blocked: language.scheduledRuns.toolsBlocked } })
        expect(language.scheduledRuns.toolsBlocked).not.toBe('A scheduled run was blocked from using some tools')
        expect(container.register).not.toHaveBeenCalled()
        expect(requestPermission).not.toHaveBeenCalled()
        expect(readPushMark()).toEqual({ id: ID, key: KEY_A })
    })

    test.each([
        ['a withdrawn permission', () => { permission = 'default' }],
        ['a missing registration', () => { registration = null }],
    ])('%s turns push off here and deletes the device, without a word', async (_name, arrange) => {
        turnedOn()
        arrange()
        expect(await checkPush()).toBe('off')
        expect(readPushMark()).toBeNull()
        expect(requests()).toEqual([`DELETE /api/push/devices/${ID}`])
        expect(container.register).not.toHaveBeenCalled()
        expect(requestPermission).not.toHaveBeenCalled()
    })

    test('a subscription the browser ended turns push off here, deletes the device and is to be told', async () => {
        turnedOn()
        subscription = null
        expect(await checkPush()).toBe('removed')
        nothingLeft()
        expect(requests()).toEqual([`DELETE /api/push/devices/${ID}`])
        expect(subscribeCount).toBe(0)
    })

    test('a device removed on the server turns push off here, is to be told once and does not come back', async () => {
        turnedOn()
        answers[`POST /api/push/devices/${ID}`] = () => ({ status: 404, body: { code: 'push-device-gone' } })

        const both = await Promise.all([checkPush(), checkPush()])

        expect(both).toEqual(['removed', 'off'])
        nothingLeft()
        expect(requests()).toEqual([`POST /api/push/devices/${ID}`])
        expect(await checkPush()).toBe('off')
    })

    test('a changed server key subscribes again with the new key and adds the device', async () => {
        turnedOn()
        serverKey = KEY_B

        const both = await Promise.all([checkPush(), checkPush()])

        expect(both).toEqual(['on', 'on'])
        expect(readPushMark()).toEqual({ id: ID, key: KEY_B })
        expect(subscribeCount).toBe(1)
        expect(subscription?.key).toBe(KEY_B)
        expect(container.register).not.toHaveBeenCalled()
        expect(requestPermission).not.toHaveBeenCalled()
        const added = calls.find((call) => call.url === '/api/push/devices')
        expect(added?.body).toMatchObject({ key: KEY_B, name: defaultDeviceName() })
        expect(added?.body).not.toHaveProperty('replaces')
    })

    test.each([
        ['an unreadable server file', 409, { code: 'push-unreadable' }, 'unreadable'],
        ['a server error', 500, { code: 'push-io' }, 'later'],
        ['a server without push', 404, null, 'later'],
    ] as const)('%s keeps everything', async (_name, status, body, expected) => {
        turnedOn()
        answers[`POST /api/push/devices/${ID}`] = () => ({ status, body })
        expect(await checkPush()).toBe(expected)
        expect(readPushMark()).not.toBeNull()
        expect(subscription).not.toBeNull()
    })

    test('a browser call that fails keeps everything and does not reject', async () => {
        turnedOn()
        container.getRegistration.mockImplementationOnce(async () => { throw new Error('x') })
        expect(await checkPush()).toBe('later')
        expect(readPushMark()).not.toBeNull()
    })
})

describe('the toast of a push turned off without the person asking', () => {
    const toasts = () => toastHost.visible.map((toast) => ({ kind: toast.kind, text: toast.text }))
    const told = [{ kind: 'warning', text: language.pushNotices.turnedOff }]
    const gone = () => ({ status: 404, body: { code: 'push-device-gone' } })

    test.each([
        ['a device removed on the server', () => { answers[`POST /api/push/devices/${ID}`] = gone }],
        ['a subscription the browser ended', () => { subscription = null }],
    ])('%s posts one warning, also with two tabs, and none at the next start', async (_name, arrange) => {
        turnedOn()
        arrange()
        await Promise.all([checkPush(), checkPush()])
        expect(toasts()).toEqual(told)
        resetToastHostForTests()
        await checkPush()
        expect(toasts()).toEqual([])
    })

    test.each([
        ['a refresh that works', () => { }],
        ['a changed server key', () => { serverKey = KEY_B }],
        ['a withdrawn permission', () => { permission = 'default' }],
        ['a missing registration', () => { registration = null }],
        ['an unreadable server file', () => { answers[`POST /api/push/devices/${ID}`] = () => ({ status: 409, body: { code: 'push-unreadable' } }) }],
        ['a server error', () => { answers[`POST /api/push/devices/${ID}`] = () => ({ status: 500, body: { code: 'push-io' } }) }],
    ])('%s posts nothing', async (_name, arrange) => {
        turnedOn()
        arrange()
        await checkPush()
        expect(toasts()).toEqual([])
    })

    test('Turn off and a test that finds this device gone post nothing', async () => {
        turnedOn()
        await turnPushOff()
        turnedOn()
        answers[`POST /api/push/devices/${ID}/test`] = () => ({ status: 200, body: { result: 'gone' } })
        await testPushDevice(ID, 'hello')
        expect(await checkPush()).toBe('off')
        expect(toasts()).toEqual([])
    })
})

describe('the device routes', () => {
    test.each([
        [200, { state: 'ok', devices: [{ id: ID, name: 'n', addedAt: 1 }] }, { state: 'ok', devices: [{ id: ID, name: 'n', addedAt: 1 }] }],
        [200, { state: 'unreadable', devices: [] }, { state: 'unreadable' }],
        [404, null, { state: 'no-push' }],
        [500, { code: 'push-io' }, { state: 'failed' }],
    ])('the list from a %i answer', async (status, body, expected) => {
        answers['GET /api/push'] = () => ({ status, body })
        expect(await listPushDevices()).toEqual(expected)
    })

    test('rename and remove say gone, unreadable or failed', async () => {
        answers[`POST /api/push/devices/${ID}/name`] = (call) => ({ status: 200, body: { ok: call.body?.name === 'phone' } })
        expect(await renamePushDevice(ID, 'phone')).toBe('ok')
        answers[`DELETE /api/push/devices/${ID}`] = () => ({ status: 409, body: { code: 'push-unreadable' } })
        expect(await removePushDevice(ID)).toBe('unreadable')
        answers[`DELETE /api/push/devices/${ID}`] = () => ({ status: 500, body: null })
        expect(await removePushDevice(ID)).toBe('failed')
    })

    test('a test that finds this device gone turns push off here', async () => {
        turnedOn()
        answers[`POST /api/push/devices/${ID}/test`] = () => ({ status: 200, body: { result: 'gone' } })
        expect(await testPushDevice(ID, 'hello')).toBe('gone')
        expect(calls[0].body).toEqual({ text: 'hello' })
        nothingLeft()
    })

    test('a test of another device keeps push on here', async () => {
        turnedOn()
        const other = 'e'.repeat(32)
        answers[`POST /api/push/devices/${other}/test`] = () => ({ status: 404, body: { code: 'push-device-gone' } })
        expect(await testPushDevice(other, 'hello')).toBe('gone')
        expect(readPushMark()).not.toBeNull()
        answers[`POST /api/push/devices/${other}/test`] = () => ({ status: 200, body: { result: 'sent' } })
        expect(await testPushDevice(other, 'hello')).toBe('sent')
    })
})

describe('the name of a device', () => {
    test('is browser and system', () => {
        vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Linux; Android 10) AppleWebKit/537.36 Chrome/130 Mobile Safari/537.36')
        expect(defaultDeviceName()).toBe('Chrome, Android')
    })
})
