<script lang="ts">
    import { DBState } from 'src/ts/stores.svelte'
    import { useCharImageLookups } from 'src/ts/media/charImageLookups'
    import { warnOnReject } from 'src/ts/warnOnReject'

    interface Props {
        /** An asset key from `shownModuleIcon`. */
        icon: string
        /** The box side in CSS pixels. */
        size: number
        class?: string
    }

    let { icon, size, class: className = '' }: Props = $props()

    const lookups = useCharImageLookups()
    // The source that failed to load; another icon gets its own try.
    let failedSrc = $state<string | null>(null)
    // A derived, so unrelated database writes do not ask for the picture again.
    const source = $derived(lookups.getIf('icon', !DBState.db.hideAllImages, icon, 'thumb', null, { everySize: true }))
</script>

<!-- Decorative: the module's name is beside it. Nothing is drawn while it loads, when it is missing, or when images are hidden. -->
{#await warnOnReject('ModuleIcon: icon rejected', source) then src}
    {#if src && src !== failedSrc}
        <img {src} alt="" width={size} height={size} data-testid="module-icon" class="shrink-0 rounded-sm object-cover {className}" style:width="{size}px" style:height="{size}px" onerror={() => { failedSrc = src }} />
    {/if}
{:catch}
    <!-- A picture that cannot be read shows as no icon. -->
{/await}
