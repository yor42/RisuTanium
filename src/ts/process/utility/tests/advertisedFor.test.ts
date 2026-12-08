/**
 * `advertisedFor` is the one place a Utility or Hybrid run decides which tools it offers and which calls the gate lets
 * through (#1265 S2a, TS-21): a run without a workspace is offered no workspace, folder or file-system tool and holds an
 * empty advertised set.
 */
import { describe, expect, test, vi } from 'vitest'

vi.mock('../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))

import { WORKSPACE_TOOLS } from '../../mcp/workspaceclient'
import { advertisedToolKey } from '../../request/toolLoop'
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

    test('no tool of another file client is ever offered', () => {
        const { tools } = advertisedFor({ mode: 'utility', workspace: { id: 'w1' }, folder: { workspaceId: 'w1', canon: 'C:\\work\\root' } })

        expect(tools.filter(tool => tool.mcpURL !== 'internal:workspace')).toEqual([])
    })
})
