/**
 * The `external` member of a scheduled run's record: what went to the picked MCP servers. It holds names, counts, request
 * body bytes and a reason from a closed set, never an id, hash, address, header, argument or error text. It also holds the
 * rule that keeps that member from costing a reply its delivery, and the reader the attended page rebuilds it with. It imports
 * no platform module, so the Node runner page and the attended page load it alike.
 */
import { clipToolName, HEADER_LINE_BYTES, TOOL_ROWS_MAX, TOOLS_MEMBER_BYTES, type ToolsMember } from './schedTools'

/** Why a picked server was not used, or what ended its use. */
export const EXTERNAL_WHY = [
    'unreachable', 'timed-out', 'key-rejected', 'key-missing', 'sign-in', 'program', 'private-address', 'bad-address', 'server-error',
    'changed', 'removed', 'no-tools', 'turned-off', 'permission-unread', 'not-tried', 'not-needed', 'program-not-listed', 'program-stopped',
    'program-save-again', 'program-not-installed', 'program-limit',
] as const
export type ExternalWhy = (typeof EXTERNAL_WHY)[number]

export type ExternalToolRow = { name: string, calls: number, failed: number }

export type ExternalServerRow = {
    name: string
    calls: number
    failed: number
    /** UTF-8 bytes of the request bodies sent to the server. */
    bytes: number
    tools?: ExternalToolRow[]
    /** Tools that were called and have no row of their own; the server's totals include their calls. */
    moreTools?: number
    /** Tools the server listed that were not offered. */
    left?: number
    why?: ExternalWhy
}

export type ExternalMember = {
    v: 1
    servers: ExternalServerRow[]
    /** Totals of the server rows the size limit folded away. */
    rest?: { servers: number, calls: number, failed: number, bytes: number }
    /** The permissions of the run could never be read, so no tool and no server was used. */
    unread?: true
}

/** A member as a page reads it back: a reason a newer build wrote is kept, so it can be shown as a generic one. */
export type ShownServerRow = Omit<ExternalServerRow, 'why'> & { why?: string }
export type ShownExternalMember = Omit<ExternalMember, 'servers'> & { servers: ShownServerRow[] }

/** The most bytes the member may take, in a record header and in a saved turn. */
export const EXTERNAL_MEMBER_BYTES = 12 * 1024
/** The most server rows a member holds (the library's own limit). */
export const EXTERNAL_SERVERS_MAX = 64
const SHORT_NAME_MAX = 16
const WHY_TOKEN = /^[a-z]+(-[a-z]+)*$/
const WHY_TOKEN_MAX = 32

function byteLength(text: string): number {
    return new TextEncoder().encode(text).length
}

/** Takes one tool row from the last server that has any into its `moreTools`. */
function dropToolRow(member: ExternalMember): boolean {
    for (let at = member.servers.length - 1; at >= 0; at--) {
        const server = member.servers[at]
        if (server.tools !== undefined && server.tools.length > 0) {
            server.tools.pop()
            server.moreTools = (server.moreTools ?? 0) + 1
            if (server.tools.length === 0) {
                delete server.tools
            }
            return true
        }
    }
    return false
}

/** Folds the last server row into `rest`, keeping the totals. */
function foldRow(member: ExternalMember): boolean {
    const row = member.servers.pop()
    if (row === undefined) {
        return false
    }
    const rest = member.rest ?? { servers: 0, calls: 0, failed: 0, bytes: 0 }
    member.rest = { servers: rest.servers + 1, calls: rest.calls + row.calls, failed: rest.failed + row.failed, bytes: rest.bytes + row.bytes }
    return true
}

/** The rows by their name, the k-th row of a name apart from the others, so two servers of one name stay two. */
function byName<T extends { name: string }>(rows: readonly T[]): Map<string, T> {
    const seen = new Map<string, number>()
    return new Map(rows.map((row) => {
        const nth = seen.get(row.name) ?? 0
        seen.set(row.name, nth + 1)
        return [JSON.stringify([row.name, nth]), row]
    }))
}

function mergeToolRows(earlier: readonly ExternalToolRow[], later: readonly ExternalToolRow[]): ExternalToolRow[] {
    const rows = byName(earlier.map((row) => ({ ...row })))
    for (const [key, row] of byName(later)) {
        const have = rows.get(key)
        if (have === undefined) {
            rows.set(key, { ...row })
        } else {
            have.calls += row.calls
            have.failed += row.failed
        }
    }
    return [...rows.values()]
}

function mergeServerRow(earlier: ExternalServerRow, later: ExternalServerRow): ExternalServerRow {
    const all = mergeToolRows(earlier.tools ?? [], later.tools ?? [])
    const tools = all.slice(0, TOOL_ROWS_MAX)
    const moreTools = (earlier.moreTools ?? 0) + (later.moreTools ?? 0) + (all.length - tools.length)
    const left = Math.max(earlier.left ?? 0, later.left ?? 0)
    const why = later.why ?? earlier.why
    return {
        name: later.name,
        calls: earlier.calls + later.calls,
        failed: earlier.failed + later.failed,
        bytes: earlier.bytes + later.bytes,
        ...(tools.length === 0 ? {} : { tools }),
        ...(moreTools === 0 ? {} : { moreTools }),
        ...(left === 0 ? {} : { left }),
        ...(why === undefined ? {} : { why }),
    }
}

/**
 * The member of two parts of one run, or null when neither had one: a server of both parts in one row with its counts added,
 * rows over the limit folded into `rest`. The inputs are not changed.
 */
export function mergeExternalMembers(earlier: ExternalMember | null, later: ExternalMember | null): ExternalMember | null {
    if (earlier === null || later === null) {
        return earlier ?? later
    }
    const servers = byName(earlier.servers)
    for (const [key, row] of byName(later.servers)) {
        const have = servers.get(key)
        servers.set(key, have === undefined ? row : mergeServerRow(have, row))
    }
    const member: ExternalMember = { v: 1, servers: [...servers.values()] }
    for (const rest of [earlier.rest, later.rest]) {
        if (rest !== undefined) {
            const have = member.rest ?? { servers: 0, calls: 0, failed: 0, bytes: 0 }
            member.rest = {
                servers: have.servers + rest.servers, calls: have.calls + rest.calls,
                failed: have.failed + rest.failed, bytes: have.bytes + rest.bytes,
            }
        }
    }
    while (member.servers.length > EXTERNAL_SERVERS_MAX) {
        foldRow(member)
    }
    if (earlier.unread === true || later.unread === true) {
        member.unread = true
    }
    return member
}

/**
 * A header line of a record with servers that fits: the tool report keeps its own limit, then while the member passes its
 * limit or the line passes the header limit, in this order: tool rows leave from the last server up, exception rows move into
 * `more` (only for the line), server names are shortened, rows are folded into `rest`. Null when nothing makes it fit; the
 * caller then sends the record it would send without servers.
 */
export function fitExternalHeader(
    build: (tools: ToolsMember | null, external: ExternalMember) => string, tools: ToolsMember | null, external: ExternalMember,
): string | null {
    const report: ToolsMember | null = tools === null ? null : { ...tools, exceptions: [...tools.exceptions] }
    const dropException = (): boolean => {
        const dropped = report?.exceptions.pop()
        if (report === null || dropped === undefined) {
            return false
        }
        report.more = (report.more ?? 0) + dropped.n
        return true
    }
    while (report !== null && byteLength(JSON.stringify(report)) > TOOLS_MEMBER_BYTES) {
        if (!dropException()) {
            return null
        }
    }
    const member: ExternalMember = {
        ...external,
        servers: external.servers.map((row) => ({ ...row, ...(row.tools === undefined ? {} : { tools: [...row.tools] }) })),
    }
    let shortened = false
    for (;;) {
        const large = byteLength(JSON.stringify(member)) > EXTERNAL_MEMBER_BYTES
        if (!large) {
            const line = build(report, member)
            if (byteLength(line) <= HEADER_LINE_BYTES) {
                return line
            }
        }
        if (dropToolRow(member) || (!large && dropException())) {
            continue
        }
        if (!shortened) {
            shortened = true
            member.servers = member.servers.map((row) => ({ ...row, name: Array.from(row.name).slice(0, SHORT_NAME_MAX).join('') }))
            continue
        }
        if (!foldRow(member)) {
            return null
        }
    }
}

/**
 * The member as a saved turn holds it: within the row and size limits a reader applies, cut in the header's order. Null when
 * nothing makes it fit.
 */
export function fitExternalMember(member: ExternalMember): ExternalMember | null {
    const rows: ExternalMember = { ...member, servers: [...member.servers] }
    while (rows.servers.length > EXTERNAL_SERVERS_MAX) {
        foldRow(rows)
    }
    const fitted = fitExternalHeader((_tools, cut) => JSON.stringify(cut), null, rows)
    return fitted === null ? null : JSON.parse(fitted) as ExternalMember
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isCount(value: unknown): value is number {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function readToolRow(value: unknown): ExternalToolRow | null {
    if (!isRecord(value)) {
        return null
    }
    const { name, calls, failed } = value
    return typeof name === 'string' && isCount(calls) && isCount(failed) ? { name: clipToolName(name), calls, failed } : null
}

function readServerRow(value: unknown): ShownServerRow | null {
    if (!isRecord(value)) {
        return null
    }
    const { name, calls, failed, bytes, tools, moreTools, left, why } = value
    if (typeof name !== 'string' || !isCount(calls) || !isCount(failed) || !isCount(bytes)) {
        return null
    }
    const row: ShownServerRow = { name: clipToolName(name), calls, failed, bytes }
    if (tools !== undefined) {
        if (!Array.isArray(tools) || tools.length > TOOL_ROWS_MAX) {
            return null
        }
        const rows = tools.map(readToolRow)
        if (rows.some((entry) => entry === null)) {
            return null
        }
        row.tools = rows as ExternalToolRow[]
    }
    if (moreTools !== undefined) {
        if (!isCount(moreTools)) {
            return null
        }
        row.moreTools = moreTools
    }
    if (left !== undefined) {
        if (!isCount(left)) {
            return null
        }
        row.left = left
    }
    if (why !== undefined) {
        if (typeof why !== 'string' || why.length > WHY_TOKEN_MAX || !WHY_TOKEN.test(why)) {
            return null
        }
        row.why = why
    }
    return row
}

/**
 * Rebuilds the member of a record or a saved turn field by field, so nothing but the listed fields, with cleaned names, is
 * ever kept or shown. Null when it is not the producer's shape or is over the producer's limits.
 */
export function readExternalMember(value: unknown): ShownExternalMember | null {
    if (!isRecord(value) || value.v !== 1 || !Array.isArray(value.servers) || value.servers.length > EXTERNAL_SERVERS_MAX) {
        return null
    }
    const servers = value.servers.map(readServerRow)
    if (servers.some((row) => row === null)) {
        return null
    }
    const member: ShownExternalMember = { v: 1, servers: servers as ShownServerRow[] }
    const { rest, unread } = value
    if (rest !== undefined) {
        if (!isRecord(rest) || !isCount(rest.servers) || !isCount(rest.calls) || !isCount(rest.failed) || !isCount(rest.bytes)) {
            return null
        }
        member.rest = { servers: rest.servers, calls: rest.calls, failed: rest.failed, bytes: rest.bytes }
    }
    if (unread !== undefined) {
        if (unread !== true) {
            return null
        }
        member.unread = true
    }
    return byteLength(JSON.stringify(member)) <= EXTERNAL_MEMBER_BYTES ? member : null
}
