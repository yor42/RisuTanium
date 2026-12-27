<script lang="ts">
    import { onDestroy } from 'svelte'
    import { language } from 'src/lang'
    import type { GrantSubject } from 'src/ts/process/mcp/folder/folderGrants'
    import { replyUndoParts } from 'src/ts/process/mcp/folder/folderUndoUi'
    import { scheduledReplyFolders, type ScheduledReplyFolder } from 'src/ts/process/utility/schedules/scheduleToolReport'
    import FolderUndoPanel from './FolderUndoPanel.svelte'
    import { createFolderUndoController, folderGrantUndoBlocked, folderGrantUndoEpoch, folderUndoBusy, loadFolderUndoModules } from './folderUndoRun.svelte'

    // The Undo controls of one scheduled run of the desktop app: one for each folder it changed, since an undo works on one folder.
    // A folder whose copies or access are gone says so; one whose changes were all undone shows nothing.
    let { assistantId, run, subject = 'reply', onfolders }: {
        assistantId: string
        run: string
        /** The word the texts use for what is undone. */
        subject?: 'reply' | 'run'
        /** Called with each answer read for this run, never for the initial empty state. */
        onfolders?: (folders: ScheduledReplyFolder[]) => void
    } = $props()

    const sub = $derived<GrantSubject>({ kind: 'assistant', id: assistantId })
    const words = $derived(language.utility.workspaces)
    let epoch = $state(0)
    let folders = $state.raw<ScheduledReplyFolder[]>([])
    let token = 0
    const controller = createFolderUndoController(() => { epoch++ })

    // Read again after an undo here or on another surface, and when a run of the assistant starts or ends.
    $effect(() => {
        void epoch
        void folderGrantUndoEpoch()
        void folderGrantUndoBlocked(sub)
        const mine = ++token
        void loadFolderUndoModules()
        scheduledReplyFolders(assistantId, run).then((found) => {
            if (mine === token) {
                folders = found
                onfolders?.(found)
            }
        }, (error) => {
            console.error(error)
            if (mine === token) {
                folders = []
            }
        })
    })

    onDestroy(() => controller.destroy())

    function undo(folder: ScheduledReplyFolder): void {
        if (folderGrantUndoBlocked(sub) || folderUndoBusy()) {
            return
        }
        void controller.startGrant(sub, folder.rootKey, { kind: 'reply', run }, `reply:${run}:${folder.rootKey}`, subject)
    }

    const goneText = $derived(subject === 'run' ? language.scheduledRuns.runUndoGoneSub('') : language.scheduledRuns.replyUndoGone)
    const undoButton = 'min-h-[44px] rounded-md border border-darkborderc px-3 text-sm text-textcolor hover:bg-darkbutton disabled:cursor-not-allowed disabled:opacity-50'
</script>

{#each folders as folder (folder.rootKey)}
    {#if folder.control === 'undo'}
        <div>
            <button type="button" class={undoButton} disabled={folderGrantUndoBlocked(sub) || folderUndoBusy()} data-testid="scheduled-folder-undo-button" onclick={() => undo(folder)}>{#if subject === 'reply' && folder.alias !== null}{#each replyUndoParts(folder.alias) as part}{#if part.path}<bdi class="font-mono break-all">{part.text}</bdi>{:else}{part.text}{/if}{/each}{:else}{words.folderUndo}{#if folder.alias !== null}: <bdi class="font-mono break-all">{folder.alias}</bdi>{/if}{/if}</button>
        </div>
    {:else}
        <div class="text-sm text-textcolor2" data-testid="scheduled-folder-undo-gone">{#if folder.alias !== null}<bdi class="font-mono break-all">{folder.alias}</bdi>: {/if}{goneText}</div>
    {/if}
{/each}
<FolderUndoPanel controller={controller} />
