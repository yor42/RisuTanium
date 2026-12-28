import { language } from 'src/lang'
import { nativeRestoreRefusesStart } from 'src/ts/process/restoreSendRefusal'
import { getModelInfo, isResolvedModelId, LLMFormat } from '../../model/modellist'
import { isPluginModel } from '../../model/pluginModel'
import { collectStreamText } from '../request/streamText'
import type { Database } from '../../storage/database.svelte'
import { utilityAvailable } from './utilityAvailable'
import { typedThoughts } from './typedThoughts'
import { DBState, selIdState } from '../../stores.svelte'
import type { OpenAIChat } from '../index.svelte'
import { requestChatDataMain, type requestDataResponse } from '../request/request'
import type { UsageSinkEntry } from '../../usage/usageCapture'
import { parameterOverridesOf, thinkingOverridesOf, validateTaskPreset, type TaskPreset, type ThinkingOverrides } from './taskPreset'
import { effectiveProxyFormat, PINNABLE_FORMATS, pinOf, presetConnectionState, type ConnectionPin } from './presetConnection'
import type { LLMParameter } from '../request/shared'
import { looseReservedNames, type AdvertisedTool } from './advertisedFor'
import { builtinToolsEnabled } from './builtinToolsPref.svelte'
import { isOpenRouterInstruct, pureToolsAllowed, runsWithoutTools } from './pureToolsGate'
import { ownServerToolsEnabled } from './ownServerToolsPref.svelte'
import { applyTurnScope, buildTurnScope, streamingPolicy, streamsWithTools } from './turnScope'
import { assembleRunScope, resolveRunScopeFolders, type RunFolder } from './runScope'
import { heldUtilityPrompts } from './utilityPromptHost'
import { PARKING_PROMPTS } from './utilityParkedQuestions.svelte'
import { listWorkspaceServerTools, type ServerNotice } from './runServerTools'
import { listWorkspaceScriptTools } from './runScriptTools'
import { endRunServerClients } from '../mcp/runServerClients'
import { runInstructionToggles, runSkillCandidates } from './library/runSkills'
import { LOOSE_SCOPE, markLooseRun } from './library/looseRun'
import { looseToolsTicked, refreshLooseTools } from './library/looseTools.svelte'
import { noteActiveConversation } from '../mcp/serverChatGrants.svelte'
import { allowanceClasses, endAllowance } from '../mcp/toolAllowance.svelte'
import type { CapabilityClass } from '../mcp/toolCapability'
import { limitInterceptorsFor } from '../request/interceptorSuppression'
import { isTruncatedFinishReason, TOOL_ROUND_KEY } from '../request/finishReason'
import { raceAbort } from '../abortRace'
import { fillLang } from 'src/lang/fill'
import { capTextFor, newToolLoop, TOOL_LOOP_MAX_CONSECUTIVE_ERRORS, type ToolLoopFolder, type ToolLoopGrants, type ToolLoopState, type ToolStep } from '../request/toolLoop'
import { assembleCompactionPrompt, assembleUtilityPrompt, type LabelledTurn, type UtilityPromptTurn } from './utilityPrompt'
import { abortConversationRuns, abortUtilityRun, startUtilityRun, utilityRunLive, utilityRunUnwinding, type UtilityRun } from './utilityRuns.svelte'
import { createRunKeepAlive, type RunKeepAlive } from './runKeepAlive'
import { noteUtilityReplyEnd } from './utilityReplyEnd'
import { waitUnseen } from './utilityWaitingNotice'
import { beginRunActivity, countWaits, type ActivityHandle, type RunActivity } from './runActivity'
import { holdNeedsYou, releaseNeedsYou } from '../../android/needsYouNotice'
import { holdHiddenReplySave } from '../hiddenReplySaveGuard'
import { beginInFlight } from '../inFlightWork'
import { readUtilityLimits, type UtilityLimits } from './conversations/conversationLimits'
import { bindConfirmText } from './bindConfirm'
import { disarmConversationRuns } from './schedules/runCommands'
import {
    checkUserTurn, exemptFromCount, readAssistantBinding, readCompaction, readImportedFrom, readLastPrompt, readOnlyReason, readSideChatKey, RUNNABLE_MODES, sameSideChatKey, TURN_STATES, type Compaction, type Conversation, type ReadOnlyReason, type SideChatKey, type SideChatRead, type Step, type Turn,
} from './conversations/conversationModel'
import { conversationTitle } from './conversations/conversationTitle'
import { recordTargetOf } from './conversations/sideChat'
import { assistantAcceptsWork, findAssistant, type AssistantView } from './assistants/assistantModel'
import { canStartHybrid, sendPersonaOf } from './assistants/hybridPersona'
import { recallMemory, renderMemoryBlock, revalidate, storedRecallLimits, type RecalledItem } from './memory/memoryRecall'
import { itemCrossesPlace, ownerReadsMemory, type MemoryReader } from './memory/memorySources'
import {
    checkSummary, compactionTarget, COMPACT_NOW_MIN_TURNS, effectiveSummaryBytes, overWindow, shouldAutoCompact, summaryMaxTokens, uncoveredCount,
    type CompactionTarget,
} from './conversations/compaction'
import { getModelContextLimit } from '../../model/modelData/modelDataService.svelte'
import {
    appendUserTurn, bindConversationAssistant, canAddConversation, continueCapped, conversationBytes, createConversation, deleteAllConversations, deleteConversation, deleteOldest, tombstoneConversation,
    deletionCandidates, entryGuardTripped, findSideChat, getSavedConversation, isConversationTombstoned, newConversationRecord, nonExemptReadableCount, readableConversations, recordPresetOf, saveUnsavedWhole,
    settleAssistantTurn, storedAssistantTurn, storedStep, totalSavedBytes, writeChecklist, writeRecordField,
} from './conversations/conversationStore'
import { checklistPromptBlock, readChecklist, type ChecklistItem, type ChecklistState } from './conversations/checklist'
import { registerChecklistSink } from '../mcp/checklistSink'
import { registerAppDataRun, stillAllowed, type AppDataRunInput } from '../mcp/appdata/appDataRun'
import { readsEndedByPeer } from '../mcp/appdata/appDataPeerReads'
import { createIrisCardSink, type IrisCardSink } from '../../iris/irisCardSink'
import { registerIrisProposalSink } from '../../iris/irisProposalSink'
import { readIrisCardLimit, readIrisPendingCreateLimit, readIrisPendingDeleteLimit } from '../../iris/irisLimits'
import { IRIS_CARDS_KEY, IRIS_CREATE_TOOL, IRIS_DELETE_TOOL, irisCardsMember, pendingCount, pendingCountOf, readIrisCardShapes } from './conversations/irisCards'
import { appDataTargetOfEntry } from '../mcp/appdata/appDataTarget'
import { createAppDataAsker } from './appDataAsker'
import { appDataReadingEntry, appDataTargetOfChaId, clearAppDataReading, readingChaId, readingEpoch } from './appDataReading.svelte'
import { createReminderSink, registerReminderSink, type ReminderSink } from '../mcp/reminderSink'
import { REMINDER_CARDS_KEY, reminderCardsMember, type ReminderCard } from './conversations/reminderCards'
import { readUsedMemory, USED_MEMORY_KEY, usedMemoryMember, withoutUsedMemory, type UsedMemoryMember } from './conversations/usedMemory'
import { reminderNotes } from './conversations/reminderNote'
import type { RemindCanNotify } from './schedules/remindDue'
import { registerDelegateSink, type PresetRequestRest } from '../mcp/delegateSink'
import { subTasksEnabled } from './subTasksPref.svelte'
import { readToolRounds } from './toolRounds'
import { effectiveAutoApprove, runAutoApprove } from '../mcp/autoApprove.svelte'
import {
    addUsage, capJson, capLimit, capReached, capTokens, continueCap, editCap, emptyUsage, hasEstimate, isEmptyUsage, readCap, readUsage, usageCost, usageJson, usedTokens,
    type CapField, type ConversationUsage, type UsageCost,
} from './conversations/conversationUsage'
import { resolvePrice } from '../../usage/usageView'
import { buildWorkspaceInstructions, librarySkillIndex, type WorkspaceInstructions } from './workspace/instructionSources'
import { hasWorkspace, listWorkspaces } from './workspace/workspaceModel.svelte'
import { consentLabelText } from '../mcp/consentLabel'
import { getWorkspacePolicyView } from './workspace/workspacePolicy'
import {
    beforeSendAuditKey, evaluateBeforeSend, fitHookContextItems, hookContextAt, hookSystemBlock, type BeforeSendDecision, type HookContextItem,
} from './workspace/hookEngine'
import { appendAudit } from '../mcp/toolAudit'
import { randomUuid } from '../../util/randomUuid'
import { isSaveLoopParked, isSaveLoopStopped } from '../../storage/store2/saveLoop'
import {
    closeFolderRun, folderGrantRunCount, folderGrantRunEnded, folderGrantRunStarted, grantAlias, grantRunEntries, grantsAvailable, listFolderGrants, openFolderRun, OPEN_GRANTS_MAX, setFolderGrantRunProbe,
    type GrantSubject,
} from '../mcp/folder/folderGrants'

export { resolveRunFolder, type RunFolder } from './runScope'

// A subject has a run in progress while at least one counted send of this module is live (MC-13512). Registered once, at load.
setFolderGrantRunProbe((subject) => folderGrantRunCount(subject) > 0)

/**
 * Why a run holds no assistant folder grants, or null when it may. A tool-free run (a plugin model or a text-only model
 * type, named `plugin-model`) resolves no folder and is offered no tools, so that reason holds whatever the folder state; a workspace with a consented folder (`workspaceFolder`, present or missing)
 * keeps the folder's own tools instead.
 */
export function grantsPausedFor(input: { workspaceFolder: boolean, toolFree: boolean }): null | 'workspace' | 'plugin-model' {
    if (input.toolFree) {
        return 'plugin-model'
    }
    return input.workspaceFolder ? 'workspace' : null
}

/** The grant refusals already told in this page's life, per chat and folder and reason, so a send repeats none. */
const toldGrantRefusals = new Set<string>()

/**
 * Opens the run that holds the subject's live grants: the newest non-Once ones, at most `OPEN_GRANTS_MAX`. `held.run` is set
 * right after the open's await, before anything else can return or throw, so the caller's `finally` always closes the run. A
 * page that cannot use grants, or a subject with none, answers nothing and no notice. A grant the native side refused gets
 * one named notice per chat; a failure of the list or the whole open gets one generic notice and the run goes on without grants.
 */
async function openRunGrants(subject: GrantSubject, conversationId: string, held: { run: string | null }): Promise<{ grants: ToolLoopGrants | null, notices: ServerNotice[], told: string[] }> {
    const notices: ServerNotice[] = []
    const told: string[] = []
    const generic = (): { grants: null, notices: ServerNotice[], told: string[] } => ({ grants: null, notices: [{ key: 'grant-folders-unavailable', text: language.utility.grantFoldersUnavailableNotice }], told: [] })
    const listed = await listFolderGrants()
    if (listed.ok === false) {
        return listed.code === 'folder-unsupported' ? { grants: null, notices, told } : generic()
    }
    const views = listed.grants
        .filter((view) => view.subject.kind === subject.kind && view.subject.id === subject.id && view.duration !== 'once')
        .sort((a, b) => b.at - a.at)
        .slice(0, OPEN_GRANTS_MAX)
    if (views.length === 0) {
        return { grants: null, notices, told }
    }
    const opened = await openFolderRun(subject, views.map((view) => view.id))
    if (opened.ok === false) {
        return opened.code === 'folder-unsupported' ? { grants: null, notices, told } : generic()
    }
    held.run = opened.run
    for (const refused of opened.refused) {
        const view = views.find((candidate) => candidate.id === refused.grant)
        if (view === undefined) {
            continue
        }
        const toldKey = JSON.stringify([conversationId, refused.grant, refused.code])
        if (toldGrantRefusals.has(toldKey)) {
            continue
        }
        told.push(toldKey)
        const name = grantAlias(view)
        const text = refused.code === 'root-missing' ? language.utility.grantFolderMissingNotice(name)
            : refused.code === 'identity-changed' ? language.utility.grantFolderReplacedNotice(name)
                : language.utility.grantFolderFailedNotice(name)
        notices.push({ key: `grant-folder-${refused.grant}-${refused.code}`, text })
    }
    const entries = await grantRunEntries(subject, opened.handles, views)
    return { grants: entries.length > 0 ? { run: opened.run, entries } : null, notices, told }
}

/**
 * The open Utility conversation. Its turns are shown from this in-memory state; a conversation that is saved is also kept
 * in `DBState.db.utilityConversations`, and every change to that copy goes through the conversation writer
 * (`conversations/conversationStore.ts`). A conversation that runs unsaved is lost on reload. A send builds
 * its request from the preset and the turns alone and calls `requestChatDataMain` with a pinned model, so no chat,
 * character, persona, lorebook or trigger can reach the body. Calling `requestChatDataMain` directly skips the before and
 * after request hooks. A plugin model provider is accepted but its run is tool-free: no workspace, server, folder, built-in or
 * app-data tool is advertised or registered, and a notice says so when the run would otherwise have had them. V3 body interceptors with the replacer grant
 * still see and can replace the body of an unbound Utility run without a workspace while nothing is ticked in the user's list of skills and servers for such chats (`looseTools`). The requests of a run with a workspace, of a run bound to an assistant and of a Hybrid run
 * reach only the interceptors of plugins the user allowed (`limitInterceptorsFor`), and so do those of a run with something ticked there. Without a workspace, the skills and servers of that list
 * are advertised beside the pure built-in tools, which are advertised only when the device switch is on and the model's format carries tools (`pureToolsAllowed`);
 * otherwise `tools` is `[]`. A run that advertises any tool is not streamed, and a run that advertises none streams.
 * A conversation that has picked a workspace advertises only the workspace tools, fixed before any workspace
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
    /** Set on a stored assistant turn whose saved copy was shortened to fit its size bounds. */
    truncated?: boolean
}

/**
 * Whether this page can show a reminder notification, read from the platform probes once they have loaded. The probes load after
 * this module (they reach the window and the native plugins), so a page without them, or a send before they arrive, reads as unable:
 * the reminder tool is then not offered and a confirmed card reads listed only. A context with no window (the Node server, Node tests)
 * never starts the load: the probes read the window as they load, and the rejected load would surface in whatever is running then.
 */
let probeCanNotify: () => RemindCanNotify = () => ({ ok: false, reason: 'host' })
/** Whether the server that sends reminders would reach a device, which needs no notification of this page. */
let probeServerReaches: () => boolean = () => false
if (typeof window !== 'undefined') {
    void import('./schedules/pageCanNotify').then((probes) => { probeCanNotify = probes.canNotify }).catch(() => {})
    void import('./schedules/remindServerSync').then((sync) => { probeServerReaches = sync.serverReaches }).catch(() => {})
}
function canNotify(): RemindCanNotify {
    const page = probeCanNotify()
    return page.ok || !probeServerReaches() ? page : { ok: true }
}

/** The stored identity of one shown turn, parallel to `turns`: its id and time, and the step log of an assistant turn. */
export interface UtilityTurnMeta {
    id: string
    at: number
    steps?: Step[]
    /** The cards of a turn whose settle was refused, so the next request can still say what was proposed. */
    reminderCards?: ReminderCard[]
    /** The memory the reply used: first as built for the request, then as the store holds it after a settle or a save of the whole conversation. */
    usedMemory?: UsedMemoryMember
}

/** Why the open conversation cannot be continued: a reading tier of its record, its workspace is gone, or its assistant is gone or unreadable. */
export type UtilityReadOnly = ReadOnlyReason | 'workspace' | 'assistant'

/**
 * The modes of the shared Utility engine. Only a mode in `RUNNABLE_MODES` is ever held by the open state, and
 * `RUNNABLE_MODES` must stay a subset of this type.
 */
export type UtilityMode = 'utility' | 'hybrid'

export interface UtilityConversationState {
    /**
     * The mode of the open conversation. Holds only a mode in `RUNNABLE_MODES`; written only by this module
     * (`setUtilityMode`, `enterUtilityMode`, `openUtilityConversation`); a test may set it directly as the seam. A reader
     * outside this module uses `getUtilityMode()`.
     */
    mode: UtilityMode
    turns: UtilityTurn[]
    /** The id of the live run, or null. */
    runId: string | null
    /** The open waits and tool calls of the current send, or null. Transient: runtime only, never persisted; written only through runActivity and the places that clear `runId`. */
    activity: RunActivity | null
    /** The name of the preset the last send found, for the message when it is gone. */
    presetName: string | null
    /** The one workspace this conversation picked, or null for none (no workspace tools, streamed). */
    workspaceId: string | null
    /**
     * The assistant this conversation is bound to, in either mode, or null. Locked with the workspace (`isUtilityWorkspaceLocked`); a
     * saved record carries it from its first send and never changes it. A side chat is fixed for its whole life.
     */
    assistantId: string | null
    /**
     * The side-chat key of the open conversation: none, a key, or a key member this build cannot read (still a side chat).
     * A side chat is fixed for its whole life: only New, an open of another conversation or a non-side-chat entry leaves it.
     * Changes only together with conversationId.
     */
    sideChat: SideChatRead
    /**
     * True when the user cleared the reading of the open character side chat: its sends then carry no app-data target.
     * Memory only, never in a record; false after every change of `conversationId`; written only by
     * `setSideChatTargetCleared` and those resets (a test may set it directly as the seam).
     */
    sideChatTargetCleared: boolean
    /** The tool steps of the current run, in call order. Emptied when a turn is sent and by New. */
    steps: ToolStep[]
    /** Which instruction files fed the current run (no text), or null when it has no workspace or has not read them yet. Cleared with steps. */
    instructions: InstructionSummary | null
    /** What the workspace-server listing of the current run could not offer (a text per server problem). Cleared with steps; a screen shows it. */
    serverNotices: ServerNotice[]
    /** The id of the open conversation, saved or not. A new one is made by New. */
    conversationId: string
    /** When the open conversation was started. */
    createdAt: number
    /** The stored id and time of each turn, in the order of `turns`. */
    turnMeta: UtilityTurnMeta[]
    /** Why the open conversation is read-only, or null when it can be continued. */
    readOnly: UtilityReadOnly | null
    /** True while a send is being checked (it may wait on the delete-oldest question), before its run starts. */
    preparing: boolean
    /** What the open conversation has used so far, by model. */
    usage: ConversationUsage
    /** The open conversation's token cap and the allowance a Continue or an edit set. */
    cap: CapField
    /**
     * The open conversation's checklist as shown: a display cache of the stored value, and the holder of an unsaved
     * conversation's list. `unreadable` marks a stored value this build cannot read (never written over).
     */
    checklist: ChecklistState
    /** The compaction of the open conversation, saved or not. The shown and stored turns are never changed by it; only what is sent is. */
    compaction: Compaction | null
    /** The size of the last main request's prompt, reported or estimated, or null when unknown (also after a compaction). */
    lastPrompt: LastPrompt | null
    /** What the last send or Compact now did about compaction. Transient: never persisted, cleared by each send, New and open. */
    compactionNote: CompactionNote | null
    /** True when the last send's prompt was still over the model's window after any compaction. Transient, like `compactionNote`. */
    promptTooLong: boolean
    /** True while a summary request is in flight. */
    compacting: boolean
}

export interface LastPrompt {
    tokens: number
    source: 'reported' | 'estimate'
}

export type CompactionNote = 'compacted' | 'failed'

/** The files a run's instructions came from: WorkspaceInstructions without the text itself. */
export type InstructionSummary = Omit<WorkspaceInstructions, 'text'> & {
    /** The labels of the workspace context rules that joined the current run's prompt; set only when there are any, memory only. */
    hookLabels?: string[]
}

export const utilityConversation: UtilityConversationState = $state({
    mode: 'utility',
    turns: [],
    runId: null,
    activity: null,
    presetName: null,
    workspaceId: null,
    assistantId: null,
    sideChat: { kind: 'none' },
    sideChatTargetCleared: false,
    steps: [],
    instructions: null,
    serverNotices: [],
    conversationId: randomUuid(),
    createdAt: Date.now(),
    turnMeta: [],
    readOnly: null,
    preparing: false,
    usage: emptyUsage(),
    cap: {},
    checklist: { items: [] },
    compaction: null,
    lastPrompt: null,
    compactionNote: null,
    promptTooLong: false,
    compacting: false,
})

/**
 * The task preset the Utility screen has chosen. It lives here, not in the screen, so leaving and reopening the screen
 * keeps Send enabled. It is never saved and survives New conversation; `restoreUtilitySelection` refills it after a restart.
 */
export const utilitySelection: { presetId: string } = $state({ presetId: '' })

/**
 * Fills an empty choice from the task preset the most recently updated saved conversation was run with, when that preset
 * still exists. The choice itself is never saved, so after an app restart this is what keeps the last preset in the
 * picker. A choice already made is left alone.
 */
export function restoreUtilitySelection(): void {
    if (utilitySelection.presetId !== '') {
        return
    }
    const presets = DBState.db.taskPresets ?? []
    let newest: Conversation | undefined
    for (const conversation of readableConversations()) {
        const recorded = conversation.record.preset
        if (recorded === null || typeof recorded.id !== 'string' || !presets.some((preset) => preset.id === recorded.id)) {
            continue
        }
        if (newest === undefined || conversation.record.updatedAt > newest.record.updatedAt) {
            newest = conversation
        }
    }
    if (newest?.record.preset) {
        utilitySelection.presetId = newest.record.preset.id
    }
}

/**
 * The skill `/skill` pinned for the next run: the label `read_skill` resolves, or null. Module state only: never saved and
 * never part of the conversation format. The next run consumes it; New, opening another conversation, deleting the open
 * one and changing the workspace clear it.
 */
const utilityPin: { skill: string | null } = $state({ skill: null })

/** The label of the pinned skill, or null. */
export function getUtilityPinnedSkill(): string | null {
    return utilityPin.skill
}

/** Pins a skill (by its enabled label) for the next run. Whether it can be read is decided when the run reads it. */
export function pinUtilitySkill(label: string): boolean {
    if (label === '') {
        return false
    }
    utilityPin.skill = label
    return true
}

/** Removes the pin without running. */
export function clearUtilityPin(): void {
    utilityPin.skill = null
}

/**
 * The text of the pinned skill with the "skill read" notice, or null when it cannot be read now. The read goes through
 * `readSkillTool`, which resolves the name against the workspace's enabled skills at this moment, so a skill switched off
 * after it was pinned is refused. Loaded on first use: only a run with a pin needs the workspace client.
 */
async function readPinnedSkill(workspaceId: string, label: string): Promise<string | null> {
    const { readSkillTool } = await import('../mcp/workspaceclient')
    const result = await readSkillTool(workspaceId, { name: label })
    if ('error' in result || typeof result.text !== 'string') {
        return null
    }
    const name = typeof result.name === 'string' ? result.name : label
    return `${fillLang(language.utility.slash.skillReadNotice, { name })}\n\n${result.text}`
}

/** The tool steps of the current (or last) turn's run; a reader outside this module goes through this accessor. */
export function getUtilitySteps(): readonly ToolStep[] {
    return utilityConversation.steps
}

/**
 * The loop state of the live run, held beside the open conversation so the "allowed for this reply" chip can read and end
 * that run's allowance. A plain module variable, never inside `utilityConversation` or any `$state`: Svelte would proxy the
 * object and the allowance, keyed by the raw object, would then be missed. It is never exported. Utility and Hybrid runs
 * both bind `toolLoop.workspace` through this owner, and the chip shows for either run.
 */
let heldRun: { runId: string, state: ToolLoopState } | null = null

/**
 * The context an after-reply or run-end rule queued for the next send of the same open conversation. Module memory only:
 * never persisted or exported, taken by exactly one main request, and dropped when the conversation is left or opened.
 */
let queuedHookContext: { key: string, items: HookContextItem[] } | null = null

/** Adds items to the queue of one conversation key, keeping the queued total within the context cap. */
function queueHookContext(key: string, items: readonly HookContextItem[]): void {
    if (items.length === 0) {
        return
    }
    const existing = queuedHookContext !== null && queuedHookContext.key === key ? queuedHookContext.items : []
    queuedHookContext = { key, items: fitHookContextItems([...existing, ...items]) }
}

/** Ends the allowance of the held run at once (New, open another, delete) so the chip goes without waiting for the run to unwind. */
function endHeldAllowance(): void {
    if (heldRun !== null) {
        endAllowance(heldRun.state)
    }
}

/** The classes the live run of the open conversation holds an allowance for; empty with no live run. Tracks every grant, end and revoke. */
export function getUtilityAllowance(): readonly CapabilityClass[] {
    const held = heldRun
    return allowanceClasses(held !== null && held.runId === utilityConversation.runId ? held.state : null)
}

/** Ends the live run's allowance ("End" on the chip); the next write asks again. */
export function endUtilityAllowance(): void {
    const held = heldRun
    if (held !== null && held.runId === utilityConversation.runId) {
        endAllowance(held.state)
    }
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

/**
 * Whether the choice can no longer change: the conversation has turns, a send is being checked, a run is live, or it is a
 * side chat (fixed for its whole life). Only New, or an entry that leaves a side chat through New, unlocks it.
 */
export function isUtilityWorkspaceLocked(): boolean {
    return utilityConversation.turns.length > 0 || utilityConversation.runId !== null || utilityConversation.preparing || utilityConversation.sideChat.kind !== 'none'
}

/** The side-chat state of the open conversation, as a copy. */
export function getUtilitySideChat(): SideChatRead {
    const current = utilityConversation.sideChat
    return copySideChatRead(current)
}

/**
 * Sets or lifts the clear of the open character side chat's reading, and says whether it wrote. It refuses (false, no
 * write) unless the open conversation is a character side chat with no send preparing and no run live, so no tap can change
 * the flag between a Send and its read of it.
 */
export function setSideChatTargetCleared(cleared: boolean): boolean {
    const open = utilityConversation.sideChat
    if (open.kind !== 'key' || open.key.k !== 'character' || utilityConversation.preparing || utilityConversation.runId !== null) {
        return false
    }
    utilityConversation.sideChatTargetCleared = cleared
    return true
}

function copySideChatRead(read: SideChatRead): SideChatRead {
    if (read.kind === 'key') {
        return { kind: 'key', key: copySideChatKey(read.key) }
    }
    return read.kind === 'unreadable' ? { kind: 'unreadable' } : { kind: 'none' }
}

function copySideChatKey(key: SideChatKey): SideChatKey {
    return key.k === 'general' ? { k: 'general' } : { k: key.k, id: key.id }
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
    utilityPin.skill = null
    return true
}

/** The assistant the open conversation is bound to, or null. */
export function getUtilityAssistant(): string | null {
    return utilityConversation.assistantId
}

/**
 * Binds the open, still unlocked conversation, in either mode, to the readable assistant `assistantId`, or unbinds it with null. The
 * binding locks with the workspace choice; only New unlocks it. Returns whether the choice is now `assistantId`.
 */
export function setUtilityAssistant(assistantId: string | null): boolean {
    if (utilityConversation.assistantId === assistantId) {
        return true
    }
    if (isUtilityWorkspaceLocked()) {
        return false
    }
    if (assistantId !== null && !assistantAcceptsWork(assistantId)) {
        return false
    }
    utilityConversation.assistantId = assistantId
    return true
}

/**
 * Stops the open run when it is bound to `assistantId`. Used by an assistant's deletion; it leaves the conversation usable
 * and never sets `readOnly`, which is recomputed from the binding once the record is gone.
 */
export function stopAssistantRun(assistantId: string): void {
    if (utilityConversation.assistantId === assistantId) {
        stopUtility()
    }
}

/**
 * Re-derives the open conversation's assistant tier after the assistant `assistantId` was removed: a bound conversation
 * whose assistant no longer resolves becomes read-only 'assistant'. A conversation with another reason is left as it is.
 */
export function refreshAssistantTier(assistantId: string): void {
    if (utilityConversation.assistantId !== assistantId) {
        return
    }
    if (utilityConversation.readOnly === null && findAssistant(assistantId) === undefined) {
        utilityConversation.readOnly = 'assistant'
    }
    else if (utilityConversation.readOnly === 'assistant' && assistantAcceptsWork(assistantId)) {
        // A delete that failed leaves the assistant in place, so a tier set while it ran no longer applies.
        utilityConversation.readOnly = null
    }
}

/** The mode of the open conversation; a reader outside this module goes through this accessor. */
export function getUtilityMode(): UtilityMode {
    return utilityConversation.mode
}

/**
 * Sets the mode of the open conversation. A mode outside `RUNNABLE_MODES` is refused, and so is any change while the
 * conversation is locked (it has turns, or a send is being checked or a run is live). Setting the current mode is true.
 * Returns whether the open mode is now `mode`. A binding to an assistant survives the change, except that a switch to
 * Hybrid drops it when the assistant cannot start Hybrid (`canStartHybrid`); the preset selection is left as it is.
 */
export function setUtilityMode(mode: string): boolean {
    if (!RUNNABLE_MODES.includes(mode)) {
        return false
    }
    if (utilityConversation.mode === mode) {
        return true
    }
    if (isUtilityWorkspaceLocked()) {
        return false
    }
    // Sound while RUNNABLE_MODES is a subset of UtilityMode.
    utilityConversation.mode = mode as UtilityMode
    if (mode === 'hybrid' && utilityConversation.assistantId !== null && !canStartHybrid(utilityConversation.assistantId)) {
        utilityConversation.assistantId = null
    }
    return true
}

/** The formats a per-request temperature and the schema switch are honoured for. */
export const UTILITY_FORMATS: readonly number[] = [
    LLMFormat.OpenAICompatible,
    LLMFormat.Anthropic,
    LLMFormat.GoogleCloud,
    LLMFormat.VertexAIGemini,
    LLMFormat.NanoGPT,
    LLMFormat.Ollama,
    LLMFormat.Mistral,
    LLMFormat.OpenAIResponseAPI,
    LLMFormat.AWSBedrockClaude,
    LLMFormat.Cohere,
    LLMFormat.Kobold,
    LLMFormat.Ooba,
]

// The check lives in a leaf so the built-in Iris seed can ask it without loading the conversation engine.
export { utilityAvailable }

/**
 * The reason `preset` cannot be sent, or null. The format is judged as the request will judge it: a reverse proxy
 * takes its format from the database setting, not from the model entry.
 */
export function utilityRefusal(preset: Pick<TaskPreset, 'model'>, db: Pick<Database, 'customAPIFormat'>, pin: ConnectionPin | null = null): string | null {
    if (preset.model === '') {
        return language.utility.refusalNoModel
    }
    if (isPluginModel(preset.model)) {
        return isResolvedModelId(preset.model) ? null : language.pluginProviderNotFound
    }
    const info = getModelInfo(preset.model)
    const format = preset.model === 'reverse_proxy' ? effectiveProxyFormat(pin, db) : info.format
    if (format === undefined || !UTILITY_FORMATS.includes(format)) {
        return language.utility.refusalFormat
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

/** The longest a stopped reply waits for its stream to finish cancelling. */
const STOP_CANCEL_WAIT_MS = 1000

/**
 * Reads the cumulative text of a streamed reply into `turn`; the first key of each chunk holds the whole text so far. A
 * chunk's tool round mark goes to the run's activity. After a Stop the line below the text ends at once, and the read
 * returns when the stream has cancelled, so that a tool step it still reports is stored with the reply.
 */
async function readStream(stream: ReadableStream<Record<string, string>>, turn: UtilityTurn, signal: AbortSignal, activity: ActivityHandle): Promise<void> {
    const reader = stream.getReader()
    let cancelling: Promise<void> | null = null
    const cancelReader = () => {
        activity.end()
        // A stream that has already failed rejects its cancel: the reply still ends as stopped.
        cancelling ??= reader.cancel().catch(() => {})
    }
    signal.addEventListener('abort', cancelReader, { once: true })
    try {
        // A signal that has already fired never calls the listener.
        if (signal.aborted) {
            cancelReader()
        }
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
                activity.round(TOOL_ROUND_KEY in read.value)
            }
            if (read.done) {
                break
            }
        }
    }
    finally {
        signal.removeEventListener('abort', cancelReader)
        if (cancelling !== null) {
            await raceAbort(null, cancelling, { label: 'The stopped reply did not finish cancelling.', timeoutMs: STOP_CANCEL_WAIT_MS })
        }
    }
}

/** Settles `turn` from the request's result. A stop wins over anything that arrives after it. */
async function settleTurn(result: requestDataResponse, turn: UtilityTurn, signal: AbortSignal, activity: ActivityHandle): Promise<void> {
    if (result.type === 'streaming') {
        try {
            await readStream(result.result, turn, signal, activity)
        }
        catch (error) {
            failedTurn(turn, errorText(error))
            return
        }
        turn.state = signal.aborted ? 'stopped' : 'done'
        return
    }
    // A failed or stopped reply keeps the text it had written when a tool round was charged.
    if (result.type === 'fail' && result.keptText) {
        turn.content = result.keptText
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

export type SendRefusal =
    | 'busy' | 'empty' | 'turn-over-limit' | 'turn-over-ceiling' | 'workspace-gone' | 'preset-gone'
    | 'conversation-full' | 'entry-full' | 'storage-full' | 'read-only' | 'stale' | 'model-refused' | 'cap-stopped'
    | 'hook-blocked' | 'hooks-unreadable' | 'page-parked' | 'saving-stopped' | 'preset-damaged' | 'pin-missing' | 'pin-mismatch'

/**
 * How a send ended. A refusal at send steps 1 to 5 (and a refused total prompt on a saved conversation) creates no record
 * and no turn and leaves the typed input to the caller. `saved` is whether the exchange is kept in the saved list; when it
 * is false the conversation runs unsaved and the caller shows the not-saved note, with `notice` naming why.
 */
export type SendResult =
    | { status: 'sent', saved: boolean, notice?: UnsavedNotice }
    | { status: 'refused', reason: SendRefusal, message: string, /** The preset a "Fix in manager" button opens; set by the preset-damaged and pin refusals. */ fixPresetId?: string }

export type UnsavedNotice = 'declined' | 'too-many-pages' | 'entry-full' | 'storage-full'

/** What a delete-oldest prompt shows: the oldest conversation, how many would go, and which limit asked. */
export interface DeleteOldestPrompt {
    reason: 'count' | 'total'
    title: string
    updatedAt: number
    /** How many conversations go, the oldest first (more than one after a limit was lowered). */
    remove: number
}

/** What a token-cap question shows: when it asks, the tokens used and the limit in force. `signal` dismisses it (a Stop or a delete). */
export interface CapPrompt {
    phase: 'pre-send' | 'in-run'
    used: number
    limit: number
    signal?: AbortSignal
    /** Display-only lines naming the asking run (conversation, assistant, workspace); the question's decision never reads them. */
    run?: readonly string[]
}

export interface UtilityPrompts {
    /** The delete-oldest question of a count or total limit. Resolves true to delete. */
    confirmDeleteOldest: (info: DeleteOldestPrompt) => Promise<boolean>
    /** The token-cap question. Resolves true to Continue, false to Stop. */
    confirmCap: (info: CapPrompt) => Promise<boolean>
}

const DECLINING_PROMPTS: UtilityPrompts = { confirmDeleteOldest: async () => false, confirmCap: async () => false }
let promptsOverride: UtilityPrompts | null = null

/**
 * Installs the prompts a send may need (tests supply stubs; the screen and Home hold theirs through utilityPromptHost).
 * The override wins over a holder; a partial override answers the missing question No. With neither override nor holder,
 * the question waits for the next holder (utilityParkedQuestions), so nothing is ever deleted unasked.
 * Pass null to remove the override.
 */
export function setUtilityPrompts(next: Partial<UtilityPrompts> | null): void {
    promptsOverride = next === null ? null : { ...DECLINING_PROMPTS, ...next }
}

// Read at question time, so a holder that appears or goes away between sends is honoured.
function activePrompts(): UtilityPrompts {
    return promptsOverride ?? heldUtilityPrompts() ?? PARKING_PROMPTS
}

/**
 * The lines that say which run asks, read at ask time: the conversation (mode and saved title), the bound assistant and
 * the workspace by name. Every name is user text, so each goes through `consentLabelText`. A failure gives no lines and
 * never changes the question.
 */
function askingRunLines(conversationId: string, mode: string, workspaceId: string | null, assistantId: string | null): string[] {
    try {
        const modeName = mode === 'hybrid' ? language.settingsShellModesNameHybrid : language.settingsShellModesNameUtility
        const saved = getSavedConversation(conversationId)
        const title = consentLabelText(saved === undefined ? '' : conversationTitle(saved))
        const lines = [language.utility.askingRun(modeName, title === '' ? language.utility.history.untitled : title)]
        if (assistantId !== null) {
            const name = consentLabelText(findAssistant(assistantId)?.name ?? '')
            if (name !== '') {
                lines.push(language.utility.askingAssistant(name))
            }
        }
        if (workspaceId !== null) {
            const name = consentLabelText(listWorkspaces().find((item) => item.id === workspaceId)?.name ?? '')
            lines.push(name === '' ? language.utility.askingWorkspaceMissing : language.utility.askingWorkspace(name))
        }
        return lines
    } catch {
        return []
    }
}

function refused(reason: SendRefusal, message: string, fixPresetId?: string): SendResult {
    return fixPresetId === undefined ? { status: 'refused', reason, message } : { status: 'refused', reason, message, fixPresetId }
}

/**
 * Why this page cannot keep a run's work. A stopped save loop never saves again; a parked one saves only if the park clears.
 * Stopped wins when both hold. Reads the save loop's state only, never the transport.
 */
export function utilityCannotSave(): 'stopped' | 'parked' | null {
    return isSaveLoopStopped() ? 'stopped' : isSaveLoopParked() ? 'parked' : null
}

/** The refusal text for a page that cannot save: a parked page is told to reload, a stopped one is not. */
export function cannotSaveText(kind: 'stopped' | 'parked'): string {
    return kind === 'stopped' ? language.utility.refusalSavingStopped : language.utility.refusalCannotSave
}

function cannotSaveRefusal(kind: 'stopped' | 'parked'): SendResult {
    return refused(kind === 'stopped' ? 'saving-stopped' : 'page-parked', cannotSaveText(kind))
}

/** The id of the open conversation. */
export function getUtilityConversationId(): string {
    return utilityConversation.conversationId
}

/** Whether the open conversation is kept in the saved list. */
export function isUtilityConversationSaved(): boolean {
    return getSavedConversation(utilityConversation.conversationId) !== undefined
}

/** Why the open conversation cannot be continued, or null. */
export function getUtilityReadOnly(): UtilityReadOnly | null {
    return utilityConversation.readOnly
}

/** A stored last turn from the user with no live run: the run that would answer it ended without a reply. Never written to the database. */
export function isUtilityInterrupted(): boolean {
    const last = utilityConversation.turns[utilityConversation.turns.length - 1]
    return utilityConversation.runId === null && last !== undefined && last.role === 'user'
}

/** Writes the open conversation's cap to its saved copy; an unsaved or deleted conversation has none and ignores it, and an unreadable stored cap is left as it is. */
function persistCap(conversationId: string): void {
    if (utilityConversation.cap.memoryOnly) {
        return
    }
    writeRecordField(conversationId, { key: 'cap', value: capJson(utilityConversation.cap) })
}

/** Writes the open conversation's usage to its saved copy; an unsaved or deleted conversation has none and ignores it, and an unreadable stored usage is left as it is. */
function persistUsage(conversationId: string): void {
    if (utilityConversation.usage.memoryOnly) {
        return
    }
    writeRecordField(conversationId, { key: 'usage', value: usageJson(utilityConversation.usage) })
}

/** Writes `compaction` to the saved copy of `conversationId` (the writer asks for an immediate save); an unsaved or deleted conversation ignores it. */
function persistCompaction(conversationId: string, compaction: Compaction): void {
    writeRecordField(conversationId, {
        key: 'compaction',
        value: { summary: compaction.summary, through: compaction.through, createdAt: compaction.createdAt, modelKey: compaction.modelKey },
    })
}

/** Writes the open conversation's last prompt size to its saved copy; an unsaved or deleted conversation ignores it. */
function persistLastPrompt(conversationId: string): void {
    const last = utilityConversation.lastPrompt
    if (last !== null) {
        writeRecordField(conversationId, { key: 'lastPrompt', value: { tokens: last.tokens, source: last.source } })
    }
}

/** A stored compaction makes the saved last prompt size stale: null reads back as absent, so a reopen starts from a full estimate. */
function clearStoredLastPrompt(conversationId: string): void {
    writeRecordField(conversationId, { key: 'lastPrompt', value: null })
}

/** After an unsaved conversation was saved: the usage, cap, compaction and last prompt it gathered while unsaved go to its new record. */
function persistGathered(conversationId: string): void {
    if (!isEmptyUsage(utilityConversation.usage)) {
        persistUsage(conversationId)
    }
    if (Object.keys(capJson(utilityConversation.cap)).length > 0) {
        persistCap(conversationId)
    }
    if (utilityConversation.compaction !== null) {
        persistCompaction(conversationId, utilityConversation.compaction)
    }
    persistLastPrompt(conversationId)
    // The record was just created, so its checklist is empty and readable: nothing unreadable can be written over.
    if (utilityConversation.checklist.items.length > 0 && utilityConversation.checklist.unreadable !== true) {
        writeChecklist(conversationId, utilityConversation.checklist.items)
    }
}

/** The mirror form of a read checklist: items and the unreadable mark only; the carried top-level members stay in the store. */
function checklistMirror(state: ChecklistState): ChecklistState {
    return { items: state.items.map((item) => ({ text: item.text, status: item.status })), ...(state.unreadable === true ? { unreadable: true as const } : {}) }
}

/**
 * Takes the checklist a run's tool call sends, for `conversationId`. Synchronous, so a call is one step. A conversation
 * deleted in this session is 'gone' before anything changes. A saved one is written by `writeChecklist`, which refuses
 * a stored value this build cannot read; the open mirror then follows the value written. An unsaved open conversation
 * holds the list in memory until it is saved.
 */
function applyChecklist(conversationId: string, items: ChecklistItem[]): 'ok' | 'unreadable' | 'gone' {
    if (isConversationTombstoned(conversationId)) {
        return 'gone'
    }
    if (getSavedConversation(conversationId) !== undefined) {
        const written = writeChecklist(conversationId, items)
        if (written.ok === false) {
            return written.reason === 'unreadable' ? 'unreadable' : 'gone'
        }
        if (utilityConversation.conversationId === conversationId) {
            utilityConversation.checklist = checklistMirror(readChecklist(written.value))
        }
        return 'ok'
    }
    if (utilityConversation.conversationId === conversationId) {
        utilityConversation.checklist = checklistMirror({ items })
        return 'ok'
    }
    return 'gone'
}

/**
 * Adds one settled attempt's usage to `conversationId`. The open conversation takes it in memory and in its saved copy; after
 * the user moved on, a saved copy still takes it, and a deleted or never-saved one drops it.
 */
export function addUsageTo(conversationId: string, entry: UsageSinkEntry): void {
    if (utilityConversation.conversationId === conversationId) {
        utilityConversation.usage = addUsage(utilityConversation.usage, entry)
        persistUsage(conversationId)
        return
    }
    const saved = getSavedConversation(conversationId)
    if (saved !== undefined) {
        const stored = readUsage(saved.record.usage)
        if (!stored.memoryOnly) {
            writeRecordField(conversationId, { key: 'usage', value: usageJson(addUsage(stored, entry)) })
        }
    }
}

/**
 * Keeps a new compaction. The open conversation holds it in memory (its last prompt size no longer describes what is sent,
 * so it is dropped from memory) and writes it. For a conversation the user moved away from while the summary was made, a
 * saved copy takes it only when its stored turns still contain `through` and it holds no newer compaction; a deleted
 * conversation takes nothing.
 */
function storeCompaction(conversationId: string, compaction: Compaction): void {
    if (utilityConversation.conversationId === conversationId) {
        utilityConversation.compaction = compaction
        utilityConversation.lastPrompt = null
        persistCompaction(conversationId, compaction)
        clearStoredLastPrompt(conversationId)
        return
    }
    const saved = getSavedConversation(conversationId)
    if (saved === undefined || !saved.turns.some((turn) => turn.id === compaction.through)) {
        return
    }
    const stored = readCompaction(saved)
    if (stored !== undefined && stored.createdAt >= compaction.createdAt) {
        return
    }
    persistCompaction(conversationId, compaction)
    clearStoredLastPrompt(conversationId)
}

/** The compaction the open conversation sends with, or null when it has none or its `through` is not among the shown turns. */
function sendingCompaction(): Compaction | null {
    const compaction = utilityConversation.compaction
    return compaction !== null && utilityConversation.turnMeta.some((meta) => meta.id === compaction.through) ? compaction : null
}

/** A turn a summary request reads: one with text, or a stopped or failed one (its label and error say how it ended). */
export function carriesSummaryText(turn: LabelledTurn): boolean {
    return turn.content !== '' || turn.state !== undefined
}

/** A shown turn as a summary request reads it, labelled when it was stopped or failed. */
export function labelledTurn(turn: UtilityTurn): LabelledTurn {
    const labelled: LabelledTurn = { role: turn.role, content: turn.content }
    if (turn.role === 'assistant' && (turn.state === 'stopped' || turn.state === 'failed')) {
        labelled.state = turn.state
        if (turn.state === 'failed' && turn.error !== undefined) {
            labelled.error = turn.error
        }
    }
    return labelled
}

/**
 * The prompt size as the global tokenizer counts it (not the preset's model), plus a small per-message overhead. With
 * `localOnly` (a send whose preset carries a connection pin) the bundled `tik` tokenizer counts instead, so no remote count
 * reaches another account. A tokenizer that fails counts as 0: compaction is best effort and must not fail the send.
 */
export async function estimatePrompt(messages: readonly OpenAIChat[], localOnly: boolean): Promise<number> {
    try {
        // Loaded on first use: the tokenizer pulls in the whole chat pipeline. Every send whose model window is known loads it; a send whose window is unknown never does.
        const tokenizer = await import('../../tokenizer')
        let total = 0
        for (const message of messages) {
            total += (localOnly ? (await tokenizer.encodeWithTokenizer(message.content, 'tik')).length : (await tokenizer.tokenizeNum(message.content)).length) + 4
        }
        return total
    }
    catch {
        return 0
    }
}

/** What a summary request reads: the summary so far (folded in) and the turns it newly covers. */
export interface CompactionInput {
    previousSummary: string | null
    turns: LabelledTurn[]
}

type CompactionOutcome = { status: 'stored', compaction: Compaction } | { status: 'failed' } | { status: 'aborted' }

/**
 * Whether the requests of this mode, workspace and binding are guarded from plugin body interceptors the user did not allow:
 * every Hybrid run, every run with a workspace and every run bound to an assistant. An unbound Utility run without a
 * workspace keeps all its interceptors here; its caller also guards it once the user ticked skills or servers for such chats.
 */
export function guardsRequests(mode: UtilityMode, workspaceId: string | null, assistantId: string | null): boolean {
    return mode === 'hybrid' || workspaceId !== null || assistantId !== null
}

/**
 * What one summary request came to. `cut` marks text the provider ended at its length or whose usage meter failed;
 * `transient` a failure worth another try, by the rule of a reply.
 */
export type SummaryReply =
    | { kind: 'text', text: string, cut: boolean }
    | { kind: 'failed', transient: boolean }
    | { kind: 'aborted' }

export interface SummaryRequest {
    preset: PresetCopy
    mode: UtilityMode
    input: CompactionInput
    maxTokens: number
    signal: AbortSignal
    usageSink: (entry: UsageSinkEntry) => void
    request?: typeof requestWithPreset
}

/** The one summary request: no tools, no streaming, no persona. It stores nothing and never retries. */
export async function requestSummary({ preset, mode, input, maxTokens, signal, usageSink, request = requestWithPreset }: SummaryRequest): Promise<SummaryReply> {
    const seen: { arg: PresetRequestArg | null } = { arg: null }
    let result: requestDataResponse
    try {
        result = await request(preset, {
            formated: assembleCompactionPrompt(input.previousSummary, input.turns),
            bias: {},
            tools: [],
            noMultiGen: true,
            useStreaming: false,
            maxTokens,
            extractJson: '',
            noJsonSchema: true,
            usagePurpose: mode,
            usageSink,
        }, signal, (arg) => { seen.arg = arg })
    }
    catch {
        return signal.aborted ? { kind: 'aborted' } : { kind: 'failed', transient: true }
    }
    let text: string | null
    // A plugin provider answers with a stream whatever `useStreaming` says; reading it is part of this best-effort step, so a
    // stream that fails mid-read ends here as a failed or aborted summary and never reaches the send.
    if (result.type === 'streaming') {
        try {
            text = await collectStreamText(result.result, signal)
        }
        catch {
            return signal.aborted ? { kind: 'aborted' } : { kind: 'failed', transient: false }
        }
    }
    else {
        text = result.type === 'success' && typeof result.result === 'string' ? result.result : null
    }
    if (signal.aborted) {
        return { kind: 'aborted' }
    }
    if (text === null) {
        const transient = result.type === 'fail' && result.failByServerError === true && result.noRetry !== true && result.keyLimited === undefined && result.endsTurn !== true
        return { kind: 'failed', transient }
    }
    const cut = (result.type === 'success' && isTruncatedFinishReason(result.finishReason)) || seen.arg?.usageMeter?.failed() === true
    return { kind: 'text', text, cut }
}

/**
 * The summary step shared by the automatic compaction and Compact now (MC-7202: the same model and connection as the
 * conversation). One request, no retry. A stop at any point after the request stores nothing; an unusable or over-limit
 * summary is a failure and is never cut. The conversation's turns are never touched; only the compaction is kept.
 */
async function runCompaction(run: UtilityRun, conversationId: string, mode: UtilityMode, preset: PresetCopy, limits: UtilityLimits, target: CompactionTarget, input: CompactionInput): Promise<CompactionOutcome> {
    const summaryBytes = effectiveSummaryBytes(limits)
    const reply = await requestSummary({
        preset, mode, input, maxTokens: summaryMaxTokens(preset.maxTokens, summaryBytes), signal: run.signal,
        usageSink: (entry) => addUsageTo(conversationId, entry),
    })
    if (reply.kind === 'aborted') {
        return { status: 'aborted' }
    }
    if (reply.kind === 'failed') {
        return { status: 'failed' }
    }
    const checked = checkSummary(reply.text, summaryBytes)
    if (!checked.ok) {
        return { status: 'failed' }
    }
    const compaction: Compaction = { summary: checked.summary, through: target.through, createdAt: Date.now(), modelKey: preset.model }
    storeCompaction(conversationId, compaction)
    return { status: 'stored', compaction }
}

/** Sets the open conversation's cap to `cap` and keeps the saved copy in step. */
function applyCap(conversationId: string, cap: CapField): void {
    utilityConversation.cap = cap
    persistCap(conversationId)
}

/**
 * Edits the token cap of the open conversation: 0 turns it off, any other whole number counts from the usage now. Returns
 * whether the value was applied; a read-only conversation, or a value that is not a whole number of at least 0, changes nothing.
 */
export function setUtilityCap(newTokens: number): boolean {
    if (utilityConversation.readOnly !== null) {
        return false
    }
    const next = editCap(usedTokens(utilityConversation.usage), utilityConversation.cap, newTokens)
    if (next === null) {
        return false
    }
    applyCap(utilityConversation.conversationId, next)
    return true
}

export interface UtilityUsageView {
    used: number
    /** The limit in force, or null when the cap is off. */
    limit: number | null
    /** The cap setting in tokens (0 is off), as the cap field shows it. */
    capTokens: number
    /** True when any of the usage is an estimate. */
    estimated: boolean
    cost: UsageCost
}

/** What the usage line shows for the open conversation. */
export function getUtilityUsage(): UtilityUsageView {
    const usage = utilityConversation.usage
    const overrides = DBState.db.usagePriceOverrides ?? {}
    return {
        used: usedTokens(usage),
        limit: capLimit(utilityConversation.cap),
        capTokens: capTokens(utilityConversation.cap),
        estimated: hasEstimate(usage),
        cost: usageCost(usage, (modelKey) => resolvePrice(modelKey, overrides, getModelInfo)),
    }
}

function newId(): string {
    return randomUuid()
}

/** The turn as the store keeps it, from a shown turn and its meta. An unfinished turn is stored as stopped. */
function storedTurnAt(index: number, turnBytesLimit: number): Turn {
    const shown = utilityConversation.turns[index]
    const meta = utilityConversation.turnMeta[index]
    const base: Turn = { id: meta?.id ?? newId(), role: shown.role, content: shown.content, at: meta?.at ?? Date.now() }
    if (shown.role === 'user') {
        return base
    }
    base.state = shown.state ?? 'done'
    if (shown.error !== undefined) {
        base.error = shown.error
    }
    if (shown.capped !== undefined) {
        base.capped = shown.capped
    }
    if (shown.truncated === true) {
        base.truncated = true
    }
    if (meta?.steps !== undefined && meta.steps.length > 0) {
        base.steps = meta.steps
    }
    if (meta?.usedMemory !== undefined) {
        base[USED_MEMORY_KEY] = meta.usedMemory
    }
    return storedAssistantTurn(base, turnBytesLimit)
}

/** After a save of the whole conversation, the shown replies hold the used-memory member the store kept, which a trim or a retry can have changed. */
function adoptStoredUsedMemory(conversationId: string, count: number): void {
    const stored = getSavedConversation(conversationId)
    for (let index = 0; index < count; index++) {
        const meta = utilityConversation.turnMeta[index]
        const turn = stored?.turns[index]
        if (meta === undefined || turn === undefined || turn.id !== meta.id || turn.role !== 'assistant') {
            continue
        }
        const read = readUsedMemory(turn)
        if (read.kind === 'list') {
            meta.usedMemory = read.member
        }
        else {
            delete meta.usedMemory
        }
    }
}

/**
 * The turns a prompt carries after the compaction point `through` (all of them when null); empty turns carry nothing. `ids` is
 * parallel to `shown`. A turn's note (by id) follows its text after a blank line, or stands alone for a turn with no text; it is
 * attached before empty turns are dropped, so a tool-only turn that proposed a card still carries it.
 */
export function promptTurnsAfter(shown: readonly LabelledTurn[], ids: readonly string[], through: string | null, notes?: ReadonlyMap<string, string>): UtilityPromptTurn[] {
    const start = through === null ? 0 : ids.indexOf(through) + 1
    return shown
        .slice(start)
        .map((turn, offset) => {
            const note = notes?.get(ids[start + offset])
            return { role: turn.role, content: note === undefined ? turn.content : turn.content === '' ? note : `${turn.content}\n\n${note}` }
        })
        .filter((turn) => turn.content !== '')
}

/** The shown turn of a stored one. A turn this build cannot show reads as its placeholder text or as failed; it is never altered in the store. */
export function shownTurnOf(turn: Turn): UtilityTurn {
    const content = typeof turn.content === 'string' ? turn.content : language.utility.turnUnreadable
    if (turn.role === 'user') {
        return { role: 'user', content }
    }
    const shown: UtilityTurn = { role: 'assistant', content }
    if (turn.state === undefined) {
        shown.state = 'done'
    }
    else if (typeof turn.state === 'string' && TURN_STATES.includes(turn.state)) {
        shown.state = turn.state as UtilityTurnState
    }
    else {
        shown.state = 'failed'
    }
    if (typeof turn.error === 'string') {
        shown.error = turn.error
    }
    if (turn.capped === 'rounds' || turn.capped === 'errors') {
        shown.capped = turn.capped
    }
    if (turn.truncated === true) {
        shown.truncated = true
    }
    return shown
}

function clearOpenConversation(): void {
    utilityConversation.turns = []
    utilityConversation.turnMeta = []
    utilityConversation.runId = null
    utilityConversation.activity = null
    utilityConversation.presetName = null
    utilityConversation.workspaceId = null
    utilityConversation.assistantId = null
    utilityConversation.sideChat = { kind: 'none' }
    utilityConversation.sideChatTargetCleared = false
    utilityConversation.steps = []
    utilityConversation.instructions = null
    utilityConversation.serverNotices = []
    utilityConversation.conversationId = newId()
    utilityConversation.createdAt = Date.now()
    utilityConversation.readOnly = null
    utilityConversation.usage = emptyUsage()
    utilityConversation.cap = {}
    utilityConversation.checklist = { items: [] }
    utilityConversation.compaction = null
    utilityConversation.lastPrompt = null
    utilityConversation.compactionNote = null
    utilityConversation.promptTooLong = false
    utilityConversation.compacting = false
    utilityPin.skill = null
    // The mode is kept: New and a delete leave the open mode as it is.
    // A server allowed for the old conversation ends with it, and so does the live run's allowance (also ended by the aborted run's own unwind).
    noteActiveConversation(null)
    queuedHookContext = null
    endHeldAllowance()
    invalidateSpeech('cleared')
}

export interface PresetCopy {
    id: string
    name: string
    instructions: string
    model: string
    temperature?: number
    maxTokens?: number
    /** The preset's persona as this send reads it: set only in Hybrid, '' otherwise. Never stored. */
    persona: string
    /** The preset's connection pin as stored, or null for the global setting. The entry gate judges it on every request. */
    connectionPin: ConnectionPin | null
    /** The sampler values the preset replaces, on the provider's scale; empty when it replaces none. */
    parameterOverrides: Partial<Record<LLMParameter, number>>
    /** The thinking settings the preset replaces; empty when it replaces none. */
    thinkingOverrides: ThinkingOverrides
}

/**
 * Which persona a resolved copy carries: none (summaries and the view), or the one `mode` reads. In Hybrid the persona is
 * the bound assistant's own when it has one, else the preset's (`sendPersonaOf`); `assistant` is the send's bound assistant.
 */
export type PresetPersona = { kind: 'none' } | { kind: 'mode', mode: UtilityMode, assistant?: AssistantView }

type PresetRefusalReason = 'damaged' | 'model-refused' | 'pin-missing' | 'pin-mismatch'

export type PresetResolution =
    | { ok: true, found: TaskPreset, copy: PresetCopy }
    | { ok: false, reason: 'gone' }
    | { ok: false, reason: PresetRefusalReason, text: string, presetId: string, found: TaskPreset }

/**
 * The one place a `PresetCopy` is built, and the one judgement of whether a preset may be sent: the lookup, the
 * preset's own fields, the pin's format, the model's refusal and the pin's state, in that order. Synchronous and
 * write-free, so a derived screen state can use it. Every refusal after the lookup carries the found preset. The copy is
 * taken once per send, so a later edit or deletion of the preset does not change that send.
 */
export function resolvePresetCopy(db: Database, presetId: string, persona: PresetPersona): PresetResolution {
    const found = db.taskPresets?.find((candidate) => candidate.id === presetId)
    if (!found) {
        return { ok: false, reason: 'gone' }
    }
    const refuse = (reason: PresetRefusalReason, text: string): PresetResolution => ({ ok: false, reason, text, presetId: found.id, found })
    if (validateTaskPreset(found).length > 0) {
        return refuse('damaged', language.utility.refusalPresetDamaged(found.name))
    }
    const pin = pinOf(found)
    const label = typeof found.connectionLabel === 'string' && found.connectionLabel !== '' ? found.connectionLabel : language.utility.pinUnknownConnection
    const mismatch = (): PresetResolution => refuse('pin-mismatch', language.utility.refusalPinMismatch(found.name, label))
    if (found.model === 'reverse_proxy' && pin !== null && typeof pin.id === 'string' && pin.id !== ''
        && typeof pin.proxyFormat === 'number' && !PINNABLE_FORMATS.includes(pin.proxyFormat)) {
        return mismatch()
    }
    const modelRefusal = utilityRefusal(found, db, pin)
    if (modelRefusal !== null) {
        return refuse('model-refused', modelRefusal)
    }
    const state = presetConnectionState(found, db)
    if (state === 'missing') {
        return refuse('pin-missing', language.utility.refusalPinMissing(found.name, label))
    }
    if (state === 'mismatch' || state === 'malformed') {
        return mismatch()
    }
    return {
        ok: true,
        found,
        copy: {
            id: found.id,
            name: found.name,
            instructions: found.instructions,
            model: found.model,
            temperature: found.temperature,
            maxTokens: found.maxTokens,
            persona: persona.kind === 'mode' && persona.mode === 'hybrid' ? sendPersonaOf(persona.assistant, found) : '',
            connectionPin: pin,
            parameterOverrides: parameterOverridesOf(found),
            thinkingOverrides: thinkingOverridesOf(found),
        },
    }
}

/**
 * The only way a Utility request reaches `requestChatDataMain`: the copy's model, pin and overrides are written after the
 * caller's fields, so nothing in `rest` can replace them and no caller can send a pinned preset without its pin. `observe`
 * receives the exact argument object the request is made with, before the request starts; the request records its usage meter on it.
 */
export function requestWithPreset(preset: PresetCopy, rest: PresetRequestRest, signal: AbortSignal | null, observe?: (arg: PresetRequestArg) => void): Promise<requestDataResponse> {
    const arg: PresetRequestArg = {
        ...rest,
        staticModel: preset.model,
        connectionPin: preset.connectionPin ?? undefined,
        parameterOverrides: preset.parameterOverrides,
        thinkingOverrides: preset.thinkingOverrides,
        plainReply: true,
    }
    observe?.(arg)
    return requestChatDataMain(arg, 'model', signal)
}

/** The argument object of one Utility request. */
export type PresetRequestArg = Parameters<typeof requestChatDataMain>[0]

interface GoSend {
    kind: 'go'
    /** The mode taken when the send was prepared; locked from `preparing`, so the whole send reads this, never the live field. */
    mode: UtilityMode
    /** The assistant this send is bound to (null when unbound), taken with the mode. */
    assistantId: string | null
    /** The memory this send may read (whose, and from which place), decided once when the send was prepared; null when it may read none. */
    memoryReader: MemoryReader | null
    userTurn: Turn
    preset: PresetCopy
    /** What the before-send rules add to this send's prompt, already capped; empty for a conversation with no workspace. */
    hookContext: readonly HookContextItem[]
    limits: UtilityLimits
    /** Whether this send is kept in the saved list. */
    persist: boolean
    notice?: UnsavedNotice
    /**
     * The conversations an accepted delete-oldest removes just before this one is saved, as the prompt showed them. One that
     * changed while the question was open (the fast-forward replaces a conversation it takes) is no longer the one that was
     * confirmed and is kept.
     */
    deleteSeen: Conversation[]
    conversationId: string
    savedAtStart: boolean
    turnCountAtStart: number
    available: boolean
}

type Prepared = { kind: 'refused', result: SendResult } | GoSend

/**
 * The memory a send may read, or null. A send, in either mode, bound to an assistant that accepts work and has memory switched
 * on reads that assistant's memory. A send with no assistant (an unbound chat; a null assistant at send always means unbound,
 * and no default assistant stands in) reads the casual memory when its switch is on. An unreadable binding never reaches a send.
 * A workspace send reads from its workspace's place: the workspace switches decide what else it reaches.
 */
export function memoryReaderFor(input: { assistantId: string | null, workspaceId: string | null }): MemoryReader | null {
    const { assistantId, workspaceId } = input
    const reader: MemoryReader = {
        owner: assistantId === null ? { kind: 'casual' } : { kind: 'assistant', assistantId },
        place: workspaceId === null ? { kind: 'none' } : { kind: 'workspace', id: workspaceId },
    }
    return ownerReadsMemory(reader.owner) ? reader : null
}

function hookLockMessage(lock: 'newer' | 'corrupt' | 'config'): string {
    return lock === 'newer' ? language.utility.refusalHooksNewer : lock === 'config' ? language.utility.refusalHooksConfig : language.utility.refusalHooksCorrupt
}

/** The refusal of a send a workspace rule blocks or cannot judge; a denying rule's note follows its message after one space. */
function hookRefusal(decision: Exclude<BeforeSendDecision, { kind: 'go' }>): SendResult {
    if (decision.kind === 'denied') {
        const filled = fillLang(language.utility.refusalHookBlocked, { label: decision.label })
        return refused('hook-blocked', decision.note === null ? filled : `${filled} ${decision.note}`)
    }
    return refused('hooks-unreadable', decision.kind === 'locked' ? hookLockMessage(decision.lock) : language.utility.refusalHooksCorrupt)
}

/** The key a new record of the open conversation carries: only a readable side chat has one. An unreadable state never reaches a creation site. */
function openSideChatKey(): SideChatKey | undefined {
    const current = utilityConversation.sideChat
    return current.kind === 'key' ? copySideChatKey(current.key) : undefined
}

/** The conversation as the open state holds it, for a save of an unsaved one: its first `keepTurns` turns, then `extra`. */
function openAsConversation(limits: UtilityLimits, mode: UtilityMode, preset: PresetCopy, extra: Turn[], keepTurns: number): Conversation {
    const turns: Turn[] = []
    for (let index = 0; index < keepTurns; index++) {
        turns.push(storedTurnAt(index, limits.turnBytes))
    }
    turns.push(...extra)
    const first = turns.find((turn) => turn.role === 'user')
    const record = newConversationRecord({
        mode,
        workspaceId: utilityConversation.workspaceId,
        preset: recordPresetOf(preset),
        firstText: first?.content ?? '',
        at: utilityConversation.createdAt,
        assistantId: utilityConversation.assistantId,
        sideChatOf: openSideChatKey(),
    })
    return { id: utilityConversation.conversationId, record, turns }
}

/**
 * Send steps 1 to 6. Nothing here writes the saved list or the shown turns; the only wait is the delete-oldest question.
 *
 * Continue's "conversation is not full" rule (`again` is set): the conversation is measured as it will be once the capped
 * pair is removed and the resend appended, so the pair is not counted and the resend is. A plain send measures the
 * conversation as it is. Either way the conversation is full at or above the limit, and a send may overshoot by one exchange.
 */
async function prepareSend(presetId: string, text: string, again: { userTurnId: string, assistantTurnId: string } | null, keepAlive: RunKeepAlive): Promise<Prepared> {
    const db = DBState.db
    const limits = readUtilityLimits(db)
    const conversationId = utilityConversation.conversationId
    // Read once: the mode is locked from `preparing`, and every use below and in runSend takes this value.
    const mode = utilityConversation.mode
    const assistantId = utilityConversation.assistantId
    // First, before any rule, audit, question or write: a page that cannot save runs nothing it could not keep.
    const cannotSave = utilityCannotSave()
    if (cannotSave !== null) {
        return { kind: 'refused', result: cannotSaveRefusal(cannotSave) }
    }
    if (utilityConversation.readOnly !== null) {
        return { kind: 'refused', result: refused('read-only', language.utility.refusalReadOnly) }
    }
    // A bound send runs on the assistant's own preset; an assistant that is gone, unreadable or being deleted refuses it.
    const assistant = assistantId === null ? undefined : findAssistant(assistantId)
    if (assistantId !== null && (assistant === undefined || !assistantAcceptsWork(assistantId))) {
        return { kind: 'refused', result: refused('read-only', language.utility.refusalReadOnly) }
    }
    if (assistant !== undefined && assistant.presetId !== null) {
        presetId = assistant.presetId
    }
    // 1: a non-empty message whose encoded turn fits.
    const userTurn: Turn = { id: newId(), role: 'user', content: text, at: Date.now() }
    if (text.trim() === '') {
        return { kind: 'refused', result: refused('empty', '') }
    }
    const check = checkUserTurn(userTurn, limits.turnBytes)
    if (check.ok === false) {
        return check.reason === 'over-limit'
            ? { kind: 'refused', result: refused('turn-over-limit', language.utility.refusalTurnOverLimit) }
            : { kind: 'refused', result: refused('turn-over-ceiling', language.utility.refusalTurnTooLong) }
    }
    // 2 and 3: the workspace and the preset still exist.
    const workspaceId = getUtilityWorkspace()
    if (workspaceId !== null && !hasWorkspace(workspaceId)) {
        return { kind: 'refused', result: refused('workspace-gone', language.utility.failureWorkspaceGone) }
    }
    // The copy is taken now: a later edit or deletion of the preset does not change this send. A preset the resolver refuses
    // (damaged, model, pin) sends nothing, so it creates no record and asks no count or total question.
    const resolved = resolvePresetCopy(db, presetId, { kind: 'mode', mode, assistant })
    if (resolved.ok === false) {
        if (resolved.reason === 'gone') {
            return { kind: 'refused', result: refused('preset-gone', language.utility.failurePresetGone(utilityConversation.presetName ?? presetId)) }
        }
        const reason: SendRefusal = resolved.reason === 'damaged' ? 'preset-damaged' : resolved.reason === 'model-refused' ? 'model-refused' : resolved.reason
        return { kind: 'refused', result: refused(reason, resolved.text, resolved.reason === 'model-refused' ? undefined : resolved.presetId) }
    }
    const preset = resolved.copy
    // The workspace's before-send rules judge the typed text and the mode only, before any question, write or request, so a
    // refused message leaves no trace but the audit key.
    let hookContext: readonly HookContextItem[] = []
    if (workspaceId !== null) {
        const decision = evaluateBeforeSend(getWorkspacePolicyView(workspaceId).hooks, { text, mode })
        if (decision.kind !== 'go') {
            appendAudit({ dec: 'refused', src: null, why: 'hook', tool: null, ws: workspaceId, hook: beforeSendAuditKey(decision), mode, conv: `${mode}:${conversationId}` })
            return { kind: 'refused', result: hookRefusal(decision) }
        }
        hookContext = decision.context
    }
    utilityConversation.presetName = preset.name
    const saved = getSavedConversation(conversationId)
    const memoryReader = memoryReaderFor({ assistantId, workspaceId })
    const go = (extra: Partial<GoSend>): Prepared => ({
        kind: 'go',
        mode,
        assistantId,
        memoryReader,
        userTurn,
        preset,
        hookContext,
        limits,
        persist: true,
        deleteSeen: [],
        conversationId,
        savedAtStart: saved !== undefined,
        turnCountAtStart: utilityConversation.turns.length,
        available: true,
        ...extra,
    })
    if (!utilityAvailable()) {
        return go({ persist: false, available: false })
    }
    // 4: the conversation is not full, and its page entry has room for the exchange.
    const turnsNow = utilityConversation.turns.length
    const keep = again === null ? turnsNow : Math.max(turnsNow - 2, 0)
    const measured: Conversation = saved !== undefined
        ? (again === null ? saved : { id: saved.id, record: saved.record, turns: [...saved.turns.slice(0, -2), userTurn] })
        : openAsConversation(limits, mode, preset, again === null ? [] : [userTurn], keep)
    if (limits.conversationBytes > 0 && conversationBytes(measured) >= limits.conversationBytes) {
        return { kind: 'refused', result: refused('conversation-full', language.utility.refusalConversationFull) }
    }
    if (saved !== undefined && entryGuardTripped(measured, again === null ? 2 : 1)) {
        return { kind: 'refused', result: refused('entry-full', language.utility.refusalEntryFull) }
    }
    // 5: the pre-send cap gate. Stop sends nothing and keeps the typed text; Continue sets the next allowance and starts this run.
    const used = usedTokens(utilityConversation.usage)
    const limit = capLimit(utilityConversation.cap)
    if (limit !== null && capReached(used, utilityConversation.cap)) {
        const keepGoing = await whileAsking(keepAlive, () => activePrompts().confirmCap({ phase: 'pre-send', used, limit, run: askingRunLines(conversationId, mode, workspaceId, assistantId) }))
        if (!keepGoing) {
            return { kind: 'refused', result: refused('cap-stopped', '') }
        }
        if (utilityConversation.conversationId !== conversationId) {
            return { kind: 'refused', result: refused('stale', '') }
        }
        // The answer came after a park or stop: no cap is written for a send that will not run.
        const cannotSaveNow = utilityCannotSave()
        if (cannotSaveNow !== null) {
            return { kind: 'refused', result: cannotSaveRefusal(cannotSaveNow) }
        }
        applyCap(conversationId, continueCap(used, utilityConversation.cap))
    }
    // 6: the count and total prompt, or the page guard.
    if (saved === undefined) {
        // The guards measure the chat without its used-memory members: the save of the whole conversation drops them before it
        // refuses, so a chat that fits without them is saved, never left unsaved by the provenance alone.
        const candidate: Conversation = { id: conversationId, record: measured.record, turns: [...measured.turns.map(withoutUsedMemory), ...(again === null ? [userTurn] : [])] }
        if (entryGuardTripped(candidate, 1)) {
            return go({ persist: false, notice: 'entry-full' })
        }
        if (!canAddConversation(candidate)) {
            return go({ persist: false, notice: 'too-many-pages' })
        }
    }
    const candidates = deletionCandidates(conversationId)
    let remove = saved === undefined && limits.count > 0 && !exemptFromCount(measured.record) ? Math.max(nonExemptReadableCount() - limits.count + 1, 0) : 0
    let reason: 'count' | 'total' = 'count'
    let blocked = false
    if (limits.totalBytes > 0) {
        let total = totalSavedBytes()
        if (total >= limits.totalBytes) {
            let dropped = 0
            while (total >= limits.totalBytes && dropped < candidates.length) {
                total -= conversationBytes(candidates[dropped])
                dropped += 1
            }
            if (total >= limits.totalBytes) {
                blocked = true
            }
            else if (dropped > remove) {
                remove = dropped
                reason = 'total'
            }
        }
    }
    if (blocked) {
        // Nothing the prompt could offer would make room.
        return saved === undefined
            ? go({ persist: false, notice: 'storage-full' })
            : { kind: 'refused', result: refused('storage-full', language.utility.refusalStorageFull) }
    }
    if (remove === 0) {
        return go({})
    }
    const oldest = candidates[0]
    const yes = await whileAsking(keepAlive, () => activePrompts().confirmDeleteOldest({ reason, title: oldest.record.title, updatedAt: oldest.record.updatedAt, remove }))
    if (!yes) {
        // Declined: a new conversation runs unsaved and the question comes again at the next send. A saved conversation
        // cannot run unsaved without its stored copy falling behind, so it is not sent.
        return saved === undefined
            ? go({ persist: false, notice: 'declined' })
            : { kind: 'refused', result: refused('storage-full', language.utility.refusalStorageFull) }
    }
    return go({ deleteSeen: candidates.slice(0, remove) })
}

/**
 * Sends `text` to the task preset `presetId`. A refusal before the request returns a `refused` result and changes nothing
 * (the caller keeps the typed text); a failure of the request itself is shown on the assistant turn, never raised and never
 * put in the shared alert store. Resolves when the run has ended.
 */
export async function sendUtility(presetId: string, text: string, options?: SendOptions): Promise<SendResult> {
    return await runSend(presetId, text, null, options?.surface)
}

/**
 * The loop of a run that offers no tool: its rounds are spent before the first one, so a tool request ends the reply at once
 * and sets `capped`. Only this module, a chat's main send and a scheduled run assign `maxRounds`.
 */
export function newToolFreeLoop(signal: AbortSignal): ToolLoopState {
    const loop = newToolLoop(signal)
    loop.maxRounds = 1
    loop.rounds = 1
    return loop
}

const pageHidden = (): boolean => typeof document !== 'undefined' && document.visibilityState === 'hidden'

/**
 * A run's keep-alive handle wired to the in-flight registry, the page's visibility, the save hold and the reply notifications.
 * A wait also posts the system notice while nobody can see the app; the handle's other parts never see the tray or
 * whether the window is minimized.
 */
export function createPageRunKeepAlive(): RunKeepAlive {
    const needsYouOwner = {}
    const keepAlive = createRunKeepAlive({
        begin: () => beginInFlight('utility'),
        isHidden: pageHidden,
        onVisibility: (callback) => {
            if (typeof document === 'undefined') {
                return () => { }
            }
            document.addEventListener('visibilitychange', callback)
            return () => document.removeEventListener('visibilitychange', callback)
        },
        holdSave: holdHiddenReplySave,
        notifyNeedsYou: () => holdNeedsYou(needsYouOwner),
        cancelNeedsYou: () => releaseNeedsYou(needsYouOwner),
    })
    return {
        ...keepAlive,
        wait: () => {
            const endKeepAlive = keepAlive.wait()
            const endNotice = waitUnseen('run')
            return () => {
                endNotice()
                endKeepAlive()
            }
        },
    }
}

/** Runs `ask` as a user wait of the run: a hidden page releases the run's keep-alive while it is open. */
async function whileAsking<T>(keepAlive: RunKeepAlive, ask: () => Promise<T>): Promise<T> {
    const endWait = keepAlive.wait()
    try {
        return await ask()
    }
    finally {
        endWait()
    }
}

/** The shown assistant turn of a run, as the keep-alive reads its end from. */
type ShownTurn = (typeof utilityConversation.turns)[number]

/** Where a send was made from: only a send that names a surface is delivered to the final-reply listeners. */
export type SendSurface = 'hybrid' | 'quick-chat'

export interface SendOptions {
    surface?: SendSurface
}

/** Names one finished reply: the conversation, the stored turn, its assistant and the epoch the send began. */
interface FinalReplyOwner {
    conversationId: string
    turnId: string
    assistantId: string
    mode: 'hybrid'
    epoch: number
}

/**
 * A reply that was announced with `streaming` gets exactly one of `final` and `ended` afterwards. `read` answers the reply
 * text so far, or null once the reply stopped being written or is no longer the current one. `quiet` says that
 * `quietLiveReply` was called after the send began: the reply is written and saved as ever, and is not to be read by itself.
 */
export type FinalReplyEvent =
    | { kind: 'final', owner: FinalReplyOwner, text: string, isCurrent: () => boolean, quiet: boolean }
    | { kind: 'streaming', owner: FinalReplyOwner, isCurrent: () => boolean, read: () => string | null, quiet: boolean }
    | { kind: 'ended', owner: FinalReplyOwner }
    | { kind: 'cancel', reason: 'new-send' | 'cleared' | 'opened' }

type FinalReplyListener = (event: FinalReplyEvent) => void

const finalReplyListeners = new Set<FinalReplyListener>()

/** Bumped by every invalidation; a reply is current only while the epoch is the one its send began in. */
let speechEpoch = 0

/**
 * Registers `listener` for the foreground Hybrid replies, streamed and finished, and for the cancels that end them. The listener runs
 * synchronously inside the call that fired it, is never awaited and cannot change that call's outcome. Returns the unsubscribe.
 */
export function subscribeFinalReplies(listener: FinalReplyListener): () => void {
    finalReplyListeners.add(listener)
    return () => {
        finalReplyListeners.delete(listener)
    }
}

/** Bumped by `quietLiveReply`; a send that began under an older value makes a quiet reply. */
let quietCount = 0

/** Marks the reply being prepared or written as not to be read by itself. It changes nothing else about the run. */
export function quietLiveReply(): void {
    quietCount++
}

/** Clears every listener and the epoch; for tests only. */
export function resetSpeechEventsForTests(): void {
    finalReplyListeners.clear()
    speechEpoch = 0
}

/** The only caller of a listener: it runs a copy of the set, so a listener added or removed during an emit changes the next emit only, and a throw reaches no one. */
function emitSpeechEvent(event: FinalReplyEvent): void {
    for (const listener of [...finalReplyListeners]) {
        try {
            listener(event)
        }
        catch (error) {
            console.error('A speech event listener failed:', error)
        }
    }
}

/** Ends every reply made current before now. The epoch moves first, so a listener that asks `isCurrent` already sees the cancel. */
function invalidateSpeech(reason: 'new-send' | 'cleared' | 'opened'): void {
    speechEpoch++
    emitSpeechEvent({ kind: 'cancel', reason })
}

/** What an accepted send knows of the reply it will make: set inside the no-await stretch, read when the run has ended. */
interface ShownOwner {
    conversationId: string
    turnId: string
    assistantId: string | null
    mode: UtilityMode
    epoch: number
}

/** The shown turn and owner of a run, as the end of the run reads them. */
interface ShownRun {
    turn: ShownTurn | null
    owner: ShownOwner | null
    surface: SendSurface | undefined
    /** The quiet count when the send began. */
    quietAt: number
    /** Set once `streaming` was emitted, so the run owes a `final` or an `ended`. */
    streamed: boolean
}

/** The name of the run's reply and the test of whether it is still the current one; null for a run whose reply is not a bound Hybrid one. */
function finalReplyOf(owner: ShownOwner | null): { owner: FinalReplyOwner, isCurrent: () => boolean } | null {
    if (owner === null || owner.mode !== 'hybrid' || owner.assistantId === null) {
        return null
    }
    const final: FinalReplyOwner = { conversationId: owner.conversationId, turnId: owner.turnId, assistantId: owner.assistantId, mode: 'hybrid', epoch: owner.epoch }
    const isCurrent = (): boolean => speechEpoch === final.epoch
        && utilityConversation.conversationId === final.conversationId
        && utilityConversation.turnMeta.some((meta) => meta.id === final.turnId)
        && utilityConversation.assistantId === final.assistantId
        && getUtilityMode() === 'hybrid'
    return { owner: final, isCurrent }
}

/**
 * Delivers the finished reply to the listeners, once, after the run's keep-alive has ended. Nothing in it throws or waits:
 * the send's result is the same with no listener, a throwing one or one that never settles. Returns whether `final` was emitted.
 */
function deliverFinal(result: SendResult, shown: ShownRun): boolean {
    try {
        const turn = shown.turn
        if (shown.surface === undefined || result.status !== 'sent' || turn === null || turn.state !== 'done' || turn.content.trim() === '') {
            return false
        }
        const named = finalReplyOf(shown.owner)
        if (named === null || !named.isCurrent()) {
            return false
        }
        emitSpeechEvent({ kind: 'final', owner: named.owner, text: turn.content, isCurrent: named.isCurrent, quiet: shown.quietAt !== quietCount })
        return true
    }
    catch (error) {
        console.error('A final reply could not be delivered:', error)
        return false
    }
}

/**
 * Says that the run's reply ended finished, for every surface and both modes: stored, not blank, not stopped or failed.
 * Called after the run's keep-alive has ended. Nothing in it throws or waits, so the send's result is the same.
 */
function noteFinishedReply(result: SendResult, shown: ShownRun): void {
    const { turn, owner } = shown
    if (result.status !== 'sent' || turn === null || turn.state !== 'done' || turn.content.trim() === '' || owner === null) {
        return
    }
    noteUtilityReplyEnd({
        conversationId: owner.conversationId,
        mode: owner.mode,
        assistantId: owner.assistantId,
        openConversationId: () => utilityConversation.conversationId,
    })
}

/** Whether a reply to a request made with `preset` now would keep its thoughts inside a marked block. */
function typedNow(preset: PresetCopy): boolean {
    try {
        return typedThoughts({ pin: preset.connectionPin, model: getModelInfo(preset.model), streamGeminiThoughts: DBState.db.streamGeminiThoughts })
    }
    catch (error) {
        console.error('The reply\'s thought boundary could not be judged:', error)
        return false
    }
}

/**
 * Announces a Hybrid reply that is about to stream and whose text is safe to read while it arrives. The boundary must be
 * typed both when the request was made and now, since a setting can change in between. It runs between the response and
 * the read of the stream, so nothing in it throws or waits.
 */
function announceStream(result: requestDataResponse, typedAtRequest: boolean, preset: PresetCopy, shown: ShownRun, signal: AbortSignal): void {
    try {
        if (!typedAtRequest || !typedNow(preset) || result.type !== 'streaming' || shown.surface === undefined || signal.aborted) {
            return
        }
        const named = finalReplyOf(shown.owner)
        const turn = shown.turn
        if (named === null || turn === null) {
            return
        }
        const read = (): string | null => signal.aborted || turn.state !== 'streaming' || !named.isCurrent() ? null : turn.content
        shown.streamed = true
        emitSpeechEvent({ kind: 'streaming', owner: named.owner, isCurrent: named.isCurrent, read, quiet: shown.quietAt !== quietCount })
    }
    catch (error) {
        console.error('A streamed reply could not be announced:', error)
    }
}

async function runSend(presetId: string, text: string, again: { userTurnId: string, assistantTurnId: string } | null, surface?: SendSurface): Promise<SendResult> {
    // A run of another owner (a scheduled run) on the open conversation refuses the send here, before it is prepared or asks anything.
    if (utilityConversation.runId !== null || utilityConversation.preparing || utilityRunLive(utilityConversation.conversationId)) {
        return refused('busy', '')
    }
    // A new run waits for the native restore copy; the caller keeps the typed text and shows the line.
    if (nativeRestoreRefusesStart()) {
        return refused('busy', language.reminders.failSealed)
    }
    const keepAlive = createPageRunKeepAlive()
    // Read at the end: `turn` exists only once the run is past its refusals, so the end must not need it.
    const shown: ShownRun = { turn: null, owner: null, surface, quietAt: quietCount, streamed: false }
    let activity: ActivityHandle | null = null
    let result: SendResult
    let delivered = false
    try {
        try {
            // The first statement of the try, so nothing that can throw sits between the begin and the finally that ends it.
            activity = beginRunActivity(utilityConversation, newId())
            result = await runSendWith(presetId, text, again, countWaits(keepAlive, activity), activity, shown)
        }
        finally {
            activity?.end()
            keepAlive.finish(shown.turn?.state === 'stopped' ? 'stopped' : shown.turn?.state === 'failed' ? 'failed' : undefined)
        }
        // After the run's end and its keep-alive: the reply is stored and the in-flight work released before any listener runs.
        delivered = deliverFinal(result, shown)
        noteFinishedReply(result, shown)
        return result
    }
    finally {
        // An announced stream is always closed, also for a reply that gets no `final` and for a run that threw.
        const unfinished = shown.streamed && !delivered ? finalReplyOf(shown.owner) : null
        if (unfinished !== null) {
            emitSpeechEvent({ kind: 'ended', owner: unfinished.owner })
        }
    }
}

/** Whether the assistant is still there, accepts work and has the app-data switch on now. */
export function readsAppDataFor(assistantId: string): boolean {
    return assistantAcceptsWork(assistantId) && findAssistant(assistantId)?.readsAppData === true && !readsEndedByPeer(assistantId, findAssistant(assistantId)?.readsEpoch ?? null)
}

/**
 * Whether the saved record of `conversationId` carries another binding than the one a send was prepared with (`null` is
 * none). A bind that landed while the send was preparing makes the send stale. An unsaved chat has no record to differ.
 */
function bindingMovedSince(conversationId: string, preparedAssistantId: string | null): boolean {
    const saved = getSavedConversation(conversationId)
    if (saved === undefined) {
        return false
    }
    const live = readAssistantBinding(saved.record)
    return preparedAssistantId === null ? live.kind !== 'none' : live.kind !== 'bound' || live.id !== preparedAssistantId
}

async function runSendWith(
    presetId: string,
    text: string,
    again: { userTurnId: string, assistantTurnId: string } | null,
    keepAlive: RunKeepAlive,
    activity: ActivityHandle,
    shown: ShownRun,
): Promise<SendResult> {
    utilityConversation.preparing = true
    let prepared: Prepared
    try {
        prepared = await prepareSend(presetId, text, again, keepAlive)
    }
    finally {
        utilityConversation.preparing = false
    }
    if (prepared.kind === 'refused') {
        return prepared.result
    }
    // Everything from here to the request runs without a wait: the checks above cannot go stale before the writes below.
    const { userTurn, preset, limits, conversationId, mode } = prepared
    if (utilityConversation.conversationId !== conversationId || utilityConversation.turns.length !== prepared.turnCountAtStart
        || (getSavedConversation(conversationId) !== undefined) !== prepared.savedAtStart
        || bindingMovedSince(conversationId, prepared.assistantId)
        || (prepared.assistantId !== null && !assistantAcceptsWork(prepared.assistantId))) {
        return refused('stale', '')
    }
    // A run that went live on this conversation while the send was preparing (a scheduled run) owns it.
    if (utilityRunLive(conversationId)) {
        return refused('busy', '')
    }
    // The last check before the first write: it also covers a park or stop that began during the delete-oldest question.
    const cannotSaveAtStart = utilityCannotSave()
    if (cannotSaveAtStart !== null) {
        return cannotSaveRefusal(cannotSaveAtStart)
    }
    // Begun here, in the same synchronous stretch as the request's preparation, and only while the page is visible (a
    // hidden page begins nothing until it is shown); a refusal above never started the service.
    keepAlive.start()
    // The checklist this reply starts from: read in the same synchronous stretch as the stale check, before the first
    // await, so a later update or a switch of conversation cannot change what this send carries or offers.
    const checklistAtStart: ChecklistState = { items: utilityConversation.checklist.items.map((item) => ({ ...item })), ...(utilityConversation.checklist.unreadable === true ? { unreadable: true as const } : {}) }
    const checklistBlock = checklistPromptBlock(checklistAtStart)
    // The open character this reply starts from, read in the same stretch: a later selection changes the next send, never this run.
    // With no selection (the Utility screen), the screen's reading binding names the target instead, resolved by chaId here;
    // a binding that no longer resolves is cleared for good. The epoch read with it lets the run drop the target the moment the binding changes.
    // A side chat or an Iris-history record takes its target from the record, never from the selection or the binding: the saved
    // record's own members when it is saved, else the transient state (a first send creates the record later in this stretch).
    // The user's clear of a character side chat's reading is read here once, in the same stretch: it never changes this run's target afterwards.
    const targetCleared = utilityConversation.sideChatTargetCleared
    let appDataTargetAtStart: ReturnType<typeof appDataTargetOfEntry>
    let readingEpochAtStart: number | null = null
    const savedNow = getSavedConversation(conversationId)
    const recordTarget = savedNow !== undefined
        ? recordTargetOf(readSideChatKey(savedNow.record), readImportedFrom(savedNow.record), targetCleared)
        : recordTargetOf(utilityConversation.sideChat, { kind: 'none' }, targetCleared)
    if (recordTarget.kind === 'character') {
        appDataTargetAtStart = appDataTargetOfEntry(appDataTargetOfChaId(recordTarget.chaId) ?? undefined)
    } else if (recordTarget.kind === 'none') {
        appDataTargetAtStart = null
    } else if (selIdState.selId >= 0 || readingChaId() === null) {
        appDataTargetAtStart = appDataTargetOfEntry(DBState.db.characters?.[selIdState.selId])
    } else {
        const reading = appDataReadingEntry()
        if (reading === null) {
            clearAppDataReading()
            appDataTargetAtStart = null
        } else {
            appDataTargetAtStart = appDataTargetOfEntry(reading)
            readingEpochAtStart = readingEpoch()
        }
    }
    const workspaceId = getUtilityWorkspace()
    const db = DBState.db
    // The pin belongs to this run alone: taken here, so it is gone however the run ends.
    const pinnedSkill = utilityPin.skill
    utilityPin.skill = null

    const turnsNow = utilityConversation.turns.length
    const keepTurns = again === null ? turnsNow : Math.max(turnsNow - 2, 0)
    let persisted = prepared.persist
    let notice = prepared.notice
    // 7 and 8: create and append, save whole, or (Continue) remove the pair and append, in one stretch.
    if (persisted) {
        if (prepared.deleteSeen.length > 0) {
            deleteOldest(prepared.deleteSeen.filter((seen) => getSavedConversation(seen.id) === seen).map((seen) => seen.id))
        }
        if (prepared.savedAtStart) {
            const written = again === null
                ? appendUserTurn(conversationId, userTurn, recordPresetOf(preset))
                : continueCapped(conversationId, again.userTurnId, again.assistantTurnId, userTurn)
            if (!written.ok) {
                return refused('stale', '')
            }
        }
        else if (keepTurns === 0) {
            const created = createConversation({
                id: conversationId,
                record: newConversationRecord({ mode, workspaceId, preset: recordPresetOf(preset), firstText: userTurn.content, at: utilityConversation.createdAt, assistantId: prepared.assistantId, sideChatOf: openSideChatKey() }),
                turns: [],
            })
            const written = created.ok ? appendUserTurn(conversationId, userTurn, recordPresetOf(preset)) : created
            if (written.ok === false) {
                persisted = false
                notice = written.reason === 'entry-full' ? 'entry-full' : 'too-many-pages'
            }
            else {
                persistGathered(conversationId)
            }
        }
        else {
            const written = saveUnsavedWhole(openAsConversation(limits, mode, preset, [userTurn], keepTurns))
            if (written.ok === false) {
                persisted = false
                notice = written.reason === 'entry-full' ? 'entry-full' : 'too-many-pages'
            }
            else {
                persistGathered(conversationId)
                adoptStoredUsedMemory(conversationId, keepTurns)
            }
        }
    }

    // The turns before this send, with their ids, as copies: what is sent and what a summary covers are taken from these.
    const priorShown: LabelledTurn[] = utilityConversation.turns.slice(0, keepTurns).map(labelledTurn)
    const priorIds: string[] = utilityConversation.turnMeta.slice(0, keepTurns).map((meta) => meta.id)
    const priorCompaction = sendingCompaction()
    const priorThrough = priorCompaction !== null && priorIds.includes(priorCompaction.through) ? priorCompaction.through : null
    utilityConversation.compactionNote = null
    utilityConversation.promptTooLong = false
    if (again !== null) {
        utilityConversation.turns.splice(keepTurns, utilityConversation.turns.length - keepTurns)
        utilityConversation.turnMeta.splice(keepTurns, utilityConversation.turnMeta.length - keepTurns)
    }
    utilityConversation.steps = []
    utilityConversation.instructions = null
    utilityConversation.serverNotices = []
    const assistantMeta: UtilityTurnMeta = { id: newId(), at: Date.now() }
    utilityConversation.turns.push({ role: 'user', content: text })
    utilityConversation.turnMeta.push({ id: userTurn.id, at: userTurn.at })
    utilityConversation.turns.push({ role: 'assistant', content: '', state: 'streaming' })
    utilityConversation.turnMeta.push(assistantMeta)
    const turn = utilityConversation.turns[utilityConversation.turns.length - 1]
    shown.turn = turn
    // Still inside the no-await stretch: the epoch moves first, so the owner carries the epoch this send began in.
    invalidateSpeech('new-send')
    shown.owner = { conversationId, turnId: assistantMeta.id, assistantId: prepared.assistantId, mode, epoch: speechEpoch }
    const runSteps: Step[] = []
    // The memory this reply's request used, built in the same step as the request; null when the request carried none.
    let usedMemory: UsedMemoryMember | null = null
    // The run's reminder proposals; set only for a run whose conversation is saved.
    let reminderSink: ReminderSink | null = null
    // The run's suggestion cards; set only for a saved app-data run that is offered the propose tools.
    let irisSink: IrisCardSink | null = null

    // The settled assistant turn is stored once, however the run ends. A conversation deleted meanwhile ignores the write.
    const persistSettled = (): void => {
        if (runSteps.length > 0) {
            assistantMeta.steps = runSteps
        }
        if (!persisted) {
            return
        }
        const stored: Turn = { id: assistantMeta.id, role: 'assistant', content: turn.content, at: assistantMeta.at, state: turn.state ?? 'stopped' }
        if (turn.error !== undefined) {
            stored.error = turn.error
        }
        if (turn.capped !== undefined) {
            stored.capped = turn.capped
        }
        if (runSteps.length > 0) {
            stored.steps = runSteps
        }
        // The cards are always stored pending: only the person's tap answers one.
        const proposed = reminderSink?.cards() ?? []
        if (proposed.length > 0) {
            stored[REMINDER_CARDS_KEY] = reminderCardsMember(proposed)
        }
        // The suggestion cards are stored pending too, in the same turn.
        const suggested = irisSink?.items() ?? []
        if (suggested.length > 0) {
            stored[IRIS_CARDS_KEY] = irisCardsMember(suggested)
        }
        if (usedMemory !== null) {
            stored[USED_MEMORY_KEY] = usedMemory
        }
        // The shown turn keeps its full text until the conversation is reloaded; the marker says the stored copy was cut.
        if (settleAssistantTurn(conversationId, stored, limits.turnBytes).ok) {
            const settled = getSavedConversation(conversationId)?.turns.at(-1)
            if (settled?.id === assistantMeta.id) {
                if (settled.truncated === true) {
                    turn.truncated = true
                }
                // The shown reply holds what the store holds: after a trim or a retry without the member, that is the stored one.
                const read = readUsedMemory(settled)
                if (read.kind === 'list') {
                    assistantMeta.usedMemory = read.member
                }
                else {
                    delete assistantMeta.usedMemory
                }
            }
        }
        else if (proposed.length > 0) {
            assistantMeta.reminderCards = proposed.map((card, index) => ({ ...card, n: index + 1, state: 'pending' as const }))
        }
    }

    try {
        if (!prepared.available) {
            failedTurn(turn, language.utility.failureUnavailable)
            return { status: 'sent', saved: false }
        }
        const refusal = utilityRefusal(preset, db, preset.connectionPin)
        if (refusal !== null) {
            failedTurn(turn, refusal)
            return { status: 'sent', saved: persisted, notice }
        }
        const run: UtilityRun | null = startUtilityRun(conversationId)
        if (run === null) {
            failedTurn(turn, language.utility.failureRunInProgress)
            return { status: 'sent', saved: persisted, notice }
        }
        utilityConversation.runId = run.id
        // Ended in the `finally` below, before any await, whatever way the run ends.
        let allowanceState: ToolLoopState | null = null
        // The assistant's grant run and the subject this run counts under (MC-13512); both are only used by a run bound to an assistant.
        const grantRun: { run: string | null } = { run: null }
        const grantSubject: GrantSubject | null = prepared.assistantId === null ? null : { kind: 'assistant', id: prepared.assistantId }
        const hookKey = `${mode}:${conversationId}`
        // Set when this run was ended because the page can no longer save (not when the user had already stopped it).
        let stoppedForSave = false
        const stopForSave = (): 'stop' => {
            if (!run.signal.aborted) {
                stoppedForSave = true
            }
            abortUtilityRun(run.id)
            return 'stop'
        }

        try {
            // Counted from here, after every early return and before the first await, and ended once in the `finally`.
            if (grantSubject !== null) {
                folderGrantRunStarted(grantSubject)
            }
            // The tool set and the loop's workspace binding are fixed here, before any workspace text is read: instruction
            // text can neither add a tool nor change what the run may call.
            // Every run has a loop state with an `advertised` set (at most the pure built-in tools without a workspace), so the
            // gate refuses a call to a tool the run never offered.
            // The library skills come from the workspace config and records only (no asset or skill text is read), so the
            // tool set is still fixed before any text is read.
            // Without a workspace they come from the user's own list for such chats (MC-17310), read again for every send.
            if (workspaceId === null) {
                await refreshLooseTools()
                if (run.signal.aborted) {
                    turn.state = 'stopped'
                    return { status: 'sent', saved: persisted, notice }
                }
            }
            const loose = workspaceId === null && looseToolsTicked()
            const skills = runSkillCandidates(workspaceId ?? LOOSE_SCOPE)
            const toolLoop: ToolLoopState = newToolLoop(run.signal)
            // The reply's round limit is read once, here: a later change of the setting moves the next send, never this run.
            toolLoop.maxRounds = readToolRounds(db)
            toolLoop.onUserWait = keepAlive.wait
            toolLoop.onStop = () => { abortUtilityRun(run.id) }
            toolLoop.onToolCall = activity.toolCall
            allowanceState = toolLoop
            heldRun = { runId: run.id, state: toolLoop }
            toolLoop.conversation = { key: `${mode}:${conversationId}`, mode, assistantId: prepared.assistantId, label: () => askingRunLines(conversationId, mode, workspaceId, prepared.assistantId) }
            // The checklist tool reaches this conversation only through this sink, bound to the run's own conversation id.
            registerChecklistSink(toolLoop, (items) => applyChecklist(conversationId, items))
            // The reminder tool reaches this run's proposals only through this sink, and only for a saved conversation.
            if (persisted) {
                reminderSink = createReminderSink(newId)
                registerReminderSink(toolLoop, reminderSink)
            }
            // Only plugins the user allowed (MC-17220) see a request that offers workspace tools, any Hybrid request or any
            // request bound to an assistant: file text, tool arguments, memory and granted files stay away from the others
            // (MC-3378, MC-7886, MC-13550). Registered before instructions, automatic compaction and
            // the main request, so main, follow-ups, Continue and the auto summary all carry it. An unbound Utility run
            // without a workspace stays unregistered and keeps its interceptors, unless the user ticked skills or servers for it.
            if (loose || guardsRequests(mode, workspaceId, prepared.assistantId)) {
                limitInterceptorsFor(run.signal)
            }
            // The workspace's HTTP servers list their tools now: after the loop state exists (its clients belong to this run and
            // close in the `finally` below) and before any workspace text is read, so the tool set is still fixed first. A
            // run without a workspace lists nothing here. Hybrid reaches the same code.
            // The approved scripts of the workspace are listed first: a script keeps its name against a server tool of the same
            // name. A script is offered only with a workspace, in Utility and in Hybrid alike.
            let serverTools: AdvertisedTool[] = []
            let scriptTools: AdvertisedTool[] = []
            // A plugin provider and a text-only model type receive no tools, so nothing is listed, resolved or registered for
            // them; the workspace's instructions and context rules still reach the prompt.
            const toolFree = runsWithoutTools(preset.model, effectiveProxyFormat(preset.connectionPin, db), db.useInstructPrompt)
            if (workspaceId !== null && !toolFree) {
                const scripts = await listWorkspaceScriptTools(workspaceId)
                scriptTools = scripts.tools
                const listing = await listWorkspaceServerTools({ mode, workspaceId, toolLoop, reservedNames: scripts.names })
                serverTools = listing.tools
                if (utilityConversation.runId === run.id) {
                    utilityConversation.serverNotices = [...scripts.notices, ...listing.notices]
                }
                if (run.signal.aborted) {
                    turn.state = 'stopped'
                    return { status: 'sent', saved: persisted, notice }
                }
            }
            // Without a workspace, the servers the user ticked for such chats are listed the same way, under their own scope.
            if (loose && !toolFree) {
                markLooseRun(toolLoop)
                const listing = await listWorkspaceServerTools({ mode, workspaceId: LOOSE_SCOPE, toolLoop, reservedNames: looseReservedNames() })
                serverTools = listing.tools
                if (utilityConversation.runId === run.id) {
                    utilityConversation.serverNotices = listing.notices
                }
                if (run.signal.aborted) {
                    turn.state = 'stopped'
                    return { status: 'sent', saved: persisted, notice }
                }
            }
            // The real folders are resolved for a run of either mode that has a workspace or an assistant: the workspace's
            // folder from device consent and the native root check, the assistant's server folder from its switch and the
            // server's root check, before any workspace text is read. A folder that is gone or unreadable gives one toast and
            // the run goes on without folder tools.
            let runFolder: ToolLoopFolder | null = null
            let assistantFolder: ToolLoopFolder | null = null
            let resolvedKind: RunFolder['kind'] | null = null
            if (!toolFree && (workspaceId !== null || prepared.assistantId !== null)) {
                const folders = await resolveRunScopeFolders({ workspaceId, assistantId: prepared.assistantId, files: true, signal: run.signal })
                resolvedKind = folders.folderState
                if (run.signal.aborted) {
                    turn.state = 'stopped'
                    return { status: 'sent', saved: persisted, notice }
                }
                runFolder = folders.folder
                assistantFolder = folders.assistantFolder
                if (folders.missing && utilityConversation.runId === run.id) {
                    // Loaded here so importing this module does not pull the browser-only alert graph into node-side importers.
                    const { alertToast } = await import('../../alert')
                    alertToast(language.utility.folderNotFoundNotice)
                }
            }
            // The assistant's folder grants are held only by a run that has no workspace folder of its own: a workspace with a
            // consented folder (present or missing) pauses them, and a workspace with no folder on this device does not. The
            // handles are minted here, for this run's assistant alone, and closed in the `finally` below.
            const grantsPaused = grantsPausedFor({ workspaceFolder: workspaceId !== null && resolvedKind !== 'not-bound', toolFree })
            let runGrants: ToolLoopGrants | null = null
            if (grantSubject !== null && grantsPaused === null && grantsAvailable()) {
                const opened = await openRunGrants(grantSubject, conversationId, grantRun)
                runGrants = opened.grants
                if (opened.notices.length > 0 && utilityConversation.runId === run.id) {
                    // Told only once shown for this chat, so a chat switch during the open does not swallow the notice.
                    for (const key of opened.told) {
                        toldGrantRefusals.add(key)
                    }
                    utilityConversation.serverNotices = [...utilityConversation.serverNotices, ...opened.notices]
                }
                if (run.signal.aborted) {
                    turn.state = 'stopped'
                    return { status: 'sent', saved: persisted, notice }
                }
            }
            // The folder and the advertised set that holds its tools are set together by `applyTurnScope`, in the same step
            // as the scope is built, so no call sees one without the other.
            // Only a run bound to an assistant whose app-data switch is on is an app-data run. The read tools are advertised and the
            // loop registered in this one synchronous step, so a call never meets one without the other; `allowed` re-reads the switch
            // at every call, so turning it off, or deleting the assistant, refuses the run's next call.
            // `readsEpochAtStart` is the assistant record's reads epoch read in this same step (not the screen-binding latch
            // `readingEpochAtStart`): the run and its conversation grants count only while the record still carries it, so an off
            // then on that no call saw also ends them. A stored epoch that is not a string starts no app-data run.
            const assistantId = prepared.assistantId
            const readsEpochAtStart = assistantId === null ? null : findAssistant(assistantId)?.readsEpoch ?? null
            const readsEpochHeld = (id: string): boolean => readsAppDataFor(id) && findAssistant(id)?.readsEpoch === readsEpochAtStart
            const approvesEverything = async (loop: ToolLoopState): Promise<boolean> => await runAutoApprove(loop, undefined) === 'everything'
            const appDataInput: AppDataRunInput | null = !toolFree && assistantId !== null && readsEpochAtStart !== null && readsAppDataFor(assistantId)
                ? {
                    target: appDataTargetAtStart,
                    asker: createAppDataAsker({ signal: run.signal, onUserWait: keepAlive.wait, stillWanted: () => readsEpochHeld(assistantId), onStop: () => { abortUtilityRun(run.id) }, offerConversation: true, autoApproved: () => approvesEverything(toolLoop) }),
                    autoApproved: () => approvesEverything(toolLoop),
                    allowed: () => readsEpochHeld(assistantId),
                    grantKey: { conversationId, assistantId, readsEpoch: readsEpochAtStart },
                    ...(readingEpochAtStart === null ? {} : { targetHeld: () => readingEpoch() === readingEpochAtStart }),
                }
                : null
            // Suggestions are offered only to a saved run that reads app data: a card is read back from the stored turn.
            const propose = appDataInput !== null && persisted
            // The checklist is offered in either kind of run under the same switch and format gate, unless the stored value is
            // one this build cannot read; sub-tasks and reminders only where the pure tools are.
            const pureAllowed = pureToolsAllowed(preset.model, builtinToolsEnabled(), ownServerToolsEnabled() ? { proxyFormat: effectiveProxyFormat(preset.connectionPin, db) } : undefined)
            const scopeInput = assembleRunScope({ mode, workspaceId, toolFree, folder: runFolder, assistantFolder, pureAllowed, checklistAllowed: pureAllowed && checklistAtStart.unreadable !== true, subTasks: subTasksEnabled(), canRemind: canNotify().ok, appData: appDataInput !== null, propose, ...(workspaceId === null ? { loose: { skills, servers: serverTools } } : { skills, scripts: scriptTools, servers: serverTools }), grants: runGrants })
            const delegate = scopeInput.delegate === true
            const scope = buildTurnScope({
                ...scopeInput,
                streamingPolicy: (tools) => streamingPolicy(tools)
                    || streamsWithTools({ pin: preset.connectionPin, model: getModelInfo(preset.model), proxyFormat: effectiveProxyFormat(preset.connectionPin, db), simplifiedToolUse: db.simplifiedToolUse }),
            })
            applyTurnScope(toolLoop, scope)
            // The notice is shown only when the run would otherwise have had tools: a workspace, the built-in switch, or an
            // assistant that reads app data.
            if (toolFree && utilityConversation.runId === run.id && (workspaceId !== null || loose || builtinToolsEnabled() || (assistantId !== null && readsAppDataFor(assistantId)))) {
                utilityConversation.serverNotices = [isPluginModel(preset.model)
                    ? { key: 'plugin-model-no-tools', text: language.pluginModelNoTools }
                    : isOpenRouterInstruct(preset.model, db.useInstructPrompt)
                        ? { key: 'openrouter-instruct-no-tools', text: language.openRouterInstructNoTools }
                        : { key: 'model-type-no-tools', text: language.modelTypeNoTools }]
            }
            if (appDataInput !== null) {
                registerAppDataRun(toolLoop, appDataInput)
            }
            if (propose) {
                const saved = getSavedConversation(conversationId)
                irisSink = createIrisCardSink({
                    limit: readIrisCardLimit(db),
                    storedPending: saved === undefined ? 0 : pendingCount(saved),
                    toolLimits: { delete: readIrisPendingDeleteLimit(db), create: readIrisPendingCreateLimit(db) },
                    storedByTool: { delete: saved === undefined ? 0 : pendingCountOf(saved, IRIS_DELETE_TOOL), create: saved === undefined ? 0 : pendingCountOf(saved, IRIS_CREATE_TOOL) },
                    turnBytesLimit: limits.turnBytes,
                    signal: run.signal,
                    allowed: () => stillAllowed(toolLoop),
                })
                registerIrisProposalSink(toolLoop, irisSink.sink)
            }
            // Reported or estimated tokens of the attempt in flight that the conversation's usage does not hold yet; the sink moves them there.
            let runReported = 0
            // The same for a sub-task's request in flight; it is zeroed when that request's usage lands in the conversation.
            let childReported = 0
            if (delegate) {
                registerDelegateSink(toolLoop, {
                    mode,
                    request: (rest, signal) => requestWithPreset(preset, rest, signal),
                    instructions: preset.instructions,
                    persona: preset.persona,
                    maxTokens: preset.maxTokens,
                    temperature: preset.temperature,
                    usage: (entry) => {
                        addUsageTo(conversationId, entry)
                        childReported = 0
                    },
                    progress: (reported) => {
                        childReported = reported
                    },
                })
            }
            // The first round's prompt size of the main request (input and cache), and the compaction point it was sent with.
            // The usage meter sums every tool round, so only the first round is the size of one prompt.
            let firstRound: number | null = null
            // True when workspace context rules put text in this prompt that the next send may not carry: a size measured with
            // it, or the incremental size shortcut, would be wrong for the next send.
            let hookVaries = false
            // True when the main request carries an assistant-memory block: it changes from send to send, so a size measured with
            // it must not be kept as the size of the turns alone.
            let memoryVaries = false
            let sentThrough: string | null = priorThrough
            let pendingBudget: Promise<'go' | 'stop'> | null = null
            const askInRun = async (): Promise<'go' | 'stop'> => {
                const used = usedTokens(utilityConversation.usage) + runReported + childReported
                const limit = capLimit(utilityConversation.cap)
                if (limit === null || !capReached(used, utilityConversation.cap)) {
                    return 'go'
                }
                const keepGoing = await whileAsking(keepAlive, () => activePrompts().confirmCap({ phase: 'in-run', used, limit, signal: run.signal, run: askingRunLines(conversationId, mode, workspaceId, prepared.assistantId) }))
                if (!keepGoing || run.signal.aborted || utilityConversation.conversationId !== conversationId) {
                    abortUtilityRun(run.id)
                    return 'stop'
                }
                // The answer came after a park or stop: Continue writes no cap on a page that cannot keep it.
                if (utilityCannotSave() !== null) {
                    return stopForSave()
                }
                // Continue keeps this run and its allowance; grants are not touched.
                applyCap(conversationId, continueCap(used, utilityConversation.cap))
                return 'go'
            }
            toolLoop.budget = async () => {
                if (run.signal.aborted || utilityConversation.conversationId !== conversationId) {
                    return 'stop'
                }
                if (utilityCannotSave() !== null) {
                    return stopForSave()
                }
                // Parallel tool calls of one round share one question. A question that throws ends the run as stopped.
                try {
                    pendingBudget ??= askInRun().finally(() => {
                        pendingBudget = null
                    })
                    return await pendingBudget
                } catch {
                    abortUtilityRun(run.id)
                    return 'stop'
                }
            }
            // The last check before a call reaches its client, after the approval and cap waits.
            toolLoop.dispatchGate = () => utilityCannotSave() === null ? 'go' : stopForSave()
            // The main request's sink: the usage, and the size of one prompt: the first round's when rounds were reported,
            // else the reported or estimated total. A summary request's sink adds usage only, so it never sets the last prompt.
            const applyUsage = (entry: UsageSinkEntry): void => {
                runReported = 0
                addUsageTo(conversationId, entry)
                const sent: LastPrompt | null = firstRound !== null
                    ? { tokens: firstRound, source: 'reported' }
                    : entry.reported !== null
                        ? { tokens: entry.reported.input + entry.reported.cacheRead + entry.reported.cacheWrite, source: 'reported' }
                        : entry.estimated !== null ? { tokens: entry.firstPrompt ?? entry.estimated.input, source: 'estimate' } : null
                // A size measured under an earlier compaction no longer describes what the next send carries.
                if (sent !== null && utilityConversation.conversationId === conversationId && (sendingCompaction()?.through ?? null) === sentThrough) {
                    // A size measured with the pinned skill text does not describe the turns alone: the next send estimates in full.
                    if (pinnedSkill === null && hookVaries === false && memoryVaries === false) {
                        utilityConversation.lastPrompt = sent
                        persistLastPrompt(conversationId)
                    }
                    else {
                        utilityConversation.lastPrompt = null
                        clearStoredLastPrompt(conversationId)
                    }
                }
            }
            // A conversation server grant is offered and honoured only for the conversation now open (#1265).
            noteActiveConversation(toolLoop.conversation.key)
            if (workspaceId !== null) {
                toolLoop.workspace = { id: workspaceId }
            }
            // Every run that can call a tool reports its steps and ends after repeated failures, with or without a workspace.
            toolLoop.maxConsecutiveErrors = TOOL_LOOP_MAX_CONSECUTIVE_ERRORS
            // A step of a run that New replaced or a later turn superseded can no longer reach the list.
            toolLoop.onStep = (step) => {
                runSteps.push(storedStep(step))
                if (utilityConversation.runId === run.id) {
                    utilityConversation.steps.push(step)
                }
            }
            let instructions = ''
            if (workspaceId !== null) {
                const built = await buildWorkspaceInstructions(workspaceId, { librarySkills: skills, toggles: runInstructionToggles(workspaceId) })
                instructions = built.text
                if (utilityConversation.runId === run.id) {
                    utilityConversation.instructions = { truncated: built.truncated, damaged: built.damaged, agentsPaths: built.agentsPaths, skills: built.skills }
                }
            }
            else if (!toolFree && skills.length > 0) {
                instructions = librarySkillIndex(skills, 'chat')
            }
            // The pinned skill is read now, through the live read_skill gate, and joins this run's instructions only. A skill
            // switched off since the pin is refused here, and the run ends without a request. The text goes into `instructions`
            // before `assemble` is defined, so the size estimate and the compaction check count it.
            if (pinnedSkill !== null) {
                const skillBlock = await readPinnedSkill(workspaceId ?? LOOSE_SCOPE, pinnedSkill)
                if (run.signal.aborted) {
                    turn.state = 'stopped'
                    return { status: 'sent', saved: persisted, notice }
                }
                if (skillBlock === null) {
                    failedTurn(turn, fillLang(language.utility.slash.skillReadFailed, { name: pinnedSkill }))
                    return { status: 'sent', saved: persisted, notice }
                }
                instructions = [instructions, skillBlock].filter((part) => part !== '').join('\n\n')
            }
            // Workspace context rules join the system prompt in a fixed order: the before-send rules of this message, the
            // run-start rules, then what an earlier reply or run end queued for this conversation.
            if (workspaceId !== null) {
                const runStart = hookContextAt(getWorkspacePolicyView(workspaceId).hooks, 'run-start', { mode })
                const queuedItems: readonly HookContextItem[] = queuedHookContext !== null && queuedHookContext.key === hookKey ? queuedHookContext.items : []
                hookVaries = prepared.hookContext.length > 0 || queuedItems.length > 0
                const hookItems = [...prepared.hookContext, ...runStart, ...queuedItems]
                if (hookItems.length > 0) {
                    instructions = [instructions, hookSystemBlock(hookItems)].filter((part) => part !== '').join('\n\n')
                    if (utilityConversation.runId === run.id && utilityConversation.instructions !== null) {
                        utilityConversation.instructions = { ...utilityConversation.instructions, hookLabels: hookItems.map((item) => item.label) }
                    }
                }
            }
            // Automatic compaction (MC-7202, MC-7205c, MC-7206): before the main request and after the pre-send cap gate, never
            // inside the tool loop. The prompt is sized as it would be sent; at 80% of the model's window a summary replaces the
            // older turns in what is sent (the stored turns are untouched). An unknown window never compacts.
            const userMessage: UtilityPromptTurn = { role: 'user', content: text }
            let through = priorThrough
            let summary = priorThrough !== null && priorCompaction !== null ? priorCompaction.summary : undefined
            // The outcome note of reminder cards is derived at each assembly and exists only in this request: never in a stored
            // turn, the screen or a summary request (those read `priorShown` directly).
            const priorCards = new Map<string, readonly ReminderCard[]>()
            for (const meta of utilityConversation.turnMeta.slice(0, keepTurns)) {
                if (meta.reminderCards !== undefined) {
                    priorCards.set(meta.id, meta.reminderCards)
                }
            }
            // The suggestion-card notes load only when some earlier turn holds a readable `irisCards` member.
            const holdsIrisCards = getSavedConversation(conversationId)?.turns.some((stored) => priorIds.includes(stored.id) && readIrisCardShapes(stored).kind === 'items') === true
            const irisNoteModule = holdsIrisCards ? await import('./conversations/irisCardNote') : null
            const assemble = (memoryBlock = ''): OpenAIChat[] => {
                const notes = reminderNotes({ conversationId, priorIds, memoryCards: priorCards, through, canNotify })
                const irisNotes = irisNoteModule?.irisCardNotes({ conversationId, priorIds, through })
                // A turn's suggestion lines follow its reminder lines.
                const byTurn = new Map(notes.byTurn)
                for (const [id, lines] of irisNotes?.byTurn ?? []) {
                    const before = byTurn.get(id)
                    byTurn.set(id, before === undefined || before === '' ? lines : `${before}\n${lines}`)
                }
                const afterSummary = [notes.afterSummary, irisNotes?.afterSummary ?? ''].filter((part) => part !== '').join('\n')
                const noted = summary !== undefined && afterSummary !== '' ? `${summary}\n\n${afterSummary}` : summary
                return assembleUtilityPrompt(preset, [...promptTurnsAfter(priorShown, priorIds, through, byTurn), userMessage], instructions, noted, preset.persona, checklistBlock, memoryBlock)
            }
            // Keyed on the send's copy, not the live preset: a pin removed mid-send must not move a later count to the global tokenizer.
            const estimate = (messages: readonly OpenAIChat[]): Promise<number> => estimatePrompt(messages, preset.connectionPin !== null)
            const contextWindow = getModelContextLimit(getModelInfo(preset.model), db)
            // The size of the prompt without any memory block, once measured; null while the window is unknown.
            let sizeWithoutMemory: number | null = null
            if (contextWindow !== undefined) {
                const lastShown = priorShown[priorShown.length - 1]
                const last = utilityConversation.lastPrompt
                // A run with a pinned skill sizes the whole prompt: the incremental path never sees the skill text.
                const promptSize = pinnedSkill === null && hookVaries === false && last !== null && again === null && lastShown !== undefined && lastShown.role === 'assistant' && lastShown.content !== ''
                    // The checklist block is added on top of the stored size: that size already holds the previous send's block, so this
                    // can overestimate by at most one block, which is safe for the 80% check.
                    ? last.tokens + await estimate([{ role: 'assistant', content: lastShown.content }, userMessage])
                        + (checklistBlock === '' ? 0 : await estimate([{ role: 'system', content: checklistBlock }]))
                    : await estimate(assemble())
                let size = promptSize
                const ids = [...priorIds, userTurn.id]
                const target = shouldAutoCompact(promptSize, contextWindow)
                    ? compactionTarget(ids, [...priorShown.map((shown) => shown.role), 'user'], through)
                    : null
                if (target !== null) {
                    utilityConversation.compacting = true
                    let outcome: CompactionOutcome
                    try {
                        const fromIndex = through === null ? 0 : priorIds.indexOf(through) + 1
                        outcome = await runCompaction(run, conversationId, mode, preset, limits, target, {
                            previousSummary: through === null ? null : summary ?? null,
                            turns: priorShown.slice(fromIndex, target.coveredTo + 1).filter(carriesSummaryText),
                        })
                    }
                    finally {
                        if (utilityConversation.conversationId === conversationId) {
                            utilityConversation.compacting = false
                        }
                    }
                    if (outcome.status === 'aborted') {
                        turn.state = 'stopped'
                        return { status: 'sent', saved: persisted, notice }
                    }
                    if (outcome.status === 'stored') {
                        through = target.through
                        summary = outcome.compaction.summary
                        size = await estimate(assemble())
                        if (utilityConversation.conversationId === conversationId) {
                            utilityConversation.compactionNote = 'compacted'
                        }
                    }
                    else if (utilityConversation.conversationId === conversationId) {
                        utilityConversation.compactionNote = 'failed'
                    }
                }
                if (overWindow(size, contextWindow) && utilityConversation.conversationId === conversationId) {
                    utilityConversation.promptTooLong = true
                }
                sizeWithoutMemory = size
            }
            // Assistant memory: recalled after the compaction decision, which never sees the block. A failed recall sends the
            // request without memory and shows nothing to the user.
            let memoryItems: RecalledItem[] = []
            if (prepared.memoryReader !== null) {
                const memoryReader = prepared.memoryReader
                try {
                    const earlier = priorShown.filter((shownTurn) => shownTurn.role === 'user' && shownTurn.content !== '').slice(-2).map((shownTurn) => shownTurn.content)
                    const recalled = await recallMemory({
                        reader: memoryReader,
                        askingConversationId: conversationId,
                        query: { newest: text, earlier },
                        limits: storedRecallLimits(),
                        countTokens: (block) => estimate([{ role: 'system', content: block }]),
                    })
                    memoryItems = recalled.items
                    // Memory is dropped first: a block that would put the prompt over the window is not sent.
                    if (recalled.block !== '' && contextWindow !== undefined && sizeWithoutMemory !== null
                        && overWindow(sizeWithoutMemory + await estimate([{ role: 'system', content: recalled.block }]), contextWindow)) {
                        memoryItems = []
                    }
                }
                catch (error) {
                    console.error(error)
                    memoryItems = []
                }
            }
            sentThrough = through
            // The queued context rides exactly one main request: cleared here, in the same synchronous step as the request, so
            // a send that ended earlier (stop during the summary, listing abort) keeps it for the next one.
            if (queuedHookContext !== null && queuedHookContext.key === hookKey) {
                queuedHookContext = null
            }
            // The memory block is checked against the live data and rendered in this same synchronous step as the request, so
            // nothing deleted, disabled or switched off before it is sent can still be in it. A failure here follows the rule
            // of the recall: the request goes without memory and nothing is shown.
            let memoryBlock = ''
            if (prepared.memoryReader !== null) {
                const memoryReader = prepared.memoryReader
                try {
                    const survivors = revalidate(memoryReader, conversationId, memoryItems)
                    const block = renderMemoryBlock(survivors, memoryReader.owner.kind)
                    const built = survivors.length > 0 ? usedMemoryMember(memoryReader, survivors, (item) => itemCrossesPlace(memoryReader, item)) : null
                    memoryBlock = block
                    usedMemory = built
                    if (built !== null) {
                        assistantMeta.usedMemory = built
                    }
                }
                catch (error) {
                    console.error(error)
                    memoryBlock = ''
                    usedMemory = null
                }
            }
            memoryVaries = memoryBlock !== ''
            const typed = typedNow(preset)
            const result = await requestWithPreset(preset, {
                formated: assemble(memoryBlock),
                bias: {},
                tools: scope.tools,
                toolLoop,
                noMultiGen: true,
                useStreaming: scope.useStreaming,
                liveRunStream: true,
                maxTokens: preset.maxTokens,
                temperatureOverride: preset.temperature,
                extractJson: '',
                noJsonSchema: true,
                usagePurpose: mode,
                shownReply: true,
                usageSink: applyUsage,
                usageProgress: (soFar, estimated) => {
                    runReported = soFar.input + soFar.output + soFar.cacheRead + soFar.cacheWrite
                    // An estimated sum is no reported prompt size.
                    if (!estimated) {
                        firstRound ??= soFar.input + soFar.cacheRead + soFar.cacheWrite
                    }
                },
            }, run.signal)
            announceStream(result, typed, preset, shown, run.signal)
            await settleTurn(result, turn, run.signal, activity)
            // The loop's own cap text names rounds, so a turn the error cap ended gets its own text.
            if (turn.state === 'failed' && toolLoop.capped === true) {
                if (toolLoop.errorCapped === true) {
                    turn.error = fillLang(language.utility.errorCapped, { errors: TOOL_LOOP_MAX_CONSECUTIVE_ERRORS })
                    turn.capped = 'errors'
                }
                else {
                    // The provider's cap text carries the default limit; the stored text names the limit this reply ran under.
                    turn.error = capTextFor(toolLoop)
                    turn.capped = 'rounds'
                }
            }
            // Invariant: after the capped block, so a run ended because the page cannot save always shows that cause and
            // is never offered Continue, whatever else ended it too. The text received so far is kept.
            if (stoppedForSave) {
                failedTurn(turn, language.utility.failureCannotSave)
                delete turn.capped
            }
            if (workspaceId !== null && turn.state === 'done' && utilityConversation.runId === run.id && utilityConversation.conversationId === conversationId) {
                queueHookContext(hookKey, hookContextAt(getWorkspacePolicyView(workspaceId).hooks, 'after-reply', { mode, text: turn.content }))
            }
        }
        catch (error) {
            if (run.signal.aborted) {
                turn.state = 'stopped'
            }
            else {
                failedTurn(turn, errorText(error))
            }
            if (stoppedForSave) {
                failedTurn(turn, language.utility.failureCannotSave)
                delete turn.capped
            }
        }
        finally {
            // First, with no await: the grant handles are dropped and the run stops counting even if a later statement throws.
            // The close is issued before the count ends; the run's loop has ended, so no handle of it acts after this.
            if (grantRun.run !== null) {
                void closeFolderRun(grantRun.run).catch(() => { })
            }
            if (grantSubject !== null) {
                folderGrantRunEnded(grantSubject)
            }
            run.end()
            // The run's allowance ends with it: Stop, an error, a cap and a cost stop all land here, before any await. The
            // held reference is cleared only if it is still this run's, because an aborted run can unwind after the next began.
            if (allowanceState !== null) {
                endRunServerClients(allowanceState)
                endAllowance(allowanceState)
                if (heldRun !== null && heldRun.state === allowanceState) {
                    heldRun = null
                }
            }
            // The run-end rules queue context for the next send; skipped when a newer run or another conversation took over.
            if (workspaceId !== null && utilityConversation.runId === run.id && utilityConversation.conversationId === conversationId) {
                const outcome = turn.capped === 'rounds' ? 'capped-rounds'
                    : turn.capped === 'errors' ? 'capped-errors'
                        : turn.state === 'done' || turn.state === 'stopped' || turn.state === 'failed' ? turn.state : null
                if (outcome !== null) {
                    queueHookContext(hookKey, hookContextAt(getWorkspacePolicyView(workspaceId).hooks, 'run-end', { mode, outcome }))
                }
            }
            // The run's approval-log entries are written at its end; not awaited, and a failure never changes the run's end.
            void import('../mcp/toolAudit').then(({ flushAudit }) => flushAudit()).catch(() => { })
            // The remembered library zip is dropped when a workspace run ends. A read that a Stop abandoned mid-load can still
            // store its zip after this; it is then dropped when the next workspace run ends. Only a run with a workspace can
            // read one, and the reader module (which loads the app store) is not loaded for a run that has none.
            // Not awaited: nothing between the reply settling and the settled write below may wait, because a frozen hidden
            // page may run no loading task until it is shown, and the turn would stay unstored with the keep-alive held. A
            // clear that lands after the next run memoised a zip only costs that run a re-read. A reader that cannot load
            // holds no zip.
            if (workspaceId !== null) {
                void import('./library/libraryRead').then(({ clearLibraryReadMemo }) => clearLibraryReadMemo()).catch(() => { })
            }
            if (utilityConversation.runId === run.id) {
                utilityConversation.runId = null
            }
        }
        return { status: 'sent', saved: persisted, notice }
    }
    finally {
        try {
            persistSettled()
        }
        finally {
            // After the settled write and before the run's token ends: a hidden page then holds the save before the
            // service could let go.
            keepAlive.settled()
        }
        // "Auto-approve everything" also applies the reply's suggestion cards (MC-17073), once the stored turn holds them and the
        // run has ended. A stopped or failed reply leaves its cards for the user. Not awaited: the send has settled.
        if (persisted && turn.state === 'done' && (irisSink?.items().length ?? 0) > 0) {
            const everything = async (): Promise<boolean> => await effectiveAutoApprove(`${mode}:${conversationId}`, prepared.assistantId) === 'everything'
            void everything().then(async (on) => {
                if (on) {
                    const { autoApplyTurnCards } = await import('../../iris/irisCardApply')
                    await autoApplyTurnCards(conversationId, assistantMeta.id, everything)
                }
            }).catch((error: unknown) => { console.error('Iris: The suggestions could not be applied:', error) })
        }
    }
}

/**
 * Continues a turn a tool-loop cap ended: only with no live run and a capped assistant turn last. The same user message
 * is sent again through the whole send order; on a saved conversation the capped pair is removed and the resend appended
 * in one writer assignment, and only after every refusing check has passed, so a refused resend leaves the stored pair.
 * An unsaved conversation is spliced in memory only.
 */
export async function continueUtility(presetId: string, options?: SendOptions): Promise<SendResult> {
    if (utilityConversation.runId !== null) {
        return refused('busy', '')
    }
    const turns = utilityConversation.turns
    const last = turns[turns.length - 1]
    const asked = turns[turns.length - 2]
    const lastMeta = utilityConversation.turnMeta[turns.length - 1]
    const askedMeta = utilityConversation.turnMeta[turns.length - 2]
    if (last === undefined || last.role !== 'assistant' || last.capped === undefined || asked === undefined || asked.role !== 'user'
        || lastMeta === undefined || askedMeta === undefined) {
        return refused('stale', '')
    }
    return await runSend(presetId, asked.content, { userTurnId: askedMeta.id, assistantTurnId: lastMeta.id }, options?.surface)
}

/** Stops the live run, keeping the text received so far. */
export function stopUtility(): void {
    if (utilityConversation.runId !== null) {
        abortUtilityRun(utilityConversation.runId)
    }
}

/** The ids, roles and compaction point of the shown turns, as a compaction target is judged from them. */
function compactionView(): { ids: string[], roles: ('user' | 'assistant')[], through: string | null } {
    const compaction = sendingCompaction()
    return {
        ids: utilityConversation.turnMeta.map((meta) => meta.id),
        roles: utilityConversation.turns.map((shown) => shown.role),
        through: compaction === null ? null : compaction.through,
    }
}

export type CompactNowReason = 'no-preset' | 'running' | 'read-only' | 'too-few' | 'refused' | 'preset-damaged' | 'pin'

export interface UtilityCompactionView {
    /** The id of the last turn the current summary covers, or null. */
    through: string | null
    note: CompactionNote | null
    /** The last send's prompt was still over the model's window; it can show beside a 'failed' note. */
    tooLong: boolean
    compacting: boolean
    canCompactNow: boolean
    /** Why Compact now is off, or null when it is on. */
    compactNowReason: CompactNowReason | null
    /** Whether the chosen preset's model has a known context window (false when no preset is chosen). */
    windowKnown: boolean
    /** The named refusal a damaged preset or a refused pin gives, with the preset the manager should open; null otherwise. */
    refusal: { text: string, presetId: string } | null
}

/** Whether the workspace's rules are locked (unreadable by this build), which refuses every send and Compact now. */
function workspaceHooksLocked(workspaceId: string | null): boolean {
    return workspaceId !== null && getWorkspacePolicyView(workspaceId).hooks.state === 'locked'
}

/**
 * The preset Compact now and its screen state run on (the automatic compaction takes the send's already resolved preset): the bound assistant's own preset, as a send does,
 * else `presetId`. A bound conversation whose assistant does not resolve yields null, which every caller treats as refused.
 */
function compactionPresetId(presetId: string): string | null {
    const assistantId = utilityConversation.assistantId
    if (assistantId === null) {
        return presetId
    }
    const assistant = findAssistant(assistantId)
    return assistant === undefined || assistant.presetId === null || !assistantAcceptsWork(assistantId) ? null : assistant.presetId
}

/** What the screen shows about compaction for the open conversation and the chosen preset. */
export function getUtilityCompaction(): UtilityCompactionView {
    const db = DBState.db
    const effectiveId = compactionPresetId(utilitySelection.presetId)
    // Summaries are persona-neutral. The resolver is synchronous and writes nothing, so this stays safe in a derived state.
    const resolved = effectiveId === null ? null : resolvePresetCopy(db, effectiveId, { kind: 'none' })
    const preset = foundOf(resolved)
    const view = compactionView()
    const workspaceId = utilityConversation.workspaceId
    let reason: CompactNowReason | null = null
    let refusal: UtilityCompactionView['refusal'] = null
    if (effectiveId === null) {
        // The bound assistant is gone, unreadable or being deleted: the conversation is read-only, not missing a preset.
        reason = 'read-only'
    }
    else if (preset === undefined) {
        reason = 'no-preset'
    }
    else if (utilityConversation.runId !== null || utilityConversation.preparing) {
        reason = 'running'
    }
    else if (utilityConversation.readOnly !== null || (workspaceId !== null && !hasWorkspace(workspaceId))) {
        reason = 'read-only'
    }
    else if (uncoveredCount(view.ids, view.through) < COMPACT_NOW_MIN_TURNS || compactionTarget(view.ids, view.roles, view.through) === null) {
        reason = 'too-few'
    }
    else if (resolved.ok === false && resolved.reason !== 'gone' && resolved.reason !== 'model-refused') {
        // A damaged preset or a refused pin: named, with the way to fix it, because the button path never shows an engine refusal.
        reason = resolved.reason === 'damaged' ? 'preset-damaged' : 'pin'
        refusal = { text: resolved.text, presetId: resolved.presetId }
    }
    else if (resolved.ok === false || !utilityAvailable() || workspaceHooksLocked(workspaceId)) {
        reason = 'refused'
    }
    return {
        through: view.through,
        note: utilityConversation.compactionNote,
        tooLong: utilityConversation.promptTooLong,
        compacting: utilityConversation.compacting,
        canCompactNow: reason === null,
        compactNowReason: reason,
        windowKnown: preset !== undefined && getModelContextLimit(getModelInfo(preset.model), db) !== undefined,
        refusal,
    }
}

/** The preset a resolution looked up: the found one of a success or of any refusal after the lookup; none for a missing preset. */
function foundOf(resolved: PresetResolution | null): TaskPreset | undefined {
    if (resolved === null) {
        return undefined
    }
    if (resolved.ok === true) {
        return resolved.found
    }
    return resolved.reason === 'gone' ? undefined : resolved.found
}

/**
 * Summarizes the older turns of the open conversation now (Compact now). It covers every turn before the newest user
 * turn that the current summary does not, so it needs at least `COMPACT_NOW_MIN_TURNS` such turns and no live run. It is
 * a run of its own: Stop aborts it, and a delete of the conversation aborts it and stores nothing.
 */
export async function compactUtilityNow(presetId: string): Promise<'stored' | 'failed' | 'aborted' | 'refused' | 'page-parked' | 'saving-stopped'> {
    const db = DBState.db
    // A summary this page cannot keep is not paid for. Nothing is awaited between this check and the run's first write.
    const cannotSave = utilityCannotSave()
    if (cannotSave !== null) {
        return cannotSave === 'stopped' ? 'saving-stopped' : 'page-parked'
    }
    if (utilityConversation.runId !== null || utilityConversation.preparing || utilityConversation.readOnly !== null) {
        return 'refused'
    }
    const effectiveId = compactionPresetId(presetId)
    const boundAssistantId = utilityConversation.assistantId
    // Summaries are persona-neutral: no persona is carried into this copy. Any refusal (missing, damaged, model, pin) stops
    // before a run starts; the entry gate stays the binding check for a pin that changes after this point.
    const resolved = effectiveId === null ? null : resolvePresetCopy(db, effectiveId, { kind: 'none' })
    if (resolved === null || resolved.ok === false || !utilityAvailable()) {
        return 'refused'
    }
    const preset = resolved.copy
    const workspaceId = getUtilityWorkspace()
    if (workspaceId !== null && !hasWorkspace(workspaceId)) {
        return 'refused'
    }
    // Rules this build cannot read lock this request like every send; no wait sits between this check and the request.
    if (workspaceHooksLocked(workspaceId)) {
        return 'refused'
    }
    const view = compactionView()
    const target = compactionTarget(view.ids, view.roles, view.through)
    if (target === null || uncoveredCount(view.ids, view.through) < COMPACT_NOW_MIN_TURNS) {
        return 'refused'
    }
    const mode = getUtilityMode()
    const limits = readUtilityLimits(db)
    const conversationId = utilityConversation.conversationId
    const run = startUtilityRun(conversationId)
    if (run === null) {
        return 'refused'
    }
    utilityConversation.runId = run.id
    utilityConversation.compactionNote = null
    utilityConversation.promptTooLong = false
    utilityConversation.compacting = true
    // Begun in the same synchronous stretch as the run, before the first wait, while the page is still visible.
    const keepAlive = createPageRunKeepAlive()
    keepAlive.start()
    let ended: 'stored' | 'failed' | 'aborted' | 'refused' | null = null
    try {
        // Only plugins the user allowed see a summary of a conversation that has a workspace, is Hybrid or is bound to an assistant (MC-3378, MC-7886, MC-13550, MC-17220).
        if ((workspaceId === null && looseToolsTicked()) || guardsRequests(mode, workspaceId, boundAssistantId)) {
            limitInterceptorsFor(run.signal)
        }
        const current = sendingCompaction()
        const turns = utilityConversation.turns.slice(target.coveredFrom, target.coveredTo + 1).map(labelledTurn).filter(carriesSummaryText)
        const outcome = await runCompaction(run, conversationId, mode, preset, limits, target, { previousSummary: current === null ? null : current.summary, turns })
        ended = outcome.status
        if (utilityConversation.conversationId === conversationId) {
            utilityConversation.compactionNote = outcome.status === 'stored' ? 'compacted' : outcome.status === 'failed' ? 'failed' : null
        }
        return outcome.status
    }
    finally {
        try {
            keepAlive.settled()
        }
        finally {
            // A failed summary records no outcome: the closing card's failure copy speaks of a reply, and the
            // conversation's turns are untouched; the screen shows the compaction note instead.
            keepAlive.finish(ended === 'aborted' ? 'stopped' : undefined)
        }
        if (utilityConversation.conversationId === conversationId) {
            utilityConversation.compacting = false
        }
        run.end()
        if (utilityConversation.runId === run.id) {
            utilityConversation.runId = null
        }
    }
}

/** A New or an open-other asks first when a run is live or the open conversation is unsaved and not empty. */
function needsDiscardAsk(): boolean {
    return utilityConversation.runId !== null || (!isUtilityConversationSaved() && utilityConversation.turns.length > 0)
}

/**
 * True when nothing here needs protecting: no send is being prepared and `needsDiscardAsk` is false, so an entry that
 * replaces the open conversation asks nothing and loses nothing. The startup resume gates on this instead of asking.
 */
export function utilityEngineIdle(): boolean {
    return !utilityConversation.preparing && !needsDiscardAsk()
}

/**
 * Starts a new conversation. `confirmDiscard` must agree first when a run is live or the open conversation is unsaved and
 * not empty; a live run is aborted (a saved conversation keeps the partial turn it stored) and its late text can no longer
 * reach the new conversation. Resolves true when the conversation was cleared.
 */
export async function newUtilityConversation(confirmDiscard: () => Promise<boolean>): Promise<boolean> {
    if (needsDiscardAsk() && !(await confirmDiscard())) {
        return false
    }
    stopUtility()
    clearOpenConversation()
    return true
}

/**
 * Makes `mode` the open mode for an entry. A mode outside `RUNNABLE_MODES` changes nothing and asks nothing. The current
 * mode is true. Unlocked (an empty idle conversation) the mode is set at once. Otherwise a New runs first, with the same ask
 * (`newUtilityConversation`, which also holds the end-of-allowance hooks); declined changes nothing and resolves false.
 * A side chat is never kept by an entry, even in the same mode: it is locked, so it leaves through New with the same ask.
 */
export async function enterUtilityMode(mode: string, confirmDiscard: () => Promise<boolean>): Promise<boolean> {
    if (!RUNNABLE_MODES.includes(mode)) {
        return false
    }
    if (utilityConversation.mode === mode && utilityConversation.sideChat.kind === 'none') {
        return true
    }
    // A first send's preparation is not yet a saved conversation to ask about; New here would clear it, then the
    // mode setter would refuse.
    if (utilityConversation.preparing) {
        return false
    }
    if (!isUtilityWorkspaceLocked()) {
        return setUtilityMode(mode)
    }
    if (!(await newUtilityConversation(confirmDiscard))) {
        return false
    }
    return setUtilityMode(mode)
}

function usedMemoryMetaOf(turn: Turn): { usedMemory?: UsedMemoryMember } {
    const read = readUsedMemory(turn)
    return read.kind === 'list' ? { usedMemory: read.member } : {}
}

/** What the open state shows of a saved conversation: its start time, its turns and the stored identity of each turn. */
function shownStateOf(target: Conversation): { createdAt: number, turns: UtilityTurn[], turnMeta: UtilityTurnMeta[] } {
    return {
        createdAt: target.record.createdAt,
        turns: target.turns.map(shownTurnOf),
        turnMeta: target.turns.map((turn) => ({
            id: typeof turn.id === 'string' ? turn.id : '',
            at: typeof turn.at === 'number' ? turn.at : 0,
            ...(Array.isArray(turn.steps) ? { steps: turn.steps } : {}),
            ...usedMemoryMetaOf(turn),
        })),
    }
}

/**
 * Shows the saved conversation `target` in the open view: every member that derives from the stored record (the start time, the
 * turns and their identities, the usage, the cap, the checklist, the compaction, the last prompt and the read-only reason), and
 * clears the run's steps and the context queued for the next request, which belonged to an older reply. Opening and the reload
 * after another owner's write both go through it, so the two cannot differ on what a record shows. The mode, the workspace and
 * the assistant are not touched here: no writer changes the mode or the workspace after creation, and the assistant, which
 * `bindConversationAssistant` gives a saved conversation once, is set from the record by each caller.
 */
function showRecordOf(target: Conversation): void {
    const shownState = shownStateOf(target)
    utilityConversation.createdAt = shownState.createdAt
    utilityConversation.turns = shownState.turns
    utilityConversation.turnMeta = shownState.turnMeta
    utilityConversation.steps = []
    queuedHookContext = null
    utilityConversation.usage = readUsage(target.record.usage)
    utilityConversation.cap = readCap(target.record.cap)
    utilityConversation.checklist = checklistMirror(readChecklist(target.record.checklist))
    utilityConversation.compaction = readCompaction(target) ?? null
    const storedPrompt = readLastPrompt(target)
    utilityConversation.lastPrompt = storedPrompt === undefined
        ? null
        : { tokens: storedPrompt.tokens, source: storedPrompt.source === 'reported' ? 'reported' : 'estimate' }
    const workspaceId = typeof target.record.workspaceId === 'string' ? target.record.workspaceId : null
    const binding = readAssistantBinding(target.record)
    const assistantGone = binding.kind === 'unreadable' || (binding.kind === 'bound' && !assistantAcceptsWork(binding.id))
    utilityConversation.readOnly = readOnlyReason(target)
        ?? (assistantGone ? 'assistant' : null)
        ?? (workspaceId !== null && !hasWorkspace(workspaceId) ? 'workspace' : null)
}

/**
 * Re-reads the open conversation `id` from its saved copy after a run of another owner (a scheduled run) wrote to it, or the
 * fast-forward took a peer's change to it, so the view equals the stored copy. Synchronous, and only while the open conversation is
 * `id` and neither a send nor a run of this module is going on (`runId` null, not `preparing`); otherwise, or when the conversation
 * is not saved, it changes nothing and answers false. It re-derives the assistant and the record-derived part of the view
 * (`showRecordOf`); the rest of the view stays.
 */
export function reloadOpenConversation(id: string): boolean {
    if (utilityConversation.conversationId !== id || utilityConversation.runId !== null || utilityConversation.preparing) {
        return false
    }
    const target = getSavedConversation(id)
    if (target === undefined) {
        return false
    }
    const binding = readAssistantBinding(target.record)
    utilityConversation.assistantId = binding.kind === 'bound' ? binding.id : null
    showRecordOf(target)
    return true
}

/**
 * Opens the saved conversation `id` (it restores the workspace lock and the preset). The same ask as New first. A
 * conversation this build cannot run opens read-only (`readOnly` names why), and so does one whose workspace is gone.
 */
export async function openUtilityConversation(id: string, confirmDiscard: () => Promise<boolean>): Promise<'opened' | 'declined' | 'unavailable'> {
    if (getSavedConversation(id) === undefined) {
        return 'unavailable'
    }
    if (id === utilityConversation.conversationId) {
        return 'opened'
    }
    if (needsDiscardAsk() && !(await confirmDiscard())) {
        return 'declined'
    }
    const target = getSavedConversation(id)
    if (target === undefined) {
        return 'unavailable'
    }
    stopUtility()
    endHeldAllowance()
    utilityConversation.runId = null
    utilityConversation.activity = null
    utilityConversation.conversationId = target.id
    // A server allowed for the old conversation ends with it; the opened one starts with none.
    noteActiveConversation(null)
    utilityConversation.instructions = null
    utilityConversation.serverNotices = []
    utilityPin.skill = null
    const workspaceId = typeof target.record.workspaceId === 'string' ? target.record.workspaceId : null
    utilityConversation.workspaceId = workspaceId
    const presetRecord = target.record.preset
    utilityConversation.presetName = presetRecord !== null && typeof presetRecord.name === 'string' ? presetRecord.name : null
    if (presetRecord !== null && typeof presetRecord.id === 'string' && DBState.db.taskPresets?.some((preset) => preset.id === presetRecord.id)) {
        utilitySelection.presetId = presetRecord.id
    }
    utilityConversation.compactionNote = null
    utilityConversation.promptTooLong = false
    utilityConversation.compacting = false
    // Only a record mode this build can run is adopted (sound while RUNNABLE_MODES is a subset of UtilityMode); any other
    // record opens read-only and leaves the open mode as it is. Opening never writes the record.
    if (typeof target.record.mode === 'string' && RUNNABLE_MODES.includes(target.record.mode)) {
        utilityConversation.mode = target.record.mode as UtilityMode
    }
    // The binding is read from the record in any mode; an unreadable one, or an id that resolves to no readable assistant,
    // opens read-only (`showRecordOf`). The record is never written here.
    const binding = readAssistantBinding(target.record)
    utilityConversation.assistantId = binding.kind === 'bound' ? binding.id : null
    // Always taken from the record, as a copy: a previous side chat's key never survives an open, and an unreadable key stays a side chat.
    utilityConversation.sideChat = copySideChatRead(readSideChatKey(target.record))
    utilityConversation.sideChatTargetCleared = false
    showRecordOf(target)
    invalidateSpeech('opened')
    return 'opened'
}

/** The answer of `openSideChat` and `startFreshSideChat`: opened or started, the user declined the discard ask, or the assistant cannot start Hybrid or a send is being prepared. */
export type SideChatOpenResult = 'opened' | 'declined' | 'refused'

/**
 * Starts a fresh side chat of (`key`, `assistantId`): an empty, unsaved Hybrid conversation that carries the key until its
 * first send writes it. The full record, if any, is never touched. Refuses with no ask while a send is being prepared or
 * when the assistant cannot start Hybrid; asks the usual discard question when the open conversation needs it.
 */
export async function startFreshSideChat(key: SideChatKey, assistantId: string, confirmDiscard: () => Promise<boolean>): Promise<SideChatOpenResult> {
    if (utilityConversation.preparing || !canStartHybrid(assistantId)) {
        return 'refused'
    }
    if (needsDiscardAsk() && !(await confirmDiscard())) {
        return 'declined'
    }
    // The answer can come after a send began or the assistant went away.
    if (utilityConversation.preparing || !canStartHybrid(assistantId)) {
        return 'refused'
    }
    stopUtility()
    clearOpenConversation()
    // Direct assignments: the setters refuse once the key is set, and no wait separates these from the clear.
    utilityConversation.mode = 'hybrid'
    utilityConversation.assistantId = assistantId
    utilityConversation.sideChat = { kind: 'key', key: copySideChatKey(key) }
    return 'opened'
}

/**
 * Opens the side chat of (`key`, `assistantId`): the one that ran unsaved and has turns, else the newest saved one, else a
 * fresh one. An empty draft of the same pair is not kept, so the full record is offered again until the first send.
 */
export async function openSideChat(key: SideChatKey, assistantId: string, confirmDiscard: () => Promise<boolean>): Promise<SideChatOpenResult> {
    const open = utilityConversation.sideChat
    if (!isUtilityConversationSaved() && utilityConversation.turns.length > 0 && open.kind === 'key' && sameSideChatKey(open.key, key)
        && utilityConversation.assistantId === assistantId) {
        return 'opened'
    }
    let asked = false
    const askOnce = async (): Promise<boolean> => {
        const answer = await confirmDiscard()
        asked = true
        return answer
    }
    const found = findSideChat(key, assistantId)
    if (found !== undefined) {
        const result = await openUtilityConversation(found.id, askOnce)
        if (result !== 'unavailable') {
            return result
        }
    }
    // The found record vanished during the ask: the answer already given stands, and nothing asks twice.
    return startFreshSideChat(key, assistantId, asked ? async () => true : confirmDiscard)
}

/**
 * Delete one. `confirm` is asked first (`running` says a reply is in progress and will be stopped). On Yes, with no wait
 * in between: the conversation's runs are aborted, the open state is cleared if it is this one, and the writer tombstones
 * the id, assigns the list without it and requests a save, so a late settle or estimate of the aborted run does nothing
 * while the tombstone stands. A peer's edit that restores the conversation after the run ended lifts the tombstone; the
 * aborted run never settles a turn there, but its usage (estimated or reported, sub-tasks included) and, when the view was
 * reopened, its last-prompt record may still land in the restored copy after that.
 */
export async function deleteSavedConversation(id: string, confirm: (info: { title: string, running: boolean }) => Promise<boolean>): Promise<boolean> {
    const target = getSavedConversation(id)
    if (target === undefined) {
        return false
    }
    if (!(await confirm({ title: conversationTitle(target), running: utilityRunLive(id) }))) {
        return false
    }
    abortConversationRuns(id)
    if (utilityConversation.conversationId === id) {
        clearOpenConversation()
    }
    return deleteConversation(id)
}

/**
 * Delete all: the same, for every readable conversation the confirm counted. Unreadable ones stay, and so does a conversation
 * the fast-forward added while the question was open. Resolves how many were removed (0 when declined).
 */
export async function deleteAllSavedConversations(confirm: (info: { count: number, running: boolean }) => Promise<boolean>): Promise<number> {
    const targets = readableConversations()
    if (targets.length === 0) {
        return 0
    }
    const counted = new Set(targets.map((conversation) => conversation.id))
    if (!(await confirm({ count: targets.length, running: targets.some((conversation) => utilityRunLive(conversation.id)) }))) {
        return 0
    }
    for (const id of counted) {
        abortConversationRuns(id)
        if (utilityConversation.conversationId === id) {
            clearOpenConversation()
        }
    }
    return deleteAllConversations(counted)
}

/**
 * Whether a reply is running or being prepared in the saved conversation `id` here (the fast-forward waits, with no cap,
 * on a peer change to it). No busy or unwinding period of a conversation may await a commit: that wait would deadlock the
 * page's saves.
 */
export function conversationBusyHere(id: string): boolean {
    return utilityRunLive(id)
        || (utilityConversation.conversationId === id && (utilityConversation.preparing || utilityConversation.runId !== null))
}

/**
 * Whether a run of the saved conversation `id` has not ended yet, aborted or not. The fast-forward waits on it before it
 * lifts the tombstone of a deleted conversation: the aborted run's late settle would otherwise land in the restored copy.
 */
export function conversationUnwindingHere(id: string): boolean {
    return utilityRunUnwinding(id)
}

/**
 * The fast-forward took a peer's deletion of the saved conversation `id`: it is tombstoned first, so no later write re-creates
 * it, then its runs are aborted, and the open view is cleared when it shows this conversation.
 */
export function forgetConversationDeletedElsewhere(id: string): void {
    tombstoneConversation(id)
    abortConversationRuns(id)
    if (utilityConversation.conversationId === id) {
        clearOpenConversation()
    }
}

export type BindAvailability = 'ok' | 'not-saved' | 'read-only' | 'bound' | 'cannot-save' | 'running'

/**
 * Whether the saved conversation `id` can be given an assistant now: the first reason that applies, else 'ok'. Running is the
 * codebase's busy rule: a live run of the conversation, or, for the open one, a send being prepared (a held question included)
 * or a run of this module.
 */
export function bindAvailability(id: string): BindAvailability {
    const saved = getSavedConversation(id)
    if (saved === undefined) {
        return 'not-saved'
    }
    const open = id === utilityConversation.conversationId
    if (readOnlyReason(saved) !== null || (open && utilityConversation.readOnly !== null)) {
        return 'read-only'
    }
    if (readAssistantBinding(saved.record).kind !== 'none') {
        return 'bound'
    }
    if (utilityCannotSave() !== null) {
        return 'cannot-save'
    }
    if (utilityRunLive(id) || (open && (utilityConversation.preparing || utilityConversation.runId !== null))) {
        return 'running'
    }
    return 'ok'
}

/** Whether `assistantId` may be given to the saved conversation `id`: it takes work, has a preset, and starts Hybrid for a Hybrid chat. */
export function bindPickable(id: string, assistantId: string): boolean {
    const saved = getSavedConversation(id)
    if (saved === undefined || !assistantAcceptsWork(assistantId) || findAssistant(assistantId)?.presetId == null) {
        return false
    }
    return saved.record.mode !== 'hybrid' || canStartHybrid(assistantId)
}

export type BindResult =
    | { ok: true }
    | { ok: false, reason: 'declined' | 'runs' | 'unavailable' | Exclude<BindAvailability, 'ok'> }

/**
 * Gives the saved, unbound conversation `id` the assistant `assistantId`, once. Order: availability and pickability; the
 * confirm text, awaited; the disarm of the conversation's scheduled runs (a failure binds nothing); the same checks again,
 * running included; then, in one synchronous step, the store writer and, when the chat is open, the open state and the
 * preset selection. Only the disarm runs inside the schedule command bracket.
 */
export async function bindSavedConversation(id: string, assistantId: string, confirm: (text: string) => Promise<boolean>): Promise<BindResult> {
    const before = bindAvailability(id)
    if (before !== 'ok') {
        return { ok: false, reason: before }
    }
    if (!bindPickable(id, assistantId)) {
        return { ok: false, reason: 'unavailable' }
    }
    if (!(await confirm(bindConfirmText(id, assistantId)))) {
        return { ok: false, reason: 'declined' }
    }
    const disarmed = await disarmConversationRuns(id)
    if (disarmed.ok === false) {
        return { ok: false, reason: 'runs' }
    }
    const after = bindAvailability(id)
    if (after !== 'ok') {
        return { ok: false, reason: after }
    }
    const presetId = findAssistant(assistantId)?.presetId ?? null
    if (!bindPickable(id, assistantId) || presetId === null) {
        return { ok: false, reason: 'unavailable' }
    }
    const bound = bindConversationAssistant(id, assistantId, Date.now())
    if (bound.ok === false) {
        return { ok: false, reason: bound.reason === 'read-only' ? 'read-only' : bound.reason === 'bound' ? 'bound' : 'not-saved' }
    }
    if (utilityConversation.conversationId === id) {
        utilityConversation.assistantId = assistantId
        utilitySelection.presetId = presetId
    }
    return { ok: true }
}
