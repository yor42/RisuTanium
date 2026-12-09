import { describe, expect, test, vi } from 'vitest'

const state = vi.hoisted(() => ({ db: {} as { utilityWorkspaces?: unknown } }))
vi.mock('../../../../stores.svelte', () => ({ DBState: state }))

import { FOLDER_READ_TOOLS, FOLDER_WRITE_TOOLS } from '../../../mcp/folderclient'
import { READ_SKILL_TOOL, WORKSPACE_TOOLS } from '../../../mcp/workspaceclient'
import { BUILT_IN_TOOL_NAMES } from '../scriptRecords'

// The reader module cannot import the tool lists (they pull the language tables and the folder backend into the config
// module), so it keeps its own set of the built-in names; this test pins it to the real lists.

describe('the built-in tool names a script may not take', () => {
    test('the set equals the names of the workspace tools, the skill reader and the folder tools', () => {
        const real = [...WORKSPACE_TOOLS, READ_SKILL_TOOL, ...FOLDER_READ_TOOLS, ...FOLDER_WRITE_TOOLS].map(tool => tool.name)
        expect(real).toHaveLength(15)
        expect([...BUILT_IN_TOOL_NAMES].sort()).toEqual([...real].sort())
    })
})
