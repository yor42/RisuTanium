<script lang="ts">
    import { language } from 'src/lang'
    import { splitSentences } from 'src/ts/iris/irisDialogue'
    import { assistantLabel, findAssistant, resolveAssistantImage } from 'src/ts/process/utility/assistants/assistantModel'
    import { assistantRunStatus } from 'src/ts/process/utility/assistants/assistantStatus'
    import { isUtilityConversationSaved, subscribeFinalReplies, utilityConversation } from 'src/ts/process/utility/utilityConversation.svelte'
    import { assistantStatusLabel } from 'src/ts/manager/assistantImageText'
    import AssistantImage from '../Utility/AssistantImage.svelte'
    import IrisTurnCards from '../Utility/IrisTurnCards.svelte'
    import ReminderCard from '../Utility/ReminderCard.svelte'
    import ReplyLine from '../Utility/ReplyLine.svelte'
    import { attachSideChatEmotion, sideChatEmotionFor } from './sideChatEmotion.svelte'

    /**
     * The novel view of the side chat: the assistant's status image over the stage and the latest reply in a text box,
     * one sentence at a time. The image comes from the assistant's status (thinking, done, ...). With an emotion method
     * on, a reply that finishes while this view is mounted is also classified, and its emotion image replaces the done
     * one. Reply text is shown by interpolation only.
     */
    const SPRITE_SIZE = 320

    const assistantId = $derived(utilityConversation.assistantId)
    const assistant = $derived(assistantId === null ? undefined : findAssistant(assistantId))
    const runStatus = $derived(assistantRunStatus(utilityConversation))
    const assistantName = $derived(assistant === undefined ? language.utility.titleHybrid : assistantLabel(assistant))
    const saved = $derived(isUtilityConversationSaved())
    const running = $derived(utilityConversation.runId !== null)
    // The waiting line shows only while a send is preparing or running.
    const waiting = $derived(running || utilityConversation.preparing)

    const latestIndex = $derived.by(() => {
        const turns = utilityConversation.turns
        for (let index = turns.length - 1; index >= 0; index--) {
            if (turns[index].role === 'assistant') {
                return index
            }
        }
        return -1
    })
    const latest = $derived(latestIndex === -1 ? undefined : utilityConversation.turns[latestIndex])
    const latestId = $derived(latestIndex === -1 ? '' : (utilityConversation.turnMeta[latestIndex]?.id ?? ''))
    const streaming = $derived(latest?.state === 'streaming')
    const emotion = $derived(runStatus === 'done' ? sideChatEmotionFor(utilityConversation.conversationId, latestId, assistant) : null)
    const spriteKey = $derived.by(() => {
        if (assistant === undefined) {
            return null
        }
        return (emotion === null ? undefined : assistant.states?.get(emotion)) ?? resolveAssistantImage(assistant, runStatus)
    })
    $effect(() => attachSideChatEmotion(subscribeFinalReplies))
    // A streaming reply shows live and whole; a settled one is paged by sentence.
    const sentences = $derived(latest === undefined || streaming ? [] : splitSentences(latest.content))

    let spriteAvailable = $state(true)
    let pagedFor = $state('')
    let page = $state(0)
    // A different reply starts again at its first sentence.
    $effect(() => {
        const identity = `${utilityConversation.conversationId}:${latestId}:${latestIndex}`
        if (identity !== pagedFor) {
            pagedFor = identity
            page = 0
        }
    })

    const lastPage = $derived(Math.max(0, sentences.length - 1))
    const hasMore = $derived(page < lastPage)
    const line = $derived(streaming ? (latest?.content ?? '') : (sentences[Math.min(page, lastPage)] ?? ''))

    function next(): void {
        if (hasMore) {
            page += 1
        }
    }
</script>

<div class="relative flex min-h-0 grow flex-col bg-bgcolor" data-part="side-chat-novel" data-testid="side-chat-novel">
    <div class="pointer-events-none flex min-h-0 grow items-end justify-center overflow-hidden px-3 pt-3" data-part="side-chat-novel-sprite" data-testid="side-chat-novel-sprite" class:hidden={spriteKey === null || !spriteAvailable}>
        {#if spriteKey !== null}
            <AssistantImage imageKey={spriteKey} mode="live" tier={1} fade size={SPRITE_SIZE} alt={emotion ?? assistantStatusLabel(runStatus)} bind:available={spriteAvailable} />
        {/if}
    </div>
    <div class="flex shrink-0 flex-col gap-2 px-3 pb-3 pt-2">
        {#if latestId !== '' && !streaming && saved}
            <div class="max-h-40 overflow-y-auto" data-testid="side-chat-novel-cards">
                <ReminderCard conversationId={utilityConversation.conversationId} turnId={latestId} refreshKey={utilityConversation.runId ?? ''} />
                <IrisTurnCards conversationId={utilityConversation.conversationId} turnId={latestId} refreshKey={utilityConversation.runId ?? ''} running={running} />
            </div>
        {/if}
        <div class="self-start rounded-t-md border border-b-0 border-borderc bg-darkbg px-3 py-1 text-lg font-bold text-textcolor" data-testid="side-chat-novel-name">{assistantName}</div>
        <button
            type="button"
            class="min-h-28 w-full whitespace-pre-wrap break-words rounded-md rounded-tl-none border border-borderc bg-darkbg p-3 text-left text-textcolor risu-focus-ring disabled:cursor-default"
            disabled={!hasMore}
            data-part="side-chat-novel-text"
            data-testid="side-chat-novel-text"
            onclick={next}
        >
            {#if latest === undefined || (streaming && latest.content === '')}
                {#if waiting}
                    <span class="text-textcolor2">{language.utility.waiting}</span>
                {/if}
            {:else if latest.state === 'failed'}
                <span class="text-draculared">{language.utility.failedPrefix} {latest.error}</span>
            {:else}
                <span data-testid="side-chat-novel-line">{line}</span>
                <ReplyLine turn={latest} activity={utilityConversation.activity} />
                {#if latest.state === 'stopped'}
                    <span class="mt-1 block text-sm text-textcolor2">{language.utility.stopped}</span>
                {/if}
            {/if}
            {#if hasMore}
                <span class="mt-2 block text-right text-sm text-textcolor2" data-testid="side-chat-novel-next">{language.utility.sideChatNextLine}</span>
            {/if}
        </button>
    </div>
</div>
