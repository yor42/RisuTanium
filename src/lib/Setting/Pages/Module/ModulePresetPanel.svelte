<script lang="ts">
    import { language } from "src/lang";
    import { DBState } from "src/ts/stores.svelte";
    import { alertConfirm, alertInput, alertToast } from "src/ts/alert";
    import { ALERT_INPUT_CANCEL } from "src/ts/alertCancel";
    import { postUndoToast } from "src/ts/toast/toastHost.svelte";
    import { tooltip } from "src/ts/gui/tooltip";
    import { normaliseAlias } from "src/ts/plugins/pluginMeta";
    import {
        applyModulePreset,
        defaultsNaming,
        deletePreset,
        readModulePresets,
        renamePreset,
        savePreset,
        setDefault,
        type DefaultKind,
        type ModulePresetWrite,
    } from "src/ts/process/modulePresets";
    import { modulePresetUndoAction } from "src/ts/process/modulePresetUndo";
    import SelectInput from "src/lib/UI/GUI/SelectInput.svelte";
    import { ChevronDown, ChevronRight, Play, SquarePen, TrashIcon } from "@lucide/svelte";

    const uid = $props.id()
    let open = $state(false)

    // Every read goes through the format reader; an unreadable value is shown as one line and never written.
    const read = $derived(readModulePresets(DBState.db.risutaniumModulePresets))
    const presets = $derived(read.kind === 'readable' ? read.value.presets : [])
    const phoneDefault = $derived(read.kind === 'readable' ? (read.value.defaultMobile ?? '') : '')
    const pcDefault = $derived(read.kind === 'readable' ? (read.value.defaultDesktop ?? '') : '')

    /** The toast for a write result that carries no success text of its own; `written` and `unchanged` use `done`. */
    function report(result: ModulePresetWrite, done?: string, typed?: string) {
        switch (result) {
            case 'written':
            case 'unchanged':
                if (done) {
                    alertToast(done)
                }
                return
            case 'unreadable':
                alertToast(language.modulePresetsUnreadable)
                return
            case 'invalid':
                alertToast(language.modulePresetNameInvalid)
                return
            case 'gone':
                alertToast(language.modulePresetGone)
                return
            case 'exists':
                alertToast(language.modulePresetNameTaken(normaliseAlias(typed ?? '').text))
                return
            case 'full':
                alertToast(language.modulePresetLimit)
                return
            case 'tooMany':
                alertToast(language.modulePresetTooMany)
                return
        }
    }

    /** The stored name a typed name collides with, ignoring case, for the overwrite confirm. */
    function storedNameFor(typed: string): string {
        const folded = normaliseAlias(typed).text.toLowerCase()
        const exact = presets.find((preset) => preset.name === normaliseAlias(typed).text)
        return (exact ?? presets.find((preset) => preset.name.toLowerCase() === folded))?.name ?? normaliseAlias(typed).text
    }

    async function saveCurrent() {
        const typed = await alertInput(language.modulePresetNamePrompt, [], '', { cancel: ALERT_INPUT_CANCEL })
        if (typed === ALERT_INPUT_CANCEL) {
            return
        }
        let result = savePreset(DBState.db, typed, false)
        let name = normaliseAlias(typed).text
        if (result === 'exists') {
            name = storedNameFor(typed)
            if (!await alertConfirm(language.modulePresetOverwriteConfirm(name))) {
                return
            }
            result = savePreset(DBState.db, typed, true)
        }
        report(result, language.modulePresetSaved(name), typed)
    }

    function apply(name: string) {
        const result = applyModulePreset(DBState.db, name)
        if (result.kind === 'unreadable') {
            alertToast(language.modulePresetsUnreadable)
        } else if (result.kind === 'gone') {
            alertToast(language.modulePresetGone)
        } else if (result.kind === 'unchanged') {
            alertToast(language.modulePresetAlreadyOn(name, result.missing))
        } else {
            postUndoToast({
                text: language.modulePresetApplied(name, result.missing),
                actionLabel: language.uiCommon.undo,
                action: modulePresetUndoAction(result.before, result.after),
            })
        }
    }

    async function rename(name: string) {
        const typed = await alertInput(language.modulePresetRenamePrompt, [], name, { cancel: ALERT_INPUT_CANCEL })
        if (typed === ALERT_INPUT_CANCEL) {
            return
        }
        report(renamePreset(DBState.db, name, typed), language.modulePresetRenamed(normaliseAlias(typed).text), typed)
    }

    async function remove(name: string) {
        const clears = defaultsNaming(DBState.db, name)
        if (!await alertConfirm(language.modulePresetDeleteConfirm(name, clears.mobile, clears.desktop))) {
            return
        }
        report(deletePreset(DBState.db, name), language.modulePresetDeleted(name))
    }

    function choose(kind: DefaultKind, event: Event & { currentTarget: HTMLSelectElement }) {
        const picked = event.currentTarget.value
        report(setDefault(DBState.db, kind, picked === '' ? null : picked))
    }
</script>

<div class="mt-4 w-full max-w-full">
    <button class="flex items-center text-textcolor2 hover:text-textcolor cursor-pointer" aria-expanded={open} aria-controls="{uid}-body" onclick={() => { open = !open }}>
        {#if open}
            <ChevronDown size={18} class="mr-1" aria-hidden="true" />
        {:else}
            <ChevronRight size={18} class="mr-1" aria-hidden="true" />
        {/if}
        <span class="text-xl">{language.modulePresets}</span>
    </button>
    {#if open}
        <div id="{uid}-body" class="mt-2 flex flex-col border-selected border-1 rounded-md p-3">
            {#if read.kind === 'unreadable'}
                <div class="text-textcolor2">{language.modulePresetsUnreadable}</div>
            {:else}
                {#if presets.length === 0}
                    <div class="text-textcolor2">{language.modulePresetsEmpty}</div>
                {:else}
                    <ul class="flex flex-col">
                        {#each presets as preset, i (preset.name)}
                            <li class="flex flex-wrap items-center gap-x-2 gap-y-1 py-1 {i !== 0 ? 'border-t-1 border-selected' : ''}">
                                <span class="text-textcolor break-all">{preset.name}</span>
                                {#if preset.name === phoneDefault}
                                    <span class="text-sm text-textcolor2 rounded-sm ring-1 ring-borderc px-1">{language.modulePresetPhoneDefault}</span>
                                {/if}
                                {#if preset.name === pcDefault}
                                    <span class="text-sm text-textcolor2 rounded-sm ring-1 ring-borderc px-1">{language.modulePresetPcDefault}</span>
                                {/if}
                                <div class="grow flex justify-end">
                                    <button class="text-textcolor2 hover:text-textcolor mr-2 cursor-pointer" aria-label={language.modulePresetApplyLabel(preset.name)} use:tooltip={language.modulePresetApplyLabel(preset.name)} onclick={() => apply(preset.name)}>
                                        <Play size={18} aria-hidden="true" />
                                    </button>
                                    <button class="text-textcolor2 hover:text-textcolor mr-2 cursor-pointer" aria-label={language.modulePresetRenameLabel(preset.name)} use:tooltip={language.modulePresetRenameLabel(preset.name)} onclick={() => rename(preset.name)}>
                                        <SquarePen size={18} aria-hidden="true" />
                                    </button>
                                    <button class="text-textcolor2 hover:text-draculared cursor-pointer" aria-label={language.modulePresetDeleteLabel(preset.name)} use:tooltip={language.modulePresetDeleteLabel(preset.name)} onclick={() => remove(preset.name)}>
                                        <TrashIcon size={18} aria-hidden="true" />
                                    </button>
                                </div>
                            </li>
                        {/each}
                    </ul>
                {/if}

                <button class="mt-3 self-start text-textcolor2 hover:text-textcolor cursor-pointer" onclick={saveCurrent}>{language.modulePresetSaveCurrent}</button>

                {#if presets.length > 0}
                    <div class="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                        <div class="flex items-center gap-2">
                            <span id="{uid}-phone" class="text-textcolor2">{language.modulePresetPhoneDefault}</span>
                            <SelectInput size="sm" labelId="{uid}-phone" value={phoneDefault} onchange={(event) => choose('mobile', event)}>
                                <option value="">{language.none}</option>
                                {#each presets as preset (preset.name)}
                                    <option value={preset.name}>{preset.name}</option>
                                {/each}
                            </SelectInput>
                        </div>
                        <div class="flex items-center gap-2">
                            <span id="{uid}-pc" class="text-textcolor2">{language.modulePresetPcDefault}</span>
                            <SelectInput size="sm" labelId="{uid}-pc" value={pcDefault} onchange={(event) => choose('desktop', event)}>
                                <option value="">{language.none}</option>
                                {#each presets as preset (preset.name)}
                                    <option value={preset.name}>{preset.name}</option>
                                {/each}
                            </SelectInput>
                        </div>
                    </div>
                    <div class="mt-2 text-sm text-textcolor2">{language.modulePresetsHint}</div>
                {/if}
            {/if}
        </div>
    {/if}
</div>
