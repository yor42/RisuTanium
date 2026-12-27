import { expect } from 'vitest'
import { LLMFormat } from '../../../model/types'
import { DBState } from '../../../stores.svelte'
import { advertisedToolKey, type ToolLoopState } from '../../request/toolLoop'

type ScopedRequest = {
    tools?: ReadonlyArray<{ name: string, mcpURL: string }>
    toolLoop?: ToolLoopState
    useStreaming?: boolean
    staticModel?: string
    connectionPin?: unknown
}

/** The models of these suites whose reply streams with tools: OpenAI's, Anthropic's and Google's own, each on its own service. */
const TOOL_STREAMING_MODELS: ReadonlySet<string> = new Set(['gpt4o', 'claude-3-5-sonnet-latest', 'gemini-2.5-flash'])

/**
 * I1 (D2-0): every captured main request offers exactly the tools its loop's `advertised` set holds, in order, and
 * streams only when it offers none, its model is an unpinned one of the models that stream with tools, or it goes to the
 * Custom API in OpenAI format, pinned or not. A request without a tool loop (the compaction summary) is skipped. It reads
 * the loop after the run, so it holds only while nothing replaces the scope between requests.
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
        const listed = sent.connectionPin === undefined && TOOL_STREAMING_MODELS.has(sent.staticModel ?? '')
        const format = (sent.connectionPin as { proxyFormat?: number } | undefined)?.proxyFormat ?? DBState.db.customAPIFormat
        const custom = sent.staticModel === 'reverse_proxy' && format === LLMFormat.OpenAICompatible
        expect(sent.useStreaming).toBe(tools.length === 0 || listed || custom)
    }
}
