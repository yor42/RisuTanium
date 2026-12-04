<script module lang="ts">
    import { language } from '../../lang'
    import { objRefusalText } from '../../ts/studio/edit/objListCopy'
    import { refusalText, refusalTextOf, type StudioToasts } from '../../ts/studio/edit/studioToasts'
    import type { RepairOp, TriggerOp } from '../../ts/studio/edit/triggerOps'
    import type { StudioResult } from '../../ts/studio/history/ownerHistory.svelte'
    import type { OwnerKey } from '../../ts/studio/history/ownerPhase'
    import { isEditorReadable, isSeamHoldable, liveSpanOf } from '../../ts/studio/scriptMode'
    import { ROW_JSON_LIMIT as NAME_LIMIT, clipText } from './StudioScriptsRows.svelte'

    /** Which body the scripts form shows for a live list. The checks run in this order. */
    export type ScriptsBody = 'unreadable' | 'empty' | 'lua' | 'legacy' | 'v2' | 'v1'

    /** Row 0's first effect when it is a plain object; else null. */
    export function firstEffectOf(list: unknown): Record<string, unknown> | null {
        if (!Array.isArray(list) || list.length === 0) return null
        const row: unknown = list[0]
        if (!isSeamHoldable(row) || !Array.isArray(row.effect)) return null
        const head: unknown = row.effect[0]
        return isSeamHoldable(head) ? head : null
    }

    /** The type of row 0's first effect, or null when it has none. */
    export function firstEffectType(list: unknown): string | null {
        const type = firstEffectOf(list)?.type
        return typeof type === 'string' ? type : null
    }

    /** The code of row 0's first effect when it is text; else ''. */
    export function firstEffectCode(list: unknown): string {
        const code = firstEffectOf(list)?.code
        return typeof code === 'string' ? code : ''
    }

    /**
     * The body of a live list. A list that is not an array, or whose row 0 an editor cannot read, is inert: no view offers
     * a V2 or V1 builder while row 0 is unreadable.
     */
    export function scriptsBodyOf(list: unknown): ScriptsBody {
        if (!Array.isArray(list)) return 'unreadable'
        if (list.length === 0) return 'empty'
        if (!isEditorReadable(list[0])) return 'unreadable'
        const type = firstEffectType(list)
        if (type === 'triggerlua') return 'lua'
        if (type === 'triggercode') return 'legacy'
        if (type === 'v2Header') return 'v2'
        return 'v1'
    }

    /** The engine's reading of a Low Level Access flag: raw truthiness of the stored value. */
    export function lowLevelOn(raw: unknown): boolean {
        return Boolean(raw)
    }

    /** CharacterJS shows while it holds a truthy value or the setting is on, and stays once it has been shown. */
    export function charjsShown(raw: unknown, showUnrecommended: unknown, latched: boolean): boolean {
        return Boolean(raw) || showUnrecommended === true || latched
    }

    export type TriggerImport = { kind: 'rows'; entries: Record<string, unknown>[] } | { kind: 'none' }

    const hasOwn = (value: object, key: string): boolean => Object.prototype.hasOwnProperty.call(value, key)

    /**
     * Classic's acceptance: a non-empty JSON array whose every element is an object with its own `comment`, `type`,
     * `conditions` and `effect`, the last two arrays. Anything else imports nothing.
     */
    export function parseTriggerImport(bytes: Uint8Array | ArrayBuffer): TriggerImport {
        let parsed: unknown
        try {
            parsed = JSON.parse(new TextDecoder().decode(bytes))
        } catch {
            return { kind: 'none' }
        }
        if (!Array.isArray(parsed) || parsed.length === 0) return { kind: 'none' }
        const entries: Record<string, unknown>[] = []
        for (const element of parsed as unknown[]) {
            if (!isSeamHoldable(element)) return { kind: 'none' }
            if (!hasOwn(element, 'comment') || !hasOwn(element, 'type') || !hasOwn(element, 'conditions') || !hasOwn(element, 'effect')) return { kind: 'none' }
            if (!Array.isArray(element.conditions) || !Array.isArray(element.effect)) return { kind: 'none' }
            entries.push(element)
        }
        return { kind: 'rows', entries }
    }

    /** What an export writes: every row but the V2 header, as classic does. */
    export function triggerExportText(list: readonly unknown[]): string {
        return JSON.stringify(list.slice(1), null, 2)
    }

    /**
     * The line a refused write shows, in the read order `triggerOps.ts` makes binding: the planner's own refusal, then the
     * builder's `refusal()` kind, then the generic text for the reason. Null for a landed or unchanged write.
     */
    export function scriptsRefusalText(result: StudioResult, op: Pick<TriggerOp, 'refusal'>, owner: OwnerKey): string | null {
        if (result.ok !== false) return null
        if (result.obj !== undefined) return objRefusalText(result) ?? refusalTextOf(result, owner)
        if (result.reason === 'precondition') {
            const kind = op.refusal()
            if (kind === 'unreadable') return language.studioScriptsUnreadableBlocks
            if (kind === 'changedElsewhere') return language.studioScriptsChangedElsewhere
            if (kind === 'modeWouldChange') return language.studioScriptsModeWouldChange
            if (kind === 'notAllowed') return refusalText('precondition')
        }
        return refusalTextOf(result, owner)
    }

    /**
     * The one removal toast of a landed repair, in every place a repair can be pressed. `liveAfter` is the owner's live
     * trigger rows read after the step landed. The action is Restore only when a deleted item was recorded and the live
     * list's span is the span the builder stamped on it, so Restore is never offered where it would be refused; every
     * other repair, including an untagged one, gets Undo of the step. A refused or unchanged result posts nothing.
     */
    export function postRepairToast(toasts: Pick<StudioToasts, 'postDeleted' | 'postAssetAction'>, owner: OwnerKey, op: RepairOp, result: StudioResult, liveAfter: readonly unknown[], row: unknown): void {
        if (result.ok !== true || result.stepId === undefined) return
        const comment = isSeamHoldable(row) ? row.comment : undefined
        const name = clipText(typeof comment === 'string' && comment !== '' ? comment : language.sidebarUi.unnamedTrigger, NAME_LIMIT)
        const text = language.studioScriptsRowRemoved(name)
        const deletedId = op.landedDeletedId()
        if (deletedId !== null && liveSpanOf(liveAfter) === op.landedSpan()) toasts.postDeleted(owner, deletedId, text, language.studioScriptsRowRestored, language.studioScriptsRowRestoreFailed)
        else toasts.postAssetAction(owner, result.stepId, text)
    }
</script>

<script lang="ts">
    import { onDestroy, untrack } from 'svelte'
    import type { character } from '../../ts/storage/database.svelte'
    import type { RisuModule } from '../../ts/process/modules'
    import type { triggerEffect } from '../../ts/process/triggers'
    import { isModuleStub } from '../../ts/storage/moduleStub'
    import { toPlainJson } from '../../ts/storage/store2/codec/normalize'
    import { FORK_WIKI_LUA_SCRIPTING_URL } from '../../ts/forkWikiLinks'
    import { afterFlush } from '../../ts/afterFlush'
    import { readStored } from '../../ts/studio/edit/moduleNamespaceNotes'
    import { createStudioToasts } from '../../ts/studio/edit/studioToasts'
    import { buildImport, buildLuaEdit, buildLuaPopupClose, buildListReset, buildModeSwitch, buildUnreadableRemove, switchOfferOf, triggerLuaKey, triggerRowRef, type LuaPopupOpen, type SwitchOffer } from '../../ts/studio/edit/triggerOps'
    import type { TriggerListMode } from '../../ts/studio/edit/triggerTemplates'
    import { canonicalJson } from '../../ts/studio/history/objectListOps'
    import { characterOwnerKey, moduleOwnerKey } from '../../ts/studio/history/ownerPhase'
    import { beginModuleAck, beginOwnerVisit, endModuleAck, ensureStudioHistory, getStudioHistoryService, historyBannerText } from '../../ts/studio/history/studioHistoryService.svelte'
    import type { LongTextWritePort } from '../../ts/studio/longText/fieldWrite'
    import { selectStudioNode } from '../../ts/studio/studioScreen.svelte'
    import { postToast } from '../../ts/toast/toastHost.svelte'
    import { DBState, popUpEditorStore } from '../../ts/stores.svelte'
    import LongTextField from './LongTextField.svelte'
    import StudioScriptsConfirm from './StudioScriptsConfirm.svelte'
    import StudioScriptsRows, { ROW_JSON_LIMIT, clippedJson } from './StudioScriptsRows.svelte'
    import StudioTriggerEvents from './StudioTriggerEvents.svelte'
    import StudioTriggerV1 from './StudioTriggerV1.svelte'

    // The scripts form of one character or module: the script type chips, the Low Level Access status, the Lua view or the
    // legacy view, the V2 event editor, the V1 editor, and the character's CharacterJS. Every trigger write is a
    // `triggerOps` builder handed to the history service; CharacterJS goes through `editText`. The owner is read on every
    // render, never kept from mount, because a Studio write replaces the slot object. Nothing here is rendered as markup,
    // and nothing runs a script. The V2 and V1 editors mount only inside their own body branches below, which are reached
    // only while row 0 is editor-readable.
    interface Props {
        ownerType: 'character' | 'module'
        // The Studio owner key, for the Low Level Access status line's link to the Advanced kind.
        selectionKey: string
        chaId: string
        // The module's stored id and the place of its slot in the module list.
        moduleId: string | null
        slotIndex: number | null
        // A later copy of a shared id: the rows and Lua text of the given slot only, no control writes.
        readOnlyCopy?: boolean
    }

    let { ownerType, selectionKey, chaId, moduleId, slotIndex, readOnlyCopy = false }: Props = $props()

    const owner = untrack(() => (ownerType === 'module' ? moduleOwnerKey(moduleId ?? '') : characterOwnerKey(chaId)))
    const formToken = $props.id()
    const luaKey = triggerLuaKey(formToken)

    const service = $derived(getStudioHistoryService())
    $effect(() => {
        if (service) {
            untrack(() => {
                if (readOnlyCopy) return
                beginOwnerVisit(owner)
                if (ownerType === 'module' && moduleId !== null) beginModuleAck(moduleId)
            })
        } else if (!readOnlyCopy) {
            ensureStudioHistory()
        }
    })

    const liveChar = $derived.by((): character | undefined => {
        if (ownerType !== 'character') return undefined
        const found = DBState.db.characters?.find((candidate) => candidate?.chaId === chaId)
        return found && found.type !== 'group' ? found : undefined
    })
    // The later-copy view reads the given slot only: a search by id would pick the first holder, which is another row.
    const liveModule = $derived.by((): RisuModule | undefined => {
        if (ownerType !== 'module' || moduleId === null) return undefined
        const modules = DBState.db.modules ?? []
        const at = slotIndex === null ? undefined : modules[slotIndex]
        const found = at && at.id === moduleId ? at : readOnlyCopy ? undefined : modules.find((row) => row?.id === moduleId)
        return found && !isModuleStub(found) ? found : undefined
    })
    const holder = $derived(ownerType === 'character' ? liveChar : liveModule)

    const view = $derived(service && !readOnlyCopy ? service.view(owner) : null)
    const hidden = $derived(holder === undefined || view?.restricted === true || (liveChar !== undefined && liveChar.license === 'private'))
    const editable = $derived(view?.editable === true && holder !== undefined && !readOnlyCopy)
    const banner = $derived(view ? historyBannerText(view.banner) : null)

    // An absent or null module list reads as empty.
    const rawList: unknown = $derived(ownerType === 'character' ? liveChar?.triggerscript : liveModule?.trigger)
    const list: unknown = $derived(rawList === undefined || rawList === null ? [] : rawList)
    const rows: readonly unknown[] = $derived(Array.isArray(list) ? list : [])
    const body = $derived(scriptsBodyOf(list))
    // The chip of the current mode: an empty list reads as V1, as in classic; the legacy and the inert bodies press none.
    const pressed = $derived.by((): TriggerListMode | null => {
        if (body === 'lua') return 'lua'
        if (body === 'v2') return 'v2'
        return body === 'empty' || body === 'v1' ? 'v1' : null
    })
    const v1ChipShown = $derived(!['triggercode', 'triggerlua', 'v2Header'].includes(firstEffectType(list) ?? '') || DBState.db.showDeprecatedTriggerV1 === true)
    // The engine's reading of the live holder value; never the registry reader and never a strict boolean.
    const lowLevel = $derived(lowLevelOn(holder?.lowLevelAccess))

    const extraRows = $derived(rows.length > 1 ? rows.length - 1 : 0)
    const extraEffects = $derived.by(() => {
        const row: unknown = rows[0]
        const effect = isSeamHoldable(row) && Array.isArray(row.effect) ? row.effect : []
        return effect.length > 1 ? effect.length - 1 : 0
    })

    // The legacy code as text: the string itself, or the clipped JSON of a value that is not a string.
    const legacyText = $derived.by(() => {
        const code = firstEffectOf(list)?.code
        return typeof code === 'string' ? code : clippedJson(code).shown
    })

    let notice = $state<string | null>(null)
    let modeAsk = $state<{ target: TriggerListMode; offer: Extract<SwitchOffer, { kind: 'list' }> } | null>(null)
    let importAsk = $state<{ entries: Record<string, unknown>[]; headerAnchor: number } | null>(null)
    let popup = $state.raw<LuaPopupOpen | null>(null)
    let importing = $state(false)
    let latched = $state(false)
    let destroyed = false

    // The one place a trigger write is made: nothing is built unless the service and the live owner are there and the
    // form is editable. A refusal shows its line; a landed or unchanged result clears it.
    function run(op: TriggerOp, options?: { reportStep?: boolean }): StudioResult {
        const active = service
        const result: StudioResult = active && holder !== undefined && editable ? active.objEdit(owner, op.build, options) : { ok: false, reason: 'loading' }
        notice = scriptsRefusalText(result, op, owner)
        return result
    }

    const toasts = createStudioToasts({ service: getStudioHistoryService })
    let formRoot = $state<HTMLElement | null>(null)

    function removeButtons(): HTMLElement[] {
        return formRoot ? [...formRoot.querySelectorAll<HTMLElement>('[data-part="studio-scripts-unreadable-remove"]')] : []
    }

    // The Remove of an inert row in the whole-list body, the V1 body and the Lua and legacy bodies. After a landed
    // repair focus goes to the next Remove of the same view, else the previous one, else the mode group: the body may
    // have changed with the new row 0.
    function removeRow(index: number, row: unknown): void {
        if (!editable) return
        const bodyBefore = body
        const before = removeButtons().filter((button) => Number(button.dataset.index) < index).length
        const op = buildUnreadableRemove(index, row)
        const result = run(op, { reportStep: true })
        if (result.ok !== true) return
        postRepairToast(toasts, owner, op, result, rows, row)
        void afterFlush().then(() => {
            const buttons = body === bodyBefore ? removeButtons() : []
            const target = buttons[before] ?? buttons[before - 1] ?? formRoot?.querySelector<HTMLElement>('[data-part="studio-scripts-mode"]')
            target?.focus()
        })
    }

    // The Replace with an empty list of a stored value that is not a list. The value pressed on is the exact text the
    // builder rechecks, so a change elsewhere refuses. No confirm: the toast's Undo restores the old value.
    function resetList(value: unknown): void {
        if (!editable) return
        const expected = canonicalJson(value)
        if (expected === null) return
        const result = run(buildListReset(expected), { reportStep: true })
        if (result.ok !== true || result.stepId === undefined) return
        toasts.postAssetAction(owner, result.stepId, language.studioScriptsListReplaced)
        void afterFlush().then(() => formRoot?.querySelector<HTMLElement>('[data-part="studio-scripts-mode"]')?.focus())
    }

    function onChip(target: TriggerListMode): void {
        if (!editable || target === pressed) return
        notice = null
        const offer = Array.isArray(list) ? switchOfferOf(rows) : null
        if (offer === null) {
            notice = language.studioScriptsUnreadableBlocks
            return
        }
        if (offer.kind === 'empty') {
            // The V1 template is an empty list, so there is nothing to write.
            if (target !== 'v1') run(buildModeSwitch(target, offer))
            return
        }
        modeAsk = { target, offer }
    }

    function confirmMode(): void {
        const ask = modeAsk
        modeAsk = null
        if (ask !== null) run(buildModeSwitch(ask.target, ask.offer))
    }

    const luaPort: LongTextWritePort = {
        read: () => (holder === undefined ? null : firstEffectCode(list)),
        write: (value) => (editable ? run(buildLuaEdit(value, luaKey)) : null),
        closeStep: () => service?.closeOpenStep(owner),
    }

    // The popup keeps row 0's anchor and a plain copy of its effects, so Studio holds no reference into the live list;
    // the close is refused when row 0 is no longer the row it opened on.
    function openPopup(): void {
        if (!editable || body !== 'lua') return
        const ref = triggerRowRef(rows, 0)
        const head: unknown = rows[0]
        if (ref === null || !isSeamHoldable(head)) return
        const effects = toPlainJson(head.effect)
        if (!Array.isArray(effects)) return
        const code = firstEffectCode(list)
        popup = { anchor: ref.anchor, effects: effects as triggerEffect[], code }
        popUpEditorStore.value = code
        popUpEditorStore.mode = 'default'
        popUpEditorStore.language = 'lua'
        popUpEditorStore.open = true
    }

    // The close of the popup editor plans one step. It reads nothing but the store's flag and `popup`; the write runs
    // untracked so its reads of the live owner add no dependency.
    $effect(() => {
        const open = popUpEditorStore.open
        const pending = popup
        if (pending === null || open) return
        untrack(() => {
            const text = popUpEditorStore.value
            popup = null
            run(buildLuaPopupClose(pending, text, luaKey))
        })
    })

    function planImport(entries: Record<string, unknown>[], headerAnchor: number): void {
        if (destroyed || holder === undefined) return
        const result = run(buildImport(entries, headerAnchor))
        if (result.ok && result.unchanged !== true) postToast({ kind: 'success', text: language.studioScriptsImported(entries.length) })
    }

    async function onImport(): Promise<void> {
        if (importing || !editable || readOnlyCopy || body !== 'v2') return
        const headerAnchor = triggerRowRef(rows, 0)?.anchor
        if (headerAnchor === undefined) {
            notice = language.studioScriptsChangedElsewhere
            return
        }
        notice = null
        importing = true
        try {
            // Loaded on first use: the picker's module reaches the character and media code, which no other detail form needs.
            const { selectSingleFile } = await import('../../ts/util')
            const picked = await selectSingleFile(['json'])
            if (!picked) return
            // The owner may be gone, or the form unmounted, while the picker was open.
            if (destroyed || holder === undefined || !editable) return
            const parsed = parseTriggerImport(picked.data)
            if (parsed.kind === 'none') {
                notice = language.studioScriptsImportNone
                return
            }
            if (!Array.isArray(list) || triggerRowRef(rows, 0)?.anchor !== headerAnchor) {
                notice = language.studioScriptsChangedElsewhere
                return
            }
            // The flag is read now, after the file is parsed.
            if (lowLevel) {
                importAsk = { entries: parsed.entries, headerAnchor }
                return
            }
            planImport(parsed.entries, headerAnchor)
        } catch (error) {
            // A failed picker, file read or chunk load tells the user, as a failed export does.
            console.error(error)
            postToast({ kind: 'error', text: language.error })
        } finally {
            importing = false
        }
    }

    function confirmImport(): void {
        const ask = importAsk
        importAsk = null
        if (ask !== null) planImport(ask.entries, ask.headerAnchor)
    }

    function onExport(): void {
        // Loaded on use: globalApi pulls in the whole app graph, which no other Studio form needs at mount.
        void import('../../ts/globalApi.svelte').then(({ downloadFile }) => downloadFile(`triggers-${Date.now()}.json`, triggerExportText(rows))).then(
            (saved) => { if (!saved) postToast({ kind: 'error', text: language.error }) },
            () => { postToast({ kind: 'error', text: language.error }) },
        )
    }

    const charjsRead = $derived(readStored(liveChar?.virtualscript, 'text'))
    const charjsNow = $derived(charjsShown(liveChar?.virtualscript, DBState.db.showUnrecommended, false))
    // Once shown, the field stays mounted until the form unmounts, so clearing its text never hides it under the cursor.
    $effect(() => {
        if (charjsNow) latched = true
    })
    const charjsVisible = $derived(ownerType === 'character' && charjsShown(liveChar?.virtualscript, DBState.db.showUnrecommended, latched))
    const charjsPort: LongTextWritePort = {
        read: () => (liveChar === undefined ? null : charjsRead.text),
        write: (value) => (service && editable ? service.editText(owner, 'virtualscript', value, 'typing') : null),
        closeStep: () => service?.closeOpenStep(owner),
    }
    function charjsNoted(result: StudioResult | null): void {
        if (result === null) return
        notice = result.ok === false ? refusalTextOf(result, owner) : null
    }

    onDestroy(() => {
        destroyed = true
        popup = null
        importAsk = null
        modeAsk = null
        if (readOnlyCopy) return
        service?.closeOpenStep(owner)
        if (ownerType === 'module' && moduleId !== null) endModuleAck(moduleId)
    })

    const fieldClass = 'min-h-20 w-full rounded-md border border-darkborderc bg-darkbg p-2 font-mono text-textcolor'
    const chipClass = 'min-h-11 rounded-md border border-darkborderc px-3 hover:bg-selected cursor-pointer disabled:cursor-default disabled:opacity-50'
    const buttonClass = 'min-h-11 rounded-md border border-darkborderc px-3 hover:bg-selected cursor-pointer disabled:cursor-default disabled:opacity-50'
</script>

{#snippet extras()}
    {#if extraRows > 0 || extraEffects > 0}
        <div data-part="studio-scripts-extra" class="flex flex-col gap-1 text-sm text-textcolor2">
            {#if extraRows > 0}
                <p>{language.studioScriptsExtraRows(extraRows)}</p>
            {/if}
            {#if extraEffects > 0}
                <p>{language.studioScriptsExtraEffects(extraEffects)}</p>
            {/if}
        </div>
    {/if}
{/snippet}

{#if holder !== undefined && !hidden}
    <section bind:this={formRoot} data-part="studio-scripts-form" data-phase={view?.phase ?? 'unused'} class="mx-auto flex w-full {body === 'v2' ? 'max-w-6xl' : 'max-w-3xl'} flex-col gap-3" aria-busy={editable ? undefined : 'true'}>
        {#if banner}
            <p role="status" data-part="studio-form-banner" data-banner={view?.banner} class="rounded-md border border-darkborderc p-2 text-sm text-textcolor2">{banner}</p>
        {/if}
        <div class="flex flex-wrap items-center gap-2">
            <div role="group" aria-label={language.studioScriptsModeLabel} data-part="studio-scripts-mode" tabindex="-1" class="flex flex-wrap gap-2">
                <button type="button" data-part="studio-scripts-mode-lua" class="{chipClass} {pressed === 'lua' ? 'bg-selected' : ''}" aria-pressed={pressed === 'lua'} aria-disabled={!editable} disabled={!editable} onclick={() => onChip('lua')}>{language.studioScriptLua}</button>
                <button type="button" data-part="studio-scripts-mode-v2" class="{chipClass} {pressed === 'v2' ? 'bg-selected' : ''}" aria-pressed={pressed === 'v2'} aria-disabled={!editable} disabled={!editable} onclick={() => onChip('v2')}>{language.studioScriptV2}</button>
                {#if v1ChipShown}
                    <button type="button" data-part="studio-scripts-mode-v1" class="{chipClass} {pressed === 'v1' ? 'bg-selected' : ''}" aria-pressed={pressed === 'v1'} aria-disabled={!editable} disabled={!editable} onclick={() => onChip('v1')}>{language.studioScriptV1}</button>
                {/if}
            </div>
            {#if body === 'v2'}
                <div class="flex flex-wrap gap-2 sm:ms-auto">
                    {#if !readOnlyCopy}
                        <button type="button" data-part="studio-scripts-import" class={buttonClass} disabled={!editable || importing} onclick={onImport}>{language.import}</button>
                    {/if}
                    <button type="button" data-part="studio-scripts-export" class={buttonClass} onclick={onExport}>{language.export}</button>
                </div>
            {/if}
        </div>
        <div data-part="studio-scripts-lowlevel" class="flex flex-wrap items-center gap-2 text-sm text-textcolor2">
            <p id="{formToken}-lowlevel">{lowLevel ? language.studioScriptsLowLevelOn : language.studioScriptsLowLevelOff}</p>
            <button type="button" data-part="studio-scripts-lowlevel-change" class={buttonClass} onclick={() => selectStudioNode(selectionKey, 'advanced', null)}>{language.studioScriptsLowLevelChange}</button>
        </div>
        {#if notice}
            <p role="alert" data-part="studio-form-refusal" class="text-sm text-draculared">{notice}</p>
        {/if}

        {#if body === 'unreadable'}
            <div data-part="studio-scripts-unreadable" class="flex flex-col gap-2">
                <p class="text-sm text-textcolor2">{language.studioScriptsUnreadable}</p>
                {#if Array.isArray(list)}
                    <StudioScriptsRows {rows} {editable} onremove={removeRow} />
                {:else}
                    {@const json = clippedJson(list)}
                    <pre class="whitespace-pre-wrap break-words rounded-md border border-darkborderc bg-darkbg p-2 font-sans text-sm">{json.shown}</pre>
                    {#if json.cut}
                        <p class="text-sm text-textcolor2">{language.studioTruncated(ROW_JSON_LIMIT)}</p>
                    {/if}
                    {#if canonicalJson(list) !== null}
                        <div>
                            <button type="button" data-part="studio-scripts-unreadable-reset" class={buttonClass} aria-disabled={!editable} disabled={!editable} onclick={() => resetList(list)}>{language.studioScriptsUnreadableReset}</button>
                        </div>
                    {/if}
                {/if}
            </div>
        {:else if body === 'lua'}
            <div class="flex flex-col gap-2">
                <LongTextField
                    port={luaPort}
                    part="studio-scripts-lua"
                    describedby="{formToken}-lowlevel"
                    label={language.triggerScript}
                    kind="advanced"
                    mode="plain"
                    ownerLabel={holder.name}
                    {editable}
                    busy={!editable}
                    cbsAssist={false}
                    {fieldClass}
                    onresult={() => {}}
                />
                <div class="flex flex-wrap gap-2">
                    <button type="button" data-part="studio-scripts-lua-editor" class={buttonClass} disabled={!editable} onclick={openPopup}>{language.studioScriptsLuaEditor}</button>
                    <button type="button" data-part="studio-scripts-lua-help" class={buttonClass} onclick={() => void import('../../ts/globalApi.svelte').then(({ openURL }) => openURL(FORK_WIKI_LUA_SCRIPTING_URL))}>{language.helpBlock}</button>
                </div>
                {@render extras()}
                <StudioScriptsRows {rows} start={1} unreadableOnly {editable} onremove={removeRow} />
            </div>
        {:else if body === 'legacy'}
            <div class="flex flex-col gap-2">
                <pre data-part="studio-scripts-legacy-code" class="whitespace-pre-wrap break-words rounded-md border border-darkborderc bg-darkbg p-2 font-mono text-sm">{legacyText}</pre>
                <p class="text-sm text-textcolor2">{language.studioScriptsLegacyCode}</p>
                {@render extras()}
                <StudioScriptsRows {rows} start={1} unreadableOnly {editable} onremove={removeRow} />
            </div>
        {:else if body === 'v2'}
            <!-- The V2 editor. Row 0 is the header and never listed; its further effects are announced above the list. -->
            <StudioTriggerEvents readRows={() => rows} {editable} {lowLevel} {owner} {run} onrepair={(op, result, row) => postRepairToast(toasts, owner, op, result, rows, row)} />
        {:else}
            <!-- The V1 editor, for an empty list and a V1 list alike: only the text above it changes, so the editor survives a change between the two. -->
            {#if body === 'empty'}
                <p class="text-sm text-textcolor2">{language.studioScriptsModeEmpty}</p>
            {:else}
                <p class="text-sm text-textcolor2">{language.triggerV1Warning}</p>
            {/if}
            <StudioTriggerV1 readRows={() => rows} {editable} {lowLevel} {owner} {run} onremove={removeRow} />
        {/if}

        {#if charjsVisible}
            <div class="flex flex-col gap-1">
                <LongTextField
                    port={charjsPort}
                    part="studio-scripts-charjs"
                    describedby="{formToken}-charjs-note"
                    label={language.charjs}
                    kind="advanced"
                    mode="plain"
                    ownerLabel={holder.name}
                    {editable}
                    busy={!editable}
                    cbsAssist={false}
                    {fieldClass}
                    onresult={charjsNoted}
                />
                {#if charjsRead.foreign !== null}
                    <p data-part="studio-field-note" class="text-sm text-textcolor2">{language.studioModAdvValueForeign(charjsRead.foreign)}</p>
                {/if}
                <details data-part="studio-field-help" class="rounded-md border border-darkborderc p-2">
                    <summary class="min-h-11 cursor-pointer">{language.helpBlock}</summary>
                    <p class="whitespace-pre-wrap text-sm text-textcolor2">{language.help.charjs}</p>
                </details>
                <p id="{formToken}-charjs-note" class="text-sm text-textcolor2">{language.studioScriptsCharjsNote}</p>
            </div>
        {/if}

        {#if modeAsk}
            <StudioScriptsConfirm
                kind="mode"
                title={language.studioScriptsModeAskTitle}
                body={language.studioScriptsModeAskBody(modeAsk.offer.count)}
                confirmLabel={language.studioScriptsModeAskConfirm}
                onconfirm={confirmMode}
                oncancel={() => { modeAsk = null }}
            />
        {/if}
        {#if importAsk}
            <StudioScriptsConfirm
                kind="import"
                title={language.studioScriptsImportAskTitle}
                body={language.studioScriptsImportAskBody(holder.name, importAsk.entries.length)}
                confirmLabel={language.studioScriptsImportAskConfirm}
                onconfirm={confirmImport}
                oncancel={() => { importAsk = null }}
            />
        {/if}
    </section>
{/if}
