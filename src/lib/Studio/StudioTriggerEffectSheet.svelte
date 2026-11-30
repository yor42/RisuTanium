<script module lang="ts">
    import { SOFT_KEYBOARD_MIN_INSET } from '../../ts/chatShell/softKeyboard'

    /** The visible part of the screen: what is left above the keyboard. */
    export interface SheetViewport {
        top: number
        height: number
    }

    /** The injectable read of the viewport the sheet reveals fields inside, and the changes that move it. */
    export interface SheetViewportPort {
        read: () => SheetViewport
        subscribe: (onchange: () => void) => () => void
    }

    /** Where a focused field must sit: clear of the keyboard's edge by this much. */
    const REVEAL_MARGIN = 8

    interface Box {
        top: number
        bottom: number
    }

    /**
     * How far the panel scrolls (positive is down) to show the focused `field` inside the part of `panel` the viewport
     * leaves visible. The actions row (Cancel and Save) comes into view as well while the field's top stays visible; the
     * field itself wins where both do not fit. 0 when the field is already visible.
     */
    export function revealDelta(field: Box, actions: Box | null, panel: Box, viewport: SheetViewport): number {
        const top = Math.max(panel.top, viewport.top) + REVEAL_MARGIN
        const bottom = Math.min(panel.bottom, viewport.top + viewport.height) - REVEAL_MARGIN
        if (field.top < top) return field.top - top
        const needed = Math.max(0, field.bottom - bottom)
        if (actions === null) return needed
        // Scrolling by more than this hides the field's top.
        const room = Math.max(0, field.top - top)
        return Math.max(needed, Math.min(Math.max(0, actions.bottom - bottom), room))
    }

    /** The port over the page's visual viewport; the layout window where the engine has none. */
    export function pageViewportPort(win: Window = window): SheetViewportPort {
        return {
            read: () => {
                const viewport = win.visualViewport
                return viewport ? { top: viewport.offsetTop, height: viewport.height } : { top: 0, height: win.innerHeight }
            },
            subscribe: (onchange) => {
                const viewport = win.visualViewport
                win.addEventListener('resize', onchange)
                viewport?.addEventListener('resize', onchange)
                return () => {
                    win.removeEventListener('resize', onchange)
                    viewport?.removeEventListener('resize', onchange)
                }
            },
        }
    }

    const FIELD_SELECTOR = 'input, select, textarea'

    /**
     * Keeps the focused field of `panel` visible while the keyboard is up: on focus, and again when the viewport changes
     * (the keyboard arrives after the focus). Only the panel's own scroll moves, never the page behind. Nothing moves
     * while no keyboard shrinks the window, so a tap on a visible field never jumps the sheet.
     */
    export function watchFieldReveal(panel: HTMLElement, port: SheetViewportPort, windowHeight: () => number = () => window.innerHeight): () => void {
        const reveal = (): void => {
            const active = panel.ownerDocument.activeElement
            if (!(active instanceof HTMLElement) || !panel.contains(active) || !active.matches(FIELD_SELECTOR)) return
            const viewport = port.read()
            if (windowHeight() - viewport.height < SOFT_KEYBOARD_MIN_INSET) return
            const actions = panel.querySelector<HTMLElement>('[data-part="studio-scripts-effect-sheet-cancel"]')?.parentElement
            const delta = revealDelta(active.getBoundingClientRect(), actions?.getBoundingClientRect() ?? null, panel.getBoundingClientRect(), viewport)
            if (delta !== 0) panel.scrollTop += delta
        }
        panel.addEventListener('focusin', reveal)
        const unsubscribe = port.subscribe(reveal)
        return () => {
            panel.removeEventListener('focusin', reveal)
            unsubscribe()
        }
    }
</script>

<script lang="ts">
    import { setContext, untrack } from 'svelte'
    import { afterFlush } from '../../ts/afterFlush'
    import { language } from '../../lang'
    import { isTopmostShell, makeInert, registerShell, returnFocus, trapTab, watchFocus } from '../Nexus/pattern/patternFocus'
    import type { triggerEffect, triggerEffectV2 } from '../../ts/process/triggers'
    import { toPlainJson } from '../../ts/storage/store2/codec/normalize'
    import { supportContextOf } from '../../ts/studio/edit/triggerSupport'
    import { v2DefaultEffect, type V2DefaultType } from '../../ts/studio/edit/triggerV2Defaults'
    import { V2_EFFECT_SPECS, elseBranchOf, pickerCategoriesOf, planSheetSave, type SheetRequest } from '../../ts/studio/edit/triggerV2Specs'
    import { STUDIO_HISTORY_STEP, type StudioHistoryStep } from '../../ts/studio/historyStepContext'
    import { registerStudioBackLayer } from '../../ts/studio/studioBack.svelte'
    import StudioTriggerField from './StudioTriggerField.svelte'

    // The modal sheet that adds, inserts or edits one V2 effect. It works on a plain draft and writes nothing: Save hands
    // the finished effect list to the caller as one step, and every other way out (Cancel, Esc, a tap on the scrim, Back)
    // drops the draft. While it is open the page behind is inert, focus stays inside, and the keys that would reach the
    // screen behind it (search, undo, redo) stop here, so nothing replays under a draft.
    interface Props {
        request: SheetRequest
        // The event's effects as they were when the action that opened the sheet started.
        effects: triggerEffect[]
        // The `type` of the event row, for the effects the picker may offer.
        eventType: unknown
        // Both are live.
        lowLevel: boolean
        editable: boolean
        // The live event list, for the event-name choices.
        readRows: () => readonly unknown[]
        // The control focus returns to when the sheet closes.
        opener: HTMLElement | null
        // The finished list and the index of the effect it concerns.
        onsave: (next: triggerEffect[], focus: number) => void
        oncancel: () => void
        // The viewport read behind the keyboard reveal; the page's own by default.
        viewport?: SheetViewportPort
    }

    let { request, effects, eventType, lowLevel, editable, readRows, opener, onsave, oncancel, viewport }: Props = $props()

    // A field's full-screen layer reads this context for its Undo and Redo buttons; none here, so no replay starts
    // from behind the draft.
    setContext<StudioHistoryStep | undefined>(STUDIO_HISTORY_STEP, undefined)

    const titleId = $props.id()
    const token = {}

    const isIf = (type: unknown): boolean => type === 'v2If' || type === 'v2IfAdvanced'
    const descOf = (type: string): string => (language.triggerDesc as Record<string, string>)[type] ?? type
    const categoryLabel = (key: string): string => (language.triggerCategories as Record<string, string>)[key] || key

    // ---------------------------------------------------------------- the draft

    function initialDraft(): Record<string, unknown> | null {
        if (request.kind !== 'edit') return null
        const plain = toPlainJson(effects[request.index])
        return typeof plain === 'object' && plain !== null && !Array.isArray(plain) ? { ...plain } : null
    }
    // A plain copy: nothing reaches the owner before Save.
    let draft = $state<Record<string, unknown> | null>(untrack(initialDraft))
    let elseOn = $state(untrack(() => request.kind === 'edit' && elseBranchOf(effects, request.index) === 'else'))
    const phase = $derived(draft === null ? 'picker' : 'fields')
    const type = $derived(typeof draft?.type === 'string' ? draft.type : '')
    const spec = $derived(V2_EFFECT_SPECS.get(type))
    const showElse = $derived(isIf(type))
    // An edit of an If with no matching End cannot add an Else.
    const elseBlocked = $derived(request.kind === 'edit' && elseBranchOf(effects, request.index) === 'noEnd')

    // ---------------------------------------------------------------- the picker

    // The support check reaches the trigger engine's module, so it loads on first use: until then no type is listed.
    type DisplayModule = typeof import('../../ts/triggerEffectDisplay')
    let display = $state.raw<DisplayModule | null>(null)
    $effect(() => {
        if (display !== null) return
        void import('../../ts/triggerEffectDisplay').then((loaded) => { display = loaded })
    })

    const categories = $derived.by(() => {
        const loaded = display
        if (loaded === null) return []
        const context = supportContextOf({ type: eventType }, lowLevel)
        return pickerCategoriesOf((name) => loaded.checkSupported(name, context))
    })
    const typeCount = $derived(categories.reduce((sum, category) => sum + category.types.length, 0))

    // The open category: Control first, else the first available; the user's choice (or '' for none) wins.
    let chosen = $state<string | null>(null)
    const openCategory = $derived(chosen ?? (categories.some((category) => category.key === 'Control') ? 'Control' : (categories[0]?.key ?? '')))

    function toggleCategory(key: string): void {
        chosen = openCategory === key ? '' : key
    }

    function pick(name: V2DefaultType): void {
        const plain = toPlainJson(v2DefaultEffect(name))
        if (typeof plain !== 'object' || plain === null || Array.isArray(plain)) return
        draft = { ...plain }
        elseOn = false
    }

    // ---------------------------------------------------------------- closing

    // `closed` flips when the sheet is left by any route, so a Back press counts as handled and a second route is a no-op.
    let closed = false
    function cancel(): void {
        if (closed) return
        closed = true
        oncancel()
    }
    registerStudioBackLayer({ isOpen: () => !closed, close: cancel })

    let saving = false
    async function save(): Promise<void> {
        if (!editable || saving || closed || draft === null) return
        saving = true
        // A held composition reaches the draft through the field's blur.
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
        await afterFlush()
        if (closed) return
        const plain = draft === null ? undefined : toPlainJson(draft)
        if (typeof plain !== 'object' || plain === null || Array.isArray(plain) || typeof (plain as { type?: unknown }).type !== 'string') {
            saving = false
            return
        }
        const next = planSheetSave(request, effects, plain as triggerEffectV2, elseOn)
        if (next === null) {
            cancel()
            return
        }
        closed = true
        onsave(next, request.kind === 'add' ? effects.length : request.index)
    }

    // ---------------------------------------------------------------- the modal layer

    let wrapper = $state<HTMLElement | undefined>()
    let panel = $state<HTMLElement | undefined>()

    /** Every sibling along the path from `node` up to the Studio root (or the body): the page behind the sheet. */
    function backgroundOf(node: HTMLElement): HTMLElement[] {
        const stop = node.closest<HTMLElement>('[data-part="studio"]')
        const held: HTMLElement[] = []
        let current = node
        for (let parent = current.parentElement; parent && parent !== document.body; parent = current.parentElement) {
            for (const sibling of Array.from(parent.children)) {
                if (sibling !== current && sibling instanceof HTMLElement) held.push(sibling)
            }
            if (parent === stop) break
            current = parent
        }
        return held
    }

    // While mounted the shell holds a modal layer (toast timers pause, risky questions are blocked), the page behind is
    // inert, and focus stays on a live control inside. Teardown releases all of it on every route out, then returns
    // focus to the opener once it is no longer inert.
    $effect(() => {
        const area = wrapper
        const box = panel
        if (!area || !box) return
        const unregisterShell = registerShell(token)
        const restoreInert = makeInert(backgroundOf(area))
        const stopWatching = watchFocus(box, box, () => isTopmostShell(token))
        const stopReveal = watchFieldReveal(box, viewport ?? pageViewportPort())
        return () => {
            stopReveal()
            stopWatching()
            unregisterShell()
            restoreInert()
            returnFocus(opener)
        }
    })

    // Focus starts inside the panel: the first type of the picker, the first field, or Cancel where there is nothing to
    // fill in, so a stray Enter never saves.
    function focusInitial(): void {
        const box = panel
        if (!box) return
        const target = phase === 'picker'
            ? box.querySelector<HTMLElement>('button[data-type]:not(:disabled)')
            : box.querySelector<HTMLElement>('[data-part="studio-scripts-effect-sheet-fields"] input:not(:disabled), [data-part="studio-scripts-effect-sheet-fields"] select:not(:disabled), [data-part="studio-scripts-effect-sheet-fields"] textarea:not(:disabled)')
        ;(target ?? (phase === 'fields' ? box.querySelector<HTMLElement>('[data-part="studio-scripts-effect-sheet-cancel"]') : null) ?? box).focus()
    }

    let focusedFor = ''
    $effect(() => {
        const key = phase + (phase === 'picker' ? String(typeCount > 0) : '')
        if (!panel || key === focusedFor) return
        focusedFor = key
        untrack(() => { void afterFlush().then(focusInitial) })
    })

    // Keys are ignored while an IME is composing. Esc leaves the sheet; Ctrl+K never opens the screen's search under it;
    // the history keys stop here without a default action, so a text field's own undo still works and no owner step
    // replays behind the draft. A layer a field opens handles its own Esc and Ctrl+K first.
    function onkeydown(event: KeyboardEvent): void {
        if (event.isComposing || event.keyCode === 229) return
        if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            cancel()
            return
        }
        const modifier = (event.ctrlKey || event.metaKey) && !event.altKey
        const letter = event.key.toLowerCase()
        if (modifier && !event.shiftKey && letter === 'k') {
            event.preventDefault()
            event.stopPropagation()
            return
        }
        if (modifier && (letter === 'z' || letter === 'y')) {
            event.stopPropagation()
            return
        }
        if (panel) trapTab(event, panel)
    }

    const buttonClass = 'min-h-11 rounded-md border border-darkborderc px-3 hover:bg-selected cursor-pointer disabled:cursor-default disabled:opacity-50'
    const headerClass = 'flex min-h-11 w-full items-center gap-2 rounded-md border border-darkborderc px-3 text-left hover:bg-selected cursor-pointer'
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div bind:this={wrapper} class="fixed inset-0 z-50 flex items-end justify-center bg-bgcolor/60 sm:items-center" {onkeydown} onclick={(event) => { if (event.target === event.currentTarget) cancel() }}>
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
    <div
        bind:this={panel}
        data-part="studio-scripts-effect-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabindex="-1"
        class="flex max-h-[85dvh] w-full max-w-lg flex-col gap-3 overflow-y-auto overflow-x-hidden rounded-t border border-darkborderc bg-bgcolor p-3 text-textcolor outline-none sm:rounded"
    >
        <h2 id={titleId} data-part="studio-scripts-effect-sheet-title" class="font-bold">{phase === 'picker' ? (request.kind === 'insert' ? language.studioScriptsInsertAbove : language.studioScriptsAddEffect) : descOf(type)}</h2>
        {#if phase === 'picker'}
            <div data-part="studio-scripts-effect-sheet-picker" role="group" aria-label={language.triggerEffectCategory} class="flex flex-col gap-2">
                {#each categories as category (category.key)}
                    {#if category.deprecated}
                        <button type="button" data-part="studio-scripts-effect-sheet-deprecated" data-category={category.key} aria-expanded={openCategory === category.key} class={headerClass} onclick={() => toggleCategory(category.key)}>
                            <span class="min-w-0 flex-1 break-words">{categoryLabel(category.key)}</span>
                            <span class="text-sm text-textcolor2">{language.sidebarUi.deprecatedTag}</span>
                        </button>
                    {:else}
                        <button type="button" data-part="studio-scripts-effect-sheet-category" data-category={category.key} aria-expanded={openCategory === category.key} class={headerClass} onclick={() => toggleCategory(category.key)}>
                            <span class="min-w-0 flex-1 break-words">{categoryLabel(category.key)}</span>
                        </button>
                    {/if}
                    {#if openCategory === category.key}
                        <div class="flex flex-col gap-1 ps-3">
                            {#each category.types as entry (entry.type)}
                                <button type="button" data-type={entry.type} disabled={!entry.editable || !editable} class="{buttonClass} flex flex-wrap items-center gap-2 text-left" onclick={() => pick(entry.type)}>
                                    <span class="min-w-0 break-words">{descOf(entry.type)}</span>
                                    {#if !entry.editable}
                                        <span class="text-sm text-textcolor2">{language.studioScriptsEffectPending}</span>
                                    {/if}
                                </button>
                            {/each}
                        </div>
                    {/if}
                {/each}
            </div>
        {:else if draft !== null}
            <div data-part="studio-scripts-effect-sheet-fields" class="flex flex-col gap-3">
                {#if spec === undefined || spec.fields.length === 0}
                    <p class="text-sm text-textcolor2">{language.noConfig}</p>
                {:else}
                    {#each spec.fields as field (field.key)}
                        <StudioTriggerField {field} {draft} {editable} {readRows} />
                    {/each}
                {/if}
                {#if showElse}
                    <label class="flex min-h-11 items-center gap-2">
                        <input type="checkbox" data-part="studio-scripts-effect-sheet-else" aria-label={language.triggerInputLabels.addElse} class="min-h-11 min-w-11" checked={elseOn} disabled={!editable || elseBlocked} onchange={(event) => { elseOn = event.currentTarget.checked }} />
                        <span>{language.triggerInputLabels.addElse}</span>
                    </label>
                {/if}
            </div>
        {/if}
        <div class="flex justify-end gap-2">
            <button type="button" data-part="studio-scripts-effect-sheet-cancel" class="min-h-11 rounded bg-darkbutton px-3 hover:bg-selected cursor-pointer" onclick={cancel}>{language.cancel}</button>
            {#if phase === 'fields'}
                <button type="button" data-part="studio-scripts-effect-sheet-save" class="min-h-11 rounded border border-darkborderc px-3 hover:bg-selected cursor-pointer disabled:cursor-default disabled:opacity-50" disabled={!editable} onclick={save}>{language.uiCommon.save}</button>
            {/if}
        </div>
    </div>
</div>
