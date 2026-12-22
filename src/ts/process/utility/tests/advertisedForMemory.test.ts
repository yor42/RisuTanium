import { describe, expect, test, vi } from 'vitest'

vi.mock('../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))

import { WORKSPACE_TOOLS } from '../../mcp/workspaceclient'
import type { ToolLoopFolder } from '../../request/toolLoop'
import { advertisedFor, FOLDER_URL, WORKSPACE_URL, type AdvertisedTool } from '../advertisedFor'

/**
 * GUARD (passes before and after): the run that carries assistant memory is a workspace-free Hybrid run, so whatever else a
 * caller passes, it is offered only the pure and checklist tools and never a workspace, folder, script or server tool.
 */
describe('a workspace-free Hybrid run offers no workspace-bound tool', () => {
    const folder: ToolLoopFolder = { workspaceId: 'w1', canon: 'C:\\work\\root' }
    const script: AdvertisedTool = { ...WORKSPACE_TOOLS[0], name: 'my_script', mcpURL: 'script:w1' }
    const server: AdvertisedTool = { ...WORKSPACE_TOOLS[0], name: 'remote_tool', mcpURL: 'https://server.invalid/mcp' }

    test('with a folder, scripts and servers passed, no workspace tool, folder tool, script or server tool is advertised', () => {
        const offered = advertisedFor({ mode: 'hybrid', workspace: null, folder, scripts: [script], servers: [server], skills: [], pure: true, checklist: true })

        expect(offered.tools.some((tool) => tool.mcpURL === WORKSPACE_URL)).toBe(false)
        expect(offered.tools.some((tool) => tool.mcpURL === FOLDER_URL)).toBe(false)
        expect(offered.tools.map((tool) => tool.name)).not.toContain('my_script')
        expect(offered.tools.map((tool) => tool.name)).not.toContain('remote_tool')
        expect(offered.tools.map((tool) => tool.name)).toEqual(['current_time', 'calculate', 'roll_dice', 'convert_units', 'update_checklist'])
        expect(offered.advertised.size).toBe(offered.tools.length)
    })

    test('positive control: the same inputs with a workspace do advertise them', () => {
        const offered = advertisedFor({ mode: 'hybrid', workspace: { id: 'w1' }, folder, scripts: [script], servers: [server], pure: true, checklist: true })

        expect(offered.tools.some((tool) => tool.mcpURL === WORKSPACE_URL)).toBe(true)
        expect(offered.tools.some((tool) => tool.mcpURL === FOLDER_URL)).toBe(true)
        expect(offered.tools.map((tool) => tool.name)).toContain('my_script')
        expect(offered.tools.map((tool) => tool.name)).toContain('remote_tool')
    })
})
