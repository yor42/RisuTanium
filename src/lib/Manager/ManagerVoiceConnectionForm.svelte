<script lang="ts">
    import { untrack } from 'svelte'
    import { v4 as uuidv4 } from 'uuid'
    import { language } from 'src/lang'
    import { confirmLines, connectionEditConfirms, storedSettings, type VoiceApi } from 'src/ts/manager/voiceEdits'
    import { isNodeServer, isTauri } from 'src/ts/platform'
    import type { ConnectionEntry, ConnectionPatch, VoiceStoreSnapshot, VoiceWriteResult } from 'src/ts/process/utility/speech/voiceUiEntry'
    import ManagerVoiceConfirm from './ManagerVoiceConfirm.svelte'

    interface Props {
        api: VoiceApi
        snapshot: VoiceStoreSnapshot
        /** The connection being edited, or null for a new one. */
        connection: ConnectionEntry | null
        /** Closes the form without saving. */
        onclose: () => void
        /** The writer's answer; the dialog shows a refusal and closes the form on success. */
        onsaved: (result: VoiceWriteResult) => void
    }

    let { api, snapshot, connection, onclose, onsaved }: Props = $props()

    const uid = $props.id()
    const text = $derived(language.utility.voice)
    // Only a page served by the Node server can send through it; elsewhere the stored route is neither shown nor written.
    const nodePage = isNodeServer && !isTauri
    const initial = untrack(() => ({
        // A new speech server, and a device connection turned into one, start with the server.
        route: connection === null || connection.kind !== 'server'
            ? 'server' as const
            : api.connectionRoute(storedSettings(snapshot, 'connections', connection.id)),
        kind: connection === null ? 'device' : connection.kind === 'server' ? 'server' : 'device',
        label: connection === null || connection.label === connection.id ? '' : connection.label,
        url: connection?.server?.baseUrl ?? '',
        model: connection?.server?.model ?? 'tts-1',
        format: connection?.server?.format ?? 'mp3',
        allowPrivate: connection?.server?.allowPrivate ?? false,
    }))

    let kind = $state<'device' | 'server'>(initial.kind === 'server' ? 'server' : 'device')
    let label = $state(initial.label)
    let url = $state(initial.url)
    let model = $state(initial.model)
    let format = $state<string>(initial.format)
    let allowPrivate = $state(initial.allowPrivate)
    let route = $state<'server' | 'browser'>(initial.route)
    let error = $state('')
    let busy = $state(false)
    let pending = $state.raw<{ lines: string[], patch: ConnectionPatch } | null>(null)
    let urlInput = $state<HTMLInputElement>()
    let nameInput = $state<HTMLInputElement>()

    function originOf(address: string | undefined): string | null {
        if (address === undefined) return null
        try {
            return new URL(address.trim()).origin
        } catch {
            return null
        }
    }

    /** Closes an open confirm; true when there was one. The dialog's Escape asks this before it closes the form. */
    export function dismissConfirm(): boolean {
        if (pending === null) return false
        cancelConfirm()
        return true
    }

    function cancelConfirm(): void {
        pending = null
        ;(kind === 'server' ? urlInput : nameInput)?.focus()
    }

    async function commit(patch: ConnectionPatch): Promise<void> {
        busy = true
        try {
            onsaved(await api.upsertConnection(connection === null ? uuidv4() : connection.id, patch))
        } finally {
            busy = false
        }
    }

    async function save(): Promise<void> {
        if (busy) return
        error = ''
        pending = null
        const previous = connection === null ? undefined : storedSettings(snapshot, 'connections', connection.id)
        let patch: ConnectionPatch
        const adapter = kind === 'server' ? api.SPEECH_SERVER_ADAPTER : api.DEVICE_SPEECH_ADAPTER
        const changedKind = connection !== null && connection.adapter !== adapter
        // The patch names the route only when it is being decided here; otherwise the stored value, known or not, is kept.
        const routeChanged = kind === 'server' && route !== initial.route
        const routePatch: Record<string, string | null> = nodePage && (connection === null || changedKind || routeChanged)
            ? { route: kind === 'server' && route === 'server' ? 'server' : null }
            : {}
        if (kind === 'server') {
            const address = url.trim()
            const origin = originOf(address)
            if (origin === null || !/^https?:\/\//i.test(address)) {
                error = text.invalidAddress
                urlInput?.focus()
                return
            }
            if (model.trim() === '') {
                error = text.writeFailed
                return
            }
            patch = {
                adapter,
                label: label.trim() === '' ? null : label.trim(),
                settings: api.mergeSettings(previous, { baseUrl: address, model: model.trim(), format, allowPrivate, ...routePatch }),
            }
        } else {
            patch = {
                adapter,
                label: label.trim() === '' ? null : label.trim(),
                settings: api.mergeSettings(previous, { baseUrl: null, model: null, format: null, allowPrivate: null, ...routePatch }),
            }
        }
        // Only a change of kind, address or route can move speech somewhere else; other edits write at once.
        const moved = connection !== null && (changedKind || (nodePage && routeChanged)
            || originOf(connection.server?.baseUrl) !== (kind === 'server' ? originOf(url) : null))
        if (connection !== null && moved) {
            const confirms = connectionEditConfirms(api, snapshot, connection.id, { ...patch }, { inApp: isTauri, nodePage: isNodeServer })
            if (confirms.length > 0) {
                pending = { lines: confirmLines(confirms, 'adapter'), patch }
                return
            }
        }
        await commit(patch)
    }

    async function continueSave(): Promise<void> {
        const held = pending
        pending = null
        if (held !== null) await commit(held.patch)
    }

    const fieldClass = 'w-full rounded-md border border-darkborderc bg-transparent px-4 py-2 min-h-11 text-textcolor focus:border-borderc focus:outline-hidden risu-focus-ring'
    const buttonClass = 'risu-focus-ring min-h-11 rounded-md border border-darkborderc bg-darkbutton px-4 py-2 text-textcolor hover:bg-selected disabled:opacity-50'
    const quietButtonClass = 'risu-focus-ring min-h-11 rounded-md border border-darkborderc bg-transparent px-4 py-2 text-textcolor2 hover:bg-darkbg disabled:opacity-50'
</script>

<div class="flex flex-col gap-2 rounded-md border border-darkborderc p-3" data-testid="manager-voices-conn-form" data-part="manager-voices-form">
    <label class="text-textcolor2" for="{uid}-name" data-part="manager-field-label">{text.name}</label>
    <input id="{uid}-name" bind:this={nameInput} class={fieldClass} type="text" maxlength="80" bind:value={label} data-testid="manager-voices-conn-name" data-part="manager-field" />

    <label class="mt-2 text-textcolor2" for="{uid}-kind" data-part="manager-field-label">{text.kindLabel}</label>
    <select id="{uid}-kind" class={fieldClass} bind:value={kind} data-testid="manager-voices-conn-kind" data-part="manager-field">
        <option value="device">{text.kindDevice}</option>
        <option value="server">{text.kindServer}</option>
    </select>

    {#if kind === 'server'}
        <label class="mt-2 text-textcolor2" for="{uid}-url" data-part="manager-field-label">{text.serverAddress}</label>
        <input id="{uid}-url" bind:this={urlInput} class={fieldClass} type="url" bind:value={url} aria-describedby="{uid}-url-help" data-testid="manager-voices-conn-url" data-part="manager-field" />
        <p id="{uid}-url-help" class="text-sm text-textcolor2 [overflow-wrap:anywhere]">{text.serverAddressHelp}</p>

        {#if nodePage}
            <label class="mt-2 text-textcolor2" for="{uid}-route" data-part="manager-field-label">{text.routeLabel}</label>
            <select id="{uid}-route" class={fieldClass} bind:value={route} aria-describedby="{uid}-route-help" data-testid="manager-voices-conn-route" data-part="manager-field">
                <option value="server">{text.routeServer}</option>
                <option value="browser">{text.routeBrowser}</option>
            </select>
            <p id="{uid}-route-help" class="text-sm text-textcolor2 [overflow-wrap:anywhere]" data-testid="manager-voices-conn-route-help">{route === 'server' ? text.loopbackServer : text.loopbackBrowser}</p>
        {/if}

        <label class="mt-2 text-textcolor2" for="{uid}-model" data-part="manager-field-label">{text.model}</label>
        <input id="{uid}-model" class={fieldClass} type="text" bind:value={model} data-testid="manager-voices-conn-model" data-part="manager-field" />

        <label class="mt-2 text-textcolor2" for="{uid}-format" data-part="manager-field-label">{text.format}</label>
        <select id="{uid}-format" class={fieldClass} bind:value={format} data-testid="manager-voices-conn-format" data-part="manager-field">
            {#each api.CLIP_FORMATS as option (option)}
                <option value={option}>{option}</option>
            {/each}
        </select>

        <button
            type="button"
            role="switch"
            class="risu-focus-ring mt-2 flex min-h-11 w-full items-center justify-between gap-3 rounded-md border px-3 py-2 text-start text-textcolor {allowPrivate ? 'border-borderc bg-selected/30' : 'border-darkborderc bg-darkbg'}"
            aria-checked={allowPrivate}
            aria-describedby="{uid}-private-help"
            data-testid="manager-voices-conn-allow-private"
            data-part="manager-switch"
            onclick={() => { allowPrivate = !allowPrivate }}
        >
            <span class="min-w-0 [overflow-wrap:anywhere]">{text.allowPrivate}</span>
            <span class="flex h-6 w-10 shrink-0 items-center rounded-full border border-borderc px-0.5 {allowPrivate ? 'justify-end bg-selected' : ''}" aria-hidden="true" data-part="manager-switch-track">
                <span class="h-5 w-5 rounded-full bg-textcolor" data-part="manager-switch-thumb"></span>
            </span>
        </button>
        <p id="{uid}-private-help" class="text-sm text-textcolor2 [overflow-wrap:anywhere]">{nodePage && route === 'server' ? text.allowPrivateHelpServer : text.allowPrivateHelp} {text.allowPrivateLiteral}</p>
    {/if}

    {#if error !== ''}
        <p class="rounded-md border border-draculared p-2 text-draculared" role="alert" data-testid="manager-voices-form-error" data-part="manager-alert">{error}</p>
    {/if}
    {#if pending !== null}
        <ManagerVoiceConfirm lines={pending.lines} {busy} oncontinue={continueSave} oncancel={cancelConfirm} />
    {/if}
    <div class="flex flex-wrap justify-end gap-2">
        <button type="button" class={quietButtonClass} onclick={onclose} data-testid="manager-voices-conn-cancel">{text.cancel}</button>
        <button type="button" class={buttonClass} disabled={busy} onclick={save} data-testid="manager-voices-conn-save">{text.save}</button>
    </div>
</div>
