// The `data-part` names a stylesheet of each themed screen may name (UI-S6 I0a, axis B of Rule SCOPE). A stylesheet is applied to
// one screen only (MC-1608), so its selectors may name only the parts that screen renders: a part rendered on another screen
// would be restyled by a sheet that was judged against this one.
//
// CHAT_PARTS is generated from the markup and guarded by areaParts.test.ts, which recomputes it and prints the expected constant
// on a mismatch. The chat screen is the shell surface: the ChatShell tree and the shell sidebar (src/lib/ChatShell/**).

import { isPopupsPart } from './registries/popups'

/** The areas whose stylesheets the scope rules judge. */
export type ScopedArea = 'chat' | 'studio' | 'settings' | 'home' | 'popups' | 'manager'

/** Parts the shell renders from a component under src/lib/ChatScreens/** that the legacy chat screen renders as well. The partial-edit layers render from ChatScreens/PartialEditController.svelte in the shell rows, the legacy rows and the bookmark rows. The slash-command list renders from ChatScreens/SlashSuggest.svelte in both composers. */
export const SHARED_CHAT_PARTS: readonly string[] = [
    'notifications-off-notice', 'reply-running-notice',
    'chat-partial-scrim', 'chat-partial-match', 'chat-partial-header', 'chat-partial-title', 'chat-partial-count', 'chat-partial-list', 'chat-partial-option', 'chat-partial-option-meta',
    'chat-partial-confidence', 'chat-partial-context', 'chat-partial-option-text', 'chat-partial-actions', 'chat-partial-cancel', 'chat-partial-failed', 'chat-partial-message',
    'chat-partial-dismiss', 'chat-partial-edit', 'chat-partial-meta', 'chat-partial-hint', 'chat-partial-field', 'chat-partial-save',
    'chat-partial-delete', 'chat-critical-header', 'chat-critical-title',
    'chat-slash-list', 'chat-slash-option', 'chat-slash-name', 'chat-slash-desc', 'chat-slash-reason', 'chat-slash-count',
]

/** Parts only the legacy chat screen renders: no shell element carries them, so a rule on them could never match the themed screen. */
export const LEGACY_CHAT_PARTS: readonly string[] = [
    'chat-messages', 'plain-chat', 'plain-chat-greeting', 'plain-chat-list', 'plain-chat-message', 'plain-chat-text',
]

const CHAT_PART_NAMES: readonly string[] = [
    'chat-action-group', 'chat-ai-law-notice', 'chat-announcer', 'chat-attaching-chip', 'chat-attaching-text', 'chat-attachment-chip', 'chat-bulk-apply', 'chat-bulk-bar', 'chat-bulk-count', 'chat-bulk-persona', 'chat-bulk-status', 'chat-code-menu', 'chat-code-menu-copy', 'chat-code-menu-download', 'chat-cold-loading', 'chat-cold-notice', 'chat-composer',
    'chat-composer-attaching', 'chat-composer-enter-scope', 'chat-composer-host', 'chat-composer-input', 'chat-composer-persona', 'chat-composer-plus', 'chat-composer-progress',
    'chat-composer-row', 'chat-composer-stop', 'chat-composer-tools', 'chat-composer-translate', 'chat-critical-action', 'chat-critical-body', 'chat-critical-handle',
    'chat-critical-header', 'chat-critical-title', 'chat-customize-action', 'chat-customize-preview', 'chat-drag-handle', 'chat-drop-indicator', 'chat-extras-strip',
    'chat-failed-card', 'chat-find-bar', 'chat-find-empty', 'chat-find-field', 'chat-find-filters', 'chat-find-results', 'chat-first-message', 'chat-floating-actions', 'chat-folder', 'chat-folder-actions', 'chat-folder-count', 'chat-folder-editing', 'chat-folder-host', 'chat-folder-menu', 'chat-folder-name',
    'chat-folder-name-input', 'chat-gen-strip', 'chat-generate-reply', 'chat-header', 'chat-header-avatar', 'chat-header-back', 'chat-header-chat', 'chat-header-heading',
    'chat-header-host', 'chat-header-menu', 'chat-header-title', 'chat-iris-handle', 'chat-jump-bookmarks', 'chat-jump-date', 'chat-jump-number', 'chat-legacy-cold-notice', 'chat-list', 'chat-list-character', 'chat-list-folder', 'chat-list-row',
    'chat-list-row-count', 'chat-list-row-last', 'chat-list-row-main', 'chat-list-row-mark', 'chat-list-row-menu', 'chat-list-row-name', 'chat-list-row-time',
    'chat-list-scroller', 'chat-load-more', 'chat-long-hint', 'chat-long-press-ring', 'chat-message', 'chat-message-actions', 'chat-message-actions-float', 'chat-message-actions-hover',
    'chat-message-alts', 'chat-message-avatar', 'chat-message-badges', 'chat-message-body', 'chat-message-branch-origin', 'chat-message-container',
    'chat-message-delete-pending', 'chat-message-divider', 'chat-message-draft-restored', 'chat-message-editor', 'chat-message-editor-controls', 'chat-message-end',
    'chat-message-failed', 'chat-message-generation-info', 'chat-message-interrupted', 'chat-message-list', 'chat-message-lore', 'chat-message-lore-count', 'chat-message-lore-entry',
    'chat-message-lore-list', 'chat-message-lore-name', 'chat-message-lore-source', 'chat-message-memory-limit', 'chat-message-meta',
    'chat-message-name', 'chat-message-name-row', 'chat-message-render-failed', 'chat-message-retranslate', 'chat-message-spacer', 'chat-message-stage',
    'chat-message-stop-tts', 'chat-message-text', 'chat-message-translate', 'chat-message-translation-edit', 'chat-message-translation-editor', 'chat-message-truncated', 'chat-message-tts',
    'chat-move-down', 'chat-move-up', 'chat-new-message', 'chat-onboarding-banner', 'chat-onboarding-banner-text', 'chat-onboarding-float', 'chat-order-status', 'chat-partial-actions', 'chat-partial-buttons', 'chat-partial-cancel', 'chat-partial-confidence', 'chat-partial-context', 'chat-partial-count', 'chat-partial-delete', 'chat-partial-dismiss', 'chat-partial-edit', 'chat-partial-failed', 'chat-partial-field', 'chat-partial-header', 'chat-partial-hint', 'chat-partial-list', 'chat-partial-match', 'chat-partial-message', 'chat-partial-meta', 'chat-partial-option', 'chat-partial-option-meta', 'chat-partial-option-text', 'chat-partial-save', 'chat-partial-scrim', 'chat-partial-start-delete', 'chat-partial-start-edit', 'chat-partial-title', 'chat-persona-settings', 'chat-plugin-panel', 'chat-plugin-panels', 'chat-preset-chip', 'chat-return-chip', 'chat-row',
    'chat-row-actions', 'chat-row-check', 'chat-row-draft', 'chat-row-editing', 'chat-row-host', 'chat-row-menu', 'chat-row-meta', 'chat-row-name', 'chat-row-name-input', 'chat-row-name-line', 'chat-row-preview', 'chat-row-time',
    'chat-save-guard', 'chat-scrubber', 'chat-scrubber-bubble', 'chat-scrubber-thumb', 'chat-scrubber-track', 'chat-search-character', 'chat-search-character-name', 'chat-search-chat', 'chat-search-chat-name', 'chat-search-chat-preview', 'chat-search-group', 'chat-search-results', 'chat-search-scroller', 'chat-search-status', 'chat-send',
    'chat-sheet', 'chat-sheet-body', 'chat-sheet-handle', 'chat-sheet-item', 'chat-sheet-item-value', 'chat-sheet-layer', 'chat-sheet-scrim', 'chat-sheet-title',
    'chat-shell', 'chat-sidebar', 'chat-sidebar-export-all', 'chat-sidebar-footer', 'chat-sidebar-header', 'chat-sidebar-heading', 'chat-sidebar-import', 'chat-sidebar-list',
    'chat-sidebar-new-chat', 'chat-sidebar-new-menu', 'chat-sidebar-new-menu-toggle', 'chat-sidebar-new-row', 'chat-sidebar-search', 'chat-sidebar-search-box', 'chat-sidebar-search-field',
    'chat-sidebar-strip', 'chat-sidebar-toggle', 'chat-slash-count', 'chat-slash-desc', 'chat-slash-list', 'chat-slash-name', 'chat-slash-option', 'chat-slash-reason', 'chat-status-row', 'chat-sticker-assets', 'chat-stream-code', 'chat-stream-code-peek', 'chat-stream-finished', 'chat-stream-formatting', 'chat-stream-image', 'chat-stream-open', 'chat-stream-placeholder', 'chat-stream-styles', 'chat-stream-thinking',
    'chat-streaming-view', 'chat-suggestions', 'chat-swipe-arm', 'chat-swipe-commit-mark', 'chat-swipe-meter', 'chat-swipe-peek', 'chat-swipe-peek-chip', 'chat-swipe-peek-text',
    'chat-switch-actions', 'chat-switch-back', 'chat-switch-frame', 'chat-switch-retry', 'chat-switch-skeleton', 'chat-switch-text', 'chat-toast', 'chat-transcript',
    'chat-translate-preview', 'more-back', 'more-bookmarks', 'more-branches', 'more-character-settings', 'more-dev-tool', 'more-header', 'more-list', 'more-playground', 'more-plugin-item', 'more-studio', 'more-subview', 'more-title', 'notifications-off-notice', 'plus-chip', 'plus-chip-label', 'plus-chip-mark', 'plus-chip-more',
    'plus-chip-options', 'plus-chip-options-head', 'plus-chip-row', 'plus-chips', 'plus-chips-head', 'plus-live', 'reply-running-notice', 'row-menu', 'row-menu-colour-option', 'row-menu-delete', 'row-menu-duplicate',
    'row-menu-export', 'row-menu-folder-colour', 'row-menu-folder-delete', 'row-menu-folder-option', 'row-menu-folder-rename', 'row-menu-group', 'row-menu-move', 'row-menu-new-folder', 'row-menu-no-folder', 'row-menu-plain',
    'row-menu-reason', 'row-menu-rename',
    'sidebar-edit-order', 'sidebar-home', 'sidebar-more', 'sidebar-more-panel', 'sidebar-select', 'sidebar-settings', 'sidebar-sort', 'sidebar-sort-help', 'sidebar-sort-label', 'strip-all', 'strip-avatar', 'strip-group-glyph',
    'strip-name', 'this-chat-all-settings', 'this-chat-body', 'this-chat-delete', 'this-chat-delete-reason', 'this-chat-export', 'this-chat-field', 'this-chat-group',
    'this-chat-hide-names', 'this-chat-jailbreak', 'this-chat-jump', 'this-chat-memory', 'this-chat-memory-view', 'this-chat-modules', 'this-chat-name-input', 'this-chat-note',
    'this-chat-persona', 'this-chat-plugin', 'this-chat-rename', 'this-chat-row', 'this-chat-scope-tag', 'this-chat-search', 'this-chat-stats', 'this-chat-status', 'this-chat-studio',
    'this-chat-title', 'this-chat-title-block', 'this-chat-toggles', 'this-chat-value', 'toggle-badge', 'toggle-chat-tag', 'toggle-dot', 'toggle-label', 'toggle-menu',
    'toggle-menu-button', 'toggle-move-down', 'toggle-move-up', 'toggle-on-a11y', 'toggle-preview', 'toggle-reset', 'toggle-revert', 'toggle-row', 'toggle-row-line',
    'toggle-row-main', 'toggle-scope-switch', 'toggle-select', 'toggle-select-list', 'toggle-select-option', 'toggle-star', 'toggle-star-mark', 'toggle-switch',
    'toggle-tags', 'toggle-text-button', 'toggle-text-input', 'toggles-announce', 'toggles-caption', 'toggles-chevron', 'toggles-close', 'toggles-count', 'toggles-crumb',
    'toggles-crumb-option', 'toggles-crumb-path', 'toggles-divider', 'toggles-editor', 'toggles-editor-actions', 'toggles-editor-cancel', 'toggles-editor-field',
    'toggles-editor-save', 'toggles-editor-title', 'toggles-fav-title', 'toggles-fav-unreadable', 'toggles-favourites', 'toggles-filter-chip', 'toggles-flash',
    'toggles-group', 'toggles-group-head', 'toggles-hint', 'toggles-list', 'toggles-live', 'toggles-nomatch', 'toggles-nomatch-clear', 'toggles-nomatch-filter-off',
    'toggles-none', 'toggles-none-help', 'toggles-panel-body', 'toggles-picker', 'toggles-picker-option', 'toggles-results', 'toggles-scope', 'toggles-search',
    'toggles-search-bar', 'toggles-search-clear', 'toggles-search-icon', 'toggles-search-input', 'toggles-section', 'toggles-section-detail', 'toggles-section-head',
    'toggles-section-title', 'toggles-title', 'toggles-titlebar', 'toggles-total',
]

/** The chat registry's own part names plus the names rendered under src/lib/ChatShell/**, minus the names rendered on any other screen, plus the shared list, minus the legacy list. */
export const CHAT_PARTS: ReadonlySet<string> = new Set<string>(CHAT_PART_NAMES)

const STUDIO_PART = /^studio(-[a-z0-9-]+)?$/

/** The Studio screen's parts: `studio` and every `studio-*` name (no such name is rendered outside src/lib/Studio/**). */
export const isStudioPart = (name: string): boolean => STUDIO_PART.test(name)

const SETTINGS_PART = /^settings(-[a-z0-9-]+)?$/

/** The Settings screen's parts as a stylesheet may name them: `settings` and every `settings-*` name, so the names the design pages and downloadable sheets use are admitted too (SETTINGS_PARTS is the rename guard). */
export const isSettingsPart = (name: string): boolean => SETTINGS_PART.test(name)

const SETTINGS_PART_NAMES: readonly string[] = [
    'settings-advanced-calm', 'settings-advanced-page', 'settings-asset-width', 'settings-asset-width-custom', 'settings-back', 'settings-back-subtitle', 'settings-chat-shell-device-settings', 'settings-connection-add',
    'settings-connection-add-open', 'settings-connection-add-provider', 'settings-connection-alert', 'settings-connection-all-added', 'settings-connection-card', 'settings-connection-chip', 'settings-connection-delete', 'settings-connection-detail',
    'settings-connection-error', 'settings-connection-key', 'settings-connection-key-clear', 'settings-connection-key-input', 'settings-connection-key-replace', 'settings-connection-key-save', 'settings-connection-model', 'settings-connection-model-add', 'settings-connection-model-fetch', 'settings-connection-model-fetch-result', 'settings-connection-model-remove', 'settings-connection-models', 'settings-connection-name', 'settings-connection-name-note',
    'settings-connection-notice', 'settings-connection-notice-dismiss', 'settings-connection-save', 'settings-connection-test', 'settings-connection-test-cancel', 'settings-connection-test-result', 'settings-connection-test-run', 'settings-connection-tested', 'settings-connection-use', 'settings-connection-used', 'settings-connection-users', 'settings-connections-empty', 'settings-connections-link',
    'settings-connections-list', 'settings-connections-root', 'settings-connections-view', 'settings-data-action', 'settings-data-backup-result', 'settings-data-chooser-actions', 'settings-data-chooser-cancel', 'settings-data-chooser-encrypt',
    'settings-data-chooser-encrypt-slow', 'settings-data-chooser-encrypt-toggle', 'settings-data-chooser-encrypt-warning', 'settings-data-chooser-format', 'settings-data-chooser-heading', 'settings-data-chooser-password', 'settings-data-chooser-password-again', 'settings-data-chooser-password-label',
    'settings-data-chooser-password-problem', 'settings-data-chooser-password-show', 'settings-data-chooser-root', 'settings-data-chooser-scope', 'settings-data-chooser-scope-note', 'settings-data-chooser-start', 'settings-data-page', 'settings-device-chip',
    'settings-display-page', 'settings-easy-panel', 'settings-header', 'settings-hotkey-chord', 'settings-hotkey-conflict', 'settings-hotkey-conflict-action', 'settings-hotkey-dup-warning', 'settings-hotkey-page',
    'settings-hotkey-readonly-note', 'settings-hotkey-recording', 'settings-hotkey-row', 'settings-hotkey-slot-conflict', 'settings-index', 'settings-index-display', 'settings-index-entry', 'settings-input-page',
    'settings-language-page', 'settings-language-pending', 'settings-low-power', 'settings-mode-checkbox', 'settings-mode-fieldset', 'settings-mode-hide-switch', 'settings-mode-lock-reason', 'settings-mode-repair-banner',
    'settings-mode-row', 'settings-mode-show-all', 'settings-mode-show-all-reason', 'settings-mode-status', 'settings-mode-visibility', 'settings-mode-visibility-note', 'settings-mode-visibility-title', 'settings-modules-offer', 'settings-modules-offer-dismiss', 'settings-modules-offer-import',
    'settings-new-message-button-outline', 'settings-new-message-button-row', 'settings-notification-status', 'settings-notifications-off-line', 'settings-page', 'settings-page-heading', 'settings-page-scroll', 'settings-persona-active',
    'settings-persona-binding', 'settings-persona-card', 'settings-persona-drag', 'settings-persona-editor', 'settings-persona-guard', 'settings-persona-list', 'settings-persona-modules', 'settings-persona-portrait', 'settings-persona-search',
    'settings-persona-usage', 'settings-plugin-access-level', 'settings-plugin-arg-invalid', 'settings-plugin-args', 'settings-plugin-enable', 'settings-plugin-export', 'settings-plugin-grip', 'settings-plugin-ipc', 'settings-plugin-move-down', 'settings-plugin-move-up', 'settings-plugin-name', 'settings-plugin-real-name', 'settings-preset-lock-switch', 'settings-preset-locks-panel', 'settings-plugin-remove', 'settings-plugin-rename',
    'settings-plugin-row', 'settings-plugin-rows', 'settings-plugin-settings-file', 'settings-plugin-settings-toggle', 'settings-plugin-stopped', 'settings-plugin-update', 'settings-plugin-update-chip', 'settings-plugin-version',
    'settings-plugins-add', 'settings-plugins-arrange', 'settings-plugins-check', 'settings-plugins-dev', 'settings-plugins-item', 'settings-plugins-offer', 'settings-plugins-offer-dismiss', 'settings-plugins-offer-import', 'settings-plugins-order-note', 'settings-plugins-page', 'settings-plugins-result-current', 'settings-plugins-result-failed', 'settings-plugins-result-updates',
    'settings-plugins-results', 'settings-plugins-warning', 'settings-quickchat-shortcut', 'settings-quote-boxes', 'settings-quote-preview', 'settings-reduce-card-effects', 'settings-reduce-card-effects-by-low-power', 'settings-reduced-motion', 'settings-reply-notifications-help',
    'settings-reply-notifications-status', 'settings-row-dot', 'settings-row-ends', 'settings-row-hint', 'settings-row-jump', 'settings-row-note', 'settings-row-reason', 'settings-search-browse',
    'settings-search-clear', 'settings-search-close', 'settings-search-group', 'settings-search-input', 'settings-desktop-shell', 'settings-search-more', 'settings-search-none', 'settings-search-open', 'settings-search-partial',
    'settings-search-result', 'settings-search-results', 'settings-search-status', 'settings-seasonal-logo', 'settings-seasonal-logo-help', 'settings-section', 'settings-section-heading', 'settings-service-connection', 'settings-service-connection-alert', 'settings-service-connection-chip', 'settings-service-connection-none', 'settings-service-connection-uses', 'settings-shell',
    'settings-startup-resume', 'settings-startup-resume-help', 'settings-startup-resume-reason', 'settings-startup-resume-switch',
    'settings-theme-cards', 'settings-title', 'settings-ui-sounds', 'settings-ui-sounds-help', 'settings-ui-sounds-talkback', 'settings-usage-activity', 'settings-usage-clear', 'settings-usage-cleared', 'settings-usage-empty',
    'settings-usage-manage', 'settings-usage-models', 'settings-usage-months', 'settings-usage-note', 'settings-usage-overflow', 'settings-usage-price-editor', 'settings-usage-price-invalid', 'settings-usage-price-source',
    'settings-usage-purposes', 'settings-view', 'settings-view-chip',
]

/** The `settings-*` parts the Settings screen renders (the SettingsShell tree and the Setting/Pages components it reaches). Every one carries the `settings-` prefix and no other screen renders one; settingsParts.test.ts recomputes the list from the markup and prints the expected constant on a mismatch. */
export const SETTINGS_PARTS: ReadonlySet<string> = new Set<string>(SETTINGS_PART_NAMES)

const HOME_PART = /^(home|library)(-[a-z0-9-]+)?$/

/** The Home screen's parts as a stylesheet may name them: `home`, `library` and every `home-*` and `library-*` name. The library names are the ones the Home library renders through the shared catalog; the standalone catalog is never mounted together with Home. HOME_PARTS is the rename guard. */
export const isHomePart = (name: string): boolean => HOME_PART.test(name)

const HOME_PART_NAMES: readonly string[] = [
    'home-activity', 'home-badge', 'home-body', 'home-brand', 'home-columns', 'home-community', 'home-community-title', 'home-dialog', 'home-dialog-action', 'home-dialog-actions',
    'home-dialog-body', 'home-dialog-title', 'home-drawer', 'home-drawer-close', 'home-drawer-item', 'home-drawer-layer', 'home-drawer-scrim', 'home-drawer-settings',
    'home-empty-hero', 'home-eyebrow', 'home-greeting', 'home-greeting-title', 'home-head', 'home-heading', 'home-jump', 'home-jump-link', 'home-landing', 'home-library', 'home-library-placeholder',
    'home-menu-button', 'home-mode-option', 'home-mode-switch', 'home-mode-thumb', 'home-network', 'home-persona-chip', 'home-persona-chip-label', 'home-quick-list', 'home-quick-start', 'home-realm', 'home-realm-announcement', 'home-realm-body', 'home-row-icon',
    'home-run-cancel', 'home-run-card', 'home-run-kind', 'home-run-meta', 'home-run-progress', 'home-run-status', 'home-run-stop', 'home-run-title', 'home-shelf', 'home-shelf-section', 'home-side', 'home-stage', 'home-story',
    'home-story-chat', 'home-story-name', 'home-story-rows', 'home-story-snippet', 'home-story-time', 'home-task-actions', 'home-task-list', 'home-task-open', 'home-task-panel', 'home-task-row',
    'home-task-tab', 'home-task-tabs', 'home-tasks-button', 'home-tasks-panel', 'home-thread-row', 'home-thread-time', 'home-thread-title', 'home-topbar', 'home-upstream-tag', 'home-version', 'library-all-trashed', 'library-back', 'library-head',
    'library-no-match', 'library-row', 'library-studio', 'library-tile', 'library-trash', 'library-views',
]

/** The `home-*` and `library-*` parts the Home screen renders (the HomeShell tree). homeParts.test.ts recomputes the list from the markup and prints the expected constant on a mismatch. */
export const HOME_PARTS: ReadonlySet<string> = new Set<string>(HOME_PART_NAMES)

const MANAGER_PART = /^manager(-[a-z0-9-]+)?$/

/** The Presets screen's parts as a stylesheet may name them: `manager` and every `manager-*` name. */
export const isManagerPart = (name: string): boolean => MANAGER_PART.test(name)

/**
 * The manager parts the memory screens render (src/lib/Utility/memory, mounted by the Manager). A separate block so the
 * memory screens' names stay one reviewable unit; managerParts.test.ts recomputes the whole manager list, this block included.
 */
export const MANAGER_MEMORY_PART_NAMES: readonly string[] = [
    'manager-memory-excluded', 'manager-memory-note', 'manager-memory-note-actions', 'manager-memory-note-editor', 'manager-memory-notes', 'manager-memory-notice',
    'manager-memory-profile', 'manager-memory-search', 'manager-memory-summary', 'manager-memory-switch',
]

/** The manager parts the Presets screen renders (ManagerScreen, ManagerPresetList and ManagerPresetEditor). A later Manager component that carries a part extends this list and the reach list of registries/manager.ts; managerParts.test.ts recomputes the list from the markup and prints the expected constant on a mismatch. */
export const MANAGER_PART_NAMES: readonly string[] = [
    'manager-alert', 'manager-assistant-actions', 'manager-assistant-avatar-slot', 'manager-assistant-count', 'manager-assistant-create',
    'manager-assistant-create-nopresets', 'manager-assistant-create-title', 'manager-assistant-default', 'manager-assistant-detail', 'manager-assistant-empty',
    'manager-assistant-identity', 'manager-assistant-item', 'manager-assistant-items', 'manager-assistant-list', 'manager-assistant-list-head',
    'manager-assistant-persona-help', 'manager-assistant-persona-unreadable', 'manager-assistant-row', 'manager-assistant-row-name', 'manager-assistant-row-preset',
    'manager-assistant-icon-pick', 'manager-assistant-icon-remove', 'manager-assistant-icon-unreadable', 'manager-assistant-image-actions', 'manager-assistant-image-label',
    'manager-assistant-image-preview', 'manager-assistant-image-row', 'manager-assistant-image-source', 'manager-assistant-images', 'manager-assistant-images-heading',
    'manager-assistant-images-help', 'manager-assistant-images-unreadable',
    'manager-assistant-candidate', 'manager-assistant-candidate-status', 'manager-assistant-candidates', 'manager-assistant-created-notice', 'manager-assistant-part',
    'manager-assistant-preview', 'manager-assistant-preview-count', 'manager-assistant-preview-heading', 'manager-assistant-preview-section',
    'manager-assistant-source', 'manager-assistant-source-empty', 'manager-assistant-source-list', 'manager-assistant-source-row', 'manager-assistant-start', 'manager-assistant-start-option',
    'manager-assistant-subtitle', 'manager-assistant-title', 'manager-assistant-unreadable', 'manager-assistants',
    'manager-back', 'manager-badge', 'manager-body', 'manager-choose', 'manager-editor-pane', 'manager-field', 'manager-field-label', 'manager-header', 'manager-list-pane',
    'manager-folder-actions', 'manager-folder-alias', 'manager-folder-always-line', 'manager-folder-form', 'manager-folder-meta', 'manager-folder-rights', 'manager-folder-row', 'manager-folder-saved',
    'manager-folder-undo', 'manager-folder-undo-line',
    'manager-folders', 'manager-folders-heading', 'manager-folders-help', 'manager-folders-notice', 'manager-folders-remove-all',
    'manager-node-file-changes-help', 'manager-node-files', 'manager-node-files-list', 'manager-node-files-meta', 'manager-node-files-notice', 'manager-node-files-path',
    'manager-node-files-retry', 'manager-node-files-row', 'manager-node-undo', 'manager-node-undo-row', 'manager-node-undo-run', 'manager-node-undo-status', 'manager-node-undo-time', 'manager-node-workspace-existing', 'manager-node-workspace-help', 'manager-orphan-hint', 'manager-orphan-row',
    'manager-pin', 'manager-pin-heading', 'manager-pin-proxy', 'manager-pin-state',
    'manager-preset-actions', 'manager-preset-damaged', 'manager-preset-editor', 'manager-preset-empty', 'manager-preset-item', 'manager-preset-items', 'manager-preset-list',
    'manager-preset-new', 'manager-preset-note', 'manager-preset-persona-count', 'manager-preset-persona-help', 'manager-preset-persona-unreadable', 'manager-preset-row',
    'manager-preset-row-damaged', 'manager-preset-row-model', 'manager-preset-row-name', 'manager-read-grant-row', 'manager-read-grants', 'manager-read-grants-heading',
    'manager-read-grants-note', 'manager-reads-app-data-help',
    'manager-sampler', 'manager-sampler-head', 'manager-sampler-label', 'manager-samplers', 'manager-samplers-heading',
    'manager-screen', 'manager-section', 'manager-start', 'manager-start-mode', 'manager-start-reason',
    'manager-startup-resume', 'manager-startup-resume-help', 'manager-startup-resume-reason', 'manager-switch', 'manager-switch-thumb', 'manager-switch-track', 'manager-title',
    'manager-voice', 'manager-voice-confirm', 'manager-voice-shared', 'manager-voice-status', 'manager-voice-test',
    'manager-voices-dialog', 'manager-voices-form', 'manager-voices-list', 'manager-voices-row', 'manager-voices-used-by',
    ...MANAGER_MEMORY_PART_NAMES,
]

export const MANAGER_PARTS: ReadonlySet<string> = new Set<string>(MANAGER_PART_NAMES)

/** Whether a stylesheet of the area may name this part. */
export function isAreaPart(area: ScopedArea, name: string): boolean {
    if (area === 'chat') return CHAT_PARTS.has(name)
    if (area === 'popups') return isPopupsPart(name)
    if (area === 'home') return isHomePart(name)
    if (area === 'manager') return isManagerPart(name)
    return area === 'settings' ? isSettingsPart(name) : isStudioPart(name)
}

/** The data-part names the Quick Chat compact layer renders (src/lib/QuickChat). The layer is not a themed screen, so no stylesheet area names these; QuickChatCompact.svelte.test.ts holds the markup to this list. */
export const QUICK_CHAT_COMPACT_PARTS: ReadonlySet<string> = new Set<string>(['quick-chat-compact', 'quick-chat-compact-turns', 'quick-chat-compact-input', 'quick-chat-compact-chibi'])

/** The data-part names the side-chat layer renders (src/lib/SideChat). Like the compact layer it is no themed screen: no stylesheet area names these, no `chat-`, `home-`, `studio-` or `modal-` prefix is used, and the Utility cards the layer shows keep their own parts. SideChatLayer.svelte.test.ts holds the markup to this list. */
export const SIDE_CHAT_PARTS: ReadonlySet<string> = new Set<string>([
    'side-chat', 'side-chat-header', 'side-chat-face', 'side-chat-subject', 'side-chat-marker', 'side-chat-reading',
    'side-chat-turns', 'side-chat-input', 'side-chat-fresh', 'side-chat-novel', 'side-chat-novel-sprite', 'side-chat-novel-text',
])
