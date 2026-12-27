<script lang="ts">
    import { warnOnReject } from "src/ts/warnOnReject";
    import Check from "src/lib/UI/GUI/CheckInput.svelte";
    import { language } from "src/lang";
    import { downloadNotice } from "src/ts/exportNotice";
    import { fillLang } from "src/lang/fill";
    import Help from "src/lib/Others/Help.svelte";
    import { readPickedFileBytes, selectSingleFile, selectSingleFileObject } from "src/ts/util";
    import { reportRefusedAssets } from "src/ts/storage/pickedAssetLimit";
    import { DBState, selectedCharID } from 'src/ts/stores.svelte';
    import { saveAsset, downloadFile, pickedAssetLimitBytes } from "src/ts/globalApi.svelte";
    import { requestWavespeedModels } from "src/ts/process/wavespeedModels";
    import { wavespeedLorasToWrite } from "src/ts/process/wavespeedLoraSync";
    import { isKeyReadStop, serviceKey } from 'src/ts/connections/serviceKeys';
    import { slotConnection } from 'src/ts/connections/connections';
    import { connectionHasKey } from 'src/ts/connections/keyAccess';
    import { beginBusy } from "src/ts/process/memory/busyActions";
    import { isMobile, isTauri } from "src/ts/platform"
    import NumberInput from "src/lib/UI/GUI/NumberInput.svelte";
    import TextInput from "src/lib/UI/GUI/TextInput.svelte";
    import SlotKeyField from "src/lib/SettingsShell/connections/SlotKeyField.svelte";
    import ConnectionsLink from "src/lib/SettingsShell/connections/ConnectionsLink.svelte";
    import ServiceConnectionRow from "src/lib/SettingsShell/connections/ServiceConnectionRow.svelte";
    import SelectInput from "src/lib/UI/GUI/SelectInput.svelte";
    import OptionInput from "src/lib/UI/GUI/OptionInput.svelte";
    import SliderInput from "src/lib/UI/GUI/SliderInput.svelte";
    import { useCharImageLookups } from "src/ts/media/charImageLookups";
    import Accordion from "src/lib/UI/Accordion.svelte";
    import CheckInput from "src/lib/UI/GUI/CheckInput.svelte";
    import TextAreaInput from "src/lib/UI/GUI/TextAreaInput.svelte";
    import { untrack } from "svelte";
    import { tokenizePreset } from "src/ts/process/prompt";
    import { getCharToken } from "src/ts/tokenizer";
    import { PlusIcon, PencilIcon, TrashIcon, DownloadIcon, HardDriveUploadIcon, CopyIcon } from "@lucide/svelte";
    import { alertError, alertInput, alertConfirm, alertNormal } from "src/ts/alert";
    import { importHypaV3PresetFile } from "src/ts/process/memory/hypaV3PresetImport";
    import {
        addHypaV3Preset,
        clampHypaV3Ratios,
        deleteHypaV3Preset,
        duplicateHypaV3Preset,
        hypaV3PresetFileOf,
        renameHypaV3Preset,
    } from "src/ts/process/memory/hypaV3Presets";
    import { chroMemoryOn, legacyEngineFields, memoryEngineOf, setMemoryEngine, type MemoryEngine } from "src/ts/process/memory/memoryEngine";
    import { dropVectorsUnlessWanted } from "src/ts/process/memory/chroMemory/vectorPersist";
    import { budgetInputValue, customLoreFloorOf, defaultBudgetTokens, LORE_RECALL_CAP_DEFAULT, loreRecallCapInputValue, normalizeBudgetInput, normalizeLoreFloor, queryWaitMsOf, waitMsFromSeconds, writeLtmSettings } from "src/ts/process/memory/chroMemory/settings";
    import { QUERY_TIMEOUT_MS } from "src/ts/process/memory/chroMemory/dense";
    import { LORE_CUSTOM_FLOOR_START } from "src/ts/process/memory/chroMemory/loreDense";
    import { chroLoreTrace } from "src/ts/process/memory/chroMemory/traceStore";
    import { isLocalEmbeddingModel } from "src/ts/process/memory/chroMemory/loreStatus";
    import { DEFAULT_HYPA_MODEL } from "src/ts/process/memory/embeddingModels";
    import LocalModelsOnPhone from "./LocalModelsOnPhone.svelte";

    // One hold per reference image; they end with the page.
    const lookups = useCharImageLookups();

    let lv = $derived(legacyEngineFields(DBState.db))
    const decisionConnection = $derived(slotConnection(DBState.db, 'openrouterKey'))
    let submenu = $state(DBState.db.useLegacyGUI ? -1 : 0);
    const uid = $props.id()

    // Only text that parses as JSON replaces the stored workflow; anything else
    // keeps the current workflow and shows an error.
    async function importComfyWorkflow() {
        const file = await selectSingleFile(['json'])
        if (!file) {
            return
        }
        const text = new TextDecoder().decode(file.data)
        try {
            JSON.parse(text)
        } catch {
            alertError(language.comfyWorkflowInvalidJson)
            return
        }
        DBState.db.comfyConfig.workflow = text
    }

    // HypaV3
    // Each effect tracks only its own field, so the field passed to the clamp is the one the
    // user just edited and the other ratio yields. A preset switch runs all three.
    $effect(() => {
        const settings = DBState.db.hypaV3Presets?.[DBState.db.hypaV3PresetId]?.settings;

        if (!settings) return;

        void settings.similarMemoryRatio;

        untrack(() => clampHypaV3Ratios(settings, 'similar'));
    });

    $effect(() => {
        const settings = DBState.db.hypaV3Presets?.[DBState.db.hypaV3PresetId]?.settings;

        if (!settings) return;

        void settings.recentMemoryRatio;

        untrack(() => clampHypaV3Ratios(settings, 'recent'));
    });

    $effect(() => {
        const settings = DBState.db.hypaV3Presets?.[DBState.db.hypaV3PresetId]?.settings;

        if (!settings) return;

        void settings.memoryTokensRatio;
        void settings.extraSummarizationRatio;

        untrack(() => clampHypaV3Ratios(settings, 'memoryTokens'));
    });

    async function getMaxMemoryRatio(): Promise<number> {
        const promptTemplateToken = await tokenizePreset(DBState.db.promptTemplate);
        const char = DBState.db.characters[$selectedCharID];
        const charToken = await getCharToken(char);
        const maxLoreToken = char.loreSettings?.tokenBudget ?? DBState.db.loreBookToken;
        const maxResponse = DBState.db.maxResponse;
        const requiredToken = promptTemplateToken + charToken.persistant + Math.min(charToken.dynamic, maxLoreToken) + maxResponse * 3;
        const maxContext = DBState.db.maxContext;

        if (maxContext === 0) {
            return 0;
        }

        const maxMemoryRatio = Math.max((maxContext - requiredToken) / maxContext, 0);

        return parseFloat(maxMemoryRatio.toFixed(2));
    }
    // End HypaV3

    // wavespeed
    interface WavespeedModel {
        model_id: string;
        name: string;
        base_price: number;
        supportsImageInput: boolean;
        supportsLoras: boolean;
    }
    interface LoraItem {
        path: string;
        scale: number;
    }
    let wavespeedModels = $state<WavespeedModel[]>([]);
    let isWavespeedLoading = $state(false);
    let wavespeedSearchQuery = $state("");
    const MIN_LORA_SLOTS = 3;

    // Seeds the editable slots from the stored list, as fresh objects, padded with empty slots, so a visit that
    // edits nothing syncs back exactly what is stored.
    function seedWavespeedLoras(): LoraItem[] {
        const seeded: LoraItem[] = (DBState.db.wavespeedImage?.loras ?? []).map(item => ({
            path: item.path,
            scale: item.scale
        }));
        while (seeded.length < MIN_LORA_SLOTS) {
            seeded.push({ path: "", scale: 1.0 });
        }
        return seeded;
    }

    let wavespeedLoras = $state<LoraItem[]>(seedWavespeedLoras());

    /**
     * Fetch models from WaveSpeed API dynamically
     * https://wavespeed.ai/docs/docs-common-api/models
     */
    async function fetchWavespeedModels() {
        let storedKey: string;
        try {
            storedKey = await serviceKey('wavespeedImage.key', DBState.db);
        } catch (error) {
            if (isKeyReadStop(error)) {
                alertError(error.message);
                return [];
            }
            throw error;
        }
        if (storedKey.trim() === '') {
            alertError(language.errors.wavespeedKeyMissing);
            return [];
        }

        isWavespeedLoading = true;
        try {
            const result = await requestWavespeedModels(storedKey);

            if (!result.ok || !result.data) {
                alertError('Failed to fetch WaveSpeed models');
                return;
            }

            let responseData;
            try {
                responseData = typeof result.data === 'string' ? JSON.parse(result.data) : result.data;
            } catch (e) {
                alertError(language.errors.wavespeedParseFailed);
                return;
            }

            if (responseData.code !== 200 || !Array.isArray(responseData.data)) {
                alertError(language.errors.wavespeedInvalidResponse);
                return;
            }

            // Filter, transform, and sort models by name
            const filteredModels: WavespeedModel[] = responseData.data
              .filter((model: any) =>
                model.type === 'text-to-image' || model.type === 'image-to-image'
              )
              .map((model: any) => {
                  // Check if model supports LoRAs
                  const supportsLoras = model.api_schema?.api_schemas?.some((schema: any) =>
                    schema.request_schema?.properties?.loras !== undefined
                  ) ?? false;

                  return {
                      model_id: model.model_id,
                      name: model.name,
                      base_price: model.base_price,
                      type: model.type,
                      supportsImageInput: model.type === 'image-to-image',
                      supportsLoras: supportsLoras,
                  };
              })
              .sort((a, b) => a.name.localeCompare(b.model_id));

            wavespeedModels = filteredModels;
            alertNormal(fillLang(language.alerts.wavespeedModelsLoaded, { count: filteredModels.length }));
        } catch (error) {
            if (isKeyReadStop(error)) {
                alertError(error.message);
            } else {
                alertError(fillLang(language.errors.fetchModelsFailed, { error: `${error}` }));
            }
        } finally {
            isWavespeedLoading = false;
        }
    }

    /**
     * Handle model selection change
     */
    function handleModelChange() {
        const selectedModel = wavespeedModels.find(m => m.model_id === DBState.db.wavespeedImage.model);

        // Reset reference_mode for text-to-image models
        if (selectedModel?.supportsImageInput) {
            DBState.db.wavespeedImage.reference_mode = '';
            DBState.db.wavespeedImage.reference_image = undefined;
            DBState.db.wavespeedImage.reference_base64image = undefined;
        }

        // Reset loras if model doesn't support them
        if (!selectedModel?.supportsLoras) {
            DBState.db.wavespeedImage.loras = undefined;
        }
    }

    /**
     * Get display name for a WaveSpeed model
     * @param model - The model to get display name for
     */
    function getModelDisplayName(model: WavespeedModel): string {
        const imageInputIcon = model.supportsImageInput ? '✓' : '✗';
        const loraIcon = model.supportsLoras ? '✓' : '✗';
        return fillLang(language.settingsPage.wavespeedModelLabel, {
            name: model.name,
            price: model.base_price,
            imageIcon: imageInputIcon,
            loraIcon: loraIcon,
        });
    }

    /**
     * Filter and sort models based on search query
     */
    function getFilteredModels(): WavespeedModel[] {
        if (wavespeedSearchQuery === "") return wavespeedModels;

        const searchTerms = wavespeedSearchQuery.toLowerCase().trim().split(/\s+/);
        return wavespeedModels.filter(model => {
            const modelText = (model.name + " " + model.model_id).toLowerCase();
            return searchTerms.every(term => modelText.includes(term));
        });
    }

    $effect(() => {
        // Sync loras to DB, filtering out empty URLs
        if (DBState.db.wavespeedImage) {
            const toWrite = wavespeedLorasToWrite(wavespeedLoras, untrack(() => DBState.db.wavespeedImage.loras));
            if (toWrite !== null) {
                DBState.db.wavespeedImage.loras = toWrite;
            }
        }
    });
    // End wavespeed
</script>
<h2 class="mb-2 text-2xl font-bold mt-2">{language.otherBots}</h2>


{#if submenu !== -1}
    <div class="flex w-full rounded-md border border-darkborderc mb-4">
        <button onclick={() => {
            submenu = 0
        }} class="p-2 flex-1 border-r border-darkborderc" class:bg-darkbutton={submenu === 0}>
            <span>{language.longTermMemory}</span>
        </button>
        <button onclick={() => {
            submenu = 1
        }} class="p2 flex-1 border-r border-darkborderc" class:bg-darkbutton={submenu === 1}>
            <span>TTS</span>
        </button>
        <button onclick={() => {
            submenu = 2
        }} class="p-2 flex-1 border-r border-darkborderc" class:bg-darkbutton={submenu === 2}>
            <span>{language.emotionImage}</span>
        </button>
        <button onclick={() => {
            submenu = 3
        }} class="p-2 flex-1" class:bg-darkbutton={submenu === 3}>
            <span>{language.imageGeneration}</span>
        </button>
    </div>
{/if}

{#if submenu === 3 || submenu === -1}
    <Accordion name={language.imageGeneration} styled disabled={submenu !== -1}>
        <span class="text-textcolor mt-2"><span id="{uid}-v1">{language.imageGeneration} {language.provider}</span> <Help key="sdProvider"/></span>
        <SelectInput labelId="{uid}-v1" className="mt-2 mb-4" bind:value={DBState.db.sdProvider}>
            <OptionInput value="" >{language.none}</OptionInput>
            <OptionInput value="webui" >Stable Diffusion WebUI</OptionInput>
            <OptionInput value="novelai" >Novel AI</OptionInput>
            <OptionInput value="dalle" >Dall-E</OptionInput>
            <OptionInput value="stability" >Stability API</OptionInput>
            <OptionInput value="fal" >Fal.ai</OptionInput>
            <OptionInput value="comfyui" >ComfyUI</OptionInput>
            <OptionInput value="Imagen" >Imagen</OptionInput>
            <OptionInput value="openai-compat" >OpenAI Compatible</OptionInput>
            <OptionInput value="wavespeed" >WaveSpeedAI</OptionInput>

            <!-- Legacy -->
            {#if DBState.db.sdProvider === 'comfy'}
                <OptionInput value="comfy" >ComfyUI (Legacy)</OptionInput>
            {/if}
        </SelectInput>

        {#if DBState.db.sdProvider === 'webui'}
        <span class="text-draculared text-xs mb-2">{language.settingsPage.webuiApiFlag}</span>
            <span class="text-draculared text-xs mb-2">{language.settingsPage.webuiAgplNotice}</span>
            {#if !isTauri}
                <span class="text-draculared text-xs mb-2">{language.settingsPage.webuiTunnelNotice}</span>
            {/if}
            <span class="text-textcolor mt-2" id="{uid}-f1">WebUI {language.providerURL}</span>
            <TextInput labelId="{uid}-f1" size="sm" marginBottom placeholder="https://..." bind:value={DBState.db.webUiUrl}/>
            <span class="text-textcolor" id="{uid}-v2">Steps</span>
            <NumberInput labelId="{uid}-v2" size="sm" marginBottom min={0} max={100} bind:value={DBState.db.sdSteps}/>

            <span class="text-textcolor" id="{uid}-v3">CFG Scale</span>
            <NumberInput labelId="{uid}-v3" size="sm" marginBottom min={0} max={20} bind:value={DBState.db.sdCFG}/>

            <span class="text-textcolor" id="{uid}-v4">{language.settingsPage.width}</span>
            <NumberInput labelId="{uid}-v4" size="sm" marginBottom min={0} max={2048} bind:value={DBState.db.sdConfig.width}/>
            <span class="text-textcolor" id="{uid}-v5">{language.settingsPage.height}</span>
            <NumberInput labelId="{uid}-v5" size="sm" marginBottom min={0} max={2048} bind:value={DBState.db.sdConfig.height}/>
            <span class="text-textcolor" id="{uid}-f2">Sampler</span>
            <TextInput labelId="{uid}-f2" size="sm" marginBottom bind:value={DBState.db.sdConfig.sampler_name}/>

            <div class="flex items-center mt-2">
                <Check bind:check={DBState.db.sdConfig.enable_hr} name={fillLang(language.settingsPage.enableName, { name: 'Hires' })}/>
            </div>
            {#if DBState.db.sdConfig.enable_hr === true}
                <span class="text-textcolor" id="{uid}-v6">denoising_strength</span>
                <NumberInput labelId="{uid}-v6" size="sm" marginBottom  min={0} max={10} bind:value={DBState.db.sdConfig.denoising_strength}/>
                <span class="text-textcolor" id="{uid}-v7">hr_scale</span>
                <NumberInput labelId="{uid}-v7" size="sm" marginBottom  min={0} max={10} bind:value={DBState.db.sdConfig.hr_scale}/>
                <span class="text-textcolor" id="{uid}-f3">Upscaler</span>
                <TextInput labelId="{uid}-f3" size="sm" marginBottom bind:value={DBState.db.sdConfig.hr_upscaler}/>
            {/if}
        {/if}

        {#if DBState.db.sdProvider === 'novelai'}
            <span class="text-textcolor mt-2" id="{uid}-f4">Novel AI {language.providerURL}</span>
            <TextInput labelId="{uid}-f4" size="sm" marginBottom placeholder="https://image.novelai.net" bind:value={DBState.db.NAIImgUrl}/>
            <span class="text-textcolor" id="{uid}-f5">{language.apiKey}</span>
            <SlotKeyField keySlot={'NAIApiKey'} labelId="{uid}-f5" placeholder="pst-..." marginBottom />
            <ServiceConnectionRow service="NAIApiKey" />

            <span class="text-textcolor" id="{uid}-v8">{language.model}</span>
            <SelectInput labelId="{uid}-v8" className="mb-4" bind:value={DBState.db.NAIImgModel} >
                <OptionInput value="nai-diffusion-5-full" >nai-diffusion-5-full</OptionInput>
                <OptionInput value="nai-diffusion-5-full-medium" >nai-diffusion-5-full-medium</OptionInput>
                <OptionInput value="nai-diffusion-5-curated" >nai-diffusion-5-curated</OptionInput>
                <OptionInput value="nai-diffusion-4-5-full" >nai-diffusion-4-5-full</OptionInput>
                <OptionInput value="nai-diffusion-4-5-curated" >nai-diffusion-4-5-curated</OptionInput>
                <OptionInput value="nai-diffusion-4-full" >nai-diffusion-4-full</OptionInput>
                <OptionInput value="nai-diffusion-4-curated-preview" >nai-diffusion-4-curated-preview</OptionInput>
                <OptionInput value="nai-diffusion-3" >nai-diffusion-3</OptionInput>
                <OptionInput value="nai-diffusion-furry-3" >nai-diffusion-furry-3</OptionInput>
            </SelectInput>

            <span class="text-textcolor" id="{uid}-v9">{language.settingsPage.width}</span>
            <NumberInput labelId="{uid}-v9" size="sm" marginBottom min={0} max={2048} bind:value={DBState.db.NAIImgConfig.width}/>
            <span class="text-textcolor" id="{uid}-v10">{language.settingsPage.height}</span>
            <NumberInput labelId="{uid}-v10" size="sm" marginBottom min={0} max={2048} bind:value={DBState.db.NAIImgConfig.height}/>
            <span class="text-textcolor" id="{uid}-v11">Sampler</span>

            {#if DBState.db.NAIImgModel === 'nai-diffusion-4-full'
            || DBState.db.NAIImgModel === 'nai-diffusion-4-curated-preview'
            || DBState.db.NAIImgModel === 'nai-diffusion-4-5-full'
            || DBState.db.NAIImgModel === 'nai-diffusion-4-5-curated'}
                <SelectInput labelId="{uid}-v11" className="mb-4" bind:value={DBState.db.NAIImgConfig.sampler}>
                    <OptionInput value="k_euler_ancestral" >Euler Ancestral</OptionInput>
                    <OptionInput value="k_dpmpp_2s_ancestral" >DPM++ 2S Ancestral</OptionInput>
                    <OptionInput value="k_dpmpp_2m_sde" >DPM++ 2M SDE</OptionInput>
                    <OptionInput value="k_euler" >Euler</OptionInput>
                    <OptionInput value="k_dpmpp_2m" >DPM++ 2M</OptionInput>
                    <OptionInput value="k_dpmpp_sde" >DPM++ SDE</OptionInput>
                </SelectInput>
            {:else}
                <SelectInput labelId="{uid}-v11" className="mb-4" bind:value={DBState.db.NAIImgConfig.sampler}>
                    <OptionInput value="k_euler_ancestral" >Euler Ancestral</OptionInput>
                    <OptionInput value="k_dpmpp_2s_ancestral" >DPM++ 2S Ancestral</OptionInput>
                    <OptionInput value="k_dpmpp_sde" >DPM++ SDE</OptionInput>
                    <OptionInput value="k_euler" >Euler</OptionInput>
                    <OptionInput value="k_dpmpp_2m" >DPM++ 2M</OptionInput>
                    <OptionInput value="k_dpmpp_2s" >DPM++ 2S</OptionInput>
                    <OptionInput value="ddim_v3" >DDIM</OptionInput>
                </SelectInput>
            {/if}

            <span class="text-textcolor" id="{uid}-v12">Noise Schedule</span>
            <SelectInput labelId="{uid}-v12" className="mb-4" bind:value={DBState.db.NAIImgConfig.noise_schedule}>
                <OptionInput value="native" >native</OptionInput>
                <OptionInput value="karras" >karras</OptionInput>
                <OptionInput value="exponential" >exponential</OptionInput>
                <OptionInput value="polyexponential" >polyexponential</OptionInput>
            </SelectInput>

            <span class="text-textcolor" id="{uid}-v13">steps</span>
            <NumberInput labelId="{uid}-v13" size="sm" marginBottom min={0} max={2048} bind:value={DBState.db.NAIImgConfig.steps}/>
            <span class="text-textcolor" id="{uid}-v14">CFG scale</span>
            <NumberInput labelId="{uid}-v14" size="sm" marginBottom min={0} max={2048} bind:value={DBState.db.NAIImgConfig.scale}/>
            <span class="text-textcolor" id="{uid}-v15">CFG rescale</span>
            <NumberInput labelId="{uid}-v15" size="sm" marginBottom min={0} max={1} bind:value={DBState.db.NAIImgConfig.cfg_rescale}/>

            <span class="text-textcolor" id="{uid}-v16">{language.settingsPage.imageReference}</span>
            <SelectInput labelId="{uid}-v16" className="mb-4" bind:value={DBState.db.NAIImgConfig.reference_mode}>
                <OptionInput value="" >{language.none}</OptionInput>
                <OptionInput value="vibe" >{language.settingsPage.vibeTransfer}</OptionInput>
                {#if DBState.db.NAIImgModel === 'nai-diffusion-4-5-full' || DBState.db.NAIImgModel === 'nai-diffusion-4-5-curated'}
                    <OptionInput value="character" >{language.settingsPage.characterReference}</OptionInput>
                {/if}
            </SelectInput>

            {#if DBState.db.NAIImgConfig.reference_mode === 'vibe'}
                <div class="relative">
                <button class="mb-4" onclick={async () => {
                    const file = await selectSingleFile(['naiv4vibe'])
                    if(!file){
                        return null
                    }
                    try {
                        const vibeData = JSON.parse(new TextDecoder().decode(file.data))
                        if (vibeData.version !== 1 || vibeData.identifier !== "novelai-vibe-transfer") {
                            alertError(language.errors.invalidVibeFile)
                            return
                        }

                        // Store the vibe data
                        DBState.db.NAIImgConfig.vibe_data = vibeData

                        // Set the thumbnail as preview image for display
                        if (vibeData.thumbnail) {
                            // Clear the array and add the thumbnail
                            DBState.db.NAIImgConfig.reference_image_multiple = [];

                            // Set default model selection based on current model
                            if (DBState.db.NAIImgModel.includes('nai-diffusion-4-full')) {
                                DBState.db.NAIImgConfig.vibe_model_selection = 'v4full';
                            } else if (DBState.db.NAIImgModel.includes('nai-diffusion-4-curated')) {
                                DBState.db.NAIImgConfig.vibe_model_selection = 'v4curated';
                            } else if (DBState.db.NAIImgModel.includes('nai-diffusion-4-5-full')) { 
                                DBState.db.NAIImgConfig.vibe_model_selection = 'v4-5full';
                            } else if (DBState.db.NAIImgModel.includes('nai-diffusion-4-5-curated')) {
                                DBState.db.NAIImgConfig.vibe_model_selection = 'v4-5curated';
                            }

                            // Set InfoExtracted to the first value for the selected model
                            const selectedModel = DBState.db.NAIImgConfig.vibe_model_selection;
                            if (selectedModel && vibeData.encodings[selectedModel]) {
                                const encodings = vibeData.encodings[selectedModel];
                                const firstKey = Object.keys(encodings)[0];
                                if (firstKey) {
                                    DBState.db.NAIImgConfig.InfoExtracted = Number(encodings[firstKey].params.information_extracted);
                                }
                            }
                        }

                        // Initialize reference_strength_multiple if not set
                        if (!DBState.db.NAIImgConfig.reference_strength_multiple || !Array.isArray(DBState.db.NAIImgConfig.reference_strength_multiple)) {
                            DBState.db.NAIImgConfig.reference_strength_multiple = [0.7];
                        }
                    } catch (error) {
                        alertError(fillLang(language.errors.vibeParseFailed, { error: `${error}` }))
                    }
                }}>
                    {#if !DBState.db.NAIImgConfig.vibe_data || !DBState.db.NAIImgConfig.vibe_data.thumbnail}
                        <div class="rounded-md h-20 w-20 shadow-lg bg-textcolor2 cursor-pointer hover:text-textcolor flex items-center justify-center">
                            <span class="text-sm">{language.settingsPage.uploadVibe}</span>
                        </div>
                    {:else}
                        <img src={DBState.db.NAIImgConfig.vibe_data.thumbnail} alt={language.settingsPage.vibePreviewAlt} class="rounded-md h-40 shadow-lg bg-textcolor2 cursor-pointer hover:text-textcolor" />
                    {/if}
                </button>

                {#if DBState.db.NAIImgConfig.vibe_data}
                    <button 
                        onclick={() => {
                            DBState.db.NAIImgConfig.vibe_data = undefined;
                            DBState.db.NAIImgConfig.vibe_model_selection = undefined;
                        }}
                        class="absolute top-2 right-2 bg-bgcolor border border-draculared text-draculared hover:bg-draculared hover:text-bgcolor font-bold py-1 px-2 rounded-sm"
                    >
                        {language.settingsPage.deleteButton}
                    </button>
                {/if}

                </div>

                {#if DBState.db.NAIImgConfig.vibe_data}

                    <span class="text-textcolor" id="{uid}-v17">Vibe Model</span>
                    <SelectInput labelId="{uid}-v17" className="mb-2" bind:value={DBState.db.NAIImgConfig.vibe_model_selection} onchange={(e) => {
                        // When vibe model changes, set InfoExtracted to the first value
                        if (DBState.db.NAIImgConfig.vibe_data?.encodings &&
                            DBState.db.NAIImgConfig.vibe_model_selection &&
                            DBState.db.NAIImgConfig.vibe_data.encodings[DBState.db.NAIImgConfig.vibe_model_selection]) {
                            const encodings = DBState.db.NAIImgConfig.vibe_data.encodings[DBState.db.NAIImgConfig.vibe_model_selection];
                            const firstKey = Object.keys(encodings)[0];
                            if (firstKey) {
                                DBState.db.NAIImgConfig.InfoExtracted = Number(encodings[firstKey].params.information_extracted);
                            }
                        }
                    }}>
                        {#if DBState.db.NAIImgConfig.vibe_data.encodings?.v4full}
                            <OptionInput value="v4full">nai-diffusion-4-full</OptionInput>
                        {/if}
                        {#if DBState.db.NAIImgConfig.vibe_data.encodings?.v4curated}
                            <OptionInput value="v4curated">nai-diffusion-4-curated</OptionInput>
                        {/if}
                        {#if DBState.db.NAIImgConfig.vibe_data.encodings?.['v4-5full']}
                            <OptionInput value="v4-5full">nai-diffusion-4-5-full</OptionInput>
                        {/if}
                        {#if DBState.db.NAIImgConfig.vibe_data.encodings?.['v4-5curated']}
                            <OptionInput value="v4-5curated">nai-diffusion-4-5-curated</OptionInput>
                        {/if}
                    </SelectInput>

                    <span class="text-textcolor" id="{uid}-v18">Information Extracted</span>
                    <SelectInput labelId="{uid}-v18" className="mb-2" bind:value={DBState.db.NAIImgConfig.InfoExtracted}>
                        {#if DBState.db.NAIImgConfig.vibe_model_selection && DBState.db.NAIImgConfig.vibe_data.encodings[DBState.db.NAIImgConfig.vibe_model_selection]}
                            {#each Object.entries(DBState.db.NAIImgConfig.vibe_data.encodings[DBState.db.NAIImgConfig.vibe_model_selection]) as [key, value]}
                                <OptionInput value={value.params.information_extracted}>{value.params.information_extracted}</OptionInput>
                            {/each}
                        {/if}
                    </SelectInput>

                    <span class="text-textcolor" id="{uid}-v19">Reference Strength Multiple</span>
                    <SliderInput labelId="{uid}-v19" marginBottom min={0} max={1} step={0.1} fixed={2} bind:value={DBState.db.NAIImgConfig.reference_strength_multiple[0]} />
                {/if}
            {/if}

            {#if DBState.db.NAIImgConfig.reference_mode === 'character' && 
                (DBState.db.NAIImgModel === 'nai-diffusion-4-5-full' || DBState.db.NAIImgModel === 'nai-diffusion-4-5-curated')}
                
                <div class="relative">
                    <button class="mb-2" onclick={async () => {
                        const imgFile = await selectSingleFileObject([
                            'jpg',
                            'jpeg',
                            'png',
                            'webp'
                        ])
                        if(!imgFile){
                            return null
                        }
                        const limit = await pickedAssetLimitBytes()
                        if(imgFile.size > limit){
                            reportRefusedAssets([imgFile], limit)
                            return null
                        }

                        const imageData = await readPickedFileBytes(imgFile);

                        DBState.db.NAIImgConfig.character_base64image = Buffer.from(imageData).toString('base64');
                        const busy = beginBusy('imageAdd')
                        try {
                            const saveId = await saveAsset(imageData)
                            DBState.db.NAIImgConfig.character_image = saveId
                        } finally {
                            busy.end()
                        }
                        console.log('Character image set:', DBState.db.NAIImgConfig.character_image)
                    }}>
                        {#if !DBState.db.NAIImgConfig.character_image || DBState.db.NAIImgConfig.character_image === ''}
                            <div class="rounded-md h-20 w-20 shadow-lg bg-textcolor2 cursor-pointer hover:text-textcolor flex items-center justify-center">
                                <span class="text-sm">{language.settingsPage.uploadImage}</span>
                            </div>
                        {:else}
                            {#await warnOnReject('OtherBotSettings: NAI character image rejected', lookups.get('naiCharacter', DBState.db.NAIImgConfig.character_image, 'plain'))}
                                <div class="rounded-md h-20 w-20 shadow-lg bg-textcolor2 cursor-pointer hover:text-textcolor flex items-center justify-center">
                                    <span class="text-sm">{language.settingsPage.uploadingImage}</span>
                                </div>
                            {:then im}
                                <img src={im} class="rounded-md h-40 shadow-lg bg-textcolor2 cursor-pointer hover:text-textcolor" alt={language.settingsPage.basePreviewAlt}/>
                            {:catch}
                                <div class="rounded-md h-20 w-20 shadow-lg bg-textcolor2 cursor-pointer hover:text-textcolor flex items-center justify-center"></div>
                            {/await}
                        {/if}
                    </button>

                    {#if DBState.db.NAIImgConfig.character_image && DBState.db.NAIImgConfig.character_image !== ''}
                        <button 
                            onclick={() => {
                                DBState.db.NAIImgConfig.character_image = undefined;
                                DBState.db.NAIImgConfig.character_base64image = undefined;
                            }}
                            class="absolute top-2 right-2 bg-bgcolor border border-draculared text-draculared hover:bg-draculared hover:text-bgcolor font-bold py-1 px-2 rounded-sm"
                        >
                            {language.settingsPage.deleteButton}
                        </button>
                    {/if}
                </div>

                <span class="text-textcolor2 text-xs mb-2 block">{language.settingsPage.leaveBlankDefaultImage}</span>

                <Check className="mb-4" bind:check={DBState.db.NAIImgConfig.style_aware} name="Style Aware"/>

            {/if}

            
            

            {#if (DBState.db.NAIImgModel === 'nai-diffusion-3' || DBState.db.NAIImgModel === 'nai-diffusion-furry-3' || DBState.db.NAIImgModel === 'nai-diffusion-2')
            && DBState.db.NAIImgConfig.sampler !== 'ddim_v3'}
                <Check bind:check={DBState.db.NAIImgConfig.sm} name="Use SMEA"/>
            {/if}

            {#if DBState.db.NAIImgModel === 'nai-diffusion-3' && DBState.db.NAIImgConfig.sampler !== 'ddim_v3'}
                <Check bind:check={DBState.db.NAIImgConfig.sm_dyn} name='Use DYN'/>
            {/if}

            {#if DBState.db.NAIImgModel === 'nai-diffusion-4-5-full' || DBState.db.NAIImgModel === 'nai-diffusion-4-5-curated' 
            || DBState.db.NAIImgModel === 'nai-diffusion-4-full' || DBState.db.NAIImgModel === 'nai-diffusion-4-curated-preview'
            || DBState.db.NAIImgModel === 'nai-diffusion-3' || DBState.db.NAIImgModel === 'nai-diffusion-furry-3'}
                <Check bind:check={DBState.db.NAIImgConfig.variety_plus} name="Variety+"/>
            {/if}

            {#if DBState.db.NAIImgModel === 'nai-diffusion-3' || DBState.db.NAIImgModel === 'nai-diffusion-furry-3' || DBState.db.NAIImgModel === 'nai-diffusion-2'}
                <Check bind:check={DBState.db.NAIImgConfig.decrisp} name="Decrisp"/>
            {/if}

            {#if DBState.db.NAIImgModel === 'nai-diffusion-4-full'
            || DBState.db.NAIImgModel === 'nai-diffusion-4-curated-preview'}
                <Check bind:check={DBState.db.NAIImgConfig.legacy_uc} name='Use legacy uc'/>
            {/if}
                
            <Check className="mt-4 mb-4" bind:check={DBState.db.NAII2I} name={fillLang(language.settingsPage.enableName, { name: 'I2I' })}/>
            
            {#if DBState.db.NAII2I}
                <div class="relative">
                    <button class="mb-2" onclick={async () => {
                        const imgFile = await selectSingleFileObject([
                            'jpg',
                            'jpeg',
                            'png',
                            'webp'
                        ])
                        if(!imgFile){
                            return null
                        }
                        const limit = await pickedAssetLimitBytes()
                        if(imgFile.size > limit){
                            reportRefusedAssets([imgFile], limit)
                            return null
                        }
                        const imgData = await readPickedFileBytes(imgFile)
                        DBState.db.NAIImgConfig.base64image = Buffer.from(imgData).toString('base64');
                        const busy = beginBusy('imageAdd')
                        try {
                            const saveId = await saveAsset(imgData)
                            DBState.db.NAIImgConfig.image = saveId
                        } finally {
                            busy.end()
                        }
                    }}>
                        {#if !DBState.db.NAIImgConfig.image || DBState.db.NAIImgConfig.image === ''}
                            <div class="rounded-md h-20 w-20 shadow-lg bg-textcolor2 cursor-pointer hover:text-textcolor flex items-center justify-center">
                                <span class="text-sm">{language.settingsPage.uploadImage}</span>
                            </div>
                        {:else}
                            {#await warnOnReject('OtherBotSettings: NAI base image rejected', lookups.get('naiBase', DBState.db.NAIImgConfig.image, 'plain'))}
                                <div class="rounded-md h-20 w-20 shadow-lg bg-textcolor2 cursor-pointer hover:text-textcolor flex items-center justify-center">
                                    <span class="text-sm">{language.settingsPage.uploadingImage}</span>
                                </div>
                            {:then im}
                                <img src={im} class="rounded-md h-40 shadow-lg bg-textcolor2 cursor-pointer hover:text-textcolor" alt={language.settingsPage.basePreviewAlt}/>
                            {:catch}
                                <div class="rounded-md h-20 w-20 shadow-lg bg-textcolor2 cursor-pointer hover:text-textcolor flex items-center justify-center"></div>
                            {/await}
                        {/if}
                    </button>

                    {#if DBState.db.NAIImgConfig.image && DBState.db.NAIImgConfig.image !== ''}
                        <button 
                            onclick={() => {
                                DBState.db.NAIImgConfig.image = undefined;
                                DBState.db.NAIImgConfig.base64image = undefined;
                            }}
                            class="absolute top-2 right-2 bg-bgcolor border border-draculared text-draculared hover:bg-draculared hover:text-bgcolor font-bold py-1 px-2 rounded-sm"
                        >
                            {language.settingsPage.deleteButton}
                        </button>
                    {/if}
                </div>
                <span class="text-textcolor2 text-xs block">{language.settingsPage.leaveBlankDefaultImage}</span>


                <span class="text-textcolor mt-2" id="{uid}-v20">Strength</span>
                <SliderInput labelId="{uid}-v20" min={0} max={0.99} step={0.01} fixed={2} bind:value={DBState.db.NAIImgConfig.strength}/>
                <span class="text-textcolor mt-2" id="{uid}-v21">Noise</span>
                <SliderInput labelId="{uid}-v21" min={0} max={0.99} step={0.01} fixed={2} bind:value={DBState.db.NAIImgConfig.noise}/>


            {/if}
        {/if}

         
        
        {#if DBState.db.sdProvider === 'dalle'}
            <span class="text-textcolor" id="{uid}-keyDalle">{fillLang(language.settingsPage.nameApiKey, { name: 'OpenAI' })}</span>
            <SlotKeyField keySlot={'openAIKey'} labelId="{uid}-keyDalle" placeholder="sk-..." marginBottom />
            <ConnectionsLink />

            <span class="text-textcolor mt-4" id="{uid}-v22">{fillLang(language.settingsPage.nameQuality, { name: 'Dall-E' })}</span>
            <SelectInput labelId="{uid}-v22" className="mt-2 mb-4" bind:value={DBState.db.dallEQuality}>
                <OptionInput value="standard" >{language.settingsPage.standard}</OptionInput>
                <OptionInput value="hd" >HD</OptionInput>
            </SelectInput>

        {/if}

        {#if DBState.db.sdProvider === 'stability'}
            <span class="text-textcolor" id="{uid}-f6">{fillLang(language.settingsPage.nameApiKey, { name: 'Stability' })}</span>
            <SlotKeyField keySlot={'stabilityKey'} labelId="{uid}-f6" marginBottom />
            <ServiceConnectionRow service="stabilityKey" />

            <span class="text-textcolor" id="{uid}-v23">{fillLang(language.settingsPage.nameModel, { name: 'Stability' })}</span>
            <SelectInput labelId="{uid}-v23" className="mt-2 mb-4" bind:value={DBState.db.stabilityModel}>
                <OptionInput value="ultra" >SD Ultra</OptionInput>
                <OptionInput value="core" >SD Core</OptionInput>
                <OptionInput value="sd3-large" >SD3 Large</OptionInput>
                <OptionInput value="sd3-medium" >SD3 Medium</OptionInput>
            </SelectInput>

            {#if DBState.db.stabilityModel === 'core'}
                <span class="text-textcolor" id="{uid}-v24">{fillLang(language.settingsPage.nameStyle, { name: 'SD Core' })}</span>
                <SelectInput labelId="{uid}-v24" className="mt-2 mb-4" bind:value={DBState.db.stabllityStyle}>
                    <OptionInput value="" >{language.settingsPage.unspecified}</OptionInput>
                    <OptionInput value="3d-model" >3D Model</OptionInput>
                    <OptionInput value="analog-film" >Analog Film</OptionInput>
                    <OptionInput value="anime" >Anime</OptionInput>
                    <OptionInput value="cinematic" >Cinematic</OptionInput>
                    <OptionInput value="comic-book" >Comic Book</OptionInput>
                    <OptionInput value="digital-art" >Digital Art</OptionInput>
                    <OptionInput value="enhance" >Enhance</OptionInput>
                    <OptionInput value="fantasy-art" >Fantasy Art</OptionInput>
                    <OptionInput value="isometric" >Isometric</OptionInput>
                    <OptionInput value="line-art" >Line Art</OptionInput>
                    <OptionInput value="low-poly" >Low Poly</OptionInput>
                    <OptionInput value="modeling-compound" >Modeling Compound</OptionInput>
                    <OptionInput value="neon-punk" >Neon Punk</OptionInput>
                    <OptionInput value="origami" >Origami</OptionInput>
                    <OptionInput value="photographic" >Photographic</OptionInput>
                    <OptionInput value="pixel-art" >Pixel Art</OptionInput>
                    <OptionInput value="tile-texture" >Tile Texture</OptionInput>
                </SelectInput>
            {/if}
        {/if}

        {#if DBState.db.sdProvider === 'comfyui'}
            <span class="text-textcolor mt-2" id="{uid}-f7">ComfyUI {language.providerURL}</span>
            <TextInput labelId="{uid}-f7" size="sm" marginBottom placeholder="http://127.0.0.1:8188" bind:value={DBState.db.comfyUiUrl}/>

            <span class="text-textcolor"><span id="{uid}-f8">{language.comfyWorkflow}</span> <Help key="comfyWorkflow" /></span>
            <TextAreaInput labelId="{uid}-f8" size="sm" fullwidth height="32" bind:value={DBState.db.comfyConfig.workflow}/>
            <div class="mt-2 mb-4 flex items-center">
                <button class="text-textcolor2 hover:text-textcolor cursor-pointer" title={language.import} aria-label={language.import} onclick={() => {
                    Promise.resolve(warnOnReject('OtherBotSettings: ComfyUI workflow import failed', importComfyWorkflow())).catch(() => {})
                }}><HardDriveUploadIcon size={24} aria-hidden="true"/></button>
            </div>

            <span class="text-textcolor" id="{uid}-v25">{language.settingsPage.timeoutSec}</span>
            <NumberInput labelId="{uid}-v25" size="sm" marginBottom bind:value={DBState.db.comfyConfig.timeout} min={1} max={120} />
        {/if}

        {#if DBState.db.sdProvider === 'comfy'}
            <span class="text-draculared text-xs mb-2">{language.settingsPage.comfyFirstImageNotice} </span>
            {#if !isTauri}
                <span class="text-draculared text-xs mb-2">{language.settingsPage.comfyCorsNotice}</span>
            {/if}
            <span class="text-textcolor mt-2" id="{uid}-f9">ComfyUI {language.providerURL}</span>
            <TextInput labelId="{uid}-f9" size="sm" marginBottom placeholder="http://127.0.0.1:8188" bind:value={DBState.db.comfyUiUrl}/>
            <span class="text-textcolor" id="{uid}-f10">{language.settingsPage.workflow}</span>
            <TextInput labelId="{uid}-f10" size="sm" marginBottom placeholder={language.settingsPage.comfyWorkflowPlaceholder} bind:value={DBState.db.comfyConfig.workflow}/>

            <span class="text-textcolor" id="{uid}-f11">{language.settingsPage.positiveNodeId}</span>
            <TextInput labelId="{uid}-f11" size="sm" marginBottom placeholder={language.settingsPage.nodeIdExample} bind:value={DBState.db.comfyConfig.posNodeID}/>
            <span class="text-textcolor" id="{uid}-f12">{language.settingsPage.positiveNodeField}</span>
            <TextInput labelId="{uid}-f12" size="sm" marginBottom placeholder={language.settingsPage.nodeFieldExample} bind:value={DBState.db.comfyConfig.posInputName}/>
            <span class="text-textcolor" id="{uid}-f13">{language.settingsPage.negativeNodeId}</span>
            <TextInput labelId="{uid}-f13" size="sm" marginBottom placeholder={language.settingsPage.nodeIdExample} bind:value={DBState.db.comfyConfig.negNodeID}/>
            <span class="text-textcolor" id="{uid}-f14">{language.settingsPage.positiveNodeField}</span>
            <TextInput labelId="{uid}-f14" size="sm" marginBottom placeholder={language.settingsPage.nodeFieldExample} bind:value={DBState.db.comfyConfig.negInputName}/>
            <span class="text-textcolor" id="{uid}-v26">{language.settingsPage.timeoutSec}</span>
            <NumberInput labelId="{uid}-v26" size="sm" marginBottom bind:value={DBState.db.comfyConfig.timeout} min={1} max={120} />
        {/if}

        {#if DBState.db.sdProvider === 'fal'}
            <span class="text-textcolor" id="{uid}-f15">{fillLang(language.settingsPage.nameApiKey, { name: 'Fal.ai' })}</span>
            <SlotKeyField keySlot={'falToken'} labelId="{uid}-f15" marginBottom />
            <ServiceConnectionRow service="falToken" />

            <span class="text-textcolor mt-4" id="{uid}-v27">{language.settingsPage.width}</span>
            <NumberInput labelId="{uid}-v27" size="sm" marginBottom min={0} max={2048} bind:value={DBState.db.sdConfig.width}/>
            <span class="text-textcolor mt-4" id="{uid}-v28">{language.settingsPage.height}</span>
            <NumberInput labelId="{uid}-v28" size="sm" marginBottom min={0} max={2048} bind:value={DBState.db.sdConfig.height}/>

            <span class="text-textcolor mt-4" id="{uid}-v29">{language.model}</span>
            <SelectInput labelId="{uid}-v29" className="mt-2" bind:value={DBState.db.falModel}>
                <OptionInput value="fal-ai/flux/dev" >Flux[Dev]</OptionInput>
                <OptionInput value="fal-ai/flux-lora" >Flux[Dev] with Lora</OptionInput>
                <OptionInput value="fal-ai/flux-pro" >Flux[Pro]</OptionInput>
                <OptionInput value="fal-ai/flux/schnell" >Flux[Schnell]</OptionInput>
            </SelectInput>

            {#if DBState.db.falModel === 'fal-ai/flux-lora'}
                <span class="text-textcolor mt-4"><span id="{uid}-f16">{language.settingsPage.loraModelUrl}</span> <Help key="urllora" /></span>
                <TextInput labelId="{uid}-f16" size="sm" marginBottom bind:value={DBState.db.falLora}/>

                <span class="text-textcolor mt-4" id="{uid}-v30">{language.settingsPage.loraWeight}</span>
                <SliderInput labelId="{uid}-v30" fixed={2} min={0}  max={2} step={0.01} bind:value={DBState.db.falLoraScale}/>
            {/if}


        {/if}

        {#if DBState.db.sdProvider === 'Imagen'}
            <span class="text-textcolor mt-2" id="{uid}-keyImagen">{fillLang(language.settingsPage.nameApiKey, { name: 'GoogleAI' })}</span>
            <SlotKeyField keySlot={'google.accessToken'} labelId="{uid}-keyImagen" marginBottom />

            <span class="text-textcolor" id="{uid}-v31">{language.model}</span>
            <SelectInput labelId="{uid}-v31" className="mb-4" bind:value={DBState.db.ImagenModel}>
                <OptionInput value="imagen-4.0-generate-001" >Imagen 4</OptionInput>
                <OptionInput value="imagen-4.0-ultra-generate-001" >Imagen 4 Ultra</OptionInput>
                <OptionInput value="imagen-4.0-fast-generate-001" >Imagen 4 Fast</OptionInput>
                <OptionInput value="imagen-3.0-generate-002" >Imagen 3.0</OptionInput>
            </SelectInput>

            {#if DBState.db.ImagenModel === 'imagen-4.0-generate-001' || DBState.db.ImagenModel === 'imagen-4.0-ultra-generate-001'}
                <span class="text-textcolor" id="{uid}-v32">{language.settingsPage.imagenImageSize}</span>
                <SelectInput labelId="{uid}-v32" className="mb-4" bind:value={DBState.db.ImagenImageSize}>
                    <OptionInput value="1K" >1K</OptionInput>
                    <OptionInput value="2K" >2K</OptionInput>
                </SelectInput>
            {/if}

            <span class="text-textcolor" id="{uid}-v33">{language.settingsPage.aspectRatio}</span>
            <SelectInput labelId="{uid}-v33" className="mb-4" bind:value={DBState.db.ImagenAspectRatio}>
                <OptionInput value="1:1" >1:1</OptionInput>
                <OptionInput value="3:4" >3:4</OptionInput>
                <OptionInput value="4:3" >4:3</OptionInput>
                <OptionInput value="9:16" >9:16</OptionInput>
                <OptionInput value="16:9" >16:9</OptionInput>
            </SelectInput>

            <span class="text-textcolor" id="{uid}-v34">{language.settingsPage.personGeneration}</span>
            <SelectInput labelId="{uid}-v34" className="mb-4" bind:value={DBState.db.ImagenPersonGeneration}>
                <OptionInput value="allow_all" >{language.settingsPage.allowAll}</OptionInput>
                <OptionInput value="allow_adult" >{language.settingsPage.allowAdult}</OptionInput>
                <OptionInput value="dont_allow" >{language.settingsPage.dontAllow}</OptionInput>
            </SelectInput>
        {/if}

        {#if DBState.db.sdProvider === 'openai-compat'}
            <span class="text-textcolor mt-2" id="{uid}-f17">API URL</span>
            <TextInput labelId="{uid}-f17" size="sm" marginBottom placeholder="https://api.example.com/v1/images/generations" bind:value={DBState.db.openaiCompatImage.url}/>

            <span class="text-textcolor" id="{uid}-f18">{language.apiKey}</span>
            <SlotKeyField keySlot={'openaiCompatImage.key'} labelId="{uid}-f18" placeholder="sk-..." marginBottom />
            <ServiceConnectionRow service="openaiCompatImage.key" />

            <span class="text-textcolor" id="{uid}-f19">{language.model}</span>
            <TextInput labelId="{uid}-f19" size="sm" marginBottom placeholder="dall-e-3" bind:value={DBState.db.openaiCompatImage.model}/>

            <span class="text-textcolor" id="{uid}-v35">{language.settingsPage.imageSize}</span>
            <SelectInput labelId="{uid}-v35" className="mb-4" bind:value={DBState.db.openaiCompatImage.size}>
                <OptionInput value="1024x1024" >1024x1024</OptionInput>
                <OptionInput value="1536x1024" >1536x1024</OptionInput>
                <OptionInput value="1024x1536" >1024x1536</OptionInput>
                <OptionInput value="512x512" >512x512</OptionInput>
                <OptionInput value="256x256" >256x256</OptionInput>
            </SelectInput>

            <span class="text-textcolor" id="{uid}-v36">{language.settingsPage.quality}</span>
            <SelectInput labelId="{uid}-v36" className="mb-4" bind:value={DBState.db.openaiCompatImage.quality}>
                <OptionInput value="auto" >{language.optAuto}</OptionInput>
                <OptionInput value="low" >{language.optLow}</OptionInput>
                <OptionInput value="medium" >{language.optMedium}</OptionInput>
                <OptionInput value="high" >{language.optHigh}</OptionInput>
            </SelectInput>
        {/if}

        {#if DBState.db.sdProvider === 'wavespeed'}
            <span class="text-textcolor" id="{uid}-f20">{language.apiKey}</span>
            <SlotKeyField keySlot={'wavespeedImage.key'} labelId="{uid}-f20" placeholder="sk-..." marginBottom />
            <ServiceConnectionRow service="wavespeedImage.key" />

            <span class="text-textcolor">{language.model}</span>
            <button
              class="px-3 py-2 bg-darkbutton rounded-md hover:bg-textcolor2 transition-colors disabled:opacity-50"
              disabled={isWavespeedLoading}
              onclick={fetchWavespeedModels}
            >
                {isWavespeedLoading ? language.loadingEllipsis : language.settingsPage.refreshModels}
            </button>
            <TextInput
              label={language.settingsPage.searchModels}
              bind:value={wavespeedSearchQuery}
              placeholder={language.settingsPage.searchModels}
              size="sm"
              marginBottom
            />
            <SelectInput label={language.model} className="mb-4" bind:value={DBState.db.wavespeedImage.model} onchange={handleModelChange}>
                <OptionInput value="" >{language.settingsPage.selectModel}</OptionInput>
                {#if wavespeedModels.length > 0}
                    {#each getFilteredModels() as model}
                        <OptionInput value={model.model_id}>
                            {getModelDisplayName(model)}
                        </OptionInput>
                    {/each}
                {:else if DBState.db.wavespeedImage.model}
                    <OptionInput value={DBState.db.wavespeedImage.model}> {DBState.db.wavespeedImage.model} </OptionInput>
                {/if}
            </SelectInput>

            <span class="text-textcolor mt-4">LoRAs</span>
            {#if wavespeedModels.find(m => m.model_id === DBState.db.wavespeedImage.model)?.supportsLoras}
                {#each wavespeedLoras as lora, index}
                    <TextInput
                      label={fillLang(language.settingsPage.loraUrlOptional, { index: index + 1 })}
                      size="sm"
                      marginBottom
                      marginTop
                      placeholder={fillLang(language.settingsPage.loraUrlOptional, { index: index + 1 })}
                      bind:value={lora.path}
                    />
                    <SliderInput
                      label={fillLang(language.settingsPage.loraWeightIndexed, { index: index + 1 })}
                      marginBottom
                      min={0}
                      max={4}
                      step={0.1}
                      fixed={1}
                      bind:value={lora.scale}
                    />
                {/each}
                <span class="text-textcolor2 text-xs mb-2 block">
                    {language.settingsPage.loraFileSupport}
                </span>
            {:else}
                <span class="text-textcolor2 text-xs mb-2 block">
                    {language.settingsPage.loraNotSupported}
                </span>
            {/if}

            <span class="text-textcolor" id="{uid}-v37">{language.settingsPage.imageReference}</span>
            {#if wavespeedModels.find(m => m.model_id === DBState.db.wavespeedImage.model)?.supportsImageInput}
                <SelectInput labelId="{uid}-v37" className="mb-4" bind:value={DBState.db.wavespeedImage.reference_mode}>
                    <OptionInput value="" >{language.none}</OptionInput>
                    <OptionInput value="image" >{language.settingsPage.uploadImage}</OptionInput>
                    <OptionInput value="character" >{language.settingsPage.useCharacterImage}</OptionInput>
                </SelectInput>

                {#if DBState.db.wavespeedImage.reference_mode === 'image'}
                    <div class="relative">
                        <button class="mb-2" onclick={async () => {
                            const imgFile = await selectSingleFileObject([
                                'jpg',
                                'jpeg',
                                'png',
                                'webp'
                            ])
                            if(!imgFile){
                                return null
                            }
                            const limit = await pickedAssetLimitBytes()
                            if(imgFile.size > limit){
                                reportRefusedAssets([imgFile], limit)
                                return null
                            }

                            const imageData = await readPickedFileBytes(imgFile);

                            DBState.db.wavespeedImage.reference_base64image = Buffer.from(imageData).toString('base64');
                            const busy = beginBusy('imageAdd')
                            try {
                                const saveId = await saveAsset(imageData)
                                DBState.db.wavespeedImage.reference_image = saveId
                            } finally {
                                busy.end()
                            }
                            console.log('Character image set:', DBState.db.wavespeedImage.reference_image)
                        }}>
                            {#if !DBState.db.wavespeedImage.reference_image || DBState.db.wavespeedImage.reference_image === ''}
                                <div class="rounded-md h-20 w-20 shadow-lg bg-textcolor2 cursor-pointer hover:text-textcolor flex items-center justify-center">
                                    <span class="text-sm">{language.settingsPage.uploadImage}</span>
                                </div>
                            {:else}
                                {#await warnOnReject('OtherBotSettings: wavespeed reference image rejected', lookups.get('wavespeedReference', DBState.db.wavespeedImage.reference_image, 'plain'))}
                                    <div class="rounded-md h-20 w-20 shadow-lg bg-textcolor2 cursor-pointer hover:text-textcolor flex items-center justify-center">
                                        <span class="text-sm">{language.settingsPage.uploadingImage}</span>
                                    </div>
                                {:then im}
                                    <img src={im} class="rounded-md h-40 shadow-lg bg-textcolor2 cursor-pointer hover:text-textcolor" alt={language.settingsPage.basePreviewAlt}/>
                                {:catch}
                                    <div class="rounded-md h-20 w-20 shadow-lg bg-textcolor2 cursor-pointer hover:text-textcolor flex items-center justify-center"></div>
                                {/await}
                            {/if}
                        </button>

                        {#if DBState.db.wavespeedImage.reference_image && DBState.db.wavespeedImage.reference_image !== ''}
                            <button
                              onclick={() => {
                                    DBState.db.wavespeedImage.reference_image = undefined;
                                    DBState.db.wavespeedImage.reference_base64image = undefined;
                                }}
                              class="absolute top-2 right-2 bg-bgcolor border border-draculared text-draculared hover:bg-draculared hover:text-bgcolor font-bold py-1 px-2 rounded-sm"
                            >
                                {language.settingsPage.deleteButton}
                            </button>
                        {/if}
                    </div>
                {/if}
                {#if DBState.db.wavespeedImage.reference_mode === 'character'}
                    <span class="text-textcolor2 text-xs mb-2 block">{language.settingsPage.useCharacterDefaultImage}</span>
                {/if}
            {:else}
                <span class="text-textcolor2 text-xs mb-2 block">
                    {language.settingsPage.imageInputNotSupported}
                </span>
            {/if}
        {/if}
    </Accordion>
{/if}

{#if submenu === 1 || submenu === -1}
<Accordion name="TTS" styled disabled={submenu !== -1}>
    <CheckInput bind:check={DBState.db.ttsAutoSpeech} name={language.settingsPage.autoSpeech} className="mt-2"/>

    <span class="text-textcolor mt-2" id="{uid}-f21">{fillLang(language.settingsPage.nameApiKeyLower, { name: 'ElevenLabs' })}</span>
    <SlotKeyField keySlot={'elevenLabKey'} labelId="{uid}-f21" marginBottom />
    <ServiceConnectionRow service="elevenLabKey" />

    <span class="text-textcolor mt-2" id="{uid}-f22">{fillLang(language.settingsPage.nameUrl, { name: 'VOICEVOX' })}</span>
    <TextInput labelId="{uid}-f22" size="sm" marginBottom bind:value={DBState.db.voicevoxUrl}/>

    <span class="text-textcolor" id="{uid}-keyTts">{fillLang(language.settingsPage.nameKey, { name: 'OpenAI' })}</span>
    <SlotKeyField keySlot={'openAIKey'} labelId="{uid}-keyTts" marginBottom />

    <span class="text-textcolor mt-2" id="{uid}-f23">{fillLang(language.settingsPage.nameApiKeyLower, { name: 'NovelAI' })}</span>
    <SlotKeyField keySlot={'NAIApiKey'} labelId="{uid}-f23" placeholder="pst-..." marginBottom />
    <ServiceConnectionRow service="NAIApiKey" />

    <span class="text-textcolor" id="{uid}-f24">{fillLang(language.settingsPage.nameKey, { name: 'Huggingface' })}</span>
    <SlotKeyField keySlot={'huggingfaceKey'} labelId="{uid}-f24" placeholder="hf_..." marginBottom />
    <ServiceConnectionRow service="huggingfaceKey" />

    <span class="text-textcolor" id="{uid}-f25">{fillLang(language.settingsPage.nameApiKey, { name: 'fish-speech' })}</span>
    <SlotKeyField keySlot={'fishSpeechKey'} labelId="{uid}-f25" marginBottom />
    <ServiceConnectionRow service="fishSpeechKey" />

</Accordion>
{/if}

{#if submenu === 2 || submenu === -1}
<Accordion name={language.emotionImage} styled disabled={submenu !== -1}>
    <span class="text-textcolor mt-2" id="{uid}-v38">{language.emotionMethod}</span>

    <SelectInput labelId="{uid}-v38" className="mt-2 mb-4" bind:value={DBState.db.emotionProcesser}>
        <OptionInput value="submodel" >{language.optAxModel}</OptionInput>
        <OptionInput value="embedding" >MiniLM-L6-v2</OptionInput>
        <OptionInput value="decision" >{language.emotionMethodDecision}</OptionInput>
    </SelectInput>
    {#if DBState.db.emotionProcesser === 'decision'}
        <div class="flex flex-col gap-1 mb-4">
            {#if decisionConnection !== undefined}
                <span class="text-textcolor2 text-sm text-wrap wrap-break-word max-w-full">{language.emotionDecisionConnection(decisionConnection.name)}</span>
            {/if}
            {#if decisionConnection === undefined || !connectionHasKey(decisionConnection)}
                <span class="text-draculared text-sm text-wrap wrap-break-word max-w-full">{language.emotionDecisionNoKey}</span>
            {/if}
            <span class="text-textcolor2 text-sm text-wrap wrap-break-word max-w-full">{language.emotionDecisionPrivacy}</span>
            <span class="text-textcolor2 text-sm text-wrap wrap-break-word max-w-full">{language.emotionDecisionRestore}</span>
        </div>
    {/if}
</Accordion>
{/if}

{#if submenu === 0 || submenu === -1}
    <Accordion name={language.longTermMemory} styled disabled={submenu !== -1}>
        <span class="text-textcolor mt-4" id="{uid}-v39">{language.type}</span>

        <SelectInput labelId="{uid}-v39" className="mb-4" value={memoryEngineOf(DBState.db)} onchange={(v) => {
            //@ts-expect-error 'value' doesn't exist on EventTarget, but target is HTMLSelectElement here
            const value: MemoryEngine = v.target.value
            setMemoryEngine(DBState.db, value)
            // Saved search vectors are kept only while ChroMemory is the engine with hybrid retrieval.
            void dropVectorsUnlessWanted()
        }}>
            <OptionInput value="none" >{language.none}</OptionInput>
            <OptionInput value="supaMemory" >{language.SuperMemory}</OptionInput>
            <OptionInput value="hypaV2" >{language.HypaMemory} V2</OptionInput>
            <OptionInput value="hanuraiMemory" >{language.hanuraiMemory}</OptionInput>
            <OptionInput value="hypaV3" >{language.HypaMemory} V3</OptionInput>
            <OptionInput value="chroMemory" >{language.chroMemory}</OptionInput>
        </SelectInput>

        {#if chroMemoryOn(DBState.db)}
            <span class="mb-2 text-textcolor2 text-sm text-wrap wrap-break-word max-w-full">{language.chroMemoryDesc}</span>
            <span class="text-textcolor" id="{uid}-chro-budget">{language.chroMemoryBudget}</span>
            <NumberInput labelId="{uid}-chro-budget" describedBy="{uid}-chro-budget-desc" size="sm" min={1} value={budgetInputValue(DBState.db.ltmSettings)} onChange={(e) => {
                const input = e.currentTarget
                const budget = normalizeBudgetInput(input.valueAsNumber)
                writeLtmSettings(DBState.db, { budgetTokens: budget })
                input.value = budget === null ? "" : String(budget)
            }} />
            <span class="mb-2 text-textcolor2 text-sm text-wrap wrap-break-word max-w-full" id="{uid}-chro-budget-desc">{fillLang(language.chroMemoryBudgetDesc, { tokens: defaultBudgetTokens(DBState.db.maxContext) })}</span>
            <span class="text-textcolor" id="{uid}-chro-lore-cap">{language.chroMemoryLoreRecallCap}</span>
            <NumberInput labelId="{uid}-chro-lore-cap" describedBy="{uid}-chro-lore-cap-desc" size="sm" min={1} value={loreRecallCapInputValue(DBState.db.ltmSettings)} onChange={(e) => {
                const input = e.currentTarget
                const cap = normalizeBudgetInput(input.valueAsNumber)
                writeLtmSettings(DBState.db, { loreRecallCap: cap })
                input.value = cap === null ? "" : String(cap)
            }} />
            <span class="mb-2 text-textcolor2 text-sm text-wrap wrap-break-word max-w-full" id="{uid}-chro-lore-cap-desc">{fillLang(language.chroMemoryLoreRecallCapDesc, { tokens: LORE_RECALL_CAP_DEFAULT })}</span>
        {/if}
        {#if lv.hanuraiEnable}
            <span class="mb-2 text-textcolor2 text-sm text-wrap wrap-break-word max-w-full">{language.hanuraiDesc}</span>
            <span id="{uid}-v40">{language.hypaChunkSize}</span>
            <NumberInput labelId="{uid}-v40" size="sm" marginBottom bind:value={DBState.db.hanuraiTokens} min={100} />
            <div class="flex mb-4">
                <Check bind:check={DBState.db.hanuraiSplit} name={language.settingsPage.textSpliting}/>
            </div>
        {:else if lv.hypav2}
            <span class="mb-2 text-textcolor2 text-sm text-wrap wrap-break-word max-w-full">{language.hypaV2Desc}</span>
            <span class="text-textcolor mt-4" id="{uid}-v41">{language.SuperMemory} {language.model}</span>
            <SelectInput labelId="{uid}-v41" className="mt-2 mb-2" bind:value={DBState.db.supaModelType}>
                <OptionInput value="distilbart">{fillLang(language.settingsPage.distilbartFreeLocal, { name: 'distilbart-cnn-6-6' })}</OptionInput>
                <OptionInput value="instruct35">OpenAI 3.5 Turbo Instruct</OptionInput>
                <OptionInput value="subModel">{language.submodel}</OptionInput>
            </SelectInput>
            {#if DBState.db.supaModelType === 'davinci' || DBState.db.supaModelType === 'curie' || DBState.db.supaModelType === 'instruct35'}
            <span class="text-textcolor" id="{uid}-f26">{fillLang(language.settingsPage.nameKey, { name: `${language.SuperMemory} OpenAI` })}</span>
            <SlotKeyField keySlot={'supaMemoryKey'} labelId="{uid}-f26" marginBottom />
            <ServiceConnectionRow service="supaMemoryKey" />
            {/if}
            <span class="text-textcolor"><span id="{uid}-f27">{language.summarizationPrompt}</span> <Help key="summarizationPrompt" /></span>
            <TextAreaInput labelId="{uid}-f27" size="sm" bind:value={DBState.db.supaMemoryPrompt} placeholder={language.settingsPage.leaveBlankDefault}/>
            <span class="text-textcolor" id="{uid}-v42">{language.hypaChunkSize}</span>
            <NumberInput labelId="{uid}-v42" size="sm" marginBottom bind:value={DBState.db.hypaChunkSize} min={100} />
            <span class="text-textcolor" id="{uid}-v43">{language.hypaAllocatedTokens}</span>
            <NumberInput labelId="{uid}-v43" size="sm" marginBottom bind:value={DBState.db.hypaAllocatedTokens} min={100} />
        {:else if lv.hypaV3}
            <span class="max-w-full mb-6 text-sm text-wrap wrap-break-word text-textcolor2">{language.hypaV3Settings.descriptionLabel}</span>
            <span class="text-textcolor" id="{uid}-v44">{language.settingsPage.preset}</span>
            <select class={"risu-select border border-darkborderc focus:border-borderc rounded-md shadow-xs text-textcolor bg-transparent focus:outline-hidden risu-focus-ring transition-colors duration-200 text-md px-4 py-2 mb-1"}
                aria-labelledby="{uid}-v44"
                aria-describedby="{uid}-v44"
                bind:value={DBState.db.hypaV3PresetId}
            >
                {#each DBState.db.hypaV3Presets as preset, i}
                    <option class="bg-darkbg appearance-none" value={i}>{preset.name}</option>
                {/each}
            </select>

            <div class="flex items-center mb-8">
                <button aria-label={language.add} class="mr-2 text-textcolor2 hover:text-textcolor cursor-pointer" onclick={async () => {
                    const newName = await alertInput(language.hypaV3Settings.newPresetNamePrompt, [], '', { cancel: '' })

                    if (!newName) return

                    if (!addHypaV3Preset(DBState.db, newName)) {
                        alertError(language.hypaV3Settings.blankPresetNameError)
                    }
                }}>
                    <PlusIcon size={24} aria-hidden="true"/>
                </button>

                <button aria-label={language.edit} class="mr-2 text-textcolor2 hover:text-textcolor cursor-pointer" onclick={async () => {
                    const presets = DBState.db.hypaV3Presets

                    if(presets.length === 0){
                        alertError(language.errors.atLeastOnePreset)
                        return
                    }

                    const preset = presets[DBState.db.hypaV3PresetId]

                    if (!preset) return

                    const id = preset.id
                    const newName = await alertInput(fillLang(language.alerts.enterNewName, { name: preset.name }), [], preset.name, { cancel: '' })

                    if (!newName || newName.trim().length === 0) return

                    renameHypaV3Preset(DBState.db, id, newName)
                }}>
                    <PencilIcon size={24} aria-hidden="true"/>
                </button>

                <button aria-label={language.remove} class="mr-2 text-textcolor2 hover:text-textcolor cursor-pointer" onclick={async (e) => {
                    const presets = DBState.db.hypaV3Presets

                    if(presets.length <= 1){
                        alertError(language.errors.atLeastOnePreset)
                        return
                    }

                    const preset = presets[DBState.db.hypaV3PresetId]

                    if (!preset) return

                    const id = preset.id
                    const confirmed = await alertConfirm(`${language.removeConfirm}${preset.name}`)

                    if (!confirmed) return

                    deleteHypaV3Preset(DBState.db, id)
                }}>
                    <TrashIcon size={24} aria-hidden="true"/>
                </button>

                <div class="ml-2 mr-4 w-px h-full bg-darkborderc"></div>

                <button aria-label={language.export} class="mr-2 text-textcolor2 hover:text-textcolor cursor-pointer" onclick={async() => {
                    try {
                        const presets = DBState.db.hypaV3Presets
                        
                        if(presets.length === 0){
                            alertError(language.errors.atLeastOnePreset)
                            return
                        }

                        const preset = presets[DBState.db.hypaV3PresetId]
                        const bytesExport = Buffer.from(JSON.stringify(hypaV3PresetFileOf(preset)), 'utf-8')
                        
                        const saved = await downloadFile(`hypaV3_export_${preset.name}.json`, bytesExport)
                        if(!saved){
                            return
                        }
                        alertNormal(downloadNotice(language.successExport))
                    } catch (error) {
                        alertError(`${error}`)
                    }
                }}>
                    <DownloadIcon size={24} aria-hidden="true"/>
                </button>

                <button aria-label={language.import} class="mr-2 text-textcolor2 hover:text-textcolor cursor-pointer" onclick={importHypaV3PresetFile}>
                    <HardDriveUploadIcon size={24} aria-hidden="true"/>
                </button>

                <button class="mr-2 text-textcolor2 hover:text-textcolor cursor-pointer" title={language.hypaV3Settings.duplicatePresetLabel} aria-label={language.hypaV3Settings.duplicatePresetLabel} onclick={async () => {
                    const preset = DBState.db.hypaV3Presets[DBState.db.hypaV3PresetId]

                    if (!preset) return

                    const id = preset.id
                    const newName = await alertInput(
                        language.hypaV3Settings.newPresetNamePrompt,
                        [],
                        fillLang(language.hypaV3Settings.duplicatePresetDefaultName, { name: preset.name }),
                        { cancel: '' }
                    )

                    if (!newName) return

                    if (!duplicateHypaV3Preset(DBState.db, id, newName)) {
                        alertError(language.hypaV3Settings.blankPresetNameError)
                    }
                }}>
                    <CopyIcon size={24} aria-hidden="true"/>
                </button>
            </div>

            {#if DBState.db.hypaV3Presets?.[DBState.db.hypaV3PresetId]?.settings}
                {@const settings = DBState.db.hypaV3Presets[DBState.db.hypaV3PresetId].settings}

                <span class="text-textcolor" id="{uid}-v45">{language.SuperMemory} {language.model}</span>
                <SelectInput labelId="{uid}-v45" className="mb-4" bind:value={settings.summarizationModel}>
                    <OptionInput value="subModel">{language.submodel}</OptionInput>
                    {#if "gpu" in navigator}
                        <OptionInput value="Qwen3-1.7B-q4f32_1-MLC">Qwen3 1.7B (GPU)</OptionInput>
                        <OptionInput value="Qwen3-4B-q4f32_1-MLC">Qwen3 4B (GPU)</OptionInput>
                        <OptionInput value="Qwen3-8B-q4f32_1-MLC">Qwen3 8B (GPU)</OptionInput>
                    {/if}
                </SelectInput>
                <span class="text-textcolor"><span id="{uid}-f28">{language.summarizationPrompt}</span> <Help key="summarizationPrompt"/></span>
                <div class="mb-4">
                    <TextAreaInput labelId="{uid}-f28" size="sm" placeholder={language.hypaV3Settings.supaMemoryPromptPlaceHolder} bind:value={settings.summarizationPrompt} />
                </div>
                <span class="text-textcolor"><span id="{uid}-f29">{language.reSummarizationPrompt}</span> <Help key="reSummarizationPrompt"/></span>
                <div class="mb-4">
                    <TextAreaInput labelId="{uid}-f29" size="sm" placeholder={language.hypaV3Settings.supaMemoryPromptPlaceHolder} bind:value={settings.reSummarizationPrompt} />
                </div>
                {#await getMaxMemoryRatio() then maxMemoryRatio}
                <span class="text-textcolor" id="{uid}-v46">{language.hypaV3Settings.maxMemoryTokensRatioLabel}</span>
                <NumberInput labelId="{uid}-v46" marginBottom disabled size="sm" value={maxMemoryRatio} />
                {:catch error}
                <span class="mb-4 text-draculared">{language.hypaV3Settings.maxMemoryTokensRatioError}</span>
                {/await}
                <span class="text-textcolor"><span id="{uid}-v47">{language.hypaV3Settings.memoryTokensRatioLabel}</span> <Help key="hypaV3MemoryTokensRatio"/></span>
                <SliderInput labelId="{uid}-v47" marginBottom min={0} max={1} step={0.01} fixed={2} bind:value={settings.memoryTokensRatio} />
                <span class="text-textcolor"><span id="{uid}-v48">{language.hypaV3Settings.extraSummarizationRatioLabel}</span> <Help key="hypaV3ExtraSummarizationRatio"/></span>
                <SliderInput labelId="{uid}-v48" marginBottom min={0} max={1 - settings.memoryTokensRatio} step={0.01} fixed={2} bind:value={settings.extraSummarizationRatio} />
                <span class="text-textcolor"><span id="{uid}-v49">{language.hypaV3Settings.maxChatsPerSummaryLabel}</span> <Help key="hypaV3MaxChatsPerSummary"/></span>
                <NumberInput labelId="{uid}-v49" marginBottom size="sm" min={1} bind:value={settings.maxChatsPerSummary} />
                <span class="text-textcolor"><span id="{uid}-v50">{language.hypaV3Settings.queryChatCountLabel}</span> <Help key="hypaV3QueryChatCount"/></span>
                <NumberInput labelId="{uid}-v50" marginBottom size="sm" min={1} max={20} bind:value={settings.queryChatCount} />
                <span class="text-textcolor"><span id="{uid}-f30">{language.hypaV3Settings.summaryChunkSeparatorLabel}</span> <Help key="hypaV3SummaryChunkSeparator"/></span>
                <TextInput labelId="{uid}-f30" marginBottom size="sm" bind:value={settings.summaryChunkSeparator} />
                <span class="text-textcolor"><span id="{uid}-v51">{language.hypaV3Settings.recentMemoryRatioLabel}</span> <Help key="hypaV3RecentMemoryRatio"/></span>
                <SliderInput labelId="{uid}-v51" marginBottom min={0} max={1} step={0.01} fixed={2} bind:value={settings.recentMemoryRatio} />
                <span class="text-textcolor"><span id="{uid}-v52">{language.hypaV3Settings.similarMemoryRatioLabel}</span> <Help key="hypaV3SimilarMemoryRatio"/></span>
                <SliderInput labelId="{uid}-v52" marginBottom min={0} max={1} step={0.01} fixed={2} bind:value={settings.similarMemoryRatio} />
                <span class="text-textcolor"><span id="{uid}-v53">{language.hypaV3Settings.randomMemoryRatioLabel}</span> <Help key="hypaV3RandomMemoryRatio"/></span>
                <NumberInput labelId="{uid}-v53" marginBottom disabled size="sm" value={parseFloat((1 - settings.recentMemoryRatio - settings.similarMemoryRatio).toFixed(2))} />
                <div class="mb-2 flex items-center">
                    <Check name={language.hypaV3Settings.recencyWeightingLabel} bind:check={settings.enableRecencyWeighting} />
                    <Help key="hypaV3RecencyWeighting"/>
                </div>
                {#if settings.enableRecencyWeighting}
                    <span class="text-textcolor"><span id="{uid}-v54">{language.hypaV3Settings.recencyHalfLifeDaysLabel}</span> <Help key="hypaV3RecencyHalfLifeDays"/></span>
                    <NumberInput labelId="{uid}-v54" marginBottom size="sm" min={1} bind:value={settings.recencyHalfLifeDays} />
                {/if}
                <div class="mb-2 flex items-center">
                    <Check name={language.hypaV3Settings.preserveOrphanedMemoryLabel} bind:check={settings.preserveOrphanedMemory} />
                    <Help key="hypaV3PreserveOrphanedMemory"/>
                </div>
                <div class="mb-2 flex items-center">
                    <Check name={language.hypaV3Settings.applyRegexScriptWhenRerollingLabel} bind:check={settings.processRegexScript} />
                    <Help key="hypaV3ProcessRegexScript"/>
                </div>
                <div class="mb-2 flex items-center">
                    <Check name={language.hypaV3Settings.doNotSummarizeUserMessageLabel} bind:check={settings.doNotSummarizeUserMessage} />
                    <Help key="hypaV3DoNotSummarizeUserMessage"/>
                </div>
                <Accordion name={language.advancedSettings} styled>
                    <div class="mb-2 flex items-center">
                        <Check name={language.settingsPage.useExperimentalImplementation} bind:check={settings.useExperimentalImpl} />
                        <Help key="hypaV3UseExperimentalImpl"/>
                    </div>
                    <div class="mb-2 flex items-center">
                        <Check name={language.settingsPage.alwaysToggleOn} bind:check={settings.alwaysToggleOn} />
                        <Help key="hypaV3AlwaysToggleOn"/>
                    </div>
                    {#if settings.useExperimentalImpl}
                        <span class="text-textcolor"><span id="{uid}-v55">{language.settingsPage.summarizationRequestsPerMinute}</span> <Help key="hypaV3SummarizationRequestsPerMinute"/></span>
                        <NumberInput labelId="{uid}-v55" marginBottom size="sm" min={1} bind:value={settings.summarizationRequestsPerMinute} />
                        <span class="text-textcolor"><span id="{uid}-v56">{language.settingsPage.summarizationMaxConcurrent}</span> <Help key="hypaV3SummarizationMaxConcurrent"/></span>
                        <NumberInput labelId="{uid}-v56" marginBottom size="sm" min={1} max={10} bind:value={settings.summarizationMaxConcurrent} />
                        <span class="text-textcolor"><span id="{uid}-v57">{language.settingsPage.embeddingRequestsPerMinute}</span> <Help key="hypaV3EmbeddingRequestsPerMinute"/></span>
                        <NumberInput labelId="{uid}-v57" marginBottom size="sm" min={1} bind:value={settings.embeddingRequestsPerMinute} />
                        <span class="text-textcolor"><span id="{uid}-v58">{language.settingsPage.embeddingMaxConcurrent}</span> <Help key="hypaV3EmbeddingMaxConcurrent"/></span>
                        <NumberInput labelId="{uid}-v58" marginBottom size="sm" min={1} max={10} bind:value={settings.embeddingMaxConcurrent} />
                    {:else}
                        <div class="mb-2 flex items-center">
                            <Check name={language.hypaV3Settings.enableSimilarityCorrectionLabel} bind:check={settings.enableSimilarityCorrection} />
                            <Help key="hypaV3EnableSimilarityCorrection"/>
                        </div>
                    {/if}
                </Accordion>
            {/if}

            <div class="mb-8"></div>
        {:else if (lv.supaModelType !== 'none' && lv.hypav2 === false && lv.hypaV3 === false)}
            <span class="mb-2 text-textcolor2 text-sm text-wrap wrap-break-word max-w-full">{language.supaDesc}</span>
            <span class="text-textcolor mt-4" id="{uid}-v59">{language.SuperMemory} {language.model}</span>
            <SelectInput labelId="{uid}-v59" className="mt-2 mb-2" bind:value={DBState.db.supaModelType}>
                <OptionInput value="distilbart" >{fillLang(language.settingsPage.distilbartFreeLocal, { name: 'distilbart-cnn-6-6' })}</OptionInput>
                <OptionInput value="instruct35" >OpenAI 3.5 Turbo Instruct</OptionInput>
                <OptionInput value="subModel" >{language.submodel}</OptionInput>
            </SelectInput>
            <span class="text-textcolor" id="{uid}-v60">{language.maxSupaChunkSize}</span>
            <NumberInput labelId="{uid}-v60" size="sm" marginBottom bind:value={DBState.db.maxSupaChunkSize} min={100} />
            {#if DBState.db.supaModelType === 'davinci' || DBState.db.supaModelType === 'curie' || DBState.db.supaModelType === 'instruct35'}
                <span class="text-textcolor" id="{uid}-f31">{fillLang(language.settingsPage.nameKey, { name: `${language.SuperMemory} OpenAI` })}</span>
                <SlotKeyField keySlot={'supaMemoryKey'} labelId="{uid}-f31" marginBottom />
                <ServiceConnectionRow service="supaMemoryKey" />
            {/if}
            {#if DBState.db.supaModelType !== 'none'}
                <span class="text-textcolor" id="{uid}-f32">{fillLang(language.settingsPage.namePrompt, { name: language.SuperMemory })}</span>
                <TextInput labelId="{uid}-f32" size="sm" marginBottom bind:value={DBState.db.supaMemoryPrompt} placeholder={language.settingsPage.leaveBlankDefault}/>
            {/if}
            <div class="flex mb-4">
                <Check bind:check={DBState.db.hypaMemory} name={language.enable + ' ' + language.HypaMemory}/>
            </div>
        {/if}

        <span class="text-textcolor"><span id="{uid}-v61">{language.embedding}</span> <Help key="embedding"/></span>
        <SelectInput labelId="{uid}-v61" className="mb-4" bind:value={DBState.db.hypaModel}>
            {#if 'gpu' in navigator}
                <OptionInput value="MiniLMGPU">MiniLM L6 v2 (GPU)</OptionInput>
                <OptionInput value="nomicGPU">Nomic Embed Text v1.5 (GPU)</OptionInput>
                <OptionInput value="bgeSmallEnGPU">BGE Small English (GPU)</OptionInput>
                <OptionInput value="bgem3GPU">BGE Medium 3 (GPU)</OptionInput>
                <OptionInput value="multiMiniLMGPU">Multilingual MiniLM L12 v2 (GPU)</OptionInput>
                <OptionInput value="bgeM3KoGPU">BGE Medium 3 Korean (GPU)</OptionInput>
            {/if}
            <OptionInput value="MiniLM">MiniLM L6 v2 (CPU)</OptionInput>
            <OptionInput value="nomic">Nomic Embed Text v1.5 (CPU)</OptionInput>
            <OptionInput value="bgeSmallEn">BGE Small English (CPU)</OptionInput>
            <OptionInput value="bgem3">BGE Medium 3 (CPU)</OptionInput>
            <OptionInput value="multiMiniLM">Multilingual MiniLM L12 v2 (CPU)</OptionInput>
            <OptionInput value="multiE5Small">Multilingual E5 Small (CPU)</OptionInput>
            <OptionInput value="bgeM3Ko">BGE Medium 3 Korean (CPU)</OptionInput>
            <OptionInput value="openai3small">OpenAI text-embedding-3-small</OptionInput>
            <OptionInput value="openai3large">OpenAI text-embedding-3-large</OptionInput>
            <OptionInput value="ada">OpenAI Ada</OptionInput>
            <OptionInput value="voyageContext3">Voyage Context 3</OptionInput>
            <OptionInput value="voyageContext4">Voyage Context 4</OptionInput>
            <OptionInput value="custom">{language.settingsPage.customOpenAiCompatible}</OptionInput>
        </SelectInput>

        {#if (chroMemoryOn(DBState.db) || DBState.db.useExperimental) && isLocalEmbeddingModel(DBState.db.hypaModel || DEFAULT_HYPA_MODEL) && isMobile}
            <LocalModelsOnPhone />
        {/if}

        {#if DBState.db.hypaModel === 'openai3small' || DBState.db.hypaModel === 'openai3large' || DBState.db.hypaModel === 'ada'}
            <span class="text-textcolor" id="{uid}-f33">{fillLang(language.settingsPage.nameApiKey, { name: 'OpenAI' })}</span>
            <SlotKeyField keySlot={'supaMemoryKey'} labelId="{uid}-f33" marginBottom />
            <ServiceConnectionRow service="supaMemoryKey" />
        {/if}

        {#if DBState.db.hypaModel === 'custom'}
            <span class="text-textcolor" id="{uid}-f34">URL</span>
            <TextInput labelId="{uid}-f34" size="sm" marginBottom bind:value={DBState.db.hypaCustomSettings.url}/>
            <span class="text-textcolor" id="{uid}-f35">{language.proxyAPIKey}</span>
            <SlotKeyField keySlot={'hypaCustomSettings.key'} labelId="{uid}-f35" marginBottom />
            <ServiceConnectionRow service="hypaCustomSettings.key" />
            <span class="text-textcolor" id="{uid}-f36">{language.proxyRequestModel}</span>
            <TextInput labelId="{uid}-f36" size="sm" marginBottom bind:value={DBState.db.hypaCustomSettings.model}/>
            {#if DBState.db.useExperimental}
                <span class="text-textcolor" id="{uid}-lore-floor">{language.loreThreshold}</span>
                <NumberInput labelId="{uid}-lore-floor" describedBy="{uid}-lore-floor-desc" size="sm" min={0} max={1} value={customLoreFloorOf(DBState.db.ltmSettings)} onChange={(e) => {
                    const input = e.currentTarget
                    const floor = normalizeLoreFloor(input.valueAsNumber)
                    writeLtmSettings(DBState.db, { customLoreFloor: floor })
                    input.value = floor === null ? "" : String(floor)
                }} />
                <div class="mb-4 flex max-w-full flex-col text-textcolor2 text-sm text-wrap wrap-break-word" id="{uid}-lore-floor-desc">
                    <span>{fillLang(language.loreThresholdDesc, { start: LORE_CUSTOM_FLOOR_START.toFixed(2) })}</span>
                    {#if $chroLoreTrace?.dense?.customBest !== undefined}
                        <span>{fillLang(language.loreThresholdBest, { score: $chroLoreTrace.dense.customBest.toFixed(2) })}</span>
                    {/if}
                </div>
            {/if}
        {/if}

        {#if DBState.db.hypaModel === 'voyageContext3' || DBState.db.hypaModel === 'voyageContext4'}
            <span class="text-textcolor" id="{uid}-f37">{fillLang(language.settingsPage.nameApiKey, { name: 'Voyage' })}</span>
            <SlotKeyField keySlot={'voyageApiKey'} labelId="{uid}-f37" marginBottom />
            <ServiceConnectionRow service="voyageApiKey" />
        {/if}

        {#if chroMemoryOn(DBState.db) || DBState.db.useExperimental}
            <span class="text-textcolor" id="{uid}-query-wait">{language.embeddingWait}</span>
            <NumberInput labelId="{uid}-query-wait" describedBy="{uid}-query-wait-desc" size="sm" min={0} value={queryWaitMsOf(DBState.db.ltmSettings) / 1000} onChange={(e) => {
                const input = e.currentTarget
                writeLtmSettings(DBState.db, { queryWaitMs: waitMsFromSeconds(input.valueAsNumber) })
                input.value = String(queryWaitMsOf(DBState.db.ltmSettings) / 1000)
            }} />
            <span class="mb-2 text-textcolor2 text-sm text-wrap wrap-break-word max-w-full" id="{uid}-query-wait-desc">{fillLang(language.embeddingWaitDesc, { seconds: QUERY_TIMEOUT_MS / 1000 })}</span>
        {/if}

    </Accordion>
{/if}
