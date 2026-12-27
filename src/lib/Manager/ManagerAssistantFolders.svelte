<script lang="ts">
    import { tick } from 'svelte'
    import { language } from 'src/lang'
    import { alertConfirm } from 'src/ts/alert'
    import type { AssistantNav } from 'src/ts/manager/assistantNav.svelte'
    import {
        assistantFolderGrants, folderGrantsSnapshot, grantFormRequest, grantNameRefusalText, grantRefusalText, initialFormAuto, initialFormName, initialFormRights,
        refreshFolderGrants, replacedRow, withRequiredRead, type FormDuration, type GrantPickResult,
    } from 'src/ts/manager/assistantFolders.svelte'
    import {
        clearFolderGrantAlways, createFolderGrant, FOLDER_AUTO_CREATE_DEFAULT, FOLDER_AUTO_CREATE_MAX, FOLDER_AUTO_CREATE_MIN, grantAlias, grantsAvailable, narrowFolderGrant, pickFolderGrant, revokeAllFolderGrants, revokeFolderGrant, revokeFolderGrantsOfSubject,
        type FolderGrantView, type GrantSubject,
    } from 'src/ts/process/mcp/folder/folderGrants'
    import { endFolderGrantAllowances, readFolderDeleteSwitch } from 'src/ts/process/mcp/folder/folderDeleteSwitch'
    import { FOLDER_RIGHTS, type FolderRight } from 'src/ts/process/mcp/folder/folderRights'
    import { FOLDER_DELETE_KEY, FOLDER_TIER_KEY } from 'src/ts/process/mcp/folder/folderTier'
    import { FOLDER_UNDO_CAPS } from 'src/ts/process/mcp/folder/folderUndoPlan'
    import { assistantLabel, findAssistant } from 'src/ts/process/utility/assistants/assistantModel'
    import ManagerFolderUndo from './ManagerFolderUndo.svelte'

    interface Props {
        nav: AssistantNav
        id: string
        /** The detail's busy flag (a delete is running): every control stays off. */
        disabled?: boolean
    }

    let { nav, id, disabled = false }: Props = $props()

    // Off the desktop app the section renders nothing and sends nothing.
    const available = grantsAvailable()
    const uid = $props.id()
    const text = $derived(language.utility.manager.folders)
    const subject = $derived<GrantSubject>({ kind: 'assistant', id })
    const snapshot = $derived(folderGrantsSnapshot())
    const rows = $derived(assistantFolderGrants(id) ?? [])
    const store = $derived(snapshot.kind === 'ready' ? snapshot.store : null)
    const rememberReason = $derived(store === 'not-held' ? text.rememberNotHeld : store === 'unreadable' ? text.rememberUnreadable : null)
    const WRITE_RIGHTS: readonly FolderRight[] = ['create', 'modify', 'move', 'delete']

    interface FormState {
        pick: GrantPickResult
        replaces: FolderGrantView | null
        name: string
        rights: FolderRight[]
        duration: FormDuration
        autoOn: boolean
        autoCount: number | null
        error: string
    }

    // The section is acting from a tap until its refresh has settled; every control is off meanwhile.
    let acting = $state(false)
    let notice = $state('')
    let live = $state('')
    let form = $state<FormState | null>(null)
    let opened = $state<Record<string, boolean>>({})
    // Per row: whether some change of the folder can still be undone, which Remove would end.
    let undoable = $state<Record<string, boolean>>({})
    // The delete switch's current epoch: a saved delete approval stamped under another one covers nothing and is not shown.
    let deleteEpoch = $state<string | null>(null)
    let heading = $state<HTMLElement>()
    let opener: HTMLElement | null = null
    const off = $derived(disabled || acting)

    $effect(() => {
        if (available) {
            void refreshFolderGrants()
            void readDeleteEpoch()
        }
    })

    // A tap on the chat's paused line opens this section with its heading focused, once.
    $effect(() => {
        if (nav.foldersFocus && heading !== undefined) {
            nav.foldersFocus = false
            heading.focus()
            heading.scrollIntoView?.()
        }
    })

    const aliasId = (grantId: string): string => `${uid}-alias-${grantId}`
    const rightId = (grantId: string, right: FolderRight): string => `${uid}-right-${grantId}-${right}`
    const toggleId = (grantId: string): string => `${uid}-toggle-${grantId}`
    type SavedSlot = 'changes' | 'delete'

    const alwaysLineId = (grantId: string): string => `${uid}-always-line-${grantId}`
    const savedRemoveId = (grantId: string, slot: SavedSlot): string => `${uid}-saved-remove-${grantId}-${slot}`

    /** The saved "always" approvals a row shows: its file changes, and its deletes only while stamped with the switch's current epoch. */
    function savedOf(row: FolderGrantView): { changes: boolean, deletes: boolean, any: boolean } {
        const changes = row.always.changes
        const deletes = row.always.delete !== null && row.always.delete === deleteEpoch
        return { changes, deletes, any: changes || deletes }
    }

    /** The space-separated ids of the lines that describe a control, or undefined when none shows. */
    function describedBy(...ids: (string | null)[]): string | undefined {
        const shown = ids.filter((each): each is string => each !== null)
        return shown.length === 0 ? undefined : shown.join(' ')
    }

    async function focusAfterRender(target: HTMLElement | null | undefined): Promise<void> {
        await tick()
        target?.focus()
    }

    function focusById(elementId: string, fallback: HTMLElement | undefined = heading): Promise<void> {
        return focusAfterRender(document.getElementById(elementId) ?? fallback)
    }

    function heldRights(row: FolderGrantView): FolderRight[] {
        return FOLDER_RIGHTS.filter((right) => row.rights.includes(right))
    }

    function rightsText(row: FolderGrantView): string {
        return heldRights(row).map((right) => text.rights[right]).join(', ')
    }

    function stateText(state: string): string {
        const labels: Record<string, string> = text.stateLabel
        return state === 'ok' ? '' : (state !== 'other' && labels[state]) || text.stateLabel.other
    }

    async function readDeleteEpoch(): Promise<void> {
        deleteEpoch = await readFolderDeleteSwitch()
    }

    async function settle(): Promise<void> {
        await refreshFolderGrants()
        await readDeleteEpoch()
    }

    async function narrow(row: FolderGrantView, right: FolderRight): Promise<void> {
        if (off) return
        acting = true
        notice = ''
        try {
            // A narrow ends the folder's saved approvals natively; its "this reply" permissions end here first, in every run.
            endFolderGrantAllowances(row.id)
            const result = await narrowFolderGrant(row.id, heldRights(row).filter((held) => held !== right))
            if (result.ok === false) notice = grantRefusalText(result.code)
            else if (!result.kept) notice = text.narrowedNotKept
            else live = text.announceNarrowed
            await settle()
        } finally {
            acting = false
        }
        await tick()
        // The browser flips a clicked box before the call answers; the row's rights decide what it shows, so a refused narrow puts it back.
        const current = rows.find((candidate) => candidate.id === row.id)
        if (current !== undefined) {
            for (const each of FOLDER_RIGHTS) {
                const box = document.getElementById(rightId(row.id, each)) as HTMLInputElement | null
                if (box !== null) box.checked = current.rights.includes(each)
            }
        }
        const checkbox = document.getElementById(rightId(row.id, right)) as HTMLInputElement | null
        await focusAfterRender(checkbox !== null && !checkbox.disabled ? checkbox : document.getElementById(toggleId(row.id)))
    }

    const autoCountId = (grantId: string): string => `${uid}-auto-count-${grantId}`
    // Per row: the number the lower field holds (null for an empty or unreadable field); a row not in it shows its current count.
    let lowerCount = $state<Record<string, number | null>>({})

    function parseCount(raw: string): number | null {
        return raw.trim() === '' || Number.isNaN(Number(raw)) ? null : Number(raw)
    }

    /**
     * Lowers or turns off a row's allowance of new files per reply. The rows are read again first and the narrow carries the rights
     * the fresh row holds, never the ones the screen drew, so a re-pick elsewhere is not undone; a fresh row that is gone,
     * already off or already at or below `next` sends nothing. It keeps the saved approvals and the "this reply" permissions: only
     * the allowance of new files changes, and it applies at the next create. The row's state does not matter: a Remembered grant is
     * unchecked until a run opens it, and withdrawing the allowance must work then too.
     */
    async function changeAuto(row: FolderGrantView, next: number): Promise<void> {
        if (off) return
        acting = true
        notice = ''
        try {
            await settle()
            const fresh = rows.find((candidate) => candidate.id === row.id)
            if (fresh === undefined || fresh.auto === null || fresh.auto.create <= next) return
            const result = await narrowFolderGrant(fresh.id, heldRights(fresh), next)
            if (result.ok === false) notice = grantRefusalText(result.code)
            else if (!result.kept) notice = text.narrowedNotKept
            else live = next === 0 ? text.announceAutoOff : text.announceAutoLowered
            await settle()
        } finally {
            acting = false
        }
        await focusAfterRender(document.getElementById(next === 0 ? toggleId(row.id) : autoCountId(row.id)) ?? heading)
    }

    async function lowerAuto(row: FolderGrantView): Promise<void> {
        const current = row.auto?.create ?? 0
        const wanted = lowerCount[row.id] === undefined ? current : lowerCount[row.id]
        if (wanted === null || !Number.isInteger(wanted) || wanted < FOLDER_AUTO_CREATE_MIN || wanted > current) {
            notice = text.autoOutOfRange(FOLDER_AUTO_CREATE_MIN, current)
            return
        }
        await changeAuto(row, wanted)
    }

    /** The count the add form's statement names: the field's own value when it is a valid count, else the default. */
    function statedCount(count: number | null): number {
        return count !== null && Number.isInteger(count) && count >= FOLDER_AUTO_CREATE_MIN && count <= FOLDER_AUTO_CREATE_MAX ? count : FOLDER_AUTO_CREATE_DEFAULT
    }

    async function remove(row: FolderGrantView): Promise<void> {
        if (off) return
        const at = rows.findIndex((candidate) => candidate.id === row.id)
        const next = rows[at + 1] ?? rows[at - 1]
        acting = true
        notice = ''
        try {
            endFolderGrantAllowances(row.id)
            const result = await revokeFolderGrant(row.id)
            if (result.ok === false) notice = grantRefusalText(result.code)
            else if (!result.kept) notice = text.removedNotKept
            else live = text.announceRemoved
            await settle()
        } finally {
            acting = false
        }
        await focusById(next === undefined ? '' : aliasId(next.id))
    }

    async function removeAll(): Promise<void> {
        if (off) return
        const view = findAssistant(id)
        if (!await alertConfirm(text.removeAllConfirm(view === undefined ? '' : assistantLabel(view), rows.length))) return
        acting = true
        notice = ''
        try {
            for (const each of rows) endFolderGrantAllowances(each.id)
            const result = await revokeFolderGrantsOfSubject(subject)
            if (result.ok === false) notice = grantRefusalText(result.code)
            else if (!result.kept) notice = text.removedNotKept
            else live = text.announceRemovedAll
            await settle()
        } finally {
            acting = false
        }
        await focusAfterRender(heading)
    }

    async function removeAllSaved(): Promise<void> {
        if (off) return
        if (!await alertConfirm(text.removeAllSavedConfirm)) return
        acting = true
        notice = ''
        try {
            // Every subject's grants end; the page knows their ids only from a ready list.
            const all = folderGrantsSnapshot()
            if (all.kind === 'ready') {
                for (const each of all.grants) endFolderGrantAllowances(each.id)
            }
            const result = await revokeAllFolderGrants()
            if (result.ok === false) notice = text.removeAllSavedFailed
            await settle()
        } finally {
            acting = false
        }
        await focusAfterRender(heading)
    }

    async function removeSaved(row: FolderGrantView, slot: SavedSlot): Promise<void> {
        if (off) return
        acting = true
        notice = ''
        try {
            // The "this reply" permission of the same slot ends with the saved approval, before the native clear.
            endFolderGrantAllowances(row.id, slot === 'changes' ? FOLDER_TIER_KEY : FOLDER_DELETE_KEY)
            const result = await clearFolderGrantAlways(row.id, slot)
            if (result.ok === false) notice = grantRefusalText(result.code)
            else if (!result.kept) notice = text.savedRemovedNotKept
            else live = text.announceSavedRemoved
            await settle()
        } finally {
            acting = false
        }
        await tick()
        const other = document.getElementById(savedRemoveId(row.id, slot === 'changes' ? 'delete' : 'changes'))
        await focusAfterRender(other ?? document.getElementById(aliasId(row.id)) ?? heading)
    }

    async function retry(): Promise<void> {
        acting = true
        try {
            await settle()
        } finally {
            acting = false
        }
    }

    // Add and re-pick share one flow: the picked folder decides whether a row is replaced (same folder) or a folder is added.
    async function chooseFolder(): Promise<void> {
        const picked = await pickFolderGrant(subject)
        if (picked.ok === false) {
            notice = grantRefusalText(picked.code)
            return
        }
        if (picked.cancelled === true) {
            return
        }
        // The rows are read again before the form shows, so the replace and duplicate checks see the current list.
        await settle()
        const fresh = assistantFolderGrants(id)
        if (fresh === null) {
            notice = text.listFailed
            return
        }
        const result: GrantPickResult = { claim: picked.claim, canon: picked.canon, label: picked.label }
        const replaces = replacedRow(result.canon, fresh)
        form = {
            pick: result,
            replaces,
            name: initialFormName(result, replaces),
            rights: initialFormRights(replaces),
            duration: replaces?.duration === 'remembered' ? 'remembered' : 'session',
            ...initialFormAuto(replaces),
            error: '',
        }
    }

    async function pick(from: HTMLElement | null): Promise<void> {
        if (off) return
        opener = from
        acting = true
        notice = ''
        try {
            await chooseFolder()
        } finally {
            acting = false
        }
        if (form !== null) await focusById(`${uid}-name`)
        else await focusAfterRender(opener)
    }

    function toggleFormRight(right: FolderRight, on: boolean): void {
        if (form === null) return
        form.rights = withRequiredRead(on ? [...form.rights, right] : form.rights.filter((held) => held !== right))
    }

    const sessionLocked = $derived(form?.replaces?.duration === 'remembered')
    const noDuration = $derived(sessionLocked && rememberReason !== null)
    const canSubmit = $derived(form !== null && !off && form.rights.length > 0 && !noDuration
        && !(form.duration === 'session' && sessionLocked) && !(form.duration === 'remembered' && rememberReason !== null))

    async function submit(): Promise<void> {
        if (form === null || !canSubmit) return
        const current = form
        const request = grantFormRequest(
            { subject, replaces: current.replaces, name: current.name, rights: current.rights, duration: current.duration, autoOn: current.autoOn, autoCount: current.autoCount },
            current.pick,
            rows,
        )
        if (request.ok === false) {
            current.error = grantNameRefusalText(request.refusal)
            return
        }
        acting = true
        current.error = ''
        let created: string | null = null
        let closed = false
        try {
            // Choosing a held folder again replaces its grant, saved approvals included; its "this reply" permissions end first.
            if (current.replaces !== null) endFolderGrantAllowances(current.replaces.id)
            const result = await createFolderGrant(request.input)
            if (result.ok === false) {
                // A claim is redeemed once and expires, so its refusal closes the form; every other refusal keeps it open.
                if (result.code === 'claim-gone') {
                    form = null
                    closed = true
                    notice = grantRefusalText(result.code)
                } else {
                    current.error = grantRefusalText(result.code)
                }
            } else {
                created = result.grant.id
                form = null
                live = current.replaces === null ? text.announceAdded : text.announceChanged
                await settle()
            }
        } finally {
            acting = false
        }
        if (created !== null) await focusById(aliasId(created))
        else if (closed) await focusAfterRender(opener)
    }

    function cancel(): void {
        form = null
        void focusAfterRender(opener)
    }

    const buttonClass = 'risu-focus-ring min-h-11 rounded-md border border-darkborderc bg-darkbg px-3 py-2 text-left text-textcolor hover:bg-selected/30 disabled:opacity-50 [overflow-wrap:anywhere]'
    const dangerClass = 'risu-focus-ring min-h-11 rounded-md border border-draculared bg-darkbg px-3 py-2 text-left text-draculared hover:bg-selected/30 disabled:opacity-50 [overflow-wrap:anywhere]'
    const choiceClass = 'flex min-h-11 items-center gap-2 [overflow-wrap:anywhere]'
    const fieldClass = 'w-full rounded-md border border-darkborderc bg-transparent px-4 py-2 min-h-11 text-textcolor focus:border-borderc focus:outline-hidden risu-focus-ring'
</script>

{#if available}
    <div class="flex flex-col gap-2 border-t border-darkborderc pt-4" data-testid="manager-folders" data-part="manager-folders">
        <h3 bind:this={heading} tabindex="-1" class="text-lg font-bold text-textcolor" data-testid="manager-folders-heading" data-part="manager-folders-heading">{text.heading}</h3>
        <div class="flex flex-col gap-1 text-sm text-textcolor2" data-testid="manager-folders-help" data-part="manager-folders-help">
            <p>{text.helpSession}</p>
            <p>{text.helpStreaming}</p>
            <p>{text.helpScheduledRuns}</p>
        </div>

        {#if store === 'unreadable'}
            <div class="flex flex-col gap-2 rounded-md border border-draculared p-2 text-draculared" role="alert" data-testid="manager-folders-unreadable" data-part="manager-folders-notice">
                <p class="[overflow-wrap:anywhere]">{text.unreadable}</p>
                <button type="button" class={dangerClass} disabled={off} onclick={removeAllSaved}>{text.removeAllSaved}</button>
            </div>
        {/if}

        {#if snapshot.kind === 'failed'}
            <div class="flex flex-col gap-2 rounded-md border border-draculared p-2 text-draculared" role="alert" data-testid="manager-folders-failed" data-part="manager-folders-notice">
                <p class="[overflow-wrap:anywhere]">{text.listFailed}</p>
                <button type="button" class={buttonClass} disabled={off} onclick={retry}>{text.retry}</button>
            </div>
        {/if}

        {#each rows as row (row.id)}
            {@const held = heldRights(row)}
            {@const writes = held.some((right) => WRITE_RIGHTS.includes(right))}
            {@const shownState = stateText(row.state)}
            {@const saved = savedOf(row)}
            {@const alwaysLine = saved.any ? alwaysLineId(row.id) : null}
            <div class="flex flex-col gap-2 rounded-md border border-darkborderc bg-darkbg p-3" data-testid="manager-folder-row" data-part="manager-folder-row">
                <span id={aliasId(row.id)} tabindex="-1" class="font-bold text-textcolor [overflow-wrap:anywhere]" data-testid="manager-folder-alias" data-part="manager-folder-alias">{grantAlias(row)}</span>
                <div class="flex flex-col gap-1 text-sm text-textcolor2" data-part="manager-folder-meta">
                    <span class="[overflow-wrap:anywhere]" data-testid="manager-folder-path">{row.canon}</span>
                    <span class="[overflow-wrap:anywhere]" data-testid="manager-folder-rights" data-part="manager-folder-rights">{rightsText(row)}</span>
                    <span data-testid="manager-folder-duration">{text.durationLabel[row.duration]}</span>
                    {#if row.auto !== null}
                        <span class="[overflow-wrap:anywhere]" data-testid="manager-folder-auto">{text.autoRow(row.auto.create)}</span>
                    {/if}
                    {#if shownState !== ''}
                        <span class="text-draculared" data-testid="manager-folder-state">{shownState}</span>
                    {/if}
                </div>
                {#if undoable[row.id] === true}
                    <p id="{uid}-undo-line-{row.id}" class="text-sm text-textcolor2 [overflow-wrap:anywhere]" data-testid="manager-folder-undo-line" data-part="manager-folder-undo-line">{text.removeEndsUndo}</p>
                {/if}
                {#if alwaysLine !== null}
                    <p id={alwaysLine} class="text-sm text-textcolor2 [overflow-wrap:anywhere]" data-testid="manager-folder-always-line" data-part="manager-folder-always-line">{text.endsAlways}</p>
                {/if}
                <div class="flex flex-wrap gap-2" data-part="manager-folder-actions">
                    <button type="button" class={buttonClass} disabled={off} aria-label={text.chooseAgainFor(grantAlias(row))} aria-describedby={alwaysLine ?? undefined} onclick={(event) => pick(event.currentTarget)} data-testid="manager-folder-choose-again">{text.chooseAgain}</button>
                    <button
                        type="button"
                        id={toggleId(row.id)}
                        class={buttonClass}
                        disabled={off}
                        aria-expanded={opened[row.id] === true}
                        aria-controls="{uid}-access-{row.id}"
                        aria-label={text.changeAccessFor(grantAlias(row))}
                        aria-describedby={alwaysLine ?? undefined}
                        onclick={() => { opened[row.id] = opened[row.id] !== true }}
                        data-testid="manager-folder-change-access"
                    >{text.changeAccess}</button>
                    <button type="button" class={dangerClass} disabled={off} aria-label={text.removeFor(grantAlias(row))} aria-describedby={describedBy(undoable[row.id] === true ? `${uid}-undo-line-${row.id}` : null, alwaysLine)} onclick={() => remove(row)} data-testid="manager-folder-remove">{text.remove}</button>
                </div>
                {#if opened[row.id] === true}
                    <fieldset id="{uid}-access-{row.id}" class="flex flex-col gap-1" data-testid="manager-folder-access">
                        <legend class="text-sm text-textcolor2">{text.rightsLegend}</legend>
                        {#each FOLDER_RIGHTS as right (right)}
                            {@const isHeld = held.includes(right)}
                            {@const reason = !isHeld ? text.rightNotHeld : held.length === 1 ? text.rightLast : right === 'read' && writes ? text.readRequired : null}
                            <label class={choiceClass}>
                                <input
                                    type="checkbox"
                                    id={rightId(row.id, right)}
                                    class="risu-focus-ring h-5 w-5 shrink-0"
                                    checked={isHeld}
                                    disabled={off || reason !== null}
                                    aria-describedby={describedBy(reason === null ? null : `${rightId(row.id, right)}-why`, alwaysLine)}
                                    onchange={() => narrow(row, right)}
                                    data-testid="manager-folder-right-{right}"
                                />
                                <span>{text.rights[right]}</span>
                            </label>
                            {#if reason !== null}
                                <span id="{rightId(row.id, right)}-why" class="pl-7 text-sm text-textcolor2">{reason}</span>
                            {/if}
                        {/each}
                        {#if row.auto !== null}
                            <div class="flex flex-col gap-1 pt-2" data-testid="manager-folder-auto-controls">
                                <label class="text-sm text-textcolor2" for={autoCountId(row.id)}>{text.autoCountLabel}</label>
                                <div class="flex flex-wrap items-center gap-2">
                                    <input
                                        id={autoCountId(row.id)}
                                        class="{fieldClass} max-w-28"
                                        type="number"
                                        min={FOLDER_AUTO_CREATE_MIN}
                                        max={row.auto.create}
                                        step="1"
                                        value={lowerCount[row.id] === undefined ? row.auto.create : lowerCount[row.id] ?? ''}
                                        disabled={off}
                                        aria-describedby="{uid}-auto-hint-{row.id}"
                                        oninput={(event) => { lowerCount[row.id] = parseCount(event.currentTarget.value) }}
                                        data-testid="manager-folder-auto-count"
                                    />
                                    <button type="button" class={buttonClass} disabled={off} aria-label={text.autoLowerFor(grantAlias(row))} onclick={() => lowerAuto(row)} data-testid="manager-folder-auto-lower">{text.autoLower}</button>
                                    <button type="button" class={dangerClass} disabled={off} aria-label={text.autoOffFor(grantAlias(row))} onclick={() => changeAuto(row, 0)} data-testid="manager-folder-auto-off">{text.autoOff}</button>
                                </div>
                                <p id="{uid}-auto-hint-{row.id}" class="text-sm text-textcolor2 [overflow-wrap:anywhere]" data-testid="manager-folder-auto-hint">{text.autoRaiseHint}</p>
                            </div>
                        {/if}
                    </fieldset>
                {/if}
                <ManagerFolderUndo {subject} {row} disabled={off} onundoable={(value) => { undoable[row.id] = value }} />
                {#if saved.any}
                    <div class="flex flex-col gap-1" data-testid="manager-folder-saved" data-part="manager-folder-saved">
                        <p class="text-sm text-textcolor2">{text.savedApprovals}</p>
                        {#if saved.changes}
                            <div class="flex flex-wrap items-center gap-2">
                                <span class="text-sm text-textcolor [overflow-wrap:anywhere]" data-testid="manager-folder-saved-changes">{text.savedChanges}</span>
                                <button type="button" id={savedRemoveId(row.id, 'changes')} class={buttonClass} disabled={off} aria-label={text.removeSavedChangesFor(grantAlias(row))} onclick={() => removeSaved(row, 'changes')} data-testid="manager-folder-saved-remove-changes">{text.remove}</button>
                            </div>
                        {/if}
                        {#if saved.deletes}
                            <div class="flex flex-wrap items-center gap-2">
                                <span class="text-sm text-textcolor [overflow-wrap:anywhere]" data-testid="manager-folder-saved-deletes">{text.savedDeletes}</span>
                                <button type="button" id={savedRemoveId(row.id, 'delete')} class={buttonClass} disabled={off} aria-label={text.removeSavedDeletesFor(grantAlias(row))} onclick={() => removeSaved(row, 'delete')} data-testid="manager-folder-saved-remove-delete">{text.remove}</button>
                            </div>
                        {/if}
                    </div>
                {/if}
            </div>
        {/each}

        {#if form !== null}
            {@const open = form}
            <form class="flex flex-col gap-3 rounded-md border border-borderc bg-darkbg p-3" novalidate onsubmit={(event) => { event.preventDefault(); void submit() }} data-testid="manager-folder-form" data-part="manager-folder-form">
                <h4 class="font-bold text-textcolor [overflow-wrap:anywhere]">{open.replaces === null ? text.formAdd(open.pick.label) : text.formReplace(open.pick.label)}</h4>
                <p class="text-sm text-textcolor2 [overflow-wrap:anywhere]" data-testid="manager-folder-form-path">{open.pick.canon}</p>
                <div class="flex flex-col gap-1">
                    <label class="text-textcolor2" for="{uid}-name">{text.nameLabel}</label>
                    <input id="{uid}-name" class={fieldClass} type="text" bind:value={open.name} aria-describedby="{uid}-name-help" data-testid="manager-folder-name" />
                    <p id="{uid}-name-help" class="text-sm text-textcolor2">{text.nameHelp}</p>
                </div>
                <fieldset class="flex flex-col gap-1">
                    <legend class="text-sm text-textcolor2">{text.rightsLegend}</legend>
                    {#each FOLDER_RIGHTS as right (right)}
                        {@const forced = right === 'read' && open.rights.some((held) => WRITE_RIGHTS.includes(held))}
                        <label class={choiceClass}>
                            <input
                                type="checkbox"
                                class="risu-focus-ring h-5 w-5 shrink-0"
                                checked={open.rights.includes(right)}
                                disabled={off || forced}
                                aria-describedby={forced ? `${uid}-read-why` : undefined}
                                onchange={(event) => toggleFormRight(right, event.currentTarget.checked)}
                                data-testid="manager-folder-form-right-{right}"
                            />
                            <span>{text.rights[right]}</span>
                        </label>
                        {#if forced}
                            <span id="{uid}-read-why" class="pl-7 text-sm text-textcolor2">{text.readRequired}</span>
                        {/if}
                    {/each}
                </fieldset>
                {#if open.rights.includes('create')}
                    <div class="flex flex-col gap-1" data-testid="manager-folder-form-auto">
                        <label class={choiceClass}>
                            <input
                                type="checkbox"
                                class="risu-focus-ring h-5 w-5 shrink-0"
                                checked={open.autoOn}
                                disabled={off}
                                aria-describedby="{uid}-auto-statement"
                                onchange={(event) => { open.autoOn = event.currentTarget.checked }}
                                data-testid="manager-folder-form-auto-toggle"
                            />
                            <span>{text.autoToggle}</span>
                        </label>
                        <div id="{uid}-auto-statement" class="flex flex-col gap-1 pl-7 text-sm text-textcolor2" data-testid="manager-folder-form-auto-statement">
                            <p class="[overflow-wrap:anywhere]">{text.autoStatement(statedCount(open.autoCount))}</p>
                            <p class="[overflow-wrap:anywhere]">{text.autoLasts}</p>
                            <p class="[overflow-wrap:anywhere]">{text.autoContinue}</p>
                            <p class="[overflow-wrap:anywhere]">{text.autoFolders}</p>
                            <p class="[overflow-wrap:anywhere]">{text.autoUndo(FOLDER_UNDO_CAPS.entries)}</p>
                            <p class="[overflow-wrap:anywhere]">{text.autoRunnable}</p>
                        </div>
                        {#if open.autoOn}
                            <div class="flex flex-col gap-1 pl-7">
                                <label class="text-textcolor2" for="{uid}-auto-count">{text.autoCountLabel}</label>
                                <input
                                    id="{uid}-auto-count"
                                    class={fieldClass}
                                    type="number"
                                    min={FOLDER_AUTO_CREATE_MIN}
                                    max={FOLDER_AUTO_CREATE_MAX}
                                    step="1"
                                    value={open.autoCount ?? ''}
                                    disabled={off}
                                    oninput={(event) => { open.autoCount = parseCount(event.currentTarget.value) }}
                                    data-testid="manager-folder-form-auto-count"
                                />
                            </div>
                        {/if}
                    </div>
                {/if}
                <fieldset class="flex flex-col gap-1">
                    <legend class="text-sm text-textcolor2">{text.durationLegend}</legend>
                    <label class={choiceClass}>
                        <input type="radio" name="{uid}-duration" class="risu-focus-ring h-5 w-5 shrink-0" value="session" checked={open.duration === 'session'} disabled={off || sessionLocked} aria-describedby={sessionLocked ? `${uid}-session-why` : undefined} onchange={() => { open.duration = 'session' }} data-testid="manager-folder-duration-session" />
                        <span>{text.durationSession}</span>
                    </label>
                    {#if sessionLocked}
                        <span id="{uid}-session-why" class="pl-7 text-sm text-textcolor2" data-testid="manager-folder-session-why">{text.sessionLocked}</span>
                    {/if}
                    <label class={choiceClass}>
                        <input type="radio" name="{uid}-duration" class="risu-focus-ring h-5 w-5 shrink-0" value="remembered" checked={open.duration === 'remembered'} disabled={off || rememberReason !== null} aria-describedby={rememberReason === null ? undefined : `${uid}-remember-why`} onchange={() => { open.duration = 'remembered' }} data-testid="manager-folder-duration-remembered" />
                        <span>{text.durationRemembered}</span>
                    </label>
                    {#if rememberReason !== null}
                        <span id="{uid}-remember-why" class="pl-7 text-sm text-textcolor2" data-testid="manager-folder-remember-why">{rememberReason}</span>
                    {/if}
                </fieldset>
                {#if open.error !== ''}
                    <p class="rounded-md border border-draculared p-2 text-draculared [overflow-wrap:anywhere]" role="alert" data-testid="manager-folder-form-error">{open.error}</p>
                {/if}
                <div class="flex flex-wrap gap-2">
                    <button type="submit" class={buttonClass} disabled={!canSubmit} data-testid="manager-folder-give">{text.give}</button>
                    <button type="button" class={buttonClass} disabled={disabled} onclick={cancel} data-testid="manager-folder-cancel">{text.cancel}</button>
                </div>
            </form>
        {/if}

        {#if notice !== ''}
            <p class="rounded-md border border-draculared p-2 text-draculared [overflow-wrap:anywhere]" role="alert" data-testid="manager-folders-notice" data-part="manager-folders-notice">{notice}</p>
        {/if}

        {#if rows.some((candidate) => undoable[candidate.id] === true)}
            <p id="{uid}-undo-line-all" class="text-sm text-textcolor2 [overflow-wrap:anywhere]" data-testid="manager-folders-undo-line-all" data-part="manager-folder-undo-line">{text.removeAllEndsUndo}</p>
        {/if}
        {#if rows.some((candidate) => savedOf(candidate).any)}
            <p id="{uid}-always-line-all" class="text-sm text-textcolor2 [overflow-wrap:anywhere]" data-testid="manager-folders-always-line-all" data-part="manager-folder-always-line">{text.removeAllEndsAlways}</p>
        {/if}

        <div class="flex flex-wrap gap-2">
            <button type="button" class={buttonClass} disabled={off || snapshot.kind !== 'ready' || form !== null} onclick={(event) => pick(event.currentTarget)} data-testid="manager-folder-add">{text.addFolder}</button>
            {#if rows.length > 0}
                <button type="button" class={dangerClass} disabled={off} aria-describedby={describedBy(rows.some((candidate) => undoable[candidate.id] === true) ? `${uid}-undo-line-all` : null, rows.some((candidate) => savedOf(candidate).any) ? `${uid}-always-line-all` : null)} onclick={removeAll} data-testid="manager-folder-remove-all" data-part="manager-folders-remove-all">{text.removeAll}</button>
            {/if}
        </div>
        <p class="sr-only" role="status" aria-live="polite" aria-atomic="true" data-testid="manager-folders-live">{live}</p>
    </div>
{/if}
