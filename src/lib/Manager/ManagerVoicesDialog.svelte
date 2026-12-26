<script lang="ts">
    import { flushSync } from 'svelte'
    import { language } from 'src/lang'
    import { backCloseHandler, registerBackHandler } from 'src/ts/backHandlers'
    import type { AssistantNav } from 'src/ts/manager/assistantNav.svelte'
    import { changeDefault, confirmLines, isRefused, nameList, refusalKey, type DefaultChange, type VoiceApi } from 'src/ts/manager/voiceEdits'
    import { isNodeServer, isTauri } from 'src/ts/platform'
    import { findAssistant } from 'src/ts/process/utility/assistants/assistantModel'
    import type { ConnectionEntry, ProfileEntry, VoiceStoreSnapshot, VoiceWriteResult } from 'src/ts/process/utility/speech/voiceUiEntry'
    import PatternDialog from '../Nexus/pattern/PatternDialog.svelte'
    import ManagerVoiceConfirm from './ManagerVoiceConfirm.svelte'
    import ManagerVoiceConnectionForm from './ManagerVoiceConnectionForm.svelte'
    import ManagerVoiceProfileForm from './ManagerVoiceProfileForm.svelte'

    interface Props {
        nav: AssistantNav
        /** The assistant whose Voice section opened the dialog: the one Save as copy moves. */
        from: string
        /** The roots the dialog makes inert while it is open. */
        background: readonly HTMLElement[]
    }

    let { nav, from, background }: Props = $props()

    const uid = $props.id()
    const text = $derived(language.utility.voice)
    // Focus returns to the button that opened the dialog, which is the Voice section's own.
    const trigger = typeof document === 'undefined' ? null : document.querySelector<HTMLElement>('[data-testid="manager-voice-manage"]')

    let api = $state.raw<VoiceApi | null>(null)
    let snapshot = $state.raw<VoiceStoreSnapshot | null>(null)
    const view = $derived(api !== null && snapshot !== null ? api.dialogView(snapshot) : null)
    const noConnection = $derived(view === null || view.connections.every((entry) => entry.kind !== 'device' && entry.kind !== 'server'))
    const notice = $derived(api !== null && snapshot !== null ? api.storeNotice(snapshot.status, isNodeServer) : null)

    type FormState = { kind: 'connection', id: string | null, back: string } | { kind: 'profile', id: string | null, back: string }
    let form = $state.raw<FormState | null>(null)
    let pending = $state.raw<{ lines: string[], continueLabel?: string, run: () => Promise<void>, restore: () => void } | null>(null)
    let alertText = $state('')
    let root = $state<HTMLElement>()
    let defaultSelect = $state<HTMLSelectElement>()
    let connectionForm = $state<{ dismissConfirm: () => boolean }>()
    let profileForm = $state<{ dismissConfirm: () => boolean }>()

    $effect(() => {
        let alive = true
        let unsubscribe: (() => void) | null = null
        void (async () => {
            const loaded = await import('src/ts/process/utility/speech/voiceUiEntry')
            if (!alive) return
            api = loaded
            await loaded.refreshVoiceSnapshot()
            if (!alive) return
            snapshot = loaded.getVoiceSnapshot()
            unsubscribe = loaded.subscribeVoiceEvents(() => { snapshot = loaded.getVoiceSnapshot() })
        })()
        return () => {
            alive = false
            unsubscribe?.()
        }
    })

    // The assistant went away while the dialog was open: nothing is left to move.
    $effect(() => {
        if (findAssistant(from) === undefined) nav.dialog = null
    })

    // Back closes the dialog before anything under it.
    $effect(() => registerBackHandler(backCloseHandler({
        isOpen: () => nav.dialog !== null,
        snapshot: () => nav.dialog === null,
        close: () => { nav.dialog = null },
    })))

    function settle(result: VoiceWriteResult): boolean {
        if (api !== null) snapshot = api.getVoiceSnapshot()
        if (isRefused(result)) {
            alertText = text[refusalKey(result.reason)]
            return false
        }
        alertText = ''
        return true
    }

    function closeForm(): void {
        const back = form?.back
        form = null
        if (back === undefined) return
        // The form's elements are gone before focus moves, so the focus watcher never sees a lost focus.
        flushSync()
        root?.querySelector<HTMLElement>(back)?.focus()
    }

    async function formSaved(result: VoiceWriteResult): Promise<void> {
        if (settle(result)) closeForm()
    }

    function cancelPending(): void {
        const held = pending
        pending = null
        held?.restore()
    }

    // Escape steps outward one layer: an open answer, then an open form's answer, then the form, then the dialog.
    function layeredCancel(): void {
        if (pending !== null) {
            cancelPending()
            return
        }
        if (form?.kind === 'connection' && connectionForm?.dismissConfirm() === true) return
        if (form?.kind === 'profile' && profileForm?.dismissConfirm() === true) return
        if (form !== null) {
            closeForm()
            return
        }
        nav.dialog = null
    }

    const quote = (value: string): string => value.replace(/["\\]/g, '\\$&')

    function openConnectionForm(entry: ConnectionEntry | null): void {
        pending = null
        form = { kind: 'connection', id: entry?.id ?? null, back: entry === null ? '[data-testid="manager-voices-add-connection"]' : `[data-testid="manager-voices-connection"][data-connection-id="${quote(entry.id)}"] [data-testid="manager-voices-connection-edit"]` }
    }

    function openProfileForm(entry: ProfileEntry | null): void {
        pending = null
        form = { kind: 'profile', id: entry?.id ?? null, back: entry === null ? '[data-testid="manager-voices-add-profile"]' : `[data-testid="manager-voices-profile"][data-profile-id="${quote(entry.id)}"] [data-testid="manager-voices-profile-edit"]` }
    }

    function finishDefault(outcome: DefaultChange, restore: () => void): void {
        if (outcome.kind === 'done' && !settle(outcome.result)) restore()
    }

    /** Both ways to set the device default (the select and Make default) come here; the write is guarded inside changeDefault. */
    async function requestDefault(nextId: string | null, restore: () => void): Promise<void> {
        if (api === null) return
        const loaded = api
        const env = { inApp: isTauri, nodePage: isNodeServer }
        pending = null
        const outcome = await changeDefault(loaded, nextId, env, false)
        if (outcome.kind === 'confirm') {
            pending = {
                lines: confirmLines([outcome.confirm], 'route'),
                run: async () => { finishDefault(await changeDefault(loaded, nextId, env, true), restore) },
                restore,
            }
            return
        }
        finishDefault(outcome, restore)
    }

    function restoreDefaultSelect(): void {
        if (defaultSelect !== undefined) {
            defaultSelect.value = view?.defaultProfileId ?? ''
            defaultSelect.focus()
        }
    }

    function chooseDefault(event: Event & { currentTarget: HTMLSelectElement }): Promise<void> {
        const value = event.currentTarget.value
        return requestDefault(value === '' ? null : value, restoreDefaultSelect)
    }

    function makeDefault(event: Event & { currentTarget: HTMLButtonElement }, entry: ProfileEntry): Promise<void> {
        const button = event.currentTarget
        return requestDefault(entry.id, () => button.focus())
    }

    async function removeEntry(kind: 'connection' | 'profile', id: string, names: string, button: HTMLButtonElement): Promise<void> {
        if (api === null) return
        const loaded = api
        pending = null
        const run = async (): Promise<void> => {
            settle(kind === 'connection' ? await loaded.removeConnection(id) : await loaded.removeProfile(id))
        }
        if (names === '') {
            await run()
            return
        }
        pending = {
            lines: [kind === 'connection' ? text.removeConnectionConfirm(names) : text.removeProfileConfirm(names)],
            continueLabel: text.remove,
            run,
            restore: () => button.focus(),
        }
    }

    function removeConnection(event: Event & { currentTarget: HTMLButtonElement }, entry: ConnectionEntry): Promise<void> {
        const labels = (view?.profiles ?? []).filter((profile) => entry.profileIds.includes(profile.id)).map((profile) => profile.label)
        return removeEntry('connection', entry.id, labels.join(', '), event.currentTarget)
    }

    function removeProfile(event: Event & { currentTarget: HTMLButtonElement }, entry: ProfileEntry): Promise<void> {
        return removeEntry('profile', entry.id, entry.usedBy.length === 0 ? '' : nameList(entry.usedBy), event.currentTarget)
    }

    async function continuePending(): Promise<void> {
        const held = pending
        pending = null
        if (held !== null) await held.run()
    }

    function originOf(entry: ConnectionEntry): string {
        if (entry.server === null) return ''
        try {
            return new URL(entry.server.baseUrl).origin
        } catch {
            return entry.server.baseUrl
        }
    }

    function kindText(entry: ConnectionEntry): string {
        return entry.kind === 'device' ? text.kindDevice : entry.kind === 'server' ? text.kindServer : text.kindUnknown
    }

    function placeOf(entry: ProfileEntry): string {
        if (entry.kind === 'device') return text.placeDevice
        const connection = view?.connections.find((candidate) => candidate.id === entry.connectionId)
        return connection === undefined ? '?' : originOf(connection) || '?'
    }

    function connectionLabel(entry: ProfileEntry): string {
        return view?.connections.find((candidate) => candidate.id === entry.connectionId)?.label ?? entry.connectionId ?? ''
    }

    const editingConnection = $derived(form?.kind === 'connection' && form.id !== null ? view?.connections.find((entry) => entry.id === form?.id) ?? null : null)
    const editingProfile = $derived(form?.kind === 'profile' && form.id !== null ? view?.profiles.find((entry) => entry.id === form?.id) ?? null : null)

    const buttonClass = 'risu-focus-ring min-h-11 rounded-md border border-darkborderc bg-darkbutton px-4 py-2 text-textcolor hover:bg-selected disabled:opacity-50'
    const quietButtonClass = 'risu-focus-ring min-h-11 rounded-md border border-darkborderc bg-transparent px-4 py-2 text-textcolor2 hover:bg-darkbg disabled:opacity-50'
    const fieldClass = 'w-full rounded-md border border-darkborderc bg-transparent px-4 py-2 min-h-11 text-textcolor focus:border-borderc focus:outline-hidden risu-focus-ring'
</script>

<PatternDialog labelId="{uid}-title" role="dialog" cancelSafe oncancel={layeredCancel} {trigger} {background}>
    <div bind:this={root} class="flex min-w-0 flex-col gap-4 p-4 text-textcolor" data-testid="manager-voices-dialog" data-part="manager-voices-dialog">
        <h2 id="{uid}-title" tabindex="-1" data-pattern-initial class="text-2xl font-bold [overflow-wrap:anywhere]">{text.dialogTitle}</h2>
        {#if view === null || notice === null}
            <p class="text-sm text-textcolor2">{text.loading}</p>
        {:else}
            <p class="text-sm text-textcolor2 [overflow-wrap:anywhere]" data-testid="manager-voices-status" data-part="manager-voice-status">
                {text[notice.place]}
                {#if notice.status !== null}
                    <span class="block">{text[notice.status]}</span>
                {/if}
            </p>
            {#if alertText !== ''}
                <p class="rounded-md border border-draculared p-2 text-draculared" role="alert" data-testid="manager-voices-alert" data-part="manager-alert">{alertText}</p>
            {/if}
            {#if pending !== null}
                <ManagerVoiceConfirm lines={pending.lines} continueLabel={pending.continueLabel} oncontinue={continuePending} oncancel={cancelPending} />
            {/if}

            <div class="flex flex-col gap-2" data-part="manager-section">
                <label class="text-textcolor2" for="{uid}-default" data-part="manager-field-label">{text.defaultVoice}</label>
                <select id="{uid}-default" bind:this={defaultSelect} class={fieldClass} value={view.defaultProfileId ?? ''} onchange={chooseDefault} data-testid="manager-voices-default" data-part="manager-field">
                    <option value="">{text.defaultNone}</option>
                    {#each view.profiles.filter((entry) => entry.kind === 'device' || entry.kind === 'server') as entry (entry.id)}
                        <option value={entry.id}>{text.voiceOption(entry.label, placeOf(entry))}</option>
                    {/each}
                </select>
            </div>

            <div class="flex flex-col gap-2 border-t border-darkborderc pt-4" data-part="manager-section">
                <h3 class="text-xl font-bold">{text.connectionsTitle}</h3>
                {#if form?.kind === 'connection' && api !== null && snapshot !== null && (form.id === null || editingConnection !== null)}
                    <ManagerVoiceConnectionForm bind:this={connectionForm} {api} {snapshot} connection={editingConnection} onclose={closeForm} onsaved={formSaved} />
                {/if}
                <ul class="flex flex-col gap-2" data-part="manager-voices-list">
                    {#each view.connections as entry (entry.id)}
                        <li class="flex flex-col gap-1 rounded-md border border-darkborderc p-3" data-testid="manager-voices-connection" data-connection-id={entry.id} data-part="manager-voices-row">
                            <span class="min-w-0 font-bold [overflow-wrap:anywhere]" id="{uid}-conn-{entry.id}">{entry.label}</span>
                            <span class="min-w-0 text-sm text-textcolor2 [overflow-wrap:anywhere]">{kindText(entry)}{originOf(entry) === '' ? '' : ` · ${originOf(entry)}`}</span>
                            {#if entry.kind === null || entry.readOnly}
                                <span class="min-w-0 text-sm text-textcolor2 [overflow-wrap:anywhere]">{text.unknownKind}</span>
                            {/if}
                            {#if entry.profileIds.length > 0}
                                <span class="min-w-0 text-sm text-textcolor2 [overflow-wrap:anywhere]" data-part="manager-voices-used-by">{text.connectionUsedBy(view.profiles.filter((profile) => entry.profileIds.includes(profile.id)).map((profile) => profile.label).join(', '))}</span>
                            {/if}
                            <div class="flex flex-wrap gap-2">
                                {#if !entry.readOnly}
                                    <button type="button" class={quietButtonClass} aria-describedby="{uid}-conn-{entry.id}" onclick={() => openConnectionForm(entry)} data-testid="manager-voices-connection-edit">{text.edit}</button>
                                {/if}
                                <button type="button" class={quietButtonClass} aria-describedby="{uid}-conn-{entry.id}" onclick={(event) => removeConnection(event, entry)} data-testid="manager-voices-connection-remove">{text.remove}</button>
                            </div>
                        </li>
                    {/each}
                </ul>
                <div class="flex">
                    <button type="button" class={buttonClass} onclick={() => openConnectionForm(null)} data-testid="manager-voices-add-connection">{text.addConnection}</button>
                </div>
            </div>

            <div class="flex flex-col gap-2 border-t border-darkborderc pt-4" data-part="manager-section">
                <h3 class="text-xl font-bold">{text.profilesTitle}</h3>
                {#if form?.kind === 'profile' && api !== null && snapshot !== null && (form.id === null || editingProfile !== null)}
                    <ManagerVoiceProfileForm bind:this={profileForm} {api} {snapshot} profile={editingProfile} connections={view.connections} {from} onclose={closeForm} onsaved={formSaved} />
                {/if}
                <ul class="flex flex-col gap-2" data-part="manager-voices-list">
                    {#each view.profiles as entry (entry.id)}
                        <li class="flex flex-col gap-1 rounded-md border border-darkborderc p-3" data-testid="manager-voices-profile" data-profile-id={entry.id} data-part="manager-voices-row">
                            <span class="min-w-0 font-bold [overflow-wrap:anywhere]" id="{uid}-prof-{entry.id}">{entry.label}</span>
                            <span class="min-w-0 text-sm text-textcolor2 [overflow-wrap:anywhere]">{connectionLabel(entry)}{entry.voice === null ? '' : ` · ${entry.voice}`}</span>
                            {#if entry.isDefault}
                                <span class="w-fit rounded-full border border-borderc px-2 text-xs text-textcolor" data-part="manager-badge">{text.defaultVoice}</span>
                            {/if}
                            <span class="min-w-0 text-sm text-textcolor2 [overflow-wrap:anywhere]" data-part="manager-voices-used-by">{entry.usedBy.length === 0 ? text.usedByNone : text.usedBy(nameList(entry.usedBy))}</span>
                            <div class="flex flex-wrap gap-2">
                                <button type="button" class={quietButtonClass} aria-describedby="{uid}-prof-{entry.id}" onclick={() => openProfileForm(entry)} data-testid="manager-voices-profile-edit">{text.edit}</button>
                                {#if !entry.isDefault && (entry.kind === 'device' || entry.kind === 'server')}
                                    <button type="button" class={quietButtonClass} aria-describedby="{uid}-prof-{entry.id}" onclick={(event) => makeDefault(event, entry)} data-testid="manager-voices-profile-make-default">{text.makeDefault}</button>
                                {/if}
                                <button type="button" class={quietButtonClass} aria-describedby="{uid}-prof-{entry.id}" onclick={(event) => removeProfile(event, entry)} data-testid="manager-voices-profile-remove">{text.remove}</button>
                            </div>
                        </li>
                    {/each}
                </ul>
                <div class="flex flex-col items-start gap-1">
                    <button type="button" class="{buttonClass} {noConnection ? 'opacity-50' : ''}" aria-disabled={noConnection ? 'true' : undefined} aria-describedby={noConnection ? `${uid}-add-profile-hint` : undefined} onclick={() => { if (!noConnection) openProfileForm(null) }} data-testid="manager-voices-add-profile">{text.addProfile}</button>
                    {#if noConnection}
                        <p id="{uid}-add-profile-hint" class="text-sm text-textcolor2" data-testid="manager-voices-add-profile-hint">{text.addProfileNeedsConnection}</p>
                    {/if}
                </div>
            </div>

            <div class="flex justify-end border-t border-darkborderc pt-4">
                <button type="button" class={buttonClass} onclick={() => { nav.dialog = null }} data-testid="manager-voices-close">{text.close}</button>
            </div>
        {/if}
    </div>
</PatternDialog>
