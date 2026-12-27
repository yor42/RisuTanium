<script lang="ts">
    import { language } from 'src/lang'
    import type { ToolApprovalView } from 'src/ts/alert'
    import { folderActionParts } from 'src/ts/process/mcp/folder/folderUndoUi'
    import { consentLabelLines } from 'src/ts/process/mcp/consentLabel'

    /**
     * The dialog of a model-driven tool call. Every string comes from a model's tool arguments and renders as text only,
     * never as markup; each path sits in its own isolated run so a bidi control in it cannot reorder the words around it.
     * The long parts (the call, an edit's replacement) show their first 400 code points until expanded and scroll inside
     * half the screen, so the buttons stay in view. Allow once answers `once`, the this-reply button (only when offered,
     * and shown in place of the server button) answers `run`, the always button (only when offered) answers `always`,
     * Deny answers `deny`: at most three action buttons and Deny. With `stopLabel`, a Stop button answers `stop` (the run owner stops the reply; the call is denied). With `laterLabel`, a last button answers `later`; with `onceBlocked`, there is no Allow once. A press inside the prompt's answer guard is discarded by the prompt queue.
     */
    interface Props {
        view: ToolApprovalView
        messageId: string
        onanswer: (message: 'once' | 'always' | 'server' | 'run' | 'deny' | 'stop' | 'later') => void
    }

    const PREVIEW_CODE_POINTS = 400

    let { view, messageId, onanswer }: Props = $props()

    let expanded = $state(false)

    const bodyId = $derived(`${messageId}-body`)
    const labelId = $derived(`${messageId}-body-label`)

    function preview(text: string, open: boolean): { text: string, clipped: boolean } {
        if (open || text.length <= PREVIEW_CODE_POINTS) {
            return { text, clipped: false }
        }
        const points = Array.from(text)
        return points.length > PREVIEW_CODE_POINTS
            ? { text: `${points.slice(0, PREVIEW_CODE_POINTS).join('')}...`, clipped: true }
            : { text, clipped: false }
    }

    // A card of an assistant folder grant names the folder and words its answers for that folder.
    const grantCard = $derived(view.grantFolder !== undefined)
    // The this-reply button names what it allows: file deletes (of the workspace or of its folder), a workspace server's tools, changes in the workspace's folder, or (otherwise) file writes.
    const runLabel = $derived(
        view.runClass === 'workspace-delete' ? language.toolApprovalAllowRunDeletes
            : view.runClass === 'network-mcp' || view.runClass === 'stdio-call' ? language.toolApprovalAllowRunServer
                : view.runClass === 'folder-write' ? (grantCard ? language.toolApprovalAllowRunGrantChanges : language.toolApprovalAllowRunFileChanges)
                    : view.runClass === 'folder-delete' ? (grantCard ? language.toolApprovalAllowRunGrantDeletes : language.toolApprovalAllowRunDeletes)
                        : language.toolApprovalAllowRunWrites,
    )
    // A file-changes card of an assistant's own workspace folder words its always button for the assistant, not the folder.
    const assistantCard = $derived(view.assistantFolder === true && !grantCard && view.runClass === 'folder-write')
    // The always button of a folder card covers file changes or deletes in that folder, not one tool.
    const alwaysLabel = $derived(
        view.runClass === 'folder-write' ? (grantCard ? language.toolApprovalAllowAlwaysGrantChanges : assistantCard ? language.toolApprovalAllowAlwaysAssistantChanges : language.toolApprovalAllowAlwaysFileChanges)
            : view.runClass === 'folder-delete' ? (grantCard ? language.toolApprovalAllowAlwaysGrantDeletes : language.toolApprovalAllowAlwaysFileDeletes)
                : view.noWorkspace === true ? language.toolApprovalAllowAlwaysNoWorkspace : language.toolApprovalAllowAlways,
    )
    const changesNote = $derived(view.changeLimit === undefined ? ''
        : view.changesNote !== undefined ? view.changesNote
        : view.runClass === 'folder-delete' ? (grantCard ? language.toolApprovalGrantDeletesNote(view.changeLimit) : language.toolApprovalFileDeletesNote(view.changeLimit))
            : grantCard ? language.toolApprovalGrantChangesNote(view.changeLimit) : assistantCard ? language.toolApprovalAssistantChangesNote(view.changeLimit) : language.toolApprovalFileChangesNote(view.changeLimit))

    // The line of a new-file card that asks although its folder allows new files without asking: one reason, never a second sentence.
    const autoReasonText = $derived(
        view.autoReason === 'exists' ? language.toolApprovalAutoCreateExists
            : view.autoReason === 'runnable' ? language.toolApprovalAutoCreateRunnable
                : view.autoReason === 'no-undo' ? language.toolApprovalAutoCreateNoUndo
                    : view.autoReason === 'spent' && view.autoLimit !== undefined ? language.toolApprovalAutoCreateSpent(view.autoLimit)
                        : '',
    )

    // Run lines are untrusted names: each shows as one line even when a caller skipped the producer's normalising.
    const runLines = $derived(consentLabelLines(view.run))
    const summary = $derived(preview(view.summary, expanded))
    const replacement = $derived(view.replacement === null ? null : preview(view.replacement, expanded))
    const collapsible = $derived(summary.clipped || (replacement?.clipped ?? false) || expanded)
</script>

<div id={messageId} class="flex flex-col gap-3 text-left" data-tool-approval>
    {#if collapsible}
        <button type="button" class="self-start min-h-[44px] px-2 text-sm text-textcolor2 underline" aria-expanded={expanded} aria-controls={bodyId} data-tool-approval-expand onclick={() => (expanded = !expanded)}>{expanded ? language.toolApprovalShowLess : language.toolApprovalShowMore}</button>
    {/if}
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <div id={bodyId} class="flex min-w-0 flex-col gap-3 max-h-[50vh] overflow-y-auto" tabindex="0" role="region" aria-labelledby={labelId} data-tool-approval-body>
        <span id={labelId} class="sr-only" data-tool-approval-body-label>{language.toolApprovalDetails}</span>
        {#if runLines.length > 0}
            <div class="flex min-w-0 flex-col text-sm text-textcolor [overflow-wrap:anywhere]" data-tool-approval-run>
                {#each runLines as line}
                    <div class="min-w-0 break-words"><bdi>{line}</bdi></div>
                {/each}
            </div>
        {/if}
        <div class="min-w-0 text-sm text-textcolor2 break-all [overflow-wrap:anywhere]" data-tool-approval-server><bdi>{view.server}</bdi></div>
        {#if view.grantFolder !== undefined}
            <div class="min-w-0 text-sm text-textcolor [overflow-wrap:anywhere]" data-tool-approval-grant-folder>{language.toolApprovalGrantFolder} <bdi>{view.grantFolder}</bdi></div>
        {/if}
        {#if view.action.length > 0}
            <div class="min-w-0 text-base text-textcolor whitespace-pre-wrap break-words [overflow-wrap:anywhere]" data-tool-approval-action>{#each view.action as part}{#if part.path}<bdi class="font-mono">{part.text}</bdi>{:else}{part.text}{/if}{/each}</div>
        {/if}
        {#if view.folder}
            {@const card = view.folder}
            <div class="min-w-0 text-base text-textcolor whitespace-pre-wrap break-words [overflow-wrap:anywhere]" data-tool-approval-action data-tool-approval-folder-action>{#each folderActionParts(card.action, card.size) as part}{#if part.path}<bdi class="font-mono">{part.text}</bdi>{:else}{part.text}{/if}{/each}</div>
        {/if}
        {#if view.instructionTarget}
            <div class="text-sm text-textcolor border border-draculared rounded-md p-2" role="note" data-tool-approval-instructions>{language.toolApprovalInstructionsWarning}</div>
        {/if}
        {#if view.folder}
            {@const card = view.folder}
            {#if card.diff !== null}
                <div class="text-sm text-textcolor2" data-tool-approval-folder-counts>{language.toolApprovalDiffCounts(card.diff.added, card.diff.removed)}</div>
                {#if card.diff.lines.length > 0}
                    <div class="flex min-w-0 flex-col border border-darkborderc rounded-md bg-darkbg font-mono text-sm leading-relaxed" data-tool-approval-folder-diff>
                        {#each card.diff.lines as line}
                            <div class="min-w-0 whitespace-pre-wrap break-all px-2 [unicode-bidi:isolate] {line.kind === 'add' ? 'bg-selected/30 text-textcolor' : line.kind === 'del' ? 'bg-draculared/20 text-textcolor' : 'text-textcolor2'}" data-diff-kind={line.kind}>{line.kind === 'add' ? '+ ' : line.kind === 'del' ? '- ' : '  '}{line.text}</div>
                        {/each}
                    </div>
                {/if}
                {#if card.diff.hidden > 0}
                    <div class="text-sm text-textcolor2" data-tool-approval-folder-more>{language.toolApprovalDiffMoreLines(card.diff.hidden)}</div>
                {/if}
            {/if}
            <div class="text-sm text-textcolor2" data-tool-approval-folder-undo>{card.undo === 'available' ? language.toolApprovalUndoAvailable : language.toolApprovalNoUndo}</div>
            {#if autoReasonText !== ''}
                <div class="text-sm text-textcolor2" role="note" data-tool-approval-auto-reason>{autoReasonText}</div>
            {/if}
            {#if card.inPlace}
                <div class="text-sm text-textcolor2" data-tool-approval-folder-in-place>{language.toolApprovalInPlaceWrite}</div>
            {/if}
        {/if}
        <div class="min-w-0 whitespace-pre-wrap break-words [overflow-wrap:anywhere] border border-darkborderc rounded-md bg-darkbg text-textcolor text-sm leading-relaxed p-2 [unicode-bidi:isolate]" data-tool-approval-summary>{summary.text}</div>
        {#if replacement !== null}
            <div class="flex min-w-0 flex-col gap-1">
                <div class="text-sm text-textcolor2">{language.toolApprovalReplacement}</div>
                {#if replacement.text === ''}
                    <div class="text-sm text-textcolor2" data-tool-approval-replacement-empty>{language.toolApprovalReplacementEmpty}</div>
                {:else}
                    <div class="min-w-0 whitespace-pre-wrap break-words [overflow-wrap:anywhere] border border-darkborderc rounded-md bg-darkbg text-textcolor text-sm leading-relaxed p-2 [unicode-bidi:isolate]" data-tool-approval-replacement>{replacement.text}</div>
                {/if}
            </div>
        {/if}
    </div>
    {#if view.capReached !== undefined}
        <div class="text-sm text-textcolor2" role="note" data-tool-approval-cap-reached>{language.toolApprovalFileChangesLimitReached(view.capReached)}</div>
    {:else if view.changeLimit !== undefined && (view.offerRun || view.offerAlways)}
        <div class="text-sm text-textcolor2" role="note" data-tool-approval-file-changes-note>{changesNote}</div>
        {#if grantCard && view.grantSession === true}
            <div class="text-sm text-textcolor2" role="note" data-tool-approval-grant-session>{language.toolApprovalGrantSessionNote}</div>
        {/if}
        {#if view.folder?.inPlaceTier && view.runClass === 'folder-write'}
            <div class="text-sm text-textcolor2" role="note" data-tool-approval-in-place-tier>{language.toolApprovalFileChangesInPlaceNote}</div>
        {/if}
    {/if}
    {#each view.notes ?? [] as note}
        <div class="min-w-0 text-sm text-textcolor [overflow-wrap:anywhere]" role="note" data-tool-approval-note><bdi>{note}</bdi></div>
    {/each}
    <div class="flex flex-col gap-2" data-tool-approval-actions>
        {#if view.onceBlocked !== true}
            <button type="button" class="pattern-button w-full min-h-[44px]" data-variant="confirm" data-tool-approval-once onclick={() => onanswer('once')}>{language.toolApprovalAllowOnce}</button>
        {/if}
        {#if view.offerRun}
            <button type="button" class="pattern-button w-full min-h-[44px]" data-tool-approval-allow-run onclick={() => onanswer('run')}>{runLabel}</button>
        {:else if view.offerServer}
            <button type="button" class="pattern-button w-full min-h-[44px]" data-tool-approval-allow-server onclick={() => onanswer('server')}>{language.toolApprovalAllowServer}</button>
        {/if}
        {#if view.offerAlways}
            <button type="button" class="pattern-button w-full min-h-[44px]" data-tool-approval-always onclick={() => onanswer('always')}>{alwaysLabel}</button>
        {/if}
        <button type="button" class="pattern-button w-full min-h-[44px]" data-variant="secondary" data-tool-approval-deny onclick={() => onanswer('deny')}>{language.toolApprovalDeny}</button>
        {#if view.stopLabel !== undefined}
            <button type="button" class="pattern-button w-full min-h-[44px]" data-variant="secondary" data-tool-approval-stop onclick={() => onanswer('stop')}>{view.stopLabel}</button>
        {/if}
        {#if view.laterLabel !== undefined}
            <button type="button" class="pattern-button w-full min-h-[44px]" data-variant="secondary" data-tool-approval-later onclick={() => onanswer('later')}>{view.laterLabel}</button>
        {/if}
    </div>
</div>
