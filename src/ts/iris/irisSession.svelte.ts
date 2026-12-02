import { alertConfirm, alertError } from '../alert'
import { language } from 'src/lang'
import { fillLang } from 'src/lang/fill'
import { DBState, irisStore, selIdState } from '../stores.svelte'
import type { character, groupChat } from '../storage/database.svelte'
import { createRunSubject, originOf, type RunSubject } from '../process/chatOrigin'
import { requestChatDataMain } from '../process/request/request'
import { advertisedToolKey, newToolLoop, type ToolLoopState } from '../process/request/toolLoop'
import { suppressInterceptorsFor } from '../process/request/interceptorSuppression'
import { ensureCurrentModulesOrAlert } from '../process/moduleEnsure'
import { hasModuleStubs } from '../process/moduleRefList'
import { getModelInfo, LLMFormat } from '../model/modellist'
import { auxSlotModel } from '../process/request/auxModelSlot'
import { getIrisSystemPrompt } from '../iris'
import { irisToolList, IRIS_URL } from '../process/mcp/irisclient'
import { irisSkillIndex } from './irisSkills'
import {
    buildIntroDialogue,
    clearIrisStore,
    irisBucketKey,
    irisRequestWindow,
    loadIrisBucket,
    saveIrisLines,
    IRIS_GENERAL_KEY,
    type IrisBucket,
    type IrisLine,
} from './irisDialogue'

/**
 * The open Iris conversation. The module outlives the host component: a conversation belongs to one bucket of the
 * store (the open character's, or the general one), and everything below keeps three promises.
 *
 * - A bucket key is written only after that key's own load settled `ready` in this session, and only from that
 *   key's own bucket object, so a late load can never write into, or show lines of, another bucket.
 * - A send, a continue and a reset run only while the displayed bucket is `ready` and is the open entry's bucket.
 * - One abort signal serves a run: the request, its tool loop and the interceptor suppression carry the same
 *   object, and a stop, a close, a bucket switch, a reset or a teardown aborts it. A late result is never applied.
 */

type ReadyBucket = Extract<IrisBucket, { status: 'ready' }>

type Binding = {
    /** The run's address of the open character's chat; null when the run can read none (a group, or no character). */
    subject: RunSubject | null
    characterName: string | null
    group: boolean
}

type Run = {
    controller: AbortController
    key: string
    bucket: ReadyBucket
    question: IrisLine
    binding: Binding
    afterCap: boolean
    loop: ToolLoopState | null
}

/** What the sheet and the novel view show. `lines` mirrors the ready bucket; it is never what is saved. */
export const irisSession = $state<{
    key: string | null
    status: 'loading' | 'ready' | 'failed'
    lines: IrisLine[]
    running: boolean
    capped: boolean
}>({ key: null, status: 'loading', lines: [], running: false, capped: false })

/** One load per key and open session; a bucket is `ready` or `failed`. */
const buckets = new Map<string, Promise<IrisBucket>>()
const settled = new Map<string, IrisBucket>()
const loads = new Set<Promise<unknown>>()
/** The save of each key, chained so one key's writes land in order; a link never rejects. */
const saveChain = new Map<string, Promise<void>>()
let run: Run | null = null
let cappedRun: Run | null = null
let saveFailureShown = false

function currentEntry(): character | groupChat | undefined {
    return DBState.db?.characters?.[selIdState.selId]
}

export function irisModelId(): string {
    return auxSlotModel(DBState.db.seperateModels, 'otherAx') || DBState.db.subModel
}

/** Whether the model Iris would use speaks a format the tool loop supports. */
export function irisModelUnsupported(): boolean {
    const format = getModelInfo(irisModelId()).format
    return !(
        format === LLMFormat.Anthropic
        || format === LLMFormat.OpenAICompatible
        || format === LLMFormat.VertexAIGemini
        || format === LLMFormat.GoogleCloud
    )
}

function refresh(key: string): void {
    const bucket = settled.get(key)
    if (irisSession.key === key && bucket?.status === 'ready') {
        irisSession.lines = bucket.lines.slice()
    }
}

function bucketOf(key: string): Promise<IrisBucket> {
    const cached = buckets.get(key)
    if (cached) {
        return cached
    }
    // A load waits for the key's pending save, so a reopened conversation reads what the last one wrote.
    const promise: Promise<IrisBucket> = (saveChain.get(key) ?? Promise.resolve())
        .then(() => loadIrisBucket(key))
        .then((bucket) => {
            if (buckets.get(key) === promise) {
                settled.set(key, bucket)
            }
            return bucket
        })
    buckets.set(key, promise)
    loads.add(promise)
    const done = () => { loads.delete(promise) }
    promise.then(done, done)
    return promise
}

/** Shows `key`'s bucket: loading at once, then the result of its own load, unless another key was shown meanwhile. */
async function showBucket(key: string): Promise<void> {
    irisSession.key = key
    irisSession.status = 'loading'
    irisSession.lines = []
    const promise = bucketOf(key)
    const bucket = await promise
    if (buckets.get(key) !== promise || irisSession.key !== key) {
        return
    }
    irisSession.status = bucket.status
    irisSession.lines = bucket.status === 'ready' ? bucket.lines.slice() : []
}

function reportSaveFailure(error: unknown): void {
    console.warn('Failed to save the Iris conversation.', error)
    if (!saveFailureShown) {
        saveFailureShown = true
        alertError(fillLang(language.iris.saveFailed, { error: error instanceof Error ? error.message : String(error) }))
    }
}

/** Queues a save of `key`'s ready bucket. The lines are copied now, so later edits never change what is written. */
function enqueueSave(key: string): void {
    const bucket = settled.get(key)
    if (bucket?.status !== 'ready') {
        return
    }
    const lines = bucket.lines.map((line) => ({ ...line }))
    const previous = saveChain.get(key) ?? Promise.resolve()
    saveChain.set(key, previous.then(() => saveIrisLines(key, lines)).catch(reportSaveFailure))
}

function dropCache(): void {
    buckets.clear()
    settled.clear()
    saveFailureShown = false
}

function resetView(): void {
    irisSession.key = null
    irisSession.status = 'loading'
    irisSession.lines = []
    irisSession.capped = false
    irisSession.running = false
}

function clearCapped(): void {
    cappedRun = null
    irisSession.capped = false
}

function endRun(finished: Run): void {
    if (run === finished) {
        run = null
        irisSession.running = false
    }
}

/** Removes the run's own question from its own bucket and saves that bucket. */
function dropQuestion(finished: Run): void {
    const at = finished.bucket.lines.indexOf(finished.question)
    if (at >= 0) {
        finished.bucket.lines.splice(at, 1)
        refresh(finished.key)
        enqueueSave(finished.key)
    }
}

function bindingOf(entry: character | groupChat | undefined): Binding {
    if (entry === undefined) {
        return { subject: null, characterName: null, group: false }
    }
    if (entry.type === 'group') {
        return { subject: null, characterName: null, group: true }
    }
    const chat = entry.chats?.[entry.chatPage]
    const origin = chat ? originOf(entry, chat) : null
    if (origin === null) {
        return { subject: null, characterName: null, group: false }
    }
    return { subject: createRunSubject(origin), characterName: entry.name, group: false }
}

/**
 * Follows the open entry. Called from the host's effect: when the entry's bucket differs from the shown one, the run
 * in flight is stopped (its question leaves its own bucket) and the new bucket is shown. A key whose cache was
 * dropped is loaded again.
 */
export function syncIrisEntry(): void {
    const key = irisBucketKey(currentEntry())
    if (key === irisSession.key && buckets.has(key)) {
        return
    }
    if (key !== irisSession.key) {
        stopIris()
        clearCapped()
    }
    void showBucket(key)
}

async function runRequest(current: Run): Promise<void> {
    const signal = current.controller.signal
    try {
        // A failed wait has already alerted.
        if (hasModuleStubs() && !(await ensureCurrentModulesOrAlert())) {
            if (!signal.aborted) {
                dropQuestion(current)
            }
            return
        }
        if (signal.aborted) {
            return
        }
        const withCharacter = current.binding.subject !== null
        const listed = await irisToolList(withCharacter)
        if (signal.aborted) {
            return
        }
        const tools = listed.map((tool) => ({ ...tool, mcpURL: IRIS_URL }))
        const loop = newToolLoop(signal)
        loop.advertised = new Set(tools.map((tool) => advertisedToolKey(tool.name, IRIS_URL)))
        current.loop = loop
        const system = await getIrisSystemPrompt({
            characterName: current.binding.characterName,
            group: current.binding.group,
            afterCap: current.afterCap,
            skills: irisSkillIndex(),
        })
        if (signal.aborted) {
            return
        }
        const result = await requestChatDataMain({
            formated: [{ role: 'system', content: system }, ...irisRequestWindow(current.bucket.lines)],
            bias: {},
            tools,
            toolLoop: loop,
            ...(current.binding.subject === null ? {} : { subject: current.binding.subject }),
            noMultiGen: true,
            useStreaming: false,
            extractJson: '',
            noJsonSchema: true,
            blockPlugins: true,
        }, 'otherAx', signal)
        if (signal.aborted || run !== current) {
            return
        }
        if (result.type === 'success') {
            current.bucket.lines.push({ speaker: 'Iris', text: result.result })
            refresh(current.key)
            enqueueSave(current.key)
        } else if (loop.capped) {
            cappedRun = current
            irisSession.capped = true
        } else {
            alertError(fillLang(language.errors.irisLlmFailed, { error: `${result.result}` }))
            dropQuestion(current)
        }
    } catch (error) {
        if (signal.aborted || run !== current) {
            return
        }
        alertError(fillLang(language.errors.irisLlmFailed, { error: error instanceof Error ? error.message : String(error) }))
        dropQuestion(current)
    } finally {
        endRun(current)
    }
}

/**
 * Sends the user's text. Everything the run is bound to (entry, bucket, chat, subject, signal) is captured in one
 * synchronous block before any await, so a selection change during the awaits cannot change what the run reads.
 */
export async function sendIris(text: string): Promise<void> {
    const trimmed = text.trim()
    if (trimmed === '' || run !== null || irisModelUnsupported()) {
        return
    }
    const entry = currentEntry()
    const key = irisBucketKey(entry)
    const bucket = settled.get(key)
    if (irisSession.status !== 'ready' || irisSession.key !== key || bucket?.status !== 'ready') {
        return
    }
    const controller = new AbortController()
    suppressInterceptorsFor(controller.signal)
    const question: IrisLine = { speaker: 'You', text: trimmed }
    const current: Run = { controller, key, bucket, question, binding: bindingOf(entry), afterCap: false, loop: null }
    run = current
    irisSession.running = true
    clearCapped()
    bucket.lines.push(question)
    refresh(key)
    enqueueSave(key)
    await runRequest(current)
}

/** Asks again after the tool-round limit: the same bucket, binding and question, with a fresh loop and signal. */
export async function continueIris(): Promise<void> {
    const previous = cappedRun
    if (previous === null || run !== null || irisSession.status !== 'ready' || irisSession.key !== previous.key
        || settled.get(previous.key) !== previous.bucket) {
        return
    }
    const controller = new AbortController()
    suppressInterceptorsFor(controller.signal)
    const current: Run = { ...previous, controller, afterCap: true, loop: null }
    run = current
    irisSession.running = true
    clearCapped()
    await runRequest(current)
}

/** Stops the run in flight and takes its question back out of the conversation. */
export function stopIris(): void {
    const current = run
    clearCapped()
    if (current === null) {
        return
    }
    current.controller.abort()
    endRun(current)
    dropQuestion(current)
}

/** Closes Iris: stops the run, hides it and drops the loaded buckets, so the next open reads the store again. */
export function closeIris(): void {
    stopIris()
    irisStore.open = false
    dropCache()
}

/** The host went away: no run, no loaded bucket and no shown conversation outlive it. */
export function teardownIris(): void {
    stopIris()
    dropCache()
    resetView()
}

/** Asks, then replaces only the open bucket with a fresh intro. */
export async function resetIris(): Promise<void> {
    const entry = currentEntry()
    const key = irisBucketKey(entry)
    if (irisSession.status !== 'ready' || irisSession.key !== key) {
        return
    }
    const text = key === IRIS_GENERAL_KEY
        ? language.iris.resetConfirmGeneral
        : fillLang(language.iris.resetConfirm, { name: entry?.name ?? '' })
    if (!await alertConfirm(text)) {
        return
    }
    const bucket = settled.get(key)
    if (irisSession.status !== 'ready' || irisSession.key !== key || bucket?.status !== 'ready') {
        return
    }
    stopIris()
    bucket.lines.splice(0, bucket.lines.length, ...buildIntroDialogue())
    refresh(key)
    enqueueSave(key)
}

/**
 * Deletes every Iris conversation, unreadable copies included. The run is stopped and the cache dropped first, so
 * nothing new is queued; every queued save and load settles before the store is cleared, so none lands after it.
 */
export async function deleteAllIrisConversations(): Promise<void> {
    if (!await alertConfirm(language.iris.deleteAllConfirm)) {
        return
    }
    const current = run
    if (current !== null) {
        current.controller.abort()
        endRun(current)
    }
    clearCapped()
    dropCache()
    await Promise.allSettled([...loads, ...saveChain.values()])
    let failed = false
    try {
        await clearIrisStore()
        saveChain.clear()
    } catch {
        failed = true
        alertError(language.iris.deleteAllFailed)
    }
    if (irisStore.open) {
        void showBucket(irisBucketKey(currentEntry()))
    } else if (!failed) {
        resetView()
    }
}
