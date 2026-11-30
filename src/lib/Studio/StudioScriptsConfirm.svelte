<script lang="ts">
    import { onMount } from 'svelte'
    import { language } from '../../lang'
    import { registerStudioBackLayer } from '../../ts/studio/studioBack.svelte'

    // The two questions of the scripts form: replacing a non-empty list with another script type, and importing triggers
    // into an owner whose Low Level Access reads on. The form mounts it only while the question stands, with the text it
    // computed from the offer taken when the question opened. It is not modal, so the form closes it when its view is
    // gone. Cancel, Esc, the backdrop and Back write nothing; only the confirm button asks the form to plan the step.
    interface Props {
        kind: 'mode' | 'import'
        title: string
        body: string
        confirmLabel: string
        onconfirm: () => void
        oncancel: () => void
    }

    let { kind, title, body, confirmLabel, onconfirm, oncancel }: Props = $props()

    // `closed` flips when Back closes the question, so the press counts as handled and does not reach an older layer.
    let closed = false
    registerStudioBackLayer({ isOpen: () => !closed, close: () => { closed = true; oncancel() } })

    const titleId = $props.id()
    const bodyId = `${titleId}-body`
    let cancelButton = $state<HTMLButtonElement | undefined>()

    // Focus starts on Cancel, so a stray Enter never confirms.
    onMount(() => cancelButton?.focus())

    function onKeydown(event: KeyboardEvent): void {
        if (event.isComposing || event.keyCode === 229) return
        if (event.key !== 'Escape') return
        event.preventDefault()
        event.stopPropagation()
        oncancel()
    }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="fixed inset-0 z-50 flex items-end justify-center bg-bgcolor/60 sm:items-center" onclick={(event) => { if (event.target === event.currentTarget) oncancel() }}>
    {#if kind === 'mode'}
        <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
        <div
            role="alertdialog"
            aria-modal="false"
            aria-labelledby={titleId}
            aria-describedby={bodyId}
            tabindex="-1"
            data-part="studio-scripts-mode-confirm"
            class="flex w-full max-w-md flex-col gap-3 rounded-t border border-darkborderc bg-bgcolor p-3 sm:rounded"
            onkeydown={onKeydown}
        >
            <p id={titleId} data-part="studio-scripts-mode-confirm-title" class="font-bold">{title}</p>
            <p id={bodyId} data-part="studio-scripts-mode-confirm-body">{body}</p>
            <div class="flex justify-end gap-2">
                <button type="button" bind:this={cancelButton} data-part="studio-scripts-mode-confirm-cancel" class="min-h-11 rounded bg-darkbutton px-3 hover:bg-selected cursor-pointer" onclick={() => oncancel()}>{language.cancel}</button>
                <button type="button" data-part="studio-scripts-mode-confirm-ok" class="min-h-11 rounded border border-draculared px-3 text-draculared hover:bg-selected cursor-pointer" onclick={() => onconfirm()}>{confirmLabel}</button>
            </div>
        </div>
    {:else}
        <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
        <div
            role="alertdialog"
            aria-modal="false"
            aria-labelledby={titleId}
            aria-describedby={bodyId}
            tabindex="-1"
            data-part="studio-scripts-import-confirm"
            class="flex w-full max-w-md flex-col gap-3 rounded-t border border-darkborderc bg-bgcolor p-3 sm:rounded"
            onkeydown={onKeydown}
        >
            <p id={titleId} data-part="studio-scripts-import-confirm-title" class="font-bold">{title}</p>
            <p id={bodyId} data-part="studio-scripts-import-confirm-body">{body}</p>
            <div class="flex justify-end gap-2">
                <button type="button" bind:this={cancelButton} data-part="studio-scripts-import-confirm-cancel" class="min-h-11 rounded bg-darkbutton px-3 hover:bg-selected cursor-pointer" onclick={() => oncancel()}>{language.cancel}</button>
                <button type="button" data-part="studio-scripts-import-confirm-ok" class="min-h-11 rounded border border-draculared px-3 text-draculared hover:bg-selected cursor-pointer" onclick={() => onconfirm()}>{confirmLabel}</button>
            </div>
        </div>
    {/if}
</div>
