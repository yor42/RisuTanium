/**
 * Mock fidelity of the tool dispatch chain (#2321). A tool call reaches `selectedCharID` through the module-row read
 * (`dispatchToClient` -> `activityUrlsOf` -> `getModuleMcpEntries` -> `getModules` -> `getCurrentChat`
 * -> `getCurrentCharacter`). A `stores.svelte` mock without that export makes the call reject, and a tool loop turns the
 * rejection into an `error` step while the turn still ends `done`. SF-1 is the compatibility guard: the stores shape a
 * tool-step test needs runs the call to its result. SF-2 is a diagnostic: it pins the failure shape, so a test that
 * asserts only on the turn state is known to pass while the tool never ran.
 */
import { describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'

vi.mock('../toolApproval', () => ({ TOOL_SUMMARY_LIMIT: 800, askToolApproval: vi.fn(async () => 'once') }))

import type { ToolStep } from '../../request/toolLoop'

async function run(withSelectedCharID: boolean) {
    vi.resetModules()
    vi.doMock('../../../stores.svelte', () => ({
        DBState: { db: {} },
        selIdState: { selId: -1 },
        ...(withSelectedCharID ? { selectedCharID: writable(-1) } : {}),
    }))
    const { callMCPTool } = await import('../mcp')
    const { newToolLoop } = await import('../../request/toolLoop')
    const toolLoop = newToolLoop(null)
    const steps: ToolStep[] = []
    toolLoop.onStep = (step) => { steps.push(step) }
    const settled = await callMCPTool('calculate', { expression: '1+1' }, { mcpURL: 'internal:pure', toolLoop }).then(
        (value) => ({ value, error: undefined as Error | undefined }),
        (error: Error) => ({ value: undefined, error }),
    )
    return { settled, steps }
}

describe('stores mock fidelity of the tool dispatch chain', () => {
    test('SF-1 with selectedCharID on the stores mock, the call runs and reports a ran step', async () => {
        const { settled, steps } = await run(true)
        expect(settled.error).toBeUndefined()
        expect(JSON.stringify(settled.value)).toContain('2')
        expect(steps).toMatchObject([{ name: 'calculate', outcome: 'ran' }])
    })

    test('SF-2 without selectedCharID on the stores mock, the call rejects naming the export and reports an error step', async () => {
        const { settled, steps } = await run(false)
        expect(settled.error?.message).toContain('selectedCharID')
        expect(steps).toMatchObject([{ name: 'calculate', outcome: 'error' }])
    })
})
