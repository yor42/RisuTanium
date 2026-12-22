/**
 * The page side of the native `.bin` import copy (`src-tauri/src/native_import.rs`): the page opens the file the person
 * picked by its content link or a local path, proves it is the file the page holds, lists and plans, and Rust copies the assets; no
 * asset byte travels through the page. Everything here is a driver over eight commands with injected waits, so a test
 * runs it over a fake of the commands.
 *
 * Contracts the callers rely on:
 * - Nothing is written before the copy starts: open, identity, listing, header check and plan only read (measurement builds add a walk and its cross-check).
 * - `runNativeCopy` returns only after the job was closed with the answer `closed`; a close that Rust refuses as busy throws,
 *   so no caller commits while a copy may still be writing.
 * - The job flag is set while a job may exist and cleared only after a close that answered `closed`, so the startup asset
 *   sweep, which reads the flag live, never deletes under a copy.
 * - A refusal before the copy is `fallback`: the JS route then runs over the same file. `busy` is never a fallback.
 * - Notes carry counts and states only, never a name, a link or content.
 */
import { invoke } from '@tauri-apps/api/core'
import { language } from 'src/lang'
import { alertNormal } from '../alert'
import { beginBusy, type BusyHandle } from '../process/memory/busyActions'
import { MEASURE } from '../process/memory/measureFlag'
import { BACKUP_ENCRYPTION_MARKER_NAME, BACKUP_INDEX_SHORT_NAME_BYTES, decodeEntryName, type BackupIndexEntry, type BackupWalkResult, type BinFile } from './backupContainer'
import type { HeldAssetJudge } from './binAssetHeld'
import { createNativeImportPlanner } from './nativeImportPlan'
import { checkListedHeaders, nativeSampleRandom } from './nativeListingCheck'
import { cardRestoreProgress, nativeReattachCardDef } from './restoreProgress'
import { adoptRestoreMarker, type SlotDecision } from './restoreMarker'

/** Where the native side reads the file from: a content link (Android) or a path the person picked in the desktop dialog. */
export type NativeSource =
    | { kind: 'contentUri', uri: string }
    | { kind: 'path', path: string }

export type NativeState = 'none' | 'opened' | 'listed' | 'planned' | 'copying' | 'done' | 'changed' | 'sourceRead' | 'failed'

export interface NativeStatus {
    /** The job's token; null when the slot is empty. */
    job: string | null
    state: NativeState
    size: number
    counts: { written: number, present: number, invalid: number }
    bytes: number
    invalid: { ordinal: number, reason: string }[]
    invalidNext: number | null
    flushFailed: boolean
    failure: string | null
    /** The stage timing of a Rust build made with the `measure` feature, kept raw; set only in a measurement build. */
    measure?: unknown
}

export interface NativeListedEntry {
    ordinal: number
    offset: number
    nameLength: number
    dataLength: number
    name: Uint8Array
}

export interface NativePlanItem {
    ordinal: number
    key: string
    compare: boolean
    group: number
}

/** A command the native side refused, with its short reason (`busy`, `noJob`, `overBound`, ... or `unavailable`). */
export class NativeRefusal extends Error {
    readonly reason: string
    constructor(reason: string, detail: string) {
        super(detail)
        this.reason = reason
    }
}

const TERMINAL_STATES: ReadonlySet<NativeState> = new Set<NativeState>(['done', 'changed', 'sourceRead', 'failed'])

/** The longest asset page of a plan call; Rust's own bound is checked on its side. */
export const NATIVE_PLAN_PAGE = 4096
export const NATIVE_POLL_MS = 500
/** The copy's worker count unless a measurement build overrides it. */
export const NATIVE_IMPORT_WORKERS = 1

const WORKERS_KEY = 'risu-measure-native-workers'
const IDENTITY_KEY = 'risu-measure-native-identity'
const CHECK_KEY = 'risu-measure-native-check'
const LAYOUT_KEY = 'risu-measure-native-layout'
const SYNC_KEY = 'risu-measure-native-sync'
const TEMP_KEY = 'risu-measure-native-temp'

//#region job flag

let jobFlag = false

/** True while a native import job may exist; read live by the startup asset sweep. */
export function nativeImportJobActive(): boolean {
    return jobFlag
}

export function setNativeImportJob(on: boolean): void {
    jobFlag = on
}

//#endregion

//#region knobs

/** The worker count a measurement build asks for: `1` to `4`, anything else is the default. Never read in a release build. */
export function parseNativeWorkersKnob(measure: boolean, raw: string | null): number {
    if (!measure || raw === null || !/^[1-4]$/.test(raw)) {
        return NATIVE_IMPORT_WORKERS
    }
    return Number(raw)
}

/** True only in a measurement build whose storage says `mismatch`: the identity check is forced to fail. */
export function nativeIdentityKnob(measure: boolean, raw: string | null): boolean {
    return measure && raw === 'mismatch'
}

/** What a measurement build's check knob asks for: `header` forces a header disagreement, `nowalk` skips the measurement walk. Null in a release build and for any other text. */
export function nativeCheckKnob(measure: boolean, raw: string | null): 'header' | 'nowalk' | null {
    return measure && (raw === 'header' || raw === 'nowalk') ? raw : null
}

/** What a measurement build's layout, sync and temp knobs ask for; a release build never carries a value. `syncOff` and `tempSub` are the page's names, not the wire names of the copy command. */
export interface NativeMeasureKnobs {
    layout: 'zz' | 'shard32' | null
    syncOff: boolean
    tempSub: boolean
}

/**
 * Reads the three copy knobs. An absent or empty value is the default; the only recognised values are `zz` or `shard32`
 * (layout), `off` (sync) and `subdir` (temp). Any other value is invalid and names its field, never the value. A release
 * build (`measure` false) ignores every raw value.
 */
export function nativeMeasureKnobsOf(
    measure: boolean,
    raw: { layout: string | null, sync: string | null, temp: string | null },
): { kind: 'ok', knobs: NativeMeasureKnobs } | { kind: 'invalid', fields: ('layout' | 'sync' | 'temp')[] } {
    const knobs: NativeMeasureKnobs = { layout: null, syncOff: false, tempSub: false }
    if (!measure) {
        return { kind: 'ok', knobs }
    }
    const fields: ('layout' | 'sync' | 'temp')[] = []
    if (raw.layout === 'zz' || raw.layout === 'shard32') {
        knobs.layout = raw.layout
    } else if (raw.layout !== null && raw.layout !== '') {
        fields.push('layout')
    }
    if (raw.sync === 'off') {
        knobs.syncOff = true
    } else if (raw.sync !== null && raw.sync !== '') {
        fields.push('sync')
    }
    if (raw.temp === 'subdir') {
        knobs.tempSub = true
    } else if (raw.temp !== null && raw.temp !== '') {
        fields.push('temp')
    }
    return fields.length > 0 ? { kind: 'invalid', fields } : { kind: 'ok', knobs }
}

/** Measurement build only: the one note per import that echoes the effective knobs; `none` stands for a default. */
export function nativeMeasureKnobsNote(knobs: NativeMeasureKnobs): string {
    if (!MEASURE) {
        return ''
    }
    return `native measure knobs layout=${knobs.layout ?? 'none'} sync=${knobs.syncOff ? 'off' : 'none'} temp=${knobs.tempSub ? 'subdir' : 'none'}`
}

/** Measurement build only: the `knobs` argument of the copy command, null when neither the sync nor the temp knob is set. */
export function nativeCopyKnobsArg(knobs: NativeMeasureKnobs): { noFileSync?: true, tempSubdir?: true } | null {
    if (!MEASURE || (!knobs.syncOff && !knobs.tempSub)) {
        return null
    }
    return {
        ...(knobs.syncOff ? { noFileSync: true as const } : {}),
        ...(knobs.tempSub ? { tempSubdir: true as const } : {}),
    }
}

/**
 * The measurement layout of a planned asset key: `zz` puts every asset under `assets/zz/`, `shard32` under `assets/<hh>/` where
 * `hh` is the first hex byte of the name modulo 32 as two lowercase digits. A name that does not start with two hex digits keeps
 * its key.
 */
export function measureLayoutKey(key: string, layout: 'zz' | 'shard32'): string {
    const slash = key.lastIndexOf('/')
    const dir = key.slice(0, slash + 1)
    const name = key.slice(slash + 1)
    if (layout === 'zz') {
        return `${dir}zz/${name}`
    }
    if (!/^[0-9a-fA-F]{2}/.test(name)) {
        return key
    }
    return `${dir}${(parseInt(name.slice(0, 2), 16) % 32).toString(16).padStart(2, '0')}/${name}`
}

function readKnob(key: string): string | null {
    try {
        return typeof localStorage === 'undefined' ? null : localStorage.getItem(key)
    } catch {
        return null
    }
}

export function nativeImportWorkers(): number {
    return MEASURE ? parseNativeWorkersKnob(true, readKnob(WORKERS_KEY)) : NATIVE_IMPORT_WORKERS
}

function identityForcedToFail(): boolean {
    return MEASURE ? nativeIdentityKnob(true, readKnob(IDENTITY_KEY)) : false
}

/** Measurement build only: the effective copy knobs. An unrecognised value notes its key and refuses the import. */
function requireNativeMeasureKnobs(note: (text: string) => void): NativeMeasureKnobs {
    const parsed = MEASURE
        ? nativeMeasureKnobsOf(true, { layout: readKnob(LAYOUT_KEY), sync: readKnob(SYNC_KEY), temp: readKnob(TEMP_KEY) })
        : nativeMeasureKnobsOf(false, { layout: null, sync: null, temp: null })
    if (parsed.kind === 'invalid') {
        const keyOf = { layout: LAYOUT_KEY, sync: SYNC_KEY, temp: TEMP_KEY }
        note(`native measure knob invalid ${parsed.fields.map((field) => keyOf[field]).join(',')}`)
        throw new NativeRefusal('measureKnob', 'a measurement knob holds an unrecognised value')
    }
    return parsed.knobs
}

//#endregion

//#region commands

function refusalOf(error: unknown): NativeRefusal {
    if (error instanceof NativeRefusal) {
        return error
    }
    const text = typeof error === 'string' ? error : error instanceof Error ? error.message : String(error)
    if (/not found|not allowed|unknown command/i.test(text) && !/^[A-Za-z]+$/.test(text)) {
        return new NativeRefusal('unavailable', text)
    }
    const reason = /^[A-Za-z]{1,24}/.exec(text)?.[0] ?? 'refused'
    return new NativeRefusal(reason, text)
}

async function call(command: string, args: Record<string, unknown>): Promise<unknown> {
    try {
        return await invoke<unknown>(command, args)
    } catch (error) {
        throw refusalOf(error)
    }
}

function asRecord(value: unknown): Record<string, unknown> {
    if (typeof value !== 'object' || value === null) {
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

function bytesOfBase64(text: unknown): Uint8Array {
    if (typeof text !== 'string') {
        throw new NativeRefusal('badReply', 'a native window is not text')
    }
    const raw = atob(text)
    const out = new Uint8Array(raw.length)
    for (let index = 0; index < raw.length; index++) {
        out[index] = raw.charCodeAt(index)
    }
    return out
}

/** Opens `source` by the command that matches its kind; the reply is the same for both. */
export async function nativeOpenSource(source: NativeSource): Promise<{ job: string, size: number }> {
    const reply = asRecord(source.kind === 'path'
        ? await call('native_import_open_path', { path: source.path })
        : await call('native_import_open_uri', { uri: source.uri }))
    if (typeof reply.job !== 'string') {
        throw new NativeRefusal('badReply', 'the native open names no job')
    }
    return { job: reply.job, size: numberOf(reply.size) }
}

export async function nativeSample(job: string, offsets: number[]): Promise<Uint8Array[]> {
    const reply = await call('native_import_sample', { job, offsets })
    if (!Array.isArray(reply)) {
        throw new NativeRefusal('badReply', 'the native samples are not a list')
    }
    return reply.map(bytesOfBase64)
}

export async function nativeList(job: string, cursor: number): Promise<{ entries: NativeListedEntry[], status: 'next' | 'end' | 'truncated', cursor: number }> {
    const reply = asRecord(await call('native_import_list', { job, cursor }))
    if (!Array.isArray(reply.entries) || (reply.status !== 'next' && reply.status !== 'end' && reply.status !== 'truncated')) {
        throw new NativeRefusal('badReply', 'the native listing has no entries or status')
    }
    const entries = reply.entries.map((row): NativeListedEntry => {
        const entry = asRecord(row)
        return {
            ordinal: numberOf(entry.ordinal),
            offset: numberOf(entry.offset),
            nameLength: numberOf(entry.nameLength),
            dataLength: numberOf(entry.dataLength),
            name: bytesOfBase64(entry.name),
        }
    })
    return { entries, status: reply.status, cursor: numberOf(reply.cursor) }
}

export async function nativePlan(job: string, items: readonly NativePlanItem[]): Promise<void> {
    await call('native_import_plan', { job, entries: items })
}

/** `knobs` rides along only in a measurement build that set the sync or temp knob; otherwise the call is `{ job, workers }`. */
export async function nativeCopy(job: string, workers: number, knobs: { noFileSync?: true, tempSubdir?: true } | null = null): Promise<void> {
    await call('native_import_copy', knobs === null ? { job, workers } : { job, workers, knobs })
}

function readStatus(raw: unknown): NativeStatus {
    const reply = asRecord(raw)
    const state = reply.state
    if (typeof state !== 'string') {
        throw new NativeRefusal('badReply', 'the native status names no state')
    }
    if (state === 'none') {
        return { job: null, state: 'none', size: 0, counts: { written: 0, present: 0, invalid: 0 }, bytes: 0, invalid: [], invalidNext: null, flushFailed: false, failure: null }
    }
    if (!['opened', 'listed', 'planned', 'copying', 'done', 'changed', 'sourceRead', 'failed'].includes(state)) {
        throw new NativeRefusal('badReply', 'the native status names an unknown state')
    }
    const counts = asRecord(reply.counts)
    const invalid = Array.isArray(reply.invalid) ? reply.invalid.map((row) => {
        const entry = asRecord(row)
        return { ordinal: numberOf(entry.ordinal), reason: typeof entry.reason === 'string' ? entry.reason : 'refused' }
    }) : []
    return {
        job: typeof reply.job === 'string' ? reply.job : null,
        state: state as NativeState,
        size: numberOf(reply.size),
        counts: { written: numberOf(counts.written), present: numberOf(counts.present), invalid: numberOf(counts.invalid) },
        bytes: numberOf(reply.bytes),
        invalid,
        invalidNext: typeof reply.invalidNext === 'number' ? reply.invalidNext : null,
        flushFailed: reply.flushFailed === true,
        failure: typeof reply.failure === 'string' ? reply.failure : null,
        ...(MEASURE && reply.measure !== undefined ? { measure: reply.measure } : {}),
    }
}

/** The status of `job`, or of whichever job holds the slot when none is named; `state: 'none'` for an empty slot. */
export async function nativeStatus(job?: string, invalidFrom?: number): Promise<NativeStatus> {
    return readStatus(await call('native_import_status', { job: job ?? null, invalidFrom: invalidFrom ?? null }))
}

/**
 * Closes `job`. `closed` also covers a job that is already gone (a job that is gone cannot be copying); `busy` means the
 * copy still runs. Every other refusal throws, so a caller never takes an unknown answer for a closed job.
 */
export async function nativeClose(job: string): Promise<'closed' | 'busy'> {
    try {
        await call('native_import_close', { job })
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

/** Closes `job` where an exit cannot act on the answer; clears the flag only after a `closed` answer. Never throws. */
export async function closeNativeJobQuietly(job: string): Promise<boolean> {
    try {
        if (await nativeClose(job) === 'closed') {
            setNativeImportJob(false)
            return true
        }
    } catch (error) {
        console.error(error)
    }
    return false
}

//#endregion

//#region pure helpers

/** Eight windows spread over the file, the first at 0 and the last at the file's final 4096 bytes. */
export function sampleOffsets(size: number): number[] {
    return Array.from({ length: 8 }, (_, k) => Math.max(0, Math.floor(k * (size - 4096) / 7)))
}

/** The name an entry is routed by: what the container's own decoder makes of the name bytes (a leading byte-order mark is dropped). */
export function routingName(raw: Uint8Array): string {
    const framed = new Uint8Array(4 + raw.length)
    framed.set(raw, 4)
    return decodeEntryName(framed, raw.length)
}

/** The routing name of the entry at `entry`, read from the file again. */
export async function readRoutingName(file: BinFile, entry: Pick<BackupIndexEntry, 'headerOffset' | 'nameLength'>): Promise<string> {
    const start = entry.headerOffset + 4
    return routingName(new Uint8Array(await file.slice(start, start + entry.nameLength).arrayBuffer()))
}

//#endregion

//#region pre-copy

export type NativeNote = (text: string) => void

/** The page's index of a file, as the walk or the listing builds it: names are keyed by the entry's header offset. */
export interface NativeIndexView {
    entries: readonly BackupIndexEntry[]
    names: ReadonlyMap<number, string>
}

export interface NativeListingIndex {
    entries: BackupIndexEntry[]
    /** The routing name of every entry whose name is at most `BACKUP_INDEX_SHORT_NAME_BYTES` long, by header offset. */
    names: Map<number, string>
    /** The routing name of every entry, in file order. */
    routingNames: string[]
}

export interface NativeOpenDeps {
    source: NativeSource
    file: BinFile
    cancelRequested: () => boolean
    note: NativeNote
    /** Reports the bytes of the file the listing has covered so far and the file's size. */
    onProgress: (covered: number, total: number) => void
    /** Whether the index holds the database entry; with none the file is the JS route's to refuse. */
    hasDatabase: (entries: readonly BackupIndexEntry[], names: ReadonlyMap<number, string>) => boolean
    /** The page's own header walk, run only in a measurement build, and only to check the listing against. */
    measureWalk: () => Promise<BackupWalkResult>
}

export type NativeOpenResult =
    | { kind: 'ready', job: string, entries: BackupIndexEntry[], names: Map<number, string>, routingNames: string[], walk?: BackupWalkResult }
    | { kind: 'fallback', walk?: BackupWalkResult }
    | { kind: 'busy' }
    | { kind: 'canceled' }

function foldListedRow(index: NativeListingIndex, row: NativeListedEntry): void {
    const name = routingName(row.name)
    index.entries.push({ headerOffset: row.offset, nameLength: row.nameLength, dataLength: row.dataLength, headerLength: 8 + row.nameLength })
    index.routingNames.push(name)
    if (row.nameLength <= BACKUP_INDEX_SHORT_NAME_BYTES) {
        index.names.set(row.offset, name)
    }
}

/** The page's index of a file as the Rust listing describes it: the walk's entries, and its names for the short-named entries. */
export function indexOfNativeListing(rows: readonly NativeListedEntry[]): NativeListingIndex {
    const index: NativeListingIndex = { entries: [], names: new Map(), routingNames: [] }
    for (const row of rows) {
        foldListedRow(index, row)
    }
    return index
}

/** The first place two indexes of the same file differ: the ordinal and the field, or null when they are equal. A different count is reported at the first ordinal only one of them holds. */
export function firstIndexDifference(a: NativeIndexView, b: NativeIndexView): { ordinal: number, field: string } | null {
    const common = Math.min(a.entries.length, b.entries.length)
    for (let ordinal = 0; ordinal < common; ordinal++) {
        const left = a.entries[ordinal]
        const right = b.entries[ordinal]
        if (left.headerOffset !== right.headerOffset) {
            return { ordinal, field: 'offset' }
        }
        if (left.nameLength !== right.nameLength) {
            return { ordinal, field: 'nameLength' }
        }
        if (left.dataLength !== right.dataLength) {
            return { ordinal, field: 'dataLength' }
        }
        if (left.headerLength !== right.headerLength) {
            return { ordinal, field: 'headerLength' }
        }
        if (a.names.get(left.headerOffset) !== b.names.get(left.headerOffset)) {
            return { ordinal, field: 'name' }
        }
    }
    return a.entries.length === b.entries.length ? null : { ordinal: common, field: 'count' }
}

function sameWindow(a: Uint8Array, b: Uint8Array): boolean {
    if (a.length !== b.length) {
        return false
    }
    for (let index = 0; index < a.length; index++) {
        if (a[index] !== b[index]) {
            return false
        }
    }
    return true
}

/**
 * Opens `source` natively and proves it is the file the page holds: the same size, the same eight windows, and a listing that
 * frames the whole file without a gap, lists no encryption marker, holds the database, and agrees with the headers the page
 * re-reads from its own file (`checkListedHeaders`). The page's index is built from the listing. A measurement build also walks
 * the file and compares the two index entry by entry; the walk rides on the answer so a fallback does not repeat it. Every
 * refusal closes the job and answers `fallback`; a Cancel closes it and answers `canceled`; Rust refusing the open as busy
 * answers `busy`. A `ready` answer leaves the job open for the caller to close. A measurement build whose copy knob holds an
 * unrecognised value throws before opening, so no job exists and the restore ends failed.
 */
export async function openNativeImport(deps: NativeOpenDeps): Promise<NativeOpenResult> {
    if (MEASURE) {
        requireNativeMeasureKnobs(deps.note)
    }
    let job: string
    let size: number
    try {
        const opened = await nativeOpenSource(deps.source)
        job = opened.job
        size = opened.size
    } catch (error) {
        const refusal = refusalOf(error)
        if (refusal.reason === 'busy') {
            deps.note('native route: busy')
            return { kind: 'busy' }
        }
        deps.note(`native route: open refused (${refusal.reason})`)
        return { kind: 'fallback' }
    }
    setNativeImportJob(true)
    const leave = async (result: { kind: 'fallback', walk?: BackupWalkResult } | { kind: 'canceled' }, note: string | null): Promise<NativeOpenResult> => {
        if (note !== null) {
            deps.note(note)
        }
        await closeNativeJobQuietly(job)
        return result
    }
    try {
        if (deps.cancelRequested()) {
            return await leave({ kind: 'canceled' }, null)
        }
        if (size !== deps.file.size) {
            return await leave({ kind: 'fallback' }, 'native route: size mismatch')
        }
        const offsets = sampleOffsets(size)
        const windows = await nativeSample(job, offsets)
        if (deps.cancelRequested()) {
            return await leave({ kind: 'canceled' }, null)
        }
        let same = windows.length === offsets.length && !identityForcedToFail()
        for (let index = 0; same && index < offsets.length; index++) {
            const own = new Uint8Array(await deps.file.slice(offsets[index], Math.min(offsets[index] + 4096, size)).arrayBuffer())
            same = sameWindow(own, windows[index])
        }
        if (!same) {
            return await leave({ kind: 'fallback' }, 'native route: sample mismatch')
        }
        const index: NativeListingIndex = { entries: [], names: new Map(), routingNames: [] }
        // Where the next listed entry must start: the listing frames the file from byte 0 without a gap or an overlap.
        let expectedOffset = 0
        let cursor = 0
        for (;;) {
            const page = await nativeList(job, cursor)
            if (deps.cancelRequested()) {
                return await leave({ kind: 'canceled' }, null)
            }
            for (const row of page.entries) {
                if (row.ordinal !== index.entries.length) {
                    return await leave({ kind: 'fallback' }, 'native route: listing count differs')
                }
                if (row.offset !== expectedOffset) {
                    return await leave({ kind: 'fallback' }, `native route: listing differs at ordinal ${row.ordinal} (offset)`)
                }
                // A name that decodes to the encryption marker is a difference: that file is the JS route's to refuse.
                if (routingName(row.name) === BACKUP_ENCRYPTION_MARKER_NAME) {
                    return await leave({ kind: 'fallback' }, 'native route: marker name listed')
                }
                foldListedRow(index, row)
                expectedOffset = row.offset + 8 + row.nameLength + row.dataLength
            }
            deps.onProgress(Math.min(expectedOffset, size), size)
            if (page.status === 'truncated') {
                return await leave({ kind: 'fallback' }, 'native route: listing truncated')
            }
            if (page.status === 'end') {
                break
            }
            cursor = page.cursor
        }
        if (expectedOffset !== size) {
            return await leave({ kind: 'fallback' }, 'native route: listing ends early')
        }
        if (!deps.hasDatabase(index.entries, index.names)) {
            return await leave({ kind: 'fallback' }, 'native route: no database listed')
        }
        const mode = MEASURE ? nativeCheckKnob(true, readKnob(CHECK_KEY)) : null
        if (MEASURE && mode === 'header') {
            return await leave({ kind: 'fallback' }, 'native route: header differs (forced)')
        }
        const startedAt = MEASURE ? performance.now() : 0
        const checked = await checkListedHeaders(
            deps.file,
            index.entries.map((entry, ordinal) => ({ ...entry, name: index.routingNames[ordinal] })),
            { random: nativeSampleRandom, cancelRequested: deps.cancelRequested },
        )
        if (checked.kind === 'canceled') {
            return await leave({ kind: 'canceled' }, null)
        }
        if (checked.kind === 'differs') {
            return await leave({ kind: 'fallback' }, `native route: ${checked.note}`)
        }
        if (MEASURE) {
            deps.note(`native check: ${checked.headers} headers, ${checked.reads} reads, ${Math.round(performance.now() - startedAt)} ms`)
        }
        if (!MEASURE || mode === 'nowalk') {
            return { kind: 'ready', job, entries: index.entries, names: index.names, routingNames: index.routingNames }
        }
        // Measurement only: the page's own walk, compared with the whole listing.
        let walk: BackupWalkResult
        try {
            walk = await deps.measureWalk()
        } catch (error) {
            if (deps.cancelRequested()) {
                return await leave({ kind: 'canceled' }, null)
            }
            throw error
        }
        if (deps.cancelRequested()) {
            return await leave({ kind: 'canceled' }, null)
        }
        const difference = firstIndexDifference(walk, index)
        if (difference !== null) {
            return await leave({ kind: 'fallback', walk }, difference.field === 'count' ? 'native route: listing count differs' : `native route: listing differs at ordinal ${difference.ordinal} (${difference.field})`)
        }
        deps.note(`measure cross-check: agreed, ${index.entries.length} entries`)
        return { kind: 'ready', job, entries: index.entries, names: index.names, routingNames: index.routingNames, walk }
    } catch (error) {
        const refusal = refusalOf(error)
        return await leave({ kind: 'fallback' }, refusal.reason === 'overBound' ? 'native route: over bound (list)' : `native route: check refused (${refusal.reason})`)
    }
}

export interface NativePlanDeps {
    judge: Pick<HeldAssetJudge, 'observe' | 'listedSize'> | null
    noteWritten: (key: string) => void
    /** The page's own size decision for the entry at this ordinal. */
    tooLarge: (ordinal: number) => boolean
    entries: readonly BackupIndexEntry[]
    cancelRequested: () => boolean
    note: NativeNote
}

export interface NativeInlayPart {
    ordinal: number
    name: string
    hash: string
    index: number
}

export type NativePlanResult =
    | { kind: 'ready', plannedBytes: number, inlays: NativeInlayPart[], tooLargeNames: string[] }
    | { kind: 'fallback' }
    | { kind: 'canceled' }

/**
 * Routes every entry in file order with the planner the JS loop shares and sends the asset rows to Rust in pages. At least
 * one plan call is made, an empty page when the file holds no asset, because Rust copies only a planned job. Each sent
 * page's items are dropped; only the inlay parts and the names left out for size are kept.
 */
export async function planNativeImport(job: string, names: readonly string[], deps: NativePlanDeps): Promise<NativePlanResult> {
    let knobs: NativeMeasureKnobs | null = null
    if (MEASURE) {
        try {
            knobs = requireNativeMeasureKnobs(deps.note)
        } catch (error) {
            await closeNativeJobQuietly(job)
            throw error
        }
        deps.note(nativeMeasureKnobsNote(knobs))
    }
    const planner = createNativeImportPlanner({ judge: deps.judge, noteWritten: deps.noteWritten, withGroups: true })
    const inlays: NativeInlayPart[] = []
    const tooLargeNames: string[] = []
    let plannedBytes = 0
    let page: NativePlanItem[] = []
    let sent = 0
    const leave = async (result: { kind: 'fallback' } | { kind: 'canceled' }, note: string | null): Promise<NativePlanResult> => {
        if (note !== null) {
            deps.note(note)
        }
        await closeNativeJobQuietly(job)
        return result
    }
    try {
        for (let ordinal = 0; ordinal < names.length; ordinal++) {
            const entry = deps.entries[ordinal]
            const planned = planner.route(names[ordinal], entry.dataLength, deps.tooLarge(ordinal))
            if (planned.kind === 'inlay') {
                inlays.push({ ordinal, name: names[ordinal], hash: planned.hash, index: planned.index })
            } else if (planned.kind === 'tooLarge') {
                tooLargeNames.push(names[ordinal])
            } else if (planned.kind === 'asset') {
                let key = planned.key
                if (MEASURE && knobs !== null && knobs.layout !== null) {
                    key = measureLayoutKey(planned.key, knobs.layout)
                    deps.noteWritten(key)
                }
                page.push({ ordinal, key, compare: planned.compare, group: planned.group })
                plannedBytes += entry.dataLength
                if (page.length >= NATIVE_PLAN_PAGE) {
                    await nativePlan(job, page)
                    sent += 1
                    page = []
                    if (deps.cancelRequested()) {
                        return await leave({ kind: 'canceled' }, null)
                    }
                }
            }
        }
        if (page.length > 0 || sent === 0) {
            await nativePlan(job, page)
            if (deps.cancelRequested()) {
                return await leave({ kind: 'canceled' }, null)
            }
        }
        return { kind: 'ready', plannedBytes, inlays, tooLargeNames }
    } catch (error) {
        const refusal = refusalOf(error)
        return await leave({ kind: 'fallback' }, refusal.reason === 'overBound' ? 'native route: over bound (plan)' : `native route: plan refused (${refusal.reason})`)
    }
}

//#endregion

//#region copy

const realSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
let pollSleep: (ms: number) => Promise<void> = realSleep

/** Replaces the wait between two status polls; null restores the real one. For tests. */
export function overrideNativePollSleepForTests(replacement: ((ms: number) => Promise<void>) | null): void {
    pollSleep = replacement ?? realSleep
}

const STAGE_NAMES = ['sourceRead', 'create', 'write', 'sync', 'rename', 'other'] as const

function stageLine(stages: Record<string, unknown>, files: number): string {
    return STAGE_NAMES.map((name) => {
        const stage = asRecord(stages[name])
        const perFile = files > 0 ? numberOf(stage.us) / files / 1000 : 0
        return `${name}=${perFile.toFixed(2)}ms(max ${(numberOf(stage.maxUs) / 1000).toFixed(1)})`
    }).join(' ')
}

/**
 * Measurement build only: the notes for the stage rows of the Rust timing that were not noted yet. `next` is the index of the
 * first row not yet noted; the new value comes back. A row is one window of written files: per stage the mean milliseconds
 * per file and, in brackets, the slowest single call. A reply that is not the expected shape gives no note and never throws.
 */
export function nativeStageNotes(measure: unknown, next: number): { notes: string[], next: number } {
    const notes: string[] = []
    if (!MEASURE) {
        return { notes, next }
    }
    try {
        const block = asRecord(measure)
        const windows = Array.isArray(block.windows) ? block.windows : []
        for (const raw of windows) {
            const row = asRecord(raw)
            const index = numberOf(row.w)
            if (index < next) {
                continue
            }
            const stages = asRecord(row.stages)
            const files = numberOf(asRecord(stages.wall).n)
            notes.push(`native stage w${index} files=${numberOf(row.files)} wallMs=${numberOf(row.wallMs)} ${stageLine(stages, files)}`)
            next = index + 1
        }
    } catch {
        // A malformed block is dropped; the copy goes on.
    }
    return { notes, next }
}

/** Measurement build only: one note for the whole copy, from the totals of the last status. */
export function nativeStageTotalNote(measure: unknown): string | null {
    if (!MEASURE) {
        return null
    }
    try {
        const block = asRecord(measure)
        const totals = asRecord(block.totals)
        const files = numberOf(asRecord(totals.wall).n)
        return `native stage totals files=${files} elapsedMs=${numberOf(block.elapsedMs)} dirSyncMs=${(numberOf(asRecord(totals.dirSync).us) / 1000).toFixed(1)} ${stageLine(totals, files)}`
    } catch {
        return null
    }
}

export interface NativeCopyDeps {
    workers: number
    /** How many entries the plan names, for the note. */
    entryCount: number
    onBytes: (done: number) => void
    /** The wait between two polls; the page's own wait when absent. */
    sleep?: (ms: number) => Promise<void>
    note: NativeNote
}

export interface NativeCopyEnd {
    state: 'done' | 'changed' | 'sourceRead' | 'failed'
    status: NativeStatus
    /** Every invalid row of the copy, in ordinal order. */
    invalid: { ordinal: number, reason: string }[]
}

/**
 * Starts the copy and waits until Rust ends it, then reads every invalid row and closes the job. Throws when the copy cannot
 * start, a status call fails, or the closing answer is not `closed`: the caller's own exit then ends the restore as failed
 * and the flag stays set, which is right while Rust may still be copying.
 */
export async function runNativeCopy(job: string, deps: NativeCopyDeps): Promise<NativeCopyEnd> {
    try {
        const arg = MEASURE ? nativeCopyKnobsArg(requireNativeMeasureKnobs(deps.note)) : null
        await nativeCopy(job, deps.workers, arg)
    } catch (error) {
        await closeNativeJobQuietly(job)
        throw error
    }
    deps.note(`native route: copy started, ${deps.entryCount} entries, workers ${deps.workers}`)
    let status: NativeStatus
    let stageNext = 0
    for (;;) {
        await (deps.sleep ?? pollSleep)(NATIVE_POLL_MS)
        status = await nativeStatus(job)
        if (status.state === 'none') {
            throw new NativeRefusal('noJob', 'the native job vanished during the copy')
        }
        setNativeImportJob(true)
        deps.onBytes(status.bytes)
        if (MEASURE && status.measure !== undefined) {
            const staged = nativeStageNotes(status.measure, stageNext)
            stageNext = staged.next
            staged.notes.forEach(deps.note)
        }
        if (TERMINAL_STATES.has(status.state)) {
            break
        }
    }
    const invalid = [...status.invalid]
    let next = status.invalidNext
    while (next !== null) {
        const more = await nativeStatus(job, next)
        invalid.push(...more.invalid)
        next = more.invalidNext !== null && more.invalidNext > next ? more.invalidNext : null
    }
    if (MEASURE && status.measure !== undefined) {
        const staged = nativeStageNotes(status.measure, stageNext)
        staged.notes.forEach(deps.note)
        const totals = nativeStageTotalNote(status.measure)
        if (totals !== null) {
            deps.note(totals)
        }
    }
    deps.note(`native route: copy ended ${status.state}, written ${status.counts.written} present ${status.counts.present} invalid ${status.counts.invalid}`)
    if (await nativeClose(job) !== 'closed') {
        throw new NativeRefusal('busy', 'the native job did not close after the copy')
    }
    setNativeImportJob(false)
    return { state: status.state as NativeCopyEnd['state'], status, invalid }
}

//#endregion

//#region reattach

export interface FollowDeps {
    sleep?: (ms: number) => Promise<void>
    /** Awaited once before a found copy is adopted (flag, busy entry, card); a failure is logged and never stops the adoption. */
    beforeFollow?: () => Promise<void>
}

/** Close failures after a terminal state that the follower retries before it gives up and leaves the flag set. */
const FOLLOW_CLOSE_ATTEMPTS = 20

/**
 * Follows a copy a previous page of this app left running, on a card with no Cancel, until Rust ends it; then closes the job,
 * clears the flag, ends the busy entry and tells the person to restore the same file again. A copy is never closed while it
 * runs. A job that is gone ends the follow; any other failure to read the status keeps polling and keeps the busy entry.
 */
export async function followNativeImport(busy: BusyHandle, deps: FollowDeps = {}): Promise<void> {
    const adopted = adoptRestoreMarker()
    const progress = cardRestoreProgress(nativeReattachCardDef(), null)
    let closeFailures = 0
    try {
        for (;;) {
            let status: NativeStatus | null = null
            try {
                status = await nativeStatus()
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
                setNativeImportJob(true)
                progress.bytes('copy', status.bytes, Math.max(status.size, 1), null)
                if (TERMINAL_STATES.has(status.state) && status.job !== null) {
                    try {
                        if (await nativeClose(status.job) === 'closed') {
                            break
                        }
                    } catch (error) {
                        console.error(error)
                    }
                    closeFailures += 1
                    if (closeFailures >= FOLLOW_CLOSE_ATTEMPTS) {
                        busy.end()
                        progress.leave()
                        await adopted.end('kept')
                        return
                    }
                }
            }
            await (deps.sleep ?? pollSleep)(NATIVE_POLL_MS)
        }
    } catch (error) {
        console.error(error)
        busy.end()
        progress.leave()
        await adopted.end('kept')
        return
    }
    setNativeImportJob(false)
    busy.end()
    progress.leave()
    alertNormal(language.nativeImportReattachDone)
    // Only after the text was shown: a kill before this point leaves the marker for the next start's one notice.
    await adopted.end('shown')
}

async function runBeforeFollow(deps: FollowDeps): Promise<void> {
    if (deps.beforeFollow === undefined) {
        return
    }
    try {
        await deps.beforeFollow()
    } catch (error) {
        console.error(error)
    }
}

/**
 * Runs at boot before the boot screen, the install and anything else that reads the job flag or the busy entries. A slot left holding a job before its copy began
 * is closed at once (nothing was written); a copy that runs or has ended is followed on a card. It asks for the status once,
 * closes at once only a job that never started copying, and leaves a started copy to the follower; never throws. The answer
 * tells the interrupted-restore check which slot state it found: `following` leaves the text and the marker clear to the follower.
 */
export async function nativeImportAtBoot(deps: FollowDeps = {}): Promise<SlotDecision> {
    try {
        let status: NativeStatus
        try {
            status = await nativeStatus()
        } catch (error) {
            console.error(error)
            return 'status-failed'
        }
        if (status.state === 'none') {
            return 'none'
        }
        if (status.state === 'opened' || status.state === 'listed' || status.state === 'planned') {
            if (status.job !== null) {
                await closeNativeJobQuietly(status.job)
            }
            return 'closed'
        }
        // The hook runs first (it sets the card's language); the flag and the busy entry follow at once, before this function
        // returns, so no boot screen, maintenance step or launch drain sees the page without them.
        await runBeforeFollow(deps)
        setNativeImportJob(true)
        const busy = beginBusy('backupLoad')
        void followNativeImport(busy, deps)
        return 'following'
    } catch (error) {
        console.error(error)
        return 'status-failed'
    }
}

//#endregion
