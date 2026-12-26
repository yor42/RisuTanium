import type { PresetRequestRest } from '../../mcp/delegateSink'
import type { UnattendedException } from '../../request/toolLoop'
import type { LoopRun, RunLoop } from './scheduledRun'
import { clipToolName, schedRunId, TOOL_ROWS_MAX, type ToolExceptionRow, type ToolsReport } from './schedTools'

/**
 * The tool loop of a Node scheduled run: what `loopFor` answers for an item marked `tools` whose arm holds the tool authority.
 * It holds no static platform import (the runner page loads it, and every page module it needs is loaded when a run starts).
 *
 * The loop is an unattended one: nothing it does asks the person, and each refusal takes the item's policy once and is counted
 * here (`report`). The tool set is the shared run-scope assembly without a workspace (pure and delegation tools for the models
 * the attended run offers them to, never the Custom API endpoint or a typed custom model, and with the files authority the bound assistant folder's read and write tools, never `folder_delete`). The authority is read fresh for
 * every call through the claim port, so a revoked arm refuses the next call. The tools of the servers picked for the run come
 * from the run's `services`, opened before the scope is assembled. The day's remaining tokens end the run between
 * rounds through `budget`, and `dispatchGate` counts every call handed to its client so a run that dispatched one is never retried.
 * A run that may use files and got no folder reports it, unless the server says the assistant's switch is off.
 */

type UsageProgress = NonNullable<PresetRequestRest['usageProgress']>

/** The loop of one run, or null when the arm holds no tool authority (the run is then tool-free). */
export async function unattendedLoopFor(run: LoopRun): Promise<RunLoop | null> {
    const auth = await run.readAuth()
    if (auth === null || !auth.tools) {
        return null
    }
    const [{ newToolLoop, TOOL_LOOP_MAX_CONSECUTIVE_ERRORS }, { applyTurnScope, buildTurnScope }, { assembleRunScope, resolveRunScopeFolders }, { bindAuditRunId }, { registerDelegateSink }, { FOLDER_WRITE_TOOLS }, { pureToolsAllowed }] = await Promise.all([
        import('../../request/toolLoop'),
        import('../turnScope'),
        import('../runScope'),
        import('../../mcp/toolAudit'),
        import('../../mcp/delegateSink'),
        import('../../mcp/folderclient'),
        import('../pureToolsGate'),
    ])
    const folders = await resolveRunScopeFolders({ workspaceId: null, assistantId: run.assistantId, files: auth.files, signal: run.signal })
    const assistantFolder = folders.assistantFolder
    const serviceTools = run.services === undefined ? [] : await run.services.open(run.readAuth)
    const scope = buildTurnScope({
        ...assembleRunScope({
            mode: run.mode, workspaceId: null, toolFree: false, folder: null, assistantFolder, pureAllowed: pureToolsAllowed(run.copy.model, true), checklistAllowed: false,
            subTasks: true, canRemind: false, appData: false, propose: false, services: serviceTools,
        }),
        folderDelete: false,
    })
    const runId = schedRunId(run.id, run.slot, run.slotAt)
    const loop = newToolLoop(run.signal)
    loop.maxConsecutiveErrors = TOOL_LOOP_MAX_CONSECUTIVE_ERRORS
    loop.conversation = { key: `${run.mode}:${run.conversationId}`, mode: run.mode }
    applyTurnScope(loop, scope)
    bindAuditRunId(loop, runId)
    // Set only for a run that may hold a call or repeat one; any other loop has neither and refuses as its policy says.
    if (run.approve !== undefined) {
        loop.approve = run.approve
    }
    if (run.authorityCeiling !== undefined) {
        loop.authorityCeiling = run.authorityCeiling
    }

    let dispatched = 0
    let mainReported = 0
    let childReported = 0
    let childDone = 0
    const rows = new Map<string, ToolExceptionRow>()
    let overflow = 0

    loop.unattended = {
        policy: run.policy,
        services: run.services,
        snapshot: async () => {
            const read = await run.readAuth()
            return read === null ? { ok: false } : { ok: true, tools: read.tools, files: read.files, services: read.services }
        },
        onException: (row: UnattendedException) => {
            const tool = clipToolName(row.tool)
            const key = JSON.stringify([tool, row.cap, row.outcome, row.reason])
            const have = rows.get(key)
            if (have !== undefined) {
                have.n += 1
            } else if (rows.size < TOOL_ROWS_MAX) {
                rows.set(key, { tool, cap: row.cap, outcome: row.outcome, reason: row.reason, n: 1 })
            } else {
                overflow += 1
            }
        },
    }
    if (folders.assistantState !== null && assistantFolder === null) {
        const { readBoundWorkspaceIds } = await import('../../mcp/folder/folderBackendNode')
        const on = await readBoundWorkspaceIds()
        if (on === null || on.some((id) => id === run.assistantId)) {
            loop.unattended.onException({ tool: 'folder', cap: null, outcome: run.policy === 'skip' ? 'skipped' : 'denied', reason: 'folder-missing' })
        }
    }
    loop.budget = async () => {
        if (run.signal.aborted) {
            return 'stop'
        }
        if (run.tokensLeft !== null && mainReported + childDone + childReported >= run.tokensLeft) {
            run.end('day-tokens')
            return 'stop'
        }
        return 'go'
    }
    loop.dispatchGate = () => {
        if (run.signal.aborted) {
            return 'stop'
        }
        dispatched += 1
        return 'go'
    }
    registerDelegateSink(loop, {
        mode: run.mode,
        request: run.request,
        instructions: run.copy.instructions,
        persona: run.copy.persona,
        maxTokens: run.copy.maxTokens,
        temperature: run.copy.temperature,
        usage: (entry) => {
            run.usage(entry)
            childReported = 0
            if (entry.reported !== null) {
                childDone += entry.reported.input + entry.reported.output + entry.reported.cacheRead + entry.reported.cacheWrite
            }
        },
        progress: (reported) => {
            childReported = reported
        },
    })

    const writes = new Set(FOLDER_WRITE_TOOLS.map((tool) => tool.name))
    const undo = assistantFolder !== null && scope.tools.some((tool) => tool.mcpURL === 'internal:folder' && tool.name !== 'folder_delete' && writes.has(tool.name))
        ? { ws: assistantFolder.workspaceId, run: runId }
        : null
    const usageProgress: UsageProgress = (soFar) => {
        mainReported = soFar.input + soFar.output + soFar.cacheRead + soFar.cacheWrite
    }
    const report = (): ToolsReport => ({ ran: dispatched, policy: run.policy, rows: [...rows.values()].map((row) => ({ ...row })), overflow, undo })
    return { state: loop, executedTool: () => dispatched > 0, tools: scope.tools, report, usageProgress }
}
