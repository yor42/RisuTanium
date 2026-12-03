<script lang="ts">
    import { language } from "src/lang";
    import type { IrisScriptProposal } from "src/ts/iris/irisScriptKind";
    import { scriptReviewTicked, scriptReviewUnlocked, setTicked } from "src/ts/iris/irisScriptReview.svelte";
    import IrisCodeChange from "./IrisCodeChange.svelte";

    let {
        proposal,
        pending,
    }: {
        proposal: IrisScriptProposal;
        pending: boolean;
    } = $props();

    const unlocked = $derived(scriptReviewUnlocked(proposal));
    const ticked = $derived(scriptReviewTicked(proposal));
    const hintId = $derived(`iris-code-hint-${proposal.id}`);

    function onchange(event: Event & { currentTarget: HTMLInputElement }) {
        const input = event.currentTarget;
        // A refused tick leaves the box as the record has it.
        setTicked(proposal, input.checked);
        input.checked = scriptReviewTicked(proposal);
    }
</script>

{#each proposal.changes as change (change.id)}
    <IrisCodeChange {proposal} {change} />
{/each}

<div
    class="flex items-start gap-2 break-words rounded-md border-s-4 {proposal.script.lowLevel ? 'border-s-draculared' : 'border-s-borderc'} bg-bgcolor px-2 py-1.5 text-sm text-textcolor"
    data-part="iris-code-lowlevel"
>
    {proposal.script.lowLevel ? language.iris.codeLowLevelOn : language.iris.codeLowLevelOff}
</div>

{#if pending}
    <label class="flex min-h-11 items-center gap-2 text-sm text-textcolor" data-part="iris-code-confirm">
        <input
            type="checkbox"
            class="risu-focus-ring size-5 shrink-0"
            checked={ticked}
            disabled={!unlocked}
            aria-describedby={unlocked ? undefined : hintId}
            {onchange}
        />
        <span>{language.iris.codeConfirm}</span>
    </label>
    {#if !unlocked}
        <div class="text-xs text-textcolor2" id={hintId} data-part="iris-code-hint">{language.iris.codeConfirmLocked}</div>
    {/if}
{/if}
