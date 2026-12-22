<script lang="ts">
    import { tick } from "svelte";
    import { CircleAlertIcon, InfoIcon, SparklesIcon } from "@lucide/svelte";
    import { DBState, irisStore } from "src/ts/stores.svelte";
    import { language } from "src/lang";
    import { fillLang } from "src/lang/fill";
    import { getModelInfo } from "src/ts/model/modellist";
    import { isImeComposing } from "src/ts/ime/compositionGuard";
    import { IRIS_NOTE_SPEAKER, irisSpeakerLabel } from "src/ts/iris/irisDialogue";
    import { irisPersonaOf } from "src/ts/iris/irisPersona";
    import IrisProposalCard from "./IrisProposalCard.svelte";
    import { pinListToEnd } from "./irisListPin";
    import { TOOL_LOOP_MAX_ROUNDS } from "src/ts/process/request/toolLoop";
    import {
        applyIrisCard,
        requestCloseIris,
        continueIris,
        irisModelId,
        discardIrisCard,
        irisCardList,
        irisModelIsPlugin,
        irisModelUnsupported,
        irisSession,
        resetIris,
        sendIris,
        stopIris,
    } from "src/ts/iris/irisSession.svelte";

    let draft = $state("");
    let listEl = $state<HTMLDivElement | null>(null);

    // The voice is a setting that cannot change while the sheet is open; every label below follows it.
    const persona = $derived(irisPersonaOf(DBState.db));
    const unsupported = $derived(irisModelUnsupported());
    const pluginModelSelected = $derived(irisModelIsPlugin());
    const modelName = $derived(getModelInfo(irisModelId()).name);
    const ready = $derived(irisSession.status === "ready");
    const canSend = $derived(ready && !irisSession.running && !irisSession.applying && !unsupported && draft.trim() !== "");

    // The newest line is always in view: the list follows the conversation as it grows.
    $effect(() => {
        void irisSession.lines.length;
        void irisSession.running;
        void irisCardList().length;
        tick().then(() => {
            if (listEl) listEl.scrollTop = listEl.scrollHeight;
        });
    });

    // A shrinking list (keyboard, a row appearing) keeps a pinned reader on the newest line; a reader who scrolled up stays.
    $effect(() => {
        if (!listEl) return;
        return pinListToEnd(listEl);
    });

    function submit() {
        if (!canSend) return;
        const text = draft;
        draft = "";
        void sendIris(text);
    }

    // Enter sends; Shift+Enter is a new line, and an Enter that confirms an IME composition sends nothing.
    function onFieldKey(e: KeyboardEvent) {
        if (e.key === "Enter" && !e.shiftKey && !isImeComposing(e)) {
            e.preventDefault();
            submit();
        }
        e.stopPropagation();
    }
</script>

<div
    class="fixed inset-0 z-[calc(var(--pattern-z-layer)-1)] flex flex-col bg-bgcolor text-textcolor"
    role="dialog"
    aria-modal="true"
    aria-label={persona === "plain" ? language.iris.assistantOpen : language.iris.open}
    data-part="modal-iris"
>
    <div class="flex min-h-14 flex-wrap items-center gap-2 border-b border-darkborderc bg-bgcolor px-3 py-1.5" data-part="modal-header">
        <SparklesIcon class="shrink-0 text-textcolor2" size={20} aria-hidden="true" />
        <div class="min-w-0 flex-1">
            <div class="text-base font-semibold" data-part="modal-title">{persona === "plain" ? language.iris.assistantName : "Iris"}</div>
            <div class="truncate text-xs text-textcolor2" data-part="modal-text">
                {fillLang(language.iris.modelLine, { model: modelName })}
            </div>
        </div>
        {#if persona === "iris"}
            <button
                class="risu-focus-ring min-h-11 rounded-lg px-3 text-sm text-textcolor hover:bg-darkbutton disabled:opacity-40"
                data-part="modal-action"
                onclick={() => { irisStore.view = "novel"; }}
            >
                {language.iris.novelView}
            </button>
        {/if}
        <button
            class="risu-focus-ring min-h-11 rounded-lg px-3 text-sm text-textcolor hover:bg-darkbutton disabled:opacity-40"
            data-part="modal-action"
            disabled={!ready}
            onclick={() => { void resetIris(); }}
        >
            {language.reset}
        </button>
        <button
            class="risu-focus-ring min-h-11 rounded-lg px-3 text-sm text-textcolor hover:bg-darkbutton disabled:opacity-40"
            aria-label={language.uiCommon.close}
            data-part="modal-close"
            onclick={() => { void requestCloseIris(); }}
        >
            {language.uiCommon.close}
        </button>
    </div>

    <div bind:this={listEl} class="flex-1 space-y-4 overflow-y-auto px-4 py-4" data-part="modal-list">
        {#if irisSession.status === "loading"}
            <div class="text-sm text-textcolor2" data-part="modal-text">{language.iris.dialogueLoading}</div>
        {/if}
        {#each irisSession.lines as line, i (i)}
            <div class="flex flex-col gap-0.5 {line.speaker === 'You' ? 'items-end' : 'items-start'}" data-part="modal-row">
                <span class="text-xs font-semibold text-textcolor2" data-part="modal-text">{irisSpeakerLabel(line.speaker, persona)}</span>
                <div
                    class={line.speaker === 'You'
                        ? 'max-w-[85%] whitespace-pre-wrap break-words rounded-xl rounded-br border border-darkborderc bg-selected px-3 py-2 text-sm leading-relaxed'
                        : line.speaker === IRIS_NOTE_SPEAKER
                            ? 'max-w-full whitespace-pre-wrap break-words border-s-2 border-borderc ps-3 text-sm leading-relaxed text-textcolor2'
                            : 'max-w-full whitespace-pre-wrap break-words text-sm leading-relaxed text-textcolor'}
                    data-part="modal-text"
                >{line.text}</div>
                {#if line.tip}
                    <div class="max-w-full whitespace-pre-wrap break-words text-xs text-textcolor2" data-part="modal-text">{line.tip}</div>
                {/if}
            </div>
        {/each}
        {#each irisCardList() as card (card.proposal.id)}
            <IrisProposalCard
                {card}
                {persona}
                running={irisSession.running}
                applyingAny={irisSession.applying}
                onapply={() => { void applyIrisCard(card.proposal.id); }}
                ondiscard={() => { discardIrisCard(card.proposal.id); }}
            />
        {/each}
        {#if irisSession.running}
            <div class="text-xs text-textcolor2" data-part="modal-text">{persona === "plain" ? language.iris.assistantTyping : language.iris.typing}</div>
        {/if}
    </div>

    {#if pluginModelSelected && !unsupported}
        <div class="flex items-start gap-2 border-t border-darkborderc bg-bgcolor px-3 py-2 text-sm text-textcolor2" data-part="modal-text"><InfoIcon class="mt-0.5 shrink-0 text-textcolor2" size={16} aria-hidden="true" />{language.iris.pluginModelNoTools}</div>
    {:else if unsupported}
        <div class="flex items-start gap-2 border-t border-darkborderc border-s-4 border-s-draculared bg-bgcolor px-3 py-2 text-sm text-textcolor" data-part="modal-text"><CircleAlertIcon class="mt-0.5 shrink-0 text-draculared" size={16} aria-hidden="true" />{pluginModelSelected ? language.pluginProviderNotFound : language.iris.unsupportedModel}</div>
    {/if}
    {#if irisSession.status === "failed"}
        <div class="flex items-start gap-2 border-t border-darkborderc border-s-4 border-s-draculared bg-bgcolor px-3 py-2 text-sm text-textcolor" data-part="modal-text"><CircleAlertIcon class="mt-0.5 shrink-0 text-draculared" size={16} aria-hidden="true" />{persona === "plain" ? language.iris.assistantLoadFailed : language.iris.loadFailed}</div>
    {/if}
    {#if irisSession.capped}
        <div class="flex items-center gap-2 border-t border-darkborderc bg-bgcolor px-3 py-2" data-part="modal-row">
            <span class="flex-1 text-sm text-textcolor2" data-part="modal-text">
                {fillLang(language.errors.toolLoopLimit, { rounds: irisSession.capRounds ?? TOOL_LOOP_MAX_ROUNDS })}
            </span>
            <button
                class="risu-focus-ring min-h-11 rounded-lg border border-darkborderc px-4 text-sm text-textcolor hover:bg-darkbutton disabled:opacity-40"
                data-part="modal-action"
                onclick={() => { void continueIris(); }}
            >
                {language.iris.continue}
            </button>
        </div>
    {/if}

    <div class="flex items-end gap-2 border-t border-darkborderc bg-bgcolor px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]" data-part="modal-controls">
        <textarea
            bind:value={draft}
            onkeydown={onFieldKey}
            rows="2"
            placeholder={language.iris.typeMessage}
            disabled={!ready}
            data-part="modal-field"
            class="risu-focus-ring min-h-11 flex-1 resize-none rounded-xl border border-borderc bg-darkbg px-3 py-2 text-sm text-textcolor placeholder:text-textcolor2 disabled:opacity-50"
        ></textarea>
        {#if irisSession.running}
            <button
                class="risu-focus-ring min-h-11 rounded-lg border border-darkborderc px-4 text-sm text-textcolor hover:bg-darkbutton disabled:opacity-40"
                data-part="modal-action"
                onclick={stopIris}
            >
                {language.utility.stop}
            </button>
        {:else}
            <button
                class="risu-focus-ring min-h-11 rounded-lg border border-borderc bg-selected px-4 text-sm font-medium risu-on-selected disabled:opacity-40"
                data-part="modal-action"
                disabled={!canSend}
                onclick={submit}
            >
                {language.uiCommon.send}
            </button>
        {/if}
    </div>
</div>
