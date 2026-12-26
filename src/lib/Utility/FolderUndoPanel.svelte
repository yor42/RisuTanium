<script lang="ts">
    import { untrack } from 'svelte'
    import { language } from 'src/lang'
    import type { UndoLine, UndoPart } from 'src/ts/process/mcp/folder/folderUndoUi'
    import { folderUndoBusy, folderUndoPanelBlocked, type FolderUndoController } from './folderUndoRun.svelte'

    /**
     * The result line and the panel (the files an undo asks about, or the older-changes notice) of one undo surface, inline under
     * its list. A file name is hostile text: it is interpolated as text in its own isolated run. While a reply in the
     * workspace runs (or, for a grant's panel, any run of its subject), Restore anyway, Skip and Undo the rest are off; Cancel
     * and Close stay on and drop the pre-check's ticket. Undo the rest is also off while any Undo runs on the page, where a
     * press would do nothing.
     *
     * A new panel, and the lines of an undo confirmed in a panel, are scrolled into view and focused once; closing a panel
     * without a result returns focus to the button that opened it, and after the panel's own Cancel or Close also scrolls that
     * button into view. Focus is never taken from a control outside the panel that the person moved to, and an immediate Undo
     * moves neither focus nor scroll. The panel is named by its title and described by its conflict body and its older-changes
     * sentence.
     */
    let { controller }: { controller: FolderUndoController } = $props()

    const uid = $props.id()
    const bodyId = `${uid}-body`
    const noticeId = `${uid}-notice`
    const text = $derived(language.utility.workspaces)
    const open = $derived(controller.panel)
    const view = $derived(open !== null && 'view' in open.ask ? open.ask.view : null)
    /** What the panel offers: a notice panel offers Undo the rest, a conflict panel what its pre-check answered. */
    const offer = $derived(view?.offer ?? 'rest')
    const blocked = $derived(open !== null && folderUndoPanelBlocked(open))
    const describedBy = $derived([view !== null && view.body !== null ? bodyId : null, open !== null && open.notice !== null ? noticeId : null].filter((id) => id !== null).join(' ') || undefined)
    const buttonClass = 'min-h-[44px] rounded-md border border-darkborderc px-3 text-sm text-textcolor hover:bg-darkbutton disabled:cursor-not-allowed disabled:opacity-50'

    let panelEl = $state<HTMLElement | null>(null)
    let statusEl = $state<HTMLElement | null>(null)
    /** The last panel handled, by what it asks, so a re-render or a kept panel that returns is not new. */
    let shownAsk: unknown = null
    let wasOpen = false
    let shownLines: unknown = null
    /** Set by the panel's own Cancel or Close, for the effect run that sees the panel go. */
    let dismissed = false

    function dismiss(): void {
        dismissed = true
        controller.cancel()
    }

    /** Undo the rest: on from the notice, or the answer of a conflict panel, where the files it lists are left out as under Skip. */
    function undoRest(): void {
        const ask = open?.ask
        void (ask !== undefined && 'rest' in ask ? ask.rest() : controller.choose('skip'))
    }

    /**
     * Focuses `target` only when nothing else holds focus: nothing, the opening button, inside the target, an ancestor of it,
     * or inside `closing`.
     */
    function focusIfFree(target: Element | null, closing: Element | null = null): boolean {
        const at = document.activeElement
        if (!(target instanceof HTMLElement) || !(at === null || at === controller.opener || target.contains(at) || at.contains(target) || closing?.contains(at))) {
            return false
        }
        target.focus({ preventScroll: true })
        return true
    }

    function reveal(target: Element | null, closing: Element | null = null): void {
        if (focusIfFree(target, closing)) {
            target?.scrollIntoView?.({ block: 'nearest', behavior: 'instant' })
        }
    }

    $effect(() => {
        const ask = open?.ask ?? null
        const { confirmed } = controller
        untrack(() => {
            const closed = ask === null && wasOpen
            if (ask !== null && ask !== shownAsk) {
                reveal(panelEl)
            }
            else if (confirmed !== null && confirmed !== shownLines) {
                // The panel goes with this result (a grant's only after its undo run has closed), so focus inside it is free.
                reveal(statusEl, panelEl)
            }
            else if (closed && controller.opener?.isConnected === true && !controller.opener.matches(':disabled')) {
                // A panel that went for another reason than the person's own press scrolls nothing.
                if (dismissed) {
                    reveal(controller.opener)
                }
                else if (controller.opener !== document.activeElement) {
                    focusIfFree(controller.opener)
                }
            }
            dismissed = false
            wasOpen = ask !== null
            shownAsk = ask ?? shownAsk
            shownLines = confirmed
        })
    })
</script>

{#snippet parts(items: UndoPart[])}
    {#each items as part}{#if part.path}<bdi class="font-mono break-all">{part.text}</bdi>{:else}{part.text}{/if}{/each}
{/snippet}

{#snippet row(line: UndoLine)}
    <div class="min-w-0 break-words {line.row ? 'pl-3' : ''} {line.tone === 'warn' ? 'text-draculared' : 'text-textcolor'}" data-testid="folder-undo-line">{@render parts(line.parts)}</div>
{/snippet}

{#if controller.lines.length > 0}
    <div class="flex flex-col gap-1 text-sm" role="status" tabindex="-1" bind:this={statusEl} data-testid="folder-undo-status">
        {#each controller.lines as line}
            {@render row(line)}
        {/each}
    </div>
{/if}

{#if open !== null}
    <div class="flex flex-col gap-2 rounded-md border border-darkborderc bg-darkbg p-3 text-sm" role="group" tabindex="-1" bind:this={panelEl} aria-label={view?.title ?? text.folderUndo} aria-describedby={describedBy} data-testid="folder-undo-panel">
        {#if view !== null && view.title !== null}
            <div class="font-bold text-textcolor">{view.title}</div>
        {/if}
        {#if view !== null && view.body !== null}
            <div class="text-textcolor2" id={bodyId}>{view.body}</div>
        {/if}
        {#each view?.rows ?? [] as line}
            {@render row(line)}
        {/each}
        {#if open.notice !== null}
            <div class="text-draculared" id={noticeId} data-testid="folder-undo-older-gone">{open.notice}</div>
        {/if}
        <div class="flex flex-wrap gap-2">
            {#if offer === 'close'}
                <button type="button" class={buttonClass} data-testid="folder-undo-close" onclick={dismiss}>{language.uiCommon.close}</button>
            {:else}
                {#if offer === 'rest'}
                    <button type="button" class={buttonClass} disabled={blocked || folderUndoBusy()} data-testid="folder-undo-rest" onclick={undoRest}>{text.folderUndoRest}</button>
                {:else}
                    {#if offer === 'restore-or-skip'}
                        <button type="button" class={buttonClass} disabled={blocked || open.executing} data-testid="folder-undo-restore-anyway" onclick={() => controller.choose('restore-anyway')}>{text.folderUndoRestoreAnyway}</button>
                    {/if}
                    <button type="button" class={buttonClass} disabled={blocked || open.executing} data-testid="folder-undo-skip" onclick={() => controller.choose('skip')}>{text.folderUndoSkipConflicting}</button>
                {/if}
                <button type="button" class={buttonClass} data-testid="folder-undo-cancel" onclick={dismiss}>{language.cancel}</button>
            {/if}
        </div>
    </div>
{/if}
