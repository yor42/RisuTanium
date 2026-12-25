<script lang="ts">
    import { isNodeServer } from 'src/ts/platform'
    import { getSavedConversation } from 'src/ts/process/utility/conversations/conversationStore'
    import { scheduledReplyRun } from 'src/ts/process/utility/schedules/scheduleToolReport'
    import ScheduledRunUndoRow from './ScheduledRunUndoRow.svelte'

    // The control of an imported scheduled reply: Undo while the folder change log holds the run's copies, a line that Undo is
    // gone while the log or the approval log still records the run's changes, and nothing otherwise (MC-15720). It is shown only
    // for the turn the intake wrote (`<record key>/a`), on a Node page, in a conversation bound to an assistant.
    let { conversationId, turnId, assistantId, refreshKey = '' }: { conversationId: string, turnId: string, assistantId: string | null, refreshKey?: string } = $props()

    const run = $derived.by((): string | null => {
        void refreshKey
        if (!isNodeServer || assistantId === null) {
            return null
        }
        const saved = getSavedConversation(conversationId)
        return saved === undefined ? null : scheduledReplyRun(saved.turns, turnId)
    })
</script>

{#if run !== null && assistantId !== null}
    <div class="flex flex-col gap-1" data-testid="scheduled-reply-undo">
        <!-- A row belongs to one run: another run gets a new row, so no panel or result of the old one stays under it. -->
        {#key run}<ScheduledRunUndoRow {assistantId} {run} />{/key}
    </div>
{/if}