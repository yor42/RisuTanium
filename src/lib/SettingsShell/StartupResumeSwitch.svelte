<script lang="ts">
    import { language } from '../../lang'
    import { defaultAssistant } from '../../ts/process/utility/assistants/assistantModel'
    import { canStartHybrid } from '../../ts/process/utility/assistants/hybridPersona'
    import { pageStorageModeStore } from '../../ts/storage/pageStorageMode'
    import { DBState } from '../../ts/stores.svelte'
    import { hybridEntryVisible } from '../Utility/hybridEntry'
    import { readStartupResume, writeStartupResume } from '../Utility/startupResumePref'

    /**
     * The device switch for the startup resume. It shows only where the resume can act: Hybrid is visible on this page
     * and a default assistant exists. The value is this device's storage, never the profile, so it is read once on
     * mount and written on toggle and never touches `DBState`. Hiding the switch leaves a stored "on" armed.
     */
    const uid = $props.id()
    let on = $state(readStartupResume())
    const visible = $derived(
        hybridEntryVisible({ visibleModes: DBState.db.visibleModes, hideUnusedModes: DBState.db.hideUnusedModes }, $pageStorageModeStore)
        && defaultAssistant() !== undefined,
    )

    // A default whose preset has no persona cannot start Hybrid, so the launch does not resume it; the switch says so.
    const standing = $derived(defaultAssistant())
    const blocked = $derived(standing?.id != null && !canStartHybrid(standing.id))

    function toggle(): void {
        on = !on
        writeStartupResume(on)
    }
</script>

{#if visible}
    <section class="flex flex-col gap-1 mb-6" data-part="settings-startup-resume">
        <div class="flex flex-wrap items-center gap-2">
            <button
                type="button"
                role="switch"
                class="flex items-center justify-between gap-3 px-3 min-h-11 grow rounded-md bg-(--settings-raised) text-(--settings-text)"
                aria-checked={on}
                aria-describedby="{uid}-help"
                data-part="settings-startup-resume-switch"
                onclick={toggle}
            >
                <span>{language.settingsShellStartupResume}</span>
                <span class="w-10 h-6 rounded-full border border-(--settings-border-strong) flex items-center px-0.5" class:bg-(--settings-selected)={on} class:justify-end={on} aria-hidden="true">
                    <span class="w-5 h-5 rounded-full bg-(--settings-swatch)"></span>
                </span>
            </button>
            <span class="rounded-md border border-(--settings-border-subtle) px-2 text-xs text-(--settings-text-2)" data-part="settings-device-chip">{language.chatShellOnThisDevice}</span>
        </div>
        <p id="{uid}-help" class="text-sm text-(--settings-text-2)" data-part="settings-startup-resume-help">{language.settingsShellStartupResumeHelp}</p>
        {#if blocked}
            <p class="text-sm text-(--settings-text-2)" data-part="settings-startup-resume-reason">{language.utility.manager.startupResumeNeedsPersona}</p>
        {/if}
    </section>
{/if}
