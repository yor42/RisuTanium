import { language } from 'src/lang'
import { readNotificationStatus, requestNotifications } from 'src/ts/gui/notificationPermission'
import { isIOS } from 'src/ts/platform'
import { nodeRequest } from 'src/ts/process/utility/schedules/nodeRunnerTransport'
import { readNodeRemind } from 'src/ts/process/utility/schedules/remindArmsLocal'
import { postToast } from 'src/ts/toast/toastHost.svelte'
import { clearPushMark, readPushMark, writePushMark, type PushMark } from './pushMark'

/**
 * Turning browser push on and off for this browser, the check of a page start, and the device routes of the Node server.
 * Only `turnPushOn`, from a press, registers a worker or asks for the permission. Every change of this browser's push state
 * runs under one Web Lock, so two tabs do not work on it at once.
 */

const LOCK_NAME = 'risu-push'
const WORKER_URL = '/push-sw.js'
const DEVICES_PATH = '/api/push/devices'
const WORKER_LIMIT_MS = 10_000
/** A push service that cannot be reached would otherwise leave the press without an answer. */
const SUBSCRIBE_LIMIT_MS = 30_000

/** Why this page cannot turn push on at all. */
export type PushBlocker = 'needsHttps' | 'needsHomeScreen' | 'unsupported' | 'denied'
export type TurnOnFailure = PushBlocker | 'dismissed' | 'certificate' | 'subscribeFailed' | 'saveFailed' | 'unreadable'
export type TurnOnResult = { ok: true } | { ok: false, reason: TurnOnFailure }
/** `removed`: push was turned off here without the person asking, and `checkPush` has told them. `off` says nothing. */
export type PushCheck = 'on' | 'off' | 'removed' | 'unreadable' | 'later'

export type PushDevice = { id: string, name: string, addedAt: number }
export type PushDeviceList =
    | { state: 'ok', devices: PushDevice[] }
    | { state: 'unreadable' }
    /** A server without push; the section is not shown. */
    | { state: 'no-push' }
    | { state: 'failed' }
export type PushChange = 'ok' | 'gone' | 'unreadable' | 'failed'
export type PushTestResult = 'sent' | 'gone' | 'signed-out' | 'blocked' | 'busy' | 'refused' | 'unreachable' | 'failed'

const TEST_RESULTS: readonly PushTestResult[] = ['sent', 'gone', 'signed-out', 'blocked', 'busy', 'refused', 'unreachable']

type Answer = { status: number, code: string | null, body: Record<string, unknown> }
type Subscribed = { endpoint: string, p256dh: string, auth: string }

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Null when no answer came. */
async function ask(method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown): Promise<Answer | null> {
    try {
        const answer = await nodeRequest(method, path, body)
        const record = isRecord(answer.body) ? answer.body : {}
        return { status: answer.status, code: typeof record.code === 'string' ? record.code : null, body: record }
    } catch (error) {
        console.error('Push: The server could not be reached:', error)
        return null
    }
}

const devicePath = (id: string): string => `${DEVICES_PATH}/${encodeURIComponent(id)}`

/**
 * The titles a push of a waiting question, of a blocked step and of a reminder carries, and the body of a late reminder with
 * its `{text}` and `{due}` left for the server to fill, in this page's language.
 */
function noticeTexts(): { waiting: string, blocked: string, remind: string, remindLate: string } {
    return {
        waiting: language.scheduledRuns.pauseNotice(1), blocked: language.scheduledRuns.toolsBlocked,
        remind: language.reminders.notificationTitle, remindLate: language.reminders.notificationLate('{text}', '{due}'),
    }
}

/** This browser's reminder switch for the server, left out while the browser cannot say, which keeps what the server holds. */
async function reminderSwitch(): Promise<{ reminders?: boolean }> {
    const read = await readNodeRemind()
    if (read.mode === 'absent') {
        return { reminders: true }
    }
    return read.mode === 'loaded' && read.notify.kind === 'ok' ? { reminders: read.notify.notify } : {}
}

/** Browser and system, as the list names a device until the person renames it. */
export function defaultDeviceName(): string {
    const ua = navigator.userAgent
    const browser = /Edg(e|A|iOS)?\//.test(ua) ? 'Edge'
        : /OPR\//.test(ua) ? 'Opera'
            : /SamsungBrowser\//.test(ua) ? 'Samsung Internet'
                : /Firefox\/|FxiOS\//.test(ua) ? 'Firefox'
                    : /Chrome\/|CriOS\//.test(ua) ? 'Chrome'
                        : /Safari\//.test(ua) ? 'Safari' : 'Browser'
    const system = /Android/.test(ua) ? 'Android'
        : isIOS() ? 'iOS'
            : /Windows/.test(ua) ? 'Windows'
                : /CrOS/.test(ua) ? 'ChromeOS'
                    : /Mac OS X/.test(ua) ? 'macOS'
                        : /Linux/.test(ua) ? 'Linux' : ''
    return system === '' ? browser : `${browser}, ${system}`
}

export function pushBlocker(): PushBlocker | null {
    if (typeof isSecureContext === 'undefined' || !isSecureContext) {
        return 'needsHttps'
    }
    const manager = typeof PushManager !== 'undefined'
    if (!manager && isIOS()) {
        return 'needsHomeScreen'
    }
    if (!manager || navigator.serviceWorker === undefined || typeof Notification === 'undefined') {
        return 'unsupported'
    }
    return readNotificationStatus() === 'denied' ? 'denied' : null
}

async function locked<T>(run: () => Promise<T>): Promise<T> {
    const locks = navigator.locks
    return locks === undefined ? await run() : await locks.request(LOCK_NAME, run)
}

async function limited<T>(work: Promise<T>, ms: number): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('timed out')), ms)
    })
    try {
        return await Promise.race([work, late])
    } finally {
        clearTimeout(timer)
    }
}

function bytesOf(base64url: string): Uint8Array<ArrayBuffer> {
    return Uint8Array.from(atob(base64url.replace(/-/g, '+').replace(/_/g, '/')), (char) => char.charCodeAt(0))
}

function textOf(bytes: ArrayBuffer): string {
    return btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function subscribedOf(subscription: PushSubscription): Subscribed | null {
    const { endpoint, keys } = subscription.toJSON()
    const p256dh = keys?.p256dh
    const auth = keys?.auth
    return typeof endpoint === 'string' && typeof p256dh === 'string' && typeof auth === 'string' ? { endpoint, p256dh, auth } : null
}

/** The subscription for the server's key: one made with another key is ended first. */
async function subscribeWith(key: string): Promise<PushSubscription> {
    const registration = await limited(navigator.serviceWorker.ready, WORKER_LIMIT_MS)
    const existing = await registration.pushManager.getSubscription()
    if (existing !== null) {
        const used = existing.options?.applicationServerKey
        if (!used || textOf(used) !== key) {
            await existing.unsubscribe()
        }
    }
    return await limited(registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytesOf(key) }), SUBSCRIBE_LIMIT_MS)
}

/** Subscribes this browser, stores it on the server and writes the mark. A key that changes on the way is read once more. */
async function addThisBrowser(name: string): Promise<TurnOnResult> {
    for (let attempt = 0; attempt < 2; attempt++) {
        const keyAnswer = await ask('POST', '/api/push/key')
        const key = keyAnswer?.status === 200 ? keyAnswer.body.publicKey : null
        if (typeof key !== 'string') {
            return { ok: false, reason: keyAnswer?.code === 'push-unreadable' ? 'unreadable' : 'saveFailed' }
        }
        let subscribed: Subscribed | null
        try {
            subscribed = subscribedOf(await subscribeWith(key))
        } catch (error) {
            console.error('Push: This browser could not subscribe:', error)
            return { ok: false, reason: 'subscribeFailed' }
        }
        if (subscribed === null) {
            return { ok: false, reason: 'subscribeFailed' }
        }
        const added = await ask('POST', DEVICES_PATH, { key, ...subscribed, name, texts: noticeTexts(), ...await reminderSwitch() })
        const id = added?.status === 200 ? added.body.id : null
        if (typeof id === 'string') {
            try {
                writePushMark({ id, key })
            } catch (error) {
                console.error('Push: The mark could not be written:', error)
                await ask('DELETE', devicePath(id))
                return { ok: false, reason: 'subscribeFailed' }
            }
            return { ok: true }
        }
        if (added?.code !== 'push-key-changed') {
            return { ok: false, reason: added?.code === 'push-unreadable' ? 'unreadable' : 'saveFailed' }
        }
    }
    return { ok: false, reason: 'saveFailed' }
}

/** Ends the subscription, the worker and the mark of this browser. Each step is tried whatever the one before did. */
async function dropHere(): Promise<void> {
    try {
        const registration = await navigator.serviceWorker?.getRegistration('/')
        if (registration !== undefined) {
            try {
                await (await registration.pushManager.getSubscription())?.unsubscribe()
            } catch (error) {
                console.error('Push: The subscription could not be ended:', error)
            }
            await registration.unregister()
        }
    } catch (error) {
        console.error('Push: The worker could not be removed:', error)
    }
    clearPushMark()
}

/**
 * Turns push on, from a press. The permission is asked before any other wait, because a browser may take the question only
 * straight from a press. A step that fails after that leaves no subscription, no worker and no mark.
 */
export async function turnPushOn(name: string = defaultDeviceName()): Promise<TurnOnResult> {
    const blocker = pushBlocker()
    if (blocker !== null) {
        return { ok: false, reason: blocker }
    }
    const permission = await requestNotifications()
    if (permission !== 'granted') {
        return { ok: false, reason: permission === 'denied' ? 'denied' : permission === 'default' ? 'dismissed' : 'unsupported' }
    }
    return await locked(async () => {
        try {
            await navigator.serviceWorker.register(WORKER_URL, { scope: '/' })
        } catch (error) {
            console.error('Push: The worker could not be registered:', error)
            const untrusted = error instanceof Error && error.name === 'SecurityError'
            return { ok: false, reason: untrusted ? 'certificate' : 'subscribeFailed' }
        }
        const result = await addThisBrowser(name)
        if (result.ok === false) {
            await dropHere()
        }
        return result
    })
}

async function turnOffLocked(mark: PushMark): Promise<void> {
    await dropHere()
    // A server that cannot be reached leaves the entry: its next push finds the subscription gone and removes it.
    await ask('DELETE', devicePath(mark.id))
}

/** Turns push off here first, then deletes the device on the server. */
export async function turnPushOff(): Promise<void> {
    await locked(async () => {
        const mark = readPushMark()
        if (mark !== null) {
            await turnOffLocked(mark)
        }
    })
}

async function checkHere(): Promise<PushCheck> {
    const mark = readPushMark()
    if (mark === null) {
        return 'off'
    }
    const container = navigator.serviceWorker
    if (container === undefined) {
        return 'later'
    }
    const registration = await container.getRegistration('/')
    if (registration === undefined || readNotificationStatus() !== 'granted') {
        await turnOffLocked(mark)
        return 'off'
    }
    const subscription = await registration.pushManager.getSubscription()
    if (subscription === null) {
        await turnOffLocked(mark)
        return 'removed'
    }
    const subscribed = subscribedOf(subscription)
    if (subscribed === null) {
        return 'later'
    }
    const answer = await ask('POST', devicePath(mark.id), { key: mark.key, ...subscribed, texts: noticeTexts(), ...await reminderSwitch() })
    if (answer?.status === 200) {
        return 'on'
    }
    if (answer?.code === 'push-key-changed') {
        const renewed = await addThisBrowser(defaultDeviceName())
        if (renewed.ok === false) {
            return renewed.reason === 'unreadable' ? 'unreadable' : 'later'
        }
        return 'on'
    }
    if (answer?.code === 'push-device-gone') {
        await dropHere()
        return 'removed'
    }
    return answer?.code === 'push-unreadable' ? 'unreadable' : 'later'
}

/**
 * The check of a page start and of the Settings part: it refreshes this device's entry, renews the subscription after the
 * server's key changed, and turns push off here when the browser or the server no longer has it. It never registers a worker
 * and never asks for the permission. It never rejects. `removed` posts one warning toast, which stays until it is closed
 * because the page may have started in the background; the mark is gone then, so no later check posts it again.
 */
export async function checkPush(): Promise<PushCheck> {
    if (readPushMark() === null) {
        return 'off'
    }
    try {
        const result = await locked(checkHere)
        if (result === 'removed') {
            postToast({ kind: 'warning', text: language.pushNotices.turnedOff })
        }
        return result
    } catch (error) {
        console.error('Push: This device could not be checked:', error)
        return 'later'
    }
}

function deviceOf(value: unknown): PushDevice[] {
    return isRecord(value) && typeof value.id === 'string' && typeof value.name === 'string' && typeof value.addedAt === 'number'
        ? [{ id: value.id, name: value.name, addedAt: value.addedAt }]
        : []
}

export async function listPushDevices(): Promise<PushDeviceList> {
    const answer = await ask('GET', '/api/push')
    if (answer === null) {
        return { state: 'failed' }
    }
    if (answer.status === 404 && !answer.code?.startsWith('push-')) {
        return { state: 'no-push' }
    }
    if (answer.status !== 200 || !Array.isArray(answer.body.devices)) {
        return { state: 'failed' }
    }
    if (answer.body.state === 'unreadable') {
        return { state: 'unreadable' }
    }
    const devices: unknown[] = answer.body.devices
    return { state: 'ok', devices: devices.flatMap(deviceOf) }
}

function changeOf(answer: Answer | null): PushChange {
    if (answer?.status === 200) {
        return 'ok'
    }
    if (answer?.code === 'push-device-gone') {
        return 'gone'
    }
    return answer?.code === 'push-unreadable' ? 'unreadable' : 'failed'
}

export async function renamePushDevice(id: string, name: string): Promise<PushChange> {
    return changeOf(await ask('POST', `${devicePath(id)}/name`, { name }))
}

/** Removes another device. This browser's own is turned off with `turnPushOff`. */
export async function removePushDevice(id: string): Promise<PushChange> {
    return changeOf(await ask('DELETE', devicePath(id)))
}

/** Sends one test notice titled `text`. A push service that has given up this browser's subscription turns push off here. */
export async function testPushDevice(id: string, text: string): Promise<PushTestResult> {
    const answer = await ask('POST', `${devicePath(id)}/test`, { text })
    const result = answer?.code === 'push-device-gone' ? 'gone' : TEST_RESULTS.find((known) => known === answer?.body.result) ?? 'failed'
    if (result === 'gone') {
        await locked(async () => {
            if (readPushMark()?.id === id) {
                await dropHere()
            }
        })
    }
    return result
}
