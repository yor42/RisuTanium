<script lang="ts">
    import './sync-folder.css'
    import { onDestroy, untrack } from 'svelte'
    import { language } from '../../lang'
    import { backCloseHandler, registerBackHandler } from '../../ts/backHandlers'
    import { passwordBytes } from '../../ts/drive/rtb/sealed/password'
    import { isImeComposing } from '../../ts/ime/compositionGuard'
    import { backupPasswordProblem, encryptionIsSlow, type BackupPasswordProblem } from '../../ts/setting/backupPassword'
    import type { HostScreen, ScreenAnswer } from '../../ts/syncFolder/hostState.svelte'
    import PatternDialog from '../Nexus/pattern/PatternDialog.svelte'

    /**
     * The password change: the current password and the new one twice. The typed text lives only in this component and is
     * cleared as soon as the form is answered or taken away.
     */
    interface Props {
        screen: Extract<HostScreen, { kind: 'change-password' }>
        onanswer: (answer: ScreenAnswer) => void
    }

    let { screen, onanswer }: Props = $props()

    // The host keys on the screen id, so a dialog never changes screen.
    const held = untrack(() => screen)
    const texts = language.syncFolder
    const uid = $props.id()
    const headingId = `${uid}-heading`
    const descriptionId = `${uid}-description`
    const currentId = `${uid}-current`
    const newId = `${uid}-new`
    const againId = `${uid}-again`
    const currentProblemId = `${uid}-current-problem`
    const newProblemId = `${uid}-new-problem`

    let current = $state('')
    let first = $state('')
    let second = $state('')
    let shown = $state(false)
    let currentProblem = $state(false)
    let newProblem = $state<BackupPasswordProblem | null>(null)
    let currentField = $state<HTMLInputElement>()
    let firstField = $state<HTMLInputElement>()
    let secondField = $state<HTMLInputElement>()
    let answered = false

    function forget(): void {
        current = ''
        first = ''
        second = ''
    }

    onDestroy(forget)

    function answer(reply: ScreenAnswer): void {
        if (answered) return
        answered = true
        forget()
        onanswer(reply)
    }

    const cancel = (): void => answer({ kind: 'cancel' })

    // A bad entry keeps the form open: its line says why, the field concerned is focused and the typed text stays.
    function submit(): void {
        if (answered) return
        const bytes = passwordBytes(current)
        currentProblem = typeof bytes === 'string'
        if (typeof bytes !== 'string') {
            bytes.fill(0)
        }
        newProblem = backupPasswordProblem(first, second)
        if (currentProblem) {
            currentField?.focus()
        } else if (newProblem !== null) {
            (newProblem === 'mismatch' ? secondField : firstField)?.focus()
        } else {
            answer({ kind: 'change-password', current, next: first })
        }
    }

    function onFieldKeydown(event: KeyboardEvent): void {
        if (event.key === 'Enter' && !event.repeat && !isImeComposing(event)) {
            event.preventDefault()
            submit()
        }
    }

    $effect(() => registerBackHandler(backCloseHandler({
        isOpen: () => !answered,
        snapshot: () => answered,
        close: cancel,
    })))
</script>

<PatternDialog labelId={headingId} {descriptionId} cancelSafe={true} oncancel={cancel}>
    <div data-part="sync-folder-dialog">
        <h2 id={headingId}>{texts.tools.changePassword}</h2>
        <div id={descriptionId}>
            {#if held.problem !== null}
                <p data-part="sync-folder-problem">{held.problem}</p>
            {/if}
            <p data-part="sync-folder-secondary">{texts.setup.forgetPassword}</p>
        </div>

        <label data-part="sync-folder-field">
            <span id={currentId}>{texts.password.currentLabel}</span>
            <input
                bind:this={currentField}
                bind:value={current}
                data-part="sync-folder-password-current"
                data-pattern-initial
                type={shown ? 'text' : 'password'}
                autocomplete="off"
                autocapitalize="off"
                autocorrect="off"
                spellcheck="false"
                aria-invalid={currentProblem ? 'true' : undefined}
                aria-labelledby={currentId}
                aria-describedby={currentProblem ? currentProblemId : undefined}
                onkeydown={onFieldKeydown}
            />
        </label>
        {#if currentProblem}
            <p id={currentProblemId} data-part="sync-folder-problem">{language.rtbRestorePasswordUnusable}</p>
        {/if}
        <label data-part="sync-folder-field">
            <span id={newId}>{texts.password.newLabel}</span>
            <input
                bind:this={firstField}
                bind:value={first}
                data-part="sync-folder-password"
                type={shown ? 'text' : 'password'}
                autocomplete="off"
                autocapitalize="off"
                autocorrect="off"
                spellcheck="false"
                aria-invalid={newProblem === 'unusable' ? 'true' : undefined}
                aria-labelledby={newId}
                aria-describedby={newProblem === 'unusable' ? newProblemId : undefined}
                onkeydown={onFieldKeydown}
            />
        </label>
        <label data-part="sync-folder-field">
            <span id={againId}>{texts.password.newAgainLabel}</span>
            <input
                bind:this={secondField}
                bind:value={second}
                data-part="sync-folder-password-again"
                type={shown ? 'text' : 'password'}
                autocomplete="off"
                autocapitalize="off"
                autocorrect="off"
                spellcheck="false"
                aria-invalid={newProblem === 'mismatch' ? 'true' : undefined}
                aria-labelledby={againId}
                aria-describedby={newProblem === 'mismatch' ? newProblemId : undefined}
                onkeydown={onFieldKeydown}
            />
        </label>
        <label>
            <input type="checkbox" data-part="sync-folder-password-show" bind:checked={shown} />
            <span>{language.rtbRestorePasswordShow}</span>
        </label>
        {#if newProblem !== null}
            <p id={newProblemId} data-part="sync-folder-problem">{newProblem === 'unusable' ? language.rtbRestorePasswordUnusable : language.settingsShellDataEncryptMismatch}</p>
        {/if}
        {#if encryptionIsSlow()}
            <p data-part="sync-folder-secondary">{language.settingsShellDataEncryptSlow}</p>
        {/if}

        <div data-part="sync-folder-actions">
            <button type="button" class="pattern-button" data-part="sync-folder-cancel" onclick={cancel}>{language.cancel}</button>
            <button type="button" class="pattern-button" data-part="sync-folder-submit" data-variant="confirm" onclick={submit}>{texts.tools.changePassword}</button>
        </div>
    </div>
</PatternDialog>
