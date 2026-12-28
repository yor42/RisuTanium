<script lang="ts">
    import './sync-folder.css'
    import { onDestroy, untrack } from 'svelte'
    import { language } from '../../lang'
    import { backCloseHandler, registerBackHandler } from '../../ts/backHandlers'
    import { passwordBytes } from '../../ts/drive/rtb/sealed/password'
    import { isImeComposing } from '../../ts/ime/compositionGuard'
    import { backupPasswordProblem, encryptionIsSlow, type BackupPasswordProblem } from '../../ts/setting/backupPassword'
    import { hostState, type HostScreen, type ScreenAnswer } from '../../ts/syncFolder/hostState.svelte'
    import { cleanPcName } from '../../ts/syncFolder/setup'
    import { isAndroidTransport } from '../../ts/storage/tauriByteTransport'
    import PatternDialog from '../Nexus/pattern/PatternDialog.svelte'

    /**
     * The set-up form (a new folder, a join, only this PC's name, or a new name) and the warnings of a picked folder. The typed PC name
     * lives in `hostState`, so it survives the screen stepping aside; a typed password lives only in this component and is
     * cleared as soon as the form is answered or taken away.
     */
    interface Props {
        screen: Extract<HostScreen, { kind: 'setup' | 'pick-warning' }>
        onanswer: (answer: ScreenAnswer) => void
    }

    let { screen, onanswer }: Props = $props()

    // The host keys on the screen id, so a dialog never changes screen.
    const held = untrack(() => screen)
    const texts = language.syncFolder
    const uid = $props.id()
    const headingId = `${uid}-heading`
    const descriptionId = `${uid}-description`
    const nameId = `${uid}-name`
    const passwordId = `${uid}-password`
    const againId = `${uid}-again`
    const nameProblemId = `${uid}-name-problem`
    const passwordProblemId = `${uid}-password-problem`

    const mode = held.kind === 'setup' ? held.mode : null
    const nameOnly = mode === 'name' || mode === 'rename'
    // A folder that the sync app has not filled yet looks new, so a phone says so on the form that would set it up.
    const maybeSyncing = mode === 'new' && isAndroidTransport()
    let first = $state('')
    let second = $state('')
    let shown = $state(false)
    let nameProblem = $state(held.kind === 'setup' && held.problem === 'name')
    let passwordProblem = $state<BackupPasswordProblem | null>(held.kind === 'setup' && held.problem === 'password' ? 'unusable' : null)
    let nameField = $state<HTMLInputElement>()
    let firstField = $state<HTMLInputElement>()
    let secondField = $state<HTMLInputElement>()
    let answered = false

    const title = mode === null
        ? texts.setup.warningTitle
        : mode === 'new' ? texts.setup.titleNew : mode === 'join' ? texts.setup.titleJoin
            : mode === 'rename' ? texts.tools.changeName : texts.setup.titleName
    const submitLabel = mode === 'new' ? texts.setup.createButton : mode === 'join' ? texts.setup.joinButton
        : mode === 'rename' ? texts.rename.saveButton : texts.continueButton

    function forget(): void {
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
        if (answered || held.kind !== 'setup') return
        nameProblem = cleanPcName(hostState.draft.name) === null
        passwordProblem = null
        if (mode === 'new') {
            passwordProblem = backupPasswordProblem(first, second)
        } else if (mode === 'join') {
            const bytes = passwordBytes(first)
            if (typeof bytes === 'string') {
                passwordProblem = 'unusable'
            } else {
                bytes.fill(0)
            }
        }
        if (nameProblem) {
            nameField?.focus()
        } else if (passwordProblem !== null) {
            (passwordProblem === 'mismatch' ? secondField : firstField)?.focus()
        } else {
            const password = nameOnly ? '' : first
            answer({ kind: 'setup', name: hostState.draft.name, password })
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
        <h2 id={headingId}>{title}</h2>

        {#if held.kind === 'pick-warning'}
            <div id={descriptionId}>
                {#each held.warnings as warning, index (index)}
                    <p>{warning}</p>
                {/each}
            </div>
            <div data-part="sync-folder-actions">
                <button type="button" class="pattern-button" data-part="sync-folder-cancel" data-pattern-initial onclick={cancel}>{language.cancel}</button>
                <button type="button" class="pattern-button" data-part="sync-folder-another" onclick={() => answer({ kind: 'warning', choice: 'another' })}>{texts.chooseAnother}</button>
                <button type="button" class="pattern-button" data-part="sync-folder-continue" data-variant="confirm" onclick={() => answer({ kind: 'warning', choice: 'continue' })}>{texts.continueButton}</button>
            </div>
        {:else}
            <div id={descriptionId} data-part="sync-folder-secondary">
                <p>{held.folderLabel}</p>
                {#if !nameOnly}
                    <p data-part="sync-folder-offline">{texts.setup.keepOffline}</p>
                {/if}
                {#if mode === 'rename'}
                    <p>{texts.rename.hint}</p>
                {/if}
                {#if mode === 'join'}
                    <p>{texts.setup.joinHint}</p>
                {/if}
                {#if maybeSyncing}
                    <p>{texts.phone.alreadySyncing}</p>
                {/if}
            </div>

            <label data-part="sync-folder-field">
                <span id={nameId}>{texts.setup.nameLabel}</span>
                <input
                    bind:this={nameField}
                    bind:value={hostState.draft.name}
                    data-part="sync-folder-name"
                    data-pattern-initial
                    type="text"
                    autocomplete="off"
                    spellcheck="false"
                    aria-invalid={nameProblem ? 'true' : undefined}
                    aria-labelledby={nameId}
                    aria-describedby={nameProblem ? nameProblemId : undefined}
                    onkeydown={onFieldKeydown}
                />
            </label>
            {#if nameProblem}
                <p id={nameProblemId} data-part="sync-folder-problem">{texts.setup.nameRule}</p>
            {/if}

            {#if !nameOnly}
                <label data-part="sync-folder-field">
                    <span id={passwordId}>{texts.setup.passwordLabel}</span>
                    <input
                        bind:this={firstField}
                        bind:value={first}
                        data-part="sync-folder-password"
                        type={shown ? 'text' : 'password'}
                        autocomplete="off"
                        autocapitalize="off"
                        autocorrect="off"
                        spellcheck="false"
                        aria-invalid={passwordProblem === 'unusable' ? 'true' : undefined}
                        aria-labelledby={passwordId}
                        aria-describedby={passwordProblem === 'unusable' ? passwordProblemId : undefined}
                        onkeydown={onFieldKeydown}
                    />
                </label>
                {#if mode === 'new'}
                    <label data-part="sync-folder-field">
                        <span id={againId}>{texts.setup.passwordAgainLabel}</span>
                        <input
                            bind:this={secondField}
                            bind:value={second}
                            data-part="sync-folder-password-again"
                            type={shown ? 'text' : 'password'}
                            autocomplete="off"
                            autocapitalize="off"
                            autocorrect="off"
                            spellcheck="false"
                            aria-invalid={passwordProblem === 'mismatch' ? 'true' : undefined}
                            aria-labelledby={againId}
                            aria-describedby={passwordProblem === 'mismatch' ? passwordProblemId : undefined}
                            onkeydown={onFieldKeydown}
                        />
                    </label>
                {/if}
                <label>
                    <input type="checkbox" data-part="sync-folder-password-show" bind:checked={shown} />
                    <span>{language.rtbRestorePasswordShow}</span>
                </label>
                {#if passwordProblem !== null}
                    <p id={passwordProblemId} data-part="sync-folder-problem">{passwordProblem === 'unusable' ? language.rtbRestorePasswordUnusable : language.settingsShellDataEncryptMismatch}</p>
                {/if}
                {#if mode === 'new'}
                    <p data-part="sync-folder-secondary">{texts.setup.forgetPassword}</p>
                {/if}
                {#if encryptionIsSlow()}
                    <p data-part="sync-folder-secondary">{language.settingsShellDataEncryptSlow}</p>
                {/if}
            {/if}

            <div data-part="sync-folder-actions">
                <button type="button" class="pattern-button" data-part="sync-folder-cancel" onclick={cancel}>{language.cancel}</button>
                <button type="button" class="pattern-button" data-part="sync-folder-submit" data-variant="confirm" onclick={submit}>{submitLabel}</button>
            </div>
        {/if}
    </div>
</PatternDialog>
