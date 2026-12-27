<script lang="ts">
    import { language } from 'src/lang'
    import { endUtilityAllowance, getUtilityAllowance, utilityConversation } from 'src/ts/process/utility/utilityConversation.svelte'
    import AutoApproveChip from './AutoApproveChip.svelte'

    /**
     * Shown only while the live run of the open conversation holds an "allow for this reply" permission. It names the
     * classes in words and ends the permission on press; it has no timer because the permission lasts one reply. The conversation's auto-approve
     * choice has its own chip beside it.
     */
    const classes = $derived(getUtilityAllowance())

    // Both server classes read "server tools", listed once.
    function classWord(cap: string): string {
        if (cap === 'workspace-delete') return language.utility.allowance.deletes
        if (cap === 'folder-write') return language.utility.allowance.folderChanges
        if (cap === 'folder-delete') return language.utility.allowance.folderDeletes
        if (cap === 'network-mcp' || cap === 'stdio-call') return language.utility.allowance.servers
        return language.utility.allowance.writes
    }

    const label = $derived(language.utility.allowance.chip(
        [...new Set(classes.map(classWord))].join(', '),
    ))
</script>

<AutoApproveChip chatKey={`${utilityConversation.mode}:${utilityConversation.conversationId}`} assistantId={utilityConversation.assistantId} />
{#if classes.length > 0}
    <div class="ml-auto flex items-center gap-2 rounded-md border border-darkborderc bg-darkbg px-3 text-sm text-textcolor" role="status" data-testid="utility-allowance">
        <span data-testid="utility-allowance-text">{label}</span>
        <button
            type="button"
            class="min-h-11 rounded-md border border-darkborderc bg-transparent px-3 text-textcolor2 hover:bg-darkbutton risu-focus-ring"
            aria-label={language.utility.allowance.endLabel}
            data-testid="utility-allowance-end"
            onclick={endUtilityAllowance}
        >{language.utility.allowance.end}</button>
    </div>
{/if}
