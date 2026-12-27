<script lang="ts">
    import './sync-folder.css'
    import { untrack } from 'svelte'
    import { language } from '../../lang'
    import { backCloseHandler, registerBackHandler } from '../../ts/backHandlers'
    import type { HostScreen, ScreenAnswer } from '../../ts/syncFolder/hostState.svelte'
    import PatternDialog from '../Nexus/pattern/PatternDialog.svelte'

    /**
     * The result of a press and the messages that end one. The first line names the dialog. A message that offers to choose or
     * to forget a folder answers `ok` on that button and `cancel` on Cancel, Escape and Back; every other one closes on each.
     */
    interface Props {
        screen: Extract<HostScreen, { kind: 'result' | 'message' }>
        onanswer: (answer: ScreenAnswer) => void
    }

    let { screen, onanswer }: Props = $props()

    // The host keys on the screen id, so a dialog never changes screen.
    const held = untrack(() => screen)
    const uid = $props.id()
    const headingId = `${uid}-heading`
    const restId = `${uid}-rest`
    const lines = held.kind === 'result' ? held.lines : [held.text]
    const rest = lines.slice(1)
    const offered = held.kind !== 'message' ? null
        : held.action === 'choose-folder' ? language.syncFolder.chooseFolder
            : held.action === 'forget' ? language.syncFolder.tools.forgetFolder : null
    let answered = false

    function answer(reply: ScreenAnswer): void {
        if (answered) return
        answered = true
        onanswer(reply)
    }

    const dismiss = (): void => answer(offered !== null ? { kind: 'cancel' } : { kind: 'ok' })

    $effect(() => registerBackHandler(backCloseHandler({
        isOpen: () => !answered,
        snapshot: () => answered,
        close: dismiss,
    })))
</script>

<PatternDialog labelId={headingId} descriptionId={rest.length > 0 ? restId : undefined} cancelSafe={true} oncancel={dismiss}>
    <div data-part="sync-folder-dialog">
        <h2 id={headingId}>{lines[0] ?? language.syncFolder.cardTitle}</h2>
        {#if rest.length > 0}
            <div id={restId}>
                {#each rest as line, index (index)}
                    <p>{line}</p>
                {/each}
            </div>
        {/if}
        <div data-part="sync-folder-actions">
            {#if offered !== null}
                <button type="button" class="pattern-button" data-part="sync-folder-cancel" data-pattern-initial onclick={dismiss}>{language.cancel}</button>
                <button type="button" class="pattern-button" data-part="sync-folder-choose" data-variant="confirm" onclick={() => answer({ kind: 'ok' })}>{offered}</button>
            {:else}
                <button type="button" class="pattern-button" data-part="sync-folder-ok" data-variant="confirm" data-pattern-initial onclick={() => answer({ kind: 'ok' })}>{language.alertComp.ok}</button>
            {/if}
        </div>
    </div>
</PatternDialog>
