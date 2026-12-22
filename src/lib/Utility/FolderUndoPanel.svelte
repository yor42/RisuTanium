<script lang="ts">
    import { language } from 'src/lang'
    import type { UndoLine, UndoPart } from 'src/ts/process/mcp/folder/folderUndoUi'
    import { folderUndoPanelBlocked, type FolderUndoController } from './folderUndoRun.svelte'

    /**
     * The result line and the conflict panel of one undo surface, inline under its list. A file name is hostile text: it is
     * interpolated as text in its own isolated run. While a reply in the workspace runs (or, for a grant's panel, any run of
     * its subject), Restore anyway and Skip are off; Cancel and Close stay on and release the pre-check's pins.
     */
    let { controller }: { controller: FolderUndoController } = $props()

    const text = $derived(language.utility.workspaces)
    const open = $derived(controller.panel)
    const blocked = $derived(open !== null && folderUndoPanelBlocked(open))
    const buttonClass = 'min-h-[44px] rounded-md border border-darkborderc px-3 text-sm text-textcolor hover:bg-darkbutton disabled:cursor-not-allowed disabled:opacity-50'
</script>

{#snippet parts(items: UndoPart[])}
    {#each items as part}{#if part.path}<bdi class="font-mono break-all">{part.text}</bdi>{:else}{part.text}{/if}{/each}
{/snippet}

{#snippet row(line: UndoLine)}
    <div class="min-w-0 break-words {line.row ? 'pl-3' : ''} {line.tone === 'warn' ? 'text-draculared' : 'text-textcolor'}" data-testid="folder-undo-line">{@render parts(line.parts)}</div>
{/snippet}

{#if controller.lines.length > 0}
    <div class="flex flex-col gap-1 text-sm" role="status" data-testid="folder-undo-status">
        {#each controller.lines as line}
            {@render row(line)}
        {/each}
    </div>
{/if}

{#if open !== null}
    <div class="flex flex-col gap-2 rounded-md border border-darkborderc bg-darkbg p-3 text-sm" role="group" aria-label={open.view.title ?? text.folderUndo} data-testid="folder-undo-panel">
        {#if open.view.title !== null}
            <div class="font-bold text-textcolor">{open.view.title}</div>
        {/if}
        {#if open.view.body !== null}
            <div class="text-textcolor2">{open.view.body}</div>
        {/if}
        {#each open.view.rows as line}
            {@render row(line)}
        {/each}
        <div class="flex flex-wrap gap-2">
            {#if open.view.choices}
                <button type="button" class={buttonClass} disabled={blocked || open.executing} data-testid="folder-undo-restore-anyway" onclick={() => controller.choose('restore-anyway')}>{text.folderUndoRestoreAnyway}</button>
                <button type="button" class={buttonClass} disabled={blocked || open.executing} data-testid="folder-undo-skip" onclick={() => controller.choose('skip')}>{text.folderUndoSkipConflicting}</button>
                <button type="button" class={buttonClass} data-testid="folder-undo-cancel" onclick={() => controller.cancel()}>{language.cancel}</button>
            {:else}
                <button type="button" class={buttonClass} data-testid="folder-undo-close" onclick={() => controller.cancel()}>{language.uiCommon.close}</button>
            {/if}
        </div>
    </div>
{/if}
