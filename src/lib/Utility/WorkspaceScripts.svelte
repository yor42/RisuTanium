<script lang="ts">
    import { untrack } from 'svelte'
    import { language } from 'src/lang'
    import { alertConfirm } from 'src/ts/alert'
    import { SCRIPT_CAPS } from 'src/ts/process/mcp/script/scriptHost'
    import { readScriptApprovalsForWorkspace, type ScriptApprovalsView } from 'src/ts/process/mcp/scriptApprovals'
    import {
        resetScriptApprovals,
        revokeScript,
        scriptRowsOf,
        scriptsSpace,
        type Control,
        type ScriptRow,
    } from 'src/ts/process/utility/workspace/scriptActions'
    import {
        BUILT_IN_TOOL_NAMES,
        SCRIPT_LIMITS,
        readScripts,
        scriptHash,
        type Script,
        type ScriptParamType,
        type ScriptsRead,
    } from 'src/ts/process/utility/workspace/scriptRecords'
    import {
        addScript,
        readWorkspaceConfig,
        removeScript,
        removeUnreadableScripts,
        updateScript,
        type ScriptMutationResult,
    } from 'src/ts/process/utility/workspace/workspaceConfig'
    import { pageStorageModeStore } from 'src/ts/storage/pageStorageMode'
    import { DBState } from 'src/ts/stores.svelte'
    import Button from '../UI/GUI/Button.svelte'
    import CheckInput from '../UI/GUI/CheckInput.svelte'
    import SelectInput from '../UI/GUI/SelectInput.svelte'
    import ScriptApprovalDialog from './ScriptApprovalDialog.svelte'
    import {
        draftCrFields,
        draftFromScript,
        draftHasHidden,
        draftProblems,
        draftsEqual,
        draftToScriptDraft,
        emptyDraft,
        hiddenIn,
        normalizeBreaksDraft,
        sourceSpace,
        stripHiddenDraft,
        visibleText,
        type CrField,
        type Draft,
        type DraftField,
    } from './scriptForm'
    import { formatBytes } from './workspaceFiles'

    let { workspaceId, workspaceName }: { workspaceId: string, workspaceName: string } = $props()

    const text = $derived(language.utility.scripts)
    const uid = $props.id()
    const MIB = 1024 * 1024
    const fieldClass = 'min-h-11 w-full rounded-md border border-darkborderc bg-transparent px-3 py-2 text-textcolor risu-focus-ring focus:border-borderc'
    const smallButtonClass = 'min-h-11 rounded-md border px-4 py-2 text-md text-textcolor shadow-xs transition-colors duration-200 risu-focus-ring disabled:cursor-not-allowed disabled:opacity-50'
    const PARAM_TYPES: readonly ScriptParamType[] = ['string', 'number', 'integer', 'boolean']

    interface FormMeta {
        /** The stored entry index, or null on the add form. */
        index: number | null
        /** The stored element the mutator compares with the live one. */
        expected: unknown
        /** What the form held when it opened: the form is changed when the draft differs from it. */
        start: Draft
        /** The entry was approved when the form opened. */
        approved: boolean
    }

    let notice = $state('')
    let formMeta = $state.raw<FormMeta | null>(null)
    let draft = $state<Draft>(emptyDraft())
    let touched = $state<Record<string, boolean>>({})
    let strippedShown = $state(false)
    let normalizedShown = $state(false)
    // The panel's `shown` is the plain copy of the stored entry, never reactive state: it is what gets hashed.
    let approving = $state.raw<Script | null>(null)
    let view = $state.raw<ScriptApprovalsView | 'loading'>('loading')
    let currentHashes = $state.raw<ReadonlyMap<string, string>>(new Map())
    // The last view that finished: kept while a refresh runs, so a confirm can still tell whether the row holds an approval.
    let settled: ScriptApprovalsView | null = null
    let generation = 0

    const readOnly = $derived($pageStorageModeStore.kind === 'read-only')
    const stored = $derived(DBState.db.utilityWorkspaces?.find((workspace) => workspace.id === workspaceId))
    const configRead = $derived(readWorkspaceConfig(stored?.config))
    const read = $derived(readScripts(stored?.config))
    const table = $derived(scriptRowsOf({ configReadable: configRead.ok, read, currentHashes, view, readOnly }))
    const space = $derived(scriptsSpace(stored?.config))
    const entryAt = $derived(new Map(read.entries.map((entry) => [entry.index, entry])))

    const problems = $derived(draftProblems(draft))
    const hasProblem = $derived(Object.keys(problems).length > 0)
    const sourceInfo = $derived(sourceSpace(draft.source))
    const hasHidden = $derived(draftHasHidden(draft))
    const hiddenList = $derived(hiddenIn(draft))
    const crFields = $derived(draftCrFields(draft))
    const crParams = $derived(new Set(crFields.flatMap((item) => item.field === 'param-description' ? [item.index] : [])))
    const crDescription = $derived(crFields.some((item) => item.field === 'description'))
    const crSource = $derived(crFields.some((item) => item.field === 'source'))
    const dirty = $derived(formMeta !== null && !draftsEqual(formMeta.start, draft))

    // ---- the approvals view ----

    /**
     * Reads which scripts are approved and the hash of each readable entry. The read is ordered after every approvals write
     * queued before this call, and the rows show "Checking approval" until both results arrive. The consent file is not
     * touched for a workspace without readable scripts.
     */
    function refresh(source: ScriptsRead): void {
        const mine = ++generation
        const scripts = source.entries.flatMap((entry) => entry.script !== undefined && (entry.state === 'ok' || entry.state === 'held') ? [entry] : [])
        if (source.state !== 'ok' || scripts.length === 0) {
            settled = { status: 'absent', hashes: new Map() }
            view = settled
            currentHashes = new Map()
            return
        }
        view = 'loading'
        const approvals = readScriptApprovalsForWorkspace(workspaceId)
        const hashes = Promise.all(scripts.flatMap((entry) => entry.state === 'ok' ? [entry.script as Script] : [])
            .map(async (script) => [script.id, await scriptHash(script)] as const))
        Promise.all([approvals, hashes]).then(([result, pairs]) => {
            if (mine === generation) {
                settled = result
                view = result
                currentHashes = new Map(pairs)
            }
        }, () => {
            if (mine === generation) {
                settled = { status: 'read-failed', hashes: new Map() }
                view = settled
            }
        })
    }

    // The stored config changed (an own save, an edit elsewhere): the approvals are read again.
    $effect(() => {
        const snapshot = read
        void workspaceId
        untrack(() => refresh(snapshot))
    })

    // ---- helpers ----

    function show(result: ScriptMutationResult): boolean {
        if (result.ok !== false) {
            notice = ''
        } else if (result.reason === 'scripts-too-large') {
            notice = text.tooLarge(formatBytes(result.usedBytes - result.limitBytes), formatBytes(result.limitBytes))
        } else {
            notice = text.refusal[result.reason]
        }
        return result.ok
    }

    function nameOf(index: number): string {
        const script = entryAt.get(index)?.script
        return script === undefined ? '' : visibleText(script.name)
    }

    function describedBy(control: Control, index: number): string | undefined {
        if (control.kind !== 'disabled') {
            return undefined
        }
        switch (control.reason) {
            case 'read-only': return `${uid}-readonly`
            case 'checking': return `${uid}-status-${index}`
            default: return `${uid}-banner`
        }
    }

    function listOf(items: string[]): string {
        try {
            return new Intl.ListFormat(DBState.db.language || 'en', { style: 'long', type: 'conjunction' }).format(items)
        } catch {
            return items.join(', ')
        }
    }

    function fieldName(where: DraftField | CrField): string {
        switch (where.field) {
            case 'name': return text.nameLabel
            case 'description': return text.descriptionLabel
            case 'source': return text.sourceLabel
            case 'param-key': return text.paramName
            case 'param-description': return text.paramDescriptionOf(visibleText(draft.params[where.index]?.key ?? ''))
        }
    }

    const hiddenText = $derived(text.hiddenChars(hiddenList.map((found) => `${found.code} (${fieldName(found.where)})`).join(', ')))
    const crText = $derived(text.crNote(listOf(crFields.map((item) => fieldName(item)))))

    // A problem line shows from the start on an edit form, and after a field's first input on the add form.
    function problemOf(key: string): string {
        const message = problems[key]
        if (message === undefined) {
            return ''
        }
        if (key === 'source' && sourceInfo.over > 0) {
            return ''
        }
        if (key === 'params' || key === 'schema' || (formMeta !== null && formMeta.index !== null) || touched[key]) {
            return message
        }
        return ''
    }

    function touch(key: string) {
        touched[key] = true
    }

    function closeForm() {
        formMeta = null
        draft = emptyDraft()
        touched = {}
        strippedShown = false
        normalizedShown = false
    }

    /** True at once when no form is open or it is unchanged (it is closed); a changed form asks before it is discarded. */
    export function confirmLeave(): true | Promise<boolean> {
        if (formMeta === null) {
            return true
        }
        if (!dirty) {
            closeForm()
            return true
        }
        return alertConfirm(text.discardConfirm).then((ok) => {
            if (ok) {
                closeForm()
            }
            return ok
        })
    }

    async function leaveOk(): Promise<boolean> {
        const leave = confirmLeave()
        return leave === true ? true : await leave
    }

    // ---- the approval panel ----

    /** Opens the panel on a fresh copy of the stored entry, or returns why it cannot be opened. */
    function tryOpenApprove(id: string): string | null {
        if (readOnly) {
            return text.refusal['read-only']
        }
        const block = readScripts(stored?.config)
        const entry = block.entries.find((candidate) => candidate.script?.id === id)
        if (block.state !== 'ok' || entry === undefined || entry.script === undefined) {
            return text.approveRefusal.gone
        }
        if (entry.state === 'held') {
            return text.status.held
        }
        if (BUILT_IN_TOOL_NAMES.has(entry.script.name)) {
            return text.status.rename
        }
        if (view === 'loading') {
            return text.status.checking
        }
        switch (view.status) {
            case 'newer': return text.approveRefusal.newer
            case 'corrupt': return text.approveRefusal.unreadable
            case 'sealed': return text.approvalsSealed
            case 'read-failed': return text.approvalsReadFailed
        }
        approving = entry.script
        notice = ''
        return null
    }

    async function openApprove(row: ScriptRow) {
        if (row.id === null || !await leaveOk()) {
            return
        }
        const why = tryOpenApprove(row.id)
        if (why !== null) {
            notice = why
        }
    }

    function reviewAgain() {
        const id = approving?.id
        const why = id === undefined ? text.approveRefusal.gone : tryOpenApprove(id)
        if (why !== null) {
            approving = null
            notice = why
        }
    }

    function approved() {
        approving = null
        notice = text.approved
        refresh(read)
    }

    // ---- revoke and reset ----

    async function doRevoke(row: ScriptRow) {
        if (row.id === null) {
            return
        }
        const outcome = await revokeScript(workspaceId, row.id)
        if (outcome.ok !== false) {
            notice = text.revoked
        } else {
            switch (outcome.reason) {
                case 'read-only': notice = text.refusal['read-only']; break
                case 'newer': notice = text.revokeRefusal.newer; break
                case 'unreadable': notice = text.revokeRefusal.unreadable; break
                case 'sealed': notice = text.writeRefusal.sealed; break
                case 'write-failed': notice = text.writeRefusal.writeFailed; break
                case 'invalid': notice = text.writeRefusal.invalid; break
            }
        }
        refresh(read)
    }

    async function doReset() {
        if (!await alertConfirm(text.resetConfirm)) {
            return
        }
        const outcome = await resetScriptApprovals()
        if (outcome.ok !== false) {
            notice = text.resetDone
        } else {
            switch (outcome.reason) {
                case 'read-only': notice = text.refusal['read-only']; break
                case 'newer': notice = text.resetRefusal.newer; break
                case 'not-corrupt': notice = text.resetRefusal.notCorrupt; break
                case 'sealed': notice = text.writeRefusal.sealed; break
                case 'write-failed': notice = text.writeRefusal.writeFailed; break
            }
        }
        refresh(read)
    }

    // ---- remove ----

    async function removeEntry(row: ScriptRow) {
        if (!await leaveOk()) {
            return
        }
        const entry = entryAt.get(row.index)
        if (entry === undefined || entry.script === undefined) {
            return
        }
        // Captured before the confirm: a change made while it is open makes the mutator refuse.
        const expected = entry.entry
        const withApproval = settled !== null && settled.status === 'ok' && settled.hashes.has(entry.script.id)
        if (!await alertConfirm(text.removeConfirm(visibleText(entry.script.name), withApproval))) {
            return
        }
        show(removeScript(workspaceId, row.index, expected))
    }

    async function removeUnreadable() {
        if (!await leaveOk()) {
            return
        }
        if (table.removeBlock) {
            if (!await alertConfirm(text.removeBlockConfirm)) {
                return
            }
            show(removeUnreadableScripts(workspaceId, { kind: 'block' }))
            return
        }
        const seen = read.entries.flatMap((entry) => entry.state === 'corrupt' ? [{ index: entry.index, entry: entry.entry }] : [])
        if (!await alertConfirm(text.removeUnreadableConfirm(seen.length))) {
            return
        }
        show(removeUnreadableScripts(workspaceId, { kind: 'entries', entries: seen }))
    }

    // ---- the form ----

    async function openAdd() {
        if (!await leaveOk()) {
            return
        }
        formMeta = { index: null, expected: undefined, start: emptyDraft(), approved: false }
        draft = emptyDraft()
        touched = {}
        strippedShown = false
        normalizedShown = false
        notice = ''
    }

    async function openEdit(row: ScriptRow) {
        if (!await leaveOk()) {
            return
        }
        const entry = entryAt.get(row.index)
        if (entry === undefined || entry.script === undefined || (entry.state !== 'ok' && entry.state !== 'held')) {
            notice = text.refusal['not-found']
            return
        }
        formMeta = { index: row.index, expected: entry.entry, start: draftFromScript(entry.script), approved: row.label === 'approved' }
        draft = draftFromScript(entry.script)
        touched = {}
        strippedShown = false
        normalizedShown = false
        notice = ''
    }

    function save() {
        if (formMeta === null || hasProblem) {
            return
        }
        const scriptDraft = draftToScriptDraft(draft)
        const result = formMeta.index === null
            ? addScript(workspaceId, scriptDraft)
            : updateScript(workspaceId, formMeta.index, formMeta.expected, scriptDraft)
        if (show(result)) {
            closeForm()
        }
    }

    function stripHidden() {
        draft = stripHiddenDraft(draft)
        strippedShown = true
    }

    function useStandardBreaks() {
        draft = normalizeBreaksDraft(draft)
        normalizedShown = true
    }

    function addParam() {
        draft.params.push({ key: '', type: 'string', description: '', required: false })
    }

    function removeParam(index: number) {
        draft.params.splice(index, 1)
        for (const key of Object.keys(touched)) {
            if (key.startsWith('param.')) {
                delete touched[key]
            }
        }
    }

    function setType(index: number, value: string | number) {
        const type = PARAM_TYPES.find((candidate) => candidate === value)
        if (type !== undefined) {
            draft.params[index].type = type
        }
    }
</script>

<div class="flex flex-col gap-3" data-testid="workspace-scripts">
    <h3 class="font-bold">{text.heading}</h3>
    <p class="text-sm text-textcolor2">{text.intro}</p>

    {#if table.block === 'config-unreadable'}
        <p class="rounded-md border border-draculared p-2 text-sm text-draculared" role="alert" data-testid="workspace-scripts-config-unreadable">{text.configUnreadable(visibleText(workspaceName))}</p>
    {:else if table.block === 'newer'}
        <p class="rounded-md border border-draculared p-2 text-sm text-draculared" role="alert" data-testid="workspace-scripts-block-newer">{text.blockNewer}</p>
    {:else if table.block === 'corrupt'}
        <p class="rounded-md border border-draculared p-2 text-sm text-draculared" role="alert" data-testid="workspace-scripts-block-corrupt">{text.blockCorrupt}</p>
        <div>
            <Button className="min-h-11" styled="danger" onclick={removeUnreadable}><span data-testid="workspace-scripts-remove-block">{text.removeUnreadable}</span></Button>
        </div>
    {/if}

    {#if notice}
        <p class="text-sm text-textcolor" role="status" data-testid="workspace-scripts-notice">{notice}</p>
    {/if}

    {#if approving !== null}
        <ScriptApprovalDialog {workspaceId} shown={approving} onapproved={approved} oncancel={() => { approving = null }} onreview={reviewAgain} />
    {:else if table.block === 'list'}
        {#if table.banner !== null}
            <div id="{uid}-banner" class="flex flex-col gap-2 rounded-md border border-draculared p-2 text-sm text-draculared" role="alert" data-testid="workspace-scripts-banner">
                <span>{text[table.banner.key]}</span>
                {#if table.banner.reset.kind !== 'hidden'}
                    <div>
                        <button
                            class="{smallButtonClass} border-red-600 bg-red-700 hover:bg-red-600 risu-on-danger"
                            data-testid="workspace-scripts-reset"
                            disabled={table.banner.reset.kind === 'disabled'}
                            aria-describedby={describedBy(table.banner.reset, -1)}
                            onclick={doReset}
                        >{text.reset}</button>
                    </div>
                {/if}
            </div>
        {/if}
        {#if readOnly}
            <p id="{uid}-readonly" class="text-sm text-draculared" data-testid="workspace-scripts-read-only">{text.refusal['read-only']}</p>
        {/if}

        <p class="text-sm text-textcolor2" data-testid="workspace-scripts-caps">{text.capsLine(SCRIPT_CAPS.timeMs / 1000, SCRIPT_CAPS.heapBytes / MIB, SCRIPT_CAPS.linearBytes / MIB)}</p>
        <p class="text-sm text-textcolor2" data-testid="workspace-scripts-limits">{text.limits(space.count, SCRIPT_LIMITS.entriesWrite, formatBytes(space.used), formatBytes(space.limit), formatBytes(space.left))}</p>
        <p class="text-sm text-textcolor2" data-testid="workspace-scripts-revoke-all-note">{text.revokeAllNote}</p>

        {#if table.rows.length === 0}
            <p class="text-sm text-textcolor2">{text.none}</p>
        {:else}
            <ul class="flex flex-col gap-2" aria-label={text.heading}>
                {#each table.rows as row (row.index)}
                    <li class="flex flex-wrap items-center gap-2 rounded-md border border-darkborderc px-3 py-2" data-testid="workspace-script-row">
                        <div class="flex min-w-0 flex-1 basis-48 flex-col">
                            {#if row.id !== null}
                                <bdi class="break-words font-bold" data-testid="workspace-script-name">{nameOf(row.index)}</bdi>
                            {/if}
                            <span id="{uid}-status-{row.index}" class="text-sm text-textcolor2" data-testid="workspace-script-status">{text.status[row.label]}</span>
                            {#if row.label === 'held'}
                                <span class="text-sm text-draculared" data-testid="workspace-script-hidden-chars">{text.hiddenChars(hiddenIn(draftFromScript(entryAt.get(row.index)?.script as Script)).map((found) => found.code).join(', '))}</span>
                            {/if}
                        </div>
                        {#if row.approve.kind !== 'hidden'}
                            <button
                                class="{smallButtonClass} border-darkborderc bg-darkbutton hover:bg-selected"
                                data-testid="workspace-script-approve"
                                disabled={row.approve.kind === 'disabled'}
                                aria-describedby={describedBy(row.approve, row.index)}
                                onclick={() => openApprove(row)}
                            >{text.approve}<span class="sr-only"> {nameOf(row.index)}</span></button>
                        {/if}
                        {#if row.revoke.kind !== 'hidden'}
                            <button
                                class="{smallButtonClass} border-darkborderc bg-transparent text-textcolor2 hover:bg-darkbg"
                                data-testid="workspace-script-revoke"
                                disabled={row.revoke.kind === 'disabled'}
                                aria-describedby={describedBy(row.revoke, row.index)}
                                onclick={() => doRevoke(row)}
                            >{text.revoke}<span class="sr-only"> {nameOf(row.index)}</span></button>
                        {/if}
                        {#if row.edit}
                            <Button className="min-h-11" styled="outlined" onclick={() => openEdit(row)}><span data-testid="workspace-script-edit">{text.edit}</span><span class="sr-only"> {nameOf(row.index)}</span></Button>
                        {/if}
                        {#if row.remove}
                            <Button className="min-h-11" styled="danger" onclick={() => removeEntry(row)}><span data-testid="workspace-script-remove">{text.remove}</span><span class="sr-only"> {nameOf(row.index)}</span></Button>
                        {/if}
                    </li>
                {/each}
            </ul>
        {/if}

        {#if table.removeUnreadable}
            <div>
                <Button className="min-h-11" styled="danger" onclick={removeUnreadable}><span data-testid="workspace-scripts-remove-unreadable">{text.removeUnreadable}</span></Button>
            </div>
        {/if}

        {#if formMeta !== null}
            <div class="flex flex-col gap-3 rounded-md border border-darkborderc p-3" data-testid="workspace-script-form">
                <h4 class="font-bold">{formMeta.index === null ? text.addHeading : text.editHeading}</h4>

                {#if formMeta.approved}
                    <p class="text-sm text-textcolor2" data-testid="workspace-script-reapprove">{text.reapproveWarning}</p>
                {/if}
                {#if crFields.length > 0}
                    <div class="flex flex-col gap-2">
                        <p id="{uid}-crnote" class="text-sm text-draculared" data-testid="workspace-script-cr-note">{crText}</p>
                        <div>
                            <Button className="min-h-11" styled="outlined" onclick={useStandardBreaks}><span data-testid="workspace-script-normalize">{text.normalizeBreaks}</span></Button>
                        </div>
                    </div>
                {/if}
                {#if normalizedShown}
                    <p class="text-sm text-textcolor2" role="status" data-testid="workspace-script-normalized">{text.normalizedNote}</p>
                {/if}
                {#if hiddenList.length > 0}
                    <p class="text-sm text-draculared" data-testid="workspace-script-form-hidden">{hiddenText}</p>
                {/if}
                {#if hasHidden}
                    <div>
                        <Button className="min-h-11" styled="outlined" onclick={stripHidden}><span data-testid="workspace-script-strip">{text.stripHidden}</span></Button>
                    </div>
                {/if}
                {#if strippedShown}
                    <p class="text-sm text-textcolor2" role="status" data-testid="workspace-script-stripped">{text.strippedNote}</p>
                {/if}

                <label class="flex flex-col gap-1" for="{uid}-name">
                    <span class="text-textcolor2">{text.nameLabel}</span>
                    <input id="{uid}-name" class={fieldClass} type="text" autocomplete="off" aria-describedby={problemOf('name') !== '' ? `${uid}-name-problem` : undefined} bind:value={draft.name} oninput={() => touch('name')} />
                </label>
                {#if problemOf('name') !== ''}
                    <p id="{uid}-name-problem" class="text-sm text-draculared" data-testid="workspace-script-problem-name">{problemOf('name')}</p>
                {/if}

                <label class="flex flex-col gap-1" for="{uid}-description">
                    <span class="text-textcolor2">{text.descriptionLabel}</span>
                    <textarea id="{uid}-description" class="{fieldClass} min-h-24" readonly={crDescription}
                        aria-describedby={[crDescription ? `${uid}-crnote` : '', problemOf('description') !== '' ? `${uid}-description-problem` : ''].filter((id) => id !== '').join(' ') || undefined}
                        bind:value={draft.description} oninput={() => touch('description')}></textarea>
                </label>
                {#if problemOf('description') !== ''}
                    <p id="{uid}-description-problem" class="text-sm text-draculared" data-testid="workspace-script-problem-description">{problemOf('description')}</p>
                {/if}

                <div class="flex flex-col gap-2">
                    <span class="font-bold text-textcolor2">{text.paramsHeading}</span>
                    {#each draft.params as param, index}
                        <div class="flex flex-col gap-2 rounded-md border border-darkborderc p-2" data-testid="workspace-script-param">
                            <label class="flex flex-col gap-1" for="{uid}-param-{index}-key">
                                <span class="text-textcolor2">{text.paramName}</span>
                                <input id="{uid}-param-{index}-key" class={fieldClass} type="text" autocomplete="off" autocapitalize="off" spellcheck="false"
                                    aria-describedby={problemOf(`param.${index}.key`) !== '' ? `${uid}-param-${index}-key-problem` : undefined}
                                    bind:value={param.key} oninput={() => touch(`param.${index}.key`)} />
                            </label>
                            {#if problemOf(`param.${index}.key`) !== ''}
                                <p id="{uid}-param-{index}-key-problem" class="text-sm text-draculared" data-testid="workspace-script-problem-param-key">{problemOf(`param.${index}.key`)}</p>
                            {/if}
                            <div class="flex flex-col gap-1">
                                <span id="{uid}-param-{index}-type" class="text-textcolor2">{text.paramType}</span>
                                <SelectInput labelId="{uid}-param-{index}-type" bind:value={() => param.type, (value) => setType(index, value)} className="min-h-11 w-full">
                                    {#each PARAM_TYPES as type (type)}
                                        <option value={type}>{text.type[type]}</option>
                                    {/each}
                                </SelectInput>
                            </div>
                            <label class="flex flex-col gap-1" for="{uid}-param-{index}-description">
                                <span class="text-textcolor2">{text.paramDescription}</span>
                                <textarea id="{uid}-param-{index}-description" class="{fieldClass} min-h-16" rows="2" readonly={crParams.has(index)}
                                    aria-describedby={[crParams.has(index) ? `${uid}-crnote` : '', problemOf(`param.${index}.description`) !== '' ? `${uid}-param-${index}-description-problem` : ''].filter((id) => id !== '').join(' ') || undefined}
                                    bind:value={param.description} oninput={() => touch(`param.${index}.description`)}></textarea>
                            </label>
                            {#if problemOf(`param.${index}.description`) !== ''}
                                <p id="{uid}-param-{index}-description-problem" class="text-sm text-draculared" data-testid="workspace-script-problem-param-description">{problemOf(`param.${index}.description`)}</p>
                            {/if}
                            <div class="flex flex-wrap items-center gap-2">
                                <CheckInput className="min-h-11" name={text.paramRequired} check={param.required} onChange={(on) => { param.required = on }} />
                                <Button className="min-h-11" styled="outlined" onclick={() => removeParam(index)}>{text.removeParam}</Button>
                            </div>
                        </div>
                    {/each}
                    {#if problemOf('params') !== ''}
                        <p class="text-sm text-draculared" data-testid="workspace-script-problem-params">{problemOf('params')}</p>
                    {/if}
                    {#if problemOf('schema') !== ''}
                        <p class="text-sm text-draculared" data-testid="workspace-script-problem-schema">{problemOf('schema')}</p>
                    {/if}
                    {#if draft.params.length < SCRIPT_LIMITS.propertiesWrite}
                        <div>
                            <Button className="min-h-11" styled="outlined" onclick={addParam}>{text.addParam}</Button>
                        </div>
                    {/if}
                </div>

                <label class="flex flex-col gap-1" for="{uid}-source">
                    <span class="text-textcolor2">{text.sourceLabel}</span>
                    <textarea id="{uid}-source" class="{fieldClass} min-h-48 font-mono text-sm" readonly={crSource}
                        autocomplete="off" autocapitalize="off" spellcheck="false"
                        aria-describedby={[crSource ? `${uid}-crnote` : '', `${uid}-source-space`, problemOf('source') !== '' ? `${uid}-source-problem` : ''].filter((id) => id !== '').join(' ')}
                        bind:value={draft.source} oninput={() => touch('source')}></textarea>
                </label>
                <p id="{uid}-source-space" class="text-sm {sourceInfo.over > 0 ? 'text-draculared' : 'text-textcolor2'}" data-testid="workspace-script-source-space">{sourceInfo.over > 0 ? text.sourceOver(formatBytes(sourceInfo.over), formatBytes(sourceInfo.max)) : text.sourceLeft(formatBytes(sourceInfo.left))}</p>
                {#if problemOf('source') !== ''}
                    <p id="{uid}-source-problem" class="text-sm text-draculared" data-testid="workspace-script-problem-source">{problemOf('source')}</p>
                {/if}

                <div class="flex flex-wrap gap-2">
                    <Button className="min-h-11" disabled={hasProblem} onclick={save}><span data-testid="workspace-script-save">{text.save}</span></Button>
                    <Button className="min-h-11" styled="outlined" onclick={confirmLeave}><span data-testid="workspace-script-cancel">{text.cancel}</span></Button>
                </div>
            </div>
        {:else if table.limitReached}
            <p class="text-sm text-textcolor2">{text.limitReached}</p>
        {:else if table.add}
            <div>
                <Button className="min-h-11" onclick={openAdd}><span data-testid="workspace-script-add">{text.add}</span></Button>
            </div>
        {/if}
    {/if}
</div>
