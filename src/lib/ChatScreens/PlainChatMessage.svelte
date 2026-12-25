<script lang="ts">
    import { onDestroy } from 'svelte'
    import { language } from '../../lang'
    import { persistTargetOf } from '../../ts/chatDraftsModel'
    import { chatWindowKey } from '../../ts/chatWindowPolicy'
    import type { MessageIdentity } from '../../ts/draftContents'
    import { writeLiveChat } from '../../ts/liveCharacterWrite'
    import { nativeReplyRunsIn } from '../../ts/nativeReply/runningReplies.svelte'
    import { isComposerBusyIn } from '../../ts/process/composerActions.svelte'
    import { requestRemove } from '../../ts/process/messageActions.svelte'
    import { createMessageEditorController } from '../../ts/process/messageEditorController.svelte'
    import type { character, Chat, groupChat, Message } from '../../ts/storage/database.svelte'
    import MessageEditor from '../ChatShell/MessageEditor.svelte'

    interface Props {
        owner: character | groupChat
        chat: Chat
        message: Message
        index: number
        name: string
        busy: boolean
        onCopy: (text: string) => void
    }

    let { owner, chat, message, index, name, busy, onCopy }: Props = $props()

    let destroyed = false

    // The draft is filed under the identity the chat screens use, so an edit left here is offered there and back.
    function currentMessageIdentity(): MessageIdentity {
        const identity: MessageIdentity = { kind: 'msg', chatKey: chatWindowKey(owner.chaId, chat), chatId: message.chatId, index }
        const persist = persistTargetOf(owner.chaId, chat.id)
        if (persist !== undefined) {
            identity.persist = persist
        }
        return identity
    }

    // This character is not the selected one, so the edit finds the message again and marks its owner itself.
    function commitMessage(text: string): boolean {
        const chatId = chat.id
        if (chatId) {
            const key = { chaId: owner.chaId, chatId }
            if (isComposerBusyIn(key) || nativeReplyRunsIn(key)) {
                return false
            }
        }
        const messageId = message.chatId
        return writeLiveChat(owner.chaId, chat, (live) => {
            let target = live.message.includes(message) ? message : undefined
            if (!target && messageId) {
                const same = live.message.filter((item) => item.chatId === messageId)
                target = same.length === 1 ? same[0] : undefined
            }
            if (!target) {
                return false
            }
            target.data = text
            delete target.interrupted
        })
    }

    const editor = createMessageEditorController({
        getMessage: () => message.data,
        setMessage: () => {},
        getIdx: () => index,
        currentMessageIdentity,
        getTranslationCacheKey: async () => null,
        translationOpenToken: () => ({ identity: '', row: undefined, data: undefined, closeEpoch: 0 }),
        translationOpenCurrent: () => false,
        isDestroyed: () => destroyed,
        onTranslationCacheWritten: () => {},
        commitMessage,
    })

    onDestroy(() => {
        destroyed = true
        editor.dispose()
    })
</script>

<article data-part="plain-chat-message" class="flex flex-col gap-1 p-3 border-b border-darkborderc">
    <h2 class="text-sm font-semibold text-textcolor2 wrap-break-word">{name}</h2>
    {#if editor.editMode}
        <MessageEditor {editor} />
    {:else}
        <div data-part="plain-chat-text" class="whitespace-pre-wrap wrap-break-word">{message.data}</div>
        <div class="flex justify-end gap-2">
            <button type="button" class="min-h-11 px-3 rounded-md text-textcolor2 hover:text-textcolor hover:bg-selected transition-colors" onclick={() => onCopy(message.data)}>{language.settingsShellHkActions.copy}</button>
            <button type="button" class="min-h-11 px-3 rounded-md text-textcolor2 hover:text-textcolor hover:bg-selected transition-colors disabled:opacity-50" disabled={busy} onclick={editor.startOriginalEdit}>{language.settingsShellHkActions.edit}</button>
            <button type="button" class="min-h-11 px-3 rounded-md text-textcolor2 hover:text-draculared hover:bg-selected transition-colors disabled:opacity-50" disabled={busy} onclick={() => { void requestRemove(owner, chat, message) }}>{language.settingsShellHkActions.remove}</button>
        </div>
    {/if}
</article>
