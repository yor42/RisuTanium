<script module lang="ts">
    import { getSavedConversation } from 'src/ts/process/utility/conversations/conversationStore'
    import type { Step } from 'src/ts/process/utility/conversations/conversationModel'
    import { PAUSE_ATTEMPT, schedRecordKey } from 'src/ts/process/utility/schedules/scheduleRecordKey'

    /**
     * The stored steps of the reply that a paused scheduled run landed, or null for every other turn. Such a reply is the
     * assistant turn whose id is the one of a waiting call's key for the scheduled user turn right before it, so an ordinary
     * scheduled reply, which uses another attempt, never matches.
     */
    export function pausedStepsOf(conversationId: string, turnId: string): Step[] | null {
        const turns = getSavedConversation(conversationId)?.turns ?? []
        const index = turns.findIndex((turn) => turn.id === turnId)
        const turn = turns[index]
        const asked = turns[index - 1]
        if (turn?.role !== 'assistant' || asked?.role !== 'user') {
            return null
        }
        const sched: unknown = asked.sched
        if (typeof sched !== 'object' || sched === null || !('id' in sched) || !('slot' in sched)
            || typeof sched.id !== 'string' || typeof sched.slot !== 'string') {
            return null
        }
        if (turnId !== `${schedRecordKey(sched.id, sched.slot, asked.at, PAUSE_ATTEMPT)}/a`) {
            return null
        }
        if (!Array.isArray(turn.steps) || turn.steps.length === 0) {
            return null
        }
        // A reply with other steps marks the asked calls; without a mark every step is an asked one.
        const marked = turn.steps.filter((step) => step.asked === true)
        return marked.length > 0 ? marked : turn.steps
    }
</script>

<script lang="ts">
    import { pausedStepText, pausedThenText } from 'src/ts/process/utility/schedules/runCopy'

    // What became of the file changes a scheduled run stopped to ask about, on the reply it landed, and why no reply followed. The tool name and the file
    // path come from the model and are shown as text only.
    let { conversationId, turnId, refreshKey = '' }: { conversationId: string, turnId: string, refreshKey?: string } = $props()

    const steps = $derived.by(() => {
        void refreshKey
        return pausedStepsOf(conversationId, turnId)
    })
</script>

{#if steps !== null}
    <ul class="mt-2 flex min-w-0 flex-col gap-1 rounded-md border border-darkborderc p-2 text-sm text-textcolor2 [overflow-wrap:anywhere]" data-testid="paused-call-steps">
        {#each steps as step, index (index)}
            <li class="flex min-w-0 flex-col" data-testid="paused-call-step">
                <span class="text-textcolor" data-testid="paused-call-file"><bdi>{step.summary || step.name}</bdi></span>
                <span data-testid="paused-call-text">{pausedStepText(step.outcome, typeof step.reason === 'string' ? step.reason : undefined)}</span>
                {#if typeof step.noReply === 'string'}
                    <span data-testid="paused-call-then">{pausedThenText(step.noReply)}</span>
                {/if}
            </li>
        {/each}
    </ul>
{/if}
