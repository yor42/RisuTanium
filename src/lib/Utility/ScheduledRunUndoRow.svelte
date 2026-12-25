<script lang="ts">
    import { onDestroy } from 'svelte'
    import { language } from 'src/lang'
    import { nodeWorkspaceScopeKey } from 'src/ts/process/utility/nodeWorkspace/nodeWorkspaceAddress'
    import { scheduledReplyControl, type ScheduledReplyControl } from 'src/ts/process/utility/schedules/scheduleToolReport'
    import FolderUndoPanel from './FolderUndoPanel.svelte'
    import { createFolderUndoController, folderUndoBlocked, folderUndoBusy, loadFolderUndoModules } from './folderUndoRun.svelte'

    // The Undo control of one scheduled run in one assistant's folder, shared by the scheduled reply's turn and the held-runs
    // dialog: Undo while the folder change log holds the run's copies, a line that Undo is gone while a log still records the run's
    // changes, and nothing otherwise (MC-15720). The caller decides whether the run exists on this page.
    let { assistantId, run, subject = 'reply', undoLabel = language.utility.workspaces.folderUndoThisReply, goneText = language.scheduledRuns.replyUndoGone, oncontrol }: {
        assistantId: string
        run: string
        /** The word the older-changes notice uses for this Undo (MC-16313). */
        subject?: 'reply' | 'run'
        undoLabel?: string
        goneText?: string
        /** Called with each answer the control read for this run, never for its initial hidden state. */
        oncontrol?: (control: ScheduledReplyControl) => void
    } = $props()

    let epoch = $state(0)
    let control = $state<ScheduledReplyControl>('hidden')
    let token = 0
    const controller = createFolderUndoController(() => { epoch++ })

    $effect(() => {
        const current = run
        const bound = assistantId
        void epoch
        const mine = ++token
        void loadFolderUndoModules()
        scheduledReplyControl(bound, current).then((answer) => {
            if (mine === token) {
                control = answer
                oncontrol?.(answer)
            }
        }, (error) => {
            console.error(error)
            if (mine === token) {
                control = 'hidden'
            }
        })
    })

    onDestroy(() => controller.destroy())

    const ws = $derived(nodeWorkspaceScopeKey(assistantId))

    function undoReply(): void {
        if (ws === null || folderUndoBlocked(ws) || folderUndoBusy()) {
            return
        }
        void controller.start(ws, { kind: 'reply', run }, `reply:${run}`, subject)
    }

    const undoButton = 'min-h-[44px] rounded-md border border-darkborderc px-3 text-sm text-textcolor hover:bg-darkbutton disabled:cursor-not-allowed disabled:opacity-50'
</script>

{#if control === 'undo'}
    <div>
        <button type="button" class={undoButton} disabled={ws === null || folderUndoBlocked(ws) || folderUndoBusy()} data-testid="scheduled-reply-undo-button" onclick={undoReply}>{undoLabel}</button>
    </div>
{:else if control === 'gone'}
    <div class="text-sm text-textcolor2" data-testid="scheduled-reply-undo-gone">{goneText}</div>
{/if}
<FolderUndoPanel controller={controller} />
