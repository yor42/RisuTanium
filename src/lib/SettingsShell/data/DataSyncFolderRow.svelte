<script lang="ts">
    import { tick } from 'svelte'
    import { get } from 'svelte/store'
    import { language } from '../../../lang'
    import { coversPage } from '../../../ts/alertEscape'
    import { alertStore } from '../../../ts/stores.svelte'
    import { isDesktopTransport } from '../../../ts/storage/tauriByteTransport'
    import type { SyncFolderStatus } from '../../../ts/drive/sync/syncNative'
    import type { SettingContext } from '../../../ts/setting/types'
    import { hostState } from '../../../ts/syncFolder/hostState.svelte'
    import { STATUS_TEXTS } from '../../../ts/syncFolder/texts'
    import { returnFocus } from '../../Nexus/pattern/patternFocus'

    // The page hands every shell component the same props; this row needs none of them.
    let { ctx: _ctx }: { ctx?: SettingContext } = $props()

    const texts = language.syncFolder
    const uid = $props.id()
    const reasonId = `${uid}-reason`
    const desktop = isDesktopTransport()

    let status = $state.raw<SyncFolderStatus | null>(null)
    let loading = $state(false)
    let primary = $state<HTMLButtonElement>()
    let secondary = $state<HTMLButtonElement>()
    let reading = 0

    const running = $derived(hostState.running)
    const unusable = $derived(status === null ? null : STATUS_TEXTS[status.state])
    /** Chosen, but set-up never finished. */
    const unfinished = $derived(status !== null && status.state === 'bound' && !status.paired)
    const label = $derived(
        running ? texts.syncing
            : !desktop || status?.state === 'none' ? texts.chooseFolder
                : unfinished ? texts.finishSetup : texts.sync,
    )
    const chooseShown = $derived(unfinished || status?.state === 'unreadable')
    const unavailable = $derived(!desktop || running || loading)

    async function refresh(): Promise<void> {
        const mine = ++reading
        try {
            const flow = await import('../../../ts/syncFolder/flow.svelte')
            const next = await flow.readFolderStatus()
            if (mine === reading) status = next
        } catch (error) {
            // The press reads the state again and says what is wrong.
            console.warn('The state of the sync folder was not read', error instanceof Error ? error.name : '')
            if (mine === reading) status = null
        }
    }

    // On mount, and again after every press ends, whichever row started it.
    $effect(() => {
        if (desktop && !running) void refresh()
    })

    async function press(kind: 'press' | 'choose'): Promise<void> {
        if (unavailable) return
        loading = true
        let flow: typeof import('../../../ts/syncFolder/flow.svelte')
        try {
            // Both chunks load before anything starts, so no question or restart screen ever waits for one that does not load.
            flow = await import('../../../ts/syncFolder/flow.svelte')
            await flow.loadSyncHost()
        } catch (error) {
            const { alertError } = await import('../../../ts/alert')
            alertError(error instanceof Error ? error : String(error))
            return
        } finally {
            loading = false
        }
        await (kind === 'choose' ? flow.chooseAnotherFolder() : flow.pressSync())
        await tick()
        // Focus comes back only when it was lost with the last dialog, never from a control the person has moved to.
        const active = document.activeElement
        if ((active !== null && active !== document.body) || coversPage(get(alertStore).type)) return
        const pressed = kind === 'choose' ? secondary : primary
        if (!returnFocus(pressed)) returnFocus(primary ?? secondary)
    }
</script>

<div class="flex flex-col" data-sync-row>
    {#if unusable !== null}
        <p class="text-sm text-(--settings-text) mb-2" data-sync-state>{unusable()}</p>
    {/if}
    {#if unusable === null}
        <button
            bind:this={primary}
            type="button"
            class={['self-start min-h-11 px-4 rounded-md bg-(--settings-raised) text-(--settings-text) hover:bg-(--settings-hover) mb-2', { 'opacity-60': unavailable }]}
            data-part="settings-data-action"
            data-sync-action="press"
            aria-disabled={unavailable ? 'true' : undefined}
            aria-describedby={desktop ? undefined : reasonId}
            onclick={() => press('press')}
        >{label}</button>
    {/if}
    {#if chooseShown}
        <button
            bind:this={secondary}
            type="button"
            class={['self-start min-h-11 px-4 rounded-md bg-(--settings-raised) text-(--settings-text) hover:bg-(--settings-hover) mb-2', { 'opacity-60': unavailable }]}
            data-part="settings-data-action"
            data-sync-action="choose"
            aria-disabled={unavailable ? 'true' : undefined}
            onclick={() => press('choose')}
        >{texts.chooseAnotherFolder}</button>
    {/if}
    {#if !desktop}
        <p id={reasonId} class="text-sm text-(--settings-text-2) mb-2" data-sync-reason>{texts.folder.desktopOnly}</p>
    {/if}
    <div role="status" aria-live="polite" class="text-sm text-(--settings-text-2)" data-sync-last>
        {#each hostState.lastResult ?? [] as line, index (index)}
            <p>{line}</p>
        {/each}
    </div>
</div>
