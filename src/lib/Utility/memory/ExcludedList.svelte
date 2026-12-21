<script lang="ts" module>
    import type { LeftOutRow } from '../../../ts/process/utility/memory/memorySources'

    /** One row of a left-out list: the stored entry it undoes and the text it is shown by. */
    export interface ExcludedRow extends LeftOutRow {
        label: string
    }
</script>

<script lang="ts">
    import { tick } from 'svelte'
    import { language } from '../../../lang'
    import { restoreChatMessage, unsuppressSource } from '../../../ts/process/utility/assistants/memoryStore'
    import { formatWhen } from '../formatWhen'
    import { memoryNoticeText } from './memoryNotice'
    import { refusalKey } from './memoryRefusalKey'

    /**
     * The rows of a list of messages left out of memory, each with a way to use it again. Nothing is shown while there are no
     * rows. A row undoes through the writer of the array that holds it: `unsuppressSource` for an assistant's own entry
     * (`assistantId` names it), `restoreChatMessage` for a chat's entry. `testid` is the prefix of the test ids; the theme part
     * is the literal `manager-memory-excluded`, which the manager part census requires.
     */
    interface Props {
        rows: readonly ExcludedRow[]
        heading: string
        testid: string
        /** The assistant of the `suppressed` rows; a list with none holds only chat entries. */
        assistantId?: string
        /** Called when the last row went away and focus has nowhere to go inside this list. */
        onfocusfallback?: () => void
    }

    let { rows, heading, testid, assistantId, onfocusfallback }: Props = $props()

    const uid = $props.id()
    const text = $derived(language.utility.memory)

    let notice = $state('')
    let root = $state<HTMLElement>()

    const keyOf = (row: ExcludedRow): string => JSON.stringify([row.array, row.conversationId, row.rawHash])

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
            const result = refusalKey('use-again', reason, assistantId === undefined ? {} : { assistantId })
            return result === null ? '' : memoryNoticeText(result)
        }
        catch (error) {
            console.error('ExcludedList: building the refusal notice failed', error)
            return text.refusal.failed
        }
    }

    function buttonOf(key: string): HTMLElement | undefined {
        return Array.from(root?.querySelectorAll<HTMLElement>('[data-excluded-key]') ?? []).find((candidate) => candidate.getAttribute('data-excluded-key') === key)
    }

    async function useAgain(row: ExcludedRow): Promise<void> {
        show('')
        const at = rows.findIndex((candidate) => keyOf(candidate) === keyOf(row))
        const next = rows[at + 1]
        try {
            const written = row.array === 'suppressed' && assistantId !== undefined
                ? unsuppressSource(assistantId, row.conversationId, row.rawHash)
                : restoreChatMessage(row.conversationId, row.rawHash)
            if (written.ok === false) {
                show(refusalText(written.reason))
                return
            }
        }
        catch (error) {
            console.error('ExcludedList: using a message again failed', error)
            show(text.refusal.failed)
            return
        }
        await tick()
        const target = next === undefined ? undefined : buttonOf(keyOf(next))
        if (target !== undefined) target.focus()
        else onfocusfallback?.()
    }
</script>

{#if rows.length > 0}
    <section bind:this={root} class="flex flex-col gap-2 border-t border-darkborderc pt-4" aria-labelledby="{uid}-heading" data-testid={testid} data-part="manager-memory-excluded">
        <h3 id="{uid}-heading" class="text-lg font-bold [overflow-wrap:anywhere]">{heading}</h3>
        <ul class="flex flex-col gap-2">
            {#each rows as row, index (keyOf(row))}
                {@const key = keyOf(row)}
                <li class="flex flex-col gap-1 rounded-md border border-darkborderc bg-darkbg p-3" data-testid="{testid}-row">
                    <span id="{uid}-t-{index}" class="[overflow-wrap:anywhere]">{row.label}</span>
                    <span class="text-sm text-textcolor2">{formatWhen(row.at)}</span>
                    <div>
                        <button
                            type="button"
                            class="risu-focus-ring min-h-11 rounded-md border border-darkborderc px-3 text-textcolor"
                            aria-labelledby="{uid}-b-{index} {uid}-t-{index}"
                            id="{uid}-b-{index}"
                            data-excluded-key={key}
                            data-testid="{testid}-undo"
                            onclick={() => useAgain(row)}
                        >{text.excludedUndo}</button>
                    </div>
                </li>
            {/each}
        </ul>
        <p role="status" aria-live="polite" class="text-sm text-draculared" data-part="manager-memory-notice" data-testid="{testid}-notice">{notice}</p>
    </section>
{/if}
