<script lang="ts">
    import { language } from "src/lang";
    import Accordion from "src/lib/UI/Accordion.svelte";
    import Check from "src/lib/UI/GUI/CheckInput.svelte";
    
    import { DBState } from 'src/ts/stores.svelte';
    import ChatFormatSettings from "./ChatFormatSettings.svelte";
    import OpenrouterProviderList from "src/lib/UI/OpenrouterProviderList.svelte";
    import { PlusIcon, TrashIcon } from "@lucide/svelte";
    import { getOpenRouterProviders } from 'src/ts/model/openrouter'
    import { OPENROUTER_LIST_ROWS } from 'src/ts/setting/providerPlacement'
</script>

<Accordion name={`OpenRouter ${language.settings}`} styled>
    <div class="flex items-center mb-4">
        <Check bind:check={DBState.db.openrouterFallback} name={language.openRouterFallback}/>
    </div>
    <div class="flex items-center mb-4">
        <Check bind:check={DBState.db.openrouterMiddleOut} name={language.openRouterMiddleOut}/>
    </div>
    <div class="flex items-center mb-4">
        <Check bind:check={DBState.db.useInstructPrompt} name={language.useInstructPrompt}/>
    </div>
    {#await getOpenRouterProviders()}
        {#each OPENROUTER_LIST_ROWS as row (row.id)}
            <Accordion name={language[row.labelKey]} help={row.helpKey} styled>
                <p>{language.loading}...</p>
            </Accordion>
        {/each}
    {:then openRouterProviders}
        {#each OPENROUTER_LIST_ROWS as row (row.id)}
            <Accordion name={language[row.labelKey]} help={row.helpKey} styled>
                {#each DBState.db.openrouterProvider?.[row.field] ?? [] as _, i}
                    <span class="text-textcolor mt-4">
                        {language.provider} {i + 1}
                    </span>
                    <OpenrouterProviderList bind:value={DBState.db.openrouterProvider[row.field][i]} options={openRouterProviders} />
                {/each}
                <div class="flex gap-2">
                    <button aria-label={language.add} class="bg-selected text-textcolor p-2 rounded-md" onclick={() => {
                        let value = DBState.db.openrouterProvider[row.field] ?? []
                        value.push('')
                        DBState.db.openrouterProvider[row.field] = value
                }}><PlusIcon aria-hidden="true" /></button>
                    <button aria-label={language.remove} class="border border-draculared text-draculared hover:bg-draculared hover:text-bgcolor p-2 rounded-md" onclick={() => {
                        let value = DBState.db.openrouterProvider[row.field] ?? []
                        value.pop()
                        DBState.db.openrouterProvider[row.field] = value
                }}><TrashIcon aria-hidden="true" /></button>
                </div>
            </Accordion>
        {/each}
    {/await}

    {#if DBState.db.useInstructPrompt}
        <ChatFormatSettings />
    {/if}
</Accordion>
