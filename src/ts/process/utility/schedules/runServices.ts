/**
 * The MCP servers picked for one scheduled run, online ones and local programs: their clients, their state and their
 * counters. Every listing, call, revoke and report of them goes through this object, which lives from before the run's tool
 * loop is built until the run ends. The static imports hold no platform module (the runner page loads this); transport,
 * program, client and key code load on connect. A program is started on the desktop app, or by the server for the schedule
 * runner's page, lives no longer than this object and is never a workspace's: nothing here can ask.
 *
 * Authority is the pick in the run's arm: each arm read is handed to `sync`, which closes the connection of every server no
 * longer picked. A server is `waiting`, `open` or `out`; the first reason it goes out with stands, and it never comes back.
 * No log entry, report row or console line made here carries a key, header, address, argument or the server's own text.
 */
import { DBState } from '../../../stores.svelte'
import type { connectionKey as ConnectionKey } from '../../../connections/keyAccess'
import { detach, linkedAbort, raceAbort, type RaceOutcome } from '../../abortRace'
import { defHash } from '../../mcp/library/mcpServerHash'
import { oauthBoundShape, readServerList, type McpServerRecord } from '../../mcp/library/mcpServerRecord'
import type { BearerOutcome, BearerSource, LibraryTransport, TransportFailure, TransportSeams, TransportSlot } from '../../mcp/libraryTransport'
import type { MCPClient, RPCRequestResult, RPCToolCallContent } from '../../mcp/mcplib'
import type { NodeProgramRefusal } from '../../mcp/nodePrograms'
import { noteProgramStarted, programStartMs, readMcpLimits } from '../../mcp/mcpLimits'
import { admitTools } from '../../mcp/serverToolText'
import type { WorkspaceStdioSpec, commandEnvOf as CommandEnvOf } from '../../mcp/stdioSpec'
import type { ShellModule, spawnStdioClient as SpawnStdioClient } from '../../mcp/stdioSpawn'
import { buildWorkspaceServerUrl, type WorkspaceServerKind } from '../../mcp/workspaceServerUrl'
import type { UnattendedServiceResult, UnattendedServices } from '../../request/toolLoop'
import type { AdvertisedTool } from '../advertisedFor'
import type { HttpAccessCode } from '../runServerTools'
import type { ExternalMember, ExternalServerRow, ExternalToolRow, ExternalWhy } from './schedExternal'
import { clipToolName, TOOL_ROWS_MAX } from './schedTools'
import type { ScheduleArmAuth, ScheduleServicePick } from './scheduleState'

/** The longest one call to an online server may take, a reconnect included. A call to a program has no limit of its own. */
export const SERVICE_CALL_BUDGET_MS = 120_000

/**
 * A message to a program over this size is written only after the program answered a ping. A write that does not fit the
 * program's input pipe blocks the app on Windows, and a program that stopped reading would never free it.
 */
const PROGRAM_LARGE_WRITE_BYTES = 4_000

type ReadAuth = () => Promise<ScheduleArmAuth | null>

export type RunServicesSeams = {
    fetch?: TransportSeams['fetch']
    connectionKey?: typeof ConnectionKey
    listingBudgetMs?: number
    callBudgetMs?: number
}

export type RunServices = UnattendedServices & {
    /** Takes one arm read. Null (unreadable) changes nothing. The first readable one defines the servers of the run. */
    sync: (read: ScheduleArmAuth | null) => void
    /** Connects and lists the picked servers and answers the tools to offer. Never rejects. */
    open: (readAuth: ReadAuth) => Promise<AdvertisedTool[]>
    /** What the run's record says of the servers; null when none was picked and the arm was read. */
    report: () => ExternalMember | null
    /** Closes every connection. Idempotent. */
    close: () => void
}

/** The HTTP outcome of the latest request that names a method; an answer to the server's ping is not noted. */
type Note = { status: number | null, threw: boolean }

type Count = { calls: number, failed: number }

/** What a row reads of its connection: the HTTP transport, or the stand-in of a program, whose end kills it. */
type RowTransport = Pick<LibraryTransport, 'close' | 'closed' | 'closedSignal' | 'lastFailure'>

type Row = Count & {
    readonly id: string
    readonly hash: string
    readonly name: string
    readonly kind: WorkspaceServerKind
    readonly url: string | null
    state: 'waiting' | 'open' | 'out'
    why: ExternalWhy | null
    client: MCPClient | null
    transport: RowTransport | null
    ownKey: boolean
    latest: Note | null
    /** Why the latest token asked of the sign-in was not given; null when it was, or when none was asked. */
    signIn: ExternalWhy | null
    bytes: number
    left: number
    listed: unknown[]
    readonly tools: Map<string, Count>
}

/** What a listing of one server came back with. */
type Listing = { failed: boolean, tools: unknown[] }

type Sent = { sent: false } | { sent: true, response: RPCRequestResult }

const ACCESS_WHY: Readonly<Record<Exclude<HttpAccessCode, 'stopped'>, ExternalWhy>> = {
    changed: 'changed', invalid: 'bad-address', 'needs-lan': 'private-address', 'needs-consent': 'bad-address', 'public-http': 'bad-address',
    'needs-secret': 'key-missing', 'secret-unavailable': 'key-missing',
}

/** Why the server would not start a program, by its refusal code; any other code reads as a program that didn't start. */
const REFUSAL_WHY: Readonly<Record<string, ExternalWhy>> = {
    'approval-needed': 'program-save-again', 'not-installed': 'program-not-installed', 'too-many': 'program-limit',
    'not-allowed': 'program-not-listed', 'off': 'program',
}

/** The live record of `id` when exactly one readable entry holds it. */
function liveRecord(id: string): McpServerRecord | null {
    const list = readServerList(DBState.db.utilityMcpServers)
    if (list.ok === false) {
        return null
    }
    const holders = list.entries.filter((entry) => typeof entry.raw === 'object' && entry.raw !== null && (entry.raw as { id?: unknown }).id === id)
    if (holders.length !== 1 || holders[0].shared || holders[0].read.ok === false) {
        return null
    }
    return holders[0].read.record
}

/** Why the live record of a pick cannot be connected to, or null. */
function recordReason(row: Row, startsPrograms: boolean): ExternalWhy | null {
    const record = liveRecord(row.id)
    if (record === null) {
        return 'removed'
    }
    if (record.kind === 'stdio' && !startsPrograms) {
        return 'program'
    }
    return defHash(record) === row.hash ? null : 'changed'
}

/** The picks as rows, in library order; a pick the library no longer holds goes last. */
function rowsOf(picks: readonly ScheduleServicePick[]): Row[] {
    const library: unknown[] = Array.isArray(DBState.db.utilityMcpServers) ? DBState.db.utilityMcpServers as unknown[] : []
    const found = picks.map((pick) => {
        const at = library.findIndex((entry) => typeof entry === 'object' && entry !== null && (entry as { id?: unknown }).id === pick.id)
        const name = at < 0 ? undefined : (library[at] as { name?: unknown }).name
        return { pick, at: at < 0 ? library.length : at, name: typeof name === 'string' ? clipToolName(name) : '' }
    })
    found.sort((a, b) => a.at - b.at)
    return found.map(({ pick, name }): Row => {
        const kind = liveRecord(pick.id)?.kind ?? 'http'
        return {
            id: pick.id, hash: pick.hash, name, kind, url: buildWorkspaceServerUrl({ kind, id: pick.id, hash: pick.hash }),
            state: 'waiting', why: null, client: null, transport: null, ownKey: false, latest: null, signIn: null,
            calls: 0, failed: 0, bytes: 0, left: 0, listed: [], tools: new Map(),
        }
    })
}

function picked(read: ScheduleArmAuth, row: Row): boolean {
    return read.tools && read.services?.some((pick) => pick.id === row.id && pick.hash === row.hash) === true
}

/** A refusal of the request's credentials, from the status alone. A 403 with no key of its own is an ordinary error. */
function credentialReason(row: Row, note: Note | null): ExternalWhy | null {
    if (note?.status === 401) {
        return row.ownKey ? 'key-rejected' : 'sign-in'
    }
    return note?.status === 403 && row.ownKey ? 'key-rejected' : null
}

/** Hands the sign-in source on unchanged, noting why its latest outcome gave no token. */
function notedBearer(row: Row, source: BearerSource): BearerSource {
    const noted = (outcome: BearerOutcome): BearerOutcome => {
        row.signIn = 'token' in outcome ? null
            : outcome.fail === 'secret-unavailable' ? 'key-missing'
                : outcome.retry === true ? 'unreachable' : 'sign-in'
        return outcome
    }
    return {
        current: async (signal) => noted(await source.current(signal)),
        renew: async (stale, signal) => noted(await source.renew(stale, signal)),
        markProven: (token) => source.markProven(token),
    }
}

/** The reason of a request that was not sent or threw. */
function transportReason(failure: TransportFailure | null): ExternalWhy {
    switch (failure) {
        case 'blocked-private': return 'private-address'
        case 'redirect-refused':
        case 'origin-refused': return 'bad-address'
        default: return 'unreachable'
    }
}

function namesMethod(body: string | undefined): boolean {
    try {
        const message: unknown = JSON.parse(body ?? '')
        return typeof message === 'object' && message !== null && 'method' in message
    } catch {
        return false
    }
}

/** Hands every request on unchanged, counting the bytes of each body and noting the status or throw of the latest request. */
function notedFetch(row: Row, inner: NonNullable<TransportSeams['fetch']>): NonNullable<TransportSeams['fetch']> {
    const encoder = new TextEncoder()
    return async (url, arg, policy) => {
        let note: Note | null = null
        if (arg.method === 'POST') {
            row.bytes += encoder.encode(arg.body ?? '').length
        }
        if (arg.method !== 'POST' || namesMethod(arg.body)) {
            note = { status: null, threw: false }
            row.latest = note
        }
        try {
            const response = await inner(url, arg, policy)
            if (note !== null) {
                note.status = response.status
            }
            return response
        } catch (error) {
            if (note !== null) {
                note.threw = true
            }
            throw error
        }
    }
}

/** Every page of `tools/list`, or a failure when the server answered the listing with an error. */
async function listTools(client: MCPClient): Promise<Listing> {
    await client.checkHandshake()
    const tools: unknown[] = []
    if (!client.serverInfo.capabilities?.tools) {
        return { failed: false, tools }
    }
    let cursor: unknown
    for (;;) {
        const response = await client.request('tools/list', cursor ? { cursor } : {})
        if (response.rpc.error) {
            return { failed: true, tools: [] }
        }
        const page = response.rpc.result
        if (!Array.isArray(page?.tools)) {
            break
        }
        tools.push(...page.tools)
        if (!page.nextCursor) {
            break
        }
        cursor = page.nextCursor
    }
    return { failed: false, tools }
}

/**
 * Counts what a program is sent once its start is over, and keeps a large message back until the program has just read its
 * input: it must answer a ping first. A ping is neither counted nor noted.
 */
function countProgramWrites(row: Row, client: MCPClient): void {
    const transport = client.customTransport
    if (transport === undefined) {
        return
    }
    const write = transport.send
    const encoder = new TextEncoder()
    transport.send = async (message) => {
        if ('method' in message && message.method === 'ping') {
            await write(message)
            return
        }
        const bytes = encoder.encode(JSON.stringify(message)).length + 1
        const note: Note = { status: 200, threw: false }
        if (bytes > PROGRAM_LARGE_WRITE_BYTES) {
            const pong = await client.request('ping')
            // The client settles a write that failed with another status; an error the program answers still has 200.
            if (pong.http.status !== 200) {
                note.threw = true
                row.latest = note
                throw new Error('The program did not take a ping')
            }
        }
        row.latest = note
        row.bytes += bytes
        try {
            await write(message)
        } catch (error) {
            note.threw = true
            throw error
        }
    }
}

function answer(text: string, outcome: 'refused' | 'error' | 'stopped', notSent?: true): UnattendedServiceResult {
    const content: RPCToolCallContent[] = [{ type: 'text', text }]
    return notSent === true ? { content, outcome, notSent } : { content, outcome }
}

/** `scheduleId` names the schedule of the run, whose yeses the server holds; without it the runner's page starts no program. */
export function createRunServices(signal: AbortSignal, seams: RunServicesSeams = {}, scheduleId?: string): RunServices {
    /** Null until an arm has been read. */
    let rows: Row[] | null = null
    let closed = false
    let readArm: ReadAuth | null = null
    /** Whether this host can start programs; false until a connect with a program to start has asked. */
    let startsPrograms = false

    const stopped = (): boolean => closed || signal.aborted

    function drop(row: Row): void {
        const transport = row.transport
        // Cleared before the close: a program's later `close` event finds the row no longer holds its start.
        row.transport = null
        row.client = null
        transport?.close()
    }

    function out(row: Row, why: ExternalWhy): void {
        if (row.state === 'out') {
            return
        }
        row.state = 'out'
        row.why = why
        drop(row)
    }

    const waiting = (): Row[] => (rows ?? []).filter((row) => row.state === 'waiting')

    function close(): void {
        closed = true
        signal.removeEventListener('abort', close)
        for (const row of rows ?? []) {
            drop(row)
        }
    }

    function sync(read: ScheduleArmAuth | null): void {
        if (read === null) {
            return
        }
        if (rows === null) {
            rows = rowsOf(read.tools ? read.services ?? [] : [])
            return
        }
        for (const row of rows) {
            if (!picked(read, row)) {
                out(row, 'turned-off')
            }
        }
    }

    /** A fresh arm read, taken in; null when it cannot be read. */
    async function freshArm(readAuth: ReadAuth): Promise<ScheduleArmAuth | null> {
        let read: ScheduleArmAuth | null
        try {
            read = await readAuth()
        } catch {
            return null
        }
        sync(read)
        return read
    }

    function ready(url: string): boolean {
        const row = rows?.find((candidate) => candidate.url === url && candidate.state === 'open')
        if (row === undefined || closed || row.transport === null || row.transport.closed) {
            return false
        }
        const why = recordReason(row, startsPrograms)
        if (why !== null) {
            out(row, why)
            return false
        }
        return true
    }

    /**
     * Starts a picked program and lists its tools, within `startMs` together. The arm and the record are judged in the last
     * step before the program is created. The row goes out with its reason when a step fails; every end of the row's life
     * kills the program with its tree.
     */
    async function startProgram(
        row: Row, url: string, spec: WorkspaceStdioSpec, startMs: number, readAuth: ReadAuth,
        program: { spawnStdioClient: typeof SpawnStdioClient, commandEnvOf: typeof CommandEnvOf, NodeProgramRefusal: typeof NodeProgramRefusal },
        loadShell: (() => Promise<ShellModule>) | undefined,
    ): Promise<void> {
        const life = new AbortController()
        const standIn: RowTransport = {
            close: () => life.abort(),
            get closed() { return life.signal.aborted },
            closedSignal: life.signal,
            lastFailure: () => null,
        }
        row.transport = standIn
        row.latest = null
        const timer = setTimeout(() => out(row, 'timed-out'), startMs)
        let listing: Listing | null = null
        try {
            const raced = await raceAbort(life.signal, async (): Promise<Listing | null> => {
                const client = await program.spawnStdioClient(url, spec.command, spec.args, program.commandEnvOf(spec), {
                    client: { oauth: 'off' },
                    signal: life.signal,
                    killTree: true,
                    quiet: true,
                    ...(loadShell === undefined ? {} : { loadShell }),
                    beforeCreate: async () => {
                        const read = await freshArm(readAuth)
                        // No await from here to `Command.create`.
                        if (stopped() || row.state !== 'waiting') {
                            return false
                        }
                        const why = read === null ? 'permission-unread' : !picked(read, row) ? 'turned-off' : recordReason(row, startsPrograms)
                        if (why !== null) {
                            out(row, why)
                            return false
                        }
                        return true
                    },
                    // Only while the row still holds this start's stand-in: a kill of the run's own ends in this event too.
                    onClose: () => {
                        if (row.transport === standIn) {
                            out(row, 'program-stopped')
                        }
                    },
                }, startMs)
                // The spawn has let go of the life; from here on this listener kills the program.
                if (life.signal.aborted) {
                    client.destroy()
                    return null
                }
                life.signal.addEventListener('abort', () => detach('Schedules: A picked program could not be stopped', () => client.destroy()), { once: true })
                noteProgramStarted(url)
                row.client = client
                countProgramWrites(row, client)
                return await listTools(client)
            }, { label: 'Starting a picked program' })
            listing = raced.settled ? raced.value : null
        } catch (error) {
            if (row.state === 'waiting' && !stopped()) {
                const refused = error instanceof program.NodeProgramRefusal
                    ? Object.hasOwn(REFUSAL_WHY, error.code) ? REFUSAL_WHY[error.code] : 'program-stopped'
                    : null
                out(row, refused ?? (error instanceof Error && error.message === 'MCP did not respond' ? 'timed-out' : 'program-stopped'))
            }
        } finally {
            clearTimeout(timer)
        }
        if (row.state !== 'waiting' || stopped() || listing === null) {
            return
        }
        // Judged by the listing itself: a program that declares no tools is sent nothing, so no write is noted.
        const note = row.latest as Note | null
        if (note?.threw === true) {
            out(row, 'program-stopped')
        } else if (listing.failed) {
            out(row, 'server-error')
        } else {
            row.listed = listing.tools
        }
    }

    async function connectAll(readAuth: ReadAuth): Promise<AdvertisedTool[]> {
        const [
            { prepareHttpAccess, prepareStdioAccess }, { createLibraryTransport }, { MCPClient }, { libraryNativeFetch, nodeLibraryCaps },
            { assertNoSecretRef }, { connectionKey }, { builtInToolNames },
            { bearerFor }, { isTauri },
        ] = await Promise.all([
            import('../runServerTools'),
            import('../../mcp/libraryTransport'),
            import('../../mcp/mcplib'),
            import('../../../network/untrustedFetch'),
            import('../../../secretRef'),
            import('../../../connections/keyAccess'),
            import('../advertisedFor'),
            import('../../mcp/library/mcpOAuthStore'),
            import('../../../platform'),
        ])
        const caps = await nodeLibraryCaps()
        const limits = await readMcpLimits()
        const program = waiting().some((row) => row.kind === 'stdio')
            ? await Promise.all([
                import('../../mcp/stdioSpawn'), import('../../mcp/stdioSpec'), import('../../mcp/ownPrograms'),
                import('../../mcp/nodePrograms'), import('./runnerPage'),
            ]).then(([spawn, stdio, own, node, runner]) => ({ ...spawn, ...stdio, ...own, ...node, ...runner }))
            : null
        // The runner's page has the server start programs: it keeps the list of own programs and the schedule's yes.
        let onServer = false
        if (program !== null) {
            onServer = scheduleId !== undefined && program.isNodeProgramsPage() && program.isRunnerPage()
            startsPrograms = onServer || program.stdioSpawnRefusal() === null
        }
        if (stopped()) {
            return []
        }
        // On the runner's page the server alone judges private addresses. The desktop app has no server to ask: a private
        // address needs the app-wide switch or this server's own permission, read again on every ask, and a failed read is a no.
        const privateProxy = caps?.privateProxy === true
        const privateAllowed = async (id: string, url: string): Promise<boolean> => {
            if (!isTauri) {
                return privateProxy
            }
            try {
                const [{ getAllowPrivate }, { hasServerLanConsent }] = await Promise.all([
                    import('../../../network/privateNetworkConsent'),
                    import('../../../network/mcpServerNetworkConsent'),
                ])
                return await getAllowPrivate() || await hasServerLanConsent(id, url)
            } catch {
                return false
            }
        }

        const prepared: Array<{ row: Row, url: string, rawUrl: string, origin: string, slots: TransportSlot[] }> = []
        const programs: Array<{ row: Row, url: string, spec: WorkspaceStdioSpec }> = []
        for (const row of waiting()) {
            if (stopped()) {
                return []
            }
            const why = recordReason(row, startsPrograms) ?? (row.url === null ? 'bad-address' : !isTauri && caps === null ? 'unreachable' : null)
            if (why !== null) {
                out(row, why)
                continue
            }
            if (row.kind === 'stdio' && program !== null && row.url !== null) {
                const access = await prepareStdioAccess({
                    id: row.id,
                    hash: row.hash,
                    stopped,
                    stale: () => row.state !== 'waiting',
                    readKey: seams.connectionKey ?? connectionKey,
                })
                if (stopped()) {
                    return []
                }
                if (access.ok === false) {
                    if (access.code !== 'stopped') {
                        out(row, ACCESS_WHY[access.code])
                    }
                    continue
                }
                const listed = onServer || await program.programListed(access.spec.command)
                if (stopped()) {
                    return []
                }
                if (!listed) {
                    out(row, 'program-not-listed')
                } else if (row.state === 'waiting') {
                    programs.push({ row, url: row.url, spec: access.spec })
                }
                continue
            }
            const access = await prepareHttpAccess({
                id: row.id,
                hash: row.hash,
                stopped,
                stale: () => row.state !== 'waiting',
                privateAllowed: (rawUrl) => privateAllowed(row.id, rawUrl),
                readKey: seams.connectionKey ?? connectionKey,
            })
            if (stopped()) {
                return []
            }
            if (access.ok === false) {
                if (access.code !== 'stopped') {
                    out(row, ACCESS_WHY[access.code])
                }
                continue
            }
            const headers = access.slots.map((slot): [string, string] => slot.use === 'bearer'
                ? ['Authorization', `Bearer ${slot.value}`]
                : [slot.header ?? '', slot.value])
            try {
                assertNoSecretRef(headers, access.url)
            } catch {
                out(row, 'key-missing')
                continue
            }
            prepared.push({ row, url: access.url, rawUrl: access.rawUrl, origin: access.origin, slots: access.slots })
        }

        const first = await freshArm(readAuth)
        if (stopped()) {
            return []
        }
        if (first === null) {
            for (const row of waiting()) {
                out(row, 'permission-unread')
            }
            return []
        }

        // The connections start from the read above without reading it again. A server with a sign-in may still wait for its
        // token, up to the listing budget, before its first request is sent.
        const budget = new AbortController()
        const timer = setTimeout(() => budget.abort(), seams.listingBudgetMs ?? limits.startSeconds * 1000)
        // A program's start has its own limit, from the user's setting.
        const starting = program === null ? [] : programs.filter((entry) => entry.row.state === 'waiting')
            .map((entry) => startProgram(
                entry.row, entry.url, entry.spec, programStartMs(entry.url, limits), readAuth, program,
                onServer ? program.createNodeProgramLink({ owners: [`run:${scheduleId}`], endForAll: () => true }).loadShell : undefined,
            ))
        try {
            await Promise.all([...starting, ...prepared.filter((entry) => entry.row.state === 'waiting').map(async (entry) => {
                const { row } = entry
                row.ownKey = entry.slots.length > 0
                // Null for a server without a sign-in. The source renews only while the live address is still this one.
                const signIn = bearerFor(row.id, entry.rawUrl)
                const transport = createLibraryTransport(
                    { origin: entry.origin, slots: entry.slots, allowPrivate: () => privateAllowed(row.id, entry.url), ...(signIn === null ? {} : { bearer: notedBearer(row, signIn) }) },
                    { fetch: notedFetch(row, seams.fetch ?? libraryNativeFetch) },
                )
                // The transport holds its own copy of the values; none stays here.
                entry.slots = []
                const client = new MCPClient(entry.url, { send: transport.send, oauth: 'off' })
                row.transport = transport
                row.client = client
                row.latest = null
                row.signIn = null
                const link = linkedAbort(signal, budget.signal, transport.closedSignal)
                let raced: RaceOutcome<Listing> | null = null
                try {
                    raced = await raceAbort(link.signal, () => listTools(client), { label: 'Listing a picked server' })
                } catch {
                    raced = null
                } finally {
                    link.dispose()
                }
                if (row.state !== 'waiting' || stopped()) {
                    return
                }
                if (raced !== null && !raced.settled) {
                    out(row, budget.signal.aborted ? 'timed-out' : 'unreachable')
                    return
                }
                const listing = raced?.settled === true ? raced.value : null
                const note = row.latest as Note | null
                const refused = row.signIn ?? credentialReason(row, note)
                if (refused !== null) {
                    out(row, refused)
                } else if (note === null || note.threw) {
                    out(row, transportReason(transport.lastFailure()))
                } else if (listing === null || listing.failed || (note.status ?? 0) > 299) {
                    out(row, 'server-error')
                } else {
                    row.listed = listing.tools
                }
            })])
        } finally {
            clearTimeout(timer)
        }
        if (stopped()) {
            return []
        }

        const second = await freshArm(readAuth)
        if (stopped()) {
            return []
        }
        for (const row of waiting()) {
            const why = second === null ? 'permission-unread' : recordReason(row, startsPrograms)
            if (why !== null) {
                out(row, why)
            }
        }

        // Library order, so the caps and the name collisions never depend on which server answered first.
        const taken = new Set<string>(builtInToolNames())
        const offered: AdvertisedTool[] = []
        for (const row of waiting()) {
            const admitted = admitTools(row.listed, taken, limits.toolsPerReply - offered.length, limits.toolsPerServer)
            row.listed = []
            row.left = admitted.skipped + admitted.overServerCap + admitted.overRunCap
            if (admitted.tools.length === 0 || row.url === null) {
                out(row, 'no-tools')
                continue
            }
            row.state = 'open'
            for (const tool of admitted.tools) {
                offered.push({ name: tool.name, description: tool.description, inputSchema: tool.inputSchema, mcpURL: row.url } as AdvertisedTool)
            }
        }
        return offered
    }

    async function open(readAuth: ReadAuth): Promise<AdvertisedTool[]> {
        readArm = readAuth
        if (stopped() || waiting().length === 0) {
            return []
        }
        try {
            return await connectAll(readAuth)
        } catch {
            console.warn('Schedules: The servers of a scheduled run could not be prepared')
            for (const row of waiting()) {
                drop(row)
            }
            return []
        }
    }

    async function call(url: string, name: string, args: unknown): Promise<UnattendedServiceResult> {
        const unavailable = `Tool ${name} was not run: its server is not available for the rest of this run.`
        const stoppedText = `Stopped before ${name} ran.`
        const noAnswer = `Error calling ${name}: the server did not answer.`
        if (stopped()) {
            return answer(stoppedText, 'stopped')
        }
        const row = rows?.find((candidate) => candidate.url === url && candidate.state === 'open')
        if (row === undefined || row.client === null || row.transport === null) {
            return answer(unavailable, 'refused')
        }
        const { client, transport } = row
        const toolName = clipToolName(name)
        const tool = row.tools.get(toolName) ?? { calls: 0, failed: 0 }
        row.tools.set(toolName, tool)
        // Counted as failed until a success says otherwise.
        row.calls += 1
        row.failed += 1
        tool.calls += 1
        tool.failed += 1
        row.latest = null
        row.signIn = null

        const limit = new AbortController()
        // A program's call has no time limit of its own: the run's minutes and Stop end one that hangs.
        const timer = row.kind === 'http' ? setTimeout(() => limit.abort(), seams.callBudgetMs ?? SERVICE_CALL_BUDGET_MS) : undefined
        const link = linkedAbort(signal, limit.signal, transport.closedSignal)
        let raced: RaceOutcome<Sent> | null = null
        let dispatched = false
        try {
            raced = await raceAbort(link.signal, async (abandoned): Promise<Sent> => {
                // A dropped session needs a new handshake; the authority is judged again after that wait, before the send.
                if (!client.initialized) {
                    await client.checkHandshake()
                    const read = readArm === null ? null : await freshArm(readArm)
                    if (abandoned.aborted || read === null || !picked(read, row) || !ready(url)) {
                        return { sent: false }
                    }
                }
                dispatched = true
                return { sent: true, response: await client.request('tools/call', { name, arguments: args }) }
            }, { label: 'A picked server tool call' })
        } catch {
            raced = null
        } finally {
            clearTimeout(timer)
            link.dispose()
        }

        // Set only when the call itself never reached the client; the log entry that let it through is then taken back.
        const notSent: true | undefined = dispatched ? undefined : true
        if (stopped()) {
            return answer(stoppedText, 'stopped', notSent)
        }
        const settled = raced?.settled === true ? raced.value : null
        if (settled !== null && !settled.sent) {
            return answer(unavailable, 'refused', true)
        }
        const note = row.latest as Note | null
        const refused = (row.signIn as ExternalWhy | null) ?? credentialReason(row, note)
        if (refused !== null) {
            out(row, refused)
            return answer(noAnswer, 'refused', notSent)
        }
        if (raced !== null && !raced.settled && limit.signal.aborted) {
            out(row, 'timed-out')
            return answer(noAnswer, 'refused', notSent)
        }
        // Closed while the call was away: the reason it closed for stands.
        if ((row.state as Row['state']) === 'out') {
            if (notSent === true) {
                return answer(unavailable, 'refused', true)
            }
            return answer(`Error calling ${name}: the server connection was closed.`, 'error')
        }
        if (note === null || note.threw) {
            out(row, row.kind === 'stdio' ? 'program-stopped' : transportReason(transport.lastFailure()))
            return answer(noAnswer, 'refused', notSent)
        }
        if (settled === null || !settled.sent) {
            // The new handshake failed, so nothing of the call was sent.
            out(row, 'server-error')
            return answer(noAnswer, 'refused', notSent)
        }
        const { rpc } = settled.response
        if (rpc.error) {
            return answer(`Error calling ${name}: ${JSON.stringify(rpc.error)}`, 'error')
        }
        if ((note.status ?? 0) > 299 || !rpc.result) {
            return answer(noAnswer, 'error')
        }
        const result = rpc.result as { content?: unknown, isError?: unknown }
        if (result.isError !== true) {
            row.failed -= 1
            tool.failed -= 1
        }
        return { content: Array.isArray(result.content) ? result.content as RPCToolCallContent[] : [] }
    }

    function rowReport(row: Row): ExternalServerRow {
        const why = row.state === 'out' ? row.why : row.state === 'waiting' ? 'not-tried' : row.calls === 0 ? 'not-needed' : null
        const tools: ExternalToolRow[] = [...row.tools].map(([name, count]) => ({ name, calls: count.calls, failed: count.failed }))
        return {
            name: row.name,
            calls: row.calls,
            failed: row.failed,
            bytes: row.bytes,
            ...(tools.length === 0 ? {} : { tools: tools.slice(0, TOOL_ROWS_MAX) }),
            ...(tools.length > TOOL_ROWS_MAX ? { moreTools: tools.length - TOOL_ROWS_MAX } : {}),
            ...(row.left === 0 ? {} : { left: row.left }),
            ...(why === null ? {} : { why }),
        }
    }

    function report(): ExternalMember | null {
        if (rows === null) {
            return { v: 1, servers: [], unread: true }
        }
        return rows.length === 0 ? null : { v: 1, servers: rows.map(rowReport) }
    }

    if (signal.aborted) {
        closed = true
    } else {
        signal.addEventListener('abort', close, { once: true })
    }

    return {
        sync,
        open,
        ready,
        call: async (url, name, args) => {
            try {
                return await call(url, name, args)
            } catch {
                console.warn('Schedules: A picked server call failed')
                return answer(`Error calling ${name}: the server did not answer.`, 'error')
            }
        },
        report,
        close,
    }
}
