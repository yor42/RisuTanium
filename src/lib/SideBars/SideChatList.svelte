<script lang="ts">
    import { onDestroy, onMount } from "svelte";
    import { v4 } from "uuid";
    import Sortable from 'sortablejs/modular/sortable.core.esm.js';
    import { DownloadIcon, PencilIcon, HardDriveUploadIcon, MenuIcon, TrashIcon, SplitIcon, FolderPlusIcon, BookmarkCheckIcon } from "@lucide/svelte";

    import type { Chat, ChatFolder, character, groupChat } from "src/ts/storage/database.svelte";
    import { DBState, ReloadGUIPointer } from 'src/ts/stores.svelte';
    import { selectedCharID } from "src/ts/stores.svelte";

    import CheckInput from "../UI/GUI/CheckInput.svelte";
    import Button from "../UI/GUI/Button.svelte";
    import TextInput from "../UI/GUI/TextInput.svelte";

    import { exportChat, importChat, exportAllChats, createNewChat, removeChatConfirmed } from "src/ts/characters";
    import { openPlainChat } from "../../ts/plainChat";
    import { alertChatOptions, alertConfirm, alertNormal, alertSelect, alertStore } from "src/ts/alert";
    import { ALERT_SELECT_CANCEL } from "src/ts/alertCancel";
    import { sleep, sortableOptions } from "src/ts/util";
    import { bookmarkListOpen } from "src/ts/stores.svelte";
    import { language } from "src/lang";
    import { getFolderColorLabels, getFolderColorValue } from "./folderColors";
    import Toggles from "./Toggles.svelte";
    import { changeChatTo, createChatCopyName, reorderChatsKeepingCurrent } from "src/ts/globalApi.svelte";
    import { isGeneratingIn, stopWorkIn } from "src/ts/process/chatOrigin";
    import { replyMarkOf } from "src/ts/process/replyMarks";

    interface Props {
        chara: character|groupChat;
    }

    let { chara = $bindable() }: Props = $props();
    let editMode = $state(false)

    let chatsStb: Sortable[] = []
    let folderStb: Sortable = null

    let folderEles: HTMLDivElement = $state()
    let listEle: HTMLDivElement = $state()
    let sorted = $state(0)
    let opened = 0

    const createStb = () => {
        for (let chat of listEle.querySelectorAll('.risu-chat')) {
            chatsStb.push(new Sortable(chat, {
                group: 'chats',
                onEnd: async (event) => {
                    const currentChatPage = chara.chatPage
                    const newChats: Chat[] = []

                    // const chats: HTMLElement = event.to
                    // chats.querySelectorAll()
                    
                    listEle.querySelectorAll('[data-risu-chat-folder-idx]').forEach(folder => {
                        const folderIdx = parseInt(folder.getAttribute('data-risu-chat-folder-idx'))
                        folder.querySelectorAll('[data-risu-chat-idx]').forEach(chatInFolder => {
                            const chatIdx = parseInt(chatInFolder.getAttribute('data-risu-chat-idx'))
                            const newChat = chara.chats[chatIdx]
                            newChat.folderId = chara.chatFolders[folderIdx].id
                            newChats.push(newChat)
                        })
                    })

                    listEle.querySelectorAll('[data-risu-chat-idx]').forEach(chatEle => {
                        const idx = parseInt(chatEle.getAttribute('data-risu-chat-idx'))
                        const newChat = chara.chats[idx]
                        if (newChats.includes(newChat) == false) {
                            if (newChat.folderId != null)
                                newChat.folderId = null
                            newChats.push(newChat)
                        }
                    })

                    // Order matters here; see reorderChatsKeepingCurrent in
                    // globalApi.svelte.ts.
                    reorderChatsKeepingCurrent(chara, newChats, currentChatPage)

                    try {
                        this.destroy()
                    } catch (e) {}
                    sorted += 1
                    await sleep(1)
                    createStb()
                },
                ...sortableOptions
            }))
        }
        folderStb = Sortable.create(folderEles, {
            group: 'folders',
            onEnd: async (event) => {
                const newFolders: ChatFolder[] = []
                const newChats: Chat[] = []
                const folders: HTMLElement[] = Array.from<HTMLElement>(event.to.children)

                const currentChatPage = chara.chatPage

                folders.forEach(folder => {
                    const folderIdx = parseInt(folder.getAttribute('data-risu-chat-folder-idx'))
                    newFolders.push(chara.chatFolders[folderIdx])

                    folder.querySelectorAll('[data-risu-chat-idx]').forEach(chatEle => {
                        const idx = parseInt(chatEle.getAttribute('data-risu-chat-idx'))
                        newChats.push(chara.chats[idx])
                    })
                })

                listEle.querySelectorAll('[data-risu-chat-idx]').forEach(chatEle => {
                    const idx = parseInt(chatEle.getAttribute('data-risu-chat-idx'))
                    if (newChats.includes(chara.chats[idx]) == false) {
                        newChats.push(chara.chats[idx])
                    }
                })
                
                chara.chatFolders = newFolders
                // Order matters here; see reorderChatsKeepingCurrent in
                // globalApi.svelte.ts.
                reorderChatsKeepingCurrent(chara, newChats, currentChatPage)
                try {
                    folderStb.destroy()
                } catch (e) {}
                sorted += 1
                await sleep(1)
                createStb()
            },
            ...sortableOptions
        })
    }

    onMount(createStb)

    onDestroy(() => {
        if (folderStb) {
            try {
                folderStb.destroy()
            } catch (error) {}
        }
        chatsStb.map(stb => {
            try {
                stb.destroy()
            } catch (error) {}
        })
    })
</script>
<!-- Own chat only: the registry's version and this chat's mark, nothing a streamed token writes. -->
{#snippet replyMarks(chat: Chat)}
    {@const writing = isGeneratingIn({ chaId: chara.chaId, chatId: chat.id })}
    {@const mark = replyMarkOf(chat)}
    {#if writing}
        <div data-part="reply-writing-badge" role="button" tabindex="0" aria-label={language.chatStopReplyFor(chat.name || language.settingsPage.unnamed)} onkeydown={(e) => {
            if(e.target !== e.currentTarget){
                return
            }
            if(e.key === 'Enter' || e.key === ' '){
                e.preventDefault()
                e.currentTarget.click()
            }
        }} class="ml-1 inline-flex min-h-6 min-w-6 shrink-0 items-center justify-center rounded-md animate-pulse text-textcolor2 hover:text-textcolor cursor-pointer" onclick={(e) => {
            e.stopPropagation()
            stopWorkIn({ chaId: chara.chaId, chatId: chat.id })
        }}><PencilIcon size={14} aria-hidden="true" /></div>
    {/if}
    {#if mark === 'reply'}
        <span data-part="reply-new-dot" role="img" aria-label={language.chatNewReplyDot} class="ml-1 size-2 shrink-0 rounded-full bg-selected border border-textcolor2"></span>
    {:else if mark === 'error'}
        <span data-part="reply-error-dot" role="img" aria-label={language.chatReplyErrorDot} class="ml-1 size-2 shrink-0 rounded-full bg-draculared"></span>
    {/if}
{/snippet}
<div class="flex flex-col w-full h-[calc(100%-2rem)] max-h-[calc(100%-2rem)]">
    <Button className="relative bottom-2" onclick={() => {
        createNewChat(chara)
        changeChatTo(0)
    }}>{language.newChat}</Button>

    {#key sorted}
    <div class="flex flex-col mt-2 overflow-y-auto grow" bind:this={listEle}>
        <!-- folder div -->
        <div class="flex flex-col" bind:this={folderEles}>
            <!-- chat folder -->
            {#each chara.chatFolders as folder, i}
            <div data-risu-chat-folder-idx={i}
                class="flex flex-col mb-2 border-solid border-1 border-darkborderc cursor-pointer rounded-md">
                <!-- folder header -->
                <button 
                    onclick={() => {
                        if(!editMode) {
                            chara.chatFolders[i].folded = !folder.folded
                            $ReloadGUIPointer += 1
                        }
                    }}
                    class="flex items-center text-textcolor border-solid border-0 border-darkborderc p-2 cursor-pointer rounded-md"
                    class:bg-red-900={folder.color === 'red'}
                    class:bg-yellow-900={folder.color === 'yellow'}
                    class:bg-green-900={folder.color === 'green'}
                    class:bg-blue-900={folder.color === 'blue'}
                    class:bg-indigo-900={folder.color === 'indigo'}
                    class:bg-purple-900={folder.color === 'purple'}
                    class:bg-pink-900={folder.color === 'pink'}
                >
                    {#if editMode}
                        <TextInput label={language.folderName} bind:value={chara.chatFolders[i].name} className="grow min-w-0" padding={false}/>
                    {:else}
                        <span>{folder.name}</span>
                    {/if}
                    <div class="grow flex justify-end">
                        <div role="button" tabindex="0" aria-label={language.chatShellFolderMenu(folder.name)} onkeydown={(e) => {
                            if(e.target !== e.currentTarget){
                                return
                            }
                            if(e.key === 'Enter' || e.key === ' '){
                                e.preventDefault()
                                e.currentTarget.click()
                            }
                        }} class="text-textcolor2 hover:text-textcolor mr-1 cursor-pointer" onclick={async (e) => {
                            e.stopPropagation()
                            const sel = parseInt(await alertSelect([language.changeFolderColor, language.cancel], undefined, { cancel: '1' }))
                            switch (sel) {
                                case 0:
                                    const colorValue = getFolderColorValue(parseInt(await alertSelect(getFolderColorLabels(), undefined, { cancel: ALERT_SELECT_CANCEL })))
                                    if(colorValue !== undefined){
                                        folder.color = colorValue
                                    }
                                    break
                            }
                        }}>
                            <MenuIcon size={18} aria-hidden="true"/>
                        </div>
                        <div role="button" tabindex="0" aria-label={language.othersUi.editMode} aria-pressed={editMode} onkeydown={(e) => {
                            if(e.target !== e.currentTarget){
                                return
                            }
                            if(e.key === 'Enter' || e.key === ' '){
                                e.preventDefault()
                                e.currentTarget.click()
                            }
                        }} class="text-textcolor2 hover:text-textcolor mr-1 cursor-pointer" onclick={() => {
                            editMode = !editMode
                        }}>
                            <PencilIcon size={18} aria-hidden="true"/>
                        </div>
                        <div role="button" tabindex="0" aria-label={language.chatShellDeleteFolder} onkeydown={(e) => {
                            if(e.target !== e.currentTarget){
                                return
                            }
                            if(e.key === 'Enter' || e.key === ' '){
                                e.preventDefault()
                                e.currentTarget.click()
                            }
                        }} class="text-textcolor2 hover:text-draculared cursor-pointer" onclick={async (e) => {
                            const target = folder
                            e.stopPropagation()
                            const d = await alertConfirm(`${language.removeConfirm}${target.name}`)
                            if (d) {
                                const folders = chara.chatFolders
                                const at = folders ? folders.indexOf(target) : -1
                                if (at === -1) return
                                $ReloadGUIPointer += 1
                                folders.splice(at, 1)
                                chara.chats.forEach(chat => {
                                    if (chat.folderId == target.id) {
                                        chat.folderId = null
                                    }
                                })
                                chara.chatFolders = folders
                            }
                        }}>
                            <TrashIcon size={18} aria-hidden="true"/>
                        </div>
                    </div>
                </button>
                <!-- chats in folder -->
                <div class="risu-chat flex flex-col w-full text-textcolor border-solid border-0 border-darkborderc p-2 cursor-pointer rounded-md {folder.folded ? 'hidden' : ''}">
                    {#if chara.chats.filter(chat => chat.folderId == chara.chatFolders[i].id).length == 0}
                    <span class="no-sort flex justify-center text-textcolor2">{language.sidebarUi.empty}</span>
                    <div></div>
                    {:else}
                    {#each chara.chats.filter(chat => chat.folderId == chara.chatFolders[i].id) as chat}
                    <button data-risu-chat-idx={chara.chats.indexOf(chat)} onclick={() => {
                        if(!editMode){
                            changeChatTo(chara.chats.indexOf(chat))
                        }
                    }} class="risu-chats flex items-center text-textcolor border-solid border-0 border-darkborderc p-2 cursor-pointer rounded-md"class:bg-selected={chara.chats.indexOf(chat) === chara.chatPage}>
                        {#if editMode}
                            <TextInput label={language.chatNameField} bind:value={chat.name} className="grow min-w-0" padding={false}/>
                        {:else}
                            <span>{chat.name}</span>
                            {@render replyMarks(chat)}
                        {/if}
                        <div class="grow flex justify-end">
                            <div role="button" tabindex="0" aria-label={language.chatOptions} onkeydown={(e) => {
                                if(e.target !== e.currentTarget){
                                    return
                                }
                                if(e.key === 'Enter' || e.key === ' '){
                                    e.preventDefault()
                                    e.currentTarget.click()
                                }
                            }} class="text-textcolor2 hover:text-textcolor mr-1 cursor-pointer" onclick={async (e) => {
                                // The row behind the button must not open its chat: the chat may be one that cannot be opened.
                                e.stopPropagation()
                                // The clicked chat is fixed before the dialog: a chat inserted meanwhile must not change which one acts.
                                const target = chat
                                const owner = chara
                                const option = await alertChatOptions()
                                switch(option){
                                    case 0:{
                                        // Another character or a deleted chat must not receive a copy.
                                        if(chara !== owner || !owner.chats.includes(target)){
                                            break
                                        }
                                        const newChat = $state.snapshot(target)
                                        newChat.name = createChatCopyName(newChat.name, 'Copy')
                                        newChat.id = v4()
                                        owner.chats.unshift(newChat)
                                        changeChatTo(0)
                                        owner.chats = owner.chats
                                        break
                                    }
                                    case 1:{
                                        if(target.bindedPersona){
                                            const confirm = await alertConfirm(language.doYouWantToUnbindCurrentPersona)
                                            if(confirm){
                                                target.bindedPersona = ''
                                                alertNormal(language.personaUnbindedSuccess)
                                            }
                                        }
                                        else{
                                            const confirm = await alertConfirm(language.doYouWantToBindCurrentPersona)
                                            if(confirm){
                                                if(!DBState.db.personas[DBState.db.selectedPersona].id){
                                                    DBState.db.personas[DBState.db.selectedPersona].id = v4()
                                                }
                                                target.bindedPersona = DBState.db.personas[DBState.db.selectedPersona].id
                                                console.log(DBState.db.personas[DBState.db.selectedPersona])
                                                alertNormal(language.personaBindedSuccess)
                                            }
                                        }
                                        break
                                    }
                                    case 2:{
                                        // Another character or a deleted chat shows nothing.
                                        if(chara === owner && owner.chats.includes(target) && target.id){
                                            openPlainChat(owner.chaId, target.id)
                                        }
                                        break
                                    }
                                }
                            }}>
                                <MenuIcon size={18} aria-hidden="true"/>
                            </div>
                            <div role="button" tabindex="0" aria-label={language.othersUi.editMode} aria-pressed={editMode} onkeydown={(e) => {
                                if(e.target !== e.currentTarget){
                                    return
                                }
                                if(e.key === 'Enter' || e.key === ' '){
                                    e.preventDefault()
                                    e.currentTarget.click()
                                }
                            }} class="text-textcolor2 hover:text-textcolor mr-1 cursor-pointer" onclick={() => {
                                editMode = !editMode
                            }}>
                                <PencilIcon size={18} aria-hidden="true"/>
                            </div>
                            <div role="button" tabindex="0" aria-label={language.chatShellExportChat} onkeydown={(e) => {
                                if(e.target !== e.currentTarget){
                                    return
                                }
                                if(e.key === 'Enter' || e.key === ' '){
                                    e.preventDefault()
                                    e.currentTarget.click()
                                }
                            }} class="text-textcolor2 hover:text-textcolor mr-1 cursor-pointer" onclick={async (e) => {
                                e.stopPropagation()
                                exportChat(chat)
                            }}>
                                <DownloadIcon size={18} aria-hidden="true"/>
                            </div>
                            <div role="button" tabindex="0" aria-label={language.chatShellDeleteChat} onkeydown={(e) => {
                                if(e.target !== e.currentTarget){
                                    return
                                }
                                if(e.key === 'Enter' || e.key === ' '){
                                    e.preventDefault()
                                    e.currentTarget.click()
                                }
                            }} class="text-textcolor2 hover:text-draculared cursor-pointer" onclick={async (e) => {
                                e.stopPropagation()
                                if(await removeChatConfirmed(chara, chat)){
                                    $ReloadGUIPointer += 1
                                }
                            }}>
                                <TrashIcon size={18} aria-hidden="true"/>
                            </div>
                        </div>
                    </button>
                    {/each}
                    {/if}
                </div>
            </div>
            {/each}
        </div>
        <!-- chat without folder div -->
        <div class="risu-chat flex flex-col">
            {#each chara.chats as chat, i}
            {#if chat.folderId == null}
            <button data-risu-chat-idx={i} onclick={() => {
                if(!editMode){
                    changeChatTo(i)
                }
            }}
            class="flex items-center text-textcolor border-solid border-0 border-darkborderc p-2 cursor-pointer rounded-md"
            class:bg-selected={i === chara.chatPage}>
                {#if editMode}
                    <TextInput label={language.chatNameField} bind:value={chara.chats[i].name} className="grow min-w-0" padding={false}/>
                {:else}
                    <span>{chat.name}</span>
                    {@render replyMarks(chat)}
                {/if}
                <div class="grow flex justify-end">
                    <div role="button" tabindex="0" aria-label={language.chatOptions} onkeydown={(e) => {
                        if(e.target !== e.currentTarget){
                            return
                        }
                        if(e.key === 'Enter' || e.key === ' '){
                            e.preventDefault()
                            e.currentTarget.click()
                        }
                    }} class="text-textcolor2 hover:text-textcolor mr-1 cursor-pointer" onclick={async (e) => {
                        // The row behind the button must not open its chat: the chat may be one that cannot be opened.
                        e.stopPropagation()
                        // The clicked chat is fixed before the dialog: a chat inserted meanwhile must not change which one acts.
                        const target = chat
                        const owner = chara
                        const option = await alertChatOptions()
                        switch(option){
                            case 0:{
                                // Another character or a deleted chat must not receive a copy.
                                if(chara !== owner || !owner.chats.includes(target)){
                                    break
                                }
                                const newChat = $state.snapshot(target)
                                newChat.name = createChatCopyName(newChat.name, 'Copy')
                                newChat.id = v4()
                                owner.chats.unshift(newChat)
                                changeChatTo(0)
                                owner.chats = owner.chats
                                break
                            }
                            case 1:{
                                const chat = target
                                if(chat.bindedPersona){
                                    const confirm = await alertConfirm(language.doYouWantToUnbindCurrentPersona)
                                    if(confirm){
                                        chat.bindedPersona = ''
                                        alertNormal(language.personaUnbindedSuccess)
                                    }
                                }
                                else{
                                    const confirm = await alertConfirm(language.doYouWantToBindCurrentPersona)
                                    if(confirm){
                                        if(!DBState.db.personas[DBState.db.selectedPersona].id){
                                            DBState.db.personas[DBState.db.selectedPersona].id = v4()
                                        }
                                        chat.bindedPersona = DBState.db.personas[DBState.db.selectedPersona].id
                                        console.log(DBState.db.personas[DBState.db.selectedPersona])
                                        alertNormal(language.personaBindedSuccess)
                                    }
                                }
                                break
                            }
                            case 2:{
                                // Another character or a deleted chat shows nothing.
                                if(chara === owner && owner.chats.includes(target) && target.id){
                                    openPlainChat(owner.chaId, target.id)
                                }
                                break
                            }
                        }
                    }}>
                        <MenuIcon size={18} aria-hidden="true"/>
                    </div>
                    <div role="button" tabindex="0" aria-label={language.othersUi.editMode} aria-pressed={editMode} onkeydown={(e) => {
                        if(e.target !== e.currentTarget){
                            return
                        }
                        if(e.key === 'Enter' || e.key === ' '){
                            e.preventDefault()
                            e.currentTarget.click()
                        }
                    }} class="text-textcolor2 hover:text-textcolor mr-1 cursor-pointer" onclick={() => {
                        editMode = !editMode
                    }}>
                        <PencilIcon size={18} aria-hidden="true"/>
                    </div>
                    <div role="button" tabindex="0" aria-label={language.chatShellExportChat} onkeydown={(e) => {
                        if(e.target !== e.currentTarget){
                            return
                        }
                        if(e.key === 'Enter' || e.key === ' '){
                            e.preventDefault()
                            e.currentTarget.click()
                        }
                    }} class="text-textcolor2 hover:text-textcolor mr-1 cursor-pointer" onclick={async (e) => {
                        e.stopPropagation()
                        exportChat(chat)
                    }}>
                        <DownloadIcon size={18} aria-hidden="true"/>
                    </div>
                    <div role="button" tabindex="0" aria-label={language.chatShellDeleteChat} onkeydown={(e) => {
                        if(e.target !== e.currentTarget){
                            return
                        }
                        if(e.key === 'Enter' || e.key === ' '){
                            e.preventDefault()
                            e.currentTarget.click()
                        }
                    }} class="text-textcolor2 hover:text-draculared cursor-pointer" onclick={async (e) => {
                        e.stopPropagation()
                        if(await removeChatConfirmed(chara, chat)){
                            $ReloadGUIPointer += 1
                        }
                    }}>
                        <TrashIcon size={18} aria-hidden="true"/>
                    </div>
                </div>
            </button>
            {/if}
            {/each}
        </div>
    </div>
    {/key}

    <div class="border-t border-selected mt-2">
        <div class="flex mt-2 ml-2 items-center">
            <button class="text-textcolor2 hover:text-textcolor mr-2 cursor-pointer" aria-label={language.chatShellExportAllChats} onclick={() => {
                exportAllChats()
            }}>
                <DownloadIcon size={18} aria-hidden="true"/>
            </button>
            <button class="text-textcolor2 hover:text-textcolor mr-2 cursor-pointer" aria-label={language.chatShellImportChat} onclick={() => {
                importChat()
            }}>
                <HardDriveUploadIcon size={18} aria-hidden="true"/>
            </button>
            <button class="text-textcolor2 hover:text-textcolor mr-2 cursor-pointer" aria-label={language.othersUi.editMode} aria-pressed={editMode} onclick={() => {
                editMode = !editMode
            }}>
                <PencilIcon size={18} aria-hidden="true"/>
            </button>
            <button class="text-textcolor2 hover:text-textcolor mr-2 cursor-pointer" aria-label={language.chatShellBranches} onclick={() => {
                alertStore.set({
                  type: "branches",
                  msg: ""
                })
            }}>
                <SplitIcon size={18} aria-hidden="true"/>
            </button>
            <button class="text-textcolor2 hover:text-textcolor mr-2 cursor-pointer" aria-label={language.bookmarks} onclick={() => {
                $bookmarkListOpen = true;
            }}>
                <BookmarkCheckIcon size={18} aria-hidden="true"/>
            </button>
            <button class="ml-auto text-textcolor2 hover:text-textcolor mr-2 cursor-pointer" aria-label={language.chatShellNewFolder} onclick={() => {
                if (!chara.chatFolders) {
                    chara.chatFolders = []
                }
                const folders = chara.chatFolders
                const length = chara.chatFolders.length
                folders.unshift({
                    id: v4(),
                    name: `New Folder ${length + 1}`,
                    folded: false,
                })
                chara.chatFolders = folders
                $ReloadGUIPointer += 1
            }}>
                <FolderPlusIcon size={18} aria-hidden="true"/>
            </button>
        </div>

        {#if DBState.db.characters[$selectedCharID]?.chaId !== '§playground'}            
            <Toggles bind:chara={chara} />
        {/if}
    </div>
    {#if chara.type === 'group'}
    <div class="flex mt-2 items-center">
        <!-- Function binding: binding an absent flag directly makes Svelte write `false` into the group on mount. -->
        <CheckInput bind:check={() => (chara as groupChat).orderByOrder ?? false, (v) => (chara as groupChat).orderByOrder = v} name={language.orderByOrder}/>
    </div>
    {/if}
</div>