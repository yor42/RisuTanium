<script lang="ts">
    import { language } from 'src/lang'
    import type { AssistantNav } from 'src/ts/manager/assistantNav.svelte'
    import {
        confirmLines, isRefused, nameList, refusalKey, routeConfirm, saveAsCopy, storedSettings, type VoiceApi,
    } from 'src/ts/manager/voiceEdits'
    import { isNodeServer, isTauri } from 'src/ts/platform'
    import type {
        BindingPatch, ManualReading, ProfilePatch, ReadAloudEnv, ReadingSource, VoiceStoreSnapshot, VoiceWriteResult,
    } from 'src/ts/process/utility/speech/voiceUiEntry'
    import type { AssistantLookup } from 'src/ts/process/utility/speech/voiceTypes'
    import type { VoiceChoice } from 'src/ts/process/utility/speech/types'
    import type { FailureKey } from 'src/ts/process/utility/speech/voiceView'
    import BrowserVoicePicker, { choiceValue } from '../Utility/BrowserVoicePicker.svelte'
    import ManagerVoiceConfirm from './ManagerVoiceConfirm.svelte'

    interface Props {
        nav: AssistantNav
        id: string
    }

    let { nav, id }: Props = $props()

    const uid = $props.id()
    const text = $derived(language.utility.voice)
    // The speech runtime loads on first mount, so nothing of it is in the page until a Voice section is shown.
    let api = $state.raw<VoiceApi | null>(null)
    // The engine's working copy, reassigned (never mutated) on every voice event.
    let snapshot = $state.raw<VoiceStoreSnapshot | null>(null)
    const view = $derived(api !== null && snapshot !== null ? api.sectionView(snapshot, id) : null)
    const dialog = $derived(api !== null && snapshot !== null ? api.dialogView(snapshot) : null)
    const notice = $derived(api !== null && snapshot !== null ? api.storeNotice(snapshot.status, isNodeServer) : null)

    interface PickConfirm {
        lines: string[]
        run: () => Promise<void>
    }
    interface StagedEdit {
        profileId: string
        patch: ProfilePatch
        restore: () => void
    }
    let pickConfirm = $state.raw<PickConfirm | null>(null)
    let staged = $state.raw<StagedEdit | null>(null)
    let alertText = $state('')
    let writing = $state(false)

    let heading = $state<HTMLElement>()
    let voiceSelect = $state<HTMLSelectElement>()
    let languageInput = $state<HTMLInputElement>()
    let rateInput = $state<HTMLInputElement>()

    let testText = $state(language.utility.voice.testSample)
    let testPhase = $state<'idle' | 'starting' | 'playing'>('idle')
    let testNotice = $state('')
    // The button beside the Test voice notice: the device's speech settings, only for a failure they can fix and a host that can open them.
    let testAction = $state<'tts-settings' | null>(null)
    let testReading: ManualReading | null = null
    let testSource: ReadingSource | null = null
    // Set when the section is torn down, so a Test voice still preparing never starts speech afterwards.
    let gone = false

    // Preview resolves a profile, not an assistant, so the lookup is never asked.
    const NO_LOOKUP: AssistantLookup = { find: () => 'unknown' }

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
            unsubscribe = loaded.subscribeVoiceEvents((event) => {
                snapshot = loaded.getVoiceSnapshot()
                if (testReading !== null && testSource !== null && loaded.readingShouldStop(event, testSource)) loaded.stopManualReading(testReading)
            })
        })()
        return () => {
            alive = false
            gone = true
            unsubscribe?.()
            if (api !== null && testReading !== null) api.stopManualReading(testReading)
        }
    })

    // A repair button of Utility opens this section with its heading focused, once.
    $effect(() => {
        if (nav.voiceFocus && heading !== undefined) {
            nav.voiceFocus = false
            heading.focus()
            heading.scrollIntoView?.()
        }
    })

    function settle(result: VoiceWriteResult): boolean {
        if (api !== null) snapshot = api.getVoiceSnapshot()
        if (isRefused(result)) {
            alertText = text[refusalKey(result.reason)]
            return false
        }
        alertText = ''
        return true
    }

    const selectValue = $derived.by(() => {
        if (view === null) return 'unset'
        if (view.selection === 'profile') return `profile:${view.profileId}`
        return view.selection
    })

    function placeOf(entry: { kind: 'device' | 'server' | 'unknown' | null, connectionId: string | null }): string {
        if (entry.kind === 'device') return text.placeDevice
        const connection = dialog?.connections.find((candidate) => candidate.id === entry.connectionId)
        if (connection?.server === null || connection === undefined) return '?'
        try {
            return new URL(connection.server.baseUrl).origin
        } catch {
            return '?'
        }
    }

    const profileOptions = $derived(dialog === null ? [] : dialog.profiles
        .filter((entry) => entry.kind === 'device' || entry.kind === 'server')
        .map((entry) => ({ value: `profile:${entry.id}`, label: text.voiceOption(entry.label, placeOf(entry)) })))
    const defaultLabel = $derived.by(() => {
        const current = dialog?.profiles.find((entry) => entry.id === dialog.defaultProfileId)
        return current === undefined ? text.voiceDeviceDefaultUnset : text.voiceDeviceDefault(current.label)
    })
    const knownValue = $derived(profileOptions.some((option) => option.value === selectValue))
    const routeBroken = $derived(view !== null && (view.selection === 'missing' || view.broken))

    function restoreSelect(): void {
        if (voiceSelect !== undefined) voiceSelect.value = selectValue
    }

    // The device voice this assistant speaks with, where this browser may pick another one for it (a Node page only).
    const sharedVoice = $derived.by(() => {
        if (!isNodeServer || isTauri || view === null || view.profileId === null || dialog === null) return null
        const profile = dialog.profiles.find((entry) => entry.id === view.profileId)
        return profile?.kind === 'device' ? profile.voice : null
    })
    // The device's voices, listed for the voice above; null until the list has answered.
    let deviceVoices = $state.raw<VoiceChoice[] | null>(null)
    let browserPick = $state.raw<{ voice: string, value: string, saved: string, unsaved: boolean } | null>(null)
    const browserMissing = $derived(browserPick !== null && browserPick.voice === sharedVoice && deviceVoices !== null
        && !deviceVoices.some((choice) => choice.id === sharedVoice))

    $effect(() => {
        const voice = sharedVoice
        const loaded = api
        if (voice === null || loaded === null) return
        const stored = choiceValue(loaded.browserVoiceFor(voice))
        browserPick = { voice, value: stored, saved: stored, unsaved: loaded.browserVoiceUnsaved(voice) }
        let alive = true
        const controller = new AbortController()
        deviceVoices = null
        loaded.listDeviceVoices(controller.signal, { inApp: isTauri, nodePage: isNodeServer }).then(
            (list) => { if (alive) deviceVoices = list },
            () => { if (alive) deviceVoices = [] },
        )
        return () => {
            alive = false
            controller.abort()
        }
    })

    async function writeBinding(patch: BindingPatch): Promise<boolean> {
        if (api === null || writing) return false
        writing = true
        try {
            const ok = settle(await api.setBinding(id, patch))
            if (!ok) restoreSelect()
            return ok
        } finally {
            writing = false
        }
    }

    async function pick(event: Event & { currentTarget: HTMLSelectElement }): Promise<void> {
        const value = event.currentTarget.value
        if (api === null || snapshot === null || view === null) return
        dropStaged()
        pickConfirm = null
        if (value === 'off') {
            await writeBinding({ selection: 'off', profileId: null })
            return
        }
        let target: string | null
        let patch: BindingPatch
        if (value === 'device-default') {
            target = api.dialogView(snapshot).defaultProfileId
            patch = { selection: 'device-default', profileId: null }
        } else if (value.startsWith('profile:')) {
            target = value.slice('profile:'.length)
            patch = { selection: 'profile', profileId: target }
        } else {
            restoreSelect()
            return
        }
        const confirm = routeConfirm(api, snapshot, view.profileId, target, { inApp: isTauri, nodePage: isNodeServer })
        if (confirm === null) {
            await writeBinding(patch)
            return
        }
        pickConfirm = { lines: confirmLines([confirm], 'route'), run: async () => { await writeBinding(patch) } }
    }

    function cancelPick(): void {
        pickConfirm = null
        restoreSelect()
        voiceSelect?.focus()
    }

    async function continuePick(): Promise<void> {
        const held = pickConfirm
        pickConfirm = null
        if (held !== null) await held.run()
    }

    async function setLevel(field: 'mode' | 'quickChat', event: Event & { currentTarget: HTMLSelectElement }): Promise<void> {
        const level = event.currentTarget.value
        if (level !== 'off' && level !== 'manual' && level !== 'after-reply' && level !== 'streaming') return
        await writeBinding(field === 'mode' ? { mode: level } : { quickChat: level })
    }

    /** A staged edit that is dropped without a write puts its input back to the stored value. */
    function dropStaged(): void {
        const held = staged
        staged = null
        held?.restore()
    }

    async function writeProfile(profileId: string, patch: ProfilePatch, restore: () => void): Promise<void> {
        if (api === null || writing) {
            restore()
            return
        }
        writing = true
        try {
            if (!settle(await api.upsertProfile(profileId, patch))) restore()
        } finally {
            writing = false
        }
    }

    /** A language or rate edit: another assistant's voice changes with it, so it waits for the user's choice. */
    async function requestEdit(patch: ProfilePatch, restore: () => void, shown: () => void = () => {}): Promise<void> {
        if (view === null || view.profileId === null) {
            restore()
            return
        }
        if (pickConfirm !== null) {
            pickConfirm = null
            restoreSelect()
        }
        dropStaged()
        shown()
        if (view.sharedWith.length > 0) {
            staged = { profileId: view.profileId, patch, restore }
            return
        }
        await writeProfile(view.profileId, patch, restore)
    }

    function editLanguage(event: Event & { currentTarget: HTMLInputElement }): Promise<void> {
        const value = event.currentTarget.value.trim()
        const restore = () => { if (languageInput !== undefined) languageInput.value = view?.language ?? '' }
        if (value === (view?.language ?? '')) return Promise.resolve()
        return requestEdit({ language: value === '' ? null : value }, restore, () => { if (languageInput !== undefined) languageInput.value = value })
    }

    function rateEdit(rate: number | null): ProfilePatch | null {
        if (api === null || snapshot === null || view === null || view.profileId === null) return null
        return { settings: api.mergeSettings(storedSettings(snapshot, 'profiles', view.profileId), { rate }) }
    }

    function editRate(event: Event & { currentTarget: HTMLInputElement }): Promise<void> {
        const rate = Math.round(Number(event.currentTarget.value) * 10) / 10
        const patch = rateEdit(Number.isFinite(rate) ? rate : null)
        if (patch === null) return Promise.resolve()
        return requestEdit(
            patch,
            () => { if (rateInput !== undefined) rateInput.value = String(view?.rate ?? 1) },
            () => { if (rateInput !== undefined) rateInput.value = String(rate) },
        )
    }

    function resetRate(): Promise<void> {
        const patch = rateEdit(null)
        if (patch === null) return Promise.resolve()
        return requestEdit(patch, () => {})
    }

    function cancelStaged(): void {
        staged?.restore()
        staged = null
    }

    async function changeForAll(): Promise<void> {
        const held = staged
        staged = null
        if (held !== null) await writeProfile(held.profileId, held.patch, held.restore)
    }

    async function copyInstead(): Promise<void> {
        const held = staged
        if (held === null || api === null || dialog === null || writing) return
        staged = null
        writing = true
        try {
            const label = dialog.profiles.find((entry) => entry.id === held.profileId)?.label ?? held.profileId
            const result = await saveAsCopy(api, { profileId: held.profileId, editingAssistantId: id, edit: held.patch, label })
            snapshot = api.getVoiceSnapshot()
            if (result.ok === false) {
                alertText = text[refusalKey(result.reason)]
                held.restore()
            } else {
                alertText = ''
            }
        } finally {
            writing = false
        }
    }

    function previewEnv(loaded: VoiceApi): ReadAloudEnv {
        return {
            inApp: isTauri,
            nodePage: isNodeServer,
            refresh: loaded.refreshVoiceSnapshot,
            snapshot: loaded.getVoiceSnapshot,
            lookup: NO_LOOKUP,
            currentContext: () => ({ conversationId: null, assistantId: null, mode: 'preview' }),
        }
    }

    function finishTest(reading: ManualReading, failedKey: FailureKey | null, loaded: VoiceApi): void {
        if (testReading !== reading) return
        testReading = null
        testSource = null
        testPhase = 'idle'
        if (failedKey !== null) {
            testNotice = text[failedKey]
            testAction = failedKey === 'failLanguageData' && loaded.canOpenSpeechSettings() ? 'tts-settings' : null
        }
    }

    async function pickStyle(event: Event & { currentTarget: HTMLSelectElement }): Promise<void> {
        const select = event.currentTarget
        if (api === null) return
        const style = api.styleChoiceOf(select.value)
        if (!await writeBinding({ style })) select.value = view?.style ?? ''
    }

    async function editStyleText(event: Event & { currentTarget: HTMLInputElement }): Promise<void> {
        const input = event.currentTarget
        const value = input.value
        if (value === (view?.styleText ?? '')) return
        if (!await writeBinding({ styleText: value === '' ? null : value })) input.value = view?.styleText ?? ''
    }

    async function toggleMotion(event: Event & { currentTarget: HTMLInputElement }): Promise<void> {
        const box = event.currentTarget
        if (!await writeBinding({ speakingMotion: box.checked ? null : false })) box.checked = view?.speakingMotion ?? true
    }

    function openTtsSettings(): void {
        if (api !== null) void api.openSpeechSettings()
    }

    async function play(): Promise<void> {
        const loaded = api
        if (loaded === null || view === null || view.profileId === null || testPhase !== 'idle') return
        testNotice = ''
        testAction = null
        testPhase = 'starting'
        const result = await loaded.previewVoice({ profileId: view.profileId, text: testText, assistantId: id }, previewEnv(loaded))
        if (gone) {
            if (result.kind === 'reading') loaded.stopManualReading(result.reading)
            return
        }
        if (result.kind === 'reading') {
            const reading = result.reading
            testReading = reading
            testSource = result.source
            testPhase = 'playing'
            void reading.ended.then((end) => finishTest(reading, end.kind === 'failed' ? loaded.failureCopy(end.failure) : null, loaded))
            return
        }
        testPhase = 'idle'
        if (result.kind === 'missing') testNotice = text.silentRepair
        else if (result.kind === 'unusable') testNotice = text[loaded.unusableCopy(result.reason).key]
        else if (result.kind === 'unavailable') testNotice = text.failNoDeviceSpeech
    }

    function stopTest(): void {
        if (api !== null && testReading !== null) api.stopManualReading(testReading)
    }

    function openDialog(): void {
        nav.dialog = { kind: 'voices', from: id }
    }

    const fieldClass = 'w-full rounded-md border border-darkborderc bg-transparent px-4 py-2 min-h-11 text-textcolor focus:border-borderc focus:outline-hidden risu-focus-ring'
    const buttonClass = 'risu-focus-ring min-h-11 rounded-md border border-darkborderc bg-darkbutton px-4 py-2 text-textcolor hover:bg-selected disabled:opacity-50'
    const quietButtonClass = 'risu-focus-ring min-h-11 rounded-md border border-darkborderc bg-transparent px-4 py-2 text-textcolor2 hover:bg-darkbg disabled:opacity-50'
</script>

<div class="flex flex-col gap-2 border-t border-darkborderc pt-4" data-testid="manager-voice" data-part="manager-voice">
    <h3 bind:this={heading} tabindex="-1" class="text-xl font-bold [overflow-wrap:anywhere]" data-testid="manager-voice-heading">{text.sectionTitle}</h3>
    {#if view === null || dialog === null || notice === null}
        <p class="text-sm text-textcolor2" data-testid="manager-voice-loading">{text.loading}</p>
    {:else}
        <p class="text-sm text-textcolor2 [overflow-wrap:anywhere]" data-testid="manager-voice-status" data-part="manager-voice-status">
            {text[notice.place]}
            {#if notice.status !== null}
                <span class="block">{text[notice.status]}</span>
            {/if}
        </p>

        <label class="mt-2 text-textcolor2" for="{uid}-voice" data-part="manager-field-label">{text.voiceLabel}</label>
        <select id="{uid}-voice" bind:this={voiceSelect} class={fieldClass} value={selectValue} disabled={writing} onchange={pick} data-testid="manager-voice-select" data-part="manager-field">
            {#if view.selection === 'unset' || view.selection === 'missing'}
                <option value={view.selection} disabled>{text.voiceNotSet}</option>
            {/if}
            <option value="off">{text.voiceOff}</option>
            <option value="device-default">{defaultLabel}</option>
            {#each profileOptions as option (option.value)}
                <option value={option.value}>{option.label}</option>
            {/each}
            {#if view.selection === 'profile' && !knownValue}
                <option value={selectValue} disabled>{text.voiceNotSet}</option>
            {/if}
        </select>
        {#if routeBroken}
            <p class="rounded-md border border-draculared p-2 text-draculared" role="alert" data-testid="manager-voice-missing" data-part="manager-alert">{text.voiceMissing}</p>
        {/if}
        {#if pickConfirm !== null}
            <ManagerVoiceConfirm lines={pickConfirm.lines} oncontinue={continuePick} oncancel={cancelPick} />
        {/if}

        {#if browserMissing && browserPick !== null}
            {@const held = browserPick}
            <div class="mt-2 flex flex-col gap-2" data-testid="manager-voice-browser">
                <p id="{uid}-voice-not-here" class="text-sm text-textcolor2 [overflow-wrap:anywhere]">{held.saved === '' ? text.failVoiceNotHere : text.deviceVoiceMissing(held.voice)}</p>
                {#key held.voice}
                    <BrowserVoicePicker
                        voiceId={held.voice}
                        value={held.value}
                        saved={held.saved}
                        labelled
                        describedBy="{uid}-voice-not-here"
                        fieldPart="manager-field"
                        labelPart="manager-field-label"
                        onpick={(value) => { browserPick = { ...held, value } }}
                        onused={(value, stored) => { browserPick = { voice: held.voice, value, saved: value, unsaved: !stored } }}
                    />
                {/key}
                {#if held.unsaved}
                    <p class="text-sm text-textcolor2 [overflow-wrap:anywhere]" role="status" data-testid="manager-voice-browser-unsaved">{text.statusSessionOnly}</p>
                {/if}
            </div>
        {/if}

        <label class="mt-2 text-textcolor2" for="{uid}-mode" data-part="manager-field-label">{text.readReplies}</label>
        <select id="{uid}-mode" class={fieldClass} value={view.readReplies} disabled={writing} onchange={(event) => setLevel('mode', event)} aria-describedby={view.readReplies === 'streaming' ? `${uid}-mode-help` : undefined} data-testid="manager-voice-mode" data-part="manager-field">
            <option value="off">{text.levelOff}</option>
            <option value="manual">{text.levelManual}</option>
            <option value="after-reply">{text.levelAfterReply}</option>
            <option value="streaming">{text.levelStreaming}</option>
        </select>
        {#if view.readReplies === 'streaming'}
            <p id="{uid}-mode-help" class="text-sm text-textcolor2">{text.levelStreamingHelp}</p>
        {/if}

        <label class="mt-2 text-textcolor2" for="{uid}-quick" data-part="manager-field-label">{text.quickChat}</label>
        <select id="{uid}-quick" class={fieldClass} value={view.quickChat} disabled={writing} onchange={(event) => setLevel('quickChat', event)} aria-describedby={view.quickChatAboveReplies ? `${uid}-quick-help ${uid}-quick-above` : `${uid}-quick-help`} data-testid="manager-voice-quickchat" data-part="manager-field">
            <option value="off">{text.levelOff}</option>
            <option value="manual">{text.levelManual}</option>
            <option value="after-reply">{text.levelAfterReply}</option>
            <option value="streaming">{text.levelStreaming}</option>
        </select>
        <p id="{uid}-quick-help" class="text-sm text-textcolor2">{text.quickChatHelp}</p>
        {#if view.quickChatAboveReplies}
            <p id="{uid}-quick-above" class="text-sm text-textcolor2">{text.quickChatAboveReplies}</p>
        {/if}

        {#if view.showLanguage}
            <label class="mt-2 text-textcolor2" for="{uid}-language" data-part="manager-field-label">{text.language}</label>
            <input id="{uid}-language" bind:this={languageInput} class={fieldClass} type="text" maxlength="35" value={view.language ?? ''} disabled={writing} onchange={editLanguage} aria-describedby="{uid}-language-help" data-testid="manager-voice-language" data-part="manager-field" />
            <p id="{uid}-language-help" class="text-sm text-textcolor2">{text.languageHelp}</p>
        {/if}

        {#if view.showRate}
            <label class="mt-2 text-textcolor2" for="{uid}-rate" data-part="manager-field-label">{text.rate}</label>
            <div class="flex flex-wrap items-center gap-2">
                <input id="{uid}-rate" bind:this={rateInput} class="risu-focus-ring min-h-11 min-w-0 grow accent-selected" type="range" min="0.5" max="2" step="0.1" value={view.rate ?? 1} disabled={writing} onchange={editRate} data-testid="manager-voice-rate" data-part="manager-field" />
                <span class="text-textcolor2" aria-hidden="true">{view.rate ?? 1}</span>
                {#if view.rate !== null}
                    <button type="button" class={quietButtonClass} disabled={writing} onclick={resetRate} data-testid="manager-voice-rate-reset">{text.rateReset}</button>
                {/if}
            </div>
        {/if}

        {#if view.showStyle}
            <label class="mt-2 text-textcolor2" for="{uid}-style" data-part="manager-field-label">{text.styleLabel}</label>
            <select id="{uid}-style" class={fieldClass} value={view.style ?? ''} disabled={writing} onchange={pickStyle} data-testid="manager-voice-style" data-part="manager-field">
                <option value="">{text.styleNone}</option>
                <option value="calm">{text.styleCalm}</option>
                <option value="warm">{text.styleWarm}</option>
                <option value="lively">{text.styleLively}</option>
                <option value="serious">{text.styleSerious}</option>
                <option value="custom">{text.styleCustom}</option>
            </select>
            {#if view.style === 'custom'}
                <label class="mt-2 text-textcolor2" for="{uid}-style-text" data-part="manager-field-label">{text.styleTextLabel}</label>
                <input id="{uid}-style-text" class={fieldClass} type="text" maxlength="500" value={view.styleText} disabled={writing} onchange={editStyleText} data-testid="manager-voice-style-text" data-part="manager-field" />
            {/if}
        {/if}

        {#if view.showMotion}
            <label class="mt-2 flex min-h-11 cursor-pointer items-center gap-2 text-textcolor2">
                <input type="checkbox" class="risu-focus-ring h-4 w-4" checked={view.speakingMotion} disabled={writing} onchange={toggleMotion} data-testid="manager-voice-motion" />
                <span>{text.speakingMotion}</span>
            </label>
        {/if}

        {#if staged !== null}
            <div class="flex flex-col gap-2 rounded-md border border-borderc bg-darkbg p-3" role="group" aria-label={text.changeForAll} data-testid="manager-voice-shared" data-part="manager-voice-shared">
                <p class="min-w-0 [overflow-wrap:anywhere]">{text.sharedNotice(nameList(view.sharedWith))}</p>
                <div class="flex flex-wrap justify-end gap-2">
                    <button type="button" class={quietButtonClass} onclick={cancelStaged} data-testid="manager-voice-shared-cancel">{text.cancel}</button>
                    <button type="button" class={buttonClass} onclick={copyInstead} data-testid="manager-voice-shared-copy">{text.saveAsCopy}</button>
                    <button type="button" class={buttonClass} onclick={changeForAll} data-testid="manager-voice-shared-all">{text.changeForAll}</button>
                </div>
            </div>
        {/if}

        <div class="mt-2 flex flex-col gap-2" data-testid="manager-voice-test" data-part="manager-voice-test">
            <label class="text-textcolor2" for="{uid}-test" data-part="manager-field-label">{text.testTitle}</label>
            <input id="{uid}-test" class={fieldClass} type="text" bind:value={testText} data-testid="manager-voice-test-text" data-part="manager-field" />
            {#if view.profileId === null || routeBroken}
                <p class="text-sm text-textcolor2">{text.testNeedsVoice}</p>
            {/if}
            <div class="flex flex-wrap gap-2">
                <button type="button" class={buttonClass} disabled={view.profileId === null || routeBroken || testPhase !== 'idle'} onclick={play} data-testid="manager-voice-test-play">{text.testPlay}</button>
                <button type="button" class={quietButtonClass} disabled={testPhase !== 'playing'} onclick={stopTest} data-testid="manager-voice-test-stop">{text.testStop}</button>
            </div>
            {#if testNotice !== ''}
                <p class="min-w-0 text-sm text-textcolor2 [overflow-wrap:anywhere]" role="status" data-testid="manager-voice-test-notice">{testNotice}</p>
                {#if testAction !== null}
                    <div class="flex">
                        <button type="button" class={quietButtonClass} onclick={openTtsSettings} data-testid="manager-voice-test-action">{text.openSpeechSettings}</button>
                    </div>
                {/if}
            {/if}
        </div>

        {#if alertText !== ''}
            <p class="rounded-md border border-draculared p-2 text-draculared" role="alert" data-testid="manager-voice-alert" data-part="manager-alert">{alertText}</p>
        {/if}

        <div class="mt-2 flex">
            <button type="button" class={quietButtonClass} onclick={openDialog} data-testid="manager-voice-manage">{text.manageVoices}</button>
        </div>
    {/if}
</div>
