<script lang="ts">
    import { untrack } from 'svelte'
    import { language } from '../../../lang'
    import {
        countReferencingFields,
        planBulkRename,
        type BulkRenameMode,
        type BulkRenameRow,
        type BulkRenameSettings,
        type PlannedRename,
        type ReferenceCount,
    } from '../../../ts/studio/assets/bulkRename'
    import type { TargetOwner } from '../../../ts/studio/assets/referenceTargets'

    // The bulk rename panel: the mode and its inputs, the old and new names, the clashes and the count of fields that
    // still mention the old names. It writes nothing; the list applies the renames it reports.
    interface Props {
        selected: BulkRenameRow[]
        // Every row of the array, in order, for the clash rule.
        all: (readonly string[])[]
        // Read when the count starts; null while the owner is not loaded.
        targetOwner: () => TargetOwner | null
        onapply: (renames: PlannedRename[]) => void
        oncancel: () => void
    }

    let { selected, all, targetOwner, onapply, oncancel }: Props = $props()

    const SHOWN = 20
    let mode = $state<BulkRenameMode>('normalise')
    let pattern = $state('{name}_{n}')
    let find = $state('')
    let replacement = $state('')
    let counted = $state.raw<ReferenceCount | null>(null)

    const settings = $derived<BulkRenameSettings>({ mode, pattern, find, replacement })
    const plan = $derived(planBulkRename(all, selected, settings))
    const blocked = $derived(plan.renames.length === 0 || plan.clashes.length > 0)
    const modes: { value: BulkRenameMode, label: string }[] = [
        { value: 'normalise', label: language.studioAssetBulkNormalise },
        { value: 'pattern', label: language.studioAssetBulkPattern },
        { value: 'stripExtensions', label: language.studioAssetBulkStripExtensions },
        { value: 'replaceText', label: language.studioAssetBulkReplaceText },
    ]
    const inputClass = 'min-h-11 w-full min-w-0 rounded-md border border-darkborderc bg-darkbg px-2 text-textcolor'
    const buttonClass = 'min-h-11 rounded-md border border-darkborderc px-3 hover:bg-selected cursor-pointer disabled:cursor-default disabled:opacity-50'

    // The count follows the names the plan would change, on the sliced runner; a newer plan or closing the panel aborts it.
    $effect(() => {
        const names = plan.renames.map((rename) => rename.from)
        counted = null
        const owner = untrack(targetOwner)
        if (owner === null || names.length === 0) return
        const controller = new AbortController()
        void countReferencingFields(owner, names, { signal: controller.signal }).then((result) => {
            if (!controller.signal.aborted) counted = result
        })
        return () => controller.abort()
    })
</script>

<div data-part="studio-asset-bulk-rename" class="flex flex-col gap-2 rounded-md border border-darkborderc p-2">
    <h4 class="font-bold">{language.studioAssetBulkRenameTitle(selected.length)}</h4>
    <label class="flex flex-col gap-1">
        <span class="text-sm text-textcolor2">{language.studioAssetBulkMode}</span>
        <select data-part="studio-asset-bulk-rename-mode" class={inputClass} bind:value={mode}>
            {#each modes as choice (choice.value)}
                <option value={choice.value}>{choice.label}</option>
            {/each}
        </select>
    </label>
    {#if mode === 'pattern'}
        <label class="flex flex-col gap-1">
            <span class="text-sm text-textcolor2">{language.studioAssetBulkPatternHint}</span>
            <input data-part="studio-asset-bulk-rename-pattern" class={inputClass} autocomplete="off" bind:value={pattern} />
        </label>
    {:else if mode === 'replaceText'}
        <label class="flex flex-col gap-1">
            <span class="text-sm text-textcolor2">{language.studioAssetBulkFind}</span>
            <input data-part="studio-asset-bulk-rename-find" class={inputClass} autocomplete="off" bind:value={find} />
        </label>
        <label class="flex flex-col gap-1">
            <span class="text-sm text-textcolor2">{language.studioAssetBulkReplaceWith}</span>
            <input data-part="studio-asset-bulk-rename-with" class={inputClass} autocomplete="off" bind:value={replacement} />
        </label>
    {/if}
    <div data-part="studio-asset-bulk-rename-preview" role="status" class="flex flex-col gap-1 text-sm">
        {#if plan.renames.length === 0}
            <p class="text-textcolor2">{language.studioAssetBulkNoChange}</p>
        {:else}
            <p class="text-textcolor2">{language.studioAssetBulkWillRename(plan.renames.length)}</p>
            <ul class="flex flex-col gap-1">
                {#each plan.renames.slice(0, SHOWN) as rename (rename.index)}
                    <li data-part="studio-asset-bulk-rename-line" class="break-all">{rename.from} → {rename.to}</li>
                {/each}
            </ul>
            {#if plan.renames.length > SHOWN}
                <p class="text-textcolor2">{language.studioAssetBulkMore(plan.renames.length - SHOWN)}</p>
            {/if}
        {/if}
        {#each plan.clashes.slice(0, SHOWN) as clash (clash.index)}
            <p data-part="studio-asset-bulk-rename-clash" class="text-draculared break-all">{language.studioAssetBulkClash(clash.from, clash.to, clash.reason)}</p>
        {/each}
        {#if plan.renames.length > 0}
            <p data-part="studio-asset-bulk-rename-count" class="text-textcolor2">
                {#if counted === null}
                    {language.studioAssetBulkCounting}
                {:else if counted.count === 0}
                    {language.studioAssetBulkNoRefs}
                {:else}
                    {language.studioAssetBulkRefs(counted.count)}
                {/if}
            </p>
            {#if counted !== null && counted.flaggedPaths.length > 0}
                <p data-part="studio-asset-bulk-rename-flagged" class="text-textcolor2 break-all">{language.studioAssetBulkFlagged(counted.flaggedPaths.length, counted.flaggedPaths.join(', '))}</p>
            {/if}
            {#if counted !== null && counted.nameListPaths.length > 0}
                <p data-part="studio-asset-bulk-rename-lists" class="text-textcolor2 break-all">{language.studioAssetBulkNameLists(counted.nameListPaths.length, counted.nameListPaths.join(', '))}</p>
            {/if}
            <p data-part="studio-asset-bulk-rename-limits" class="text-textcolor2">{language.studioAssetBulkLimits}</p>
        {/if}
    </div>
    <div class="flex flex-wrap gap-2">
        <button type="button" data-part="studio-asset-bulk-rename-apply" class={buttonClass} disabled={blocked} onclick={() => onapply(plan.renames)}>{language.studioAssetBulkApply}</button>
        <button type="button" data-part="studio-asset-bulk-rename-cancel" class={buttonClass} onclick={oncancel}>{language.cancel}</button>
    </div>
</div>
