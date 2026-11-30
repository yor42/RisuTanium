<script lang="ts">
    import SelectInput from "src/lib/UI/GUI/SelectInput.svelte";
    import OptionInput from "src/lib/UI/GUI/OptionInput.svelte";
    import OptionalInput from "src/lib/UI/GUI/OptionalInput.svelte";
    import { OOBA_ARG_MODE_ROW, oobaArgLabel, oobaArgRowsForMode } from "src/ts/setting/oobaBlocks";
    
    import { DBState } from 'src/ts/stores.svelte';
    import CheckInput from "src/lib/UI/GUI/CheckInput.svelte";
    import { language } from "src/lang";
    import { PlusIcon, TrashIcon } from "@lucide/svelte";
    import TextInput from "src/lib/UI/GUI/TextInput.svelte";
    import Accordion from "src/lib/UI/Accordion.svelte";
    import ChatFormatSettings from "./ChatFormatSettings.svelte";
    import { fillLang } from "src/lang/fill";
    interface Props {
        instructionMode?: boolean;
    }

    let { instructionMode = false }: Props = $props();
    const uid = $props.id();
</script>

<Accordion name={fillLang(language.settingsPage.nameSettings, { name: 'Ooba' })} styled>
    {#if instructionMode}
        <ChatFormatSettings />
    {:else}
        <span class="text-textcolor" id="{uid}-mode">{fillLang(language.settingsPage.nameMode, { name: 'Ooba' })}</span>
        <SelectInput labelId="{uid}-mode" className="mt-2 mb-4" bind:value={DBState.db.reverseProxyOobaArgs.mode}>
            {#each OOBA_ARG_MODE_ROW.options as option (option.value)}
                <OptionInput value={option.value}>{option.label}</OptionInput>
            {/each}
        </SelectInput>
    {/if}
    <!-- name1 = user | name2 = bot --->
    {#each oobaArgRowsForMode(instructionMode, DBState.db.reverseProxyOobaArgs.mode) as row (row.key)}
        {@const label = oobaArgLabel(row, language.settingsPage)}
        <span class="text-textcolor" id="{uid}-{row.key}">{label}</span>
        <OptionalInput labelId="{uid}-{row.key}" {label} marginBottom={true} bind:value={DBState.db.reverseProxyOobaArgs[row.key]} numberMode={row.kind === 'number'} boolMode={row.kind === 'bool'} />
    {/each}

    
    {#if instructionMode}
        <div class="flex items-center mt-4">
            <CheckInput check={!!DBState.db.localStopStrings} name={language.customStopWords} onChange={() => {
                if(!DBState.db.localStopStrings){
                    DBState.db.localStopStrings = []
                }
                else{
                    DBState.db.localStopStrings = null
                }
            }} />
        </div>
        {#if DBState.db.localStopStrings}
            <div class="flex flex-col p-2 rounded-sm border border-selected mt-2 gap-1">
                <div class="p-2">
                    <button aria-label={language.add} class="font-medium flex justify-center items-center h-full cursor-pointer hover:text-textcolor2 w-full" onclick={() => {
                        let localStopStrings = DBState.db.localStopStrings
                        localStopStrings.push('')
                        DBState.db.localStopStrings = localStopStrings
                    }}><PlusIcon aria-hidden="true" /></button>
                </div>
                {#each DBState.db.localStopStrings as stopString, i}
                    <div class="flex w-full">
                        <div class="grow">
                            <TextInput label={language.customStopWords} marginBottom bind:value={DBState.db.localStopStrings[i]} fullwidth fullh/>
                        </div>
                        <div>
                            <button aria-label={language.remove} class="font-medium flex justify-center items-center h-full cursor-pointer hover:text-textcolor2 w-full" onclick={() => {
                                let localStopStrings = DBState.db.localStopStrings
                                localStopStrings.splice(i, 1)
                                DBState.db.localStopStrings = localStopStrings
                            }}><TrashIcon aria-hidden="true" /></button>
                        </div>
                    </div>
                {/each}
            </div>
        {/if}
    {/if}
</Accordion>