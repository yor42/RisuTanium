<script lang="ts">
    import { language } from 'src/lang'
    import type { AssistantNav } from 'src/ts/manager/assistantNav.svelte'
    import { DBState } from 'src/ts/stores.svelte'
    import Button from '../UI/GUI/Button.svelte'

    interface Props {
        nav: AssistantNav
        /** Adds a preset and opens its editor; the manager returns here with it selected. */
        onnewpreset: () => void
        /** The preset the form has chosen, or null; a preset that went away since it was chosen reads as no choice. */
        chosen: string | null
    }

    let { nav, onnewpreset, chosen }: Props = $props()

    const uid = $props.id()
    const presets = $derived(DBState.db.taskPresets ?? [])

    const fieldClass = 'w-full rounded-md border border-darkborderc bg-transparent px-4 py-2 min-h-11 text-textcolor focus:border-borderc focus:outline-hidden risu-focus-ring'
</script>

<label class="mt-2 text-textcolor2" for="{uid}-preset" data-part="manager-field-label">{language.utility.manager.assistantPresetLabel}</label>
{#if presets.length === 0}
    <p class="text-sm text-textcolor2" data-testid="manager-assistant-create-nopresets" data-part="manager-assistant-create-nopresets">{language.utility.manager.assistantNoPresets}</p>
{:else}
    <select
        id="{uid}-preset"
        class={fieldClass}
        data-part="manager-field"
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
<div data-part="manager-assistant-actions">
    <Button className="min-h-11" styled="outlined" onclick={onnewpreset}>{language.utility.manager.assistantNewPreset}</Button>
</div>
