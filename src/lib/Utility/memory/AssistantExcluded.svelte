<script lang="ts">
    import { language } from '../../../lang'
    import { escapeBidiControls } from '../../../ts/process/mcp/bidiEscape'
    import { leftOutRows } from '../../../ts/process/utility/memory/memorySources'
    import { readableConversations } from '../../../ts/process/utility/conversations/conversationStore'
    import { conversationTitle } from '../../../ts/process/utility/conversations/conversationTitle'
    import ExcludedList, { type ExcludedRow } from './ExcludedList.svelte'

    /**
     * The messages this assistant's memory was told to leave out, each with a way to use it again: its own entries and the
     * entries of the chats bound to it. Nothing is shown while there is none. A message is named by its chat's title, or as a
     * deleted chat when the chat is gone.
     */
    interface Props {
        assistantId: string
        /** Called when the last row went away and focus has nowhere to go inside this list. */
        onfocusfallback?: () => void
    }

    let { assistantId, onfocusfallback }: Props = $props()

    const text = $derived(language.utility.memory)
    const conversations = $derived(readableConversations())
    // Newest first, like the notes.
    const rows = $derived<ExcludedRow[]>(
        [...leftOutRows({ kind: 'assistant', assistantId })].reverse().sort((a, b) => b.at - a.at).map((row) => ({ ...row, label: labelOf(row.conversationId) })),
    )

    function labelOf(conversationId: string): string {
        const found = conversations.find((conversation) => conversation.id === conversationId)
        if (found === undefined) return text.excludedRowGone
        return text.excludedRow(escapeBidiControls(conversationTitle(found) || language.utility.history.untitled))
    }
</script>

<ExcludedList {rows} heading={text.excludedHeading} testid="manager-memory-excluded" {assistantId} {onfocusfallback} />
