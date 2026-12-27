<script lang="ts">
    // Test-only: the real AlertComp, TaskHost, AlertInertScope and SyncHost wired as App.svelte wires them, with a page
    // behind them.
    import AlertComp from '../Others/AlertComp.svelte'
    import TaskHost from '../Nexus/pattern/TaskHost.svelte'
    import AlertInertScope from '../UI/GUI/AlertInertScope.svelte'
    import SyncHost from './SyncHost.svelte'
    import { alertStore } from '../../ts/stores.svelte'
    import { coversPage } from '../../ts/alertEscape'
    import { hostState } from '../../ts/syncFolder/hostState.svelte'
</script>

<AlertInertScope>
    <button type="button" data-test="page">Page</button>
</AlertInertScope>
{#if $alertStore.type !== 'none'}
    <AlertComp />
{/if}
<TaskHost yielded={coversPage($alertStore.type)} />
{#if hostState.screen !== null}
    <SyncHost yielded={coversPage($alertStore.type)} />
{/if}
