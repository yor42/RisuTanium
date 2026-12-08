/**
 * The record of the V3 plugins that are still loading, so the next start can ask
 * about them when the app died in between (#1588).
 *
 * A plugin is "loading" from just before its sandbox iframe is created until its
 * startup function settles plus SETTLE_GRACE_MS, and never longer than
 * LOAD_CAP_MS after its batch began. The record lives under one volatile key of
 * the page's byte store and exists on the Tauri app only; a read-only or unset
 * page, the Node server and an unavailable store write nothing. Losing the
 * record is harmless: the next start simply does not ask.
 *
 * Format and forward contract (the key is read by later builds):
 * - The bytes are UTF-8 JSON `{"v":1,"loading":["<plugin name>", ...]}`.
 * - Every future format of this key is a JSON object with a numeric `v`, and a
 *   build that adds or changes fields bumps `v`.
 * - This build keeps any record with `v > 1` untouched for the whole page: it
 *   neither writes nor overwrites it (`disablePluginBootGuardForPage`).
 * - Anything that is not such an object is this build's own garbled v1 record
 *   and may be overwritten.
 *
 * Every bound and timer here uses `setTimeout`, never `util.sleep`.
 */
import { getAppStore, getAppStoreKind } from "../storage/store/appStore"
import { getPageStorageMode } from "../storage/pageStorageMode"

export const PLUGIN_BOOT_RECORD_KEY = 'derived/plugin-boot/loading.json'

/** How long after its startup function settled a plugin still counts as loading. */
export const SETTLE_GRACE_MS = 3_000
/** The longest a plugin counts as loading, counted from the start of its batch. */
export const LOAD_CAP_MS = 60_000
/** The longest `recordPluginsStarting` waits for its record to reach the store. */
export const WRITE_WAIT_MS = 3_000

export type PluginBootRecord =
    | { kind: 'absent' }
    | { kind: 'names', names: string[] }
    | { kind: 'newer' }
    | { kind: 'garbled' }

type LoadingEntry = {
    token: number
    capTimer: ReturnType<typeof setTimeout>
    graceTimer?: ReturnType<typeof setTimeout>
}

type WatchedFrame = {
    name: string
    token: number
}

const loading = new Map<string, LoadingEntry>()
const frames = new Map<HTMLIFrameElement, WatchedFrame>()
let disabledForPage = false
let chain: Promise<void> = Promise.resolve()
let nextToken = 0
let listener: ((event: MessageEvent) => void) | null = null

export function decodePluginBootRecord(bytes: Uint8Array | null): PluginBootRecord {
    if (bytes === null) {
        return { kind: 'absent' }
    }
    let parsed: unknown
    try {
        parsed = JSON.parse(new TextDecoder().decode(bytes))
    } catch {
        return { kind: 'garbled' }
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        return { kind: 'garbled' }
    }
    const record = parsed as { v?: unknown, loading?: unknown }
    if (typeof record.v === 'number' && record.v > 1) {
        return { kind: 'newer' }
    }
    if (record.v === 1 && Array.isArray(record.loading) && record.loading.every((name) => typeof name === 'string')) {
        return { kind: 'names', names: record.loading as string[] }
    }
    return { kind: 'garbled' }
}

function encodeRecord(names: string[]): Uint8Array {
    return new TextEncoder().encode(JSON.stringify({ v: 1, loading: names }))
}

function clearEntries(): void {
    for (const entry of loading.values()) {
        clearTimeout(entry.capTimer)
        if (entry.graceTimer !== undefined) {
            clearTimeout(entry.graceTimer)
        }
    }
    loading.clear()
    frames.clear()
}

/** From now on this page neither writes nor overwrites the record. */
export function disablePluginBootGuardForPage(): void {
    disabledForPage = true
    clearEntries()
}

function pageIsActive(): boolean {
    return !disabledForPage && getPageStorageMode().kind === 'store2'
}

/** Writes the state as of the time the link runs. Never rejects. */
async function writeLatest(): Promise<void> {
    try {
        if (!pageIsActive()) {
            return
        }
        if ((await getAppStoreKind()) !== 'tauri') {
            disablePluginBootGuardForPage()
            return
        }
        const store = await getAppStore()
        if (!pageIsActive()) {
            return
        }
        await store.write(PLUGIN_BOOT_RECORD_KEY, encodeRecord([...loading.keys()]), 'unconditional')
    } catch (error) {
        console.error(error)
    }
}

/**
 * Writes run one at a time in the order requested, each with the state as of its
 * own start, because the store does not order operations on one key. A caller
 * that awaits its link knows its own state is on disk. Never rejects.
 */
function requestWrite(): Promise<void> {
    const link = chain.then(writeLatest)
    chain = link
    return link
}

function settleEntry(name: string, token: number): void {
    const entry = loading.get(name)
    if (entry === undefined || entry.token !== token) {
        return
    }
    clearTimeout(entry.capTimer)
    if (entry.graceTimer !== undefined) {
        clearTimeout(entry.graceTimer)
    }
    loading.delete(name)
    for (const [iframe, watched] of frames) {
        if (watched.name === name && watched.token === token) {
            frames.delete(iframe)
        }
    }
    void requestWrite()
}

/**
 * Replaces the loading set with this batch and resolves once the batch's own
 * record is in the store, or after WRITE_WAIT_MS. Never rejects. Call it before
 * any iframe of the batch exists.
 */
export async function recordPluginsStarting(names: string[]): Promise<void> {
    clearEntries()
    if (!pageIsActive()) {
        return
    }
    for (const name of names) {
        if (loading.has(name)) {
            continue
        }
        const token = ++nextToken
        loading.set(name, {
            token,
            capTimer: setTimeout(() => settleEntry(name, token), LOAD_CAP_MS),
        })
    }
    const link = requestWrite()
    await new Promise<void>((resolve) => {
        const timeout = setTimeout(resolve, WRITE_WAIT_MS)
        void link.then(() => {
            clearTimeout(timeout)
            resolve()
        })
    })
}

function onMessage(event: MessageEvent): void {
    const data = event.data as { type?: unknown } | null | undefined
    if (data?.type !== 'PLUGIN_SETTLED') {
        return
    }
    for (const [iframe, watched] of frames) {
        const source = iframe.contentWindow
        if (source === null || source !== event.source) {
            continue
        }
        const entry = loading.get(watched.name)
        if (entry === undefined || entry.token !== watched.token || entry.graceTimer !== undefined) {
            return
        }
        const { name, token } = watched
        entry.graceTimer = setTimeout(() => settleEntry(name, token), SETTLE_GRACE_MS)
        return
    }
}

/** Ties a plugin's iframe to its entry; only the iframe's own window can start the grace period. */
export function watchPluginFrame(name: string, iframe: HTMLIFrameElement): void {
    const entry = loading.get(name)
    if (entry === undefined) {
        return
    }
    frames.set(iframe, { name, token: entry.token })
    if (listener === null) {
        listener = onMessage
        window.addEventListener('message', listener)
    }
}

export function resetPluginBootGuardForTests(): void {
    clearEntries()
    disabledForPage = false
    chain = Promise.resolve()
    nextToken = 0
    if (listener !== null) {
        window.removeEventListener('message', listener)
        listener = null
    }
}
