<script lang="ts">
    import { language } from 'src/lang'
    import { getUtilityWorkspace, isUtilityWorkspaceLocked, setUtilityWorkspace } from 'src/ts/process/utility/utilityConversation.svelte'
    import { createWorkspace, listWorkspaces } from 'src/ts/process/utility/workspace/workspaceModel.svelte'
    import Button from '../UI/GUI/Button.svelte'
    import SelectInput from '../UI/GUI/SelectInput.svelte'
    import { pickUtilityWorkspace } from './workspacePick'
    import { refreshLooseTools } from 'src/ts/process/utility/library/looseTools.svelte'
    import LooseTools from './LooseTools.svelte'
    import { onMount } from 'svelte'

    // The choice is read and written only through the conversation's accessor pair, so this component never knows where
    // the conversation keeps it. Once the conversation has turns or a run is live the accessor refuses a change; the
    // picker then shows the fixed choice instead of an input that cannot take effect.
    const workspaces = $derived(listWorkspaces())
    const bound = $derived(getUtilityWorkspace())
    const locked = $derived(isUtilityWorkspaceLocked())
    const boundName = $derived(workspaces.find((workspace) => workspace.id === bound)?.name)
    const gone = $derived(bound !== null && boundName === undefined)

    // The skills and servers of chats without a workspace; read once here so `/skill` knows them before the first send.
    let toolsOpen = $state(false)
    onMount(() => { void refreshLooseTools() })

    // Shown after a pick whose remembered task preset no longer exists; cleared by the next pick.
    let presetMissing = $state(false)

    function pick(value: string | number) {
        const id = value === '' ? null : String(value)
        presetMissing = pickUtilityWorkspace(id) === 'preset-missing'
    }

    // One tap makes a workspace and binds it, so a conversation that needs one never sends the person to another screen.
    function createAndBind() {
        const id = createWorkspace(language.utility.workspaces.defaultName)
        presetMissing = false
        setUtilityWorkspace(id)
    }
</script>

<div class="flex flex-wrap items-center gap-2" data-testid="workspace-picker">
    <span id="utility-workspace-label" class="text-textcolor2">{language.utility.workspaces.pickerLabel}</span>
    {#if locked}
        <span class="min-h-11 min-w-0 max-w-full content-center break-words rounded-md border border-darkborderc px-4 text-textcolor" data-testid="workspace-picker-fixed">
            {bound === null ? language.utility.workspaces.pickerNone : (boundName ?? language.utility.workspaces.pickerGone)}
        </span>
        <span class="text-sm text-textcolor2" data-testid="workspace-picker-locked">{language.utility.workspaces.pickerLocked}</span>
    {:else}
        <!-- The select is rebuilt when the bound workspace disappears, so its shown option follows the choice. -->
        {#key gone}
            <SelectInput labelId="utility-workspace-label" bind:value={() => bound ?? '', pick} className="min-h-11 min-w-48">
                <option value="">{language.utility.workspaces.pickerNone}</option>
                {#each workspaces as workspace (workspace.id)}
                    <option value={workspace.id}>{workspace.name}</option>
                {/each}
                {#if gone && bound !== null}
                    <option value={bound}>{language.utility.workspaces.pickerGone}</option>
                {/if}
            </SelectInput>
        {/key}
    {/if}
    {#if bound === null && !locked}
        <Button className="min-h-11" styled="outlined" onclick={createAndBind}>{language.utility.library.newWorkspace}</Button>
    {/if}
    {#if bound === null}
        <Button className="min-h-11" styled="outlined" ariaPressed={toolsOpen} onclick={() => { toolsOpen = !toolsOpen }}>{language.utility.looseTools.open}</Button>
        {#if toolsOpen}
            <LooseTools />
        {/if}
    {/if}
    {#if presetMissing}
        <p class="w-full text-sm text-draculared" role="status" data-testid="workspace-picker-preset-missing">{language.utility.library.presetMissing}</p>
    {/if}
</div>
