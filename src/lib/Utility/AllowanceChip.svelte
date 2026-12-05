<script lang="ts">
    import { language } from 'src/lang'
    import { endUtilityAllowance, getUtilityAllowance } from 'src/ts/process/utility/utilityConversation.svelte'

    /**
     * Shown only while the live run of the open conversation holds an "allow for this reply" permission. It names the
     * classes in words and ends the permission on press; it has no timer because the permission lasts one reply.
     */
    const classes = $derived(getUtilityAllowance())
    const label = $derived(language.utility.allowance.chip(
        classes.map((cap) => cap === 'workspace-delete' ? language.utility.allowance.deletes : language.utility.allowance.writes).join(', '),
    ))
</script>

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
