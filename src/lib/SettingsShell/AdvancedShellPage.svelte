<script lang="ts">
    import type { Component } from 'svelte'
    import { ADVANCED_SHELL_SECTIONS } from '../../ts/setting/advancedShellSettingsData'
    import type { SettingContext } from '../../ts/setting/types'
    import { settingsLabel } from '../../ts/settingsShell/settingsPages'
    import OwnPrograms from '../Setting/Pages/Advanced/OwnPrograms.svelte'
    import PrivateNetworkControls from '../Setting/Pages/Advanced/PrivateNetworkControls.svelte'
    import RememberedPrograms from '../Setting/Pages/Advanced/RememberedPrograms.svelte'
    import ToolApprovalLog from '../Setting/Pages/Advanced/ToolApprovalLog.svelte'
    import WorkspaceToolGrants from '../Setting/Pages/Advanced/WorkspaceToolGrants.svelte'
    import ShellSectionsPage from './ShellSectionsPage.svelte'

    // These are the normal Advanced page's own components. The private-network controls take the row's context, the
    // others no props.
    const components: Record<string, Component<{ ctx: SettingContext }>> = { PrivateNetworkControls }
    const plainComponents: Record<string, Component<Record<string, never>>> = {
        WorkspaceToolGrants, OwnPrograms, RememberedPrograms, ToolApprovalLog,
    }
    // They draw with scheme utilities, so the page wraps each in a scheme host.
    const schemeHosted: ReadonlySet<string> = new Set([...Object.keys(components), ...Object.keys(plainComponents)])

    let sectionsPage = $state<ReturnType<typeof ShellSectionsPage>>()

    /** Opens whatever hides the row and returns its element; null when the page has no such row. */
    export async function reveal(rowId: string): Promise<HTMLElement | null> {
        return sectionsPage ? sectionsPage.reveal(rowId) : null
    }
</script>

<div class="flex flex-col gap-6" data-part="settings-advanced-page">
    <p class="text-sm text-(--settings-text-2)" data-part="settings-advanced-calm">{settingsLabel('settingsShellAdvCalm')}</p>
    <ShellSectionsPage bind:this={sectionsPage} sections={ADVANCED_SHELL_SECTIONS} {components} {plainComponents} {schemeHosted} />
</div>
