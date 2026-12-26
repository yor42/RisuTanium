<script lang="ts">
    /**
     * A chat as plain text, with no character selected. Text goes to the page by interpolation only: nothing here
     * parses, and no card code runs.
     */
    import { get } from 'svelte/store'
    import { onMount, untrack } from 'svelte'
    import { language } from '../../lang'
    import { afterFlush } from '../../ts/afterFlush'
    import { backCloseHandler, registerBackHandler } from '../../ts/backHandlers'
    import { plainChatTarget } from '../../ts/chatOpeningState.svelte'
    import { copyPlainText } from '../../ts/chatCopy'
    import { getAdditionalChatLoadPages, getInitialChatLoadPages } from '../../ts/chatLoadPages'
    import { changeCharOrAlert } from '../../ts/characterPick'
    import { keepChatPageOf } from '../../ts/chatShell/chatOpen'
    import { stopRunningRepliesIn } from '../../ts/nativeReply/retireOnDelete'
    import { nativeReplyRunsIn } from '../../ts/nativeReply/runningReplies.svelte'
    import { relistWhileNativeBlocked } from '../../ts/nativeReply/runningRelist.svelte'
    import { closePlainChat, plainChatOrigin } from '../../ts/plainChat'
    import { coldStorageHeader, preLoadChat } from '../../ts/process/coldstorage.svelte'
    import { coldChatNoticeText } from '../../ts/process/coldstorageData'
    import { isComposerBusyIn, stopComposerWorkIn } from '../../ts/process/composerActions.svelte'
    import { firstMessageOf } from '../../ts/process/firstMessage'
    import { markCharacterForSave } from '../../ts/storage/characterSaveMarks'
    import { DBState, DynamicGUI, selectedCharID, sideBarClosing, sideBarStore } from '../../ts/stores.svelte'
    import { findCharacterbyId, getUserName } from '../../ts/util'
    import { sidebarCoversChat } from '../../ts/sidebarCover'
    import type { Message } from '../../ts/storage/database.svelte'
    import PlainChatMessage from './PlainChatMessage.svelte'

    let { chaId, chatId }: { chaId: string, chatId: string } = $props()

    let owner = $derived(DBState.db.characters.find((cha) => cha?.chaId === chaId))
    let chat = $derived(owner && !owner.coldstorage ? owner.chats?.find((item) => item?.id === chatId) : undefined)

    // A chat that is gone has nothing to show.
    $effect(() => {
        if (!chat) {
            closePlainChat()
        }
    })

    let replying = $derived(nativeReplyRunsIn({ chaId, chatId }))
    let busy = $derived(isComposerBusyIn({ chaId, chatId }) || replying)
    // A reply that Android still receives can end with no event to this page, so the running list is asked again.
    relistWhileNativeBlocked(() => replying && !isComposerBusyIn({ chaId, chatId }) ? { chaId, chatId } : null)

    let archived = $derived.by(() => {
        const first = chat?.message?.[0]?.data
        return typeof first === 'string' && first.startsWith(coldStorageHeader) ? first : null
    })
    let restore = $derived(archived === null ? null : untrack(() => restoreArchived()))

    function restoreArchived() {
        const index = DBState.db.characters.findIndex((cha) => cha?.chaId === chaId)
        return preLoadChat(index, owner && chat ? owner.chats.indexOf(chat) : -1, { unselected: true })
    }

    let loadPages = $state(getInitialChatLoadPages(DBState.db))
    let messages = $derived(chat && archived === null ? chat.message : [])
    let shownFrom = $derived(Math.max(0, messages.length - loadPages))
    let rows = $derived(messages.slice(shownFrom))
    let greeting = $derived(owner && chat && archived === null && owner.type !== 'group' && shownFrom === 0 ? firstMessageOf(owner, chat) : '')

    function speakerName(message: Message): string {
        if (message.role === 'user') {
            return getUserName(chat)
        }
        if (owner?.type === 'group' && message.saying) {
            return findCharacterbyId(message.saying).name
        }
        return owner?.name ?? ''
    }

    let copyStatus = $state('')

    function copy(text: string): void {
        copyStatus = ''
        copyPlainText(text, (outcome) => {
            copyStatus = outcome.ok === true ? language.copied : language.copyFailed
        })
    }

    function openNormally(): void {
        const index = DBState.db.characters.findIndex((cha) => cha?.chaId === chaId)
        if (!owner || !chat || index === -1 || !keepChatPageOf(owner, chat)) {
            return
        }
        markCharacterForSave(owner.chaId, chat)
        void changeCharOrAlert('plain.openNormally', index, { unfinished: 'open' })
    }

    let heading = $state<HTMLElement>()

    function focusHeading(): void {
        heading?.focus({ preventScroll: true })
    }

    // Back and Close return to the chat that was open normally before the view, or else to Home. The return never
    // asks and never opens a chat whose opening did not finish. An archived character holds a placeholder chat, so
    // only `changeChar`, after it restores the character, can apply `chatId` and `unfinished` to its chats.
    function leave(): void {
        const origin = plainChatOrigin()
        closePlainChat()
        if (!origin) {
            return
        }
        const index = DBState.db.characters.findIndex((cha) => cha?.chaId === origin.chaId)
        if (index === -1) {
            return
        }
        const character = DBState.db.characters[index]
        if (!character.coldstorage && !character.chats?.some((item) => item?.id === origin.chatId)) {
            return
        }
        void changeCharOrAlert('plain.back', index, { chatId: origin.chatId, unfinished: 'stop', keepInteraction: true })
    }

    // The chat list is the sidebar's: this opens the sidebar and moves focus into the list.
    function openChatList(): void {
        sideBarClosing.set(false)
        sideBarStore.set(true)
        void afterFlush().then(() => document.querySelector<HTMLElement>('[data-part="plain-chat-list"] h2')?.focus({ preventScroll: true }))
    }

    // This chat's work only: the page's own, and the replies Android still receives for it.
    function stop(): void {
        const key = { chaId, chatId }
        stopComposerWorkIn(key)
        stopRunningRepliesIn(key)
        // The button goes with the reply; focus stays in the view.
        focusHeading()
    }

    // On a narrow screen the open sidebar covers the view. Each open of the view closes it, except a sidebar that is
    // closing already. The stores are read untracked, so a sidebar the user opens over the view stays open.
    $effect.pre(() => {
        if (plainChatTarget() !== null && get(DynamicGUI) && get(sideBarStore) && !get(sideBarClosing)) {
            sideBarStore.set(false)
        }
    })

    // Focus goes to the heading, not to a button: Enter must not open the chat by itself.
    onMount(() => {
        focusHeading()
    })

    // A sidebar that closes takes the focus with it. The check runs before the page updates, while the focused element
    // is still where the user left it: focus anywhere else in the view stays there.
    let sidebarWasOpen = get(sideBarStore)
    $effect.pre(() => {
        const open = $sideBarStore
        if (sidebarWasOpen && !open) {
            const active = document.activeElement
            if (!active || active === document.body || active.closest('[data-panel-surface], [data-rail-root]')) {
                void afterFlush().then(focusHeading)
            }
        }
        sidebarWasOpen = open
    })

    // This handler is newer than the sidebar's own, so it declines while the sidebar covers the view: Back closes the
    // sidebar first.
    $effect(() => registerBackHandler(backCloseHandler({
        isOpen: () => plainChatTarget() !== null && get(selectedCharID) < 0 && !sidebarCoversChat(),
        snapshot: () => `${plainChatTarget() !== null}`,
        close: leave,
    })))
</script>

{#if owner && chat}
    <section data-part="plain-chat" class="h-full w-full flex flex-col bg-bgcolor text-textcolor">
        <!-- The left inset clears the floating Sidebar arrow (48 px wide) that overlays this corner. -->
        <header class="flex flex-wrap items-center gap-2 p-2 pl-14 shrink-0 border-b border-darkborderc">
            <div class="min-w-0 grow">
                <h1 bind:this={heading} tabindex="-1" class="truncate text-lg">{owner.name}</h1>
                <div class="truncate text-sm text-textcolor2">{chat.name}</div>
                <div class="text-sm text-textcolor2">{language.plainChatLabel}</div>
            </div>
            <button type="button" class="min-h-11 px-3 rounded-md bg-darkbutton hover:bg-selected transition-colors" onclick={openNormally}>{language.plainChatOpenNormally}</button>
            <!-- A docked sidebar that is open shows the list already. -->
            {#if $DynamicGUI || !$sideBarStore}
                <button type="button" aria-expanded={$sideBarStore} class="min-h-11 px-3 rounded-md text-textcolor2 hover:text-textcolor hover:bg-selected transition-colors" onclick={openChatList}>{language.chatList}</button>
            {/if}
            <button type="button" class="min-h-11 px-3 rounded-md text-textcolor2 hover:text-textcolor hover:bg-selected transition-colors" onclick={leave}>{language.uiCommon.close}</button>
        </header>
        <div class="flex-1 min-h-0 flex flex-col-reverse overflow-y-auto">
            <div class="flex flex-col">
                {#if archived !== null}
                    {#await restore}
                        <div class="w-full flex justify-center p-4 text-textcolor2 italic">{language.loadingChatData}</div>
                    {:then result}
                        {@const notice = result ? coldChatNoticeText(result, archived.slice(coldStorageHeader.length)) : null}
                        {#if notice !== null}
                            <div class="w-full flex justify-center p-4 text-textcolor2 italic">{notice}</div>
                        {/if}
                    {/await}
                {/if}
                {#if shownFrom > 0}
                    <button type="button" class="self-center m-3 min-h-11 px-6 rounded-md bg-darkbutton hover:bg-selected transition-colors" onclick={() => { loadPages += getAdditionalChatLoadPages(DBState.db) }}>{language.loadMore}</button>
                {/if}
                {#if greeting}
                    <article data-part="plain-chat-greeting" class="flex flex-col gap-1 p-3 border-b border-darkborderc">
                        <h2 class="text-sm font-semibold text-textcolor2 wrap-break-word">{owner.name}</h2>
                        <div data-part="plain-chat-text" class="whitespace-pre-wrap wrap-break-word">{greeting}</div>
                        <div class="flex justify-end">
                            <button type="button" class="min-h-11 px-3 rounded-md text-textcolor2 hover:text-textcolor hover:bg-selected transition-colors" onclick={() => copy(greeting)}>{language.settingsShellHkActions.copy}</button>
                        </div>
                    </article>
                {/if}
                {#each rows as message, i (message)}
                    <PlainChatMessage {owner} {chat} {message} index={shownFrom + i} name={speakerName(message)} {busy} onCopy={copy} />
                {/each}
            </div>
        </div>
        <div class="shrink-0 flex items-center gap-2 px-3 text-sm text-textcolor2">
            <div role="status" class="min-w-0 grow">
                {#if busy}<div class="py-2">{language.chatWritingBadge}</div>{/if}
                {#if copyStatus}<div class="py-2">{copyStatus}</div>{/if}
            </div>
            {#if busy}
                <button type="button" class="min-h-11 px-3 rounded-md bg-darkbutton text-textcolor hover:bg-selected transition-colors" onclick={stop}>{language.chatShellStop}</button>
            {/if}
        </div>
    </section>
{/if}

<style>
    /* The editor reads these from the chat stylesheets, which Home does not load. */
    [data-part="plain-chat"] { --color-field: rgb(var(--nexus-overlay-rgb) / 0.05); --space-8: 10px; --size-30: 70px; --size-touch: 44px; }
</style>
