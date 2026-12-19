<script lang="ts">
    import { language } from 'src/lang'
    import { MAX_ASSISTANTS, readAssistants, type AssistantView } from 'src/ts/process/utility/assistants/assistantModel'
    import { assistantLabel } from 'src/ts/process/utility/assistants/assistantLifecycle'
    import { DBState } from 'src/ts/stores.svelte'
    import Button from '../UI/GUI/Button.svelte'
    import ProfileMemorySettings from '../Utility/memory/ProfileMemorySettings.svelte'

    interface Props {
        selectedId: string | null
        onselect: (id: string) => void
        onnew: () => void
        /** A request to scroll to and focus the "Memory for all assistants" section; cleared through `onprofilefocusdone`. */
        profileFocus?: boolean
        onprofilefocusdone?: () => void
    }

    let { selectedId, onselect, onnew, profileFocus = false, onprofilefocusdone }: Props = $props()

    const views = $derived(readAssistants(DBState.db.utilityAssistants))
    const readable = $derived(views.filter((view): view is AssistantView & { id: string } => view.readable && view.id !== null))
    const unreadable = $derived(views.length - readable.length)
    const defaultId = $derived(typeof DBState.db.defaultUtilityAssistantId === 'string' ? DBState.db.defaultUtilityAssistantId : null)

    function presetName(view: AssistantView): string {
        const preset = (DBState.db.taskPresets ?? []).find((candidate) => candidate.id === view.presetId)
        return preset === undefined ? language.utility.manager.assistantChoosePresetRow : (preset.name || language.utility.editor.untitled)
    }
</script>

<div class="flex min-h-0 flex-col gap-3" data-testid="manager-assistant-list">
    <div class="flex flex-wrap items-center gap-3">
        <Button className="min-h-11" onclick={onnew}>{language.utility.manager.assistantNew}</Button>
        {#if views.length >= MAX_ASSISTANTS * 0.9}
            <span class="text-sm text-textcolor2" data-testid="manager-assistant-count">{language.utility.manager.assistantCount(readable.length, MAX_ASSISTANTS)}</span>
        {/if}
    </div>
    {#if readable.length === 0}
        <p class="text-textcolor2" data-testid="manager-assistant-empty">{language.utility.manager.assistantsEmpty}</p>
    {:else}
        <ul class="flex flex-col gap-2" aria-label={language.utility.manager.assistantListLabel}>
            {#each readable as view (view.id)}
                <li class="min-w-0">
                    <button
                        type="button"
                        data-testid="manager-assistant-row"
                        aria-current={view.id === selectedId ? 'true' : undefined}
                        class="risu-focus-ring flex min-h-11 w-full flex-col items-start rounded-md border px-4 py-2 text-left text-textcolor hover:bg-selected/50 {view.id === selectedId ? 'border-borderc bg-selected/30' : 'border-darkborderc bg-darkbg'}"
                        onclick={() => onselect(view.id)}
                    >
                        <span class="max-w-full font-bold [overflow-wrap:anywhere]">{assistantLabel(view)}</span>
                        <span class="max-w-full text-sm text-textcolor2 [overflow-wrap:anywhere]">{presetName(view)}</span>
                        {#if view.id === defaultId}
                            <span class="text-sm text-textcolor2" data-testid="manager-assistant-default-mark">{language.utility.manager.assistantDefaultMark}</span>
                        {/if}
                    </button>
                </li>
            {/each}
        </ul>
    {/if}
    {#if unreadable > 0}
        <p class="text-sm text-textcolor2" data-testid="manager-assistant-unreadable">{language.utility.manager.assistantUnreadableNote(unreadable)}</p>
    {/if}
    <div data-testid="manager-assistant-list-anchor">
        <ProfileMemorySettings focusRequest={profileFocus} onfocusdone={onprofilefocusdone} />
    </div>
</div>
