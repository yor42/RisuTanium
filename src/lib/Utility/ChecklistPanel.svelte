<script lang="ts">
    import { language } from 'src/lang'
    import { fillLang } from 'src/lang/fill'
    import { shownChecklist, type ChecklistState, type ChecklistStatus } from 'src/ts/process/utility/conversations/checklist'

    let { checklist }: { checklist: ChecklistState } = $props()

    // Text is bounded and sanitised by `shownChecklist`; bidi controls are kept and isolated by the <bdi> around each item.
    const shown = $derived(shownChecklist(checklist, { escape: false }))
    const doneCount = $derived(checklist.items.filter((item) => item.status === 'done').length)
    const firstInProgress = $derived(shown.items.find((item) => item.status === 'in_progress')?.n)

    function statusWord(status: ChecklistStatus): string {
        switch (status) {
            case 'todo': return language.utility.checklist.status.todo
            case 'in_progress': return language.utility.checklist.status.inProgress
            case 'done': return language.utility.checklist.status.done
            case 'skipped': return language.utility.checklist.status.skipped
        }
    }
</script>

{#if checklist.unreadable === true}
    <p class="rounded-md border border-darkborderc bg-darkbg px-3 py-2 text-sm text-textcolor2" data-testid="utility-checklist-unreadable">{language.utility.checklist.unreadable}</p>
{:else if checklist.items.length > 0}
    <section class="rounded-md border border-darkborderc bg-darkbg px-3 py-2 text-sm" aria-labelledby="utility-checklist-title" data-testid="utility-checklist">
        <div class="flex flex-wrap items-baseline justify-between gap-2">
            <h3 id="utility-checklist-title" class="font-bold text-textcolor">{language.utility.checklist.title}</h3>
            <span class="text-textcolor2" data-testid="utility-checklist-progress">{fillLang(language.utility.checklist.progress, { done: String(doneCount), total: String(checklist.items.length) })}</span>
        </div>
        <ol class="mt-1 flex flex-col gap-1">
            {#each shown.items as item (item.n)}
                <li class={item.status === 'done' || item.status === 'skipped' ? 'text-textcolor2' : 'text-textcolor'} aria-current={item.n === firstInProgress ? 'step' : undefined} data-testid="utility-checklist-item">
                    <span class="font-bold" data-testid="utility-checklist-status">{statusWord(item.status)}</span>{#if item.text !== ''}: <bdi class="break-words" data-testid="utility-checklist-text">{item.text}</bdi>{/if}
                </li>
            {/each}
        </ol>
        {#if shown.hidden > 0}
            <p class="mt-1 text-textcolor2" data-testid="utility-checklist-more">{fillLang(language.utility.checklist.more, { count: String(shown.hidden) })}</p>
        {/if}
    </section>
{/if}
