<script lang="ts">
    import { language } from 'src/lang'
    import type { StdioConsentAnswer, StdioConsentView } from 'src/ts/alert'
    import { isNodeProgramsPage } from 'src/ts/process/mcp/nodePrograms'

    /**
     * The dialog asking whether a program may start for MCP tools. The details (who asks, the program, each argument and
     * environment entry) come from a module or a workspace and render as text only; they scroll inside half the screen so
     * the question and the buttons stay in view however long the argument list is. Remember is the default answer and
     * carries the confirm style; it is not focused, so a stray Enter answers nothing. Remember answers `remember`,
     * This session `session`, Once `once`, Decline `decline`. A press inside the prompt's answer guard is discarded by the
     * prompt queue.
     */
    interface Props {
        view: StdioConsentView
        messageId: string
        onanswer: (message: StdioConsentAnswer) => void
    }

    let { view, messageId, onanswer }: Props = $props()

    // A Node server keeps the "This session" answer for this page load, so it ends with the server too.
    const sessionHelp = $derived(isNodeProgramsPage() ? language.alerts.mcpHostStdioConsentSessionHelp : language.alerts.mcpStdioConsentSessionHelp)

    const detailsId = $derived(`${messageId}-details`)
    const sessionHelpId = $derived(`${messageId}-session-help`)
    const onceHelpId = $derived(`${messageId}-once-help`)
</script>

<div id={messageId} class="flex flex-col gap-3 text-left" data-stdio-consent>
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <div id={detailsId} class="min-w-0 max-h-[50vh] overflow-y-auto whitespace-pre-wrap break-all [overflow-wrap:anywhere] border border-darkborderc rounded-md bg-darkbg text-textcolor font-mono text-sm leading-relaxed p-2 [unicode-bidi:isolate]" tabindex="0" role="region" aria-label={language.alerts.mcpStdioConsentDetails} data-stdio-consent-details>{view.details}</div>
    {#if view.question !== ''}
        <p class="min-w-0 text-base text-textcolor break-words" data-stdio-consent-question>{view.question}</p>
    {/if}
    <div class="flex flex-col gap-2" data-stdio-consent-actions>
        <button type="button" class="pattern-button w-full min-h-[44px]" data-variant="confirm" data-stdio-consent-default data-stdio-consent-remember onclick={() => onanswer('remember')}>{language.alerts.mcpStdioConsentRemember}</button>
        <div class="flex flex-col gap-1">
            <button type="button" class="pattern-button w-full min-h-[44px]" aria-describedby={sessionHelpId} data-stdio-consent-session onclick={() => onanswer('session')}>{language.alerts.mcpStdioConsentSession}</button>
            <span id={sessionHelpId} class="px-1 text-sm text-textcolor2" data-stdio-consent-session-help>{sessionHelp}</span>
        </div>
        <div class="flex flex-col gap-1">
            <button type="button" class="pattern-button w-full min-h-[44px]" aria-describedby={onceHelpId} data-stdio-consent-once onclick={() => onanswer('once')}>{language.alerts.mcpStdioConsentOnce}</button>
            <span id={onceHelpId} class="px-1 text-sm text-textcolor2" data-stdio-consent-once-help>{language.alerts.mcpStdioConsentOnceHelp}</span>
        </div>
        <button type="button" class="pattern-button w-full min-h-[44px]" data-variant="secondary" data-stdio-consent-decline onclick={() => onanswer('decline')}>{language.alerts.mcpStdioConsentDecline}</button>
    </div>
</div>
