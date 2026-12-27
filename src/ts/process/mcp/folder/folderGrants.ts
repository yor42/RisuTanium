import { invoke } from '@tauri-apps/api/core'
import { SvelteMap } from 'svelte/reactivity'
import type { ToolLoopGrantEntry } from '../../request/toolLoop'
import { getPageStorageMode } from '../../../storage/pageStorageMode'
import { isDesktopTransport } from '../../../storage/tauriByteTransport'
import { DBState } from '../../../stores.svelte'
import { assistantDeleteStepsInOrder, registerAssistantDeleteStep, type AssistantDeleteNote } from '../../utility/assistants/assistantDeleteSteps'
import { assistantAcceptsWork, findAssistant, readAssistants } from '../../utility/assistants/assistantModel'
import { FOLDER_CODES, failure, type FolderCode, type FolderResult } from './folderBackend'
import { FOLDER_RIGHTS, type FolderRight } from './folderRights'

/**
 * The page side of the folder grant commands (D1-2a). Desktop and store2 only: a page that is not one sends nothing and every
 * wrapper answers `folder-unsupported`. The one exception is `revokeAllFolderGrants`, which follows the desktop transport like
 * the allow set's `forgetAll`, so a restore that runs before the page mode is `store2` still empties the grants.
 *
 * Authority is minted only through `gatedCall`: it refuses while the grants are sealed by a restore, for an assistant that no
 * longer accepts work, and on a page whose `folder_page_reset` has not succeeded. A failed reset is retried by the next gated
 * call. Removals and the list are never gated, since refusing a removal would keep authority. Gated: pick, create, run open,
 * undo run open and setting an "always" slot (it widens authority). Not gated: narrow, single revoke, run close, revoke of a
 * subject, revoke all, clearing "always" slots and the list. `openUndoRun` is the only door to undo-mode handles.
 *
 * This module never changes the native allow set (no retain, forget or forget_all), and it must not import `folderConsent`,
 * which imports it. Log lines name the command and the code only, never a canon, a label or an id.
 */

export type GrantSubject = { kind: 'assistant' | 'utility-task', id: string }

export type FolderGrantDuration = 'once' | 'session' | 'remembered'

/** The "always" slots of a grant: `delete` holds the epoch of the delete that is always allowed. */
export type FolderGrantAlways = { changes: boolean, delete: string | null }

export type FolderGrantView = {
    id: string
    subject: GrantSubject
    label: string
    canon: string
    rights: string[]
    duration: FolderGrantDuration
    state: string
    at: number
    /** The user's edited name, or null when never edited (the label stands in; see `grantAlias`). */
    name: string | null
    auto: { create: number } | null
    always: FolderGrantAlways
}

/** The name the model and the UI address a granted folder by: the edited name, else the full label. */
export function grantAlias(view: Pick<FolderGrantView, 'name' | 'label'>): string {
    return view.name ?? view.label
}

/** A folder chosen in the native dialog: the claim is redeemed once by `createFolderGrant`; canon and label are for the UI only. */
export type FolderGrantPick =
    | { cancelled: true, claim?: undefined }
    | { cancelled: false, claim: string, canon: string, label: string }

export type FolderGrantsStore = 'loaded' | 'missing' | 'unreadable' | 'not-held'

/** `auto` is the count of automatic creates the handle was armed with, or `null` when it is unarmed (an undo handle, a repeated id, a handle made by a create). */
export type FolderRunHandle = { grant: string, handle: string, rights: string[], auto: number | null }

export type FolderRunOpened = {
    run: string
    handles: FolderRunHandle[]
    refused: { grant: string, code: FolderCode }[]
}

type Fields = Record<string, unknown>
type Empty = Record<never, never>

const IO: FolderResult<never> = { ok: false, code: 'io' }
const UNSUPPORTED: FolderResult<never> = { ok: false, code: 'folder-unsupported' }
const EXPIRED: FolderResult<never> = { ok: false, code: 'grant-expired' }

function asFields(value: unknown): Fields | null {
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Fields : null
}

function isCode(value: unknown): value is FolderCode {
    return typeof value === 'string' && (FOLDER_CODES as readonly string[]).includes(value)
}

function isCount(value: unknown): value is number {
    return typeof value === 'number' && Number.isInteger(value) && value >= 0
}

function isStringArray(value: unknown): value is string[] {
    return Array.isArray(value) && value.every((item) => typeof item === 'string')
}

/** Whether this page may use the grant commands: the desktop app on a writable store2 profile (the predicate `folderAvailable` uses). */
export function grantsAvailable(): boolean {
    return isDesktopTransport() && getPageStorageMode().kind === 'store2'
}

async function grantCall<T>(cmd: string, args: Record<string, unknown> | undefined, map: (raw: unknown) => FolderResult<T>): Promise<FolderResult<T>> {
    let raw: unknown
    try {
        raw = await invoke<unknown>(cmd, args)
    } catch (error) {
        return failure(error)
    }
    return map(raw)
}

const parseEmpty = (raw: unknown): FolderResult<Empty> => asFields(raw) === null ? IO : { ok: true }

function parseRevoked(raw: unknown): FolderResult<{ revoked: number, kept: boolean }> {
    const reply = asFields(raw)
    if (reply === null || !isCount(reply.revoked) || typeof reply.kept !== 'boolean') {
        return IO
    }
    return { ok: true, revoked: reply.revoked, kept: reply.kept }
}

function parseSubject(raw: unknown): GrantSubject | null {
    const subject = asFields(raw)
    if (subject === null || (subject.kind !== 'assistant' && subject.kind !== 'utility-task') || typeof subject.id !== 'string') {
        return null
    }
    return { kind: subject.kind, id: subject.id }
}

function parseGrant(raw: unknown): FolderGrantView | null {
    const grant = asFields(raw)
    if (grant === null) {
        return null
    }
    const subject = parseSubject(grant.subject)
    const { id, label, canon, rights, duration, state, at } = grant
    if (subject === null || typeof id !== 'string' || typeof label !== 'string' || typeof canon !== 'string' || !isStringArray(rights)
        || (duration !== 'once' && duration !== 'session' && duration !== 'remembered') || typeof state !== 'string'
        || typeof at !== 'number' || !Number.isFinite(at)) {
        return null
    }
    const rawName = grant.name
    const name = typeof rawName === 'string' ? rawName : rawName === null ? null : undefined
    if (name === undefined) {
        return null
    }
    const auto = parseAuto(grant.auto)
    const always = parseAlways(grant.always)
    if (auto === undefined || always === null) {
        return null
    }
    return { id, subject, label, canon, rights, duration, state, at, name, auto, always }
}

/** `null` is a valid absent value; `undefined` marks a malformed one. */
function parseAuto(raw: unknown): { create: number } | null | undefined {
    if (raw === null) {
        return null
    }
    const auto = asFields(raw)
    return auto === null || !isCount(auto.create) ? undefined : { create: auto.create }
}

function parseAlways(raw: unknown): FolderGrantAlways | null {
    const always = asFields(raw)
    if (always === null || typeof always.changes !== 'boolean') {
        return null
    }
    const rawEpoch = always.delete
    const epoch = typeof rawEpoch === 'string' ? rawEpoch : rawEpoch === null ? null : undefined
    return epoch === undefined ? null : { changes: always.changes, delete: epoch }
}

/** A malformed entry, or a store this build does not know, fails the whole reply: the boot reconcile revokes from this list. */
function parseList(raw: unknown): FolderResult<{ grants: FolderGrantView[], store: FolderGrantsStore }> {
    const reply = asFields(raw)
    if (reply === null || !Array.isArray(reply.grants)) {
        return IO
    }
    const store = reply.store
    if (store !== 'loaded' && store !== 'missing' && store !== 'unreadable' && store !== 'not-held') {
        return IO
    }
    const grants: FolderGrantView[] = []
    for (const item of reply.grants) {
        const grant = parseGrant(item)
        if (grant === null) {
            return IO
        }
        grants.push(grant)
    }
    return { ok: true, grants, store }
}

function parseRunOpened(raw: unknown): FolderResult<FolderRunOpened> {
    const reply = asFields(raw)
    if (reply === null || typeof reply.run !== 'string' || !Array.isArray(reply.handles) || !Array.isArray(reply.refused)) {
        return IO
    }
    const handles: FolderRunHandle[] = []
    for (const item of reply.handles) {
        const entry = asFields(item)
        if (entry === null || typeof entry.grant !== 'string' || typeof entry.handle !== 'string' || !isStringArray(entry.rights)) {
            return IO
        }
        // An absent key reads as unarmed: no skip follows from it.
        let auto: number | null = null
        if (entry.auto !== undefined && entry.auto !== null) {
            if (typeof entry.auto !== 'number' || !Number.isInteger(entry.auto) || entry.auto < 0) {
                return IO
            }
            auto = entry.auto
        }
        handles.push({ grant: entry.grant, handle: entry.handle, rights: entry.rights, auto })
    }
    const refused: FolderRunOpened['refused'] = []
    for (const item of reply.refused) {
        const entry = asFields(item)
        if (entry === null || typeof entry.grant !== 'string' || !isCode(entry.code)) {
            return IO
        }
        refused.push({ grant: entry.grant, code: entry.code })
    }
    return { ok: true, run: reply.run, handles, refused }
}

function parsePick(raw: unknown): FolderResult<FolderGrantPick> {
    const reply = asFields(raw)
    if (reply === null) {
        return IO
    }
    if (reply.cancelled === true) {
        return { ok: true, cancelled: true }
    }
    if (typeof reply.claim !== 'string' || typeof reply.canon !== 'string' || typeof reply.label !== 'string') {
        return IO
    }
    return { ok: true, cancelled: false, claim: reply.claim, canon: reply.canon, label: reply.label }
}

function parseCreated(raw: unknown): FolderResult<{ grant: FolderGrantView, kept: boolean, handle?: string }> {
    const reply = asFields(raw)
    const grant = reply === null ? null : parseGrant(reply.grant)
    const handle = reply?.handle
    if (reply === null || grant === null || typeof reply.kept !== 'boolean') {
        return IO
    }
    if (typeof handle === 'string') {
        return { ok: true, grant, kept: reply.kept, handle }
    }
    return handle === undefined ? { ok: true, grant, kept: reply.kept } : IO
}

function parseNarrowed(raw: unknown): FolderResult<{ grant: FolderGrantView, kept: boolean }> {
    const reply = asFields(raw)
    const grant = reply === null ? null : parseGrant(reply.grant)
    if (reply === null || grant === null || typeof reply.kept !== 'boolean') {
        return IO
    }
    return { ok: true, grant, kept: reply.kept }
}

function parseKept(raw: unknown): FolderResult<{ kept: boolean }> {
    const reply = asFields(raw)
    return reply === null || typeof reply.kept !== 'boolean' ? IO : { ok: true, kept: reply.kept }
}

// ---------------------------------------------------------------------------
// Seal and page reset
// ---------------------------------------------------------------------------

/** While a restore holds the clear, no authority call is sent. */
let grantsSealed = false
let resetDone = false
let resetInFlight: Promise<FolderResult<Empty>> | null = null

/** Seals the authority calls; the returned release is idempotent. */
export function sealFolderGrants(): () => void {
    grantsSealed = true
    let released = false
    return () => {
        if (!released) {
            released = true
            grantsSealed = false
        }
    }
}

/**
 * Drops the native Session and Once grants, claims and runs of the previous page, once per page. One success is final; a call
 * made while one is in flight shares it; a failure is not remembered, so the next caller sends the reset again.
 */
export function ensureFolderPageReset(): Promise<FolderResult<Empty>> {
    if (!grantsAvailable()) {
        return Promise.resolve(UNSUPPORTED)
    }
    if (resetDone) {
        return Promise.resolve({ ok: true })
    }
    resetInFlight ??= (async (): Promise<FolderResult<Empty>> => {
        try {
            const result = await grantCall('folder_page_reset', undefined, parseEmpty)
            if (result.ok) {
                resetDone = true
            }
            return result
        } finally {
            resetInFlight = null
        }
    })()
    return resetInFlight
}

/** Why a gated call is refused right now, or null: sealed by a restore, or an assistant that accepts no work. */
function refusalOf(subject: GrantSubject): FolderResult<never> | null {
    if (grantsSealed) {
        return EXPIRED
    }
    if (subject.kind === 'assistant' && !assistantAcceptsWork(subject.id)) {
        return EXPIRED
    }
    return null
}

/**
 * Whether a handle already minted for `subject` may still be used: the same rule `gatedCall` applies to minting, so false while
 * a restore or import clear holds the seal and for an assistant that accepts no work (deleting, or gone). A `utility-task` is
 * bound by the seal only. Synchronous and never awaits: callers check it right before each native call or card they guard.
 */
export function folderGrantSubjectHolds(subject: GrantSubject): boolean {
    return refusalOf(subject) === null
}

let runProbe: ((subject: GrantSubject) => boolean) | null = null

/**
 * Registers the page's answer to "does this subject have a run in progress?" (MC-13512); null removes it. The probe covers the
 * subject's tool runs, never the undo runs the undo UI opens itself.
 */
export function setFolderGrantRunProbe(probe: ((subject: GrantSubject) => boolean) | null): void {
    runProbe = probe
}

/** Whether `subject` has a run in progress. True while no probe is registered: a page that cannot tell treats the subject as running, so a grant's undo waits. */
export function folderGrantSubjectRunning(subject: GrantSubject): boolean {
    return runProbe === null ? true : runProbe(subject)
}

/**
 * The live runs per subject, counted from a run's first statement until its handles are closed. Reactive, so a reader of
 * `folderGrantSubjectRunning` re-runs when the last run of a subject ends; a plain map would leave the undo waiting.
 */
const runCounts = new SvelteMap<string, number>()

const runKey = (subject: GrantSubject): string => `${subject.kind}:${subject.id}`

export function folderGrantRunStarted(subject: GrantSubject): void {
    const key = runKey(subject)
    runCounts.set(key, (runCounts.get(key) ?? 0) + 1)
}

/** One run of the subject ended; the entry goes at 0 and the count never drops below it. */
export function folderGrantRunEnded(subject: GrantSubject): void {
    const key = runKey(subject)
    const left = (runCounts.get(key) ?? 0) - 1
    if (left > 0) {
        runCounts.set(key, left)
    } else {
        runCounts.delete(key)
    }
}

export function folderGrantRunCount(subject: GrantSubject): number {
    return runCounts.get(runKey(subject)) ?? 0
}

/** The range of a grant's allowance of automatic creates per reply and its default; the maximum equals the native `AUTO_CREATE_MAX`. */
export const FOLDER_AUTO_CREATE_MIN = 1
export const FOLDER_AUTO_CREATE_MAX = 50
export const FOLDER_AUTO_CREATE_DEFAULT = 20

/** The most grants one run opens; it equals the native per-open cap, over which the native side refuses the whole open. */
export const OPEN_GRANTS_MAX = 32

/** The name a run gives each of `views`, in their order: a repeated alias gets " (2)", " (3)". */
export function grantAliases<T extends Pick<FolderGrantView, 'name' | 'label'>>(views: readonly T[]): { view: T, alias: string }[] {
    const taken = new Map<string, number>()
    return views.map((view) => {
        const base = grantAlias(view)
        const seen = (taken.get(base) ?? 0) + 1
        taken.set(base, seen)
        return { view, alias: seen === 1 ? base : `${base} (${seen})` }
    })
}

/**
 * The entries of an opened run, in the order of `views`. A handle whose grant has no view, or whose view belongs to another
 * subject, is skipped. Rights are narrowed to the known ones. A repeated alias gets " (2)", " (3)".
 */
export async function grantRunEntries(subject: GrantSubject, handles: readonly FolderRunHandle[], views: readonly FolderGrantView[]): Promise<ToolLoopGrantEntry[]> {
    const { folderRootKey } = await import('./folderUndo')
    const byGrant = new Map(handles.map((handle) => [handle.grant, handle]))
    const opened = views.filter((view) => byGrant.has(view.id) && view.subject.kind === subject.kind && view.subject.id === subject.id)
    const entries: ToolLoopGrantEntry[] = []
    for (const { view, alias } of grantAliases(opened)) {
        const handle = byGrant.get(view.id)
        if (handle === undefined) {
            continue
        }
        entries.push({
            alias,
            grant: view.id,
            handle: handle.handle,
            rights: FOLDER_RIGHTS.filter((right) => handle.rights.includes(right)),
            rootKey: await folderRootKey(view.canon),
            sub: subject,
            duration: view.duration,
            auto: handle.auto,
        })
    }
    return entries
}

/** The one path of a call that mints or widens authority: platform, seal and assistant, then the page reset, then the seal and assistant again. */
async function gatedCall<T>(subject: GrantSubject, send: () => Promise<FolderResult<T>>): Promise<FolderResult<T>> {
    if (!grantsAvailable()) {
        return UNSUPPORTED
    }
    const before = refusalOf(subject)
    if (before !== null) {
        return before
    }
    const reset = await ensureFolderPageReset()
    if (!reset.ok) {
        return reset
    }
    if (!grantsAvailable()) {
        return UNSUPPORTED
    }
    const after = refusalOf(subject)
    if (after !== null) {
        return after
    }
    return await send()
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

export function listFolderGrants(): Promise<FolderResult<{ grants: FolderGrantView[], store: FolderGrantsStore }>> {
    if (!grantsAvailable()) {
        return Promise.resolve(UNSUPPORTED)
    }
    return grantCall('folder_grants_list', undefined, parseList)
}

export function revokeFolderGrantsOfSubject(subject: GrantSubject): Promise<FolderResult<{ revoked: number, kept: boolean }>> {
    if (!grantsAvailable()) {
        return Promise.resolve(UNSUPPORTED)
    }
    return grantCall('folder_grants_revoke_subject', { subject: { kind: subject.kind, id: subject.id } }, parseRevoked)
}

/** Empties every grant. Its guard is the desktop transport, not the page mode: the start-up restore runs before the mode is `store2`. */
export function revokeAllFolderGrants(): Promise<FolderResult<Empty>> {
    if (!isDesktopTransport()) {
        return Promise.resolve(UNSUPPORTED)
    }
    return grantCall('folder_grants_revoke_all', undefined, parseEmpty)
}

/**
 * Opens a run over the named grants; refused while sealed, for an assistant that accepts no work, and until the page reset
 * succeeded. The caller closes the run in `finally` whatever `refused` says: the native side creates the run even when every
 * grant is refused. It never opens an undo run (see `openUndoRun`).
 */
export function openFolderRun(subject: GrantSubject, grants: string[]): Promise<FolderResult<FolderRunOpened>> {
    return gatedCall(subject, () => grantCall('folder_run_open', { subject: { kind: subject.kind, id: subject.id }, grants }, parseRunOpened))
}

/**
 * Opens an undo run over one grant: the only function that sends `undo` to `folder_run_open`, so the handles an undo run
 * mints (which may restore what a grant's rights could not write) have one door. Only the undo UI module imports it. Gated
 * and closed like `openFolderRun`.
 */
export function openUndoRun(subject: GrantSubject, grantId: string): Promise<FolderResult<FolderRunOpened>> {
    return gatedCall(subject, () => grantCall('folder_run_open', { subject: { kind: subject.kind, id: subject.id }, grants: [grantId], undo: true }, parseRunOpened))
}

/** Asks the native side to choose a folder to grant; nothing is granted until `createFolderGrant` redeems the claim. */
export function pickFolderGrant(subject: GrantSubject): Promise<FolderResult<FolderGrantPick>> {
    return gatedCall(subject, () => grantCall('folder_grant_pick', undefined, parsePick))
}

export type CreateFolderGrantInput = {
    claim: string
    subject: GrantSubject
    rights: readonly FolderRight[]
    duration: FolderGrantDuration
    /** The open run that gets a handle for the new grant; absent when the grant is only recorded. */
    run?: string
    /** The user's edited name only (MC-15010), at most 128 bytes; never the default label. Sent only when defined. */
    name?: string
    /** The per-run allowance of automatic creates, 1 to 50; needs Create and a duration other than once. Sent only when defined. */
    auto?: { create: number }
}

/** Redeems a pick claim into a grant, and into a handle when `run` is given. A handle made here is never armed. */
export function createFolderGrant(input: CreateFolderGrantInput): Promise<FolderResult<{ grant: FolderGrantView, kept: boolean, handle?: string }>> {
    return gatedCall(input.subject, () => {
        const args: Record<string, unknown> = {
            claim: input.claim,
            subject: { kind: input.subject.kind, id: input.subject.id },
            rights: [...input.rights],
            duration: input.duration,
        }
        if (input.run !== undefined) {
            args.run = input.run
        }
        if (input.name !== undefined) {
            args.name = input.name
        }
        if (input.auto !== undefined) {
            args.auto = { create: input.auto.create }
        }
        return grantCall('folder_grant_create', args, parseCreated)
    })
}

/**
 * Removes rights from a grant. Never gated: refusing a removal would keep authority. `auto` lowers the allowance of
 * automatic creates (0 removes it) and is never a raise; sent with the grant's current rights it changes only the allowance
 * and keeps the live handles. Sent only when defined.
 */
export function narrowFolderGrant(grant: string, rights: readonly FolderRight[], auto?: number): Promise<FolderResult<{ grant: FolderGrantView, kept: boolean }>> {
    if (!grantsAvailable()) {
        return Promise.resolve(UNSUPPORTED)
    }
    const args: Record<string, unknown> = { grant, rights: [...rights] }
    if (auto !== undefined) {
        args.auto = auto
    }
    return grantCall('folder_grant_narrow', args, parseNarrowed)
}

/** Revokes one grant. Never gated. */
export function revokeFolderGrant(grant: string): Promise<FolderResult<{ kept: boolean }>> {
    if (!grantsAvailable()) {
        return Promise.resolve(UNSUPPORTED)
    }
    return grantCall('folder_grant_revoke', { grant }, parseKept)
}

/**
 * Sets one "always" slot through a live handle of `subject`: `changes` takes no epoch, `delete` takes the epoch of the delete
 * that is always allowed. Gated like every call that widens authority.
 */
export function setFolderGrantAlways(subject: GrantSubject, handle: string, slot: 'changes' | 'delete', epoch?: string): Promise<FolderResult<{ kept: boolean }>> {
    return gatedCall(subject, () => {
        const args: Record<string, unknown> = { handle, slot }
        if (epoch !== undefined) {
            args.epoch = epoch
        }
        return grantCall('folder_grant_always_set', args, parseKept)
    })
}

/** Clears one "always" slot of a grant, or both when `slot` is absent. Never gated: a clear only removes authority. */
export function clearFolderGrantAlways(grant: string, slot?: 'changes' | 'delete'): Promise<FolderResult<{ kept: boolean }>> {
    if (!grantsAvailable()) {
        return Promise.resolve(UNSUPPORTED)
    }
    const args: Record<string, unknown> = { grant }
    if (slot !== undefined) {
        args.slot = slot
    }
    return grantCall('folder_grant_always_clear', args, parseKept)
}

/** Clears the `delete` slot of every grant and keeps `changes`. Never gated. */
export function clearFolderGrantsDeleteAlways(): Promise<FolderResult<{ kept: boolean }>> {
    if (!grantsAvailable()) {
        return Promise.resolve(UNSUPPORTED)
    }
    return grantCall('folder_grants_clear_delete_always', undefined, parseKept)
}

/** Closes a run and drops its handles. Never gated. */
export function closeFolderRun(run: string): Promise<FolderResult<Empty>> {
    if (!grantsAvailable()) {
        return Promise.resolve(UNSUPPORTED)
    }
    return grantCall('folder_run_close', { run }, parseEmpty)
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

/** The readable assistant ids of the page, and whether that list can be trusted to name every live assistant. */
function assistantSnapshot(): { liveIds: Set<string>, complete: boolean } {
    const stored: unknown = DBState.db.utilityAssistants
    const views = readAssistants(stored)
    const liveIds = new Set<string>()
    for (const view of views) {
        if (view.readable && view.id !== null) {
            liveIds.add(view.id)
        }
    }
    return { liveIds, complete: (stored === undefined || Array.isArray(stored)) && views.every((view) => view.readable) }
}

export type FolderGrantsReconcile =
    | { skipped: 'incomplete' | 'unavailable' | 'sealed' | 'list-failed' }
    | { revoked: number }

/**
 * Revokes the grants of assistants that are gone, which a delete that could not save its native revoke may have left. Skipped
 * for an incomplete assistant list (also one that became incomplete while the list was awaited), off a store2 desktop page,
 * while a restore owns the revoke, and on a failed or malformed list. An assistant created during the wait is kept. Subjects
 * of `utility-task` are never touched: they live for one page and the page reset drops them. A failed revoke is logged and
 * the loop goes on.
 */
export async function reconcileFolderGrantsAtBoot(liveIds: ReadonlySet<string>, complete: boolean): Promise<FolderGrantsReconcile> {
    if (!complete) {
        return { skipped: 'incomplete' }
    }
    if (!grantsAvailable()) {
        return { skipped: 'unavailable' }
    }
    if (grantsSealed) {
        return { skipped: 'sealed' }
    }
    const listed = await listFolderGrants()
    if (listed.ok === false) {
        console.warn(`Folder: folder_grants_list was refused (${listed.code})`)
        return { skipped: 'list-failed' }
    }
    if (!assistantSnapshot().complete) {
        return { skipped: 'incomplete' }
    }
    if (!grantsAvailable()) {
        return { skipped: 'unavailable' }
    }
    if (grantsSealed) {
        return { skipped: 'sealed' }
    }
    const gone = new Set<string>()
    for (const grant of listed.grants) {
        if (grant.subject.kind === 'assistant' && !liveIds.has(grant.subject.id)) {
            gone.add(grant.subject.id)
        }
    }
    let revoked = 0
    for (const id of gone) {
        if (findAssistant(id) !== undefined) {
            continue
        }
        const result = await revokeFolderGrantsOfSubject({ kind: 'assistant', id })
        if (result.ok === false) {
            console.warn(`Folder: folder_grants_revoke_subject was refused (${result.code})`)
        } else if (!result.kept) {
            console.warn('Folder: folder_grants_revoke_subject was not saved')
        } else {
            revoked += result.revoked
        }
    }
    return { revoked }
}

/** The page's grants at boot: the reset, then the reconcile. Never rejects; never awaited by the boot. */
export async function folderGrantsAtBoot(): Promise<void> {
    try {
        if (!grantsAvailable()) {
            return
        }
        // The reconcile only removes, so it runs whether or not the reset succeeded.
        await ensureFolderPageReset()
        const { liveIds, complete } = assistantSnapshot()
        await reconcileFolderGrantsAtBoot(liveIds, complete)
    } catch (error) {
        console.error(error)
    }
}

// ---------------------------------------------------------------------------
// Assistant delete step
// ---------------------------------------------------------------------------

const GRANTS_STEP_KEY = 'grants'

/**
 * Adds the grants step to the assistant delete (order 100), unless the registry already holds it. `invalidate` is synchronous
 * and sends nothing: the barrier for new work is `assistantAcceptsWork`, which `deleteAssistant` makes false first and
 * `openFolderRun` checks. `remove` revokes the assistant's native grants, then drops the assistant's grant-owned undo entries
 * (and their copies), and never throws or rejects: a refused or unsaved revoke is logged and reported as the `grants-not-saved` note, and the
 * delete goes on, since the native memory is already revoked. The subject's barrier is already false once the delete starts, so an entry a live grant appends after the drop removes itself.
 */
export function registerFolderGrantsDeleteStep(): void {
    if (assistantDeleteStepsInOrder().some((step) => step.key === GRANTS_STEP_KEY)) {
        return
    }
    registerAssistantDeleteStep({
        key: GRANTS_STEP_KEY,
        order: 100,
        describe: () => null,
        invalidate: () => undefined,
        remove: async (id) => {
            let note: AssistantDeleteNote | undefined
            try {
                if (grantsAvailable()) {
                    const result = await revokeFolderGrantsOfSubject({ kind: 'assistant', id })
                    if (result.ok === false) {
                        console.warn(`Folder: folder_grants_revoke_subject was refused (${result.code})`)
                        note = 'grants-not-saved'
                    } else if (!result.kept) {
                        console.warn('Folder: folder_grants_revoke_subject was not saved')
                        note = 'grants-not-saved'
                    }
                }
            } catch {
                console.warn('Folder: folder_grants_revoke_subject failed')
                note = 'grants-not-saved'
            }
            try {
                const { removeGrantFolderUndo } = await import('./folderUndo')
                await removeGrantFolderUndo({ kind: 'assistant', id })
            } catch {
                console.warn('Folder: the undo entries of a deleted assistant could not be removed')
            }
            return note
        },
    })
}

/** Forgets the seal and the page reset between tests. The delete step needs no reset: `resetAssistantDeleteSteps` removes it. */
export function resetFolderGrantsForTests(): void {
    grantsSealed = false
    resetDone = false
    resetInFlight = null
    runProbe = null
    runCounts.clear()
}
