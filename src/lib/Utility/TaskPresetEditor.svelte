<script lang="ts">
    import { language } from 'src/lang'
    import { fillLang } from 'src/lang/fill'
    import { alertConfirm } from 'src/ts/alert'
    import { DBState } from 'src/ts/stores.svelte'
    import { TASK_PRESET_TEMPERATURE_MAX, personaOf, validateTaskPreset, type TaskPreset } from 'src/ts/process/utility/taskPreset'
    import { estimateTokens } from 'src/ts/studio/longText/tokenCount'
    import Button from '../UI/GUI/Button.svelte'
    import CheckInput from '../UI/GUI/CheckInput.svelte'
    import NumberInput from '../UI/GUI/NumberInput.svelte'
    import TextInput from '../UI/GUI/TextInput.svelte'
    import ModelList from '../UI/ModelList.svelte'
    import { v4 } from 'uuid'

    interface Props {
        /** Adds one empty preset and selects it when the editor opens; the caller only sets it after a tap. */
        startNew?: boolean
    }

    let { startNew = false }: Props = $props()

    // Every edit below assigns one field of the stored preset in place, so a key this build does not know stays on the
    // object through an edit of another field.
    let selectedId = $state<string | null>(null)

    // The persona key is never added by opening or rendering; only typing assigns it. A value that is not a string was
    // saved by another version: it is not editable and never overwritten.
    function personaUnreadable(preset: TaskPreset): boolean {
        const persona = (preset as { persona?: unknown }).persona
        return persona !== undefined && typeof persona !== 'string'
    }

    const presets = $derived(DBState.db.taskPresets ?? [])

    function addPreset() {
        const preset: TaskPreset = {
            id: v4(),
            name: '',
            instructions: '',
            model: '',
        }
        if (!DBState.db.taskPresets) {
            DBState.db.taskPresets = []
        }
        DBState.db.taskPresets.push(preset)
        selectedId = preset.id
    }

    // Read once at mount on purpose: the caller remounts the editor to ask for another new preset.
    // svelte-ignore state_referenced_locally
    if (startNew) {
        addPreset()
    }

    async function deletePreset(preset: TaskPreset) {
        const label = preset.name || language.utility.editor.untitled
        if (!await alertConfirm(fillLang(language.utility.editor.deleteConfirm, { name: label }))) {
            return
        }
        const list = DBState.db.taskPresets
        const index = list ? list.findIndex((candidate) => candidate.id === preset.id) : -1
        if (list && index >= 0) {
            list.splice(index, 1)
        }
        if (selectedId === preset.id) {
            selectedId = null
        }
    }

    function setGlobalTemperature(preset: TaskPreset, useGlobal: boolean) {
        if (useGlobal) {
            delete preset.temperature
        }
        else {
            preset.temperature = 1
        }
    }

    // A blank or non-numeric entry leaves the stored value alone, and the others are brought into the range the preset
    // format accepts, so the editor itself never saves a value the notice below would flag.
    function setTemperature(preset: TaskPreset, entered: number) {
        if (Number.isFinite(entered)) {
            preset.temperature = Math.min(TASK_PRESET_TEMPERATURE_MAX, Math.max(0, entered))
        }
    }

    function setMaxTokens(preset: TaskPreset, entered: number) {
        if (Number.isFinite(entered)) {
            preset.maxTokens = Math.max(1, Math.round(entered))
        }
    }

    function setGlobalMaxTokens(preset: TaskPreset, useGlobal: boolean) {
        if (useGlobal) {
            delete preset.maxTokens
        }
        else {
            preset.maxTokens = 1024
        }
    }
</script>

<div class="flex flex-col gap-3 text-textcolor" data-testid="task-preset-editor">
    <h2 class="text-xl font-bold">{language.utility.editor.heading}</h2>
    <div class="flex flex-wrap gap-2">
        {#each presets as preset (preset.id)}
            <Button selected={preset.id === selectedId} styled="outlined" onclick={() => { selectedId = preset.id }}>
                {preset.name || language.utility.editor.untitled}
            </Button>
        {/each}
        <Button onclick={addPreset}>{language.utility.editor.newPreset}</Button>
    </div>

    {#each presets as preset (preset.id)}
        {#if preset.id === selectedId}
            {@const problems = validateTaskPreset(preset)}
            <div class="flex flex-col gap-2 rounded-md border border-darkborderc bg-darkbg p-4" data-testid="task-preset-fields">
                {#if problems.length > 0}
                    <div class="rounded-md border border-draculared p-2 text-draculared" role="alert" data-testid="task-preset-damaged">
                        <p>{language.utility.damagedPreset}</p>
                        <ul class="list-disc pl-6">
                            {#each problems as problem}
                                <li>{problem}</li>
                            {/each}
                        </ul>
                    </div>
                {/if}

                <label id="task-preset-name-label" class="text-textcolor2" for="task-preset-name">{language.utility.editor.name}</label>
                <TextInput id="task-preset-name" labelId="task-preset-name-label" fullwidth bind:value={preset.name} />

                <label id="task-preset-instructions-label" class="text-textcolor2" for="task-preset-instructions">{language.utility.editor.instructions}</label>
                <textarea
                    id="task-preset-instructions"
                    aria-labelledby="task-preset-instructions-label"
                    aria-describedby="task-preset-instructions-label"
                    class="min-h-40 w-full resize-y rounded-md border border-darkborderc bg-transparent px-4 py-2 text-textcolor focus:border-borderc focus:outline-hidden risu-focus-ring"
                    bind:value={preset.instructions}
                ></textarea>

                {#if personaUnreadable(preset)}
                    <p class="text-sm text-textcolor2" data-testid="task-preset-persona-unreadable">{language.utility.editor.personaUnreadable}</p>
                {:else}
                    {@const persona = personaOf(preset)}
                    <label id="task-preset-persona-label" class="text-textcolor2" for="task-preset-persona">{language.utility.editor.persona}</label>
                    <textarea
                        id="task-preset-persona"
                        aria-labelledby="task-preset-persona-label"
                        aria-describedby="task-preset-persona-label task-preset-persona-help task-preset-persona-count"
                        class="min-h-24 w-full resize-y rounded-md border border-darkborderc bg-transparent px-4 py-2 text-textcolor focus:border-borderc focus:outline-hidden risu-focus-ring"
                        value={persona}
                        oninput={(event) => { preset.persona = event.currentTarget.value }}
                    ></textarea>
                    <p id="task-preset-persona-help" class="text-sm text-textcolor2">{language.utility.editor.personaHelp}</p>
                    <p id="task-preset-persona-count" class="text-sm text-textcolor2" data-testid="task-preset-persona-count">{language.utility.editor.personaCount([...persona].length, estimateTokens(persona))}</p>
                {/if}

                <span class="text-textcolor2">{language.utility.editor.model}</span>
                <ModelList bind:value={preset.model} />

                <span id="task-preset-temperature-label" class="text-textcolor2">{language.utility.editor.temperature}</span>
                <CheckInput
                    name={language.utility.editor.useGlobalTemperature}
                    check={preset.temperature === undefined}
                    onChange={(check) => setGlobalTemperature(preset, check)}
                />
                {#if preset.temperature !== undefined}
                    <NumberInput id="task-preset-temperature" labelId="task-preset-temperature-label" min={0} max={TASK_PRESET_TEMPERATURE_MAX} value={preset.temperature} onChange={(event) => setTemperature(preset, event.currentTarget.valueAsNumber)} />
                {/if}

                <span id="task-preset-max-tokens-label" class="text-textcolor2">{language.utility.editor.maxTokens}</span>
                <CheckInput
                    name={language.utility.editor.useGlobalMaxTokens}
                    check={preset.maxTokens === undefined}
                    onChange={(check) => setGlobalMaxTokens(preset, check)}
                />
                {#if preset.maxTokens !== undefined}
                    <NumberInput id="task-preset-max-tokens" labelId="task-preset-max-tokens-label" min={1} value={preset.maxTokens} onChange={(event) => setMaxTokens(preset, event.currentTarget.valueAsNumber)} />
                {/if}

                <div>
                    <Button styled="danger" onclick={() => deletePreset(preset)}>{language.utility.editor.delete}</Button>
                </div>
            </div>
        {/if}
    {/each}
    {#if !presets.some((preset) => preset.id === selectedId)}
        <p class="text-textcolor2">{language.utility.editor.choose}</p>
    {/if}

    <p class="text-sm text-textcolor2" data-testid="task-preset-device-note">{language.utility.editor.deviceOnlyNote}</p>
    <p class="text-sm text-textcolor2" data-testid="task-preset-global-note">{language.utility.editor.globalSettingsNote}</p>
</div>
