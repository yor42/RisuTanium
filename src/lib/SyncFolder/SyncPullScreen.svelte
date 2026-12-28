<script lang="ts">
    import './sync-folder.css'
    import { language } from '../../lang'
    import { registerBackHandler } from '../../ts/backHandlers'
    import { motionPrefs } from '../../ts/chatShell/motionPrefs.svelte'
    import { screenLine } from '../../ts/syncFolder/texts'
    import PatternTask from '../Nexus/pattern/PatternTask.svelte'
    import { createTaskController, type TaskClock } from '../Nexus/pattern/taskProgress'

    /**
     * The screen while another PC's data is taken over: a task card with a controller of its own, so no other task can
     * replace it. It has no Cancel; Escape and Back do nothing.
     */
    const clock: TaskClock = {
        now: () => performance.now(),
        setTimeout: (run, ms) => setTimeout(run, ms),
        clearTimeout: (timer) => clearTimeout(timer),
        hidden: () => document.hidden,
    }

    // This card has no background button, so the line about other pages is left out.
    const controller = createTaskController({
        title: language.syncFolder.cardTitle,
        subtitle: screenLine(false),
        steps: [{ label: language.syncFolder.cardTitle }],
    }, clock)
    controller.lockCancel(language.syncFolder.cannotCancel)
    let view = $state.raw(controller.view)

    $effect(() => {
        const stop = controller.subscribe((next) => { view = next })
        view = controller.view
        return () => {
            stop()
            controller.dispose()
        }
    })

    $effect(() => registerBackHandler(() => true))
</script>

<div data-part="sync-folder-pull" style="display: contents">
    <PatternTask {view} lowPower={motionPrefs.lowPower} oncancel={() => { }} onanswer={() => { }} />
</div>
