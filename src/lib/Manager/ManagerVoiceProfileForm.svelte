<script lang="ts">
    import { untrack } from 'svelte'
    import { v4 as uuidv4 } from 'uuid'
    import { language } from 'src/lang'
    import { confirmLines, nameList, profileEditConfirm, saveAsCopy, type VoiceApi } from 'src/ts/manager/voiceEdits'
    import { isNodeServer, isTauri } from 'src/ts/platform'
    import type { ConnectionEntry, ProfileEntry, ProfilePatch, VoiceStoreSnapshot, VoiceWriteResult } from 'src/ts/process/utility/speech/voiceUiEntry'
    import type { VoiceChoice } from 'src/ts/process/utility/speech/types'
    import ManagerVoiceConfirm from './ManagerVoiceConfirm.svelte'

    interface Props {
        api: VoiceApi
        snapshot: VoiceStoreSnapshot
        /** The voice being edited, or null for a new one. */
        profile: ProfileEntry | null
        connections: ConnectionEntry[]
        /** The assistant the dialog was opened from: the one Save as copy moves. */
        from: string
        /** Closes the form without saving. */
        onclose: () => void
        /** The writer's answer; the dialog shows a refusal and closes the form on success. */
        onsaved: (result: VoiceWriteResult) => void
    }

    let { api, snapshot, profile, connections, from, onclose, onsaved }: Props = $props()

    const uid = $props.id()
    const text = $derived(language.utility.voice)
    const usable = $derived(connections.filter((entry) => entry.kind === 'device' || entry.kind === 'server'))
    const initial = untrack(() => ({
        label: profile === null || profile.label === profile.id ? '' : profile.label,
        connectionId: profile?.connectionId ?? connections.find((entry) => entry.kind === 'device' || entry.kind === 'server')?.id ?? '',
        voice: profile?.voice ?? '',
        language: profile?.language ?? '',
    }))

    let label = $state(initial.label)
    let connectionId = $state(initial.connectionId)
    let voice = $state(initial.voice)
    let languageTag = $state(initial.language)
    let error = $state('')
    let busy = $state(false)
    let pending = $state.raw<{ lines: string[], run: () => Promise<void> } | null>(null)
    let shared = $state.raw<{ patch: ProfilePatch } | null>(null)
    let connectionSelect = $state<HTMLSelectElement>()
    let nameInput = $state<HTMLInputElement>()

    const kind = $derived(connections.find((entry) => entry.id === connectionId)?.kind ?? null)
    const onlineOffered = $derived(api.onlineVoicesOffered())
    let onlineAllowed = $state(untrack(() => api.onlineVoicesAllowed()))
    // The device voices, listed once the form shows a device connection and again when online voices are allowed or not;
    // null until the list has answered.
    let deviceVoices = $state.raw<VoiceChoice[] | null>(null)
    const deviceGroups = $derived(deviceVoices === null ? [] : api.deviceVoiceGroups(deviceVoices))
    const languageNames = (() => {
        try {
            return new Intl.DisplayNames([], { type: 'language' })
        } catch {
            return null
        }
    })()

    /** A language code as the reader's language names it; the code itself when the platform cannot name it. */
    function languageName(code: string): string {
        try {
            return languageNames?.of(code) ?? code
        } catch {
            return code
        }
    }

    $effect(() => {
        if (kind !== 'device') return
        void onlineAllowed
        let alive = true
        const controller = new AbortController()
        api.listDeviceVoices(controller.signal, { inApp: isTauri, nodePage: isNodeServer }).then(
            (list) => { if (alive) deviceVoices = list },
            () => { if (alive) deviceVoices = [] },
        )
        return () => {
            alive = false
            controller.abort()
        }
    })

    const others = $derived(profile === null ? [] : profile.usedBy.filter((entry) => entry.assistantId !== from))
    const selfUses = $derived(profile !== null && profile.usedBy.some((entry) => entry.assistantId === from))

    /** Closes an open confirm; true when there was one. The dialog's Escape asks this before it closes the form. */
    export function dismissConfirm(): boolean {
        if (pending === null) return false
        cancelConfirm()
        return true
    }

    function cancelConfirm(): void {
        pending = null
        ;(connectionSelect ?? nameInput)?.focus()
    }

    /** Turning online voices on waits for the answer to its warning; turning them off does not. */
    function toggleOnline(event: Event & { currentTarget: HTMLInputElement }): void {
        const box = event.currentTarget
        const apply = (allowed: boolean) => {
            api.setOnlineVoicesAllowed(allowed)
            onlineAllowed = allowed
        }
        if (!box.checked) {
            apply(false)
            return
        }
        box.checked = false
        shared = null
        pending = { lines: [text.onlineVoicesWarning], run: async () => { apply(true) } }
    }

    async function commit(mode: 'all' | 'copy', patch: ProfilePatch): Promise<void> {
        busy = true
        try {
            if (mode === 'copy' && profile !== null) {
                const result = await saveAsCopy(api, { profileId: profile.id, editingAssistantId: from, edit: patch, label: profile.label })
                onsaved(result.ok === false ? { ok: false, reason: result.reason } : { ok: true, status: api.getVoiceSnapshot().status })
            } else {
                onsaved(await api.upsertProfile(profile === null ? uuidv4() : profile.id, patch))
            }
        } finally {
            busy = false
        }
    }

    /** The connection change of a voice asks first when it moves speech somewhere else or loses a setting; every other edit goes ahead. */
    async function proceed(mode: 'all' | 'copy', patch: ProfilePatch): Promise<void> {
        const confirm = profile === null ? null : profileEditConfirm(api, snapshot, profile.id, patch, { inApp: isTauri, nodePage: isNodeServer })
        if (confirm !== null) {
            pending = { lines: confirmLines([confirm], 'adapter'), run: () => commit(mode, patch) }
            return
        }
        await commit(mode, patch)
    }

    async function save(): Promise<void> {
        if (busy) return
        error = ''
        pending = null
        shared = null
        if (connectionId === '') {
            error = text.writeFailed
            return
        }
        const name = voice.trim()
        if (kind === 'server' && name === '') {
            error = text.voiceRequired
            return
        }
        const patch: ProfilePatch = {
            voice: name === '' ? null : name,
            label: label.trim() === '' ? null : label.trim(),
        }
        if (profile === null || connectionId !== profile.connectionId) patch.connectionId = connectionId
        if (kind === 'device') patch.language = languageTag.trim() === '' ? null : languageTag.trim()
        if (others.length > 0) {
            shared = { patch }
            return
        }
        await proceed('all', patch)
    }

    async function changeForAll(): Promise<void> {
        const held = shared
        shared = null
        if (held !== null) await proceed('all', held.patch)
    }

    async function copyInstead(): Promise<void> {
        const held = shared
        shared = null
        if (held !== null) await proceed('copy', held.patch)
    }

    async function continueSave(): Promise<void> {
        const held = pending
        pending = null
        if (held !== null) await held.run()
    }

    const fieldClass = 'w-full rounded-md border border-darkborderc bg-transparent px-4 py-2 min-h-11 text-textcolor focus:border-borderc focus:outline-hidden risu-focus-ring'
    const buttonClass = 'risu-focus-ring min-h-11 rounded-md border border-darkborderc bg-darkbutton px-4 py-2 text-textcolor hover:bg-selected disabled:opacity-50'
    const quietButtonClass = 'risu-focus-ring min-h-11 rounded-md border border-darkborderc bg-transparent px-4 py-2 text-textcolor2 hover:bg-darkbg disabled:opacity-50'
</script>

<div class="flex flex-col gap-2 rounded-md border border-darkborderc p-3" data-testid="manager-voices-prof-form" data-part="manager-voices-form">
    <label class="text-textcolor2" for="{uid}-name" data-part="manager-field-label">{text.name}</label>
    <input id="{uid}-name" bind:this={nameInput} class={fieldClass} type="text" maxlength="80" bind:value={label} data-testid="manager-voices-prof-name" data-part="manager-field" />

    <label class="mt-2 text-textcolor2" for="{uid}-connection" data-part="manager-field-label">{text.profileConnection}</label>
    <select id="{uid}-connection" bind:this={connectionSelect} class={fieldClass} bind:value={connectionId} data-testid="manager-voices-prof-connection" data-part="manager-field">
        {#each usable as entry (entry.id)}
            <option value={entry.id}>{entry.label}</option>
        {/each}
    </select>

    <label class="mt-2 text-textcolor2" for="{uid}-voice" data-part="manager-field-label">{kind === 'server' ? text.profileVoiceManual : text.profileVoice}</label>
    {#if kind === 'device'}
        <select id="{uid}-voice" class={fieldClass} bind:value={voice} aria-describedby={deviceVoices !== null && deviceVoices.length === 0 ? `${uid}-voice-none` : undefined} data-testid="manager-voices-prof-voice" data-part="manager-field">
            <option value="">{text.profileVoiceDefault}</option>
            {#each deviceGroups as group (group.language ?? '')}
                {#if group.language === null}
                    {#each group.voices as choice (choice.id)}
                        <option value={choice.id}>{choice.online ? text.deviceVoiceOnline(choice.label) : choice.label}</option>
                    {/each}
                {:else}
                    <optgroup label={languageName(group.language)}>
                        {#each group.voices as choice (choice.id)}
                            <option value={choice.id}>{choice.online ? text.deviceVoiceOnline(text.deviceVoiceOption(choice.label, group.language)) : text.deviceVoiceOption(choice.label, group.language)}</option>
                        {/each}
                    </optgroup>
                {/if}
            {/each}
            {#if voice !== '' && (deviceVoices === null || !deviceVoices.some((choice) => choice.id === voice))}
                <option value={voice}>{deviceVoices === null ? voice : text.deviceVoiceMissing(voice)}</option>
            {/if}
        </select>
        {#if deviceVoices !== null && deviceVoices.length === 0}
            <p id="{uid}-voice-none" class="text-sm text-textcolor2" data-testid="manager-voices-prof-voice-none">{text.deviceVoicesNone}</p>
        {/if}
        {#if onlineOffered}
            <label class="flex min-h-11 cursor-pointer items-center gap-2 text-textcolor2">
                <input type="checkbox" class="risu-focus-ring h-4 w-4" checked={onlineAllowed} disabled={busy} onchange={toggleOnline} data-testid="manager-voices-prof-online" />
                <span>{text.onlineVoices}</span>
            </label>
        {/if}
    {:else}
        <input id="{uid}-voice" class={fieldClass} type="text" maxlength="200" bind:value={voice} aria-describedby={kind === 'server' ? undefined : `${uid}-voice-help`} data-testid="manager-voices-prof-voice" data-part="manager-field" />
        {#if kind !== 'server'}
            <p id="{uid}-voice-help" class="text-sm text-textcolor2">{text.profileVoiceDefault}</p>
        {/if}
    {/if}

    {#if kind === 'device'}
        <label class="mt-2 text-textcolor2" for="{uid}-language" data-part="manager-field-label">{text.language}</label>
        <input id="{uid}-language" class={fieldClass} type="text" maxlength="35" bind:value={languageTag} aria-describedby="{uid}-language-help" data-testid="manager-voices-prof-language" data-part="manager-field" />
        <p id="{uid}-language-help" class="text-sm text-textcolor2">{text.languageHelp}</p>
    {/if}

    {#if error !== ''}
        <p class="rounded-md border border-draculared p-2 text-draculared" role="alert" data-testid="manager-voices-form-error" data-part="manager-alert">{error}</p>
    {/if}
    {#if shared !== null}
        <div class="flex flex-col gap-2 rounded-md border border-borderc bg-darkbg p-3" role="group" aria-label={text.changeForAll} data-testid="manager-voice-shared" data-part="manager-voice-shared">
            <p class="min-w-0 [overflow-wrap:anywhere]">{text.sharedNotice(nameList(others))}</p>
            <div class="flex flex-wrap justify-end gap-2">
                <button type="button" class={quietButtonClass} onclick={() => { shared = null }} data-testid="manager-voice-shared-cancel">{text.cancel}</button>
                {#if selfUses}
                    <button type="button" class={buttonClass} onclick={copyInstead} data-testid="manager-voice-shared-copy">{text.saveAsCopy}</button>
                {/if}
                <button type="button" class={buttonClass} onclick={changeForAll} data-testid="manager-voice-shared-all">{text.changeForAll}</button>
            </div>
        </div>
    {/if}
    {#if pending !== null}
        <ManagerVoiceConfirm lines={pending.lines} {busy} oncontinue={continueSave} oncancel={cancelConfirm} />
    {/if}
    <div class="flex flex-wrap justify-end gap-2">
        <button type="button" class={quietButtonClass} onclick={onclose} data-testid="manager-voices-prof-cancel">{text.cancel}</button>
        <button type="button" class={buttonClass} disabled={busy} onclick={save} data-testid="manager-voices-prof-save">{text.save}</button>
    </div>
</div>
