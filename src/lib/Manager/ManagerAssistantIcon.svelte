<script lang="ts">
    import { ImageOff, ImagePlus } from '@lucide/svelte'
    import { language } from 'src/lang'
    import type { AssistantView } from 'src/ts/process/utility/assistants/assistantModel'
    import AssistantImage from '../Utility/AssistantImage.svelte'

    interface Props {
        view: AssistantView
        /** Whether a pick or a delete holds the editor: the tile and Remove are off. */
        disabled: boolean
        /** Whether this tile's own pick is running. */
        busy: boolean
        onpick: () => void
        onremove: () => void
    }

    let { view, disabled, busy, onpick, onremove }: Props = $props()

    const text = language.utility.manager.images
    // A null icon is a stored value this version cannot read: the tile stays inert.
    const readable = $derived(view.icon !== null)
    const key = $derived(view.icon !== null && view.icon !== '' ? view.icon : null)
    let hovered = $state(false)
    let focused = $state(false)
    let available = $state(true)
    const showImage = $derived(key !== null && available)
</script>

<button
    type="button"
    class="risu-focus-ring relative flex h-18 w-18 shrink-0 overflow-hidden items-center justify-center rounded-lg bg-darkbg text-textcolor2 {busy ? 'opacity-60' : ''}"
    disabled={disabled || !readable}
    aria-label={key === null ? text.chooseIcon : text.changeIcon}
    aria-busy={busy ? 'true' : undefined}
    data-testid="manager-assistant-icon-pick"
    data-part="manager-assistant-icon-pick"
    onclick={onpick}
    onmouseenter={() => { hovered = true }}
    onmouseleave={() => { hovered = false }}
    onfocus={() => { focused = true }}
    onblur={() => { focused = false }}
>
    {#if key !== null}
        <AssistantImage imageKey={key} mode="preview" active={hovered || focused} size={72} alt="" bind:available />
    {/if}
    {#if !showImage}
        {#if !readable || key !== null}
            <ImageOff size={28} aria-hidden="true" />
        {:else}
            <ImagePlus size={28} aria-hidden="true" />
        {/if}
    {/if}
</button>
{#if key !== null && readable}
    <button
        type="button"
        class="risu-focus-ring min-h-11 rounded-md px-2 text-sm text-textcolor2 hover:bg-darkbg"
        {disabled}
        aria-label={text.removeIcon}
        data-testid="manager-assistant-icon-remove"
        data-part="manager-assistant-icon-remove"
        onclick={onremove}
    >{text.remove}</button>
{/if}
