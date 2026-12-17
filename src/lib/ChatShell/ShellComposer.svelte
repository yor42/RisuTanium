<script lang="ts">
    import { onDestroy } from 'svelte'
    import { v4 } from 'uuid'
    import { shownPersonaName } from '../../ts/personaList'
    import { fitTextareaHeight } from '../../ts/chatShell/autoGrowTextarea'
    import ChevronUpIcon from '@lucide/svelte/icons/chevron-up'
    import PlusIcon from '@lucide/svelte/icons/plus'
    import SendHorizontalIcon from '@lucide/svelte/icons/send-horizontal'
    import SquareIcon from '@lucide/svelte/icons/square'
    import { DBState, popUpEditorStore, selIdState } from '../../ts/stores.svelte'
    import { nativeReplyRunsIn } from '../../ts/nativeReply/runningReplies.svelte'
    import { relistWhileNativeBlocked } from '../../ts/nativeReply/runningRelist.svelte'
    import { processStageIn } from '../../ts/process/generationOwnership.svelte'
    import { sendMain, stopComposerWorkIn, isAutoModeActive, isComposerBusyIn, isComposerLockedIn, reroll, updateInputTransateMessage, type ComposerActionsSource } from '../../ts/process/composerActions.svelte'
    import { createComposerSurface, beginChatFileUpload, trackChatFileUpload, trackChatFileAttachment, attachmentsForDraft } from '../../ts/process/composerSurface.svelte'
    import * as composerDrafts from '../../ts/process/composerDrafts.svelte'
    import { COMPOSER_DRAFT_KIND, registerDraft, unregisterDraft } from '../../ts/localDrafts'
    import { postChatFile } from '../../ts/process/files/multisend'
    import { attachPlanned, filesOfClipboard, filesOfTransfer, isFileDrag, planFiles, reportSkipped, type AttachableFile, type SkippedFile } from '../../ts/process/files/attachFiles'
    import { originOf, type OriginHint } from '../../ts/process/chatOrigin'
    import { isStopDeletePending } from '../../ts/chatShell/stopDelete.svelte'
    import { shellGenerationSource } from '../../ts/chatShell/sendFailure.svelte'
    import { language } from '../../lang'
    import Suggestion from '../ChatScreens/Suggestion.svelte'
    import SlashSuggest from '../ChatScreens/SlashSuggest.svelte'
    import ExtrasStrip from './ExtrasStrip.svelte'
    import { createEnterKeyController } from '../../ts/chatShell/enterKey'
    import { streamTextHold } from '../../ts/chatShell/streamTextHold'
    import { composerStageLabel } from '../../ts/chatShell/composerStage'
    import { readEnterMode, writeEnterMode, type EnterMode } from '../../ts/chatShell/deviceSettings'

    interface Props {
        onplus: (opener: HTMLElement) => void
        onpersona: (opener: HTMLElement) => void
        onhardwarechange?: (seen: boolean) => void
        stickersOpen?: boolean
        // True while the persona menu this tab opens is showing.
        personaexpanded?: boolean
    }

    let { onplus, onpersona, onhardwarechange, stickersOpen = $bindable(false), personaexpanded = false }: Props = $props()
    let character = $derived(DBState.db.characters[selIdState.selId])
    let chat = $derived(character?.chats?.[character.chatPage])
    let personaName = $derived.by(() => {
        const boundAt = chat?.bindedPersona ? (DBState.db.personas ?? []).findIndex((persona) => persona?.id === chat.bindedPersona) : -1
        return boundAt >= 0 ? shownPersonaName(DBState.db, boundAt) : DBState.db.username
    })
    // A send while a stop-and-delete waits would build its prompt from the reply about to be removed.
    let sendWaitsForDelete = $derived(character?.chaId && chat?.id ? isStopDeletePending(originOf(character, chat)) : false)
    // The shown chat's own work decides Stop; work in another chat only disables Send, and typing stays allowed.
    let shownOrigin = $derived(character?.chaId && chat?.id ? originOf(character, chat) : null)
    let shownBusy = $derived(shownOrigin ? isComposerBusyIn(shownOrigin) : false)
    // A native reply the page no longer holds targets this chat: no unit holds it, but a send into it is refused.
    let shownNativeReply = $derived(shownOrigin ? nativeReplyRunsIn(shownOrigin) : false)
    let shownLocked = $derived(shownOrigin ? isComposerLockedIn(shownOrigin) : false)
    let sendBlocked = $derived(sendWaitsForDelete || shownNativeReply)
    // Only the refusal for a native reply re-lists; a unit that writes in the shown chat shows Stop and wins.
    relistWhileNativeBlocked(() => shownNativeReply && !shownBusy ? shownOrigin : null)
    const surface = createComposerSurface({ character: () => character, chat: () => chat })
    let shownDraft = $derived(surface.shownDraft)
    let shownAttachments = $derived(attachmentsForDraft(surface.currentDraftKey))
    let enterMode: EnterMode = $state(readEnterMode(DBState.db.sendWithEnter))
    const enter = createEnterKeyController()
    const source: ComposerActionsSource = shellGenerationSource(() => {})
    const composerDraftKey = v4()
    const blockedReasonId = `chat-send-blocked-${composerDraftKey}`
    const personaHintId = `chat-persona-hint-${composerDraftKey}`
    // A select's own screen reader stop speaks its description, not its wrapping label, so the label text leads the description.
    const enterLabelId = `chat-enter-label-${composerDraftKey}`
    const enterScopeId = `chat-enter-scope-${composerDraftKey}`
    const enterHelpId = `chat-enter-help-${composerDraftKey}`
    let input = $state<HTMLTextAreaElement>()
    let translateInput = $state<HTMLTextAreaElement>()
    let popupTimer: ReturnType<typeof setInterval> | null = null
    let slash = $state<{ handleKey: (event: KeyboardEvent) => boolean }>()
    let slashOpen = $state(false)
    let slashActiveId = $state<string | undefined>(undefined)
    const slashListId = `chat-slash-list-${composerDraftKey}`

    function selectSticker(asset: [string, string, string]): void {
        if (shownLocked) return
        let fileType = 'img'
        if (asset[2] === 'mp4' || asset[2] === 'webm') fileType = 'video'
        else if (asset[2] === 'mp3' || asset[2] === 'wav') fileType = 'audio'
        surface.writeDraft((record) => { record.messageInput += `<span class='notranslate' translate='no'>{{${fileType}::${asset[0]}}}</span> *${asset[0]} added*` })
    }

    // A nonempty on-screen record must block reload until its owning composer is destroyed.
    $effect(() => {
        if (shownDraft.messageInput !== '' || shownDraft.messageInputTranslate !== '' || shownDraft.fileInput.length > 0) {
            registerDraft(composerDraftKey, COMPOSER_DRAFT_KIND)
            return () => unregisterDraft(composerDraftKey)
        }
    })
    onDestroy(() => {
        unregisterDraft(composerDraftKey)
        if (popupTimer !== null) clearInterval(popupTimer)
    })

    $effect(() => {
        void shownDraft.messageInput
        void shownDraft.messageInputTranslate
        for (const field of [input, translateInput]) {
            if (!field || field.offsetParent === null) continue
            fitTextareaHeight(field)
        }
    })

    $effect(() => {
        const viewport = window.visualViewport
        if (!viewport) return
        const changed = () => {
            enter.observeViewport(viewport.height, document.activeElement === input || document.activeElement === translateInput)
            onhardwarechange?.(enter.hardwareSeen)
        }
        changed()
        viewport.addEventListener('resize', changed)
        return () => viewport.removeEventListener('resize', changed)
    })

    $effect(() => {
        const touched = (event: PointerEvent) => {
            if (event.pointerType !== 'touch' && event.pointerType !== 'pen') return
            enter.touch()
            onhardwarechange?.(false)
        }
        document.addEventListener('pointerdown', touched)
        return () => document.removeEventListener('pointerdown', touched)
    })

    function originHint(): OriginHint | null {
        return character && chat ? { owner: character, chat } : null
    }

    function appendResults(results: Awaited<ReturnType<typeof postChatFile>>, key: composerDrafts.ComposerDraftKey | null): void {
        if (!results) return
        surface.writeDraftAt(key, (record) => {
            for (const result of results) {
                if (result?.type === 'asset') record.fileInput.push(result.data)
                if (result?.type === 'text') record.messageInput += `{{file::${result.name}::${result.data}}}`
            }
        })
    }

    // The key, hint and search text are read once, when the drop or paste lands, so every file of the batch goes to the chat it began in.
    async function attachBatch(accepted: AttachableFile[], skipped: SkippedFile[]): Promise<void> {
        let all = skipped
        if (accepted.length > 0) {
            const key = surface.resolveDraftKeyForWrite()
            const hint = originHint()
            const queryText = composerDrafts.peek(key).messageInput
            const settle = beginChatFileUpload()
            try {
                all = await attachPlanned(accepted, skipped, async (item, onRefused) => {
                    appendResults(await trackChatFileAttachment(key, (report) => postChatFile({ name: item.name, data: item.file }, key, hint, report, { queryText, onRefused })), key)
                })
            } finally {
                settle()
            }
        }
        reportSkipped(all)
    }

    function paste(event: ClipboardEvent): void {
        if (shownLocked) return
        const clipboard = event.clipboardData
        const files = filesOfClipboard(clipboard)
        if (files.length === 0) return
        const { accepted, skipped } = planFiles(files)
        // A clipboard that also carries text keeps pasting it unless a file was taken.
        if (accepted.length === 0 && Array.from(clipboard?.types ?? []).includes('text/plain')) return
        event.preventDefault()
        void attachBatch(accepted, skipped)
    }

    function dragover(event: DragEvent): void {
        if (!isFileDrag(event.dataTransfer)) return
        event.preventDefault()
        event.stopPropagation()
        if (event.dataTransfer) event.dataTransfer.dropEffect = shownLocked ? 'none' : 'copy'
    }

    // A drop over the composer is always an attach: stopping it here keeps the window's import handler from seeing it.
    function drop(event: DragEvent): void {
        if (!isFileDrag(event.dataTransfer)) return
        event.preventDefault()
        event.stopPropagation()
        if (shownLocked) return
        const { accepted, skipped } = planFiles(filesOfTransfer(event.dataTransfer))
        if (accepted.length === 0 && skipped.length === 0) return
        void attachBatch(accepted, skipped)
    }

    async function postFile(): Promise<void> {
        if (shownLocked) return
        const key = surface.resolveDraftKeyForWrite()
        const hint = originHint()
        appendResults(await trackChatFileUpload(() => trackChatFileAttachment(key, (report) => postChatFile(composerDrafts.peek(key).messageInput, key, hint, report))), key)
    }

    function mib(bytes: number): string {
        return (bytes / (1024 * 1024)).toFixed(1)
    }

    function keydown(event: KeyboardEvent): void {
        // The list takes its keys before the Enter rules see them.
        if (slash?.handleKey(event)) return
        enter.observeKey(event)
        onhardwarechange?.(enter.hardwareSeen)
        if (event.key.toLowerCase() === 'm' && event.ctrlKey && !event.isComposing && event.keyCode !== 229) {
            event.preventDefault()
            void reroll(source)
            return
        }
        if (enter.shouldSend(event, enterMode)) {
            event.preventDefault()
            if (!sendBlocked) void sendMain(source, false)
        }
    }

    function openPopup(event: MouseEvent): void {
        if (!DBState.db.longPressToPopupEditor || shownLocked) return
        event.preventDefault()
        popUpEditorStore.value = shownDraft.messageInput
        popUpEditorStore.mode = 'default'
        popUpEditorStore.language = ''
        popUpEditorStore.open = true
        if (popupTimer !== null) clearInterval(popupTimer)
        popupTimer = setInterval(() => {
            if (popUpEditorStore.open) return
            surface.writeDraft((record) => { record.messageInput = popUpEditorStore.value })
            if (popupTimer !== null) clearInterval(popupTimer)
            popupTimer = null
        }, 100)
    }

    function setMode(event: Event): void {
        const value = (event.currentTarget as HTMLSelectElement).value
        if (value !== 'auto' && value !== 'send' && value !== 'newline') return
        enterMode = value
        writeEnterMode(value)
    }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div data-part="chat-composer" ondragover={dragover} ondrop={drop}>
    <!-- The tab is the root's first child and is positioned against the root, so it stays above the extras strip and the translate box. -->
    <button type="button" data-part="chat-composer-persona" data-kind="tab" aria-haspopup="menu" aria-expanded={personaexpanded} aria-describedby={personaHintId} onclick={(event) => onpersona(event.currentTarget)}><span>{language.asPersona(personaName)}</span><ChevronUpIcon aria-hidden="true" /></button>
    <span id={personaHintId} hidden>{language.chatShellChoosePersona}</span>
    <ExtrasStrip files={shownDraft.fileInput} currentCharacter={character} {stickersOpen} showSuggestions={DBState.db.useAutoSuggestions} translatePreview={shownDraft.messageInputTranslate} onremove={(index) => surface.writeDraft((record) => { record.fileInput.splice(index, 1) })} onselect={selectSticker}>
        <Suggestion messageInput={(message) => surface.writeDraft((record) => { record.messageInput = (
            (DBState.db.subModel === 'textgen_webui' || DBState.db.subModel === 'mancer' || DBState.db.subModel.startsWith('local_')) && DBState.db.autoSuggestClean
                ? message.replace(/ +\(.+?\) *$| - [^"'*]*?$/, '') : message
        ) })} send={() => sendBlocked ? undefined : sendMain(source, false)} />
    </ExtrasStrip>
    {#if shownAttachments.length > 0}
        <div data-part="chat-composer-attaching">
            {#each shownAttachments as attachment (attachment.token)}
                {@const text = language.chatShellAttachingFile(attachment.name, mib(attachment.written), mib(attachment.total))}
                <span data-part="chat-attaching-chip" role="progressbar" aria-valuemin={0} aria-valuemax={attachment.total} aria-valuenow={attachment.written} aria-valuetext={text}><span data-part="chat-attaching-text">{text}</span></span>
            {/each}
        </div>
    {/if}
    {#if DBState.db.useAutoTranslateInput && DBState.db.translator}
        <textarea bind:this={translateInput} data-part="chat-composer-translate" data-kind="field" aria-label={language.enterMessageForTranslateToEnglish} placeholder={language.enterMessageForTranslateToEnglish} value={shownDraft.messageInputTranslate} readonly={shownLocked} oninput={(event) => { surface.writeDraft((record) => { record.messageInputTranslate = event.currentTarget.value }); const key = surface.resolveDraftKeyForWrite(); if (key) void updateInputTransateMessage(key, true) }} onkeydown={keydown}></textarea>
    {/if}
    <SlashSuggest bind:this={slash} bind:open={slashOpen} bind:activeId={slashActiveId} area={input} text={shownDraft.messageInput} locked={shownLocked} surface="chat" owner={character} origin={shownOrigin} listId={slashListId} onaccept={(next) => surface.writeDraft((record) => { record.messageInput = next })} />
    <div data-part="chat-composer-row">
        <button data-part="chat-composer-plus" data-kind="icon-button" aria-label={language.tools} onclick={(event) => onplus(event.currentTarget)}><PlusIcon aria-hidden="true" /></button>
        <textarea bind:this={input} data-part="chat-composer-input" data-kind="field" aria-label={language.chatShellMessage} placeholder={language.chatShellMessage} value={shownDraft.messageInput} readonly={shownLocked} aria-autocomplete={slashOpen ? 'list' : undefined} aria-controls={slashOpen ? slashListId : undefined} aria-activedescendant={slashOpen ? slashActiveId : undefined} oninput={(event) => { surface.writeDraft((record) => { record.messageInput = event.currentTarget.value }); const key = surface.resolveDraftKeyForWrite(); if (key) void updateInputTransateMessage(key, false) }} onpaste={paste} onkeydown={keydown} oncontextmenu={openPopup}></textarea>
        {#if shownBusy && shownOrigin}
            {@const stage = processStageIn(shownOrigin)}
            {@const auto = isAutoModeActive()}
            <button data-part="chat-composer-stop" data-kind="icon-button" aria-label={language.chatShellStop} title={composerStageLabel(stage, auto)} onclick={() => stopComposerWorkIn(shownOrigin)}><span data-part="chat-composer-progress" data-stage={stage} data-auto={auto ? '' : undefined} use:streamTextHold={{ origin: shownOrigin }}></span><SquareIcon aria-hidden="true" fill="currentColor" /></button>
        {:else}
            <button data-part="chat-send" data-kind="icon-button" aria-label={language.chatShellSend} disabled={sendBlocked} title={sendWaitsForDelete ? language.chatShellSendWaitsForDelete : (shownNativeReply ? language.chatShellSendWaitsForNativeReply : undefined)} aria-describedby={shownNativeReply ? blockedReasonId : undefined} onclick={() => { if (!sendBlocked) void sendMain(source, false) }}><SendHorizontalIcon aria-hidden="true" /></button>
            {#if shownNativeReply}<span id={blockedReasonId} hidden>{language.chatShellSendWaitsForNativeReply}</span>{/if}
        {/if}
    </div>
    <div data-part="chat-composer-tools">
        <button onclick={() => void postFile()}>{language.postFile}</button>
        {#if DBState.db.useChatSticker}<button onclick={() => stickersOpen = !stickersOpen}>{language.chatShellStickers}</button>{/if}
        <label><span id={enterLabelId}>{language.enterKey}</span><select value={enterMode} aria-describedby="{enterLabelId} {enterScopeId} {enterHelpId}" onchange={setMode}><option value="auto">{language.chatShellEnterAutomatic}</option><option value="send">{language.chatShellEnterSend}</option><option value="newline">{language.chatShellEnterNewline}</option></select></label>
        <span id={enterScopeId} data-part="chat-composer-enter-scope" title={language.chatShellOnThisDeviceHelp}>{language.chatShellOnThisDevice}</span>
        <span id={enterHelpId} hidden>{language.chatShellOnThisDeviceHelp}</span>
    </div>
</div>

<style>
    [data-part="chat-composer"] { position: relative; flex: none; padding: var(--space-3) var(--space-7) max(var(--space-7), env(safe-area-inset-bottom)); background: var(--nexus-canvas); color: var(--nexus-text); border-top: 1px solid var(--nexus-edge); }
    /* Reserve the tab strip height only when a notice precedes the composer so the tab never overlaps a notice. */
    [data-part="chat-composer"]:not(:first-child) { margin-block-start: var(--size-touch); }
    /* The list stands above the persona tab, which sits at the same edge. */
    [data-part="chat-composer"] > :global([data-part="chat-slash-list"]) { inset-block-end: calc(100% + var(--size-touch)); }
    [data-part="chat-composer-row"] { display: flex; align-items: end; gap: var(--space-3); }
    [data-part="chat-composer-row"] > button { display: inline-flex; align-items: center; justify-content: center; gap: var(--space-3); min-width: var(--size-touch); min-height: var(--size-touch); color: inherit; }
    [data-part="chat-composer-row"] > button :global(svg) { flex: none; width: calc(var(--icon-size-lg) * var(--icon-scale)); height: calc(var(--icon-size-lg) * var(--icon-scale)); stroke-width: var(--icon-stroke); }
    [data-part="chat-send"]:dir(rtl) :global(svg) { transform: scaleX(-1); }
    [data-part="chat-composer-input"], [data-part="chat-composer-translate"] { min-width: 0; min-height: var(--size-touch); max-height: calc(5 * var(--leading-field-22) + 2 * var(--composer-field-padding-y)); resize: none; overflow-y: auto; padding: var(--composer-field-padding-y) var(--composer-field-padding-x); line-height: var(--leading-field-22); background: var(--nexus-surface-raised); color: var(--nexus-text); border: 1px solid var(--nexus-field-border); border-radius: var(--radius-field); }
    [data-part="chat-composer-input"] { flex: 1; }
    [data-part="chat-composer-translate"] { display: block; width: 100%; margin-bottom: var(--space-3); }
    [data-part="chat-composer-attaching"] { display: flex; flex-wrap: wrap; gap: var(--space-3); margin-bottom: var(--space-3); }
    [data-part="chat-attaching-chip"] { display: inline-flex; align-items: center; min-height: var(--size-touch); max-width: 100%; padding-inline: var(--space-7); background: var(--nexus-surface-raised); color: var(--nexus-text); border: 1px solid var(--nexus-edge); border-radius: var(--radius-5); overflow: hidden; }
    [data-part="chat-attaching-text"] { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    [data-part="chat-composer-tools"] { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-start; gap: var(--space-3) var(--space-7); font-size: var(--font-size-xs); }
    [data-part="chat-composer-tools"] button, [data-part="chat-composer-tools"] select { min-height: var(--size-14); color: inherit; }
    [data-part="chat-composer-tools"] label { display: inline-flex; align-items: center; gap: var(--space-3); margin-inline-start: auto; }
    [data-part="chat-composer-enter-scope"] { padding: 0 var(--space-5); color: var(--nexus-text-secondary); border: 1px solid var(--nexus-edge); border-radius: var(--radius-pill); }
    /* The tab starts square at the composer's edge and slants at 45 degrees (the run equals the block size). Two clipped layers draw it: an accent layer, and a canvas layer inset by the stroke on the top and the slant, so only the top edge and the slant show the accent. Both reach one stroke below the tab so it overlaps the composer's top. */
    [data-part="chat-composer-persona"] { position: absolute; inset-block-end: 100%; inset-inline-start: 0; isolation: isolate; display: inline-flex; align-items: center; gap: var(--space-3); max-inline-size: 70%; block-size: var(--size-touch); padding-inline: var(--space-7) var(--size-touch); color: var(--nexus-text); }
    [data-part="chat-composer-persona"] > :first-child { min-inline-size: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    [data-part="chat-composer-persona"] :global(svg) { flex: none; width: calc(var(--icon-size-lg) * var(--icon-scale)); height: calc(var(--icon-size-lg) * var(--icon-scale)); stroke-width: var(--icon-stroke); transition: transform var(--chat-dur-fast) var(--chat-ease-out); }
    [data-part="chat-composer-persona"][aria-expanded="true"] :global(svg) { transform: rotate(calc(var(--angle-turn) / 2)); }
    [data-part="chat-composer-persona"]::before, [data-part="chat-composer-persona"]::after { content: ''; position: absolute; z-index: -1; inset-block-end: calc(-1 * var(--stroke-bold)); }
    [data-part="chat-composer-persona"]::before { inset-block-start: 0; inset-inline: 0; background: var(--nexus-accent); clip-path: polygon(0 0, calc(100% - var(--size-touch) - var(--stroke-bold)) 0, 100% 100%, 0 100%); }
    [data-part="chat-composer-persona"]::after { inset-block-start: var(--stroke-bold); inset-inline: 0 calc(var(--stroke-bold) * 1.4142); background: var(--nexus-canvas); clip-path: polygon(0 0, calc(100% - var(--size-touch)) 0, 100% 100%, 0 100%); }
    [data-part="chat-composer-persona"]:dir(rtl)::before { clip-path: polygon(calc(var(--size-touch) + var(--stroke-bold)) 0, 100% 0, 100% 100%, 0 100%); }
    [data-part="chat-composer-persona"]:dir(rtl)::after { clip-path: polygon(var(--size-touch) 0, 100% 0, 100% 100%, 0 100%); }
    @media (prefers-reduced-motion: reduce) { :global(html:not(.rm-off)) [data-part="chat-composer-persona"] :global(svg) { transition: none; } }
    :global(html.rm) [data-part="chat-composer-persona"] :global(svg), :global(html[data-low-power]) [data-part="chat-composer-persona"] :global(svg), :global(html.nexus-low-power) [data-part="chat-composer-persona"] :global(svg) { transition: none; }
    /* One control: the ring and the stop square share a grid cell so the ring encircles the square, and the button keeps the touch size. */
    [data-part="chat-composer-row"] > [data-part="chat-composer-stop"] { display: inline-grid; place-items: center; }
    [data-part="chat-composer-stop"] > [data-part="chat-composer-progress"], [data-part="chat-composer-stop"] > :global(svg) { grid-area: 1 / 1; }
    /* The ring is decorative: a faint track with a stage-colored arc so the rotation is visible, and the arc alone still names the stage when motion is off. The stage text is the button title. */
    [data-part="chat-composer-progress"] { --stage-color: var(--nexus-text); position: relative; box-sizing: border-box; pointer-events: none; width: calc(var(--icon-size-lg) * var(--icon-scale) + var(--space-7)); height: calc(var(--icon-size-lg) * var(--icon-scale) + var(--space-7)); border: var(--stroke-bold) solid transparent; border-top-color: var(--stage-color); border-radius: var(--radius-circle); }
    [data-part="chat-composer-progress"]::before { content: ''; position: absolute; inset: calc(-1 * var(--stroke-bold)); border: var(--stroke-bold) solid var(--stage-color); border-radius: inherit; opacity: 0.28; }
    [data-part="chat-composer-progress"][data-stage="1"] { --stage-color: var(--color-hue-blue-to); }
    [data-part="chat-composer-progress"][data-stage="2"] { --stage-color: var(--color-hue-rose-to); }
    [data-part="chat-composer-progress"][data-stage="3"] { --stage-color: var(--color-hue-green-to); }
    [data-part="chat-composer-progress"][data-stage="4"] { --stage-color: var(--color-hue-violet-to); }
    [data-part="chat-composer-progress"][data-auto] { --stage-color: var(--color-hue-gold-to); }
    [data-part="chat-composer-progress"] { animation: progress var(--dur-spin) steps(8) infinite; }
    @media (prefers-reduced-motion: reduce) { :global(html:not(.rm-off)) [data-part="chat-composer-progress"] { animation: none; } }
    :global(html.rm) [data-part="chat-composer-progress"], :global(html[data-low-power]) [data-part="chat-composer-progress"], :global(html.nexus-low-power) [data-part="chat-composer-progress"] { animation: none; }
    @keyframes progress { to { transform: rotate(var(--angle-turn)); } }
</style>
