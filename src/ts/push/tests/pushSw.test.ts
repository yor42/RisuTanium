/**
 * The real `public/push-sw.js`, run against a stand-in `self`. Its `matchAll` leaves out windows the worker does not control
 * unless asked, as browsers do.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeEach, describe, expect, test, vi } from 'vitest'

const source = readFileSync(resolve(__dirname, '../../../../public/push-sw.js'), 'utf8')

type Client = { url: string, controlled: boolean, focus: () => Promise<void>, postMessage: (message: unknown) => void }
type Shown = { title: string, options: { body?: string, tag?: string, icon?: string, data?: { open: string, at: number } } }

const listeners = new Map<string, (event: unknown) => void>()
const shown: Shown[] = []
const opened: string[] = []
let windows: Client[] = []
const skipWaiting = vi.fn()

const self = {
    skipWaiting,
    addEventListener: (type: string, listener: (event: unknown) => void) => { listeners.set(type, listener) },
    registration: { showNotification: async (title: string, options: Shown['options']) => { shown.push({ title, options }) } },
    clients: {
        matchAll: async (options: { type: string, includeUncontrolled?: boolean }) => windows.filter((client) => options.includeUncontrolled === true || client.controlled),
        openWindow: async (url: string) => { opened.push(url) },
    },
}

async function dispatch(type: string, event: Record<string, unknown>): Promise<void> {
    const pending: Array<Promise<unknown>> = []
    listeners.get(type)?.({ ...event, waitUntil: (work: Promise<unknown>) => { pending.push(work) } })
    await Promise.all(pending)
}

const push = (payload: string | null) => dispatch('push', { data: payload === null ? null : { json: () => JSON.parse(payload) } })
const press = async (data: unknown) => {
    const close = vi.fn()
    await dispatch('notificationclick', { notification: { data, close } })
    return close
}
const client = (url: string, extra: Partial<Client> = {}): Client => ({ url, controlled: true, focus: vi.fn(async () => { }), postMessage: vi.fn(), ...extra })

beforeEach(() => {
    listeners.clear()
    shown.length = 0
    opened.length = 0
    windows = []
    skipWaiting.mockClear()
    new Function('self', source)(self)
})

describe('push', () => {
    test('a valid push is shown with its fields, the icon and the data of a press', async () => {
        await push(JSON.stringify({ v: 1, title: 'Waiting', body: 'Tidy', tag: 'risu-pause-k', open: 'pause:k' }))
        expect(shown).toHaveLength(1)
        expect(shown[0].title).toBe('Waiting')
        expect(shown[0].options).toMatchObject({ body: 'Tidy', tag: 'risu-pause-k', icon: '/logo_192.png', data: { open: 'pause:k' } })
        expect(shown[0].options.data.at).toBeGreaterThan(0)
    })

    test.each([
        ['no data', null],
        ['not JSON', '{nope'],
        ['a newer version', JSON.stringify({ v: 2, title: 'x' })],
        ['no title', JSON.stringify({ v: 1, body: 'x' })],
        ['an empty title', JSON.stringify({ v: 1, title: '' })],
        ['null', 'null'],
    ])('%s shows exactly one notice with the app\'s name and no text', async (_name, payload) => {
        await push(payload)
        expect(shown.map((each) => each.title)).toEqual(['RisuTanium'])
        expect(shown[0].options.body).toBeUndefined()
        expect(shown[0].options.data?.open).toBe('')
    })
})

describe('the worker', () => {
    test('listens for install, push and a press only, and takes over at once', async () => {
        expect([...listeners.keys()].sort()).toEqual(['install', 'notificationclick', 'push'])
        await dispatch('install', {})
        expect(skipWaiting).toHaveBeenCalled()
    })
})

describe('a press', () => {
    test('tells an open window of the app, also one the worker does not control, skipping the runner page and the download helper', async () => {
        const runner = client('https://host/#risu-runner')
        const helper = client('https://host/streamsaver/mitm.html')
        const app = client('https://host/', { controlled: false })
        windows = [runner, helper, app]

        const close = await press({ open: 'pause:k' })

        expect(close).toHaveBeenCalled()
        expect(app.focus).toHaveBeenCalled()
        expect(app.postMessage).toHaveBeenCalledWith({ type: 'risu-push-open', open: 'pause:k' })
        expect(runner.focus).not.toHaveBeenCalled()
        expect(helper.focus).not.toHaveBeenCalled()
        expect(opened).toEqual([])
    })

    test.each([
        ['no window of the app', () => [client('https://host/#risu-runner')]],
        ['a window that cannot be focused', () => [client('https://host/', { focus: vi.fn(async () => { throw new Error('no') }) })]],
    ])('%s opens the address that carries the target', async (_name, make) => {
        windows = make()
        await press({ open: 'blocked:c 1' })
        expect(opened).toEqual(['/#risu-notice=blocked%3Ac%201'])
    })

    test('without a target the app is opened plainly', async () => {
        await press({ open: '' })
        await press(null)
        expect(opened).toEqual(['/', '/'])
    })
})
