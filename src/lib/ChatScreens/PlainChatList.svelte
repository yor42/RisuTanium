<script lang="ts">
    import { language } from '../../lang'
    import type { Chat } from '../../ts/storage/database.svelte'

    interface Props {
        chats: Chat[]
        shownId: string
        onNew: () => void
        onChoose: (chat: Chat) => void
    }

    let { chats, shownId, onNew, onChoose }: Props = $props()
</script>

<ul data-part="plain-chat-list" class="flex flex-col gap-1 p-2">
    <li>
        <button type="button" class="w-full min-h-11 px-3 text-left rounded-md bg-darkbutton hover:bg-selected transition-colors" onclick={onNew}>{language.newChat}</button>
    </li>
    {#each chats as chat (chat)}
        <li>
            <button type="button" aria-current={chat.id === shownId ? 'true' : undefined} class="w-full min-h-11 px-3 text-left wrap-break-word rounded-md hover:bg-selected transition-colors" class:bg-selected={chat.id === shownId} onclick={() => onChoose(chat)}>{chat.name}</button>
        </li>
    {/each}
</ul>
