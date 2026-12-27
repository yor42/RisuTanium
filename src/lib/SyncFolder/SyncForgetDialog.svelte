<script lang="ts">
    import { untrack } from 'svelte'
    import { backCloseHandler, registerBackHandler } from '../../ts/backHandlers'
    import type { HostScreen, ScreenAnswer } from '../../ts/syncFolder/hostState.svelte'
    import PatternWarning from '../Nexus/pattern/PatternWarning.svelte'
    import type { PatternAnswer, PatternWarningDef } from '../Nexus/pattern/patternWarning'

    /** The confirm before this PC forgets its sync folder. Cancel has the focus, and Escape and Back are Cancel. */
    interface Props {
        screen: Extract<HostScreen, { kind: 'forget' }>
        onanswer: (answer: ScreenAnswer) => void
    }

    let { screen, onanswer }: Props = $props()

    // The host keys on the screen id, so a dialog never changes screen.
    const held = untrack(() => screen)
    const def: PatternWarningDef = {
        severity: 'danger',
        headline: held.prompt.title,
        consequences: [...held.prompt.lines],
        actions: { cancel: held.prompt.cancel, primary: held.prompt.confirm },
    }
    let answered = false

    function answer(reply: PatternAnswer): void {
        if (answered) return
        answered = true
        onanswer({ kind: 'prompt', confirmed: reply === 'confirm' })
    }

    $effect(() => registerBackHandler(backCloseHandler({
        isOpen: () => !answered,
        snapshot: () => answered,
        close: () => answer('cancel'),
    })))
</script>

<PatternWarning {def} onanswer={answer} />
