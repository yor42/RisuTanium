import { describe, expect, test, vi } from 'vitest'
vi.mock('../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))

import { advertisedFor, FOLDER_URL } from '../advertisedFor'
import { advertisedToolKey, type ToolLoopFolder, type ToolLoopGrants } from '../../request/toolLoop'

const folder: ToolLoopFolder = { workspaceId: 'assistant:0b6f4f3e-1c1d-4f6e-9d51-3c8d2f6a7b10', canon: 'node-workspace:0b6f4f3e-1c1d-4f6e-9d51-3c8d2f6a7b10', policyWorkspaceId: null }
const names = (input: Parameters<typeof advertisedFor>[0]) => advertisedFor(input).tools.map((tool) => tool.name)
const grants: ToolLoopGrants = { entries: [{ alias: 'g1', grant: 'g', handle: 'h', label: 'L', rights: ['read'] }] } as unknown as ToolLoopGrants

describe('W2-T3 the assistant folder tools', () => {
    test('(RR) a run without a workspace is offered the folder read and write tools from the assistant folder', () => {
        const tools = advertisedFor({ mode: 'utility', workspace: null, assistantFolder: folder })
        expect(tools.tools.map((tool) => tool.name)).toEqual(expect.arrayContaining(['folder_list', 'folder_read', 'folder_write', 'folder_delete']))
        expect(tools.tools.every((tool) => tool.mcpURL === FOLDER_URL)).toBe(true)
        expect(tools.advertised.has(advertisedToolKey('folder_write', FOLDER_URL))).toBe(true)
    })

    test('(CG) without an assistant folder the set is what it was', () => {
        expect(names({ mode: 'utility', workspace: null, pure: true, checklist: true })).not.toContain('folder_write')
    })

    test('(RR) the folder tools join the set and no other tool is dropped or reordered', () => {
        const input = { mode: 'utility' as const, workspace: null, pure: true, checklist: true, remind: true, delegate: true, appData: true }
        const all = names({ ...input, assistantFolder: folder })
        const without = names(input)
        expect(all.filter((name) => !name.startsWith('folder_'))).toEqual(without)
        expect(all).toContain('folder_write')
        // The folder tools sit after the pure tools, before the checklist.
        expect(all.indexOf('folder_list')).toBeGreaterThan(all.indexOf(without[0]))
        expect(all.indexOf('folder_list')).toBeLessThan(all.indexOf(without[without.length - 1]))
    })

    test('(RR) the assistant folder holds the place of the grant tools: no grant variant and no repeated name beside it', () => {
        const grantOnly = advertisedFor({ mode: 'utility', workspace: null, grants }).tools
        expect(grantOnly.length).toBeGreaterThan(0)
        expect(grantOnly.every((tool) => 'folder' in (tool.inputSchema.properties as Record<string, unknown>))).toBe(true)
        const both = advertisedFor({ mode: 'utility', workspace: null, grants, assistantFolder: folder }).tools
        expect(both.some((tool) => 'folder' in (tool.inputSchema.properties as Record<string, unknown>))).toBe(false)
        expect(new Set(both.map((tool) => tool.name)).size).toBe(both.length)
        const workspaceBoth = advertisedFor({ mode: 'utility', workspace: { id: 'w1' }, folder: null, grants, assistantFolder: folder }).tools
        expect(workspaceBoth.some((tool) => 'folder' in (tool.inputSchema.properties as Record<string, unknown>))).toBe(false)
    })

    test('(RR) a read-only request is offered exactly what it is offered without the assistant folder', () => {
        for (const pure of [true, false]) {
            const input = { mode: 'utility' as const, workspace: null, pure, readOnly: true }
            expect(names({ ...input, assistantFolder: folder })).toEqual(names(input))
            expect(names({ ...input, workspace: { id: 'w1' }, assistantFolder: folder })).toEqual(names({ ...input, workspace: { id: 'w1' } }))
        }
    })

    test('(CG) a workspace folder of the run wins: the same tools once, never doubled', () => {
        const own: ToolLoopFolder = { workspaceId: 'w1', canon: 'C:\\work' }
        const list = names({ mode: 'utility', workspace: { id: 'w1' }, folder: own, assistantFolder: folder })
        expect(list.filter((name) => name === 'folder_write')).toHaveLength(1)
    })

    test('(CG) with the workspace folder and the assistant folder both present the set is the workspace-folder set, each name once', () => {
        const own: ToolLoopFolder = { workspaceId: 'w1', canon: 'C:\work' }
        const input = { mode: 'utility' as const, workspace: { id: 'w1' }, folder: own, pure: true, checklist: true }
        expect(advertisedFor({ ...input, assistantFolder: folder }).tools).toEqual(advertisedFor(input).tools)
        expect(advertisedFor({ ...input, assistantFolder: folder }).advertised).toEqual(advertisedFor(input).advertised)
    })

    test('(RR) a workspace run whose own folder is missing still gets the assistant folder tools', () => {
        expect(names({ mode: 'utility', workspace: { id: 'w1' }, folder: null, assistantFolder: folder })).toContain('folder_write')
    })
})
