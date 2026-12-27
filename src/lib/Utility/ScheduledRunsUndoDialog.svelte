<script lang="ts">
    import { language } from 'src/lang'
    import { closeHeldRuns, heldRuns, settleHeldRun } from 'src/ts/process/utility/schedules/heldRunChanges.svelte'
    import { isNodeServer } from 'src/ts/platform'
    import PatternDialog from '../Nexus/pattern/PatternDialog.svelte'
    import ScheduledRunFoldersUndo from './ScheduledRunFoldersUndo.svelte'
    import ScheduledRunUndoRow from './ScheduledRunUndoRow.svelte'

    // The held-runs dialog (MC-15723): each failed scheduled run that changed files, with its own Undo. Closing it keeps the runs
    // still listed in the notice; closing the notice leaves them undoable in each assistant's Recent folder changes until the
    // journal evicts them. Close is always available: closing unmounts the rows, which release their pre-check tickets, and an
    // execution already under way finishes on its own.
    const uid = $props.id()
    const text = $derived(language.scheduledRuns)
    const buttonClass = 'min-h-[44px] rounded-md border border-darkborderc px-3 text-sm text-textcolor hover:bg-darkbutton'
</script>

<PatternDialog labelId="{uid}-title" role="dialog" cancelSafe oncancel={closeHeldRuns}>
    <div class="flex min-w-0 flex-col gap-4 p-4 text-textcolor" data-testid="scheduled-runs-undo-dialog">
        <h2 id="{uid}-title" tabindex="-1" data-pattern-initial class="text-2xl font-bold [overflow-wrap:anywhere]">{text.runsChangedTitle}</h2>
        <ul class="flex flex-col gap-2">
            {#each heldRuns.runs as held (held.run)}
                <li class="flex min-w-0 flex-col gap-1 rounded-md border border-darkborderc p-3" data-testid="scheduled-runs-undo-item">
                    <span class="min-w-0 font-bold [overflow-wrap:anywhere]">{held.text}</span>
                    {#if held.name !== ''}
                        <span class="min-w-0 text-sm text-textcolor2 [overflow-wrap:anywhere]">{held.name}</span>
                    {/if}
                    {#if isNodeServer}
                    <ScheduledRunUndoRow
                        assistantId={held.assistantId}
                        run={held.run}
                        subject="run"
                        undoLabel={language.utility.workspaces.folderUndo}
                        goneText={text.runUndoGoneSub('')}
                        oncontrol={(control) => { if (control !== 'undo') settleHeldRun(held.run) }}
                    />
                    {:else}
                    <ScheduledRunFoldersUndo
                        assistantId={held.assistantId}
                        run={held.run}
                        subject="run"
                        onfolders={(folders) => { if (!folders.some((folder) => folder.control === 'undo')) settleHeldRun(held.run) }}
                    />
                    {/if}
                </li>
            {/each}
        </ul>
        {#if heldRuns.unlisted > 0}
            <p class="text-sm text-textcolor2" data-testid="scheduled-runs-undo-unlisted">{text.runsNotListed(heldRuns.unlisted)}</p>
        {/if}
        <div class="flex justify-end">
            <button type="button" class={buttonClass} data-testid="scheduled-runs-undo-close" onclick={closeHeldRuns}>{language.uiCommon.close}</button>
        </div>
    </div>
</PatternDialog>