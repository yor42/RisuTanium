/**
 * The capability classes: the flag table, the argument-free base class, the per-call escalation to
 * `instruction-write` / `overwrite-move`, and the legacy four-value classification derived from them.
 */
import { describe, test, expect, vi } from 'vitest'
import '../../../polyfill'
import {
    CAPABILITY_CLASSES, baseCapability, capabilityFlags, classifiedInternalUrls, classifyCapability, isCapabilityClass,
    isInstructionPath, isSideEffectFree, isToolClassified, SIDE_EFFECT_FREE_TOOLS,
} from '../toolCapability'
import type { CapabilityClass } from '../toolCapability'
import { classifyTool } from '../toolPermission'
import type { ToolClass } from '../toolPermission'
import type { MCPTool } from '../mcplib'

vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}), removeItem: vi.fn(async () => {}) }) } }))
vi.mock('@tauri-apps/plugin-fs', () => ({ writeFile: vi.fn(), exists: vi.fn(async () => false), mkdir: vi.fn(), readFile: vi.fn(), BaseDirectory: { AppData: 0 } }))
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(async () => null) }))
vi.mock('@tauri-apps/api/path', () => ({ basename: vi.fn(async (p: string) => p.split('/').pop()) }))
vi.mock('@tauri-apps/api/webviewWindow', () => ({ getCurrentWebviewWindow: vi.fn(() => ({ listen: vi.fn(), setTitle: vi.fn() })) }))
vi.mock('src/lib/UI/PopupList.svelte', () => ({ default: class {} }))
vi.mock('dompurify', () => ({ default: { addHook: vi.fn(), sanitize: (html: string) => html } }))
vi.mock('../../../storage/characterSaveMarks', () => ({ markCharacterForSave: () => {} }))
vi.mock('../../../stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: {} }, CharEmotion: writable({}), selectedCharID: writable(-1), selIdState: { selId: 0 },
        CurrentTriggerIdStore: writable(null), ReloadChatPointer: writable({}), ReloadGUIPointer: writable(0),
        HideIconStore: writable(false), moduleBackgroundEmbedding: writable(''),
    }
})

type ToolSource = { getToolList(): Promise<MCPTool[]> }

async function realClients(): Promise<Record<string, ToolSource>> {
    const { RisuAccessClient } = await import('../risuaccess')
    const { FileSystemClient } = await import('../filesystemclient')
    const { AIAccessClient } = await import('../aiaccess')
    const { GoogleSearchClient } = await import('../googlesearchclient')
    const { GraphMemClient } = await import('../graphmem')
    const { DiceClient } = await import('../dice')
    const { PureClient } = await import('../pureclient')
    const { READ_SKILL_TOOL, WORKSPACE_TOOLS } = await import('../workspaceclient')
    const { hybridIrisTools } = await import('../irisclient')
    const { FOLDER_READ_TOOLS } = await import('../folderclient')
    const { APPDATA_TOOLS } = await import('../appdata/appDataClient')
    return {
        // The app-data client lists no tools itself; a run that advertises it offers this constant.
        'internal:appdata': { getToolList: async () => [...APPDATA_TOOLS] },
        'internal:iris': { getToolList: async () => hybridIrisTools() },
        'internal:folder': { getToolList: async () => [...FOLDER_READ_TOOLS] },
        'internal:workspace': { getToolList: async () => [...WORKSPACE_TOOLS, READ_SKILL_TOOL] },
        'internal:risuai': new RisuAccessClient(),
        'internal:fs': new FileSystemClient(),
        'internal:aiaccess': new AIAccessClient(),
        'internal:googlesearch': new GoogleSearchClient(),
        'internal:graphmem': new GraphMemClient(),
        'internal:dice': new DiceClient(),
        'internal:pure': new PureClient(),
    }
}

const WS = 'internal:workspace'

describe('TS-5 every listed tool has a class', () => {
    test('the pure built-in tools are all free and an unlisted name is unknown', async () => {
        const { PURE_TOOLS } = await import('../pureclient')
        expect(PURE_TOOLS.map(tool => tool.name)).toEqual(['current_time', 'calculate', 'roll_dice', 'convert_units'])
        for(const tool of PURE_TOOLS) {
            expect(baseCapability('internal:pure', tool.name), tool.name).toBe('free')
            expect(classifyTool('internal:pure', tool.name), tool.name).toBe('free')
        }
        expect(baseCapability('internal:pure', 'other')).toBe('unknown')
    })

    test('T16 the checklist tool is classified free under internal:checklist, and any other name there is unknown', async () => {
        expect(baseCapability('internal:checklist', 'update_checklist')).toBe('free')
        expect(classifyCapability('internal:checklist', 'update_checklist', { items: [] })).toBe('free')
        expect(classifyTool('internal:checklist', 'update_checklist')).toBe('free')
        expect(baseCapability('internal:checklist', 'other')).toBe('unknown')
        expect(classifiedInternalUrls()).toContain('internal:checklist')
    })

    test('T-ROW1 the app-data reads are read, opening a character is free, and any other name under the client is unknown', () => {
        for(const name of ['app_list', 'app_search', 'app_read', 'app_read_chat', 'app_read_settings']) {
            expect(baseCapability('internal:appdata', name), name).toBe('read')
            expect(classifyTool('internal:appdata', name), name).toBe('read')
            expect(isToolClassified('internal:appdata', name), name).toBe(true)
        }
        expect(baseCapability('internal:appdata', 'app_open_character')).toBe('free')
        expect(classifyTool('internal:appdata', 'app_open_character')).toBe('free')
        expect(baseCapability('internal:appdata', 'app_write')).toBe('unknown')
        expect(baseCapability('internal:appdata', 'risu-get-character-info')).toBe('unknown')
        expect(classifiedInternalUrls()).toContain('internal:appdata')
    })

    test('A-T15 the sub-task tool is classified free under internal:delegate, and the read-only allow-list is exactly the pure tools', async () => {
        expect(baseCapability('internal:delegate', 'delegate_task')).toBe('free')
        expect(baseCapability('internal:delegate', 'other')).toBe('unknown')
        expect(classifiedInternalUrls()).toContain('internal:delegate')
        expect([...SIDE_EFFECT_FREE_TOOLS].sort()).toEqual(['calculate', 'convert_units', 'current_time', 'roll_dice'])
        expect(isSideEffectFree('internal:pure', 'calculate')).toBe(true)
        for (const [url, name] of [['internal:checklist', 'update_checklist'], ['internal:aiaccess', 'runLLM'], ['internal:googlesearch', 'google_search'], ['internal:delegate', 'delegate_task'], ['internal:workspace', 'read_file'], ['internal:other', 'calculate']]) {
            expect(isSideEffectFree(url, name)).toBe(false)
        }
    })

    test('every tool a real client lists maps to a non-unknown class', async () => {
        const clients = await realClients()
        let listed = 0
        const unknown: string[] = []
        for(const [url, client] of Object.entries(clients)) {
            for(const tool of await client.getToolList()) {
                listed++
                if(baseCapability(url, tool.name) === 'unknown') {
                    unknown.push(`${url}#${tool.name}`)
                }
            }
        }
        expect(listed).toBeGreaterThan(40)
        expect(unknown).toEqual([])
    }, 60_000)

    test('(NR) F1 the folder client tools: reads are folder-read, writes folder-write, delete folder-delete, all classified', () => {
        const expected: Record<string, CapabilityClass> = {
            folder_list: 'folder-read', folder_read: 'folder-read', folder_search: 'folder-read',
            folder_write: 'folder-write', folder_edit: 'folder-write', folder_move: 'folder-write',
            folder_delete: 'folder-delete',
        }
        for(const [name, cls] of Object.entries(expected)) {
            expect(isToolClassified('internal:folder', name), name).toBe(true)
            expect(baseCapability('internal:folder', name), name).toBe(cls)
        }
        expect(classifiedInternalUrls()).toContain('internal:folder')
        expect(baseCapability('internal:folder', 'folder_other')).toBe('unknown')
        for(const name of ['folder_list', 'folder_read', 'folder_search']) {
            expect(classifyTool('internal:folder', name), name).toBe('read')
        }
        for(const name of ['folder_write', 'folder_edit', 'folder_move', 'folder_delete']) {
            expect(classifyTool('internal:folder', name), name).toBe('mutating')
        }
    })

    test('read_skill is a read of the workspace client', () => {
        expect(baseCapability('internal:workspace', 'read_skill')).toBe('read')
        expect(isToolClassified('internal:workspace', 'read_skill')).toBe(true)
    })

    test('the script client is classified code-run for every tool name, including names that are object keys', () => {
        expect(classifiedInternalUrls()).toContain('internal:script')
        for(const name of ['add_two', 'list_files', 'fs_read_file', '__proto__', 'constructor', 'toString', '']) {
            expect(isToolClassified('internal:script', name), name).toBe(true)
            expect(baseCapability('internal:script', name), name).toBe('code-run')
            expect(classifyCapability('internal:script', name, { path: 'AGENTS.md' }), name).toBe('code-run')
        }
    })

    test('every classified internal url and listed name is non-unknown, and internal:fs writers are fs-write', () => {
        expect(classifiedInternalUrls().length).toBeGreaterThan(5)
        for(const name of ['fs_write_file', 'fs_create_directory', 'fs_delete_file', 'fs_copy_file', 'fs_move_file']) {
            expect(isToolClassified('internal:fs', name)).toBe(true)
            expect(baseCapability('internal:fs', name)).toBe('fs-write')
        }
    })

    test('escalation only moves toward flags that are a subset of the base flags', () => {
        const paths = ['notes.md', 'AGENTS.md', 'a/b.txt', '', 'a\\b', '../x', '.claude/x', 'sub/skill.md']
        const argSets: unknown[] = [undefined, null, 5, 'x', {}, ...paths.map(path => ({ path })),
            ...paths.flatMap(from => paths.map(to => ({ from, to, overwrite: true }))),
            ...paths.flatMap(from => paths.map(to => ({ from, to })))]
        const urls = [...classifiedInternalUrls(), 'https://x.test/mcp', 'stdio:{"command":"x"}', 'internal:nope']
        const names = ['write_file', 'edit_file', 'delete_file', 'move_file', 'read_file', 'runLLM', 'fs_write_file', 'new_tool', 'folder_write', 'folder_edit', 'folder_delete', 'folder_move', 'folder_read']
        let checked = 0
        for(const url of urls) {
            for(const name of names) {
                const base = baseCapability(url, name)
                const baseFlags = capabilityFlags(base)
                for(const args of argSets) {
                    const cls = classifyCapability(url, name, args)
                    const flags = capabilityFlags(cls)
                    checked++
                    if(cls !== base) {
                        expect(flags.always && !baseFlags.always).toBe(false)
                        expect(flags.elevate && !baseFlags.elevate).toBe(false)
                        expect(flags.fileChange || !baseFlags.fileChange).toBe(true)
                        expect(flags.prompt).toBe(true)
                    }
                }
            }
        }
        expect(checked).toBeGreaterThan(1000)
    })
})

describe('legacy classifyTool equivalence', () => {
    // The pre-change classification, copied as the oracle.
    const OLD: Record<string, { read?: string[], free?: string[], mutating?: string[] }> = {
        'internal:risuai': {
            read: ['risu-get-chat-history', 'risu-list-characters', 'risu-get-character-info', 'risu-list-character-lorebooks', 'risu-get-character-lorebook', 'risu-get-character-regex-scripts', 'risu-get-character-additional-assets', 'risu-get-character-lua-script', 'risu-list-modules', 'risu-get-module-info', 'risu-list-module-lorebooks', 'risu-get-module-lorebook', 'risu-get-module-regex-scripts', 'risu-get-module-lua-script'],
            mutating: ['risu-set-character-info', 'risu-set-character-lorebook', 'risu-delete-character-lorebook', 'risu-set-character-regex-scripts', 'risu-delete-character-regex-scripts', 'risu-delete-character-additional-assets', 'risu-set-character-lua-script', 'risu-set-module-info', 'risu-set-module-lorebook', 'risu-delete-module-lorebook', 'risu-set-module-regex-script', 'risu-delete-module-regex-script', 'risu-set-module-lua-script'],
        },
        'internal:fs': {
            read: ['fs_read_file', 'fs_list_directory', 'fs_search_files', 'fs_get_file_info', 'fs_watch_directory', 'fs_find_duplicates', 'fs_tree_view'],
            mutating: ['fs_write_file', 'fs_create_directory', 'fs_delete_file', 'fs_copy_file', 'fs_move_file'],
        },
        'internal:graphmem': { read: ['readMemory'], mutating: ['writeMemory'] },
        'internal:aiaccess': { free: ['runLLM'] },
        'internal:googlesearch': { free: ['google_search', 'google_search_images'] },
        'internal:dice': { free: ['rollDice'] },
        'internal:pure': { free: ['current_time', 'calculate', 'roll_dice', 'convert_units'] },
        'internal:workspace': { read: ['list_files', 'read_file', 'search_files'], mutating: ['write_file', 'edit_file', 'delete_file', 'move_file'] },
        'internal:folder': { read: ['folder_list', 'folder_read', 'folder_search'], mutating: ['folder_write', 'folder_edit', 'folder_move', 'folder_delete'] },
        'internal:iris': {
            read: ['risu-get-chat-history', 'risu-get-character-info', 'risu-list-character-lorebooks', 'risu-get-character-lorebook', 'risu-get-character-regex-scripts', 'risu-get-character-additional-assets', 'risu-get-character-lua-script', 'iris-read-skill', 'iris-read-creator-notes', 'iris-read-triggers', 'iris-read-lorebook-entries'],
            free: ['iris-propose-character-edit', 'iris-propose-script-edit', 'iris-propose-lorebook-edit', 'iris-propose-regex-edit', 'iris-propose-greeting-edit', 'iris-propose-character-delete', 'iris-propose-character-create', 'iris-propose-settings-edit', 'iris-propose-persona-edit'],
        },
        // Every name of the script client is mutating, as every unlisted internal name always was.
        'internal:script': {},
    }

    function legacyClassify(url: string, name: string): ToolClass {
        if(!url.startsWith('internal:')) {
            return 'third-party'
        }
        const table = OLD[url]
        if(table?.read?.includes(name)) {
            return 'read'
        }
        if(table?.free?.includes(name)) {
            return 'free'
        }
        return 'mutating'
    }

    test('every old (url, name) pair, unlisted names and foreign urls classify as before', () => {
        let pairs = 0
        for(const [url, table] of Object.entries(OLD)) {
            for(const name of [...(table.read ?? []), ...(table.free ?? []), ...(table.mutating ?? []), 'new_tool', 'fs_read_file']) {
                pairs++
                expect(classifyTool(url, name), `${url}#${name}`).toBe(legacyClassify(url, name))
            }
        }
        for(const url of ['internal:unknown', 'https://x.test/mcp', 'plugin:p1', 'stdio:{"command":"x"}', 'http://localhost:1/sse']) {
            for(const name of ['fs_read_file', 'rollDice', 'write_file', 'anything']) {
                pairs++
                expect(classifyTool(url, name), `${url}#${name}`).toBe(legacyClassify(url, name))
            }
        }
        expect(pairs).toBeGreaterThan(60)
        // internal:appdata, internal:checklist, internal:delegate and internal:remind are new (no legacy class): they are the only classified URLs outside the legacy table.
        expect(classifiedInternalUrls().sort()).toEqual([...Object.keys(OLD), 'internal:appdata', 'internal:checklist', 'internal:delegate', 'internal:remind'].sort())
    })
})

describe('escalation of workspace writes', () => {
    const instructionPaths = [
        'AGENTS.md', 'CLAUDE.md', 'GEMINI.md', '.cursorrules', '.mcp.json', '.claude/x', '.cursor/r', 'sub/skill.md', 'Agents.MD',
        './AGENTS.md', '/AGENTS.md', '.github/copilot-instructions.md', 'copilot-instructions.md', '.claude/a/b/c.txt',
    ]

    test.each(['write_file', 'edit_file', 'delete_file'])('%s on an instruction path is instruction-write', name => {
        for(const path of instructionPaths) {
            expect(classifyCapability(WS, name, { path }), path).toBe('instruction-write')
        }
    })

    test('move_file from or to an instruction path is instruction-write', () => {
        for(const path of instructionPaths) {
            expect(classifyCapability(WS, 'move_file', { from: path, to: 'notes.md' }), path).toBe('instruction-write')
            expect(classifyCapability(WS, 'move_file', { from: 'notes.md', to: path }), path).toBe('instruction-write')
        }
    })

    test('an unparsable, missing or non-text path is instruction-write and never throws', () => {
        const hostile = { get path(): string { throw new Error('boom') } }
        const cases: unknown[] = [{ path: 'a\\AGENTS.md' }, { path: '' }, {}, { path: 5 }, null, undefined, 'text', 7, hostile, { path: 'a//b' }, { path: '../x' }]
        for(const args of cases) {
            for(const name of ['write_file', 'edit_file', 'delete_file', 'move_file']) {
                expect(classifyCapability(WS, name, args), name).toBe('instruction-write')
            }
        }
        expect(classifyCapability(WS, 'move_file', { from: 'a.md' })).toBe('instruction-write')
    })

    test('an ordinary path keeps its base class', () => {
        expect(classifyCapability(WS, 'write_file', { path: 'notes.md' })).toBe('workspace-write')
        expect(classifyCapability(WS, 'edit_file', { path: 'notes.md' })).toBe('workspace-write')
        expect(classifyCapability(WS, 'delete_file', { path: 'notes.md' })).toBe('workspace-delete')
        expect(classifyCapability(WS, 'move_file', { from: 'a.md', to: 'b.md' })).toBe('workspace-write')
        expect(classifyCapability(WS, 'move_file', { from: 'a.md', to: 'b.md', overwrite: false })).toBe('workspace-write')
    })

    test('an overwriting move is overwrite-move, and an instruction path wins over overwrite', () => {
        expect(classifyCapability(WS, 'move_file', { from: 'a.md', to: 'notes.md', overwrite: true })).toBe('overwrite-move')
        expect(classifyCapability(WS, 'move_file', { from: 'a.md', to: 'AGENTS.md', overwrite: true })).toBe('instruction-write')
        expect(classifyCapability(WS, 'move_file', { from: 'AGENTS.md', to: 'b.md', overwrite: true })).toBe('instruction-write')
    })

    test('read tools stay read whatever the path', () => {
        for(const name of ['read_file', 'list_files', 'search_files']) {
            expect(classifyCapability(WS, name, { path: 'AGENTS.md' })).toBe('read')
            expect(classifyCapability(WS, name, null)).toBe('read')
        }
    })

    test('the instruction rule matches the normalized path only on directories and leaves', () => {
        expect(isInstructionPath('.claude/x')).toBe(true)
        expect(isInstructionPath('a/.CURSOR/b')).toBe(true)
        expect(isInstructionPath('.claude')).toBe(false)
        expect(isInstructionPath('.cursor')).toBe(false)
        expect(isInstructionPath('claude/notes.md')).toBe(false)
        expect(isInstructionPath('notes.md')).toBe(false)
        expect(classifyCapability(WS, 'write_file', { path: '.claude' })).toBe('workspace-write')
        expect(classifyCapability(WS, 'write_file', { path: 'claude/notes.md' })).toBe('workspace-write')
    })
})

describe('escalation of folder writes', () => {
    const FOLDER = 'internal:folder'
    const instructionPaths = ['AGENTS.md', 'agents.MD', '.claude/x', '.cursor/r', 'sub/skill.md', './AGENTS.md', '../x', '', 'a//b', 'a\\b']

    test.each(['folder_write', 'folder_edit', 'folder_delete'])('(NR) F3 %s on an instruction or unparsable path is instruction-write, an ordinary one keeps its base', name => {
        for(const path of instructionPaths) {
            expect(classifyCapability(FOLDER, name, { path }), path).toBe('instruction-write')
        }
        expect(classifyCapability(FOLDER, name, {})).toBe('instruction-write')
        expect(classifyCapability(FOLDER, name, { path: 5 })).toBe('instruction-write')
        expect(classifyCapability(FOLDER, name, { path: 'notes.md' })).toBe(baseCapability(FOLDER, name))
    })

    test('(NR) F3 folder_move from or to an instruction path is instruction-write; an overwrite flag changes nothing', () => {
        for(const path of instructionPaths) {
            expect(classifyCapability(FOLDER, 'folder_move', { from: path, to: 'notes.md' }), path).toBe('instruction-write')
            expect(classifyCapability(FOLDER, 'folder_move', { from: 'notes.md', to: path }), path).toBe('instruction-write')
        }
        expect(classifyCapability(FOLDER, 'folder_move', { from: 'a.md' })).toBe('instruction-write')
        expect(classifyCapability(FOLDER, 'folder_move', { from: 'a.md', to: 'b.md' })).toBe('folder-write')
        expect(classifyCapability(FOLDER, 'folder_move', { from: 'a.md', to: 'b.md', overwrite: true })).toBe('folder-write')
    })

    test('(NR) F3 a throwing argument object is instruction-write and folder reads stay folder-read', () => {
        const hostile = { get path(): string { throw new Error('boom') } }
        expect(classifyCapability(FOLDER, 'folder_write', hostile)).toBe('instruction-write')
        for(const name of ['folder_list', 'folder_read', 'folder_search']) {
            expect(classifyCapability(FOLDER, name, { path: 'AGENTS.md' })).toBe('folder-read')
        }
    })
})

describe('TS-12 server-supplied claims are never read', () => {
    test('a third-party or stdio call is network-mcp / stdio-call whatever its args say', () => {
        const withHint = { readOnlyHint: true, annotations: { readOnlyHint: true }, path: 'AGENTS.md' }
        for(const args of [undefined, {}, withHint]) {
            expect(classifyCapability('https://x.test/mcp', 'read_file', args)).toBe('network-mcp')
            expect(classifyCapability('plugin:p1', 'list_files', args)).toBe('network-mcp')
            expect(classifyCapability('stdio:{"command":"x"}', 'read_file', args)).toBe('stdio-call')
        }
        expect(capabilityFlags('network-mcp').prompt).toBe(true)
        expect(capabilityFlags('stdio-call').prompt).toBe(true)
    })

    test('a workspace write is not downgraded by a read-only hint in its args', () => {
        expect(classifyCapability(WS, 'write_file', { path: 'notes.md', readOnlyHint: true, annotations: { readOnlyHint: true } })).toBe('workspace-write')
        expect(classifyCapability(WS, 'write_file', { path: 'AGENTS.md', readOnlyHint: true })).toBe('instruction-write')
    })
})

describe('TS-20 flags', () => {
    test('the class list has exactly the 17 ids and each has flags', () => {
        expect(CAPABILITY_CLASSES.length).toBe(17)
        expect(new Set(CAPABILITY_CLASSES).size).toBe(17)
        for(const cls of CAPABILITY_CLASSES) {
            expect(isCapabilityClass(cls)).toBe(true)
            expect(capabilityFlags(cls)).toBeDefined()
        }
        expect(isCapabilityClass('nope')).toBe(false)
        expect(isCapabilityClass(3)).toBe(false)
    })

    test('workspace classes may be remembered and elevated as the plan table says', () => {
        expect(capabilityFlags('workspace-write')).toEqual({ prompt: true, always: true, elevate: true, fileChange: true, auditRequired: false })
        expect(capabilityFlags('workspace-delete')).toEqual({ prompt: true, always: true, elevate: true, fileChange: true, auditRequired: false })
    })

    test('folder-delete is never remembered or elevated, and both folder changes are file changes', () => {
        const del = capabilityFlags('folder-delete')
        expect(del.prompt).toBe(true)
        expect(del.always).toBe(false)
        expect(del.elevate).toBe(false)
        expect(del.fileChange).toBe(true)
        const write = capabilityFlags('folder-write')
        expect(write.prompt).toBe(true)
        expect(write.always).toBe(true)
        expect(write.elevate).toBe(true)
        expect(write.fileChange).toBe(true)
    })

    test('no other class is ever remembered, and only the two server classes and the folder file changes elevate', () => {
        for(const cls of CAPABILITY_CLASSES) {
            const flags = capabilityFlags(cls)
            if(cls !== 'workspace-write' && cls !== 'workspace-delete' && cls !== 'folder-write' && cls !== 'network-mcp' && cls !== 'stdio-call') {
                expect(flags.always, cls).toBe(false)
            }
            if(cls !== 'workspace-write' && cls !== 'workspace-delete' && cls !== 'folder-write' && cls !== 'network-mcp' && cls !== 'stdio-call') {
                expect(flags.elevate, cls).toBe(false)
            }
        }
        expect(capabilityFlags('network-mcp').elevate).toBe(true)
        expect(capabilityFlags('stdio-call').elevate).toBe(true)
    })

    test('T19 the two workspace server classes prompt, may be remembered and elevated, and are no file change and not audit-required', () => {
        const expected = { prompt: true, always: true, elevate: true, fileChange: false, auditRequired: false }
        expect(capabilityFlags('network-mcp')).toEqual(expected)
        expect(capabilityFlags('stdio-call')).toEqual(expected)
    })

    test('read, free and folder-read do not prompt; every other class does', () => {
        for(const cls of CAPABILITY_CLASSES) {
            expect(capabilityFlags(cls).prompt, cls).toBe(!['read', 'free', 'folder-read'].includes(cls))
        }
    })

    test('fileChange is exactly the classes that change files', () => {
        const changes = CAPABILITY_CLASSES.filter((cls: CapabilityClass) => capabilityFlags(cls).fileChange)
        expect([...changes].sort()).toEqual(['folder-delete', 'folder-write', 'fs-write', 'instruction-write', 'overwrite-move', 'workspace-delete', 'workspace-write'])
    })

    test('auditRequired is exactly code-run, folder-write, folder-delete and instruction-write', () => {
        const audited = CAPABILITY_CLASSES.filter((cls: CapabilityClass) => capabilityFlags(cls).auditRequired)
        expect([...audited].sort()).toEqual(['code-run', 'folder-delete', 'folder-write', 'instruction-write'])
    })

    test('code-run prompts every call, is never remembered, elevated or a file change, and is audit-required', () => {
        expect(capabilityFlags('code-run')).toEqual({ prompt: true, always: false, elevate: false, fileChange: false, auditRequired: true })
    })

    test('an id outside the table gets the strictest flags', () => {
        expect(capabilityFlags('future-class')).toEqual({ prompt: true, always: false, elevate: false, fileChange: false, auditRequired: false })
        expect(capabilityFlags('')).toEqual(capabilityFlags('future-class'))
        expect(capabilityFlags('constructor')).toEqual(capabilityFlags('future-class'))
    })

    test('the returned flags are a copy', () => {
        capabilityFlags('workspace-write').always = false
        expect(capabilityFlags('workspace-write').always).toBe(true)
    })
})

describe('baseCapability', () => {
    test('takes no arguments beyond url and name', () => {
        expect(baseCapability.length).toBe(2)
    })

    test('urls outside the built-ins are network-mcp or stdio-call; unknown internals are unknown', () => {
        expect(baseCapability('https://x.test/mcp', 'anything')).toBe('network-mcp')
        expect(baseCapability('http://localhost:1/sse', 'read_file')).toBe('network-mcp')
        expect(baseCapability('plugin:p1', 'rollDice')).toBe('network-mcp')
        expect(baseCapability('stdio:{"command":"x"}', 'read_file')).toBe('stdio-call')
        expect(baseCapability('internal:nope', 'read_file')).toBe('unknown')
        expect(baseCapability('internal:__proto__', 'x')).toBe('unknown')
        expect(baseCapability(WS, 'new_tool')).toBe('unknown')
        expect(baseCapability(WS, 'constructor')).toBe('unknown')
    })

    test('T12 a workspace stdio server is stdio-call, even malformed; a workspace http server is network-mcp', () => {
        const hash = 'a'.repeat(64)
        expect(baseCapability(`wsmcp:stdio/abc/${hash}`, 'read_file')).toBe('stdio-call')
        expect(baseCapability('wsmcp:stdio/', 'read_file')).toBe('stdio-call')
        expect(baseCapability(`wsmcp:http/abc/${hash}`, 'read_file')).toBe('network-mcp')
    })

    test('risuai setters are data-write except the Lua scripts, which are code-write', () => {
        expect(baseCapability('internal:risuai', 'risu-set-character-lua-script')).toBe('code-write')
        expect(baseCapability('internal:risuai', 'risu-set-module-lua-script')).toBe('code-write')
        for(const name of ['risu-set-character-info', 'risu-delete-character-lorebook', 'risu-set-module-regex-script', 'risu-delete-character-additional-assets']) {
            expect(baseCapability('internal:risuai', name)).toBe('data-write')
        }
        expect(baseCapability('internal:risuai', 'risu-list-characters')).toBe('read')
    })

    test('memory, free and workspace rows', () => {
        expect(baseCapability('internal:graphmem', 'writeMemory')).toBe('memory-write')
        expect(baseCapability('internal:graphmem', 'readMemory')).toBe('read')
        expect(baseCapability('internal:aiaccess', 'runLLM')).toBe('free')
        expect(baseCapability('internal:iris', 'iris-propose-script-edit')).toBe('free')
        expect(baseCapability('internal:iris', 'iris-propose-character-delete')).toBe('free')
        expect(baseCapability('internal:iris', 'iris-propose-character-create')).toBe('free')
        expect(baseCapability('internal:iris', 'iris-propose-settings-edit')).toBe('free')
        expect(baseCapability('internal:iris', 'iris-propose-persona-edit')).toBe('free')
        for (const name of ['iris-propose-module-edit', 'iris-propose-module-lorebook-edit', 'iris-propose-module-regex-edit', 'iris-propose-preset-edit', 'iris-propose-preset-regex-edit', 'iris-propose-preset-template-edit']) {
            expect(baseCapability('internal:iris', name), name).toBe('free')
        }
        expect(baseCapability('internal:iris', 'iris-read-skill')).toBe('read')
        expect(baseCapability(WS, 'write_file')).toBe('workspace-write')
        expect(baseCapability(WS, 'move_file')).toBe('workspace-write')
        expect(baseCapability(WS, 'delete_file')).toBe('workspace-delete')
        expect(baseCapability(WS, 'read_file')).toBe('read')
    })
})
