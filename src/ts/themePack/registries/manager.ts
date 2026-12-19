// The manager area's part registry (#2287): the Presets screen of src/lib/Manager (ManagerScreen, ManagerPresetList, ManagerPresetEditor).
// It styles shape and parts only: no colour roles, no tokens, no light proof (MC-3638). The part names live in areaParts.ts (MANAGER_PART_NAMES), which
// managerParts.test.ts recomputes from the markup; the reach list below is the census `interactive` set, which the same test recomputes. A later Manager
// component that carries a part extends both lists.
import { lintPack, type LintResult, type RegistryInput } from '../engine'
import { MANAGER_PART_NAMES } from '../areaParts'

// The memory screens' interactive parts (src/lib/Utility/memory); a separate block, spread into MANAGER_REACH below. Their other parts (the summary line, the notice) stay safe.
export const MANAGER_MEMORY_REACH: string[] = ['manager-memory-excluded', 'manager-memory-note', 'manager-memory-note-actions', 'manager-memory-note-editor', 'manager-memory-notes',
    'manager-memory-profile', 'manager-memory-search', 'manager-memory-switch']
// Every part that is or holds an interactive element (button, label, textarea, component, bind: or a handler): a pack may restyle them but never hide or disable them.
export const MANAGER_REACH: string[] = ['manager-back', 'manager-body', 'manager-editor-pane', 'manager-field', 'manager-field-label', 'manager-header', 'manager-list-pane',
    'manager-preset-actions', 'manager-preset-editor', 'manager-preset-item', 'manager-preset-items', 'manager-preset-list', 'manager-preset-new', 'manager-preset-row',
    'manager-screen', 'manager-start', 'manager-start-mode',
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
