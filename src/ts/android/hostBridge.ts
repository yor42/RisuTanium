/**
 * Page side of the Android host channel. When the host injects one message object into the
 * app's main frame, the system-bar, gesture-inset, keep-alive, reply-notification and opened-files bridges all go
 * through it as JSON strings; otherwise each caller gets the separate host object it used
 * before, unchanged. Every export prefers the channel, so a caller never touches both.
 *
 * Messages to the host: `{bridge, method, args}` plus an `id` on a take. Messages from the
 * host: `{event:'gestureInset', value}`, `{event:'ime', visible, height}` and `{id, result, through}` for a take. The host
 * ignores a message it does not understand, so a bad value never throws here either.
 */
import type { KeepAliveHostObject } from './keepAliveService'
import type { ReplyNotificationsHost } from './replyNotifications.svelte'

interface HostMessageEvent {
    data: unknown
}

type HostMessageListener = (event: HostMessageEvent) => void

/** The object the host injects: strings out through `postMessage`, strings in through `message` events. */
export interface HostChannel {
    postMessage(message: string): void
    addEventListener?(type: 'message', listener: HostMessageListener): void
    removeEventListener?(type: 'message', listener: HostMessageListener): void
    onmessage?: HostMessageListener | null
}

declare global {
    interface Window {
        /** Android host: the main-frame message channel. Absent elsewhere and where the separate host objects are used. */
        __risuTaniumHost?: HostChannel
        /** Android host, separate-object mode: sets or clears the window flag that keeps the screen on. Absent elsewhere. */
        __risuTaniumKeepScreenOn?: { set?: (on: boolean) => unknown }
        /**
         * Android host, separate-object mode: the capture of the chooser a `.bin` pick opened. Exposed to every frame, so a
         * frame can replace the arm or read the captured link strings; whether it can also load their bytes is not verified.
         */
        __risuTaniumImportPickHost?: {
            arm(token: string): boolean
            take(token: string): string
            /** Every captured link as JSON array text; absent on an older host. */
            takeAll?(token: string): string
        }
    }
}

/** The keyboard as the host reports it: `height` is the space it takes from the page, in CSS px. */
export interface ImeState {
    visible: boolean
    height: number
}

/** The host's keyboard state: `read` is null until the host has reported one, and `subscribe` returns its unsubscribe. */
export interface HostIme {
    read(): ImeState | null
    subscribe(listener: (state: ImeState) => void): () => void
}

/** One take of the host's opened-files queue. */
export interface OpenedFilesTake {
    raw: unknown
    /** True when the host keeps the batches until `confirm` is called; false when the take already removed them. */
    held: boolean
    /** Tells the host the batches were received. A no-op when nothing is held. */
    confirm(): void
}

/** The parsed reply a pending call is settled with. */
type HostReply = Record<string, unknown>

/**
 * One call waiting on the host. A take is answered by a reply without a `method`; a request only by a reply
 * that names exactly its `method`. Anything else with the same id is ignored, so a reply never settles a call
 * of the other kind.
 */
interface PendingCall {
    id: number
    kind: 'take' | 'request'
    method?: string
    /** Null when the channel went away before the reply. */
    settle(reply: HostReply | null): void
}

/** A request on the channel: the reply, and `cancel` to stop waiting without settling it. */
export interface HostRequest {
    reply: Promise<HostReply | null>
    cancel(): void
}

const MAX_REQUEST_ID = 2147483647

let bound: HostChannel | null = null
let detachBound: (() => void) | null = null
let cachedInset = 0
let cachedIme: ImeState | null = null
let cachedTouchExploration: boolean | null = null
const imeListeners = new Set<(state: ImeState) => void>()
let nextCallId = initialCallId()
let pending: PendingCall[] = []

/**
 * A random start in 1..2^30, so a reply meant for an earlier document of this origin is unlikely to carry a
 * pending id of this one. The 30-bit limit leaves room to count up to the wrap at 2^31-1.
 */
function initialCallId(): number {
    const draw = new Uint32Array(1)
    try {
        globalThis.crypto.getRandomValues(draw)
    } catch {
        draw[0] = Math.floor(Math.random() * 0x40000000)
    }
    return 1 + (draw[0] & 0x3fffffff)
}

function takeCallId(): number {
    const id = nextCallId
    nextCallId = id >= MAX_REQUEST_ID ? 1 : id + 1
    return id
}

function send(channel: HostChannel, message: { bridge: string; method: string; args: unknown[]; id?: number }): void {
    // Called as a method: the host object needs its receiver.
    channel.postMessage(JSON.stringify(message))
}

/** Bytes received of the update download, and the total the host expects. */
export interface AppUpdateProgress {
    received: number
    total: number
}

const appUpdateProgressListeners = new Set<(progress: AppUpdateProgress) => void>()

/** One text-to-speech event of the host: `id` names the utterance, `code` the error or the stop reason. */
export interface TtsHostEvent {
    id: string
    type: 'start' | 'done' | 'error' | 'stop'
    code?: string
}

/** A listener hears each event, and `null` once when the channel is released, because no event can follow. */
export type TtsEventListener = (event: TtsHostEvent | null) => void

const ttsListeners = new Set<TtsEventListener>()

/** The host's event for one utterance, or null unless it has a string id, a known type and a string or absent code. */
function readTtsEvent(reply: Record<string, unknown>): TtsHostEvent | null {
    const { id, type, code } = reply
    if (typeof id !== 'string' || (type !== 'start' && type !== 'done' && type !== 'error' && type !== 'stop')) {
        return null
    }
    if (code === undefined) {
        return { id, type }
    }
    return typeof code === 'string' ? { id, type, code } : null
}

/** Listens for the host's text-to-speech events; the returned function stops the delivery. Cleared when the channel is released. */
export function subscribeTtsEvents(listener: TtsEventListener): () => void {
    bind()
    ttsListeners.add(listener)
    return () => {
        ttsListeners.delete(listener)
    }
}

let pageNonce: string | null = null

/**
 * The nonce of this document: 16 random bytes in hex, drawn at the first call and never at module load. The host keys a
 * page's speech on it, so a command of an earlier document of this origin is told apart from this one's.
 */
export function hostPageNonce(): string {
    if (pageNonce === null) {
        const draw = new Uint8Array(16)
        try {
            globalThis.crypto.getRandomValues(draw)
        } catch {
            for (let index = 0; index < draw.length; index += 1) {
                draw[index] = Math.floor(Math.random() * 256)
            }
        }
        pageNonce = Array.from(draw, (byte) => byte.toString(16).padStart(2, '0')).join('')
    }
    return pageNonce
}

/** A progress report, or null unless both fields are integers with 0 <= received <= total. */
function readAppUpdateProgress(received: unknown, total: unknown): AppUpdateProgress | null {
    if (typeof received !== 'number' || typeof total !== 'number' || !Number.isInteger(received) || !Number.isInteger(total)) {
        return null
    }
    if (received < 0 || received > total) {
        return null
    }
    return { received, total }
}

/** Listens for the host's update download progress; the returned function stops the delivery. */
export function subscribeAppUpdateProgress(listener: (progress: AppUpdateProgress) => void): () => void {
    appUpdateProgressListeners.add(listener)
    return () => {
        appUpdateProgressListeners.delete(listener)
    }
}

/** A keyboard state from the host, or null when either field is not what the host sends. */
function readImeState(visible: unknown, height: unknown): ImeState | null {
    if (typeof visible !== 'boolean' || typeof height !== 'number' || !Number.isFinite(height) || height < 0) {
        return null
    }
    return { visible, height }
}

function onHostMessage(event: HostMessageEvent): void {
    if (typeof event?.data !== 'string') {
        return
    }
    let parsed: unknown
    try {
        parsed = JSON.parse(event.data)
    } catch {
        return
    }
    if (typeof parsed !== 'object' || parsed === null) {
        return
    }
    const reply = parsed as Record<string, unknown>
    if (reply.event === 'appUpdateProgress') {
        const progress = readAppUpdateProgress(reply.received, reply.total)
        if (progress) {
            for (const listener of [...appUpdateProgressListeners]) {
                listener(progress)
            }
        }
        return
    }
    if (reply.event === 'gestureInset') {
        const value = reply.value
        if (typeof value === 'number' && Number.isFinite(value)) {
            cachedInset = value
        }
        return
    }
    if (reply.event === 'ime') {
        const state = readImeState(reply.visible, reply.height)
        if (state) {
            cachedIme = state
            for (const listener of [...imeListeners]) {
                listener(state)
            }
        }
        return
    }
    if (reply.event === 'touchExploration') {
        if (typeof reply.enabled === 'boolean') {
            cachedTouchExploration = reply.enabled
        }
        return
    }
    if (reply.event === 'tts') {
        const event = readTtsEvent(reply)
        if (event) {
            for (const listener of [...ttsListeners]) {
                listener(event)
            }
        }
        return
    }
    if (typeof reply.id !== 'number') {
        return
    }
    const entry = pending.find((candidate) => reply.id === candidate.id && repliesTo(candidate, reply))
    if (!entry) {
        return
    }
    pending = pending.filter((candidate) => candidate !== entry)
    entry.settle(reply)
}

function repliesTo(call: PendingCall, reply: HostReply): boolean {
    return call.kind === 'take' ? reply.method === undefined : reply.method === call.method
}

function attach(channel: HostChannel): () => void {
    if (typeof channel.addEventListener === 'function') {
        channel.addEventListener('message', onHostMessage)
        return () => {
            channel.removeEventListener?.('message', onHostMessage)
        }
    }
    channel.onmessage = onHostMessage
    return () => {
        if (channel.onmessage === onHostMessage) {
            channel.onmessage = null
        }
    }
}

/** Lets go of the current channel; a take still waiting on it resolves empty and a request settles with null. */
function release(): void {
    if (bound === null) {
        return
    }
    const stale = pending
    pending = []
    detachBound?.()
    bound = null
    detachBound = null
    cachedInset = 0
    cachedIme = null
    cachedTouchExploration = null
    for (const entry of stale) {
        entry.settle(null)
    }
    const heard = [...ttsListeners]
    ttsListeners.clear()
    for (const listener of heard) {
        listener(null)
    }
}

/**
 * The channel when the host injected one, bound on first sight: its listener is attached, the
 * host is asked for the gesture inset, and the cached inset starts at 0. A different channel
 * object replaces the old binding. Null when there is no channel, and the caller then uses the
 * separate host object.
 */
function bind(): HostChannel | null {
    if (typeof window === 'undefined') {
        return null
    }
    const channel = window.__risuTaniumHost
    if (typeof channel?.postMessage === 'function') {
        if (channel !== bound) {
            release()
            bound = channel
            detachBound = attach(channel)
            cachedInset = 0
            cachedIme = null
            cachedTouchExploration = null
            try {
                send(channel, { bridge: 'gestureInset', method: 'subscribe', args: [] })
            } catch {
                // The inset stays 0 until the host pushes one.
            }
            try {
                send(channel, { bridge: 'ime', method: 'subscribe', args: [] })
            } catch {
                // The keyboard state stays unknown until the host pushes one.
            }
            try {
                send(channel, { bridge: 'accessibility', method: 'subscribe', args: [] })
            } catch {
                // Touch exploration stays unknown (never muted) until the host pushes one.
            }
            try {
                send(channel, { bridge: 'tts', method: 'page', args: [hostPageNonce()] })
            } catch {
                // The host learns this document's nonce from its first text-to-speech command instead.
            }
        }
        return channel
    }
    release()
    return null
}

/** True when the host injected the message channel (the vault is reachable only through it). */
export function hostChannelPresent(): boolean {
    return bind() !== null
}

/**
 * Sends `{bridge, method, args}` with a fresh id and waits for the reply that names `${bridge}.${method}`.
 * Undefined when there is no channel. The reply settles null when the channel is released, and rejects when the
 * message cannot be sent. `cancel` forgets the request, so a late reply settles nothing.
 */
export function hostRequest(bridge: string, method: string, args: unknown[]): HostRequest | undefined {
    const channel = bind()
    if (!channel) {
        return undefined
    }
    const id = takeCallId()
    let entry: PendingCall | undefined
    const reply = new Promise<HostReply | null>((resolve, reject) => {
        entry = { id, kind: 'request', method: `${bridge}.${method}`, settle: resolve }
        pending.push(entry)
        try {
            send(channel, { bridge, method, args, id })
        } catch (error) {
            pending = pending.filter((candidate) => candidate !== entry)
            reject(error)
        }
    })
    return {
        reply,
        cancel: () => {
            pending = pending.filter((candidate) => candidate !== entry)
        },
    }
}

/**
 * Sends `{bridge, method, args}` with no id and no reply to wait for. False when there is no channel or the send throws,
 * so the caller learns the host never got it.
 */
export function hostPost(bridge: string, method: string, args: unknown[]): boolean {
    const channel = bind()
    if (!channel) {
        return false
    }
    try {
        send(channel, { bridge, method, args })
        return true
    } catch {
        return false
    }
}

/** Binds the channel now, so the host starts pushing the gesture inset before the first read. */
export function connectHostBridge(): void {
    bind()
}

export function systemBarsHost(): Window['__risuTaniumSystemBars'] {
    const channel = bind()
    const legacy = window.__risuTaniumSystemBars
    if (channel) {
        return {
            setBackground: (red: number, green: number, blue: number) => {
                send(channel, { bridge: 'systemBars', method: 'setBackground', args: [red, green, blue] })
            },
        }
    }
    return legacy
}

/** The keep-screen-on host: over the channel when the host injected one, else the separate object (undefined off Android). */
export function keepScreenOnHost(): { set?: (on: boolean) => unknown } | undefined {
    const channel = bind()
    const legacy = window.__risuTaniumKeepScreenOn
    if (channel) {
        return {
            set: (on: boolean) => {
                send(channel, { bridge: 'keepScreenOn', method: 'set', args: [on] })
            },
        }
    }
    return legacy
}

/** The keep-alive host: over the channel, which carries contract v2 as well, else the separate object (which has v2 methods only when the host does). */
export function keepAliveHost(): KeepAliveHostObject | undefined {
    const channel = bind()
    const legacy = window.__risuTaniumKeepAlive
    if (channel) {
        const call = (method: string, args: unknown[]): void => {
            send(channel, { bridge: 'keepAlive', method, args })
        }
        return {
            start: (title: string, stopLabel: string) => call('start', [title, stopLabel]),
            update: (title: string, stopLabel: string) => call('update', [title, stopLabel]),
            stop: () => call('stop', []),
            stopAfter: (ms: number) => call('stopAfter', [ms]),
            requestNotificationPermissionOnce: () => call('requestNotificationPermissionOnce', []),
            startState: (json: string) => call('startState', [json]),
            updateState: (json: string) => call('updateState', [json]),
            stopAfterWithOutcome: (ms: number, json: string) => call('stopAfterWithOutcome', [ms, json]),
            requestOpenTarget: () => call('requestOpenTarget', []),
            requestLaunchOptions: () => call('requestLaunchOptions', []),
        }
    }
    return legacy
}

/** The reply-notification bridge: over the channel when the host injected one, else the separate object (undefined when the host has none). */
export function replyNotificationsHost(): Partial<ReplyNotificationsHost> | undefined {
    const channel = bind()
    const legacy = window.__risuTaniumReplyNotificationsHost
    if (channel) {
        const call = (method: string, args: unknown[]): void => {
            send(channel, { bridge: 'replyNotifications', method, args })
        }
        return {
            refresh: () => call('refresh', []),
            enable: () => call('enable', []),
            disable: () => call('disable', []),
            openNotificationSettings: () => call('openNotificationSettings', []),
            notify: (key: string, title: string, body: string, silent: boolean) => call('notify', [key, title, body, silent]),
            notifyState: (json: string) => call('notifyState', [json]),
            armNative: (token: number, json: string) => call('armNative', [token, json]),
            cancel: (key: string) => call('cancel', [key]),
        }
    }
    return legacy
}

/** The host's left gesture inset as last pushed (0 before the first push), or the separate object's answer. The caller sanitises it. */
export function gestureInsetLeft(): unknown {
    const channel = bind()
    const legacy = window.__risuTaniumGestureInset
    if (channel) {
        return cachedInset
    }
    if (!legacy || typeof legacy.left !== 'function') {
        return 0
    }
    // Called as a method: the host bridge object needs its receiver.
    return legacy.left()
}

/** The separate object's answer as a state, or null when it is absent or answers with something else. */
function readLegacyIme(): ImeState | null {
    const legacy = window.__risuTaniumIme
    if (!legacy || typeof legacy.visible !== 'function' || typeof legacy.height !== 'function') {
        return null
    }
    try {
        // Called as methods: the host bridge object needs its receiver.
        return readImeState(legacy.visible(), legacy.height())
    } catch {
        return null
    }
}

/**
 * The host's keyboard state, or null where the host reports none (the caller then falls back to
 * the browser's viewport). Over the channel `read` is null until the host's first push, which
 * is sent on subscribe. On the separate object `read` asks it each time, and `subscribe` re-reads
 * when the visual viewport resizes: the padding that makes room for the keyboard always resizes
 * the page.
 */
export function hostIme(): HostIme | null {
    const channel = bind()
    if (channel) {
        return {
            read: () => cachedIme,
            subscribe: (listener) => {
                imeListeners.add(listener)
                return () => {
                    imeListeners.delete(listener)
                }
            },
        }
    }
    const legacy = window.__risuTaniumIme
    if (!legacy || typeof legacy.visible !== 'function' || typeof legacy.height !== 'function') {
        return null
    }
    return {
        read: readLegacyIme,
        subscribe: (listener) => {
            const target: EventTarget = window.visualViewport ?? window
            const onResize = (): void => {
                const state = readLegacyIme()
                if (state) {
                    listener(state)
                }
            }
            target.addEventListener('resize', onResize)
            return () => {
                target.removeEventListener('resize', onResize)
            }
        },
    }
}

/**
 * Whether Android touch exploration (TalkBack) is on: over the channel the last pushed value, null
 * before the host's first push; otherwise the separate object's answer when it is a boolean. Null
 * means unknown (no host), and the caller then treats it as off.
 */
export function hostTouchExploration(): boolean | null {
    const channel = bind()
    if (channel) {
        return cachedTouchExploration
    }
    const legacy = window.__risuTaniumAccessibility
    if (!legacy || typeof legacy.touchExploration !== 'function') {
        return null
    }
    try {
        // Called as a method: the host bridge object needs its receiver.
        const enabled: unknown = legacy.touchExploration()
        return typeof enabled === 'boolean' ? enabled : null
    } catch {
        return null
    }
}

/** True when the host offers an opened-files queue, through the channel or the separate object. */
export function hasOpenedFilesHost(): boolean {
    return bind() !== null || !!window.__risuTaniumOpenedFilesHost
}

/**
 * Takes the host's opened-files queue. Undefined when there is no queue to take from. A legacy
 * take runs synchronously inside this call and may throw; a channel take resolves with the
 * host's reply, which keeps its batches until `confirm`.
 */
export function openedFilesTake(): Promise<OpenedFilesTake> | undefined {
    const channel = bind()
    const legacy = window.__risuTaniumOpenedFilesHost
    if (channel) {
        const id = takeCallId()
        return new Promise<OpenedFilesTake>((resolve, reject) => {
            pending.push({
                id,
                kind: 'take',
                settle: (answer) => {
                    if (answer === null) {
                        resolve({ raw: '[]', held: false, confirm: () => { } })
                        return
                    }
                    const through = typeof answer.through === 'number' && Number.isInteger(answer.through) && answer.through > 0 ? answer.through : 0
                    const reply = { raw: JSON.stringify(Array.isArray(answer.result) ? answer.result : []), through }
                    resolve({
                        raw: reply.raw,
                        held: true,
                        confirm: () => {
                            if (reply.through <= 0) {
                                return
                            }
                            try {
                                send(channel, { bridge: 'openedFiles', method: 'confirm', args: [reply.through] })
                            } catch (error) {
                                console.warn('Opened files could not be confirmed', error)
                            }
                        },
                    })
                },
            })
            try {
                send(channel, { bridge: 'openedFiles', method: 'take', args: [], id })
            } catch (error) {
                pending = pending.filter((candidate) => candidate.id !== id)
                reject(error)
            }
        })
    }
    if (typeof legacy?.take !== 'function') {
        return undefined
    }
    // Called as a method: the host bridge object needs its receiver.
    const raw: unknown = legacy.take()
    return Promise.resolve({ raw, held: false, confirm: () => { } })
}

/** The longest the page waits for the host to answer a take of the captured pick. */
export const IMPORT_PICK_TAKE_BOUND_MS = 2000

/**
 * Arms the host's capture of the next file chooser launch with `token`. Posts and returns at once, so the caller can open
 * the picker in the same turn. False when the host has neither the channel nor the separate object, or the post fails; it
 * never throws.
 */
export function importPickArm(token: string): boolean {
    try {
        if (bind() !== null) {
            return hostPost('importPick', 'arm', [token])
        }
        const legacy = window.__risuTaniumImportPickHost
        if (typeof legacy?.arm !== 'function') {
            return false
        }
        // Called as a method: the host object needs its receiver.
        return legacy.arm(token) === true
    } catch {
        return false
    }
}

/**
 * Takes the link the host captured for `token`, once. Null when nothing was captured, the token does not match, the host
 * has no capture, the call fails, or the host does not answer within `IMPORT_PICK_TAKE_BOUND_MS`.
 */
export async function importPickTake(token: string): Promise<string | null> {
    try {
        if (bind() !== null) {
            const request = hostRequest('importPick', 'take', [token])
            if (request === undefined) {
                return null
            }
            let timer: ReturnType<typeof setTimeout> | undefined
            const bounded = new Promise<null>((resolve) => {
                timer = setTimeout(() => {
                    request.cancel()
                    resolve(null)
                }, IMPORT_PICK_TAKE_BOUND_MS)
            })
            try {
                const reply = await Promise.race([request.reply, bounded])
                return typeof reply?.uri === 'string' && reply.uri !== '' ? reply.uri : null
            } finally {
                clearTimeout(timer)
            }
        }
        const legacy = window.__risuTaniumImportPickHost
        if (typeof legacy?.take !== 'function') {
            return null
        }
        const uri: unknown = legacy.take(token)
        return typeof uri === 'string' && uri !== '' ? uri : null
    } catch {
        return null
    }
}

/** The most links a takeAll answer may hold, and the longest link it may hold; the host applies the same caps. */
export const IMPORT_PICK_MAX_URIS = 64
export const IMPORT_PICK_MAX_URI_CHARS = 4096

/** The links when `value` is an array of 1..64 non-empty strings of at most 4096 characters, else none. */
function readPickUris(value: unknown): string[] {
    if (!Array.isArray(value) || value.length === 0 || value.length > IMPORT_PICK_MAX_URIS) {
        return []
    }
    const uris: string[] = []
    for (const entry of value) {
        if (typeof entry !== 'string' || entry === '' || entry.length > IMPORT_PICK_MAX_URI_CHARS) {
            return []
        }
        uris.push(entry)
    }
    return uris
}

/**
 * Takes every link the host captured for `token`, once, in the order the chooser returned them. It shares the one-shot
 * capture with `importPickTake`. Empty when nothing was captured, the token does not match, the host has no capture or
 * an older host lacks the call, the answer is not 1..64 non-empty links within the length cap, the call fails, or the
 * host does not answer within `IMPORT_PICK_TAKE_BOUND_MS`. It never throws.
 */
export async function importPickTakeAll(token: string): Promise<string[]> {
    try {
        if (bind() !== null) {
            const request = hostRequest('importPick', 'takeAll', [token])
            if (request === undefined) {
                return []
            }
            let timer: ReturnType<typeof setTimeout> | undefined
            const bounded = new Promise<null>((resolve) => {
                timer = setTimeout(() => {
                    request.cancel()
                    resolve(null)
                }, IMPORT_PICK_TAKE_BOUND_MS)
            })
            try {
                const reply = await Promise.race([request.reply, bounded])
                return readPickUris(reply?.uris)
            } finally {
                clearTimeout(timer)
            }
        }
        const legacy = window.__risuTaniumImportPickHost
        if (typeof legacy?.takeAll !== 'function') {
            return []
        }
        // Called as a method: the host object needs its receiver.
        const text: unknown = legacy.takeAll(token)
        return typeof text === 'string' ? readPickUris(JSON.parse(text)) : []
    } catch {
        return []
    }
}

bind()
