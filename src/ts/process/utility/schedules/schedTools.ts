import { escapeBidiControls } from '../../mcp/bidiEscape'
import type { UnattendedPolicy, UnattendedReason } from '../../request/toolLoop'
import type { ExternalMember } from './schedExternal'
import { schedRecordKey } from './scheduleRecordKey'

/**
 * The pure parts of a scheduled run's tool report: the run id the journal and the audit log share with the page, the clipped
 * tool names, the record's `tools` member and the rule that keeps that member from costing a reply its delivery. It imports no
 * platform module, so the Node runner page and the attended page load it alike.
 */

/** The most distinct exception rows one run reports. */
export const TOOL_ROWS_MAX = 16
/** The longest a tool name is in a report, in code points. */
export const TOOL_NAME_MAX = 64
/** The most bytes the `tools` member may take in a record header. */
export const TOOLS_MEMBER_BYTES = 4096
/** The most bytes a record header line may take (the server's `headerBytes`). */
export const HEADER_LINE_BYTES = 32 * 1024

/** One refused call as the record's member reports it, aggregated by `(tool, cap, outcome, reason)`. */
export type ToolExceptionRow = {
    tool: string
    cap: string | null
    outcome: 'denied' | 'skipped'
    reason: UnattendedReason
    n: number
}

/** What the run reports of its tool calls: the calls dispatched, the exception rows, the rows past the limit and the Undo scope. */
export type ToolsReport = {
    ran: number
    policy: UnattendedPolicy
    rows: ToolExceptionRow[]
    /** Calls refused in rows the limit left out. */
    overflow: number
    undo: { ws: string, run: string } | null
}

/** The `tools` member of a reply or exception-report record. */
export type ToolsMember = {
    ran: number
    policy: UnattendedPolicy
    exceptions: ToolExceptionRow[]
    more?: number
    undo?: { ws: string, run: string }
    end?: 'day-tokens'
}

const SCHED_RUN_PREFIX = 'sched-'

/**
 * The journal and audit run id of a scheduled run: a pure function of the occurrence (never of the attempt, since a run that
 * dispatched a call is never retried), 42 characters, never the 6-hex id of an attended run. The page derives the same id from the
 * imported turn's `sched` and `at`.
 */
export function schedRunId(id: string, slot: string, slotAt: number): string {
    // Attempts count from 1, so attempt 0 never equals a record key.
    return `${SCHED_RUN_PREFIX}${schedRecordKey(id, slot, slotAt, 0)}`
}

/** Whether a journal run id names a scheduled run; an attended run's id and an Undo's never do. */
export function isSchedRunId(run: string): boolean {
    return run.startsWith(SCHED_RUN_PREFIX)
}

/**
 * The turn id of a reply the desktop app wrote for a tools run: the run id's own key, so the run is found again from the turn. No
 * imported reply has it, because their attempts count from 1.
 */
export function pageReplyId(id: string, slot: string, slotAt: number): string {
    return `${schedRecordKey(id, slot, slotAt, 0)}/a`
}

/**
 * The turn id of the message a desktop run that can pause appends, so the message is found again from the waiting call, after a
 * restart too.
 */
export function pageMessageId(id: string, slot: string, slotAt: number): string {
    return `${schedRecordKey(id, slot, slotAt, 0)}/u`
}

/** The run id a `pageReplyId` names; null for a turn id of another form. */
export function runOfPageReply(turnId: string): string | null {
    const key = /^([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\/a$/.exec(turnId)
    return key === null ? null : `${SCHED_RUN_PREFIX}${key[1]}`
}

/** A model-chosen tool name as a report shows it: bidi controls escaped, C0 controls dropped, at most `TOOL_NAME_MAX` code points. */
export function clipToolName(name: string): string {
    const plain = escapeBidiControls(name.replace(/[\u0000-\u001F]/g, ''))
    const points = Array.from(plain)
    return points.length <= TOOL_NAME_MAX ? plain : points.slice(0, TOOL_NAME_MAX).join('')
}

/** The member of a report: names clipped, at most `TOOL_ROWS_MAX` rows, the rest counted in `more`. */
export function toolsMember(report: ToolsReport, end?: 'day-tokens'): ToolsMember {
    const exceptions = report.rows.slice(0, TOOL_ROWS_MAX).map((row) => ({ ...row, tool: clipToolName(row.tool) }))
    let more = report.overflow
    for (const row of report.rows.slice(TOOL_ROWS_MAX)) {
        more += row.n
    }
    const member: ToolsMember = { ran: report.ran, policy: report.policy, exceptions }
    if (more > 0) {
        member.more = more
    }
    if (report.undo !== null) {
        member.undo = { ws: report.undo.ws, run: report.undo.run }
    }
    if (end !== undefined) {
        member.end = end
    }
    return member
}

/**
 * The report of two parts of one run: the calls added, equal exceptions in one row, the rows over the limit counted in `more`.
 * The policy, the Undo scope and the end are the later part's, else the earlier's.
 */
export function mergeToolsMembers(earlier: ToolsMember, later: ToolsMember): ToolsMember {
    const rows = new Map<string, ToolExceptionRow>()
    for (const row of [...earlier.exceptions, ...later.exceptions]) {
        const key = JSON.stringify([row.tool, row.cap, row.outcome, row.reason])
        const have = rows.get(key)
        if (have === undefined) {
            rows.set(key, { ...row })
        } else {
            have.n += row.n
        }
    }
    return toolsMember({
        ran: earlier.ran + later.ran,
        policy: later.policy,
        rows: [...rows.values()],
        overflow: (earlier.more ?? 0) + (later.more ?? 0),
        undo: later.undo ?? earlier.undo ?? null,
    }, later.end ?? earlier.end)
}

function byteLength(text: string): number {
    return new TextEncoder().encode(text).length
}

/**
 * A header line that fits whatever tool names the model chose: while the line passes the header limit or the member passes its
 * own, the last exception row moves into `more`; a member that does not fit even without rows is given up and the tool-free
 * header (`build(null)`) is sent, or null when `fallback` is false. Tools data never turns an acceptable reply into a refused one.
 */
export function fitHeader(build: (tools: ToolsMember | null) => string, tools: ToolsMember | null, fallback?: true): string
export function fitHeader(build: (tools: ToolsMember | null) => string, tools: ToolsMember | null, fallback: false): string | null
export function fitHeader(build: (tools: ToolsMember | null) => string, tools: ToolsMember | null, fallback = true): string | null {
    if (tools === null) {
        return fallback ? build(null) : null
    }
    const member: ToolsMember = { ...tools, exceptions: [...tools.exceptions] }
    for (;;) {
        const line = build(member)
        if (byteLength(line) <= HEADER_LINE_BYTES && byteLength(JSON.stringify(member)) <= TOOLS_MEMBER_BYTES) {
            return line
        }
        const dropped = member.exceptions.pop()
        if (dropped === undefined) {
            return fallback ? build(null) : null
        }
        member.more = (member.more ?? 0) + dropped.n
    }
}

/**
 * The tokens a record header names, undefined for none: `tool-outcomes` for a tool report, `external-transfer` for a record
 * that reports picked servers or holds a `services-off` exception, `paused-call` for the landing record of a waiting call, and
 * `paused-run` for one of a run that went on, so a page without that reader keeps the record.
 */
export function recordNeeds(tools: ToolsMember | null, external: boolean, pausedCall = false, pausedRun = false): string[] | undefined {
    const needs = tools === null ? [] : ['tool-outcomes']
    if (external || tools?.exceptions.some((row) => row.reason === 'services-off') === true) {
        needs.push('external-transfer')
    }
    if (pausedCall) {
        needs.push('paused-call')
    }
    if (pausedRun) {
        needs.push('paused-run')
    }
    return needs.length === 0 ? undefined : needs
}

/**
 * The header line of an `exception-report` record: the same blob as the reply the run never reached, plus the `tools` member
 * (empty when the run made no tool report) and the `external` member when servers were picked, no body. The one producer of
 * this record, so tests and the runner build the same bytes.
 */
export function exceptionReportHeader(
    blob: Record<string, unknown>, key: string, restoreGen: number, at: number, tools: ToolsMember, external?: ExternalMember,
): string {
    return JSON.stringify({
        v: 1, kind: 'exception-report', key, restoreGen, at, needs: recordNeeds(tools, external !== undefined), bodyBytes: 0,
        blob: external === undefined ? { ...blob, tools } : { ...blob, tools, external },
    })
}
