<script lang="ts">
    import { onMount, tick, untrack } from 'svelte'
    import { SvelteSet } from 'svelte/reactivity'
    import { language } from '../../../lang'
    import type { AssistantNav } from '../../../ts/manager/assistantNav.svelte'
    import { escapeBidiControls } from '../../../ts/process/mcp/bidiEscape'
    import type { MemoryNoteView } from '../../../ts/process/utility/assistants/memoryModel'
    import { createNote, editNote, setNoteDisabled } from '../../../ts/process/utility/assistants/memoryStore'
    import { readableConversations } from '../../../ts/process/utility/conversations/conversationStore'
    import { conversationTitle } from '../../../ts/process/utility/conversations/conversationTitle'
    import { formatWhen } from '../formatWhen'
    import { NOTES_PAGE, capHit, filterNotes, nextPageCount, pageOf, readView, type NoteFilter } from './assistantMemoryView'
    import AssistantExcluded from './AssistantExcluded.svelte'
    import AssistantNoteEditor from './AssistantNoteEditor.svelte'
    import { deleteAllNotes, deleteNote, type ConfirmDef } from './memoryActions'
    import { memoryNoticeText } from './memoryNotice'
    import { refusalKey, type RefusalContext, type RefusalOperation, type RefusalReason } from './memoryRefusalKey'

    /**
     * The notes of one assistant: search, filter, add, edit, turn off or on, delete, delete all, and the messages left out. It is
     * usable while memory is off and while the stored answer is unreadable; an inert container shows only the explanation. The
     * open editor and its drafts live on `nav`, so this component keeps no state that a switch of tab would lose.
     */
    interface Props {
        nav: AssistantNav
        assistantId: string
        assistantLabel: string
    }

    let { nav, assistantId, assistantLabel }: Props = $props()

    interface NoteRow {
        id: string
        text: string
        author: 'user' | 'assistant'
        edited: number | null
        disabled: boolean
        conversationId: string | null
    }

    const uid = $props.id()
    const text = $derived(language.utility.memory)
    const view = $derived(readView(assistantId))
    const inert = $derived(view.container === 'inert')
    const conversations = $derived(readableConversations())

    let query = $state('')
    let filter = $state<NoteFilter>('all')
    let shown = $state(NOTES_PAGE)
    let notice = $state('')
    let noticeKind = $state<'refusal' | 'success'>('refusal')
    let root = $state<HTMLElement>()
    let heading = $state<HTMLElement>()
    let addButton = $state<HTMLButtonElement>()
    const expanded = new SvelteSet<string>()

    function toRow(note: MemoryNoteView): NoteRow[] {
        if (note.record === null || note.id === null) return []
        return [{
            id: note.id,
            text: note.record.text,
            author: note.record.author.kind === 'user' ? 'user' : 'assistant',
            edited: note.record.edited === undefined ? null : note.record.edited.at,
            disabled: note.disabled,
            conversationId: note.record.source === undefined ? null : note.record.source.conversationId,
        }]
    }

    // Newest first: a display choice, not a stored order.
    const matching = $derived([...filterNotes(view, query, filter)].reverse().flatMap(toRow))
    const rows = $derived(pageOf(matching, shown))
    const left = $derived(matching.length - rows.length)
    const editingRow = $derived(nav.editing === null || nav.editing === 'new' ? undefined : view.notes.flatMap(toRow).find((row) => row.id === nav.editing))
    // An editor whose note a filter or the page hides still shows, above the list.
    const editorAbove = $derived(editingRow !== undefined && !rows.some((row) => row.id === editingRow.id))

    // A change to the search or the filter starts again at the first page.
    $effect.pre(() => {
        void query
        void filter
        shown = NOTES_PAGE
    })

    // An editor of a note that is gone (or of Add over a container that became unusable) cannot show; close it with its draft and
    // say why, so the text the user was typing does not vanish without a word.
    $effect(() => {
        const key = nav.editing
        if (key === null) return
        const stale = key === 'new' ? inert : !view.notes.some((note) => note.id === key)
        if (stale) {
            const why = inert ? text.newerContainer : text.refusal.noteGone
            nav.drafts.delete(key)
            nav.editing = null
            untrack(() => say(why))
        }
    })

    // When the editor closes and nothing else holds focus (Save, Cancel, Escape), focus goes back to what opened it.
    // svelte-ignore state_referenced_locally
    let wasEditing: string | null = nav.editing
    $effect(() => {
        const now = nav.editing
        const before = wasEditing
        wasEditing = now
        if (before === null || now !== null) return
        if (document.activeElement !== null && document.activeElement !== document.body) return
        const origin = before === 'new' ? addButton : editButton(before)
        ;(origin ?? heading)?.focus()
    })

    onMount(() => {
        if (nav.editing === null) heading?.focus()
    })

    function say(next: string, kind: 'refusal' | 'success' = 'refusal'): void {
        noticeKind = kind
        // The status region keeps its element; a repeated text is cleared and set again on the next frame so it is announced again.
        if (next !== '' && next === notice) {
            notice = ''
            requestAnimationFrame(() => { notice = next })
            return
        }
        notice = next
    }

    function refusalText(operation: RefusalOperation, reason: RefusalReason, ctx: RefusalContext): string {
        try {
            const result = refusalKey(operation, reason, ctx)
            return result === null ? '' : memoryNoticeText(result)
        }
        catch (error) {
            console.error('AssistantNotesManager: building the refusal notice failed', error)
            return text.refusal.failed
        }
    }

    function editButton(id: string): HTMLElement | undefined {
        return Array.from(root?.querySelectorAll<HTMLElement>('[data-note-edit]') ?? []).find((candidate) => candidate.getAttribute('data-note-edit') === id)
    }

    const codePoints = (value: string, count: number): string => Array.from(value).slice(0, count).join('')

    function sourceText(conversationId: string): string {
        const found = conversations.find((conversation) => conversation.id === conversationId)
        if (found === undefined) return text.sourceGone
        return text.sourceChat(escapeBidiControls(conversationTitle(found) || language.utility.history.untitled))
    }

    function metaOf(row: NoteRow): string[] {
        const items = [row.author === 'user' ? text.authorYou : text.authorAssistant]
        if (row.edited !== null) items.push(text.edited(formatWhen(row.edited)))
        if (row.disabled) items.push(text.noteOff)
        if (row.conversationId !== null) items.push(sourceText(row.conversationId))
        return items
    }

    // The text is clamped to six lines; the toggle is offered for a text that can exceed them.
    const isLong = (value: string): boolean => value.length > 240 || value.split('\n').length > 6

    function toggleExpanded(id: string): void {
        if (expanded.has(id)) expanded.delete(id)
        else expanded.add(id)
    }

    function save(key: string, value: string): boolean {
        say('')
        const add = key === 'new'
        try {
            const written = add ? createNote(assistantId, value) : editNote(assistantId, key, value)
            if (written.ok === false) {
                say(refusalText(add ? 'add-note' : 'edit-note', written.reason, { assistantId, cap: capHit(readView(assistantId), add ? 'add' : 'edit', value) }))
                return false
            }
        }
        catch (error) {
            console.error('AssistantNotesManager: saving a note failed', error)
            say(text.refusal.failed)
            return false
        }
        if (add) say(text.noteAdded, 'success')
        return true
    }

    function turnOffOrOn(row: NoteRow): void {
        say('')
        try {
            const written = setNoteDisabled(assistantId, row.id, !row.disabled)
            if (written.ok === false) say(refusalText('toggle-note', written.reason, { assistantId }))
        }
        catch (error) {
            console.error('AssistantNotesManager: turning a note off or on failed', error)
            say(text.refusal.failed)
        }
    }

    async function remove(row: NoteRow, event: MouseEvent & { currentTarget: HTMLButtonElement }): Promise<void> {
        say('')
        const trigger = event.currentTarget
        const next = rows[rows.findIndex((candidate) => candidate.id === row.id) + 1]
        const def: ConfirmDef = {
            severity: 'confirm',
            headline: text.deleteNoteTitle,
            consequences: [escapeBidiControls(codePoints(row.text, 120))],
            actions: { cancel: language.cancel, primary: text.deleteNoteDo },
        }
        const result = await deleteNote(assistantId, row.id, def, trigger)
        if ('key' in result) {
            say(memoryNoticeText(result))
            return
        }
        await tick()
        ;(next === undefined ? heading : editButton(next.id))?.focus()
    }

    async function removeAll(event: MouseEvent & { currentTarget: HTMLButtonElement }): Promise<void> {
        say('')
        const trigger = event.currentTarget
        const def: ConfirmDef = {
            severity: 'danger',
            headline: text.clearTitle(assistantLabel),
            consequences: view.unreadableNotes > 0
                ? [text.clearCount(view.notes.length), text.clearKeepsNewer(view.unreadableNotes)]
                : [text.clearCount(view.notes.length)],
            actions: { cancel: language.cancel, primary: text.clearAll },
        }
        const result = await deleteAllNotes(assistantId, def, trigger)
        if ('key' in result) {
            say(memoryNoticeText(result))
            return
        }
        // A confirmed delete-all removed the note an Edit editor was open on. Closing it here, with its
        // draft, keeps the stale-editor refusal from contradicting the action the user just confirmed.
        if (nav.editing !== null && nav.editing !== 'new') {
            nav.drafts.delete(nav.editing)
            nav.editing = null
        }
        say('')
        await tick()
        heading?.focus()
    }

    async function showMore(): Promise<void> {
        const first = rows.length
        shown = nextPageCount(shown)
        await tick()
        const added = matching[first]
        if (added !== undefined) editButton(added.id)?.focus()
    }

    function onfilter(event: Event & { currentTarget: HTMLSelectElement }): void {
        const next = event.currentTarget.value
        if (next === 'all' || next === 'active' || next === 'off') filter = next
    }

    const fieldClass = 'w-full rounded-md border border-darkborderc bg-transparent px-4 py-2 min-h-11 text-textcolor focus:border-borderc focus:outline-hidden risu-focus-ring'
    const actionClass = 'risu-focus-ring min-h-11 rounded-md border border-darkborderc px-3 text-textcolor'
    const wideClass = 'risu-focus-ring min-h-11 rounded-md border border-darkborderc px-4 text-textcolor'
    const dangerClass = 'risu-focus-ring min-h-11 rounded-md border border-darkborderc px-3 text-draculared'
    const dangerWideClass = 'risu-focus-ring min-h-11 rounded-md border border-darkborderc px-4 text-draculared'
</script>

<section bind:this={root} class="flex min-w-0 flex-col gap-3 text-textcolor" data-testid="manager-memory-notes" data-part="manager-memory-notes" data-assistant-id={assistantId}>
    <div class="flex flex-col gap-1">
        <h2 bind:this={heading} tabindex="-1" class="risu-focus-ring text-xl font-bold [overflow-wrap:anywhere]" data-testid="manager-memory-notes-heading">{text.notesHeading(assistantLabel)}</h2>
        {#if !inert && view.notes.length > 0}
            <p class="text-sm text-textcolor2" data-testid="manager-memory-notes-count">{text.summaryNotes(view.notes.length)}</p>
        {/if}
    </div>

    {#if inert}
        <p class="text-sm text-textcolor2" data-testid="manager-memory-notes-newer">{text.newerContainer}</p>
        <!-- The explanation above is the visible text; this region only announces why an open editor closed. -->
        <p role="status" aria-live="polite" class="sr-only" data-part="manager-memory-notice" data-testid="manager-memory-notes-notice">{notice}</p>
    {:else}
        {#if !view.on}
            <p id="{uid}-off" class="text-sm text-textcolor2" data-testid="manager-memory-notes-off">{text.notesOff}</p>
        {/if}

        {#if view.notes.length > 0}
            <div class="flex flex-col gap-1">
                <label class="text-textcolor2" for="{uid}-search">{text.notesSearch}</label>
                <input id="{uid}-search" type="search" class={fieldClass} bind:value={query} data-testid="manager-memory-search" data-part="manager-memory-search" />
            </div>
        {/if}

        <div class="flex flex-wrap items-end gap-2">
            {#if view.notes.length > 0}
                <div class="flex flex-col gap-1">
                    <label class="text-textcolor2" for="{uid}-filter">{text.filterLabel}</label>
                    <select id="{uid}-filter" class={fieldClass} value={filter} onchange={onfilter} data-testid="manager-memory-filter">
                        <option value="all">{text.filterAll}</option>
                        <option value="active">{text.filterActive}</option>
                        <option value="off">{text.filterOff}</option>
                    </select>
                </div>
            {/if}
            <button
                type="button"
                bind:this={addButton}
                class={wideClass}
                aria-describedby={view.on ? undefined : `${uid}-off`}
                data-testid="manager-memory-add"
                onclick={() => { say(''); nav.editing = 'new' }}
            >{text.noteAdd}</button>
        </div>

        <p role="status" aria-live="polite" class="text-sm {noticeKind === 'refusal' ? 'text-draculared' : 'text-textcolor2'}" data-part="manager-memory-notice" data-testid="manager-memory-notes-notice">{notice}</p>

        {#if nav.editing === 'new'}
            <AssistantNoteEditor {nav} draftKey="new" initial="" onsave={(value) => save('new', value)} />
        {/if}
        {#if editorAbove && editingRow !== undefined}
            <AssistantNoteEditor {nav} draftKey={editingRow.id} initial={editingRow.text} onsave={(value) => save(editingRow.id, value)} />
        {/if}

        {#if view.notes.length === 0}
            <p class="text-textcolor2" data-testid="manager-memory-notes-empty">{text.notesEmpty}</p>
        {:else if matching.length === 0}
            <p class="text-textcolor2" data-testid="manager-memory-notes-nomatch">{text.notesNoMatch}</p>
        {:else}
            <ul class="flex flex-col gap-2" data-testid="manager-memory-note-list">
                {#each rows as row (row.id)}
                    <li class="flex flex-col gap-2 rounded-md border border-darkborderc bg-darkbg p-3" data-testid="manager-memory-note" data-part="manager-memory-note" data-note-id={row.id}>
                        {#if nav.editing === row.id}
                            <AssistantNoteEditor {nav} draftKey={row.id} initial={row.text} onsave={(value) => save(row.id, value)} />
                        {:else}
                            <p
                                class="whitespace-pre-wrap [overflow-wrap:anywhere] {expanded.has(row.id) ? '' : 'line-clamp-6'}"
                                data-testid="manager-memory-note-text"
                            >{escapeBidiControls(row.text)}</p>
                            {#if isLong(row.text)}
                                <div>
                                    <button type="button" class={wideClass} aria-expanded={expanded.has(row.id)} data-testid="manager-memory-note-expand" onclick={() => toggleExpanded(row.id)}>{expanded.has(row.id) ? text.noteShowLess : text.noteShowAll}</button>
                                </div>
                            {/if}
                            <p class="flex flex-wrap items-center gap-x-2 text-sm text-textcolor2 [overflow-wrap:anywhere]" data-testid="manager-memory-note-meta">
                                {#each metaOf(row) as item, index}
                                    {#if index > 0}<span aria-hidden="true">&middot;</span>{/if}
                                    <span>{item}</span>
                                {/each}
                            </p>
                            <span id="{uid}-x-{row.id}" class="sr-only" data-testid="manager-memory-note-excerpt">{escapeBidiControls(codePoints(row.text, 60))}</span>
                            <div class="flex flex-wrap gap-2" data-part="manager-memory-note-actions">
                                <button
                                    type="button"
                                    id="{uid}-e-{row.id}"
                                    class={actionClass}
                                    aria-labelledby="{uid}-e-{row.id} {uid}-x-{row.id}"
                                    data-note-edit={row.id}
                                    data-testid="manager-memory-note-edit"
                                    onclick={() => { say(''); nav.editing = row.id }}
                                >{text.noteEdit}</button>
                                <button
                                    type="button"
                                    id="{uid}-t-{row.id}"
                                    class={actionClass}
                                    aria-labelledby="{uid}-t-{row.id} {uid}-x-{row.id}"
                                    data-testid="manager-memory-note-toggle-off"
                                    onclick={() => turnOffOrOn(row)}
                                >{row.disabled ? text.noteTurnOn : text.noteTurnOff}</button>
                                <button
                                    type="button"
                                    id="{uid}-d-{row.id}"
                                    class={dangerClass}
                                    aria-labelledby="{uid}-d-{row.id} {uid}-x-{row.id}"
                                    data-testid="manager-memory-note-delete"
                                    onclick={(event) => remove(row, event)}
                                >{text.noteDelete}</button>
                            </div>
                        {/if}
                    </li>
                {/each}
            </ul>
            {#if left > 0}
                <button type="button" class="{wideClass} w-full" data-testid="manager-memory-show-more" onclick={showMore}>{language.utility.history.showMore(left)}</button>
            {/if}
        {/if}

        {#if view.unreadableNotes > 0}
            <p class="text-sm text-textcolor2" data-testid="manager-memory-notes-unreadable">{text.notesUnreadable(view.unreadableNotes)}</p>
        {/if}

        <AssistantExcluded {assistantId} onfocusfallback={() => heading?.focus()} />

        {#if view.notes.length > 0}
            <div class="mt-2 border-t border-darkborderc pt-4">
                <button type="button" class={dangerWideClass} data-testid="manager-memory-delete-all" onclick={removeAll}>{text.clearAll}</button>
            </div>
        {/if}
    {/if}
</section>
