<script lang="ts">
    import { dataActionItem } from '../../../ts/setting/dataShellSettingsData'
    import { dataSheetState, runDataAction } from '../../../ts/setting/dataSheets.svelte'
    import type { SettingContext } from '../../../ts/setting/types'
    import { getLabel } from '../../../ts/setting/utils'

    // The page hands every shell component the same props; this row needs none of them.
    let { ctx: _ctx }: { ctx?: SettingContext } = $props()

    const item = dataActionItem('data.pluginImport')

    // The run reports every outcome through its own notices, including the one for a page that cannot save, so the row stays visible there.
    async function importPluginData(): Promise<void> {
        await runDataAction(async () => { await (await import('../../../ts/pluginImport/run')).runPluginImport() })
    }
</script>

<div class="flex flex-col">
    <button
        type="button"
        class="self-start min-h-11 px-4 rounded-md bg-(--settings-raised) text-(--settings-text) hover:bg-(--settings-hover) mb-2"
        data-part="settings-data-action"
        aria-disabled={dataSheetState.running ? 'true' : undefined}
        onclick={importPluginData}
    >{getLabel(item)}</button>
</div>
