<script lang="ts">
    import { onDestroy, onMount, untrack } from 'svelte'
    import { registerStudioField } from '../../ts/studio/fieldFlush'
    import type { StudioResult } from '../../ts/studio/history/ownerHistory.svelte'
    import { createFieldWriteController, lf, type LongTextWritePort } from '../../ts/studio/longText/fieldWrite'

    // One single-line text of the Studio onboarding form over a write port: the controller holds composing input and
    // writes it at composition end, blur or page hide, and nothing is written onto a value the typing did not start from.
    interface Props {
        port: LongTextWritePort
        part: string
        ariaLabel: string
        placeholder: string
        editable: boolean
        className: string
        // A position token for the fields of a question row: the field holds its text only while the token is the one it
        // was mounted with. The question part is '' for a question with its own unique id and the question list length
        // otherwise; an option's token combines it with the option list length. Every question and option field has a
        // token, so it can change but never go away; the top-level title has none.
        size?: () => number | string
        onresult: (result: StudioResult | null) => void
    }

    let { port, part, ariaLabel, placeholder, editable, className, size, onresult }: Props = $props()

    const mountedSize = untrack(() => size?.())
    const read = (): string | null => (size !== undefined && size() !== mountedSize ? null : port.read())

    let input = $state<HTMLInputElement | undefined>()

    const controller = createFieldWriteController(
        {
            read,
            write: (value) => port.write(value),
            closeStep: () => port.closeStep(),
        },
        {
            value: () => input?.value ?? '',
            reset: (value) => {
                if (input) input.value = lf(value)
            },
        },
        (result) => onresult(result),
    )

    // Undo, redo and writes from elsewhere show here. Held input is never overwritten.
    $effect(() => {
        const stored = read()
        const field = input
        untrack(() => {
            if (field && stored !== null && !controller.composing && field.value !== lf(stored)) field.value = lf(stored)
        })
    })

    onMount(() => registerStudioField(controller.flush))
    onDestroy(() => controller.dispose())
</script>

<input
    bind:this={input}
    type="text"
    data-part={part}
    aria-label={ariaLabel}
    class={className}
    readonly={!editable}
    aria-busy={editable ? undefined : 'true'}
    {placeholder}
    onfocus={(event) => { event.currentTarget.dataset.studioFocusValue = event.currentTarget.value }}
    oninput={(event) => controller.input(event instanceof InputEvent && event.isComposing)}
    oncompositionstart={() => controller.compositionStart()}
    oncompositionend={() => controller.compositionEnd()}
    onblur={() => controller.blur()}
/>
