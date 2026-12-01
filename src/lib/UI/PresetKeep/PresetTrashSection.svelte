<script lang="ts">
    import { untrack } from 'svelte'
    import { ChevronDownIcon, ChevronRightIcon } from '@lucide/svelte'
    import { language } from 'src/lang'
    import { backCloseHandler, registerBackHandler } from 'src/ts/backHandlers'
    import { DBState } from 'src/ts/stores.svelte'
    import type { MarkerHeads } from 'src/ts/storage/presetKeep/adapter'
    import { liveIdSet } from 'src/ts/storage/presetKeep/core'
    import type { IndexRow } from 'src/ts/storage/presetKeep/layout'
    import { confirmDeleteForever, confirmEmptyTrash, openTrashList, restoreListedTrash } from 'src/ts/storage/presetKeep/listActions'
    import { deleteNotice, listNotice, trashItems, trashRestoreNotice, type PresetKeepNoticeKey, type TrashItem } from 'src/ts/storage/presetKeep/view'

    // The Recently deleted list. Collapsed it does nothing; expanded it purges what is past the retention (once, after the
    // preset list is loaded), then lists the markers whose id is not live. One `busy` flag covers Restore, Delete
    // permanently and Delete all from the confirm to the result, and only the newest read is applied.
    let expanded = $state(false)
    let busy = $state(false)
    let loaded = $state(false)
    let blocked = $state(false)
    let rows = $state.raw<IndexRow[]>([])
    let heads = $state.raw<MarkerHeads>({ names: new Map(), unreadable: new Set() })
    let status = $state<{ key: PresetKeepNoticeKey; ok: boolean } | null>(null)

    const live = $derived(liveIdSet(DBState.db.botPresets))
    const liveKey = $derived(live === null ? null : JSON.stringify([...live].sort()))
    // The visible items follow the live list: a preset that came back or went away shows at once.
    const items = $derived(live === null ? [] : trashItems(rows, live, heads, Date.now()))

    const buttonClass = 'min-h-11 rounded-md border border-solid border-darkborderc px-3 hover:bg-selected cursor-pointer disabled:cursor-default disabled:opacity-50'

    let readSeq = 0
    // The live-id key the last read was started under; an effect run with the same key starts no read.
    let readKey: string | null | undefined = undefined

    function say(key: PresetKeepNoticeKey | null, ok: boolean): void {
        status = key === null ? null : { key, ok }
    }

    async function read(purge: boolean): Promise<void> {
        const mine = ++readSeq
        readKey = liveKey
        const result = await openTrashList({ purge })
        if (mine !== readSeq) return
        loaded = true
        if (result.ok === true) {
            rows = result.rows
            heads = result.heads
            blocked = false
            return
        }
        rows = []
        blocked = true
        say(listNotice(result), false)
    }

    $effect(() => {
        if (!expanded) {
            readKey = undefined
            return
        }
        const key = liveKey
        untrack(() => {
            if (readKey === undefined) {
                void read(true)
            } else if (key !== readKey) {
                void read(false)
            }
        })
    })

    $effect(() => {
        if (!expanded) return
        return registerBackHandler(backCloseHandler({
            isOpen: () => expanded,
            snapshot: () => expanded,
            close: () => { expanded = false },
        }))
    })

    function toggle(): void {
        expanded = !expanded
        if (!expanded) {
            status = null
            loaded = false
        }
    }

    function nameOf(item: TrashItem): string {
        return item.name !== null && item.name !== '' ? item.name : language.unnamedPreset
    }

    async function guarded(work: () => Promise<void>): Promise<void> {
        if (busy) return
        busy = true
        try {
            await work()
            await read(false)
        } finally {
            busy = false
        }
    }

    function restore(item: TrashItem): Promise<void> {
        return guarded(async () => {
            const result = await restoreListedTrash(item)
            say(trashRestoreNotice(result), result.ok)
        })
    }

    function deleteForever(item: TrashItem): Promise<void> {
        return guarded(async () => {
            const result = await confirmDeleteForever(item.pid, nameOf(item), rows)
            say(deleteNotice(result), result.ok)
        })
    }

    function deleteAll(): Promise<void> {
        return guarded(async () => {
            const result = await confirmEmptyTrash(rows)
            say(deleteNotice(result), result.ok)
        })
    }
</script>

<section data-part="preset-trash" class="mt-2 border-t border-solid border-0 border-darkborderc pt-2">
    <button type="button" data-part="preset-trash-toggle" class="flex min-h-11 w-full items-center gap-1 text-textcolor cursor-pointer" aria-expanded={expanded} onclick={toggle}>
        {#if expanded}
            <ChevronDownIcon size={16} aria-hidden="true" />
        {:else}
            <ChevronRightIcon size={16} aria-hidden="true" />
        {/if}
        {language.presetRecentlyDeleted}
    </button>
    {#if expanded}
        <div class="flex flex-col gap-2 text-textcolor">
            <p class="m-0 text-sm text-textcolor2">{language.presetRecentlyDeletedHint}</p>
            {#if status}
                <p role="status" data-part="preset-trash-status" class="m-0 text-sm {status.ok ? 'text-textcolor2' : 'text-draculared'}">{language[status.key]}</p>
            {/if}
            <ul class="m-0 flex list-none flex-col gap-1 p-0">
                {#each items as item (item.pid)}
                    <li data-part="preset-trash-row" class="flex flex-wrap items-center gap-2 rounded-md border border-solid border-darkborderc p-2">
                        <span class="min-w-0 flex-1 text-sm">
                            <span class="block">{nameOf(item)}</span>
                            <span class="block text-textcolor2">{language.presetDeletedDaysAgo(item.daysAgo)}</span>
                        </span>
                        <button type="button" data-part="preset-trash-restore" class={buttonClass} disabled={busy} onclick={() => void restore(item)}>{language.presetKeepRestore}</button>
                        <button type="button" data-part="preset-trash-delete-forever" class="{buttonClass} text-draculared" disabled={busy} onclick={() => void deleteForever(item)}>{language.presetDeleteForever}</button>
                    </li>
                {/each}
            </ul>
            {#if loaded && !blocked && items.length === 0}
                <p data-part="preset-trash-none" class="m-0 text-sm text-textcolor2">{language.presetRecentlyDeletedEmpty}</p>
            {/if}
            <button type="button" data-part="preset-trash-delete-all" class="{buttonClass} self-start text-draculared" disabled={busy || blocked || items.length === 0} onclick={() => void deleteAll()}>{language.presetTrashEmpty}</button>
            <p data-part="preset-trash-note" class="m-0 text-sm text-textcolor2">{language.presetKeepLocalNote}</p>
        </div>
    {/if}
</section>
