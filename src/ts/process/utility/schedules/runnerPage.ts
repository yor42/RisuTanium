import type { HeadlessSink } from '../../../alertPrompts'

/**
 * The runner page: a Node-server page opened at `#risu-runner` that runs the user's schedules headlessly. This module holds its
 * shell: the marker, the `window.__risuRunner` surface a supervisor reads, the enrolment, the boot watchdog and the page's only
 * reload. It imports nothing heavy, so the entry file can ask for the marker before the app is loaded.
 */

export type RunnerState = 'enrolling' | 'booting' | 'running' | 'parked' | 'reloading' | 'unpaired' | 'blocked'

export interface RunnerHooks {
    /** Registers this page's key with the server under the pairing code. `ok` is true only for a 200. */
    enrol: (code: string) => Promise<{ ok: boolean }>
    /** Counts up every 10 s: a supervisor that sees it stop knows the page's timers are starved. */
    tick: number
    bootId: string
    state: RunnerState
    reason: string
    /**
     * True only while the auth check is waiting for an enrol: set when the key source is set, cleared when a boot starts. A
     * supervisor enrols only a page that shows true, because a page that is merely loading cannot answer an enrol.
     */
    awaitingCode: boolean
    /** The types of the prompts waiting with no safe answer. */
    prompts: string[]
    /** The last 20 notices and native alerts the page acknowledged unread. */
    notices: string[]
}

declare global {
    interface Window {
        __risuRunner?: RunnerHooks
    }
}

export interface RunnerHookDeps {
    /** Switches the page's prompts to headless mode; the sink fills `prompts` and `notices`. */
    headlessPrompts: (on: boolean, sink: HeadlessSink) => void
    reload?: () => void
    fetch?: typeof fetch
}

export type ReloadCause = 'idle' | 'retry'

const MARKER = '#risu-runner'
const TICK_MS = 10_000
const ENROL_TIMEOUT_MS = 15_000
const NOTICE_RING = 20
const BASE_BOOT_BOUND_MS = 180_000
const MAX_BOOT_BOUND_MS = 30 * 60_000
const IDLE_RELOAD_SPACING_MS = 30_000
const RETRY_BASE_MS = 60_000
const RETRY_MAX_MS = 15 * 60_000
const RETRY_COUNT_KEY = 'risu-runner-retry-n'
const BOOT_MS_KEY = 'risu-runner-boot-ms'
const RELOAD_AT_KEY = 'risu-runner-reload-at'

let marker: boolean | null = null
let hooks: RunnerHooks | null = null
let deps: RunnerHookDeps | null = null
const notices: string[] = []
let keySource: (() => Promise<JsonWebKey>) | null = null
let keySourceWaiters: Array<() => void> = []
let enrolWaiters: Array<() => void> = []
let enrolled = false
/** Mirrors `RunnerHooks.awaitingCode` for a key source set before the hooks exist. */
let awaitingCode = false
let bootStartedAt = 0
let watchdogTimer: ReturnType<typeof setTimeout> | undefined
/** Set when the watchdog ended this page life's boot: nothing later may change the state. */
let watchdogBlocked = false
let ticketHeld: () => boolean = () => false
let pendingCause: ReloadCause | null = null
let reloadTimer: ReturnType<typeof setTimeout> | undefined

/** Whether this is the runner page: a Node-server page at the marker hash. Read once per page life. */
export function isRunnerPage(): boolean {
    // Invariant: this module must load in an environment with no `window` (node-environment storage suites import it through
    // nodeStorage), so it reads the flag platform.ts derives isNodeServer from instead of importing platform.ts.
    const nodeServer = !!(globalThis as typeof globalThis & { __NODE__?: boolean }).__NODE__
    marker ??= nodeServer && globalThis.location?.hash === MARKER
    return marker
}

function readNumber(key: string): number {
    try {
        const value = Number(globalThis.sessionStorage?.getItem(key))
        return Number.isFinite(value) && value > 0 ? value : 0
    } catch {
        return 0
    }
}

function writeNumber(key: string, value: number): void {
    try {
        globalThis.sessionStorage?.setItem(key, String(value))
    } catch { /* the page then forgets the count, which only shortens a wait */ }
}

function pushNotice(text: string): void {
    notices.push(text)
    if (notices.length > NOTICE_RING) {
        notices.splice(0, notices.length - NOTICE_RING)
    }
    console.info(`runner notice: ${text}`)
}

/** The notices acknowledged so far, oldest first. */
export function runnerNotices(): readonly string[] {
    return notices
}

/**
 * Replaces the page's native dialogs, so none can block it: `alert` is copied to the notices, `confirm` answers false and
 * `prompt` answers null.
 */
export function installRunnerDialogs(win: Pick<Window, 'alert' | 'confirm' | 'prompt'>): void {
    win.alert = (message?: unknown) => {
        pushNotice(String(message ?? ''))
    }
    win.confirm = (message?: string) => {
        console.warn(`runner confirm refused: ${message ?? ''}`)
        return false
    }
    win.prompt = (message?: string) => {
        console.warn(`runner prompt refused: ${message ?? ''}`)
        return null
    }
}

function setState(state: RunnerState, reason = ''): void {
    if (hooks === null || watchdogBlocked) {
        return
    }
    hooks.state = state
    hooks.reason = reason
}

/** Moves the page to `state`. Ignored once the boot watchdog has blocked this page life. */
export function setRunnerState(state: RunnerState, reason = ''): void {
    if (state === 'booting') {
        startBoot()
        return
    }
    setState(state, reason)
}

/** The page's runner state; null before the hooks are installed. */
export function runnerState(): RunnerState | null {
    return hooks?.state ?? null
}

function bootBound(): number {
    const base = Math.max(BASE_BOOT_BOUND_MS, 2 * readNumber(BOOT_MS_KEY))
    return Math.min(base * 2 ** readNumber(RETRY_COUNT_KEY), MAX_BOOT_BOUND_MS)
}

function startBoot(): void {
    // The only place `awaitingCode` is cleared, before the early returns: every path that starts a boot (a known key, a 200
    // enrol, `setRunnerState('booting')`) reads false afterwards, whether or not the boot itself is allowed to start.
    awaitingCode = false
    if (hooks !== null) {
        hooks.awaitingCode = false
    }
    if (hooks === null || watchdogBlocked || hooks.state === 'booting' || hooks.state === 'running') {
        return
    }
    setState('booting')
    bootStartedAt = Date.now()
    clearTimeout(watchdogTimer)
    watchdogTimer = setTimeout(() => {
        if (hooks?.state !== 'booting') {
            return
        }
        hooks.state = 'blocked'
        hooks.reason = 'boot-timeout'
        watchdogBlocked = true
        requestRunnerReload('retry')
    }, bootBound())
}

/** The page has started from a key the server already knows: the boot clock starts now. */
export function markRunnerBooting(): void {
    startBoot()
}

/**
 * The boot finished. Returns false, and changes nothing, when the watchdog already blocked this page life. Otherwise the page runs,
 * the boot's duration is kept for the next watchdog bound and the retry count restarts.
 */
export function noteRunnerBootComplete(): boolean {
    if (hooks === null || watchdogBlocked) {
        return false
    }
    clearTimeout(watchdogTimer)
    writeNumber(BOOT_MS_KEY, Math.max(1, Date.now() - bootStartedAt))
    writeNumber(RETRY_COUNT_KEY, 0)
    setState('running')
    return true
}

/** The supervisor's key: the public key the enrol request registers. Set by the storage that owns the page's key pair. */
export function setRunnerKeySource(source: () => Promise<JsonWebKey>): void {
    keySource = source
    awaitingCode = true
    if (hooks !== null) {
        hooks.awaitingCode = true
    }
    const waiters = keySourceWaiters
    keySourceWaiters = []
    for (const resolve of waiters) {
        resolve()
    }
}

/** Resolves once an enrol request has been answered 200. */
export function awaitRunnerEnrolment(): Promise<void> {
    if (enrolled) {
        return Promise.resolve()
    }
    return new Promise<void>((resolve) => {
        enrolWaiters.push(resolve)
    })
}

async function enrol(code: string): Promise<{ ok: boolean }> {
    if (keySource === null) {
        await new Promise<void>((resolve) => {
            keySourceWaiters.push(resolve)
        })
    }
    const doFetch = deps?.fetch ?? globalThis.fetch.bind(globalThis)
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), ENROL_TIMEOUT_MS)
    try {
        const publicKey = await keySource!()
        const response = await doFetch('/api/schedule/runner/enrol', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ code, publicKey }),
            signal: controller.signal,
        })
        if (response.status !== 200) {
            setState('enrolling', String(response.status))
            return { ok: false }
        }
    } catch {
        setState('enrolling', controller.signal.aborted ? 'timeout' : 'network')
        return { ok: false }
    } finally {
        clearTimeout(timer)
    }
    enrolled = true
    startBoot()
    const waiters = enrolWaiters
    enrolWaiters = []
    for (const resolve of waiters) {
        resolve()
    }
    return { ok: true }
}

/** The page's reader of whether a run ticket is held; a held ticket postpones every reload. */
export function setRunnerTicketProbe(probe: () => boolean): void {
    ticketHeld = probe
}

/** Performs a reload that waited for a ticket. */
export function runnerTicketReleased(): void {
    const cause = pendingCause
    if (cause !== null) {
        pendingCause = null
        requestRunnerReload(cause)
    }
}

function performReload(cause: ReloadCause): void {
    reloadTimer = undefined
    if (ticketHeld()) {
        pendingCause = cause
        return
    }
    if (hooks !== null) {
        hooks.state = 'reloading'
    }
    writeNumber(RELOAD_AT_KEY, Date.now())
    ;(deps?.reload ?? (() => globalThis.location.reload()))()
}

/**
 * The page's only reload. While a ticket is held it only records the cause. `idle` reloads at most once per 30 s; `retry` (a
 * blocked page) waits min(60 s x 2^n, 15 min) for the n-th retry in a row, and the count restarts when a boot completes.
 */
export function requestRunnerReload(cause: ReloadCause): void {
    if (ticketHeld()) {
        pendingCause = cause
        return
    }
    if (reloadTimer !== undefined) {
        return
    }
    let wait: number
    if (cause === 'retry') {
        const n = readNumber(RETRY_COUNT_KEY)
        writeNumber(RETRY_COUNT_KEY, n + 1)
        wait = Math.min(RETRY_BASE_MS * 2 ** n, RETRY_MAX_MS)
    } else {
        const last = readNumber(RELOAD_AT_KEY)
        wait = last === 0 ? 0 : Math.max(0, last + IDLE_RELOAD_SPACING_MS - Date.now())
    }
    if (wait === 0) {
        performReload(cause)
        return
    }
    reloadTimer = setTimeout(() => performReload(cause), wait)
}

/** Defines `window.__risuRunner` and switches the page's prompts to headless mode. Only called at the marker. */
export function installRunnerHooks(options: RunnerHookDeps): RunnerHooks {
    deps = options
    const state: RunnerHooks = {
        enrol,
        tick: 0,
        bootId: globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`,
        state: 'enrolling',
        reason: '',
        awaitingCode,
        prompts: [],
        notices,
    }
    hooks = state
    window.__risuRunner = state
    setInterval(() => {
        state.tick += 1
    }, TICK_MS)
    options.headlessPrompts(true, {
        onNotice: pushNotice,
        onPending: (types) => {
            state.prompts = types
        },
    })
    return state
}
