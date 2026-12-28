import { sha256Hex } from 'src/ts/assetHash'
import { connectionKey, hasPendingConnectionKey, VaultKeyUnavailableError, wrappedOf } from 'src/ts/connections/keyVaultStore.svelte'
import { slotConnection, type Connection } from 'src/ts/connections/connections'
import { LLMFormat } from 'src/ts/model/modellist'
import { isPluginModel } from 'src/ts/model/pluginModel'
import { assertNoSecretRef } from 'src/ts/secretRef'
import { canonicalJson } from 'src/ts/storage/store2/format/canonicalJson'
import type { JsonObject } from 'src/ts/storage/blockFrame'
import { bootBaselineStamp } from 'src/ts/storage/store2/baselineStamp'
import { language } from 'src/lang'
import { bodyIntercepterStore, DBState } from '../../../stores.svelte'
import { geminiReadRuleOf } from '../../request/geminiStreamTransform'
import { mayEditGuardedRequests } from '../../../plugins/apiV3/pluginRequestEdits.svelte'
import { openAIParseContextOf } from '../../request/openAI/chatBodyParse'
import { responsesReadRuleOf } from '../../request/openAI/responsesStreamTransform'
import type { RequestDataArgumentExtended } from '../../request/request'
import { readOnlyReason, type Conversation } from '../conversations/conversationModel'
import { getSavedConversation, recordPresetOf } from '../conversations/conversationStore'
import { pinnedEntry } from '../presetConnection'
import { applyTurnScope, buildTurnScope } from '../turnScope'
import {
    estimatePrompt, newToolFreeLoop, requestWithPreset, resolvePresetCopy, guardsRequests,
    type UtilityMode,
} from '../utilityConversation.svelte'
import { runArmHashOf } from './runCommands'
import { recallRunNotes, runMemoryNow, runPromptMessages, type RunNotes, type RunNotesRequest } from './runNotes'
import { isArmed } from './scheduleArmHash'
import { endOfLocalDay, latestSlotAt, readWallTrigger, slotsWithin, startOfLocalDay, startOfNextLocalDay } from './scheduleDue'
import { cappedReplyTokens, CAP_RANGES, lateMinutesFor, tooLate } from './scheduleLedger'
import { readSchedule, readSchedules } from './scheduleList'
import { runToolsOf } from './scheduleRunRule'
import { scheduleBoundAssistant, schedulePresetId } from './scheduleRunTarget'
import { readScheduleArms } from './scheduleState'
import { headersAreSendable, percentEncode, SCHED_KEY_PLACEHOLDER, tripwireHolds } from './scheduleTripwire'
import {
    isTransientRefusal, scheduledRequestRest,
    type PrepareContext, type PrepareDueEntry, type PrepareItem, type PrepareRefusal, type PrepareResult,
} from './scheduledRequestRest'

/**
 * The due-entry preparer: it turns one armed `run` definition into the entry native fires while the page is hidden, or says in
 * one typed reason why it cannot. It never writes: not the database, the state file, the vault or native. The caller (the
 * reconcile) decides what a refusal means; this module only classifies it as transient or final.
 *
 * The request is captured, not rebuilt: the same request path a page run takes builds a preview of exactly what a run would
 * send (same preset copy, same prompt, checklist and memory, streaming, no tools of the app's own), so the native copy cannot drift from the
 * page's. The notes are chosen again only when something they come from changed (`notesFor`), and are checked against the
 * live data for every entry; the entry keeps them until it is prepared again. The key is
 * never in the entry: the preview's key is replaced by a placeholder in the one place the credential's placement names, and
 * the wrapped envelope travels beside it. Everything about the credential is checked against the stored connection:
 * a key that is not wrapped, not readable, pending, multi-line or not the one the preview placed is refused.
 *
 * Slots: the latest past slot while it may still start late, then the coming ones. None is before the arm or at or before the
 * last slot a ledger resolved; the list is never empty (`no-slots`).
 */

const DAY_MS = 24 * 60 * 60 * 1000
/** Days past the end of the local day that a prepared entry lists slots for; a monthly repeat lists about three months. */
const SLOT_HORIZON_DAYS = 31
const MONTHLY_SLOT_HORIZON_DAYS = 93
const DUE_FILE_MAX_BYTES = 8 * 1024 * 1024
/** The members beside `tools` that pick or configure a tool; they stand only with tools. */
const BODY_CHOICE_KEYS = ['tool_choice', 'toolConfig', 'tool_config']
const GEMINI_SEARCH_KEYS: readonly string[] = ['googleSearch', 'google_search', 'googleSearchRetrieval', 'google_search_retrieval']
const CHAT_SEARCH_TYPES: readonly string[] = ['openrouter:web_search', 'web_search', 'browser_search']

type ReadRule =
    | { kind: 'openai-chat-stream', deepSeekThinkingOutput: boolean, extractJson: string | null, jsonSchema: boolean, multiGen: boolean }
    | { kind: 'openai-responses-stream', extractJson: string | null, jsonSchema: boolean }
    | { kind: 'gemini-stream', extractJson: string | null, jsonSchema: boolean, streamThoughts: boolean, saveSignatures: boolean, signatureSource: string, signatureFormat: number }
    | { kind: 'anthropic-stream' }

type Captured = { url: string, headers: Record<string, string>, body: Record<string, unknown> }
type PlacementKind = 'bearer' | 'header' | 'query'
type PlacementCandidate = { kind: PlacementKind, name: string, placed: string }

class Refusal extends Error {
    constructor(readonly reason: PrepareRefusal) {
        super(reason)
    }
}

function refuse(reason: PrepareRefusal): never {
    throw new Refusal(reason)
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function failure(reason: PrepareRefusal): PrepareResult {
    return isTransientRefusal(reason) ? { ok: false, reason, transient: true } : { ok: false, reason }
}

function parsePreview(text: string): Captured | null {
    let parsed: unknown
    try {
        parsed = JSON.parse(text)
    } catch {
        return null
    }
    if (!isRecord(parsed) || typeof parsed.url !== 'string' || !isRecord(parsed.body) || !isRecord(parsed.headers)) {
        return null
    }
    const headers: Record<string, string> = {}
    for (const name of Object.keys(parsed.headers)) {
        const value = parsed.headers[name]
        if (typeof value !== 'string') {
            return null
        }
        headers[name] = value
    }
    return { url: parsed.url, headers, body: parsed.body }
}

/**
 * Whether a captured request names a `${NAME}` secret reference in its url, a header name or value, or its key: the rule step 5.2
 * of the preparer refuses, shared with the Node runner's pre-claim check so both read one definition.
 */
export function carriesSecretReference(captured: Pick<Captured, 'url' | 'headers'>, key: string | undefined): boolean {
    const reference = /\$\{[A-Za-z_]\w*\}/
    const referenced = [captured.url, ...Object.keys(captured.headers), ...Object.values(captured.headers)].some((text) => reference.test(text))
    let guarded = false
    try {
        assertNoSecretRef(captured.headers, captured.url)
    } catch {
        guarded = true
    }
    return referenced || guarded || (key !== undefined && key.includes('${'))
}

/** The request a preview body describes, or null when the text is not one. */
export function parsePreviewRequest(text: string): Pick<Captured, 'url' | 'headers'> | null {
    const captured = parsePreview(text)
    return captured === null ? null : { url: captured.url, headers: captured.headers }
}

/** What the preview leaves out because the real streaming request sets it after the preview point. */
const PREVIEW_FIXUPS: Readonly<Partial<Record<LLMFormat, (body: Record<string, unknown>) => void>>> = {
    // The Responses request sets `stream` after the preview returns; its preview of a streamed request omits it.
    [LLMFormat.OpenAIResponseAPI]: (body) => { body.stream = true },
}

function readRuleOf(arg: RequestDataArgumentExtended, format: LLMFormat): ReadRule | null {
    const db = DBState.db
    switch (format) {
        case LLMFormat.OpenAICompatible: {
            const rule = openAIParseContextOf(arg, db)
            return { kind: 'openai-chat-stream', deepSeekThinkingOutput: rule.deepSeekThinkingOutput, extractJson: rule.extractJson, jsonSchema: rule.jsonSchema, multiGen: rule.multiGen }
        }
        case LLMFormat.OpenAIResponseAPI:
            return { kind: 'openai-responses-stream', ...responsesReadRuleOf(arg, db) }
        case LLMFormat.GoogleCloud:
            return { kind: 'gemini-stream', ...geminiReadRuleOf(arg, db) }
        case LLMFormat.Anthropic:
            return { kind: 'anthropic-stream' }
        default:
            return null
    }
}

/** The format refusals: what native cannot send as a page run would. */
function refuseUnsupportedFormat(arg: RequestDataArgumentExtended): LLMFormat {
    const format = arg.modelInfo?.format
    if (format === undefined) {
        return refuse('format')
    }
    if (format === LLMFormat.VertexAIGemini) {
        return refuse('vertex')
    }
    if (format === LLMFormat.AWSBedrockClaude) {
        return refuse('bedrock')
    }
    if (format === LLMFormat.Plugin) {
        return refuse('needs-plugin')
    }
    if (format !== LLMFormat.OpenAICompatible && format !== LLMFormat.OpenAIResponseAPI && format !== LLMFormat.GoogleCloud && format !== LLMFormat.Anthropic) {
        return refuse('format')
    }
    // Claude batching posts the request to another endpoint after the preview point.
    if (format === LLMFormat.Anthropic && DBState.db.claudeBatching === true) {
        return refuse('format')
    }
    return format
}

function isPresent(value: unknown): boolean {
    if (value === undefined || value === null) {
        return false
    }
    return Array.isArray(value) ? value.length > 0 : true
}

/** Whether a `tools` entry is the format's own web search. */
function isOwnWebSearch(format: LLMFormat, entry: unknown): boolean {
    if (!isRecord(entry)) {
        return false
    }
    if (format === LLMFormat.GoogleCloud) {
        const keys = Object.keys(entry)
        return keys.length > 0 && keys.every((key) => GEMINI_SEARCH_KEYS.includes(key))
    }
    const type = entry.type
    if (typeof type !== 'string') {
        return false
    }
    switch (format) {
        case LLMFormat.Anthropic:
            return /^web_search_\d{8}$/.test(type)
        case LLMFormat.OpenAIResponseAPI:
            return /^web_search(_preview)?(_\d{4}_\d{2}_\d{2})?$/.test(type)
        case LLMFormat.OpenAICompatible:
            return CHAT_SEARCH_TYPES.includes(type)
        default:
            return false
    }
}

/**
 * Whether the body asks for a tool other than the format's own web search. The search runs at the provider. No other
 * entry is let through: a tool the app must answer cannot run in the background, and the provider's other tools are not supported there.
 */
function carriesOtherTools(format: LLMFormat, body: Record<string, unknown>): boolean {
    if (isPresent(body.functions)) {
        return true
    }
    const tools = body.tools
    if (!isPresent(tools)) {
        return BODY_CHOICE_KEYS.some((key) => isPresent(body[key]))
    }
    // Gemini also takes one tool object instead of a list.
    const entries: unknown[] | null = Array.isArray(tools) ? tools : format === LLMFormat.GoogleCloud ? [tools] : null
    return entries === null || !entries.every((entry) => isOwnWebSearch(format, entry))
}

function placementCandidates(captured: Captured): PlacementCandidate[] {
    const found: PlacementCandidate[] = []
    for (const name of Object.keys(captured.headers)) {
        const value = captured.headers[name]
        const lower = name.toLowerCase()
        if (lower === 'authorization' && value.startsWith('Bearer ')) {
            found.push({ kind: 'bearer', name, placed: value.slice('Bearer '.length) })
        } else if (lower === 'x-api-key') {
            found.push({ kind: 'header', name, placed: value })
        }
    }
    const mark = captured.url.indexOf('?')
    if (mark >= 0) {
        const hash = captured.url.indexOf('#', mark)
        const query = captured.url.slice(mark + 1, hash < 0 ? captured.url.length : hash)
        for (const part of query.split('&')) {
            if (part.startsWith('key=')) {
                found.push({ kind: 'query', name: 'key', placed: part.slice('key='.length) })
            }
        }
    }
    return found
}

function decodedOrNull(text: string): string | null {
    try {
        return decodeURIComponent(text)
    } catch {
        return null
    }
}

/** The request with the key replaced by the placeholder in the place `candidate` names. */
function placeholdered(captured: Captured, candidate: PlacementCandidate): { url: string, headers: Record<string, string> } {
    if (candidate.kind === 'query') {
        const mark = captured.url.indexOf('?')
        const hash = captured.url.indexOf('#', mark)
        const end = hash < 0 ? captured.url.length : hash
        const parts = captured.url.slice(mark + 1, end).split('&').map((part) => (part.startsWith('key=') ? `key=${SCHED_KEY_PLACEHOLDER}` : part))
        return { url: captured.url.slice(0, mark + 1) + parts.join('&') + captured.url.slice(end), headers: { ...captured.headers } }
    }
    const headers = { ...captured.headers }
    headers[candidate.name] = candidate.kind === 'bearer' ? `Bearer ${SCHED_KEY_PLACEHOLDER}` : SCHED_KEY_PLACEHOLDER
    return { url: captured.url, headers }
}

/**
 * The lists a choice of notes reads, by identity. A change replaces the list, except a workspace's own settings: a workspace
 * whose chats were just let in is missed until the next change, and one that was shut out is dropped by the check of every entry.
 */
function noteSources(): readonly unknown[] {
    const db = DBState.db
    return [db.utilityConversations, db.utilityMemory, db.utilityAssistants, db.utilityWorkspaces]
}

/** The last choice of notes of each schedule, and what it was made from. */
const keptNotes = new Map<string, { from: readonly unknown[], notes: RunNotes | null }>()

export function resetKeptNotesForTests(): void {
    keptNotes.clear()
}

/**
 * The notes of one schedule's request, recalled again only when its sources or what was asked for changed: a preparation
 * follows every saved change and a recall is slow in a long history. `sources` is read before the recall, so a change made
 * during it makes the next preparation choose again. The caller still passes the result through `runMemoryNow` for every
 * entry, so what was deleted, changed or switched off is left out although the choice is reused.
 */
async function notesFor(id: string, sources: readonly unknown[], input: RunNotesRequest): Promise<RunNotes | null> {
    const list = readSchedules(DBState.db.utilitySchedules)
    if (list.kind === 'list') {
        const stored = new Set(list.items.map((view) => (view.status === 'unreadable' ? null : view.envelope.id)))
        for (const keptId of keptNotes.keys()) {
            if (!stored.has(keptId)) {
                keptNotes.delete(keptId)
            }
        }
    }
    const from = [...sources, input.conversationId, input.assistantId, input.scheduleText, input.copy.model, input.copy.connectionPin !== null]
    const kept = keptNotes.get(id)
    if (kept !== undefined && kept.from.every((value, index) => value === from[index])) {
        return kept.notes
    }
    const notes = await recallRunNotes(input)
    keptNotes.set(id, { from, notes })
    return notes
}

/** The runs of today still open to the conversation under the daily limit, or null when the limit is off. The host counts all runs itself. */
function conversationAllowance(saved: Conversation, now: number, zone: string, runsPerDay: number): number | null {
    if (runsPerDay === 0) {
        return null
    }
    const from = startOfLocalDay(now, zone)
    const to = startOfNextLocalDay(now, zone)
    let used = 0
    for (const turn of saved.turns) {
        if (turn.role === 'user' && turn.sched !== undefined && turn.at >= from && turn.at < to) {
            used++
        }
    }
    return Math.max(0, runsPerDay - used)
}

/**
 * The most bytes one entry may take, so that the entries of all stored schedules fit one due file: an equal share for at least
 * the starting number of schedules (fewer when the limit is lower), and for every stored one when there are more.
 */
function entryShare(maxSchedules: number): number {
    const list = readSchedules(DBState.db.utilitySchedules)
    const stored = list.kind === 'list' ? list.items.filter((view) => view.status !== 'unreadable' && view.envelope.action === 'run').length : 0
    const usual = CAP_RANGES.maxSchedules.fallback
    return Math.floor(0.95 * DUE_FILE_MAX_BYTES / Math.max(stored, maxSchedules === 0 ? usual : Math.min(usual, maxSchedules)))
}

/** Whether two strings have the same UTF-8 bytes, which is what native compares the key by. */
function utf8Equal(a: string, b: string): boolean {
    const x = new TextEncoder().encode(a)
    const y = new TextEncoder().encode(b)
    return x.length === y.length && x.every((byte, index) => byte === y[index])
}

async function prepareInner(item: PrepareItem, ctx: PrepareContext): Promise<PrepareResult> {
    const db = DBState.db
    const { id } = item

    // 1. Arm, pause and conversation.
    const view = readSchedule(item.raw, 0)
    if (view.status !== 'readable' || view.envelope.action !== 'run' || view.envelope.id !== id) {
        return refuse('unarmed')
    }
    const derived = await runArmHashOf(db, item.raw)
    const armsRead = await readScheduleArms()
    const arm = armsRead.mode === 'loaded' ? armsRead.arms.get(id) : undefined
    if (derived.hash === null || !isArmed(arm, derived.hash)) {
        return refuse('unarmed')
    }
    if (view.envelope.paused) {
        return refuse('paused')
    }
    const target: unknown = item.raw.target
    const run: unknown = item.raw.run
    const trigger = readWallTrigger(item.raw.trigger)
    const conversationId = isRecord(target) && typeof target.conversationId === 'string' ? target.conversationId : null
    const presetId = isRecord(run) && typeof run.presetId === 'string' ? run.presetId : null
    const text = view.envelope.text
    if (conversationId === null || presetId === null || text === undefined || trigger === null) {
        return refuse('unarmed')
    }
    // Read with `saved` and before any recall: see `notesFor`.
    const sources = noteSources()
    const saved = getSavedConversation(conversationId)
    if (saved === undefined || readOnlyReason(saved) !== null || typeof saved.record.workspaceId === 'string') {
        return refuse('conversation')
    }
    // A host without a tool runner never gets a tools-marked item: refused before the stamp, any key unwrap or preview.
    if (runToolsOf(item.raw)) {
        return refuse('tools-marked')
    }

    // 2. Stamp.
    const stamp = bootBaselineStamp()
    if (!stamp.known) {
        return refuse('stamp-unknown')
    }

    // The ledger and the caps: the merged view of the active port.
    const snapshot = await ctx.port.snapshot([{ id, armHash: derived.hash }])
    if (!snapshot.ok) {
        return refuse('ledger-unreadable')
    }
    const ledger = snapshot.views.get(id)?.entry ?? null
    if (ledger === 'opaque') {
        return refuse('ledger-unreadable')
    }

    // 3. Capture.
    const mode: UtilityMode = saved.record.mode === 'hybrid' ? 'hybrid' : 'utility'
    const presetRead = schedulePresetId(saved.record, presetId)
    const assistant = scheduleBoundAssistant(saved.record)
    const resolved = presetRead.ok ? resolvePresetCopy(db, presetRead.presetId, { kind: 'mode', mode, assistant }) : null
    if (resolved === null || resolved.ok === false) {
        return refuse('unarmed')
    }
    const copy = resolved.copy
    if (isPluginModel(copy.model)) {
        return refuse('needs-plugin')
    }
    const estimate = ctx.estimate ?? estimatePrompt
    const notes = await notesFor(id, sources, {
        copy, assistantId: assistant?.id ?? null, conversationId, saved, scheduleText: text, extraUserText: text, own: null, estimate,
    })
    const maxTokens = cappedReplyTokens(copy.maxTokens, snapshot.caps.replyTokens)
    const controller = new AbortController()
    const toolLoop = newToolFreeLoop(controller.signal)
    applyTurnScope(toolLoop, buildTurnScope({ mode, workspace: null, readOnly: true }))
    // The notes are checked here, with no await before the preview request.
    const formated = runPromptMessages(copy, saved, text, runMemoryNow(notes, conversationId).block)
    const seen: { arg: RequestDataArgumentExtended | null } = { arg: null }
    const response = await requestWithPreset(
        copy,
        { ...scheduledRequestRest({ formated, maxTokens, temperature: copy.temperature, toolLoop, usagePurpose: mode }), previewBody: true },
        controller.signal,
        (observed) => { seen.arg = observed as RequestDataArgumentExtended },
    )
    const arg = seen.arg
    if (arg === null) {
        return refuse('format')
    }
    if (response.type !== 'success' || typeof response.result !== 'string') {
        // A refused request that ends the attempt without a retry and carries no pin refusal is read as a key the vault cannot read
        // yet, and kept as transient. The other no-retry failures (an unresolved secret reference, a missing custom model) change
        // the arm hash or the target first, so the sweep removes their entries before any preview; every other failure is final.
        return refuse(response.type === 'fail' && response.noRetry === true && response.pinRefusal === undefined ? 'key-unavailable' : 'format')
    }
    const captured = parsePreview(response.result)
    if (captured === null) {
        return refuse('format')
    }

    // 5.1 Format, vertex, bedrock, http.
    const format = refuseUnsupportedFormat(arg)
    const rule = readRuleOf(arg, format)
    if (rule === null) {
        return refuse('format')
    }
    if (!(captured.url.length > 8 && captured.url.slice(0, 8).toLowerCase() === 'https://')) {
        return refuse('http')
    }
    PREVIEW_FIXUPS[format]?.(captured.body)

    // 4. Credential source.
    let conn: Connection | undefined
    const { connectionPin } = arg
    if (connectionPin !== undefined) {
        const entry = pinnedEntry(db, { aiModel: arg.aiModel, connectionPin })
        conn = entry.ok ? entry.conn : undefined
    } else {
        const slot = arg.sentKeyField ?? arg.keyField
        conn = slot === undefined ? undefined : slotConnection(db, slot)
    }
    if (conn === undefined) {
        return refuse('key-unknown')
    }

    // 5.2 Secret references.
    if (carriesSecretReference(captured, arg.key)) {
        return refuse('secret-ref')
    }

    // 5.3 .. 5.5 The key: pending, wrapped, readable.
    if (hasPendingConnectionKey(conn)) {
        return refuse('key-pending')
    }
    const envelope = wrappedOf(conn)
    if (conn.key !== '' || envelope === undefined) {
        return refuse('key-not-wrapped')
    }
    const plain = await connectionKey(conn)
    if (plain === '') {
        return refuse('key-reentry')
    }
    if (hasPendingConnectionKey(conn) || wrappedOf(conn) !== envelope || conn.key !== '') {
        return refuse('key-changed')
    }
    if (plain.includes('${')) {
        return refuse('secret-ref')
    }
    // 5.6, 5.7 One line, and the key the preview placed.
    for (let i = 0; i < plain.length; i++) {
        const code = plain.charCodeAt(i)
        if (code < 0x20 || code === 0x7f) {
            return refuse('multi-line-key')
        }
    }
    const candidates = placementCandidates(captured)
    if (candidates.length === 1) {
        const [candidate] = candidates
        const placed = candidate.kind === 'query' ? decodedOrNull(candidate.placed) : candidate.placed
        if (placed === null || !utf8Equal(placed, plain)) {
            return refuse('key-mismatch')
        }
        if (candidate.kind === 'query' && candidate.placed !== percentEncode(plain)) {
            return refuse('placement')
        }
    }

    // 5.8 Plugins, 5.9 tools. An interceptor that would edit this request runs only in the page.
    const guarded = guardsRequests(mode, null, assistant === undefined ? null : assistant.id)
    if (bodyIntercepterStore.some(({ scriptHash }) => !guarded || mayEditGuardedRequests(scriptHash))) {
        return refuse('needs-plugin')
    }
    if (carriesOtherTools(format, captured.body)) {
        return refuse('needs-tools')
    }

    // 5.10 Headers.
    if (!headersAreSendable(captured.headers)) {
        return refuse('header-control')
    }

    // 5.11, 6 Placement and the tripwire.
    if (candidates.length !== 1) {
        return refuse('placement')
    }
    const [candidate] = candidates
    const placed = placeholdered(captured, candidate)
    const bodyText = JSON.stringify(captured.body)
    if (!tripwireHolds({ url: placed.url, headers: placed.headers, body: bodyText }, plain)) {
        return refuse('tripwire')
    }

    // 7. The slot window.
    const now = ctx.now
    const caps = snapshot.caps
    const allowance = conversationAllowance(saved, now, ctx.zone, caps.runsPerDay)
    let floor = arm.at
    if (ledger !== null) {
        floor = Math.max(floor, ledger.slotAt + 1)
    }
    if (allowance === 0) {
        floor = Math.max(floor, startOfNextLocalDay(now, ctx.zone))
    }
    // Of the past slots only the latest one can still run, so the entry lists no earlier one.
    const latest = latestSlotAt(trigger, ctx.zone, now)
    const missed = latest !== null && latest.at >= floor && !tooLate(latest.at, now, lateMinutesFor(latest.key, ledger?.slot ?? null, caps.lateMinutes)) ? [latest] : []
    const horizonDays = trigger.repeat.kind === 'monthly' ? MONTHLY_SLOT_HORIZON_DAYS : SLOT_HORIZON_DAYS
    const coming = slotsWithin(trigger, ctx.zone, Math.max(floor, now + 1), endOfLocalDay(now, ctx.zone) + horizonDays * DAY_MS)
    const slots = [...missed, ...coming]
    if (slots.length === 0) {
        return refuse('no-slots')
    }

    // 8. The entry.
    const promptTokensEstimate = await estimate(formated, copy.connectionPin !== null)
    const title = typeof saved.record.title === 'string' && saved.record.title !== '' ? saved.record.title : language.replyNoticePublicTitle
    const recordPreset = recordPresetOf(copy)
    const entry: JsonObject = {
        v: 1, kind: 'run', exec: 'e1',
        arm: { hv: 1, hash: arm.hash, at: arm.at },
        stamp: stamp.stamp,
        conversationId,
        text,
        preset: recordPreset === null ? null : { id: recordPreset.id, name: recordPreset.name },
        prepAt: now,
        slots: slots.map((slot) => ({ key: slot.key, at: slot.at })),
        request: { format: rule.kind, readRule: rule, method: 'POST', url: placed.url, headers: placed.headers, body: bodyText },
        credential: { envelope, placement: { kind: candidate.kind, name: candidate.name } },
        // Without a length of its own the request takes the app's setting; native charges a reply it cannot count with this.
        maxTokens: maxTokens ?? db.maxResponse,
        promptTokensEstimate,
        convAllowance: allowance,
        notice: { title, publicTitle: language.replyNoticePublicTitle },
    }

    // 9. The content token: the SHA-256 of the canonical entry without `rev` and `prepAt`.
    const { prepAt: _prepAt, ...content } = entry
    const token = await sha256Hex(new TextEncoder().encode(canonicalJson(content)))
    entry.rev = token

    // 10. The size bound: every armed schedule must fit one due file.
    if (new TextEncoder().encode(JSON.stringify(entry)).length > entryShare(caps.maxSchedules)) {
        return refuse('too-large')
    }
    return { ok: true, entry, token }
}

/**
 * Prepares the due entry of one definition. Every outcome is typed: a refusal names its reason and says whether it is transient
 * (a key change in flight or an unreadable vault, to keep and retry) or final. A throw becomes `prepare-threw`.
 */
export const prepareDueEntry: PrepareDueEntry = async (item, ctx) => {
    try {
        return await prepareInner(item, ctx)
    } catch (error) {
        if (error instanceof Refusal) {
            return failure(error.reason)
        }
        if (error instanceof VaultKeyUnavailableError) {
            return failure('key-unavailable')
        }
        return failure('prepare-threw')
    }
}
