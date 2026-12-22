<script module lang="ts">
    // The engine loads once for every row of the section, and only when a row first lists.
    let engine: Promise<typeof import('src/ts/process/mcp/folder/folderUndo')> | null = null
    function undoEngine(): Promise<typeof import('src/ts/process/mcp/folder/folderUndo')> {
        engine ??= import('src/ts/process/mcp/folder/folderUndo').catch((error: unknown) => {
            engine = null
            throw error
        })
        return engine
    }
</script>

<script lang="ts">
    import { onDestroy, untrack } from 'svelte'
    import { language } from 'src/lang'
    import FolderUndoPanel from 'src/lib/Utility/FolderUndoPanel.svelte'
    import { createFolderUndoController, folderGrantUndoBlocked, folderGrantUndoEpoch, folderUndoBusy, loadFolderUndoModules } from 'src/lib/Utility/folderUndoRun.svelte'
    import { folderGrantsSnapshot } from 'src/ts/manager/assistantFolders.svelte'
    import { folderGrantRunCount, grantAlias, type FolderGrantView, type GrantSubject } from 'src/ts/process/mcp/folder/folderGrants'
    import type { FolderUndoItem } from 'src/ts/process/mcp/folder/folderUndo'
    import { itemParts } from 'src/ts/process/mcp/folder/folderUndoUi'

    /**
     * The recent changes of one granted folder and their Undo. The list is read whether or not it is open, so the parent can
     * tell whether Remove would end an Undo; the engine modules load only when the list is opened, and the controls stay off
     * until then. The Undo itself is the controller's `startGrant`, which re-checks the live grant and every run of the subject.
     */
    interface Props {
        subject: GrantSubject
        row: FolderGrantView
        disabled?: boolean
        /** Told whenever the listing changes: whether some change of this folder can be undone. */
        onundoable: (value: boolean) => void
    }

    let { subject, row, disabled = false, onundoable }: Props = $props()

    const text = $derived(language.utility.workspaces)
    let epoch = $state(0)
    let items = $state.raw<FolderUndoItem[]>([])
    let rootKey = ''
    let open = $state(false)
    let listToken = 0
    const controller = createFolderUndoController(() => { epoch++ })

    async function relist(canon: string, sub: GrantSubject, token: number): Promise<void> {
        let listed: FolderUndoItem[] = []
        let key = ''
        try {
            const undo = await undoEngine()
            key = await undo.folderRootKey(canon)
            const listing = await undo.listGrantFolderUndo(sub, key)
            listed = listing.status === 'ok' ? listing.items : []
        }
        catch (error) {
            console.error(error)
        }
        if (token !== listToken) {
            return
        }
        rootKey = key
        items = listed
        onundoable(listed.some((item) => item.undoable === 'yes'))
    }

    // A new listing starts when the grant row changes, after any undo (this row's or another surface's) and when a run of
    // the subject starts or ends. The run count and the grant snapshot are read here because they are reactive before the
    // engine modules load; the latest wins.
    $effect(() => {
        void row.id
        void row.state
        void epoch
        void folderGrantUndoEpoch()
        void folderGrantRunCount(subject)
        void folderGrantsSnapshot()
        const canon = row.canon
        const sub = subject
        const token = ++listToken
        untrack(() => { void relist(canon, sub, token) })
    })

    onDestroy(() => {
        listToken++
        controller.destroy()
    })

    function toggle(): void {
        open = !open
        if (open) {
            void loadFolderUndoModules()
        }
    }

    function undo(item: FolderUndoItem): void {
        if (disabled || folderGrantUndoBlocked(subject) || folderUndoBusy()) {
            return
        }
        void controller.startGrant(subject, rootKey, { kind: 'step', id: item.id }, `grant:${row.id}`)
    }

    const buttonClass = 'risu-focus-ring min-h-11 rounded-md border border-darkborderc bg-darkbg px-3 py-2 text-left text-textcolor hover:bg-selected/30 disabled:opacity-50 [overflow-wrap:anywhere]'
</script>

<div class="flex flex-col gap-2" data-testid="manager-folder-undo" data-part="manager-folder-undo">
    {#if items.length > 0}
        <button
            type="button"
            class={buttonClass}
            aria-expanded={open}
            aria-label={language.utility.manager.folders.recentChangesFor(grantAlias(row))}
            onclick={toggle}
            data-testid="manager-folder-undo-toggle"
        >{text.folderRecentChanges}</button>
        {#if open}
            <ul class="flex flex-col gap-2" data-testid="manager-folder-undo-list">
                {#each items as item (item.id)}
                    <li class="flex flex-wrap items-center gap-2 rounded-md border border-darkborderc px-3 py-2" data-testid="manager-folder-undo-item">
                        <div class="flex min-w-0 flex-1 flex-col">
                            <span class="break-words">{#each itemParts(item) as part}{#if part.path}<bdi class="font-mono break-all">{part.text}</bdi>{:else}{part.text}{/if}{/each}</span>
                            {#if item.undoable === 'copy-unreadable'}
                                <span class="text-sm text-draculared">{text.folderUndoCopyUnreadable}</span>
                            {/if}
                        </div>
                        {#if item.undoable === 'yes'}
                            <button type="button" class={buttonClass} disabled={disabled || folderGrantUndoBlocked(subject) || folderUndoBusy()} onclick={() => undo(item)} data-testid="manager-folder-undo-button">{text.folderUndo}</button>
                        {/if}
                    </li>
                {/each}
            </ul>
        {/if}
    {/if}
    <FolderUndoPanel {controller} />
</div>
