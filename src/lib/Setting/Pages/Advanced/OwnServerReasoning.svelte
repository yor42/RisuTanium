<script lang="ts">
    import { language } from 'src/lang'
    import CheckInput from 'src/lib/UI/GUI/CheckInput.svelte'
    import { formatTakesOwnReasoning, OWN_SERVER_REASONING, type OwnServerReasoning } from 'src/ts/model/ownServerReasoning'
    import type { LLMFormat } from 'src/ts/model/types'

    /** The reasoning settings the user's own server understands. Shown only for a format that can carry them. */
    interface Props {
        format: LLMFormat
        value: readonly OwnServerReasoning[] | undefined
        onchange: (next: OwnServerReasoning[]) => void
    }

    let { format, value, onchange }: Props = $props()

    const uid = $props.id()
    const ticked = $derived(Array.isArray(value) ? value : [])
    const names: Record<OwnServerReasoning, () => string> = {
        reasoning_effort: () => language.ownServerReasoning.effort,
        reasoning_effort_none: () => language.ownServerReasoning.none,
        reasoning_effort_xhigh: () => language.ownServerReasoning.xhigh,
        reasoning_effort_max: () => language.ownServerReasoning.max,
        verbosity: () => language.ownServerReasoning.verbosity,
    }

    function toggle(parameter: OwnServerReasoning, on: boolean): void {
        onchange(OWN_SERVER_REASONING.filter((entry) => entry === parameter ? on : ticked.includes(entry)))
    }
</script>

{#if formatTakesOwnReasoning(format)}
    <div class="flex flex-col gap-1 mt-4 mb-2" role="group" aria-labelledby="{uid}-heading" aria-describedby="{uid}-hint" data-part="own-server-reasoning">
        <span class="text-textcolor" id="{uid}-heading">{language.ownServerReasoning.heading}</span>
        <span class="text-textcolor2 text-sm" id="{uid}-hint">{language.ownServerReasoning.hint}</span>
        {#each OWN_SERVER_REASONING as parameter (parameter)}
            {#if parameter === 'reasoning_effort' || parameter === 'verbosity' || ticked.includes('reasoning_effort')}
                <CheckInput
                    check={ticked.includes(parameter)}
                    onChange={(on) => toggle(parameter, on)}
                    name={names[parameter]()}
                    className={parameter === 'reasoning_effort' || parameter === 'verbosity' ? '' : 'pl-7'}
                />
            {/if}
        {/each}
    </div>
{/if}
