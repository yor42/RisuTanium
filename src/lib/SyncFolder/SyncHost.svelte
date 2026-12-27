<script lang="ts">
    import { answerScreen, hostState, type ScreenAnswer } from '../../ts/syncFolder/hostState.svelte'
    import PasswordPrompt from '../Others/PasswordPrompt.svelte'
    import SyncCleanDialog from './SyncCleanDialog.svelte'
    import SyncForgetDialog from './SyncForgetDialog.svelte'
    import SyncMessageDialog from './SyncMessageDialog.svelte'
    import SyncPasswordDialog from './SyncPasswordDialog.svelte'
    import SyncPullScreen from './SyncPullScreen.svelte'
    import SyncQuestionDialog from './SyncQuestionDialog.svelte'
    import SyncRestartDialog from './SyncRestartDialog.svelte'
    import SyncSetupDialog from './SyncSetupDialog.svelte'

    /**
     * Shows the screen of `hostState`, one dialog at a time. A low-space or unsaved question asked during a pull lies on top of
     * the pull screen, which is inert meanwhile. While an alert that covers the page is up nothing of the sync is in the page,
     * so the alert keeps its keys and focus; the screen comes back after it with its drafts.
     */
    interface Props {
        /** True while a covering alert is up. */
        yielded?: boolean
    }

    let { yielded = false }: Props = $props()

    const screen = $derived(hostState.screen)
    const pulling = $derived(screen !== null && (screen.kind === 'pulling'
        || ((screen.kind === 'low-space' || screen.kind === 'unsaved') && screen.behind === 'pulling')))

    const answer = (id: number) => (reply: ScreenAnswer): void => answerScreen(id, reply)
</script>

{#if !yielded && screen !== null}
    {#if pulling}
        <div style="display: contents" inert={screen.kind !== 'pulling'}>
            <SyncPullScreen />
        </div>
    {/if}
    {#key screen.id}
        {#if screen.kind === 'setup' || screen.kind === 'pick-warning'}
            <SyncSetupDialog {screen} onanswer={answer(screen.id)} />
        {:else if screen.kind === 'clean'}
            <SyncCleanDialog {screen} onanswer={answer(screen.id)} />
        {:else if screen.kind === 'change-password'}
            <SyncPasswordDialog {screen} onanswer={answer(screen.id)} />
        {:else if screen.kind === 'forget'}
            <SyncForgetDialog {screen} onanswer={answer(screen.id)} />
        {:else if screen.kind === 'password'}
            {@const id = screen.id}
            <PasswordPrompt
                message={screen.message}
                onanswer={(password) => answerScreen(id, password === null ? { kind: 'cancel' } : { kind: 'password', password })}
            />
        {:else if screen.kind === 'question' || screen.kind === 'confirm-empty' || screen.kind === 'low-space' || screen.kind === 'unsaved'}
            <SyncQuestionDialog {screen} onanswer={answer(screen.id)} />
        {:else if screen.kind === 'restart'}
            <SyncRestartDialog {screen} onanswer={answer(screen.id)} />
        {:else if screen.kind === 'result' || screen.kind === 'message'}
            <SyncMessageDialog {screen} onanswer={answer(screen.id)} />
        {/if}
    {/key}
{/if}
