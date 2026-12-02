<script module lang="ts">
    /**
     * The editor's own measured width from which the event list and the selected event's detail sit side by side. Below
     * it they are two levels with a Back between them. The layout follows the editor's own width, not the window's,
     * because the tree and the drawer take part of the page; the Back layer is open under the same test, so a level is
     * hidden exactly while Back can return to it.
     */
    export const EVENTS_SIDE_BY_SIDE_AT = 1000
</script>

<script lang="ts">
    import { EllipsisIcon, GripVerticalIcon, PlusIcon } from '@lucide/svelte'
    import { onDestroy, untrack } from 'svelte'
    import { afterFlush } from '../../ts/afterFlush'
    import { language } from '../../lang'
    import { fillLang } from '../../lang/fill'
    import type { triggerEffect, triggerscript } from '../../ts/process/triggers'
    import { toPlainJson } from '../../ts/storage/store2/codec/normalize'
    import { createStudioToasts } from '../../ts/studio/edit/studioToasts'
    import { buildEventAdd, buildEventDelete, buildEventEffects, buildEventMove, buildEventPaste, buildEventRename, buildEventType, buildUnreadableRemove, triggerRowRef, type RepairOp, type TriggerOp, type TriggerRowRef } from '../../ts/studio/edit/triggerOps'
    import { hasEffectSpec, type SheetRequest } from '../../ts/studio/edit/triggerV2Specs'
    import { runsOnEveryTrigger } from '../../ts/studio/edit/triggerKinds'
    import { eventDropTo, eventMoveTo, type EventMove } from '../../ts/studio/edit/triggerMenus'
    import { createListDrag } from '../../ts/studio/listDrag.svelte'
    import { dropIndexAt, dropLineAt } from '../../ts/windowing/layoutDrop'
    import type { StudioResult } from '../../ts/studio/history/ownerHistory.svelte'
    import type { OwnerKey } from '../../ts/studio/history/ownerPhase'
    import { getStudioHistoryService } from '../../ts/studio/history/studioHistoryService.svelte'
    import { canonicalJson } from '../../ts/studio/history/objectListOps'
    import { isEditorReadable, isSeamHoldable } from '../../ts/studio/scriptMode'
    import { menuStyle, placeRowMenu, readViewport, type MenuPlacement } from '../../ts/studio/menuPlacement'
    import { registerStudioBackLayer } from '../../ts/studio/studioBack.svelte'
    import { studioScreen } from '../../ts/studio/studioScreen.svelte'
    import { pruneHeights, segmentLayout } from '../../ts/windowing/listWindow'
    import { createWindowHost } from '../../ts/windowing/windowHost.svelte'
    import WindowedSegment from '../UI/Windowed/WindowedSegment.svelte'
    import { ROW_JSON_LIMIT, clipText, clippedJson } from './StudioScriptsRows.svelte'
    import StudioTriggerEffectSheet from './StudioTriggerEffectSheet.svelte'
    import StudioTriggerEffects from './StudioTriggerEffects.svelte'

    // The V2 event editor of one owner: the windowed event list, selection mode, the row menu, and the selected event's
    // detail with its effect list. Every write is a `triggerOps` builder passed through `write`, which hands it to the
    // form's `run` (so a refusal shows the form's one line). A row ref is taken when input starts and never held across a
    // landed step of this editor; a landed step also drops every check, because it can shift indices or change an anchor.
    interface Props {
        // The live list, read at each use so a row is the live one and never a snapshot.
        readRows: () => readonly unknown[]
        editable: boolean
        lowLevel: boolean
        owner: OwnerKey
        run: (op: TriggerOp, options?: { reportStep?: boolean }) => StudioResult
        // Called with the landed repair of an inert row, which posts the one removal toast.
        onrepair?: (op: RepairOp, result: StudioResult, row: unknown) => void
    }

    let { readRows, editable, lowLevel, owner, run, onrepair }: Props = $props()

    // One row: the 44 px touch target of a single line. Rows are measured, so a larger font only moves the spacers.
    const ROW_FALLBACK_PX = 44
    const TRIGGER_ON: readonly triggerscript['type'][] = ['start', 'input', 'output', 'manual', 'display', 'request']
    // The select value of a stored Trigger On this app does not list; picking it writes nothing.
    const OTHER_ON = '\u0000other'

    const toasts = createStudioToasts({ service: getStudioHistoryService })

    const total = $derived(readRows().length)
    const rowKeys = $derived(Array.from({ length: Math.max(total - 1, 0) }, (_, index) => String(index + 1)))

    let root = $state<HTMLElement | null>(null)
    let listRoot = $state<HTMLElement | null>(null)
    const windowHost = createWindowHost({ root: () => listRoot })
    onDestroy(() => windowHost.dispose())
    const rowHeights = new Map<string, number>()
    $effect(() => {
        const live = rowKeys
        untrack(() => pruneHeights(rowHeights, live))
    })

    // ---------------------------------------------------------------- state

    let selectedRaw = $state<number | null>(null)
    // The selection as a live, editor-readable event row; null otherwise. Derived, so no effect writes it.
    const selected = $derived.by((): number | null => {
        const index = selectedRaw
        const rows = readRows()
        return index !== null && index >= 1 && index < rows.length && isEditorReadable(rows[index]) ? index : null
    })
    // Which level a narrow layout shows. A side-by-side layout ignores it.
    let level = $state<'list' | 'detail'>('list')
    // The open effect sheet, if any: what it works on is fixed when the action that opened it started.
    interface OpenSheet {
        request: SheetRequest
        ref: TriggerRowRef
        // A plain copy of the event's effects.
        effects: triggerEffect[]
        eventIndex: number
        eventType: unknown
        opener: HTMLElement | null
    }
    let sheet = $state.raw<OpenSheet | null>(null)
    let selecting = $state(false)
    // Event index to the anchor taken when it was checked.
    let checked = $state.raw<ReadonlyMap<number, number>>(new Map())
    let eventClip = $state.raw<unknown[] | null>(null)
    let effectClip = $state.raw<triggerEffect[] | null>(null)
    let width = $state(0)
    const sideBySide = $derived(width >= EVENTS_SIDE_BY_SIDE_AT)
    const showDetail = $derived(selected !== null && (sideBySide || level === 'detail'))
    const listHidden = $derived(!sideBySide && showDetail)
    const detailPageShown = $derived(!sideBySide && level === 'detail' && selected !== null)
    const eventClipHeld = $derived(eventClip !== null && eventClip.length > 0)

    // The layout follows the editor's own width, not the window's: the tree and the drawer take part of the page.
    $effect(() => {
        const element = root
        if (!element) return
        width = element.clientWidth
        if (typeof ResizeObserver === 'undefined') return
        const observer = new ResizeObserver(() => { width = element.clientWidth })
        observer.observe(element)
        return () => observer.disconnect()
    })

    // The detail as a page of its own over the list: detail to list yields to it, so Back returns to the list before the
    // phone leaves the item. The visit id is read so that a new visit on an editor that stays mounted publishes the flag
    // again after the reset cleared it. An open effect sheet counts as part of the page: the screen's own detail-to-list
    // layer must not register above the sheet's Back layer in any layout.
    $effect(() => {
        void studioScreen.visitId
        studioScreen.formDetailPageOpen = detailPageShown || sheet !== null
    })
    onDestroy(() => { studioScreen.formDetailPageOpen = false })
    registerStudioBackLayer({
        isOpen: () => detailPageShown && sheet === null && !studioScreen.searchOpen && !studioScreen.drawerOpen && !studioScreen.historyOpen && !studioScreen.togglePreviewOpen,
        close: () => {
            const index = selected
            level = 'list'
            if (index !== null) void focusRow(index, 'row')
        },
    })

    // ---------------------------------------------------------------- row text

    function onLabel(type: unknown): string {
        switch (type) {
            case 'start': return language.triggerStart
            case 'input': return language.triggerInput
            case 'output': return language.triggerOutput
            case 'manual': return language.triggerManual
            case 'display': return language.editDisplay
            case 'request': return language.editProcess
            default: return language.studioScriptsOtherType(typeof type === 'string' ? clipText(type, ROW_JSON_LIMIT) : clippedJson(type).shown)
        }
    }

    function nameOf(index: number): string {
        const row: unknown = readRows()[index]
        const comment = isSeamHoldable(row) ? row.comment : undefined
        return clipText(typeof comment === 'string' && comment !== '' ? comment : language.sidebarUi.unnamedTrigger, ROW_JSON_LIMIT)
    }

    function typeOfRow(index: number): unknown {
        const row: unknown = readRows()[index]
        return isSeamHoldable(row) ? row.type : undefined
    }

    // Row 0 holds the header; its further effects still run, so they are announced above the list.
    const headerExtra = $derived.by((): { count: number; on: string } | null => {
        const row: unknown = readRows()[0]
        const list = isSeamHoldable(row) && Array.isArray(row.effect) ? row.effect : []
        return list.length > 1 ? { count: list.length - 1, on: onLabel(isSeamHoldable(row) ? row.type : undefined) } : null
    })

    // ---------------------------------------------------------------- focus

    async function focusRow(index: number, control: 'row' | 'menu'): Promise<void> {
        await afterFlush()
        const part = control === 'menu' ? 'studio-scripts-event-menu' : 'studio-scripts-event-row'
        const wrapper = await windowHost.reveal(String(index))
        const target = wrapper?.querySelector<HTMLElement>(`[data-part="${part}"]`) ?? root?.querySelector<HTMLElement>(`[data-part="${part}"][data-index="${index}"]`)
        target?.focus()
    }

    async function focusAdd(): Promise<void> {
        await afterFlush()
        root?.querySelector<HTMLElement>('[data-part="studio-scripts-event-add"]')?.focus()
    }

    // ---------------------------------------------------------------- the write wrapper

    // Every step of this editor goes through here. A landed step drops the checks: it can shift indices or change an
    // anchor, and a check that outlived it would be refused as changed elsewhere. A refusal for that reason closes the
    // menu and drops the checks too, because what they named is gone.
    function write(op: TriggerOp, options?: { reportStep?: boolean }): StudioResult {
        const result = run(op, options)
        if (result.ok || op.refusal() === 'changedElsewhere') {
            checked = new Map()
            if (!result.ok) menu = null
        }
        return result
    }

    // ---------------------------------------------------------------- actions

    function selectRow(index: number): void {
        selectedRaw = index
        level = 'detail'
    }

    function addEvent(): void {
        if (!editable) return
        const op = buildEventAdd()
        if (!write(op).ok) return
        const landed = op.landed()
        if (landed === null) return
        selectRow(landed)
        void afterFlush().then(() => root?.querySelector<HTMLElement>('[data-part="studio-scripts-event-name"]')?.focus())
    }

    function deleteEvents(refs: readonly TriggerRowRef[]): void {
        const rows = readRows()
        if (!editable || refs.length === 0 || refs.length >= rows.length - 1) return
        const first = Math.min(...refs.map((ref) => ref.index))
        const name = refs.length === 1 ? nameOf(refs[0].index) : ''
        const op = buildEventDelete(refs)
        if (!write(op).ok) return
        const deletedId = op.landedDeletedId()
        if (deletedId !== null) toasts.postDeleted(owner, deletedId, language.studioScriptsEventDeleted(name, refs.length), language.studioScriptsEventRestored(refs.length), language.studioScriptsEventRestoreFailed(refs.length))
        selectedRaw = null
        level = 'list'
        const length = readRows().length
        if (first < length) void focusRow(first, 'row')
        else if (first - 1 >= 1) void focusRow(first - 1, 'row')
        else void focusAdd()
    }

    // The Remove of an inert row: the row is the one the person saw, so a changed list refuses it. A landed repair drops
    // the selection and the checks, as a delete does, and focus moves as `deleteEvents` moves it.
    function removeInert(index: number, row: unknown): void {
        if (!editable) return
        const op = buildUnreadableRemove(index, row)
        const result = write(op, { reportStep: true })
        if (!result.ok) return
        onrepair?.(op, result, row)
        selectedRaw = null
        level = 'list'
        const length = readRows().length
        if (index < length) void focusRow(index, 'row')
        else if (index - 1 >= 1) void focusRow(index - 1, 'row')
        else void focusAdd()
    }

    function moveEvent(ref: TriggerRowRef, action: EventMove): void {
        moveEventTo(ref, eventMoveTo(ref.index, readRows().length, action))
    }

    // The one write of a Move and of a drop: the event lands on the post-removal index `to`.
    function moveEventTo(ref: TriggerRowRef, to: number | null): void {
        if (!editable || to === null) return
        const op = buildEventMove(ref, to)
        if (!write(op).ok) return
        const landed = op.landed()
        if (landed === null) return
        selectedRaw = landed
        void focusRow(landed, 'row')
    }

    function pasteEvents(ref: TriggerRowRef): void {
        if (!editable || !eventClipHeld || eventClip === null) return
        const op = buildEventPaste(ref, eventClip)
        if (!write(op).ok) return
        const landed = op.landed()
        if (landed === null) return
        selectedRaw = landed
        void focusRow(landed, 'row')
    }

    // A copy of the live event rows, plain and in stored key order; never row 0, and only rows the editor reads.
    function copyRows(indices: readonly number[]): void {
        const rows = readRows()
        const copy: unknown[] = []
        for (const index of [...indices].sort((a, b) => a - b)) {
            const row: unknown = rows[index]
            if (index < 1 || !isEditorReadable(row)) continue
            const plain = toPlainJson(row)
            if (plain !== undefined) copy.push(plain)
        }
        if (copy.length > 0) eventClip = copy
    }

    // ---------------------------------------------------------------- the effect sheet

    // The ref and effect copy of an Add are taken at the click; those of Insert above and Edit come from the effect
    // menu's open-time snapshot, so any change to the event since the menu opened refuses the Save.
    type SheetPick = { kind: 'add' } | { kind: 'insert'; index: number; ref: TriggerRowRef; effects: triggerEffect[] } | { kind: 'edit'; index: number; ref: TriggerRowRef; effects: triggerEffect[] }

    function openerOf(pick: SheetPick): HTMLElement | null {
        const part = pick.kind === 'add' ? 'studio-scripts-effect-add' : 'studio-scripts-effect-menu'
        const at = pick.kind === 'add' ? '' : `[data-index="${pick.index}"]`
        return root?.querySelector<HTMLElement>(`[data-part="${part}"]${at}`) ?? null
    }

    function openSheet(pick: SheetPick): void {
        if (!editable || selected === null) return
        const row: unknown = readRows()[selected]
        if (!isSeamHoldable(row)) return
        let ref: TriggerRowRef | null
        let effects: unknown
        if (pick.kind === 'add') {
            ref = triggerRowRef(readRows(), selected)
            effects = toPlainJson(row.effect)
        } else {
            ref = pick.ref
            effects = pick.effects
        }
        if (ref === null || !Array.isArray(effects)) return
        if (pick.kind === 'edit') {
            const type = (effects[pick.index] as { type?: unknown } | undefined)?.type
            if (typeof type !== 'string' || !hasEffectSpec(type)) return
        }
        const request: SheetRequest = pick.kind === 'add' ? { kind: 'add' } : { kind: pick.kind, index: pick.index }
        sheet = { request, ref, effects: effects as triggerEffect[], eventIndex: selected, eventType: row.type, opener: openerOf(pick) }
    }

    // Every way out closes the sheet: a landed step, an unchanged one and a refusal alike. A refusal shows the form's line.
    function saveSheet(next: triggerEffect[], focus: number): void {
        const open = sheet
        if (open === null) return
        const result = write(buildEventEffects(open.ref, next))
        sheet = null
        if (!result.ok) return
        void afterFlush().then(() => root?.querySelector<HTMLElement>(`[data-part="studio-scripts-effect-menu"][data-index="${focus}"]`)?.focus())
    }

    // A sheet whose event is gone or unreadable closes without writing.
    $effect(() => {
        const open = sheet
        if (open === null) return
        if (selected !== open.eventIndex) untrack(() => { sheet = null })
    })

    // ---------------------------------------------------------------- selection mode

    function toggleSelecting(): void {
        selecting = !selecting
        if (!selecting) checked = new Map()
    }

    function check(index: number, on: boolean): void {
        const next = new Map(checked)
        if (!on) {
            next.delete(index)
        } else {
            const ref = triggerRowRef(readRows(), index)
            if (ref === null) return
            next.set(index, ref.anchor)
        }
        checked = next
    }

    const checkedRefs = (): TriggerRowRef[] => [...checked].map(([index, anchor]) => ({ index, anchor }))
    const deleteBlocked = $derived(!editable || checked.size === 0 || checked.size >= total - 1)

    // ---------------------------------------------------------------- the detail

    const liveName = $derived.by(() => {
        const row: unknown = selected === null ? undefined : readRows()[selected]
        const comment = isSeamHoldable(row) ? row.comment : undefined
        return typeof comment === 'string' ? comment : ''
    })
    const liveOn = $derived(selected === null ? undefined : typeOfRow(selected))
    const onKnown = $derived(typeof liveOn === 'string' && TRIGGER_ON.some((type) => type === liveOn))
    let nameRef: TriggerRowRef | null = null

    function nameFocused(): void {
        nameRef = selected === null ? null : triggerRowRef(readRows(), selected)
    }

    function commitName(input: HTMLInputElement): void {
        const draft = input.value
        if (selected === null || draft === liveName) return
        const ref = nameRef ?? triggerRowRef(readRows(), selected)
        if (ref === null) {
            input.value = liveName
            return
        }
        const op = buildEventRename(ref, draft)
        if (write(op).ok) {
            const landed = op.landed()
            nameRef = landed === null ? null : triggerRowRef(readRows(), landed)
        } else {
            input.value = liveName
        }
    }

    function onNameKey(event: KeyboardEvent): void {
        if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229) return
        event.preventDefault()
        commitName(event.currentTarget as HTMLInputElement)
    }

    function onTriggerOn(select: HTMLSelectElement): void {
        const value = TRIGGER_ON.find((type) => type === select.value)
        const ref = selected === null ? null : triggerRowRef(readRows(), selected)
        const stored = onKnown ? String(liveOn) : OTHER_ON
        if (value === undefined || ref === null) {
            select.value = stored
            return
        }
        if (!write(buildEventType(ref, value)).ok) select.value = stored
    }

    // ---------------------------------------------------------------- the row menu

    interface Anchored {
        index: number
        ref: TriggerRowRef
        // A plain copy of the row as it was when the menu opened.
        copy: unknown
        place: MenuPlacement
    }
    let menu = $state.raw<Anchored | null>(null)
    let menuElement = $state<HTMLElement | undefined>()

    // A menu whose row is gone, or whose right to write ended, closes without writing.
    $effect(() => {
        const open = menu
        if (open === null) return
        if (open.index < total && editable) return
        untrack(() => { menu = null })
    })

    $effect(() => {
        if (menu === null) return
        function onPointerDown(event: PointerEvent): void {
            const target = event.target
            if (!(target instanceof Node)) return
            if (menuElement?.contains(target)) return
            if (target instanceof Element && target.closest('[data-part="studio-scripts-event-menu"]')) return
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
        const ref = triggerRowRef(readRows(), index)
        if (ref === null || !isEditorReadable(readRows()[index])) return
        const rect = button.getBoundingClientRect()
        menu = { index, ref, copy: toPlainJson(readRows()[index]), place: placeRowMenu(rect, readViewport(), ITEMS.length) }
        await afterFlush()
        menuElement?.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)')?.focus()
    }

    function closeMenu(returnFocus: boolean): void {
        const index = menu?.index ?? null
        menu = null
        if (returnFocus && index !== null) void focusRow(index, 'menu')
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

    type MenuAction = 'move-up' | 'move-down' | 'move-top' | 'move-bottom' | 'copy' | 'paste-above' | 'delete'
    const MOVE_OF: Record<'move-up' | 'move-down' | 'move-top' | 'move-bottom', EventMove> = { 'move-up': 'up', 'move-down': 'down', 'move-top': 'top', 'move-bottom': 'bottom' }
    const ITEMS: readonly { action: MenuAction; label: () => string }[] = [
        { action: 'move-up', label: () => language.studioScriptsMoveUp },
        { action: 'move-down', label: () => language.studioScriptsMoveDown },
        { action: 'move-top', label: () => language.studioScriptsMoveTop },
        { action: 'move-bottom', label: () => language.studioScriptsMoveBottom },
        { action: 'copy', label: () => language.copy },
        { action: 'paste-above', label: () => language.studioScriptsPasteAbove },
        { action: 'delete', label: () => language.uiCommon.delete },
    ]

    function itemEnabled(open: Anchored, action: MenuAction): boolean {
        if (!editable) return false
        if (action === 'copy') return true
        if (action === 'paste-above') return eventClipHeld
        if (action === 'delete') return total - 1 > 1
        return eventMoveTo(open.index, total, MOVE_OF[action]) !== null
    }

    function choose(action: MenuAction): void {
        const open = menu
        menu = null
        if (open === null || !editable) return
        if (action === 'copy') {
            if (open.copy !== undefined) eventClip = [open.copy]
            void focusRow(open.index, 'menu')
        } else if (action === 'paste-above') {
            pasteEvents(open.ref)
        } else if (action === 'delete') {
            deleteEvents([open.ref])
        } else {
            moveEvent(open.ref, MOVE_OF[action])
        }
    }

    // ---------------------------------------------------------------- drag

    // `to` is the post-removal event index a Move would land on; `line` is the segment-local y of the boundary it takes.
    // The segment holds event rows 1.., so its slot `i` is event row `i + 1` and row 0 is never a drop target.
    interface EventDrop {
        to: number
        line: number | null
    }

    function resolveDrop(clientY: number, source: TriggerRowRef): EventDrop | null {
        const segment = listRoot?.querySelector<HTMLElement>('[data-part="studio-scripts-event-list"]') ?? null
        const scroller = windowHost.scroller
        if (segment === null || scroller === null || rowKeys.length === 0) return null
        const bounds = scroller.getBoundingClientRect()
        const clamped = Math.min(Math.max(clientY, bounds.top), bounds.bottom)
        const localY = clamped - segment.getBoundingClientRect().top
        const parsed = Number.parseFloat(getComputedStyle(segment).rowGap)
        const gap = Number.isFinite(parsed) ? parsed : 0
        const layout = segmentLayout(rowKeys, rowHeights, ROW_FALLBACK_PX, gap)
        const slot = dropIndexAt(layout, localY, source.index - 1, gap)
        const to = eventDropTo(source.index, total, slot + 1)
        if (to === null) return null
        return { to, line: dropLineAt(layout, source.index - 1, to - 1, gap) }
    }

    const drag = createListDrag<TriggerRowRef, EventDrop>({
        scroller: () => windowHost.scroller,
        resolveDrop,
        sameDrop: (a, b) => a === b || (a !== null && b !== null && a.to === b.to && a.line === b.line),
        commit: (source, drop) => moveEventTo(source, drop.to),
    })
    onDestroy(() => drag.abort())

    // A change to the list, or losing the right to edit it, ends a drag without writing: the dragged row's index and the
    // drop are no longer what the person saw.
    $effect(() => {
        void total
        void editable
        untrack(() => drag.abort())
    })

    // Only a mouse or a pen drags; touch reorders through the row menu and Alt+Up/Down.
    function startDrag(event: PointerEvent, index: number): void {
        if (!editable || (event.pointerType !== 'mouse' && event.pointerType !== 'pen')) return
        const ref = triggerRowRef(readRows(), index)
        if (ref === null || !isEditorReadable(readRows()[index])) return
        drag.start(event, ref)
    }

    // ---------------------------------------------------------------- row keys

    // Arrows move the selection, Alt+Up/Down moves the event, Ctrl+C copies, Ctrl+V pastes above. Delete is not bound:
    // an event goes only through its menu or selection mode.
    function onRowKey(event: KeyboardEvent, index: number): void {
        if (event.isComposing || event.keyCode === 229) return
        const plain = !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey
        if (plain && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
            const next = index + (event.key === 'ArrowUp' ? -1 : 1)
            if (next < 1 || next >= total || !isEditorReadable(readRows()[next])) return
            event.preventDefault()
            selectedRaw = next
            void focusRow(next, 'row')
            return
        }
        if (!editable) return
        if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
            event.preventDefault()
            const ref = triggerRowRef(readRows(), index)
            if (ref !== null) moveEvent(ref, event.key === 'ArrowUp' ? 'up' : 'down')
            return
        }
        const modifier = (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey
        if (modifier && (event.key === 'c' || event.key === 'C')) {
            event.preventDefault()
            copyRows([index])
        } else if (modifier && (event.key === 'v' || event.key === 'V')) {
            event.preventDefault()
            const ref = triggerRowRef(readRows(), index)
            if (ref !== null) pasteEvents(ref)
        }
    }

    const buttonClass = 'min-h-11 rounded-md border border-darkborderc px-3 hover:bg-selected cursor-pointer disabled:cursor-default disabled:opacity-50'
    const iconButtonClass = 'flex min-h-11 min-w-11 items-center justify-center rounded-md hover:bg-selected cursor-pointer disabled:cursor-default disabled:opacity-50'
    // Shown where a fine pointer exists; a touch pointer on it starts nothing.
    const handleClass = 'hidden min-h-11 min-w-11 touch-none select-none items-center justify-center rounded-md hover:bg-selected disabled:cursor-default disabled:opacity-50 [@media(pointer:fine)]:flex'
    const itemClass = 'min-h-11 w-full px-3 text-left hover:bg-selected cursor-pointer disabled:cursor-default disabled:opacity-50'
    const fieldClass = 'min-h-11 w-full rounded-md border border-darkborderc bg-darkbg px-2 text-textcolor'
</script>

<div bind:this={root} class={sideBySide ? 'flex flex-row items-start gap-4' : 'flex flex-col gap-3'}>
    <div hidden={listHidden} data-part="studio-scripts-events" class={sideBySide ? 'w-80 shrink-0' : 'w-full min-w-0'}>
        <div class="flex flex-col gap-2">
            <h3 class="font-bold">{language.studioScriptsEvents}</h3>
            {#if headerExtra !== null}
                <p data-part="studio-scripts-extra" class="text-sm text-textcolor2">{language.studioScriptsHeaderEffects(headerExtra.count, headerExtra.on)}</p>
            {/if}
            <div class="flex flex-wrap items-center gap-2">
                <button type="button" data-part="studio-scripts-event-add" class="{buttonClass} flex items-center gap-1" disabled={!editable} onclick={addEvent}><PlusIcon size={16} aria-hidden="true" /><span>{language.studioScriptsAddEvent}</span></button>
                <button type="button" data-part="studio-scripts-select-toggle" class="{buttonClass} {selecting ? 'bg-selected' : ''}" aria-pressed={selecting} onclick={toggleSelecting}>{language.studioScriptsSelect}</button>
            </div>
            {#if selecting}
                <div class="flex flex-wrap items-center gap-2">
                    <span class="text-sm text-textcolor2">{fillLang(language.sidebarUi.nSelected, { count: checked.size })}</span>
                    <button type="button" data-part="studio-scripts-selection-delete" class="{buttonClass} text-draculared" disabled={deleteBlocked} onclick={() => deleteEvents(checkedRefs())}>{language.uiCommon.delete}</button>
                    <button type="button" data-part="studio-scripts-selection-copy" class={buttonClass} disabled={checked.size === 0} onclick={() => copyRows([...checked.keys()])}>{language.copy}</button>
                </div>
            {/if}
            <div bind:this={listRoot} class="relative">
                <WindowedSegment
                    host={windowHost}
                    tag="ul"
                    class="flex flex-col gap-1"
                    keys={rowKeys}
                    height={{ fallback: ROW_FALLBACK_PX, heights: rowHeights }}
                    item={eventRow}
                    data-part="studio-scripts-event-list"
                />
                {#if drag.active?.drop?.line != null}
                    <div data-part="studio-scripts-event-drop-line" aria-hidden="true" class="pointer-events-none absolute inset-x-0 h-0.5 rounded-full bg-selected" style="top: {drag.active.drop.line - 1}px"></div>
                {/if}
            </div>
        </div>
    </div>
    {#if showDetail && selected !== null}
        <div class="flex min-w-0 flex-1 flex-col gap-3">
            <label class="flex flex-col gap-1">
                <span class="text-sm text-textcolor2">{language.name}</span>
                <input
                    type="text"
                    data-part="studio-scripts-event-name"
                    class={fieldClass}
                    value={liveName}
                    disabled={!editable}
                    onfocus={nameFocused}
                    onblur={(event) => commitName(event.currentTarget)}
                    onkeydown={onNameKey}
                />
            </label>
            <label class="flex flex-col gap-1">
                <span class="text-sm text-textcolor2">{language.triggerOn}</span>
                <select data-part="studio-scripts-event-on" class={fieldClass} value={onKnown ? String(liveOn) : OTHER_ON} disabled={!editable} onchange={(event) => onTriggerOn(event.currentTarget)}>
                    {#each TRIGGER_ON as type (type)}
                        <option value={type}>{onLabel(type)}</option>
                    {/each}
                    {#if !onKnown}
                        <option value={OTHER_ON}>{onLabel(liveOn)}</option>
                    {/if}
                </select>
            </label>
            <StudioTriggerEffects {readRows} eventIndex={selected} {editable} {lowLevel} run={write} {effectClip} onclip={(clip) => { effectClip = clip }} canEdit={hasEffectSpec} onpick={openSheet} />
        </div>
    {/if}
</div>

{#snippet eventRow(key: string)}
    {@const index = Number(key)}
    {@const row = readRows()[index]}
    {#if isEditorReadable(row)}
        {@const dragging = drag.active?.source.index === index}
        <div class="flex items-stretch gap-1 {dragging ? 'opacity-60' : ''}" data-dragging={dragging ? 'true' : undefined}>
            <button
                type="button"
                data-part="studio-scripts-event-drag-handle"
                data-panel-gesture="off"
                tabindex="-1"
                aria-label={language.studioScriptsDragHandle(nameOf(index))}
                disabled={!editable}
                class="{handleClass} cursor-grab"
                onpointerdown={(event) => startDrag(event, index)}
            ><GripVerticalIcon size={18} aria-hidden="true" /></button>
            {#if selecting}
                <input type="checkbox" data-index={index} class="min-h-11 min-w-11" checked={checked.has(index)} disabled={!editable} aria-label={nameOf(index)} onchange={(event) => check(index, event.currentTarget.checked)} />
            {/if}
            <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
            <div class="flex min-w-0 flex-1 items-stretch gap-1" role="group" onkeydown={(event) => onRowKey(event, index)}>
                <button
                    type="button"
                    data-part="studio-scripts-event-row"
                    data-index={index}
                    aria-current={selected === index ? 'true' : undefined}
                    class="flex min-h-11 min-w-0 flex-1 flex-wrap items-center gap-2 rounded-md border border-darkborderc px-3 py-1 text-left hover:bg-selected cursor-pointer {selected === index ? 'bg-selected' : ''}"
                    onclick={() => selectRow(index)}
                >
                    <span class="text-xs text-textcolor2">{index}</span>
                    <span class="min-w-0 break-words font-bold">{nameOf(index)}</span>
                    <span class="text-xs text-textcolor2">{onLabel(typeOfRow(index))}</span>
                    {#if runsOnEveryTrigger(row)}
                        <span data-part="studio-scripts-every-trigger" class="w-full text-xs text-textcolor2">{language.studioScriptsEveryTrigger}</span>
                    {/if}
                </button>
                <button
                    type="button"
                    data-part="studio-scripts-event-menu"
                    data-index={index}
                    class={iconButtonClass}
                    aria-label={language.studioRegexRowMenu(nameOf(index))}
                    aria-haspopup="menu"
                    aria-expanded={menu !== null && menu.index === index}
                    disabled={!editable}
                    onclick={(event) => openMenu(index, event.currentTarget)}
                ><EllipsisIcon size={18} aria-hidden="true" /></button>
            </div>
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
                <button type="button" data-part="studio-scripts-unreadable-remove" data-index={index} class="{buttonClass} self-start" aria-label={language.studioScriptsUnreadableRemoveName(index)} aria-disabled={!editable} disabled={!editable} onclick={() => removeInert(index, row)}>{language.studioScriptsUnreadableRemove}</button>
            {/if}
        </div>
    {/if}
{/snippet}

{#if sheet !== null}
    {@const open = sheet}
    <StudioTriggerEffectSheet request={open.request} effects={open.effects} eventType={open.eventType} {lowLevel} {editable} {readRows} opener={open.opener} onsave={saveSheet} oncancel={() => { sheet = null }} />
{/if}

{#if menu !== null}
    {@const open = menu}
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
    <div
        bind:this={menuElement}
        role="menu"
        tabindex="-1"
        data-menu="event"
        class="fixed z-50 flex min-w-48 flex-col overflow-y-auto rounded-md border border-darkborderc bg-darkbg text-textcolor"
        style={menuStyle(open.place)}
        onkeydown={onMenuKey}
    >
        {#each ITEMS as item (item.action)}
            <button type="button" role="menuitem" data-action={item.action} class="{itemClass} {item.action === 'delete' ? 'text-draculared' : ''}" disabled={!itemEnabled(open, item.action)} onclick={() => choose(item.action)}>{item.label()}</button>
        {/each}
    </div>
{/if}
