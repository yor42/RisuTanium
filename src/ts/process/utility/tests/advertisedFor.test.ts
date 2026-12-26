/**
 * `advertisedFor` is the one place a Utility or Hybrid run decides which tools it offers and which calls the gate lets
 * through (#1265 S2a, TS-21): a run without a workspace is offered no workspace, folder or file-system tool and holds an
 * empty advertised set, except for the pure built-in tools when the caller asks for them.
 */
import { describe, expect, test, vi } from 'vitest'

vi.mock('../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))

import { WORKSPACE_TOOLS } from '../../mcp/workspaceclient'
import { FOLDER_READ_TOOLS, FOLDER_WRITE_TOOLS } from '../../mcp/folderclient'
import { advertisedToolKey } from '../../request/toolLoop'
import { PURE_TOOLS } from '../../mcp/pureclient'
import { advertisedFor, WORKSPACE_URL } from '../advertisedFor'

describe('advertisedFor', () => {
    test.each(['utility', 'hybrid'] as const)('%s without a workspace offers no tool and advertises nothing', (mode) => {
        const { tools, advertised } = advertisedFor({ mode, workspace: null })

        expect(tools).toEqual([])
        expect(advertised.size).toBe(0)
    })

    test.each(['utility', 'hybrid'] as const)('%s with a workspace offers exactly the workspace tools, advertised under the workspace client', (mode) => {
        const { tools, advertised } = advertisedFor({ mode, workspace: { id: 'w1' } })

        expect(tools).toEqual(WORKSPACE_TOOLS.map(tool => ({ ...tool, mcpURL: WORKSPACE_URL })))
        expect([...advertised].sort()).toEqual(WORKSPACE_TOOLS.map(tool => advertisedToolKey(tool.name, 'internal:workspace')).sort())
        expect(tools.every(tool => tool.mcpURL === 'internal:workspace')).toBe(true)
    })

    const SKILL = { label: 's', src: 'user', id: 'u1', name: 's', description: 'd' } as const

    test('a workspace with an enabled library skill also offers read_skill, and only it', () => {
        const { tools, advertised } = advertisedFor({ mode: 'utility', workspace: { id: 'w1' }, skills: [SKILL] })

        expect(tools.map(tool => tool.name)).toEqual([...WORKSPACE_TOOLS.map(tool => tool.name), 'read_skill'])
        expect(tools.every(tool => tool.mcpURL === 'internal:workspace')).toBe(true)
        expect([...advertised].sort()).toEqual([...WORKSPACE_TOOLS.map(tool => tool.name), 'read_skill'].map(name => advertisedToolKey(name, 'internal:workspace')).sort())
    })

    test('an empty skill list offers no read_skill', () => {
        const { tools } = advertisedFor({ mode: 'utility', workspace: { id: 'w1' }, skills: [] })

        expect(tools.map(tool => tool.name)).toEqual(WORKSPACE_TOOLS.map(tool => tool.name))
    })

    test('no workspace offers nothing whatever the skills say', () => {
        const { tools, advertised } = advertisedFor({ mode: 'utility', workspace: null, skills: [SKILL] })

        expect(tools).toEqual([])
        expect(advertised.size).toBe(0)
    })

    test.each(['utility', 'hybrid'] as const)('%s without a workspace and with pure offers exactly the four pure tools, advertised under the pure client', (mode) => {
        const { tools, advertised } = advertisedFor({ mode, workspace: null, pure: true })

        expect(tools).toEqual(PURE_TOOLS.map(tool => ({ ...tool, mcpURL: 'internal:pure' })))
        expect(tools.map(tool => tool.name)).toEqual(['current_time', 'calculate', 'roll_dice', 'convert_units'])
        expect([...advertised].sort()).toEqual(PURE_TOOLS.map(tool => advertisedToolKey(tool.name, 'internal:pure')).sort())
    })

    test.each([undefined, false] as const)('guard: pure %s without a workspace offers nothing', (pure) => {
        const { tools, advertised } = advertisedFor({ mode: 'hybrid', workspace: null, pure })

        expect(tools).toEqual([])
        expect(advertised.size).toBe(0)
    })

    test('pure does not add the pure tools or change the set of a workspace run', () => {
        const plain = advertisedFor({ mode: 'utility', workspace: { id: 'w1' } })
        const withFlag = advertisedFor({ mode: 'utility', workspace: { id: 'w1' }, pure: true })

        expect(withFlag.tools).toEqual(plain.tools)
        expect([...withFlag.advertised]).toEqual([...plain.advertised])
        expect(withFlag.tools.some(tool => tool.mcpURL === 'internal:pure')).toBe(false)
    })

    const SERVER_URL = `wsmcp:http/srv-1/${'a'.repeat(64)}`
    const SERVER_TOOL = { name: 'lookup', description: 'd', inputSchema: { type: 'object' }, mcpURL: SERVER_URL }

    test.each(['utility', 'hybrid'] as const)('T11 %s with a workspace appends the server tools after the workspace tools, keyed by their own URL', (mode) => {
        const { tools, advertised } = advertisedFor({ mode, workspace: { id: 'w1' }, servers: [SERVER_TOOL] })

        expect(tools.map(tool => tool.name)).toEqual([...WORKSPACE_TOOLS.map(tool => tool.name), 'lookup'])
        expect(tools[tools.length - 1].mcpURL).toBe(SERVER_URL)
        expect(advertised.has(advertisedToolKey('lookup', SERVER_URL))).toBe(true)
        expect(advertised.has(advertisedToolKey('lookup', 'internal:workspace'))).toBe(false)
        expect(advertised.size).toBe(WORKSPACE_TOOLS.length + 1)
    })

    test('T11 without a workspace the server tools are not offered and nothing is advertised', () => {
        const { tools, advertised } = advertisedFor({ mode: 'utility', workspace: null, servers: [SERVER_TOOL] })

        expect(tools).toEqual([])
        expect(advertised.size).toBe(0)
    })

    const FOLDER = { workspaceId: 'w1', canon: 'C:\\work\\root' }
    const FOLDER_ALL = [...FOLDER_READ_TOOLS, ...FOLDER_WRITE_TOOLS]
    const FOLDER_KEYS = FOLDER_ALL.map(tool => advertisedToolKey(tool.name, 'internal:folder'))

    const NODE_FOLDER = { workspaceId: 'assistant:0b6f4f3e-1c1d-4f6e-9d51-3c8d2f6a7b10', canon: 'node-workspace:0b6f4f3e-1c1d-4f6e-9d51-3c8d2f6a7b10', policyWorkspaceId: null }

    test.each([
        ['an Android folder', { mode: 'utility' as const, workspace: { id: 'w1' }, folder: { workspaceId: 'w1', canon: 'saf:' + 'ab'.repeat(16) } }],
        ['a desktop folder', { mode: 'utility' as const, workspace: { id: 'w1' }, folder: FOLDER }],
        ['a Node server folder', { mode: 'utility' as const, workspace: null, assistantFolder: NODE_FOLDER }],
    ])('(RR) T16 no folder tool text names where %s is', (_label, input) => {
        const folderTools = advertisedFor(input).tools.filter(tool => tool.mcpURL === 'internal:folder')

        expect(folderTools).toHaveLength(7)
        expect(folderTools.filter(tool => /computer|device|phone|server|\bPC\b/i.test(tool.description)).map(tool => tool.name)).toEqual([])
    })

    test('F31 a utility run with its own folder is offered the read tools then the write tools under the folder client, before the server tools', () => {
        const { tools, advertised } = advertisedFor({ mode: 'utility', workspace: { id: 'w1' }, folder: FOLDER, servers: [SERVER_TOOL] })

        expect(tools.map(tool => tool.name)).toEqual([...WORKSPACE_TOOLS.map(tool => tool.name), ...FOLDER_ALL.map(tool => tool.name), 'lookup'])
        expect(tools.filter(tool => tool.mcpURL === 'internal:folder').map(tool => tool.name)).toEqual(['folder_list', 'folder_read', 'folder_search', 'folder_write', 'folder_edit', 'folder_move', 'folder_delete'])
        for (const key of FOLDER_KEYS) {
            expect(advertised.has(key)).toBe(true)
        }
        expect(advertised.size).toBe(WORKSPACE_TOOLS.length + FOLDER_ALL.length + 1)
    })

    test('F31 a hybrid run with its own folder is offered the same folder tools in the same order as a utility run', () => {
        const hybrid = advertisedFor({ mode: 'hybrid', workspace: { id: 'w1' }, folder: FOLDER })
        const utility = advertisedFor({ mode: 'utility', workspace: { id: 'w1' }, folder: FOLDER })

        expect(hybrid.tools).toEqual(utility.tools)
        expect(hybrid.tools.filter(tool => tool.mcpURL === 'internal:folder').map(tool => tool.name)).toEqual(['folder_list', 'folder_read', 'folder_search', 'folder_write', 'folder_edit', 'folder_move', 'folder_delete'])
        expect(FOLDER_KEYS.every(key => hybrid.advertised.has(key))).toBe(true)
    })

    test.each(['utility', 'hybrid'] as const)('T-S3-P1 %s: a saf folder is offered the read and the write tools', (mode) => {
        const saf = { workspaceId: 'w1', canon: `saf:${'ab'.repeat(16)}` }
        const { tools, advertised } = advertisedFor({ mode, workspace: { id: 'w1' }, folder: saf, servers: [SERVER_TOOL] })

        expect(tools.filter(tool => tool.mcpURL === 'internal:folder').map(tool => tool.name)).toEqual(FOLDER_ALL.map(tool => tool.name))
        for (const tool of FOLDER_WRITE_TOOLS) {
            expect(advertised.has(advertisedToolKey(tool.name, 'internal:folder'))).toBe(true)
        }
        expect(advertised.size).toBe(WORKSPACE_TOOLS.length + FOLDER_ALL.length + 1)
    })

    test.each(['C:\\work\\root', '/home/u/work', 'safe:thing', 'SAF:abc'])('T-S2g2 the desktop canon %s still gets read and write tools', (canon) => {
        const { tools } = advertisedFor({ mode: 'utility', workspace: { id: 'w1' }, folder: { workspaceId: 'w1', canon } })

        expect(tools.filter(tool => tool.mcpURL === 'internal:folder').map(tool => tool.name)).toEqual(FOLDER_ALL.map(tool => tool.name))
    })

    test.each(['utility', 'hybrid'] as const)('F31 %s: a folder of another workspace, no folder and a null folder offer none', (mode) => {
        for (const folder of [{ workspaceId: 'w2', canon: 'C:\\x' }, null, undefined]) {
            const { tools } = advertisedFor({ mode, workspace: { id: 'w1' }, folder })

            expect(tools.filter(tool => tool.mcpURL !== 'internal:workspace')).toEqual([])
        }
    })

    test('F31 a hybrid run with no workspace is offered nothing even with a folder', () => {
        const { tools, advertised } = advertisedFor({ mode: 'hybrid', workspace: null, folder: FOLDER })

        expect(tools).toEqual([])
        expect(advertised.size).toBe(0)
    })

    test('no workspace offers no folder tool even with a folder', () => {
        const { tools, advertised } = advertisedFor({ mode: 'utility', workspace: null, folder: FOLDER })

        expect(tools).toEqual([])
        expect(advertised.size).toBe(0)
    })

    const SCRIPT_TOOL = { name: 'add_two', description: 'd', inputSchema: { type: 'object' }, mcpURL: 'internal:script' }

    test('a run with no scripts offers exactly the tools of a build without scripts, in the same order', () => {
        const withFolder = advertisedFor({ mode: 'utility', workspace: { id: 'w1' }, folder: FOLDER, servers: [SERVER_TOOL] })
        const hybrid = advertisedFor({ mode: 'hybrid', workspace: { id: 'w1' }, servers: [SERVER_TOOL] })

        expect(withFolder.tools.map(tool => `${tool.mcpURL}#${tool.name}`)).toEqual([
            ...['list_files', 'read_file', 'search_files', 'write_file', 'edit_file', 'delete_file', 'move_file'].map(name => `internal:workspace#${name}`),
            ...['folder_list', 'folder_read', 'folder_search', 'folder_write', 'folder_edit', 'folder_move', 'folder_delete'].map(name => `internal:folder#${name}`),
            `${SERVER_URL}#lookup`,
        ])
        expect(hybrid.tools.map(tool => `${tool.mcpURL}#${tool.name}`)).toEqual([
            ...['list_files', 'read_file', 'search_files', 'write_file', 'edit_file', 'delete_file', 'move_file'].map(name => `internal:workspace#${name}`),
            `${SERVER_URL}#lookup`,
        ])
        expect(advertisedFor({ mode: 'utility', workspace: { id: 'w1' }, scripts: [] }).tools).toEqual(advertisedFor({ mode: 'utility', workspace: { id: 'w1' } }).tools)
    })

    test.each(['utility', 'hybrid'] as const)('%s with a workspace appends the scripts after the workspace and folder tools and before the server tools, keyed by the script client', (mode) => {
        const { tools, advertised } = advertisedFor({ mode, workspace: { id: 'w1' }, folder: FOLDER, scripts: [SCRIPT_TOOL], servers: [SERVER_TOOL] })

        const names = tools.map(tool => tool.name)
        expect(names.slice(-2)).toEqual(['add_two', 'lookup'])
        expect(names.indexOf('add_two')).toBe(names.length - 2)
        expect(advertised.has(advertisedToolKey('add_two', 'internal:script'))).toBe(true)
        expect(advertised.has(advertisedToolKey('add_two', 'internal:workspace'))).toBe(false)
    })

    const CHECKLIST_KEY = advertisedToolKey('update_checklist', 'internal:checklist')

    test.each(['utility', 'hybrid'] as const)('T1 %s without a workspace offers the checklist after the four pure tools, advertised under its own client', (mode) => {
        const { tools, advertised } = advertisedFor({ mode, workspace: null, pure: true, checklist: true })

        expect(tools.map(tool => `${tool.mcpURL}#${tool.name}`)).toEqual([
            ...['current_time', 'calculate', 'roll_dice', 'convert_units'].map(name => `internal:pure#${name}`), 'internal:checklist#update_checklist',
        ])
        expect(advertised.has(CHECKLIST_KEY)).toBe(true)
        expect(advertised.size).toBe(5)
    })

    test('T2 a workspace run offers the checklist after the workspace and folder tools and before scripts and servers', () => {
        const { tools, advertised } = advertisedFor({ mode: 'utility', workspace: { id: 'w1' }, folder: FOLDER, scripts: [SCRIPT_TOOL], servers: [SERVER_TOOL], checklist: true })

        const names = tools.map(tool => tool.name)
        expect(names.slice(-3)).toEqual(['update_checklist', 'add_two', 'lookup'])
        expect(names.indexOf('update_checklist')).toBe(WORKSPACE_TOOLS.length + FOLDER_ALL.length)
        expect(advertised.has(CHECKLIST_KEY)).toBe(true)
    })

    test.each([undefined, false] as const)('T2 guard: checklist %s offers no checklist tool in either kind of run', (checklist) => {
        expect(advertisedFor({ mode: 'utility', workspace: null, pure: true, checklist }).advertised.has(CHECKLIST_KEY)).toBe(false)
        expect(advertisedFor({ mode: 'hybrid', workspace: { id: 'w1' }, checklist }).advertised.has(CHECKLIST_KEY)).toBe(false)
    })

    test('the checklist flag alone, without pure, offers only the checklist tool', () => {
        expect(advertisedFor({ mode: 'utility', workspace: null, checklist: true }).tools.map(tool => tool.name)).toEqual(['update_checklist'])
    })

    const REMIND_KEY = advertisedToolKey('propose_reminder', 'internal:remind')

    test.each(['utility', 'hybrid'] as const)('R-T12 %s without a workspace offers the reminder tool after the pure tools and the checklist, under its own client', (mode) => {
        const { tools, advertised } = advertisedFor({ mode, workspace: null, pure: true, checklist: true, remind: true })

        expect(tools.map(tool => `${tool.mcpURL}#${tool.name}`)).toEqual([
            ...['current_time', 'calculate', 'roll_dice', 'convert_units'].map(name => `internal:pure#${name}`), 'internal:checklist#update_checklist', 'internal:remind#propose_reminder',
        ])
        expect(advertised.has(REMIND_KEY)).toBe(true)
    })

    test.each([undefined, false] as const)('R-T12 guard: remind %s offers no reminder tool in any kind of run (MR23)', (remind) => {
        expect(advertisedFor({ mode: 'utility', workspace: null, pure: true, checklist: true, remind }).advertised.has(REMIND_KEY)).toBe(false)
        expect(advertisedFor({ mode: 'hybrid', workspace: { id: 'w1' }, remind }).advertised.has(REMIND_KEY)).toBe(false)
    })

    test('R-T12 a run with a workspace is never offered the reminder tool, whatever the flag says (MR23)', () => {
        for (const mode of ['utility', 'hybrid'] as const) {
            const { tools, advertised } = advertisedFor({ mode, workspace: { id: 'w1' }, folder: FOLDER, scripts: [SCRIPT_TOOL], servers: [SERVER_TOOL], pure: true, checklist: true, remind: true })
            expect(advertised.has(REMIND_KEY)).toBe(false)
            expect(tools.some(tool => tool.name === 'propose_reminder')).toBe(false)
        }
    })

    test('R-T12 a read-only request is never offered the reminder tool, whatever the flag says (MR23)', () => {
        const { tools, advertised } = advertisedFor({ mode: 'utility', workspace: null, pure: true, checklist: true, remind: true, readOnly: true })
        expect(advertised.has(REMIND_KEY)).toBe(false)
        expect(tools.map(tool => tool.name)).toEqual(['current_time', 'calculate', 'roll_dice', 'convert_units'])
    })

    test('no workspace offers no script', () => {
        const { tools, advertised } = advertisedFor({ mode: 'utility', workspace: null, scripts: [SCRIPT_TOOL] })

        expect(tools).toEqual([])
        expect(advertised.size).toBe(0)
    })
})

describe('the read-only and delegate flags', () => {
    const pureNames = PURE_TOOLS.map(tool => tool.name)

    test.each(['utility', 'hybrid'] as const)('A-T2 %s: a read-only request is offered the four pure tools and nothing else', (mode) => {
        const { tools, advertised } = advertisedFor({ mode, workspace: null, pure: true, checklist: true, delegate: true, readOnly: true })

        expect(tools.map(tool => tool.name)).toEqual(pureNames)
        expect(tools.every(tool => tool.mcpURL === 'internal:pure')).toBe(true)
        expect([...advertised].sort()).toEqual(pureNames.map(name => advertisedToolKey(name, 'internal:pure')).sort())
    })

    test('a read-only request with a workspace, or without the pure flag, is offered nothing', () => {
        expect(advertisedFor({ mode: 'utility', workspace: { id: 'w1' }, pure: true, checklist: true, delegate: true, readOnly: true }).tools).toEqual([])
        expect(advertisedFor({ mode: 'utility', workspace: null, checklist: true, delegate: true, readOnly: true }).tools).toEqual([])
    })

    test.each(['utility', 'hybrid'] as const)('A-T14 %s: delegate_task follows the pure tools and the checklist, and only with the pure flag and no workspace', (mode) => {
        const on = advertisedFor({ mode, workspace: null, pure: true, checklist: true, delegate: true })
        expect(on.tools.map(tool => tool.name)).toEqual([...pureNames, 'update_checklist', 'delegate_task'])
        expect(on.tools.at(-1)?.mcpURL).toBe('internal:delegate')
        expect(on.advertised.has(advertisedToolKey('delegate_task', 'internal:delegate'))).toBe(true)

        expect(advertisedFor({ mode, workspace: null, pure: true, checklist: true }).tools.map(tool => tool.name)).not.toContain('delegate_task')
    })

    test('A-T14 / MA21 delegate_task is never offered with the pure tools off, or with a workspace', () => {
        expect(advertisedFor({ mode: 'utility', workspace: null, pure: false, checklist: true, delegate: true }).tools.map(tool => tool.name)).toEqual(['update_checklist'])
        expect(advertisedFor({ mode: 'utility', workspace: null, delegate: true }).tools).toEqual([])
        expect(advertisedFor({ mode: 'utility', workspace: { id: 'w1' }, pure: true, delegate: true }).tools.map(tool => tool.name)).not.toContain('delegate_task')
    })
})
