<script lang="ts">
    import { flushSync, onDestroy, untrack } from 'svelte'
    import { ChevronsDownUpIcon, ChevronsUpDownIcon } from '@lucide/svelte'
    import { afterFlush } from '../../ts/afterFlush'
    import { keyEventBlocked } from '../../ts/keyEventBlocked'
    import { language } from '../../lang'
    import { motionPrefs } from '../../ts/chatShell/motionPrefs.svelte'
    import { createFrameStager } from '../../ts/studio/frameStager'
    import { createListDrag } from '../../ts/studio/listDrag.svelte'
    import { dropIndexAt, dropLineAt } from '../../ts/windowing/layoutDrop'
    import { pruneHeights, segmentLayout } from '../../ts/windowing/listWindow'
    import { nearestScroller } from '../../ts/windowing/windowHost.svelte'
    import { sameJsonValue } from '../../ts/storage/store2/codec/normalize'
    import { refusalTextOf } from '../../ts/studio/edit/studioToasts'
    import { readPresetField } from '../../ts/studio/edit/presetTarget'
    import { isTextEntry, templateAdd, templateEdit, templateListOf, templateMove, templateRemove, templateRetype, templateSetFields, TEMPLATE_ADD_TYPES, TEMPLATE_PATH, type TemplateItemType, type TemplateResult } from '../../ts/studio/edit/promptTemplateOps'
    import type { PromptTemplateEntry } from '../../ts/studio/history/fieldAccess'
    import type { OwnerHistoryService, StudioRefusal, StudioResult } from '../../ts/studio/history/ownerHistory.svelte'
    import type { OwnerKey } from '../../ts/studio/history/ownerPhase'
    import { flushStudioFields } from '../../ts/studio/fieldFlush'
    import { DBState } from '../../ts/stores.svelte'
    import { templateWarnings, type TemplateWarning } from '../../ts/process/templates/templateCheck'
    import { createPauseScheduler } from '../../ts/studio/longText/pauseScheduler'
    import { requestPresetTotals, type PresetTotals } from '../../ts/studio/presetTemplateTokens'
    import StudioPromptItemCard from './StudioPromptItemCard.svelte'

    // The item list of one preset's prompt template. The list is one history value: the list is read through the adapter on
    // every render, and each add, remove, move or type change hands the service a builder that runs on the live list and
    // names the item it is meant for, so a stale click is refused rather than landing on another item.
    interface Props {
        presetId: string
        owner: OwnerKey
        service: OwnerHistoryService | null
        editable: boolean
        ownerLabel: string
        fieldClass: string
        lineClass: string
        buttonClass: string
    }

    let { presetId, owner, service, editable, ownerLabel, fieldClass, lineClass, buttonClass }: Props = $props()

    const read = $derived(readPresetField(presetId, TEMPLATE_PATH))
    const list = $derived(templateListOf(read) ?? [])
    const cot = $derived.by(() => {
        const flag = readPresetField(presetId, 'presetCustomChainOfThought')
        return flag.had === true && flag.value === true
    })

    // The preset's own `sendChatAsSystem`, which decides whether a chat item offers `chatAsOriginalOnSystem`.
    const sendAsSystem = $derived.by(() => {
        const flag = readPresetField(presetId, 'presetSendChatAsSystem')
        return flag.had === true && flag.value === true
    })

    // Template check findings of the live list, for any preset. They never gate a write.
    const warnings = $derived(templateWarnings(list))
    function warningText(warning: TemplateWarning): string {
        switch (warning.code) {
            case 'noMain': return language.studioPresetTemplateWarnNoMain
            case 'multipleMain': return language.studioPresetTemplateWarnMultipleMain
            case 'noGlobalNote': return language.studioPresetTemplateWarnNoGlobalNote
            case 'multipleGlobalNote': return language.studioPresetTemplateWarnMultipleGlobalNote
            case 'noDescription': return language.studioPresetTemplateWarnNoDescription
            case 'noLorebook': return language.studioPresetTemplateWarnNoLorebook
            case 'noChatEnd': return language.studioPresetTemplateWarnNoChatEnd
            case 'unconnected': return language.studioPresetTemplateWarnUnconnected(warning.ranges.join(', '))
        }
    }

    // The two totals count the preset's own list with the ACTIVE model's tokenizer, a pause after the last change of the
    // list or of the settings that pick the tokenizer. A result that is not the latest request's is dropped.
    const TOTALS_PAUSE_MS = 500
    let totals = $state.raw<PresetTotals | null>(null)
    let totalsRequest = 0
    const totalsSchedule = createPauseScheduler(TOTALS_PAUSE_MS, () => {
        const request = ++totalsRequest
        void requestPresetTotals(list).then((result) => {
            if (request === totalsRequest && result !== null) {
                totals = result
            }
        })
    })
    $effect(() => {
        void list
        void DBState.db.aiModel
        void DBState.db.customTokenizer
        void DBState.db.currentPluginProvider
        void DBState.db.googleClaudeTokenizing
        // A request already in flight counted the previous list or settings; its result is dropped.
        totalsRequest++
        totalsSchedule.touch()
    })
    $effect(() => () => {
        totalsSchedule.cancel()
        totalsRequest++
    })
    function totalText(count: number, estimate: boolean): string {
        return estimate ? `≈ ${count}` : String(count)
    }
    function totalsChip(result: PresetTotals): string {
        switch (result.estimate) {
            case 'online-only': return language.ltTokEstOnline(result.model)
            case 'unavailable': return language.ltTokEstUnavailable(result.model)
            case 'error': return language.ltTokEstError(result.model)
            default: return language.studioPresetTemplateTokensModel(result.model)
        }
    }

    let refusal = $state<StudioRefusal | null>(null)
    function noted(result: StudioResult | null): boolean {
        if (result === null) {
            return false
        }
        refusal = result.ok === false ? result.reason : null
        return result.ok
    }

    // A structural operation first lets a focused text entry write what it holds, so the builder sees the list the user
    // sees and the held write lands before the list changes shape.
    function leaveFocusedField(): void {
        const focused = document.activeElement
        if (focused instanceof HTMLElement && isTextEntry(focused)) {
            focused.blur()
        }
        flushStudioFields('leave')
    }

    // `shown` is the item the click was made on. When the live item at the position is that item before the flush, the
    // flush may only have landed the card's own held text on it, so the operation names the item as the flush left it;
    // when it is not (an outside change the card has not rendered yet), the operation names the item shown and is refused.
    // `landed` runs after a step that changed the list was recorded, so the open set, the announcement and the focus follow
    // only a real change.
    function structural(index: number, shown: PromptTemplateEntry, compute: (live: PromptTemplateEntry[], expected: PromptTemplateEntry) => TemplateResult, landed?: () => void): void {
        if (!service || !editable) {
            return
        }
        const before = templateListOf(readPresetField(presetId, TEMPLATE_PATH))
        const unchanged = before !== null && index < before.length && sameJsonValue(before[index], shown)
        leaveFocusedField()
        const build = templateEdit((live) => compute(live, unchanged && index < live.length ? live[index] : shown))
        const result = service.sessionEdit(owner, build)
        if (noted(result)) {
            service.closeOpenStep(owner)
            if (result !== null && result.ok && result.unchanged !== true) {
                landed?.()
            }
        }
    }

    // ---------------------------------------------------------------- open state, announcements and focus

    let root = $state<HTMLElement | null>(null)

    // The open cards by position. Every move and removal re-maps it, so a card keeps its state with its item.
    let opened = $state.raw<ReadonlySet<number>>(new Set())
    const allOpen = $derived(list.length > 0 && list.every((_, at) => opened.has(at)))

    function afterMove(positions: ReadonlySet<number>, from: number, to: number): Set<number> {
        const next = new Set<number>()
        for (const at of positions) {
            if (at === from) {
                next.add(to)
            } else if (from < to && at > from && at <= to) {
                next.add(at - 1)
            } else if (to < from && at >= to && at < from) {
                next.add(at + 1)
            } else {
                next.add(at)
            }
        }
        return next
    }

    function afterRemove(positions: ReadonlySet<number>, removed: number): Set<number> {
        const next = new Set<number>()
        for (const at of positions) {
            if (at < removed) {
                next.add(at)
            } else if (at > removed) {
                next.add(at - 1)
            }
        }
        return next
    }

    // Expand all opens every card in one task but mounts only the first few bodies; the others stay open-but-deferred
    // (hidden and empty) and a frame-paced stager mounts them in list order. `deferred` is by position and is never
    // re-mapped: mount state stays with the position's card component, so staging never unmounts a body. A body is
    // mounted exactly when its position is open and not deferred. After the last body, a second phase clears `colourPending`
    // one position per step: a mounted body's text fields show plain text until their position leaves that set. It is by
    // position and never re-mapped, like `deferred`, and only Expand all fills it.
    //
    // A list with more than OPEN_WAVE positions to open does not open them in the click: the positions wait in `opening`
    // (item-positional, re-mapped like `opened`) and the stager opens the lowest OPEN_WAVE of them per frame, ahead of the
    // bodies. A wave registers the positions it opens in `deferred` and `colourPending` itself, so a wave frame mounts no
    // body and no coloured field whatever moved, was removed or toggled before it.
    const SYNC_BODIES = 1
    const BUDGET_MS = 6
    const OPEN_WAVE = 16
    let deferred = $state.raw<ReadonlySet<number>>(new Set())
    let colourPending = $state.raw<ReadonlySet<number>>(new Set())
    let opening = $state.raw<ReadonlySet<number>>(new Set())
    // True only for the step that flushed a wave; it ends that frame.
    let waveRan = false

    // A position that mounts or toggles outside the stager has its body and its colour at once.
    function undefer(at: number): void {
        if (deferred.has(at)) {
            const next = new Set(deferred)
            next.delete(at)
            deferred = next
        }
        if (colourPending.has(at)) {
            const next = new Set(colourPending)
            next.delete(at)
            colourPending = next
        }
    }

    function stageEligible(at: number): boolean {
        return opened.has(at) && at < list.length
    }

    // Opens the lowest OPEN_WAVE waiting positions that are still closed and in range, drops the other stale entries of
    // `opening`, and registers what it opened for the body and colour phases; reports whether anything opened.
    function openWave(): boolean {
        const taken: number[] = []
        const rest = new Set<number>()
        for (const at of [...opening].sort((a, b) => a - b)) {
            if (opened.has(at) || at >= list.length) {
                continue
            }
            if (taken.length < OPEN_WAVE) {
                taken.push(at)
            } else {
                rest.add(at)
            }
        }
        opening = rest
        if (taken.length === 0) {
            return false
        }
        opened = new Set([...opened, ...taken])
        deferred = new Set([...deferred, ...taken])
        if (!motionPrefs.lowPower) {
            colourPending = new Set([...colourPending, ...taken])
        }
        return true
    }

    // Waves first, then bodies, then colour. A wave step ends its frame; a stale-only `opening` empties and the step falls
    // through to the body phase in the same call.
    function stageStep(): boolean {
        waveRan = false
        if (opening.size > 0 && openWave()) {
            waveRan = true
            flushSync()
            return true
        }
        let first = -1
        const pending = new Set<number>()
        for (const at of deferred) {
            if (stageEligible(at)) {
                pending.add(at)
                if (first < 0 || at < first) {
                    first = at
                }
            }
        }
        if (first < 0) {
            deferred = pending
            return colourStep()
        }
        pending.delete(first)
        deferred = pending
        flushSync()
        return pending.size > 0 || colourPending.size > 0
    }

    // Colours the lowest eligible position and drops entries that can no longer be coloured, so a stale entry never keeps
    // the stager running. In low power the whole set clears in one step: the flag alone changes, and each field's own
    // low-power rule still decides what it draws.
    function colourStep(): boolean {
        if (motionPrefs.lowPower) {
            colourPending = new Set()
            return false
        }
        let first = -1
        const waiting = new Set<number>()
        for (const at of colourPending) {
            if (stageEligible(at)) {
                waiting.add(at)
                if (first < 0 || at < first) {
                    first = at
                }
            }
        }
        waiting.delete(first)
        colourPending = waiting
        if (first >= 0) {
            flushSync()
        }
        return waiting.size > 0
    }

    // No body mounts during a drag, so the drop is never computed against heights that staging changed.
    const stager = createFrameStager({ step: stageStep, paused: () => drag.active !== null, budgetMs: BUDGET_MS, endFrame: () => waveRan })
    onDestroy(() => stager.cancel())

    function toggleOpen(index: number): void {
        const next = new Set(opened)
        if (!next.delete(index)) {
            next.add(index)
        }
        opened = next
        if (opening.has(index)) {
            const waiting = new Set(opening)
            waiting.delete(index)
            opening = waiting
        }
        undefer(index)
    }

    function toggleAll(): void {
        if (allOpen || opening.size > 0) {
            opened = new Set()
            deferred = new Set()
            colourPending = new Set()
            opening = new Set()
            stager.cancel()
            return
        }
        const newly = list.map((_, at) => at).filter((at) => !opened.has(at))
        if (newly.length > OPEN_WAVE) {
            opening = new Set(newly)
            openWave()
            stager.start()
            return
        }
        const sync = new Set(newly.slice(0, SYNC_BODIES))
        const next = new Set<number>()
        for (const at of deferred) {
            if (!sync.has(at)) {
                next.add(at)
            }
        }
        for (const at of newly) {
            if (!sync.has(at)) {
                next.add(at)
            }
        }
        // Low power adds no colour phase: its fields mount exactly as before.
        let colourNext: ReadonlySet<number> = colourPending
        if (!motionPrefs.lowPower) {
            const withNewly = new Set(colourPending)
            for (const at of newly) {
                withNewly.add(at)
            }
            colourNext = withNewly
        }
        opened = new Set(list.map((_, at) => at))
        deferred = next
        colourPending = colourNext
        if (next.size > 0 || colourNext.size > 0) {
            stager.start()
        }
    }

    function onDocumentKey(event: KeyboardEvent): void {
        if (keyEventBlocked(event)) {
            return
        }
        if (event.ctrlKey && event.altKey && event.key.toLowerCase() === 'o') {
            toggleAll()
        }
    }

    // A visually hidden line, cleared first so the same text announced twice in a row is read twice.
    let announcement = $state('')
    function announce(text: string): void {
        announcement = ''
        void afterFlush().then(() => { announcement = text })
    }

    function headerFocus(at: number): HTMLElement | null {
        return root?.querySelector<HTMLElement>(`[data-part="studio-preset-template-item"][data-index="${at}"] [data-part="studio-preset-template-item-toggle"]`) ?? null
    }

    // After a move: the control that was used (its card moved with it), else the card's other move button, else its header.
    async function focusAfterMove(to: number, via: 'up' | 'down' | 'key'): Promise<void> {
        await afterFlush()
        const card = root?.querySelector<HTMLElement>(`[data-part="studio-preset-template-item"][data-index="${to}"]`) ?? null
        const control = (part: string): HTMLButtonElement | null => card?.querySelector<HTMLButtonElement>(`[data-part="${part}"]`) ?? null
        const used = via === 'up' ? control('studio-preset-template-up') : control('studio-preset-template-down')
        const other = via === 'up' ? control('studio-preset-template-down') : control('studio-preset-template-up')
        const target = via === 'key' ? null : used !== null && !used.disabled ? used : other !== null && !other.disabled ? other : null
        ;(target ?? headerFocus(to))?.focus()
    }

    // After a remove: the card now at the removed position, else the previous card, else the add control.
    async function focusAfterRemove(removed: number, remaining: number): Promise<void> {
        await afterFlush()
        const at = removed < remaining ? removed : remaining - 1
        const target = at >= 0 ? headerFocus(at) : root?.querySelector<HTMLElement>('[data-part="studio-preset-template-add"]') ?? null
        target?.focus()
    }

    // A drag leaves focus where it is; the three other ways to move place it by `focusAfterMove`.
    function moveItem(index: number, item: PromptTemplateEntry, to: number, via: 'up' | 'down' | 'key' | 'drag'): void {
        structural(index, item, (live, expected) => templateMove(live, index, to, expected), () => {
            opened = afterMove(opened, index, to)
            opening = afterMove(opening, index, to)
            undefer(to)
            announce(language.studioPresetTemplateMoved(to + 1, list.length))
            if (via !== 'drag') {
                void focusAfterMove(to, via)
            }
        })
    }

    function removeItem(index: number, item: PromptTemplateEntry): void {
        structural(index, item, (live, expected) => templateRemove(live, index, expected), () => {
            const remaining = list.length
            opened = afterRemove(opened, index)
            opening = afterRemove(opening, index)
            announce(language.studioItemCount(remaining))
            void focusAfterRemove(index, remaining)
        })
    }

    // ---------------------------------------------------------------- drag

    // The dragged card as the live list held it once the structural flush had landed every held write.
    interface TemplateSource {
        index: number
        item: PromptTemplateEntry
    }
    // `to` is the builder's post-removal index; `line` is the list-local y of the boundary the card would take.
    interface TemplateDrop {
        to: number
        line: number | null
    }

    // Cards open and collapsed differ in height, so a drop is computed from the measured card heights.
    const CARD_FALLBACK_PX = 56
    let listElement = $state<HTMLElement | null>(null)
    const cardHeights = new Map<string, number>()
    const cardKeys = $derived(list.map((_, at) => String(at)))
    $effect(() => {
        const live = cardKeys
        untrack(() => pruneHeights(cardHeights, live))
    })

    function resolveDrop(clientY: number, source: TemplateSource): TemplateDrop | null {
        const scroller = listElement === null ? null : nearestScroller(listElement)
        if (listElement === null || scroller === null || cardKeys.length === 0) {
            return null
        }
        const cards = listElement.querySelectorAll<HTMLElement>(':scope > [data-part="studio-preset-template-item"]')
        for (const card of cards) {
            cardHeights.set(String(card.dataset.index), card.getBoundingClientRect().height)
        }
        const bounds = scroller.getBoundingClientRect()
        const clamped = Math.min(Math.max(clientY, bounds.top), bounds.bottom)
        const localY = clamped - listElement.getBoundingClientRect().top
        const parsed = Number.parseFloat(getComputedStyle(listElement).rowGap)
        const gap = Number.isFinite(parsed) ? parsed : 0
        const layout = segmentLayout(cardKeys, cardHeights, CARD_FALLBACK_PX, gap)
        const to = dropIndexAt(layout, localY, source.index, gap)
        return { to, line: dropLineAt(layout, source.index, to, gap) }
    }

    function commitDrop(source: TemplateSource, drop: TemplateDrop): void {
        if (drop.to === source.index) {
            return
        }
        moveItem(source.index, source.item, drop.to, 'drag')
    }

    const drag = createListDrag<TemplateSource, TemplateDrop>({
        scroller: () => (listElement === null ? null : nearestScroller(listElement)),
        resolveDrop,
        sameDrop: (a, b) => a === b || (a !== null && b !== null && a.to === b.to && a.line === b.line),
        commit: commitDrop,
    })
    onDestroy(() => drag.abort())

    // A change to the list, or losing the right to edit it, ends a drag without writing: the dragged card's position and
    // the drop are no longer what the person saw.
    $effect(() => {
        void list
        void editable
        untrack(() => drag.abort())
    })

    // The held writes land first, to completion and inside `flushSync`, so the effect above has already seen the flush's own
    // write before the drag starts; the dragged item and its position are then read from the live list.
    function startDrag(event: PointerEvent, index: number): void {
        if (!service || !editable || !event.isPrimary || event.button !== 0) {
            return
        }
        flushSync(() => leaveFocusedField())
        const live = templateListOf(readPresetField(presetId, TEMPLATE_PATH))
        if (live === null || index >= live.length) {
            return
        }
        drag.start(event, { index, item: live[index] })
    }

    // A field write: the whole next list through `editField`, so typing coalesces by path into one step. The guard runs on
    // the live list in the same call.
    // `discrete` (a select, a switch or a number) is a step of its own; typing coalesces.
    function editItem(index: number, patch: Record<string, PromptTemplateEntry>, expected: PromptTemplateEntry, discrete: boolean): StudioResult | null {
        if (!service || !editable) {
            return null
        }
        const live = templateListOf(readPresetField(presetId, TEMPLATE_PATH))
        if (live === null) {
            return { ok: false, reason: 'precondition' }
        }
        const result = templateSetFields(live, index, expected, patch)
        if (result.ok === false) {
            return result.reason === 'unchanged' ? { ok: true, unchanged: true } : { ok: false, reason: 'precondition' }
        }
        return discrete ? service.editField(owner, TEMPLATE_PATH, result.list, { coalesceKey: null }) : service.editField(owner, TEMPLATE_PATH, result.list)
    }

    function typeLabel(type: TemplateItemType): string {
        switch (type) {
            case 'plain': return language.formating.plain
            case 'jailbreak': return language.formating.jailbreak
            case 'chat': return language.Chat
            case 'persona': return language.formating.personaPrompt
            case 'description': return language.formating.description
            case 'authornote': return language.formating.authorNote
            case 'lorebook': return language.formating.lorebook
            case 'memory': return language.formating.memory
            case 'postEverything': return language.formating.postEverything
            case 'chatML': return 'ChatML'
            case 'cache': return language.cachePoint
            case 'cot': return language.cot
        }
    }

    function onAdd(event: Event & { currentTarget: HTMLSelectElement }): void {
        const select = event.currentTarget
        const type = TEMPLATE_ADD_TYPES.find((candidate) => candidate === select.value)
        select.value = ''
        if (type !== undefined) {
            // The added item is appended and opens.
            let appended = 0
            structural(-1, null, (live) => {
                appended = live.length
                return templateAdd(live, type, { customChainOfThought: cot })
            }, () => {
                opened = new Set([...opened, appended])
                undefer(appended)
                announce(language.studioItemCount(list.length))
            })
        }
    }
</script>

<svelte:document onkeydown={onDocumentKey} />
<div bind:this={root} data-part="studio-preset-template" class="flex flex-col gap-2">
    <div class="flex items-center gap-2">
        <span data-part="studio-preset-template-count" class="font-bold">{language.promptTemplate} ({language.studioItemCount(list.length)})</span>
        <button type="button" data-part="studio-preset-template-expand-all" class="{buttonClass} ml-auto flex shrink-0 items-center gap-1 whitespace-nowrap" disabled={list.length === 0} onclick={toggleAll}>
            {#if allOpen || opening.size > 0}
                <ChevronsDownUpIcon size={16} aria-hidden="true" />
            {:else}
                <ChevronsUpDownIcon size={16} aria-hidden="true" />
            {/if}
            <span>{allOpen || opening.size > 0 ? language.studioPresetTemplateCollapseAll : language.studioPresetTemplateExpandAll}</span>
        </button>
    </div>
    <div data-part="studio-preset-template-warnings" role="status" aria-live="polite">
        {#if warnings.length > 0}
            <div data-part="studio-preset-template-warnings-box" class="flex flex-col gap-1 rounded-md border border-draculared bg-draculared/10 p-2 text-sm text-draculared">
                <span class="font-bold">{language.settingsPage.warning}</span>
                <ul class="list-disc pl-5">
                    {#each warnings as warning (warning.code)}
                        <li data-part="studio-preset-template-warning" data-code={warning.code}>{warningText(warning)}</li>
                    {/each}
                </ul>
            </div>
        {/if}
    </div>
    {#if list.length === 0}
        <p data-part="studio-preset-template-empty" class="text-sm text-textcolor2">{language.settingsPage.noFormat}</p>
    {/if}
    <div class="relative">
        <ul bind:this={listElement} data-part="studio-preset-template-list" class="flex flex-col gap-2">
            {#each list as item, index (index)}
                <StudioPromptItemCard
                    {item}
                    {index}
                    count={list.length}
                    {editable}
                    {ownerLabel}
                    customChainOfThought={cot}
                    sendChatAsSystem={sendAsSystem}
                    {fieldClass}
                    {lineClass}
                    {buttonClass}
                    open={opened.has(index)}
                    deferBody={deferred.has(index)}
                    colourPending={colourPending.has(index)}
                    dragging={drag.active?.source.index === index}
                    ontoggle={() => toggleOpen(index)}
                    onhandle={(event) => startDrag(event, index)}
                    onedit={(patch, expected, discrete) => editItem(index, patch, expected, discrete)}
                    onmove={(to, via) => moveItem(index, item, to, via)}
                    onremove={() => removeItem(index, item)}
                    onretype={(type) => structural(index, item, (live, expected) => templateRetype(live, index, expected, type))}
                    onclose={() => service?.closeOpenStep(owner)}
                    onresult={(result) => { if (result) noted(result) }}
                />
            {/each}
        </ul>
        {#if drag.active?.drop?.line != null}
            <div data-part="studio-preset-template-drop-line" aria-hidden="true" class="pointer-events-none absolute inset-x-0 h-0.5 rounded-full bg-selected" style="top: {drag.active.drop.line - 1}px"></div>
        {/if}
    </div>
    <div role="status" aria-live="polite" data-part="studio-preset-template-announce" class="sr-only">{announcement}</div>
    <select data-part="studio-preset-template-add" class={lineClass} disabled={!editable} aria-label={language.studioPresetTemplateAddTitle} onchange={onAdd}>
        <option value="" selected disabled>{language.studioPresetTemplateAddTitle}</option>
        {#each TEMPLATE_ADD_TYPES.filter((type) => type !== 'cot' || cot) as type (type)}
            <option value={type}>{typeLabel(type)}</option>
        {/each}
    </select>
    <div data-part="studio-preset-template-totals" class="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-textcolor2">
        {#if totals}
            <span data-part="studio-preset-template-tokens-fixed">{totalText(totals.fixed, totals.estimate !== null)} {language.fixedTokens}</span>
            <span data-part="studio-preset-template-tokens-exact">{totalText(totals.exact, totals.estimate !== null)} {language.exactTokens}</span>
            <span data-part="studio-preset-template-tokens-model">{totalsChip(totals)}</span>
        {/if}
    </div>
    {#if refusal}
        <p role="alert" data-part="studio-form-refusal" class="text-sm text-draculared">{refusalTextOf({ reason: refusal }, owner)}</p>
    {/if}
</div>
