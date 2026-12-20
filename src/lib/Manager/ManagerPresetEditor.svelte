<script lang="ts">
    import { language } from 'src/lang'
    import { TASK_PRESET_TEMPERATURE_MAX, personaOf, validateTaskPreset, type TaskPreset } from 'src/ts/process/utility/taskPreset'
    import { managerStartState, startFromManager, type ManagerStartMode } from 'src/ts/manager/managerStart'
    import { deletePreset, duplicatePreset } from 'src/ts/manager/presetActions'
    import { shownModes } from 'src/ts/storage/homeModes'
    import { DBState } from 'src/ts/stores.svelte'
    import { estimateTokens } from 'src/ts/studio/longText/tokenCount'
    import Button from '../UI/GUI/Button.svelte'
    import CheckInput from '../UI/GUI/CheckInput.svelte'
    import NumberInput from '../UI/GUI/NumberInput.svelte'
    import TextInput from '../UI/GUI/TextInput.svelte'
    import ModelList from '../UI/ModelList.svelte'
    import ManagerPresetConnection from './ManagerPresetConnection.svelte'
    import ManagerPresetSamplers from './ManagerPresetSamplers.svelte'

    interface Props {
        /** The stored preset itself: every edit assigns one of its fields in place, so a key this build does not know stays. */
        preset: TaskPreset
        /** The mode the manager was opened from; its Start chat button comes first. */
        mode?: ManagerStartMode
        onremoved: () => void
        onduplicated: (id: string) => void
    }

    let { preset, mode = 'utility', onremoved, onduplicated }: Props = $props()

    const uid = $props.id()

    // The persona key is never added by opening or rendering; only typing assigns it. A value that is not a string was
    // saved by another version: it is not editable and never overwritten.
    const personaUnreadable = $derived((preset as { persona?: unknown }).persona !== undefined && typeof (preset as { persona?: unknown }).persona !== 'string')
    const problems = $derived(validateTaskPreset(preset))

    const startModes = $derived.by(() => {
        const shown = shownModes({ visibleModes: DBState.db.visibleModes, hideUnusedModes: DBState.db.hideUnusedModes })
        const modes: ManagerStartMode[] = []
        for (const candidate of [mode, mode === 'utility' ? 'hybrid' : 'utility'] as const) {
            if (shown.includes(candidate)) modes.push(candidate)
        }
        return modes
    })

    // One start runs at a time: a second tap while the first still asks is dropped.
    let starting = false
    async function start(startMode: ManagerStartMode): Promise<void> {
        if (starting) return
        starting = true
        try {
            await startFromManager(startMode, { presetId: preset.id })
        } finally {
            starting = false
        }
    }

    function duplicate(): void {
        const id = duplicatePreset(preset.id)
        if (id !== undefined) onduplicated(id)
    }

    async function remove(): Promise<void> {
        if (await deletePreset(preset.id)) onremoved()
    }

    function setGlobalTemperature(useGlobal: boolean) {
        if (useGlobal) {
            delete preset.temperature
        }
        else {
            preset.temperature = 1
        }
    }

    // A blank or non-numeric entry leaves the stored value alone, and the others are brought into the range the preset
    // format accepts, so the editor itself never saves a value the notice below would flag.
    function setTemperature(entered: number) {
        if (Number.isFinite(entered)) {
            preset.temperature = Math.min(TASK_PRESET_TEMPERATURE_MAX, Math.max(0, entered))
        }
    }

    function setMaxTokens(entered: number) {
        if (Number.isFinite(entered)) {
            preset.maxTokens = Math.max(1, Math.round(entered))
        }
    }

    function setGlobalMaxTokens(useGlobal: boolean) {
        if (useGlobal) {
            delete preset.maxTokens
        }
        else {
            preset.maxTokens = 1024
        }
    }

    const fieldClass = 'w-full resize-y rounded-md border border-darkborderc bg-transparent px-4 py-2 text-textcolor focus:border-borderc focus:outline-hidden risu-focus-ring'
</script>

<div class="flex flex-col gap-2 text-textcolor" data-testid="manager-preset-editor" data-part="manager-preset-editor">
    {#if problems.length > 0}
        <div class="rounded-md border border-draculared p-2 text-draculared" role="alert" data-testid="manager-preset-damaged" data-part="manager-preset-damaged">
            <p>{language.utility.damagedPreset}</p>
            <ul class="list-disc pl-6">
                {#each problems as problem}
                    <li>{problem}</li>
                {/each}
            </ul>
        </div>
    {/if}

    <label id="{uid}-name-label" class="text-textcolor2" data-part="manager-field-label" for="{uid}-name">{language.utility.editor.name}</label>
    <TextInput id="{uid}-name" labelId="{uid}-name-label" fullwidth bind:value={preset.name} />

    <label id="{uid}-instructions-label" class="text-textcolor2" data-part="manager-field-label" for="{uid}-instructions">{language.utility.editor.instructions}</label>
    <textarea
        id="{uid}-instructions"
        aria-labelledby="{uid}-instructions-label"
        aria-describedby="{uid}-instructions-label"
        class="min-h-40 {fieldClass}"
        data-part="manager-field"
        bind:value={preset.instructions}
    ></textarea>

    {#if personaUnreadable}
        <p class="text-sm text-textcolor2" data-testid="manager-preset-persona-unreadable" data-part="manager-preset-persona-unreadable">{language.utility.editor.personaUnreadable}</p>
    {:else}
        {@const persona = personaOf(preset)}
        <label id="{uid}-persona-label" class="text-textcolor2" data-part="manager-field-label" for="{uid}-persona">{language.utility.editor.persona}</label>
        <textarea
            id="{uid}-persona"
            aria-labelledby="{uid}-persona-label"
            aria-describedby="{uid}-persona-label {uid}-persona-help {uid}-persona-count"
            class="min-h-24 {fieldClass}"
            data-part="manager-field"
            value={persona}
            oninput={(event) => { preset.persona = event.currentTarget.value }}
        ></textarea>
        <p id="{uid}-persona-help" class="text-sm text-textcolor2" data-testid="manager-preset-persona-help" data-part="manager-preset-persona-help">{language.utility.editor.personaHelp}</p>
        <p id="{uid}-persona-count" class="text-sm text-textcolor2" data-testid="manager-preset-persona-count" data-part="manager-preset-persona-count">{language.utility.editor.personaCount([...persona].length, estimateTokens(persona))}</p>
    {/if}

    <span class="text-textcolor2">{language.utility.editor.model}</span>
    <ModelList bind:value={preset.model} />

    <!-- The same row shape as the sampler rows: the label with its "Use global" switch on one line, the accent rule while
         the row overrides the global value, and a transparent rule of the same width while it does not. -->
    <div class="mt-2 flex flex-col gap-3" data-testid="manager-preset-generation">
        <div class="flex flex-col gap-1 border-l-2 pl-3 {preset.temperature === undefined ? 'border-transparent' : 'border-borderc'}" data-part="manager-sampler">
            <div class="flex flex-wrap items-center justify-between gap-x-3" data-part="manager-sampler-head">
                <span id="{uid}-temperature-label" class="min-w-0 text-textcolor2 [overflow-wrap:anywhere]" data-part="manager-sampler-label">{language.utility.editor.temperature}</span>
                <CheckInput
                    className="min-h-11"
                    margin={false}
                    grayText
                    name={language.utility.manager.samplers.useGlobal}
                    label={language.utility.editor.useGlobalTemperature}
                    check={preset.temperature === undefined}
                    onChange={setGlobalTemperature}
                />
            </div>
            {#if preset.temperature !== undefined}
                <NumberInput id="{uid}-temperature" labelId="{uid}-temperature-label" min={0} max={TASK_PRESET_TEMPERATURE_MAX} value={preset.temperature} onChange={(event) => setTemperature(event.currentTarget.valueAsNumber)} />
            {/if}
        </div>

        <div class="flex flex-col gap-1 border-l-2 pl-3 {preset.maxTokens === undefined ? 'border-transparent' : 'border-borderc'}" data-part="manager-sampler">
            <div class="flex flex-wrap items-center justify-between gap-x-3" data-part="manager-sampler-head">
                <span id="{uid}-max-tokens-label" class="min-w-0 text-textcolor2 [overflow-wrap:anywhere]" data-part="manager-sampler-label">{language.utility.editor.maxTokens}</span>
                <CheckInput
                    className="min-h-11"
                    margin={false}
                    grayText
                    name={language.utility.manager.samplers.useGlobal}
                    label={language.utility.editor.useGlobalMaxTokens}
                    check={preset.maxTokens === undefined}
                    onChange={setGlobalMaxTokens}
                />
            </div>
            {#if preset.maxTokens !== undefined}
                <NumberInput id="{uid}-max-tokens" labelId="{uid}-max-tokens-label" min={1} value={preset.maxTokens} onChange={(event) => setMaxTokens(event.currentTarget.valueAsNumber)} />
            {/if}
        </div>
    </div>

    <ManagerPresetConnection {preset} />
    <ManagerPresetSamplers {preset} />

    <div class="mt-2 flex flex-col gap-2" data-testid="manager-start" data-part="manager-start">
        {#each startModes as startMode (startMode)}
            {@const startState = managerStartState(startMode, { presetId: preset.id })}
            <div class="flex flex-col gap-1" data-part="manager-start-mode">
                <Button
                    className="min-h-11"
                    styled={startMode === mode ? 'primary' : 'outlined'}
                    disabled={!startState.enabled}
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

    <div class="mt-2 flex flex-wrap gap-2" data-part="manager-preset-actions">
        <Button className="min-h-11" styled="outlined" onclick={duplicate}>{language.utility.manager.duplicate}</Button>
        <Button className="min-h-11" styled="danger" onclick={remove}>{language.utility.editor.delete}</Button>
    </div>

    <p class="text-sm text-textcolor2" data-testid="manager-preset-device-note" data-part="manager-preset-note">{language.utility.editor.deviceOnlyNote}</p>
    <p class="text-sm text-textcolor2" data-testid="manager-preset-global-note" data-part="manager-preset-note">{language.utility.editor.globalSettingsNote}</p>
</div>
