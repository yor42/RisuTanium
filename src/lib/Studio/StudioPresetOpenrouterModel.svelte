<script lang="ts">
    import { getOpenRouterModels, toModelGridItem } from '../../ts/model/openrouter'
    import { openrouterPinnedItems } from '../../ts/setting/providerPlacement'
    import ModelGrid from '../UI/ModelGrid.svelte'

    // The OpenRouter request model of one preset, picked from the same grid the classic page shows: the pinned entries
    // first, then the models the service lists once the fetch settles. A pick is handed to `onpick`, which writes it (and
    // refuses while the form is locked); the grid always shows the value the preset holds.
    interface Props {
        value: string
        onpick: (model: string) => void
        busy: boolean
    }

    let { value, onpick, busy }: Props = $props()

    const pinnedItems = openrouterPinnedItems()
</script>

<div data-part="studio-preset-openrouter-model" aria-busy={busy ? 'true' : undefined}>
    {#await getOpenRouterModels()}
        <ModelGrid bind:value={() => value, onpick} {pinnedItems} loading={true} />
    {:then models}
        <ModelGrid bind:value={() => value, onpick} items={(models ?? []).map(toModelGridItem)} {pinnedItems} />
    {/await}
</div>
