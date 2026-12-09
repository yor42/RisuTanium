<script lang="ts">
    import { language } from 'src/lang'
    import { SCRIPT_CAPS } from 'src/ts/process/mcp/script/scriptHost'
    import { approveShownScript, type ApproveOutcome } from 'src/ts/process/utility/workspace/scriptActions'
    import type { Script } from 'src/ts/process/utility/workspace/scriptRecords'
    import { pageStorageModeStore } from 'src/ts/storage/pageStorageMode'
    import Button from '../UI/GUI/Button.svelte'
    import { visibleText } from './scriptForm'

    /**
     * The approval screen. It renders only `shown`, the copy the Scripts section read from the stored entry when the user
     * pressed Approve: the same object is what gets hashed, so what the user reads is what is approved. Every string goes
     * through `visibleText`, so a character that renders blank or changes the line structure shows as a token. Text nodes
     * only: nothing here is parsed as markup.
     */
    let { workspaceId, shown, onapproved, oncancel, onreview }: {
        workspaceId: string
        shown: Script
        onapproved: () => void
        oncancel: () => void
        onreview: () => void
    } = $props()

    const text = $derived(language.utility.scripts)
    const uid = $props.id()
    const MIB = 1024 * 1024

    type Refused = Extract<ApproveOutcome, { ok: false }>['reason']

    let heading = $state<HTMLElement | null>(null)
    let pending = $state(false)
    let reason = $state<Refused | null>(null)

    const readOnly = $derived($pageStorageModeStore.kind === 'read-only')
    // After these refusals pressing Approve again cannot succeed until the panel is opened afresh.
    const locked = $derived(reason === 'newer' || reason === 'unreadable' || reason === 'sealed' || reason === 'read-only')
    const changed = $derived(reason === 'changed')
    const refusalText = $derived.by(() => {
        switch (reason) {
            case null: return ''
            case 'read-only': return text.refusal['read-only']
            case 'gone': return text.approveRefusal.gone
            case 'changed': return text.approveRefusal.changed
            case 'newer': return text.approveRefusal.newer
            case 'unreadable': return text.approveRefusal.unreadable
            case 'sealed': return text.writeRefusal.sealed
            case 'write-failed': return text.writeRefusal.writeFailed
            case 'invalid': return text.writeRefusal.invalid
        }
    })
    // The visible line a disabled Approve points at.
    const disabledNote = $derived(reason !== null ? refusalText : readOnly ? text.refusal['read-only'] : '')
    const sourceLines = $derived(visibleText(shown.source).split('\n'))
    const parameters = $derived(Object.entries(shown.input.properties))
    const required = $derived(new Set(shown.input.required ?? []))

    // A new `shown` (Review again) starts the panel afresh and takes focus.
    $effect(() => {
        void shown
        reason = null
        heading?.focus()
    })

    async function approve() {
        if (pending || locked || readOnly) {
            return
        }
        pending = true
        const outcome = await approveShownScript(workspaceId, shown)
        pending = false
        if (outcome.ok === false) {
            reason = outcome.reason
        } else {
            onapproved()
        }
    }
</script>

<div class="flex flex-col gap-3 rounded-md border border-darkborderc p-3" data-testid="script-approval-dialog">
    <h4 class="font-bold" tabindex="-1" bind:this={heading} data-testid="script-approval-heading">{text.dialogHeading(visibleText(shown.name))}</h4>
    <p class="text-sm text-textcolor2">{text.dialogMeaning}</p>
    <p class="text-sm text-textcolor2" data-testid="script-approval-caps">{text.capsLine(SCRIPT_CAPS.timeMs / 1000, SCRIPT_CAPS.heapBytes / MIB, SCRIPT_CAPS.linearBytes / MIB)}</p>

    <div class="flex flex-col gap-1">
        <span class="font-bold text-textcolor2">{text.dialogDescription}</span>
        <p class="whitespace-pre-wrap break-words" data-testid="script-approval-description">{visibleText(shown.description)}</p>
    </div>

    <div class="flex flex-col gap-1">
        <span class="font-bold text-textcolor2">{text.paramsHeading}</span>
        {#if parameters.length === 0}
            <p class="text-sm text-textcolor2">{text.dialogNoParams}</p>
        {:else}
            <ul class="flex flex-col gap-1">
                {#each parameters as [key, parameter] (key)}
                    <li class="flex flex-col rounded-md border border-darkborderc px-2 py-1" data-testid="script-approval-param">
                        <span class="break-words"><span class="font-bold" data-testid="script-approval-param-key">{visibleText(key)}</span>
                            <span class="text-textcolor2">{text.type[parameter.type]}{required.has(key) ? `, ${text.paramRequired}` : ''}</span></span>
                        {#if parameter.description !== undefined}
                            <span class="whitespace-pre-wrap break-words text-sm text-textcolor2">{visibleText(parameter.description)}</span>
                        {/if}
                    </li>
                {/each}
            </ul>
        {/if}
    </div>

    <div class="flex flex-col gap-1">
        <span id="{uid}-source" class="font-bold text-textcolor2">{text.dialogSource}</span>
        <!-- Each line is a block with a hanging indent: a soft wrap is indented, a real line end starts at the margin. -->
        <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
        <div class="max-h-72 overflow-y-auto rounded-md border border-darkborderc bg-darkbg p-2 font-mono text-sm risu-focus-ring" tabindex="0" role="region" aria-labelledby="{uid}-source" data-testid="script-approval-source">
            {#each sourceLines as line}
                <div class="whitespace-pre-wrap break-words" style="padding-left: 2ch; text-indent: -2ch; min-height: 1.4em">{line}</div>
            {/each}
        </div>
    </div>

    {#if reason !== null}
        <p id="{uid}-refusal" class="text-sm text-draculared" role="alert" data-testid="script-approval-refusal">{refusalText}</p>
    {:else if readOnly}
        <p id="{uid}-refusal" class="text-sm text-draculared" data-testid="script-approval-read-only">{text.refusal['read-only']}</p>
    {/if}

    <div class="flex flex-wrap gap-2">
        {#if changed}
            <Button className="min-h-11" onclick={onreview}>{text.reviewAgain}</Button>
        {:else}
            <button
                class="min-h-11 rounded-md border border-darkborderc bg-darkbutton px-4 py-2 text-md text-textcolor shadow-xs transition-colors duration-200 hover:bg-selected risu-focus-ring disabled:cursor-not-allowed disabled:opacity-50"
                data-testid="script-approval-approve"
                disabled={pending || locked || readOnly}
                aria-describedby={disabledNote !== '' ? `${uid}-refusal` : undefined}
                onclick={approve}
            >{text.approve}</button>
        {/if}
        <Button className="min-h-11" styled="outlined" onclick={oncancel}>{text.cancel}</Button>
    </div>
</div>
