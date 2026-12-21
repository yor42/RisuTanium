import type { Database } from '../../ts/storage/database.svelte'

/**
 * Top-level DBState.db keys whose change never alters what a chat row shows, so a Settings or Studio visit that
 * wrote only these keys returns to the chat without rebuilding its rows. The list is an exemption, not an allowlist:
 * a key missing from it (an unknown, new or display key) rebuilds, so an omission costs a rebuild and never a stale row.
 * A wrong entry is the only unsafe direction, and chatRowInertKeys.test.ts guards it with source scans.
 *
 * Membership rule: every non-test source file that mentions the key lies in a set that is not executed while a chat
 * row is created (lib/Setting, ts/setting, ts/settingsShell, ts/drive, ts/connections, ts/process/request,
 * ts/process/templates, ts/process/models, ts/model, ts/usage, ts/tokenizer.ts and a few single files), or in
 * ts/storage, which holds declarations, defaults, migrations and serialisation only. The three sets the render path
 * imports directly or at depth two (ts/model/**, ts/tokenizer.ts, ts/process/request/**) are SAFE because
 * their importers use them only outside row creation; a reviewer re-checks them. Keys the rule passes but whose names
 * sound display-related stay out of the list.
 *
 * clickToEdit is the one handler-time exception: Chat.svelte and ShellMessage.svelte read it only inside their click
 * handlers, so a flip is seen at the next click without a rebuild.
 */
export const INERT_SETTING_KEYS: readonly (keyof Database)[] = [
    'apiType', 'cipherChat', 'loreBookPage', 'emotionPrompt', 'usageRetentionMonths', 'NAIREF', 'localNetworkMode',
    'localNetworkTimeoutSec', 'hypaMemoryKey', 'autoSuggestPrefix', 'usePlainFetch', 'proxyRequestModel',
    'openrouterMiddleOut', 'nanogptRequestModel', 'nanogptRequestModelName', 'nanogptProvider', 'nanogptInputMode', 'openrouterRequestModelName', 'openrouterInputMode',
    'nanogptUseSubscriptionEndpoint', 'openrouterFallback', 'forceProxyAsOpenAI', 'saveTime', 'autofillRequestUrl',
    'generationSeed', 'newOAIHandle', 'gptVisionQuality', 'reverseProxyOobaMode', 'claudeAws',
    'lastPatchNoteCheckVersion', 'applyAdditionalParamsToAll', 'antiClaudeOverload', 'ollamaInputMode',
    'ollamaModelName', 'ollamaCloudModelName', 'instructChatTemplate', 'JinjaTemplate', 'openrouterProvider',
    'hideApiKey', 'falLoraName', 'jsonSchemaEnabled', 'OAIPrediction', 'vertexClientEmail', 'vertexAccessToken',
    'vertexAccessTokenExpires', 'vertexRegion', 'geminiStream', 'auxModelUnderModelSettings', 'reasoningEffort',
    'checkCorruption', 'toggleConfirmRecommendedPreset', 'thinkingTokens', 'thinkingType', 'deepseekThinkingType',
    'adaptiveThinkingEffort', 'deepseekReasoningEffort', 'claudeRetrivalCaching', 'modelTools',
    'doNotChangeFallbackModels', 'presetFieldLocks', 'useTokenizerCaching', 'openAIFlexProcessing', 'claudeBatching',
    'claude1HourCaching', 'simplifiedToolUse', 'requestLocation', 'newImageHandlingBeta', 'streamGeminiThoughts',
    'verbosity', 'dynamicOutput', 'hubServerType', 'upstreamKvBlocks', 'pluginDevelopMode', 'createFolderOnBranch',
    'enableRemoteSaving', 'disableAprilFools', 'moveInsteadOfCopyOnCMPConvert', 'clickToEdit',
]

const inertKeySet: ReadonlySet<string> = new Set(INERT_SETTING_KEYS)

/** Whether a write to this top-level db key leaves every chat row as it is. */
export function isChatRowInertKey(key: string): boolean {
    return inertKeySet.has(key)
}

/**
 * Display keys the rows read only inside reactive style bindings (Chat.svelte, ShellMessage.svelte and
 * PartialEditController.svelte), so a write reaches the mounted rows at once and a rebuild adds nothing. No parser,
 * script or other row-creation code mentions them; chatRowInertKeys.test.ts scans for that. Unlike the inert list, a
 * missing entry costs a rebuild and a wrong entry leaves a row showing the old value.
 */
export const LIVE_DISPLAY_KEYS: readonly (keyof Database)[] = ['zoomsize', 'lineHeight']

// lineHeight is one of the keys a plugin may read (allowedDbKeys), and a plugin's display handler runs at row creation, so
// its output could depend on it; the key is live only while no plugin display handler is registered. zoomsize is not readable by plugins.
const PLUGIN_READABLE_LIVE_KEYS: ReadonlySet<string> = new Set(['lineHeight'])
const liveKeySet: ReadonlySet<string> = new Set(LIVE_DISPLAY_KEYS)

/** Whether a write to this top-level db key already reached every mounted chat row without a rebuild. */
export function isChatRowLiveKey(key: string, displayHandlersPresent: boolean): boolean {
    return liveKeySet.has(key) && !(displayHandlersPresent && PLUGIN_READABLE_LIVE_KEYS.has(key))
}
