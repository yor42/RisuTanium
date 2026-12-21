<script lang="ts">
    import { X } from '@lucide/svelte'
    import { language } from 'src/lang'
    import { fillLang } from 'src/lang/fill'
    import { appDataReadingEntry, clearAppDataReading } from 'src/ts/process/utility/appDataReading.svelte'

    // `shown` is whether the conversation's assistant reads app data; the binding is kept while it is off and the chip returns with it.
    let { shown }: { shown: boolean } = $props()
    const entry = $derived(shown ? appDataReadingEntry() : null)
    const name = $derived(typeof entry?.name === 'string' ? entry.name : '')
</script>

{#if entry !== null}
    <div class="flex w-full min-w-0 flex-wrap items-center gap-2 text-sm text-textcolor2" data-testid="utility-reading-chip">
        <span class="min-w-0 truncate"><bdi>{fillLang(language.utility.appDataReading, { name })}</bdi></span>
        <button
            type="button"
            class="flex min-h-11 min-w-11 items-center justify-center rounded-md border border-darkborderc text-textcolor2 hover:bg-darkbg risu-focus-ring"
            aria-label={fillLang(language.utility.appDataReadingClear, { name })}
            data-testid="utility-reading-chip-clear"
            onclick={clearAppDataReading}
        ><X size={16} aria-hidden="true" /></button>
    </div>
{/if}
