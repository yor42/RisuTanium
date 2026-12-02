<script lang="ts">
    import { EllipsisIcon, GripVerticalIcon, PlusIcon } from '@lucide/svelte'
    import { onDestroy, untrack } from 'svelte'
    import { afterFlush } from '../../ts/afterFlush'
    import { language } from '../../lang'
    import type { triggerEffect } from '../../ts/process/triggers'
    import { toPlainJson } from '../../ts/storage/store2/codec/normalize'
    import { buildEventEffects, triggerRowRef, type TriggerOp, type TriggerRowRef } from '../../ts/studio/edit/triggerOps'
    import { effectKindOf } from '../../ts/studio/edit/triggerKinds'
    import { effectActionAllowed, effectDropPlan, effectPlan, type EffectAction } from '../../ts/studio/edit/triggerMenus'
    import { createListDrag } from '../../ts/studio/listDrag.svelte'
    import { supportContextOf } from '../../ts/studio/edit/triggerSupport'
    import { getBlockRange, pasteEffects } from '../../ts/studio/edit/triggerV2Blocks'
    import { menuStyle, placeRowMenu, readViewport, type MenuPlacement } from '../../ts/studio/menuPlacement'
    import { isSeamHoldable } from '../../ts/studio/scriptMode'
    import type { StudioResult } from '../../ts/studio/history/ownerHistory.svelte'
    import { registerStudioBackLayer } from '../../ts/studio/studioBack.svelte'
    import type { SummaryTone } from '../../ts/triggerEffectDisplay'
    import { ROW_JSON_LIMIT, clipText, clippedJson } from './StudioScriptsRows.svelte'

    // The effect list of one V2 event. Every row is classified by `effectKindOf`; every action is one `objSet effect` built
    // by `buildEventEffects` from what `effectPlan` says, so a key does exactly what its menu item does and nothing the
    // menu withholds. Card values reach the page as text nodes only, cut to `ROW_JSON_LIMIT`; nothing here runs a script.
    interface Props {
        // The live list, read at each use so a row is the live one and never a snapshot.
        readRows: () => readonly unknown[]
        // The index of the selected event in the list; never 0.
        eventIndex: number
        editable: boolean
        lowLevel: boolean
        // The write wrapper of the event editor; a landed step also drops the event checks there.
        run: (op: TriggerOp) => StudioResult
        effectClip: triggerEffect[] | null
        onclip: (clip: triggerEffect[]) => void
        // Whether a type has a sheet to edit it. Until one exists no row is editable and every ordinary row says so.
        canEdit?: (type: string) => boolean
        // Opens the effect sheet; absent, Add effect, Insert above and Edit are inert. Insert above and Edit carry the
        // menu's open-time ref and effect copy, so a change to the event since the menu opened refuses the sheet's Save.
        onpick?: (request: { kind: 'add' } | { kind: 'insert'; index: number; ref: TriggerRowRef; effects: triggerEffect[] } | { kind: 'edit'; index: number; ref: TriggerRowRef; effects: triggerEffect[] }) => void
    }

    let { readRows, eventIndex, editable, lowLevel, run, effectClip, onclip, canEdit = () => false, onpick }: Props = $props()

    // The deepest indent a block can reach; the engine's own limit, which also keeps a hostile card from scrolling the page sideways.
    const INDENT_MAX = 10

    const eventRow = $derived.by((): Record<string, unknown> | null => {
        const row: unknown = readRows()[eventIndex]
        return isSeamHoldable(row) ? row : null
    })
    const effects = $derived.by((): unknown[] => {
        const list = eventRow?.effect
        return Array.isArray(list) ? list : []
    })
    const support = $derived(supportContextOf(eventRow ?? {}, lowLevel))
    const clipHeld = $derived(effectClip !== null && effectClip.length > 0)

    let root = $state<HTMLElement | null>(null)
    let selectedEffect = $state(0)
    const tabStop = $derived(Math.min(Math.max(selectedEffect, 0), Math.max(effects.length - 1, 0)))

    const typeOf = (effect: unknown): unknown => (typeof effect === 'object' && effect !== null ? (effect as { type?: unknown }).type : undefined)
    // The indent as a finite number inside 0..INDENT_MAX; anything else (a string, a missing value) is 0, so a stored
    // indent never reaches the style as text.
    const indentOf = (effect: unknown): number => {
        const raw = typeof effect === 'object' && effect !== null ? Number((effect as { indent?: unknown }).indent) : 0
        return Number.isFinite(raw) ? Math.min(Math.max(raw, 0), INDENT_MAX) : 0
    }

    // The summary builder reaches the trigger engine's module, so it loads on first use: until then a V2 row shows its type.
    type SummaryModule = typeof import('../../ts/triggerEffectDisplay')
    let summaries = $state.raw<SummaryModule | null>(null)
    let summaryLoading = false
    $effect(() => {
        if (summaries !== null || summaryLoading) return
        if (!effects.some((effect) => effectKindOf(typeOf(effect)) === 'v2' && typeOf(effect) !== 'v2EndIndent')) return
        summaryLoading = true
        void import('../../ts/triggerEffectDisplay').then(
            (loaded) => { summaries = loaded },
            () => { summaryLoading = false },
        )
    })

    const TONE_CLASS: Record<SummaryTone, string> = {
        plain: 'text-textcolor',
        value: 'text-blue-500',
        literal: 'text-green-500',
        variable: 'text-yellow-500',
        localVar: 'text-cyan-500',
        comment: 'text-gray-400',
        unsupported: 'text-draculared',
    }

    // The code of a Lua or legacy effect as text: the string itself, or the clipped JSON of a value that is not a string.
    function codeOf(effect: unknown): string {
        const code = typeof effect === 'object' && effect !== null ? (effect as { code?: unknown }).code : undefined
        return typeof code === 'string' ? clipText(code, ROW_JSON_LIMIT) : clippedJson(code).shown
    }

    // The type text of a row this app does not know: a string type is cut; a row with no string type shows its JSON.
    function unknownTypeText(effect: unknown): string {
        const type = typeOf(effect)
        return typeof type === 'string' ? clipText(type, ROW_JSON_LIMIT) : clippedJson(effect).shown
    }

    function typeText(effect: unknown): string {
        const type = typeOf(effect)
        return typeof type === 'string' ? clipText(type, ROW_JSON_LIMIT) : ''
    }

    // A row Studio cannot edit until a sheet exists: an ordinary V2 type with no sheet. Header, Else and End never are.
    function pending(effect: unknown): boolean {
        const type = typeOf(effect)
        if (effectKindOf(type) !== 'v2' || !effectActionAllowed(effect, 'edit')) return false
        return typeof type === 'string' && !canEdit(type)
    }

    function editShown(effect: unknown): boolean {
        const type = typeOf(effect)
        return effectActionAllowed(effect, 'edit') && typeof type === 'string' && effectKindOf(type) === 'v2' && canEdit(type)
    }

    // ---------------------------------------------------------------- focus

    async function focusRowControl(index: number, control: 'row' | 'menu'): Promise<void> {
        await afterFlush()
        const part = control === 'menu' ? 'studio-scripts-effect-menu' : 'studio-scripts-effect-row'
        const target = root?.querySelector<HTMLElement>(`[data-part="${part}"][data-index="${index}"]`)
        if (target) {
            target.focus()
            return
        }
        root?.querySelector<HTMLElement>('[data-part="studio-scripts-effect-add"]')?.focus()
    }

    // ---------------------------------------------------------------- actions

    // One action on row `index`: `ref` and `source` were taken when the input started. A plan the rules refuse writes and
    // shows nothing.
    function perform(action: EffectAction, index: number, ref: TriggerRowRef, source: readonly triggerEffect[]): void {
        const plan = effectPlan(source, index, action, effectClip)
        if (plan === null) return
        if (plan.kind === 'clip') {
            onclip(plan.effects)
            void focusRowControl(index, 'menu')
            return
        }
        const result = run(buildEventEffects(ref, plan.effects))
        if (!result.ok) return
        const length = plan.effects.length
        const next = action === 'move-up' ? index - 1 : action === 'move-down' ? index + 1 : action === 'delete' ? Math.min(index, length - 1) : index
        selectedEffect = Math.max(next, 0)
        void focusRowControl(Math.max(next, 0), 'menu')
    }

    function pasteAtEnd(): void {
        if (!editable || !clipHeld || effectClip === null) return
        const ref = triggerRowRef(readRows(), eventIndex)
        if (ref === null) return
        const next = pasteEffects(effects as triggerEffect[], effects.length, effectClip)
        if (next === null) return
        const result = run(buildEventEffects(ref, next))
        if (result.ok) void focusRowControl(next.length - 1, 'menu')
    }

    // ---------------------------------------------------------------- drag

    // What a drag holds from the pointer-down on: the row, its event's ref and a plain copy of the effects, as a menu does,
    // so a change to the event since refuses the drop as changed elsewhere.
    interface EffectSource {
        index: number
        ref: TriggerRowRef
        effects: triggerEffect[]
    }
    // `at` is the drop zone before row `at`; `line` is the list-local y of its boundary.
    interface EffectDrop {
        at: number
        line: number
    }
    let listElement = $state<HTMLElement | null>(null)

    // The drop under a pointer height: the number of rows whose middle lies above it, kept only where the planner Move up
    // and Move down run would take the drop.
    function resolveDrop(clientY: number, source: EffectSource): EffectDrop | null {
        const list = listElement
        if (list === null) return null
        const items = Array.from(list.children)
        let at = 0
        items.forEach((item, index) => {
            const rect = item.getBoundingClientRect()
            if (rect.top + rect.height / 2 < clientY) at = index + 1
        })
        if (effectDropPlan(source.effects, source.index, at) === null) return null
        const top = list.getBoundingClientRect().top
        const edge = at < items.length ? items[at].getBoundingClientRect().top - 2 : (items[items.length - 1]?.getBoundingClientRect().bottom ?? top) + 2
        return { at, line: edge - top }
    }

    // The nearest ancestor that scrolls, else the list's own root.
    function scrollerOf(): HTMLElement | null {
        for (let element = root?.parentElement ?? null; element !== null; element = element.parentElement) {
            const overflow = getComputedStyle(element).overflowY
            if (overflow === 'auto' || overflow === 'scroll') return element
        }
        return root
    }

    function commitDrop(source: EffectSource, drop: EffectDrop): void {
        if (!editable) return
        const next = effectDropPlan(source.effects, source.index, drop.at)
        if (next === null) return
        if (!run(buildEventEffects(source.ref, next)).ok) return
        const size = getBlockRange(source.effects, source.index)
        const length = size.end - size.start + 1
        const landed = Math.max(size.start < drop.at ? drop.at - length : drop.at, 0)
        selectedEffect = landed
        void focusRowControl(landed, 'menu')
    }

    const drag = createListDrag<EffectSource, EffectDrop>({
        scroller: scrollerOf,
        resolveDrop,
        sameDrop: (a, b) => a === b || (a !== null && b !== null && a.at === b.at && a.line === b.line),
        commit: commitDrop,
    })
    onDestroy(() => drag.abort())

    // A change to the list, or losing the right to edit it, ends a drag without writing.
    $effect(() => {
        void effects
        void editable
        void eventIndex
        untrack(() => drag.abort())
    })

    // Only a mouse or a pen drags, and only a row the menu would let move; touch reorders through the menu.
    function startDrag(event: PointerEvent, index: number): void {
        if (!editable || (event.pointerType !== 'mouse' && event.pointerType !== 'pen')) return
        if (!effectActionAllowed(effects[index], 'move-up')) return
        const ref = triggerRowRef(readRows(), eventIndex)
        const copy = toPlainJson(effects)
        if (ref === null || !Array.isArray(copy)) return
        drag.start(event, { index, ref, effects: copy as triggerEffect[] })
    }

    // ---------------------------------------------------------------- row keys

    function actionOfKey(event: KeyboardEvent): EffectAction | null {
        const modifier = event.ctrlKey || event.metaKey
        if (event.altKey && !modifier && !event.shiftKey) {
            if (event.key === 'ArrowUp') return 'move-up'
            if (event.key === 'ArrowDown') return 'move-down'
            return null
        }
        if (modifier && !event.altKey && !event.shiftKey) {
            if (event.key === 'c' || event.key === 'C') return 'copy'
            if (event.key === 'v' || event.key === 'V') return 'paste-above'
            return null
        }
        if (!modifier && !event.altKey && !event.shiftKey && event.key === 'Delete') return 'delete'
        return null
    }

    function onRowKey(event: KeyboardEvent, index: number): void {
        if (event.isComposing || event.keyCode === 229) return
        const plain = !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey
        if (plain && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
            const next = index + (event.key === 'ArrowUp' ? -1 : 1)
            if (next < 0 || next >= effects.length) return
            event.preventDefault()
            selectedEffect = next
            void focusRowControl(next, 'row')
            return
        }
        if (!editable) return
        const action = actionOfKey(event)
        if (action === null) return
        const ref = triggerRowRef(readRows(), eventIndex)
        if (ref === null) return
        const source = effects as triggerEffect[]
        if (effectPlan(source, index, action, effectClip) === null) return
        event.preventDefault()
        perform(action, index, ref, source)
    }

    // ---------------------------------------------------------------- the row menu

    interface Anchored {
        index: number
        ref: TriggerRowRef
        // A plain copy of the event's effects as they were when the menu opened.
        effects: triggerEffect[]
        place: MenuPlacement
    }
    let menu = $state.raw<Anchored | null>(null)
    let menuElement = $state<HTMLElement | undefined>()

    // A menu whose row is gone, or whose right to write ended, closes without writing.
    $effect(() => {
        const open = menu
        if (open === null) return
        if (open.index < effects.length && editable) return
        untrack(() => { menu = null })
    })

    $effect(() => {
        if (menu === null) return
        function onPointerDown(event: PointerEvent): void {
            const target = event.target
            if (!(target instanceof Node)) return
            if (menuElement?.contains(target)) return
            if (target instanceof Element && target.closest('[data-part="studio-scripts-effect-menu"]')) return
            menu = null
        }
        window.addEventListener('pointerdown', onPointerDown, true)
        return () => window.removeEventListener('pointerdown', onPointerDown, true)
    })

    async function openMenu(index: number, button: HTMLElement): Promise<void> {
        if (menu !== null && menu.index === index) {
            closeMenu(true)
            return
        }
        const ref = triggerRowRef(readRows(), eventIndex)
        const copy = toPlainJson(effects)
        if (ref === null || !Array.isArray(copy)) return
        const rect = button.getBoundingClientRect()
        const shown = ITEMS.filter(item => actionShown((copy as triggerEffect[])[index], item.action)).length
        menu = { index, ref, effects: copy as triggerEffect[], place: placeRowMenu(rect, readViewport(), shown) }
        await afterFlush()
        menuElement?.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)')?.focus()
    }

    function closeMenu(returnFocus: boolean): void {
        const index = menu?.index ?? null
        menu = null
        if (returnFocus && index !== null) void focusRowControl(index, 'menu')
    }

    function onMenuKey(event: KeyboardEvent): void {
        if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            closeMenu(true)
            return
        }
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
        event.preventDefault()
        const items = Array.from(event.currentTarget instanceof HTMLElement ? event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)') : [])
        if (items.length === 0) return
        const at = items.indexOf(document.activeElement as HTMLElement)
        const next = event.key === 'ArrowDown' ? (at + 1) % items.length : (at <= 0 ? items.length - 1 : at - 1)
        items[next].focus()
    }

    registerStudioBackLayer({ isOpen: () => menu !== null, close: () => closeMenu(true) })

    function choose(action: EffectAction): void {
        const open = menu
        menu = null
        if (open === null || !editable) return
        if (action === 'edit') {
            if (editShown(open.effects[open.index])) onpick?.({ kind: 'edit', index: open.index, ref: open.ref, effects: open.effects })
            return
        }
        if (action === 'insert-above') {
            if (effectActionAllowed(open.effects[open.index], action)) onpick?.({ kind: 'insert', index: open.index, ref: open.ref, effects: open.effects })
            return
        }
        perform(action, open.index, open.ref, open.effects)
    }

    // The items a row's menu offers, in the spec's order. `edit` appears only where a sheet exists for the row.
    const ITEMS: readonly { action: EffectAction; label: () => string }[] = [
        { action: 'edit', label: () => language.edit },
        { action: 'insert-above', label: () => language.studioScriptsInsertAbove },
        { action: 'paste-above', label: () => language.studioScriptsPasteAbove },
        { action: 'move-up', label: () => language.studioScriptsMoveUp },
        { action: 'move-down', label: () => language.studioScriptsMoveDown },
        { action: 'copy', label: () => language.copy },
        { action: 'delete', label: () => language.uiCommon.delete },
    ]

    function actionShown(effect: triggerEffect, action: EffectAction): boolean {
        return action === 'edit' ? editShown(effect) : effectActionAllowed(effect, action)
    }

    function itemShown(open: Anchored, action: EffectAction): boolean {
        return actionShown(open.effects[open.index], action)
    }

    function itemEnabled(open: Anchored, action: EffectAction): boolean {
        if (!editable) return false
        if (action === 'edit' || action === 'insert-above') return onpick !== undefined
        return effectPlan(open.effects, open.index, action, effectClip) !== null
    }

    const buttonClass = 'min-h-11 rounded-md border border-darkborderc px-3 hover:bg-selected cursor-pointer disabled:cursor-default disabled:opacity-50'
    const iconButtonClass = 'flex min-h-11 min-w-11 items-center justify-center rounded-md hover:bg-selected cursor-pointer disabled:cursor-default disabled:opacity-50'
    // Shown where a fine pointer exists; a touch pointer on it starts nothing.
    const handleClass = 'hidden min-h-11 min-w-11 touch-none select-none items-center justify-center rounded-md hover:bg-selected disabled:cursor-default disabled:opacity-50 [@media(pointer:fine)]:flex'
    const itemClass = 'min-h-11 w-full px-3 text-left hover:bg-selected cursor-pointer disabled:cursor-default disabled:opacity-50'
    const rowClass = 'flex min-h-11 min-w-0 flex-1 flex-col gap-1 rounded-md border border-darkborderc px-3 py-1 text-left hover:bg-selected cursor-pointer'
</script>

<div bind:this={root} class="flex flex-col gap-2">
    <div class="relative">
    <ul bind:this={listElement} data-part="studio-scripts-effects" class="flex flex-col gap-1">
        {#each effects as effect, index}
            {@const kind = effectKindOf(typeOf(effect))}
            {@const type = typeOf(effect)}
            {@const dragging = drag.active?.source.index === index}
            <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
            <li class="flex items-stretch gap-1 {dragging ? 'opacity-60' : ''}" data-dragging={dragging ? 'true' : undefined} onkeydown={(event) => onRowKey(event, index)}>
                {#if effectActionAllowed(effect, 'move-up')}
                    <button
                        type="button"
                        data-part="studio-scripts-effect-drag-handle"
                        data-panel-gesture="off"
                        tabindex="-1"
                        aria-label={language.studioScriptsDragHandle(typeText(effect))}
                        disabled={!editable}
                        class="{handleClass} cursor-grab"
                        onpointerdown={(event) => startDrag(event, index)}
                    ><GripVerticalIcon size={18} aria-hidden="true" /></button>
                {:else}
                    <span aria-hidden="true" class="hidden min-w-11 [@media(pointer:fine)]:block"></span>
                {/if}
                <button
                    type="button"
                    data-part="studio-scripts-effect-row"
                    data-index={index}
                    data-kind={kind}
                    tabindex={index === tabStop ? 0 : -1}
                    class={rowClass}
                    style="margin-inline-start: {indentOf(effect)}rem"
                    onclick={() => { selectedEffect = index }}
                >
                    {#if kind === 'v2'}
                        {#if type === 'v2EndIndent'}
                            <span class="break-words text-textcolor2">{language.triggerDesc.v2EndIndentDesc}</span>
                        {:else}
                            {@const parts = summaries === null ? [{ text: typeText(effect), tone: 'plain' as const }] : summaries.effectSummaryParts(effect as triggerEffect, support)}
                            <span class="line-clamp-4 break-words {type === 'v2Comment' ? 'italic text-textcolor2' : ''}">{#each parts as part}<span class={TONE_CLASS[part.tone]}>{part.text}</span>{/each}</span>
                        {/if}
                        {#if pending(effect)}
                            <span data-part="studio-scripts-effect-pending" class="text-sm text-textcolor2">{language.studioScriptsEffectPending}</span>
                        {/if}
                    {:else if kind === 'lua'}
                        <span data-part="studio-scripts-effect-lua" class="flex flex-col gap-1">
                            <span class="line-clamp-4 whitespace-pre-wrap break-words font-mono text-sm">{codeOf(effect)}</span>
                            <span class="text-sm text-textcolor2">{language.studioScriptsEffectLua}</span>
                        </span>
                    {:else if kind === 'legacy'}
                        <span data-part="studio-scripts-effect-legacy" class="flex flex-col gap-1">
                            <span class="line-clamp-4 whitespace-pre-wrap break-words font-mono text-sm">{codeOf(effect)}</span>
                            <span class="text-sm text-textcolor2">{language.studioScriptsEffectLegacy}</span>
                        </span>
                    {:else if kind === 'v1'}
                        <span data-part="studio-scripts-effect-other" class="break-words text-sm text-textcolor2">{language.studioScriptsEffectOtherMode('V1', typeText(effect))}</span>
                    {:else}
                        <span data-part="studio-scripts-effect-unknown" class="break-words text-sm text-textcolor2">{language.studioScriptsUnknownEffect(unknownTypeText(effect))}</span>
                    {/if}
                </button>
                <button
                    type="button"
                    data-part="studio-scripts-effect-menu"
                    data-index={index}
                    class={iconButtonClass}
                    aria-label={language.studioRegexRowMenu(typeText(effect))}
                    aria-haspopup="menu"
                    aria-expanded={menu !== null && menu.index === index}
                    disabled={!editable}
                    onclick={(event) => openMenu(index, event.currentTarget)}
                ><EllipsisIcon size={18} aria-hidden="true" /></button>
            </li>
        {/each}
    </ul>
    {#if drag.active?.drop != null}
        <div aria-hidden="true" data-part="studio-scripts-effect-drop-line" class="pointer-events-none absolute inset-x-0 h-0.5 rounded-full bg-selected" style="top: {drag.active.drop.line - 1}px"></div>
    {/if}
    </div>
    <div class="flex flex-wrap items-center gap-2">
        <button type="button" data-part="studio-scripts-effect-add" class="{buttonClass} flex items-center gap-1" disabled={!editable || onpick === undefined} onclick={() => { if (editable) onpick?.({ kind: 'add' }) }}><PlusIcon size={16} aria-hidden="true" /><span>{language.studioScriptsAddEffect}</span></button>
        {#if clipHeld}
            <button type="button" data-action="paste-end" class={buttonClass} disabled={!editable} onclick={pasteAtEnd}>{language.studioScriptsPasteAtEnd}</button>
        {/if}
    </div>
    {#if menu !== null}
        {@const open = menu}
        <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
        <div
            bind:this={menuElement}
            role="menu"
            tabindex="-1"
            data-menu="effect"
            class="fixed z-50 flex min-w-48 flex-col overflow-y-auto rounded-md border border-darkborderc bg-darkbg text-textcolor"
            style={menuStyle(open.place)}
            onkeydown={onMenuKey}
        >
            {#each ITEMS as item (item.action)}
                {#if itemShown(open, item.action)}
                    <button type="button" role="menuitem" data-action={item.action} class="{itemClass} {item.action === 'delete' ? 'text-draculared' : ''}" disabled={!itemEnabled(open, item.action)} onclick={() => choose(item.action)}>{item.label()}</button>
                {/if}
            {/each}
        </div>
    {/if}
</div>
