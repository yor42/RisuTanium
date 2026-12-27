<script lang="ts">
    import AutoApproveChip from 'src/lib/Utility/AutoApproveChip.svelte'
    import { plainChatKey } from 'src/ts/process/mcp/autoApprove.svelte'
    import type { character as Character, groupChat } from 'src/ts/storage/database.svelte'

    /** The auto-approve chip of the ordinary chat on screen; nothing while its tool calls ask. */
    let { character }: { character: Character | groupChat | undefined } = $props()

    const chatKey = $derived.by(() => {
        const chat = character?.chats?.[character.chatPage]
        return character?.chaId && chat?.id ? plainChatKey(character.chaId, chat.id) : null
    })
</script>

<AutoApproveChip {chatKey} assistantId={null} className="mx-4 my-2 w-fit" />
