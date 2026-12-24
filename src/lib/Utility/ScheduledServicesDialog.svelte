<script lang="ts">
    import { language } from 'src/lang'
    import { closeHeldServices, heldServices } from 'src/ts/process/utility/schedules/heldRunServices.svelte'
    import PatternDialog from '../Nexus/pattern/PatternDialog.svelte'
    import ScheduledReplyServices from './ScheduledReplyServices.svelte'

    // The held-servers dialog (MC-16195): each scheduled run that ended without a reply, with what its report says of its MCP
    // servers, or, when no report could be sent, the servers and tools the approval log let it through to (MC-16196).
    const uid = $props.id()
    const text = $derived(language.scheduledRuns)
    const buttonClass = 'min-h-[44px] rounded-md border border-darkborderc px-3 text-sm text-textcolor hover:bg-darkbutton'
</script>

<PatternDialog labelId="{uid}-title" role="dialog" cancelSafe oncancel={closeHeldServices}>
    <div class="flex min-w-0 flex-col gap-4 p-4 text-textcolor" data-testid="scheduled-services-dialog">
        <h2 id="{uid}-title" tabindex="-1" data-pattern-initial class="text-2xl font-bold [overflow-wrap:anywhere]">{text.servicesDialogTitle}</h2>
        <ul class="flex flex-col gap-2">
            {#each heldServices.runs as held (held.run)}
                <li class="flex min-w-0 flex-col gap-1 rounded-md border border-darkborderc p-3" data-testid="scheduled-services-item">
                    {#if held.name !== ''}
                        <span class="min-w-0 font-bold [overflow-wrap:anywhere]">{held.name}</span>
                    {/if}
                    {#if 'summary' in held}
                        <ScheduledReplyServices member={held.summary} />
                    {:else}
                        <p class="text-sm text-textcolor2">{text.servicesLetThrough}</p>
                        <ul class="flex flex-col gap-1 text-sm [overflow-wrap:anywhere]">
                            {#each held.log as server, index (index)}
                                <li data-testid="scheduled-services-log-server">
                                    <span>{server.name === null ? text.serviceRemovedName : server.name}</span>
                                    <span class="text-textcolor2">{server.tools.join(', ')}</span>
                                </li>
                            {/each}
                        </ul>
                    {/if}
                </li>
            {/each}
        </ul>
        {#if heldServices.unlisted > 0}
            <p class="text-sm text-textcolor2" data-testid="scheduled-services-unlisted">{text.servicesNotListed(heldServices.unlisted)}</p>
        {/if}
        <div class="flex justify-end">
            <button type="button" class={buttonClass} data-testid="scheduled-services-close" onclick={closeHeldServices}>{language.uiCommon.close}</button>
        </div>
    </div>
</PatternDialog>
