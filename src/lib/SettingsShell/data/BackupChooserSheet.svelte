<script lang="ts">
    import { language } from '../../../lang'
    import { backCloseHandler, registerBackHandler } from '../../../ts/backHandlers'
    import { backupPasswordProblem, encryptionIsSlow, type BackupPasswordProblem } from '../../../ts/setting/backupPassword'
    import type { BackupChoice, BackupFormat, BackupScope } from '../../../ts/setting/dataSheets.svelte'
    import PatternDialog from '../../Nexus/pattern/PatternDialog.svelte'

    /**
     * The chooser of "Make a backup": a format group and a scope group (`.rtb`: everything or settings only; `.bin`:
     * everything or without character assets). It answers once with the choice, or `null` for Cancel, Escape and Back.
     * Back answers through its own handler, because the dialog shell registers none; Escape is the dialog shell's. A
     * partial or settings scope shows what it saves and what it does not, which replaces the two explanation confirms of
     * the legacy button. A `.rtb`, whatever its scope, can be sealed with a password typed twice here; the
     * password lives only in this component's runes and in the answer, and Enter in its fields does nothing.
     */
    interface Props {
        trigger?: HTMLElement | null
        background: readonly HTMLElement[]
        onanswer: (choice: BackupChoice | null) => void
    }

    let { trigger = null, background, onanswer }: Props = $props()

    const uid = $props.id()
    const headingId = `${uid}-heading`

    let format = $state<BackupFormat>('rtb')
    let scope = $state<BackupScope>('full')
    let answered = $state(false)
    let encrypt = $state(false)
    let first = $state('')
    let second = $state('')
    let shown = $state(false)
    let problem = $state<BackupPasswordProblem | null>(null)
    let firstField = $state<HTMLInputElement>()
    let secondField = $state<HTMLInputElement>()
    const slow = encryptionIsSlow()
    const problemId = `${uid}-problem`
    const passwordLabelId = `${uid}-password-label`
    const passwordAgainLabelId = `${uid}-password-again-label`

    // Each format offers its own second scope; a pick the chosen format does not offer falls back to `full`, so the
    // answer never carries a scope its format cannot make.
    $effect.pre(() => {
        if (scope !== 'full' && scope !== (format === 'rtb' ? 'settings' : 'partial')) scope = 'full'
    })

    function answer(choice: BackupChoice | null): void {
        if (answered) return
        answered = true
        onanswer(choice)
    }

    // A bad password keeps the sheet open: one line says why, the field concerned is marked and focused, and the typed
    // text stays.
    function start(): void {
        if (format === 'bin') {
            answer({ format: 'bin', scope: scope === 'partial' ? 'partial' : 'full' })
            return
        }
        const rtbScope = scope === 'settings' ? 'settings' : 'full'
        if (!encrypt) {
            answer({ format: 'rtb', scope: rtbScope })
            return
        }
        problem = backupPasswordProblem(first, second)
        if (problem === null) {
            answer({ format: 'rtb', scope: rtbScope, password: first })
        } else {
            (problem === 'unusable' ? firstField : secondField)?.focus()
        }
    }

    $effect(() => registerBackHandler(backCloseHandler({
        isOpen: () => !answered,
        snapshot: () => answered,
        close: () => answer(null),
    })))
</script>

<PatternDialog labelId={headingId} announce={language.settingsShellDataMakeBackup} cancelSafe={true} oncancel={() => answer(null)} {trigger} {background}>
    <div data-part="settings-data-chooser-root" data-part-critical>
        <h2 id={headingId} data-part="settings-data-chooser-heading">{language.settingsShellDataMakeBackup}</h2>

        <fieldset data-part="settings-data-chooser-format">
            <legend>{language.settingsShellDataFormat}</legend>
            <label>
                <input type="radio" name="{uid}-format" value="rtb" aria-label={language.settingsShellDataFormatRtb} data-pattern-initial bind:group={format} />
                <span>{language.settingsShellDataFormatRtb}</span>
            </label>
            <p>{language.settingsShellDataFormatRtbHint}</p>
            <div data-part="settings-data-chooser-encrypt">
                <label>
                    <input type="checkbox" data-part="settings-data-chooser-encrypt-toggle" aria-label={language.settingsShellDataEncrypt} disabled={format !== 'rtb'} bind:checked={encrypt} />
                    <span>{language.settingsShellDataEncrypt}</span>
                </label>
                {#if slow}
                    <p data-part="settings-data-chooser-encrypt-slow">{language.settingsShellDataEncryptSlow}</p>
                {/if}
                {#if format === 'rtb' && encrypt}
                    <label data-part="settings-data-chooser-password-label">
                        <span id={passwordLabelId}>{language.rtbRestorePasswordLabel}</span>
                        <input
                            bind:this={firstField}
                            bind:value={first}
                            data-part="settings-data-chooser-password"
                            type={shown ? 'text' : 'password'}
                            autocomplete="off"
                            autocapitalize="off"
                            autocorrect="off"
                            spellcheck="false"
                            aria-invalid={problem === 'unusable' ? 'true' : undefined}
                            aria-labelledby={passwordLabelId}
                            aria-describedby={problem === 'unusable' ? `${passwordLabelId} ${problemId}` : passwordLabelId}
                        />
                    </label>
                    <label data-part="settings-data-chooser-password-label">
                        <span id={passwordAgainLabelId}>{language.settingsShellDataEncryptAgain}</span>
                        <input
                            bind:this={secondField}
                            bind:value={second}
                            data-part="settings-data-chooser-password-again"
                            type={shown ? 'text' : 'password'}
                            autocomplete="off"
                            autocapitalize="off"
                            autocorrect="off"
                            spellcheck="false"
                            aria-invalid={problem === 'mismatch' ? 'true' : undefined}
                            aria-labelledby={passwordAgainLabelId}
                            aria-describedby={problem === 'mismatch' ? `${passwordAgainLabelId} ${problemId}` : passwordAgainLabelId}
                        />
                    </label>
                    <label>
                        <input type="checkbox" data-part="settings-data-chooser-password-show" aria-label={language.rtbRestorePasswordShow} bind:checked={shown} />
                        <span>{language.rtbRestorePasswordShow}</span>
                    </label>
                    <p data-part="settings-data-chooser-encrypt-warning">{language.settingsShellDataEncryptWarning}</p>
                    {#if problem !== null}
                        <p id={problemId} data-part="settings-data-chooser-password-problem">{problem === 'unusable' ? language.rtbRestorePasswordUnusable : language.settingsShellDataEncryptMismatch}</p>
                    {/if}
                {/if}
            </div>
            <label>
                <input type="radio" name="{uid}-format" value="bin" aria-label={language.settingsShellDataFormatBin} bind:group={format} />
                <span>{language.settingsShellDataFormatBin}</span>
            </label>
            <p>{language.settingsShellDataFormatBinHint}</p>
        </fieldset>

        <fieldset data-part="settings-data-chooser-scope">
            <legend>{language.settingsShellDataScope}</legend>
            <label>
                <input type="radio" name="{uid}-scope" value="full" aria-label={language.settingsShellDataScopeFull} bind:group={scope} />
                <span>{language.settingsShellDataScopeFull}</span>
            </label>
            {#if format === 'rtb' && scope === 'full'}
                <p data-part="settings-data-chooser-scope-note">{language.settingsShellDataScopeFullRtbHint}</p>
            {/if}
            {#if format === 'rtb'}
                <label>
                    <input type="radio" name="{uid}-scope" value="settings" aria-label={language.settingsShellDataScopeSettings} bind:group={scope} />
                    <span>{language.settingsShellDataScopeSettings}</span>
                </label>
                {#if scope === 'settings'}
                    <p data-part="settings-data-chooser-scope-note">{language.settingsShellDataScopeSettingsHint}</p>
                {/if}
            {:else}
                <label>
                    <input type="radio" name="{uid}-scope" value="partial" aria-label={language.settingsShellDataScopePartial} bind:group={scope} />
                    <span>{language.settingsShellDataScopePartial}</span>
                </label>
                {#if scope === 'partial'}
                    <p data-part="settings-data-chooser-scope-note">{language.settingsShellDataScopePartialHint}</p>
                {/if}
                <p data-part="settings-data-chooser-scope-note">{language.settingsShellDataScopeRtbOnly}</p>
            {/if}
        </fieldset>

        <div data-part="settings-data-chooser-actions">
            <button type="button" class="pattern-button" data-part="settings-data-chooser-cancel" onclick={() => answer(null)}>{language.cancel}</button>
            <button type="button" class="pattern-button" data-part="settings-data-chooser-start" data-variant="confirm" onclick={start}>{language.settingsShellDataStart}</button>
        </div>
    </div>
</PatternDialog>

<style>
    [data-part="settings-data-chooser-root"] { display: grid; gap: var(--pattern-warn-gap, 0.75rem); padding: var(--pattern-warn-padding, 1rem); color: var(--nexus-text); font-family: var(--font); }
    [data-part="settings-data-chooser-heading"] { margin: 0; font-size: 1.05rem; font-weight: 600; overflow-wrap: anywhere; }
    fieldset { display: grid; gap: 0.25rem; margin: 0; padding: 0; border: 0; min-width: 0; }
    legend { padding: 0; margin-bottom: 0.25rem; font-weight: 600; }
    label { display: flex; align-items: center; gap: 0.5rem; min-height: var(--nexus-touch, 2.75rem); }
    input[type="radio"] { width: 1.25rem; height: 1.25rem; flex: none; accent-color: var(--pattern-fill-confirm); }
    p { margin: 0 0 0.5rem 1.75rem; color: var(--nexus-text-secondary); overflow-wrap: anywhere; }
    [data-part="settings-data-chooser-scope-note"] { margin-left: 0; }
    [data-part="settings-data-chooser-encrypt"] { display: grid; gap: 0.25rem; margin-left: 1.75rem; min-width: 0; }
    [data-part="settings-data-chooser-encrypt"] p { margin: 0 0 0.25rem 0; }
    [data-part="settings-data-chooser-encrypt"] input[type="checkbox"] { width: 1.25rem; height: 1.25rem; flex: none; accent-color: var(--pattern-fill-confirm); }
    [data-part="settings-data-chooser-password-label"] { display: grid; gap: 0.25rem; align-items: stretch; color: var(--nexus-text-secondary); }
    [data-part="settings-data-chooser-password-label"] > input { min-height: var(--nexus-touch, 2.75rem); padding: 0 0.75rem; color: var(--nexus-text); background: var(--nexus-surface-flat); border: 1px solid var(--nexus-field-border); border-radius: var(--radius-field); font: inherit; }
    [data-part="settings-data-chooser-password-label"] > input[aria-invalid="true"] { border-color: var(--pattern-fill-danger, currentColor); }
    [data-part="settings-data-chooser-password-label"] > input:focus-visible { outline: var(--nexus-focus-ring-width, 2px) solid var(--nexus-ring); outline-offset: var(--nexus-focus-ring-offset, 2px); }
    [data-part="settings-data-chooser-password-problem"] { color: var(--nexus-text); font-weight: 600; }
    fieldset:disabled { opacity: 0.7; }
    [data-part="settings-data-chooser-actions"] { display: flex; gap: var(--pattern-warn-gap, 0.75rem); justify-content: flex-end; }
    [data-part="settings-data-chooser-actions"] > :global(.pattern-button) { flex: 1 1 0; }
</style>
