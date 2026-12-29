<script lang="ts">
    import { onDestroy } from 'svelte'
    import { ChevronDown, ChevronRight } from '@lucide/svelte'
    import { language } from '../../../lang'
    import { matchesModuleRef } from '../../../ts/process/moduleRefs'
    import {
        notInstalledCount, personaSetRefsFor, readPersonaModuleSets, setPersonaModule, type PersonaModuleSetWrite,
    } from '../../../ts/process/personaModuleSets'
    import { DBState } from '../../../ts/stores.svelte'
    import { postToast } from '../../../ts/toast/toastHost.svelte'
    import { createWindowHost } from '../../../ts/windowing/windowHost.svelte'
    import { matchingModulePositions, moduleRowKeys } from '../../Setting/Pages/Module/moduleListWindow'
    import Check from '../../UI/GUI/CheckInput.svelte'
    import WindowedSegment from '../../UI/Windowed/WindowedSegment.svelte'

    /** The search field appears from this many installed modules. */
    const SEARCH_FROM = 8
    /** A one-line checkbox row before it is measured. */
    const ROW_FALLBACK_PX = 44

    interface Props {
        personaId: string
    }

    let { personaId }: Props = $props()

    const uid = $props.id()
    let open = $state(false)
    let query = $state('')

    // Every read goes through the format reader; an unreadable value gets a notice and no checklist, and is never written.
    const unreadable = $derived(readPersonaModuleSets(DBState.db.risutaniumPersonaModules).kind === 'unreadable')
    const refs = $derived(personaSetRefsFor(DBState.db.risutaniumPersonaModules, personaId))
    const refSet = $derived<ReadonlySet<string>>(new Set(refs))
    const modules = $derived(DBState.db.modules ?? [])
    // Counts the installed modules the set turns on, so refs to modules that are not installed do not inflate it.
    const onCount = $derived(modules.filter((row) => matchesModuleRef(row, refSet)).length)
    const missing = $derived(notInstalledCount(modules, refs))
    const searchable = $derived(modules.length >= SEARCH_FROM)
    // Only the rows near the view are mounted. A row is keyed by its module, so a search never changes a key.
    const rowKeys = $derived(moduleRowKeys(modules))
    const moduleByKey = $derived(new Map(rowKeys.map((key, index) => [key, modules[index]])))
    const shownKeys = $derived(matchingModulePositions(modules, searchable ? query.trim() : '').map((index) => rowKeys[index]))
    let listRoot = $state<HTMLElement | null>(null)
    const windowHost = createWindowHost({ root: () => listRoot })
    onDestroy(() => windowHost.dispose())

    function report(result: PersonaModuleSetWrite): void {
        switch (result) {
            case 'written':
            case 'unchanged':
                return
            case 'unreadable':
                postToast({ kind: 'warning', text: language.settingsShellPersonaModulesUnreadable })
                return
            case 'tooMany':
                postToast({ kind: 'warning', text: language.settingsShellPersonaModulesTooMany })
                return
            case 'invalid':
            case 'gone':
                postToast({ kind: 'error', text: language.settingsShellPersonaModulesFailed })
                return
        }
    }

    /** Bumped on a refused write: the checkboxes are rebuilt so none keeps a state the stored set does not hold. */
    let rebuild = $state(0)

    function toggle(row: { id: string, namespace?: string }, on: boolean): void {
        const result = setPersonaModule(DBState.db, personaId, row, on)
        report(result)
        if (result !== 'written' && result !== 'unchanged') {
            rebuild += 1
        }
    }
</script>

<div class="flex flex-col gap-2" data-part="settings-persona-modules">
    <button type="button" class="min-h-11 flex items-center gap-2 text-left text-(--settings-text) risu-focus-ring" aria-expanded={open} aria-controls="{uid}-body" onclick={() => { open = !open }}>
        {#if open}
            <ChevronDown size={18} aria-hidden="true" />
        {:else}
            <ChevronRight size={18} aria-hidden="true" />
        {/if}
        <span>{language.settingsShellPersonaModules}</span>
        {#if !unreadable}
            <span class="text-sm text-(--settings-text-2)">{language.settingsShellPersonaModulesOn(onCount)}</span>
        {/if}
    </button>
    {#if open}
        <div id="{uid}-body" class="flex flex-col gap-2">
            {#if unreadable}
                <p class="text-sm text-(--settings-text-2)">{language.settingsShellPersonaModulesUnreadable}</p>
            {:else}
                <p class="text-xs text-(--settings-text-2)">{language.settingsShellPersonaModulesHint}</p>
                {#if missing > 0}
                    <p class="text-sm text-(--settings-text-2)">{language.settingsShellPersonaModulesMissing(missing)}</p>
                {/if}
                {#if searchable}
                    <input type="text" autocomplete="off" class="min-h-11 px-3 rounded-md border border-(--settings-border-subtle) bg-transparent text-(--settings-text) focus:border-(--settings-border-strong) focus:outline-hidden risu-focus-ring" aria-label={language.settingsShellPersonaModulesSearch} placeholder={language.settingsShellPersonaModulesSearch} bind:value={query} />
                {/if}
                <div bind:this={listRoot}>
                    {#key rebuild}
                        <WindowedSegment host={windowHost} tag="ul" class="flex flex-col gap-1" keys={shownKeys} height={{ fallback: ROW_FALLBACK_PX }} item={moduleRow} />
                    {/key}
                </div>
            {/if}
        </div>
    {/if}
</div>

{#snippet moduleRow(key: string)}
    {@const row = moduleByKey.get(key)}
    {#if row}
        <Check className="min-h-11 break-words" label={row.name} bind:check={() => matchesModuleRef(row, refSet), (value) => toggle(row, value)}>{row.name}</Check>
    {/if}
{/snippet}
