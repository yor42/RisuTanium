<script lang="ts">
    import { language } from '../../../lang'
    import { escapeBidiControls } from '../../../ts/process/mcp/bidiEscape'
    import { leftOutRows } from '../../../ts/process/utility/memory/memorySources'
    import { readableConversations } from '../../../ts/process/utility/conversations/conversationStore'
    import { conversationTitle } from '../../../ts/process/utility/conversations/conversationTitle'
    import ExcludedList, { type ExcludedRow } from './ExcludedList.svelte'

    /**
     * The messages left out of the memory of chats without an assistant: every left-out entry whose chat is not bound to an
     * assistant that exists (an unbound chat, a chat of a deleted assistant, a chat with an unreadable binding, a deleted chat),
     * so nothing that counts toward the cap is hidden. Nothing is shown while there is none.
     */
    const text = $derived(language.utility.memory)
    const conversations = $derived(readableConversations())
    const rows = $derived<ExcludedRow[]>(
        [...leftOutRows({ kind: 'casual' })].reverse().sort((a, b) => b.at - a.at).map((row) => ({ ...row, label: labelOf(row.conversationId) })),
    )

    function labelOf(conversationId: string): string {
        const found = conversations.find((conversation) => conversation.id === conversationId)
        if (found === undefined) return text.excludedRowGone
        if (typeof found.record.assistantId === 'string' && found.record.assistantId !== '') return text.casualExcludedDeletedAssistant
        return text.excludedRow(escapeBidiControls(conversationTitle(found) || language.utility.history.untitled))
    }
</script>

<ExcludedList {rows} heading={text.excludedHeading} testid="manager-memory-casual-excluded" />
