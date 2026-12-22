<script lang="ts">
    import { untrack } from 'svelte'
    import { language } from 'src/lang'
    import { DBState } from 'src/ts/stores.svelte'
    import { getCachedModelGridItems, hasModelGridCache, loadModelGridItems, type ModelGridItem } from 'src/ts/model/modelGrid'
    import { modelGridSources, type ModelGridSourceId } from 'src/ts/model/modelGridSources'
    import ModelGrid from './ModelGrid.svelte'
    import SegmentedControl from './GUI/SegmentedControl.svelte'
    import TextInput from './GUI/TextInput.svelte'

    interface Props {
        source: ModelGridSourceId
    }

    let { source: sourceId }: Props = $props()
    let source = $derived(modelGridSources[sourceId])
    const uid = $props.id()

    const FETCH_DEBOUNCE_MS = 400

    // Lists are replaced whole, never mutated, so skip deep proxying hundreds of items
    let items = $state.raw<ModelGridItem[]>([])
    let loading = $state(true)
    // Message of a rejected load (for example an unreadable key reference); shown instead of the grid
    let loadError = $state('')
    // Changes made while the list is shown are debounced, mainly for typing an API key
    let skipDebounce = true
    // True while the saved key is wrapped and not readable yet
    let keyUnavailable = $derived(source.keyUnavailable())

    // Refetch when anything in cacheKey() changes; typing an API key is debounced, cache hits are not
    $effect(() => {
        if (DBState.db[source.inputModeKey] === 'manual') {
            // Switching back to the list is a click, so load it right away
            skipDebounce = true
            return
        }
        if (keyUnavailable) {
            // Nothing is read from or stored in the list cache until the key is readable, so a list
            // fetched with the real key never lands under the no-key id. The retry's success bumps
            // the key store, which reruns this effect, and the list then loads at once.
            items = []
            loading = false
            loadError = ''
            skipDebounce = true
            untrack(() => void source.retryKey())
            return
        }
        const cacheId = `${sourceId}:${source.cacheKey()}`
        const fetchItems = source.fetchItems

        // Swap a finished list in synchronously, so the previous key's list is never left selectable
        const cachedItems = getCachedModelGridItems(cacheId)
        if (cachedItems) {
            items = cachedItems
            loading = false
            loadError = ''
            skipDebounce = false
            return
        }

        // Hide the previous list behind the spinner until this key's list arrives
        loading = true
        loadError = ''
        const delay = skipDebounce || hasModelGridCache(cacheId) ? 0 : FETCH_DEBOUNCE_MS
        skipDebounce = false

        let cancelled = false
        const timer = setTimeout(async () => {
            let result: ModelGridItem[] = []
            let error = ''
            try {
                result = await loadModelGridItems(cacheId, fetchItems)
            } catch (e) {
                error = e instanceof Error ? e.message : String(e)
            }
            if (cancelled) return
            items = result
            loadError = error
            loading = false
        }, delay)
        return () => {
            cancelled = true
            clearTimeout(timer)
        }
    })

    function onManualInput() {
        DBState.db[source.nameKey] = ''
        source.onModelChange?.()
    }

    function onGridSelect(_id: string, displayName: string) {
        DBState.db[source.nameKey] = displayName
        source.onModelChange?.()
    }

    let labelOverride = $derived.by(() => {
        const id = DBState.db[source.modelKey]
        return id ? source.selectedLabel?.(id, DBState.db[source.nameKey]) : undefined
    })
</script>

<span class="text-textcolor mt-4" id="{uid}-model">{source.label} {language.model}</span>
<SegmentedControl
    bind:value={DBState.db[source.inputModeKey]}
    options={[
        { value: 'list', label: language.modelGridSelectFromList },
        { value: 'manual', label: language.modelGridManualInput },
    ]}
    size="md"
/>

{#if DBState.db[source.inputModeKey] === 'manual'}
    <TextInput
        labelId="{uid}-model"
        marginBottom={false}
        size="sm"
        bind:value={DBState.db[source.modelKey]}
        placeholder={source.manualPlaceholder?.() ?? language.modelGridManualModelPlaceholder}
        oninput={onManualInput}
    />
{:else if keyUnavailable}
    <span class="text-textcolor2 text-xs">{language.vaultKeyTemporarilyUnavailableHint}</span>
{:else if loadError}
    <span class="text-draculared">{loadError}</span>
{:else}
    <ModelGrid
        bind:value={DBState.db[source.modelKey]}
        {items}
        {loading}
        pinnedItems={source.pinnedItems}
        showSubBadge={source.showSubBadge?.() ?? false}
        fallbackLabel={DBState.db[source.nameKey]}
        {labelOverride}
        onselect={onGridSelect}
    />
{/if}
