import { alertConfirm, alertError } from '../alert'
import { language } from 'src/lang'
import { fillLang } from 'src/lang/fill'
import { DBState, irisStore, selIdState } from '../stores.svelte'
import type { character, groupChat } from '../storage/database.svelte'
import { createRunSubject, originOf, type RunSubject } from '../process/chatOrigin'
import { requestChatDataMain } from '../process/request/request'
import { advertisedToolKey, newToolLoop, roundLimitOf, type ToolLoopState } from '../process/request/toolLoop'
import { readIrisCardLimit, readIrisToolRounds } from './irisLimits'
import { suppressInterceptorsFor } from '../process/request/interceptorSuppression'
import { ensureCurrentModulesOrAlert } from '../process/moduleEnsure'
import { hasModuleStubs } from '../process/moduleRefList'
import { getModelInfo, isResolvedModelId, LLMFormat } from '../model/modellist'
import { isPluginModel } from '../model/pluginModel'
import { auxSlotModel } from '../process/request/auxModelSlot'
import { collectStreamText } from '../process/request/streamText'
import { getIrisSystemPrompt } from '../iris'
import { irisToolList, IRIS_URL } from '../process/mcp/irisclient'
import { irisSkillIndex } from './irisSkills'
import { irisPersonaOf, type IrisPersona } from './irisPersona'
import { registerIrisProposalSink } from './irisProposalSink'
import { irisTargetFromSubject, registerIrisTarget, type IrisTarget } from './irisTarget'
import type { IrisAnyProposal } from './irisProposal'
import type { IrisApplyOutcome } from './irisApply'
import {
    buildIntroDialogue,
    clearIrisStore,
    irisBucketKey,
    irisRequestWindow,
    IRIS_NOTE_SPEAKER,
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
    /** What the run's tools act on: the same subject, as a target; null exactly when `subject` is. */
    target: IrisTarget | null
    characterName: string | null
    group: boolean
    /** The voice chosen when the run was sent; a Continue keeps it even if the setting changes meanwhile. */
    persona: IrisPersona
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
    /** An Apply is in flight; Send and Continue wait for it. */
    applying: boolean
    capped: boolean
    /** The round limit of the capped run, for the banner; null while nothing is capped. */
    capRounds: number | null
}>({ key: null, status: 'loading', lines: [], running: false, applying: false, capped: false, capRounds: null })

/**
 * A suggestion of Iris waiting for, or showing the outcome of, the user's decision. Cards live in memory only: they
 * are never stored, and every end of the conversation view drops them. `proposal` is the frozen object the tool
 * delivered, never copied or proxied, so the card shows exactly what Apply writes.
 */
export type IrisCard = {
    proposal: IrisAnyProposal
    state: 'pending' | 'applying' | 'applied' | 'refused'
    message: string
}

let cards = $state.raw<readonly IrisCard[]>([])

export function irisCardList(): readonly IrisCard[] {
    return cards
}

function cardOf(proposal: IrisAnyProposal, state: IrisCard['state'], message: string): IrisCard {
    return Object.freeze({ proposal, state, message })
}

function undecided(card: IrisCard): boolean {
    return card.state === 'pending' || card.state === 'applying'
}

function setCardState(id: string, state: IrisCard['state'], message: string): void {
    cards = cards.map((card) => card.proposal.id === id ? cardOf(card.proposal, state, message) : card)
}

/** Drops every card with no note: a card that ends without a tap leaves nothing in the conversation. */
function discardAllProposals(): void {
    if (cards.length > 0) {
        cards = []
    }
}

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

/**
 * Whether Iris cannot send to the model it would use. A plugin model is sendable without tools once its plugin is
 * registered, and cannot be sent while it is not; every other model must speak a format the tool loop supports.
 */
export function irisModelUnsupported(): boolean {
    const id = irisModelId()
    if (isPluginModel(id)) {
        return !isResolvedModelId(id)
    }
    const format = getModelInfo(id).format
    return !(
        format === LLMFormat.Anthropic
        || format === LLMFormat.OpenAICompatible
        || format === LLMFormat.VertexAIGemini
        || format === LLMFormat.GoogleCloud
    )
}

/** Whether the model Iris would use is answered by a plugin provider; such a run is sent without tools, and the notice says so. */
export function irisModelIsPlugin(): boolean {
    return isPluginModel(irisModelId())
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
        .then(() => loadIrisBucket(key, irisPersonaOf(DBState.db)))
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
        // The live setting at report time: the save has no run or bucket in scope to ask.
        const text = irisPersonaOf(DBState.db) === 'plain' ? language.iris.assistantSaveFailed : language.iris.saveFailed
        alertError(fillLang(text, { error: error instanceof Error ? error.message : String(error) }))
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
    irisSession.capRounds = null
    irisSession.running = false
}

function clearCapped(): void {
    cappedRun = null
    irisSession.capped = false
    irisSession.capRounds = null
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
    const persona = irisPersonaOf(DBState.db)
    if (entry === undefined) {
        return { subject: null, target: null, characterName: null, group: false, persona }
    }
    if (entry.type === 'group') {
        return { subject: null, target: null, characterName: null, group: true, persona }
    }
    const chat = entry.chats?.[entry.chatPage]
    const origin = chat ? originOf(entry, chat) : null
    if (origin === null) {
        return { subject: null, target: null, characterName: null, group: false, persona }
    }
    const subject = createRunSubject(origin)
    return { subject, target: irisTargetFromSubject(subject), characterName: entry.name, group: false, persona }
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

type ListedTool = Awaited<ReturnType<typeof irisToolList>>[number]

async function runRequest(current: Run): Promise<void> {
    const signal = current.controller.signal
    // Decided once, before any await, for the request being built: Send and Continue both read the model that is current now.
    const toolless = irisModelIsPlugin()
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
        // A plugin model gets a tool-free run: no listed tools, no tool loop, no proposal sink or target.
        let loop: ToolLoopState | null = null
        const tools: Array<ListedTool & { mcpURL: string }> = []
        if (!toolless) {
            const withCharacter = current.binding.subject !== null
            const listed = await irisToolList(withCharacter)
            if (signal.aborted) {
                return
            }
            tools.push(...listed.map((tool) => ({ ...tool, mcpURL: IRIS_URL })))
            const toolLoop = newToolLoop(signal)
            // Send and Continue each read the limits once, when their own loop starts.
            toolLoop.maxRounds = readIrisToolRounds(DBState.db)
            const cardLimit = readIrisCardLimit(DBState.db)
            toolLoop.advertised = new Set(tools.map((tool) => advertisedToolKey(tool.name, IRIS_URL)))
            registerIrisProposalSink(toolLoop, (proposal) => {
                if (signal.aborted || run !== current || irisSession.key !== current.key || cards.filter(undecided).length >= cardLimit) {
                    return false
                }
                cards = [...cards, cardOf(proposal, 'pending', '')]
                return true
            })
            registerIrisTarget(toolLoop, current.binding.target)
            current.loop = toolLoop
            loop = toolLoop
        }
        const system = await getIrisSystemPrompt({
            characterName: current.binding.characterName,
            group: current.binding.group,
            afterCap: toolless ? false : current.afterCap,
            skills: toolless ? [] : irisSkillIndex(),
            persona: current.binding.persona,
            ...(toolless ? { toolless: true } : {}),
        })
        if (signal.aborted) {
            return
        }
        const result = await requestChatDataMain({
            formated: [{ role: 'system', content: system }, ...irisRequestWindow(current.bucket.lines)],
            bias: {},
            tools,
            ...(loop === null ? {} : { toolLoop: loop }),
            ...(current.binding.subject === null ? {} : { subject: current.binding.subject }),
            noMultiGen: true,
            useStreaming: false,
            extractJson: '',
            noJsonSchema: true,
            // A tool-loop request must never reach a plugin provider that cannot run the loop; a tool-free one is meant to.
            blockPlugins: !toolless,
        }, 'otherAx', signal)
        if (signal.aborted || run !== current) {
            return
        }
        if (result.type === 'success' || result.type === 'streaming') {
            // A plugin provider may answer with a stream whatever `useStreaming` says; its last cumulative chunk is the reply.
            const text = result.type === 'streaming' ? (await collectStreamText(result.result, signal)) ?? '' : result.result
            if (signal.aborted || run !== current) {
                return
            }
            current.bucket.lines.push({ speaker: 'Iris', text })
            refresh(current.key)
            enqueueSave(current.key)
        } else if (loop !== null && loop.capped) {
            cappedRun = current
            irisSession.capRounds = roundLimitOf(loop)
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
    if (trimmed === '' || run !== null || irisSession.applying || irisModelUnsupported()) {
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
    cards = cards.filter(undecided)
    bucket.lines.push(question)
    refresh(key)
    enqueueSave(key)
    await runRequest(current)
}

/** Asks again after the tool-round limit: the same bucket, binding and question, with a fresh loop and signal. */
export async function continueIris(): Promise<void> {
    const previous = cappedRun
    if (previous === null || run !== null || irisSession.applying || irisSession.status !== 'ready' || irisSession.key !== previous.key
        || settled.get(previous.key) !== previous.bucket || irisModelUnsupported()) {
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
    discardAllProposals()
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

/** True while the close confirm is on screen, so a second Close or Escape asks nothing more. */
let closeAsking = false

/** Whether the close confirm is showing; Back reads it to count the confirm as handled. */
export function irisCloseAsking(): boolean {
    return closeAsking
}

/**
 * The user's own Close: cards still waiting for a decision are dropped by closing, so it asks first and leaves Iris
 * open on cancel. With nothing waiting it closes at once.
 */
export async function requestCloseIris(): Promise<void> {
    if (!cards.some(undecided)) {
        closeIris()
        return
    }
    if (closeAsking) {
        return
    }
    closeAsking = true
    try {
        const plain = irisPersonaOf(DBState.db) === 'plain'
        if (!await alertConfirm(plain ? language.iris.assistantCloseDiscardConfirm : language.iris.closeDiscardConfirm)) {
            return
        }
    } finally {
        closeAsking = false
    }
    closeIris()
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
    // Captured before the confirm: the intro is built in the voice that was shown when the user tapped reset.
    const persona = irisPersonaOf(DBState.db)
    const plain = persona === 'plain'
    const text = key === IRIS_GENERAL_KEY
        ? (plain ? language.iris.assistantResetConfirmGeneral : language.iris.resetConfirmGeneral)
        : fillLang(plain ? language.iris.assistantResetConfirm : language.iris.resetConfirm, { name: entry?.name ?? '' })
    if (!await alertConfirm(text)) {
        return
    }
    const bucket = settled.get(key)
    if (irisSession.status !== 'ready' || irisSession.key !== key || bucket?.status !== 'ready') {
        return
    }
    stopIris()
    bucket.lines.splice(0, bucket.lines.length, ...buildIntroDialogue(persona))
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
    discardAllProposals()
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

/** Appends a note line to `key`'s ready bucket and saves it, when that bucket is the one shown. */
function appendNote(key: string, text: string): void {
    const bucket = settled.get(key)
    if (irisSession.key !== key || irisSession.status !== 'ready' || bucket?.status !== 'ready') {
        return
    }
    bucket.lines.push({ speaker: IRIS_NOTE_SPEAKER, text })
    refresh(key)
    enqueueSave(key)
}

function fieldsOf(labels: readonly string[]): string {
    return labels.join(', ')
}

/** The card state and text of an outcome; `note` is the line the conversation keeps, or null for none. */
function settledCard(proposal: IrisAnyProposal, outcome: IrisApplyOutcome | null): { state: IrisCard['state'], message: string, note: string | null } | null {
    const name = proposal.characterName
    if (outcome === null || outcome.kind === 'failed') {
        const message = language.iris.proposalFailed
        return { state: 'refused', message, note: message }
    }
    switch (outcome.kind) {
        case 'discarded':
            return null
        case 'wrong-character': {
            const message = fillLang(language.iris.proposalWrongCharacter, { name })
            return { state: 'refused', message, note: message }
        }
        case 'stale': {
            const text = irisPersonaOf(DBState.db) === 'plain' ? language.iris.assistantProposalStale : language.iris.proposalStale
            const message = fillLang(text, { fields: fieldsOf(outcome.labels) })
            return { state: 'refused', message, note: message }
        }
        case 'partial': {
            const text = outcome.studioReachable ? language.iris.proposalPartial : language.iris.proposalPartialStudioOff
            const message = fillLang(text, { fields: fieldsOf(outcome.labels) })
            return { state: 'refused', message, note: message }
        }
        case 'applied': {
            const text = outcome.studioReachable ? language.iris.proposalApplied : language.iris.proposalAppliedStudioOff
            return {
                state: 'applied',
                message: outcome.banner === null ? text : `${text}\n${outcome.banner}`,
                note: fillLang(language.iris.noteApplied, { name, fields: fieldsOf(outcome.labels) }),
            }
        }
    }
}

/**
 * Applies the pending card `id` after the user's tap. The card is `applying` before the first await, so a second tap
 * does nothing; it is never left `applying` when this returns. The apply module is loaded only now.
 */
export async function applyIrisCard(id: string): Promise<void> {
    const card = cards.find((each) => each.proposal.id === id)
    if (card === undefined || card.state !== 'pending' || irisSession.running || irisSession.applying
        || irisSession.status !== 'ready' || irisSession.key !== card.proposal.key) {
        return
    }
    const proposal = card.proposal
    setCardState(id, 'applying', '')
    irisSession.applying = true
    const isLive = () => cards.some((each) => each.proposal.id === proposal.id && each.state === 'applying')
    let outcome: IrisApplyOutcome | null = null
    try {
        const { applyIrisProposal } = await import('./irisApply')
        outcome = await applyIrisProposal(proposal, isLive)
    } catch {
        outcome = null
    } finally {
        irisSession.applying = false
        const listed = cards.find((each) => each.proposal.id === proposal.id)
        if (listed !== undefined && listed.state === 'applying') {
            const settledAs = settledCard(proposal, outcome)
            if (settledAs === null) {
                cards = cards.filter((each) => each !== listed)
            } else {
                setCardState(id, settledAs.state, settledAs.message)
                if (settledAs.note !== null) {
                    appendNote(proposal.key, settledAs.note)
                }
            }
        }
    }
}

/**
 * The user's Discard. A pending card can be discarded only while no run is in flight; an `applying` card can always
 * be, which stops its apply before the first write. The only card end that leaves a note.
 */
export function discardIrisCard(id: string): void {
    const card = cards.find((each) => each.proposal.id === id)
    if (card === undefined) {
        return
    }
    if (card.state === 'pending' ? irisSession.running : card.state !== 'applying') {
        return
    }
    cards = cards.filter((each) => each !== card)
    appendNote(card.proposal.key, fillLang(language.iris.noteDiscarded, {
        name: card.proposal.characterName,
        fields: fieldsOf(card.proposal.changes.map((change) => change.label)),
    }))
}
