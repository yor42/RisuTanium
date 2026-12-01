<script lang="ts">
    import { onMount } from 'svelte'
    import { XIcon } from '@lucide/svelte'
    import { language } from 'src/lang'
    import { backCloseHandler, registerBackHandler } from 'src/ts/backHandlers'
    import { DBState } from 'src/ts/stores.svelte'
    import { resolveKeepTarget } from 'src/ts/storage/presetKeep/deleteFlow'
    import { confirmDeletePoint, confirmRestorePoint, readPointList, saveManualPoint } from 'src/ts/storage/presetKeep/listActions'
    import { deleteNotice, listNotice, manualNotice, restorePointNotice, type PointItem, type PresetKeepNoticeKey } from 'src/ts/storage/presetKeep/view'

    // The restore points of one preset, opened by its id. Every action resolves the preset by id when it runs, and one
    // `busy` flag keeps a second action from starting while one runs.
    interface Props {
        pid: string
        onclose: () => void
    }

    let { pid, onclose }: Props = $props()

    let items = $state.raw<PointItem[]>([])
    let loaded = $state(false)
    let blocked = $state(false)
    let busy = $state(false)
    let closed = $state(false)
    let status = $state<{ key: PresetKeepNoticeKey; ok: boolean } | null>(null)
    let closeButton = $state<HTMLButtonElement | undefined>()
    // Only the newest read is applied.
    let readSeq = 0

    const name = $derived(resolveKeepTarget(DBState.db, pid)?.slot.name || language.unnamedPreset)

    const buttonClass = 'min-h-11 rounded-md border border-solid border-darkborderc px-3 hover:bg-selected cursor-pointer disabled:cursor-default disabled:opacity-50'

    function timeText(at: number): string {
        return new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
    }

    function say(key: PresetKeepNoticeKey | null, ok: boolean): void {
        status = key === null ? null : { key, ok }
    }

    async function reload(): Promise<void> {
        const mine = ++readSeq
        const result = await readPointList(pid)
        if (mine !== readSeq) return
        loaded = true
        if (result.ok === true) {
            items = result.items
            blocked = false
            return
        }
        items = []
        blocked = true
        say(listNotice(result), false)
    }

    // The sheet is not closed until the flag is set, so Back answers true only for a press that actually closed it.
    function closeSheet(): void {
        closed = true
        onclose()
    }

    $effect(() => registerBackHandler(backCloseHandler({
        isOpen: () => !closed,
        snapshot: () => closed,
        close: closeSheet,
    })))

    onMount(() => {
        closeButton?.focus()
        void reload()
    })

    async function save(): Promise<void> {
        if (busy) return
        busy = true
        try {
            const result = await saveManualPoint(pid)
            say(manualNotice(result), result.ok)
            await reload()
        } finally {
            busy = false
        }
    }

    async function restore(item: PointItem): Promise<void> {
        if (busy) return
        busy = true
        try {
            const result = await confirmRestorePoint(pid, item.n, timeText(item.at))
            say(restorePointNotice(result), result.ok)
            if (result.ok === true || result.reason !== 'cancelled') await reload()
        } finally {
            busy = false
        }
    }

    async function remove(item: PointItem): Promise<void> {
        if (busy) return
        busy = true
        try {
            const result = await confirmDeletePoint(pid, item.n)
            say(deleteNotice(result), result.ok)
            if (result.ok === true || result.reason !== 'cancelled') await reload()
        } finally {
            busy = false
        }
    }
</script>

<div data-part="preset-keep-sheet" class="absolute inset-0 z-50 flex items-end justify-center bg-black/40 p-3 sm:items-center">
    <div role="dialog" aria-labelledby="preset-keep-title" class="flex max-h-full w-full max-w-md flex-col gap-3 overflow-y-auto rounded-md border border-solid border-darkborderc bg-darkbg p-4 text-textcolor">
        <div class="flex items-center gap-2">
            <h2 id="preset-keep-title" class="m-0 flex-1 text-lg font-bold">{language.presetRestorePoints}: {name}</h2>
            <button bind:this={closeButton} type="button" data-part="preset-keep-close" class="flex min-h-11 min-w-11 items-center justify-center rounded-md hover:bg-selected cursor-pointer" aria-label={language.uiCommon.close} onclick={closeSheet}>
                <XIcon size={18} aria-hidden="true" />
            </button>
        </div>
        <button type="button" data-part="preset-keep-save" class={buttonClass} disabled={busy || blocked} onclick={() => void save()}>{language.presetRestorePointSave}</button>
        {#if status}
            <p role="status" data-part="preset-keep-status" class="m-0 text-sm {status.ok ? 'text-textcolor2' : 'text-draculared'}">{language[status.key]}</p>
        {/if}
        <ul class="m-0 flex list-none flex-col gap-1 p-0">
            {#each items as item (item.n)}
                <li data-part="preset-keep-row" class="flex flex-wrap items-center gap-2 rounded-md border border-solid border-darkborderc p-2">
                    <span class="min-w-0 flex-1 text-sm">
                        <span class="block">{timeText(item.at)}</span>
                        <span class="block text-textcolor2">{language[item.labelKey]}</span>
                    </span>
                    <button type="button" data-part="preset-keep-restore" class={buttonClass} disabled={busy} onclick={() => void restore(item)}>{language.presetKeepRestore}</button>
                    <button type="button" data-part="preset-keep-delete" class="{buttonClass} text-draculared" disabled={busy} onclick={() => void remove(item)}>{language.presetRestorePointDelete}</button>
                </li>
            {/each}
        </ul>
        {#if loaded && !blocked && items.length === 0}
            <p data-part="preset-keep-empty" class="m-0 text-sm text-textcolor2">{language.presetRestorePointsEmpty}</p>
        {/if}
        <p data-part="preset-keep-note" class="m-0 text-sm text-textcolor2">{language.presetKeepLocalNote}</p>
    </div>
</div>
