<script lang="ts">
    import { language } from 'src/lang'
    import { getSavedConversation } from 'src/ts/process/utility/conversations/conversationStore'
    import { pausedStepsOf } from './PausedCallStep.svelte'

    // The stored tool steps of one reply, under a closed line. The calls a paused run asked about stand above it, so they are
    // not listed again; a paused reply without a mark has only such calls. Names and paths come from the model and are shown
    // as text only. No step here can be undone.
    let { conversationId, turnId, refreshKey = '' }: { conversationId: string, turnId: string, refreshKey?: string } = $props()

    const shown = $derived.by(() => {
        void refreshKey
        const turn = getSavedConversation(conversationId)?.turns.find((each) => each.id === turnId)
        if (turn === undefined) {
            return null
        }
        const steps = Array.isArray(turn.steps) ? turn.steps : []
        const marked = steps.some((step) => step.asked === true)
        if (!marked && pausedStepsOf(conversationId, turnId) !== null) {
            return null
        }
        const rows = marked ? steps.filter((step) => step.asked !== true) : steps
        const omitted = typeof turn.stepsOmitted === 'number' && turn.stepsOmitted > 0 ? turn.stepsOmitted : 0
        return rows.length + omitted > 0 ? { rows, omitted, marked } : null
    })

    const outcomeWords: Readonly<Record<string, string>> = $derived(language.utility.steps.outcome)

    // A refused checklist step is a scheduled run's list that was not stored, so it says that the checklist is as before.
    function outcomeText(name: string, outcome: string): string {
        return name === 'update_checklist' && outcome === 'refused' ? language.utility.steps.checklistNotChanged : outcomeWords[outcome]
    }

    function failed(outcome: string): boolean {
        return outcome === 'denied' || outcome === 'refused' || outcome === 'error'
    }
</script>

{#if shown !== null}
    <details class="mt-2 min-w-0 rounded-md border border-darkborderc px-3 text-sm [overflow-wrap:anywhere]" data-testid="saved-tool-steps">
        <summary class="min-h-11 cursor-pointer content-center text-textcolor2">
            {shown.marked ? language.utility.steps.savedOtherHeading(shown.rows.length + shown.omitted) : language.utility.steps.savedHeading(shown.rows.length + shown.omitted)}
        </summary>
        <div class="flex flex-col gap-1 pb-2">
            {#if shown.rows.length > 0}
                <ul class="flex flex-col gap-1">
                    {#each shown.rows as step, index (index)}
                        <li class="flex flex-wrap items-baseline gap-x-2">
                            <bdi class="font-bold">{step.name}</bdi>
                            {#if Object.hasOwn(outcomeWords, step.outcome)}
                                <span class={failed(step.outcome) ? 'text-draculared' : 'text-textcolor2'}>{outcomeText(step.name, step.outcome)}</span>
                            {/if}
                            {#if step.summary !== ''}
                                <bdi class="min-w-0 break-all text-textcolor2">{step.summary}</bdi>
                            {/if}
                            {#if step.via === 'grant' || step.via === 'run' || step.via === 'server' || step.via === 'auto-create'}
                                <span class="text-xs text-textcolor2">{language.utility.steps.via[step.via]}</span>
                            {/if}
                        </li>
                    {/each}
                </ul>
            {/if}
            {#if shown.omitted > 0}
                <p class="text-textcolor2">{language.utility.steps.savedOmitted(shown.omitted)}</p>
            {/if}
        </div>
    </details>
{/if}
