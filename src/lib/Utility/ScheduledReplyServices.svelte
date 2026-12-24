<script lang="ts">
    import { language } from 'src/lang'
    import { getSavedConversation } from 'src/ts/process/utility/conversations/conversationStore'
    import { readExternalMember, type ShownExternalMember } from 'src/ts/process/utility/schedules/schedExternal'

    // What went to the MCP servers of a scheduled run (MC-16193): on an imported reply, read from the saved turn, or in the
    // notice's dialog, from the member handed in. Server and tool names come from outside and are shown as text only.
    let { member, conversationId = '', turnId = '', refreshKey = '' }: { member?: ShownExternalMember, conversationId?: string, turnId?: string, refreshKey?: string } = $props()

    const text = $derived(language.scheduledRuns)

    const shown = $derived.by((): { member: ShownExternalMember | null } | null => {
        if (member !== undefined) {
            return { member }
        }
        void refreshKey
        const stored = getSavedConversation(conversationId)?.turns.find((turn) => turn.id === turnId)?.external
        return stored === undefined ? null : { member: readExternalMember(stored) }
    })

    const kb = (bytes: number): number => bytes === 0 ? 0 : Math.max(1, Math.round(bytes / 1024))

    function whyText(why: string): string {
        const words: Readonly<Record<string, string>> = language.scheduledRuns.serviceWhy
        return Object.hasOwn(words, why) ? words[why] : language.scheduledRuns.serviceWhyOther
    }
</script>

{#if shown !== null}
    <div class="mt-2 flex min-w-0 flex-col gap-1 rounded-md border border-darkborderc p-2 text-sm text-textcolor2 [overflow-wrap:anywhere]" data-testid="scheduled-reply-services">
        <span class="font-bold text-textcolor">{text.servicesHeading}</span>
        {#if shown.member === null}
            <p data-testid="scheduled-services-unreadable">{text.servicesUnreadable}</p>
        {:else}
            {#if shown.member.unread}
                <p data-testid="scheduled-services-unread">{text.servicesUnread}</p>
            {/if}
            <ul class="flex flex-col gap-1">
                {#each shown.member.servers as server, index (index)}
                    <li class="flex min-w-0 flex-col" data-testid="scheduled-service-row">
                        <span class="text-textcolor" data-testid="scheduled-service-name">{server.name === '' ? text.serviceRemovedName : server.name}</span>
                        {#if server.why !== undefined}
                            <span data-testid="scheduled-service-why">{whyText(server.why)}</span>
                        {/if}
                        {#if server.calls > 0 || server.bytes > 0}
                            <span data-testid="scheduled-service-use">{text.serviceUse(server.calls, server.failed, kb(server.bytes))}</span>
                        {/if}
                        {#if server.tools !== undefined}
                            <ul class="pl-3">
                                {#each server.tools as tool, toolIndex (toolIndex)}
                                    <li data-testid="scheduled-service-tool">{text.serviceToolUse(tool.name, tool.calls, tool.failed)}</li>
                                {/each}
                            </ul>
                        {/if}
                        {#if server.moreTools}
                            <span data-testid="scheduled-service-more">{text.servicesMoreTools(server.moreTools)}</span>
                        {/if}
                        {#if server.left}
                            <span data-testid="scheduled-service-left">{text.servicesLeftOut(server.left)}</span>
                        {/if}
                    </li>
                {/each}
            </ul>
            {#if shown.member.rest !== undefined}
                <p data-testid="scheduled-services-rest">{text.servicesRest(shown.member.rest.servers, shown.member.rest.calls, shown.member.rest.failed, kb(shown.member.rest.bytes))}</p>
            {/if}
        {/if}
    </div>
{/if}
