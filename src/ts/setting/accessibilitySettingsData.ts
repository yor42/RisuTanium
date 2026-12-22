/**
 * Accessibility Settings Data
 * 
 * Data-driven definition of all settings in AccessibilitySettings page.
 */

import type { SettingItem } from './types';
import { irisPersonaOf } from '../iris/irisPersona';

export const accessibilitySettingsItems: SettingItem[] = [
    // Header
    {
        id: 'acc.header',
        type: 'header',
        labelKey: 'accessibility',
        options: { level: 'h2' }
    },
    
    // Checkboxes
    {
        id: 'acc.askRemoval',
        type: 'check',
        labelKey: 'askRemoval',
        bindKey: 'askRemoval',
        keywords: ['ask', 'removal', 'confirm', 'delete']
    },
    {
        id: 'acc.swipe',
        type: 'check',
        labelKey: 'SwipeRegenerate',
        bindKey: 'swipe',
        keywords: ['swipe', 'regenerate', 'gesture']
    },
    {
        id: 'acc.instantRemove',
        type: 'check',
        labelKey: 'instantRemove',
        bindKey: 'instantRemove',
        keywords: ['instant', 'remove', 'delete']
    },
    {
        id: 'acc.sendWithEnter',
        type: 'check',
        labelKey: 'sendWithEnter',
        bindKey: 'sendWithEnter',
        keywords: ['send', 'enter', 'keyboard', 'submit']
    },
    {
        id: 'acc.chatShellPreview',
        type: 'custom',
        componentId: 'ChatShellPreviewToggle',
        labelKey: 'chatShellPreviewLabel',
        keywords: ['chat', 'screen', 'preview', 'device']
    },
    {
        id: 'acc.settingsShellPreview',
        type: 'custom',
        componentId: 'SettingsShellPreviewToggle',
        labelKey: 'settingsShellPreviewLabel',
        keywords: ['settings', 'screen', 'preview', 'device']
    },
    {
        id: 'acc.studio',
        type: 'custom',
        componentId: 'StudioSwitchToggle',
        labelKey: 'studioSwitchLabel',
        keywords: ['studio', 'character', 'editor', 'preview']
    },
    {
        id: 'acc.fixedChatTextarea',
        type: 'check',
        labelKey: 'fixedChatTextarea',
        bindKey: 'fixedChatTextarea',
        keywords: ['fixed', 'chat', 'textarea', 'input']
    },
    {
        id: 'acc.clickToEdit',
        type: 'check',
        labelKey: 'clickToEdit',
        bindKey: 'clickToEdit',
        keywords: ['click', 'edit', 'message']
    },
    {
        id: 'acc.enableDragPartialEdit',
        type: 'check',
        labelKey: 'enableDragPartialEdit',
        bindKey: 'enableDragPartialEdit',
        keywords: ['partial', 'edit', 'drag', 'selection']
    },
    {
        id: 'acc.enableBlockPartialEdit',
        type: 'check',
        labelKey: 'enableBlockPartialEdit',
        bindKey: 'enableBlockPartialEdit',
        keywords: ['partial', 'edit', 'block', 'hover']
    },
    {
        id: 'acc.longPressToPopupEditor',
        type: 'check',
        labelKey: 'longPressToPopupEditor',
        fallbackLabel: 'Long Press to Open Popup Editor',
        bindKey: 'longPressToPopupEditor',
        keywords: ['long', 'press', 'popup', 'editor']
    },
    {
        id: 'acc.botSettingAtStart',
        type: 'check',
        labelKey: 'botSettingAtStart',
        bindKey: 'botSettingAtStart',
        keywords: ['bot', 'setting', 'start', 'open']
    },
    {
        id: 'acc.showMenuChatList',
        type: 'check',
        labelKey: 'showMenuChatList',
        bindKey: 'showMenuChatList',
        keywords: ['menu', 'chat', 'list', 'show']
    },
    {
        id: 'acc.showMenuHypaMemoryModal',
        type: 'check',
        labelKey: 'showMenuHypaMemoryModal',
        bindKey: 'showMenuHypaMemoryModal',
        keywords: ['menu', 'hypa', 'memory', 'modal']
    },
    {
        id: 'acc.goCharacterOnImport',
        type: 'check',
        labelKey: 'goCharacterOnImport',
        bindKey: 'goCharacterOnImport',
        keywords: ['character', 'import', 'navigate']
    },
    {
        id: 'acc.sideMenuRerollButton',
        type: 'check',
        labelKey: 'sideMenuRerollButton',
        bindKey: 'sideMenuRerollButton',
        keywords: ['side', 'menu', 'reroll', 'button']
    },
    {
        id: 'acc.localActivationInGlobalLorebook',
        type: 'check',
        labelKey: 'localActivationInGlobalLorebook',
        bindKey: 'localActivationInGlobalLorebook',
        keywords: ['local', 'activation', 'global', 'lorebook']
    },
    {
        id: 'acc.requestInfoInsideChat',
        type: 'check',
        labelKey: 'requestInfoInsideChat',
        bindKey: 'requestInfoInsideChat',
        keywords: ['request', 'info', 'chat']
    },
    {
        id: 'acc.inlayErrorResponse',
        type: 'check',
        labelKey: 'inlayErrorResponse',
        bindKey: 'inlayErrorResponse',
        keywords: ['inlay', 'error', 'response']
    },
    {
        id: 'acc.bulkEnabling',
        type: 'check',
        labelKey: 'bulkEnabling',
        bindKey: 'bulkEnabling',
        keywords: ['bulk', 'enable', 'multiple']
    },
    {
        id: 'acc.showTranslationLoading',
        type: 'check',
        labelKey: 'showTranslationLoading',
        bindKey: 'showTranslationLoading',
        keywords: ['translation', 'loading', 'indicator']
    },
    {
        id: 'acc.autoScrollToNewMessage',
        type: 'check',
        labelKey: 'autoScrollToNewMessage',
        bindKey: 'autoScrollToNewMessage',
        keywords: ['auto', 'scroll', 'new', 'message']
    },
    {
        id: 'acc.alwaysScrollToNewMessage',
        type: 'check',
        labelKey: 'alwaysScrollToNewMessage',
        bindKey: 'alwaysScrollToNewMessage',
        condition: (ctx) => ctx.db.autoScrollToNewMessage,
        keywords: ['always', 'scroll', 'new', 'message']
    },
    {
        id: 'acc.newMessageButtonStyle',
        type: 'select',
        labelKey: 'newMessageButtonStyle',
        bindKey: 'newMessageButtonStyle',
        condition: (ctx) => ctx.db.autoScrollToNewMessage && !ctx.db.alwaysScrollToNewMessage,
        options: {
            selectOptions: [
                { value: 'bottom-center', label: 'Bottom Center (Default)', labelKey: 'newMessageButtonBottomCenter' },
                { value: 'bottom-right', label: 'Bottom Right', labelKey: 'newMessageButtonBottomRight' },
                { value: 'bottom-left', label: 'Bottom Left', labelKey: 'newMessageButtonBottomLeft' },
                { value: 'floating-circle', label: 'Floating Circle (Bottom Right)', labelKey: 'newMessageButtonFloatingCircle' },
                { value: 'right-center', label: 'Right Center', labelKey: 'newMessageButtonRightCenter' },
                { value: 'top-bar', label: 'Top Bar', labelKey: 'newMessageButtonTopBar' }
            ]
        }
    },
    {
        id: 'acc.hamburgerButtonBottom',
        type: 'check',
        labelKey: 'hamburgerButtonBottom',
        bindKey: 'hamburgerButtonBottom',
        keywords: ['hamburger', 'button', 'bottom', 'menu', 'sidebar', 'accessibility'],
    },
    {
        id: 'acc.moveInsteadOfCopyOnCMPConvert',
        type: 'check',
        labelKey: 'moveInsteadOfCopyOnCMPConvert',
        bindKey: 'moveInsteadOfCopyOnCMPConvert',
        keywords: ['move', 'instead', 'of', 'copy', 'on', 'CMP', 'convert'],
        condition: () => false,
    },
    {
        id: 'acc.applyAdditionalParamsToAll',
        type: 'check',
        labelKey: 'applyAdditionalParamsToAll',
        bindKey: 'applyAdditionalParamsToAll',
        keywords: ['apply', 'additional', 'parameters', 'to', 'all', 'models'],
    },
    {
        id: 'acc.enableRisuaiProTools',
        type: 'check',
        labelKey: 'enableRisuaiProTools',
        bindKey: 'enableRisuaiProTools',
        keywords: ['pro', 'tools', 'accessibility'],
    },
    {
        id: 'acc.irisEnabled',
        type: 'check',
        labelKey: 'settingsShellInputIris',
        bindKey: 'irisEnabled',
        // Imported on change: the assistant store is not needed to list the settings. The reconcile reads the live flag.
        setValue: (db, value) => {
            db.irisEnabled = value
            void import('../process/utility/assistants/builtinIrisReconcile')
                .then((module) => module.irisToggled(value === true))
                .catch((error: unknown) => console.error(error))
        },
        helpKey: 'irisPrivacy',
        keywords: ['iris', 'assistant', 'airisu'],
    },
    {
        id: 'acc.irisPersona',
        type: 'select',
        labelKey: 'settingsShellInputIrisPersona',
        bindKey: 'assistantPersona',
        // The select shows Iris for an absent or unknown stored value without writing it back.
        getValue: (db) => irisPersonaOf(db),
        setValue: (db, value) => { db.assistantPersona = value === 'plain' ? 'plain' : 'iris' },
        condition: (ctx) => ctx.db.irisEnabled === true,
        options: {
            selectOptions: [
                { value: 'iris', label: 'Iris', labelKey: 'settingsShellInputIrisPersonaIris' },
                { value: 'plain', label: 'Plain assistant', labelKey: 'settingsShellInputIrisPersonaPlain' },
            ]
        },
        keywords: ['iris', 'assistant', 'persona', 'personality', 'voice'],
    },
    {
        id: 'acc.irisLimits',
        type: 'custom',
        componentId: 'IrisLimitsSetting',
        condition: (ctx) => ctx.db.irisEnabled === true,
        keywords: ['iris', 'limits', 'rounds', 'cards', 'suggestions'],
    },
    {
        id: 'acc.irisHigherLimits',
        type: 'check',
        labelKey: 'settingsShellInputIrisHigherLimits',
        bindKey: 'irisHigherLimits',
        helpKey: 'irisHigherLimits',
        condition: (ctx) => ctx.db.irisEnabled === true,
        keywords: ['iris', 'limits', 'higher', 'rounds', 'cost'],
    },
    {
        id: 'acc.irisDeleteAll',
        type: 'button',
        labelKey: 'settingsShellInputIrisDeleteAll',
        // Imported on click: the session module is not needed to list the settings.
        options: { onClick: async () => (await import('../iris/irisSession.svelte')).deleteAllIrisConversations() },
        keywords: ['iris', 'delete', 'conversations', 'clear'],
    },
    { type: 'custom', id: 'acc.customSidebarConfig', componentId: 'CustomSidebarConfig' },

];
