<script lang="ts">
    import './sync-folder.css'
    import { untrack } from 'svelte'
    import { language } from '../../lang'
    import { registerBackHandler } from '../../ts/backHandlers'
    import type { HostScreen, ScreenAnswer } from '../../ts/syncFolder/hostState.svelte'
    import PatternDialog from '../Nexus/pattern/PatternDialog.svelte'

    /**
     * The last screen of a page that holds landed data: the result and one button. Escape and Back do nothing, because the
     * page may not be used again before the restart. The first line names the dialog and the others are spoken once.
     */
    interface Props {
        screen: Extract<HostScreen, { kind: 'restart' }>
        onanswer: (answer: ScreenAnswer) => void
    }

    let { screen, onanswer }: Props = $props()

    // The host keys on the screen id, so a dialog never changes screen.
    const held = untrack(() => screen)
    const uid = $props.id()
    const headingId = `${uid}-heading`
    const rest = held.lines.slice(1)

    $effect(() => registerBackHandler(() => true))
</script>

<PatternDialog labelId={headingId} cancelSafe={false} announce={rest.length > 0 ? language.syncFolder.joinSentences([...rest]) : undefined}>
    <div data-part="sync-folder-dialog">
        <h2 id={headingId}>{held.lines[0] ?? language.syncFolder.cardTitle}</h2>
        {#each rest as line, index (index)}
            <p>{line}</p>
        {/each}
        <div data-part="sync-folder-actions">
            <button type="button" class="pattern-button" data-part="sync-folder-restart" data-variant="confirm" data-pattern-initial onclick={() => onanswer({ kind: 'restart' })}>{language.syncFolder.restartNow}</button>
        </div>
    </div>
</PatternDialog>
