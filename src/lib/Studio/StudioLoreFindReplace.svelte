<script lang="ts">
    import { SearchIcon, TriangleAlertIcon } from '@lucide/svelte'
    import { onDestroy, onMount, untrack } from 'svelte'
    import { language } from '../../lang'
    import { previewLoreRegex, type LoreRegexPreview } from '../../ts/studio/edit/loreBulk'
    import type { LoreRegexRunOptions } from '../../ts/studio/edit/loreRegexClient'
    import { LORE_REGEX_EMPTY, LORE_REGEX_FIELDS, type LoreRegexField } from '../../ts/studio/edit/loreRegexCore'

    // The find and replace dialog of the lorebook list. It previews against the live rows and hands the previewed changes
    // to `onreplace`; the list applies them through the pane, and `loreReplaceApply` refuses a step whose text drifted.
    // Invariant: Replace is offered only for an `ok` preview with changes whose inputs are the inputs now shown.
    interface Props {
        readRows: () => readonly unknown[]
        // The list indexes picked, or null for every entry (then scopeCount is null too). Read at each preview.
        readScope: () => readonly number[] | null
        scopeCount: number | null
        editable: boolean
        // Called with the previewed changes; the dialog closes after it.
        onreplace: (preview: Extract<LoreRegexPreview, { status: 'ok' }>) => void
        onclose: () => void
        // Tests inject a port and a short debounce.
        runOptions?: LoreRegexRunOptions
        debounceMs?: number
    }

    let { readRows, readScope, scopeCount, editable, onreplace, onclose, runOptions = {}, debounceMs = 400 }: Props = $props()

    const FIELD_LABELS: Record<LoreRegexField, () => string> = {
        comment: () => language.name,
        key: () => language.activationKeys,
        secondkey: () => language.SecondaryKeys,
        content: () => language.prompt,
    }
    // Clipped so one long text never widens the dialog or floods it; the full text stays in the entry.
    const CLIP = 160

    let pattern = $state('')
    let replacement = $state('')
    let ignoreCase = $state(false)
    let fields = $state<Record<LoreRegexField, boolean>>({ comment: true, key: true, secondkey: false, content: true })

    type Run = { kind: 'idle' } | { kind: 'running' } | { kind: 'done'; inputs: string; preview: LoreRegexPreview }
    let run = $state.raw<Run>({ kind: 'idle' })

    const pickedFields = $derived(LORE_REGEX_FIELDS.filter((field) => fields[field]))
    const inputs = $derived(JSON.stringify([pattern, replacement, ignoreCase, pickedFields, scopeCount]))
    const okPreview = $derived(run.kind === 'done' && run.inputs === inputs && run.preview.status === 'ok' ? run.preview : null)
    const canReplace = $derived(editable && okPreview !== null && okPreview.changes.length > 0)

    let dialog = $state<HTMLElement | undefined>()
    let findInput = $state<HTMLInputElement | undefined>()
    let timer: ReturnType<typeof setTimeout> | null = null
    let controller: AbortController | null = null
    let job = 0

    function stop(): void {
        if (timer !== null) clearTimeout(timer)
        timer = null
        controller?.abort()
        controller = null
        job++
    }
    onDestroy(stop)
    onMount(() => { findInput?.focus() })

    async function preview(): Promise<void> {
        stop()
        if (pattern === '' || pickedFields.length === 0) {
            run = { kind: 'idle' }
            return
        }
        const mine = job
        const abort = new AbortController()
        controller = abort
        const forInputs = untrack(() => inputs)
        run = { kind: 'running' }
        const scope = readScope()
        const result = await previewLoreRegex(
            readRows(),
            { pattern, flags: ignoreCase ? 'i' : '', replacement, fields: pickedFields, scope: scope ?? 'all' },
            { ...runOptions, signal: abort.signal },
        )
        if (mine !== job) return
        controller = null
        run = { kind: 'done', inputs: forInputs, preview: result }
    }

    // Any input change drops the previous preview at once and previews again after the debounce.
    $effect(() => {
        void inputs
        untrack(() => {
            stop()
            run = { kind: 'idle' }
            if (pattern === '' || pickedFields.length === 0) return
            timer = setTimeout(() => { void preview() }, debounceMs)
        })
    })

    function replaceNow(): void {
        if (okPreview !== null && canReplace) onreplace(okPreview)
    }

    function clip(text: string): string {
        return text.length <= CLIP ? text : `${text.slice(0, CLIP)}…`
    }

    function message(result: LoreRegexPreview): string | null {
        switch (result.status) {
            case 'invalid': return result.message === LORE_REGEX_EMPTY ? language.studioLoreReplaceEmpty : language.studioLoreReplaceInvalid(result.message)
            case 'cancelled': return result.reason === 'timeout' ? language.studioLoreReplaceSlow : null
            case 'failed': return language.studioLoreReplaceUnavailable
            case 'ok': return result.changes.length === 0 ? language.studioLoreReplaceNone : null
        }
    }

    function onKey(event: KeyboardEvent): void {
        if (event.isComposing || event.keyCode === 229) return
        if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            onclose()
            return
        }
        // Tab stays inside the dialog.
        if (event.key !== 'Tab' || dialog === undefined) return
        const items = Array.from(dialog.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled)'))
        if (items.length === 0) return
        const first = items[0]
        const last = items[items.length - 1]
        if (event.shiftKey && document.activeElement === first) {
            event.preventDefault()
            last.focus()
        } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault()
            first.focus()
        }
    }

    const inputClass = 'min-h-11 w-full rounded-md border border-darkborderc bg-darkbg px-3 text-textcolor'
    const buttonClass = 'min-h-11 rounded-md border border-darkborderc px-3 hover:bg-selected cursor-pointer disabled:cursor-default disabled:opacity-50'
    const toggleClass = 'flex min-h-11 cursor-pointer items-center gap-2 rounded-md px-1'
</script>

<div class="fixed inset-0 z-50 flex items-end justify-center bg-bgcolor/60 sm:items-center" data-part="studio-lore-replace-backdrop">
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
    <div
        bind:this={dialog}
        role="dialog"
        aria-modal="true"
        aria-label={language.studioLoreReplace}
        tabindex="-1"
        data-part="studio-lore-replace"
        class="flex max-h-[80vh] w-full max-w-md flex-col gap-3 overflow-y-auto rounded-t border border-darkborderc bg-bgcolor p-3 sm:rounded"
        onkeydown={onKey}
    >
        <h3 class="font-bold">{language.studioLoreReplace}</h3>
        <p data-part="studio-lore-replace-scope" class="text-sm text-textcolor2">{scopeCount !== null ? language.studioLoreReplaceScopeSelected(scopeCount) : language.studioLoreReplaceScopeAll}</p>
        <label class="flex flex-col gap-1 text-sm">
            <span>{language.studioLoreReplaceFind}</span>
            <input bind:this={findInput} bind:value={pattern} data-part="studio-lore-replace-find" class="{inputClass} font-mono" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" />
        </label>
        <label class="flex flex-col gap-1 text-sm">
            <span>{language.studioLoreReplaceWith}</span>
            <input bind:value={replacement} data-part="studio-lore-replace-with" class="{inputClass} font-mono" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" />
        </label>
        <label class={toggleClass}>
            <input bind:checked={ignoreCase} data-part="studio-lore-replace-flag-i" type="checkbox" class="size-5 shrink-0" />
            <span class="text-sm">{language.studioLoreReplaceIgnoreCase}</span>
        </label>
        <fieldset class="flex flex-col gap-0 border-0 p-0">
            <legend class="text-sm text-textcolor2">{language.studioLoreReplaceFields}</legend>
            <div class="flex flex-wrap gap-x-3">
                {#each LORE_REGEX_FIELDS as field (field)}
                    <label class={toggleClass}>
                        <input bind:checked={fields[field]} data-part="studio-lore-replace-field" data-field={field} type="checkbox" class="size-5 shrink-0" />
                        <span class="text-sm">{FIELD_LABELS[field]()}</span>
                    </label>
                {/each}
            </div>
        </fieldset>
        {#if pickedFields.length === 0}
            <p data-part="studio-lore-replace-message" class="text-sm text-draculared">{language.studioLoreReplaceNoFields}</p>
        {/if}
        <div role="status" aria-live="polite" data-part="studio-lore-replace-result" class="flex min-w-0 flex-col gap-2">
            {#if run.kind === 'running'}
                <p data-part="studio-lore-replace-running" class="flex items-center gap-2 text-sm text-textcolor2">
                    <span class="size-4 shrink-0 animate-spin rounded-full border-2 border-darkborderc border-t-selected" aria-hidden="true"></span>{language.studioLoreReplaceRunning}
                </p>
            {:else if run.kind === 'done' && run.inputs === inputs}
                {@const text = message(run.preview)}
                {#if text !== null}
                    <p data-part="studio-lore-replace-message" class="flex items-start gap-2 text-sm {run.preview.status === 'ok' ? 'text-textcolor2' : 'text-draculared'}">
                        {#if run.preview.status !== 'ok'}<TriangleAlertIcon size={16} class="mt-0.5 shrink-0" aria-hidden="true" />{/if}
                        <span class="min-w-0 break-words">{text}</span>
                    </p>
                {/if}
                {#if run.preview.status === 'ok' && run.preview.changes.length > 0}
                    <p data-part="studio-lore-replace-summary" class="text-sm font-bold">{language.studioLoreReplaceSummary(run.preview.changedEntries, run.preview.changedFields)}</p>
                    <ul class="flex flex-col gap-2" data-part="studio-lore-replace-list">
                        {#each run.preview.shown as change, at (at)}
                            <li data-part="studio-lore-replace-change" class="flex min-w-0 flex-col gap-1 rounded-md border border-darkborderc p-2 text-sm">
                                <span class="text-xs text-textcolor2">{FIELD_LABELS[change.field]()}</span>
                                <span class="min-w-0 whitespace-pre-wrap break-words text-textcolor2"><span class="sr-only">{language.studioLoreReplaceBefore}: </span>{clip(change.before)}</span>
                                <span class="min-w-0 whitespace-pre-wrap break-words"><span class="sr-only">{language.studioLoreReplaceAfter}: </span>→ {clip(change.after)}</span>
                            </li>
                        {/each}
                    </ul>
                    {#if run.preview.changes.length > run.preview.shown.length}
                        <p class="text-xs text-textcolor2">{language.studioLoreReplaceShown(run.preview.shown.length, run.preview.changes.length)}</p>
                    {/if}
                {/if}
            {/if}
        </div>
        <div class="flex flex-wrap justify-end gap-2">
            <button type="button" data-part="studio-lore-replace-cancel" class="min-h-11 rounded bg-darkbutton px-3 hover:bg-selected cursor-pointer" onclick={onclose}>{language.cancel}</button>
            <button type="button" data-part="studio-lore-replace-preview" class="{buttonClass} flex items-center gap-1" disabled={pattern === '' || pickedFields.length === 0 || run.kind === 'running'} onclick={() => { void preview() }}><SearchIcon size={16} aria-hidden="true" /><span>{language.preview}</span></button>
            <button type="button" data-part="studio-lore-replace-apply" class="{buttonClass} bg-selected" disabled={!canReplace} onclick={replaceNow}>{language.studioLoreReplaceApply}</button>
        </div>
    </div>
</div>
