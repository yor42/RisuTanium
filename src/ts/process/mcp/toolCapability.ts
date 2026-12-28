import { normalizeWorkspacePath } from '../utility/workspace/paths'

/**
 * What a model-driven tool call can do, finer than the four-value `ToolClass`. The class decides whether a call
 * prompts, whether an approval can be remembered, and whether an approval can cover the rest of a run.
 */
export type CapabilityClass =
    | 'read'
    | 'free'
    | 'folder-read'
    | 'workspace-write'
    | 'workspace-delete'
    | 'folder-write'
    | 'folder-delete'
    | 'instruction-write'
    | 'overwrite-move'
    | 'fs-write'
    | 'code-run'
    | 'network-mcp'
    | 'stdio-call'
    | 'data-write'
    | 'code-write'
    | 'memory-write'
    | 'unknown'

export const CAPABILITY_CLASSES = [
    'read', 'free', 'folder-read', 'workspace-write', 'workspace-delete', 'folder-write', 'folder-delete',
    'instruction-write', 'overwrite-move', 'fs-write', 'code-run', 'network-mcp', 'stdio-call', 'data-write',
    'code-write', 'memory-write', 'unknown',
] as const satisfies readonly CapabilityClass[]

// Compile-time exhaustiveness: the array and the union must name exactly the same ids.
type MissingFromArray = Exclude<CapabilityClass, typeof CAPABILITY_CLASSES[number]>
const classesCoverUnion: [MissingFromArray] extends [never] ? true : never = true
void classesCoverUnion

export function isCapabilityClass(value: unknown): value is CapabilityClass {
    return typeof value === 'string' && (CAPABILITY_CLASSES as readonly string[]).includes(value)
}

export type CapabilityFlags = {
    /** Whether a call of the class asks the user. */
    prompt: boolean
    /** Whether an approval of the class may be remembered as a grant. */
    always: boolean
    /** Whether an approval may cover later calls of the class within one run (or one server for a conversation). */
    elevate: boolean
    /** Whether the class only changes files: what "Auto-approve file changes" covers. "Everything" covers every class that prompts. */
    fileChange: boolean
    /** Whether a call covered without a dialog must ask again when its audit record cannot be written. A call the user's auto-approve choice let through does not. */
    auditRequired: boolean
}

const STRICTEST: CapabilityFlags = { prompt: true, always: false, elevate: false, fileChange: false, auditRequired: false }
const NO_PROMPT: CapabilityFlags = { prompt: false, always: false, elevate: false, fileChange: false, auditRequired: false }

const FLAGS: Readonly<Record<CapabilityClass, CapabilityFlags>> = {
    'read': NO_PROMPT,
    'free': NO_PROMPT,
    'folder-read': NO_PROMPT,
    'workspace-write': { prompt: true, always: true, elevate: true, fileChange: true, auditRequired: false },
    'workspace-delete': { prompt: true, always: true, elevate: true, fileChange: true, auditRequired: false },
    'folder-write': { prompt: true, always: true, elevate: true, fileChange: true, auditRequired: true },
    'folder-delete': { prompt: true, always: false, elevate: false, fileChange: true, auditRequired: true },
    'instruction-write': { prompt: true, always: false, elevate: false, fileChange: true, auditRequired: true },
    'overwrite-move': { ...STRICTEST, fileChange: true },
    'fs-write': { ...STRICTEST, fileChange: true },
    'code-run': { prompt: true, always: false, elevate: false, fileChange: false, auditRequired: true },
    'network-mcp': { prompt: true, always: true, elevate: true, fileChange: false, auditRequired: false },
    'stdio-call': { prompt: true, always: true, elevate: true, fileChange: false, auditRequired: false },
    'data-write': STRICTEST,
    'code-write': STRICTEST,
    'memory-write': STRICTEST,
    'unknown': STRICTEST,
}

/** The flags of a class. A string outside the table gets the strictest flags, so a class added later fails closed. */
export function capabilityFlags(cls: string): CapabilityFlags {
    const flags = isCapabilityClass(cls) ? FLAGS[cls] : STRICTEST
    return { ...flags }
}

type ClassRows = Readonly<Record<string, CapabilityClass>>

function rows(cls: CapabilityClass, names: readonly string[]): ClassRows {
    return Object.fromEntries(names.map(name => [name, cls]))
}

/**
 * The app's own class of every built-in tool, by client URL. A name that is not listed under its client is
 * `unknown`, so a tool added to a client stays gated until it is classified here. Tool annotations that a server
 * supplies about itself are never consulted.
 */
const INTERNAL_CAPABILITIES: Readonly<Record<string, ClassRows>> = {
    'internal:risuai': {
        ...rows('read', [
            'risu-get-chat-history',
            'risu-list-characters',
            'risu-get-character-info',
            'risu-list-character-lorebooks',
            'risu-get-character-lorebook',
            'risu-get-character-regex-scripts',
            'risu-get-character-additional-assets',
            'risu-get-character-lua-script',
            'risu-list-modules',
            'risu-get-module-info',
            'risu-list-module-lorebooks',
            'risu-get-module-lorebook',
            'risu-get-module-regex-scripts',
            'risu-get-module-lua-script',
        ]),
        ...rows('data-write', [
            'risu-set-character-info',
            'risu-set-character-lorebook',
            'risu-delete-character-lorebook',
            'risu-set-character-regex-scripts',
            'risu-delete-character-regex-scripts',
            'risu-delete-character-additional-assets',
            'risu-set-module-info',
            'risu-set-module-lorebook',
            'risu-delete-module-lorebook',
            'risu-set-module-regex-script',
            'risu-delete-module-regex-script',
        ]),
        ...rows('code-write', ['risu-set-character-lua-script', 'risu-set-module-lua-script']),
    },
    'internal:fs': {
        ...rows('read', [
            'fs_read_file',
            'fs_list_directory',
            'fs_search_files',
            'fs_get_file_info',
            'fs_watch_directory',
            'fs_find_duplicates',
            'fs_tree_view',
        ]),
        ...rows('fs-write', [
            'fs_write_file',
            'fs_create_directory',
            'fs_delete_file',
            'fs_copy_file',
            'fs_move_file',
        ]),
    },
    'internal:graphmem': {
        ...rows('read', ['readMemory']),
        ...rows('memory-write', ['writeMemory']),
    },
    'internal:aiaccess': rows('free', ['runLLM']),
    'internal:googlesearch': rows('free', ['google_search', 'google_search_images']),
    'internal:dice': rows('free', ['rollDice']),
    'internal:pure': rows('free', ['current_time', 'calculate', 'roll_dice', 'convert_units']),
    // The checklist of the conversation the run belongs to: it writes only that conversation's own record field.
    'internal:checklist': rows('free', ['update_checklist']),
    // A reminder proposal: it only hands a card to the user; the user's Confirm tap is the only write.
    'internal:remind': rows('free', ['propose_reminder']),
    // A sub-task of the turn: one child request that spends the turn's own rounds and budget. Its tools are
    // the side-effect-free ones and those of the turn's folders, each call judged by its own class.
    'internal:delegate': rows('free', ['delegate_task']),
    'internal:workspace': {
        ...rows('read', ['list_files', 'read_file', 'search_files', 'read_skill']),
        ...rows('workspace-write', ['write_file', 'edit_file', 'move_file']),
        ...rows('workspace-delete', ['delete_file']),
    },
    // The real folder bound to a workspace: reads, then writes (create, modify, move) that ask unless a saved folder-tier row or a reply allowance covers them; deletes always ask.
    'internal:folder': {
        ...rows('folder-read', ['folder_list', 'folder_read', 'folder_search']),
        ...rows('folder-write', ['folder_write', 'folder_edit', 'folder_move']),
        ...rows('folder-delete', ['folder_delete']),
    },
    // The Iris assistant: reads of the one bound character and chat, and the built-in skill texts. No write is listed:
    // the propose tools only hand a suggestion card to the user, and the user's Apply tap (after the confirmation
    // box of a code card) is the only write.
    // The app-data family: six reads of the user's characters and settings, scoped to the run, and one that only moves
    // the run's own target. Nothing advertises it yet (the client lists no tools).
    'internal:appdata': {
        ...rows('read', ['app_list', 'app_search', 'app_read', 'app_read_chat', 'app_read_settings']),
        ...rows('free', ['app_open_character']),
    },
    'internal:iris': {
        ...rows('read', [
            'risu-get-chat-history',
            'risu-get-character-info',
            'risu-list-character-lorebooks',
            'risu-get-character-lorebook',
            'risu-get-character-regex-scripts',
            'risu-get-character-additional-assets',
            'risu-get-character-lua-script',
            'iris-read-skill',
            'iris-read-creator-notes',
            'iris-read-triggers',
            'iris-read-lorebook-entries',
        ]),
        ...rows('free', [
            'iris-propose-character-edit',
            'iris-propose-script-edit',
            'iris-propose-lorebook-edit',
            'iris-propose-regex-edit',
            'iris-propose-greeting-edit',
            'iris-propose-character-delete',
            'iris-propose-character-create',
            'iris-propose-settings-edit',
            'iris-propose-persona-edit',
            'iris-propose-module-edit',
            'iris-propose-module-lorebook-edit',
            'iris-propose-module-regex-edit',
            'iris-propose-preset-edit',
            'iris-propose-preset-regex-edit',
            'iris-propose-preset-template-edit',
        ]),
    },
}

/**
 * The tools a read-only loop may run, and all a sub-task may run besides the folder tools of its turn: the `internal:pure` tools, which read no chat, file or setting and reach no network.
 * An allow-list on purpose: a tool of the `free` class that is not named here (the checklist, a nested model call, a web
 * search, the delegation itself) is refused in both.
 */
export const SIDE_EFFECT_FREE_TOOLS: ReadonlySet<string> = new Set(['current_time', 'calculate', 'roll_dice', 'convert_units'])

/** Whether `name` of the client `url` is one of the side-effect-free tools. */
export function isSideEffectFree(url: string, name: string): boolean {
    return url === 'internal:pure' && SIDE_EFFECT_FREE_TOOLS.has(name)
}

/** The client URL of approved workspace scripts. */
export const SCRIPT_URL = 'internal:script'

/** Clients whose every tool name has one class, because their tools are not known when the app is built. */
const INTERNAL_URL_CAPABILITIES: Readonly<Record<string, CapabilityClass>> = {
    [SCRIPT_URL]: 'code-run',
}

/** The URLs of the built-in clients that have a classification. */
export function classifiedInternalUrls(): string[] {
    return [...Object.keys(INTERNAL_CAPABILITIES), ...Object.keys(INTERNAL_URL_CAPABILITIES)]
}

/** Whether `name` is classified for the built-in client `url`: listed in its table, or any name of a whole-client row. */
export function isToolClassified(url: string, name: string): boolean {
    if(Object.hasOwn(INTERNAL_URL_CAPABILITIES, url)) {
        return true
    }
    const table = Object.hasOwn(INTERNAL_CAPABILITIES, url) ? INTERNAL_CAPABILITIES[url] : undefined
    return table !== undefined && Object.hasOwn(table, name)
}

/** The class of a tool by its client and name alone, with no argument looked at. */
export function baseCapability(url: string, name: string): CapabilityClass {
    if(!url.startsWith('internal:')) {
        if(url.startsWith('stdio:') || url.startsWith('wsmcp:stdio/')) {
            return 'stdio-call'
        }
        return 'network-mcp'
    }
    if(Object.hasOwn(INTERNAL_URL_CAPABILITIES, url)) {
        return INTERNAL_URL_CAPABILITIES[url]
    }
    if(!isToolClassified(url, name)) {
        return 'unknown'
    }
    return INTERNAL_CAPABILITIES[url][name]
}

const INSTRUCTION_LEAVES: ReadonlySet<string> = new Set([
    'agents.md', 'skill.md', 'claude.md', 'gemini.md', '.cursorrules', '.mcp.json', 'copilot-instructions.md',
])
const INSTRUCTION_DIRECTORIES: ReadonlySet<string> = new Set(['.claude', '.cursor'])

/**
 * Whether a NORMALIZED workspace path names a file that steers later runs: an instruction file in any directory, or
 * anything inside a `.claude` or `.cursor` directory. Matching is case-insensitive and never done on the raw spelling.
 */
export function isInstructionPath(normalizedPath: string): boolean {
    const segments = normalizedPath.toLowerCase().split('/')
    const leaf = segments[segments.length - 1]
    if(INSTRUCTION_LEAVES.has(leaf)) {
        return true
    }
    return segments.slice(0, -1).some(segment => INSTRUCTION_DIRECTORIES.has(segment))
}

export type CapabilityContext = { workspaceKind?: 'virtual' | 'folder' }

const WORKSPACE_PATH_KEYS: Readonly<Record<string, readonly string[]>> = {
    write_file: ['path'],
    edit_file: ['path'],
    delete_file: ['path'],
    move_file: ['from', 'to'],
}

const FOLDER_PATH_KEYS: Readonly<Record<string, readonly string[]>> = {
    folder_write: ['path'],
    folder_edit: ['path'],
    folder_delete: ['path'],
    folder_move: ['from', 'to'],
}

/** Whether a path argument is missing, unparsable, or names an instruction file. */
function pathIsInstructionOrUnparsable(args: unknown, keys: readonly string[]): boolean {
    for(const key of keys) {
        const raw: unknown = (typeof args === 'object' && args !== null) ? (args as Record<string, unknown>)[key] : undefined
        if(typeof raw !== 'string') {
            return true
        }
        const result = normalizeWorkspacePath(raw)
        if(!result.ok || isInstructionPath(result.path)) {
            return true
        }
    }
    return false
}

/**
 * The class of one call. It is `baseCapability` unless the arguments make the call riskier: an instruction path or a
 * path that cannot be normalized gives `instruction-write`, and an overwriting move gives `overwrite-move`. The result
 * only ever moves toward a class whose flags are no more permissive than the base's. Pure; any `args` value is survived.
 */
export function classifyCapability(url: string, name: string, args: unknown, ctx?: CapabilityContext): CapabilityClass {
    void ctx
    const base = baseCapability(url, name)
    if(url === 'internal:folder' && (base === 'folder-write' || base === 'folder-delete')) {
        // A folder write has no overwrite class: an instruction path or an unparsable one is the only escalation.
        try {
            return pathIsInstructionOrUnparsable(args, FOLDER_PATH_KEYS[name] ?? ['path']) ? 'instruction-write' : base
        } catch {
            return 'instruction-write'
        }
    }
    if(url !== 'internal:workspace' || (base !== 'workspace-write' && base !== 'workspace-delete')) {
        return base
    }
    try {
        if(pathIsInstructionOrUnparsable(args, WORKSPACE_PATH_KEYS[name] ?? ['path'])) {
            return 'instruction-write'
        }
        if(name === 'move_file' && (args as Record<string, unknown>).overwrite === true) {
            return 'overwrite-move'
        }
        return base
    } catch {
        // An argument object that throws on read is as untrustworthy as an unparsable path.
        return 'instruction-write'
    }
}
