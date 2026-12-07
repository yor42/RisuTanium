/**
 * The clients of workspace servers that one run holds. A client lives only as long as its run: the run's end,
 * its Stop, the listing budget, a change to the server's definition and the closing of its transport each close
 * it. Imports are type-only (plus the abort helpers, which import nothing), so the writers of server records and
 * workspace refs can call `invalidateServerClients` without an import cycle.
 *
 * Every invalidation is synchronous and bumps its counter before it closes anything. A ref takes its
 * `ServerStamp` in the same synchronous step as its resolution; `createRunServerClient` refuses to build when
 * the stamp is stale, and from `live.add` on an invalidation reaches the client through `live`. No interval is
 * covered by neither.
 */
import type { ToolLoopState } from "../request/toolLoop"
import type { LibraryTransport, TransportFailure } from "./libraryTransport"
import type { MCPClient } from "./mcplib"
import { detach, linkedAbort, raceAbort, type RaceOutcome } from "../abortRace"

export type ServerStamp = { epoch: number, wsEpoch: number }

type RunEntry = {
    readonly run: RunRecord
    readonly url: string
    readonly entryId: string
    readonly client: MCPClient
    readonly transport: LibraryTransport
}

type RunRecord = {
    readonly state: ToolLoopState
    readonly wsId: string
    ended: boolean
    /** Clients that finished connecting, by their `wsmcp:` URL. */
    readonly clients: Map<string, RunEntry>
    /** Clients built and not yet stored: connecting. */
    readonly live: Set<RunEntry>
    /** Entry ids invalidated while the run was active, whether or not it held a client for them. */
    readonly changed: Set<string>
    stopListener: (() => void) | null
}

const epochs = new Map<string, number>()
const wsEpochs = new Map<string, number>()
const runs = new WeakMap<ToolLoopState, RunRecord>()
const activeRuns = new Set<RunRecord>()

const wsKey = (entryId: string, wsId: string) => `${entryId}|${wsId}`

export function readServerStamp(entryId: string, wsId: string): ServerStamp {
    return {
        epoch: epochs.get(entryId) ?? 0,
        wsEpoch: wsEpochs.get(wsKey(entryId, wsId)) ?? 0,
    }
}

function sameStamp(a: ServerStamp, b: ServerStamp): boolean {
    return a.epoch === b.epoch && a.wsEpoch === b.wsEpoch
}

function closeEntry(entry: RunEntry): void {
    entry.transport.close()
    entry.run.live.delete(entry)
    if (entry.run.clients.get(entry.url) === entry) {
        entry.run.clients.delete(entry.url)
    }
}

function closeAll(run: RunRecord): void {
    for (const entry of [...run.live, ...run.clients.values()]) {
        closeEntry(entry)
    }
}

/** Starts the run's client set. Stop of the run closes every client of it directly, not through a race. */
export function beginRunServerClients(state: ToolLoopState, wsId: string): void {
    endRunServerClients(state)
    const run: RunRecord = {
        state,
        wsId,
        ended: false,
        clients: new Map(),
        live: new Set(),
        changed: new Set(),
        stopListener: null,
    }
    runs.set(state, run)
    activeRuns.add(run)
    const signal = state.signal
    if (signal === null) {
        return
    }
    if (signal.aborted) {
        endRunServerClients(state)
        return
    }
    const onStop = () => endRunServerClients(state)
    signal.addEventListener('abort', onStop, { once: true })
    run.stopListener = () => signal.removeEventListener('abort', onStop)
}

/** Synchronous. Marks the run ended and closes every stored and every connecting client of it. */
export function endRunServerClients(state: ToolLoopState): void {
    const run = runs.get(state)
    if (run === undefined) {
        return
    }
    run.ended = true
    run.stopListener?.()
    run.stopListener = null
    closeAll(run)
    runs.delete(state)
    activeRuns.delete(run)
}

/**
 * The listing budget: when `budgetSignal` aborts, every connecting client of this run is closed and dropped
 * synchronously. Stored clients are not closed by the budget. The returned function disarms the listener.
 */
export function armServerBudget(state: ToolLoopState, budgetSignal: AbortSignal): () => void {
    const closeConnecting = () => {
        const run = runs.get(state)
        if (run === undefined) {
            return
        }
        for (const entry of [...run.live]) {
            closeEntry(entry)
        }
    }
    if (budgetSignal.aborted) {
        closeConnecting()
        return () => {}
    }
    budgetSignal.addEventListener('abort', closeConnecting, { once: true })
    return () => budgetSignal.removeEventListener('abort', closeConnecting)
}

export type BuiltServerClient = { transport: LibraryTransport, client: MCPClient }

export type CreatedServerClient<T> =
    | { ok: true, value: T, client: MCPClient, transport: LibraryTransport }
    | { ok: false, error: unknown, failure: TransportFailure | null, transport: LibraryTransport | null }

/**
 * `null`: the run ended, Stop fired, the budget expired or the transport closed; nothing is stored.
 * `{refused: 'changed'}`: the server's definition changed since `stamp` was taken; nothing was built when it was
 * seen before `build`.
 */
export type CreateResult<T> = CreatedServerClient<T> | { refused: 'changed' } | null

export type CreateRunServerClientOptions<T> = {
    url: string
    entryId: string
    /** Taken with the ref's resolution, never read again here as the reference. */
    stamp: ServerStamp
    /** Synchronous; builds the transport and the client and sends nothing. */
    build: () => BuiltServerClient
    connect: (built: BuiltServerClient) => Promise<T>
    budget: AbortSignal
}

/** A function, so a flag read after an await is not narrowed by a check made before it. */
function runStopped(run: RunRecord, state: ToolLoopState, budget: AbortSignal): boolean {
    return run.ended || state.signal?.aborted === true || budget.aborted
}

export async function createRunServerClient<T>(
    state: ToolLoopState,
    options: CreateRunServerClientOptions<T>,
): Promise<CreateResult<T>> {
    // Everything up to `live.add` is synchronous: no invalidation can land between the compare and the add.
    const run = runs.get(state)
    if (run === undefined || runStopped(run, state, options.budget)) {
        return null
    }
    if (!sameStamp(readServerStamp(options.entryId, run.wsId), options.stamp)) {
        return { refused: 'changed' }
    }
    let built: BuiltServerClient
    try {
        built = options.build()
    } catch (error) {
        return { ok: false, error, failure: null, transport: null }
    }
    const entry: RunEntry = {
        run,
        url: options.url,
        entryId: options.entryId,
        client: built.client,
        transport: built.transport,
    }
    run.live.add(entry)

    const link = linkedAbort(state.signal, options.budget, built.transport.closedSignal)
    let raced: RaceOutcome<T> | null = null
    let thrown: { error: unknown } | null = null
    try {
        raced = await raceAbort(link.signal, () => options.connect(built), { label: 'Connecting a workspace server' })
    } catch (error) {
        thrown = { error }
    } finally {
        link.dispose()
    }

    run.live.delete(entry)
    if (runStopped(run, state, options.budget)) {
        closeEntry(entry)
        return null
    }
    if (!sameStamp(readServerStamp(options.entryId, run.wsId), options.stamp)) {
        closeEntry(entry)
        return { refused: 'changed' }
    }
    if (built.transport.closed) {
        closeEntry(entry)
        return null
    }
    if (thrown !== null) {
        const failure = built.transport.lastFailure()
        closeEntry(entry)
        return { ok: false, error: thrown.error, failure, transport: built.transport }
    }
    if (raced === null || !raced.settled) {
        closeEntry(entry)
        return null
    }
    const previous = run.clients.get(options.url)
    if (previous !== undefined) {
        closeEntry(previous)
    }
    run.clients.set(options.url, entry)
    return { ok: true, value: raced.value, client: built.client, transport: built.transport }
}

/** For dispatch only; never creates. Gives an entry only while its transport is open. */
export function getRunServerClient(
    state: ToolLoopState,
    url: string,
): { client: MCPClient, transport: LibraryTransport, entryId: string } | null {
    const run = runs.get(state)
    const entry = run?.clients.get(url)
    if (run === undefined || run.ended || entry === undefined || entry.transport.closed) {
        return null
    }
    return { client: entry.client, transport: entry.transport, entryId: entry.entryId }
}

/**
 * Without a scope the definition of the entry changed or it was removed: bumps the entry's epoch and closes
 * every client of it. With a scope, the entry was disabled in one workspace: bumps only that workspace's epoch
 * and closes only the clients of runs bound to it.
 */
export function invalidateServerClients(entryId: string, scope?: { workspaceId: string }): void {
    if (scope === undefined) {
        epochs.set(entryId, (epochs.get(entryId) ?? 0) + 1)
    } else {
        const key = wsKey(entryId, scope.workspaceId)
        wsEpochs.set(key, (wsEpochs.get(key) ?? 0) + 1)
    }
    for (const run of [...activeRuns]) {
        if (scope !== undefined && run.wsId !== scope.workspaceId) {
            continue
        }
        run.changed.add(entryId)
        for (const entry of [...run.live, ...run.clients.values()]) {
            if (entry.entryId === entryId) {
                closeEntry(entry)
            }
        }
    }
    for (const listener of [...invalidationListeners]) {
        detach('A workspace server invalidation listener failed', () => listener(entryId, scope))
    }
}

type InvalidationListener = (entryId: string, scope?: { workspaceId: string }) => void

const invalidationListeners = new Set<InvalidationListener>()

/**
 * Runs `listener` synchronously at the end of every `invalidateServerClients`, after the counters moved and the run's
 * clients closed, with the same scope. The workspace stdio owner ends its programs from here. Returns the remover.
 */
export function onServerInvalidated(listener: InvalidationListener): () => void {
    invalidationListeners.add(listener)
    return () => { invalidationListeners.delete(listener) }
}

/**
 * Whether the server `entryId` was invalidated (edited, removed, disabled in the run's workspace, or its workspace deleted)
 * at any point while the run's client set existed, even if it was re-enabled or restored since. False once the run ended.
 */
export function serverChangedInRun(state: ToolLoopState, entryId: string): boolean {
    const run = runs.get(state)
    return run !== undefined && !run.ended && run.changed.has(entryId)
}

/** The workspace the run is bound to while its client set exists; null once the run ended or when it never began one. */
export function runWorkspaceOf(state: ToolLoopState): string | null {
    const run = runs.get(state)
    return run === undefined || run.ended ? null : run.wsId
}
