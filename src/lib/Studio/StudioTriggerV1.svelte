<script lang="ts">
    import { ArrowDownIcon, ArrowUpIcon, GripVerticalIcon, PlusIcon, Trash2Icon, XIcon } from '@lucide/svelte'
    import { onDestroy, untrack } from 'svelte'
    import { afterFlush } from '../../ts/afterFlush'
    import { language } from '../../lang'
    import { toPlainJson } from '../../ts/storage/store2/codec/normalize'
    import { createStudioToasts } from '../../ts/studio/edit/studioToasts'
    import { buildV1Array, buildV1RowAdd, buildV1RowDelete, buildV1RowMove, triggerRowRef, type TriggerOp, type TriggerRowRef } from '../../ts/studio/edit/triggerOps'
    import { effectKindOf, runsOnEveryTrigger } from '../../ts/studio/edit/triggerKinds'
    import {
        V1_CONDITION_TYPE_FIELD,
        V1_EFFECT_TYPE_FIELD,
        V1_ROW_COMMENT_FIELD,
        V1_ROW_TYPE_FIELD,
        reindexOpen,
        v1AddCondition,
        v1AddEffect,
        v1AsConditions,
        v1AsEffects,
        v1ConditionSpec,
        v1ConditionView,
        v1DeleteRestorable,
        v1EffectDropTo,
        v1EffectSpec,
        v1EffectWarnings,
        v1FieldShown,
        v1MoveElement,
        v1RemoveAt,
        v1RowDropTo,
        v1RowMoveTo,
        type V1List,
    } from '../../ts/studio/edit/triggerV1Specs'
    import type { StudioResult } from '../../ts/studio/history/ownerHistory.svelte'
    import type { OwnerKey } from '../../ts/studio/history/ownerPhase'
    import { canonicalJson } from '../../ts/studio/history/objectListOps'
    import { getStudioHistoryService } from '../../ts/studio/history/studioHistoryService.svelte'
    import { createListDrag } from '../../ts/studio/listDrag.svelte'
    import { isEditorReadable, isSeamHoldable } from '../../ts/studio/scriptMode'
    import { dropIndexAt, dropLineAt } from '../../ts/windowing/layoutDrop'
    import { pruneHeights, segmentLayout } from '../../ts/windowing/listWindow'
    import { createWindowHost } from '../../ts/windowing/windowHost.svelte'
    import WindowedSegment from '../UI/Windowed/WindowedSegment.svelte'
    import { ROW_JSON_LIMIT, clipText, clippedJson } from './StudioScriptsRows.svelte'
    import StudioTriggerV1Field from './StudioTriggerV1Field.svelte'

    // The V1 trigger editor of one owner: the windowed list of rows, each opening into its name, type, conditions and
    // effects. Every write is a `triggerOps` V1 builder passed through the form's `run`, so a refusal shows the form's one
    // line. A row ref is taken when an action starts, after any pending field edit has been committed, and never held
    // across a landed step of the list. The editor stays mounted for an empty list and a V1 list alike, so its list node
    // and open rows survive an Undo that crosses between them.
    interface Props {
        // The live list, read at each use so a row is the live one and never a snapshot.
        readRows: () => readonly unknown[]
        editable: boolean
        // The owner's Low Level Access reading; a row's own flag is never consulted.
        lowLevel: boolean
        owner: OwnerKey
        run: (op: TriggerOp, options?: { reportStep?: boolean }) => StudioResult
        // The Remove of a row no editor reads; the form posts the one removal toast.
        onremove: (index: number, row: unknown) => void
    }

    let { readRows, editable, lowLevel, owner, run, onremove }: Props = $props()

    // One row: the 44 px touch target of a single line. Rows are measured, so a larger font only moves the spacers.
    const ROW_FALLBACK_PX = 44

    const toasts = createStudioToasts({ service: getStudioHistoryService })

    const total = $derived(readRows().length)
    const rowKeys = $derived(Array.from({ length: total }, (_, index) => String(index)))

    let root = $state<HTMLElement | null>(null)
    let listRoot = $state<HTMLElement | null>(null)
    const windowHost = createWindowHost({ root: () => listRoot })
    onDestroy(() => windowHost.dispose())
    const rowHeights = new Map<string, number>()
    $effect(() => {
        const live = rowKeys
        untrack(() => pruneHeights(rowHeights, live))
    })

    // The rows the user opened, by index; an open row stays mounted wherever the window is.
    let open = $state.raw<ReadonlySet<number>>(new Set())
    const pinned = $derived([...open].filter((index) => index < total).map(String))

    // ---------------------------------------------------------------- reading

    function rowAt(index: number): Record<string, unknown> | null {
        const row: unknown = readRows()[index]
        return isSeamHoldable(row) && isEditorReadable(row) ? row : null
    }

    function nameOf(index: number): string {
        const comment = rowAt(index)?.comment
        return clipText(typeof comment === 'string' && comment !== '' ? comment : language.sidebarUi.unnamedTrigger, ROW_JSON_LIMIT)
    }

    function listOf(index: number, list: V1List): unknown[] {
        const value = rowAt(index)?.[list]
        return Array.isArray(value) ? value : []
    }

    const typeOf = (effect: unknown): unknown => (isSeamHoldable(effect) ? effect.type : undefined)

    // The code of a Lua or legacy effect as text: the string itself, or the clipped JSON of a value that is not a string.
    function codeOf(effect: unknown): string {
        const code = isSeamHoldable(effect) ? effect.code : undefined
        return typeof code === 'string' ? clipText(code, ROW_JSON_LIMIT) : clippedJson(code).shown
    }

    function typeText(effect: unknown): string {
        const type = typeOf(effect)
        return typeof type === 'string' ? clipText(type, ROW_JSON_LIMIT) : ''
    }

    // The type text of an effect this app does not know: a string type is cut; an effect with no string type shows its JSON.
    function unknownTypeText(effect: unknown): string {
        const type = typeOf(effect)
        return typeof type === 'string' ? clipText(type, ROW_JSON_LIMIT) : clippedJson(effect).shown
    }

    // ---------------------------------------------------------------- pending field edits

    let fieldRefused = false

    // The runner of every field: it notes whether the last field commit was refused.
    function runField(op: TriggerOp, options?: { reportStep?: boolean }): StudioResult {
        const result = run(op, options)
        fieldRefused = !result.ok
        return result
    }

    // Commits the text being typed in a field of this editor, by taking focus off its control, before an action takes its
    // ref: the commit lands through `run` before the blur returns. A button or a select is never blurred, since a select
    // commits on change and a button holds no draft. False when that commit was refused; the action then stops, so the
    // refusal line stays on screen.
    function flushPendingField(): boolean {
        const active = document.activeElement
        if (root === null || !(active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement)) return true
        if (!root.contains(active) || active.closest('[data-part="studio-scripts-field"]') === null) return true
        fieldRefused = false
        active.blur()
        return !fieldRefused
    }

    // ---------------------------------------------------------------- focus

    // Runs once the write has rendered. An editor that left the page (the body changed with the new row 0) hands focus to
    // the form's mode group, found through the form captured before the write.
    async function focusAfter(form: HTMLElement | null, target: () => HTMLElement | null | Promise<HTMLElement | null>): Promise<void> {
        await afterFlush()
        if (root === null || !root.isConnected) {
            form?.querySelector<HTMLElement>('[data-part="studio-scripts-mode"]')?.focus()
            return
        }
        const element = await target()
        element?.focus()
    }

    const formOf = (): HTMLElement | null => root?.closest<HTMLElement>('[data-part="studio-scripts-form"]') ?? null

    async function rowTarget(index: number, control: 'row' | 'comment' = 'row'): Promise<HTMLElement | null> {
        if (index < 0 || index >= readRows().length) return null
        const wrapper = await windowHost.reveal(String(index))
        const scope = wrapper ?? root
        if (control === 'comment') return scope?.querySelector<HTMLElement>('[data-field="comment"] input') ?? null
        return scope?.querySelector<HTMLElement>(`[data-part="studio-scripts-v1-row"][data-index="${index}"], [data-part="studio-scripts-unreadable-remove"][data-index="${index}"]`) ?? null
    }

    const addRowButton = (): HTMLElement | null => root?.querySelector<HTMLElement>('[data-part="studio-scripts-v1-add-row"]') ?? null

    function itemAt(list: V1List, row: number, index: number): HTMLElement | null {
        const part = list === 'conditions' ? 'studio-scripts-v1-conditions' : 'studio-scripts-v1-effects'
        return root?.querySelector<HTMLElement>(`[data-part="${part}"][data-row="${row}"] > [data-index="${index}"]`) ?? null
    }

    function listAdd(list: V1List, row: number): HTMLElement | null {
        const part = list === 'conditions' ? 'studio-scripts-v1-condition-add' : 'studio-scripts-v1-effect-add'
        return root?.querySelector<HTMLElement>(`[data-part="${part}"][data-row="${row}"]`) ?? null
    }

    // ---------------------------------------------------------------- row actions

    function toggleRow(index: number): void {
        const next = new Set(open)
        if (!next.delete(index)) next.add(index)
        open = next
    }

    function addRow(): void {
        if (!editable || !flushPendingField()) return
        const form = formOf()
        const op = buildV1RowAdd()
        if (!run(op).ok) return
        const landed = op.landed()
        if (landed === null) return
        open = new Set([...reindexOpen(open, { kind: 'add', index: landed }), landed])
        void focusAfter(form, () => rowTarget(landed, 'comment'))
    }

    function deleteRow(index: number): void {
        if (!editable || !flushPendingField()) return
        const ref = triggerRowRef(readRows(), index)
        if (ref === null) return
        const name = nameOf(index)
        const form = formOf()
        const op = buildV1RowDelete(ref)
        const result = run(op, { reportStep: true })
        if (!result.ok) return
        open = reindexOpen(open, { kind: 'delete', index })
        if (result.stepId !== undefined) {
            const text = language.studioScriptsRowRemoved(name)
            const deletedId = op.landedDeletedId()
            // Restore only where it would be accepted; every other landed delete offers Undo of the step.
            if (deletedId !== null && v1DeleteRestorable(deletedId, readRows())) toasts.postDeleted(owner, deletedId, text, language.studioScriptsRowRestored, language.studioScriptsRowRestoreFailed)
            else toasts.postAssetAction(owner, result.stepId, text)
        }
        void focusAfter(form, () => {
            const length = readRows().length
            const at = index < length ? index : index - 1
            return at < 0 ? addRowButton() : rowTarget(at)
        })
    }

    // The one write of a row Move through a ref already taken: the row lands on the post-removal index `to`.
    function landRowMove(ref: TriggerRowRef, to: number): void {
        const form = formOf()
        const op = buildV1RowMove(ref, to)
        if (!run(op).ok) return
        const landed = op.landed()
        if (landed === null) return
        open = reindexOpen(open, { kind: 'move', from: ref.index, to: landed })
        void focusAfter(form, () => rowTarget(landed))
    }

    function moveRowTo(index: number, to: number): void {
        if (!editable || !flushPendingField()) return
        const ref = triggerRowRef(readRows(), index)
        if (ref === null) return
        landRowMove(ref, to)
    }

    function moveRow(index: number, action: 'up' | 'down'): void {
        const to = v1RowMoveTo(index, readRows().length, action)
        if (to !== null) moveRowTo(index, to)
    }

    // Arrows move focus between the readable rows, Alt+Up/Down moves the row. Delete is not bound.
    function onRowKey(event: KeyboardEvent, index: number): void {
        if (event.isComposing || event.keyCode === 229) return
        if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
        const direction = event.key === 'ArrowUp' ? -1 : 1
        if (!event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
            for (let next = index + direction; next >= 0 && next < readRows().length; next += direction) {
                if (rowAt(next) === null) continue
                event.preventDefault()
                void rowTarget(next).then((target) => target?.focus())
                return
            }
            return
        }
        if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
            event.preventDefault()
            if (editable) moveRow(index, direction < 0 ? 'up' : 'down')
        }
    }

    // ---------------------------------------------------------------- element actions

    // One write of a row's conditions or effects: `plan` computes the next list from the live one, after any pending
    // field edit has landed. Null when nothing was written; else the result of the step.
    function writeList(rowIndex: number, list: V1List, plan: (current: unknown[]) => unknown[] | null): StudioResult | null {
        if (!editable || !flushPendingField()) return null
        const ref = triggerRowRef(readRows(), rowIndex)
        const current = listOf(rowIndex, list)
        if (ref === null || rowAt(rowIndex) === null) return null
        const next = plan(current)
        if (next === null) return null
        const op = buildV1Array(ref, list, list === 'conditions' ? v1AsConditions(next) : v1AsEffects(next))
        return run(op)
    }

    function addElement(rowIndex: number, list: V1List): void {
        const form = formOf()
        const result = writeList(rowIndex, list, (current) => (list === 'conditions' ? v1AddCondition(current) : v1AddEffect(current, rowAt(rowIndex)?.type)))
        if (result === null || !result.ok) return
        const added = listOf(rowIndex, list).length - 1
        void focusAfter(form, () => itemAt(list, rowIndex, added)?.querySelector<HTMLElement>('select, input, textarea') ?? null)
    }

    function removeElement(rowIndex: number, list: V1List, index: number): void {
        const form = formOf()
        const result = writeList(rowIndex, list, (current) => v1RemoveAt(current, index))
        if (result === null || !result.ok) return
        const length = listOf(rowIndex, list).length
        const at = index < length ? index : index - 1
        void focusAfter(form, () => (at < 0 ? listAdd(list, rowIndex) : itemAt(list, rowIndex, at)?.querySelector<HTMLElement>('[data-action="remove"]') ?? null))
    }

    function moveEffect(rowIndex: number, index: number, action: 'up' | 'down'): void {
        const to = action === 'up' ? index - 1 : index + 1
        const form = formOf()
        const result = writeList(rowIndex, 'effect', (current) => v1MoveElement(current, index, to))
        if (result === null || !result.ok) return
        void focusAfter(form, () => itemAt('effect', rowIndex, to)?.querySelector<HTMLElement>('[data-action]:not(:disabled)') ?? null)
    }

    // ---------------------------------------------------------------- drag

    // `to` is the post-removal row index a Move would land on; `line` is the segment-local y of the boundary it takes.
    interface RowDrop {
        to: number
        line: number | null
    }

    function resolveRowDrop(clientY: number, source: TriggerRowRef): RowDrop | null {
        const segment = listRoot?.querySelector<HTMLElement>('[data-part="studio-scripts-v1-list"]') ?? null
        const scroller = windowHost.scroller
        if (segment === null || scroller === null || rowKeys.length === 0) return null
        const bounds = scroller.getBoundingClientRect()
        const clamped = Math.min(Math.max(clientY, bounds.top), bounds.bottom)
        const localY = clamped - segment.getBoundingClientRect().top
        const parsed = Number.parseFloat(getComputedStyle(segment).rowGap)
        const gap = Number.isFinite(parsed) ? parsed : 0
        const layout = segmentLayout(rowKeys, rowHeights, ROW_FALLBACK_PX, gap)
        const slot = dropIndexAt(layout, localY, source.index, gap)
        const to = v1RowDropTo(source.index, total, slot)
        if (to === null) return null
        return { to, line: dropLineAt(layout, source.index, to, gap) }
    }

    const rowDrag = createListDrag<TriggerRowRef, RowDrop>({
        scroller: () => windowHost.scroller,
        resolveDrop: resolveRowDrop,
        sameDrop: (a, b) => a === b || (a !== null && b !== null && a.to === b.to && a.line === b.line),
        commit: (source, drop) => {
            if (editable) landRowMove(source, drop.to)
        },
    })

    // What an effect drag holds from the pointer-down on: the row's ref and a plain copy of its effects, both taken after
    // any pending field edit landed, and the effect count the person saw.
    interface EffectSource {
        rowIndex: number
        index: number
        ref: TriggerRowRef
        effects: unknown[]
        count: number
    }
    // `to` is the post-removal effect index; `line` is the list-local y of the boundary the drop takes.
    interface EffectDrop {
        to: number
        line: number
    }

    function resolveEffectDrop(clientY: number, source: EffectSource): EffectDrop | null {
        const list = listRoot?.querySelector<HTMLElement>(`[data-part="studio-scripts-v1-effects"][data-row="${source.rowIndex}"]`) ?? null
        if (list === null) return null
        // The list holds only the effect items, so its children are exactly the drop zones' neighbours.
        const items = Array.from(list.children)
        let at = 0
        items.forEach((item, position) => {
            const rect = item.getBoundingClientRect()
            if (rect.top + rect.height / 2 < clientY) at = position + 1
        })
        const to = v1EffectDropTo(source.index, at, items.length)
        if (to === null) return null
        const top = list.getBoundingClientRect().top
        const edge = at < items.length ? items[at].getBoundingClientRect().top - 2 : (items[items.length - 1]?.getBoundingClientRect().bottom ?? top) + 2
        return { to, line: edge - top }
    }

    function commitEffectDrop(source: EffectSource, drop: EffectDrop): void {
        if (!editable) return
        const next = v1MoveElement(source.effects, source.index, drop.to)
        if (next === null) return
        const form = formOf()
        if (!run(buildV1Array(source.ref, 'effect', v1AsEffects(next))).ok) return
        void focusAfter(form, () => itemAt('effect', source.rowIndex, drop.to)?.querySelector<HTMLElement>('[data-action]:not(:disabled)') ?? null)
    }

    const effectDrag = createListDrag<EffectSource, EffectDrop>({
        scroller: () => windowHost.scroller,
        resolveDrop: resolveEffectDrop,
        sameDrop: (a, b) => a === b || (a !== null && b !== null && a.to === b.to && a.line === b.line),
        commit: commitEffectDrop,
    })
    onDestroy(() => {
        rowDrag.abort()
        effectDrag.abort()
    })

    // A change to the row count, or losing the right to edit, ends either drag without writing: the dragged index and the
    // drop are no longer what the person saw.
    $effect(() => {
        void total
        void editable
        untrack(() => {
            rowDrag.abort()
            effectDrag.abort()
        })
    })

    // The effect count of the dragged effect's row, or -1 once that row is no longer one the editor reads. A number, so a
    // content-only change (the flushed field commit, an outside edit) never re-runs the abort below. It is compared with
    // the count captured at start, because the source exists only after `start`.
    const draggedEffectCount = $derived.by((): number | null => {
        const active = effectDrag.active
        if (active === null) return null
        return rowAt(active.source.rowIndex) === null ? -1 : listOf(active.source.rowIndex, 'effect').length
    })
    $effect(() => {
        const live = draggedEffectCount
        if (live === null) return
        untrack(() => {
            if (effectDrag.active !== null && live !== effectDrag.active.source.count) effectDrag.abort()
        })
    })

    // Only a mouse or a pen drags, only with no drag live, and touch reorders through the buttons.
    function dragAllowed(event: PointerEvent): boolean {
        if (!editable || (event.pointerType !== 'mouse' && event.pointerType !== 'pen')) return false
        if (!event.isPrimary || event.button !== 0) return false
        return rowDrag.active === null && effectDrag.active === null
    }

    function startRowDrag(event: PointerEvent, index: number): void {
        if (!dragAllowed(event) || !flushPendingField()) return
        const ref = triggerRowRef(readRows(), index)
        if (ref === null || rowAt(index) === null) return
        rowDrag.start(event, ref)
    }

    function startEffectDrag(event: PointerEvent, rowIndex: number, index: number): void {
        if (!dragAllowed(event) || !flushPendingField()) return
        const ref = triggerRowRef(readRows(), rowIndex)
        if (ref === null || rowAt(rowIndex) === null) return
        const copy = toPlainJson(listOf(rowIndex, 'effect'))
        if (!Array.isArray(copy) || index < 0 || index >= copy.length) return
        effectDrag.start(event, { rowIndex, index, ref, effects: copy, count: copy.length })
    }

    const buttonClass = 'min-h-11 rounded-md border border-darkborderc px-3 hover:bg-selected cursor-pointer disabled:cursor-default disabled:opacity-50'
    // Shown where a fine pointer exists; a touch pointer on it starts nothing.
    const handleClass = 'hidden min-h-11 min-w-11 touch-none select-none items-center justify-center rounded-md hover:bg-selected disabled:cursor-default disabled:opacity-50 [@media(pointer:fine)]:flex cursor-grab'
    const iconButtonClass = 'flex min-h-11 min-w-11 items-center justify-center rounded-md hover:bg-selected cursor-pointer disabled:cursor-default disabled:opacity-50'
    const itemClass = 'flex flex-col gap-2 rounded-md border border-darkborderc p-2'
</script>

<div bind:this={root} class="flex flex-col gap-2">
    <div class="flex flex-wrap items-center gap-2">
        <button type="button" data-part="studio-scripts-v1-add-row" class="{buttonClass} flex items-center gap-1" disabled={!editable} onclick={addRow}><PlusIcon size={16} aria-hidden="true" /><span>{language.add}</span></button>
    </div>
    <div bind:this={listRoot} class="relative">
        <WindowedSegment
            host={windowHost}
            class="flex flex-col gap-1"
            keys={rowKeys}
            {pinned}
            height={{ fallback: ROW_FALLBACK_PX, heights: rowHeights }}
            item={v1Row}
            data-part="studio-scripts-v1-list"
        />
        {#if rowDrag.active?.drop?.line != null}
            <div data-part="studio-scripts-v1-drop-line" aria-hidden="true" class="pointer-events-none absolute inset-x-0 h-0.5 rounded-full bg-selected" style="top: {rowDrag.active.drop.line - 1}px"></div>
        {/if}
    </div>
</div>

{#snippet removeButton(rowIndex: number, list: V1List, index: number)}
    <button type="button" data-action="remove" class={iconButtonClass} aria-label={language.remove} disabled={!editable} onclick={() => removeElement(rowIndex, list, index)}><XIcon size={18} aria-hidden="true" /></button>
{/snippet}

{#snippet conditionItem(rowIndex: number, index: number, condition: unknown)}
    {@const view = v1ConditionView(condition)}
    {@const spec = view.kind === 'spec' ? v1ConditionSpec(view.type) : null}
    <li data-index={index} class={itemClass}>
        {#if view.kind === 'spec' && spec !== null}
            <div class="flex items-end gap-2">
                <div class="min-w-0 flex-1">
                    <StudioTriggerV1Field field={V1_CONDITION_TYPE_FIELD} target={{ kind: 'elementType', list: 'conditions', index }} {rowIndex} {readRows} {editable} run={runField} />
                </div>
                {@render removeButton(rowIndex, 'conditions', index)}
            </div>
            {#each spec.fields as field (field.key)}
                {#if v1FieldShown(field, view.element)}
                    <StudioTriggerV1Field {field} target={{ kind: 'element', list: 'conditions', index, key: field.key }} {rowIndex} {readRows} {editable} run={runField} />
                {/if}
            {/each}
        {:else if view.kind === 'other'}
            <div class="flex items-start gap-2">
                <p class="min-w-0 flex-1 break-words text-sm text-textcolor2">{language.studioScriptsOtherType(clipText(view.typeText, ROW_JSON_LIMIT))}</p>
                {@render removeButton(rowIndex, 'conditions', index)}
            </div>
        {:else}
            {@const json = clippedJson(condition)}
            <div class="flex items-start gap-2">
                <pre class="min-w-0 flex-1 whitespace-pre-wrap break-words font-sans text-sm">{json.shown}</pre>
                {@render removeButton(rowIndex, 'conditions', index)}
            </div>
            {#if json.cut}
                <p class="text-sm text-textcolor2">{language.studioTruncated(ROW_JSON_LIMIT)}</p>
            {/if}
        {/if}
    </li>
{/snippet}

{#snippet effectActions(rowIndex: number, index: number, count: number, effect: unknown)}
    <div class="flex items-center">
        <button type="button" data-part="studio-scripts-v1-effect-drag-handle" data-panel-gesture="off" tabindex="-1" aria-label={language.studioScriptsDragHandle(typeText(effect))} disabled={!editable} class={handleClass} onpointerdown={(event) => startEffectDrag(event, rowIndex, index)}><GripVerticalIcon size={18} aria-hidden="true" /></button>
        <button type="button" data-action="move-up" class={iconButtonClass} aria-label={language.studioScriptsMoveUp} disabled={!editable || index === 0} onclick={() => moveEffect(rowIndex, index, 'up')}><ArrowUpIcon size={18} aria-hidden="true" /></button>
        <button type="button" data-action="move-down" class={iconButtonClass} aria-label={language.studioScriptsMoveDown} disabled={!editable || index >= count - 1} onclick={() => moveEffect(rowIndex, index, 'down')}><ArrowDownIcon size={18} aria-hidden="true" /></button>
        {@render removeButton(rowIndex, 'effect', index)}
    </div>
{/snippet}

{#snippet effectItem(rowIndex: number, index: number, effect: unknown, count: number)}
    {@const kind = isSeamHoldable(effect) ? effectKindOf(effect.type) : null}
    {@const spec = kind === 'v1' ? v1EffectSpec(typeOf(effect)) : null}
    <li data-index={index} class={itemClass}>
        {#if kind === 'v1' && spec !== null && isSeamHoldable(effect)}
            <div class="flex items-end gap-2">
                <div class="min-w-0 flex-1">
                    <StudioTriggerV1Field field={V1_EFFECT_TYPE_FIELD} target={{ kind: 'elementType', list: 'effect', index }} {rowIndex} {readRows} {editable} run={runField} />
                </div>
                {@render effectActions(rowIndex, index, count, effect)}
            </div>
            {#each v1EffectWarnings(rowAt(rowIndex)?.type, effect.type, lowLevel) as warning (warning)}
                <span data-part="studio-scripts-v1-warning" data-warning={warning} class="text-sm text-draculared">{warning === 'invalid' ? language.invaildTriggerEffect : language.triggerLowLevelOnly}</span>
            {/each}
            {#each spec.fields as field (field.key)}
                <StudioTriggerV1Field {field} target={{ kind: 'element', list: 'effect', index, key: field.key }} {rowIndex} {readRows} {editable} run={runField} />
            {/each}
        {:else}
            <div class="flex items-start gap-2">
                <div class="min-w-0 flex-1">
                    {#if kind === 'lua'}
                        <span data-part="studio-scripts-effect-lua" class="flex flex-col gap-1">
                            <span class="line-clamp-4 whitespace-pre-wrap break-words font-mono text-sm">{codeOf(effect)}</span>
                            <span class="text-sm text-textcolor2">{language.studioScriptsEffectLua}</span>
                        </span>
                    {:else if kind === 'legacy'}
                        <span data-part="studio-scripts-effect-legacy" class="flex flex-col gap-1">
                            <span class="line-clamp-4 whitespace-pre-wrap break-words font-mono text-sm">{codeOf(effect)}</span>
                            <span class="text-sm text-textcolor2">{language.studioScriptsEffectLegacy}</span>
                        </span>
                    {:else if kind === 'v2'}
                        <span data-part="studio-scripts-effect-other" class="break-words text-sm text-textcolor2">{language.studioScriptsEffectOtherMode('V2', typeText(effect))}</span>
                    {:else if kind === null}
                        <pre class="whitespace-pre-wrap break-words font-sans text-sm">{clippedJson(effect).shown}</pre>
                    {:else}
                        <span data-part="studio-scripts-effect-unknown" class="break-words text-sm text-textcolor2">{language.studioScriptsUnknownEffect(unknownTypeText(effect))}</span>
                    {/if}
                </div>
                {@render effectActions(rowIndex, index, count, effect)}
            </div>
        {/if}
    </li>
{/snippet}

{#snippet v1Row(key: string)}
    {@const index = Number(key)}
    {@const row = readRows()[index]}
    {#if rowAt(index) !== null}
        {@const isOpen = open.has(index)}
        {@const conditions = listOf(index, 'conditions')}
        {@const effects = listOf(index, 'effect')}
        <div class="flex flex-col gap-1 rounded-md border border-darkborderc">
            <div class="flex items-stretch gap-1 {rowDrag.active?.source.index === index ? 'opacity-60' : ''}">
                <button type="button" data-part="studio-scripts-v1-drag-handle" data-panel-gesture="off" data-index={index} tabindex="-1" aria-label={language.studioScriptsDragHandle(nameOf(index))} disabled={!editable} class={handleClass} onpointerdown={(event) => startRowDrag(event, index)}><GripVerticalIcon size={18} aria-hidden="true" /></button>
                <button
                    type="button"
                    data-part="studio-scripts-v1-row"
                    data-index={index}
                    aria-expanded={isOpen}
                    class="flex min-h-11 min-w-0 flex-1 flex-wrap items-center gap-2 rounded-md px-3 py-1 text-left hover:bg-selected cursor-pointer"
                    onclick={() => toggleRow(index)}
                    onkeydown={(event) => onRowKey(event, index)}
                >
                    <span class="text-xs text-textcolor2">{index + 1}</span>
                    <span class="min-w-0 break-words font-bold">{nameOf(index)}</span>
                    {#if runsOnEveryTrigger(row)}
                        <span data-part="studio-scripts-every-trigger" class="w-full text-xs text-textcolor2">{language.studioScriptsEveryTrigger}</span>
                    {/if}
                </button>
                <button type="button" data-action="move-up" data-index={index} class={iconButtonClass} aria-label={language.studioScriptsMoveUp} disabled={!editable || v1RowMoveTo(index, total, 'up') === null} onclick={() => moveRow(index, 'up')}><ArrowUpIcon size={18} aria-hidden="true" /></button>
                <button type="button" data-action="move-down" data-index={index} class={iconButtonClass} aria-label={language.studioScriptsMoveDown} disabled={!editable || v1RowMoveTo(index, total, 'down') === null} onclick={() => moveRow(index, 'down')}><ArrowDownIcon size={18} aria-hidden="true" /></button>
                <button type="button" data-action="delete" data-index={index} class="{iconButtonClass} text-draculared" aria-label={language.uiCommon.delete} disabled={!editable} onclick={() => deleteRow(index)}><Trash2Icon size={18} aria-hidden="true" /></button>
            </div>
            {#if isOpen}
                <div class="flex flex-col gap-3 p-2">
                    <StudioTriggerV1Field field={V1_ROW_COMMENT_FIELD} target={{ kind: 'row', field: 'comment' }} rowIndex={index} {readRows} {editable} run={runField} />
                    <StudioTriggerV1Field field={V1_ROW_TYPE_FIELD} target={{ kind: 'row', field: 'type' }} rowIndex={index} {readRows} {editable} run={runField} />
                    <div class="flex flex-col gap-2">
                        <div class="flex items-center justify-between gap-2">
                            <span class="text-textcolor">{language.sidebarUi.conditions}</span>
                            <button type="button" data-part="studio-scripts-v1-condition-add" data-row={index} class={iconButtonClass} aria-label={language.add} disabled={!editable} onclick={() => addElement(index, 'conditions')}><PlusIcon size={18} aria-hidden="true" /></button>
                        </div>
                        {#if conditions.length === 0}
                            <span class="text-sm text-textcolor2">{language.always}</span>
                        {/if}
                        <ul data-part="studio-scripts-v1-conditions" data-row={index} class="flex flex-col gap-2">
                            {#each conditions as condition, position}
                                {@render conditionItem(index, position, condition)}
                            {/each}
                        </ul>
                    </div>
                    <div class="flex flex-col gap-2">
                        <div class="flex items-center justify-between gap-2">
                            <span class="text-textcolor">{language.sidebarUi.effects}</span>
                            <button type="button" data-part="studio-scripts-v1-effect-add" data-row={index} class={iconButtonClass} aria-label={language.add} disabled={!editable} onclick={() => addElement(index, 'effect')}><PlusIcon size={18} aria-hidden="true" /></button>
                        </div>
                        {#if effects.length === 0}
                            <span class="text-sm text-textcolor2">{language.noEffect}</span>
                        {/if}
                        <div class="relative">
                            <ul data-part="studio-scripts-v1-effects" data-row={index} class="flex flex-col gap-2">
                                {#each effects as effect, position}
                                    {@render effectItem(index, position, effect, effects.length)}
                                {/each}
                            </ul>
                            {#if effectDrag.active?.source.rowIndex === index && effectDrag.active.drop != null}
                                <div data-part="studio-scripts-v1-effect-drop-line" aria-hidden="true" class="pointer-events-none absolute inset-x-0 h-0.5 rounded-full bg-selected" style="top: {effectDrag.active.drop.line - 1}px"></div>
                            {/if}
                        </div>
                    </div>
                </div>
            {/if}
        </div>
    {:else}
        {@const json = clippedJson(row)}
        <div data-part="studio-scripts-unreadable-row" class="flex flex-col gap-1 rounded-md border border-darkborderc p-2">
            <p class="text-sm text-textcolor2">{language.studioScriptsUnreadableRow}</p>
            <pre class="whitespace-pre-wrap break-words font-sans text-sm">{json.shown}</pre>
            {#if json.cut}
                <p class="text-sm text-textcolor2">{language.studioTruncated(ROW_JSON_LIMIT)}</p>
            {/if}
            {#if canonicalJson(row) !== null}
                <button type="button" data-part="studio-scripts-unreadable-remove" data-index={index} class="{buttonClass} self-start" aria-label={language.studioScriptsUnreadableRemoveName(index + 1)} aria-disabled={!editable} disabled={!editable} onclick={() => onremove(index, row)}>{language.studioScriptsUnreadableRemove}</button>
            {/if}
        </div>
    {/if}
{/snippet}
