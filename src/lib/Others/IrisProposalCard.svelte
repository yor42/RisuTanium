<script lang="ts">
    import { language } from "src/lang";
    import { fillLang } from "src/lang/fill";
    import { escapeForApproval } from "src/ts/process/mcp/risuaccess/writeApproval";
    import type { IrisCard } from "src/ts/iris/irisSession.svelte";

    // A value whose escaped text is longer opens collapsed; its size line stays visible either way.
    const COLLAPSE_OVER = 400;

    let {
        card,
        running,
        applyingAny,
        onapply,
        ondiscard,
    }: {
        card: IrisCard;
        running: boolean;
        applyingAny: boolean;
        onapply: () => void;
        ondiscard: () => void;
    } = $props();

    let expanded = $state<Record<string, boolean>>({});

    const proposal = $derived(card.proposal);
    // Names are escaped like values, so a reordering or invisible character is shown as its code.
    const linkNames = $derived([
        ...proposal.addedHosts.map((host) => escapeForApproval(host, { singleLine: true })),
        ...(proposal.addedMore > 0 ? [`+${proposal.addedMore}`] : []),
    ]);

    function shown(value: string, singleLine: boolean): string {
        return escapeForApproval(value, { singleLine });
    }

    function body(text: string, id: string): string {
        return text.length > COLLAPSE_OVER && !expanded[id] ? `${text.slice(0, COLLAPSE_OVER)}…` : text;
    }
</script>

<div
    class="flex w-full max-w-full flex-col gap-2 rounded-xl border border-darkborderc bg-darkbg px-3 py-2 text-sm text-textcolor"
    data-part="iris-proposal"
>
    <div class="font-semibold break-words" data-part="iris-proposal-text">
        {fillLang(language.iris.proposalTitle, { name: shown(proposal.characterName, true) })}
    </div>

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
            ] as side (side.id)}
                {@const escaped = shown(side.text, single)}
                <div class="text-xs font-semibold text-textcolor2" data-part="iris-proposal-text">{side.title}</div>
                <div class="max-w-full whitespace-pre-wrap break-words rounded-md bg-bgcolor px-2 py-1 text-sm" data-part="iris-proposal-text">{escaped === "" ? language.iris.proposalEmpty : body(escaped, side.id)}</div>
                {#if escaped.length > COLLAPSE_OVER}
                    <button
                        class="self-start text-xs text-textcolor2 underline"
                        data-part="iris-proposal-toggle"
                        onclick={() => { expanded[side.id] = !expanded[side.id]; }}
                    >
                        {expanded[side.id] ? language.othersUi.showLess : language.othersUi.showMore}
                    </button>
                {/if}
            {/each}
        </div>
    {/each}

    {#if linkNames.length > 0}
        <div class="break-words text-sm text-draculared" data-part="iris-proposal-links">
            {fillLang(language.iris.proposalLinks, { hosts: linkNames.join(", ") })}
        </div>
    {/if}

    {#if card.state === "pending" || card.state === "applying"}
        <div class="flex items-center gap-2">
            {#if card.state === "pending"}
                <button
                    class="rounded-md bg-selected px-3 py-2 text-sm text-textcolor disabled:opacity-40"
                    data-part="iris-proposal-apply"
                    disabled={running || applyingAny}
                    onclick={onapply}
                >
                    {language.iris.proposalApply}
                </button>
            {/if}
            <button
                class="rounded-md bg-darkbutton px-3 py-2 text-sm text-textcolor hover:bg-selected disabled:opacity-40"
                data-part="iris-proposal-discard"
                disabled={card.state === "pending" && running}
                onclick={ondiscard}
            >
                {language.iris.proposalDiscard}
            </button>
        </div>
    {:else}
        <div
            class="whitespace-pre-wrap break-words text-sm {card.state === 'refused' ? 'text-draculared' : 'text-textcolor2'}"
            data-part="iris-proposal-outcome"
        >{card.message}</div>
    {/if}
</div>
