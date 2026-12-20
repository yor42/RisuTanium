<script lang="ts">
    import { language } from 'src/lang'

    interface Props {
        /** What the change does, one sentence per line. */
        lines: string[]
        /** The label of the button that goes ahead; the default is Continue. */
        continueLabel?: string
        busy?: boolean
        oncontinue: () => void
        /** Cancel and Escape: the caller writes nothing and puts the asking control back. */
        oncancel: () => void
    }

    let { lines, continueLabel = language.utility.voice.confirmContinue, busy = false, oncontinue, oncancel }: Props = $props()

    const uid = $props.id()
    let root = $state<HTMLElement>()

    // The answer is the next thing to read and press, so it takes focus when it opens.
    $effect(() => {
        root?.focus()
    })

    function keydown(event: KeyboardEvent): void {
        if (event.key !== 'Escape') return
        event.preventDefault()
        event.stopPropagation()
        oncancel()
    }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
    bind:this={root}
    class="flex flex-col gap-2 rounded-md border border-borderc bg-darkbg p-3 text-textcolor"
    role="group"
    aria-labelledby="{uid}-title"
    tabindex="-1"
    data-testid="manager-voice-confirm"
    data-part="manager-voice-confirm"
    onkeydown={keydown}
>
    <h4 id="{uid}-title" class="font-bold [overflow-wrap:anywhere]">{language.utility.voice.confirmTitle}</h4>
    {#each lines as line (line)}
        <p class="min-w-0 text-textcolor2 [overflow-wrap:anywhere]">{line}</p>
    {/each}
    <div class="flex flex-wrap justify-end gap-2">
        <button type="button" class="risu-focus-ring min-h-11 rounded-md border border-darkborderc bg-transparent px-4 py-2 text-textcolor2 hover:bg-darkbg disabled:opacity-50" disabled={busy} onclick={oncancel} data-testid="manager-voice-confirm-cancel">{language.utility.voice.cancel}</button>
        <button type="button" class="risu-focus-ring min-h-11 rounded-md border border-darkborderc bg-darkbutton px-4 py-2 text-textcolor hover:bg-selected disabled:opacity-50" disabled={busy} onclick={oncontinue} data-testid="manager-voice-confirm-continue">{continueLabel}</button>
    </div>
</div>
