/**
 * The page side of the native `.rtb` restore copy (`src-tauri/src/native_rtb_restore.rs`): Rust copies the stored assets of a
 * `.rtb` (plain, or sealed once the page handed over the payload key) that the page opened by its content link, and no asset
 * byte travels through the page. Everything here is a driver over seven commands with injected waits, so a test runs it over a fake of the commands.
 *
 * Custody invariants the callers rely on:
 * - The job flag is true from just before `open_uri` until a `closed` close, an empty slot (`{state:'none'}`) or an open
 *   refused before install ends it. Otherwise the follower owns the job, the flag and one `backupLoad` busy entry.
 * - `runNativeRtbAssets` returns `ended` only after the job was closed with the answer `closed`. Every other exit after
 *   the open settles custody first (a `closed` close, proof that no job exists, or a handover) and only then returns or throws.
 * - A `fallback` result means `start` was never accepted and the job is proven gone: the JS route may write the assets.
 * - A page-side throw while a started job is supervised hands the job over, then rethrows.
 * - Notes carry counts and states only, never a name or a link.
 */
import { invoke } from '@tauri-apps/api/core'
import { language } from 'src/lang'
import { alertNormal } from '../alert'
import { beginBusy, type BusyHandle } from '../process/memory/busyActions'
import { isTauri } from '../platform'
import { foldAssetKey } from './assetBatchPipeline'
import { NATIVE_PLAN_PAGE, NATIVE_POLL_MS, NativeRefusal, type NativeSource } from './nativeImport'
import { setNativeRestoreJob } from './nativeRestoreFlag'
import { adoptRestoreMarker, type SlotDecision } from './restoreMarker'
import { unescAssetName } from './rtb/assetName'
import { CRC32_INIT, crc32Final, crc32Update } from './rtb/crc32Running'
import { cardRestoreProgress, nativeReattachCardDef } from './restoreProgress'
import type { NativeKeyHandoff } from './rtb/sealed/nativeKeyHandoff'
import type { RestorePlan } from './rtbRestorePlan'

export type RtbNativeState = 'opened' | 'planned' | 'refused' | 'copying' | 'done' | 'changed' | 'sourceRead' | 'corrupt' | 'failed' | 'aborted'

export interface RtbNativeStatus {
    /** The job's token; null when the slot is empty. */
    job: string | null
    state: RtbNativeState | 'none'
    size: number
    plannedBytes: number
    counts: { written: number, present: number, invalid: number }
    bytes: number
    invalid: { entry: number, reason: string }[]
    invalidNext: number | null
    flushFailed: boolean
}

/** One page item as `native_rtb_restore_plan` takes it. */
export interface RtbNativeItem {
    entry: number
    offset: number
    limit: number
    nameLength: number
    nameCrc: number
    method: number
    compressedSize: number
    size: number
    crc: number
    key: string
    mode: 0 | 1
    group: number
}

/** The part of the restore plan the driver reads. */
export type NativeRtbPlan = Pick<RestorePlan, 'index' | 'assets' | 'nativeSealed'>
export type NativeContentLink = Extract<NativeSource, { kind: 'contentUri' }>

//#region commands

const TERMINAL_STATES: ReadonlySet<string> = new Set<string>(['done', 'changed', 'sourceRead', 'corrupt', 'failed', 'aborted'])
const KNOWN_STATES: ReadonlySet<string> = new Set<string>(['opened', 'planned', 'refused', 'copying', ...TERMINAL_STATES])

/** Consecutive status errors tolerated while supervising before the job is handed over. */
const POLL_ERROR_LIMIT = 4
/** Close failures after a terminal state that the follower retries before it gives up and leaves the flag set. */
const FOLLOW_CLOSE_ATTEMPTS = 20

/**
 * The refusal a command error stands for. A copy of the import driver's reader that also keeps a hyphen in the code, so
 * `refused-target` and `open-failed` keep their names; the reason is the leading letters and hyphens of the error text.
 */
function refusalOf(error: unknown): NativeRefusal {
    if (error instanceof NativeRefusal) {
        return error
    }
    const text = typeof error === 'string' ? error : error instanceof Error ? error.message : String(error)
    if (/not found|not allowed|unknown command/i.test(text) && !/^[A-Za-z]+$/.test(text)) {
        return new NativeRefusal('unavailable', text)
    }
    const reason = /^[A-Za-z][A-Za-z-]{0,31}/.exec(text)?.[0] ?? 'refused'
    return new NativeRefusal(reason, text)
}

async function call(command: string, args: Record<string, unknown>): Promise<unknown> {
    try {
        return await invoke<unknown>(`native_rtb_restore_${command}`, args)
    } catch (error) {
        throw refusalOf(error)
    }
}

function asRecord(value: unknown): Record<string, unknown> {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        throw new NativeRefusal('badReply', 'the native reply is not an object')
    }
    return value as Record<string, unknown>
}

function numberOf(value: unknown): number {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        throw new NativeRefusal('badReply', 'a native field is not a number')
    }
    return value
}

export async function rtbNativeOpen(uri: string, expectedSize: number): Promise<{ job: string, size: number }> {
    const reply = asRecord(await call('open_uri', { uri, expectedSize }))
    if (typeof reply.job !== 'string') {
        throw new NativeRefusal('badReply', 'the native open names no job')
    }
    return { job: reply.job, size: numberOf(reply.size) }
}

/**
 * Hands the sealed file's payload key to the job, which checks the page's expectations against the header it reads itself. The
 * handoff gives its storage up once; the storage and the base64 text this builds are zeroed or dropped on every end. A key that
 * is already gone is refused as `sealBad`, the same refusal the job gives a key it cannot use.
 */
export async function rtbNativeUnseal(job: string, handoff: NativeKeyHandoff): Promise<void> {
    const key = handoff.take()
    if (key === null) {
        throw new NativeRefusal('sealBad', 'the payload key was already taken or wiped')
    }
    try {
        let binary = ''
        for (const byte of key) {
            binary += String.fromCharCode(byte)
        }
        const reply = asRecord(await call('unseal', { job, key: btoa(binary), chunkSize: handoff.chunkSize, headerLen: handoff.headerLen, plainSize: handoff.plainSize }))
        if (reply.sealed !== true) {
            throw new NativeRefusal('badReply', 'the native unseal did not report a sealed job')
        }
    } finally {
        key.fill(0)
    }
}

export async function rtbNativePlan(job: string, entries: readonly RtbNativeItem[]): Promise<void> {
    await call('plan', { job, entries })
}

export async function rtbNativeStart(job: string, expect: { items: number, bytes: number }): Promise<void> {
    await call('start', { job, expect, workers: null })
}

/** The status of `job`, or of whichever job holds the slot when none is named; `state: 'none'` for an empty slot. Strict: any malformed field is `badReply`. */
export async function rtbNativeStatus(job?: string, invalidFrom?: number): Promise<RtbNativeStatus> {
    const reply = asRecord(await call('status', { job: job ?? null, invalidFrom: invalidFrom ?? null }))
    const state = reply.state
    if (typeof state !== 'string') {
        throw new NativeRefusal('badReply', 'the native status names no state')
    }
    if (state === 'none') {
        return { job: null, state: 'none', size: 0, plannedBytes: 0, counts: { written: 0, present: 0, invalid: 0 }, bytes: 0, invalid: [], invalidNext: null, flushFailed: false }
    }
    if (!KNOWN_STATES.has(state) || typeof reply.job !== 'string') {
        throw new NativeRefusal('badReply', 'the native status names an unknown state or no job')
    }
    const counts = asRecord(reply.counts)
    const invalid = Array.isArray(reply.invalid) ? reply.invalid.map((row) => {
        const entry = asRecord(row)
        return { entry: numberOf(entry.entry), reason: typeof entry.reason === 'string' ? entry.reason : 'refused' }
    }) : []
    return {
        job: reply.job,
        state: state as RtbNativeState,
        size: numberOf(reply.size),
        plannedBytes: numberOf(reply.plannedBytes),
        counts: { written: numberOf(counts.written), present: numberOf(counts.present), invalid: numberOf(counts.invalid) },
        bytes: numberOf(reply.bytes),
        invalid,
        invalidNext: typeof reply.invalidNext === 'number' ? reply.invalidNext : null,
        flushFailed: reply.flushFailed === true,
    }
}

/**
 * Closes `job`. `closed` also covers a job that is already gone (an absent token cannot be copying); `busy` means the copy
 * still runs. Every other refusal throws, so a caller never takes an unknown answer for a closed job.
 */
export async function rtbNativeClose(job: string): Promise<'closed' | 'busy'> {
    try {
        await call('close', { job })
        return 'closed'
    } catch (error) {
        const refusal = refusalOf(error)
        if (refusal.reason === 'noJob') {
            return 'closed'
        }
        if (refusal.reason === 'busy') {
            return 'busy'
        }
        throw refusal
    }
}

/**
 * Whether an asset copy may be running: either native slot `copying`. A lenient, state-only read that fails closed: a
 * reply that is not an object with a string `state`, and every error except `unavailable` (the command is not registered,
 * so that slot counts as empty), answers true. Off Tauri nothing is invoked.
 */
export async function assetCopyRunning(): Promise<boolean> {
    if (!isTauri) {
        return false
    }
    for (const command of ['native_rtb_restore_status', 'native_import_status']) {
        let reply: unknown
        try {
            reply = await invoke<unknown>(command, { job: null, invalidFrom: null })
        } catch (error) {
            if (refusalOf(error).reason === 'unavailable') {
                continue
            }
            return true
        }
        if (typeof reply !== 'object' || reply === null || Array.isArray(reply)) {
            return true
        }
        const state = (reply as Record<string, unknown>).state
        if (typeof state !== 'string' || state === 'copying') {
            return true
        }
    }
    return false
}

/**
 * Closes the job an earlier page left in the slot unless it is copying, as the native `install` does when a new open reaches
 * it: a finished or never-started job nobody follows would otherwise show the interrupted text at the next start although the
 * restore that found it landed (MC-15044). Reads the slot's status with no token; an empty slot, a copying job and a slot with
 * no job token are left alone. Never throws and never refuses a run: a `busy` answer is a warning, a failed read or close is
 * logged, and the slot's job then stays for the next start's follower. Off Tauri nothing is invoked, and a command that is
 * not registered is a silent no-op.
 */
export async function closeEndedNativeRtbJob(): Promise<void> {
    if (!isTauri) {
        return
    }
    try {
        const status = await rtbNativeStatus()
        if (status.state === 'none' || status.state === 'copying' || status.job === null) {
            return
        }
        if (await rtbNativeClose(status.job) === 'busy') {
            console.warn('The native restore job of an earlier page was still copying; it was left in place.')
            return
        }
        // A `closed` answer proves the slot is empty, so the flag that held the asset sweep for that job ends (flag contract).
        setNativeRestoreJob(false)
    } catch (error) {
        if (refusalOf(error).reason === 'unavailable') {
            return
        }
        console.error(error)
    }
}

//#endregion

//#region plan pages

/** What `start` must find planned: the copy list's length and size sum, invalid keys included. */
export function nativeExpectOf(plan: NativeRtbPlan): { items: number, bytes: number } {
    return { items: plan.assets.copy.length, bytes: plan.assets.copyBytes }
}

/**
 * The plan in pages of at most `NATIVE_PLAN_PAGE` items, built lazily. Each key is passed to `note` while its page is
 * built, so every key of a page is noted before that page's `plan` call. `key` and `nameCrc` come from the same entry.
 */
export function* nativePagesOf(plan: NativeRtbPlan, chunkMax: number, note: (key: string) => void): Generator<RtbNativeItem[]> {
    const { index, assets } = plan
    const groups = new Map<string, number>()
    let page: RtbNativeItem[] = []
    for (let n = 0; n < assets.copy.length; n++) {
        const i = assets.copy[n]
        const entry = index.entry(i)
        const name = unescAssetName(entry.name.slice(2))
        if (name === null) {
            throw new TypeError(`${entry.name} is not a canonical asset entry name.`)
        }
        const key = `assets/${name}`
        note(key)
        const nameBytes = index.nameBytes(i)
        const folded = foldAssetKey(key)
        let group = groups.get(folded)
        if (group === undefined) {
            group = groups.size
            groups.set(folded, group)
        }
        page.push({
            entry: i,
            offset: entry.offset,
            limit: index.nextOffset(i),
            nameLength: nameBytes.length,
            nameCrc: crc32Final(crc32Update(CRC32_INIT, nameBytes)),
            method: entry.method,
            compressedSize: entry.compressedSize,
            size: entry.uncompressedSize,
            crc: entry.crc,
            key,
            mode: assets.mode[n] === 1 && entry.uncompressedSize <= chunkMax ? 1 : 0,
            group,
        })
        if (page.length >= NATIVE_PLAN_PAGE) {
            yield page
            page = []
        }
    }
    if (page.length > 0) {
        yield page
    }
}

//#endregion

//#region copy

export type NativeAssetsEnd =
    | { kind: 'fallback', reason: string }
    | { kind: 'busy' }
    | { kind: 'ended', state: 'done' | 'changed' | 'sourceRead' | 'corrupt', status: RtbNativeStatus, invalid: { entry: number, reason: string }[] }

export interface NativeAssetsDeps {
    /** Cumulative bytes copied, never decreasing and never above the plan's `copyBytes`; tops up to it at `done`. */
    onBytes(done: number): void
    /** Notes one `assets/` key as written this page; called before the page holding it is planned. */
    noteWritten(key: string): void
    /** Settles the asset deletion in flight; awaited once, after every key is noted and before `start`. */
    deletionSettled(): Promise<void>
    /** The wait between two polls; the module's own wait when absent. */
    sleep?: (ms: number) => Promise<void>
    /** Replaces `nativePagesOf`. For tests. */
    pages?: (plan: NativeRtbPlan, chunkMax: number, note: (key: string) => void) => Iterable<RtbNativeItem[]>
}

const realSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
let pollSleep: (ms: number) => Promise<void> = realSleep

/** Replaces the follower's and the driver's default wait between polls; null restores the real one. For tests. */
export function overrideNativeRtbPollSleepForTests(replacement: ((ms: number) => Promise<void>) | null): void {
    pollSleep = replacement ?? realSleep
}

const OPEN_FALLBACK: ReadonlySet<string> = new Set(['refused-target', 'open-failed', 'changed', 'unavailable'])
const PLAN_FALLBACK: ReadonlySet<string> = new Set(['unsupported', 'badItem', 'badOrder', 'badKey', 'overBound'])
/** The unseal refusals after which the job is gone and the page decrypts instead; `noJob`, `badState` and the rest are not. */
const UNSEAL_FALLBACK: ReadonlySet<string> = new Set(['sealBad', 'sealHeader', 'sealAuth', 'sourceRead', 'internal'])

/** Closes `job`; true after a `closed` answer (flag cleared), else the job is handed over and false. Never throws. */
async function closeOrHandOver(job: string): Promise<boolean> {
    try {
        if (await rtbNativeClose(job) === 'closed') {
            setNativeRestoreJob(false)
            return true
        }
    } catch (error) {
        console.error(error)
    }
    handOverNativeRtbRestore()
    return false
}

/** An open that failed: refused before install, or its answer was lost and the slot is read to see whether a job exists. */
async function settleOpen(error: unknown): Promise<NativeAssetsEnd> {
    const reason = refusalOf(error).reason
    if (reason === 'busy') {
        setNativeRestoreJob(false)
        return { kind: 'busy' }
    }
    if (OPEN_FALLBACK.has(reason)) {
        setNativeRestoreJob(false)
        return { kind: 'fallback', reason }
    }
    try {
        const status = await rtbNativeStatus()
        if (status.state === 'none') {
            setNativeRestoreJob(false)
        } else if (status.state === 'copying' || status.job === null) {
            handOverNativeRtbRestore()
        } else {
            await closeOrHandOver(status.job)
        }
    } catch (reading) {
        console.error(reading)
        handOverNativeRtbRestore()
    }
    throw error
}

/**
 * Opens the file by `link`, plans every asset, starts the copy and supervises it until Rust ends it, then closes the job.
 * Throws only after custody settled; the flag and the follower tell who owns the job afterwards.
 */
export async function runNativeRtbAssets(link: NativeContentLink, plan: NativeRtbPlan, expectedSize: number, chunkMax: number, deps: NativeAssetsDeps): Promise<NativeAssetsEnd> {
    setNativeRestoreJob(true)
    let job: string
    try {
        job = (await rtbNativeOpen(link.uri, expectedSize)).job
    } catch (error) {
        return await settleOpen(error)
    }
    let phase: 'unseal' | 'pages' | 'plan' | 'settle' | 'start' = 'pages'
    try {
        if (plan.nativeSealed !== undefined) {
            // The one place the payload key leaves the page: before any plan page, so a sealed job never plans locked.
            phase = 'unseal'
            await rtbNativeUnseal(job, plan.nativeSealed)
            phase = 'pages'
        }
        for (const page of (deps.pages ?? nativePagesOf)(plan, chunkMax, deps.noteWritten)) {
            phase = 'plan'
            await rtbNativePlan(job, page)
            phase = 'pages'
        }
        phase = 'settle'
        await deps.deletionSettled()
        phase = 'start'
        await rtbNativeStart(job, nativeExpectOf(plan))
    } catch (error) {
        const reason = error instanceof NativeRefusal ? error.reason : null
        if (phase === 'unseal' && reason !== null && UNSEAL_FALLBACK.has(reason)) {
            // The code only: nothing the key travelled in is logged.
            console.warn(`The native restore refused the sealed file: ${reason}`)
            return await closeOrHandOver(job) ? { kind: 'fallback', reason } : { kind: 'busy' }
        }
        if (reason !== null && ((phase === 'plan' && PLAN_FALLBACK.has(reason)) || (phase === 'start' && reason === 'badPlan'))) {
            return await closeOrHandOver(job) ? { kind: 'fallback', reason } : { kind: 'busy' }
        }
        if (phase === 'start' && reason === 'busy') {
            await closeOrHandOver(job)
            return { kind: 'busy' }
        }
        if (phase === 'start' && (reason === 'changed' || reason === 'sourceRead')) {
            // The job is terminal and nothing was written: the supervision reads its state, closes it and reports it.
            return await supervise(job, plan, deps)
        }
        if (phase === 'start' && reason !== 'noJob' && reason !== 'badState') {
            return await settleLostStart(job, error, plan, deps)
        }
        await closeOrHandOver(job)
        throw error
    }
    return await supervise(job, plan, deps)
}

/** A `start` whose answer is unclear: the job's own status says whether it runs, ended, or never started. */
async function settleLostStart(job: string, error: unknown, plan: NativeRtbPlan, deps: NativeAssetsDeps): Promise<NativeAssetsEnd> {
    let status: RtbNativeStatus
    try {
        status = await rtbNativeStatus(job)
    } catch (reading) {
        console.error(reading)
        handOverNativeRtbRestore()
        throw error
    }
    if (status.state === 'none') {
        setNativeRestoreJob(false)
        throw error
    }
    if (status.state === 'copying' || TERMINAL_STATES.has(status.state)) {
        return await supervise(job, plan, deps)
    }
    await closeOrHandOver(job)
    throw error
}

/** Polls a job that may be copying until it is terminal, reads its invalid rows and closes it. */
async function supervise(job: string, plan: NativeRtbPlan, deps: NativeAssetsDeps): Promise<NativeAssetsEnd> {
    const total = nativeExpectOf(plan).bytes
    let held = true
    let reported = 0
    let last!: RtbNativeStatus
    const invalid: { entry: number, reason: string }[] = []
    try {
        let errors = 0
        for (;;) {
            await (deps.sleep ?? pollSleep)(NATIVE_POLL_MS)
            let status: RtbNativeStatus
            try {
                status = await rtbNativeStatus(job)
                errors = 0
            } catch (error) {
                errors += 1
                const reason = error instanceof NativeRefusal ? error.reason : null
                if (reason === 'noJob' || reason === 'badReply' || errors >= POLL_ERROR_LIMIT) {
                    throw error
                }
                continue
            }
            if (status.state === 'none') {
                held = false
                setNativeRestoreJob(false)
                throw new NativeRefusal('vanished', 'the native restore job vanished during the copy')
            }
            if (!TERMINAL_STATES.has(status.state) && status.state !== 'copying') {
                throw new NativeRefusal('badState', 'the native job fell back before it ended')
            }
            const done = Math.min(status.bytes, total)
            if (done > reported) {
                reported = done
                deps.onBytes(done)
            }
            if (TERMINAL_STATES.has(status.state)) {
                last = status
                break
            }
        }
        invalid.push(...last.invalid)
        for (let next = last.invalidNext; next !== null;) {
            const more = await rtbNativeStatus(job, next)
            invalid.push(...more.invalid)
            next = more.invalidNext !== null && more.invalidNext > next ? more.invalidNext : null
        }
        if (await rtbNativeClose(job) !== 'closed') {
            throw new NativeRefusal('busy', 'the native job did not close after the copy')
        }
        held = false
        setNativeRestoreJob(false)
    } catch (error) {
        if (held) {
            handOverNativeRtbRestore()
        }
        throw error
    }
    const state = last.state
    if (state === 'failed' || state === 'aborted') {
        throw new NativeRefusal(state, `the native restore ended ${state}`)
    }
    if (state === 'done') {
        if (last.counts.written + last.counts.present + last.counts.invalid !== plan.assets.copy.length) {
            throw new NativeRefusal('countMismatch', 'the native counts do not cover the plan')
        }
        if (reported < total) {
            deps.onBytes(total)
        }
    }
    if (state !== 'done' && state !== 'changed' && state !== 'sourceRead' && state !== 'corrupt') {
        throw new NativeRefusal('badState', 'the native job ended in a state that is not an end')
    }
    return { kind: 'ended', state, status: last, invalid }
}

//#endregion

//#region follow

/**
 * Takes over a job the driver can no longer prove gone: the flag first, then one `backupLoad` busy entry, then the
 * follower; all before this returns, so `backupLoad` is held without a gap. It shows no card and no text (MC-14529).
 */
export function handOverNativeRtbRestore(): void {
    setNativeRestoreJob(true)
    const busy = beginBusy('backupLoad')
    void followNativeRtbRestore(busy, { card: 'none' })
}

export interface FollowOptions {
    /** `reattach`: the card with no Stop and the closing text (a reload); `none`: nothing is shown (a handover). */
    card: 'reattach' | 'none'
    sleep?: (ms: number) => Promise<void>
}

/**
 * Follows a copy until Rust ends it, then closes the job, clears the flag and ends the busy entry. A copy is never closed
 * while it runs. A job that is gone ends the follow; any other failure to read the status keeps polling with the busy entry
 * held. After `FOLLOW_CLOSE_ATTEMPTS` failed closes the follower gives up and keeps the flag.
 */
export async function followNativeRtbRestore(busy: BusyHandle, options: FollowOptions): Promise<void> {
    // Only the reattach follower is an adopter; a handover follower shows nothing and clears nothing.
    const adopted = options.card === 'reattach' ? adoptRestoreMarker() : null
    const progress = options.card === 'reattach' ? cardRestoreProgress(nativeReattachCardDef(), null) : null
    let closeFailures = 0
    try {
        for (;;) {
            let status: RtbNativeStatus | null = null
            try {
                status = await rtbNativeStatus()
            } catch (error) {
                if (error instanceof NativeRefusal && error.reason === 'noJob') {
                    break
                }
                console.error(error)
            }
            if (status !== null) {
                if (status.state === 'none') {
                    break
                }
                setNativeRestoreJob(true)
                if (status.state === 'copying') {
                    progress?.bytes('copy', status.bytes, Math.max(status.plannedBytes, status.bytes, 1), null)
                } else if (status.job !== null) {
                    try {
                        if (await rtbNativeClose(status.job) === 'closed') {
                            break
                        }
                    } catch (error) {
                        console.error(error)
                    }
                    closeFailures += 1
                    if (closeFailures >= FOLLOW_CLOSE_ATTEMPTS) {
                        busy.end()
                        progress?.leave()
                        await adopted?.end('kept')
                        return
                    }
                }
            }
            await (options.sleep ?? pollSleep)(NATIVE_POLL_MS)
        }
    } catch (error) {
        console.error(error)
        busy.end()
        progress?.leave()
        await adopted?.end('kept')
        return
    }
    setNativeRestoreJob(false)
    busy.end()
    if (progress !== null && adopted !== null) {
        progress.leave()
        alertNormal(language.nativeImportReattachDone)
        // Only after the text was shown: a kill before this point leaves the marker for the next start's one notice. The
        // handover follower (no card) shows nothing and clears nothing; its shell cleared as the marker's owner.
        await adopted.end('shown')
    }
}

/**
 * Runs at boot before the boot screen, the install and anything else that reads the job flag or the busy entries. A slot left holding a job before its copy began
 * is closed at once (nothing was written); a copy that runs or has ended is followed on the reattach card. Asks for the
 * status once and never throws. Answers what it found, for the interrupted-restore check: `none` (empty slot), `closed` (a
 * job that never began copying), `following` (a follower owns the text and the marker's clear) or `status-failed`.
 */
export async function nativeRtbRestoreAtBoot(
    deps: { sleep?: (ms: number) => Promise<void>, beforeFollow?: () => Promise<void> } = {},
): Promise<SlotDecision> {
    try {
        let status: RtbNativeStatus
        try {
            status = await rtbNativeStatus()
        } catch (error) {
            console.error(error)
            return 'status-failed'
        }
        if (status.state === 'none') {
            return 'none'
        }
        if (status.state === 'opened' || status.state === 'planned' || status.state === 'refused') {
            if (status.job !== null) {
                try {
                    await rtbNativeClose(status.job)
                } catch (error) {
                    console.error(error)
                }
            }
            return 'closed'
        }
        // The hook runs first (it sets the card's language); the flag and the busy entry follow at once, before this function
        // returns, so no boot screen, maintenance step or launch drain sees the page without them.
        if (deps.beforeFollow !== undefined) {
            try {
                await deps.beforeFollow()
            } catch (error) {
                console.error(error)
            }
        }
        setNativeRestoreJob(true)
        const busy = beginBusy('backupLoad')
        void followNativeRtbRestore(busy, { card: 'reattach', sleep: deps.sleep })
        return 'following'
    } catch (error) {
        console.error(error)
        return 'status-failed'
    }
}

//#endregion
