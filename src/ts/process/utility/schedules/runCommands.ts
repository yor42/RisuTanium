import type { JsonObject } from 'src/ts/storage/blockFrame'
import { toPlainJson } from 'src/ts/storage/store2/codec/normalize'
import { randomUuid } from 'src/ts/util/randomUuid'
import { DBState } from '../../../stores.svelte'
import type { Database } from '../../../storage/database.svelte'
import { getPageStorageMode } from '../../../storage/pageStorageMode'
import { assistantLabel, findAssistant } from '../assistants/assistantModel'
import { codePointLength } from '../assistants/memoryModel'
import { readAssistantBinding, type Conversation, type ConversationRecord } from '../conversations/conversationModel'
import { getSavedConversation } from '../conversations/conversationStore'
import { conversationTitle } from '../conversations/conversationTitle'
import { getModelContextLimit } from '../../../model/modelData/modelDataService.svelte'
import { getModelInfo } from '../../../model/modellist'
import { isNodeProgramsPage } from '../../mcp/nodePrograms'
import { isPluginModel } from '../../../model/pluginModel'
import { memoryReaderFor, resolvePresetCopy, type SendResult, type UtilityMode } from '../utilityConversation.svelte'
import { checkLeadTime, remindInstant } from './remindDue'
import { isCalendarDate, isWallTime } from './remindRule'
import { nodeRunnerGateOpen } from './nodeRunnerGate'
import { lastNodeRunnerZone, readNodeRunnerNote } from './nodeRunnerNote'
import { localZone, requestRescan } from './remindRuntime'
import { isArmed, makeArm, scheduleArmHash } from './scheduleArmHash'
import { abortScheduledRuns } from './scheduleClaimRegistry'
import { dueSlot, isHourStep, isMonthDay, readWallTrigger, type DueResult, type WallRepeat, type WallTrigger } from './scheduleDue'
import {
    CAP_RANGES, capReached, capValue, capsOf, claimKey, copyRecord, dayOf, isDoneByYou, isRecord, ledgerOf, ownMember, readRunEntry, setMember,
    type ScheduleCaps, type ScheduleRunEntry,
} from './scheduleLedger'
import { SCHEDULE_TEXT_MAX_CODE_POINTS, readSchedules, runIdsOfConversation, type ScheduleView } from './scheduleList'
import { beginCommand, revoke } from './scheduleRevoke'
import type { RunNowRefusal, RunNowResult, RunNowTarget } from './scheduleRunNow'
import { scheduleBoundAssistant, schedulePresetId, scheduleRunModel } from './scheduleRunTarget'
import { runFormatGoesOn } from './runContinuation'
import { runOnExceptionOf, runPauseOf, runToolsOf, type ScheduleOnException } from './scheduleRunRule'
import {
    ARM_AUTH_OFF, armAuthOf, markScheduleStop, patchScheduleState, writeScheduleArm, type ScheduleArmAuth, type ScheduleArmWrite, type ScheduleServicePick,
} from './scheduleState'
import {
    createSchedule, deleteSchedule, setSchedulePaused, updateSchedule, type ScheduleRefusal, type ScheduleWrite,
} from './scheduleStore'
import { activeClaimPort, runNowPort, startScheduledRunsIfOn } from './scheduledRunBoot'

/**
 * The scheduled-run commands: everything the person does to a `run` item and to the device's run limits. Each is one typed
 * result; a refusal carries a code the UI maps to its own copy, and nothing here shows text.
 *
 * Every command runs inside `beginCommand()`/`end()`. A command that takes something away from the host (edit, pause, delete,
 * switch off, the limits, Stop) first sends its revocation and goes on only when `revoke` passes; otherwise it answers
 * `native-refused` and changes neither the database nor the state file. The switch (`runs.on`) is written only by
 * `setScheduleSwitch`; nothing here writes `day` (the counters), which belongs to the
 * runner's claim port. A write of the limits keeps every member of the state file it does not name, unknown members of `caps`
 * included. A run is confirmed by its arm: the arm is written first and the item in one synchronous step after re-checking, so
 * a failure between them leaves no new item (an orphan arm, harmless) or, for an edit, the old definition reading "Needs confirmation".
 * A failure between arm and item writes never leaves a run that runs without the person's confirmation. A failed Turn on again
 * with an unchanged hash stays armed on a confirmed definition. Only a page with no arm store at all saves a run disarmed.
 *
 * This module never imports the runner: the arm hash it computes is `runArmHashOf`, a step-for-step copy of how the runner
 * reads an item, and the parity tests run the real runner against what is created here.
 */

export interface RunDeps {
    now: () => number
    /** The IANA zone the page reads times in: the server runner's zone on a Node page once a status read answered, else this device's. */
    zone: () => string
    newId: () => string
}

export function defaultRunDeps(): RunDeps {
    return { now: () => Date.now(), zone: () => lastNodeRunnerZone() ?? localZone(), newId: () => randomUuid() }
}

function depsOf(partial: Partial<RunDeps> | undefined): RunDeps {
    return { ...defaultRunDeps(), ...partial }
}

export type RunRepeatInput =
    | { kind: 'once', date: string }
    | { kind: 'daily' }
    | { kind: 'weekdays' }
    | { kind: 'weekly', days: number[] }
    | { kind: 'hours', every: number }
    | { kind: 'monthly', day: number }
/**
 * What the person allowed a run to do with tools. `undefined` on an input means this page sets no authority: a create writes no
 * member, an edit keeps the item's members as they are. `files` counts only with `tools` on.
 */
export type RunAuthorityInput = {
    tools: boolean
    files: boolean
    onException: ScheduleOnException | 'pause'
    /** How long a paused call waits, with `pause` only. Absent, an edit keeps whatever the item stores. */
    pauseHours?: number
    services?: readonly ScheduleServicePick[]
    /** Whether the run may change characters and settings. Kept in the arm only, like `files`. */
    appData?: true
    /** Whether the run may delete files. Kept in the arm only, and only with `files` on. */
    deletes?: true
}
export type RunInput = { text: string, h: number, m: number, repeat: RunRepeatInput, authority?: RunAuthorityInput }
export type CreateRunInput = RunInput & { conversationId: string }

export type RunFailureReason =
    | 'empty-text' | 'text-too-long' | 'invalid-time' | 'invalid-days' | 'past' | 'too-soon'
    | 'conversation-gone' | 'no-preset' | 'assistant' | 'preset-refused' | 'no-model' | 'max-schedules'
    | 'state-unreadable' | 'sealed' | 'unsupported' | 'arm-failed'
    | 'list-refused' | 'absent' | 'not-editable' | 'edit-failed' | 'caps-invalid' | 'caps-unreadable' | 'store-refused' | 'native-refused'
    | 'unpaired' | 'programs-refused'
export type RunFailure = {
    ok: false
    reason: RunFailureReason
    listReason?: ScheduleRefusal
    /** The preset's own refusal text, for `preset-refused`. */
    presetText?: string
    /** The limits a `caps-invalid` answer names. */
    fields?: (keyof ScheduleCaps)[]
    /** The run limit in force, for `max-schedules`. */
    max?: number
    /** The host's fixed code, for `native-refused`. */
    nativeCode?: string
}

function fail(reason: RunFailureReason, extra: { listReason?: ScheduleRefusal, presetText?: string, fields?: (keyof ScheduleCaps)[], max?: number, nativeCode?: string } = {}): RunFailure {
    return { ok: false, reason, ...extra }
}

export type RunFields = {
    id: string
    conversationId: string
    presetId: string
    text: string
    h: number
    m: number
    repeat: WallRepeat
    /** Present on every field set `readRunFields` returns; optional so a hand-built set (a host that never sets tools) types. */
    tools?: boolean
    onException?: ScheduleOnException | 'pause'
    /** With `pause` only: how long the runner lets the question wait. */
    pauseHours?: number
}

function isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function plainObject(value: unknown): JsonObject {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        throw new Error('A run member is not an object')
    }
    return value as JsonObject
}

/** The fields of a readable `run` entry, or null for anything the rule would not read. Never throws. */
export function readRunFields(raw: JsonObject): RunFields | null {
    const { target, run } = raw
    const trigger = readWallTrigger(raw.trigger)
    if (!isObject(target) || typeof target.conversationId !== 'string' || target.conversationId === '' || !isObject(run)
        || typeof run.presetId !== 'string' || run.presetId === '' || trigger === null || typeof raw.id !== 'string' || raw.id === ''
        || typeof raw.text !== 'string' || raw.text === '') {
        return null
    }
    const pause = runPauseOf(raw)
    return {
        id: raw.id, conversationId: target.conversationId, presetId: run.presetId, text: raw.text, h: trigger.time.h, m: trigger.time.m,
        repeat: trigger.repeat, tools: runToolsOf(raw), onException: pause === null ? runOnExceptionOf(raw) : 'pause',
        ...(pause === null ? {} : { pauseHours: pause.hours }),
    }
}

/**
 * Whether this page has an arm store of its own (Tauri's byte store), or is a Node store2 page of a server with a paired runner.
 * The commands answer `unsupported` on a Node page while the Node runner gate is closed, and this is the same predicate,
 * never a platform guess.
 */
export async function runsSupported(): Promise<boolean> {
    try {
        const module = await import('src/ts/storage/store/appStore')
        const kind = await module.getAppStoreKind()
        if (kind === 'tauri') {
            return true
        }
        return nodeRunnerGateOpen() && getPageStorageMode().kind === 'store2'
    } catch {
        return false
    }
}

/** Whether the page's byte store is Tauri's (desktop or Android); an unreadable kind reads as not Tauri. */
async function isTauriStore(): Promise<boolean> {
    try {
        const module = await import('src/ts/storage/store/appStore')
        return (await module.getAppStoreKind()) === 'tauri'
    } catch {
        return false
    }
}

/**
 * The Node page's pre-check for a command that arms or enables something: true only when the server answers that no runner is
 * paired any more (the page was loaded while one was). A failed read proceeds to the write, whose own failure handling applies.
 * The read also refreshes the cached runner zone, so a command calls this before it validates times. Pages with no Node store
 * read nothing.
 */
async function nodeUnpairedNow(): Promise<boolean> {
    return (await readNodeRunnerNote()).kind === 'unpaired'
}

// ---- The target: preset, arm hash ----

/** The preset id a new or refreshed run stores: the bound assistant's own preset when the conversation is bound, else the record's. */
export function runPresetChoiceOf(record: ConversationRecord): string | null {
    const binding = readAssistantBinding(record)
    if (binding.kind === 'bound') {
        const assistant = findAssistant(binding.id)
        if (assistant !== undefined) {
            return assistant.presetId ?? record.preset?.id ?? null
        }
    }
    return record.preset?.id ?? null
}

export type RunArmRefusal = {
    reason: 'assistant' | 'no-preset' | 'preset-refused' | 'no-model' | 'not-editable'
    presetText?: string
}
export type RunArmDerivation = {
    hash: string | null
    conversationGone: boolean
    presetName: string | null
    refusal: RunArmRefusal | null
    /** Set with a hash: whether a run on this preset goes on after a person's answer (`runFormatGoesOn`). */
    goesOn?: boolean
    /** Present with a hash when a plugin answers the preset's model, so a run on it gets no tools. */
    pluginModel?: true
    /** Set with a hash: the model a run on this preset asks. */
    model?: string
}

/**
 * The arm hash of a `run` definition as the runner reads it, the one derivation create, edit, the card's preview and the
 * listing share. It copies the runner's item read step for step, the deleted-conversation branch included: a conversation that
 * is gone hashes with the item's own `run.presetId`, mode `utility` and no assistant. A saved conversation resolves the preset
 * only through `schedulePresetId`, never through the record's own preset.
 */
export async function runArmHashOf(db: Database, raw: JsonObject): Promise<RunArmDerivation> {
    const target: unknown = raw.target
    const run: unknown = raw.run
    if (!isObject(target) || typeof target.conversationId !== 'string' || !isObject(run) || typeof run.presetId !== 'string'
        || typeof raw.text !== 'string' || readWallTrigger(raw.trigger) === null) {
        return { hash: null, conversationGone: false, presetName: null, refusal: { reason: 'not-editable' } }
    }
    const saved = getSavedConversation(target.conversationId)
    const mode: UtilityMode = saved?.record.mode === 'hybrid' ? 'hybrid' : 'utility'
    const presetRead = saved === undefined ? { ok: true as const, presetId: run.presetId } : schedulePresetId(saved.record, run.presetId)
    const assistant = saved === undefined ? undefined : scheduleBoundAssistant(saved.record)
    const resolved = presetRead.ok ? resolvePresetCopy(db, presetRead.presetId, { kind: 'mode', mode, assistant }) : null
    const model = resolved !== null && resolved.ok ? scheduleRunModel(db, resolved.found) : null
    const derived = { conversationGone: saved === undefined, presetName: resolved !== null && resolved.ok ? resolved.found.name : null }
    if (!presetRead.ok) {
        return { hash: null, ...derived, refusal: { reason: 'assistant' } }
    }
    if (resolved !== null && resolved.ok === false) {
        return {
            hash: null, ...derived,
            refusal: resolved.reason === 'gone' ? { reason: 'no-preset' } : { reason: 'preset-refused', presetText: resolved.text },
        }
    }
    if (model === null) {
        return { hash: null, ...derived, refusal: { reason: 'no-model' } }
    }
    const goesOn = resolved !== null && resolved.ok && runFormatGoesOn(db, resolved.found)
    const plugin = resolved !== null && resolved.ok && isPluginModel(resolved.copy.model) ? { pluginModel: true as const } : {}
    const asked = resolved !== null && resolved.ok ? { model: resolved.copy.model } : {}
    return { hash: await scheduleArmHash(raw, model), ...derived, refusal: null, goesOn, ...plugin, ...asked }
}

function refusalFailure(refusal: RunArmRefusal): RunFailure {
    return refusal.presetText === undefined ? fail(refusal.reason) : fail(refusal.reason, { presetText: refusal.presetText })
}

// ---- The state file: read-only view ----

/** `auth` is the arm's tool authority, off unless the arm confirms the item's current hash. */
export type RunViewRead = { armAt: number | null, auth: ScheduleArmAuth, entry: ScheduleRunEntry | 'opaque' | null }
export type CapNote = 'default' | 'clamped' | null
export type RunStateReadRefusal = 'sealed' | 'unsupported' | 'unreadable' | 'failed'
export type RunStateRead =
    | {
        ok: true
        switchOn: boolean
        caps: ScheduleCaps
        /** Per limit: `default` when the stored value is not a number, `clamped` when it is not the value in force, else null. */
        capNotes: Record<keyof ScheduleCaps, CapNote>
        capsShape: 'absent' | 'object' | 'unreadable'
        dayUnreadable: boolean
        views: Map<string, RunViewRead>
    }
    | { ok: false, reason: RunStateReadRefusal }

const CAP_NAMES = Object.keys(CAP_RANGES) as (keyof ScheduleCaps)[]

function capNoteOf(stored: Record<string, unknown>, name: keyof ScheduleCaps): CapNote {
    if (!Object.hasOwn(stored, name)) {
        return null
    }
    const value = stored[name]
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        return 'default'
    }
    return capValue(name, value) === value ? null : 'clamped'
}

/**
 * One read-only step of the state chain: the switch, the limits with their notes, whether the day counters read, and the arm and
 * ledger view of each requested item. The view logic is that of the claim port's snapshot. It never writes and never creates the
 * file: its patch is always null.
 */
export async function readRunState(items: readonly { id: string, armHash: string | null }[]): Promise<RunStateRead> {
    const answer = await patchScheduleState<RunStateRead>((state) => {
        const ledger = ledgerOf(state)
        const views = new Map<string, RunViewRead>()
        for (const { id, armHash } of items) {
            const arm = isRecord(state.arms) ? ownMember(state.arms, id) : undefined
            let entry: RunViewRead['entry'] = null
            if (ledger === null) {
                entry = 'opaque'
            } else if (ledger !== undefined) {
                const raw = ownMember(ledger, id)
                if (raw !== undefined) {
                    const read = readRunEntry(raw)
                    entry = read.kind === 'run' ? read.entry : 'opaque'
                }
            }
            const armed = isArmed(arm, armHash)
            views.set(id, { armAt: armed ? arm.at : null, auth: armed ? armAuthOf(arm) : ARM_AUTH_OFF, entry })
        }
        const capsShape = state.caps === undefined ? 'absent' : isRecord(state.caps) ? 'object' : 'unreadable'
        const stored = isRecord(state.caps) ? state.caps : {}
        const capNotes = {} as Record<keyof ScheduleCaps, CapNote>
        for (const name of CAP_NAMES) {
            capNotes[name] = capNoteOf(stored, name)
        }
        return {
            patch: null,
            result: {
                ok: true, switchOn: isRecord(state.runs) && state.runs.on === true, caps: capsOf(state.caps), capNotes, capsShape,
                dayUnreadable: dayOf(state.day).kind === 'unreadable', views,
            },
        }
    })
    return answer.ok === false ? { ok: false, reason: answer.reason } : answer.result
}

function stateFailure(reason: RunStateReadRefusal): RunFailure {
    switch (reason) {
        case 'sealed': return fail('sealed')
        case 'unreadable': return fail('state-unreadable')
        case 'unsupported': return fail('unsupported')
        case 'failed': return fail('store-refused')
    }
}

// ---- Fields ----

function validDays(days: unknown): days is number[] {
    return Array.isArray(days) && days.length > 0 && days.every((day) => typeof day === 'number' && Number.isInteger(day) && day >= 0 && day <= 6)
        && new Set<unknown>(days).size === days.length
}

/** The first failure of the fields a run is created or edited with, or null. */
function checkFields(text: string, h: number, m: number, repeat: RunRepeatInput, zone: string, now: number): RunFailure | null {
    if (text === '') {
        return fail('empty-text')
    }
    if (codePointLength(text) > SCHEDULE_TEXT_MAX_CODE_POINTS) {
        return fail('text-too-long')
    }
    if (!isWallTime(h, m)) {
        return fail('invalid-time')
    }
    switch (repeat.kind) {
        case 'once': {
            if (!isCalendarDate(repeat.date)) {
                return fail('invalid-time')
            }
            const lead = checkLeadTime(remindInstant({ date: repeat.date, h, m }, zone), now)
            return lead === 'ok' ? null : fail(lead === 'invalid' ? 'invalid-time' : lead)
        }
        case 'daily':
        case 'weekdays':
            return null
        case 'weekly':
            return validDays(repeat.days) ? null : fail('invalid-days')
        case 'hours':
            return isHourStep(repeat.every) ? null : fail('invalid-time')
        case 'monthly':
            return isMonthDay(repeat.day) ? null : fail('invalid-time')
        default:
            return fail('invalid-time')
    }
}

/** The stored shape of a validated repeat: weekly days sorted. */
function storedRepeat(repeat: RunRepeatInput): JsonObject {
    switch (repeat.kind) {
        case 'once': return { kind: 'once', date: repeat.date }
        case 'weekly': return { kind: 'weekly', days: [...repeat.days].sort((a, b) => a - b) }
        case 'hours': return { kind: 'hours', every: repeat.every }
        case 'monthly': return { kind: 'monthly', day: repeat.day }
        default: return { kind: repeat.kind }
    }
}

/** The member each repeat kind keeps beside `kind`; `daily` and `weekdays` have none. */
const REPEAT_MEMBER: Readonly<Record<string, string>> = { once: 'date', weekly: 'days', hours: 'every', monthly: 'day' }

export type RunEditValues = { text: string, h: number, m: number, repeat: RunRepeatInput, presetId: string, authority?: RunAuthorityInput }

/**
 * The assignments of an Edit, on a deep plain copy of the stored entry: text, time, repeat, preset and, when the page sets an
 * authority, the `tools`/`onException`/`pauseHours` members (tools off removes all; a choice other than `pause` removes
 * `pauseHours`; `pause` without hours keeps what is stored). The repeat is edited in place: its kind is set, the
 * member of the old kind (`date`, `days`, `every` or `day`) goes when the kind changes, and every other member stays. `files` is never written
 * into the item: it lives only in the arm.
 */
export function applyRunEdit(copy: JsonObject, values: RunEditValues): void {
    const trigger = plainObject(copy.trigger)
    const time = plainObject(trigger.time)
    const repeat = plainObject(trigger.repeat)
    const run = plainObject(copy.run)
    const next = storedRepeat(values.repeat)
    if (repeat.kind !== next.kind && typeof repeat.kind === 'string' && Object.hasOwn(REPEAT_MEMBER, repeat.kind)) {
        delete repeat[REPEAT_MEMBER[repeat.kind]]
    }
    for (const name of Object.keys(next)) {
        repeat[name] = next[name]
    }
    copy.text = values.text
    time.h = values.h
    time.m = values.m
    run.presetId = values.presetId
    if (values.authority !== undefined) {
        if (values.authority.tools) {
            copy.tools = true
            copy.onException = values.authority.onException
            if (values.authority.onException !== 'pause') {
                delete copy.pauseHours
            } else if (values.authority.pauseHours !== undefined) {
                copy.pauseHours = values.authority.pauseHours
            }
        } else {
            delete copy.tools
            delete copy.onException
            delete copy.pauseHours
        }
    }
}

/** The arm authority a save writes: `tools`, `files`, the picked servers and `appData` only with tools on, `deletes` only with `files` on too, otherwise none. */
function authorityAuth(authority: RunAuthorityInput | undefined): ScheduleArmAuth | undefined {
    if (authority?.tools !== true) {
        return undefined
    }
    return { tools: true, files: authority.files, ...(authority.services === undefined ? {} : { services: [...authority.services] }), ...(authority.appData === true ? { appData: true as const } : {}), ...(authority.files && authority.deletes === true ? { deletes: true as const } : {}) }
}

/** A new raw `run` entry with the rule's members only (MC-13207): never a grant, handle, approval or alias. */
function buildRunItem(id: string, conversationId: string, values: RunEditValues, now: number): JsonObject {
    const item: JsonObject = {
        v: 1,
        id,
        action: 'run',
        target: { kind: 'utility', conversationId },
        trigger: { kind: 'wall', time: { h: values.h, m: values.m }, repeat: storedRepeat(values.repeat) },
        run: { presetId: values.presetId },
        text: values.text,
        createdAt: now,
        updatedAt: now,
    }
    if (values.authority?.tools === true) {
        item.tools = true
        item.onException = values.authority.onException
        if (values.authority.onException === 'pause' && values.authority.pauseHours !== undefined) {
            item.pauseHours = values.authority.pauseHours
        }
    }
    return item
}

// ---- The programs of a schedule on a Node server ----

/**
 * What the picks of a save that are local programs start with, as the server hashes it. A pick whose definition changed
 * since its tick, or whose key is missing, gives no hash and so no yes. Empty on a page with no such server.
 */
async function programHashes(auth: ScheduleArmAuth | undefined): Promise<string[]> {
    const picks = auth?.services ?? []
    if (!isNodeProgramsPage() || picks.length === 0) {
        return []
    }
    const [{ libraryProgram }, { connectionKey }] = await Promise.all([
        import('../../mcp/stdioApprovalList'), import('../../../connections/keyAccess'),
    ])
    const hashes: string[] = []
    for (const pick of picks) {
        const found = await libraryProgram(pick.id, pick.hash, connectionKey)
        if (found !== null) {
            hashes.push(found.hash)
        }
    }
    return hashes
}

/**
 * The server's yes of a schedule: kept for `hashes`, taken back for the rest, and with `add` also stored. False when the
 * server did not take it. It is never read from, or written to, the schedule's confirmation: the runner's key can write that file.
 */
async function setPrograms(id: string, hashes: readonly string[], add: boolean): Promise<boolean> {
    if (!isNodeProgramsPage()) {
        return true
    }
    const { setRunPrograms } = await import('../../mcp/stdioApproval')
    return await setRunPrograms(id, hashes, add)
}

// ---- The list ----

function liveViews(): ScheduleView[] | null {
    const state = readSchedules(DBState.db.utilitySchedules)
    if (state.kind === 'container') {
        return null
    }
    return state.kind === 'list' ? state.items : []
}

/** The live view the given one stands for (same stored object), or null when the list changed since. */
function liveViewOf(view: ScheduleView): ScheduleView | null {
    const state = readSchedules(DBState.db.utilitySchedules)
    if (state.kind !== 'list') {
        return null
    }
    const at = state.raw.indexOf(view.raw)
    return at < 0 ? null : state.items[at]
}

/** Every stored `run` entry, readable or not understood by this build. */
function storedRunCount(views: readonly ScheduleView[]): number {
    return views.filter((view) => view.status !== 'unreadable' && view.envelope.action === 'run').length
}

function listFailure(written: Extract<ScheduleWrite, { ok: false }>): RunFailure {
    return written.reason === 'absent' ? fail('absent') : fail('list-refused', { listReason: written.reason })
}

// ---- Arm writes ----

/** The failure an arm-write answer maps to; null for `unsupported`, which saves the item disarmed. */
function armFailure(written: Extract<ScheduleArmWrite, { ok: false }>): RunFailure | null {
    switch (written.reason) {
        case 'sealed': return fail('sealed')
        case 'unreadable': return fail('state-unreadable')
        case 'failed': return fail('arm-failed')
        case 'unsupported': return null
    }
}

/** Writes the arm of `id` (the only arm writer of runs); `armed` is false only for a page with no arm store. */
async function writeArm(id: string, hash: string, at: number, auth?: ScheduleArmAuth): Promise<{ ok: true, armed: boolean } | RunFailure> {
    const written = await writeScheduleArm(id, makeArm(hash, at, auth))
    if (written.ok === false) {
        return armFailure(written) ?? { ok: true, armed: false }
    }
    return { ok: true, armed: true }
}

/** The one state pre-read of a write: whether this page has an arm store, and the limits. */
async function preRead(): Promise<{ ok: true, supported: boolean, maxSchedules: number } | RunFailure> {
    const read = await readRunState([])
    if (read.ok === true) {
        return { ok: true, supported: true, maxSchedules: read.caps.maxSchedules }
    }
    if (read.reason === 'unsupported') {
        return { ok: true, supported: false, maxSchedules: capsOf(undefined).maxSchedules }
    }
    return stateFailure(read.reason)
}

// ---- Commands ----

/** `programsNotAllowed`: the schedule is saved, but the server did not store the yes of its programs. */
export type CreateRunResult = { ok: true, id: string, armed: boolean, programsNotAllowed?: true } | RunFailure
export type EditRunResult = { ok: true, armed: boolean, programsNotAllowed?: true } | RunFailure
export type RunDone = { ok: true } | RunFailure

/**
 * Creates a run in a saved conversation: validates, resolves the preset the conversation uses now, writes the arm first and then
 * the item in one synchronous step after re-checking the fields and the count of stored runs.
 */
export async function createRun(input: CreateRunInput, partial?: Partial<RunDeps>): Promise<CreateRunResult> {
    const command = beginCommand()
    try {
        return await createRunInner(input, partial)
    } finally {
        command.end()
    }
}

async function createRunInner(input: CreateRunInput, partial?: Partial<RunDeps>): Promise<CreateRunResult> {
    if (await nodeUnpairedNow()) {
        return fail('unpaired')
    }
    const deps = depsOf(partial)
    const text = input.text.trim()
    const invalid = checkFields(text, input.h, input.m, input.repeat, deps.zone(), deps.now())
    if (invalid !== null) {
        return invalid
    }
    const saved = getSavedConversation(input.conversationId)
    if (saved === undefined) {
        return fail('conversation-gone')
    }
    const presetId = runPresetChoiceOf(saved.record)
    if (presetId === null) {
        return fail('no-preset')
    }
    const views = liveViews()
    if (views === null) {
        return fail('list-refused', { listReason: 'container' })
    }
    const pre = await preRead()
    if (pre.ok === false) {
        return pre
    }
    if (capReached(storedRunCount(views), pre.maxSchedules)) {
        return fail('max-schedules', { max: pre.maxSchedules })
    }
    const id = deps.newId()
    const values: RunEditValues = { text, h: input.h, m: input.m, repeat: input.repeat, presetId, authority: input.authority }
    const raw = buildRunItem(id, input.conversationId, values, deps.now())
    const derived = await runArmHashOf(DBState.db, raw)
    if (derived.refusal !== null) {
        return refusalFailure(derived.refusal)
    }
    if (derived.hash === null) {
        return fail('arm-failed')
    }
    const programs = await programHashes(authorityAuth(values.authority))
    let armed = false
    if (pre.supported) {
        const written = await writeArm(id, derived.hash, deps.now(), authorityAuth(values.authority))
        if (written.ok === false) {
            return written
        }
        armed = written.armed
    }
    // One synchronous step from here: nothing is awaited between the re-check and the write.
    const checked = checkFields(text, input.h, input.m, input.repeat, deps.zone(), deps.now())
    if (checked !== null) {
        return checked
    }
    const after = liveViews()
    if (after === null) {
        return fail('list-refused', { listReason: 'container' })
    }
    if (capReached(storedRunCount(after), pre.maxSchedules)) {
        return fail('max-schedules', { max: pre.maxSchedules })
    }
    const written = createSchedule(raw)
    if (written.ok === false) {
        if (written.reason === 'forbidden-member') {
            console.error('Scheduled runs: A new run was refused for a forbidden member')
        }
        return fail('list-refused', { listReason: written.reason })
    }
    // Given only once the schedule is written, so a failed save leaves no yes.
    const allowed = programs.length === 0 || await setPrograms(id, programs, true)
    requestRescan()
    return { ok: true, id, armed, ...(allowed ? {} : { programsNotAllowed: true as const }) }
}

/**
 * Edits a run, and serves Turn on again with the stored fields unchanged. Saving is the person's new confirmation: the new
 * definition's arm is written first, whatever the prior arm state was, and the item in one synchronous step after re-checking
 * that it still exists. `run.presetId` is refreshed to the conversation's current preset. A refusal of the item write after the
 * arm write leaves the old definition stored under an arm of the new one, which reads "Needs confirmation": nothing runs that
 * the person did not confirm.
 */
export async function editRun(view: ScheduleView, input: RunInput, partial?: Partial<RunDeps>): Promise<EditRunResult> {
    const command = beginCommand()
    try {
        return await editRunInner(view, input, partial)
    } finally {
        command.end()
    }
}

async function editRunInner(view: ScheduleView, input: RunInput, partial?: Partial<RunDeps>): Promise<EditRunResult> {
    if (await nodeUnpairedNow()) {
        return fail('unpaired')
    }
    const deps = depsOf(partial)
    const text = input.text.trim()
    const invalid = checkFields(text, input.h, input.m, input.repeat, deps.zone(), deps.now())
    if (invalid !== null) {
        return invalid
    }
    const live = liveViewOf(view)
    const fields = live !== null && live.status === 'readable' && live.envelope.action === 'run' ? readRunFields(live.raw) : null
    if (live === null || fields === null) {
        return fail(live === null ? 'absent' : 'not-editable')
    }
    const saved = getSavedConversation(fields.conversationId)
    if (saved === undefined) {
        return fail('conversation-gone')
    }
    const presetId = runPresetChoiceOf(saved.record)
    if (presetId === null) {
        return fail('no-preset')
    }
    const values: RunEditValues = { text, h: input.h, m: input.m, repeat: input.repeat, presetId, authority: input.authority }
    let draft: JsonObject
    try {
        draft = plainObject(toPlainJson(live.raw))
        applyRunEdit(draft, values)
    } catch {
        return fail('edit-failed')
    }
    const derived = await runArmHashOf(DBState.db, draft)
    if (derived.refusal !== null) {
        return refusalFailure(derived.refusal)
    }
    if (derived.hash === null) {
        return fail('arm-failed')
    }
    const pre = await preRead()
    if (pre.ok === false) {
        return pre
    }
    const programs = await programHashes(authorityAuth(values.authority))
    const revoked = await revoke({ nulls: [fields.id] }, 'command')
    if (revoked.ok === false) {
        return fail('native-refused', { nativeCode: revoked.code })
    }
    // Taken back before the confirmation changes, so no half-saved state starts a program that is no longer ticked.
    if (!await setPrograms(fields.id, programs, false)) {
        return fail('programs-refused')
    }
    let armed = false
    if (pre.supported) {
        const written = await writeArm(fields.id, derived.hash, deps.now(), authorityAuth(values.authority))
        if (written.ok === false) {
            return written
        }
        armed = written.armed
    }
    // One synchronous step from here: the item is found again, then written.
    if (liveViewOf(view) === null) {
        return fail('absent')
    }
    try {
        const written = updateSchedule(view, (copy) => { applyRunEdit(copy, values) }, deps.now())
        if (written.ok === false) {
            return fail('list-refused', { listReason: written.reason })
        }
    } catch (error) {
        console.error('Scheduled runs: An Edit failed:', error)
        return fail('edit-failed')
    }
    const allowed = programs.length === 0 || await setPrograms(fields.id, programs, true)
    requestRescan()
    return { ok: true, armed, ...(allowed ? {} : { programsNotAllowed: true as const }) }
}

/** Pauses or resumes a run. The arm is untouched: the hash ignores `paused`. A pause first revokes the host's entry. */
export async function setRunPaused(view: ScheduleView, paused: boolean): Promise<RunDone> {
    const command = beginCommand()
    try {
        if (!paused && await nodeUnpairedNow()) {
            return fail('unpaired')
        }
        if (paused && view.status !== 'unreadable') {
            const revoked = await revoke({ nulls: [view.envelope.id] }, 'command')
            if (revoked.ok === false) {
                return fail('native-refused', { nativeCode: revoked.code })
            }
        }
        const written = setSchedulePaused(view, paused)
        if (written.ok === false) {
            return listFailure(written)
        }
        requestRescan()
        return { ok: true }
    } finally {
        command.end()
    }
}

/**
 * Deletes a run, then drops its arm best effort; its ledger entry is left (the claim port owns it). The host's entry is revoked
 * first, and on a Node server the yes of its programs is taken back: without that the run stays.
 */
export async function deleteRun(view: ScheduleView): Promise<RunDone> {
    const command = beginCommand()
    try {
        return await deleteRunInner(view)
    } finally {
        command.end()
    }
}

async function deleteRunInner(view: ScheduleView): Promise<RunDone> {
    if (view.status !== 'unreadable') {
        const revoked = await revoke({ nulls: [view.envelope.id] }, 'command')
        if (revoked.ok === false) {
            return fail('native-refused', { nativeCode: revoked.code })
        }
        if (!await setPrograms(view.envelope.id, [], false)) {
            return fail('programs-refused')
        }
    }
    const written = deleteSchedule(view)
    if (written.ok === false) {
        return listFailure(written)
    }
    if (view.status !== 'unreadable') {
        try {
            await writeScheduleArm(view.envelope.id, null)
        } catch (error) {
            console.error('Scheduled runs: An arm could not be dropped:', error)
        }
    }
    requestRescan()
    return { ok: true }
}

/**
 * Disarms every run of a conversation (a bind gives it another assistant and preset): the host's entries are revoked first,
 * then each arm is dropped, so the page's runner refuses each run until it is confirmed again. A refused revoke or a failed
 * arm write answers a failure and the caller must not bind. A disarm followed by a refused bind is the safe direction.
 */
export async function disarmConversationRuns(conversationId: string): Promise<RunDone> {
    const command = beginCommand()
    try {
        const ids = runIdsOfConversation(DBState.db, conversationId)
        if (ids.length === 0) {
            return { ok: true }
        }
        const revoked = await revoke({ nulls: ids }, 'command')
        if (revoked.ok === false) {
            return fail('native-refused', { nativeCode: revoked.code })
        }
        if (await runsSupported()) {
            for (const id of ids) {
                const written = await writeScheduleArm(id, null)
                if (written.ok === false) {
                    const failure = armFailure(written)
                    if (failure !== null) {
                        return failure
                    }
                }
            }
        }
        requestRescan()
        return { ok: true }
    } finally {
        command.end()
    }
}

// ---- The preview of the card ----

/** `usesMemory`: a run sends matching notes and past messages with its request. `autoApprove`: the chat's or assistant's choice lets a run change files without a saved approval (MC-17071). `knownWindow`: the context size of the run's model is known, without which no run makes a summary. `assistantName` is the conversation's bound assistant as the app labels it (never empty), or null with no assistant. */
export type PrepareRunResult = { ok: true, presetName: string, caps: ScheduleCaps, assistantName: string | null, assistantId?: string, goesOn: boolean, usesMemory: boolean, pluginModel?: true, pluginModelId?: string, autoApprove?: true, knownWindow?: true } | RunFailure

/** What the set-time card shows before Save: the preset a run would use now, the assistant and the limits in force. Writes nothing. */
export async function prepareRun(conversationId: string): Promise<PrepareRunResult> {
    const saved = getSavedConversation(conversationId)
    if (saved === undefined) {
        return fail('conversation-gone')
    }
    const presetId = runPresetChoiceOf(saved.record)
    if (presetId === null) {
        return fail('no-preset')
    }
    const probe = buildRunItem('probe', conversationId, { text: 'probe', h: 0, m: 0, repeat: { kind: 'daily' }, presetId }, 0)
    const derived = await runArmHashOf(DBState.db, probe)
    if (derived.refusal !== null) {
        return refusalFailure(derived.refusal)
    }
    if (derived.hash === null || derived.presetName === null) {
        return fail('arm-failed')
    }
    const read = await readRunState([])
    const assistant = scheduleBoundAssistant(saved.record)
    const window = derived.model === undefined ? undefined : getModelContextLimit(getModelInfo(derived.model), DBState.db)
    const { effectiveAutoApprove } = await import('../../mcp/autoApprove.svelte')
    // The key a run's own loop names its conversation by.
    const approves = await effectiveAutoApprove(`${saved.record.mode === 'hybrid' ? 'hybrid' : 'utility'}:${conversationId}`, assistant?.id ?? null)
    return {
        ok: true, presetName: derived.presetName, caps: read.ok ? read.caps : capsOf(undefined),
        assistantName: assistant === undefined ? null : assistantLabel(assistant),
        ...(typeof assistant?.id === 'string' ? { assistantId: assistant.id } : {}),
        goesOn: derived.goesOn === true,
        usesMemory: memoryReaderFor({ assistantId: assistant?.id ?? null, workspaceId: null }) !== null,
        ...(derived.pluginModel === true ? { pluginModel: true as const, pluginModelId: derived.model } : {}),
        ...(approves === 'ask' ? {} : { autoApprove: true as const }),
        ...(window !== undefined && window > 0 ? { knownWindow: true as const } : {}),
    }
}

// ---- The limits ----

/** Writes the limits after validating all of them (0 turns one off): nothing is clamped, and a refusal writes nothing. */
export async function saveRunCaps(values: ScheduleCaps): Promise<RunDone> {
    const command = beginCommand()
    try {
        return await saveRunCapsInner(values)
    } finally {
        command.end()
    }
}

async function saveRunCapsInner(values: ScheduleCaps): Promise<RunDone> {
    const bad = CAP_NAMES.filter((name) => {
        const value: unknown = values[name]
        return typeof value !== 'number' || !Number.isSafeInteger(value) || capValue(name, value) !== value
    })
    if (bad.length > 0) {
        return fail('caps-invalid', { fields: bad })
    }
    const revoked = await revoke({ caps: values }, 'command')
    if (revoked.ok === false) {
        return fail('native-refused', { nativeCode: revoked.code })
    }
    const answer = await patchScheduleState<'ok' | 'caps-unreadable'>((state) => {
        if (state.caps !== undefined && !isRecord(state.caps)) {
            return { patch: null, result: 'caps-unreadable' }
        }
        const next = copyRecord(isRecord(state.caps) ? state.caps : undefined)
        for (const name of CAP_NAMES) {
            setMember(next, name, values[name])
        }
        return { patch: { set: { caps: next } }, result: 'ok' }
    })
    if (answer.ok === false) {
        return stateFailure(answer.reason)
    }
    return answer.result === 'ok' ? { ok: true } : fail('caps-unreadable')
}

/** Drops the limits and keeps every other member of `caps`. An absent `caps` writes nothing, so Reset never creates the file. */
export async function resetRunCaps(): Promise<RunDone> {
    const command = beginCommand()
    try {
        return await resetRunCapsInner()
    } finally {
        command.end()
    }
}

async function resetRunCapsInner(): Promise<RunDone> {
    const revoked = await revoke({ caps: capsOf(undefined) }, 'command')
    if (revoked.ok === false) {
        return fail('native-refused', { nativeCode: revoked.code })
    }
    const answer = await patchScheduleState<'ok' | 'caps-unreadable'>((state) => {
        if (state.caps === undefined) {
            return { patch: null, result: 'ok' }
        }
        if (!isRecord(state.caps)) {
            return { patch: null, result: 'caps-unreadable' }
        }
        const next = copyRecord(state.caps)
        for (const name of CAP_NAMES) {
            delete next[name]
        }
        return { patch: { set: { caps: next } }, result: 'ok' }
    })
    if (answer.ok === false) {
        return stateFailure(answer.reason)
    }
    return answer.result === 'ok' ? { ok: true } : fail('caps-unreadable')
}

// ---- The switch and Stop ----

/**
 * Turns the device switch (`runs.on`) off or on.
 *
 * Off: the host's revocation first, then the state write, then every run in flight is aborted `cancelled` on whichever port holds
 * it. On: the state write, then, on a written state and in every probe state, the runner is started or asked for a pass. The
 * start is not awaited (its first call waits for the runner's first pass). With the host's copy open its switch is still off, so
 * that call answers false and the round at the end of this command sends the switch and starts the runner.
 */
export async function setScheduleSwitch(on: boolean): Promise<RunDone> {
    const command = beginCommand()
    try {
        if (on && await nodeUnpairedNow()) {
            return fail('unpaired')
        }
        if (!on) {
            const revoked = await revoke({ switchOn: false }, 'command')
            if (revoked.ok === false) {
                return fail('native-refused', { nativeCode: revoked.code })
            }
        }
        const answer = await patchScheduleState<'ok' | 'runs-unreadable'>((state) => {
            if (state.runs !== undefined && !isRecord(state.runs)) {
                return { patch: null, result: 'runs-unreadable' }
            }
            const runs = isRecord(state.runs) ? state.runs : undefined
            if (runs === undefined ? !on : runs.on === on) {
                return { patch: null, result: 'ok' }
            }
            const next = copyRecord(runs)
            setMember(next, 'on', on)
            return { patch: { set: { runs: next } }, result: 'ok' }
        })
        if (answer.ok === false) {
            return stateFailure(answer.reason)
        }
        if (answer.result !== 'ok') {
            return fail('state-unreadable')
        }
        if (on) {
            void startScheduledRunsIfOn().catch((error: unknown) => {
                console.error('Scheduled runs: The runner did not start:', error)
            })
        } else {
            abortScheduledRuns('cancelled')
        }
        return { ok: true }
    } finally {
        command.end()
    }
}

/** A fresh read of one waiting question from the page's own store or the server's, or null when there was no clear answer. */
async function readWaiting(key: string) {
    const { readFullPause } = await import('./pausedCall')
    const read = await isTauriStore()
        ? (await import('./desktopPauses')).createDesktopToolPauses().read
        : (await import('./nodeRunnerTransport')).pauseRead
    return await read(key).then(readFullPause, () => null)
}

/**
 * Stops the live run of `id`: the host's cancel first, then the local abort, which is what stops a run on the state-file port.
 * With `waiting` it stops a run that went on after a person's answer: a fresh read of that question must still show it going
 * on, or nothing is written, and the mark then names the question's slot, which the ledger no longer holds as claimed.
 */
export async function stopRun(id: string, waiting?: { key: string, slot: string, slotAt: number }): Promise<RunDone> {
    const command = beginCommand()
    try {
        if (waiting !== undefined) {
            const read = await readWaiting(waiting.key)
            if (read === null) {
                return stateFailure('failed')
            }
            if (read.kind !== 'entry' || read.state !== 'continuing') {
                return { ok: true }
            }
        }
        const revoked = await revoke({ cancel: [id] }, 'command')
        if (revoked.ok === false) {
            return fail('native-refused', { nativeCode: revoked.code })
        }
        abortScheduledRuns('cancelled', [id])
        // On a Node page the run belongs to the server's runner, which honours the mark; the write is refused as `unsupported`
        // while the Node command gate is closed, which leaves Stop as it was. Tauri's runs are local, so the abort above is all.
        if (!await isTauriStore()) {
            const marked = await markScheduleStop(id, waiting === undefined ? undefined : { slot: waiting.slot, slotAt: waiting.slotAt })
            if (marked.ok === false && marked.reason !== 'unsupported') {
                return stateFailure(marked.reason)
            }
        }
        return { ok: true }
    } finally {
        command.end()
    }
}

// ---- Run now ----

/** The slots a Run now is in flight for, by `claimKey`; a second tap on one of them is `pending`. */
const runNowPending = new Set<string>()

function snapshotRefusal(reason: 'sealed' | 'unsupported' | 'unreadable' | 'failed'): RunNowRefusal {
    switch (reason) {
        case 'sealed': return 'sealed'
        case 'unsupported': return 'unsupported'
        case 'unreadable': return 'state-unreadable'
        case 'failed': return 'store-refused'
    }
}

/**
 * Runs the newest missed or skipped slot of one run now, as an ordinary attended send, and marks the slot done by you. It is not
 * one of the commands above: it takes no `beginCommand`, claims nothing and revokes nothing, and it leaves the switch, the caps,
 * `day`, the pause and the arm alone, so it works with Scheduled runs off and never counts toward a daily cap.
 *
 * The order is the contract. `id` must be a readable `run` item of `target.conversationId` (a reminder shares the ledger shape,
 * so the ledger alone cannot tell them apart); the port must be active; a fresh read must still show the target's outcome as the
 * newest entry; then `send`, which resolves `sent` once the person's message is stored, whatever becomes of the reply; and only
 * then the record, so a refused or failed send, or a `sent` result with `saved: false` (no turn stored), leaves the run offered.
 * A crash between the send and the record may offer it once more. This is the only caller of `resolveByYou` on the ports, which accept any valid id. Never rejects.
 */
export async function runNow(target: RunNowTarget, send: () => Promise<SendResult | null>): Promise<RunNowResult> {
    const list = readSchedules(DBState.db.utilitySchedules)
    const view = list.kind === 'list'
        ? list.items.find((candidate) => candidate.status !== 'unreadable' && candidate.envelope.id === target.id)
        : undefined
    const fields = view !== undefined && view.status === 'readable' && view.envelope.action === 'run' ? readRunFields(view.raw) : null
    if (fields === null || fields.conversationId !== target.conversationId) {
        return { ok: false, sent: false, reason: 'absent' }
    }
    const active = runNowPort()
    if (active === null) {
        return { ok: false, sent: false, reason: 'not-ready' }
    }
    const key = claimKey(target.id, target.slot, target.slotAt)
    if (runNowPending.has(key)) {
        return { ok: false, sent: false, reason: 'pending' }
    }
    runNowPending.add(key)
    try {
        const snapshot = await active.snapshot([{ id: target.id, armHash: null }])
        if (snapshot.ok === false) {
            return { ok: false, sent: false, reason: snapshotRefusal(snapshot.reason) }
        }
        const entry = snapshot.views.get(target.id)?.entry ?? null
        if (entry === null || entry === 'opaque') {
            return { ok: false, sent: false, reason: 'changed' }
        }
        if (entry.slotAt > target.slotAt) {
            return { ok: false, sent: false, reason: 'resolved' }
        }
        if (entry.slotAt !== target.slotAt || entry.slot !== target.slot) {
            return { ok: false, sent: false, reason: 'changed' }
        }
        if (isDoneByYou(entry)) {
            return { ok: false, sent: false, reason: 'already-done' }
        }
        if (entry.state !== target.state || (entry.reason ?? null) !== target.reason) {
            return { ok: false, sent: false, reason: 'changed' }
        }
        let sent: SendResult | null
        try {
            sent = await send()
        } catch (error) {
            console.error('Scheduled runs: Run now did not send:', error)
            return { ok: false, sent: false, reason: 'not-sent', send: null }
        }
        // A slot is marked done only when the person's message was stored; a send that stored no turn leaves the run offered.
        if (sent === null || sent.status !== 'sent' || sent.saved === false) {
            return { ok: false, sent: false, reason: 'not-sent', send: sent }
        }
        const recorded = await active.resolveByYou({ id: target.id, slot: target.slot, slotAt: target.slotAt, state: target.state, reason: target.reason })
        return recorded.ok === false ? { ok: false, sent: true, reason: 'not-recorded', code: recorded.reason } : { ok: true, already: recorded.already }
    } finally {
        runNowPending.delete(key)
    }
}

// ---- The listing ----

export type RunGroup = 'active' | 'paused' | 'needs-confirmation' | 'newer'

export interface RunListEntry {
    view: ScheduleView
    /** The readable fields, or null for an entry this build does not run. */
    fields: RunFields | null
    /** The conversation's title; null when it is gone or has none. */
    title: string | null
    conversationGone: boolean
    presetName: string | null
    group: RunGroup
    /** The next slot or the slot due now; null where the state is not readable, a clock change stands, or the run does not wait. */
    nextAt: number | null
    last: ScheduleRunEntry | null
    /** Set when `last` is done but the reply it stored was ended by the provider before it was finished. */
    lastUnfinished?: true
    /** The tool authority the run's arm confirms; off for a row that is not confirmed or whose state is not read. */
    auth?: ScheduleArmAuth
}

export interface RunListing {
    state: RunStateRead
    /** The list is not an array: no entry is shown and every list write refuses. */
    listUnreadable: boolean
    entries: RunListEntry[]
}

/**
 * With the host's claim port active, the switch, the limits and each view's ledger entry come from that port's snapshot (the
 * host's newest row, merged with the state file's by the port). The arm stays the state file's: the port reads it from there too,
 * so an id whose entry is still owed lists as `active`, never as `needs-confirmation`.
 */
async function withHostView(state: RunStateRead, items: readonly { id: string, armHash: string | null }[]): Promise<RunStateRead> {
    const active = activeClaimPort()
    if (state.ok === false || active === null || active.kind !== 'native') {
        return state
    }
    const snapshot = await active.port.snapshot(items)
    if (snapshot.ok === false) {
        return state
    }
    const views = new Map<string, RunViewRead>()
    for (const [id, view] of state.views) {
        const host = snapshot.views.get(id)
        views.set(id, { armAt: view.armAt, auth: view.auth, entry: host === undefined ? view.entry : host.entry })
    }
    return { ...state, switchOn: snapshot.switchOn, caps: snapshot.caps, views }
}

/**
 * Whether the reply `last` stored in the conversation is an unfinished one. The ledger says `done` for it, and an Android host's
 * row cannot be changed later, so the stored turn is what is read. A conversation without the pair reads as finished.
 */
function endedUnfinished(saved: Conversation | undefined, id: string, last: ScheduleRunEntry | null): boolean {
    if (saved === undefined || last === null || last.state !== 'done' || isDoneByYou(last)) {
        return false
    }
    const at = saved.turns.findLastIndex((turn) => turn.role === 'user' && isRecord(turn.sched) && turn.sched.id === id && turn.sched.slot === last.slot)
    const reply = at < 0 ? undefined : saved.turns[at + 1]
    return reply?.role === 'assistant' && reply.state === 'stopped'
}

function nextOf(trigger: WallTrigger, zone: string, now: number, floorAt: number, entry: ScheduleRunEntry | null): number | null {
    let due: DueResult
    try {
        due = dueSlot({ trigger, zone, now, floorAt, last: entry === null ? null : { slotAt: entry.slotAt, at: entry.at } })
    } catch {
        return null
    }
    if (due.kind === 'due') {
        return due.slotAt
    }
    return due.kind === 'idle' ? due.nextAt : null
}

/**
 * Every `run` entry of the list with its group. The arm hash of each is `runArmHashOf`, the runner's own reading, so a row reads
 * "Active" exactly when the runner would treat its arm as confirming. Where the state file cannot be read no arm or ledger is
 * known: rows are `active`, `paused` or `newer`, never `needs-confirmation`, and carry no next or last time.
 */
export async function listRuns(partial?: Partial<RunDeps>): Promise<RunListing> {
    const deps = depsOf(partial)
    const db = DBState.db
    const list = readSchedules(db.utilitySchedules)
    const items = list.kind === 'list' ? list.items : []
    const found: { view: Exclude<ScheduleView, { status: 'unreadable' }>, fields: RunFields | null, derived: RunArmDerivation | null }[] = []
    for (const view of items) {
        if (view.status === 'unreadable' || view.envelope.action !== 'run') {
            continue
        }
        if (view.status === 'inert') {
            found.push({ view, fields: null, derived: null })
        } else {
            found.push({ view, fields: readRunFields(view.raw), derived: await runArmHashOf(db, view.raw) })
        }
    }
    const readItems = found.map(({ view, derived }) => ({ id: view.envelope.id, armHash: derived === null ? null : derived.hash }))
    const state = await withHostView(await readRunState(readItems), readItems)
    const now = deps.now()
    const zone = deps.zone()
    const entries: RunListEntry[] = []
    for (const { view, fields, derived } of found) {
        const read = state.ok ? state.views.get(view.envelope.id) : undefined
        let group: RunGroup
        if (view.status === 'inert') {
            group = 'newer'
        } else if (view.envelope.paused) {
            group = 'paused'
        } else if (!state.ok) {
            group = 'active'
        } else if (read === undefined || read.entry === 'opaque') {
            group = 'newer'
        } else {
            group = read.armAt === null ? 'needs-confirmation' : 'active'
        }
        const last = read !== undefined && read.entry !== 'opaque' ? read.entry : null
        const trigger = fields === null ? null : readWallTrigger(view.raw.trigger)
        const waits = group === 'active' || group === 'needs-confirmation'
        const nextAt = waits && trigger !== null && read !== undefined
            ? nextOf(trigger, zone, now, read.armAt ?? view.envelope.createdAt, last)
            : null
        const saved = fields === null ? undefined : getSavedConversation(fields.conversationId)
        const title = saved === undefined ? '' : conversationTitle(saved)
        entries.push({
            view, fields, title: title === '' ? null : title, conversationGone: derived !== null && derived.conversationGone,
            presetName: derived === null ? null : derived.presetName, group, nextAt, last,
            auth: read === undefined ? ARM_AUTH_OFF : read.auth,
            ...(endedUnfinished(saved, view.envelope.id, last) ? { lastUnfinished: true as const } : {}),
        })
    }
    return { state, listUnreadable: list.kind === 'container', entries }
}
