<script lang="ts">
    import { language } from 'src/lang'
    import { validateTaskPreset, type TaskPreset } from 'src/ts/process/utility/taskPreset'
    import Button from '../UI/GUI/Button.svelte'

    interface Props {
        presets: readonly TaskPreset[]
        selectedId: string | null
        onselect: (id: string) => void
        onnew: () => void
    }

    let { presets, selectedId, onselect, onnew }: Props = $props()
</script>

<div class="flex min-h-0 flex-col gap-3" data-testid="manager-preset-list" data-part="manager-preset-list">
    <div data-part="manager-preset-new">
        <Button className="min-h-11" onclick={onnew}>{language.utility.editor.newPreset}</Button>
    </div>
    {#if presets.length === 0}
        <p class="text-textcolor2" data-testid="manager-preset-empty" data-part="manager-preset-empty">{language.utility.manager.empty}</p>
    {:else}
        <ul class="flex flex-col gap-2" data-part="manager-preset-items" aria-label={language.utility.manager.listLabel}>
            {#each presets as preset (preset.id)}
                <li class="min-w-0" data-part="manager-preset-item">
                    <button
                        type="button"
                        data-testid="manager-preset-row"
                        data-part="manager-preset-row"
                        aria-current={preset.id === selectedId ? 'true' : undefined}
                        class="risu-focus-ring flex min-h-11 w-full flex-col items-start rounded-md border px-4 py-2 text-left text-textcolor hover:bg-selected/50 {preset.id === selectedId ? 'border-borderc bg-selected/30' : 'border-darkborderc bg-darkbg'}"
                        onclick={() => onselect(preset.id)}
                    >
                        <span class="max-w-full font-bold [overflow-wrap:anywhere]" data-part="manager-preset-row-name">{preset.name || language.utility.editor.untitled}</span>
                        <span class="max-w-full text-sm text-textcolor2 [overflow-wrap:anywhere]" data-part="manager-preset-row-model">{preset.model || language.utility.manager.noModel}</span>
                        {#if validateTaskPreset(preset).length > 0}
                            <span class="text-sm text-draculared" data-testid="manager-preset-row-damaged" data-part="manager-preset-row-damaged">{language.utility.manager.needsFixing}</span>
                        {/if}
                    </button>
                </li>
            {/each}
        </ul>
    {/if}
</div>
