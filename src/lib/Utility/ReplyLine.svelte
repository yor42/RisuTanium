<script lang="ts">
    import { language } from 'src/lang'
    import { assistantStatusLabel } from 'src/ts/manager/assistantImageText'
    import { replyLineOf, type RunActivity } from 'src/ts/process/utility/runActivity'

    /**
     * The line below a streaming reply. It is plain text beside the reply, never part of it, and is not announced. It is a
     * span, so a view may put it inside a button.
     */
    interface Props {
        turn: { state?: string, content: string }
        activity: RunActivity | null
    }

    const { turn, activity }: Props = $props()

    const line = $derived(replyLineOf(turn, activity))
</script>

{#if line !== null}
    <span class="block text-textcolor2" data-testid="reply-line">{line === 'tools' ? assistantStatusLabel('working') : language.utility.waiting}</span>
{/if}
