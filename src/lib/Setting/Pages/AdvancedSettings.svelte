<script lang="ts">
    import { advancedSettingsItems } from "src/ts/setting/advancedSettingsData";
    import PrivateNetworkControls from "./Advanced/PrivateNetworkControls.svelte";
    import WorkspaceToolGrants from "./Advanced/WorkspaceToolGrants.svelte";
    import OwnPrograms from "./Advanced/OwnPrograms.svelte";
    import RememberedPrograms from "./Advanced/RememberedPrograms.svelte";
    import ToolApprovalLog from "./Advanced/ToolApprovalLog.svelte";
    import SettingRenderer from "../SettingRenderer.svelte";
    import { utilityVisible } from "../../Utility/utilityGate";
    import { pageStorageModeStore } from "src/ts/storage/pageStorageMode";
</script>

<PrivateNetworkControls />
{#if utilityVisible($pageStorageModeStore)}
    <WorkspaceToolGrants />
{/if}
<!-- Outside the Utility gate: modules start programs on pages that have no Utility. -->
<OwnPrograms />
{#if utilityVisible($pageStorageModeStore)}
    <RememberedPrograms />
    <ToolApprovalLog />
{/if}
<SettingRenderer items={advancedSettingsItems} />
