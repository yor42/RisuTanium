<script lang="ts">
    import { tick } from 'svelte'
    import { language } from '../../../lang'
    import { escapeBidiControls } from '../../../ts/process/mcp/bidiEscape'
    import { unsuppressSource } from '../../../ts/process/utility/assistants/memoryStore'
    import { readableConversations } from '../../../ts/process/utility/conversations/conversationStore'
    import { formatWhen } from '../formatWhen'
    import { readView } from './assistantMemoryView'
    import { memoryNoticeText } from './memoryNotice'
    import { refusalKey } from './memoryRefusalKey'

    /**
     * The messages this assistant's memory was told to leave out, each with a way to use it again. Nothing is shown while there is
     * none. A message is named by its chat's title, or as a deleted chat when the chat is gone.
     */
    interface Props {
        assistantId: string
        /** Called when the last row went away and focus has nowhere to go inside this list. */
        onfocusfallback?: () => void
    }

    let { assistantId, onfocusfallback }: Props = $props()

    const uid = $props.id()
    const text = $derived(language.utility.memory)
    const view = $derived(readView(assistantId))
    const conversations = $derived(readableConversations())
    // Newest first, like the notes.
    const rows = $derived([...view.suppressions].reverse().flatMap((entry) => (entry.record === null ? [] : [entry.record])))

    let notice = $state('')
    let root = $state<HTMLElement>()

    const keyOf = (conversationId: string, rawHash: string): string => JSON.stringify([conversationId, rawHash])

    function titleOf(conversationId: string): string | null {
        const found = conversations.find((conversation) => conversation.id === conversationId)
        if (found === undefined) return null
        return typeof found.record.title === 'string' && found.record.title !== '' ? found.record.title : language.utility.history.untitled
    }

    function show(next: string): void {
        if (next !== '' && next === notice) {
            notice = ''
            requestAnimationFrame(() => { notice = next })
            return
        }
        notice = next
    }

    function refusalText(reason: Parameters<typeof refusalKey>[1]): string {
        try {
            const result = refusalKey('use-again', reason, { assistantId })
            return result === null ? '' : memoryNoticeText(result)
        }
        catch (error) {
            console.error('AssistantExcluded: building the refusal notice failed', error)
            return text.refusal.failed
        }
    }

    function buttonOf(key: string): HTMLElement | undefined {
        return Array.from(root?.querySelectorAll<HTMLElement>('[data-excluded-key]') ?? []).find((candidate) => candidate.getAttribute('data-excluded-key') === key)
    }

    async function useAgain(conversationId: string, rawHash: string): Promise<void> {
        show('')
        const at = rows.findIndex((row) => row.conversationId === conversationId && row.rawHash === rawHash)
        const next = rows[at + 1]
        try {
            const written = unsuppressSource(assistantId, conversationId, rawHash)
            if (written.ok === false) {
                show(refusalText(written.reason))
                return
            }
        }
        catch (error) {
            console.error('AssistantExcluded: using a message again failed', error)
            show(text.refusal.failed)
            return
        }
        await tick()
        const target = next === undefined ? undefined : buttonOf(keyOf(next.conversationId, next.rawHash))
        if (target !== undefined) target.focus()
        else onfocusfallback?.()
    }
</script>

{#if rows.length > 0}
    <section bind:this={root} class="flex flex-col gap-2 border-t border-darkborderc pt-4" aria-labelledby="{uid}-heading" data-testid="manager-memory-excluded" data-part="manager-memory-excluded">
        <h3 id="{uid}-heading" class="text-lg font-bold [overflow-wrap:anywhere]">{text.excludedHeading}</h3>
        <ul class="flex flex-col gap-2">
            {#each rows as row, index (keyOf(row.conversationId, row.rawHash))}
                {@const title = titleOf(row.conversationId)}
                {@const key = keyOf(row.conversationId, row.rawHash)}
                <li class="flex flex-col gap-1 rounded-md border border-darkborderc bg-darkbg p-3" data-testid="manager-memory-excluded-row">
                    <span id="{uid}-t-{index}" class="[overflow-wrap:anywhere]">{title === null ? text.excludedRowGone : text.excludedRow(escapeBidiControls(title))}</span>
                    <span class="text-sm text-textcolor2">{formatWhen(row.at)}</span>
                    <div>
                        <button
                            type="button"
                            class="risu-focus-ring min-h-11 rounded-md border border-darkborderc px-3 text-textcolor"
                            aria-labelledby="{uid}-b-{index} {uid}-t-{index}"
                            id="{uid}-b-{index}"
                            data-excluded-key={key}
                            data-testid="manager-memory-excluded-undo"
                            onclick={() => useAgain(row.conversationId, row.rawHash)}
                        >{text.excludedUndo}</button>
                    </div>
                </li>
            {/each}
        </ul>
        <p role="status" aria-live="polite" class="text-sm text-draculared" data-part="manager-memory-notice" data-testid="manager-memory-excluded-notice">{notice}</p>
    </section>
{/if}
