<script lang="ts">
    import { X } from '@lucide/svelte'
    import { language } from 'src/lang'
    import { alertConfirm } from 'src/ts/alert'
    import { COMPOSER_DRAFT_KIND, registerDraft, unregisterDraft } from 'src/ts/localDrafts'
    import { isImeComposing } from 'src/ts/ime/compositionGuard'
    import {
        getUtilityConversationId,
        getUtilityMode,
        quietLiveReply,
        restoreUtilitySelection,
        sendUtility,
        stopUtility,
        subscribeFinalReplies,
        utilityConversation,
        utilitySelection,
    } from 'src/ts/process/utility/utilityConversation.svelte'
    import type { ReadingContext } from 'src/ts/process/utility/speech/voiceUiEntry'
    import { findAssistant, resolveAssistantImage } from 'src/ts/process/utility/assistants/assistantModel'
    import { assistantRunStatus } from 'src/ts/process/utility/assistants/assistantStatus'
    import { assistantStatusLabel } from 'src/ts/manager/assistantImageText'
    import { replyLineOf } from 'src/ts/process/utility/runActivity'
    import { parseUtilityLine } from 'src/ts/process/utility/slashUtility'
    import { v4 } from 'uuid'
    import Button from '../UI/GUI/Button.svelte'
    import AllowanceChip from '../Utility/AllowanceChip.svelte'
    import AssistantImage from '../Utility/AssistantImage.svelte'
    import ReplyLine from '../Utility/ReplyLine.svelte'
    import SpeakingMark from '../Utility/SpeakingMark.svelte'
    import { utilityDraft } from '../Utility/utilityDraft.svelte'
    import { holdUtilityQuestions } from '../Utility/utilityQuestions.svelte'
    import UtilityReadAloud from '../Utility/UtilityReadAloud.svelte'
    import UtilityReadingBar from '../Utility/UtilityReadingBar.svelte'
    import { attachAutoReading, handOverReading, readAloudUi, watchReadingContext } from '../Utility/readAloudState.svelte'

    interface Props {
        /** Restores the window and minimizes it. */
        onclose: () => void
        /** Restores the window and shows the full Hybrid screen. */
        onopenfull: () => void | Promise<void>
    }

    const { onclose, onopenfull }: Props = $props()

    /** How many of the latest turns the compact view shows. */
    const SHOWN_TURNS = 10

    let notice = $state('')
    let turnsElement = $state<HTMLElement>()
    let composerElement = $state<HTMLTextAreaElement>()

    restoreUtilitySelection()
    // The delete-oldest and token-cap questions are asked here while the full screen is not mounted. The hold is made at
    // creation and released on destroy.
    holdUtilityQuestions(alertConfirm)

    const assistantName = $derived.by(() => {
        const id = utilityConversation.assistantId
        const name = id === null ? null : findAssistant(id)?.name ?? null
        return name !== null && name !== '' ? name : language.utility.titleHybrid
    })
    const runStatus = $derived(assistantRunStatus(utilityConversation))
    const faceKey = $derived.by(() => {
        const id = utilityConversation.assistantId
        const view = id === null ? undefined : findAssistant(id)
        return view?.readable ? resolveAssistantImage(view, runStatus) : null
    })
    let faceAvailable = $state(true)
    const turns = $derived(utilityConversation.turns.slice(-SHOWN_TURNS))
    // A reply is named by its place in the whole conversation, as the full screen names it.
    const firstShown = $derived(utilityConversation.turns.length - turns.length)
    const conversationId = $derived(getUtilityConversationId())
    const readingAssistant = $derived(getUtilityMode() === 'hybrid' ? utilityConversation.assistantId : null)
    const turnKey = (index: number) => `${conversationId}:${utilityConversation.turnMeta[firstShown + index]?.id || firstShown + index}`
    // The notice under the newest reply sits below its text; one under an earlier reply is left where it is.
    const lastNotice = $derived(turns.length > 0 && readAloudUi.notice?.turn === turnKey(turns.length - 1) ? readAloudUi.notice : null)
    const running = $derived(utilityConversation.runId !== null)
    const canSend = $derived(
        !running && !utilityConversation.preparing && utilityConversation.readOnly === null && utilityDraft.text.trim() !== '',
    )

    // Unsent text is a local draft while the input holds any, so a page that cannot save offers the drafts wording on its
    // park prompt even when the full screen is not mounted to register it. Only the emptiness is tracked.
    const draftKey = `quick-chat-input-${v4()}`
    const hasDraft = $derived(utilityDraft.text !== '')
    $effect(() => {
        if (hasDraft) {
            registerDraft(draftKey, COMPOSER_DRAFT_KIND)
            return () => unregisterDraft(draftKey)
        }
    })

    // The layer opens ready to type: the composer takes focus once it exists.
    $effect(() => {
        composerElement?.focus()
    })

    const lastLine = $derived.by(() => {
        const last = turns[turns.length - 1]
        return last === undefined ? null : replyLineOf(last, utilityConversation.activity)
    })

    // Keeps the newest text, and the line below it, in view while a reply streams.
    $effect(() => {
        void turns.length
        void turns[turns.length - 1]?.content
        void lastLine
        void lastNotice
        if (turnsElement) {
            turnsElement.scrollTop = turnsElement.scrollHeight
        }
    })

    // A reading never moves to another conversation, assistant or mode; leaving the layer ends it unless the full chat takes it.
    function readingContext(): ReadingContext {
        return { conversationId: getUtilityConversationId(), assistantId: utilityConversation.assistantId, mode: getUtilityMode() }
    }
    $effect(() => { watchReadingContext(readingContext()) })
    $effect(() => attachAutoReading(subscribeFinalReplies, { surface: 'quick-chat', quiet: quietLiveReply }))

    /** Opens the full chat as a move, so that the layer's end does not stop a reading. Resolves once the full chat shows. */
    async function moveToFullChat(): Promise<void> {
        const moved = handOverReading()
        await Promise.all([moved, onopenfull()])
    }

    function openFullChat() {
        void moveToFullChat().catch((error: unknown) => console.error('Quick Chat: the full chat did not open:', error))
    }

    async function send() {
        if (!canSend) {
            return
        }
        // A slash line is not sent from here: the text stays and the note says where commands work.
        if (parseUtilityLine(utilityDraft.text).kind !== 'message') {
            notice = language.quickChatCommandsInFull
            return
        }
        const text = utilityDraft.text
        utilityDraft.text = ''
        notice = ''
        const result = await sendUtility(utilitySelection.presetId, text, { surface: 'quick-chat' })
        // A refused send keeps the typed text, unless something new was typed meanwhile.
        if (result.status === 'refused') {
            if (utilityDraft.text === '') {
                utilityDraft.text = text
            }
            if (result.message !== '') {
                notice = result.message
            }
        }
    }

    // Enter sends; Shift+Enter, and any key during an IME composition, leave the key to the field.
    function onComposerKey(event: KeyboardEvent) {
        if (event.key !== 'Enter' || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey || isImeComposing(event)) {
            return
        }
        event.preventDefault()
        void send()
    }
</script>

<!-- Escape is handled by the controller's window listener, which is live exactly while this layer is shown. The layer takes the pattern layer z-index and follows the screen chain in the DOM, so it paints above the chain's sheets and dialogs at the same z-index; the alert and task layers come later in the DOM and stay above it. -->
<div
    class="fixed inset-0 flex flex-col bg-bgcolor text-textcolor outline-hidden"
    style="z-index: var(--pattern-z-layer)"
    role="dialog"
    aria-modal="true"
    aria-label={language.quickChatCompactLabel}
    tabindex="-1"
    data-part="quick-chat-compact"
    data-testid="quick-chat-compact"
>
    <div class="flex shrink-0 flex-wrap items-center gap-2 border-b border-darkborderc px-3 py-2" data-testid="quick-chat-compact-header">
        <h1 class="min-w-0 grow truncate text-lg font-bold" data-testid="quick-chat-compact-assistant">{assistantName}</h1>
        {#if faceKey === null || !faceAvailable}
            <SpeakingMark assistantId={readingAssistant} />
        {/if}
        <AllowanceChip />
        <Button className="min-h-11" styled="outlined" onclick={openFullChat}>{language.quickChatOpenFull}</Button>
        <div class="flex shrink-0 items-center gap-2">
            {#if faceKey !== null}
                <div class="pointer-events-none relative flex h-16 w-16 items-center justify-center" class:hidden={!faceAvailable} data-part="quick-chat-compact-chibi" data-testid="quick-chat-compact-chibi">
                    <AssistantImage imageKey={faceKey} mode="live" tier={2} fade size={64} alt={assistantStatusLabel(runStatus)} bind:available={faceAvailable} />
                    {#if faceAvailable}
                        <SpeakingMark assistantId={readingAssistant} overlay />
                    {/if}
                </div>
            {/if}
            <button class="flex min-h-11 min-w-11 items-center justify-center text-textcolor2 hover:text-textcolor risu-focus-ring" aria-label={language.quickChatClose} data-testid="quick-chat-compact-close" onclick={onclose}>
                <X />
            </button>
        </div>
    </div>
    <div class="flex min-h-0 grow flex-col gap-3 overflow-y-auto p-3" data-part="quick-chat-compact-turns" data-testid="quick-chat-compact-turns" bind:this={turnsElement}>
        {#each turns as turn, index}
            <div class="rounded-md border border-darkborderc bg-darkbg p-3">
                <div class="mb-1 text-sm text-textcolor2">
                    {turn.role === 'user' ? language.utility.roleYou : language.utility.roleAssistant}
                </div>
                <!-- Reply text is shown as plain text only; it is never parsed as markup. -->
                <div class="whitespace-pre-wrap break-words" data-testid="quick-chat-turn-text">{turn.content}</div>
                {#if readingAssistant !== null && turn.role === 'assistant' && turn.state === 'done' && turn.content.trim() !== ''}
                    <!-- A notice's settings button would open the manager under this layer, so the full chat is opened first. -->
                    <UtilityReadAloud
                        turn={turnKey(index)}
                        assistantId={readingAssistant}
                        content={turn.content}
                        contextNow={readingContext}
                        beforeSettings={moveToFullChat}
                    />
                {/if}
                {#if turn.state === 'streaming'}
                    <ReplyLine {turn} activity={utilityConversation.activity} />
                {:else if turn.state === 'stopped'}
                    <div class="text-textcolor2" data-testid="quick-chat-turn-stopped">{language.utility.stopped}</div>
                {:else if turn.state === 'failed'}
                    <div class="text-draculared" role="alert" data-testid="quick-chat-turn-error">{language.utility.failedPrefix} {turn.error}</div>
                {/if}
            </div>
        {/each}
    </div>
    <UtilityReadingBar />
    <div class="flex shrink-0 flex-col gap-2 border-t border-darkborderc p-3">
        {#if notice}
            <div class="text-sm text-textcolor2" role="status" data-testid="quick-chat-compact-notice">{notice}</div>
        {/if}
        <textarea
            class="min-h-20 w-full resize-none rounded-md border border-darkborderc bg-transparent px-3 py-2 text-textcolor focus:border-borderc focus:outline-hidden risu-focus-ring"
            placeholder={language.quickChatComposerHint}
            aria-label={language.utility.messagePlaceholder}
            data-part="quick-chat-compact-input"
            data-testid="quick-chat-compact-input"
            data-reading-return
            bind:this={composerElement}
            bind:value={utilityDraft.text}
            onkeydown={onComposerKey}
        ></textarea>
        <div class="flex items-center gap-2">
            {#if running}
                <Button className="min-h-11" styled="danger" onclick={stopUtility}>{language.utility.stop}</Button>
            {:else}
                <Button className="min-h-11" disabled={!canSend} onclick={send}>{language.utility.send}</Button>
            {/if}
        </div>
    </div>
</div>
