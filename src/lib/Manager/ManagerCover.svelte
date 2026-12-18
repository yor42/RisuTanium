<script lang="ts">
    import { get } from 'svelte/store'
    import { backCloseHandler, registerBackHandler } from 'src/ts/backHandlers'
    import { closeManager, managerOpen, watchManagerVisibility } from 'src/ts/manager/managerOpen'
    import { pageStorageModeStore } from 'src/ts/storage/pageStorageMode'
    import { settingsOpen } from 'src/ts/stores.svelte'
    import { studioOpen } from 'src/ts/studio/studioOpen'
    import { utilityVisible } from '../Utility/utilityGate'

    // Settings and Studio open over the manager without unmounting it: it is only hidden and inert, so its view, its
    // draft and its dialog host are the same when they close.
    const shown = $derived($managerOpen && utilityVisible($pageStorageModeStore))
    const covered = $derived($settingsOpen || $studioOpen)

    // A page that stops offering Utility closes the manager with nothing said.
    $effect(() => watchManagerVisibility())

    // While the flag is set the manager can be left with Back before the lazy chunk has mounted and registered its own
    // layers. It registers when the flag rises, so it sits above every handler registered before the open and below the
    // screen's layers, and Settings or Studio opened later sit above it.
    $effect(() => {
        if (!$managerOpen) return
        return registerBackHandler(backCloseHandler({
            isOpen: () => get(managerOpen),
            snapshot: () => get(managerOpen),
            close: closeManager,
        }))
    })

    // A chunk that cannot load (offline, rotated after a deploy) closes the manager and reports the failure, so the screen
    // underneath stays usable.
    async function loadScreen() {
        try {
            return await import('./ManagerScreen.svelte')
        } catch (error) {
            closeManager()
            const { alertError } = await import('src/ts/alert')
            alertError(error instanceof Error ? error : String(error))
            throw error
        }
    }
</script>

{#if shown}
    <div data-testid="manager-cover" style:display={covered ? 'none' : 'contents'} inert={covered}>
        {#await loadScreen() then screen}
            <screen.default />
        {:catch}
            <!-- loadScreen has already closed the manager and reported the failure. -->
        {/await}
    </div>
{/if}
