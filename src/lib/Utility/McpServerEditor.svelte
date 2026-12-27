<script lang="ts">
    import { language } from 'src/lang'
    import { alertConfirm } from 'src/ts/alert'
    import { connectionHasKey, connectionNeedsReentry } from 'src/ts/connections/keyAccess'
    import { getAllowPrivate } from 'src/ts/network/privateNetworkConsent'
    import { grantServerLanConsent, hasServerLanConsent, plainHttpWarning, recordServerConsent, revokeServerLanConsent } from 'src/ts/network/mcpServerNetworkConsent'
    import { escapeBidiControls } from 'src/ts/process/mcp/bidiEscape'
    import { addServerRecord, writeServerRecord, type SlotInput } from 'src/ts/process/mcp/library/mcpServerModel.svelte'
    import { signInServer } from 'src/ts/process/mcp/library/mcpOAuthSignIn'
    import { signOutServer } from 'src/ts/process/mcp/library/mcpOAuthStore'
    import {
        admitServerUrl, couldAdmitServerUrl, isCodeEnvName, readServerList, REFUSED_HEADER_NAMES, vaultCarriers, type McpServerRecord,
    } from 'src/ts/process/mcp/library/mcpServerRecord'
    import { stdioSpawnRefusal } from 'src/ts/process/mcp/stdioSpawn'
    import { DBState } from 'src/ts/stores.svelte'
    import Button from '../UI/GUI/Button.svelte'
    import TextInput from '../UI/GUI/TextInput.svelte'
    import { editChange, libraryOnNodePage, refusalText, type DraftSlot, type ServerDraft } from './mcpServerRows'
    import { createNodeProgramStateView } from './nodeProgramState.svelte'

    interface Props {
        /** The id of the server to edit, or null for a new server. */
        entryId: string | null
        onclose: () => void
    }

    let { entryId, onclose }: Props = $props()

    const text = $derived(language.utility.servers.editor)
    const refusalTexts = $derived(language.utility.servers.refusal)

    type UserSlotUse = 'header' | 'bearer' | 'env'

    /** One secret row. `value` is what the person typed in this editor and never what the vault holds; `cleared` is a pending Clear. */
    interface SlotRow {
        slot: string
        use: UserSlotUse
        header: string
        value: string
        cleared: boolean
        /** The carrier id of a saved slot; null for a row added in this editor. */
        carrierId: string | null
    }

    let name = $state('')
    let kind = $state<'http' | 'stdio'>('http')
    let url = $state('')
    let command = $state('')
    let args = $state<string[]>([])
    let envRows = $state<{ name: string, value: string }[]>([])
    let slotRows = $state<SlotRow[]>([])
    let notice = $state('')
    let failed = $state(false)
    let signingIn = $state(false)
    let lanOn = $state(false)
    let lanBusy = $state(false)
    let saving = false
    let lanSeq = 0

    function rawIdOf(raw: unknown): string | null {
        if (typeof raw !== 'object' || raw === null) {
            return null
        }
        const id = (raw as { id?: unknown }).id
        return typeof id === 'string' ? id : null
    }

    /** The stored record of this editor, read from the live list now; null when it is gone, unreadable or shared. */
    function storedNow(): McpServerRecord | null {
        if (entryId === null) {
            return null
        }
        const found = readServerList(DBState.db.utilityMcpServers)
        if (found.ok === false) {
            return null
        }
        const entry = found.entries.find((item) => rawIdOf(item.raw) === entryId)
        return entry !== undefined && entry.read.ok && !entry.shared ? entry.read.record : null
    }

    /** The stored http record, with the name and URL a consent or a sign-in is allowed to use. */
    function storedHttpNow(): { id: string, name: string, url: string, record: McpServerRecord } | null {
        const record = storedNow()
        if (record === null || record.kind !== 'http' || record.http === undefined) {
            return null
        }
        return { id: record.id, name: record.name, url: record.http.url, record }
    }

    function userSlotsOf(record: McpServerRecord): SlotRow[] {
        return (record.secrets ?? [])
            .filter((slot) => slot.use === 'header' || slot.use === 'bearer' || slot.use === 'env')
            .map((slot): SlotRow => ({
                slot: slot.slot,
                use: slot.use as UserSlotUse,
                header: slot.header ?? '',
                value: '',
                cleared: false,
                carrierId: slot.id,
            }))
    }

    /** Fills the draft from a stored record. Secret inputs start empty: a stored value is never read into the editor. */
    function loadFrom(record: McpServerRecord) {
        name = record.name
        kind = record.kind
        url = record.http?.url ?? ''
        command = record.stdio?.command ?? ''
        args = [...(record.stdio?.args ?? [])]
        envRows = (record.stdio?.env ?? []).map(([key, value]) => ({ name: key, value }))
        slotRows = userSlotsOf(record)
    }

    const stored = $derived(entryId === null ? null : storedNow())
    // `loadFrom` runs once for this mount; a later change of the stored record never overwrites what is being typed.
    const initial = storedNow()
    if (initial !== null) {
        loadFrom(initial)
    }

    const desktop = $derived(stdioSpawnRefusal() === null)
    // A Node page reaches servers through its own server: program servers only while that server runs them, no page LAN
    // permission, and sign-in runs through that server.
    const nodePage = libraryOnNodePage()
    const programState = createNodeProgramStateView()
    const hostRuns = $derived(nodePage && programState.current === 'on')

    function typedValueOf(row: SlotRow): string | undefined {
        if (row.cleared) {
            return ''
        }
        return row.value === '' ? undefined : row.value
    }

    function envPairs(): [string, string][] {
        return envRows
            .filter((row) => row.name !== '' || row.value !== '')
            .map((row): [string, string] => [row.name, row.value])
    }

    function draftSlots(): DraftSlot[] {
        return slotRows.map((row): DraftSlot => {
            const value = typedValueOf(row)
            return {
                slot: row.slot,
                use: row.use,
                ...(row.use === 'header' ? { header: row.header } : {}),
                ...(value === undefined ? {} : { value }),
            }
        })
    }

    const draft = $derived.by((): ServerDraft => ({
        name,
        ...(kind === 'http' ? { url } : { command, args: [...args], env: envPairs() }),
        slots: draftSlots(),
    }))

    const dirty = $derived(stored !== null && editChange(stored, draft) !== null)

    const inlineError = $derived.by((): string => {
        const names = slotRows.map((row) => row.slot)
        if (new Set(names).size !== names.length) {
            return text.duplicateSecret
        }
        for (const row of slotRows) {
            if (row.use === 'env' && isCodeEnvName(row.slot)) {
                return refusalTexts['code-env']
            }
            if (row.use === 'header' && REFUSED_HEADER_NAMES.has(row.header.trim().toLowerCase())) {
                return refusalTexts.header
            }
        }
        return ''
    })

    const storedUrl = $derived(stored !== null && stored.kind === 'http' ? stored.http?.url ?? '' : '')

    /** What the user must allow before the server may use `address`: local network access, an http host name, or nothing. */
    function permissionFor(address: string): 'needs-lan' | 'needs-consent' | null {
        const admission = admitServerUrl(address, false)
        return admission.ok === false && (admission.reason === 'needs-lan' || admission.reason === 'needs-consent') ? admission.reason : null
    }

    /** The warning text of an http host name; undefined keeps the local network question. */
    function warningFor(address: string): string | undefined {
        return permissionFor(address) === 'needs-consent' ? plainHttpWarning(address) : undefined
    }

    const permission = $derived(storedUrl === '' ? null : permissionFor(storedUrl))
    const lanShown = $derived(permission === 'needs-consent' || (permission === 'needs-lan' && !nodePage))
    const canSignIn = $derived(
        stored !== null
        && stored.kind === 'http'
        && storedUrl !== ''
        && couldAdmitServerUrl(storedUrl)
        && !(stored.secrets ?? []).some((slot) => slot.use === 'header' || slot.use === 'bearer'),
    )
    const hasSignIn = $derived(stored !== null && stored.oauth !== undefined)
    const entryProblem = $derived.by((): string => {
        if (entryId === null || stored !== null) {
            return ''
        }
        const found = readServerList(DBState.db.utilityMcpServers)
        const entry = found.ok ? found.entries.find((item) => rawIdOf(item.raw) === entryId) : undefined
        return entry === undefined ? refusalTexts['not-found'] : refusalTexts['unreadable-entry']
    })

    function placeholderOf(row: SlotRow): string {
        if (row.cleared || row.carrierId === null) {
            return text.secretNotSet
        }
        const carrier = vaultCarriers(DBState.db).find((candidate) => candidate.id === row.carrierId)
        if (carrier === undefined) {
            return text.secretNotSet
        }
        if (connectionNeedsReentry(carrier)) {
            return text.secretReenter
        }
        return connectionHasKey(carrier) ? text.secretSaved : text.secretNotSet
    }

    function show(message: string, error: boolean) {
        notice = message
        failed = error
    }

    function resetSecretInputs() {
        for (const row of slotRows) {
            row.value = ''
            row.cleared = false
        }
    }

    function changeKind(next: 'http' | 'stdio') {
        kind = next
        for (const row of slotRows) {
            row.use = next === 'http' ? 'bearer' : 'env'
        }
    }

    function addSlot() {
        slotRows.push({ slot: '', use: kind === 'http' ? 'bearer' : 'env', header: '', value: '', cleared: false, carrierId: null })
    }

    function clearSecret(row: SlotRow) {
        row.value = ''
        row.cleared = true
    }

    function save() {
        notice = ''
        if (inlineError !== '') {
            show(inlineError, true)
            return
        }
        if (kind === 'http' && url !== storedUrl && permissionFor(url) === 'needs-consent') {
            void saveConfirmed(url)
            return
        }
        commitSave()
    }

    /** Saves an http host name after its warning; a no saves nothing. The yes is stored for the saved server and this origin. */
    async function saveConfirmed(address: string) {
        if (saving) {
            return
        }
        saving = true
        try {
            const known = entryId !== null && await hasServerLanConsent(entryId, address)
            if (!known && !(await alertConfirm(plainHttpWarning(address)))) {
                return
            }
            if (url !== address) {
                show(refusalTexts.changed, true)
                return
            }
            const id = commitSave()
            if (id === null || known) {
                return
            }
            const { persisted } = await recordServerConsent(id, address)
            await refreshLan(id, address)
            if (!persisted) {
                show(text.lanNotSaved, false)
            }
        } finally {
            saving = false
        }
    }

    /** Writes the draft. The id of the saved server, or null when nothing was written. */
    function commitSave(): string | null {
        if (entryId === null) {
            const slots: SlotInput[] = slotRows.map((row) => ({ slot: row.slot, use: row.use, ...(row.use === 'header' ? { header: row.header } : {}) }))
            const secretValues: Record<string, string> = {}
            for (const row of slotRows) {
                const value = typedValueOf(row)
                if (value !== undefined) {
                    secretValues[row.slot] = value
                }
            }
            const created = addServerRecord({
                kind,
                name,
                ...(kind === 'http' ? { url } : { command, args: [...args], env: envPairs() }),
                slots,
                ...(Object.keys(secretValues).length > 0 ? { secretValues } : {}),
            })
            if (created.ok === false) {
                show(refusalText(created.reason) ?? text.failed, true)
                return null
            }
            resetSecretInputs()
            onclose()
            return created.record.id
        }
        const record = storedNow()
        if (record === null) {
            show(refusalTexts['not-found'], true)
            return null
        }
        const change = editChange(record, draft)
        if (change === null) {
            show(text.saved, false)
            return null
        }
        const result = change.reason === 'rename'
            ? writeServerRecord(record.id, change.change, 'rename')
            : writeServerRecord(record.id, change.change, 'user-edit')
        if (result.ok === false) {
            show(refusalText(result.reason) ?? text.failed, true)
            return null
        }
        loadFrom(result.record)
        show(text.saved, false)
        return result.record.id
    }

    async function refreshLan(id: string, forUrl: string) {
        const mine = ++lanSeq
        const on = await hasServerLanConsent(id, forUrl)
        if (mine === lanSeq) {
            lanOn = on
        }
    }

    $effect(() => {
        if (entryId !== null && lanShown) {
            void refreshLan(entryId, storedUrl)
        }
    })

    async function toggleLan(want: boolean) {
        const start = storedHttpNow()
        if (start === null || dirty || lanBusy) {
            return
        }
        lanBusy = true
        notice = ''
        try {
            let granted = true
            let persisted = true
            if (want) {
                const result = await grantServerLanConsent(start.id, escapeBidiControls(start.name), start.url, alertConfirm, warningFor(start.url))
                granted = result.granted
                persisted = result.persisted
            } else {
                persisted = (await revokeServerLanConsent(start.id)).persisted
            }
            const after = storedHttpNow()
            if (after === null || after.url !== start.url) {
                show(refusalTexts.changed, true)
                return
            }
            // The re-read alone drives the state and the notice; `persisted` only qualifies a state that did take effect.
            const now = await hasServerLanConsent(after.id, after.url)
            lanSeq++
            lanOn = now
            if (want && !granted) {
                return
            }
            if (now !== want) {
                show(text.failed, true)
            } else if (!persisted) {
                show(text.lanNotSaved, false)
            }
        } finally {
            lanBusy = false
        }
    }

    async function signIn() {
        const start = storedHttpNow()
        if (start === null || dirty || signingIn) {
            return
        }
        signingIn = true
        notice = ''
        try {
            const needs = permissionFor(start.url)
            const asks = needs === 'needs-consent' || (needs === 'needs-lan' && !nodePage && !(await getAllowPrivate()))
            if (asks && !(await hasServerLanConsent(start.id, start.url))) {
                const result = await grantServerLanConsent(start.id, escapeBidiControls(start.name), start.url, alertConfirm, warningFor(start.url))
                const after = storedHttpNow()
                if (after === null || after.url !== start.url) {
                    show(refusalTexts.changed, true)
                    return
                }
                if (!result.granted) {
                    return
                }
                const holds = await hasServerLanConsent(after.id, after.url)
                lanSeq++
                lanOn = holds
                if (!holds) {
                    show(text.failed, true)
                    return
                }
            }
            const current = storedHttpNow()
            if (current === null || current.url !== start.url) {
                show(refusalTexts.changed, true)
                return
            }
            await signInServer(current.id)
        } finally {
            signingIn = false
        }
    }

    function signOut() {
        const record = storedNow()
        if (record === null) {
            show(refusalTexts['not-found'], true)
            return
        }
        const result = signOutServer(record.id)
        if (result.ok === false) {
            show(refusalText(result.reason) ?? text.failed, true)
            return
        }
        show(text.signedOut(escapeBidiControls(record.name)), false)
    }

    const selectClass = 'min-h-11 min-w-0 rounded-md border border-darkborderc bg-darkbg px-2 text-textcolor focus:border-borderc focus:outline-hidden risu-focus-ring'
</script>

<div class="flex flex-col gap-3 rounded-md border border-darkborderc bg-bgcolor p-4" data-testid="server-editor">
    <h3 class="text-lg font-bold">{entryId === null ? text.headingNew : text.headingEdit}</h3>

    {#if entryProblem !== ''}
        <p class="min-w-0 break-words text-sm text-draculared" role="alert" data-testid="server-editor-problem">{entryProblem}</p>
        <div class="flex flex-wrap gap-2">
            <Button className="min-h-11" styled="outlined" onclick={onclose}>{text.cancel}</Button>
        </div>
    {:else}
        <div class="flex flex-col gap-1">
            <span id="server-editor-name-label" class="font-bold">{text.name}</span>
            <TextInput id="server-editor-name" labelId="server-editor-name-label" className="min-h-11 min-w-0" fullwidth bind:value={name} />
        </div>

        <div class="flex flex-col gap-1">
            <span id="server-editor-kind-label" class="font-bold">{text.kind}</span>
            {#if entryId === null && (!nodePage || hostRuns)}
                <select
                    class={selectClass}
                    aria-labelledby="server-editor-kind-label"
                    data-testid="server-editor-kind"
                    value={kind}
                    onchange={(event) => changeKind(event.currentTarget.value === 'stdio' ? 'stdio' : 'http')}
                >
                    <option value="http">{language.utility.servers.page.kindHttp}</option>
                    <option value="stdio">{language.utility.servers.page.kindStdio}</option>
                </select>
            {:else}
                <span class="min-w-0 break-words text-sm text-textcolor2" data-testid="server-editor-kind-label">{kind === 'http' ? language.utility.servers.page.kindHttp : language.utility.servers.page.kindStdio}</span>
            {/if}
        </div>

        {#if kind === 'http'}
            <div class="flex flex-col gap-1">
                <span id="server-editor-url-label" class="font-bold">{text.url}</span>
                <TextInput id="server-editor-url" labelId="server-editor-url-label" className="min-h-11 min-w-0" fullwidth bind:value={url} />
                {#if hasSignIn}
                    <span class="min-w-0 break-words text-sm text-textcolor2" data-testid="server-editor-signs-out">{text.urlSignsOut}</span>
                {/if}
            </div>
        {:else}
            {#if !desktop && !hostRuns}
                <p class="min-w-0 break-words text-sm text-textcolor2" data-testid="server-editor-desktop-only">{text.desktopOnlyNote}</p>
            {/if}
            <p class="min-w-0 break-words text-sm text-textcolor2" data-testid="server-editor-program-rights">{hostRuns ? text.programRightsNoteHost : text.programRightsNote}</p>
            <div class="flex flex-col gap-1">
                <span id="server-editor-command-label" class="font-bold">{text.command}</span>
                <TextInput id="server-editor-command" labelId="server-editor-command-label" className="min-h-11 min-w-0" fullwidth bind:value={command} />
            </div>

            <div class="flex flex-col gap-2">
                <span class="font-bold">{text.args}</span>
                {#each args as _, index (index)}
                    <div class="flex flex-wrap items-center gap-2" data-testid="server-editor-arg">
                        <div class="min-w-0 flex-1 basis-40">
                            <TextInput label="{text.args} {index + 1}" className="min-h-11 min-w-0" fullwidth bind:value={args[index]} />
                        </div>
                        <Button className="min-h-11" styled="outlined" onclick={() => { args.splice(index, 1) }}>{text.removeRow}</Button>
                    </div>
                {/each}
                <div class="flex"><Button className="min-h-11" styled="outlined" onclick={() => { args.push('') }}>{text.addArg}</Button></div>
            </div>

            <div class="flex flex-col gap-2">
                <span class="font-bold">{text.env}</span>
                {#each envRows as row, index (index)}
                    <div class="flex flex-wrap items-center gap-2" data-testid="server-editor-env">
                        <div class="min-w-0 flex-1 basis-32">
                            <TextInput label="{text.envName} {index + 1}" className="min-h-11 min-w-0" fullwidth bind:value={row.name} />
                        </div>
                        <div class="min-w-0 flex-1 basis-32">
                            <TextInput label="{text.envValue} {index + 1}" className="min-h-11 min-w-0" fullwidth bind:value={row.value} />
                        </div>
                        <Button className="min-h-11" styled="outlined" onclick={() => { envRows.splice(index, 1) }}>{text.removeRow}</Button>
                    </div>
                {/each}
                <div class="flex"><Button className="min-h-11" styled="outlined" onclick={() => { envRows.push({ name: '', value: '' }) }}>{text.addEnv}</Button></div>
            </div>
        {/if}

        <div class="flex flex-col gap-2">
            <span class="font-bold">{text.secrets}</span>
            {#each slotRows as row, index (index)}
                <div class="flex flex-col gap-2 rounded-md border border-darkborderc p-2" data-testid="server-editor-secret">
                    <div class="flex flex-wrap items-center gap-2">
                        <div class="min-w-0 flex-1 basis-32">
                            <TextInput label="{text.secretName} {index + 1}" className="min-h-11 min-w-0" fullwidth disabled={row.carrierId !== null} bind:value={row.slot} />
                        </div>
                        <select class={selectClass} aria-label="{text.secretUse} {index + 1}" disabled={row.carrierId !== null} bind:value={row.use}>
                            {#if kind === 'http'}
                                <option value="header">{text.useHeader}</option>
                                <option value="bearer">{text.useBearer}</option>
                            {:else}
                                <option value="env">{text.useEnv}</option>
                            {/if}
                        </select>
                    </div>
                    {#if row.use === 'header'}
                        <TextInput label="{text.headerName} {index + 1}" className="min-h-11 min-w-0" fullwidth bind:value={row.header} />
                    {/if}
                    <div class="flex flex-wrap items-center gap-2">
                        <div class="min-w-0 flex-1 basis-40">
                            <TextInput
                                label="{text.secretValue} {index + 1}"
                                className="min-h-11 min-w-0"
                                fullwidth
                                hideText
                                placeholder={placeholderOf(row)}
                                bind:value={row.value}
                                oninput={() => { row.cleared = false }}
                            />
                        </div>
                        {#if row.value !== '' || row.cleared}
                            <span class="text-sm font-bold text-textcolor2" data-testid="server-editor-secret-changed">{text.secretChanged}</span>
                        {/if}
                        {#if row.carrierId !== null}
                            <Button className="min-h-11" styled="outlined" onclick={() => clearSecret(row)}>{text.clearSecret}</Button>
                        {/if}
                        <Button className="min-h-11" styled="outlined" onclick={() => { slotRows.splice(index, 1) }}>{text.removeRow}</Button>
                    </div>
                </div>
            {/each}
            <div class="flex"><Button className="min-h-11" styled="outlined" onclick={addSlot}>{text.addSecret}</Button></div>
        </div>

        {#if inlineError !== ''}
            <p class="min-w-0 break-words text-sm text-draculared" role="alert" data-testid="server-editor-inline">{inlineError}</p>
        {/if}
        <div class="flex flex-wrap gap-2">
            <Button className="min-h-11" disabled={inlineError !== ''} onclick={save}>{text.save}</Button>
            <Button className="min-h-11" styled="outlined" onclick={onclose}>{text.cancel}</Button>
        </div>

        {#if entryId !== null && stored !== null && (canSignIn || hasSignIn || lanShown)}
            <div class="flex flex-col gap-2 border-t border-darkborderc pt-3" data-testid="server-editor-account">
                {#if dirty && (canSignIn || lanShown)}
                    <p class="min-w-0 break-words text-sm text-textcolor2" data-testid="server-editor-save-first">{text.saveFirst}</p>
                {/if}
                {#if lanShown}
                    <label class="flex min-h-11 flex-wrap items-center gap-2">
                        <input
                            type="checkbox"
                            class="size-5"
                            data-testid="server-editor-lan"
                            checked={lanOn}
                            disabled={dirty || lanBusy}
                            onchange={(event) => {
                                const box = event.currentTarget
                                void toggleLan(box.checked).then(() => { box.checked = lanOn })
                            }}
                        />
                        <span class="min-w-0 break-words">{permission === 'needs-consent' ? text.plainHttp : text.lan}</span>
                    </label>
                {/if}
                <div class="flex flex-wrap gap-2">
                    {#if canSignIn}
                        <Button className="min-h-11" styled="outlined" disabled={dirty || signingIn} onclick={() => { void signIn() }}>{text.signIn}</Button>
                    {/if}
                    {#if hasSignIn}
                        <Button className="min-h-11" styled="outlined" onclick={signOut}>{text.signOut}</Button>
                    {/if}
                </div>
            </div>
        {/if}
    {/if}
    {#if notice}
        <p class="min-w-0 break-words text-sm {failed ? 'text-draculared' : 'text-textcolor'}" role={failed ? 'alert' : 'status'} data-testid="server-editor-notice">{notice}</p>
    {/if}
</div>
