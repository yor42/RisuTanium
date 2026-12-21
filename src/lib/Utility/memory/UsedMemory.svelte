<script lang="ts">
    import { tick } from 'svelte'
    import { language } from '../../../lang'
    import { escapeBidiControls } from '../../../ts/process/mcp/bidiEscape'
    import type { UsedMemoryMember } from '../../../ts/process/utility/conversations/usedMemory'
    import type { Place } from '../../../ts/process/utility/memory/memorySources'
    import { resolveUsedMemory, type UsedRow } from '../../../ts/process/utility/memory/usedMemoryView'
    import { formatWhen } from '../formatWhen'
    import { forgetRecalled } from './memoryActions'
    import { memoryNoticeText } from './memoryNotice'

    /**
     * The footer of a reply that used memory: a toggle counting the stored items and, while open, one row per item resolved
     * against the live data. Rows are resolved only while open, so a closed footer reads nothing. A row never shows the recalled
     * text. Only a row still in memory offers "Forget this", which acts at once and shows a refusal under the list.
     */
    interface Props {
        member: UsedMemoryMember
        askingText: string
        place: Place
    }

    let { member, askingText, place }: Props = $props()

    const uid = $props.id()
    const text = $derived(language.utility.memory)

    let open = $state(false)
    let notice = $state('')
    // A successful forget writes the store behind the rows; this makes the rows read it again whether or not the store is reactive.
    let revision = $state(0)
    let root = $state<HTMLElement>()
    let toggle = $state<HTMLButtonElement>()

    const rows = $derived.by((): UsedRow[] => {
        void revision
        return open ? resolveUsedMemory(member, askingText, place) : []
    })

    function originText(row: UsedRow): string {
        const origin = row.origin
        if (origin === null) return ''
        if (origin.kind === 'note') return text.usedNote
        const title = origin.title === '' ? language.utility.history.untitled : escapeBidiControls(origin.title)
        return origin.role === 'user' ? text.usedMessage(title, formatWhen(origin.at)) : text.usedReply(title, formatWhen(origin.at))
    }

    function buttonOf(index: number): HTMLElement | undefined {
        return Array.from(root?.querySelectorAll<HTMLElement>('[data-used-index]') ?? []).find((candidate) => candidate.getAttribute('data-used-index') === String(index))
    }

    async function forget(row: UsedRow, index: number): Promise<void> {
        notice = ''
        const result = forgetRecalled(member.owner, row.item)
        if (result.ok === false) {
            notice = memoryNoticeText({ key: result.key, ...(result.params === undefined ? {} : { params: result.params }) })
            return
        }
        const next = rows.findIndex((candidate, at) => at > index && candidate.status === 'in')
        revision += 1
        await tick()
        const target = next === -1 ? undefined : buttonOf(next)
        if (target !== undefined) target.focus()
        else toggle?.focus()
    }
</script>

{#if member.items.length > 0}
    <div bind:this={root} class="mt-2 flex flex-col gap-2" data-testid="used-memory">
        <button
            type="button"
            bind:this={toggle}
            class="risu-focus-ring min-h-11 w-full rounded-md border border-darkborderc px-3 text-left text-textcolor2"
            aria-expanded={open}
            aria-controls="{uid}-list"
            data-testid="used-memory-toggle"
            onclick={() => { open = !open; notice = '' }}
        >{text.usedCount(member.items.length)}</button>
        {#if open}
            <ul id="{uid}-list" class="flex flex-col gap-2" data-testid="used-memory-list">
                {#each rows as row, index (index)}
                    <li class="flex flex-col gap-1 rounded-md border border-darkborderc bg-darkbg p-3" data-testid="used-memory-row" data-status={row.status}>
                        {#if row.status === 'gone'}
                            <span class="text-textcolor2" data-testid="used-memory-gone">{text.usedGone}</span>
                        {:else}
                            <span class="[overflow-wrap:anywhere]" data-testid="used-memory-origin">{originText(row)}</span>
                            {#if row.status === 'left-out'}
                                <span class="text-sm text-textcolor2" data-testid="used-memory-status">{text.excludedHeading}</span>
                            {:else if row.status === 'off'}
                                <span class="text-sm text-textcolor2" data-testid="used-memory-status">{text.noteOff}</span>
                            {/if}
                            {#if row.words.length > 0}
                                <span class="text-sm text-textcolor2 [overflow-wrap:anywhere]" data-testid="used-memory-words">{text.usedMatched(row.words.join(', '))}</span>
                            {/if}
                        {/if}
                        {#if row.status === 'in'}
                            <div>
                                <button
                                    type="button"
                                    class="risu-focus-ring min-h-11 rounded-md border border-darkborderc px-3 text-textcolor"
                                    aria-label="{text.usedForget}: {originText(row)}"
                                    data-used-index={index}
                                    data-testid="used-memory-forget"
                                    onclick={() => forget(row, index)}
                                >{text.usedForget}</button>
                            </div>
                        {/if}
                    </li>
                {/each}
            </ul>
            <p role="status" aria-live="polite" class="text-sm text-draculared" data-testid="used-memory-notice">{notice}</p>
        {/if}
    </div>
{/if}
