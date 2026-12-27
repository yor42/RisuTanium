<script lang="ts" module>
    import { language } from 'src/lang'
    import type { UtilityTurn } from 'src/ts/process/utility/utilityConversation.svelte'

    /** The transcript as Markdown. Turns that carry nothing to show are left out. */
    export function utilityMarkdown(presetName: string | null, turns: readonly UtilityTurn[], mode: string = 'utility'): string {
        const title = mode === 'hybrid' ? language.utility.markdownTitleHybrid : language.utility.markdownTitle
        const parts = [`# ${title}${presetName ? `: ${presetName}` : ''}`]
        for (const turn of turns) {
            const heading = turn.role === 'user' ? language.utility.roleYou : language.utility.roleAssistant
            const lines: string[] = []
            if (turn.content !== '') {
                lines.push(turn.content)
            }
            if (turn.state === 'failed') {
                lines.push(`_${language.utility.failedPrefix} ${turn.error ?? ''}_`)
            }
            else if (turn.state === 'stopped') {
                lines.push(`_${language.utility.stopped}_`)
            }
            if (lines.length > 0) {
                parts.push(`## ${heading}\n\n${lines.join('\n\n')}`)
            }
        }
        return parts.join('\n\n') + '\n'
    }
</script>

<script lang="ts">
    import { ArrowLeft } from '@lucide/svelte'
    import { untrack } from 'svelte'
    import { fillLang } from 'src/lang/fill'
    import { alertConfirm, alertToast } from 'src/ts/alert'
    import { copyPlainText } from 'src/ts/chatCopy'
    import { COMPOSER_DRAFT_KIND, registerDraft, unregisterDraft } from 'src/ts/localDrafts'
    import { v4 } from 'uuid'
    import { downloadFile } from 'src/ts/globalApi.svelte'
    import { validateTaskPreset } from 'src/ts/process/utility/taskPreset'
    import { assistantAcceptsWork, assistantLabel, findAssistant, liveAssistants, resolveAssistantImage } from 'src/ts/process/utility/assistants/assistantModel'
    import { assistantRunStatus } from 'src/ts/process/utility/assistants/assistantStatus'
    import { assistantStatusLabel } from 'src/ts/manager/assistantImageText'
    import { canStartHybrid, sendPersonaOf } from 'src/ts/process/utility/assistants/hybridPersona'
    import {
        bindAvailability,
        bindPickable,
        bindSavedConversation,
        cannotSaveText,
        clearUtilityPin,
        compactUtilityNow,
        continueUtility,
        getUtilityCompaction,
        getUtilityInstructions,
        getUtilityConversationId,
        getUtilityMode,
        getUtilityPinnedSkill,
        getUtilitySteps,
        getUtilityUsage,
        getUtilityWorkspace,
        grantsPausedFor,
        isUtilityConversationSaved,
        isUtilityInterrupted,
        isUtilityWorkspaceLocked,
        newUtilityConversation,
        pinUtilitySkill,
        resolveRunFolder,
        sendUtility,
        setUtilityAssistant,
        setUtilityCap,
        setUtilityMode,
        restoreUtilitySelection,
        stopUtility,
        quietLiveReply,
        subscribeFinalReplies,
        utilityCannotSave,
        utilityConversation,
        utilitySelection,
        type SendResult,
        type UnsavedNotice,
    } from 'src/ts/process/utility/utilityConversation.svelte'
    import { runSkillCandidates } from 'src/ts/process/utility/library/runSkills'
    import { LOOSE_SCOPE } from 'src/ts/process/utility/library/looseRun'
    import { matchSkill, parseUtilityLine, skillSuggestValues, splitSkillArg, utilityHelpText, type UtilityLine } from 'src/ts/process/utility/slashUtility'
    import { listWorkspaces } from 'src/ts/process/utility/workspace/workspaceModel.svelte'
    import { formatUsd } from 'src/ts/usage/usageView'
    import { DBState } from 'src/ts/stores.svelte'
    import { backCloseHandler, registerBackHandler } from 'src/ts/backHandlers'
    import { get } from 'svelte/store'
    import { pageStorageModeStore } from 'src/ts/storage/pageStorageMode'
    import SlashSuggest from '../ChatScreens/SlashSuggest.svelte'
    import Button from '../UI/GUI/Button.svelte'
    import SelectInput from '../UI/GUI/SelectInput.svelte'
    import AllowanceChip from './AllowanceChip.svelte'
    import AssistantImage from './AssistantImage.svelte'
    import SpeakingMark from './SpeakingMark.svelte'
    import ChecklistPanel from './ChecklistPanel.svelte'
    import ConversationHistory from './ConversationHistory.svelte'
    import BuiltinToolsToggle from './BuiltinToolsToggle.svelte'
    import ConversationLimits from './ConversationLimits.svelte'
    import ReminderCard from './ReminderCard.svelte'
    import IrisTurnCards from './IrisTurnCards.svelte'
    import PausedCallStep, { pausedStepsOf } from './PausedCallStep.svelte'
    import SavedToolSteps from './SavedToolSteps.svelte'
    import ScheduledReplyServices from './ScheduledReplyServices.svelte'
    import ScheduledReplyUndo from './ScheduledReplyUndo.svelte'
    import UsedMemory from './memory/UsedMemory.svelte'
    import type { Place } from 'src/ts/process/utility/memory/memorySources'
    import UtilityReadAloud from './UtilityReadAloud.svelte'
    import UtilityReadingBar from './UtilityReadingBar.svelte'
    import { attachAutoReading, coverReading, leaveReading, watchReadingContext } from './readAloudState.svelte'
    import { chatSurface } from '../ChatScreens/chatSurface.svelte'
    import type { ReadingContext } from 'src/ts/process/utility/speech/voiceUiEntry'
    import ReminderEditor from './ReminderEditor.svelte'
    import ScheduleRunCard from './ScheduleRunCard.svelte'
    import { runsSupported, stopRun } from 'src/ts/process/utility/schedules/runCommands'
    import { failureText as runFailureText } from 'src/ts/process/utility/schedules/runCopy'
    import { followNativeRuns, nativeRunWatch } from 'src/ts/process/utility/schedules/scheduleNativeRunWatch.svelte'
    import { followNodeHeldRuns, nodeHeldRuns } from 'src/ts/process/utility/schedules/nodeHeldRuns.svelte'
    import { pageRunIdsFor } from 'src/ts/process/utility/schedules/pageRunMirror.svelte'
    import { appDataReadingEntry, clearAppDataReading, readingChaId } from 'src/ts/process/utility/appDataReading.svelte'
    import AppDataReadingChip from './AppDataReadingChip.svelte'
    import ToolApprovalChoice from './ToolApprovalChoice.svelte'
    import ToolRoundsSetting from './ToolRoundsSetting.svelte'
    import McpLimitsSetting from './McpLimitsSetting.svelte'
    import InstructionSources from './InstructionSources.svelte'
    import { assistantHoldsFolderAccess, refreshFolderGrants } from 'src/ts/manager/assistantFolders.svelte'
    import { openManager } from 'src/ts/manager/managerOpen'
    import { runsWithoutTools } from 'src/ts/process/utility/pureToolsGate'
    import { effectiveProxyFormat, pinOf } from 'src/ts/process/utility/presetConnection'
    import ToolStepList from './ToolStepList.svelte'
    import ReplyLine from './ReplyLine.svelte'
    import { hybridEntryVisible, takeUtilityLanding } from './hybridEntry'
    import { utilityOpen } from './utilityGate'
    import { holdUtilityQuestions } from './utilityQuestions.svelte'
    import { showSideChatLayer } from '../SideChat/sideChatLayerState.svelte'
    import { utilityDraft } from './utilityDraft.svelte'
    import WorkspaceManager from './WorkspaceManager.svelte'
    import WorkspacePicker from './WorkspacePicker.svelte'

    // Unsent text is a local draft while the input holds any, so a page that cannot save offers the drafts wording on its
    // park prompt. The composer kind keeps it out of the message-editor checks. Only the emptiness is tracked, so typing
    // does not register again.
    const draftKey = `utility-input-${v4()}`
    const hasDraft = $derived(utilityDraft.text !== '')
    $effect(() => {
        if (hasDraft) {
            registerDraft(draftKey, COMPOSER_DRAFT_KIND)
            return () => unregisterDraft(draftKey)
        }
    })
    let draftField = $state<HTMLTextAreaElement>()
    let slash = $state<{ handleKey: (event: KeyboardEvent) => boolean }>()
    let slashOpen = $state(false)
    let slashActiveId = $state<string | undefined>(undefined)
    // The entry that opened the screen may ask for a panel once; read at creation, so a remount lands nowhere.
    const landing = takeUtilityLanding()
    let managing = $state(false)
    let historyOpen = $state(landing === 'history')
    let notice = $state('')
    // The refusal text and preset a refused send's "Fix in manager" button belongs to; the button shows only while that text is the notice.
    let noticeFix = $state<{ text: string, presetId: string } | null>(null)
    let unsavedWhy = $state<UnsavedNotice | null>(null)

    // Back does what the screen's own controls do: each open panel closes like its toggle, then the screen like
    // its Back button. The screen's effect is declared first, so the panels registered after it run before it.
    $effect(() => registerBackHandler(backCloseHandler({ isOpen: () => get(utilityOpen), snapshot: () => get(utilityOpen), close: () => utilityOpen.set(false) })))
    // The reading binding lives as long as this screen: leaving it drops the binding, and with it the target of a running reply.
    $effect(() => () => clearAppDataReading())
    // A binding whose card is gone, trashed, a group or no longer the only holder of its id is cleared for good, whether or not
    // the chip shows, so a card that comes back later is not read again without the plus-sheet entry.
    $effect(() => {
        if (readingChaId() !== null && appDataReadingEntry() === null) {
            clearAppDataReading()
        }
    })
    $effect(() => {
        if (!historyOpen) return
        return registerBackHandler(backCloseHandler({ isOpen: () => historyOpen, snapshot: () => historyOpen, close: () => { historyOpen = false } }))
    })
    $effect(() => {
        if (!managing) return
        return registerBackHandler(backCloseHandler({ isOpen: () => managing, snapshot: () => managing, close: () => { managing = false } }))
    })

    const mode = $derived(getUtilityMode())
    const hybrid = $derived(mode === 'hybrid')
    const modeLocked = $derived(isUtilityWorkspaceLocked())
    const showModeSwitch = $derived(
        hybrid || hybridEntryVisible({ visibleModes: DBState.db.visibleModes, hideUnusedModes: DBState.db.hideUnusedModes }, $pageStorageModeStore),
    )

    restoreUtilitySelection()

    const presets = $derived(DBState.db.taskPresets ?? [])
    // Option values of the picker; the prefix only tells an assistant option from a preset option and is never stored.
    const ASSISTANT_PREFIX = 'assistant:'
    const assistants = $derived(liveAssistants())
    const boundAssistantId = $derived(utilityConversation.assistantId)
    const boundView = $derived(boundAssistantId === null ? undefined : findAssistant(boundAssistantId))
    // Hybrid shows the image of the run status, Utility mode only the icon, always still. An unreadable part resolves to nothing.
    const runStatus = $derived(assistantRunStatus(utilityConversation))
    const faceKey = $derived(hybrid && boundView?.readable ? resolveAssistantImage(boundView, runStatus) : null)
    const iconKey = $derived(!hybrid && boundView?.readable && boundView.icon !== null && boundView.icon !== '' ? boundView.icon : null)
    let faceAvailable = $state(true)
    let iconAvailable = $state(true)
    // While bound, the assistant's current preset is the one that runs, so the screen follows the binding and not the selection.
    const chosen = $derived(
        boundAssistantId === null
            ? presets.find((preset) => preset.id === utilitySelection.presetId)
            : presets.find((preset) => preset.id === boundView?.presetId),
    )
    const chosenProblems = $derived(chosen ? validateTaskPreset(chosen) : [])
    const effectivePersona = $derived(chosen === undefined ? '' : sendPersonaOf(boundView, chosen))
    const shownChoice = $derived(boundAssistantId === null ? utilitySelection.presetId : ASSISTANT_PREFIX + boundAssistantId)
    const running = $derived(utilityConversation.runId !== null)
    const saved = $derived(isUtilityConversationSaved())
    // The screen never continues a side chat: while one is open it shows a notice and a way to its own layer instead of the composer.
    const sideChatOpen = $derived(utilityConversation.sideChat.kind !== 'none')
    // A reminder belongs to a saved conversation only; the editor closes when that conversation changes or is not saved.
    const conversationId = $derived(getUtilityConversationId())
    // A reading belongs to the conversation, assistant and mode it was started in; a change of any of them ends it, and so does
    // leaving the screen. The watcher does nothing until a reading has started.
    function readingContext(): ReadingContext {
        return { conversationId: getUtilityConversationId(), assistantId: utilityConversation.assistantId, mode: getUtilityMode() }
    }
    $effect(() => { watchReadingContext(readingContext()) })
    $effect(() => leaveReading)
    // The screen stays mounted behind Settings, Studio and the manager. Declared before the attach, so a mount that is
    // already covered never counts as showing the chat.
    $effect(() => {
        const hidden = chatSurface.hidden
        untrack(() => coverReading(hidden))
    })
    // Automatic reading listens to the Hybrid replies while the screen is mounted, or Quick Chat is.
    $effect(() => attachAutoReading(subscribeFinalReplies, { surface: 'hybrid', quiet: quietLiveReply }))
    let reminderFor = $state<string | null>(null)
    const reminderOpen = $derived(saved && reminderFor === conversationId)
    // A scheduled run needs the app's arm store; off the app the Schedule entry is absent. Same ownership rule as a reminder.
    let runsAvailable = $state(false)
    $effect(() => {
        let live = true
        void runsSupported().then((supported) => { if (live) runsAvailable = supported })
        return () => { live = false }
    })
    // The watcher follows the shown conversation only while it is saved; leaving the screen or the conversation ends it.
    $effect(() => {
        followNativeRuns(saved ? conversationId : null)
        return () => followNativeRuns(null)
    })
    // The same for the runs a Node server's runner holds; it reads nothing unless the page is a Node page with the gate open.
    $effect(() => {
        followNodeHeldRuns(saved ? conversationId : null)
        return () => followNodeHeldRuns(null)
    })
    // The scheduled runs writing into this conversation: the host's native ones, the server runner's and the page's own. The page's own are left out
    // while the user's send runs, whose Stop is the button below.
    const writingIds = $derived.by(() => {
        const ids = new Set<string>(nativeRunWatch.shownIds)
        for (const id of nodeHeldRuns.shownIds) {
            ids.add(id)
        }
        if (utilityConversation.runId === null && conversationId !== null) {
            for (const id of pageRunIdsFor(conversationId)) {
                ids.add(id)
            }
        }
        return [...ids]
    })
    let stopping = $state<string[]>([])
    // An id that left the shown set is free again.
    $effect(() => {
        const current = stopping.filter((id) => writingIds.includes(id))
        if (current.length !== stopping.length) {
            stopping = current
        }
    })
    const writingStopDisabled = $derived(writingIds.every((id) => stopping.includes(id)))
    async function stopWriting(): Promise<void> {
        const ids = writingIds.filter((id) => !stopping.includes(id))
        stopping = [...stopping, ...ids]
        for (const id of ids) {
            const result = await stopRun(id)
            if (result.ok === false) {
                stopping = stopping.filter((other) => other !== id)
                notice = runFailureText(result)
                noticeFix = null
            }
        }
    }
    let scheduleFor = $state<string | null>(null)
    const scheduleOpen = $derived(runsAvailable && saved && scheduleFor === conversationId)
    const interrupted = $derived(isUtilityInterrupted())
    // A conversation whose workspace was deleted keeps its turns but cannot run: Send and Continue are off, Copy and Save work.
    const boundWorkspace = $derived(getUtilityWorkspace())
    const workspaceGone = $derived(
        utilityConversation.turns.length > 0 && boundWorkspace !== null && !listWorkspaces().some((workspace) => workspace.id === boundWorkspace),
    )
    const readOnly = $derived(utilityConversation.readOnly !== null || workspaceGone)
    // The folder grants snapshot follows the bound assistant and every run end; the paused line below reads it.
    $effect(() => {
        if (boundAssistantId !== null && !running) {
            void refreshFolderGrants()
        }
    })
    // Whether the run would use the workspace's own folder, resolved as the run resolves it. Unknown (null) while pending.
    let workspaceFolder = $state<boolean | null>(null)
    $effect(() => {
        void running
        const workspaceId = boundWorkspace
        workspaceFolder = null
        if (workspaceId === null) {
            workspaceFolder = false
            return
        }
        let live = true
        void resolveRunFolder(workspaceId).then((folder) => {
            if (live) workspaceFolder = folder.kind !== 'not-bound'
        })
        return () => { live = false }
    })
    const toolFree = $derived(chosen !== undefined && runsWithoutTools(chosen.model, effectiveProxyFormat(pinOf(chosen), DBState.db), DBState.db.useInstructPrompt))
    const grantsPaused = $derived(grantsPausedFor({ workspaceFolder: workspaceFolder === true, toolFree }))
    // An assistant that cannot be read has no preset, so the plugin-model reason never resolves for it. The workspace reason does not need a preset, so a bound workspace keeps the line while that assistant's grants remain.
    const showGrantsLine = $derived(
        boundAssistantId !== null && assistantHoldsFolderAccess(boundAssistantId) === 'yes' && grantsPaused !== null,
    )
    const livePlace = (): Place => boundWorkspace === null ? { kind: 'none' } : { kind: 'workspace', id: boundWorkspace }
    function askingTextBefore(index: number): string {
        const before = utilityConversation.turns[index - 1]
        return before !== undefined && before.role === 'user' ? before.content : ''
    }
    const showWriting = $derived(writingIds.length > 0 && !readOnly)
    const canRun = $derived(!running && !utilityConversation.preparing && !readOnly && chosen !== undefined && chosenProblems.length === 0)
    const canSend = $derived(canRun && utilityDraft.text.trim() !== '')

    // Why a saved chat cannot be given an assistant now, or null. A saved chat that is bound already shows no reason; a chat that
    // is not saved and already has turns can only be started again under an assistant once it is saved.
    const bindReason = $derived.by(() => {
        // The live-run registry is not reactive; the page-run mirror is released after a run ends, so reading it here
        // re-evaluates the reason once a scheduled run of this chat is over.
        void pageRunIdsFor(conversationId)
        if (saved) {
            const availability = bindAvailability(conversationId)
            return availability === 'ok' || availability === 'bound' ? null : availability
        }
        return modeLocked && boundAssistantId === null ? 'not-saved' : null
    })
    const bindReasonText = $derived(
        bindReason === null ? ''
            : bindReason === 'not-saved' ? language.utility.bind.bindUnavailable.notSaved
                : bindReason === 'running' ? language.utility.bind.bindUnavailable.running
                    : bindReason === 'read-only' ? language.utility.refusalReadOnly
                        : cannotSaveText(utilityCannotSave() ?? 'parked'),
    )

    // An assistant option of a saved chat is pickable only while the chat can be given an assistant and the assistant can be
    // given to it; of an unsaved chat, while the choice is still open, the assistant takes work, and, in Hybrid, a persona is
    // on it or on its preset.
    function assistantPickable(id: string): boolean {
        if (saved) {
            void pageRunIdsFor(conversationId)
            return bindAvailability(conversationId) === 'ok' && bindPickable(conversationId, id)
        }
        return !modeLocked && assistantAcceptsWork(id) && (!hybrid || canStartHybrid(id))
    }

    async function bindPick(id: string): Promise<void> {
        // The confirm text reads the snapshot synchronously, so it is refreshed first.
        await refreshFolderGrants()
        const result = await bindSavedConversation(conversationId, id, alertConfirm)
        if (result.ok === false && result.reason !== 'declined') {
            noticeFix = null
            notice = result.reason === 'runs' ? language.utility.bind.refusal.runs
                : result.reason === 'running' ? language.utility.bind.bindUnavailable.running
                    : result.reason === 'read-only' ? language.utility.refusalReadOnly
                        : result.reason === 'cannot-save' ? cannotSaveText(utilityCannotSave() ?? 'parked')
                            : ''
        }
    }

    // The picker's only writer of the selection and the binding. An assistant pick binds it and selects its preset (a saved
    // chat is bound through `bindSavedConversation`, after a confirm); a preset pick unbinds first. A refusal or an unlisted
    // value changes nothing.
    function pick(value: string): void {
        if (value === shownChoice) {
            return
        }
        if (value.startsWith(ASSISTANT_PREFIX)) {
            const view = findAssistant(value.slice(ASSISTANT_PREFIX.length))
            if (view === undefined || view.id === null || view.presetId === null || !assistantPickable(view.id)) {
                return
            }
            if (saved) {
                void bindPick(view.id)
            }
            else if (setUtilityAssistant(view.id)) {
                utilitySelection.presetId = view.presetId
            }
            return
        }
        if (saved && boundAssistantId !== null) {
            return
        }
        if (presets.some((preset) => preset.id === value) && setUtilityAssistant(null)) {
            utilitySelection.presetId = value
        }
    }

    // The mode radio unbinds an assistant that cannot start Hybrid; the chat keeps its preset, and the screen says so.
    function chooseMode(value: string): void {
        const before = utilityConversation.assistantId
        notice = ''
        setUtilityMode(value)
        if (before !== null && utilityConversation.assistantId === null) {
            notice = language.utility.manager.startHybridNeedsPersona
        }
    }

    // The delete-oldest and token-cap questions are asked here, so the engine never deletes or continues unasked. The hold
    // is made at creation and released on destroy.
    holdUtilityQuestions(alertConfirm)

    const compaction = $derived(getUtilityCompaction())
    const pinnedSkill = $derived(getUtilityPinnedSkill())

    async function compactNow() {
        if (!compaction.canCompactNow) {
            return
        }
        notice = ''
        const ended = await compactUtilityNow(utilitySelection.presetId)
        if (ended === 'page-parked' || ended === 'saving-stopped') {
            notice = cannotSaveText(ended === 'saving-stopped' ? 'stopped' : 'parked')
        }
    }

    const usage = $derived(getUtilityUsage())
    const usageText = $derived.by(() => {
        const used = `${usage.estimated ? '~' : ''}${usage.used.toLocaleString()}`
        return usage.limit === null ? language.utility.usageLineOff(used) : language.utility.usageLine(used, usage.limit.toLocaleString())
    })
    const costText = $derived(
        usage.cost.kind === 'priced' ? formatUsd(usage.cost.usd)
            : usage.cost.kind === 'at-least' ? language.utility.usageAtLeast(formatUsd(usage.cost.usd))
                : language.utility.usagePriceUnknown,
    )

    /** Commits the cap field; a value the engine refuses puts the old one back. */
    function commitCap(event: Event & { currentTarget: HTMLInputElement }) {
        const input = event.currentTarget
        const next = input.value.trim() === '' ? Number.NaN : Number(input.value)
        if (!setUtilityCap(next)) {
            input.value = String(usage.capTokens)
        }
    }

    /**
     * What the screen-reader live region says. It changes only when a run starts, per tool step and when the run ends,
     * never per streamed chunk. A step carries its number, so two identical steps in a row still change the text. A failure is left to its own alert, so the region does not announce it twice. Every
     * part is a plain-text string, so a model-chosen tool name or reply is never parsed as markup.
     */
    const liveText = $derived.by(() => {
        if (running) {
            const steps = getUtilitySteps()
            const latest = steps[steps.length - 1]
            return latest === undefined
                ? language.utility.live.working
                : `${language.utility.live.working}: ${steps.length}: ${latest.name} ${language.utility.steps.outcome[latest.outcome]}`
        }
        const last = utilityConversation.turns[utilityConversation.turns.length - 1]
        if (last?.role !== 'assistant') {
            return ''
        }
        if (last.state === 'done') {
            return last.content !== '' ? last.content : language.utility.live.finished
        }
        return last.state === 'stopped' ? language.utility.stopped : ''
    })

    async function continueRun() {
        if (!canRun) {
            return
        }
        notice = ''
        showResult(await continueUtility(utilitySelection.presetId, { surface: 'hybrid' }))
    }

    /** A refusal says why and sends nothing; an unsaved run says why it is not saved. */
    function showResult(result: SendResult) {
        unsavedWhy = result.status === 'sent' && !result.saved ? (result.notice ?? null) : null
        noticeFix = result.status === 'refused' && result.fixPresetId !== undefined ? { text: result.message, presetId: result.fixPresetId } : null
        if (result.status === 'refused' && result.message !== '') {
            notice = result.message
        }
    }

    /** The enabled skills of the open conversation: its workspace's, else those ticked for chats without a workspace. */
    function enabledSkills() {
        return runSkillCandidates(getUtilityWorkspace() ?? LOOSE_SCOPE)
    }

    const slashSources = { skill: () => skillSuggestValues(enabledSkills()) }

    /** Why `/compact` cannot run now, in the words of the Compact now button where it has them. */
    function compactRefusal(): string {
        const reason = compaction.compactNowReason
        return reason === 'no-preset' ? language.utility.compactNeedsPreset
            : reason === 'too-few' ? language.utility.slash.compactNothing
                : compaction.refusal !== null ? compaction.refusal.text
                    : language.utility.slash.compactUnavailable
    }

    /**
     * Runs a Utility slash command. The draft is only peeked: it is cleared once the command is accepted, and a refusal
     * leaves it in place with a toast that names the reason and the fix.
     */
    async function runSlash(line: Exclude<UtilityLine, { kind: 'message' }>) {
        const typed = utilityDraft.text
        const skills = enabledSkills()
        if (line.kind === 'help') {
            alertToast(utilityHelpText(skills))
            utilityDraft.text = ''
            return
        }
        if (line.kind === 'compact') {
            if (!compaction.canCompactNow) {
                alertToast(compactRefusal())
                return
            }
            notice = ''
            utilityDraft.text = ''
            const ended = await compactUtilityNow(utilitySelection.presetId)
            if (ended === 'refused' || ended === 'page-parked' || ended === 'saving-stopped') {
                if (utilityDraft.text === '') {
                    utilityDraft.text = typed
                }
                alertToast(ended === 'refused' ? language.utility.slash.compactUnavailable : cannotSaveText(ended === 'saving-stopped' ? 'stopped' : 'parked'))
            }
            return
        }
        const asked = splitSkillArg(line.rawArg)
        if (asked === null) {
            alertToast(language.utility.slash.skillNeedsName)
            return
        }
        if (getUtilityWorkspace() === null && skills.length === 0) {
            alertToast(language.utility.slash.skillNoWorkspace)
            return
        }
        const found = matchSkill(skills, asked.name)
        if ('error' in found) {
            alertToast(found.error === 'ambiguous'
                ? fillLang(language.utility.slash.skillAmbiguous, { name: asked.name, skills: found.candidates.join(', ') })
                : fillLang(language.utility.slash.skillNotFound, { name: asked.name }))
            return
        }
        pinUtilitySkill(found.skill.label)
        utilityDraft.text = ''
        if (asked.text === '') {
            return
        }
        notice = ''
        const result = await sendUtility(utilitySelection.presetId, asked.text, { surface: 'hybrid' })
        if (result.status === 'refused' && utilityDraft.text === '') {
            utilityDraft.text = typed
        }
        showResult(result)
    }

    async function send() {
        if (!canSend) {
            return
        }
        const line = parseUtilityLine(utilityDraft.text)
        if (line.kind !== 'message') {
            await runSlash(line)
            return
        }
        const text = utilityDraft.text
        utilityDraft.text = ''
        notice = ''
        const result = await sendUtility(utilitySelection.presetId, text, { surface: 'hybrid' })
        // A refused send keeps the typed text, unless something new was typed meanwhile.
        if (result.status === 'refused' && utilityDraft.text === '') {
            utilityDraft.text = text
        }
        showResult(result)
    }

    async function startNew() {
        notice = ''
        if (await newUtilityConversation(() => alertConfirm(language.utility.newConversationConfirm))) {
            unsavedWhy = null
        }
    }

    function markdown(): string {
        return utilityMarkdown(utilityConversation.presetName ?? chosen?.name ?? null, utilityConversation.turns, mode)
    }

    function copyMarkdown() {
        copyPlainText(markdown(), (outcome) => {
            notice = outcome.ok ? language.utility.copied : language.utility.copyFailed
        })
    }

    async function saveMarkdown() {
        notice = ''
        await downloadFile(language.utility.markdownFileName, markdown())
    }
</script>

<div class="flex h-full w-full flex-col items-center" data-testid="utility-screen">
    <!-- Outside the scrolling body so Back and the allowance chip stay on screen. The left inset clears the floating Sidebar arrow (48 px wide) that overlays this corner. -->
    <div class="flex w-full max-w-4xl shrink-0 flex-wrap items-center gap-2 py-2 pr-4 pl-14 text-textcolor" data-testid="utility-header">
        <button class="flex min-h-11 min-w-11 items-center justify-center text-textcolor2 hover:text-green-500" aria-label={language.utility.back} onclick={() => utilityOpen.set(false)}>
            <ArrowLeft />
        </button>
        {#if faceKey !== null}
            <div class="relative flex h-16 w-16 shrink-0 items-center justify-center" class:hidden={!faceAvailable} data-testid="utility-face">
                <AssistantImage imageKey={faceKey} mode="live" tier={1} fade size={64} alt={assistantStatusLabel(runStatus)} bind:available={faceAvailable} />
                {#if faceAvailable}
                    <SpeakingMark assistantId={boundAssistantId} overlay />
                {/if}
            </div>
        {:else if iconKey !== null && boundView}
            <div class="flex h-8 w-8 shrink-0 items-center justify-center" class:hidden={!iconAvailable} data-testid="utility-icon">
                <AssistantImage imageKey={iconKey} mode="still" size={32} alt={assistantLabel(boundView)} bind:available={iconAvailable} />
            </div>
        {/if}
        <h1 class="text-2xl font-bold">{hybrid ? language.utility.titleHybrid : language.utility.title}</h1>
        {#if hybrid && (faceKey === null || !faceAvailable)}
            <SpeakingMark assistantId={boundAssistantId} />
        {/if}
        <AllowanceChip />
    </div>
    <div class="flex min-h-0 w-full grow flex-col items-center overflow-y-auto" data-testid="utility-body">
    <div class="flex w-full max-w-4xl flex-col gap-3 p-4 pt-1 text-textcolor">

        {#if showModeSwitch}
            <fieldset class="flex flex-wrap items-center gap-3 border-0 p-0" data-testid="utility-mode-switch">
                <legend class="sr-only">{language.utility.mode.label}</legend>
                <span class="text-textcolor2" aria-hidden="true">{language.utility.mode.label}</span>
                {#each [{ value: 'utility', label: language.utility.mode.utility }, { value: 'hybrid', label: language.utility.mode.hybrid }] as option (option.value)}
                    <label class="flex min-h-11 items-center gap-2 {modeLocked ? 'opacity-60' : 'cursor-pointer'}">
                        <input
                            type="radio"
                            name="utility-mode"
                            class="h-4 w-4"
                            value={option.value}
                            checked={mode === option.value}
                            disabled={modeLocked}
                            aria-describedby={modeLocked ? 'utility-mode-locked' : undefined}
                            onchange={() => { chooseMode(option.value) }}
                        />
                        <span>{option.label}</span>
                    </label>
                {/each}
                {#if modeLocked}
                    <span id="utility-mode-locked" class="text-sm text-textcolor2" data-testid="utility-mode-locked">{language.utility.mode.locked}</span>
                {/if}
            </fieldset>
        {/if}

        <div class="flex flex-wrap items-center gap-2">
            {#if presets.length > 0}
                <span id="utility-preset-label" class="text-textcolor2">{language.utility.presetLabel}</span>
                <SelectInput
                    labelId="utility-preset-label"
                    bind:value={() => shownChoice, pick}
                    onchange={(event) => { if (event.currentTarget.value !== shownChoice) event.currentTarget.value = shownChoice }}
                    className="min-w-48"
                >
                    <option value="" disabled>{language.utility.presetLabel}</option>
                    {#if assistants.length > 0}
                        <optgroup label={language.utility.manager.tabAssistants}>
                            {#each assistants as assistant (assistant.id)}
                                <option value={ASSISTANT_PREFIX + assistant.id} disabled={assistant.id === null || !assistantPickable(assistant.id)}>{assistantLabel(assistant)}</option>
                            {/each}
                        </optgroup>
                    {/if}
                    <optgroup label={language.utility.manager.tabPresets}>
                        {#each presets as preset (preset.id)}
                            <option value={preset.id} disabled={boundAssistantId !== null && (modeLocked || saved)}>
                                {validateTaskPreset(preset).length > 0
                                    ? fillLang(language.utility.damagedOption, { name: preset.name })
                                    : preset.name || language.utility.editor.untitled}
                            </option>
                        {/each}
                    </optgroup>
                </SelectInput>
            {:else if hybrid}
                <span class="text-textcolor2" data-testid="utility-no-presets">{language.utility.hybridNoPresets}</span>
                <Button className="min-h-11" onclick={() => { openManager({ tab: 'presets', mode: 'hybrid', newPreset: true }) }}>{language.utility.createPersonaPreset}</Button>
            {:else}
                <span class="text-textcolor2" data-testid="utility-no-presets">{language.utility.noPresets}</span>
            {/if}
            <Button className="min-h-11" styled="outlined" onclick={() => { openManager({ tab: 'presets', mode }) }}>
                {language.utility.manager.manage}
            </Button>
        </div>
        {#if presets.length > 0 && assistants.length > 0 && bindReasonText !== ''}
            <p class="text-sm text-textcolor2 [overflow-wrap:anywhere]" data-testid="utility-bind-reason">{bindReasonText}</p>
        {/if}

        <div class="flex flex-wrap items-center gap-2">
            <WorkspacePicker />
            <Button className="min-h-11" styled="outlined" onclick={() => { managing = !managing }}>
                {managing ? language.utility.workspaces.doneManaging : language.utility.workspaces.manage}
            </Button>
        </div>

        {#if managing}
            <WorkspaceManager />
        {/if}

        {#if hybrid && boundWorkspace === null}
            <p class="text-sm text-textcolor2" data-testid="utility-hybrid-no-workspace">{language.utility.hybridNoWorkspace}</p>
        {/if}
        {#if hybrid && chosen !== undefined && effectivePersona.trim() === ''}
            <p class="text-sm text-textcolor2" data-testid="utility-hybrid-no-persona">{language.utility.hybridNoPersona}</p>
        {:else if !hybrid && chosen !== undefined && effectivePersona.trim() !== ''}
            <p class="text-sm text-textcolor2" data-testid="utility-persona-hybrid-only">{language.utility.personaHybridOnly}</p>
        {/if}

        {#if chosenProblems.length > 0}
            <div class="rounded-md border border-draculared p-2 text-draculared" role="alert" data-testid="utility-damaged-preset">
                <p>{language.utility.damagedPreset}</p>
                <ul class="list-disc pl-6">
                    {#each chosenProblems as problem}
                        <li>{problem}</li>
                    {/each}
                </ul>
            </div>
        {/if}

        <div class="flex flex-wrap items-center gap-2">
            <Button className="min-h-11" styled="outlined" ariaPressed={historyOpen} onclick={() => { historyOpen = !historyOpen }}>
                {historyOpen ? language.utility.history.toggleClose : language.utility.history.toggle}
            </Button>
        </div>

        {#if historyOpen}
            <ConversationHistory onopen={() => { historyOpen = false; unsavedWhy = null; notice = '' }} />
            <ConversationLimits />
            <ToolRoundsSetting />
            <McpLimitsSetting />
            <ToolApprovalChoice chatKey={`${mode}:${conversationId}`} assistantId={boundAssistantId} />
            <BuiltinToolsToggle />
        {/if}

        {#if !saved && utilityConversation.turns.length > 0}
            <div class="text-sm text-textcolor2" data-testid="utility-not-saved">
                <p>{language.utility.notSavedNote}</p>
                {#if unsavedWhy !== null}
                    <p data-testid="utility-not-saved-why">{language.utility.unsavedWhy[unsavedWhy === 'too-many-pages' ? 'tooManyPages' : unsavedWhy === 'entry-full' ? 'entryFull' : unsavedWhy === 'storage-full' ? 'storageFull' : 'declined']}</p>
                {/if}
            </div>
        {/if}

        {#if utilityConversation.serverNotices.length > 0}
            <ul class="flex flex-col gap-1 text-sm text-textcolor2" data-testid="utility-server-notices">
                {#each utilityConversation.serverNotices as serverNotice, index (index)}
                    <li class="min-w-0 break-words" data-testid="utility-server-notice">{serverNotice.text}</li>
                {/each}
            </ul>
        {/if}

        {#if showGrantsLine && boundAssistantId !== null}
            {@const focusAssistantId = boundAssistantId}
            <button
                type="button"
                class="risu-focus-ring min-h-11 w-full rounded-md border border-darkborderc bg-darkbg px-3 py-2 text-left text-sm text-textcolor2 [overflow-wrap:anywhere]"
                data-testid="utility-grants-paused"
                onclick={() => openManager({ tab: 'assistants', focusAssistantId, focusFolders: true })}
            >{grantsPaused === 'workspace' ? language.utility.grantsPaused.workspace : language.utility.grantsPaused.pluginModel}</button>
        {/if}

        {#if workspaceGone}
            <div class="rounded-md border border-draculared p-2 text-draculared" role="alert" data-testid="utility-readonly-workspace">{language.utility.readOnlyWorkspaceGone}</div>
        {:else if utilityConversation.readOnly === 'assistant'}
            <div class="rounded-md border border-draculared p-2 text-draculared" role="alert" data-testid="utility-readonly-assistant">{language.utility.readOnlyAssistantGone}</div>
        {:else if utilityConversation.readOnly !== null}
            <div class="rounded-md border border-draculared p-2 text-draculared" role="alert" data-testid="utility-readonly-newer">{language.utility.readOnlyNewer}</div>
        {/if}

        <div class="sr-only" role="status" aria-live="polite" aria-atomic="true" data-testid="utility-live">{liveText}</div>

        <div class="flex flex-col gap-3" data-testid="utility-turns">
            {#each utilityConversation.turns as turn, index}
                <div class="rounded-md border border-darkborderc bg-darkbg p-3">
                    <div class="mb-1 text-sm text-textcolor2">
                        {turn.role === 'user' ? language.utility.roleYou : language.utility.roleAssistant}
                    </div>
                    <!-- Reply text is shown as plain text only; it is never parsed as markup. The reply of a paused run may
                         have no text, and then only its step is shown. -->
                    {#if !(turn.role === 'assistant' && turn.state !== 'streaming' && saved && turn.content === '' && pausedStepsOf(conversationId, utilityConversation.turnMeta[index]?.id ?? '') !== null)}
                        <div class="whitespace-pre-wrap break-words" data-testid="utility-turn-text">{turn.content}</div>
                    {/if}
                    {#if hybrid && boundAssistantId !== null && turn.role === 'assistant' && turn.state === 'done' && turn.content.trim() !== ''}
                        <UtilityReadAloud
                            turn={`${conversationId}:${utilityConversation.turnMeta[index]?.id || index}`}
                            assistantId={boundAssistantId}
                            content={turn.content}
                            contextNow={readingContext}
                        />
                    {/if}
                    {#if turn.role === 'assistant' && turn.state !== 'streaming' && saved && (utilityConversation.turnMeta[index]?.id ?? '') !== ''}
                        <ReminderCard conversationId={conversationId} turnId={utilityConversation.turnMeta[index]?.id ?? ''} refreshKey={utilityConversation.runId ?? ''} />
                        <IrisTurnCards conversationId={conversationId} turnId={utilityConversation.turnMeta[index]?.id ?? ''} refreshKey={utilityConversation.runId ?? ''} running={utilityConversation.runId !== null} />
                        <ScheduledReplyServices conversationId={conversationId} turnId={utilityConversation.turnMeta[index]?.id ?? ''} refreshKey={utilityConversation.runId ?? ''} />
                        <PausedCallStep conversationId={conversationId} turnId={utilityConversation.turnMeta[index]?.id ?? ''} refreshKey={utilityConversation.runId ?? ''} />
                        <!-- While the live list shows the last reply's steps, its stored line would list them twice. -->
                        {#if index !== utilityConversation.turns.length - 1 || getUtilitySteps().length === 0}
                            <SavedToolSteps conversationId={conversationId} turnId={utilityConversation.turnMeta[index]?.id ?? ''} refreshKey={utilityConversation.runId ?? ''} />
                        {/if}
                        <ScheduledReplyUndo conversationId={conversationId} turnId={utilityConversation.turnMeta[index]?.id ?? ''} assistantId={boundAssistantId} refreshKey={utilityConversation.runId ?? ''} />
                    {/if}
                    {#if turn.role === 'assistant' && turn.state !== 'streaming' && utilityConversation.turnMeta[index]?.usedMemory !== undefined}
                        <UsedMemory member={utilityConversation.turnMeta[index].usedMemory} askingText={askingTextBefore(index)} place={livePlace()} />
                    {/if}
                    {#if turn.truncated}
                        <div class="text-sm text-textcolor2" data-testid="utility-turn-truncated">{language.utility.savedCopyShortened}</div>
                    {/if}
                    {#if turn.state === 'streaming'}
                        <ReplyLine {turn} activity={utilityConversation.activity} />
                    {:else if turn.state === 'stopped'}
                        <div class="text-textcolor2" data-testid="utility-turn-stopped">{language.utility.stopped}</div>
                    {:else if turn.state === 'failed'}
                        <div class="text-draculared" role="alert" data-testid="utility-turn-error">{language.utility.failedPrefix} {turn.error}</div>
                        {#if turn.capped !== undefined && index === utilityConversation.turns.length - 1 && !sideChatOpen}
                            <!-- The shared Button takes no test id, so this is the outlined Button's markup. -->
                            <button
                                class="mt-2 min-h-11 rounded-md border border-darkborderc bg-transparent px-4 py-2 text-md text-textcolor2 shadow-xs transition-colors duration-200 hover:bg-darkbg risu-focus-ring"
                                class:opacity-50={!canRun}
                                class:cursor-not-allowed={!canRun}
                                disabled={!canRun}
                                data-testid="utility-continue"
                                onclick={continueRun}
                            >{language.utility.continue}</button>
                        {/if}
                    {/if}
                </div>
                {#if compaction.through !== null && utilityConversation.turnMeta[index]?.id === compaction.through}
                    <div class="text-sm text-textcolor2" data-testid="utility-compaction-note">{language.utility.compactionBoundary}</div>
                {/if}
            {/each}
            {#if interrupted}
                <div class="text-sm text-textcolor2" data-testid="utility-interrupted">{language.utility.interruptedMarker}</div>
            {/if}
            {#if compaction.compacting}
                <div class="text-sm text-textcolor2" role="status" data-testid="utility-compacting">{language.utility.compacting}</div>
            {/if}
            {#if compaction.note === 'failed'}
                <div class="text-sm text-textcolor2" role="status" data-testid="utility-compaction-failed">{language.utility.compactionFailed}</div>
            {/if}
            {#if compaction.tooLong}
                <div class="text-sm text-textcolor2" role="status" data-testid="utility-compaction-too-long">{language.utility.compactionTooLong}</div>
            {/if}
        </div>

        <ChecklistPanel checklist={utilityConversation.checklist} />
        <InstructionSources sources={getUtilityInstructions()} />
        <ToolStepList steps={getUtilitySteps()} />

        {#if utilityConversation.turns.length > 0}
            <div class="flex flex-wrap items-center gap-2 text-sm text-textcolor2">
                <!-- The shared Button takes no test id, so this is the outlined Button's markup. -->
                <button
                    class="min-h-11 rounded-md border border-darkborderc bg-transparent px-4 py-2 text-md text-textcolor2 shadow-xs transition-colors duration-200 hover:bg-darkbg risu-focus-ring"
                    class:opacity-50={!compaction.canCompactNow}
                    class:cursor-not-allowed={!compaction.canCompactNow}
                    disabled={!compaction.canCompactNow}
                    data-testid="utility-compact-now"
                    onclick={compactNow}
                >{language.utility.compactNow}</button>
                {#if compaction.compactNowReason === 'no-preset'}
                    <span data-testid="utility-compact-reason">{language.utility.compactNeedsPreset}</span>
                {:else if compaction.refusal !== null}
                    <span data-testid="utility-compact-reason">{compaction.refusal.text}</span>
                    <button
                        class="min-h-11 rounded-md border border-darkborderc bg-transparent px-4 py-2 text-md text-textcolor2 shadow-xs transition-colors duration-200 hover:bg-darkbg risu-focus-ring"
                        data-testid="utility-compact-manage"
                        onclick={() => { if (compaction.refusal !== null) openManager({ tab: 'presets', focusPresetId: compaction.refusal.presetId }) }}
                    >{language.utility.fixInManager}</button>
                {/if}
            </div>
        {/if}
        {#if chosen !== undefined && !compaction.windowKnown}
            <div class="text-sm text-textcolor2" data-testid="utility-compact-no-auto">{language.utility.compactNoAuto}</div>
        {/if}
        {#if utilityConversation.turns.length > 0}
            <div class="flex flex-wrap items-center gap-x-3 text-sm text-textcolor2">
                <span data-testid="utility-usage">{usageText}</span>
                <span data-testid="utility-usage-cost">{costText}</span>
            </div>
        {/if}
        <div class="flex flex-wrap items-center gap-2 text-sm text-textcolor2">
            <span id="utility-cap-label">{language.utility.capLabel}</span>
            <input
                type="number"
                min="0"
                step="1000"
                class="min-h-11 w-40 rounded-md border border-darkborderc bg-transparent px-2 text-textcolor focus:border-borderc focus:outline-hidden risu-focus-ring"
                aria-labelledby="utility-cap-label"
                aria-describedby="utility-cap-label utility-cap-help"
                data-testid="utility-cap-input"
                value={usage.capTokens}
                disabled={readOnly || running}
                onchange={commitCap}
            />
            <span id="utility-cap-help">{language.utility.capHelp}</span>
        </div>

        <span id="utility-input-label" class="sr-only">{language.utility.messagePlaceholder}</span>
        {#if sideChatOpen}
            <div class="flex flex-wrap items-center gap-2 text-sm text-textcolor2" data-testid="utility-side-chat-notice">
                <span>{language.utility.sideChatElsewhere}</span>
                <Button className="min-h-11" styled="outlined" onclick={showSideChatLayer}>{language.utility.sideChatOpen}</Button>
            </div>
        {:else}
        <AppDataReadingChip shown={boundView?.readsAppData === true} />
        {/if}
        {#if pinnedSkill !== null && !sideChatOpen}
            <div class="flex items-center gap-2 text-sm text-textcolor2" data-testid="utility-skill-pin">
                <span>{fillLang(language.utility.slash.skillChip, { name: pinnedSkill })}</span>
                <button
                    class="flex min-h-11 min-w-11 items-center justify-center rounded-md border border-darkborderc text-textcolor2 hover:bg-darkbg risu-focus-ring"
                    aria-label={fillLang(language.utility.slash.skillChipRemove, { name: pinnedSkill })}
                    data-testid="utility-skill-pin-remove"
                    onclick={clearUtilityPin}
                >&times;</button>
            </div>
        {/if}
        {#if !sideChatOpen}
        <div class="relative w-full">
            <SlashSuggest
                bind:this={slash}
                bind:open={slashOpen}
                bind:activeId={slashActiveId}
                area={draftField}
                text={utilityDraft.text}
                locked={false}
                surface="utility"
                owner={null}
                origin={null}
                sources={slashSources}
                listId="utility-slash-list"
                onaccept={(next) => { utilityDraft.text = next }}
            />
            <textarea
                bind:this={draftField}
                class="min-h-24 w-full resize-y rounded-md border border-darkborderc bg-transparent px-4 py-2 text-textcolor focus:border-borderc focus:outline-hidden risu-focus-ring"
                placeholder={language.utility.messagePlaceholder}
                aria-labelledby="utility-input-label"
                aria-describedby="utility-input-label"
                aria-autocomplete={slashOpen ? 'list' : undefined}
                aria-controls={slashOpen ? 'utility-slash-list' : undefined}
                aria-activedescendant={slashOpen ? slashActiveId : undefined}
                data-testid="utility-input"
                data-reading-return
                bind:value={utilityDraft.text}
                onkeydown={(event) => { slash?.handleKey(event) }}
            ></textarea>
        </div>
        {/if}

        {#if showWriting}
            <div class="flex flex-wrap items-center gap-2 text-sm text-textcolor2">
                <span role="status" data-testid="utility-scheduled-writing">{language.scheduledRuns.replyBeingWritten}</span>
                <Button className="min-h-11" styled="danger" disabled={writingStopDisabled} onclick={stopWriting}>{language.utility.stop}</Button>
            </div>
        {/if}
        <div class="flex flex-wrap items-center gap-2">
            {#if sideChatOpen}
                <!-- No Send or Stop: a side chat is continued only in its layer. -->
            {:else if running}
                <Button className="min-h-11" styled="danger" onclick={stopUtility}>{language.utility.stop}</Button>
            {:else}
                <Button className="min-h-11" disabled={!canSend} onclick={send}>{language.utility.send}</Button>
            {/if}
            <Button className="min-h-11" styled="outlined" onclick={startNew}>{language.utility.newConversation}</Button>
            <Button className="min-h-11" styled="outlined" disabled={utilityConversation.turns.length === 0} onclick={copyMarkdown}>{language.utility.copyMarkdown}</Button>
            <Button className="min-h-11" styled="outlined" disabled={utilityConversation.turns.length === 0} onclick={saveMarkdown}>{language.utility.saveMarkdown}</Button>
            {#if !sideChatOpen}
                <Button className="min-h-11" styled="outlined" disabled={!saved} ariaPressed={reminderOpen} onclick={() => { reminderFor = reminderOpen ? null : conversationId }}>{language.reminders.remindMe}</Button>
            {/if}
            {#if runsAvailable && !sideChatOpen}
                <Button className="min-h-11" styled="outlined" disabled={!saved} ariaPressed={scheduleOpen} onclick={() => { scheduleFor = scheduleOpen ? null : conversationId }}>{language.scheduledRuns.schedule}</Button>
            {/if}
            {#if notice}
                <span class="text-sm text-textcolor2" role="status">{notice}</span>
                {#if noticeFix !== null && noticeFix.text === notice}
                    <Button className="min-h-11" styled="outlined" onclick={() => { if (noticeFix !== null) openManager({ tab: 'presets', focusPresetId: noticeFix.presetId }) }}>{language.utility.fixInManager}</Button>
                {/if}
            {/if}
        </div>
        {#if reminderOpen && !sideChatOpen}
            <ReminderEditor conversationId={conversationId} onclose={() => { reminderFor = null }} />
        {/if}
        {#if scheduleOpen && !sideChatOpen}
            <ScheduleRunCard conversationId={conversationId} onclose={() => { scheduleFor = null }} />
        {/if}
    </div>
</div>
<UtilityReadingBar />
</div>
