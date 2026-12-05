<script lang="ts">
    import { language } from 'src/lang'
    import { hasPersona } from 'src/ts/process/utility/taskPreset'
    import {
        getUtilityMode,
        getUtilityWorkspace,
        isUtilityWorkspaceLocked,
        setUtilityWorkspace,
        utilityConversation,
        utilitySelection,
    } from 'src/ts/process/utility/utilityConversation.svelte'
    import { applyWorkspacePreset } from 'src/ts/process/utility/workspace/workspaceConfig'
    import { createWorkspace, listWorkspaces } from 'src/ts/process/utility/workspace/workspaceModel.svelte'
    import { DBState } from 'src/ts/stores.svelte'
    import Button from '../UI/GUI/Button.svelte'
    import SelectInput from '../UI/GUI/SelectInput.svelte'

    // The choice is read and written only through the conversation's accessor pair, so this component never knows where
    // the conversation keeps it. Once the conversation has turns or a run is live the accessor refuses a change; the
    // picker then shows the fixed choice instead of an input that cannot take effect.
    const workspaces = $derived(listWorkspaces())
    const bound = $derived(getUtilityWorkspace())
    const locked = $derived(isUtilityWorkspaceLocked())
    const boundName = $derived(workspaces.find((workspace) => workspace.id === bound)?.name)
    const gone = $derived(bound !== null && boundName === undefined)

    // Shown after a pick whose remembered task preset no longer exists; cleared by the next pick.
    let presetMissing = $state(false)

    function pick(value: string | number) {
        const id = value === '' ? null : String(value)
        presetMissing = false
        if (!setUtilityWorkspace(id) || id === null) {
            return
        }
        // The turn count is read after the pick, so a conversation with turns (which cannot change workspace) is never touched.
        const stored = DBState.db.utilityWorkspaces?.find((workspace) => workspace.id === id)
        presetMissing = applyWorkspacePreset({
            config: stored?.config,
            messageCount: utilityConversation.turns.length,
            presetIds: (DBState.db.taskPresets ?? []).map((preset) => preset.id),
            selection: utilitySelection,
            mode: getUtilityMode(),
            personaPresetIds: (DBState.db.taskPresets ?? []).filter((preset) => hasPersona(preset)).map((preset) => preset.id),
        }) === 'preset-missing'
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
        <span class="text-sm text-textcolor2" data-testid="workspace-picker-need">{language.utility.library.needWorkspace}</span>
        <Button className="min-h-11" styled="outlined" onclick={createAndBind}>{language.utility.library.newWorkspace}</Button>
    {/if}
    {#if presetMissing}
        <p class="w-full text-sm text-draculared" role="status" data-testid="workspace-picker-preset-missing">{language.utility.library.presetMissing}</p>
    {/if}
</div>
