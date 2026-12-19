<script lang="ts">
    import { ChevronRight } from '@lucide/svelte'
    import { language } from '../../../lang'
    import { readView } from './assistantMemoryView'
    import { turnMemoryOff, turnMemoryOn, type ActionResult } from './memoryActions'
    import { memoryBusy } from './memoryDialogs.svelte'
    import { memoryNoticeText } from './memoryNotice'

    /**
     * The memory section of one assistant's detail: the switch, the effective-state line, the entry to the notes and the link
     * to the profile-wide section. Every state is read from the stored data (`aria-checked` included), so a dismissed question
     * leaves the switch off. `disabled` holds the controls off while the assistant is being deleted.
     */
    interface Props {
        assistantId: string
        disabled?: boolean
        onopennotes: () => void
        onopenprofile: () => void
        /** Back just closed the notes view of this assistant: the notes entry takes focus once. */
        focusNotesEntry?: boolean
        onfocusdone?: () => void
    }

    let { assistantId, disabled = false, onopennotes, onopenprofile, focusNotesEntry = false, onfocusdone }: Props = $props()

    const uid = $props.id()
    const text = $derived(language.utility.memory)
    const view = $derived(readView(assistantId))
    const on = $derived(view.on)
    const inert = $derived(view.container === 'inert')
    const unreadableAnswer = $derived(view.answer === 'unreadable')
    const busy = $derived(memoryBusy(assistantId))
    // One predicate drives the attribute and the click guard, so they cannot disagree. Turning off is always possible.
    const switchDisabled = $derived(disabled || (!on && (inert || unreadableAnswer)))
    const standing = $derived(inert ? text.newerContainer : unreadableAnswer ? text.newerLegacyChoice : '')

    const describedBy = $derived(standing === '' ? `${uid}-help` : `${uid}-help ${uid}-standing`)

    let notice = $state('')
    let entry = $state<HTMLButtonElement>()

    // The status region exists from mount and its text changes; a repeated text is cleared first and set on the next frame.
    function show(result: ActionResult): void {
        const next = 'key' in result ? memoryNoticeText(result) : ''
        if (next !== '' && next === notice) {
            notice = ''
            requestAnimationFrame(() => { notice = next })
            return
        }
        notice = next
    }

    async function toggle(event: MouseEvent & { currentTarget: HTMLButtonElement }): Promise<void> {
        if (switchDisabled) return
        notice = ''
        if (on) {
            show(turnMemoryOff(assistantId))
            return
        }
        show(await turnMemoryOn(assistantId, event.currentTarget))
    }

    $effect(() => {
        if (!focusNotesEntry) return
        entry?.focus()
        onfocusdone?.()
    })
</script>

<div class="flex flex-col gap-2" data-testid="manager-memory-controls">
    <button
        type="button"
        role="switch"
        class="risu-focus-ring flex min-h-11 w-full items-center justify-between gap-3 rounded-md border border-darkborderc bg-darkbg px-3 text-textcolor"
        aria-checked={on}
        aria-disabled={switchDisabled}
        aria-busy={busy}
        aria-describedby={describedBy}
        data-testid="manager-memory-switch"
        data-part="manager-memory-switch"
        onclick={toggle}
    >
        <span>{text.switchLabel}</span>
        <span class="flex h-6 w-10 items-center rounded-full border border-borderc px-0.5 {on ? 'justify-end bg-selected' : ''}" aria-hidden="true">
            <span class="h-5 w-5 rounded-full bg-textcolor"></span>
        </span>
    </button>
    <p id="{uid}-help" class="text-sm text-textcolor2" data-testid="manager-memory-help">{text.switchHelp}</p>
    {#if standing !== ''}
        <p id="{uid}-standing" class="text-sm text-textcolor2" data-testid="manager-memory-standing">{standing}</p>
    {/if}
    <p class="flex flex-wrap items-center gap-x-2 text-sm text-textcolor2 [overflow-wrap:anywhere]" data-testid="manager-memory-summary" data-part="manager-memory-summary">
        <span>{on ? text.summaryOn : text.summaryOff}</span>
        {#if !inert}
            <span aria-hidden="true">&middot;</span>
            <span>{text.summaryNotes(view.notes.length)}</span>
        {/if}
        {#if view.choice !== null}
            <span aria-hidden="true">&middot;</span>
            <span>{view.choice === 'include' ? text.summaryChatsIn : text.summaryChatsOut}</span>
        {/if}
    </p>
    <div>
        <button
            type="button"
            class="risu-focus-ring min-h-11 text-textcolor underline"
            {disabled}
            data-testid="manager-memory-profile-link"
            onclick={onopenprofile}
        >{text.profileLink}</button>
    </div>
    {#if !inert}
        <button
            type="button"
            bind:this={entry}
            class="risu-focus-ring flex min-h-11 w-full items-center justify-between gap-3 rounded-md border border-darkborderc px-3 text-textcolor"
            {disabled}
            data-testid="manager-memory-notes-entry"
            onclick={onopennotes}
        >
            <span>{text.notesOpen}</span>
            <ChevronRight aria-hidden="true" />
        </button>
    {/if}
    <p role="status" aria-live="polite" class="text-sm text-draculared" data-testid="manager-memory-notice" data-part="manager-memory-notice">{notice}</p>
</div>
