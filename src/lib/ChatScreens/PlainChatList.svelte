<script lang="ts">
    /**
     * The chats of the character whose chat is shown as plain text, with no character selected. Names go to the page
     * by interpolation only: nothing here parses, and no card code runs.
     */
    import { language } from '../../lang'
    import { afterFlush } from '../../ts/afterFlush'
    import { createNewChat } from '../../ts/characters'
    import { keepChatPageOf } from '../../ts/chatShell/chatOpen'
    import { openPlainChat } from '../../ts/plainChat'
    import { markCharacterForSave } from '../../ts/storage/characterSaveMarks'
    import type { Chat } from '../../ts/storage/database.svelte'
    import { DBState } from '../../ts/stores.svelte'

    interface Props {
        chaId: string
        chatId: string
    }

    let { chaId, chatId }: Props = $props()

    let owner = $derived(DBState.db.characters.find((cha) => cha?.chaId === chaId))
    let folders = $derived(owner?.chatFolders ?? [])
    let groups = $derived(folders
        .map((folder) => ({ folder, chats: (owner?.chats ?? []).filter((item) => item.folderId && item.folderId === folder.id) }))
        .filter((group) => group.chats.length > 0))
    // A chat whose folder id names no folder stays listed.
    let loose = $derived((owner?.chats ?? []).filter((item) => !item.folderId || !folders.some((folder) => folder.id === item.folderId)))

    // Choosing only moves the view's target: the chosen chat is shown as plain text and nothing is written. The chat
    // already shown is opened again too, which closes a sidebar lying over the view.
    function chooseChat(item: Chat): void {
        if (!item.id) {
            return
        }
        const shown = item.id === chatId
        openPlainChat(chaId, item.id)
        if (shown) {
            // The view stays as it is, so it does not take the focus by itself.
            void afterFlush().then(() => document.querySelector<HTMLElement>('[data-part="plain-chat"] h1')?.focus({ preventScroll: true }))
        }
    }

    // The new chat goes in front, and the page keeps naming the chat it named: this shows it as plain text only.
    function newChat(): void {
        if (!owner) {
            return
        }
        const open = owner.chats[owner.chatPage]
        createNewChat(owner)
        const created = owner.chats[0]
        if (open) {
            keepChatPageOf(owner, open)
        }
        markCharacterForSave(owner.chaId, created)
        if (created.id) {
            openPlainChat(chaId, created.id)
        }
    }
</script>

{#snippet rows(chats: Chat[])}
    <ul class="flex flex-col gap-1">
        {#each chats as chat (chat)}
            <li>
                <button type="button" aria-current={chat.id === chatId ? 'true' : undefined} class="w-full min-h-11 px-3 text-left wrap-break-word rounded-md hover:bg-selected transition-colors" class:bg-selected={chat.id === chatId} onclick={() => chooseChat(chat)}>{chat.name || language.settingsPage.unnamed}</button>
            </li>
        {/each}
    </ul>
{/snippet}

{#if owner}
    <nav data-part="plain-chat-list" aria-label={language.chatList} class="flex flex-col gap-2 p-2">
        <h2 tabindex="-1" class="text-xl wrap-break-word">{owner.name || language.settingsPage.unnamed}</h2>
        <button type="button" class="w-full min-h-11 px-3 text-left rounded-md bg-darkbutton hover:bg-selected transition-colors" onclick={newChat}>{language.newChat}</button>
        {#each groups as group (group.folder)}
            <section class="flex flex-col gap-1">
                <h3 class="text-sm font-semibold text-textcolor2 wrap-break-word">{group.folder.name || language.settingsPage.unnamed}</h3>
                <div class="ps-4">
                    {@render rows(group.chats)}
                </div>
            </section>
        {/each}
        {@render rows(loose)}
    </nav>
{/if}
