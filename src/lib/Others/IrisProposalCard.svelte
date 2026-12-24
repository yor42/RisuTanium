<script lang="ts">
    import { untrack } from "svelte";
    import { CircleAlertIcon } from "@lucide/svelte";
    import { language } from "src/lang";
    import { fillLang } from "src/lang/fill";
    import { escapeForApproval } from "src/ts/process/mcp/risuaccess/writeApproval";
    import type { IrisCard } from "src/ts/iris/irisCardView";
    import type { IrisPersona } from "src/ts/iris/irisDialogue";
    import { isListProposal } from "src/ts/iris/irisListKind";
    import { isScriptProposal } from "src/ts/iris/irisScriptKind";
    import { IRIS_CARD_COLLAPSE_OVER } from "src/ts/iris/irisCardClip";
    import { createReview, markFullOpened, needsReview, reviewReady, reviewTicked, reviewUnlocked, setTicked } from "src/ts/iris/irisReview.svelte";
    import IrisListChangeRows from "./IrisListChangeRows.svelte";
    import IrisMarkupList from "./IrisMarkupList.svelte";
    import IrisScriptChanges from "./IrisScriptChanges.svelte";

    let {
        card,
        persona = "iris",
        running,
        applyingAny,
        onapply,
        ondiscard,
    }: {
        card: IrisCard;
        persona?: IrisPersona;
        running: boolean;
        applyingAny: boolean;
        onapply: () => void;
        ondiscard: () => void;
    } = $props();

    let expanded = $state<Record<string, boolean>>({});

    // The review record is made here, once, before any child reads it: never from a template or a derived.
    // A card shows one proposal for its whole life, so the first one is the one to record.
    untrack(() => {
        if (needsReview(card.proposal)) createReview(card.proposal);
    });

    const proposal = $derived(card.proposal);
    // Names are escaped like values, so a reordering or invisible character is shown as its code.
    const linkNames = $derived([
        ...proposal.addedHosts.map((host) => escapeForApproval(host, { singleLine: true })),
        ...(proposal.addedMore > 0 ? [`+${proposal.addedMore}`] : []),
    ]);

    const hintId = $derived(`iris-background-hint-${proposal.id}`);

    function onTick(event: Event & { currentTarget: HTMLInputElement }) {
        const input = event.currentTarget;
        // A refused tick leaves the box as the record has it.
        setTicked(proposal, input.checked);
        input.checked = reviewTicked(proposal);
    }

    function shown(value: string, singleLine: boolean): string {
        return escapeForApproval(value, { singleLine });
    }

    function body(text: string, id: string): string {
        return text.length > IRIS_CARD_COLLAPSE_OVER && !expanded[id] ? `${text.slice(0, IRIS_CARD_COLLAPSE_OVER)}…` : text;
    }
</script>

<div
    class="flex w-full max-w-full flex-col gap-3 rounded-xl border border-darkborderc bg-darkbg p-3 text-sm text-textcolor"
    data-part="iris-proposal"
>
    <div class="font-semibold break-words" data-part="iris-proposal-text">
        {fillLang(persona === "plain" ? language.iris.assistantProposalTitle : language.iris.proposalTitle, { name: shown(proposal.characterName, true) })}
    </div>

    {#if isListProposal(proposal)}
        <IrisListChangeRows {proposal} />
    {:else if isScriptProposal(proposal)}
        <IrisScriptChanges {proposal} pending={card.state === "pending"} />
    {:else}
    {#each proposal.changes as change, index (change.path)}
        {@const single = change.path === "name"}
        <div class="flex flex-col gap-1" data-part="iris-proposal-row">
            <div class="font-semibold break-words text-textcolor2" data-part="iris-proposal-text">{shown(change.label, true)}</div>
            <div class="text-xs text-textcolor2" data-part="iris-proposal-text">
                {fillLang(language.iris.proposalSize, {
                    before: change.beforeSize.chars,
                    beforeLines: change.beforeSize.lines,
                    after: change.afterSize.chars,
                    afterLines: change.afterSize.lines,
                })}
            </div>
            {#each [
                { id: `${index}-before`, title: language.iris.proposalBefore, text: change.before.had ? change.before.value : "" },
                { id: `${index}-after`, title: language.iris.proposalAfter, text: change.after },
            ] as side, sideIndex (side.id)}
                {@const escaped = shown(side.text, single)}
                <div class="text-xs font-semibold text-textcolor2" data-part="iris-proposal-text">{side.title}</div>
                <div class="max-w-full whitespace-pre-wrap break-words {sideIndex === 0 ? 'border-s-2 border-dashed border-textcolor2 py-1 ps-2 text-textcolor2' : 'rounded-e-md border-s-4 border-borderc bg-bgcolor px-2 py-1 text-textcolor'} text-sm" data-part="iris-proposal-text">{escaped === "" ? language.iris.proposalEmpty : body(escaped, side.id)}</div>
                {#if escaped.length > IRIS_CARD_COLLAPSE_OVER}
                    <button
                        class="risu-focus-ring min-h-11 self-start rounded-lg px-2 text-xs text-textcolor2 underline"
                        data-part="iris-proposal-toggle"
                        data-side={sideIndex === 0 ? "before" : "after"}
                        onclick={() => {
                            expanded[side.id] = !expanded[side.id];
                            if (expanded[side.id] && sideIndex === 1 && change.path === "backgroundHTML") markFullOpened(proposal, "backgroundHTML");
                        }}
                    >
                        {expanded[side.id] ? language.othersUi.showLess : language.othersUi.showMore}
                    </button>
                {/if}
            {/each}
        </div>
    {/each}
    {#if card.state === "pending" && needsReview(proposal)}
        {@const backgroundChange = proposal.changes.find((item) => item.path === "backgroundHTML")}
        {#if backgroundChange !== undefined}
            <IrisMarkupList text={backgroundChange.after} kind="character" />
        {/if}
        <label class="flex min-h-11 items-center gap-2 text-sm text-textcolor" data-part="iris-background-confirm">
            <input
                type="checkbox"
                class="risu-focus-ring size-5 shrink-0"
                checked={reviewTicked(proposal)}
                disabled={!reviewUnlocked(proposal)}
                aria-describedby={reviewUnlocked(proposal) ? undefined : hintId}
                onchange={onTick}
            />
            <span>{language.iris.backgroundConfirm}</span>
        </label>
        {#if !reviewUnlocked(proposal)}
            <div class="text-xs text-textcolor2" id={hintId} data-part="iris-background-hint">{language.iris.backgroundConfirmLocked}</div>
        {/if}
    {/if}
    {/if}

    {#if linkNames.length > 0}
        <div class="flex items-start gap-2 break-words rounded-md border-s-4 border-s-draculared bg-bgcolor px-2 py-1.5 text-sm text-textcolor" data-part="iris-proposal-links">
            <CircleAlertIcon class="mt-0.5 shrink-0 text-draculared" size={16} aria-hidden="true" />
            {fillLang(language.iris.proposalLinks, { hosts: linkNames.join(", ") })}
        </div>
    {/if}

    {#if card.state === "pending" || card.state === "applying"}
        <div class="flex flex-wrap items-center gap-2">
            {#if card.state === "pending"}
                <button
                    class="risu-focus-ring min-h-11 rounded-lg border border-borderc bg-selected px-4 text-sm font-medium risu-on-selected disabled:opacity-40"
                    data-part="iris-proposal-apply"
                    disabled={running || applyingAny || (needsReview(proposal) && !reviewReady(proposal))}
                    onclick={onapply}
                >
                    {language.iris.proposalApply}
                </button>
            {/if}
            <button
                class="risu-focus-ring min-h-11 rounded-lg border border-darkborderc px-4 text-sm text-textcolor hover:bg-darkbutton disabled:opacity-40"
                data-part="iris-proposal-discard"
                disabled={card.state === "pending" && running}
                onclick={ondiscard}
            >
                {language.iris.proposalDiscard}
            </button>
        </div>
    {:else}
        <div
            class="whitespace-pre-wrap break-words text-sm {card.state === 'refused' ? 'rounded-md border-s-4 border-s-draculared bg-bgcolor px-2 py-1.5 text-textcolor' : 'text-textcolor2'}"
            data-part="iris-proposal-outcome"
        >{card.message}</div>
    {/if}
</div>
