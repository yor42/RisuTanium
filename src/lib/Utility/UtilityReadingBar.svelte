<script lang="ts">
    import { language } from 'src/lang'
    import { readAloudUi, stopAllReading, stopOwnReading } from './readAloudState.svelte'

    const text = $derived(language.utility.voice)
    const active = $derived(readAloudUi.phase !== 'idle')
    // One polite region, changed only by a phase change (getting ready, reading, stopped); never per sentence.
    const statusText = $derived(readAloudUi.status === '' ? '' : text[readAloudUi.status])

    const buttonClass = 'risu-focus-ring min-h-11 rounded-md border border-darkborderc bg-darkbutton px-4 py-2 text-sm text-textcolor hover:bg-selected'
</script>

<!-- Outside the scrolling body, so Stop stays on screen however long the conversation is. -->
<div class="w-full max-w-4xl shrink-0 px-4 {active ? 'pb-2' : ''}" data-testid="utility-reading-region">
    <div class="sr-only" role="status" aria-live="polite" aria-atomic="true" data-testid="utility-reading-status">{statusText}</div>
    {#if active}
        <div class="flex flex-wrap items-center gap-2 rounded-md border border-darkborderc bg-darkbg p-2" data-testid="utility-reading-bar" data-reading-bar>
            <button type="button" class={buttonClass} data-testid="utility-reading-stop" onclick={stopOwnReading}>{text.stopReading}</button>
            <button type="button" class={buttonClass} data-testid="utility-reading-stop-all" onclick={stopAllReading}>{text.stopAllSpeech}</button>
            <span class="min-w-0 grow text-sm text-textcolor2 [overflow-wrap:anywhere]" data-testid="utility-reading-phase">{statusText}</span>
        </div>
    {/if}
</div>
