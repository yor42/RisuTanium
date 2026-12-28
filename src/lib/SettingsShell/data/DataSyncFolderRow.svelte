<script lang="ts">
    // The old "Backup & Files" page shows this row outside the Settings shell, which otherwise brings the colour roles.
    import '../../../styles/settings-roles.css'
    import { tick } from 'svelte'
    import { get } from 'svelte/store'
    import { language } from '../../../lang'
    import { coversPage } from '../../../ts/alertEscape'
    import { alertStore } from '../../../ts/stores.svelte'
    import { isAndroidTransport, isDesktopTransport } from '../../../ts/storage/tauriByteTransport'
    import type { SyncFolderStatus } from '../../../ts/drive/sync/syncNative'
    import type { SettingContext } from '../../../ts/setting/types'
    import { hostState } from '../../../ts/syncFolder/hostState.svelte'
    import { STATUS_TEXTS } from '../../../ts/syncFolder/texts'
    import { returnFocus } from '../../Nexus/pattern/patternFocus'

    // The shell page hands every shell component the same props; this row needs none of them.
    let { ctx: _ctx }: { ctx?: SettingContext } = $props()

    const texts = language.syncFolder
    const uid = $props.id()
    const reasonId = `${uid}-reason`
    const desktop = isDesktopTransport()
    // A phone gets the row in a measurement build only. The flag is read first, so other builds do not ask what they run on.
    const works = desktop || (import.meta.env.VITE_RISU_MEASURE === '1' && isAndroidTransport())

    let status = $state.raw<SyncFolderStatus | null>(null)
    let loading = $state(false)
    let primary = $state<HTMLButtonElement>()
    let moreOpen = $state(false)
    let reading = 0

    const moreId = `${uid}-more`
    const running = $derived(hostState.running)
    const unusable = $derived(status === null ? null : STATUS_TEXTS[status.state])
    /** Chosen, but set-up never finished. */
    const unfinished = $derived(status !== null && status.state === 'bound' && !status.paired)
    /** Set up and joined: the folder takes Check, clean-up and the rest. */
    const ready = $derived(status !== null && status.state === 'bound' && status.paired)
    const label = $derived(
        running && !hostState.upkeep ? texts.syncing
            : !works || status?.state === 'none' ? texts.chooseFolder
                : unfinished ? texts.finishSetup : texts.sync,
    )
    const chooseShown = $derived(unfinished || status?.state === 'unreadable')
    const forgetShown = $derived(unfinished || status?.state === 'unreadable')
    const unavailable = $derived(!works || running || loading)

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
        if (works && !running) void refresh()
    })

    type Kind = 'press' | 'choose' | 'clean' | 'check' | 'password' | 'rename' | 'save-list' | 'forget'

    async function press(kind: Kind, pressed: HTMLButtonElement): Promise<void> {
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
        switch (kind) {
            case 'press': await flow.pressSync(); break
            case 'choose': await flow.chooseAnotherFolder(); break
            case 'clean': await flow.pressCleanUp(); break
            case 'check': await flow.pressCheck(); break
            case 'password': await flow.pressChangePassword(); break
            case 'rename': await flow.pressRename(); break
            case 'save-list': await flow.pressSaveList(); break
            case 'forget': await flow.pressForget(); break
        }
        // The state is read before the focus moves, so it does not land on a button that this press removed.
        if (works) await refresh()
        await tick()
        // Focus comes back only when it was lost with the last dialog, never from a control the person has moved to.
        const active = document.activeElement
        if ((active !== null && active !== document.body) || coversPage(get(alertStore).type)) return
        if (!returnFocus(pressed)) returnFocus(primary)
    }

    const buttonClass = 'self-start min-h-11 px-4 rounded-md bg-(--settings-raised) text-(--settings-text) hover:bg-(--settings-hover) mb-2'
</script>

{#snippet action(kind: Kind, text: string)}
    <button
        type="button"
        class={[buttonClass, { 'opacity-60': unavailable }]}
        data-part="settings-data-action"
        data-sync-action={kind}
        aria-disabled={unavailable ? 'true' : undefined}
        onclick={(event) => press(kind, event.currentTarget)}
    >{text}</button>
{/snippet}

<div class="flex flex-col" data-sync-row>
    {#if unusable !== null}
        <p class="text-sm text-(--settings-text) mb-2" data-sync-state>{unusable()}</p>
    {/if}
    {#if unusable === null}
        <button
            bind:this={primary}
            type="button"
            class={[buttonClass, { 'opacity-60': unavailable }]}
            data-part="settings-data-action"
            data-sync-action="press"
            aria-disabled={unavailable ? 'true' : undefined}
            aria-describedby={works ? undefined : reasonId}
            onclick={(event) => press('press', event.currentTarget)}
        >{label}</button>
    {/if}
    {#if chooseShown}
        {@render action('choose', texts.chooseAnotherFolder)}
    {/if}
    {#if forgetShown}
        {@render action('forget', texts.tools.forgetFolder)}
    {/if}
    {#if ready}
        {@render action('check', texts.tools.checkRepair)}
        {#if desktop}
            {@render action('clean', texts.tools.cleanUp)}
        {/if}
        <button
            type="button"
            class={[buttonClass, { 'opacity-60': unavailable }]}
            data-part="settings-data-action"
            data-sync-more
            aria-label={texts.tools.moreLabel}
            aria-expanded={moreOpen}
            aria-controls={moreOpen ? moreId : undefined}
            aria-disabled={unavailable ? 'true' : undefined}
            onclick={() => { if (!unavailable) moreOpen = !moreOpen }}
        >{texts.tools.more}</button>
        {#if moreOpen}
            <div id={moreId} class="flex flex-col pl-4" role="group" aria-label={texts.tools.moreLabel}>
                {@render action('password', texts.tools.changePassword)}
                {@render action('rename', texts.tools.changeName)}
                {#if desktop}
                    {@render action('save-list', texts.tools.saveDeletes)}
                {/if}
                {@render action('forget', texts.tools.forgetFolder)}
            </div>
        {/if}
    {/if}
    {#if !works}
        <p id={reasonId} class="text-sm text-(--settings-text-2) mb-2" data-sync-reason>{texts.folder.desktopOnly}</p>
    {/if}
    <div role="status" aria-live="polite" class="text-sm text-(--settings-text-2)" data-sync-last>
        {#each hostState.lastResult ?? [] as line, index (index)}
            <p>{line}</p>
        {/each}
    </div>
</div>
