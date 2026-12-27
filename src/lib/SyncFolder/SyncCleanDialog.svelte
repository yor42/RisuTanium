<script lang="ts">
    import './sync-folder.css'
    import { tick, untrack } from 'svelte'
    import { language } from '../../lang'
    import { backCloseHandler, registerBackHandler } from '../../ts/backHandlers'
    import { hostState, type HostScreen, type ScreenAnswer } from '../../ts/syncFolder/hostState.svelte'
    import { cleanConfirm, cleanHeldLine, cleanItemLine } from '../../ts/syncFolder/texts'
    import PatternDialog from '../Nexus/pattern/PatternDialog.svelte'

    /**
     * The files a clean-up offers, the files it keeps, and what the chosen ones lose. The ticks live in `hostState`, so they
     * survive the screen stepping aside. The answer holds the listed items themselves, never rebuilt ones.
     */
    interface Props {
        screen: Extract<HostScreen, { kind: 'clean' }>
        onanswer: (answer: ScreenAnswer) => void
    }

    let { screen, onanswer }: Props = $props()

    // The host keys on the screen id, so a dialog never changes screen.
    const held = untrack(() => screen)
    const texts = language.syncFolder
    const uid = $props.id()
    const headingId = `${uid}-heading`
    const linesId = `${uid}-lines`

    const chosen = $derived(held.items.filter((_item, index) => hostState.draft.selected[index] === true))
    const prompt = $derived(cleanConfirm(held.items, chosen, held.formats))

    let root = $state<HTMLElement>()
    let answered = false

    function answer(reply: ScreenAnswer): void {
        if (answered) return
        answered = true
        onanswer(reply)
    }

    const cancel = (): void => answer({ kind: 'cancel' })

    function confirm(): void {
        if (chosen.length > 0) answer({ kind: 'clean', items: chosen })
    }

    // Holding Enter or Space must not delete files the person has not read.
    function onConfirmKeydown(event: KeyboardEvent): void {
        if (event.repeat) event.preventDefault()
    }

    // A long list is read from its title: the focus on Cancel must not leave the top of it out of view.
    $effect(() => {
        const element = root
        if (!element) return
        void tick().then(() => {
            const shell = element.closest<HTMLElement>('[data-part="pattern-dialog"]')
            if (shell) shell.scrollTop = 0
        })
    })

    $effect(() => registerBackHandler(backCloseHandler({
        isOpen: () => !answered,
        snapshot: () => answered,
        close: cancel,
    })))
</script>

<PatternDialog labelId={headingId} descriptionId={linesId} cancelSafe={true} oncancel={cancel}>
    <div bind:this={root} data-part="sync-folder-dialog">
        <h2 id={headingId}>{prompt.title}</h2>
        {#if held.line !== null}
            <p>{held.line}</p>
        {/if}

        <div data-part="sync-folder-files" role="group" aria-label={texts.clean.itemsLabel}>
            {#each held.items as item, index (index)}
                <label>
                    <input
                        type="checkbox"
                        data-part="sync-folder-item"
                        checked={hostState.draft.selected[index] === true}
                        onchange={(event) => { hostState.draft.selected[index] = event.currentTarget.checked }}
                    />
                    <span>{cleanItemLine(item, held.formats)}</span>
                </label>
            {/each}
        </div>
        {#if held.held.length > 0}
            <ul aria-label={texts.clean.heldLabel} data-part="sync-folder-secondary">
                {#each held.held as file, index (index)}
                    <li>{cleanHeldLine(file, held.formats)}</li>
                {/each}
            </ul>
        {/if}

        <div id={linesId} data-part="sync-folder-lines">
            {#each prompt.lines as line, index (index)}
                <p>{line}</p>
            {/each}
        </div>

        <div data-part="sync-folder-actions">
            <button type="button" class="pattern-button" data-part="sync-folder-cancel" data-pattern-initial onclick={cancel}>{prompt.cancel}</button>
            <button
                type="button"
                class="pattern-button"
                data-part="sync-folder-confirm"
                data-variant="danger"
                disabled={chosen.length === 0}
                onclick={confirm}
                onkeydown={onConfirmKeydown}
            >{prompt.confirm}</button>
        </div>
    </div>
</PatternDialog>
