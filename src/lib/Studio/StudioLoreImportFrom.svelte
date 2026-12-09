<script lang="ts">
    import { ArchiveIcon, ChevronLeftIcon, SearchIcon, TriangleAlertIcon, UserIcon } from '@lucide/svelte'
    import { onDestroy, onMount } from 'svelte'
    import { afterFlush } from '../../ts/afterFlush'
    import { language } from '../../lang'
    import {
        listLoreImportSources,
        readLoreImportSource,
        type LoreImportCandidate,
        type LoreImportSourceItem,
        type LoreImportSourceRead,
    } from '../../ts/studio/edit/loreBulk'
    import type { ObjEntry } from '../../ts/studio/history/objectListOps'

    // The import-from-character dialog: pick one character, then tick the entries to bring in. It reads one source at a
    // time and keeps only the copies it was handed; `onimport` writes through the list, which checks the surface again.
    interface Props {
        // The open character, left out of the choices; null for a module.
        excludeChaId: string | null
        onimport: (entries: ObjEntry[]) => void
        onclose: () => void
        // Tests replace the reads.
        listSources?: (excludeChaId: string | null) => LoreImportSourceItem[]
        readSource?: (chaId: string) => Promise<LoreImportSourceRead>
    }

    let { excludeChaId, onimport, onclose, listSources = listLoreImportSources, readSource = readLoreImportSource }: Props = $props()

    const sources = $derived(listSources(excludeChaId))
    let query = $state('')
    const shown = $derived.by(() => {
        const needle = query.trim().toLowerCase()
        return needle === '' ? sources : sources.filter((item) => item.name.toLowerCase().includes(needle))
    })

    type Step =
        | { kind: 'choose' }
        | { kind: 'busy'; name: string }
        | { kind: 'error'; name: string; text: string }
        | { kind: 'pick'; name: string; candidates: LoreImportCandidate[] }
    let step = $state.raw<Step>({ kind: 'choose' })
    let ticked = $state<Record<number, boolean>>({})
    const tickedCount = $derived(step.kind === 'pick' ? step.candidates.filter((_candidate, at) => ticked[at] === true).length : 0)

    let dialog = $state<HTMLElement | undefined>()
    let firstFocus = $state<HTMLElement | undefined>()
    // A read that was superseded or outlived the dialog shows nothing.
    let read = 0
    onDestroy(() => { read++ })
    onMount(() => { firstFocus?.focus() })

    async function choose(item: LoreImportSourceItem): Promise<void> {
        const mine = ++read
        step = { kind: 'busy', name: item.name }
        void afterFlush().then(() => firstFocus?.focus())
        const result = await readSource(item.chaId)
        if (mine !== read) return
        if (result.status === 'ok') {
            ticked = {}
            step = { kind: 'pick', name: item.name, candidates: result.candidates }
        } else if (result.status === 'restricted') {
            step = { kind: 'error', name: item.name, text: language.studioLoreImportFromRestricted }
        } else {
            step = { kind: 'error', name: item.name, text: language.studioLoreImportFromFailed(result.reason) }
        }
    }

    function backToChoose(): void {
        read++
        step = { kind: 'choose' }
        void afterFlush().then(() => firstFocus?.focus())
    }

    function setAll(on: boolean): void {
        if (step.kind !== 'pick') return
        const next: Record<number, boolean> = {}
        if (on) step.candidates.forEach((_candidate, at) => { next[at] = true })
        ticked = next
    }

    function importTicked(): void {
        if (step.kind !== 'pick' || tickedCount === 0) return
        onimport(step.candidates.filter((_candidate, at) => ticked[at] === true).map((candidate) => candidate.entry))
    }

    function onKey(event: KeyboardEvent): void {
        if (event.isComposing || event.keyCode === 229) return
        if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            onclose()
            return
        }
        if (event.key !== 'Tab' || dialog === undefined) return
        const items = Array.from(dialog.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled)'))
        if (items.length === 0) return
        const first = items[0]
        const last = items[items.length - 1]
        if (event.shiftKey && document.activeElement === first) {
            event.preventDefault()
            last.focus()
        } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault()
            first.focus()
        }
    }

    const buttonClass = 'min-h-11 rounded-md border border-darkborderc px-3 hover:bg-selected cursor-pointer disabled:cursor-default disabled:opacity-50'
</script>

<div class="fixed inset-0 z-50 flex items-end justify-center bg-bgcolor/60 sm:items-center" data-part="studio-lore-import-from-backdrop">
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
    <div
        bind:this={dialog}
        role="dialog"
        aria-modal="true"
        aria-label={language.studioLoreImportFrom}
        tabindex="-1"
        data-part="studio-lore-import-from-dialog"
        class="flex max-h-[80vh] w-full max-w-md flex-col gap-2 overflow-y-auto rounded-t border border-darkborderc bg-bgcolor p-3 sm:rounded"
        onkeydown={onKey}
    >
        <h3 class="font-bold">{language.studioLoreImportFrom}</h3>
        {#if step.kind === 'choose'}
            <label class="relative flex items-center">
                <SearchIcon size={16} class="pointer-events-none absolute start-3 text-textcolor2" aria-hidden="true" />
                <input bind:this={firstFocus} bind:value={query} data-part="studio-lore-import-from-search" type="search" aria-label={language.studioLoreImportFromSearch} placeholder={language.studioLoreImportFromSearch} class="min-h-11 w-full rounded-md border border-darkborderc bg-darkbg ps-9 pe-3 text-textcolor" autocomplete="off" />
            </label>
            {#if shown.length === 0}
                <p data-part="studio-lore-import-from-none" class="text-sm text-textcolor2">{language.studioLoreImportFromNone}</p>
            {/if}
            <ul class="flex flex-col" data-part="studio-lore-import-from-sources">
                {#each shown as item (item.chaId)}
                    <li>
                        <button type="button" data-part="studio-lore-import-from-source" data-cha-id={item.chaId} class="flex min-h-11 w-full min-w-0 cursor-pointer items-center gap-2 rounded px-2 text-start hover:bg-selected" onclick={() => { void choose(item) }}>
                            {#if item.archived}<ArchiveIcon size={16} class="shrink-0" aria-hidden="true" />{:else}<UserIcon size={16} class="shrink-0" aria-hidden="true" />{/if}
                            <span class="min-w-0 flex-1 truncate">{item.name}</span>
                            {#if item.archived}<span data-part="studio-lore-import-from-archived" class="shrink-0 text-xs text-textcolor2">{language.studioLoreImportFromArchived}</span>{/if}
                        </button>
                    </li>
                {/each}
            </ul>
        {:else}
            <div class="flex min-w-0 items-center gap-1">
                <button bind:this={firstFocus} type="button" data-part="studio-lore-import-from-back" class="flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-md hover:bg-selected" aria-label={language.studioLoreImportFromBack} onclick={backToChoose}><ChevronLeftIcon size={18} aria-hidden="true" /></button>
                <span class="min-w-0 flex-1 truncate font-bold">{step.name}</span>
            </div>
        {/if}
        <div role="status" aria-live="polite" data-part="studio-lore-import-from-status" class="flex min-w-0 flex-col gap-2">
            {#if step.kind === 'busy'}
                <p data-part="studio-lore-import-from-busy" class="flex items-center gap-2 text-sm text-textcolor2">
                    <span class="size-4 shrink-0 animate-spin rounded-full border-2 border-darkborderc border-t-selected" aria-hidden="true"></span>{language.studioLoreImportFromBusy}
                </p>
            {:else if step.kind === 'error'}
                <p data-part="studio-lore-import-from-error" class="flex items-start gap-2 text-sm text-draculared"><TriangleAlertIcon size={16} class="mt-0.5 shrink-0" aria-hidden="true" /><span class="min-w-0 break-words">{step.text}</span></p>
            {:else if step.kind === 'pick' && step.candidates.length === 0}
                <p data-part="studio-lore-import-from-empty" class="text-sm text-textcolor2">{language.studioLoreImportFromNoEntries}</p>
            {/if}
        </div>
        {#if step.kind === 'pick' && step.candidates.length > 0}
            <div class="flex flex-wrap items-center gap-2">
                <span data-part="studio-lore-import-from-count" class="me-auto text-sm text-textcolor2">{language.studioLoreImportFromPicked(tickedCount, step.candidates.length)}</span>
                <button type="button" data-part="studio-lore-import-from-all" class={buttonClass} onclick={() => setAll(true)}>{language.studioLoreSelectAll}</button>
                <button type="button" data-part="studio-lore-import-from-none-picked" class={buttonClass} onclick={() => setAll(false)}>{language.studioLoreSelectNone}</button>
            </div>
            <ul class="flex flex-col">
                {#each step.candidates as candidate, at (at)}
                    <li>
                        <label class="flex min-h-11 min-w-0 cursor-pointer items-center gap-2 rounded px-2 hover:bg-selected">
                            <input type="checkbox" data-part="studio-lore-import-from-entry" class="size-5 shrink-0" checked={ticked[at] === true} onchange={(event) => { ticked[at] = event.currentTarget.checked }} />
                            <span class="flex min-w-0 flex-1 flex-col">
                                <span class="min-w-0 truncate">{candidate.name ?? language.sidebarUi.unnamedLore}</span>
                                {#if candidate.folderName !== null}
                                    <span class="min-w-0 truncate text-xs text-textcolor2">{candidate.folderName === '' ? language.sidebarUi.unnamedFolder : candidate.folderName}</span>
                                {/if}
                            </span>
                        </label>
                    </li>
                {/each}
            </ul>
        {/if}
        <div class="flex flex-wrap justify-end gap-2">
            <button type="button" data-part="studio-lore-import-from-cancel" class="min-h-11 rounded bg-darkbutton px-3 hover:bg-selected cursor-pointer" onclick={onclose}>{language.cancel}</button>
            {#if step.kind === 'pick'}
                <button type="button" data-part="studio-lore-import-from-apply" class="{buttonClass} bg-selected" disabled={tickedCount === 0} onclick={importTicked}>{language.studioLoreImportFromCount(tickedCount)}</button>
            {/if}
        </div>
    </div>
</div>
