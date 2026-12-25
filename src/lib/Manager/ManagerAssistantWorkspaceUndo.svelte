<script lang="ts">
    import { onDestroy, untrack } from 'svelte'
    import { language } from 'src/lang'
    import FolderUndoPanel from 'src/lib/Utility/FolderUndoPanel.svelte'
    import { createFolderUndoController, folderUndoBlocked, folderUndoBusy, loadFolderUndoModules } from 'src/lib/Utility/folderUndoRun.svelte'
    import { appDateFormat } from 'src/ts/appIntl.svelte'
    import type { FolderUndoItem, FolderUndoScope } from 'src/ts/process/mcp/folder/folderUndo'
    import { itemParts } from 'src/ts/process/mcp/folder/folderUndoUi'
    import { groupUndoByRun, isScheduledItem, nodeWorkspaceUndoAddress, type UndoListRow } from 'src/ts/process/utility/nodeWorkspace/nodeWorkspaceUndoList'
    import { heldRuns } from 'src/ts/process/utility/schedules/heldRunChanges.svelte'

    /**
     * The Undo history of one assistant's Node workspace. It is mounted only while the workspace switch is on. The journal is read
     * only through `listFolderUndo` after `loadFolderUndoModules()`, which also loads the state `folderUndoBlocked` reads, and every
     * restore goes through the controller's pre-check. The list keeps the journal's own order; nothing here re-sorts by time.
     */
    interface Props {
        id: string
        /** The detail's busy flag: no Undo starts while it is set. */
        disabled?: boolean
    }

    let { id, disabled = false }: Props = $props()

    const manager = language.utility.manager
    const text = $derived(language.utility.workspaces)
    const address = $derived(nodeWorkspaceUndoAddress(id))
    let rows = $state.raw<UndoListRow[]>([])
    let epoch = $state(0)
    let listToken = 0
    const controller = createFolderUndoController(() => { epoch++ })

    async function loadRecent(ws: string, canon: string, token: number): Promise<void> {
        let next: UndoListRow[] = []
        try {
            const loaded = await loadFolderUndoModules()
            if (loaded === null || token !== listToken) {
                return
            }
            const listing = await loaded.undo.listFolderUndo(ws, canon)
            next = listing.status === 'ok' ? groupUndoByRun(listing.items, listing.olderGone) : []
        }
        catch (error) {
            console.error(error)
        }
        if (token === listToken) {
            rows = next
        }
    }

    // The listing is taken again after any undo, whenever a reply of this workspace starts or ends (and when the modules
    // finish loading), and whenever the held-runs notice's runs or count change, so an open list shows a scheduled run that has
    // just failed; the latest listing wins.
    $effect(() => {
        const target = address
        void epoch
        void heldRuns.runs
        void heldRuns.unlisted
        const token = ++listToken
        if (target === null) {
            rows = []
            return
        }
        void folderUndoBlocked(target.ws)
        untrack(() => { void loadRecent(target.ws, target.canon, token) })
    })

    onDestroy(() => {
        listToken++
        controller.destroy()
    })

    const blocked = $derived(address === null || folderUndoBlocked(address.ws))
    const waiting = $derived(blocked && rows.some((row) => row.kind === 'group' ? row.replyable : row.item.undoable === 'yes'))

    function start(scope: FolderUndoScope, subject: 'reply' | 'run' = 'reply'): void {
        if (address === null || disabled || folderUndoBlocked(address.ws) || folderUndoBusy()) {
            return
        }
        void controller.start(address.ws, scope, `node-undo:${address.ws}`, subject)
    }

    const timeFormat = $derived(appDateFormat({ dateStyle: 'short', timeStyle: 'short' }))
    const buttonClass = 'risu-focus-ring min-h-11 rounded-md border border-darkborderc bg-darkbg px-3 py-2 text-left text-textcolor hover:bg-selected/30 disabled:opacity-50 [overflow-wrap:anywhere]'
</script>

{#snippet scheduledLabel()}
    <span class="text-sm text-textcolor2" data-testid="manager-node-undo-scheduled" data-part="manager-node-undo-status">{manager.nodeUndoScheduledRun}</span>
{/snippet}

{#snippet itemRow(item: FolderUndoItem, grouped: boolean)}
    <li class="flex flex-wrap items-center gap-2 rounded-md border border-darkborderc px-3 py-2 {grouped ? 'ml-3' : ''}" data-testid="manager-node-undo-row" data-part="manager-node-undo-row">
        <div class="flex min-w-0 flex-1 flex-col">
            <span class="text-sm text-textcolor2" data-testid="manager-node-undo-time" data-part="manager-node-undo-time">{timeFormat.format(item.at)}</span>
            {#if !grouped && isScheduledItem(item)}
                {@render scheduledLabel()}
            {/if}
            <span class="break-words">{#each itemParts(item) as part}{#if part.path}<bdi class="font-mono break-all">{part.text}</bdi>{:else}{part.text}{/if}{/each}</span>
            {#if item.undoable === 'no-live-effect'}
                <span class="text-sm text-textcolor2" data-testid="manager-node-undo-status" data-part="manager-node-undo-status">{manager.nodeUndoUndone}</span>
            {:else if item.undoable === 'no-copy'}
                <span class="text-sm text-draculared" data-testid="manager-node-undo-status" data-part="manager-node-undo-status">{manager.nodeUndoNoCopy}</span>
            {:else if item.undoable === 'copy-unreadable'}
                <span class="text-sm text-draculared" data-testid="manager-node-undo-status" data-part="manager-node-undo-status">{text.folderUndoCopyUnreadable}</span>
            {/if}
        </div>
        {#if item.undoable === 'yes'}
            <button type="button" class={buttonClass} disabled={disabled || blocked || folderUndoBusy()} onclick={() => start({ kind: 'step', id: item.id })} data-testid="manager-node-undo-button">{text.folderUndo}</button>
        {/if}
    </li>
{/snippet}

<div class="flex flex-col gap-2" data-testid="manager-node-undo" data-part="manager-node-undo">
    {#if rows.length > 0}
        <h3 class="font-bold text-textcolor">{text.folderRecentChanges}</h3>
        {#if waiting}
            <p class="text-sm text-textcolor2" data-testid="manager-node-undo-waiting" data-part="manager-node-undo-status">{manager.nodeUndoWaiting}</p>
        {/if}
        <ul class="flex flex-col gap-2" data-testid="manager-node-undo-list">
            {#each rows as row (row.kind === 'group' ? `run:${row.run}` : row.item.id)}
                {#if row.kind === 'group'}
                    {@const scheduled = isScheduledItem(row.items[0])}
                    <li class="flex flex-col gap-2" data-testid="manager-node-undo-run" data-part="manager-node-undo-run">
                        {#if scheduled}
                            {@render scheduledLabel()}
                        {/if}
                        {#if row.replyable}
                            <button type="button" class="{buttonClass} self-start" disabled={disabled || blocked || folderUndoBusy()} onclick={() => start({ kind: 'reply', run: row.run }, scheduled ? 'run' : 'reply')} data-testid="manager-node-undo-reply">{scheduled ? manager.nodeUndoThisRun : text.folderUndoThisReply}</button>
                        {/if}
                        <ul class="flex flex-col gap-2">
                            {#each row.items as item (item.id)}
                                {@render itemRow(item, true)}
                            {/each}
                        </ul>
                    </li>
                {:else}
                    {@render itemRow(row.item, false)}
                {/if}
            {/each}
        </ul>
    {/if}
    <FolderUndoPanel {controller} />
</div>
