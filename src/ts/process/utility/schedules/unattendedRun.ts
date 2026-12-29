import type { JsonObject } from '../../../storage/blockFrame'
import type { PresetRequestRest } from '../../mcp/delegateSink'
import type { AdvertisedTool } from '../advertisedFor'
import type { ChecklistItem } from '../conversations/checklist'
import type { Step } from '../conversations/conversationModel'
import type { ToolLoopState, UnattendedException, UnattendedRun, UnattendedServices } from '../../request/toolLoop'
import type { PauseCards } from './pausedCall'
import type { RunRow } from './runContinuation'
import type { OpenRunFolders, RunFolders } from './runFolderGrants'
import type { LoopRun, RunLoop } from './scheduledRun'
import type { ScheduleArmAuth } from './scheduleState'
import { clipToolName, pageReplyId, schedRunId, TOOL_ROWS_MAX, type ToolExceptionRow, type ToolsReport } from './schedTools'

/**
 * The tool loop of a scheduled run, on the server's runner page and in the desktop app: what `loopFor` answers for an item marked `tools` whose arm holds the tool authority.
 * It holds no static platform import (the runner page loads it, and every page module it needs is loaded when a run starts).
 *
 * The loop is an unattended one: nothing it does asks the person, and each refusal takes the item's policy once and is counted
 * here (`report`). The tool set is the shared run-scope assembly without a workspace (pure and delegation tools for the models
 * the attended run offers them to, never the Custom API endpoint or a typed custom model, and with the files authority the bound assistant folder's read and write tools, with `folder_delete` only while the arm's delete switch is on). The authority is read fresh for
 * every call through the claim port, so a revoked arm refuses the next call. The tools of the servers picked for the run come
 * from the run's `services`, opened before the scope is assembled. The day's remaining tokens end the run between
 * rounds through `budget`, and `dispatchGate` counts every call handed to its client so a run that dispatched one is never retried.
 * A run that may use files and got no folder reports it, unless the server says the assistant's switch is off.
 *
 * In the desktop app the files authority stands for the assistant's permanently allowed folders instead (`openFolders`, which only
 * that page passes). They are open until the loop's `close`, which the runner calls on every end.
 *
 * `steps` collects every call's step as a chat stores it, the first `STEPS_MAX` kept and the rest counted; of a
 * sub-task's own calls the folder calls are among them and the pure ones stay with the sub-task.
 *
 * An arm with `appData` adds the app-data reads and the suggestion tools, for an assistant that reads app data. In the desktop
 * app every part has them: suggestions are stored in the reply turn (`cards`) and applied after it is saved (`runCardApply`),
 * and a run that stops to ask keeps them in the waiting call (`pausedCards`), so a later part starts from them. On the server
 * only a first part has them: they are posted as a record of their own after the reply, and a page applies them
 * (`cardsIntake`); a run that stops to ask loses them.
 *
 * A first part may also replace the checklist of its conversation. The list waits in the loop (`checklist`). In the desktop app
 * the runner stores it with the reply; on the server it is posted as a record of its own after the reply, and the reply's step
 * says refused until a page stores it. A run that ends any other way, or stops to ask, drops it, and its step then says refused.
 *
 * A run that may hold a call (`approve`) or that goes on (`earlier`) also records what it did: its folder changes that ran and
 * its calls to picked servers, readable through `rows`, and it refuses a change its earlier parts forbid.
 */

const CHECKLIST_TOOL_NAME = 'update_checklist'

type UsageProgress = NonNullable<PresetRequestRest['usageProgress']>

/** `LoopRun` for a part of a run that goes on: what its earlier parts did and suggested. */
export type ContinuedLoopRun = LoopRun & { earlier?: readonly RunRow[], earlierCards?: PauseCards }

/** `RunLoop` with the record of a run that may hold a call or goes on: the earlier rows and this part's, calls grouped. */
export type RecordingRunLoop = RunLoop & {
    rows?: () => RunRow[]
    /**
     * The suggestions of every part so far, to keep with a question or a landing, or undefined when there are none. It holds
     * nothing for an apply. Only a loop of the desktop app has it.
     */
    pausedCards?: () => PauseCards | undefined
    /** Lets go of what the loop holds open. Safe to call more than once. */
    close?: () => void
}

/** What a recording run adds to the unattended seam, the services it must call through and the rows so far. */
type Recorder = {
    seams: Pick<UnattendedRun, 'already' | 'onDone'>
    services: UnattendedServices | undefined
    rows: () => RunRow[]
}

async function recordRun(run: ContinuedLoopRun): Promise<Recorder> {
    const [{ argsHashOf, groupRows, repeatedChange }, { parseWorkspaceServerUrl }, { DBState }] = await Promise.all([
        import('./runContinuation'),
        import('../../mcp/workspaceServerUrl'),
        import('../../../stores.svelte'),
    ])
    // The rows the part started with; only they are compared with, never the rows this part adds.
    const earlier = groupRows(run.earlier ?? [])
    const current: RunRow[] = []
    // What was judged, per arguments object, as it read then.
    const judged = new WeakMap<object, { op: string, rels: readonly string[], hash: string | null }>()

    const serverName = (url: string): string => {
        const id = parseWorkspaceServerUrl(url)?.id
        const library: unknown = DBState.db.utilityMcpServers
        const record = Array.isArray(library)
            ? (library as unknown[]).find((entry) => typeof entry === 'object' && entry !== null && (entry as { id?: unknown }).id === id)
            : undefined
        const name = (record as { name?: unknown } | undefined)?.name
        return typeof name === 'string' && name !== '' ? clipToolName(name) : 'outside server'
    }

    const inner = run.services
    const services: UnattendedServices | undefined = inner === undefined ? undefined : {
        ready: (url) => inner.ready(url),
        call: async (url, name, args) => {
            const note = (): void => {
                current.push({ tool: clipToolName(name), server: serverName(url), outcome: 'called' })
            }
            let answer: Awaited<ReturnType<UnattendedServices['call']>>
            try {
                answer = await inner.call(url, name, args)
            } catch (error) {
                // Whether it was sent is unknown, so it counts as sent.
                note()
                throw error
            }
            if (answer.notSent !== true) {
                note()
            }
            return answer
        },
    }

    return {
        services,
        rows: () => groupRows([...earlier, ...current]),
        seams: {
            already: (name, change) => {
                const hash = argsHashOf(change.args)
                if (typeof change.args === 'object' && change.args !== null) {
                    judged.set(change.args, { op: change.op, rels: change.rels, hash })
                }
                return repeatedChange(name, change.rels, hash, earlier)
            },
            onDone: (name, url, args, outcome) => {
                if (url !== 'internal:folder' || outcome !== 'ran' || typeof args !== 'object' || args === null) {
                    return
                }
                const change = judged.get(args)
                if (change === undefined) {
                    return
                }
                const [path, to] = change.rels
                current.push({
                    tool: name, path, outcome: 'ran',
                    ...(to === undefined ? {} : { to }),
                    ...(change.hash === null ? {} : { args: change.hash }),
                    ...(change.op === 'create' ? { made: true as const } : {}),
                })
            },
        },
    }
}

/**
 * What a run that may read app data needs, loaded before its loop is built: null when its conversation is unbound or its
 * assistant does not read app data. `register` makes the loop an app-data run and, when `suggests`, gives it a suggestion
 * sink that starts from the earlier parts' cards; the answer is the loop's `cards` and, in the desktop app (`!serverFolder`),
 * `pausedCards`, or undefined without a sink.
 */
async function loadAppData(run: ContinuedLoopRun, suggests: boolean, serverFolder: boolean) {
    const [{ readsAppDataFor }, { findAssistant }, { registerAppDataRun, stillAllowed }, { raiseException }, { unattendedText, unattendedSchema }, sink, proposals, cardModel, limits, { readUtilityLimits }, runCards, { DBState }, { turnBudget }, { PAUSE_CARDS_BYTES }] = await Promise.all([
        import('../utilityConversation.svelte'),
        import('../assistants/assistantModel'),
        import('../../mcp/appdata/appDataRun'),
        import('../../mcp/unattended'),
        import('../../../iris/irisUnattendedText'),
        import('../../../iris/irisCardSink'),
        import('../../../iris/irisProposalSink'),
        import('../conversations/irisCards'),
        import('../../../iris/irisLimits'),
        import('../conversations/conversationLimits'),
        import('./runCardApply'),
        import('../../../stores.svelte'),
        import('../conversations/conversationModel'),
        import('./pausedCall'),
    ])
    const assistantId = run.assistantId
    const readsEpoch = assistantId === null ? null : findAssistant(assistantId)?.readsEpoch ?? null
    if (assistantId === null || readsEpoch === null || !readsAppDataFor(assistantId)) {
        return null
    }
    const runId = schedRunId(run.id, run.slot, run.slotAt)
    return {
        register: (loop: ToolLoopState): { cards: () => JsonObject, pausedCards?: () => PauseCards | undefined } | undefined => {
            registerAppDataRun(loop, {
                // Nothing is open for a run nobody watches, and the run id matches no conversation-long permission of the page.
                target: null,
                grantKey: { conversationId: runId, assistantId, readsEpoch },
                allowed: () => readsAppDataFor(assistantId) && findAssistant(assistantId)?.readsEpoch === readsEpoch,
                onRefused: (tool) => { if (loop.unattended !== undefined) { raiseException(loop.unattended, tool, null, 'refused') } },
            })
            if (!suggests) {
                return undefined
            }
            const db = DBState.db
            const userLimit = readUtilityLimits(db).turnBytes
            // The cards of a run that can wait must fit the waiting call: the sink takes half of this limit.
            const turnBytesLimit = !serverFolder && (run.approve !== undefined || run.earlier !== undefined)
                ? Math.min(turnBudget(userLimit), 2 * (PAUSE_CARDS_BYTES - 4096))
                : userLimit
            // Only this reply's suggestions count: older cards left over would otherwise stop the schedule for good.
            const held = sink.createIrisCardSink({
                limit: limits.readIrisCardLimit(db),
                storedPending: 0,
                toolLimits: { delete: limits.readIrisPendingDeleteLimit(db), create: limits.readIrisPendingCreateLimit(db) },
                turnBytesLimit,
                ...(run.earlierCards === undefined ? {} : { earlier: cardModel.draftsOfMember(run.earlierCards.member) }),
                signal: run.signal,
                allowed: () => stillAllowed(loop),
            })
            proposals.registerIrisProposalSink(loop, held.sink)
            const cards = (): JsonObject => {
                const items = held.items()
                if (items.length === 0) {
                    return {}
                }
                runCards.holdRunCards(runId, { conversationId: run.conversationId, turnId: pageReplyId(run.id, run.slot, run.slotAt), assistantId, readsEpoch, readAuth: run.readAuth })
                return { [cardModel.IRIS_CARDS_KEY]: cardModel.irisCardsMember(items, held.full()) }
            }
            const pausedCards = (): PauseCards | undefined => {
                const items = held.items()
                // The epoch of the first suggestions stays: a later one must not permit cards made before a change.
                return items.length === 0 ? undefined : { readsEpoch: run.earlierCards?.readsEpoch ?? readsEpoch, member: cardModel.irisCardsMember(items, held.full()) }
            }
            return { cards, ...(serverFolder ? {} : { pausedCards }) }
        },
        /** The advertised tools with the sentences that expect a person to answer replaced. */
        definitions: (tools: AdvertisedTool[]): AdvertisedTool[] => tools.map((tool) => tool.mcpURL === 'internal:iris' || tool.mcpURL === 'internal:appdata'
            ? { ...tool, description: unattendedText(tool.description), inputSchema: unattendedSchema(tool.inputSchema) }
            : tool),
    }
}

/**
 * The loop of one run, or null when the arm holds no tool authority (the run is then tool-free). With `openFolders` the files
 * authority opens the assistant's own folders and the server folder is never looked up; without it no folder of the PC is reached.
 */
export async function unattendedLoopFor(run: ContinuedLoopRun, openFolders?: OpenRunFolders): Promise<RecordingRunLoop | null> {
    const auth = await run.readAuth()
    if (auth === null || !auth.tools) {
        return null
    }
    const held = openFolders !== undefined && auth.files && run.assistantId !== null ? await openFolders(run.assistantId) : null
    try {
        return await buildLoop(run, auth, held, openFolders === undefined)
    } catch (error) {
        held?.close()
        throw error
    }
}

async function buildLoop(run: ContinuedLoopRun, auth: ScheduleArmAuth, held: RunFolders | null, serverFolder: boolean): Promise<RecordingRunLoop> {
    const [{ newToolLoop, TOOL_LOOP_MAX_CONSECUTIVE_ERRORS }, { applyTurnScope, buildTurnScope }, { assembleRunScope, resolveRunScopeFolders }, { bindAuditRunId }, { registerDelegateSink }, { FOLDER_WRITE_TOOLS }, { pureToolsAllowed }, { storedStep }, { STEPS_MAX }, { readToolRounds }, { DBState }, { getSavedConversation }, { readChecklist }, { registerChecklistSink }] = await Promise.all([
        import('../../request/toolLoop'),
        import('../turnScope'),
        import('../runScope'),
        import('../../mcp/toolAudit'),
        import('../../mcp/delegateSink'),
        import('../../mcp/folderclient'),
        import('../pureToolsGate'),
        import('../conversations/conversationStore'),
        import('../conversations/conversationModel'),
        import('../toolRounds'),
        import('../../../stores.svelte'),
        import('../conversations/conversationStore'),
        import('../conversations/checklist'),
        import('../../mcp/checklistSink'),
    ])
    const folders = await resolveRunScopeFolders({ workspaceId: null, assistantId: run.assistantId, files: auth.files && serverFolder, signal: run.signal })
    const assistantFolder = folders.assistantFolder
    const serviceTools = run.services === undefined ? [] : await run.services.open(run.readAuth)
    const wantsAppData = auth.appData === true
    // A part that goes on keeps its suggestions in the waiting call and its landing, which only the desktop app has.
    const suggests = run.earlier === undefined || !serverFolder
    const appData = wantsAppData ? await loadAppData(run, suggests, serverFolder) : null
    const pureAllowed = pureToolsAllowed(run.copy.model, true)
    const conversation = getSavedConversation(run.conversationId)
    // A part that goes on lands through a stored record, which has no place for a list.
    const changesChecklist = pureAllowed && run.earlier === undefined
        && conversation !== undefined && readChecklist(conversation.record.checklist).unreadable !== true
    const scope = buildTurnScope({
        ...assembleRunScope({
            mode: run.mode, workspaceId: null, toolFree: false, folder: null, assistantFolder, pureAllowed, checklistAllowed: changesChecklist,
            subTasks: true, canRemind: false, appData: appData !== null, propose: appData !== null && suggests, services: serviceTools, grants: held?.grants ?? null,
        }),
        folderDelete: auth.files && auth.deletes === true,
    })
    const runId = schedRunId(run.id, run.slot, run.slotAt)
    const loop = newToolLoop(run.signal)
    loop.maxRounds = readToolRounds(DBState.db)
    loop.maxConsecutiveErrors = TOOL_LOOP_MAX_CONSECUTIVE_ERRORS
    loop.conversation = { key: `${run.mode}:${run.conversationId}`, mode: run.mode, assistantId: run.assistantId }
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
    const refusedAs = run.policy === 'skip' ? 'skipped' : 'denied'
    const stepRows: Step[] = []
    let stepsOmitted = 0
    loop.onStep = (step) => {
        if (stepRows.length < STEPS_MAX) {
            stepRows.push(storedStep(step))
        } else {
            stepsOmitted += 1
        }
        // Access that ended during the run refuses the call without a reason of the gate's own set, so it is reported here.
        if (held !== null && step.outcome === 'refused' && step.reason === 'folder-changed') {
            loop.unattended?.onException({ tool: step.name, cap: null, outcome: refusedAs, reason: 'folder-access' })
        }
    }

    const record = run.approve !== undefined || run.earlier !== undefined ? await recordRun(run) : null

    loop.unattended = {
        policy: run.policy,
        services: record === null ? run.services : record.services,
        ...record?.seams,
        snapshot: async () => {
            const read = await run.readAuth()
            return read === null ? { ok: false } : { ok: true, tools: read.tools, files: read.files, services: read.services, ...(wantsAppData && read.appData === true ? { appData: true as const } : {}), ...(read.deletes === true ? { deletes: true as const } : {}), ...(changesChecklist ? { checklist: true as const } : {}) }
        },
        onException: (row: UnattendedException) => {
            const tool = clipToolName(row.tool)
            // On the PC a call without a folder named one the run does not hold.
            const reason = held !== null && row.reason === 'workspace-off' ? 'folder-access' : row.reason
            const key = JSON.stringify([tool, row.cap, row.outcome, reason])
            const have = rows.get(key)
            if (have !== undefined) {
                have.n += 1
            } else if (rows.size < TOOL_ROWS_MAX) {
                rows.set(key, { tool, cap: row.cap, outcome: row.outcome, reason, n: 1 })
            } else {
                overflow += 1
            }
        },
    }
    // Registered in the step the tools are advertised in, so no call meets one without the other.
    const suggested = appData?.register(loop)
    let checklist: ChecklistItem[] | null = null
    if (changesChecklist) {
        registerChecklistSink(loop, (items) => {
            checklist = items
            return 'ok'
        })
    }
    if (wantsAppData && appData === null) {
        loop.unattended.onException({ tool: 'app_read', cap: null, outcome: refusedAs, reason: 'refused' })
    }
    if (held !== null && held.lacking !== null) {
        loop.unattended.onException({ tool: 'folder', cap: null, outcome: refusedAs, reason: held.lacking === 'none' ? 'folder-access' : 'folder-missing' })
    }
    if (folders.assistantState !== null && assistantFolder === null) {
        const { readBoundWorkspaceIds } = await import('../../mcp/folder/folderBackendNode')
        const on = await readBoundWorkspaceIds()
        if (on === null || on.some((id) => id === run.assistantId)) {
            loop.unattended.onException({ tool: 'folder', cap: null, outcome: refusedAs, reason: 'folder-missing' })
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
    const steps = (checklistTaken = false) => ({
        rows: stepRows.map((row) => row.name === CHECKLIST_TOOL_NAME && row.outcome === 'ran' && checklist !== null && !checklistTaken ? { ...row, outcome: 'refused' } : row),
        omitted: stepsOmitted,
    })
    const checklistChange = {
        items: () => checklist,
        kept: () => { loop.unattended?.onException({ tool: CHECKLIST_TOOL_NAME, cap: 'free', outcome: refusedAs, reason: 'checklist-changed' }) },
    }
    const tools = appData === null ? scope.tools : appData.definitions(scope.tools)
    return { state: loop, executedTool: () => dispatched > 0, tools, report, steps, usageProgress, ...suggested, ...(changesChecklist ? { checklist: checklistChange } : {}), ...(record === null ? {} : { rows: record.rows }), ...(held === null ? {} : { close: held.close }) }
}
