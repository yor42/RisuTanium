<script lang="ts">
    import { getOpenRouterModels, toModelGridItem } from '../../ts/model/openrouter'
    import { openrouterPinnedItems } from '../../ts/setting/providerPlacement'
    import ModelGrid from '../UI/ModelGrid.svelte'

    // The OpenRouter request model of one preset, picked from the same grid the classic page shows: the pinned entries
    // first, then the models the service lists once the fetch settles. A pick is handed to `onpick` with the item's
    // display name, which writes both (and refuses while the form is locked); the grid always shows the value the preset
    // holds. The bound value is read-only on purpose: the grid assigns it before it calls `onselect`, so a live setter
    // would write the model a second time. `fallbackLabel` is the preset's stored name, shown while the stored model is
    // neither pinned nor listed.
    interface Props {
        value: string
        fallbackLabel: string
        onpick: (model: string, displayName: string) => void
        busy: boolean
    }

    let { value, fallbackLabel, onpick, busy }: Props = $props()

    const pinnedItems = openrouterPinnedItems()
</script>

<div data-part="studio-preset-openrouter-model" aria-busy={busy ? 'true' : undefined}>
    {#await getOpenRouterModels()}
        <ModelGrid bind:value={() => value, () => {}} onselect={onpick} {pinnedItems} {fallbackLabel} loading={true} />
    {:then models}
        <ModelGrid bind:value={() => value, () => {}} onselect={onpick} items={(models ?? []).map(toModelGridItem)} {pinnedItems} {fallbackLabel} />
    {/await}
</div>
