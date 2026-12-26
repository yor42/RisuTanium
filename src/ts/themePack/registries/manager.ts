// The manager area's part registry (#2287, #2338): the component closure of src/lib/Manager/ManagerScreen (the Presets screen with its pin and sampler
// components, and the assistants view with its editor).
// It styles shape and parts only: no colour roles, no tokens, no light proof (MC-3638). The part names live in areaParts.ts (MANAGER_PART_NAMES), which
// managerParts.test.ts recomputes from the markup; the reach list below is the census `interactive` set, which the same test recomputes. A later Manager
// component that carries a part extends both lists.
import { lintPack, type LintResult, type RegistryInput } from '../engine'
import { MANAGER_PART_NAMES } from '../areaParts'

// The memory screens' interactive parts (src/lib/Utility/memory); a separate block, spread into MANAGER_REACH below. Their other parts (the summary line, the notice) stay safe.
export const MANAGER_MEMORY_REACH: string[] = ['manager-memory-excluded', 'manager-memory-note', 'manager-memory-note-actions', 'manager-memory-note-editor', 'manager-memory-notes',
    'manager-memory-profile', 'manager-memory-search', 'manager-memory-switch']
// Every part that is or holds an interactive element (button, label, textarea, component, bind: or a handler): a pack may restyle them but never hide or disable them.
// The avatar slot of the assistant editor holds the icon tile and its Remove button, so it is reach with them.
export const MANAGER_REACH: string[] = ['manager-assistant-actions', 'manager-assistant-avatar-slot', 'manager-assistant-create', 'manager-assistant-default', 'manager-assistant-detail',
    'manager-assistant-icon-pick', 'manager-assistant-icon-remove', 'manager-assistant-identity', 'manager-assistant-image-actions', 'manager-assistant-image-preview', 'manager-assistant-image-row',
    'manager-assistant-images',
    'manager-assistant-candidate', 'manager-assistant-candidates', 'manager-assistant-created-notice', 'manager-assistant-part', 'manager-assistant-preview', 'manager-assistant-preview-section',
    'manager-assistant-source', 'manager-assistant-source-list', 'manager-assistant-source-row', 'manager-assistant-start', 'manager-assistant-start-option',
    'manager-assistant-item', 'manager-assistant-items', 'manager-assistant-list', 'manager-assistant-list-head', 'manager-assistant-row', 'manager-assistants',
    'manager-back', 'manager-body', 'manager-editor-pane', 'manager-field', 'manager-field-label', 'manager-header', 'manager-list-pane',
    'manager-folder-actions', 'manager-folder-alias', 'manager-folder-form', 'manager-folder-row', 'manager-folder-saved', 'manager-folder-undo', 'manager-folders', 'manager-folders-heading', 'manager-folders-notice', 'manager-folders-remove-all',
    'manager-node-files', 'manager-node-files-list', 'manager-node-files-path', 'manager-node-files-retry', 'manager-node-files-row', 'manager-node-undo', 'manager-node-undo-row', 'manager-node-undo-run',
    'manager-pin', 'manager-pin-proxy',
    'manager-preset-actions', 'manager-preset-editor', 'manager-preset-item', 'manager-preset-items', 'manager-preset-list', 'manager-preset-new', 'manager-preset-row',
    'manager-read-grant-row', 'manager-read-grants', 'manager-read-grants-heading',
    'manager-sampler', 'manager-sampler-head', 'manager-samplers',
    'manager-screen', 'manager-section', 'manager-start', 'manager-start-mode', 'manager-startup-resume', 'manager-switch',
    'manager-voice', 'manager-voice-confirm', 'manager-voice-shared', 'manager-voice-test', 'manager-voices-dialog', 'manager-voices-form', 'manager-voices-list', 'manager-voices-row',
    ...MANAGER_MEMORY_REACH]
// The parts a pack may style freely: every part that is not reach.
export const MANAGER_SAFE: string[] = MANAGER_PART_NAMES.filter((name) => !MANAGER_REACH.includes(name))

/**
 * The registry the applied manager area is judged under. It declares no tokens, minimums, maximums, pairs or surfaces: manager.css sets no custom property but
 * its own --pack-* helpers (Rule SCOPE), and effective() adds chat's critical and escape-route names, so a manager sheet can never name them.
 */
export const MANAGER_REGISTRY: RegistryInput = {
    critical: [], safe: MANAGER_SAFE, reach: MANAGER_REACH, controls: MANAGER_REACH, strictSafe: true, partRequired: true,
}

export const lintManager = (css: string, name = ''): LintResult => lintPack(css, name, MANAGER_REGISTRY)
