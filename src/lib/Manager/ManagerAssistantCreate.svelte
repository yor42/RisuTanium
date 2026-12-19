<script lang="ts">
    import { language } from 'src/lang'
    import type { AssistantNav } from 'src/ts/manager/assistantNav.svelte'
    import { assistantRefusalText } from 'src/ts/manager/assistantRefusalText'
    import { createAssistant } from 'src/ts/process/utility/assistants/assistantStore'
    import { DBState } from 'src/ts/stores.svelte'
    import Button from '../UI/GUI/Button.svelte'

    interface Props {
        nav: AssistantNav
        /** Adds a preset and opens its editor; the manager returns here with it selected. */
        onnewpreset: () => void
    }

    let { nav, onnewpreset }: Props = $props()

    const uid = $props.id()
    const presets = $derived(DBState.db.taskPresets ?? [])
    // A preset that went away since it was chosen reads as no choice.
    const chosen = $derived(presets.some((preset) => preset.id === nav.createPresetId) ? nav.createPresetId : null)
    let notice = $state('')

    function create(): void {
        if (chosen === null) return
        const made = createAssistant({ presetId: chosen, name: nav.createName })
        if ('reason' in made) {
            notice = assistantRefusalText(made.reason)
            return
        }
        notice = ''
        nav.createPresetId = null
        nav.openDetail(made.id)
    }

    const fieldClass = 'w-full rounded-md border border-darkborderc bg-transparent px-4 py-2 min-h-11 text-textcolor focus:border-borderc focus:outline-hidden risu-focus-ring'
</script>

<div class="flex flex-col gap-2 text-textcolor" data-testid="manager-assistant-create">
    <h2 class="text-xl font-bold">{language.utility.manager.assistantCreateTitle}</h2>

    <label class="text-textcolor2" for="{uid}-name">{language.utility.manager.assistantNameOptional}</label>
    <input id="{uid}-name" class={fieldClass} type="text" bind:value={nav.createName} />

    <label class="text-textcolor2" for="{uid}-preset">{language.utility.manager.assistantPresetLabel}</label>
    {#if presets.length === 0}
        <p class="text-textcolor2" data-testid="manager-assistant-create-nopresets">{language.utility.manager.assistantNoPresets}</p>
    {:else}
        <select
            id="{uid}-preset"
            class={fieldClass}
            data-testid="manager-assistant-create-preset"
            value={chosen ?? ''}
            onchange={(event) => { nav.createPresetId = event.currentTarget.value === '' ? null : event.currentTarget.value }}
        >
            <option value="">{language.utility.manager.assistantChoosePreset}</option>
            {#each presets as preset (preset.id)}
                <option value={preset.id}>{preset.name || language.utility.editor.untitled}</option>
            {/each}
        </select>
    {/if}
    <div>
        <Button className="min-h-11" styled="outlined" onclick={onnewpreset}>{language.utility.manager.assistantNewPreset}</Button>
    </div>

    {#if notice !== ''}
        <p class="text-draculared" role="alert" data-testid="manager-assistant-create-notice">{notice}</p>
    {/if}
    <div class="mt-2">
        <Button className="min-h-11" disabled={chosen === null} onclick={create}>{language.utility.manager.assistantCreate}</Button>
    </div>
</div>
