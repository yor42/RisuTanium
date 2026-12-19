<script lang="ts">
    import { language } from 'src/lang'
    import { defaultAssistant } from 'src/ts/process/utility/assistants/assistantModel'
    import { canStartHybrid } from 'src/ts/process/utility/assistants/hybridPersona'
    import { pageStorageModeStore } from 'src/ts/storage/pageStorageMode'
    import { DBState, settingsOpen } from 'src/ts/stores.svelte'
    import { studioOpen } from 'src/ts/studio/studioOpen'
    import { hybridEntryVisible } from '../Utility/hybridEntry'
    import { readStartupResume, writeStartupResume } from '../Utility/startupResumePref'

    /**
     * The manager's copy of the startup-resume switch, shown beside the default assistant. It reads and writes the same device
     * preference as the Settings switch (`startupResumePref`), never `DBState`, and shows the same reason line when the default
     * assistant cannot start Hybrid.
     */
    const uid = $props.id()
    let on = $state(readStartupResume())
    // Settings and Studio open over the mounted manager, and Settings can change the preference there; the cover lifting
    // re-reads it so this switch never shows the value from before.
    $effect(() => {
        if ($settingsOpen || $studioOpen) return
        on = readStartupResume()
    })
    const standing = $derived(defaultAssistant())
    const visible = $derived(
        hybridEntryVisible({ visibleModes: DBState.db.visibleModes, hideUnusedModes: DBState.db.hideUnusedModes }, $pageStorageModeStore)
        && standing !== undefined,
    )
    const blocked = $derived(standing?.id != null && !canStartHybrid(standing.id))

    function toggle(): void {
        on = !on
        writeStartupResume(on)
    }
</script>

{#if visible}
    <div class="flex flex-col gap-1" data-testid="manager-startup-resume" data-part="manager-startup-resume">
        <button
            type="button"
            role="switch"
            class="risu-focus-ring flex min-h-11 w-full items-center justify-between gap-3 rounded-md border px-3 py-2 text-left text-textcolor {on ? 'border-borderc bg-selected/30' : 'border-darkborderc bg-darkbg'}"
            aria-checked={on}
            aria-describedby="{uid}-help"
            data-testid="manager-startup-resume-switch"
            data-part="manager-switch"
            onclick={toggle}
        >
            <span class="min-w-0 [overflow-wrap:anywhere]">{language.settingsShellStartupResume}</span>
            <span class="flex h-6 w-10 shrink-0 items-center rounded-full border border-borderc px-0.5 {on ? 'justify-end bg-selected' : ''}" aria-hidden="true" data-part="manager-switch-track">
                <span class="h-5 w-5 rounded-full bg-textcolor" data-part="manager-switch-thumb"></span>
            </span>
        </button>
        <p id="{uid}-help" class="text-sm text-textcolor2" data-part="manager-startup-resume-help">{language.settingsShellStartupResumeHelp}</p>
        {#if blocked}
            <p class="text-sm text-textcolor2" data-testid="manager-startup-resume-reason" data-part="manager-startup-resume-reason">{language.utility.manager.startupResumeNeedsPersona}</p>
        {/if}
    </div>
{/if}
