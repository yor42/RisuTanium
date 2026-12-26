<script lang="ts">
    import { X } from '@lucide/svelte'
    import { get } from 'svelte/store'
    import { language } from 'src/lang'
    import { alertConfirm } from 'src/ts/alert'
    import { coversPage } from 'src/ts/alertEscape'
    import { taskShown } from 'src/ts/alertTask.svelte'
    import { backCloseHandler, registerBackHandler } from 'src/ts/backHandlers'
    import { isImeComposing } from 'src/ts/ime/compositionGuard'
    import { COMPOSER_DRAFT_KIND, registerDraft, unregisterDraft } from 'src/ts/localDrafts'
    import { assistantLabel, findAssistant, liveAssistants, resolveAssistantImage } from 'src/ts/process/utility/assistants/assistantModel'
    import { assistantRunStatus } from 'src/ts/process/utility/assistants/assistantStatus'
    import { setSideChatAssistant } from 'src/ts/process/utility/assistants/assistantStore'
    import { isBuiltinIris } from 'src/ts/process/utility/assistants/builtinIris'
    import { canStartHybrid } from 'src/ts/process/utility/assistants/hybridPersona'
    import { readableConversations } from 'src/ts/process/utility/conversations/conversationStore'
    import { sameSideChatKey, type SideChatKey } from 'src/ts/process/utility/conversations/conversationModel'
    import { findSideChatIn, sideChatSubjectOfKey } from 'src/ts/process/utility/conversations/sideChat'
    import {
        continueUtility,
        getUtilitySideChat,
        isUtilityConversationSaved,
        openSideChat,
        restoreUtilitySelection,
        sendUtility,
        startFreshSideChat,
        stopUtility,
        utilityConversation,
        utilitySelection,
        type SendResult,
        type UnsavedNotice,
    } from 'src/ts/process/utility/utilityConversation.svelte'
    import { alertStore, DBState } from 'src/ts/stores.svelte'
    import { assistantStatusLabel } from 'src/ts/manager/assistantImageText'
    import { replyLineOf } from 'src/ts/process/utility/runActivity'
    import { v4 } from 'uuid'
    import { registerShell } from '../Nexus/pattern/patternFocus'
    import PeerWaitingStrip from '../Others/PeerWaitingStrip.svelte'
    import Button from '../UI/GUI/Button.svelte'
    import SelectInput from '../UI/GUI/SelectInput.svelte'
    import AssistantImage from '../Utility/AssistantImage.svelte'
    import IrisTurnCards from '../Utility/IrisTurnCards.svelte'
    import ReminderCard from '../Utility/ReminderCard.svelte'
    import ReplyLine from '../Utility/ReplyLine.svelte'
    import { holdUtilityQuestions } from '../Utility/utilityQuestions.svelte'
    import SideChatNovel from './SideChatNovel.svelte'
    import SideChatReadingChip from './SideChatReadingChip.svelte'
    import { hideSideChatLayer, sideChatLayer } from './sideChatLayerState.svelte'

    const leaveConfirm = () => alertConfirm(language.utility.history.leaveConfirm)

    let notice = $state('')
    let unsavedWhy = $state<UnsavedNotice | null>(null)
    let offerFreshFor = $state<SideChatKey | null>(null)
    let draft = $state('')
    let turnsElement = $state<HTMLElement>()
    let composerElement = $state<HTMLTextAreaElement>()
    let faceAvailable = $state(true)

    restoreUtilitySelection()
    // The delete-oldest and token-cap questions are asked here while this layer is the screen the user sees. The hold is made
    // at creation and released on destroy; a question parked before this mounted drains to it.
    holdUtilityQuestions(alertConfirm)

    const openKey = $derived.by(() => {
        const read = getUtilitySideChat()
        return read.kind === 'key' ? read.key : null
    })
    const assistantId = $derived(utilityConversation.assistantId)
    const assistant = $derived(assistantId === null ? undefined : findAssistant(assistantId))
    const runStatus = $derived(assistantRunStatus(utilityConversation))
    const faceKey = $derived(assistant === undefined ? null : resolveAssistantImage(assistant, runStatus))
    const assistantName = $derived(assistant === undefined ? language.utility.titleHybrid : assistantLabel(assistant))
    const subject = $derived(sideChatSubjectOfKey(getUtilitySideChat(), DBState.db.characters ?? []))
    const saved = $derived(isUtilityConversationSaved())
    const conversationId = $derived(utilityConversation.conversationId)
    const running = $derived(utilityConversation.runId !== null)
    const busy = $derived(running || utilityConversation.preparing)
    const readOnly = $derived(utilityConversation.readOnly)
    const canSend = $derived(!busy && readOnly === null && draft.trim() !== '')
    const canContinue = $derived(!busy && readOnly === null)
    // While the full-chat offer shows, it is the only fresh-start control: the header one is hidden so there is never a pair.
    const fullOffered = $derived(offerFreshFor !== null && openKey !== null && sameSideChatKey(offerFreshFor, openKey))
    // A saved side chat is "earlier" when the open one of its pair is another record; an unsaved draft is never earlier.
    const earlier = $derived.by(() => {
        if (openKey === null || assistantId === null || !saved) {
            return false
        }
        return findSideChatIn(readableConversations(), openKey, assistantId)?.id !== conversationId
    })

    function slotName(id: string): string {
        const slot = DBState.db.characters?.find((candidate) => candidate?.chaId === id)
        return typeof slot?.name === 'string' && slot.name.trim() !== '' ? slot.name : language.utility.sideChatUnnamed
    }

    const subjectText = $derived.by(() => {
        if (subject === null || subject.kind === 'unreadable') {
            return ''
        }
        if (subject.kind === 'general') {
            return language.utility.sideChatGeneralTitle
        }
        return slotName(subject.kind === 'character' ? subject.chaId : subject.id)
    })
    const removedText = $derived(
        subject !== null && (subject.kind === 'character' || subject.kind === 'group') && subject.removed
            ? (subject.kind === 'character' ? language.utility.sideChatRemovedCharacter : language.utility.sideChatRemovedGroup)
            : '',
    )

    // The layer shows only while the open state holds a side chat: every way out of one hides it.
    $effect(() => {
        if (utilityConversation.sideChat.kind === 'none') {
            hideSideChatLayer()
        }
    })

    // Unsent text is a local draft while the input holds any, so a page that cannot save offers the drafts wording on its
    // park prompt. Only the emptiness is tracked.
    const draftKey = `side-chat-input-${v4()}`
    const hasDraft = $derived(draft !== '')
    $effect(() => {
        if (hasDraft) {
            registerDraft(draftKey, COMPOSER_DRAFT_KIND)
            return () => unregisterDraft(draftKey)
        }
    })

    // Back does what the close control does; closing only hides, so a run keeps going (nothing here stops it).
    $effect(() => registerBackHandler(backCloseHandler({
        isOpen: () => sideChatLayer.shown,
        snapshot: () => sideChatLayer.shown,
        close: hideSideChatLayer,
    })))

    // The layer is the topmost pattern shell while mounted, so a sheet or dialog underneath takes no key and no focus.
    // Its root is opaque and full-screen at the layer level, so toasts stay unpaused above it: a paused stack would sit beneath the root.
    $effect(() => registerShell({}, undefined, { pausesToasts: false }))

    // Escape closes the layer unless an alert or task over it answers the key, or an IME composition owns it.
    $effect(() => {
        function onKey(event: KeyboardEvent): void {
            if (event.key !== 'Escape' || coversPage(get(alertStore).type) || taskShown() || event.isComposing || event.keyCode === 229) {
                return
            }
            event.preventDefault()
            event.stopPropagation()
            event.stopImmediatePropagation()
            if (!event.repeat) {
                hideSideChatLayer()
            }
        }
        window.addEventListener('keydown', onKey, true)
        return () => window.removeEventListener('keydown', onKey, true)
    })

    // The layer opens ready to type.
    $effect(() => {
        composerElement?.focus()
    })

    const lastLine = $derived.by(() => {
        const last = utilityConversation.turns[utilityConversation.turns.length - 1]
        return last === undefined ? null : replyLineOf(last, utilityConversation.activity)
    })

    // Keeps the newest text, and the line below it, in view while a reply streams.
    $effect(() => {
        void utilityConversation.turns.length
        void utilityConversation.turns[utilityConversation.turns.length - 1]?.content
        void lastLine
        if (turnsElement) {
            turnsElement.scrollTop = turnsElement.scrollHeight
        }
    })

    function showResult(result: SendResult): void {
        unsavedWhy = result.status === 'sent' && !result.saved ? (result.notice ?? null) : null
        offerFreshFor = result.status === 'refused' && result.reason === 'conversation-full' ? openKey : null
        if (result.status === 'refused' && result.reason !== 'conversation-full' && result.message !== '') {
            notice = result.message
        }
    }

    async function send(): Promise<void> {
        if (!canSend) {
            return
        }
        const text = draft
        draft = ''
        notice = ''
        const result = await sendUtility(utilitySelection.presetId, text, { surface: 'hybrid' })
        // A refused send keeps the typed text, unless something new was typed meanwhile.
        if (result.status === 'refused' && draft === '') {
            draft = text
        }
        showResult(result)
    }

    async function continueRun(): Promise<void> {
        if (!canContinue) {
            return
        }
        notice = ''
        showResult(await continueUtility(utilitySelection.presetId, { surface: 'hybrid' }))
    }

    async function startFresh(): Promise<void> {
        const key = openKey
        if (key === null || assistantId === null) {
            return
        }
        if (await startFreshSideChat(key, assistantId, leaveConfirm) === 'opened') {
            offerFreshFor = null
            notice = ''
            unsavedWhy = null
        }
    }

    // Opens B's own side chat first; the pointer is written only after that succeeds, so a declined ask or a refusal
    // writes nothing and the select returns to the open assistant.
    async function pickAssistant(next: string): Promise<void> {
        if (next === assistantId || openKey === null || busy) {
            return
        }
        if (await openSideChat(openKey, next, leaveConfirm) === 'opened') {
            setSideChatAssistant(next)
            offerFreshFor = null
            notice = ''
            unsavedWhy = null
        }
    }

    function onComposerKey(event: KeyboardEvent): void {
        if (event.key !== 'Enter' || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey || isImeComposing(event)) {
            return
        }
        event.preventDefault()
        void send()
    }

    const sameKey = (a: SideChatKey | null, b: SideChatKey | null): boolean => a !== null && b !== null && sameSideChatKey(a, b)
</script>

{#snippet banners()}
    {#if readOnly === 'workspace'}
        <div class="rounded-md border border-draculared p-2 text-draculared" role="alert" data-testid="side-chat-readonly-workspace">{language.utility.readOnlyWorkspaceGone}</div>
    {:else if readOnly === 'assistant'}
        <div class="rounded-md border border-draculared p-2 text-draculared" role="alert" data-testid="side-chat-readonly-assistant">{language.utility.readOnlyAssistantGone}</div>
    {:else if readOnly !== null}
        <div class="rounded-md border border-draculared p-2 text-draculared" role="alert" data-testid="side-chat-readonly-newer">{language.utility.readOnlyNewer}</div>
    {/if}
{/snippet}

{#snippet notSavedNote()}
    {#if !saved && utilityConversation.turns.length > 0}
        <div class="text-sm text-textcolor2" data-testid="side-chat-not-saved">
            <p>{language.utility.notSavedNote}</p>
            {#if unsavedWhy !== null}
                <p data-testid="side-chat-not-saved-why">{language.utility.unsavedWhy[unsavedWhy === 'too-many-pages' ? 'tooManyPages' : unsavedWhy === 'entry-full' ? 'entryFull' : unsavedWhy === 'storage-full' ? 'storageFull' : 'declined']}</p>
            {/if}
        </div>
    {/if}
{/snippet}

<div
    class="fixed inset-0 flex flex-col bg-bgcolor text-textcolor outline-hidden"
    style="z-index: var(--pattern-z-layer)"
    role="dialog"
    aria-modal="true"
    aria-label={language.utility.sideChatMarker}
    tabindex="-1"
    data-part="side-chat"
    data-testid="side-chat-layer"
>
    <div class="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-darkborderc px-3 py-2" data-part="side-chat-header" data-testid="side-chat-header">
        {#if faceKey !== null && sideChatLayer.theme === 'chat'}
            <div class="pointer-events-none flex h-14 w-14 shrink-0 items-center justify-center" class:hidden={!faceAvailable} data-part="side-chat-face" data-testid="side-chat-face">
                <AssistantImage imageKey={faceKey} mode="live" tier={2} fade size={56} alt={assistantStatusLabel(runStatus)} bind:available={faceAvailable} />
            </div>
        {/if}
        <div class="flex min-w-0 grow flex-col">
            <div class="flex min-w-0 flex-wrap items-center gap-2">
                <h1 class="min-w-0 truncate text-lg font-bold" data-testid="side-chat-assistant">{assistantName}</h1>
                {#if assistantId !== null && isBuiltinIris(assistantId)}
                    <span class="rounded-md border border-darkborderc px-2 text-sm text-textcolor2" data-part="side-chat-marker" data-testid="side-chat-builtin">{language.utility.manager.assistantBuiltinMark}</span>
                {/if}
            </div>
            <div class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm text-textcolor2">
                <span class="min-w-0 truncate" data-part="side-chat-subject" data-testid="side-chat-subject"><bdi>{subjectText}</bdi></span>
                {#if removedText !== ''}
                    <span class="rounded-md border border-darkborderc px-2" data-part="side-chat-marker" data-testid="side-chat-removed">{removedText}</span>
                {/if}
                {#if earlier}
                    <span class="rounded-md border border-darkborderc px-2" data-part="side-chat-marker" data-testid="side-chat-earlier">{language.utility.sideChatEarlier}</span>
                {/if}
            </div>
        </div>
        <div class="flex shrink-0 items-center gap-1" role="group" data-testid="side-chat-view-toggle">
            <button
                type="button"
                class="min-h-11 rounded-md border border-darkborderc px-3 text-sm risu-focus-ring {sideChatLayer.theme === 'chat' ? 'bg-selected text-textcolor' : 'text-textcolor2 hover:text-textcolor'}"
                aria-pressed={sideChatLayer.theme === 'chat'}
                data-testid="side-chat-view-chat"
                onclick={() => { sideChatLayer.theme = 'chat' }}
            >{language.iris.chatView}</button>
            <button
                type="button"
                class="min-h-11 rounded-md border border-darkborderc px-3 text-sm risu-focus-ring {sideChatLayer.theme === 'novel' ? 'bg-selected text-textcolor' : 'text-textcolor2 hover:text-textcolor'}"
                aria-pressed={sideChatLayer.theme === 'novel'}
                data-testid="side-chat-view-novel"
                onclick={() => { sideChatLayer.theme = 'novel' }}
            >{language.iris.novelView}</button>
        </div>
        <button
            type="button"
            class="flex min-h-11 min-w-11 shrink-0 items-center justify-center text-textcolor2 hover:text-textcolor risu-focus-ring"
            aria-label={language.utility.sideChatClose}
            data-testid="side-chat-close"
            onclick={hideSideChatLayer}
        >
            <X />
        </button>
        <div class="flex w-full min-w-0 flex-wrap items-center gap-2">
            <span id="side-chat-assistant-label" class="text-sm text-textcolor2">{language.utility.sideChatAssistantLabel}</span>
            <SelectInput
                labelId="side-chat-assistant-label"
                size="sm"
                className="min-h-11 min-w-40"
                value={assistantId ?? ''}
                onchange={(event) => {
                    const element = event.currentTarget
                    void pickAssistant(element.value).then(() => { element.value = assistantId ?? '' })
                }}
            >
                {#if assistantId === null || assistant === undefined}
                    <option value={assistantId ?? ''} disabled>{language.utility.titleHybrid}</option>
                {/if}
                {#each liveAssistants() as option (option.id)}
                    <option value={option.id} disabled={busy || !canStartHybrid(option.id)}>{assistantLabel(option)}{isBuiltinIris(option.id) ? ` (${language.utility.manager.assistantBuiltinMark})` : ''}</option>
                {/each}
            </SelectInput>
            <span class="min-w-0 text-sm text-textcolor2">{language.utility.sideChatAssistantHint}</span>
            <SideChatReadingChip />
            {#if !fullOffered}
                <button
                    type="button"
                    class="min-h-11 rounded-md border border-darkborderc px-3 text-sm text-textcolor2 hover:text-textcolor risu-focus-ring disabled:opacity-50"
                    disabled={utilityConversation.preparing || openKey === null || assistantId === null || !canStartHybrid(assistantId)}
                    data-testid="side-chat-fresh-start"
                    onclick={startFresh}
                >{language.utility.sideChatStartFresh}</button>
            {/if}
        </div>
    </div>
    <PeerWaitingStrip />
    {#if sideChatLayer.theme === 'novel'}
        <div class="flex min-h-0 grow flex-col">
            <div class="flex flex-col gap-2 px-3 pt-2 empty:hidden">
                {@render banners()}
            </div>
            <SideChatNovel />
            <div class="px-3 pb-2 empty:hidden">
                {@render notSavedNote()}
            </div>
        </div>
    {:else}
        <div class="flex min-h-0 grow flex-col gap-3 overflow-y-auto p-3" data-part="side-chat-turns" data-testid="side-chat-turns" bind:this={turnsElement}>
            {@render banners()}
            {#each utilityConversation.turns as turn, index}
                {@const turnId = utilityConversation.turnMeta[index]?.id ?? ''}
                <div class="rounded-md border border-darkborderc bg-darkbg p-3">
                    <div class="mb-1 text-sm text-textcolor2">
                        {turn.role === 'user' ? language.utility.roleYou : language.utility.roleAssistant}
                    </div>
                    <!-- Reply text is shown as plain text only; it is never parsed as markup. -->
                    <div class="whitespace-pre-wrap break-words" data-testid="side-chat-turn-text">{turn.content}</div>
                    {#if turn.role === 'assistant' && turn.state !== 'streaming' && saved && turnId !== ''}
                        <ReminderCard conversationId={conversationId} turnId={turnId} refreshKey={utilityConversation.runId ?? ''} />
                        <IrisTurnCards conversationId={conversationId} turnId={turnId} refreshKey={utilityConversation.runId ?? ''} running={running} />
                    {/if}
                    {#if turn.state === 'streaming'}
                        <ReplyLine {turn} activity={utilityConversation.activity} />
                    {:else if turn.state === 'stopped'}
                        <div class="text-textcolor2" data-testid="side-chat-turn-stopped">{language.utility.stopped}</div>
                    {:else if turn.state === 'failed'}
                        <div class="text-draculared" role="alert" data-testid="side-chat-turn-error">{language.utility.failedPrefix} {turn.error}</div>
                        {#if turn.capped !== undefined && index === utilityConversation.turns.length - 1}
                            <Button className="mt-2 min-h-11" styled="outlined" disabled={!canContinue} onclick={continueRun}>{language.utility.continue}</Button>
                        {/if}
                    {/if}
                </div>
            {/each}
            {@render notSavedNote()}
        </div>
    {/if}
    <div class="flex shrink-0 flex-col gap-2 border-t border-darkborderc p-3">
        {#if fullOffered}
            <div class="flex flex-wrap items-center gap-2 text-sm text-textcolor2" data-testid="side-chat-full">
                <span>{language.utility.sideChatFull}</span>
                <Button className="min-h-11" styled="outlined" onclick={startFresh}><span data-part="side-chat-fresh" data-testid="side-chat-fresh">{language.utility.sideChatStartFresh}</span></Button>
            </div>
        {/if}
        {#if notice}
            <div class="text-sm text-textcolor2" role="status" data-testid="side-chat-notice">{notice}</div>
        {/if}
        <textarea
            class="min-h-20 w-full resize-none rounded-md border border-darkborderc bg-transparent px-3 py-2 text-textcolor focus:border-borderc focus:outline-hidden risu-focus-ring"
            placeholder={language.utility.messagePlaceholder}
            aria-label={language.utility.messagePlaceholder}
            data-part="side-chat-input"
            data-testid="side-chat-input"
            bind:this={composerElement}
            bind:value={draft}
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
