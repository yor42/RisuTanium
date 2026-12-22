<script lang="ts">
    import { tick } from 'svelte'
    import { language } from 'src/lang'
    import { alertConfirm } from 'src/ts/alert'
    import type { AssistantNav } from 'src/ts/manager/assistantNav.svelte'
    import {
        assistantFolderGrants, folderGrantsSnapshot, grantFormRequest, grantNameRefusalText, grantRefusalText, initialFormName, initialFormRights,
        refreshFolderGrants, replacedRow, withRequiredRead, type FormDuration, type GrantPickResult,
    } from 'src/ts/manager/assistantFolders.svelte'
    import {
        createFolderGrant, grantAlias, grantsAvailable, narrowFolderGrant, pickFolderGrant, revokeAllFolderGrants, revokeFolderGrant, revokeFolderGrantsOfSubject,
        type FolderGrantView, type GrantSubject,
    } from 'src/ts/process/mcp/folder/folderGrants'
    import { FOLDER_RIGHTS, type FolderRight } from 'src/ts/process/mcp/folder/folderRights'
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
    let heading = $state<HTMLElement>()
    let opener: HTMLElement | null = null
    const off = $derived(disabled || acting)

    $effect(() => {
        if (available) void refreshFolderGrants()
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

    async function settle(): Promise<void> {
        await refreshFolderGrants()
    }

    async function narrow(row: FolderGrantView, right: FolderRight): Promise<void> {
        if (off) return
        acting = true
        notice = ''
        try {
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

    async function remove(row: FolderGrantView): Promise<void> {
        if (off) return
        const at = rows.findIndex((candidate) => candidate.id === row.id)
        const next = rows[at + 1] ?? rows[at - 1]
        acting = true
        notice = ''
        try {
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
            const result = await revokeAllFolderGrants()
            if (result.ok === false) notice = text.removeAllSavedFailed
            await settle()
        } finally {
            acting = false
        }
        await focusAfterRender(heading)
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
            { subject, replaces: current.replaces, name: current.name, rights: current.rights, duration: current.duration },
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
            <p>{text.helpChatsOnly}</p>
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
            <div class="flex flex-col gap-2 rounded-md border border-darkborderc bg-darkbg p-3" data-testid="manager-folder-row" data-part="manager-folder-row">
                <span id={aliasId(row.id)} tabindex="-1" class="font-bold text-textcolor [overflow-wrap:anywhere]" data-testid="manager-folder-alias" data-part="manager-folder-alias">{grantAlias(row)}</span>
                <div class="flex flex-col gap-1 text-sm text-textcolor2" data-part="manager-folder-meta">
                    <span class="[overflow-wrap:anywhere]" data-testid="manager-folder-path">{row.canon}</span>
                    <span class="[overflow-wrap:anywhere]" data-testid="manager-folder-rights" data-part="manager-folder-rights">{rightsText(row)}</span>
                    <span data-testid="manager-folder-duration">{text.durationLabel[row.duration]}</span>
                    {#if shownState !== ''}
                        <span class="text-draculared" data-testid="manager-folder-state">{shownState}</span>
                    {/if}
                </div>
                {#if undoable[row.id] === true}
                    <p id="{uid}-undo-line-{row.id}" class="text-sm text-textcolor2 [overflow-wrap:anywhere]" data-testid="manager-folder-undo-line" data-part="manager-folder-undo-line">{text.removeEndsUndo}</p>
                {/if}
                <div class="flex flex-wrap gap-2" data-part="manager-folder-actions">
                    <button type="button" class={buttonClass} disabled={off} aria-label={text.chooseAgainFor(grantAlias(row))} onclick={(event) => pick(event.currentTarget)} data-testid="manager-folder-choose-again">{text.chooseAgain}</button>
                    <button
                        type="button"
                        id={toggleId(row.id)}
                        class={buttonClass}
                        disabled={off}
                        aria-expanded={opened[row.id] === true}
                        aria-controls="{uid}-access-{row.id}"
                        aria-label={text.changeAccessFor(grantAlias(row))}
                        onclick={() => { opened[row.id] = opened[row.id] !== true }}
                        data-testid="manager-folder-change-access"
                    >{text.changeAccess}</button>
                    <button type="button" class={dangerClass} disabled={off} aria-label={text.removeFor(grantAlias(row))} aria-describedby={undoable[row.id] === true ? `${uid}-undo-line-${row.id}` : undefined} onclick={() => remove(row)} data-testid="manager-folder-remove">{text.remove}</button>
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
                                    aria-describedby={reason === null ? undefined : `${rightId(row.id, right)}-why`}
                                    onchange={() => narrow(row, right)}
                                    data-testid="manager-folder-right-{right}"
                                />
                                <span>{text.rights[right]}</span>
                            </label>
                            {#if reason !== null}
                                <span id="{rightId(row.id, right)}-why" class="pl-7 text-sm text-textcolor2">{reason}</span>
                            {/if}
                        {/each}
                    </fieldset>
                {/if}
                <ManagerFolderUndo {subject} {row} disabled={off} onundoable={(value) => { undoable[row.id] = value }} />
            </div>
        {/each}

        {#if form !== null}
            {@const open = form}
            <form class="flex flex-col gap-3 rounded-md border border-borderc bg-darkbg p-3" onsubmit={(event) => { event.preventDefault(); void submit() }} data-testid="manager-folder-form" data-part="manager-folder-form">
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

        <div class="flex flex-wrap gap-2">
            <button type="button" class={buttonClass} disabled={off || snapshot.kind !== 'ready' || form !== null} onclick={(event) => pick(event.currentTarget)} data-testid="manager-folder-add">{text.addFolder}</button>
            {#if rows.length > 0}
                <button type="button" class={dangerClass} disabled={off} aria-describedby={rows.some((candidate) => undoable[candidate.id] === true) ? `${uid}-undo-line-all` : undefined} onclick={removeAll} data-testid="manager-folder-remove-all" data-part="manager-folders-remove-all">{text.removeAll}</button>
            {/if}
        </div>
        <p class="sr-only" role="status" aria-live="polite" aria-atomic="true" data-testid="manager-folders-live">{live}</p>
    </div>
{/if}
