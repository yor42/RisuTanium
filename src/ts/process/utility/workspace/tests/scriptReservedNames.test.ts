import { describe, expect, test, vi } from 'vitest'

const state = vi.hoisted(() => ({ db: {} as { utilityWorkspaces?: unknown } }))
vi.mock('../../../../stores.svelte', () => ({ DBState: state }))

import { CHECKLIST_TOOL } from '../../../mcp/checklistclient'
import { DELEGATE_TOOL } from '../../../mcp/delegateclient'
import { FOLDER_READ_TOOLS, FOLDER_WRITE_TOOLS } from '../../../mcp/folderclient'
import { READ_SKILL_TOOL, WORKSPACE_TOOLS } from '../../../mcp/workspaceclient'
import { BUILT_IN_TOOL_NAMES } from '../scriptRecords'

// The reader module cannot import the tool lists (they pull the language tables and the folder backend into the config
// module), so it keeps its own set of the built-in names; this test pins it to the real lists.

describe('the built-in tool names a script may not take', () => {
    test('the set equals the names of the workspace tools, the skill reader, the folder tools, the checklist tool and the sub-task tool', () => {
        const real = [...WORKSPACE_TOOLS, READ_SKILL_TOOL, ...FOLDER_READ_TOOLS, ...FOLDER_WRITE_TOOLS].map(tool => tool.name)
        expect(real).toHaveLength(15)
        // The checklist and sub-task tools live in their own clients; their names are reserved too.
        expect([...BUILT_IN_TOOL_NAMES].sort()).toEqual([...real, 'update_checklist', 'delegate_task'].sort())
    })

    test('T15 the name of the checklist tool itself is reserved', () => {
        expect(CHECKLIST_TOOL.name).toBe('update_checklist')
        expect(BUILT_IN_TOOL_NAMES.has(CHECKLIST_TOOL.name)).toBe(true)
    })

    test('A-T13 the name of the sub-task tool itself is reserved', () => {
        expect(DELEGATE_TOOL.name).toBe('delegate_task')
        expect(BUILT_IN_TOOL_NAMES.has(DELEGATE_TOOL.name)).toBe(true)
    })
})
