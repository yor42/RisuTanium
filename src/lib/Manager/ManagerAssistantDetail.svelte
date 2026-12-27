<script lang="ts">
    import { language } from 'src/lang'
    import { alertConfirm, alertNormal } from 'src/ts/alert'
    import { deleteFromManager } from 'src/ts/manager/assistantActions'
    import type { AssistantNav } from 'src/ts/manager/assistantNav.svelte'
    import { assistantImagePickText } from 'src/ts/manager/assistantImageText'
    import { clearImage, defaultImagePickDeps, imageSlotKey, runImagePick, type ImageSlot, type ImagePickOutcome } from 'src/ts/manager/assistantImagePick'
    import { assistantRefusalText } from 'src/ts/manager/assistantRefusalText'
    import { managerStartState, startFromManager, type ManagerStartMode } from 'src/ts/manager/managerStart'
    import { assistantLabel } from 'src/ts/process/utility/assistants/assistantLifecycle'
    import { findAssistant } from 'src/ts/process/utility/assistants/assistantModel'
    import { clearDefaultAssistant, precheckAssistantStateImage, renameAssistant, setAssistantEmotionMethod, setAssistantPreset, setAssistantPersona, setAssistantReadsAppData, setDefaultAssistant, type AssistantWrite } from 'src/ts/process/utility/assistants/assistantStore'
    import { isBuiltinIris } from 'src/ts/process/utility/assistants/builtinIris'
    import { shownModes } from 'src/ts/storage/homeModes'
    import { DBState } from 'src/ts/stores.svelte'
    import Button from '../UI/GUI/Button.svelte'
    import TextAreaInput from '../UI/GUI/TextAreaInput.svelte'
    import AssistantMemoryControls from '../Utility/memory/AssistantMemoryControls.svelte'
    import ToolApprovalChoice from '../Utility/ToolApprovalChoice.svelte'
    import ManagerAssistantFolders from './ManagerAssistantFolders.svelte'
    import ManagerAssistantIcon from './ManagerAssistantIcon.svelte'
    import ManagerAssistantNodeWorkspace from './ManagerAssistantNodeWorkspace.svelte'
    import ManagerAssistantReadGrants from './ManagerAssistantReadGrants.svelte'
    import ManagerAssistantStatusImages from './ManagerAssistantStatusImages.svelte'
    import ManagerAssistantVoice from './ManagerAssistantVoice.svelte'
    import ManagerStartupResume from './ManagerStartupResume.svelte'

    interface Props {
        nav: AssistantNav
        id: string
        /** Called after the assistant was deleted. */
        ondeleted: () => void
    }

    let { nav, id, ondeleted }: Props = $props()

    const uid = $props.id()
    const view = $derived(findAssistant(id))
    const presets = $derived(DBState.db.taskPresets ?? [])
    const presetResolves = $derived(view !== undefined && presets.some((preset) => preset.id === view.presetId))
    // The header's summary of the preset: the same text the list row shows.
    const presetSummary = $derived.by(() => {
        const preset = view === undefined ? undefined : presets.find((candidate) => candidate.id === view.presetId)
        return preset === undefined ? language.utility.manager.assistantChoosePresetRow : (preset.name || language.utility.editor.untitled)
    })
    const isDefault = $derived(DBState.db.defaultUtilityAssistantId === id)
    const builtin = $derived(isBuiltinIris(id))
    const busy = $derived(nav.deleting.has(id))
    let notice = $state('')
    // The refusal of the last image pick or remove and the slot it belongs under; the next pick or remove clears it.
    let imageNotice = $state<{ slot: string, text: string } | null>(null)
    // The slot key of the pick that is running. While set, every pick and remove is off.
    let picking = $state<string | null>(null)
    const imagesDisabled = $derived(busy || picking !== null)

    // An assistant that went away (deleted here, or by another page) leaves its detail for the list.
    $effect(() => {
        if (view === undefined) {
            nav.closeNotes()
            nav.view = 'list'
        }
    })

    const startModes = $derived.by(() => {
        const shown = shownModes({ visibleModes: DBState.db.visibleModes, hideUnusedModes: DBState.db.hideUnusedModes })
        const modes: ManagerStartMode[] = []
        for (const candidate of ['hybrid', 'utility'] as const) {
            if (shown.includes(candidate)) modes.push(candidate)
        }
        return modes
    })

    function report(write: AssistantWrite): void {
        notice = 'reason' in write ? assistantRefusalText(write.reason) : ''
    }

    function rename(event: Event & { currentTarget: HTMLInputElement }): void {
        report(renameAssistant(id, event.currentTarget.value))
    }

    function repoint(event: Event & { currentTarget: HTMLSelectElement }): void {
        const presetId = event.currentTarget.value
        if (presetId !== '') report(setAssistantPreset(id, presetId))
    }

    // The field's text, which follows the stored persona and which the field writes while the user types.
    let personaDraft = $derived(view?.persona ?? '')

    // Saved from the field's input callback, which every edit path reaches (typing, the final change, both popup editors);
    // the store keeps a blank text as no persona and refuses an unreadable stored value.
    function savePersona(): void {
        report(setAssistantPersona(id, personaDraft))
    }

    // Reset removes the own persona, so the built-in falls back to the shipped Iris persona.
    async function resetPersona(): Promise<void> {
        if (await alertConfirm(language.utility.manager.assistantPersonaResetConfirm)) {
            report(setAssistantPersona(id, ''))
        }
    }

    function toggleDefault(): void {
        if (isDefault) {
            clearDefaultAssistant()
            notice = ''
        }
        else {
            report(setDefaultAssistant(id))
        }
    }

    function toggleReadsAppData(): void {
        if (view !== undefined) {
            report(setAssistantReadsAppData(id, !view.readsAppData))
        }
    }

    // One start runs at a time: a second tap while the first still asks is dropped.
    let starting = false
    async function start(startMode: ManagerStartMode): Promise<void> {
        if (starting) return
        starting = true
        try {
            await startFromManager(startMode, { assistantId: id })
        } finally {
            starting = false
        }
    }

    async function remove(): Promise<void> {
        const outcome = await deleteFromManager(id, nav.deleting)
        if (outcome.deleted) {
            // The detail view closes with the delete, so a caveat of a successful delete is shown outside it.
            if (outcome.notice !== null) alertNormal(outcome.notice)
            ondeleted()
            return
        }
        notice = outcome.notice ?? ''
    }

    function settleImage(slot: ImageSlot, outcome: ImagePickOutcome): void {
        imageNotice = outcome.kind === 'refused' && outcome.text !== null ? { slot: imageSlotKey(slot), text: outcome.text } : null
    }

    async function pickImage(slot: ImageSlot): Promise<ImagePickOutcome> {
        if (imagesDisabled) return { kind: 'cancelled' }
        imageNotice = null
        const outcome = await runImagePick(slot, id, { ...defaultImagePickDeps, picking: (on) => { picking = on ? imageSlotKey(slot) : null } })
        settleImage(slot, outcome)
        return outcome
    }

    // A full list is said before the chooser opens.
    async function addEmotion(name: string): Promise<ImagePickOutcome> {
        const refusal = precheckAssistantStateImage(id, name)
        if (refusal !== null) return { kind: 'refused', text: assistantImagePickText(refusal) }
        return pickImage({ kind: 'state', name })
    }

    function removeImage(slot: ImageSlot): void {
        if (imagesDisabled) return
        settleImage(slot, clearImage(slot, id))
    }

    const fieldClass = 'w-full rounded-md border border-darkborderc bg-transparent px-4 py-2 min-h-11 text-textcolor focus:border-borderc focus:outline-hidden risu-focus-ring'
</script>

{#if view !== undefined}
    <div class="flex flex-col gap-4 text-textcolor" data-testid="manager-assistant-detail" data-part="manager-assistant-detail" data-assistant-id={id}>
        <!-- Identity header. The first child is the icon picker's seat: a 72 px tile with Remove under it. -->
        <div class="flex items-start gap-3" data-testid="manager-assistant-identity" data-part="manager-assistant-identity">
            <div class="flex w-20 shrink-0 flex-col items-center gap-1" data-testid="manager-assistant-avatar-slot" data-part="manager-assistant-avatar-slot">
                <ManagerAssistantIcon {view} disabled={imagesDisabled} busy={picking === 'icon'} onpick={() => pickImage({ kind: 'icon' })} onremove={() => removeImage({ kind: 'icon' })} />
            </div>
            <div class="flex min-w-0 grow flex-col gap-1">
                <h2 class="text-2xl font-bold leading-tight [overflow-wrap:anywhere]" data-testid="manager-assistant-title" data-part="manager-assistant-title">{assistantLabel(view)}</h2>
                <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span class="min-w-0 text-sm text-textcolor2 [overflow-wrap:anywhere]" data-part="manager-assistant-subtitle">{presetSummary}</span>
                    {#if builtin}
                        <span class="rounded-full border border-borderc px-2 text-xs text-textcolor" data-testid="manager-assistant-builtin-mark" data-part="manager-badge">{language.utility.manager.assistantBuiltinMark}</span>
                    {/if}
                    {#if isDefault}
                        <span class="rounded-full border border-borderc px-2 text-xs text-textcolor" data-part="manager-badge">{language.utility.manager.assistantDefaultMark}</span>
                    {/if}
                </div>
                {#if view.icon === null}
                    <p class="text-sm text-textcolor2" data-testid="manager-assistant-icon-unreadable" data-part="manager-assistant-icon-unreadable">{language.utility.manager.images.iconUnreadable}</p>
                {/if}
            </div>
        </div>
        {#if imageNotice !== null && imageNotice.slot === 'icon'}
            <p class="rounded-md border border-draculared p-2 text-draculared" role="alert" data-testid="manager-assistant-icon-notice" data-part="manager-alert">{imageNotice.text}</p>
        {/if}

        <div class="flex flex-col gap-2 border-t border-darkborderc pt-4" data-part="manager-section">
            <label class="text-textcolor2" for="{uid}-name" data-part="manager-field-label">{language.utility.manager.assistantNameLabel}</label>
            <input id="{uid}-name" class={fieldClass} type="text" disabled={busy} value={view.name ?? ''} onchange={rename} data-testid="manager-assistant-name" data-part="manager-field" />

            <label class="mt-2 text-textcolor2" for="{uid}-preset" data-part="manager-field-label">{language.utility.manager.assistantPresetLabel}</label>
            {#if !presetResolves}
                <p class="rounded-md border border-draculared p-2 text-draculared" role="alert" data-testid="manager-assistant-choose-preset" data-part="manager-alert">{language.utility.manager.assistantChoosePresetNotice}</p>
            {/if}
            <select id="{uid}-preset" class={fieldClass} disabled={busy} value={presetResolves ? view.presetId : ''} onchange={repoint} data-testid="manager-assistant-preset" data-part="manager-field">
                {#if !presetResolves}
                    <option value="">{language.utility.manager.assistantChoosePreset}</option>
                {/if}
                {#each presets as preset (preset.id)}
                    <option value={preset.id}>{preset.name || language.utility.editor.untitled}</option>
                {/each}
            </select>
        </div>

        <div class="flex flex-col gap-2 border-t border-darkborderc pt-4" data-part="manager-section">
            {#if view.persona === null}
                <p class="text-sm text-textcolor2" data-testid="manager-assistant-persona-unreadable" data-part="manager-assistant-persona-unreadable">{language.utility.editor.personaUnreadable}</p>
            {:else}
                <label id="{uid}-persona-label" class="text-textcolor2" for="{uid}-persona" data-part="manager-field-label">{language.utility.editor.persona}</label>
                <TextAreaInput
                    id="{uid}-persona"
                    labelId="{uid}-persona-label"
                    bind:value={personaDraft}
                    height="32"
                    fullwidth
                    highlight={false}
                    onInput={savePersona}
                />
                <p class="text-sm text-textcolor2" data-testid="manager-assistant-persona-help" data-part="manager-assistant-persona-help">{builtin ? language.utility.manager.assistantPersonaHelpBuiltin : language.utility.manager.assistantPersonaHelp}</p>
                {#if builtin && view.persona.trim() !== ''}
                    <div data-testid="manager-assistant-persona-reset">
                        <Button className="min-h-11" styled="outlined" disabled={busy} onclick={resetPersona}>{language.utility.manager.assistantPersonaReset}</Button>
                    </div>
                {/if}
            {/if}
        </div>

        <ManagerAssistantStatusImages {view} disabled={imagesDisabled} {picking} notice={imageNotice} onpick={(name) => pickImage({ kind: 'state', name })} onremove={(name) => removeImage({ kind: 'state', name })} onmethod={(method) => report(setAssistantEmotionMethod(id, method))} onadd={addEmotion} />

        <ManagerAssistantVoice {nav} {id} />

        <div class="flex flex-col gap-2 border-t border-darkborderc pt-4" data-testid="manager-assistant-default" data-part="manager-assistant-default">
            <button
                type="button"
                role="switch"
                class="risu-focus-ring flex min-h-11 w-full items-center justify-between gap-3 rounded-md border px-3 py-2 text-left text-textcolor {isDefault ? 'border-borderc bg-selected/30' : 'border-darkborderc bg-darkbg'}"
                aria-checked={isDefault}
                disabled={busy}
                data-testid="manager-assistant-default-switch"
                data-part="manager-switch"
                onclick={toggleDefault}
            >
                <span class="min-w-0 [overflow-wrap:anywhere]">{language.utility.manager.assistantDefaultLabel}</span>
                <span class="flex h-6 w-10 shrink-0 items-center rounded-full border border-borderc px-0.5 {isDefault ? 'justify-end bg-selected' : ''}" aria-hidden="true" data-part="manager-switch-track">
                    <span class="h-5 w-5 rounded-full bg-textcolor" data-part="manager-switch-thumb"></span>
                </span>
            </button>
            {#if isDefault}
                <ManagerStartupResume />
            {/if}
        </div>

        <div class="flex flex-col gap-2 border-t border-darkborderc pt-4" data-testid="manager-assistant-reads-app-data" data-part="manager-section">
            <button
                type="button"
                role="switch"
                class="risu-focus-ring flex min-h-11 w-full items-center justify-between gap-3 rounded-md border px-3 py-2 text-left text-textcolor {view.readsAppData ? 'border-borderc bg-selected/30' : 'border-darkborderc bg-darkbg'}"
                aria-checked={view.readsAppData}
                disabled={busy}
                data-testid="manager-reads-app-data-switch"
                data-part="manager-switch"
                onclick={toggleReadsAppData}
            >
                <span class="min-w-0 [overflow-wrap:anywhere]">{language.utility.manager.assistantReadsAppData}</span>
                <span class="flex h-6 w-10 shrink-0 items-center rounded-full border border-borderc px-0.5 {view.readsAppData ? 'justify-end bg-selected' : ''}" aria-hidden="true" data-part="manager-switch-track">
                    <span class="h-5 w-5 rounded-full bg-textcolor" data-part="manager-switch-thumb"></span>
                </span>
            </button>
            <p class="text-sm text-textcolor2" data-testid="manager-reads-app-data-help" data-part="manager-reads-app-data-help">{language.utility.manager.assistantReadsAppDataHelp}</p>
            {#if view.readsAppData && typeof view.readsEpoch === 'string'}<ManagerAssistantReadGrants assistantId={id} readsEpoch={view.readsEpoch} disabled={busy} />{/if}
        </div>

        {#key id}<ToolApprovalChoice chatKey={null} assistantId={id} disabled={busy} />{/key}

        <ManagerAssistantNodeWorkspace {id} disabled={busy} />

        <div data-testid="manager-assistant-memory" data-assistant-id={id}>
            <AssistantMemoryControls
                assistantId={id}
                disabled={busy}
                onopennotes={() => nav.openNotes(id)}
                onopenprofile={() => nav.openProfile()}
                focusNotesEntry={nav.notesReturnFor === id}
                onfocusdone={() => { nav.notesReturnFor = null }}
            />
        </div>

        <ManagerAssistantFolders {nav} {id} disabled={busy} />

        <div class="flex flex-col gap-2 border-t border-darkborderc pt-4" data-testid="manager-start" data-part="manager-start">
            {#each startModes as startMode (startMode)}
                {@const startState = managerStartState(startMode, { assistantId: id })}
                <div class="flex flex-col gap-1" data-part="manager-start-mode">
                    <Button
                        className="min-h-11"
                        styled={startMode === 'hybrid' ? 'primary' : 'outlined'}
                        disabled={busy || !startState.enabled}
                        onclick={() => start(startMode)}
                    >
                        {startMode === 'hybrid' ? language.utility.manager.startHybrid : language.utility.manager.startUtility}
                    </Button>
                    {#if !startState.enabled}
                        <p class="text-sm text-textcolor2" data-testid="manager-start-reason-{startMode}" data-part="manager-start-reason">{startState.reason}</p>
                    {/if}
                </div>
            {/each}
        </div>

        {#if notice !== ''}
            <p class="rounded-md border border-draculared p-2 text-draculared" role="alert" data-testid="manager-assistant-notice" data-part="manager-alert">{notice}</p>
        {/if}

        <!-- Delete sits apart from Duplicate, at the far end of the row. -->
        <div class="flex flex-wrap justify-between gap-2 border-t border-darkborderc pt-4" data-part="manager-assistant-actions">
            <Button className="min-h-11" styled="outlined" disabled={busy} onclick={() => { nav.dialog = { kind: 'duplicate', id } }}>{language.utility.manager.duplicate}</Button>
            <Button className="min-h-11" styled="danger" disabled={busy} onclick={remove}>{language.utility.editor.delete}</Button>
        </div>
    </div>
{/if}
