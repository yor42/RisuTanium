<script module lang="ts">
    import type { LoreTracked } from '../../ts/studio/edit/loreListModel'

    /** What an own op does to the selection once it lands (Rule L): nothing new opens, an added row opens, a delete leaves. */
    export type LoreRunEffect = 'same' | 'opens' | 'removes'
    export type LoreControl = 'name' | 'menu' | 'toggle'
    /** Where the list puts focus once the rows are rendered. The target is resolved on the live rows at that time. */
    export interface LoreFocusRequest {
        target: LoreTracked
        hint: number
        control: LoreControl
    }
</script>

<script lang="ts">
    import { ChevronDownIcon, ChevronRightIcon, EllipsisIcon, FileTextIcon, FolderIcon, FolderOpenIcon, GripVerticalIcon, LinkIcon, PlusIcon, FolderPlusIcon, TriangleAlertIcon, UploadIcon, DownloadIcon, ListChecksIcon, CopyIcon, ClipboardPasteIcon, ReplaceIcon, UserPlusIcon } from '@lucide/svelte'
    import { onDestroy, untrack } from 'svelte'
    import { afterFlush } from '../../ts/afterFlush'
    import { language } from '../../lang'
    import { canonicalJson } from '../../ts/studio/history/objectListOps'
    import {
        ancestorFolderKeys,
        displayNameOf,
        displayParentKeys,
        isFolderRow,
        isLinkRow,
        isLoreRow,
        loreListRows,
        moveTargets,
        resolveTracked,
        rowKeyAt,
        siblingPlace,
        subtreeIndexes,
        trackedOf,
        type LoreListRow,
        type LoreSurface,
    } from '../../ts/studio/edit/loreListModel'
    import {
        loreAddEntry,
        loreAddFolder,
        loreAlwaysActive,
        loreBulkActive,
        loreDuplicate,
        loreMove,
        loreMoveOutcome,
        loreRemoveNonEntry,
        type LoreMove,
        type LoreOp,
        type LorePlace,
    } from '../../ts/studio/edit/loreListOps'
    import type { LoreHost } from '../../ts/studio/edit/loreListModel'
    import { loreImportPicked, loreReplaceApply, lorePaste, type LorePasteSummary, type LoreRegexPreview } from '../../ts/studio/edit/loreBulk'
    import { copyLoreRows, readLoreClipboard } from '../../ts/studio/edit/loreClipboard.svelte'
    import type { LoreRegexRunOptions } from '../../ts/studio/edit/loreRegexClient'
    import type { ObjEntry } from '../../ts/studio/history/objectListOps'
    import type { StudioResult } from '../../ts/studio/history/ownerHistory.svelte'
    import { postToast } from '../../ts/toast/toastHost.svelte'
    import { loreIndexOfItemId, loreItemIdOf } from '../../ts/studio/ownerModel'
    import { openStudioListRow, studioScreen, takeStudioListReveal } from '../../ts/studio/studioScreen.svelte'
    import { menuStyle, placeRowMenu, readViewport, type MenuPlacement } from '../../ts/studio/menuPlacement'
    import { registerStudioBackLayer } from '../../ts/studio/studioBack.svelte'
    import { createListDrag } from '../../ts/studio/listDrag.svelte'
    import { rowAtY } from '../../ts/windowing/layoutDrop'
    import { pruneHeights, segmentLayout } from '../../ts/windowing/listWindow'
    import { createWindowHost } from '../../ts/windowing/windowHost.svelte'
    import WindowedSegment from '../UI/Windowed/WindowedSegment.svelte'
    import Help from '../Others/Help.svelte'
    import StudioLoreFindReplace from './StudioLoreFindReplace.svelte'
    import StudioLoreImportFrom from './StudioLoreImportFrom.svelte'

    // One row: the 44 px touch target of a single truncated line. Rows are measured, so a larger font only moves the spacers.
    const LORE_ROW_FALLBACK_PX = 44
    const INDENT_PX = 16

    // The lorebook list of one owner. It shows what the pane hands it and acts only through the pane's `runOwn` and
    // `requestDelete`. Every menu, sheet and question it opens holds the list token and the entry it was opened on (a
    // `LoreSurface`), builds only from those, and closes, writing nothing, as soon as the pane says the surface is no
    // longer live.
    interface Props {
        ownerKey: string
        ownerId: string
        host: LoreHost
        // Read at every use, so an element is the live one and never a snapshot.
        readLive: () => readonly unknown[]
        editable: boolean
        bulkEnabling: boolean
        listToken: number
        expanded: ReadonlySet<string>
        focusRequest: LoreFocusRequest | null
        surfaceIsLive: (surface: LoreSurface) => boolean
        runOwn: (op: LoreOp, effect: LoreRunEffect, surface: LoreSurface, control?: LoreControl) => StudioResult
        requestDelete: (surface: LoreSurface) => void
        onexpand: (keys: readonly string[]) => void
        ontoggle: (key: string) => void
        onfocused: () => void
        // Where Copy says the rows came from: the character (for a chat, the one that holds it) or null for a module.
        chaId?: string | null
        ownerLabel?: string
        // Tests inject a regex port and a short debounce.
        regexOptions?: LoreRegexRunOptions
        regexDebounceMs?: number
    }

    let { ownerKey, ownerId, host, readLive, editable, bulkEnabling, listToken, expanded, focusRequest, surfaceIsLive, runOwn, requestDelete, onexpand, ontoggle, onfocused, chaId = null, ownerLabel = '', regexOptions = {}, regexDebounceMs }: Props = $props()

    const rows = $derived(readLive())
    const visible = $derived(loreListRows(rows, expanded))
    const rowKeys = $derived(visible.map((row) => row.key))
    const rowByKey = $derived(new Map(visible.map((row): [string, LoreListRow] => [row.key, row])))

    let root = $state<HTMLElement | null>(null)
    let listRoot = $state<HTMLElement | null>(null)
    const windowHost = createWindowHost({ root: () => listRoot })
    onDestroy(() => windowHost.dispose())
    // The list owns the measured heights so a drop position is computed from the layout, not from mounted rows.
    const rowHeights = new Map<string, number>()
    $effect(() => {
        const live = rowKeys
        untrack(() => pruneHeights(rowHeights, live))
    })

    const CONTROL_PART: Record<LoreControl, string> = {
        name: 'studio-lore-row-name',
        menu: 'studio-lore-row-menu',
        toggle: 'studio-lore-row-toggle',
    }

    function labelOf(row: LoreListRow): string {
        if (row.name !== null) return row.name
        return row.kind === 'folder' ? language.sidebarUi.unnamedFolder : language.sidebarUi.unnamedLore
    }

    // ---------------------------------------------------------------- focus

    // A control that lost its row hands focus to the list root, but only when focus was in the list or on nothing: a
    // focus the user moved elsewhere stays there.
    function focusRootIfLost(): void {
        const active = document.activeElement
        if (root !== null && (active === null || active === document.body || root.contains(active))) root.focus()
    }

    async function placeFocus(request: LoreFocusRequest, alive: () => boolean): Promise<void> {
        await afterFlush()
        if (!alive()) return
        const now = readLive()
        const at = resolveTracked(now, request.target, request.hint)
        if (at !== null) {
            const wrapper = await windowHost.reveal(rowKeyAt(now, at))
            if (!alive()) return
            const target = wrapper?.querySelector<HTMLElement>(`[data-part="${CONTROL_PART[request.control]}"]`) ?? wrapper?.querySelector<HTMLElement>(`[data-part="${CONTROL_PART.name}"]`) ?? null
            if (target !== null) {
                target.focus()
                return
            }
        }
        focusRootIfLost()
    }

    $effect(() => {
        const request = focusRequest
        if (request === null || root === null) return
        let alive = true
        void placeFocus(request, () => alive).then(() => {
            if (alive) untrack(onfocused)
        })
        return () => { alive = false }
    })

    // Back from an entry opened here shows the list again: the entry's item id becomes an index on the rows as they are
    // now, its folders open, and its row is scrolled into the band and focused. An id that is not an item of this owner
    // belongs to another list and is left alone; an item with no row spends the request with nothing shown.
    $effect(() => {
        const id = studioScreen.revealListRow
        if (id === null || listRoot === null) return
        const index = loreIndexOfItemId(ownerId, id)
        if (index === undefined) return
        let alive = true
        untrack(() => {
            const now = readLive()
            const element: unknown = now[index]
            if (index >= now.length || typeof element !== 'object' || element === null) {
                takeStudioListReveal(id)
                return
            }
            onexpand(ancestorFolderKeys(now, index))
            void afterFlush().then(async () => {
                if (!alive) return
                const after = readLive()
                if (typeof after[index] !== 'object' || after[index] === null) {
                    takeStudioListReveal(id)
                    return
                }
                const wrapper = await windowHost.reveal(rowKeyAt(after, index))
                if (!alive) return
                takeStudioListReveal(id)
                wrapper?.querySelector<HTMLElement>('[data-part="studio-lore-row-name"]')?.focus()
            })
        })
        return () => { alive = false }
    })

    // ---------------------------------------------------------------- surfaces

    interface Anchored {
        surface: LoreSurface
        place: MenuPlacement
    }
    let menu = $state.raw<Anchored | null>(null)
    let bulk = $state.raw<Anchored | null>(null)
    let sheet = $state.raw<LoreSurface | null>(null)
    let menuElement = $state<HTMLElement | undefined>()
    let sheetElement = $state<HTMLElement | undefined>()

    function listSurface(index: number): LoreSurface | null {
        const target = trackedOf(rows, index)
        return target === null ? null : { token: { from: 'list', n: listToken }, target, hint: index }
    }

    // The optional items of a row's menu; the template and the placement count read the same predicates.
    function offersMoveOut(row: unknown): boolean {
        return isLoreRow(row) && typeof row.folder === 'string' && row.folder !== ''
    }

    function offersDuplicate(row: unknown): boolean {
        return isLoreRow(row) && row.mode !== 'folder' && !isLinkRow(row)
    }

    // Move up, down, top, bottom and to folder, then the optional items, then Delete.
    function menuItemCount(row: unknown): number {
        return 5 + (offersMoveOut(row) ? 1 : 0) + (offersDuplicate(row) ? 1 : 0) + 1
    }

    const BULK_ITEM_COUNT = 2

    function closeSurfaces(): void {
        menu = null
        bulk = null
        sheet = null
    }

    // A surface whose view closed or whose entry is gone ends without writing. Focus moves to the list root only when it
    // was inside the closing surface or on nothing.
    $effect(() => {
        const open = menu?.surface ?? sheet ?? bulk?.surface ?? null
        if (open === null || surfaceIsLive(open)) return
        untrack(() => {
            const active = document.activeElement
            const inside = active === null || active === document.body || (menuElement?.contains(active) ?? false) || (sheetElement?.contains(active) ?? false)
            closeSurfaces()
            if (inside) focusRootIfLost()
        })
    })

    // A tap outside the menu closes it; a tap on a trigger is left to the trigger, which toggles.
    $effect(() => {
        if (menu === null && bulk === null) return
        function onPointerDown(event: PointerEvent): void {
            const target = event.target
            if (!(target instanceof Node)) return
            if (menuElement?.contains(target)) return
            if (target instanceof Element && target.closest('[data-part="studio-lore-row-menu"], [data-part="studio-lore-bulk-menu"]')) return
            closeSurfaces()
        }
        window.addEventListener('pointerdown', onPointerDown, true)
        return () => window.removeEventListener('pointerdown', onPointerDown, true)
    })

    async function openMenu(row: LoreListRow, button: HTMLElement): Promise<void> {
        if (menu !== null && menu.surface.hint === row.index) {
            closeMenu(true)
            return
        }
        const surface = listSurface(row.index)
        if (surface === null) return
        closeSurfaces()
        menu = { surface, place: placeRowMenu(button.getBoundingClientRect(), readViewport(), menuItemCount(rows[row.index])) }
        await afterFlush()
        menuElement?.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)')?.focus()
    }

    function closeMenu(returnFocus: boolean): void {
        const surface = menu?.surface ?? sheet ?? bulk?.surface ?? null
        closeSurfaces()
        if (returnFocus && surface?.target) void placeFocus({ target: surface.target, hint: surface.hint, control: 'menu' }, () => true)
    }

    async function openBulk(button: HTMLElement): Promise<void> {
        if (bulk !== null) {
            closeBulk()
            return
        }
        closeSurfaces()
        bulk = { surface: { token: { from: 'list', n: listToken }, target: null, hint: -1 }, place: placeRowMenu(button.getBoundingClientRect(), readViewport(), BULK_ITEM_COUNT) }
        await afterFlush()
        menuElement?.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)')?.focus()
    }

    function closeBulk(): void {
        closeSurfaces()
        root?.querySelector<HTMLElement>('[data-part="studio-lore-bulk-menu"]')?.focus()
    }

    function onMenuKey(event: KeyboardEvent): void {
        if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            if (bulk !== null) closeBulk()
            else closeMenu(true)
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

    // A move or a duplicate from a surface: it closes first, and a result that wrote nothing gives focus back to the
    // row's menu button.
    function act(surface: LoreSurface, op: LoreOp, control: LoreControl = 'menu'): void {
        closeSurfaces()
        const result = runOwn(op, 'same', surface, control)
        if ((!result.ok || result.unchanged === true) && surface.target !== null) void placeFocus({ target: surface.target, hint: surface.hint, control: 'menu' }, () => true)
    }

    function moveFromMenu(move: LoreMove): void {
        const surface = menu?.surface
        if (surface?.target) act(surface, loreMove(surface.target, surface.hint, move))
    }

    function duplicateFromMenu(): void {
        const surface = menu?.surface
        if (surface?.target) act(surface, loreDuplicate(host, surface.target, surface.hint), 'name')
    }

    function deleteFromMenu(): void {
        const surface = menu?.surface
        closeSurfaces()
        if (surface) requestDelete(surface)
    }

    async function openSheet(): Promise<void> {
        const surface = menu?.surface
        if (!surface) return
        menu = null
        sheet = surface
        await afterFlush()
        sheetElement?.querySelector<HTMLElement>('button')?.focus()
    }

    function closeSheet(): void {
        const surface = sheet
        closeSurfaces()
        if (surface?.target) void placeFocus({ target: surface.target, hint: surface.hint, control: 'menu' }, () => true)
    }

    // Back closes the topmost surface: the row menu, the bulk menu and the sheet are never open together, and each one
    // closes before the list lets Back leave the lore list.
    registerStudioBackLayer({ isOpen: () => menu !== null, close: () => closeMenu(true) })
    registerStudioBackLayer({ isOpen: () => bulk !== null, close: () => closeBulk() })
    registerStudioBackLayer({ isOpen: () => sheet !== null, close: () => closeSheet() })

    function moveToFolder(to: string | null): void {
        const surface = sheet
        if (surface?.target) act(surface, loreMove(surface.target, surface.hint, { to }))
    }

    function onSheetKey(event: KeyboardEvent): void {
        if (event.isComposing || event.keyCode === 229) return
        if (event.key !== 'Escape') return
        event.preventDefault()
        event.stopPropagation()
        closeSheet()
    }

    function bulkAction(on: boolean): void {
        const surface = bulk?.surface
        closeSurfaces()
        if (!surface) return
        runOwn(loreBulkActive(on), 'same', surface, 'menu')
        root?.querySelector<HTMLElement>('[data-part="studio-lore-bulk-menu"]')?.focus()
    }

    // The target the sheet moves, and the folders it may move into, on the rows as they are now.
    const sheetIndex = $derived(sheet?.target ? resolveTracked(rows, sheet.target, sheet.hint) : null)
    const sheetTargets = $derived(sheetIndex === null ? [] : moveTargets(rows, sheetIndex))
    const menuIndex = $derived(menu?.surface.target ? resolveTracked(rows, menu.surface.target, menu.surface.hint) : null)
    const menuRow = $derived(menuIndex === null ? null : rows[menuIndex])

    function folderNameOf(key: string | null): string {
        if (key === null) return language.studioLoreTopLevel
        const folder = rows.find((candidate) => isFolderRow(candidate) && candidate.key === key)
        return displayNameOf(folder) ?? language.sidebarUi.unnamedFolder
    }

    // ---------------------------------------------------------------- row actions

    function openRow(row: LoreListRow): void {
        openStudioListRow({ ownerKey, kind: 'lore' }, ownerKey, loreItemIdOf(ownerId, row.index))
    }

    function isActive(row: LoreListRow): boolean {
        const element = rows[row.index]
        return isLoreRow(element) && element.alwaysActive === true
    }

    function toggleActive(row: LoreListRow): void {
        const surface = listSurface(row.index)
        if (surface === null || surface.target === null || !editable) return
        runOwn(loreAlwaysActive(surface.target, row.index, !isActive(row)), 'same', surface, 'toggle')
    }

    // Only an element that is not an object and has a JSON form can be removed here; a keyless folder row is an object and
    // stays inert.
    function removable(row: LoreListRow): boolean {
        const element = rows[row.index]
        return !(typeof element === 'object' && element !== null && !Array.isArray(element)) && canonicalJson(element) !== null
    }

    function removeNonEntry(row: LoreListRow): void {
        if (!editable || !removable(row)) return
        const result = runOwn(loreRemoveNonEntry(rows[row.index], row.index), 'same', { token: { from: 'list', n: listToken }, target: null, hint: row.index })
        if (result.ok) afterFlush().then(focusRootIfLost)
    }

    function addEntry(): void {
        if (!editable) return
        runOwn(loreAddEntry(null), 'opens', { token: { from: 'list', n: listToken }, target: null, hint: -1 })
    }

    function addFolder(): void {
        if (!editable) return
        runOwn(loreAddFolder(), 'opens', { token: { from: 'list', n: listToken }, target: null, hint: -1 })
    }

    // The import holds the list token it started under and writes only when that surface is still live after the pick;
    // a list destroyed during the pick writes nothing.
    let importing = $state(false)
    let destroyed = false
    onDestroy(() => { destroyed = true })

    async function importFiles(): Promise<void> {
        if (!editable || importing) return
        const surface: LoreSurface = { token: { from: 'list', n: listToken }, target: null, hint: -1 }
        importing = true
        try {
            const { runLoreImport } = await import('../../ts/studio/edit/loreFileActions')
            await runLoreImport(host, () => !destroyed && surfaceIsLive(surface), (op) => runOwn(op, 'same', surface))
        } finally {
            importing = false
        }
    }

    async function exportFile(): Promise<void> {
        if (rows.length === 0) return
        const { runLoreExport } = await import('../../ts/studio/edit/loreFileActions')
        await runLoreExport(readLive())
    }

    function onRowKey(event: KeyboardEvent, row: LoreListRow): void {
        if (event.isComposing || event.keyCode === 229 || row.kind === 'nonEntry') return
        const plain = !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey
        if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
            event.preventDefault()
            const surface = listSurface(row.index)
            if (!editable || surface === null || surface.target === null) return
            runOwn(loreMove(surface.target, row.index, event.key === 'ArrowUp' ? 'up' : 'down'), 'same', surface, 'name')
            return
        }
        if (plain && event.key === 'Delete') {
            event.preventDefault()
            const surface = listSurface(row.index)
            if (editable && surface !== null) requestDelete(surface)
            return
        }
        if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
            event.preventDefault()
            const button = (event.currentTarget as HTMLElement).querySelector<HTMLElement>('[data-part="studio-lore-row-menu"]')
            if (editable && button !== null) void openMenu(row, button)
            return
        }
        if (plain && row.kind === 'folder' && event.target instanceof Element && event.target.matches('[data-part="studio-lore-row-name"]')) {
            if ((event.key === 'ArrowRight' && !row.expanded) || (event.key === 'ArrowLeft' && row.expanded)) {
                event.preventDefault()
                toggleFolder(row)
            }
        }
    }

    function toggleFolder(row: LoreListRow): void {
        const element = rows[row.index]
        if (isFolderRow(element)) ontoggle(element.key)
    }

    // ---------------------------------------------------------------- drag

    // The dragged row as the list showed it when the drag began. A change to the list ends the drag, so this stays true
    // for as long as the drag lives.
    interface LoreDragSource {
        surface: LoreSurface
        // The moved rows: the row, or a folder with its subtree.
        block: ReadonlySet<number>
        parents: readonly (string | null)[]
    }

    // One drop: the place the builder is asked for, the line to draw (segment-local y, depth) or the folder to highlight.
    // Only a place the builder would write is ever a drop, so what is shown is what a release commits.
    interface LoreDrop {
        key: string
        place: LorePlace
        line: { y: number; depth: number } | null
        into: string | null
    }

    // The builder's verdict per candidate of the live drag: the rows do not change while a drag lives.
    const verdicts = new Map<string, boolean>()

    // The drop under a pointer height. The pointer is clamped to the scroller, and the row under it comes from the layout,
    // so rows that are not mounted count and measured heights are honoured.
    function resolveDrop(clientY: number, source: LoreDragSource): LoreDrop | null {
        const segment = listRoot?.querySelector<HTMLElement>('[data-part="studio-lore-rows"]') ?? null
        const scroller = windowHost.scroller
        const target = source.surface.target
        if (segment === null || scroller === null || target === null || visible.length === 0) return null
        const bounds = scroller.getBoundingClientRect()
        const clamped = Math.min(Math.max(clientY, bounds.top), bounds.bottom)
        const localY = clamped - segment.getBoundingClientRect().top
        const parsed = Number.parseFloat(getComputedStyle(segment).rowGap)
        const gap = Number.isFinite(parsed) ? parsed : 0
        const layout = segmentLayout(rowKeys, rowHeights, LORE_ROW_FALLBACK_PX, gap)
        const { index, fraction } = rowAtY(layout, localY, gap)

        const offered = (key: string, place: LorePlace, line: LoreDrop['line'], into: string | null): LoreDrop | null => {
            let ok = verdicts.get(key)
            if (ok === undefined) {
                ok = loreMoveOutcome(rows, target, source.surface.hint, place) === 'ok'
                verdicts.set(key, ok)
            }
            return ok ? { key, place, line, into } : null
        }
        // Directly above the visible row at `at`, at that row's depth.
        const above = (at: number): LoreDrop | null => {
            const x = visible[at]
            const anchor = trackedOf(rows, x.index)
            if (anchor === null || source.block.has(x.index)) return null
            return offered(`above:${x.key}`, { container: source.parents[x.index], before: anchor, beforeHint: x.index }, { y: Math.max(0, layout.offsets[at] - gap / 2), depth: x.depth }, null)
        }
        const end = (): LoreDrop | null => offered('end', { container: null, before: null, beforeHint: -1 }, { y: Math.max(0, layout.offsets[visible.length] - gap / 2), depth: 0 }, null)

        if (index >= visible.length) return end()
        const hovered = visible[index]
        if (source.block.has(hovered.index)) return null
        const element = rows[hovered.index]
        const folder = hovered.kind === 'folder' && isFolderRow(element) ? element : null
        if (folder !== null && fraction >= 0.25 && fraction <= 0.75) {
            // Only the first holder of a folder key is a folder to drop into.
            if (rows.findIndex((candidate) => isFolderRow(candidate) && candidate.key === folder.key) !== hovered.index) return null
            return offered(`into:${hovered.key}`, { container: folder.key, before: null, beforeHint: -1 }, null, hovered.key)
        }
        if (fraction < (folder === null ? 0.5 : 0.25)) return above(index)
        return index + 1 < visible.length ? above(index + 1) : end()
    }

    let announcement = $state('')

    // The release: the builder is asked for the drop it offered, and a write that landed is announced from the rows as the
    // landing left them. The moved row is a fresh copy, so its position comes from the landing, not from the old identity.
    function commitDrop(source: LoreDragSource, drop: LoreDrop): void {
        const target = source.surface.target
        if (target === null) return
        const op = loreMove(target, source.surface.hint, drop.place)
        const result = runOwn(op, 'same', source.surface, 'menu')
        if (!result.ok || result.unchanged === true) return
        const at = op.landed()?.index
        if (typeof at !== 'number') return
        const now = readLive()
        const shown = siblingPlace(now, at)
        const holder = shown.container === null ? undefined : now.find((candidate) => isFolderRow(candidate) && candidate.key === shown.container)
        const text = shown.container === null
            ? language.studioLoreMoved(shown.n, shown.total)
            : language.studioLoreMovedInFolder(shown.n, shown.total, displayNameOf(holder) ?? language.sidebarUi.unnamedFolder)
        announcement = ''
        void afterFlush().then(() => { announcement = text })
    }

    const drag = createListDrag<LoreDragSource, LoreDrop>({
        scroller: () => windowHost.scroller,
        resolveDrop,
        sameDrop: (a, b) => a === b || (a !== null && b !== null && a.key === b.key && a.line?.y === b.line?.y),
        commit: commitDrop,
    })
    onDestroy(() => drag.abort())

    // A change to the list, or losing the right to edit it, ends a drag without writing: the dragged row's index and the
    // drop are no longer what the person saw. `visible` re-derives on every field the list reads and on expansion.
    $effect(() => {
        void visible
        void editable
        untrack(() => drag.abort())
    })

    function startDrag(event: PointerEvent, row: LoreListRow): void {
        if (!editable || row.kind === 'nonEntry') return
        const surface = listSurface(row.index)
        if (surface === null) return
        verdicts.clear()
        const block = isFolderRow(rows[row.index]) ? subtreeIndexes(rows, row.index) : [row.index]
        drag.start(event, { surface, block: new Set(block), parents: displayParentKeys(rows) })
    }

    // ---------------------------------------------------------------- select, copy, paste, import from, find and replace

    // The selection is held by tracked identity, so a list change that removes a row drops it and a moved row stays picked.
    interface Picked {
        target: LoreTracked
        hint: number
    }
    let selecting = $state(false)
    let picked = $state.raw<readonly Picked[]>([])

    function resolvedIndexes(list: readonly Picked[]): Set<number> {
        const found = new Set<number>()
        for (const pick of list) {
            const at = resolveTracked(rows, pick.target, pick.hint)
            if (at !== null) found.add(at)
        }
        return found
    }

    const pickedIndexes = $derived(resolvedIndexes(picked))
    function isEntryAt(index: number): boolean {
        const element = rows[index]
        return isLoreRow(element) && !isFolderRow(element) && element.mode !== 'folder' && !isLinkRow(element)
    }
    const pickedEntryCount = $derived([...pickedIndexes].filter(isEntryAt).length)

    // A row that left the list drops out of the held selection, and the survivors take their current places.
    $effect(() => {
        const live = pickedIndexes
        untrack(() => {
            if (live.size === picked.length) return
            const next: Picked[] = []
            for (const at of live) {
                const target = trackedOf(rows, at)
                if (target !== null) next.push({ target, hint: at })
            }
            picked = next
        })
    })

    function checkState(row: LoreListRow): 'all' | 'some' | 'none' {
        const block = subtreeIndexes(rows, row.index)
        if (block.length === 0) return 'none'
        const count = block.filter((index) => pickedIndexes.has(index)).length
        return count === 0 ? 'none' : count === block.length ? 'all' : 'some'
    }

    // A folder stands for its whole subtree: ticking it picks every row inside, unticking it drops them all.
    function togglePick(row: LoreListRow): void {
        const block = subtreeIndexes(rows, row.index)
        if (block.length === 0) return
        const all = checkState(row) === 'all'
        const next = new Map<number, Picked>()
        for (const index of pickedIndexes) {
            const target = trackedOf(rows, index)
            if (target !== null) next.set(index, { target, hint: index })
        }
        for (const index of block) {
            if (all) next.delete(index)
            else if (!next.has(index)) {
                const target = trackedOf(rows, index)
                if (target !== null) next.set(index, { target, hint: index })
            }
        }
        picked = [...next.values()]
    }

    function pickAll(): void {
        const next: Picked[] = []
        for (let index = 0; index < rows.length; index++) {
            const target = isLoreRow(rows[index]) ? trackedOf(rows, index) : null
            if (target !== null) next.push({ target, hint: index })
        }
        picked = next
    }

    function clearPicked(): void {
        picked = []
    }

    function setSelecting(on: boolean): void {
        selecting = on
        picked = []
    }

    // Leaving the owner or the right to edit ends what was picked; an owner change also leaves select mode.
    $effect(() => {
        void ownerKey
        untrack(() => {
            setSelecting(false)
            closeBulkDialogs(false)
        })
    })
    $effect(() => {
        if (editable) return
        untrack(() => {
            picked = []
            closeBulkDialogs(false)
        })
    })

    function newSurface(): LoreSurface {
        return { token: { from: 'list', n: listToken }, target: null, hint: -1 }
    }

    const clipboard = $derived(readLoreClipboard())

    function copySelected(): void {
        const count = copyLoreRows(readLive(), [...pickedIndexes], { kind: host, chaId, label: ownerLabel })
        postToast({ kind: 'info', text: count === 0 ? language.studioLoreCopyNone : language.studioLoreCopied(count) })
    }

    // One notice for a paste or an import: what landed, and what was left out and why.
    function bulkNotice(summary: LorePasteSummary | null, result: StudioResult, verb: 'paste' | 'import'): void {
        if (summary === null) return
        if (summary.restricted > 0) {
            postToast({ kind: 'warning', text: language.studioLorePasteRestricted })
            return
        }
        if (!result.ok) return
        const sub = summary.skipped > 0 ? language.studioLoreImportSkipped(summary.skipped) : undefined
        if (result.unchanged === true || summary.count === 0) {
            postToast({ kind: 'info', text: language.studioLorePasteNone, sub })
            return
        }
        postToast({ kind: 'info', text: verb === 'paste' ? language.studioLorePasted(summary.count) : language.studioLoreImported(summary.count), sub })
    }

    function pasteClipboard(): void {
        const held = readLoreClipboard()
        if (!editable || held === null) return
        const op = lorePaste(host, held)
        const result = runOwn(op, 'same', newSurface())
        bulkNotice(op.summary(), result, 'paste')
    }

    // The two dialogs hold the list token they opened under and write only while that surface is live. Focus returns to the
    // button that opened them.
    interface BulkDialog {
        surface: LoreSurface
        // The rows a find and replace is scoped to, by identity; null for every entry.
        scope: readonly Picked[] | null
        opener: HTMLElement | null
    }
    let importDialog = $state.raw<BulkDialog | null>(null)
    let replaceDialog = $state.raw<BulkDialog | null>(null)

    function openerOf(): HTMLElement | null {
        return document.activeElement instanceof HTMLElement ? document.activeElement : null
    }

    function openImportFrom(): void {
        if (!editable) return
        importDialog = { surface: newSurface(), scope: null, opener: openerOf() }
    }

    function openReplace(scoped: boolean): void {
        if (!editable) return
        replaceDialog = { surface: newSurface(), scope: scoped ? picked : null, opener: openerOf() }
    }

    function closeBulkDialogs(returnFocus: boolean): void {
        const opener = importDialog?.opener ?? replaceDialog?.opener ?? null
        if (importDialog === null && replaceDialog === null) return
        importDialog = null
        replaceDialog = null
        if (!returnFocus) return
        void afterFlush().then(() => {
            if (opener?.isConnected) opener.focus()
            else focusRootIfLost()
        })
    }

    // A dialog whose surface ended writes nothing and closes.
    $effect(() => {
        const open = importDialog ?? replaceDialog
        if (open === null || surfaceIsLive(open.surface)) return
        untrack(() => closeBulkDialogs(false))
    })

    registerStudioBackLayer({ isOpen: () => importDialog !== null, close: () => closeBulkDialogs(true) })
    registerStudioBackLayer({ isOpen: () => replaceDialog !== null, close: () => closeBulkDialogs(true) })

    function importPicked(entries: ObjEntry[]): void {
        const dialog = importDialog
        if (dialog === null) return
        if (!editable || !surfaceIsLive(dialog.surface)) {
            closeBulkDialogs(false)
            return
        }
        const op = loreImportPicked(host, entries)
        const result = runOwn(op, 'same', dialog.surface)
        closeBulkDialogs(true)
        bulkNotice(op.summary(), result, 'import')
    }

    const replaceScope = $derived(replaceDialog?.scope ?? null)
    const replaceIndexes = $derived(replaceScope === null ? null : [...resolvedIndexes(replaceScope)].sort((a, b) => a - b))
    const replaceCount = $derived(replaceIndexes === null ? null : replaceIndexes.filter(isEntryAt).length)

    function replacePreviewed(preview: Extract<LoreRegexPreview, { status: 'ok' }>): void {
        const dialog = replaceDialog
        if (dialog === null) return
        if (!editable || !surfaceIsLive(dialog.surface)) {
            closeBulkDialogs(false)
            return
        }
        const result = runOwn(loreReplaceApply(preview.changes), 'same', dialog.surface)
        closeBulkDialogs(true)
        if (result.ok && result.unchanged !== true) postToast({ kind: 'info', text: language.studioLoreReplaced(preview.changedEntries) })
    }

    const buttonClass = 'min-h-11 rounded-md border border-darkborderc px-3 hover:bg-selected cursor-pointer disabled:cursor-default disabled:opacity-50'
    const iconButtonClass = 'flex min-h-11 min-w-11 items-center justify-center rounded-md hover:bg-selected cursor-pointer disabled:cursor-default disabled:opacity-50'
    const itemClass = 'min-h-11 w-full px-3 text-left hover:bg-selected cursor-pointer disabled:cursor-default disabled:opacity-50'
    const info = $derived(host === 'character' ? language.globalLoreInfo : host === 'chat' ? language.localLoreInfo : language.studioLoreModuleInfo)
</script>

<div bind:this={root} tabindex="-1" data-part="studio-lore-list" class="flex flex-col gap-2 outline-none">
    <div class="flex items-center gap-2">
        <h3 class="font-bold">{language.studioLoreList}</h3>
        <Help key="lorebook" />
    </div>
    <p data-part="studio-lore-info" class="text-sm text-textcolor2">{info}</p>
    <div class="flex flex-wrap items-center gap-2" data-part="studio-lore-toolbar">
        <button type="button" data-part="studio-lore-add" class="{buttonClass} flex items-center gap-1" disabled={!editable} onclick={addEntry}><PlusIcon size={16} aria-hidden="true" /><span>{language.studioLoreAddEntry}</span></button>
        <button type="button" data-part="studio-lore-add-folder" class="{buttonClass} flex items-center gap-1" disabled={!editable} onclick={addFolder}><FolderPlusIcon size={16} aria-hidden="true" /><span>{language.studioLoreAddFolder}</span></button>
        <button type="button" data-part="studio-lore-import" class="{buttonClass} flex items-center gap-1" disabled={!editable || importing} onclick={importFiles}><UploadIcon size={16} aria-hidden="true" /><span>{language.import}</span></button>
        <button type="button" data-part="studio-lore-export" class="{buttonClass} flex items-center gap-1" disabled={rows.length === 0} onclick={exportFile}><DownloadIcon size={16} aria-hidden="true" /><span>{language.export}</span></button>
        <button type="button" data-part="studio-lore-paste" class="{buttonClass} flex items-center gap-1" disabled={!editable || clipboard === null} onclick={pasteClipboard}><ClipboardPasteIcon size={16} aria-hidden="true" /><span>{language.studioLorePaste(clipboard?.entries.length ?? 0)}</span></button>
        <button type="button" data-part="studio-lore-import-from" class="{buttonClass} flex items-center gap-1" disabled={!editable} onclick={openImportFrom}><UserPlusIcon size={16} aria-hidden="true" /><span>{language.studioLoreImportFrom}</span></button>
        <button type="button" data-part="studio-lore-replace-open" class="{buttonClass} flex items-center gap-1" disabled={!editable || rows.length === 0} onclick={() => openReplace(false)}><ReplaceIcon size={16} aria-hidden="true" /><span>{language.studioLoreReplace}</span></button>
        <button type="button" data-part="studio-lore-select" class="{buttonClass} flex items-center gap-1 {selecting ? 'bg-selected' : ''}" aria-pressed={selecting} disabled={rows.length === 0 && !selecting} onclick={() => setSelecting(!selecting)}><ListChecksIcon size={16} aria-hidden="true" /><span>{language.studioLoreSelect}</span></button>
        {#if bulkEnabling}
            <button
                type="button"
                data-part="studio-lore-bulk-menu"
                class={iconButtonClass}
                aria-label={language.studioLoreBulkMenu}
                aria-haspopup="menu"
                aria-expanded={bulk !== null}
                disabled={!editable}
                onclick={(event) => openBulk(event.currentTarget)}
            ><EllipsisIcon size={18} aria-hidden="true" /></button>
        {/if}
    </div>
    {#if selecting}
        <div data-part="studio-lore-select-bar" class="flex flex-wrap items-center gap-2 rounded-md border border-darkborderc bg-darkbg p-2">
            <span role="status" aria-live="polite" data-part="studio-lore-selected-count" class="me-auto min-w-0 text-sm">{language.studioLoreSelectedCount(pickedEntryCount)}</span>
            <button type="button" data-part="studio-lore-select-all" class={buttonClass} onclick={pickAll}>{language.studioLoreSelectAll}</button>
            <button type="button" data-part="studio-lore-select-none" class={buttonClass} disabled={picked.length === 0} onclick={clearPicked}>{language.studioLoreSelectNone}</button>
            <button type="button" data-part="studio-lore-copy" class="{buttonClass} flex items-center gap-1" disabled={pickedIndexes.size === 0} onclick={copySelected}><CopyIcon size={16} aria-hidden="true" /><span>{language.studioLoreCopy}</span></button>
            <button type="button" data-part="studio-lore-select-replace" class="{buttonClass} flex items-center gap-1" disabled={!editable || pickedIndexes.size === 0} onclick={() => openReplace(true)}><ReplaceIcon size={16} aria-hidden="true" /><span>{language.studioLoreReplace}</span></button>
            <button type="button" data-part="studio-lore-select-done" class="{buttonClass} bg-selected" onclick={() => setSelecting(false)}>{language.studioLoreSelectDone}</button>
        </div>
    {/if}
    {#if rows.length === 0}
        <p data-part="studio-lore-empty" class="text-textcolor2">{language.studioLoreEmpty}</p>
    {/if}
    <div bind:this={listRoot} class="relative">
        <WindowedSegment
            host={windowHost}
            tag="ul"
            data-part="studio-lore-rows"
            class="flex flex-col"
            keys={rowKeys}
            height={{ fallback: LORE_ROW_FALLBACK_PX, heights: rowHeights }}
            item={loreRow}
        />
        {#if drag.active?.drop?.line != null}
            <div data-part="studio-lore-drop-line" aria-hidden="true" class="pointer-events-none absolute h-0.5 rounded-full bg-selected" style="top: {drag.active.drop.line.y - 1}px; inset-inline-start: {drag.active.drop.line.depth * INDENT_PX}px; inset-inline-end: 0"></div>
        {/if}
    </div>
    <div role="status" aria-live="polite" data-part="studio-lore-announce" class="sr-only">{announcement}</div>
    {#snippet loreRow(key: string)}
        {@const row = rowByKey.get(key)}
        {#if row}
            {@const dragging = drag.active?.source.block.has(row.index) === true}
            {@const dropInto = drag.active?.drop?.into === row.key}
            <!-- svelte-ignore a11y_no_static_element_interactions -->
            <div
                data-part="studio-lore-row"
                data-row-key={row.key}
                data-index={row.index}
                data-kind={row.kind}
                data-dragging={dragging ? 'true' : undefined}
                data-drop-into={dropInto ? 'true' : undefined}
                class="flex min-h-11 items-center gap-1 rounded hover:bg-selected {dragging ? 'opacity-60' : ''} {dropInto ? 'ring-2 ring-inset ring-selected' : ''}"
                style="padding-inline-start: {row.depth * INDENT_PX}px"
                onkeydown={(event) => onRowKey(event, row)}
            >
                {#if row.kind === 'nonEntry'}
                    <span aria-hidden="true" class="min-w-11"></span>
                {:else if selecting}
                    {@const check = checkState(row)}
                    <label class="flex min-h-11 min-w-11 cursor-pointer items-center justify-center">
                        <input
                            type="checkbox"
                            data-part="studio-lore-row-check"
                            class="size-5"
                            aria-label={language.studioLoreRowCheck(labelOf(row))}
                            checked={check === 'all'}
                            indeterminate={check === 'some'}
                            onchange={() => togglePick(row)}
                        />
                    </label>
                {:else}
                    <button
                        type="button"
                        data-part="studio-lore-drag-handle"
                        data-panel-gesture="off"
                        tabindex="-1"
                        aria-hidden="true"
                        disabled={!editable}
                        class="{iconButtonClass} touch-none select-none cursor-grab"
                        onpointerdown={(event) => startDrag(event, row)}
                    ><GripVerticalIcon size={18} aria-hidden="true" /></button>
                {/if}
                {#if row.kind === 'folder'}
                    <button type="button" data-part="studio-lore-row-chevron" class={iconButtonClass} aria-expanded={row.expanded} aria-label={labelOf(row)} onclick={() => toggleFolder(row)}>
                        {#if row.expanded}
                            <ChevronDownIcon size={16} aria-hidden="true" />
                        {:else}
                            <ChevronRightIcon size={16} aria-hidden="true" />
                        {/if}
                    </button>
                {/if}
                {#if row.kind === 'nonEntry'}
                    <span data-part="studio-lore-row-inert" class="min-w-0 flex-1 truncate text-textcolor2">{language.studioLoreNonEntryRow}</span>
                    {#if removable(row)}
                        <button type="button" data-part="studio-lore-row-remove" class={buttonClass} disabled={!editable} onclick={() => removeNonEntry(row)}>{language.studioLoreNonEntryRemove}</button>
                    {/if}
                {:else}
                    <button
                        type="button"
                        data-part="studio-lore-row-name"
                        class="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2 text-start"
                        onclick={() => { if (selecting) togglePick(row); else openRow(row) }}
                    >
                        {#if row.kind === 'folder'}
                            {#if row.expanded}
                                <FolderOpenIcon size={16} aria-hidden="true" />
                            {:else}
                                <FolderIcon size={16} aria-hidden="true" />
                            {/if}
                        {:else if row.kind === 'link'}
                            <LinkIcon size={16} aria-hidden="true" />
                        {:else}
                            <FileTextIcon size={16} aria-hidden="true" />
                        {/if}
                        <span class="min-w-0 flex-1 truncate">{labelOf(row)}</span>
                        {#if row.kind === 'folder'}
                            <span data-part="studio-lore-row-count" class="shrink-0 text-xs text-textcolor2">{language.studioLoreFolderCount(row.entryCount)}</span>
                        {/if}
                    </button>
                    {#if row.duplicateId}
                        <span data-part="studio-lore-row-marker" data-marker="duplicateId" role="img" class="shrink-0 text-draculared" title={language.studioLoreDuplicateId} aria-label={language.studioLoreDuplicateId}><TriangleAlertIcon size={16} aria-hidden="true" /></span>
                    {/if}
                    {#if row.folderMissing}
                        <span data-part="studio-lore-row-marker" data-marker="folderMissing" role="img" class="shrink-0 text-draculared" title={language.studioLoreFolderMissing} aria-label={language.studioLoreFolderMissing}><TriangleAlertIcon size={16} aria-hidden="true" /></span>
                    {/if}
                    {#if row.kind !== 'link'}
                        <button
                            type="button"
                            data-part="studio-lore-row-toggle"
                            class="{iconButtonClass} px-2 text-xs {isActive(row) ? 'bg-selected' : ''}"
                            aria-pressed={isActive(row)}
                            aria-label={language.studioLoreAlwaysActiveToggle(labelOf(row))}
                            disabled={!editable}
                            onclick={() => toggleActive(row)}
                        >{language.alwaysActive}</button>
                    {/if}
                    <button
                        type="button"
                        data-part="studio-lore-row-menu"
                        class={iconButtonClass}
                        aria-label={language.studioLoreRowMenu(labelOf(row))}
                        aria-haspopup="menu"
                        aria-expanded={menu !== null && menu.surface.hint === row.index}
                        disabled={!editable}
                        onclick={(event) => openMenu(row, event.currentTarget)}
                    ><EllipsisIcon size={18} aria-hidden="true" /></button>
                {/if}
            </div>
        {/if}
    {/snippet}
    {#if menu !== null && menuIndex !== null}
        <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
        <div
            bind:this={menuElement}
            role="menu"
            tabindex="-1"
            data-part="studio-lore-menu"
            class="fixed z-50 flex min-w-48 flex-col overflow-y-auto rounded-md border border-darkborderc bg-darkbg text-textcolor"
            style={menuStyle(menu.place)}
            onkeydown={onMenuKey}
        >
            <button type="button" role="menuitem" data-part="studio-lore-move-up" class={itemClass} onclick={() => moveFromMenu('up')}>{language.studioLoreMoveUp}</button>
            <button type="button" role="menuitem" data-part="studio-lore-move-down" class={itemClass} onclick={() => moveFromMenu('down')}>{language.studioLoreMoveDown}</button>
            <button type="button" role="menuitem" data-part="studio-lore-move-top" class={itemClass} onclick={() => moveFromMenu('top')}>{language.studioLoreMoveTop}</button>
            <button type="button" role="menuitem" data-part="studio-lore-move-bottom" class={itemClass} onclick={() => moveFromMenu('bottom')}>{language.studioLoreMoveBottom}</button>
            <button type="button" role="menuitem" data-part="studio-lore-move-to-folder" class={itemClass} onclick={openSheet}>{language.studioLoreMoveToFolder}</button>
            {#if offersMoveOut(menuRow)}
                <button type="button" role="menuitem" data-part="studio-lore-move-out" class={itemClass} onclick={() => moveFromMenu('out')}>{language.studioLoreMoveOut}</button>
            {/if}
            {#if offersDuplicate(menuRow)}
                <button type="button" role="menuitem" data-part="studio-lore-duplicate" class={itemClass} onclick={duplicateFromMenu}>{language.studioLoreDuplicate}</button>
            {/if}
            <button type="button" role="menuitem" data-part="studio-lore-delete" class="{itemClass} text-draculared" onclick={deleteFromMenu}>{language.studioLoreDelete}</button>
        </div>
    {/if}
    {#if bulk !== null}
        <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
        <div
            bind:this={menuElement}
            role="menu"
            tabindex="-1"
            data-part="studio-lore-bulk-list"
            class="fixed z-50 flex min-w-48 flex-col overflow-y-auto rounded-md border border-darkborderc bg-darkbg text-textcolor"
            style={menuStyle(bulk.place)}
            onkeydown={onMenuKey}
        >
            <button type="button" role="menuitem" data-part="studio-lore-bulk-on" class={itemClass} onclick={() => bulkAction(true)}>{language.studioLoreBulkActive}</button>
            <button type="button" role="menuitem" data-part="studio-lore-bulk-off" class={itemClass} onclick={() => bulkAction(false)}>{language.studioLoreBulkKeys}</button>
        </div>
    {/if}
    {#if importDialog !== null}
        <StudioLoreImportFrom excludeChaId={host === 'module' ? null : chaId} onimport={importPicked} onclose={() => closeBulkDialogs(true)} />
    {/if}
    {#if replaceDialog !== null}
        <StudioLoreFindReplace
            readRows={readLive}
            readScope={() => replaceIndexes}
            scopeCount={replaceCount}
            {editable}
            onreplace={replacePreviewed}
            onclose={() => closeBulkDialogs(true)}
            runOptions={regexOptions}
            debounceMs={regexDebounceMs}
        />
    {/if}
    {#if sheet !== null}
        <div class="fixed inset-0 z-50 flex items-end justify-center bg-bgcolor/60 sm:items-center" data-part="studio-lore-sheet-backdrop">
            <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
            <div
                bind:this={sheetElement}
                role="dialog"
                aria-modal="true"
                aria-label={language.studioLoreMoveToFolder}
                tabindex="-1"
                data-part="studio-lore-sheet"
                class="flex max-h-[80vh] w-full max-w-md flex-col gap-1 overflow-y-auto rounded-t border border-darkborderc bg-bgcolor p-3 sm:rounded"
                onkeydown={onSheetKey}
            >
                {#each sheetTargets as target (target ?? '\u0000top')}
                    <button type="button" data-part="studio-lore-sheet-target" data-folder-key={target ?? ''} class={buttonClass} onclick={() => moveToFolder(target)}>{folderNameOf(target)}</button>
                {/each}
                <button type="button" data-part="studio-lore-sheet-cancel" class="min-h-11 rounded bg-darkbutton px-3 hover:bg-selected cursor-pointer" onclick={closeSheet}>{language.cancel}</button>
            </div>
        </div>
    {/if}
</div>
