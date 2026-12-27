import { get } from 'svelte/store';
import { checkNullish, decryptBuffer, encryptBuffer, selectSingleFile } from '../util';
import { changeLanguage, language } from '../../lang';
import { MEASURE } from '../process/memory/measureFlag';
import { bootMark } from '../bootMarks';
import { downloadNotice } from '../exportNotice';
import type { RisuPlugin } from '../plugins/plugins.svelte';
import type {triggerscript as triggerscriptMain} from '../process/triggers';
import type { TrashOrigin } from '../trashOrigin';
import {
    isMalformedStore, nextConnectionId, presetProxyRef, proxyName, storedConnections, uniqueName,
    type Connection,
} from '../connections/connections';
import { connectionKeyForUi, setConnectionKey } from '../connections/keyAccess';
import { migrateConnectionsOnLoad } from '../connections/migrate';
import { downloadFile, saveAsset as saveImageGlobal } from '../globalApi.svelte';
import { defaultAutoSuggestPrompt, defaultJailbreak, defaultMainPrompt } from './defaultPrompts';
import { alertNormal, alertNormalWait } from '../alert';
import { confirmPresetExportTaskParameters } from './presetExportConfirm';
import { fillLang } from '../../lang/fill';
import { convertStFiles, detectStKind, type StKind } from '../process/stPresetFormats';
import type { NAISettings } from '../process/models/nai';
import { prebuiltNAIpresets, prebuiltPresets } from '../process/templates/templates';
import { defaultColorScheme, type ColorScheme, type ThemePackSchemeSnapshot } from '../gui/colorscheme';
import type { PromptItem, PromptSettings } from '../process/prompt';
import type { OobaChatCompletionRequestParams } from '../model/ooba';
import { type HypaV3Settings, type HypaV3Preset, createHypaV3Preset, normalizeHypaV3Presets } from '../process/memory/hypaV3Presets'
import { normalizeTranslatorPresetState, type TranslatorPreset } from '../translator/presets'
import type { OwnServerReasoning } from '../model/ownServerReasoning'
import type { TaskPreset } from '../process/utility/taskPreset'
import type { UtilityWorkspaceConfig } from '../process/utility/workspace/workspaceConfig'
import type { SavedConversation } from '../process/utility/conversations/conversationModel'
import type { UtilityHistoryLimits } from '../process/utility/conversations/conversationLimits'
import type { LibraryRecord } from '../process/utility/library/libraryRecord'
import type { McpServerRecord } from '../process/mcp/library/mcpServerRecord'
import type { CustomCommandRecord } from '../process/customCommands'
import type { UtilityAssistantRecord } from '../process/utility/assistants/assistantModel'
import type { UtilityMemoryContainer } from '../process/utility/assistants/memoryModel'
import type { PriceOverride, UsageRetentionMonths } from '../usage/usageTypes'
import { isTauri, isNodeServer } from "src/ts/platform"
import { blankSecretRef } from '../secretRef'
import { shareSafePreset } from '../shareStrip'
import { safeStructuredClone } from '../polyfill';
import { isLocked, lockedGroups, type LockHost } from './presetLocks';
import { beforeActiveSlotOverwrite, presetSwitching } from './presetOverwriteHook';
import { AssetList, toAssetList } from './assetList';
import {
    DEFAULT_CHAT_LOAD_ADDITIONAL_PAGES,
    DEFAULT_CHAT_LOAD_INITIAL_PAGES,
    normalizeChatLoadPages,
} from '../chatLoadPages';
import { normalizeHideUnusedModes, normalizeVisibleModes, type HomeMode } from './homeModes';
import { assignPresetIds, carryPresetMeta, freshPresetMeta, migratePresetSlots, withoutPresetMeta } from './presetMeta';
import { translateTaskParameters, type TaskKey } from './taskParameterModes';
import { DEFAULT_HYPA_MODEL } from '../process/memory/embeddingModels';
import type { PRESET_RECORD_FIELDS } from './store2/fastForward/records';
import type { JsonValue } from './blockFrame';
import { sameJsonValue, toPlainJson } from './store2/codec/normalize';
import { LLMFormat as PresetFillFormat } from '../model/types';

//APP_VERSION_POINT is to locate the app version in the database file for version bumping
export let appVer = "0.1.5" //<APP_VERSION_POINT>
export let appSubVer = 'up2026.12.242'

export type StreamingDisplayOptimizationMode = 'off'|'balanced'|'strong'

export type KeepSessionAliveMode = 'off'|'sound'

/**
 * Any stored value other than 'off' or 'sound' (absent, the retired 'pip',
 * an unknown string) means 'off'.
 */
export function normalizeKeepSessionAlive(value: string | undefined): KeepSessionAliveMode {
    return value === 'sound' ? 'sound' : 'off'
}

/**
 * Every apply option is a boolean: a missing or non-boolean value means the
 * default (on), so an option never vanishes from the loadout dialog.
 */
export function normalizeLoadoutApplyOptions(value: Partial<Record<keyof Database['loadoutApplyOptions'], unknown>> | null | undefined): Database['loadoutApplyOptions'] {
    const options = typeof value === 'object' && value !== null ? value : {}
    return {
        modules: typeof options.modules === 'boolean' ? options.modules : true,
        globalVariables: typeof options.globalVariables === 'boolean' ? options.globalVariables : true,
        preset: typeof options.preset === 'boolean' ? options.preset : true,
        persona: typeof options.persona === 'boolean' ? options.persona : true,
    }
}

/**
 * `setDatabase` without the install: fills the defaults, changes the language and migrates the connections on `data`,
 * and installs nothing. It mutates only the object it is given, so a boot can repair a raw decoded tree before the
 * install. It must never be given the raw object of a tree that is already installed: a raw write after the install is
 * hidden from the reactive graph. An installed tree is passed only as the proxy `getDatabase()` returns.
 */
export function prepareDatabase(data:StoredDatabase){
    // Drop any upstream RisuAccount token before it ever reaches `DBState.db`
    // (MC-080): no later save, backup, export or plugin read may carry it
    // forward once a database has passed through here.
    Reflect.deleteProperty(data, 'account')
    if(checkNullish(data.characters)){
        data.characters = []
    }
    if(checkNullish(data.apiType)){
        data.apiType = 'gemini-3-flash-preview'
    }
    if(checkNullish(data.openAIKey)){
        data.openAIKey = ''
    }
    if(checkNullish(data.mainPrompt)){
        data.mainPrompt = defaultMainPrompt
    }
    if(checkNullish(data.jailbreak)){
        data.jailbreak = defaultJailbreak
    }
    if(checkNullish(data.globalNote)){
        data.globalNote = ``
    }
    if(checkNullish(data.temperature)){
        data.temperature = 80
    }
    if(checkNullish(data.maxContext)){
        data.maxContext = 4000
    }
    if(checkNullish(data.maxResponse)){
        data.maxResponse = 500
    }
    if(checkNullish(data.frequencyPenalty)){
        data.frequencyPenalty = 70
    }
    if(checkNullish(data.PresensePenalty)){
        data.PresensePenalty = 70
    }
    if(checkNullish(data.aiModel)){
        data.aiModel = 'gemini-3-flash-preview'
    }
    if(checkNullish(data.jailbreakToggle)){
        data.jailbreakToggle = false
    }
    if(checkNullish(data.formatingOrder)){
        data.formatingOrder = ['main','description', 'personaPrompt','chats','lastChat','jailbreak','lorebook', 'globalNote', 'authorNote']
    }
    if(checkNullish(data.loreBookDepth)){
        data.loreBookDepth = 5
    }
    if(checkNullish(data.loreBookToken)){
        data.loreBookToken = 800
    }
    if(checkNullish(data.username)){
        data.username = 'User'
    }
    if(checkNullish(data.userIcon)){
        data.userIcon = ''
    }
    if (checkNullish(data.userNote)){
        data.userNote = ''
    }
    if(checkNullish(data.additionalPrompt)){
        data.additionalPrompt = 'The assistant must act as {{char}}. user is {{user}}.'
    }
    if(checkNullish(data.descriptionPrefix)){
        data.descriptionPrefix = 'description of {{char}}: '
    }
    if(checkNullish(data.forceReplaceUrl)){
        data.forceReplaceUrl = ''
    }
    if(checkNullish(data.language)){
        data.language = 'en'
    }
    if(checkNullish(data.swipe)){
        data.swipe = true
    }
    if(checkNullish(data.translator)){
        data.translator = ''
    }
    if(checkNullish(data.translatorMaxResponse)){
        data.translatorMaxResponse = 1000
    }
    if(checkNullish(data.currentPluginProvider)){
        data.currentPluginProvider = ''
    }
    if(checkNullish(data.plugins)){
        data.plugins = []
    }
    if(checkNullish(data.zoomsize)){
        data.zoomsize = 100
    }
    if(checkNullish(data.customBackground)){
        data.customBackground = ''
    }
    if(checkNullish(data.textgenWebUIStreamURL)){
        data.textgenWebUIStreamURL = 'wss://localhost/api/'
    }
    if(checkNullish(data.textgenWebUIBlockingURL)){
        data.textgenWebUIBlockingURL = 'https://localhost/api/'
    }
    if(checkNullish(data.autoTranslate)){
        data.autoTranslate = false
    }
    if(checkNullish(data.fullScreen)){
        data.fullScreen = false
    }
    if(checkNullish(data.playMessage)){
        data.playMessage = false
    }
    if(checkNullish(data.iconsize)){
        data.iconsize = 100
    }
    if(checkNullish(data.theme)){
        data.theme = ''
    }
    if(checkNullish(data.subModel)){
        data.subModel = 'gemini-3-flash-preview'
    }
    if(checkNullish(data.waifuWidth)){
        data.waifuWidth = 100
    }
    if(checkNullish(data.waifuWidth2)){
        data.waifuWidth2 = 100
    }
    if(checkNullish(data.emotionPrompt)){
        data.emotionPrompt = ""
    }
    if(checkNullish(data.proxyKey)){
        data.proxyKey = ""
    }
    if(checkNullish(data.botPresets)){
        const defaultPreset = freshPresetMeta(safeStructuredClone(presetTemplate), {keepFolder: false})
        defaultPreset.name = "Default"
        data.botPresets = [defaultPreset]
    }
    if(checkNullish(data.botPresetsId)){
        data.botPresetsId = 0
    }
    if(Array.isArray(data.promptTemplate)){
        data.promptTemplate = normalizePromptTemplate(data.promptTemplate)
    }
    if(checkNullish(data.sdProvider)){
        data.sdProvider = ''
    }
    if(checkNullish(data.webUiUrl)){
        data.webUiUrl = 'http://127.0.0.1:7860/'
    }
    if(checkNullish(data.sdSteps)){
        data.sdSteps = 30
    }
    if(checkNullish(data.sdCFG)){
        data.sdCFG = 7
    }
    if(checkNullish(data.NAIImgUrl)){
        data.NAIImgUrl = 'https://image.novelai.net/ai/generate-image'
    }
    if(checkNullish(data.NAIApiKey)){
        data.NAIApiKey = ''
    }
    if(checkNullish(data.NAIImgModel)){
        data.NAIImgModel = 'nai-diffusion-4-5-full'
    }
    if(checkNullish(data.NAII2I)){
        data.NAII2I = false
    }
    if(checkNullish(data.NAIREF)){
        data.NAIREF = false
    }
    if(checkNullish(data.textTheme)){
        data.textTheme = "standard"
    }
    if(checkNullish(data.emotionPrompt2)){
        data.emotionPrompt2 = ""
    }
    if(checkNullish(data.requestRetrys)){
        data.requestRetrys = 2
    }
    if(checkNullish(data.useSayNothing)){
        data.useSayNothing = true
    }
    if(checkNullish(data.bias)){
        data.bias = []
    }
    if(checkNullish(data.showUnrecommended)){
        data.showUnrecommended = false
    }
    if(checkNullish(data.elevenLabKey)){
        data.elevenLabKey = ''
    }
    if(checkNullish(data.voicevoxUrl)){
        data.voicevoxUrl = ''
    }
    if(checkNullish(data.supaMemoryPrompt)){
        data.supaMemoryPrompt = ''
    }
    if(checkNullish(data.showMemoryLimit)){
        data.showMemoryLimit = false
    }
    if(checkNullish(data.showFirstMessagePages)){
        data.showFirstMessagePages = false
    }
    if(checkNullish(data.supaMemoryKey)){
        data.supaMemoryKey = ""
    }
    if(checkNullish(data.hypaMemoryKey)){
        data.hypaMemoryKey = ""
    }
    if(checkNullish(data.voyageApiKey)){
        data.voyageApiKey = ""
    }
    if(checkNullish(data.supaModelType)){
        data.supaModelType = "none"
    }
    // Upstream no longer offers davinci or curie (their OpenAI models are retired);
    // instruct35 is its remaining OpenAI completion option.
    if(data.supaModelType === "davinci" || data.supaModelType === "curie"){
        data.supaModelType = "instruct35"
    }
    if(checkNullish(data.askRemoval)){
        data.askRemoval = true
    }
    if(checkNullish(data.sdConfig)){
        data.sdConfig = {
            width:512,
            height:512,
            sampler_name:"Euler a",
            script_name:"",
            denoising_strength:0.7,
            enable_hr:false,
            hr_scale:1.25,
            hr_upscaler:"Latent"
        }
    }
    if(checkNullish(data.NAIImgConfig)){
        data.NAIImgConfig = {
            width:1024,
            height:1024,
            sampler:"k_euler_ancestral",
            noise_schedule:"karras",
            steps:28,
            scale:5,
            cfg_rescale: 0,
            sm:true,
            sm_dyn:false,
            noise:0.0,
            strength:0.6,
            image:"",
            base64image:"",
            InfoExtracted:1,
            //add 4
            autoSmea:false,
            legacy_uc:false,
            use_coords:false,
            v4_prompt:{
                caption:{
                    base_caption:'',
                    char_captions:[]
                },
                use_coords:false,
                use_order:true
            },
            v4_negative_prompt:{
                caption:{
                    base_caption:'',
                    char_captions:[]
                },
                legacy_uc:false,
            },
            variety_plus: false,
            decrisp: false,
            reference_mode: '',
            character_image: '',
            character_base64image: '',
            style_aware: false,
        }
    }
    //add NAI v4 (사용중인 사람용 추가 DB Init)
    if(checkNullish(data.NAIImgConfig.v4_prompt)){
        data.NAIImgConfig.autoSmea = false;
        data.NAIImgConfig.use_coords = false;
        data.NAIImgConfig.legacy_uc = false;
        data.NAIImgConfig.v4_prompt = {
            caption:{
                base_caption:"",
                char_captions:[]
            },
            use_coords:false,
            use_order:true
        };
        data.NAIImgConfig.v4_negative_prompt = {
            caption:{
                base_caption:"",
                char_captions:[]
            },
            legacy_uc:false,
        };
    }
    if(checkNullish(data.customTextTheme)){
        data.customTextTheme = {
            FontColorStandard: "#f8f8f2",
            FontColorBold: "#f8f8f2",
            FontColorItalic: "#8C8D93",
            FontColorItalicBold: "#8C8D93",
            FontColorQuote1: '#8BE9FD',
            FontColorQuote2: '#FFB86C'
        }
    }
    if(checkNullish(data.hordeConfig)){
        data.hordeConfig = {
            apiKey: "",
            model: "",
            softPrompt: ""
        }
    }
    if(checkNullish(data.novelai)){
        data.novelai = {
            token: "",
            model: "clio-v1",
        }
    }
    if(checkNullish(data.loreBook)){
        data.loreBookPage = 0
        data.loreBook = [{
            name: "My First LoreBook",
            data: []
        }]
    }
    if(checkNullish(data.loreBookPage) || data.loreBook.length < data.loreBookPage){
        data.loreBookPage = 0
    }
    data.globalscript ??= []
    data.sendWithEnter ??= true
    data.autoSuggestPrompt ??= defaultAutoSuggestPrompt
    data.autoSuggestPrefix ??= ""
    data.OAIPrediction ??= ''
    data.autoSuggestClean ??= true
    data.imageCompression ??= true
    data.enableBlockPartialEdit ??= false
    data.enableDragPartialEdit ??= false
    if(!data.formatingOrder.includes('personaPrompt')){
        data.formatingOrder.splice(data.formatingOrder.indexOf('main'),0,'personaPrompt')
    }
    data.selectedPersona ??= 0
    data.personaPrompt ??= ''
    data.personas ??= [{
        name: data.username,
        personaPrompt: "",
        icon: data.userIcon,
        note: data.userNote,
        largePortrait: false
    }]
    data.classicMaxWidth ??= false
    data.ooba ??= safeStructuredClone(defaultOoba)
    data.ainconfig ??= safeStructuredClone(defaultAIN)
    data.openrouterKey ??= ''
    data.openrouterRequestModel ??= 'openai/gpt-3.5-turbo'
    data.openrouterRequestModelName ??= ''
    data.openrouterInputMode ??= 'list'
    data.nanogptKey ??= ''
    data.nanogptRequestModel ??= ''
    data.nanogptRequestModelName ??= ''
    data.nanogptInputMode ??= data.nanogptRequestModel && !data.nanogptRequestModelName ? 'manual' : 'list'
    data.nanogptProvider ??= ''
    data.nanogptSubscriptionState ??= ''
    data.nanogptUseSubscriptionEndpoint ??= false
    data.NAIsettings ??= safeStructuredClone(prebuiltNAIpresets)
    data.assetWidth ??= -1
    data.animationSpeed ??= 0.4
    data.colorScheme ??= safeStructuredClone(defaultColorScheme)
    data.colorSchemeName ??= 'default'
    data.customColorScheme ??= safeStructuredClone(data.colorSchemeName === 'custom' ? data.colorScheme : defaultColorScheme)
    data.NAIsettings.starter ??= ""
    data.hypaModel ??= DEFAULT_HYPA_MODEL
    data.mancerHeader ??= ''
    data.emotionProcesser ??= 'submodel'
    data.translatorType ??= 'google'
    data.htmlTranslation ??= false
    data.deeplOptions ??= {
        key:'',
        freeApi: false
    }
    data.deeplXOptions ??= {
        url:'',
        token:''
    } 
    data.NAIadventure ??= false
    data.NAIappendName ??= true
    data.NAIsettings.cfg_scale ??= 1
    data.NAIsettings.mirostat_tau ??= 0
    data.NAIsettings.mirostat_lr ??= 1
    data.autofillRequestUrl ??= true
    data.customProxyRequestModel ??= ''
    data.generationSeed ??= -1
    data.newOAIHandle ??= true
    data.localNetworkMode ??= false
    if (typeof data.localNetworkMode !== 'boolean') {
        data.localNetworkMode = false
    }
    data.localNetworkTimeoutSec ??= 600
    if (typeof data.localNetworkTimeoutSec !== 'number' || Number.isNaN(data.localNetworkTimeoutSec)) {
        data.localNetworkTimeoutSec = 600
    }
    data.gptVisionQuality ??= 'low'
    data.attachedImageSize ??= '1024'
    data.huggingfaceKey ??= ''
    data.fishSpeechKey ??= ''
    data.presetRegex ??= []
    data.reverseProxyOobaArgs ??= {
        mode: 'instruct'
    }
    data.top_p ??= 1
    if(typeof(data.top_p) !== 'number'){
        //idk why type changes, but it does so this is a fix
        data.top_p = 1
    }
    //@ts-expect-error data.google has required fields (accessToken, projectId), but we use empty object as default and populate below
    data.google ??= {}
    data.google.accessToken ??= ''
    data.google.projectId ??= ''
    data.genTime ??= 1
    data.promptSettings ??= {
        assistantPrefill: '',
        postEndInnerFormat: '',
        sendChatAsSystem: false,
        sendName: false,
        utilOverride: false,
        customChainOfThought: false,
        maxThoughtTagDepth: -1
    }
    data.top_k ??= 0
    data.promptSettings.maxThoughtTagDepth ??= -1
    data.openrouterFallback ??= true
    data.openrouterMiddleOut ??= false
    data.removePunctuationHypa ??= true
    data.memoryLimitThickness ??= 1
    data.modules ??= []
    data.enabledModules ??= []
    data.additionalParams ??= []
    data.heightMode ??= 'normal'
    data.antiClaudeOverload ??= false
    data.maxSupaChunkSize ??= 1200
    data.ollamaURL ??= ''
    data.ollamaModel ??= ''
    data.ollamaModelSource ??= data.aiModel === 'ollama-cloud' || data.subModel === 'ollama-cloud' ? 'cloud' : 'local'
    data.ollamaInputMode ??= 'manual'
    data.ollamaRequestFormat ??= LLMFormat.Ollama
    data.ollamaApiKey ??= ''
    data.ollamaModelName ??= ''
    data.ollamaCloudModel ??= ''
    data.ollamaCloudModelName ??= ''
    data.ollamaThinkingMode ??= 'auto'
    if ((data.aiModel === 'ollama-cloud' || data.subModel === 'ollama-cloud') && !data.ollamaCloudModel) {
        data.ollamaCloudModel = data.ollamaModel
        data.ollamaCloudModelName = data.ollamaModelName
    }
    data.autoContinueChat ??= false
    data.autoContinueMinTokens ??= 0
    data.repetition_penalty ??= 1
    data.min_p ??= 0
    data.top_a ??= 0
    data.customTokenizer ??= 'tik'
    data.instructChatTemplate ??= "chatml"
    // Migration: convert old string type into new provider object
    if (typeof data.openrouterProvider === 'string') {
        const oldProvider = data.openrouterProvider as unknown as string;
        data.openrouterProvider = {
            order: oldProvider ? [oldProvider] : [],
            only: [],
            ignore: []
        }
    }
    if (data.botPresets) {
        for (const preset of data.botPresets) {
            if(Array.isArray(preset.promptTemplate)){
                preset.promptTemplate = normalizePromptTemplate(preset.promptTemplate)
            }
            preset.localNetworkMode ??= false
            preset.localNetworkTimeoutSec ??= 600
            if (typeof preset.localNetworkMode !== 'boolean') {
                preset.localNetworkMode = false
            }
            if (typeof preset.localNetworkTimeoutSec !== 'number' || Number.isNaN(preset.localNetworkTimeoutSec)) {
                preset.localNetworkTimeoutSec = 600
            }
            if (typeof preset.openrouterProvider === 'string') {
                const oldProvider = preset.openrouterProvider as unknown as string;
                preset.openrouterProvider = {
                    order: oldProvider ? [oldProvider] : [],
                    only: [],
                    ignore: []
                }
            }
        }
    }
    data.presetFolders ??= []
    assignPresetIds(data)
    data.openrouterProvider ??= {
        order: [],
        only: [],
        ignore: []
    }
    data.useInstructPrompt ??= false
    data.hanuraiEnable ??= false
    data.hanuraiSplit ??= false
    data.hanuraiTokens ??= 1000
    data.textAreaSize ??= 0
    data.sideBarSize ??= 0
    data.textAreaTextSize ??= 0
    data.combineTranslation ??= false
    data.customPromptTemplateToggle ??= ''
    data.globalChatVariables ??= {}
    data.templateDefaultVariables ??= ''
    data.hypaAllocatedTokens ??= 3000
    data.hypaChunkSize ??= 3000
    data.dallEQuality ??= 'standard'
    data.customTextTheme.FontColorQuote1 ??= null
    data.customTextTheme.FontColorQuote2 ??= null
    data.font ??= 'default'
    data.customFont ??= ''
    data.lineHeight ??= 1.25
    data.stabilityModel ??= 'sd3-large'
    data.stabllityStyle ??= ''
    data.legacyTranslation ??= false
    data.comfyUiUrl ??= 'http://localhost:8188'
    data.comfyConfig ??= {
        workflow: '',
        posNodeID: '',
        posInputName: 'text',
        negNodeID: '',
        negInputName: 'text',
        timeout: 30
    }
    data.hideApiKey ??= true
    data.unformatQuotes ??= false
    data.ttsAutoSpeech ??= false
    data.translatorInputLanguage ??= 'auto'
    data.falModel ??= 'fal-ai/flux/dev'
    data.falLoraScale ??= 1
    data.customCSS ??= ''
    data.strictJsonSchema ??= true
    data.statics ??= {
        messages: 0,
        imports: 0
    }
    data.customQuotes ??= false
    data.customQuotesData ??= ['“','”','‘','’']
    data.groupOtherBotRole ??= 'user'
    data.customGUI ??= ''
    data.customAPIFormat ??= LLMFormat.OpenAICompatible
    data.systemContentReplacement ??= `system: {{slot}}`
    data.systemRoleReplacement ??= 'user'
    dropStoredVertexToken(data)
    data.vertexClientEmail ??= ''
    data.vertexPrivateKey ??= ''
    data.vertexRegion ??= 'global'
    data.seperateParametersEnabled ??= false
    data.seperateParameters ??= {
        memory: {},
        emotion: {},
        translate: {},
        otherAx: {},
        overrides: {}
    }
    data.seperateParameters.overrides ??= {}
    data.customFlags ??= []
    data.enableCustomFlags ??= false
    data.assetMaxDifference ??= 4
    data.showSavingIcon ??= false
    data.banCharacterset ??= []
    data.showPromptComparison ??= false
    data.OaiCompAPIKeys ??= {}
    data.reasoningEffort ??= 0
    data.verbosity ??= 1
    data.hypaV3Presets ??= [
        createHypaV3Preset("Default", {
            summarizationPrompt: data.supaMemoryPrompt ? data.supaMemoryPrompt : "",
            ...data.hypaV3Settings
        })
    ]
    normalizeHypaV3Presets(data)
    normalizeTranslatorPresetState(data)
    data.showDeprecatedTriggerV2 ??= false
    data.returnCSSError ??= true
    data.realmDirectOpen ??= false
    data.blockedRealmCreators ??= []
    data.checkCorruption ??= false
    data.toggleConfirmRecommendedPreset ??= false
    data.useExperimentalGoogleTranslator ??= false
    data.thinkingType ??= 'budget'
    data.deepseekThinkingType ??= 'off'
    data.adaptiveThinkingEffort ??= 'high'
    data.deepseekReasoningEffort ??= 'high'
    if(data.antiClaudeOverload){ //migration
        data.antiClaudeOverload = false
        data.antiServerOverloads = true
    }
    data.hypaCustomSettings = {
        url: data.hypaCustomSettings?.url ?? "",
        key: data.hypaCustomSettings?.key ?? "",
        model: data.hypaCustomSettings?.model ?? ""     
    }
    data.doNotChangeSeperateModels ??= false
    data.seperateModels ??= {
        memory: '',
        emotion: '',
        translate: '',
        otherAx: ''
    }
    data.modelTools ??= []
    data.enableScrollToActiveChar ??= true
    
    // Must run before the merge below: the merge appends the presetSlot rows, and the migration only runs while none exist.
    migratePresetSlots(data)

    // Merge existing hotkeys with new default hotkeys
    if (!data.hotkeys) {
        data.hotkeys = safeStructuredClone(defaultHotkeys)
    } else {
        const existingActions = new Set(data.hotkeys.map(h => h.action))
        const newHotkeys = defaultHotkeys.filter(h => !existingActions.has(h.action))
        if (newHotkeys.length > 0) {
            data.hotkeys.push(...safeStructuredClone(newHotkeys))
        }
    }
    
    // Remove scrollToActiveChar hotkey if feature is disabled
    if (data.enableScrollToActiveChar === false) {
        data.hotkeys = data.hotkeys.filter(h => h.action !== 'scrollToActiveChar')
    }
    
    data.fallbackModels ??= {
        memory: [],
        emotion: [],
        translate: [],
        otherAx: [],
        model: []
    }
    data.fallbackModels = {
        model: data.fallbackModels.model.filter((v) => v !== ''),
        memory: data.fallbackModels.memory.filter((v) => v !== ''),
        emotion: data.fallbackModels.emotion.filter((v) => v !== ''),
        translate: data.fallbackModels.translate.filter((v) => v !== ''),
        otherAx: data.fallbackModels.otherAx.filter((v) => v !== '')
    }
    data.customModels ??= []
    data.authRefreshes ??= []
    data.openAIFlexProcessing ??= false
    data.rememberToolUsage ??= true
    data.simplifiedToolUse ??= false
    data.streamGeminiThoughts ??= false
    data.settingsCloseButtonSize ??= 24
    data.hideAllImages ??= false
    data.ImagenModel ??= 'imagen-4.0-generate-001'
    data.ImagenImageSize ??= '1K'
    data.ImagenAspectRatio ??= '1:1'
    data.ImagenPersonGeneration ??= 'allow_all'
    data.openaiCompatImage ??= {
        url: '',
        key: '',
        model: '',
        size: '1024x1024',
        quality: 'auto'
    }
    data.wavespeedImage ??= {
        key: '',
        model: '',
        loras: [],
        reference_mode: '',
        reference_image: '',
        reference_base64image: ''
    }
    data.autoScrollToNewMessage ??= true
    data.alwaysScrollToNewMessage ??= false
    data.newMessageButtonStyle ??= 'bottom-center'
    data.chatLoadInitialPages = normalizeChatLoadPages(data.chatLoadInitialPages, DEFAULT_CHAT_LOAD_INITIAL_PAGES)
    data.chatLoadAdditionalPages = normalizeChatLoadPages(data.chatLoadAdditionalPages, DEFAULT_CHAT_LOAD_ADDITIONAL_PAGES)
    data.streamingDisplayOptimizationMode ??= (data as {largeChatPerformanceMode?: StreamingDisplayOptimizationMode}).largeChatPerformanceMode ?? 'off'
    delete (data as {largeChatPerformanceMode?: unknown}).largeChatPerformanceMode
    data.echoMessage ??= "Echo Message"
    data.echoDelay ??= 0
    if(!isNodeServer && !isTauri){
        //this is intended to forcely reduce the size of the database in web
        data.promptInfoInsideChat = false
    }
    data.createFolderOnBranch ??= true
    data.hamburgerButtonBottom ??= false
    // A profile that has not finished first-run setup starts with the model-data downloads off; choosing a provider there
    // turns them on. A profile that finished setup without the key keeps the earlier default of on.
    data.dynamicModelRegistry ??= data.didFirstSetup === true
    data.saveSignatures ??= false
    // If the user uses plugins, its probably better to enable RisuAI Pro Tools by default
    // Because its likely they are power users who would benefit from the features
    data.enableRisuaiProTools ??= data.plugins.length > 0
    data.keepSessionAlive = normalizeKeepSessionAlive(data.keepSessionAlive)
    data.visibleModes = normalizeVisibleModes(data.visibleModes)
    data.hideUnusedModes = normalizeHideUnusedModes(data.hideUnusedModes)
    data.loadouts ??= []
    data.loadoutApplyOptions = normalizeLoadoutApplyOptions(data.loadoutApplyOptions)
    data.longPressToPopupEditor ??= false
    data.customSidebarItems ??= []
    data.moveInsteadOfCopyOnCMPConvert ??= false
    data.useLegacyCBS ??= false
    data.coldstorage ??= data?.plugins?.length === 0
    for(const char of data.characters){
        for(const chat of char.chats ?? []){
            chat.isStreaming = false
            chat.activeStreamingDisplayOptimizationMode = undefined
        }
    }
    if (MEASURE) bootMark('setDatabase-body-end')
    changeLanguage(data.language)
    if (MEASURE) bootMark('changeLanguage-end')
    migrateConnectionsOnLoad(data)
}

export function setDatabase(data:StoredDatabase){
    prepareDatabase(data)
    setDatabaseLite(data)
}

/**
 * Holds each module's asset list as an `AssetList` so the list stays out of the
 * reactive graph. Idempotent: a list that is already an `AssetList` is not
 * written, so installing the live database again re-runs no module effect.
 */
function wrapModuleAssets(data:Database){
    if(!Array.isArray(data.modules)){
        return
    }
    // When `data` is the live database every list is read through a proxy, so
    // the tuples must come from a snapshot; a raw tree needs no copy.
    const live = data === DBState.db
    for(const mod of data.modules){
        const assets = mod?.assets
        if(!Array.isArray(assets) || assets instanceof AssetList){
            continue
        }
        mod.assets = toAssetList(live ? $state.snapshot(assets) : assets)
    }
}

export function setDatabaseLite(data:Database){
    wrapModuleAssets(data)
    DBState.db = data
}

interface getDatabaseOptions{
    snapshot?:boolean
}

export function getDatabase(options:getDatabaseOptions = {}):Database{
    if(options.snapshot){
        return $state.snapshot(DBState.db) as Database
    }
    return DBState.db as Database
}

export function getCurrentCharacter(options:getDatabaseOptions = {}):character|groupChat{
    return getCharacterByIndex(get(selectedCharID), options)
}

export function setCurrentCharacter(char:character|groupChat){
    if(!DBState.db.characters){
        DBState.db.characters = []
    }
    DBState.db.characters[get(selectedCharID)] = char
}

export function getCharacterByIndex(index:number,options:getDatabaseOptions = {}):character|groupChat{
    if(!DBState.db.characters){
        DBState.db.characters = []
    }
    const char = DBState.db.characters[index]
    // snapshot only the requested character instead of the whole database
    return options.snapshot ? $state.snapshot(char) as character|groupChat : char
}

export function setCharacterByIndex(index:number,char:character|groupChat){
    if(!DBState.db.characters){
        DBState.db.characters = []
    }
    DBState.db.characters[index] = char
}

export function getCurrentChat(){
    const char = getCurrentCharacter()
    return char?.chats?.[char.chatPage]
}

export function setCurrentChat(chat:Chat){
    const char = getCurrentCharacter()
    char.chats[char.chatPage] = chat
    setCurrentCharacter(char)
}

export interface DynamicOutput {
    autoAdjustSchema: boolean
    dynamicMessages: boolean
    dynamicMemory: boolean
    dynamicResponseTiming: boolean
    dynamicOutputPrompt: boolean
    showTypingEffect: boolean
    dynamicRequest: boolean
}

export interface RisuPersona {
    personaPrompt:string
    name:string
    icon:string
    largePortrait?:boolean
    id?:string
    note?:string
    embeddedModule?:RisuModule
}

export type BlockedRealmCreator = {
    id: string
    name: string
}

export interface Database{
    characters: (character|groupChat)[],
    /** Every stored chat key, one connection each; see connections/connections.ts. */
    connections?: Connection[]
    /** The working reverse-proxy connection ('' or absent means none). */
    proxyConnectionId?: string
    apiType: string
    mainPrompt: string
    jailbreak: string
    globalNote:string
    temperature: number
    askRemoval:boolean
    maxContext: number
    maxResponse: number
    frequencyPenalty: number
    PresensePenalty: number
    formatingOrder: FormatingOrderItem[]
    aiModel: string
    jailbreakToggle:boolean
    loreBookDepth: number
    loreBookToken: number,
    cipherChat: boolean,
    loreBook: {
        name:string
        data:loreBook[]
    }[]
    loreBookPage: number
    supaMemoryPrompt: string
    username: string
    userIcon: string
    userNote: string
    additionalPrompt: string
    descriptionPrefix: string
    language: string
    translator: string
    plugins: RisuPlugin[]
    currentPluginProvider: string
    zoomsize:number
    customBackground:string
    textgenWebUIStreamURL:string
    textgenWebUIBlockingURL:string
    autoTranslate: boolean
    fullScreen:boolean
    playMessage:boolean
    iconsize:number
    theme: string
    subModel:string
    emotionPrompt: string,
    formatversion:number
    waifuWidth:number
    waifuWidth2:number
    botPresets:botPreset[]
    botPresetsId:number
    /** Preset folders, one level. Absent until `setDatabase` makes the list; fork-only, carried untranslated by the `.bin`. */
    presetFolders?:PresetFolder[]
    /** Desktop-only Utility task presets. Absent unless the user has made one; a fork-only field that no `.bin` or config carries. */
    taskPresets?:TaskPreset[]
    /**
     * Utility workspaces: text files kept in the database. Absent until the user makes one; a fork-only field that no `.bin` carries.
     * A file read back with a damaged unit has no `text` and keeps its recorded `size`.
     */
    utilityWorkspaces?:UtilityWorkspace[]
    /**
     * Saved Utility conversations in creation order, readable ones and the placeholders of unreadable or repeated ones. Absent
     * until the first saved send; kept as store2 type 31 to 33 units and a fork-only field that no `.bin` carries. Every change
     * goes through the conversation writer as a whole assignment of a new list.
     */
    utilityConversations?:SavedConversation[]
    /**
     * The Iris history buckets whose imported conversation the person removed, `{[bucketKey]: {at}}`: a key's presence stops
     * the import from bringing the bucket back, whatever its value. Absent until a removal writes it; written only by the
     * conversation writer's removal functions, never by the import. A config-root field that no `.bin` export carries, that a
     * `.bin` import keeps from the page, that a settings-only `.rtb` leaves out and that the full `.rtb` carries.
     */
    irisHistoryImports?:{ [bucketKey: string]: { at: number } }
    /**
     * The history limits (counts and byte ceilings of saved conversations; 0 turns one off). Absent until the user sets one, read
     * only through `readUtilityLimits`; device storage policy, carried by the full `.rtb` and never by a `.bin`.
     */
    utilityHistoryLimits?:UtilityHistoryLimits
    /**
     * Tool rounds per reply in Utility and Hybrid. Absent reads as 25. Read only through `readToolRounds`. A stored value outside
     * 4..250 is read clamped and kept as stored. Fork-only; a `.bin` leaves it out and names it; settings-only and full `.rtb` carry it.
     */
    utilityToolRounds?:number
    /**
     * Tool rounds per Iris reply. Kept and carried, but no run reads it: Iris side chats use `utilityToolRounds`. Absent reads
     * as 25; above 25 only while `irisHigherLimits` is true. Read only through `readIrisToolRounds`. A stored value outside
     * 4..250 is read clamped and kept as stored. Fork-only; a `.bin` leaves it out and names it; settings-only and full `.rtb`
     * carry it.
     */
    irisToolRounds?:number
    /**
     * Suggestions Iris may hold undecided at once. Absent reads as 3; above 3 only while `irisHigherLimits` is true. Read only
     * through `readIrisCardLimit`. Carried like `irisToolRounds`.
     */
    irisCardLimit?:number
    /** Allows `irisToolRounds` above 25, `irisCardLimit` above 3 and the two pending limits above 1. Only the boolean true counts as on. Carried like `irisToolRounds`. */
    irisHigherLimits?:boolean
    /**
     * Delete suggestions Iris may hold undecided at once. Absent reads as 1; above 1 only while `irisHigherLimits` is true. Read
     * only through `readIrisPendingDeleteLimit`. Carried like `irisToolRounds`.
     */
    irisPendingDeleteLimit?:number
    /** New-character suggestions Iris may hold undecided at once; read and carried like `irisPendingDeleteLimit`. */
    irisPendingCreateLimit?:number
    /**
     * The skill library: one record per imported entry, whose zip archive is the `assets/sk-*.risuskill` file the record names.
     * Absent until the first import; a config-root field (not partitioned) that no `.bin` carries. A record this build cannot read
     * is kept as stored and still holds its file.
     */
    utilityLibrary?:LibraryRecord[]
    /**
     * The MCP servers a user added: one record per server, with its secret slots. Absent until the first one; a config-root field
     * (not partitioned) that no `.bin` or share export carries and that the full `.rtb` does. A record this build cannot read is
     * kept as stored and never rebuilt.
     */
    utilityMcpServers?:McpServerRecord[]
    /**
     * The custom slash commands a user made: one record per command, expanded when typed with a leading slash. Absent until the
     * first one; a config-root field (not partitioned) that no `.bin` carries and that the full `.rtb` does. A record this build
     * cannot read, and a value that is not a list, are kept as stored and never rebuilt (format note in `customCommands.ts`).
     */
    slashCommands?:CustomCommandRecord[]
    /**
     * The assistants a user made: one open-JSON record per assistant `{v: 1, id, presetId, name?, persona?, memory?}`. Absent until
     * the first one; a config-root field (not partitioned) that no `.bin` and no settings-only `.rtb` carries, and that the full
     * `.rtb` does. A record this build cannot read, a record's unknown keys and a value that is not a list are kept as stored and
     * never rebuilt (format note in `assistantModel.ts`).
     */
    utilityAssistants?:UtilityAssistantRecord[]
    /** The id of the default Hybrid assistant. Absent for none; a value that is not a known id reads as none and is kept as stored. Same carriage as `utilityAssistants`. */
    defaultUtilityAssistantId?:string
    /** The id of the assistant side chats use. Absent for the built-in; a value that is not a known id reads as the built-in and is kept as stored. Carried like `defaultUtilityAssistantId`: not in a `.bin` export, left out of a settings-only `.rtb`, carried by the full `.rtb`, and kept on a `.bin` import. */
    sideChatAssistantId?:string
    /**
     * The assistant memory: one open-JSON container `{v: 1, notes?, suppressed?, legacyChats?, recallCount?, ...}`. Absent
     * until the first write; a config-root field (not partitioned) that no `.bin` and no settings-only `.rtb` carries, and that
     * the full `.rtb` does. A container this build cannot read (a newer `v`, a non-array member) and an entry it cannot read are
     * kept as stored and never rebuilt (format note in `memoryModel.ts`).
     */
    utilityMemory?:UtilityMemoryContainer
    /**
     * The shared schedule list (reminders and scheduled runs): an open-JSON array of entries, kept as stored (an entry this
     * build cannot read, an inert entry and a non-array container included). Absent until the first write; a config-root field
     * (not partitioned) that no `.bin` and no settings-only `.rtb` carries, and that the full `.rtb` does.
     */
    utilitySchedules?:unknown[]
    /**
     * The library's import limits: per-key non-negative integers, an absent key is the default and 0 turns that limit off. Unknown
     * keys and unusable values are kept as stored; device storage policy, carried by the full `.rtb` and never by a `.bin`.
     */
    utilityLibraryLimits?:{ fileBytes?:number, entryFiles?:number, entryBytes?:number, entries?:number, totalBytes?:number }
    /**
     * Unsent message edits and the long-chat hint's "already shown" flags, one entry per chat, kept as one whole store2 unit.
     * Absent when there are none; a fork-only field that no `.bin` carries.
     */
    chatDrafts?:ChatDraftEntry[]
    /** Installed theme packs, read only through `readPackRecord`. Absent until the first install; a fork-only field that no `.bin` carries. */
    themePacks?:unknown[]
    /** The active theme pack's record id, or a built-in theme's `builtin:<slug>`. Absent until a pack is activated; fork-only, never in a `.bin`. */
    activeThemePack?:string
    /** The scheme in effect before the theme-pack scheme was entered; read only through `readSchemeSnapshot`. Absent unless the pack scheme is or was entered; fork-only, never in a `.bin`. */
    themePackSchemeSnapshot?:ThemePackSchemeSnapshot
    /** Per-model price overrides in USD per 1M tokens. Absent until one is set; fork-only, never in a `.bin`. */
    usagePriceOverrides?:Record<string, PriceOverride>
    /** Months of usage statistics kept; absent keeps every month. Fork-only, never in a `.bin`. */
    usageRetentionMonths?:UsageRetentionMonths
    /** Shows the Iris assistant button on the chat screen. Absent means off; fork-only, never in a `.bin`. */
    irisEnabled?:boolean
    /**
     * The voice setting of the retired Iris sheet. No code reads it: it is carried in a full `.rtb`, excluded from a settings-only one, deleted from a `.bin`, and
     * any stored value is kept as stored. Fork-only, never in a `.bin`.
     */
    assistantPersona?:'iris'|'plain'
    /** Selects ChroMemory, the fork-only memory engine; while true it wins over the legacy engine flags. Absent until chosen; fork-only, never in a `.bin`. */
    ltmEngine?:boolean
    /** ChroMemory settings, read only through `readLtmSettings` (unknown keys kept, a bad shape read as defaults, never written back by a read). Absent until set; fork-only, never in a `.bin`. */
    ltmSettings?:unknown
    sdProvider: string
    webUiUrl:string
    sdSteps:number
    sdCFG:number
    sdConfig:sdConfig
    NAIImgUrl:string
    NAIApiKey:string
    NAIImgModel:string
    NAII2I:boolean
    NAIREF:boolean
    NAIImgConfig:NAIImgConfig
    ttsAutoSpeech?:boolean
    promptPreprocess:boolean
    bias: [string, number][]
    swipe:boolean
    instantRemove:boolean
    textTheme: string
    customTextTheme: {
        FontColorStandard: string,
        FontColorBold : string,
        FontColorItalic : string,
        FontColorItalicBold : string,
        FontColorQuote1 : string | null,
        FontColorQuote2 : string | null
    }
    requestRetrys:number
    localNetworkMode:boolean
    localNetworkTimeoutSec:number
    emotionPrompt2:string
    useSayNothing:boolean
    didFirstSetup: boolean
    showUnrecommended:boolean
    elevenLabKey:string
    voicevoxUrl:string
    useExperimental:boolean
    /** Retired switch that nothing reads; kept so older saves load. Fork-only, never in a `.bin`. */
    rapidCbsEngine?:boolean
    /** Warns when a running plugin is slow or not answering. Absent means off; fork-only, never in a `.bin`. */
    pluginSlowNotice?:boolean
    showMemoryLimit:boolean
    roundIcons:boolean
    useStreaming:boolean
    supaMemoryKey:string
    hypaMemoryKey:string
    voyageApiKey:string
    supaModelType:string
    textScreenColor?:string
    textBorder?:boolean
    textScreenRounded?:boolean
    textScreenBorder?:string
    characterOrder:(string|folder)[]
    hordeConfig:hordeConfig,
    novelai:{
        model:string
    }
    globalscript: customscript[],
    sendWithEnter:boolean
    fixedChatTextarea:boolean
    clickToEdit: boolean
    enableBlockPartialEdit: boolean
    enableDragPartialEdit: boolean
    koboldURL:string
    useAutoSuggestions:boolean
    autoSuggestPrompt:string
    autoSuggestPrefix:string
    autoSuggestClean:boolean
    useChatCopy:boolean,
    useAutoTranslateInput:boolean
    imageCompression:boolean
    classicMaxWidth: boolean,
    useChatSticker:boolean,
    useAdditionalAssetsPreview:boolean,
    /** Kept for the upstream `.bin` round trip only; nothing reads it (CHORE-557). */
    usePlainFetch:boolean
    hypaMemory:boolean
    hypav2:boolean
    memoryAlgorithmType:string // To enable new memory module/algorithms 
    proxyRequestModel:string
    ooba:OobaSettings
    ainconfig: AINsettings
    personaPrompt:string
    openrouterRequestModel:string
    openrouterRequestModelName:string
    openrouterInputMode:'list'|'manual'
    openrouterMiddleOut:boolean
    nanogptRequestModel:string
    nanogptRequestModelName:string
    nanogptInputMode:'list'|'manual'
    nanogptProvider:string
    nanogptSubscriptionState:string
    nanogptUseSubscriptionEndpoint:boolean
    openrouterFallback:boolean
    selectedPersona:number
    personas:RisuPersona[]
    assetWidth:number
    animationSpeed:number
    botSettingAtStart:false
    NAIsettings:NAISettings
    hideRealm:boolean
    blockedRealmCreators:BlockedRealmCreator[]
    colorScheme:ColorScheme
    colorSchemeName:string
    customColorScheme:ColorScheme
    promptTemplate?:PromptItem[]
    forceProxyAsOpenAI?:boolean
    hypaModel:HypaModel
    saveTime?:number
    emotionProcesser:'submodel'|'embedding'|'decision',
    showMenuChatList?:boolean,
    translatorType:'google'|'deepl'|'none'|'llm'|'deeplX'|'bergamot',
    translatorInputLanguage?:string
    htmlTranslation?:boolean,
    NAIadventure?:boolean,
    NAIappendName?:boolean,
    deeplOptions:{
        key:string,
        freeApi:boolean
    }
    deeplXOptions:{
        url:string,
        token:string    
    }
    localStopStrings?:string[]
    autofillRequestUrl:boolean
    customProxyRequestModel:string
    generationSeed:number
    newOAIHandle:boolean
    gptVisionQuality:string
    /** The most pixels an attached image keeps: '1024', '1536', '2048' or '4096' per side of a square, or 'original'. Anything else reads as '1024'. */
    attachedImageSize?:string
    /** The reasoning settings the Custom API's server understands, ticked by the user. Absent means none. */
    customApiReasoning?:OwnServerReasoning[]
    reverseProxyOobaMode:boolean
    reverseProxyOobaArgs: OobaChatCompletionRequestParams
    huggingfaceKey:string
    fishSpeechKey:string
    allowAllExtentionFiles?:boolean
    translatorPrompt:string
    translatorMaxResponse:number
    translatorPresets: TranslatorPreset[]
    translatorPresetId: number
    top_p: number,
    google: {
        projectId: string
    }
    chainOfThought?:boolean
    genTime:number
    promptSettings: PromptSettings
    top_k:number
    repetition_penalty:number
    min_p:number
    top_a:number
    claudeAws:boolean
    lastPatchNoteCheckVersion?:string,
    removePunctuationHypa?:boolean
    memoryLimitThickness?:number
    modules: RisuModule[]
    enabledModules: string[]
    sideMenuRerollButton?:boolean
    requestInfoInsideChat?:boolean
    additionalParams:[string, string][]
    applyAdditionalParamsToAll:boolean
    heightMode:string
    noWaitForTranslate:boolean
    antiClaudeOverload:boolean
    maxSupaChunkSize:number
    ollamaURL:string
    ollamaModel:string
    ollamaModelSource:'local'|'cloud'
    ollamaInputMode:'list'|'manual'
    ollamaRequestFormat:LLMFormat
    ollamaModelName:string
    ollamaCloudModel:string
    ollamaCloudModelName:string
    ollamaThinkingMode:'auto'|'off'|'on'|'low'|'medium'|'high'
    autoContinueChat:boolean
    autoContinueMinTokens:number
    removeIncompleteResponse:boolean
    customTokenizer:string
    instructChatTemplate:string
    JinjaTemplate:string
    openrouterProvider: {
        order: string[]
        only: string[]
        ignore: string[]
    }
    useInstructPrompt:boolean
    hanuraiTokens:number
    hanuraiSplit:boolean
    hanuraiEnable:boolean
    textAreaSize:number
    sideBarSize:number
    textAreaTextSize:number
    combineTranslation:boolean
    dynamicAssets:boolean
    dynamicAssetsEditDisplay:boolean
    customPromptTemplateToggle:string
    globalChatVariables:{[key:string]:string}
    templateDefaultVariables:string
    hypaAllocatedTokens:number
    hypaChunkSize:number
    goCharacterOnImport:boolean
    dallEQuality:string
    font: string
    customFont: string
    lineHeight: number
    stabilityModel: string
    stabilityKey: string
    stabllityStyle: string
    legacyTranslation: boolean
    comfyConfig: ComfyConfig
    comfyUiUrl: string
    useLegacyGUI: boolean
    claudeCachingExperimental: boolean
    hideApiKey: boolean
    unformatQuotes: boolean
    enableDevTools: boolean
    falToken: string
    falModel: string
    falLora: string
    falLoraName: string
    falLoraScale: number
    moduleIntergration: string
    customCSS: string
    // Upstream setting with no reader here; kept so a .bin round trip carries it unchanged.
    betaMobileGUI:boolean
    jsonSchemaEnabled:boolean
    jsonSchema:string
    strictJsonSchema:boolean
    extractJson:string
    /** `messages` and `imports` are the old counters; every other key is a usage ledger key (`src/ts/usage/usageLedger.ts`). */
    statics: {
        messages: number
        imports: number
        [key: string]: number
    }
    customQuotes:boolean
    customQuotesData?:[string, string, string, string]
    groupTemplate?:string
    groupOtherBotRole?:string
    customGUI:string
    guiHTML:string
    OAIPrediction:string
    customAPIFormat:LLMFormat
    systemContentReplacement:string
    systemRoleReplacement:'user'|'assistant'
    vertexClientEmail: string
    vertexAccessToken: string
    vertexAccessTokenExpires: number
    vertexRegion: string
    seperateParametersEnabled:boolean
    seperateParameters:{
        memory: SeparateParameters,
        emotion: SeparateParameters,
        translate: SeparateParameters,
        otherAx: SeparateParameters
        overrides: Record<string, SeparateParameters>
        taskModes?: Partial<Record<TaskKey, 'same'|'own'>>
    }
    translateBeforeHTMLFormatting:boolean
    autoTranslateCachedOnly:boolean
    notification: boolean
    customFlags: LLMFlags[]
    enableCustomFlags: boolean
    googleClaudeTokenizing: boolean
    presetChain: string
    legacyMediaFindings?:boolean
    geminiStream?:boolean
    assetMaxDifference:number
    auxModelUnderModelSettings:boolean
    menuSideBar:boolean
    pluginV2: RisuPlugin[]
    showSavingIcon:boolean
    presetRegex: customscript[]
    banCharacterset:string[]
    showPromptComparison:boolean
    hypaV3:boolean
    hypaV3Settings: HypaV3Settings // legacy
    hypaV3Presets: HypaV3Preset[]
    hypaV3PresetId: number
    realmDirectOpen:boolean
    inlayErrorResponse:boolean
    reasoningEffort:number
    bulkEnabling:boolean
    showTranslationLoading: boolean
    showDeprecatedTriggerV1:boolean
    showDeprecatedTriggerV2:boolean
    returnCSSError:boolean
    checkCorruption?: boolean
    toggleConfirmRecommendedPreset?: boolean
    useExperimentalGoogleTranslator:boolean
    thinkingTokens: number
    thinkingType: 'off' | 'budget' | 'adaptive'
    deepseekThinkingType: 'off' | 'enabled'
    adaptiveThinkingEffort: 'low' | 'medium' | 'high' | 'xhigh' | 'max'
    deepseekReasoningEffort: 'low' | 'high' | 'max'
    antiServerOverloads: boolean
    hypaCustomSettings: {
        url: string,
        key: string,
        model: string,       
    },
    localActivationInGlobalLorebook: boolean
    showFolderName: boolean
    automaticCachePoint: boolean
    coldstorage: boolean
    /**
     * Whether the startup pass archives characters. Absent means on (a profile
     * that never touched the setting); `true` is an explicit opt-in; `false` is
     * the user's opt-out. Read it as `!== false`, never as a plain truthiness.
     */
    archiveCharacters?: boolean
    claudeRetrivalCaching: boolean
    outputImageModal: boolean
    playMessageOnTranslateEnd:boolean
    seperateModelsForAxModels:boolean
    seperateModels:{
        memory: string
        emotion: string
        translate: string
        otherAx: string
    }
    doNotChangeSeperateModels:boolean
    modelTools: string[]
    hotkeys:Hotkey[]
    fallbackModels: {
        memory: string[],
        emotion: string[],
        translate: string[],
        otherAx: string[]
        model: string[]
    }
    doNotChangeFallbackModels: boolean
    /** Fork-only preset field locks beyond the three upstream flags (ids of locked groups); see storage/presetLocks.ts. Never in a `.bin`. */
    presetFieldLocks?: string[]
    fallbackWhenBlankResponse: boolean
    customModels: {
        id: string
        internalId: string
        format: LLMFormat
        tokenizer: LLMTokenizer
        name: string
        params: string
        flags: LLMFlags[]
        connectionId?: string
        /** The reasoning settings this model's server understands, ticked by the user. Absent means none. */
        reasoning?: OwnServerReasoning[]
    }[]
    igpPrompt:string
    useTokenizerCaching:boolean
    showMenuHypaMemoryModal:boolean
    authRefreshes:{
        url:string
        tokenUrl:string
        refreshToken:string
        clientId:string
        clientSecret:string
    }[]
    promptInfoInsideChat:boolean
    promptTextInfoInsideChat:boolean
    openAIFlexProcessing:boolean
    claudeBatching:boolean
    claude1HourCaching:boolean
    rememberToolUsage:boolean
    simplifiedToolUse:boolean
    /** Kept for the upstream `.bin` round trip only; nothing reads it (CHORE-557). */
    requestLocation:string
    /** Kept for the upstream `.bin` round trip only; nothing reads it (the new image handling is the only path). */
    newImageHandlingBeta?: boolean
    showFirstMessagePages:boolean
    streamGeminiThoughts:boolean
    verbosity:number
    dynamicOutput?:DynamicOutput
    hubServerType?:string
    pluginCustomStorage:{[key:string]:any}
    // Fork-marked: upstream's SaveKV namespaces (its `kv:<namespace>` blocks), carried verbatim and never
    // interpreted. Not plugin-visible; present only when a save held at least one such block. The values are
    // opaque JSON; a recursive JSON type here makes `$state.snapshot(DBState.db)` too deep for the type checker.
    upstreamKvBlocks?:{[namespace:string]:unknown}
    ImagenModel:string
    ImagenImageSize:string
    ImagenAspectRatio:string
    ImagenPersonGeneration:string,
    enableScrollToActiveChar:boolean
    openaiCompatImage: {
        url: string
        key: string
        model: string
        size: string
        quality: string
    }
    wavespeedImage: {
        key: string
        model: string
        loras: Array<{path: string, scale: number}>,
        reference_mode: string
        reference_image: string
        reference_base64image: string
    }
    settingsCloseButtonSize:number
    promptDiffPrefs:PromptDiffPrefs
    enableBookmark?: boolean
    hideAllImages?: boolean
    autoScrollToNewMessage?: boolean
    alwaysScrollToNewMessage?: boolean
    newMessageButtonStyle?: string
    chatLoadInitialPages?: number
    chatLoadAdditionalPages?: number
    streamingDisplayOptimizationMode?: StreamingDisplayOptimizationMode
    pluginDevelopMode?: boolean
    echoMessage?:string
    echoDelay?:number
    createFolderOnBranch?:boolean
    hamburgerButtonBottom?:boolean
    enableRemoteSaving?:boolean
    blockquoteStyling?:boolean
    dynamicModelRegistry?:boolean
    enableRisuaiProTools?:boolean
    epEnabled?:boolean
    seperateParametersByModel?:boolean
    disableSeperateParameterChangeOnPresetChange?:boolean
    saveSignatures?:boolean
    keepSessionAlive: KeepSessionAliveMode
    visibleModes: HomeMode[]
    hideUnusedModes: boolean
    /**
     * A HomeMode token chosen by the user's last Home switch. Absent means none chosen.
     * Fork-only profile config in the store2 config unit and the .bin root. Read only through
     * `normalizeLastHomeMode`. A token this build does not know is kept as stored. Never
     * normalised or defaulted on load.
     */
    lastHomeMode?: string
    /** Where each trashed character sat, so a restore can put it back. See `src/ts/trashOrigin.ts`. */
    trashOrigins?: TrashOrigin[]
    /** Per-character memo, library thumbnail and change log; any shape may be stored. Read only through `readCharMeta`. See `src/ts/characterMeta.ts`. */
    risutaniumCharMeta?: unknown
    /** Plugin display names, keyed by plugin name; any shape may be stored. Read only through `readPluginMeta`. See `src/ts/plugins/pluginMeta.ts`. */
    risutaniumPluginMeta?: unknown
    /** Module presets and the phone and PC defaults; any shape may be stored. Read only through `readModulePresets`. See `src/ts/process/modulePresets.ts`. */
    risutaniumModulePresets?: unknown
    /** Per-persona module sets, keyed by persona id; any shape may be stored. Read only through `readPersonaModuleSets`. See `src/ts/process/personaModuleSets.ts`. */
    risutaniumPersonaModules?: unknown
    longPressToPopupEditor?: boolean
    loadouts: Loadout[]
    loadoutApplyOptions: {
        modules: boolean
        globalVariables: boolean
        preset: boolean
        persona: boolean
    }
    disableAprilFools?:boolean
    customSidebarItems: CustomSideBarItem[]
    lastLoadedLoadoutName: string
    moveInsteadOfCopyOnCMPConvert?:boolean
    /** Renders CBS with the legacy JS parser instead of RapidCBS; an upstream key, carried in `.bin`. */
    useLegacyCBS?:boolean
}

/**
 * The chat keys a saved database held before they moved into connections. They are read only
 * where a stored or imported database is absorbed or exported; every request reads connections.
 */
export type LegacyKeyFields = {
    openAIKey?: string
    proxyKey?: string
    forceReplaceUrl?: string
    claudeAPIKey?: string
    novellistAPI?: string
    openrouterKey?: string
    nanogptKey?: string
    mancerHeader?: string
    mistralKey?: string
    ollamaApiKey?: string
    cohereAPIKey?: string
    vertexPrivateKey?: string
    OaiCompAPIKeys?: {[key:string]:string}
    google?: { accessToken?: string }
    novelai?: { token?: string }
    hordeConfig?: { apiKey?: string }
}

/** A database as stored: the current shape plus the legacy key fields a save or import may still carry. */
export type StoredDatabase = Omit<Database, 'customModels'> & LegacyKeyFields & {
    customModels: (Database['customModels'][number] & { key?: string, url?: string })[]
}

export interface CustomSideBarItem{
    id: string
    type: 'model'|'databaseKey'|'loadout'|'persona'|'preset'|'setting'
    subType: string
    label: string
}

export interface SeparateParameters{
    temperature?:number
    top_k?:number
    repetition_penalty?:number
    min_p?:number
    top_a?:number
    top_p?:number
    frequency_penalty?:number
    presence_penalty?:number
    reasoning_effort?:number
    thinking_tokens?:number
    thinking_type?: 'off' | 'budget' | 'adaptive'
    deepseek_thinking_type?: 'off' | 'enabled'
    adaptive_thinking_effort?: 'low' | 'medium' | 'high' | 'xhigh' | 'max'
    deepseek_reasoning_effort?: 'low' | 'high' | 'max'
    outputImageModal?:boolean
    verbosity?:number
}

type OutputModal = 'image'|'audio'|'video'

export interface customscript{
    comment: string;
    in:string
    out:string
    type:string
    flag?:string
    ableFlag?:boolean

}

export type triggerscript = triggerscriptMain

export interface loreBook{
    key:string
    secondkey:string
    insertorder: number
    comment: string
    content: string
    mode: 'multiple'|'constant'|'normal'|'child'|'folder',
    alwaysActive: boolean
    selective:boolean
    extentions?:{
        risu_case_sensitive:boolean
    }
    activationPercent?:number
    loreCache?:{
        key:string
        data:string[]
    },
    useRegex?:boolean
    bookVersion?:number
    id?:string
    folder?:string
}

export interface character{
    type?:"character"
    name:string
    image?:string
    firstMessage:string
    desc:string
    notes:string
    chats:Chat[]
    chatFolders: ChatFolder[]
    chatPage: number
    viewScreen: 'emotion'|'none'|'imggen',
    bias: [string, number][]
    emotionImages: [string, string][]
    globalLore: loreBook[]
    chaId: string
    sdData: [string, string][]
    newGenData?: {
        prompt: string,
        negative: string,
        instructions: string,
        emotionInstructions: string,
    }
    customscript: customscript[]
    triggerscript: triggerscript[]
    utilityBot: boolean
    exampleMessage:string
    removedQuotes?:boolean
    creatorNotes:string
    systemPrompt:string
    postHistoryInstructions:string
    alternateGreetings:string[]
    tags:string[]
    creator:string
    characterVersion: string
    personality:string
    scenario:string
    firstMsgIndex:number
    loreSettings?:loreSettings
    loreExt?:any
    additionalData?: {
        tag?:string[]
        creator?:string
        character_version?:string
    }
    ttsMode?:string
    ttsSpeech?:string
    voicevoxConfig?:{
        speaker?: string
        SPEED_SCALE?: number
        PITCH_SCALE?: number
        INTONATION_SCALE?: number
        VOLUME_SCALE?: number
    }
    naittsConfig?:{
        customvoice?: boolean
        voice?: string
        version?: string
    }
    gptSoVitsConfig?:{
        url?:string
        use_auto_path?:boolean
        ref_audio_path?:string
        use_long_audio?:boolean
        ref_audio_data?: {
            fileName:string
            assetId:string
        }
        volume?:number
        text_lang?: "auto" | "auto_yue" | "en" | "zh" | "ja" | "yue" | "ko" | "all_zh" | "all_ja" | "all_yue" | "all_ko"
        text?:string
        use_prompt?:boolean
        prompt?:string | null
        prompt_lang?: "auto" | "auto_yue" | "en" | "zh" | "ja" | "yue" | "ko" | "all_zh" | "all_ja" | "all_yue" | "all_ko"
        top_p?:number
        temperature?:number
        speed?:number
        top_k?:number
        text_split_method?: "cut0" | "cut1" | "cut2" | "cut3" | "cut4" | "cut5"
    }
    fishSpeechConfig?:{
        model?: {
            _id:string
            title:string
            description:string
        },
        chunk_length:number,
        normalize:boolean,

    }
    supaMemory?:boolean
    additionalAssets?:[string, string, string][]
    ttsReadOnlyQuoted?:boolean
    replaceGlobalNote:string
    backgroundHTML?:string
    reloadKeys?:number
    backgroundCSS?:string
    license?:string
    private?:boolean
    additionalText:string
    oaiVoice?:string
    oaiTTSConfig?:{
        /** User opted into advanced OpenAI-compatible settings. When false/absent,
         *  tts.ts ignores the other fields and uses the legacy oaiVoice + db.openAIKey path. */
        enabled?: boolean
        /** Base URL, trailing slash trimmed at runtime. Falls back to 'https://api.openai.com/v1'. */
        baseURL?: string
        /** Per-character API key. Falls back to db.openAIKey; the Authorization header is omitted entirely when both are empty. */
        apiKey?: string
        /** Model ID. Falls back to 'tts-1'. */
        model?: string
        /** Freeform voice ID for custom endpoints. Falls back to character.oaiVoice, then to 'alloy'. */
        voice?: string
        /** Response format. Falls back to 'mp3'. */
        format?: 'mp3' | 'opus' | 'aac' | 'flac' | 'wav' | 'pcm'
    }
    virtualscript?:string
    scriptstate?:{[key:string]:string|number|boolean}
    depth_prompt?: { depth: number, prompt: string }
    extentions?:{[key:string]:any}
    largePortrait?:boolean
    lorePlus?:boolean
    /** Fork-only: Lore Plus entries recalled per message, 1 to 8; absent reads as 3. */
    loreMaxPicks?:number
    inlayViewScreen?:boolean
    hfTTS?: {
        model: string
        language: string
    },
    vits?: OnnxModelFiles
    realmId?:string
    imported?:boolean
    trashTime?:number
    nickname?:string
    source?:string[]
    group_only_greetings?:string[]
    creation_date?:number
    modification_date?:number
    ccAssets?: Array<{
        type: string
        uri: string
        name: string
        ext: string
    }>
    defaultVariables?:string
    onboarding?:CharacterOnboarding
    lowLevelAccess?:boolean
    hideChatIcon?:boolean
    lastInteraction?:number
    translatorNote?:string
    doNotChangeSeperateModels?:boolean
    escapeOutput?:boolean
    prebuiltAssetCommand?:boolean
    prebuiltAssetStyle?:string
    prebuiltAssetExclude?:string[]
    modules?:string[]
    moduleNamespace?:string
    coldstorage?:string
    coldStoragedChats?:string[]
    coldVersion?:number
    coldChatCount?:number
    customModuleToggle?:string
    /**
     * Device state: the `[name, path]` pairs this character's history retains. Carried by `.bin` and the store, never by
     * a card. Typed `unknown` because a stored value may have another shape; the readers narrow it.
     */
    risutanium_asset_retained?:unknown
    /**
     * Viewer preference, fork-only: carried by the store and `.bin`, never by a card; absent = off. While a reply
     * streams, the new chat screen shows a character count instead of the text.
     */
    risutanium_render_when_complete?:boolean
}


export interface loreSettings{
    tokenBudget: number
    scanDepth:number
    recursiveScanning: boolean
    fullWordMatching?: boolean
    /** Fork-only. With full-word matching, only `[A-Za-z0-9_]` make up a word, as in SillyTavern. Absent reads as off. */
    fullWordAsciiBoundary?: boolean
    /** Fork-only. Outside full-word matching, a key whose first letter is Korean, Japanese or Chinese must start at a word start. Absent reads as off. */
    cjkWordStart?: boolean
}


export interface groupChat{ 
    type: 'group'
    image?:string
    firstMessage:string
    chats:Chat[]
    chatFolders: ChatFolder[]
    chatPage: number
    name:string
    viewScreen: 'single'|'multiple'|'none'|'emp',
    characters:string[]
    characterTalks:number[]
    characterActive:boolean[]
    /** Fork-only. Member chaId -> {name, slot}, written when a member joins. Carried by the store2 core and the .bin, never by a card. Absent or malformed reads as empty. */
    risutanium_members?:unknown
    globalLore: loreBook[]
    autoMode: boolean
    useCharacterLore :boolean
    emotionImages: [string, string][]
    customscript: customscript[],
    chaId: string
    alternateGreetings?: string[]
    creatorNotes?:string,
    removedQuotes?:boolean
    firstMsgIndex?:number,
    loreSettings?:loreSettings
    supaMemory?:boolean
    ttsMode?:string
    suggestMessages?:string[]
    orderByOrder?:boolean
    backgroundHTML?:string,
    reloadKeys?:number
    backgroundCSS?:string
    oneAtTime?:boolean
    virtualscript?:string
    lorePlus?:boolean
    /** Fork-only: Lore Plus entries recalled per message, 1 to 8; absent reads as 3. */
    loreMaxPicks?:number
    trashTime?:number
    nickname?:string
    defaultVariables?:string
    lowLevelAccess?:boolean
    hideChatIcon?:boolean
    lastInteraction?:number

    //lazy hack for typechecking
    voicevoxConfig?:any
    ttsSpeech?:string
    naittsConfig?:any
    oaiVoice?:string
    oaiTTSConfig?:any
    hfTTS?: any
    vits?: OnnxModelFiles
    gptSoVitsConfig?:any
    fishSpeechConfig?:any
    ttsReadOnlyQuoted?:boolean
    exampleMessage?:string
    systemPrompt?:string
    replaceGlobalNote?:string
    additionalText?:string
    personality?:string
    scenario?:string
    translatorNote?:string
    additionalData?: any
    depth_prompt?: { depth: number, prompt: string }
    additionalAssets?:[string, string, string][]
    utilityBot?:boolean
    license?:string
    realmId:string
    prebuiltAssetCommand?:boolean
    prebuiltAssetStyle?:string
    prebuiltAssetExclude?:string[]
    modules?:string[]
    coldstorage?:string
    coldStoragedChats?:string[]
    coldVersion?:number
    coldChatCount?:number
}

/** A preset folder: a flat group, never nested. A preset names it through `botPreset.folderId`. */
export interface PresetFolder{
    id:string
    name:string
}

/** One text file of a utility workspace. `size` is the UTF-8 byte length of the text; a file whose unit could not be read has no `text`. */
export interface UtilityWorkspaceFile{
    id:string
    path:string
    text?:string
    size:number
    mtime:number
}

export interface UtilityWorkspace{
    id:string
    name:string
    createdAt:number
    files:UtilityWorkspaceFile[]
    /** Enabled library skills, remembered preset, instruction toggles and deny rules; absent until one is set. Read through workspaceConfig.ts. */
    config?:UtilityWorkspaceConfig
}

/**
 * One unsent message edit. `m` is `id:<message chatId>` or `idx:<message index>`; `bh` is the first 128 bits of SHA-256, as
 * 32 lowercase hex characters, over the UTF-8 bytes of the message text the edit started from; `at` is the capture time
 * in milliseconds. Open to extra keys: a field this build does not know is kept.
 */
export interface PersistedEditDraft{
    m:string
    text:string
    bh:string
    at:number
    [extra:string]:unknown
}

/** One chat's unsent edits and hint flag, keyed by the character's `chaId` and the chat's id. Open to extra keys. */
export interface ChatDraftEntry{
    cha:string
    chat:string
    shown?:true
    drafts?:PersistedEditDraft[]
    [extra:string]:unknown
}

export interface botPreset{
    name?:string
    /** Stable id, minted on load when absent. Fork-only; a single-preset export omits it. */
    id?:string
    /** The folder this preset sits in; a value that names no folder reads as none. */
    folderId?:string
    /** Hotkey slot 1..9; a value outside that range is ignored on read and never rewritten. */
    slot?:number
    apiType?: string
    openAIKey?: string
    localNetworkMode?: boolean
    localNetworkTimeoutSec?: number
    mainPrompt: string
    jailbreak: string
    globalNote:string
    temperature: number
    maxContext: number
    maxResponse: number
    frequencyPenalty: number
    PresensePenalty: number
    formatingOrder: FormatingOrderItem[]
    aiModel?: string
    subModel?:string
    currentPluginProvider?:string
    textgenWebUIStreamURL?:string
    textgenWebUIBlockingURL?:string
    forceReplaceUrl?:string
    forceReplaceUrl2?:string
    promptPreprocess: boolean,
    bias: [string, number][]
    proxyRequestModel?:string
    openrouterRequestModel?:string
    openrouterRequestModelName?:string
    proxyKey?:string
    proxyConnectionId?:string
    ooba: OobaSettings
    ainconfig: AINsettings
    koboldURL?: string
    NAISettings?: NAISettings
    autoSuggestPrompt?: string
    autoSuggestPrefix?: string
    autoSuggestClean?: boolean
    promptTemplate?:PromptItem[]
    NAIadventure?: boolean
    NAIappendName?: boolean
    localStopStrings?: string[]
    customProxyRequestModel?: string
    reverseProxyOobaArgs?: OobaChatCompletionRequestParams
    top_p?: number
    promptSettings?: PromptSettings
    repetition_penalty?:number
    min_p?:number
    top_a?:number
    openrouterProvider?: {
        order: string[]
        only: string[]
        ignore: string[]
    }
    useInstructPrompt?:boolean
    customPromptTemplateToggle?:string
    templateDefaultVariables?:string
    moduleIntergration?:string
    top_k?:number
    instructChatTemplate?:string
    JinjaTemplate?:string
    jsonSchemaEnabled?:boolean
    jsonSchema?:string
    strictJsonSchema?:boolean
    extractJson?:string
    groupTemplate?:string
    groupOtherBotRole?:string
    seperateParametersEnabled?:boolean
    seperateParameters?:{
        memory: SeparateParameters,
        emotion: SeparateParameters,
        translate: SeparateParameters,
        otherAx: SeparateParameters
        overrides: Record<string, SeparateParameters>
        taskModes?: Partial<Record<TaskKey, 'same'|'own'>>
    }
    customAPIFormat?:LLMFormat
    systemContentReplacement?: string
    systemRoleReplacement?: 'user'|'assistant'
    enableCustomFlags?: boolean
    customFlags?: LLMFlags[]
    image?:string
    regex?:customscript[]
    reasonEffort?:number
    thinkingTokens?:number
    thinkingType?: 'off' | 'budget' | 'adaptive'
    deepseekThinkingType?: 'off' | 'enabled'
    adaptiveThinkingEffort?: 'low' | 'medium' | 'high' | 'xhigh' | 'max'
    deepseekReasoningEffort?: 'low' | 'high' | 'max'
    outputImageModal?:boolean
    seperateModelsForAxModels?:boolean
    seperateModels?:{
        memory: string
        emotion: string
        translate: string
        otherAx: string
    }
    modelTools?:string[]
    fallbackModels?: {
        memory: string[],
        emotion: string[],
        translate: string[],
        otherAx: string[]
        model: string[]
    }
    fallbackWhenBlankResponse?: boolean
    verbosity?:number
    dynamicOutput?:DynamicOutput
}


interface hordeConfig{
    model:string
    softPrompt:string
}

export interface folder{
    name:string
    data:string[]
    color:string
    id:string
    imgFile?:string
    img?:string
}


interface sdConfig{
    width:number
    height:number
    sampler_name:string
    script_name:string
    denoising_strength:number
    enable_hr:boolean
    hr_scale: number
    hr_upscaler:string
}

export interface NAIImgConfig{
    width:number,
    height:number,
    sampler:string,
    noise_schedule:string,
    steps:number,
    scale:number,
    cfg_rescale:number,
    sm:boolean,
    sm_dyn:boolean,
    noise:number,
    strength:number,
    image:string,
    base64image:string,
    InfoExtracted:number,
    //add 4
    autoSmea:boolean,
    use_coords:boolean,
    legacy_uc: boolean,
    v4_prompt:NAIImgConfigV4Prompt,
    v4_negative_prompt:NAIImgConfigV4NegativePrompt,
    //add vibe
    reference_image_multiple?:string[],
    reference_strength_multiple?:number[],
    vibe_data?:NAIVibeData,
    vibe_model_selection?:string
    //add variety+ and decrisp options
    variety_plus:boolean,
    decrisp:boolean,
    //add character reference
    reference_mode:string,
    character_image:string,
    character_base64image:string,
    style_aware:boolean,
}

//add 4
interface NAIImgConfigV4Prompt{
    caption: NAIImgConfigV4Caption,
    use_coords: boolean,
    use_order: boolean
}
//add 4
interface NAIImgConfigV4NegativePrompt{
    caption: NAIImgConfigV4Caption,
    legacy_uc: boolean
}
//add 4
interface NAIImgConfigV4Caption{
    base_caption: string,
    char_captions: NAIImgConfigV4CharCaption[]
}
//add 4
interface NAIImgConfigV4CharCaption{
    char_caption: string,
    centers:
        {
            x: number,
            y: number
        }[]
}

// NAI Vibe Data interfaces
interface NAIVibeData {
    identifier: string;
    version: number;
    type: string;
    image: string;
    id: string;
    encodings: {
        [key: string]: {
            [key: string]: NAIVibeEncoding;
        }
    };
    name: string;
    thumbnail: string;
    createdAt: number;
    importInfo: {
        model: string;
        information_extracted: number;
        strength: number;
    };
}

interface NAIVibeEncoding {
    encoding: string;
    params: {
        information_extracted: number;
    };
}

interface ComfyConfig{
    workflow:string,
    posNodeID: string,
    posInputName:string,
    negNodeID: string,
    negInputName:string,
    timeout: number
}

export type FormatingOrderItem = 'main'|'jailbreak'|'chats'|'lorebook'|'globalNote'|'authorNote'|'lastChat'|'description'|'postEverything'|'personaPrompt'

export interface Chat{
    message: Message[]
    note:string
    name:string
    localLore: loreBook[]
    sdData?:string
    supaMemoryData?:string
    /**
     * Valid only while it equals the first line of `supaMemoryData`: that message is already summarised.
     * A send write keeps it only if it was valid before the write and still equals the new first line;
     * a stale value is deleted by that write. Memory rewritten outside the fork (for example an
     * upstream re-summary) to the same first line is still read as covered.
     */
    supaMemoryCoveredId?:string
    hypaV2Data?:SerializableHypaV2Data
    lastMemory?:string
    suggestMessages?:string[]
    isStreaming?:boolean
    activeStreamingDisplayOptimizationMode?:StreamingDisplayOptimizationMode
    scriptstate?:{[key:string]:string|number|boolean}
    modules?:string[]
    id?:string
    bindedPersona?:string
    fmIndex?:number
    hypaV3Data?:SerializableHypaV3Data
    folderId?:string
    lastDate?:number
    bookmarks?: string[];
    bookmarkNames?: { [chatId: string]: string };
    useLocallySetGlobalVariables?: boolean
    GLGlobalVariables?: { [key: string]: string }
    /**
     * The jailbreak switch of this chat alone. Read only while `useLocallySetGlobalVariables` is `true` and the value is a
     * boolean; otherwise the global `jailbreakToggle` decides. Fork-only: a `.bin` export leaves it out, and absent means
     * "use the global value".
     */
    scopedJailbreak?: boolean
    /**
     * The memory switch of this chat alone. Read only while `useLocallySetGlobalVariables` is `true` and the value is a
     * boolean; otherwise the owner's `supaMemory` decides. Parked per branch like the memory it switches
     * (`ChatAltMemory.scopedMemory`). Fork-only: a `.bin` export leaves it out, and absent means "use the owner's value".
     */
    scopedMemory?: boolean
    /** Hides the avatar and the visible name of every message of this chat in the chat shell. Fork-only; absent means shown. */
    hideNames?: boolean
    /**
     * Set when a reply to this chat finished (`'reply'`) or failed or was stopped (`'error'`) while the chat was not on screen;
     * cleared when the chat is on screen again. Fork-only: a `.bin` export leaves it out. Absent means none, and any other
     * value (written by a later build) reads as none, is kept by the clear, and is replaced by a new outcome.
     */
    unseenReply?: 'reply' | 'error'
    onboardingDone?: boolean
    /**
     * The messages that are not on the active path (`message`), oldest departure first. Absent when the chat has none;
     * the store keeps them in units of their own (type 25) and an empty list saves exactly like an absent one.
     */
    alt?: ChatAlt[]
}

/**
 * One message off the active path: `m` the message, `p` the `chatId` of the message it follows (null: the first
 * message), `a` the departure stamp. The store round-trips any further key of the record untouched.
 */
export interface ChatAlt{
    m: Message
    p: string|null
    a: number
    /** The branch state parked when this record's chain was left; removed again on arrival. */
    mem?: ChatAltMemory
}

/**
 * The per-branch state of a departed chain, parked on its first record. A field that is absent was not parked;
 * `null` parks "the chat had none".
 */
export interface ChatAltMemory{
    supaMemoryData?: string|null
    supaMemoryCoveredId?: string|null
    lastMemory?: string|null
    scriptstate?: {[key:string]:string|number|boolean}|null
    hypaV2Data?: SerializableHypaV2Data|null
    hypaV3Data?: SerializableHypaV3Data|null
    /** The chat's `scopedMemory` on that branch. A record without the key carries the live value; `null` parks "none". */
    scopedMemory?: boolean|null
}

export interface OnboardingOption{
    label:string
    value:string
}

export interface OnboardingQuestion{
    id:string
    title:string
    description?:string
    type:'single'|'multiple'|'text'
    varName:string
    required?:boolean
    options:OnboardingOption[]
    placeholder?:string
}

/** A creator-defined set of choices shown before a chat starts. Each answer is written to a chat variable. */
export interface CharacterOnboarding{
    enabled:boolean
    mode:'form'|'html'
    title?:string
    description?:string
    questions:OnboardingQuestion[]
    html?:string
    /** In HTML mode, renders the onboarding as a frameless full-viewport layout instead of the default popup. */
    fullCustomHTML?:boolean
    /** Also shows a floating button on the chat screen that opens the onboarding. */
    floatingButton?:boolean
    /** Custom HTML for the floating button; blank keeps the default button. */
    floatingButtonHTML?:string
}

export interface ChatFolder{
    id:string
    name?:string
    color?:string
    folded:boolean
}

export interface Message{
    role: 'user'|'char'
    data: string
    saying?: string
    chatId?:string
    time?: number
    generationInfo?: MessageGenerationInfo
    promptInfo?: MessagePresetInfo
    name?:string
    otherUser?:boolean
    disabled?:false|true|'allBefore'
    isComment?:boolean
    /** Set while a reply streams: this page never saw the stream end. Removed when it does. */
    interrupted?:true
}

export interface MessageGenerationInfo{
    model?: string
    generationId?: string
    inputTokens?: number
    outputTokens?: number
    maxContext?: number
    stopReason?: string
    truncated?: boolean
    tokenBreakdown?: PromptTokenBreakdown
    stageTiming?: {
        stage1?: number
        stage2?: number
        stage3?: number
        stage4?: number
    }
}

export type PromptTokenSource = 'prompt'|'description'|'persona'|'authorNote'|'lorebook'|'memory'|'chat'|'postEverything'|'other'

// Input tokens per prompt block. Zero entries are omitted to keep chat saves small.
export type PromptTokenBreakdown = Partial<Record<PromptTokenSource, number>>

export interface MessagePresetInfo{
    promptName?: string,
    promptToggles?: {key: string, value: string}[],
    promptText?: OpenAIChat[],
}

export interface PromptDiffPrefs {
    diffStyle: 'line' | 'intraline'
    formatStyle: 'raw' | 'card'
    viewStyle: 'unified' | 'split'
    isGrouped: boolean
    showOnlyChanges: boolean
    contextRadius: number
}

interface AINsettings{
    top_p: number,
    rep_pen: number,
    top_a: number,
    rep_pen_slope:number,
    rep_pen_range: number,
    typical_p:number
    badwords:string
    stoptokens:string
    top_k:number
}

export interface OobaSettings{
    max_new_tokens: number,
    do_sample: boolean,
    temperature: number,
    top_p: number,
    typical_p: number,
    repetition_penalty: number,
    encoder_repetition_penalty: number,
    top_k: number,
    min_length: number,
    no_repeat_ngram_size: number,
    num_beams: number,
    penalty_alpha: number,
    length_penalty: number,
    early_stopping: boolean,
    seed: number,
    add_bos_token: boolean,
    truncation_length: number,
    ban_eos_token: boolean,
    skip_special_tokens: boolean,
    top_a: number,
    tfs: number,
    epsilon_cutoff: number,
    eta_cutoff: number,
    formating:{
        header:string,
        systemPrefix:string,
        userPrefix:string,
        assistantPrefix:string
        seperator:string
        useName:boolean
    }
}


export const saveImage = saveImageGlobal

export const defaultAIN:AINsettings = {
    top_p: 0.7,
    rep_pen: 1.0625,
    top_a: 0.08,
    rep_pen_slope: 1.7,
    rep_pen_range: 1024,
    typical_p: 1.0,
    badwords: '',
    stoptokens: '',
    top_k: 140
}

export const defaultOoba:OobaSettings = {
    max_new_tokens: 180,
    do_sample: true,
    temperature: 0.7,
    top_p: 0.9,
    typical_p: 1,
    repetition_penalty: 1.15,
    encoder_repetition_penalty: 1,
    top_k: 20,
    min_length: 0,
    no_repeat_ngram_size: 0,
    num_beams: 1,
    penalty_alpha: 0,
    length_penalty: 1,
    early_stopping: false,
    seed: -1,
    add_bos_token: true,
    truncation_length: 4096,
    ban_eos_token: false,
    skip_special_tokens: true,
    top_a: 0,
    tfs: 1,
    epsilon_cutoff: 0,
    eta_cutoff: 0,
    formating:{
        header: "Below is an instruction that describes a task. Write a response that appropriately completes the request.",
        systemPrefix: "### Instruction:",
        userPrefix: "### Input:",
        assistantPrefix: "### Response:",
        seperator:"",
        useName:false,
    }
}


export const presetTemplate:botPreset = {
    name: "New Preset",
    apiType: "gemini-3-flash-preview",
    openAIKey: "",
    localNetworkMode: false,
    localNetworkTimeoutSec: 600,
    mainPrompt: defaultMainPrompt,
    jailbreak: defaultJailbreak,
    globalNote: "",
    temperature: 80,
    maxContext: 4000,
    maxResponse: 300,
    frequencyPenalty: 70,
    PresensePenalty: 70,
    formatingOrder: ['main', 'description', 'personaPrompt','chats','lastChat', 'jailbreak', 'lorebook', 'globalNote', 'authorNote'],
    aiModel: "gemini-3-flash-preview",
    subModel: "gemini-3-flash-preview",
    currentPluginProvider: "",
    textgenWebUIStreamURL: '',
    textgenWebUIBlockingURL: '',
    forceReplaceUrl: '',
    forceReplaceUrl2: '',
    promptPreprocess: false,
    proxyKey: '',
    bias: [],
    ooba: safeStructuredClone(defaultOoba),
    ainconfig: safeStructuredClone(defaultAIN),
    reverseProxyOobaArgs: {
        mode: 'instruct'
    },
    top_p: 1,
    useInstructPrompt: false,
    verbosity: 1
}

const defaultSdData:[string,string][] = [
    ["always", "solo, 1girl"],
    ['negative', ''],
    ["|character\'s appearance", ''],
    ['current situation', ''],
    ['$character\'s pose', ''],
    ['$character\'s emotion', ''],
    ['current location', ''],
]

export const defaultSdDataFunc = () =>{
    return safeStructuredClone(defaultSdData)
}

/** The working fields a saved preset never carries into a settings file: connection, endpoint and plugin-provider values. */
type PresetOmittedSourceFields = 'currentPluginProvider' | 'textgenWebUIStreamURL' | 'textgenWebUIBlockingURL' | 'koboldURL' | 'proxyConnectionId'

/**
 * The database fields the preset builders read: the preset record's working fields, plus the lock state `savedPresetFor` reads.
 * The connection and endpoint fields are optional, so a caller that never reads them need not supply them.
 */
export type WorkingPresetSource = Pick<Database, Exclude<typeof PRESET_RECORD_FIELDS[number], PresetOmittedSourceFields>>
    & Partial<Pick<Database, PresetOmittedSourceFields>> & LockHost
/**
 * A preset holding the working settings of `db` under `name`: every group, locked or not, because a lock governs switching
 * and saving into an existing slot, not creating a preset (a new preset is what the user was running).
 */
export function presetFromWorkingSettings(db:WorkingPresetSource, name:string, image:string):botPreset{
    return {
        name,
        apiType: db.apiType,
        openAIKey: '',
        localNetworkMode: db.localNetworkMode,
        localNetworkTimeoutSec: db.localNetworkTimeoutSec,
        mainPrompt:db.mainPrompt,
        jailbreak: db.jailbreak,
        globalNote: db.globalNote,
        temperature: db.temperature,
        maxContext: db.maxContext,
        maxResponse: db.maxResponse,
        frequencyPenalty: db.frequencyPenalty,
        PresensePenalty: db.PresensePenalty,
        formatingOrder: safeStructuredClone(db.formatingOrder),
        aiModel: db.aiModel,
        subModel: db.subModel,
        currentPluginProvider: db.currentPluginProvider,
        textgenWebUIStreamURL: db.textgenWebUIStreamURL,
        textgenWebUIBlockingURL: db.textgenWebUIBlockingURL,
        forceReplaceUrl: '',
        promptPreprocess: db.promptPreprocess,
        bias: safeStructuredClone(db.bias),
        koboldURL: db.koboldURL,
        proxyKey: '',
        proxyConnectionId: db.proxyConnectionId ?? '',
        ooba: safeStructuredClone(db.ooba),
        ainconfig: safeStructuredClone(db.ainconfig),
        proxyRequestModel: db.proxyRequestModel,
        openrouterRequestModel: db.openrouterRequestModel,
        openrouterRequestModelName: db.openrouterRequestModelName,
        NAISettings: safeStructuredClone(db.NAIsettings),
        promptTemplate: normalizePromptTemplate(db.promptTemplate) ?? null,
        NAIadventure: db.NAIadventure ?? false,
        NAIappendName: db.NAIappendName ?? false,
        localStopStrings: safeStructuredClone(db.localStopStrings),
        autoSuggestPrompt: db.autoSuggestPrompt,
        autoSuggestPrefix: db.autoSuggestPrefix,
        autoSuggestClean: db.autoSuggestClean,
        customProxyRequestModel: db.customProxyRequestModel,
        reverseProxyOobaArgs: safeStructuredClone(db.reverseProxyOobaArgs) ?? null,
        top_p: db.top_p ?? 1,
        promptSettings: safeStructuredClone(db.promptSettings) ?? null,
        repetition_penalty: db.repetition_penalty,
        min_p: db.min_p,
        top_a: db.top_a,
        openrouterProvider: safeStructuredClone(db.openrouterProvider),
        useInstructPrompt: db.useInstructPrompt,
        customPromptTemplateToggle: db.customPromptTemplateToggle ?? "",
        templateDefaultVariables: db.templateDefaultVariables ?? "",
        moduleIntergration: db.moduleIntergration ?? "",
        top_k: db.top_k,
        instructChatTemplate: db.instructChatTemplate,
        JinjaTemplate: db.JinjaTemplate ?? '',
        jsonSchemaEnabled:db.jsonSchemaEnabled??false,
        jsonSchema:db.jsonSchema ?? '',
        strictJsonSchema:db.strictJsonSchema ?? true,
        extractJson:db.extractJson ?? '',
        groupOtherBotRole: db.groupOtherBotRole ?? 'user',
        groupTemplate: db.groupTemplate ?? '',
        seperateParametersEnabled: db.seperateParametersEnabled ?? false,
        seperateParameters: safeStructuredClone(db.seperateParameters),
        customAPIFormat: safeStructuredClone(db.customAPIFormat),
        systemContentReplacement: db.systemContentReplacement,
        systemRoleReplacement: db.systemRoleReplacement,
        customFlags: safeStructuredClone(db.customFlags),
        enableCustomFlags: db.enableCustomFlags,
        regex: safeStructuredClone(db.presetRegex),
        image,
        reasonEffort: db.reasoningEffort ?? 0,
        thinkingTokens: db.thinkingTokens ?? null,
        thinkingType: db.thinkingType ?? 'budget',
        deepseekThinkingType: db.deepseekThinkingType ?? 'off',
        adaptiveThinkingEffort: db.adaptiveThinkingEffort ?? 'high',
        deepseekReasoningEffort: db.deepseekReasoningEffort ?? 'high',
        outputImageModal: db.outputImageModal ?? false,
        seperateModelsForAxModels: db.seperateModelsForAxModels ?? false,
        seperateModels: safeStructuredClone(db.seperateModels),
        modelTools: safeStructuredClone(db.modelTools),
        fallbackModels: safeStructuredClone(db.fallbackModels),
        fallbackWhenBlankResponse: db.fallbackWhenBlankResponse ?? false,
        verbosity: db.verbosity ?? 1,
        dynamicOutput: safeStructuredClone(db.dynamicOutput) ?? null
    }
}

/** What the appended preset is called: the name the "new preset" action gives one. */
const APPENDED_PRESET_NAME = 'New Preset'

/**
 * Appends the working settings as a new preset and points `botPresetsId` at it,
 * so no stored preset is overwritten and the working settings survive the next
 * preset switch.
 */
export function appendWorkingSettingsPreset(db:Database){
    const presets = Array.isArray(db.botPresets) ? db.botPresets : []
    presets.push(freshPresetMeta(presetFromWorkingSettings(db, APPENDED_PRESET_NAME, ''), {keepFolder: false}))
    db.botPresets = presets
    db.botPresetsId = presets.length - 1
}

function deepFreezeJson<T extends JsonValue>(value: T): T {
    if(typeof value === 'object' && value !== null){
        for(const item of Object.values(value)){
            deepFreezeJson(item)
        }
        Object.freeze(value)
    }
    return value
}

/**
 * The plain value the builder emits for a preset key after `setPreset` applied a slot that lacks it, for every key whose
 * value does not depend on the prior working settings: the `?? constant` fills of `setPreset`, the builder's own
 * fallbacks and its blanked connection fields. A slot that holds such a key nullish reloads to a working value the
 * builder saves as the same fill, so saving the fill back would only add a key.
 */
export const PRESET_NULLISH_FILLS: Readonly<Partial<Record<keyof botPreset, JsonValue>>> = deepFreezeJson({
    openAIKey: '',
    forceReplaceUrl: '',
    proxyKey: '',
    promptTemplate: null,
    NAIadventure: false,
    NAIappendName: false,
    customProxyRequestModel: '',
    reverseProxyOobaArgs: { mode: 'instruct' },
    top_p: 1,
    promptSettings: {
        assistantPrefill: '',
        postEndInnerFormat: '',
        sendChatAsSystem: false,
        sendName: false,
        utilOverride: false,
        maxThoughtTagDepth: -1,
    },
    openrouterProvider: { order: [], only: [], ignore: [] },
    useInstructPrompt: false,
    customPromptTemplateToggle: '',
    templateDefaultVariables: '',
    moduleIntergration: '',
    jsonSchemaEnabled: false,
    jsonSchema: '',
    strictJsonSchema: true,
    extractJson: '',
    groupOtherBotRole: 'user',
    groupTemplate: '',
    seperateParametersEnabled: false,
    seperateParameters: { memory: {}, emotion: {}, translate: {}, otherAx: {}, overrides: {} },
    customAPIFormat: PresetFillFormat.OpenAICompatible,
    systemContentReplacement: '',
    systemRoleReplacement: 'user',
    customFlags: [],
    enableCustomFlags: false,
    regex: [],
    reasonEffort: 0,
    thinkingTokens: null,
    thinkingType: 'budget',
    deepseekThinkingType: 'off',
    adaptiveThinkingEffort: 'high',
    deepseekReasoningEffort: 'high',
    outputImageModal: false,
    seperateModelsForAxModels: false,
    seperateModels: { memory: '', emotion: '', translate: '', otherAx: '' },
    modelTools: [],
    fallbackModels: { memory: [], emotion: [], translate: [], otherAx: [], model: [] },
    fallbackWhenBlankResponse: false,
    verbosity: 1,
    dynamicOutput: null,
})

/** The sub-keys of a carried container that `setPreset` fills when the slot's own container lacks them. */
export const PRESET_NESTED_FILLS: Readonly<Partial<Record<keyof botPreset, Readonly<Record<string, JsonValue>>>>> = deepFreezeJson({
    NAISettings: { cfg_scale: 1, mirostat_tau: 0, mirostat_lr: 1 },
    promptSettings: { maxThoughtTagDepth: -1 },
})

/** Whether `value` is the fill: any value that cannot be read as plain JSON (a bigint, a cycle) is not, so it is saved as it is. */
function matchesFill(value: unknown, fill: JsonValue): boolean {
    try{
        return sameJsonValue(toPlainJson(value), fill)
    }
    catch{
        return false
    }
}

/** An object that is neither null nor a list; a `$state` proxy and a plain object both qualify. */
function isObjectRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Puts back what the slot held for `key`: null where it held null, absent where it held nothing. */
function restoreSlotNullish(target: object, key: string, slotValue: unknown){
    if(slotValue === null){
        Reflect.set(target, key, null)
    }
    else{
        Reflect.deleteProperty(target, key)
    }
}

/**
 * Undoes, on the freshly built `saved`, every fill the working settings carry for a key the slot holds as nullish
 * (`== null`, never an own-key test: a reactive slot can hold own undefined keys that a replay's plain slot lacks).
 * A key the user edited to anything but the fill is kept, and so is every key the slot holds. Reads only `slot`, so the
 * page save and the fast-forward replay decide alike.
 */
function keepSlotNullish(saved: botPreset, slot: botPreset){
    for(const [key, fill] of Object.entries(PRESET_NULLISH_FILLS)){
        if(fill !== undefined && Reflect.get(slot, key) == null && matchesFill(Reflect.get(saved, key), fill)){
            restoreSlotNullish(saved, key, Reflect.get(slot, key))
        }
    }
    //a slot with no own legacy pair reloads the carried reference, so only a slot whose pair reloads '' is restored
    if(slot.proxyConnectionId == null && presetProxyRef(slot) === '' && saved.proxyConnectionId === ''){
        restoreSlotNullish(saved, 'proxyConnectionId', slot.proxyConnectionId)
    }
    for(const [container, fills] of Object.entries(PRESET_NESTED_FILLS)){
        const slotContainer = Reflect.get(slot, container)
        const savedContainer = Reflect.get(saved, container)
        //a slot without the container carried the previous one, which is saved whole
        if(fills === undefined || !isObjectRecord(slotContainer) || !isObjectRecord(savedContainer)){
            continue
        }
        for(const [sub, fill] of Object.entries(fills)){
            if(slotContainer[sub] == null && matchesFill(savedContainer[sub], fill)){
                restoreSlotNullish(savedContainer, sub, slotContainer[sub])
            }
        }
    }
}

/**
 * The preset that replaces `slot` when the working settings are saved into it: the rebuilt settings with the slot's
 * id, folder and hotkey slot carried over. The page save and the fast-forward replay both use it, so a concurrent
 * switch compares equal on both sides. A locked group is not saved: the saved preset keeps what the slot holds of it
 * (absent when the slot holds nothing), so a lock never erases or overwrites the slot's own value.
 * A key the slot holds as nullish stays so when the working value is the page's fill for it (or, for `proxyConnectionId`,
 * when the slot's own legacy pair reloads that value), so switching away from an unedited preset adds no key to it.
 */
export function savedPresetFor(db:WorkingPresetSource, slot:botPreset):botPreset{
    const saved = carryPresetMeta(presetFromWorkingSettings(db, slot.name, slot.image ?? ''), slot)
    keepSlotNullish(saved, slot)
    for(const group of lockedGroups(db)){
        for(const key of group.slotKeys){
            if(Object.hasOwn(slot, key)){
                Reflect.set(saved, key, safeStructuredClone(slot[key]))
            }
            else{
                Reflect.deleteProperty(saved, key)
            }
        }
    }
    return saved
}

export function saveCurrentPreset(){
    let db = DBState.db
    let pres = db.botPresets

    if(db.botPresetsId === -1){
        return
    }

    if(!Array.isArray(pres)){
        pres = []
    }
    //an id that names no preset (past the end, below -1, fractional, undefined, null) gets the working settings appended
    if(!Number.isInteger(db.botPresetsId) || db.botPresetsId < 0 || db.botPresetsId >= pres.length){
        db.botPresets = pres
        appendWorkingSettingsPreset(db)
        return
    }
    beforeActiveSlotOverwrite(pres[db.botPresetsId]?.id)
    pres[db.botPresetsId] = savedPresetFor(db, pres[db.botPresetsId])
    db.botPresets = pres
}


export function copyPreset(id:number){
    saveCurrentPreset()
    let db = DBState.db
    let pres = db.botPresets
    const newPres = freshPresetMeta(safeStructuredClone(pres[id]), {keepFolder: true})
    newPres.name += " Copy"
    db.botPresets.push(newPres)
}

export function changeToPreset(id =0, savecurrent = true){
    if(savecurrent){
        saveCurrentPreset()
    }
    let db = DBState.db
    let pres = db.botPresets
    const newPres = pres[id]
    presetSwitching(pres[db.botPresetsId]?.id, newPres?.id)
    db.botPresetsId = id
    setPreset(db, newPres)
}

export function setPreset(db:Database, newPres: botPreset){
    db.apiType = newPres.apiType ?? db.apiType
    db.localNetworkMode = newPres.localNetworkMode ?? db.localNetworkMode
    db.localNetworkTimeoutSec = newPres.localNetworkTimeoutSec ?? db.localNetworkTimeoutSec
    db.mainPrompt = newPres.mainPrompt ?? db.mainPrompt
    db.jailbreak = newPres.jailbreak ?? db.jailbreak
    db.globalNote = newPres.globalNote ?? db.globalNote
    db.maxContext = newPres.maxContext ?? db.maxContext
    db.maxResponse = newPres.maxResponse ?? db.maxResponse
    db.formatingOrder = safeStructuredClone(newPres.formatingOrder) ?? db.formatingOrder
    db.aiModel = newPres.aiModel ?? db.aiModel
    db.subModel = newPres.subModel ?? db.subModel
    db.currentPluginProvider = newPres.currentPluginProvider ?? db.currentPluginProvider
    db.textgenWebUIStreamURL = newPres.textgenWebUIStreamURL ?? db.textgenWebUIStreamURL
    db.textgenWebUIBlockingURL = newPres.textgenWebUIBlockingURL ?? db.textgenWebUIBlockingURL
    db.promptPreprocess = newPres.promptPreprocess ?? db.promptPreprocess
    db.bias = safeStructuredClone(newPres.bias) ?? db.bias
    db.koboldURL = newPres.koboldURL ?? db.koboldURL
    db.proxyConnectionId = presetProxyRef(newPres) ?? db.proxyConnectionId
    db.ooba = safeStructuredClone(newPres.ooba ?? db.ooba)
    db.ainconfig = safeStructuredClone(newPres.ainconfig ?? db.ainconfig)
    const nextOpenrouterModel = newPres.openrouterRequestModel ?? db.openrouterRequestModel
    db.openrouterRequestModelName = newPres.openrouterRequestModel != null && newPres.openrouterRequestModelName != null
        ? newPres.openrouterRequestModelName
        : nextOpenrouterModel !== db.openrouterRequestModel ? '' : db.openrouterRequestModelName
    db.openrouterRequestModel = nextOpenrouterModel
    db.proxyRequestModel = newPres.proxyRequestModel ?? db.proxyRequestModel
    db.NAIsettings = safeStructuredClone(newPres.NAISettings) ?? db.NAIsettings
    db.autoSuggestPrompt = newPres.autoSuggestPrompt ?? db.autoSuggestPrompt
    db.autoSuggestPrefix = newPres.autoSuggestPrefix ?? db.autoSuggestPrefix
    db.autoSuggestClean = newPres.autoSuggestClean ?? db.autoSuggestClean
    db.promptTemplate = normalizePromptTemplate(newPres.promptTemplate)
    db.NAIadventure = newPres.NAIadventure
    db.NAIappendName = newPres.NAIappendName
    db.NAIsettings.cfg_scale ??= 1
    db.NAIsettings.mirostat_tau ??= 0
    db.NAIsettings.mirostat_lr ??= 1
    db.localStopStrings = safeStructuredClone(newPres.localStopStrings)
    db.customProxyRequestModel = newPres.customProxyRequestModel ?? ''
    db.reverseProxyOobaArgs = safeStructuredClone(newPres.reverseProxyOobaArgs) ?? {
        mode: 'instruct'
    }
    db.promptSettings = safeStructuredClone(newPres.promptSettings) ?? {
        assistantPrefill: '',
        postEndInnerFormat: '',
        sendChatAsSystem: false,
        sendName: false,
        utilOverride: false,
    }
    db.promptSettings.maxThoughtTagDepth ??= -1
    db.openrouterProvider = safeStructuredClone(newPres.openrouterProvider)
    db.useInstructPrompt = newPres.useInstructPrompt ?? false
    db.customPromptTemplateToggle = newPres.customPromptTemplateToggle ?? ''
    db.templateDefaultVariables = newPres.templateDefaultVariables ?? ''
    db.moduleIntergration = newPres.moduleIntergration ?? ''
    db.instructChatTemplate = newPres.instructChatTemplate ?? db.instructChatTemplate
    db.JinjaTemplate = newPres.JinjaTemplate ?? db.JinjaTemplate
    db.jsonSchemaEnabled = newPres.jsonSchemaEnabled ?? false
    db.jsonSchema = newPres.jsonSchema ?? ''
    db.strictJsonSchema = newPres.strictJsonSchema ?? true
    db.extractJson = newPres.extractJson ?? ''
    db.groupOtherBotRole = newPres.groupOtherBotRole ?? 'user'
    db.groupTemplate = newPres.groupTemplate ?? ''
    if(!isLocked(db, 'separateParameters')){
        db.seperateParametersEnabled = newPres.seperateParametersEnabled ?? false
    }
    db.customAPIFormat = safeStructuredClone(newPres.customAPIFormat) ?? LLMFormat.OpenAICompatible
    db.systemContentReplacement = newPres.systemContentReplacement ?? ''
    db.systemRoleReplacement = newPres.systemRoleReplacement ?? 'user'
    db.customFlags = safeStructuredClone(newPres.customFlags) ?? []
    db.enableCustomFlags = newPres.enableCustomFlags ?? false
    db.presetRegex = safeStructuredClone(newPres.regex) ?? []
    db.outputImageModal = newPres.outputImageModal ?? false
    if(!isLocked(db, 'sampling')){
        db.temperature = newPres.temperature ?? db.temperature
        db.frequencyPenalty = newPres.frequencyPenalty ?? db.frequencyPenalty
        db.PresensePenalty = newPres.PresensePenalty ?? db.PresensePenalty
        db.top_p = newPres.top_p ?? 1
        db.repetition_penalty = newPres.repetition_penalty
        db.min_p = newPres.min_p
        db.top_a = newPres.top_a
        db.top_k = newPres.top_k ?? db.top_k
    }
    if(!isLocked(db, 'reasoning')){
        db.reasoningEffort = newPres.reasonEffort ?? 0
        db.thinkingTokens = newPres.thinkingTokens ?? null
        db.thinkingType = newPres.thinkingType ?? 'budget'
        db.deepseekThinkingType = newPres.deepseekThinkingType ?? 'off'
        db.adaptiveThinkingEffort = newPres.adaptiveThinkingEffort ?? 'high'
        db.deepseekReasoningEffort = newPres.deepseekReasoningEffort ?? 'high'
        db.verbosity = newPres.verbosity ?? 1
    }
    if(!isLocked(db, 'auxModels')){
        db.seperateModelsForAxModels = newPres.seperateModelsForAxModels ?? false
        db.seperateModels = safeStructuredClone(newPres.seperateModels) ?? {
            memory: '',
            emotion: '',
            translate: '',
            otherAx: ''
        }
    }
    if(!isLocked(db, 'fallbackModels')){
        db.fallbackModels = safeStructuredClone(newPres.fallbackModels) ?? {
            memory: [],
            emotion: [],
            translate: [],
            otherAx: [],
            model: []
        }
        db.fallbackWhenBlankResponse = newPres.fallbackWhenBlankResponse ?? false
    }
    if(isLocked(db, 'separateParameters')){
        db.seperateParameters = safeStructuredClone(db.seperateParameters)
    }
    else{
         db.seperateParameters = newPres.seperateParameters ? safeStructuredClone(newPres.seperateParameters) : {
            memory: {},
            emotion: {},
            translate: {},
            otherAx: {},
            overrides: {}
        }   
    }
    db.modelTools = safeStructuredClone(newPres.modelTools ?? [])
    db.dynamicOutput = safeStructuredClone(newPres.dynamicOutput)

    return db
}

import { encode as encodeMsgpack, decode as decodeMsgpack } from "msgpackr/index-no-eval";
import * as fflate from "fflate";
import type { OnnxModelFiles } from '../process/transformers';
import type { RisuModule } from '../process/modules';
import type { SerializableHypaV2Data } from '../process/memory/hypav2';
import { decodeRPack, encodeRPack } from '../rpack/rpack_js';
import { DBState, selectedCharID } from '../stores.svelte';
import { LLMFlags, LLMFormat, LLMTokenizer } from '../model/modellist';
import type { HypaModel } from '../process/memory/hypamemory';
import type { SerializableHypaV3Data } from '../process/memory/hypav3';
import { defaultHotkeys, type Hotkey } from '../defaulthotkeys';
import type { OpenAIChat } from '../process/index.svelte';
import type { Loadout } from '../loadout';
import { dropStoredVertexToken } from './legacyVertexToken';

/**
 * Exports one preset. The per-task translation is named in a confirm first; declining returns `cancelled` and nothing is
 * built, saved or returned for the Realm upload.
 */
export async function downloadPreset(id:number, type:'json'|'risupreset'|'return' = 'json'):Promise<{data:botPreset, buf:Uint8Array|null, cancelled?:true}>{
    saveCurrentPreset()
    let db = getDatabase()
    if(!await confirmPresetExportTaskParameters([db.botPresets[id]])){
        return {
            data: db.botPresets[id],
            buf: null,
            cancelled: true
        }
    }
    let pres = translateTaskParameters(withoutPresetMeta(safeStructuredClone(db.botPresets[id])), 'slot').record
    shareSafePreset(pres)
    console.log(pres)

    if(type === 'json'){
        const saved = await downloadFile(pres.name + "_preset.json", Buffer.from(JSON.stringify(pres, null, 2)))
        if(!saved){
            return {
                data: pres,
                buf: null
            }
        }
    }
    else if(type === 'risupreset' || type === 'return'){
        const buf = fflate.compressSync(encodeMsgpack({
            presetVersion: 2,
            type: 'preset',
            preset: await encryptBuffer(
                encodeMsgpack(pres),
                'risupreset'
            )
        }))

        const buf2 = await encodeRPack(buf)

        if(type === 'risupreset'){
            const saved = await downloadFile(pres.name + "_preset.risup", buf2)
            if(!saved){
                return {
                    data: pres,
                    buf: null
                }
            }
        }
        else{
            return {
                data: pres,
                buf: buf2
            }
        }

    }

    alertNormal(downloadNotice(language.successExport) + '\n\n' + language.shareExportKeysLeftOut)


    return {
        data: pres,
        buf: null
    }
}


const importBlankedDestinationFields = [
    'forceReplaceUrl',
    'forceReplaceUrl2',
    'textgenWebUIStreamURL',
    'textgenWebUIBlockingURL',
] as const

/**
 * An imported preset's remaining proxy key joins the user's own store as a connection with an empty
 * URL (the URL was blanked), so the preset carries a reference and never a stored key. A malformed
 * store keeps the key on the preset, where the next valid load absorbs it.
 */
async function absorbImportedProxy(db:Database, pre:{proxyKey?:unknown, proxyConnectionId?:unknown}){
    const key = typeof pre.proxyKey === 'string' ? pre.proxyKey : ''
    if(key === '' || isMalformedStore(db)){
        return
    }
    const conns = storedConnections(db)
    let target = conns.find((conn) => conn.provider === 'reverse_proxy' && (conn.url ?? '') === '' && connectionKeyForUi(conn) === key)
    if(!target){
        const created:Connection = {
            id: nextConnectionId(conns),
            name: uniqueName(proxyName(''), conns),
            provider: 'reverse_proxy',
            key: '',
            url: '',
        }
        db.connections = [...conns, created]
        target = storedConnections(db).find((conn) => conn.id === created.id) ?? created
        // Not awaited: on Android the key is served from memory while it is wrapped, and the preset must not wait for it.
        void setConnectionKey(target, key)
    }
    pre.proxyConnectionId = target.id
    pre.proxyKey = ''
}

export async function importPreset(f:{
    name:string
    data:Uint8Array
}|null = null):Promise<{cancelled: true}|void>{
    if(!f){
        f = await selectSingleFile(["json", "preset", "risupreset", "risup"])
    }
    if(!f){
        return
    }
    let pre:any
    let stRaw:unknown = undefined
    let stKind:StKind|null = null
    if(f.name.endsWith('.risupreset') || f.name.endsWith('.risup')){
        let data = f.data
        if(f.name.endsWith('.risup')){
            data = await decodeRPack(data)
        }
        const decoded = await decodeMsgpack(fflate.decompressSync(data))
        console.log(decoded)
        if(typeof decoded !== 'object' || decoded === null){
            throw new Error(language.errors.presetFileUnknown)
        }
        if(decoded.type === 'presetBundle' && decoded.presetVersion === 2){
            //The intake reads DBState.db when it runs: `db` below is not initialized on this path.
            return (await import('./presetBundleFlow')).importPresetBundle(
                decoded,
                (raw) => trustImportedPreset(DBState.db, presetFromTemplate(raw)),
                () => DBState.db
            )
        }
        if((decoded.presetVersion === 0 || decoded.presetVersion === 2) && decoded.type === 'preset'){
            pre = {...presetTemplate,...decodeMsgpack(Buffer.from(await decryptBuffer(decoded.preset ?? decoded.pres, 'risupreset')))}
        }
        if(pre === undefined){
            throw new Error(language.errors.presetFileUnknown)
        }
    }
    else{
        stRaw = JSON.parse(Buffer.from(f.data).toString('utf-8'))
        stKind = detectStKind(stRaw)
        pre = {...presetTemplate,...(stRaw as object)}
        console.log(pre)
    }
    if(pre?.promptTemplate !== undefined){
        pre.promptTemplate = normalizePromptTemplate(pre.promptTemplate)
    }
    let db = DBState.db
    if(pre.presetVersion && pre.presetVersion >= 3){
        //NAI preset
        const pr = safeStructuredClone(prebuiltPresets.NAI)
        pr.temperature = pre.parameters.temperature * 100
        pr.maxResponse = pre.parameters.max_length
        pr.NAISettings.topK = pre.parameters.top_k
        pr.NAISettings.topP = pre.parameters.top_p
        pr.NAISettings.topA = pre.parameters.top_a
        pr.NAISettings.typicalp = pre.parameters.typical_p
        pr.NAISettings.tailFreeSampling = pre.parameters.tail_free_sampling
        pr.NAISettings.repetitionPenalty = pre.parameters.repetition_penalty
        pr.NAISettings.repetitionPenaltyRange = pre.parameters.repetition_penalty_range
        pr.NAISettings.repetitionPenaltySlope = pre.parameters.repetition_penalty_slope
        pr.NAISettings.frequencyPenalty = pre.parameters.repetition_penalty_frequency
        pr.NAISettings.repostitionPenaltyPresence = pre.parameters.repetition_penalty_presence
        pr.PresensePenalty = pre.parameters.repetition_penalty_presence * 100
        pr.NAISettings.cfg_scale = pre.parameters.cfg_scale
        pr.NAISettings.mirostat_lr = pre.parameters.mirostat_lr
        pr.NAISettings.mirostat_tau = pre.parameters.mirostat_tau
        pr.name = pre.name ?? "Imported"
        db.botPresets.push(freshPresetMeta(pr, {keepFolder: false}))
        return
    }

    if(stKind === 'STCHAT' && Array.isArray(pre?.prompt_order?.[0]?.order)){
        //ST chat-completion preset: the same converter as the Playground, so both entry points give one preset
        const converted = convertStFiles([{name: f.name, parsed: stRaw}], safeStructuredClone(presetTemplate))
        if('reason' in converted){
            throw new Error(converted.reason === 'nothing' ? language.errors.stNothingToImport
                : converted.reason === 'bundleAlone' ? language.errors.stBundleAlone
                : fillLang(language.errors.promptTypeConflict, {type: converted.withType}))
        }
        converted.preset.promptTemplate = normalizePromptTemplate(converted.preset.promptTemplate) ?? undefined
        if(!Array.isArray(db.botPresets)){
            db.botPresets = []
        }
        db.botPresets.push(freshPresetMeta(converted.preset, {keepFolder: false}))
        return
    }
    if(stKind !== null && stKind !== 'STCHAT'){
        //SillyTavern instruct, context, system prompt, text completion preset or settings bundle
        const converted = convertStFiles([{name: f.name, parsed: stRaw}], safeStructuredClone(presetTemplate))
        if('reason' in converted){
            throw new Error(converted.reason === 'nothing' ? language.errors.stNothingToImport
                : converted.reason === 'bundleAlone' ? language.errors.stBundleAlone
                : fillLang(language.errors.promptTypeConflict, {type: converted.withType}))
        }
        converted.preset.promptTemplate = normalizePromptTemplate(converted.preset.promptTemplate) ?? undefined
        if(!Array.isArray(db.botPresets)){
            db.botPresets = []
        }
        db.botPresets.push(freshPresetMeta(converted.preset, {keepFolder: false}))
        if(converted.skipped.length > 0){
            await alertNormalWait(fillLang(language.alerts.stPartsSkipped, {sections: converted.skipped.join(', ')}))
        }
        return
    }
    if(!Array.isArray(db.botPresets)){
        db.botPresets = []
    }
    db.botPresets.push(await trustImportedPreset(db, pre))
}

/** The preset a `.risup` file carries over the defaults, with its prompt template normalized, before the trust rule runs. */
function presetFromTemplate(raw:Record<string, unknown>):botPreset{
    const merged:botPreset = {...presetTemplate,...raw}
    if(merged.promptTemplate !== undefined){
        merged.promptTemplate = normalizePromptTemplate(merged.promptTemplate) ?? undefined
    }
    return merged
}

/**
 * The trust rule every imported preset passes before it joins the user's list: single import and bundle import both
 * run it, and no import path writes a preset without it. The order matters: the proxy key is blanked when it is a
 * whole reference before it can join the user's store as a connection.
 */
async function trustImportedPreset(db:Database, pre:botPreset):Promise<botPreset>{
    pre.name ??= "Imported"
    //An imported preset never chooses where the user's stored keys and headers are sent. This holds
    //for every model, sub-model, auxiliary or fallback model and format, because selecting the preset
    //copies these fields into the working settings and a later model switch can consume any of them,
    //so no field of the preset or the user may decide whether the rule applies. The blanked fields
    //match what downloadPreset writes; koboldURL is removed so selecting the preset keeps the
    //user's own Kobold URL.
    delete pre.proxyConnectionId
    for(const field of importBlankedDestinationFields){
        pre[field] = ''
    }
    delete pre.koboldURL
    //A key field holds one key per line, so the field is blanked when any of its lines is a whole reference.
    pre.proxyKey = typeof pre.proxyKey === 'string' ? blankSecretRef(pre.proxyKey) : ''
    await absorbImportedProxy(db, pre)
    pre.openAIKey = ''
    return freshPresetMeta(pre, {keepFolder: false})
}

function normalizePromptRole(role: unknown): 'user'|'bot'|'system'|null {
    if(role === 'user' || role === 'bot' || role === 'system'){
        return role
    }
    if(role === 'assistant' || role === 'char'){
        return 'bot'
    }
    return null
}

function normalizeCacheRole(role: unknown): 'user'|'assistant'|'system'|'all' {
    if(role === 'user' || role === 'assistant' || role === 'system' || role === 'all'){
        return role
    }
    if(role === 'bot' || role === 'char'){
        return 'assistant'
    }
    return 'all'
}

function normalizePromptTemplate(template: PromptItem[]|null|undefined): PromptItem[]|null {
    if(!Array.isArray(template)){
        return null
    }
    const normalized = safeStructuredClone(template) as any[]
    for(const item of normalized){
        if(!item || typeof item !== 'object'){
            continue
        }
        switch(item.type){
            case 'plain':
            case 'jailbreak':
            case 'cot':{
                item.role = normalizePromptRole(item.role) ?? 'system'
                break
            }
            case 'persona':
            case 'description':
            case 'authornote':
            case 'memory':{
                if(item.role2 !== undefined && item.role2 !== null){
                    item.role2 = normalizePromptRole(item.role2) ?? 'system'
                }
                break
            }
            case 'cache':{
                item.role = normalizeCacheRole(item.role)
                break
            }
        }
    }
    return normalized as PromptItem[]
}
