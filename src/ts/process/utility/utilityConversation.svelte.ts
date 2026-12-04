import { language } from 'src/lang'
import { getModelInfo, LLMFormat } from '../../model/modellist'
import type { Database } from '../../storage/database.svelte'
import { getPageStorageMode } from '../../storage/pageStorageMode'
import { isAndroidTransport, isDesktopTransport } from '../../storage/tauriByteTransport'
import { DBState } from '../../stores.svelte'
import { requestChatDataMain, type requestDataResponse } from '../request/request'
import type { TaskPreset } from './taskPreset'
import { advertisedFor } from './advertisedFor'
import { noteActiveConversation } from '../mcp/serverChatGrants.svelte'
import { suppressInterceptorsFor } from '../request/interceptorSuppression'
import { fillLang } from 'src/lang/fill'
import { newToolLoop, TOOL_LOOP_MAX_CONSECUTIVE_ERRORS, type ToolLoopState, type ToolStep } from '../request/toolLoop'
import { assembleUtilityPrompt, type UtilityPromptTurn } from './utilityPrompt'
import { abortUtilityRun, startUtilityRun, type UtilityRun } from './utilityRuns.svelte'
import { buildWorkspaceInstructions, type WorkspaceInstructions } from './workspace/instructionSources'
import { hasWorkspace } from './workspace/workspaceModel.svelte'

/**
 * The single in-memory Utility conversation. It is lost on reload and is never written to the database. A send builds
 * its request from the preset and the turns alone and calls `requestChatDataMain` with a pinned model, so no chat,
 * character, persona, lorebook or trigger can reach the body. Calling `requestChatDataMain` directly skips the before and
 * after request hooks, and `blockPlugins` refuses plugin model providers. V3 body interceptors with the replacer grant
 * still see and can replace the body of a run without a workspace, but never of a run with one. Without a workspace, tools are not advertised
 * (`tools: []`) and the reply streams, but on the non-streaming Anthropic path a tool result can still be appended to
 * the body. A conversation that has picked a workspace advertises only the workspace tools, fixed before any workspace
 * text is read, and is not streamed. The workspace id lives in this state and is never read from a model's output.
 */

export type UtilityTurnState = 'streaming' | 'done' | 'stopped' | 'failed'

export interface UtilityTurn {
    role: 'user' | 'assistant'
    content: string
    /** Only an assistant turn has a state. */
    state?: UtilityTurnState
    /** The failure text of a failed assistant turn. */
    error?: string
    /** Set on a failed assistant turn that a tool-loop cap ended: the round budget or the consecutive-error cap. Continue is offered for it. */
    capped?: 'rounds' | 'errors'
}

export interface UtilityConversationState {
    turns: UtilityTurn[]
    /** The id of the live run, or null. */
    runId: string | null
    /** The name of the preset the last send found, for the message when it is gone. */
    presetName: string | null
    /** The one workspace this conversation picked, or null for none (no workspace tools, streamed). */
    workspaceId: string | null
    /** The tool steps of the current run, in call order. Emptied when a turn is sent and by New. */
    steps: ToolStep[]
    /** Which instruction files fed the current run (no text), or null when it has no workspace or has not read them yet. Cleared with steps. */
    instructions: InstructionSummary | null
}

/** The files a run's instructions came from: WorkspaceInstructions without the text itself. */
export type InstructionSummary = Omit<WorkspaceInstructions, 'text'>

const CONVERSATION_ID = 'utility'

export const utilityConversation: UtilityConversationState = $state({
    turns: [],
    runId: null,
    presetName: null,
    workspaceId: null,
    steps: [],
    instructions: null,
})

/**
 * The task preset the Utility screen has chosen. It lives here, not in the screen, so leaving and reopening the screen
 * keeps Send enabled. It is session-only (never saved) and survives New conversation.
 */
export const utilitySelection: { presetId: string } = $state({ presetId: '' })

/** The tool steps of the current (or last) turn's run; a reader outside this module goes through this accessor. */
export function getUtilitySteps(): readonly ToolStep[] {
    return utilityConversation.steps
}

/** The instruction sources of the current (or last) turn's run, or null. */
export function getUtilityInstructions(): InstructionSummary | null {
    return utilityConversation.instructions
}

/**
 * The workspace this conversation picked, or null. Every reader and writer outside this module goes through this pair, so
 * where the choice is stored can change in one place.
 */
export function getUtilityWorkspace(): string | null {
    return utilityConversation.workspaceId
}

/** Whether the choice can no longer change: the conversation has turns or a run is live. Only New unlocks it. */
export function isUtilityWorkspaceLocked(): boolean {
    return utilityConversation.turns.length > 0 || utilityConversation.runId !== null
}

/**
 * Picks the workspace (or none) of the conversation. A conversation keeps one choice: once it has turns, only New
 * changes it. Returns whether the choice was applied.
 */
export function setUtilityWorkspace(workspaceId: string | null): boolean {
    if (utilityConversation.workspaceId === workspaceId) {
        return true
    }
    if (isUtilityWorkspaceLocked()) {
        return false
    }
    utilityConversation.workspaceId = workspaceId
    return true
}

/** The formats a per-request temperature and the schema switch are honoured for. */
export const UTILITY_FORMATS: readonly number[] = [
    LLMFormat.OpenAICompatible,
    LLMFormat.Anthropic,
    LLMFormat.GoogleCloud,
    LLMFormat.VertexAIGemini,
]

/**
 * Whether this page may use Utility: the desktop or Android app, on a page whose profile is a writable store2
 * tree. Hosted web, Node and read-only pages are all refused, because a task preset is saved only by store2.
 */
export function utilityAvailable(): boolean {
    return (isDesktopTransport() || isAndroidTransport()) && getPageStorageMode().kind === 'store2'
}

/**
 * The reason `preset` cannot be sent, or null. The format is judged as the request will judge it: a reverse proxy
 * takes its format from the database setting, not from the model entry.
 */
export function utilityRefusal(preset: Pick<TaskPreset, 'model'>, db: Pick<Database, 'customAPIFormat' | 'useInstructPrompt'>): string | null {
    if (preset.model === '') {
        return language.utility.refusalNoModel
    }
    const info = getModelInfo(preset.model)
    if (preset.model.startsWith('pluginmodel:::') || info.format === LLMFormat.Plugin) {
        return language.utility.refusalPluginModel
    }
    const format = preset.model === 'reverse_proxy' ? db.customAPIFormat : info.format
    if (!UTILITY_FORMATS.includes(format)) {
        return language.utility.refusalFormat
    }
    if (preset.model === 'openrouter' && db.useInstructPrompt) {
        return language.utility.refusalOpenRouterInstruct
    }
    return null
}

function errorText(error: unknown): string {
    return error instanceof Error ? error.message : String(error)
}

function failedTurn(turn: UtilityTurn, message: string): void {
    turn.state = 'failed'
    turn.error = message
}

/** Reads the cumulative text of a streamed reply into `turn`; the first key of each chunk holds the whole text so far. */
async function readStream(stream: ReadableStream<Record<string, string>>, turn: UtilityTurn, signal: AbortSignal): Promise<void> {
    const reader = stream.getReader()
    const cancelReader = () => {
        void reader.cancel().catch(() => {})
    }
    signal.addEventListener('abort', cancelReader, { once: true })
    try {
        while (!signal.aborted) {
            let read: ReadableStreamReadResult<Record<string, string>>
            try {
                read = await reader.read()
            }
            catch (error) {
                if (signal.aborted) {
                    break
                }
                throw error
            }
            if (read.value) {
                const key = Object.keys(read.value)[0]
                turn.content = read.value[key] ?? ''
            }
            if (read.done) {
                break
            }
        }
    }
    finally {
        signal.removeEventListener('abort', cancelReader)
    }
}

/** Settles `turn` from the request's result. A stop wins over anything that arrives after it. */
async function settleTurn(result: requestDataResponse, turn: UtilityTurn, signal: AbortSignal): Promise<void> {
    if (result.type === 'streaming') {
        try {
            await readStream(result.result, turn, signal)
        }
        catch (error) {
            failedTurn(turn, errorText(error))
            return
        }
        turn.state = signal.aborted ? 'stopped' : 'done'
        return
    }
    if (signal.aborted) {
        turn.state = 'stopped'
        return
    }
    if (result.type === 'success') {
        turn.content = result.result
        turn.state = 'done'
        return
    }
    // A failure, or a multi-line result that a Utility request cannot produce.
    failedTurn(turn, result.type === 'fail' ? result.result : language.utility.failureUnsupportedReply)
}

/**
 * Sends `text` to the task preset `presetId`. A refusal or a failure is shown on the assistant turn, never raised and
 * never put in the shared alert store. Resolves when the run has ended.
 */
export async function sendUtility(presetId: string, text: string): Promise<void> {
    if (utilityConversation.runId !== null) {
        return
    }
    const workspaceId = getUtilityWorkspace()
    const db = DBState.db
    const found = db.taskPresets?.find((candidate) => candidate.id === presetId)
    // Copy the fields now: a later edit or deletion of the preset does not change this send.
    const preset = found ? {
        name: found.name,
        instructions: found.instructions,
        model: found.model,
        temperature: found.temperature,
        maxTokens: found.maxTokens,
    } : null

    const prior: UtilityPromptTurn[] = utilityConversation.turns
        .filter((turn) => turn.content !== '')
        .map((turn) => ({ role: turn.role, content: turn.content }))
    utilityConversation.steps = []
    utilityConversation.instructions = null
    utilityConversation.turns.push({ role: 'user', content: text })
    utilityConversation.turns.push({ role: 'assistant', content: '', state: 'streaming' })
    const turn = utilityConversation.turns[utilityConversation.turns.length - 1]

    if (!utilityAvailable()) {
        failedTurn(turn, language.utility.failureUnavailable)
        return
    }
    if (!preset) {
        failedTurn(turn, language.utility.failurePresetGone(utilityConversation.presetName ?? presetId))
        return
    }
    utilityConversation.presetName = preset.name
    const refusal = utilityRefusal(preset, db)
    if (refusal !== null) {
        failedTurn(turn, refusal)
        return
    }
    if (workspaceId !== null && !hasWorkspace(workspaceId)) {
        failedTurn(turn, language.utility.failureWorkspaceGone)
        return
    }
    const run: UtilityRun | null = startUtilityRun(CONVERSATION_ID)
    if (run === null) {
        failedTurn(turn, language.utility.failureRunInProgress)
        return
    }
    utilityConversation.runId = run.id

    try {
        // The tool set and the loop's workspace binding are fixed here, before any workspace text is read: instruction
        // text can neither add a tool nor change what the run may call.
        // Every run has a loop state with an `advertised` set, empty without a workspace, so the gate refuses a call to a
        // tool the run never offered.
        const { tools, advertised } = advertisedFor({ mode: 'utility', workspace: workspaceId === null ? null : { id: workspaceId } })
        const toolLoop: ToolLoopState = newToolLoop(run.signal)
        toolLoop.advertised = advertised
        if (workspaceId !== null) {
            toolLoop.workspace = { id: workspaceId }
            toolLoop.maxConsecutiveErrors = TOOL_LOOP_MAX_CONSECUTIVE_ERRORS
            // A step of a run that New replaced or a later turn superseded can no longer reach the list.
            toolLoop.onStep = (step) => {
                if (utilityConversation.runId === run.id) {
                    utilityConversation.steps.push(step)
                }
            }
            // Plugin body interceptors never see a request that offers workspace tools: file text and tool arguments
            // stay away from plugins. Registered only here, so a run without a workspace keeps its interceptors.
            suppressInterceptorsFor(run.signal)
        }
        let instructions = ''
        if (workspaceId !== null) {
            const built = await buildWorkspaceInstructions(workspaceId)
            instructions = built.text
            if (utilityConversation.runId === run.id) {
                utilityConversation.instructions = { truncated: built.truncated, damaged: built.damaged, agentsPaths: built.agentsPaths, skills: built.skills }
            }
        }
        const result = await requestChatDataMain({
            formated: assembleUtilityPrompt(preset, [...prior, { role: 'user', content: text }], instructions),
            bias: {},
            staticModel: preset.model,
            tools,
            toolLoop,
            noMultiGen: true,
            useStreaming: workspaceId === null,
            maxTokens: preset.maxTokens,
            temperatureOverride: preset.temperature,
            extractJson: '',
            noJsonSchema: true,
            blockPlugins: true,
            usagePurpose: 'utility',
        }, 'model', run.signal)
        await settleTurn(result, turn, run.signal)
        // The loop's own cap text names rounds, so a turn the error cap ended gets its own text.
        if (turn.state === 'failed' && toolLoop.capped === true) {
            if (toolLoop.errorCapped === true) {
                turn.error = fillLang(language.utility.errorCapped, { errors: TOOL_LOOP_MAX_CONSECUTIVE_ERRORS })
                turn.capped = 'errors'
            }
            else {
                turn.capped = 'rounds'
            }
        }
    }
    catch (error) {
        if (run.signal.aborted) {
            turn.state = 'stopped'
        }
        else {
            failedTurn(turn, errorText(error))
        }
    }
    finally {
        run.end()
        if (utilityConversation.runId === run.id) {
            utilityConversation.runId = null
        }
    }
}

/**
 * Continues a turn a tool-loop cap ended: only with no live run and a capped assistant turn last. The capped pair is
 * removed and the same user message is sent again, so earlier turns and the budget behave exactly as for a fresh send.
 */
export async function continueUtility(presetId: string): Promise<void> {
    if (utilityConversation.runId !== null) {
        return
    }
    const turns = utilityConversation.turns
    const last = turns[turns.length - 1]
    const asked = turns[turns.length - 2]
    if (last === undefined || last.role !== 'assistant' || last.capped === undefined || asked === undefined || asked.role !== 'user') {
        return
    }
    const text = asked.content
    turns.splice(turns.length - 2, 2)
    await sendUtility(presetId, text)
}

/** Stops the live run, keeping the text received so far. */
export function stopUtility(): void {
    if (utilityConversation.runId !== null) {
        abortUtilityRun(utilityConversation.runId)
    }
}

/**
 * Starts a new conversation. When the current one has turns, `confirmDiscard` must agree first; a live run is aborted
 * and its late text can no longer reach the new conversation. Resolves true when the conversation was cleared.
 */
export async function newUtilityConversation(confirmDiscard: () => Promise<boolean>): Promise<boolean> {
    if (utilityConversation.turns.length > 0 && !(await confirmDiscard())) {
        return false
    }
    stopUtility()
    utilityConversation.turns = []
    utilityConversation.runId = null
    utilityConversation.presetName = null
    utilityConversation.workspaceId = null
    utilityConversation.steps = []
    utilityConversation.instructions = null
    // A server allowed for the old conversation ends with it.
    noteActiveConversation(null)
    return true
}
