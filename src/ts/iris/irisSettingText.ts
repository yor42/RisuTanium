/**
 * How a settings suggestion names a setting and its value, in the words of the settings pages: shared by the card and by the
 * outcome note. A leaf: the name of a model comes from the caller, so the card does not load the model list.
 */
import { language } from 'src/lang'
import { IRIS_SETTING_RULES, type IrisBeforeSetting, type IrisScalarSettingKey, type IrisSettingValue } from './irisOwnedKind'

/** The value a reply setting holds while it is switched off on the settings page. */
const DISABLED_VALUE = -1000

export function settingLabels(): Record<IrisScalarSettingKey, string> {
    return {
        temperature: language.temperature,
        maxResponse: language.maxResponseSize,
        theme: language.theme,
        lineHeight: language.lineHeight,
        zoomsize: language.UISize,
        iconsize: language.iconSize,
        textAreaSize: language.textAreaSize,
        textAreaTextSize: language.textAreaTextSize,
        sideBarSize: language.sideBarSize,
        assetWidth: language.assetWidth,
        animationSpeed: language.animationSpeed,
        waifuWidth: language.waifuWidth,
        waifuWidth2: language.waifuWidth2,
        font: language.font,
        textTheme: language.textColor,
        roundIcons: language.roundIcons,
        textBorder: language.textBorder,
        textScreenRounded: language.textScreenRound,
        sendWithEnter: language.sendWithEnter,
        swipe: language.SwipeRegenerate,
        fixedChatTextarea: language.fixedChatTextarea,
        clickToEdit: language.clickToEdit,
        autoScrollToNewMessage: language.autoScrollToNewMessage,
        alwaysScrollToNewMessage: language.alwaysScrollToNewMessage,
        newMessageButtonStyle: language.newMessageButtonStyle,
        showMemoryLimit: language.showMemoryLimit,
        showFirstMessagePages: language.showFirstMessagePages,
        hideAllImages: language.hideAllImages,
        showFolderName: language.showFolderNameInIcon,
        useChatCopy: language.useChatCopy,
        playMessage: language.playMessage,
        maxContext: language.maxContextSize,
        frequencyPenalty: language.frequencyPenalty,
        PresensePenalty: language.presensePenalty,
        top_p: language.studioPresetTopP,
        top_k: language.studioPresetTopK,
        min_p: language.studioPresetMinP,
        top_a: language.studioPresetTopA,
        repetition_penalty: language.studioPresetRepetitionPenalty,
        reasoningEffort: 'Reasoning Effort',
        verbosity: 'Verbosity',
        loreBookDepth: language.loreBookDepth,
        loreBookToken: language.loreBookToken,
        aiModel: language.model,
        subModel: language.submodel,
    }
}

/** The names of the choices the settings pages show under a name of their own; any other choice shows its value. */
function choiceNames(key: IrisScalarSettingKey): Record<string, string> {
    switch (key) {
        case 'font': return { default: language.optDefault, timesnewroman: 'Times New Roman' }
        case 'textTheme': return { standard: language.classicRisu, highcontrast: language.highcontrast }
        case 'newMessageButtonStyle': return {
            'bottom-center': language.newMessageButtonBottomCenter,
            'bottom-right': language.newMessageButtonBottomRight,
            'bottom-left': language.newMessageButtonBottomLeft,
            'floating-circle': language.newMessageButtonFloatingCircle,
            'right-center': language.newMessageButtonRightCenter,
            'top-bar': language.newMessageButtonTopBar,
        }
        case 'reasoningEffort': return { '-1': `${language.optMinimal} / ${language.none}`, 0: language.optLow, 1: language.optMedium, 2: language.optHigh, 3: 'XHigh', 4: 'Max' }
        case 'verbosity': return { 0: language.optLow, 1: language.optMedium, 2: language.optHigh }
        default: return {}
    }
}

/** A setting's value as text, a model by the name `modelNames` holds for its id; the text is not escaped. */
export function settingValueText(key: IrisScalarSettingKey, value: IrisSettingValue, modelNames: ReadonlyMap<string, string>): string {
    if (typeof value === 'boolean') {
        return value ? language.iris.listOn : language.iris.listOff
    }
    if (value === DISABLED_VALUE) {
        return language.disabled
    }
    if (IRIS_SETTING_RULES[key].kind === 'model') {
        return modelNames.get(String(value)) || String(value)
    }
    const names = choiceNames(key)
    return Object.hasOwn(names, String(value)) ? names[String(value)] : String(value)
}

/** What the setting held when it was suggested; a switch the database lacks is off, anything else absent reads as empty. */
export function settingBeforeText(key: IrisScalarSettingKey, before: IrisBeforeSetting, modelNames: ReadonlyMap<string, string>): string {
    if (before.had) {
        return settingValueText(key, before.value, modelNames)
    }
    return IRIS_SETTING_RULES[key].kind === 'switch' ? language.iris.listOff : ''
}
