<script lang="ts">
    import { language } from '../../../lang'
    import { isImeComposing } from '../../../ts/ime/compositionGuard'
    import type { AssistantNav } from '../../../ts/manager/assistantNav.svelte'
    import { MAX_NOTE_CODE_POINTS, codePointLength } from '../../../ts/process/utility/assistants/memoryModel'
    import TextAreaInput from '../../UI/GUI/TextAreaInput.svelte'

    /**
     * The editor of one note, or of a new one. Its open state is `nav.editing` and its unsaved text is `nav.drafts[draftKey]`,
     * written on every input, so every way out that is not Save or Cancel (Back, Escape, a switch to the presets tab) keeps the
     * latest text. Save and Cancel delete the draft; a refused Save keeps the editor, the text and the focus.
     */
    interface Props {
        nav: AssistantNav
        /** `'new'` for Add, the note id for Edit. */
        draftKey: string
        /** The stored text of the note being edited, empty for Add; an existing draft wins over it. */
        initial: string
        /** Writes the text; true when it was stored. The caller shows a refusal. */
        onsave: (text: string) => boolean
    }

    let { nav, draftKey, initial, onsave }: Props = $props()

    const uid = $props.id()
    const text = $derived(language.utility.memory)
    // The counter appears once a note is within a tenth of the cap.
    const COUNTER_FROM = Math.floor(MAX_NOTE_CODE_POINTS * 0.9)

    // svelte-ignore state_referenced_locally
    let value = $state(nav.drafts.get(draftKey) ?? initial)
    let root = $state<HTMLElement>()

    const count = $derived(codePointLength(value))
    const over = $derived(count > MAX_NOTE_CODE_POINTS)
    const showCount = $derived(count >= COUNTER_FROM)
    // One predicate drives the attribute and the click guard, so they cannot disagree.
    const saveDisabled = $derived(over || value.trim() === '')
    const describedBy = $derived(over ? `${uid}-over` : showCount ? `${uid}-count` : undefined)

    function remember(): void {
        nav.drafts.set(draftKey, value)
    }

    function save(): void {
        if (saveDisabled) return
        if (onsave(value)) {
            nav.drafts.delete(draftKey)
            nav.editing = null
        }
    }

    function cancel(): void {
        nav.drafts.delete(draftKey)
        nav.editing = null
    }

    // Escape is always consumed here, so no other listener sees it. While an IME composes it only ends the composition; otherwise it
    // is handled (`preventDefault` keeps hotkey.ts from also stepping Back) and closes the editor with the draft kept.
    function onkey(event: KeyboardEvent): void {
        if (event.key !== 'Escape') return
        event.stopPropagation()
        if (isImeComposing(event)) return
        event.preventDefault()
        nav.editing = null
    }

    // The editor keeps its field and its Save row on screen: on focus, and when the soft keyboard resizes the visual viewport while
    // focus is inside. Never smooth, which would chase the keyboard animation.
    function reveal(): void {
        root?.scrollIntoView?.({ block: 'nearest', behavior: 'auto' })
    }

    function revealOnResize(): void {
        if (root !== undefined && root.contains(document.activeElement)) reveal()
    }

    // The editor's own keydown listener sits on its wrapper because the text field exposes no keydown prop; the field takes focus once.
    $effect(() => {
        if (root === undefined) return
        const wrapper = root
        const viewport = typeof window === 'undefined' ? null : (window.visualViewport ?? null)
        wrapper.addEventListener('keydown', onkey)
        wrapper.addEventListener('focusin', reveal)
        viewport?.addEventListener('resize', revealOnResize)
        wrapper.querySelector('textarea')?.focus()
        return () => {
            wrapper.removeEventListener('keydown', onkey)
            wrapper.removeEventListener('focusin', reveal)
            viewport?.removeEventListener('resize', revealOnResize)
        }
    })
</script>

<div bind:this={root} class="flex flex-col gap-2" data-testid="manager-memory-note-editor" data-part="manager-memory-note-editor">
    <label id="{uid}-label" for="{uid}-field" class="text-textcolor2">{text.noteField}</label>
    <TextAreaInput
        id="{uid}-field"
        labelId="{uid}-label"
        bind:value
        height="32"
        fullwidth
        highlight={false}
        optimaizedInput={false}
        {describedBy}
        onInput={remember}
    />
    {#if showCount}
        <p id="{uid}-count" class="text-sm text-textcolor2" data-testid="manager-memory-note-count">{text.noteLength(count, MAX_NOTE_CODE_POINTS)}</p>
    {/if}
    {#if over}
        <p id="{uid}-over" class="text-sm text-draculared" data-testid="manager-memory-note-over">{text.noteTooLong(MAX_NOTE_CODE_POINTS)}</p>
    {/if}
    <div class="flex flex-wrap gap-2">
        <button
            type="button"
            class="risu-focus-ring min-h-11 rounded-md border border-borderc bg-selected/30 px-4 text-textcolor aria-disabled:opacity-50"
            aria-disabled={saveDisabled}
            data-testid="manager-memory-note-save"
            onclick={save}
        >{text.noteSave}</button>
        <button
            type="button"
            class="risu-focus-ring min-h-11 rounded-md border border-darkborderc px-4 text-textcolor"
            data-testid="manager-memory-note-cancel"
            onclick={cancel}
        >{language.cancel}</button>
    </div>
</div>
