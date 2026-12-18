import { expect } from 'vitest'
import { advertisedToolKey, type ToolLoopState } from '../../request/toolLoop'

type ScopedRequest = {
    tools?: ReadonlyArray<{ name: string, mcpURL: string }>
    toolLoop?: ToolLoopState
    useStreaming?: boolean
}

/**
 * I1 (D2-0): every captured main request offers exactly the tools its loop's `advertised` set holds, in order, and
 * streams only when it offers none. A request without a tool loop (the compaction summary) is skipped. It reads the
 * loop after the run, so it holds only while nothing replaces the scope between requests.
 */
export function expectScopedRequests(calls: ReadonlyArray<ReadonlyArray<unknown>>): void {
    for (const call of calls) {
        const arg = call[0]
        if (typeof arg !== 'object' || arg === null || !('toolLoop' in arg) || arg.toolLoop === undefined) {
            continue
        }
        const sent = arg as ScopedRequest
        const tools = sent.tools ?? []
        expect([...(sent.toolLoop?.advertised ?? [])]).toEqual(tools.map((tool) => advertisedToolKey(tool.name, tool.mcpURL)))
        expect(sent.useStreaming).toBe(tools.length === 0)
    }
}
