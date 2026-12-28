// @vitest-environment happy-dom
/**
 * T3b-32 an unattended run's advertised set carries no `folder_delete`: `folderDelete: false` on the turn-scope input removes it
 * from the tools offered and from the set the gate holds the run to, and leaves every other tool and its order alone. Without
 * the flag the set is what it was.
 */
import { describe, expect, test, vi } from 'vitest'

vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
vi.mock('../nodeWorkspace/nodeWorkspace', () => ({ resolveNodeRunFolder: vi.fn() }))

import { advertisedFor, FOLDER_URL } from '../advertisedFor'
import { assembleRunScope } from '../runScope'
import { buildTurnScope } from '../turnScope'
import { advertisedToolKey, type ToolLoopFolder } from '../../request/toolLoop'

const asst: ToolLoopFolder = { workspaceId: 'assistant:0b6f4f3e-1c1d-4f6e-9d51-3c8d2f6a7b10', canon: 'node-workspace:0b6f4f3e-1c1d-4f6e-9d51-3c8d2f6a7b10', policyWorkspaceId: null }
const own: ToolLoopFolder = { workspaceId: 'w1', canon: 'C:\\work' }
const base = { mode: 'utility' as const, workspaceId: null, toolFree: false, folder: null, assistantFolder: asst, pureAllowed: true, checklistAllowed: false, subTasks: true, canRemind: false, appData: false, propose: false }

describe('T3b-32 folderDelete: false', () => {
    test('the scope a runner assembles has the folder read and write tools, pure and delegate, and no folder_delete', () => {
        const scope = buildTurnScope({ ...assembleRunScope(base), folderDelete: false })
        const names = scope.tools.map((tool) => tool.name)

        expect(names).not.toContain('folder_delete')
        expect(scope.advertised.has(advertisedToolKey('folder_delete', FOLDER_URL))).toBe(false)
        expect(names).toEqual(expect.arrayContaining(['folder_list', 'folder_read', 'folder_search', 'folder_write', 'folder_edit', 'folder_move', 'current_time', 'delegate_task']))
    })

    test('(CG) without the flag the same input still offers folder_delete, and with folderDelete true too', () => {
        expect(buildTurnScope(assembleRunScope(base)).tools.map((tool) => tool.name)).toContain('folder_delete')
        expect(buildTurnScope({ ...assembleRunScope(base), folderDelete: true }).tools.map((tool) => tool.name)).toContain('folder_delete')
    })

    test('the flag removes only folder_delete: every other tool and the order are as without it', () => {
        const withDelete = advertisedFor({ ...assembleRunScope(base) }).tools.map((tool) => tool.name)
        const without = advertisedFor({ ...assembleRunScope(base), folderDelete: false }).tools.map((tool) => tool.name)

        expect(without).toEqual(withDelete.filter((name) => name !== 'folder_delete'))
    })

    test('a workspace folder of the run loses it the same way', () => {
        const input = { mode: 'utility' as const, workspace: { id: 'w1' }, folder: own }
        expect(advertisedFor(input).tools.map((tool) => tool.name)).toContain('folder_delete')
        expect(advertisedFor({ ...input, folderDelete: false }).tools.map((tool) => tool.name)).not.toContain('folder_delete')
    })
})

describe('T22 the tools of picked servers', () => {
    const tool = (name: string, mcpURL: string) => ({ name, description: name, inputSchema: { type: 'object', properties: {} }, mcpURL })
    const http = `wsmcp:http/srv-1/${'a'.repeat(64)}`
    const services = [tool('web_tool', http), tool('program_tool', `wsmcp:stdio/srv-2/${'b'.repeat(64)}`), tool('module_tool', 'plugin:x'), tool('net_tool', 'https://example.invalid/mcp')]

    test('(RR T17) without a workspace the online and program ones are offered, last; module and network addresses are not', () => {
        const scope = buildTurnScope({ ...assembleRunScope({ ...base, services }), folderDelete: false })

        expect(scope.tools.slice(-2).map((entry) => entry.name)).toEqual(['web_tool', 'program_tool'])
        expect(scope.advertised.has(advertisedToolKey('web_tool', http))).toBe(true)
        expect(scope.advertised.has(advertisedToolKey('program_tool', `wsmcp:stdio/srv-2/${'b'.repeat(64)}`))).toBe(true)
        for (const name of ['module_tool', 'net_tool']) {
            expect(scope.tools.map((entry) => entry.name)).not.toContain(name)
        }
    })

    test('with a workspace none is offered', () => {
        const names = advertisedFor({ mode: 'utility', workspace: { id: 'w1' }, folder: own, services }).tools.map((entry) => entry.name)

        expect(names).not.toContain('web_tool')
    })

    test('a read-only request is offered none', () => {
        const names = advertisedFor({ mode: 'utility', workspace: null, pure: true, readOnly: true, services }).tools.map((entry) => entry.name)

        expect(names).not.toContain('web_tool')
    })
})
