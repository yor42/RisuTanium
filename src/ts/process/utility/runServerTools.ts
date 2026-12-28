import { language } from 'src/lang'
import { connectionKey } from '../../connections/keyAccess'
import { VaultKeyUnavailableError } from '../../connections/keyVaultStore.svelte'
import { getAllowPrivate } from '../../network/privateNetworkConsent'
import { nodeLibraryCaps } from '../../network/untrustedFetch'
import { hasServerLanConsent } from '../../network/mcpServerNetworkConsent'
import { isTauri as platformIsTauri } from '../../platform'
import { isAndroidTransport } from '../../storage/tauriByteTransport'
import { DBState } from '../../stores.svelte'
import { defHash } from '../mcp/library/mcpServerHash'
import {
    admitServerUrl, readServerList, vaultCarriers,
    type McpServerRecord,
} from '../mcp/library/mcpServerRecord'
import { bearerFor } from '../mcp/library/mcpOAuthStore'
import { createLibraryTransport, type BearerSource, type TransportFailure, type TransportSeams, type TransportSlot } from '../mcp/libraryTransport'
import { MCPClient } from '../mcp/mcplib'
import {
    armServerBudget, beginRunServerClients, createRunServerClient, getRunServerClient, readServerStamp,
    type CreateResult, type ServerStamp,
} from '../mcp/runServerClients'
import { programStartMs, readMcpLimits } from '../mcp/mcpLimits'
import { admitTools } from '../mcp/serverToolText'
import { nodeProgramState } from '../mcp/nodePrograms'
import { workspaceSpawnHash, type WorkspaceStdioSpec } from '../mcp/stdioSpec'
import type { WorkspaceStdioListing } from '../mcp/workspaceStdio'
import { CHECKLIST_TOOL } from '../mcp/checklistclient'
import { DELEGATE_TOOL } from '../mcp/delegateclient'
import { READ_SKILL_TOOL, WORKSPACE_TOOLS } from '../mcp/workspaceclient'
import { buildWorkspaceServerUrl } from '../mcp/workspaceServerUrl'
import type { ToolLoopState } from '../request/toolLoop'
import { resolveMcpRefs, type ResolvedMcpRef } from './workspace/workspaceConfig'
import { LOOSE_SCOPE } from './library/looseRun'
import { looseConfig } from './library/looseTools.svelte'
import type { AdvertisedTool } from './advertisedFor'

/**
 * The tools the HTTP servers enabled in a run's workspace offer to that run. The listing runs once per send, after the run's
 * loop state exists and before any workspace text is read, so the tool set is fixed first. Every server connects through a
 * client that belongs to the run (`runServerClients`), in parallel under one budget; the order of tools, notices and caps is
 * always the order of the workspace's references. It never throws: a server that cannot be listed gives a notice and no tools.
 */

export type ServerNotice = { key: string, text: string }

export type ServerListing = { tools: AdvertisedTool[], notices: ServerNotice[] }

export type ServerListingSeams = {
    isTauri?: boolean
    /** Whether stdio servers could run here; the default is the desktop app. */
    desktop?: boolean
    connectionKey?: (carrier: Parameters<typeof connectionKey>[0]) => Promise<string>
    fetch?: TransportSeams['fetch']
    budgetMs?: number
}

type OfferedRef = {
    id: string
    name: string
    kind: McpServerRecord['kind']
    hash: string
    wsUrl: string | null
    stamp: ServerStamp
}

type PreparedRef = OfferedRef & {
    url: string
    origin: string
    slots: TransportSlot[]
    /** The OAuth access-token source, set only when the live record may use OAuth; it never carries a refresh token. */
    bearer: BearerSource | null
    /** Whether the record carries its own header or bearer key; read from the record's slots, never from a secret. */
    ownKey: boolean
}

type Prepared = { ok: true, ref: PreparedRef } | { ok: false, notice: ServerNotice | null }

/** Why an HTTP server cannot be connected to; `stopped` is the caller's own stop and says nothing about the server. */
export type HttpAccessCode = 'changed' | 'invalid' | 'needs-lan' | 'needs-consent' | 'public-http' | 'needs-secret' | 'secret-unavailable' | 'stopped'

export type HttpAccess =
    | { ok: true, url: string, rawUrl: string, origin: string, slots: TransportSlot[] }
    | { ok: false, code: HttpAccessCode }

/**
 * How HTTP servers are reached: `native` on the desktop and Android apps, `node` through the page's own server when it offers
 * the library route. On `node` the server alone judges private destinations (`privateProxy`); an OAuth-bound server gets
 * its bearer and refresh through the same route as on `native`.
 */
type ListingRoute = 'native' | 'node'

const WORKSPACE_TOOL_NAMES = [...WORKSPACE_TOOLS, READ_SKILL_TOOL].map((tool) => tool.name)

function workspaceConfigOf(workspaceId: string): unknown {
    if (workspaceId === LOOSE_SCOPE) {
        return looseConfig()
    }
    const list: unknown = DBState.db.utilityWorkspaces
    if (!Array.isArray(list)) {
        return undefined
    }
    const found = (list as unknown[]).find((item) => typeof item === 'object' && item !== null && (item as { id?: unknown }).id === workspaceId)
    return (found as { config?: unknown } | undefined)?.config
}

/**
 * Whether a resolved reference may offer its server. A workspace follows a definition the user edited since the enable; a tick
 * for chats without a workspace holds only for the definition it was made for.
 */
function mayOffer(workspaceId: string, resolved: ResolvedMcpRef): boolean {
    return resolved.state === 'ok' || (resolved.state === 'changed' && workspaceId !== LOOSE_SCOPE)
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

/**
 * Whether the workspace's enabled references offer `url` right now: the same test the listing applies (a first, resolvable
 * reference whose live record builds exactly this URL from its current definition hash). Synchronous, so a gate can judge it
 * with no await between the read and its decision.
 */
export function isServerOffered(workspaceId: string, url: string): boolean {
    for (const resolved of resolveMcpRefs(workspaceConfigOf(workspaceId), DBState.db.utilityMcpServers)) {
        if (resolved.shadowed || resolved.ref === null || resolved.current === undefined) {
            continue
        }
        if (!mayOffer(workspaceId, resolved)) {
            continue
        }
        const record = liveRecord(resolved.ref.id)
        if (record !== null && buildWorkspaceServerUrl({ kind: record.kind, id: record.id, hash: resolved.current.hash }) === url) {
            return true
        }
    }
    return false
}

export type WorkspaceStdioCandidate = { entryId: string, defHash: string, envSecrets: boolean }

/**
 * The stdio servers the workspace offers right now, by the listing's own filter (a first, resolvable reference in state ok
 * or changed whose live record is a stdio server), with the definition hash its URL names and whether the record has
 * `env` secret slots. Synchronous and read-only: it reads no secret.
 */
export function workspaceStdioCandidates(workspaceId: string): WorkspaceStdioCandidate[] {
    const found: WorkspaceStdioCandidate[] = []
    for (const resolved of resolveMcpRefs(workspaceConfigOf(workspaceId), DBState.db.utilityMcpServers)) {
        if (resolved.shadowed || resolved.ref === null || resolved.current === undefined) {
            continue
        }
        if (!mayOffer(workspaceId, resolved)) {
            continue
        }
        const record = liveRecord(resolved.ref.id)
        if (record === null || record.kind !== 'stdio') {
            continue
        }
        found.push({
            entryId: record.id,
            defHash: resolved.current.hash,
            envSecrets: (record.secrets ?? []).some((slot) => slot.use === 'env'),
        })
    }
    return found
}

/** The definition hash of the live record `entryId`, or null when it is gone, unreadable or held twice. Synchronous. */
export function stdioDefHashNow(entryId: string): string | null {
    const record = liveRecord(entryId)
    return record === null ? null : defHash(record)
}

export type WorkspaceStdioResolution =
    | { kind: 'ready', spec: WorkspaceStdioSpec, spawnHash: string, /** Null for a run without a workspace. */ workspaceName: string | null, serverName: string, stamp: ServerStamp }
    | { kind: 'needsSecret' | 'secretUnavailable' | 'changed' | 'stopped' }

/**
 * What one workspace stdio server starts with, from the live record in this workspace: the record must be enabled in the
 * workspace and its definition hash must equal `hash` (the one the URL names). The stamp is taken before the first await
 * (`stamp` when the caller took one at its own resolution), and every await is followed by the Stop and stamp checks. The
 * secret values of the record's `env` slots are read through `readKey`; a missing one is `needsSecret`, one the vault can no
 * longer decrypt `secretUnavailable`. The result is the only holder of the values, and the caller drops it after the spawn.
 */
export async function resolveWorkspaceStdio(input: {
    workspaceId: string
    entryId: string
    hash: string
    stamp?: ServerStamp
    signal: AbortSignal | null
    readKey?: (carrier: Parameters<typeof connectionKey>[0]) => Promise<string>
}): Promise<WorkspaceStdioResolution> {
    const { workspaceId, entryId, hash } = input
    const readKey = input.readKey ?? connectionKey
    const stamp = input.stamp ?? readServerStamp(entryId, workspaceId)
    const gone = () => input.signal?.aborted === true
    const moved = () => {
        const now = readServerStamp(entryId, workspaceId)
        return now.epoch !== stamp.epoch || now.wsEpoch !== stamp.wsEpoch
    }
    const ref = resolveMcpRefs(workspaceConfigOf(workspaceId), DBState.db.utilityMcpServers)
        .find((resolved) => !resolved.shadowed && resolved.ref !== null && resolved.ref.id === entryId)
    const record = liveRecord(entryId)
    if (gone()) {
        return { kind: 'stopped' }
    }
    if (ref === undefined || !mayOffer(workspaceId, ref) || record === null || record.kind !== 'stdio'
        || record.stdio === undefined || defHash(record) !== hash || ref.current?.hash !== hash || moved()) {
        return { kind: 'changed' }
    }
    const plainEnv = record.stdio.env.map(([name, value]): [string, string] => [name, value])
    const secretEnv: [string, string][] = []
    for (const slot of record.secrets ?? []) {
        if (slot.use !== 'env') {
            continue
        }
        const carrier = vaultCarriers(DBState.db).find((candidate) => candidate.id === slot.id)
        let value = ''
        if (carrier !== undefined) {
            try {
                value = await readKey(carrier)
            } catch (error) {
                if (gone()) {
                    return { kind: 'stopped' }
                }
                return { kind: error instanceof VaultKeyUnavailableError ? 'secretUnavailable' : 'needsSecret' }
            }
        }
        if (gone()) {
            return { kind: 'stopped' }
        }
        if (moved()) {
            return { kind: 'changed' }
        }
        if (value.trim() === '') {
            return { kind: 'needsSecret' }
        }
        secretEnv.push([slot.slot, value])
    }
    if (stdioDefHashNow(entryId) !== hash) {
        return { kind: 'changed' }
    }
    const workspace = (Array.isArray(DBState.db.utilityWorkspaces) ? DBState.db.utilityWorkspaces : []).find((item) => item.id === workspaceId)
    return {
        kind: 'ready',
        spec: { command: record.stdio.command, args: [...record.stdio.args], plainEnv, secretEnv },
        spawnHash: workspaceSpawnHash(hash, secretEnv),
        workspaceName: workspaceId === LOOSE_SCOPE ? null : typeof workspace?.name === 'string' ? workspace.name : workspaceId,
        serverName: record.name,
        stamp,
    }
}

function notice(key: string, text: string): ServerNotice {
    return { key, text }
}

function stampChanged(ref: OfferedRef, workspaceId: string): boolean {
    const now = readServerStamp(ref.id, workspaceId)
    return now.epoch !== ref.stamp.epoch || now.wsEpoch !== ref.stamp.wsEpoch
}

function failureNotice(ref: OfferedRef, failure: TransportFailure | null, route: ListingRoute, ownKey: boolean): ServerNotice {
    const servers = language.utility.servers
    if (failure === 'redirect-refused') {
        return notice(`redirectRefused:${ref.id}`, servers.redirectRefused(ref.name))
    }
    if (failure === 'blocked-private') {
        return route === 'node'
            ? notice(`needsServerLan:${ref.id}`, servers.needsServerLan(ref.name))
            : notice(`needsLan:${ref.id}`, servers.needsLan(ref.name))
    }
    if (failure === 'auth-required') {
        if (route === 'node') {
            // A server with its own key was refused for that key, so a sign-in is no remedy; only a server with no key of its
            // own can be waiting for one.
            return ownKey
                ? notice(`keyRejected:${ref.id}`, servers.keyRejected(ref.name))
                : notice(`needsSignIn:${ref.id}`, servers.needsSignIn(ref.name))
        }
        return notice(`needsSignIn:${ref.id}`, servers.needsSignIn(ref.name))
    }
    if (failure === 'secret-unavailable') {
        return notice(`secretUnavailable:${ref.id}`, servers.secretUnavailable(ref.name))
    }
    return notice(`unreachable:${ref.id}`, servers.unreachable(ref.name))
}

function changedNotice(ref: OfferedRef): ServerNotice {
    return notice(`serverChanged:${ref.id}`, language.utility.servers.serverChanged(ref.name))
}

/**
 * The notice a stdio server's listing outcome gives, or null for none. A refusal the user gave on this run and the restore
 * seal say nothing; the decline is shown only on the later runs that skip the question.
 */
function stdioListingNotice(workspaceId: string, ref: OfferedRef, outcome: Exclude<WorkspaceStdioListing['kind'], 'tools'>, seconds: number): ServerNotice | null {
    const servers = language.utility.servers
    switch (outcome) {
        case 'declined':
        case 'sealed':
        case 'stopped':
            return null
        case 'declinedEarlier':
            return notice(`declinedOnPage:${ref.id}`, (workspaceId === LOOSE_SCOPE ? servers.declinedTick : servers.declinedOnPage)(ref.name))
        case 'changed':
            return changedNotice(ref)
        case 'timedOut':
            return notice(`timedOut:${ref.id}`, servers.timedOut(ref.name, seconds))
        case 'needsSecret':
            return notice(`needsSecret:${ref.id}`, servers.needsSecret(ref.name))
        case 'secretUnavailable':
            return notice(`secretUnavailable:${ref.id}`, servers.secretUnavailable(ref.name))
        case 'desktop':
            return notice(`desktopOnly:${ref.id}`, servers.desktopOnly(ref.name))
        case 'notInstalled':
            return notice(`notInstalled:${ref.id}`, servers.notInstalled(ref.name, liveRecord(ref.id)?.stdio?.command ?? ''))
        case 'notAllowed':
            return notice(`notAllowed:${ref.id}`, servers.notAllowed(ref.name))
        case 'hostBusy':
            return notice(`hostBusy:${ref.id}`, servers.hostBusy(ref.name))
        default:
            return notice(`unreachable:${ref.id}`, servers.unreachable(ref.name))
    }
}

export async function listWorkspaceServerTools(
    input: { mode: 'utility' | 'hybrid', workspaceId: string, toolLoop: ToolLoopState, reservedNames?: ReadonlySet<string> },
    seams: ServerListingSeams = {},
): Promise<ServerListing> {
    const notices: ServerNotice[] = []
    const tools: AdvertisedTool[] = []
    try {
        await listInto(input.workspaceId, input.toolLoop, seams, tools, notices, input.reservedNames)
    } catch (error) {
        console.error('Utility: Failed to list the workspace servers:', error)
        return { tools: [], notices }
    }
    return { tools, notices }
}

async function listInto(workspaceId: string, toolLoop: ToolLoopState, seams: ServerListingSeams, tools: AdvertisedTool[], notices: ServerNotice[], reservedNames?: ReadonlySet<string>): Promise<void> {
    const servers = language.utility.servers
    const tauri = seams.isTauri ?? platformIsTauri
    const desktop = seams.desktop ?? (tauri && !isAndroidTransport())
    const readKey = seams.connectionKey ?? connectionKey
    const stopped = () => toolLoop.signal?.aborted === true

    beginRunServerClients(toolLoop, workspaceId)

    // Resolution, the stamp and the URL come from one synchronous step: nothing can change between them.
    const offered: OfferedRef[] = []
    let unavailable = false
    for (const resolved of resolveMcpRefs(workspaceConfigOf(workspaceId), DBState.db.utilityMcpServers)) {
        if (resolved.shadowed || resolved.ref === null) {
            continue
        }
        const record = mayOffer(workspaceId, resolved) ? liveRecord(resolved.ref.id) : null
        if (record === null || resolved.current === undefined) {
            unavailable = true
            continue
        }
        const hash = resolved.current.hash
        offered.push({
            id: record.id,
            name: record.name,
            kind: record.kind,
            hash,
            wsUrl: buildWorkspaceServerUrl({ kind: record.kind, id: record.id, hash }),
            stamp: readServerStamp(record.id, workspaceId),
        })
    }
    if (unavailable) {
        notices.push(notice('unavailableEntry', workspaceId === LOOSE_SCOPE ? servers.unavailableTick : servers.unavailableEntry))
    }

    const prepared: Array<{ ref: OfferedRef, result: Prepared }> = []
    // Every server that is listed, in reference order across both kinds; `prep` indexes `prepared`, -1 marks a stdio server.
    const order: Array<{ ref: OfferedRef, prep: number }> = []
    let appOnly = false
    const caps = tauri ? null : await nodeLibraryCaps()
    const limits = await readMcpLimits()
    if (stopped()) {
        return
    }
    const route: ListingRoute | null = tauri ? 'native' : caps !== null ? 'node' : null
    const privateProxy = caps?.privateProxy === true
    for (const ref of offered) {
        if (stopped()) {
            return
        }
        if (ref.kind === 'stdio') {
            if (route === 'node') {
                // A Node server with programs on runs them. Otherwise the library hides them, so the listing says nothing.
                const programs = await nodeProgramState()
                if (stopped()) {
                    return
                }
                if (programs === 'on') {
                    order.push({ ref, prep: -1 })
                }
                continue
            }
            if (!desktop) {
                notices.push(notice(`desktopOnly:${ref.id}`, servers.desktopOnly(ref.name)))
            }
            else {
                order.push({ ref, prep: -1 })
            }
            continue
        }
        if (route === null) {
            appOnly = true
            continue
        }
        const result = await prepareHttpRef(ref, workspaceId, toolLoop, readKey, route, privateProxy)
        if (stopped()) {
            return
        }
        order.push({ ref, prep: prepared.length })
        prepared.push({ ref, result })
    }
    if (appOnly) {
        notices.push(notice('appOnly', servers.appOnly))
    }

    // The HTTP phase: every client connects in parallel under one budget. Each call's synchronous prefix (the stamp compare,
    // the build and the live registration) runs before the next call starts.
    const budget = new AbortController()
    const timer = setTimeout(() => budget.abort(), seams.budgetMs ?? limits.startSeconds * 1000)
    const disarm = armServerBudget(toolLoop, budget.signal)
    type Created = CreateResult<unknown[]>
    const created: Array<Created | 'skipped'> = []
    try {
        const pending: Array<Promise<Created | 'skipped'>> = []
        for (const { result } of prepared) {
            if (result.ok === false) {
                pending.push(Promise.resolve('skipped'))
                continue
            }
            const target = result.ref
            pending.push(createRunServerClient<unknown[]>(toolLoop, {
                url: target.wsUrl ?? '',
                entryId: target.id,
                stamp: target.stamp,
                build: () => {
                    const transport = createLibraryTransport({
                        origin: target.origin,
                        slots: target.slots,
                        bearer: target.bearer ?? undefined,
                        allowPrivate: route === 'node'
                            ? async () => privateProxy
                            : async () => (await getAllowPrivate()) || await hasServerLanConsent(target.id, target.url),
                    }, { fetch: seams.fetch, isTauri: tauri })
                    return { transport, client: new MCPClient(target.url, { send: transport.send, oauth: 'off' }) }
                },
                connect: async ({ client }) => {
                    await client.checkHandshake()
                    return await client.getToolList()
                },
                budget: budget.signal,
            }).catch((): Created => null))
        }
        created.push(...await Promise.all(pending))
    } finally {
        clearTimeout(timer)
        disarm()
        // The transport holds its own copy of the values; none stays here, whatever each client's outcome.
        for (const { result } of prepared) {
            if (result.ok) {
                result.ref.slots = []
            }
        }
    }
    const budgetExpired = budget.signal.aborted
    // A Stop closes the stored clients itself; reporting them as changed would be false.
    if (stopped()) {
        return
    }

    // The stdio phase runs after the HTTP phase, one server at a time. A server's consent has no budget; its own budget
    // starts once the workspace admitted it, so a prompt left open never uses it up.
    const stdioResults = new Map<string, WorkspaceStdioListing>()
    const stdioSeconds = new Map<string, number>()
    if (order.some((item) => item.prep < 0)) {
        const { listWorkspaceStdio } = await import('../mcp/workspaceStdio')
        for (const { ref, prep } of order) {
            if (prep >= 0) {
                continue
            }
            if (stopped()) {
                return
            }
            if (ref.wsUrl === null) {
                stdioResults.set(ref.id, { kind: 'failed' })
                continue
            }
            const startMs = programStartMs(ref.wsUrl, limits)
            stdioSeconds.set(ref.id, startMs / 1000)
            const result = await listWorkspaceStdio(
                ref.wsUrl,
                { toolLoop, workspaceId, stamp: ref.stamp, budgetMs: seams.budgetMs ?? startMs },
                { desktop, connectionKey: readKey },
            )
            if (stopped()) {
                return
            }
            stdioResults.set(ref.id, result)
        }
    }

    // Results in reference order, so the caps and the name collisions never depend on which server answered first.
    // A name that an approved script of this run already holds is taken too, so the script wins over a server tool.
    // Without a workspace its file tools are not offered, so a server may use their names.
    const taken = new Set<string>([...(workspaceId === LOOSE_SCOPE ? [READ_SKILL_TOOL.name] : WORKSPACE_TOOL_NAMES), CHECKLIST_TOOL.name, DELEGATE_TOOL.name, ...(reservedNames ?? [])])
    let overRunCap = 0
    const offer = (ref: OfferedRef, value: unknown[]): void => {
        const admitted = admitTools(value, taken, limits.toolsPerReply - tools.length, limits.toolsPerServer)
        if (admitted.skipped > 0) {
            notices.push(notice(`skippedTools:${ref.id}`, servers.skippedTools(ref.name, admitted.skipped)))
        }
        if (admitted.overServerCap > 0) {
            notices.push(notice(`serverCap:${ref.id}`, servers.serverCap(ref.name, admitted.overServerCap, limits.toolsPerServer)))
        }
        overRunCap += admitted.overRunCap
        for (const tool of admitted.tools) {
            tools.push({ name: tool.name, description: tool.description, inputSchema: tool.inputSchema, mcpURL: ref.wsUrl })
        }
    }
    for (const { ref, prep } of order) {
        if (prep < 0) {
            const listed = stdioResults.get(ref.id)
            if (listed === undefined) {
                continue
            }
            if (listed.kind === 'tools') {
                // A listing never offers a server whose stamp changed after it listed; one that idled out or closed still offers
                // its tools, and its next call starts it again.
                if (stampChanged(ref, workspaceId)) {
                    notices.push(changedNotice(ref))
                    continue
                }
                offer(ref, listed.tools)
                continue
            }
            const stdioNotice = stdioListingNotice(workspaceId, ref, listed.kind, stdioSeconds.get(ref.id) ?? limits.startSeconds)
            if (stdioNotice !== null) {
                notices.push(stdioNotice)
            }
            continue
        }
        const { result } = prepared[prep]
        if (result.ok === false) {
            if (result.notice !== null) {
                notices.push(result.notice)
            }
            continue
        }
        const outcome = created[prep]
        if (outcome === 'skipped') {
            continue
        }
        if (outcome === null) {
            if (stopped()) {
                continue
            }
            notices.push(budgetExpired ? notice(`timedOut:${ref.id}`, servers.timedOut(ref.name, limits.startSeconds)) : changedNotice(ref))
            continue
        }
        if ('refused' in outcome) {
            notices.push(changedNotice(ref))
            continue
        }
        if (outcome.ok === false) {
            notices.push(failureNotice(ref, outcome.failure, route ?? 'native', result.ref.ownKey))
            continue
        }
        // A server whose client was closed after it settled (an edit or a disable during the later servers' waits) offers nothing.
        if (ref.wsUrl === null || getRunServerClient(toolLoop, ref.wsUrl) === null) {
            notices.push(changedNotice(ref))
            continue
        }
        offer(ref, outcome.value)
    }
    if (overRunCap > 0) {
        notices.push(notice('runCap', servers.runCap(overRunCap, limits.toolsPerReply)))
    }
}

/**
 * The address and key checks of one HTTP server: the live record, the consent, the address and the slot values, then the
 * definition again. Every await is followed by the `stopped` and `stale` checks. It gives no sign-in source and no notice.
 */
export async function prepareHttpAccess(input: {
    id: string
    /** The definition hash the caller admits. */
    hash: string
    stopped: () => boolean
    /** Whether something already says the server changed, besides its definition hash. */
    stale: () => boolean
    privateAllowed: (rawUrl: string) => Promise<boolean>
    readKey: (carrier: Parameters<typeof connectionKey>[0]) => Promise<string>
}): Promise<HttpAccess> {
    const no = (code: HttpAccessCode): HttpAccess => ({ ok: false, code })
    const record = liveRecord(input.id)
    if (input.stale() || record === null || record.kind !== 'http') {
        return no('changed')
    }
    const rawUrl = record.http?.url
    if (typeof rawUrl !== 'string') {
        return no('invalid')
    }

    const lan = await input.privateAllowed(rawUrl)
    if (input.stopped()) {
        return no('stopped')
    }
    if (input.stale()) {
        return no('changed')
    }
    let admission = admitServerUrl(rawUrl, lan)
    if (admission.ok === false && admission.reason === 'needs-consent') {
        // An http host name needs the user's yes for this server and origin; no general permission covers it.
        const confirmed = await hasServerLanConsent(input.id, rawUrl)
        if (input.stopped()) {
            return no('stopped')
        }
        if (input.stale()) {
            return no('changed')
        }
        admission = admitServerUrl(rawUrl, lan, confirmed)
    }
    if (admission.ok === false) {
        if (admission.reason === 'needs-lan' || admission.reason === 'needs-consent') {
            return no(admission.reason)
        }
        return no(admission.reason === 'public-http' ? 'public-http' : 'invalid')
    }

    const slots: TransportSlot[] = []
    for (const slot of record.secrets ?? []) {
        if (slot.use !== 'header' && slot.use !== 'bearer') {
            continue
        }
        const carrier = vaultCarriers(DBState.db).find((candidate) => candidate.id === slot.id)
        let value = ''
        if (carrier !== undefined) {
            try {
                value = await input.readKey(carrier)
            } catch (error) {
                if (input.stopped()) {
                    return no('stopped')
                }
                return no(error instanceof VaultKeyUnavailableError ? 'secret-unavailable' : 'needs-secret')
            }
        }
        if (input.stopped()) {
            return no('stopped')
        }
        if (input.stale()) {
            return no('changed')
        }
        if (value.trim() === '') {
            return no('needs-secret')
        }
        slots.push({ use: slot.use, header: slot.header, value })
    }

    const again = liveRecord(input.id)
    if (again === null || defHash(again) !== input.hash) {
        return no('changed')
    }
    let origin: string
    try {
        origin = new URL(admission.url).origin
    } catch {
        return no('invalid')
    }
    return { ok: true, url: admission.url, rawUrl, origin, slots }
}

export type StdioAccess =
    | { ok: true, spec: WorkspaceStdioSpec }
    | { ok: false, code: HttpAccessCode }

/**
 * The key checks of one local program server picked for a run nobody watches: the live record, the values of its `env`
 * slots by the same rules as `resolveWorkspaceStdio`, then the definition again. Every await is followed by the `stopped`
 * and `stale` checks. The result is the only holder of the values. No workspace takes part and nothing is asked.
 */
export async function prepareStdioAccess(input: {
    id: string
    /** The definition hash the caller admits. */
    hash: string
    stopped: () => boolean
    /** Whether something already says the server changed, besides its definition hash. */
    stale: () => boolean
    readKey: (carrier: Parameters<typeof connectionKey>[0]) => Promise<string>
}): Promise<StdioAccess> {
    const no = (code: HttpAccessCode): StdioAccess => ({ ok: false, code })
    const record = liveRecord(input.id)
    if (input.stale() || record === null || record.kind !== 'stdio' || record.stdio === undefined || defHash(record) !== input.hash) {
        return no('changed')
    }
    const plainEnv = record.stdio.env.map(([name, value]): [string, string] => [name, value])
    const secretEnv: [string, string][] = []
    for (const slot of record.secrets ?? []) {
        if (slot.use !== 'env') {
            continue
        }
        const carrier = vaultCarriers(DBState.db).find((candidate) => candidate.id === slot.id)
        let value = ''
        if (carrier !== undefined) {
            try {
                value = await input.readKey(carrier)
            } catch (error) {
                if (input.stopped()) {
                    return no('stopped')
                }
                return no(error instanceof VaultKeyUnavailableError ? 'secret-unavailable' : 'needs-secret')
            }
        }
        if (input.stopped()) {
            return no('stopped')
        }
        if (input.stale()) {
            return no('changed')
        }
        if (value.trim() === '') {
            return no('needs-secret')
        }
        secretEnv.push([slot.slot, value])
    }
    if (stdioDefHashNow(input.id) !== input.hash) {
        return no('changed')
    }
    return { ok: true, spec: { command: record.stdio.command, args: [...record.stdio.args], plainEnv, secretEnv } }
}

/**
 * Everything one HTTP server of a workspace needs before its client may be built (`prepareHttpAccess`), with the server's
 * notice for each refusal and the sign-in source. A change made meanwhile skips the server with a notice; the guard that
 * decides is `createRunServerClient`'s own stamp compare.
 */
async function prepareHttpRef(
    ref: OfferedRef,
    workspaceId: string,
    toolLoop: ToolLoopState,
    readKey: (carrier: Parameters<typeof connectionKey>[0]) => Promise<string>,
    route: ListingRoute,
    privateProxy: boolean,
): Promise<Prepared> {
    const servers = language.utility.servers
    const skip = (notice_: ServerNotice | null): Prepared => ({ ok: false, notice: notice_ })
    const invalid = () => skip(notice(`invalidAddress:${ref.id}`, servers.invalidAddress(ref.name)))

    if (ref.wsUrl === null) {
        return invalid()
    }
    const access = await prepareHttpAccess({
        id: ref.id,
        hash: ref.hash,
        stopped: () => toolLoop.signal?.aborted === true,
        stale: () => stampChanged(ref, workspaceId),
        // On a Node page the page's own toggle and consent do not apply; the server's `privateProxy` decides.
        privateAllowed: async (rawUrl) => route === 'node' ? privateProxy : (await getAllowPrivate()) || await hasServerLanConsent(ref.id, rawUrl),
        readKey,
    })
    if (access.ok === false) {
        switch (access.code) {
            case 'stopped': return skip(null)
            case 'changed': return skip(changedNotice(ref))
            case 'invalid': return invalid()
            case 'needs-lan': return skip(route === 'node'
                ? notice(`needsServerLan:${ref.id}`, servers.needsServerLan(ref.name))
                : notice(`needsLan:${ref.id}`, servers.needsLan(ref.name)))
            case 'needs-consent': return skip(notice(`needsConsent:${ref.id}`, servers.needsConsent(ref.name)))
            case 'public-http': return skip(notice(`publicHttp:${ref.id}`, servers.publicHttp(ref.name)))
            case 'secret-unavailable': return skip(notice(`secretUnavailable:${ref.id}`, servers.secretUnavailable(ref.name)))
            case 'needs-secret': return skip(notice(`needsSecret:${ref.id}`, servers.needsSecret(ref.name)))
        }
    }
    // The bearer source is built only after the definition recheck, from the live stored address it must still equal at
    // every `current` and `renew`.
    const bearer = bearerFor(ref.id, access.rawUrl)
    return { ok: true, ref: { ...ref, url: access.url, origin: access.origin, slots: access.slots, bearer, ownKey: access.slots.length > 0 } }
}
