import { isNodeServer, isTauri } from '../../../platform'
import { withinLimit } from '../../../storage/requestLimit'
import { isRunnerPage } from '../../utility/schedules/runnerPage'
import { isPlainObject } from '../../utility/workspace/workspacePolicy'
import { linkedAbort } from '../../abortRace'

/**
 * The page's requests to the Node server's `/api/mcp-oauth/*` routes, where the server keeps the newest refresh token of
 * each sign-in and renews one at a time. Requests only: this module reads no slot and writes none, and it never names a
 * provider address. Nothing is logged, and no token reaches an address or an error.
 */

const TOKEN_LIMIT_MS = 65_000
const FORGET_LIMIT_MS = 10_000

/** A sign-in as the server names it: its five fields, and the refresh token the page holds (may be empty for a copy). */
export type NodeSignInItem = {
    id: string
    url: string
    clientId: string
    tokenUrl: string
    at: number
    refresh: string
}

export type NodeTokenRequest = NodeSignInItem & { secret: string, stale?: string }

export type NodeTokenAnswer =
    | { kind: 'token', token: string, minted: boolean, expiresInMs: number | null, lifetimeMs: number, refresh?: string }
    | { kind: 'dead' }
    | { kind: 'refused' }
    | { kind: 'retry' }

export type NodeSyncChange = { id: string, refresh: string } | { id: string, dead: true }

/** Where the requests go; the defaults are the page's own origin, `fetch` and auth. */
export type NodeTokenSource = {
    origin?: string
    fetch?: (url: string, init: RequestInit) => Promise<Response>
    authHeader?: () => Promise<string>
}

let testSource: NodeTokenSource = {}

/** Test seam: replaces where the requests go. */
export function setNodeTokenSourceForTests(source?: NodeTokenSource): void {
    testSource = source ?? {}
}

/**
 * Whether this page is served by a Node server that sends MCP requests and keeps sign-ins. Never rejects. The platform is
 * read without a lazy import, so a caller that does not wait adds none beside the listing's own.
 */
export async function nodeTokensAvailable(): Promise<boolean> {
    try {
        if (isTauri || !isNodeServer) {
            return false
        }
        const { nodeCaps } = await import('../../../storage/nodeStorage')
        const caps = await nodeCaps()
        return caps.libraryProxy && caps.mcpTokens === true
    } catch {
        return false
    }
}

type Answer = { status: number, body: Record<string, unknown> }

/** One POST; null when it failed in transit, passed the limit or the answer is not JSON. */
async function post(route: 'token' | 'sync' | 'forget', payload: unknown, limitMs: number, signal?: AbortSignal): Promise<Answer | null> {
    const source = testSource
    try {
        return await withinLimit(limitMs, async (limit) => {
            const auth = await (source.authHeader ?? (async () => (await import('../../../storage/nodeStorage')).nodeServerAuthHeader()))()
            const linked = linkedAbort(limit, signal)
            try {
                linked.signal.throwIfAborted()
                const doFetch = source.fetch ?? ((url, init) => globalThis.fetch(url, init))
                const response = await doFetch(`${source.origin ?? ''}/api/mcp-oauth/${route}`, {
                    method: 'POST',
                    cache: 'no-store',
                    headers: { 'content-type': 'application/json', 'risu-auth': auth },
                    body: JSON.stringify(payload),
                    signal: linked.signal,
                })
                const body: unknown = await response.json()
                return { status: response.status, body: isPlainObject(body) ? body : {} }
            } finally {
                linked.dispose()
            }
        })
    } catch {
        return null
    }
}

function isDuration(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

function isExpiry(value: unknown): value is number | null {
    return value === null || isDuration(value)
}

function isOptionalText(value: unknown): value is string | undefined {
    return value === undefined || (typeof value === 'string' && value !== '')
}

/** One access token for `request`. Anything unexpected is `retry`: only the server's `dead` answer may end a sign-in. */
export async function requestNodeToken(request: NodeTokenRequest, signal: AbortSignal): Promise<NodeTokenAnswer> {
    const answer = await post('token', request, TOKEN_LIMIT_MS, signal)
    if (answer === null) {
        return { kind: 'retry' }
    }
    const { status, body } = answer
    if (status === 409 && body.code === 'mcp-oauth-dead') {
        return { kind: 'dead' }
    }
    if (status === 409 && body.code === 'mcp-oauth-refused') {
        return { kind: 'refused' }
    }
    const { token, minted, expiresInMs, lifetimeMs, refresh } = body
    if (status !== 200 || typeof token !== 'string' || token === '' || typeof minted !== 'boolean'
        || !isExpiry(expiresInMs) || !isDuration(lifetimeMs)
        || !isOptionalText(refresh)) {
        return { kind: 'retry' }
    }
    return { kind: 'token', token, minted, expiresInMs, lifetimeMs, ...(refresh === undefined ? {} : { refresh }) }
}

function syncChange(value: unknown): NodeSyncChange | null {
    if (!isPlainObject(value) || typeof value.id !== 'string') {
        return null
    }
    if (value.dead === true) {
        return { id: value.id, dead: true }
    }
    return typeof value.refresh === 'string' && value.refresh !== '' ? { id: value.id, refresh: value.refresh } : null
}

/** The changes the server asks of the page for `items`; none when the request fails. Never rejects. */
export async function requestNodeSync(items: NodeSignInItem[], sweep: boolean, limitMs: number): Promise<NodeSyncChange[]> {
    const answer = await post('sync', { entries: items, sweep }, limitMs)
    if (answer === null || answer.status !== 200 || !Array.isArray(answer.body.entries)) {
        return []
    }
    return (answer.body.entries as unknown[]).map(syncChange).filter((change): change is NodeSyncChange => change !== null)
}

/**
 * Ends the server's copy of every sign-in of `id` but the one made at `keepAt`; `signIn` also replaces an unreadable
 * server file. Does nothing on a page without the route and on the runner page. Never rejects.
 */
export async function forgetNodeTokens(id: string, keepAt?: number, signIn?: true): Promise<void> {
    if (isRunnerPage() || !(await nodeTokensAvailable())) {
        return
    }
    await post('forget', { id, ...(keepAt === undefined ? {} : { keepAt }), ...(signIn === undefined ? {} : { signIn }) }, FORGET_LIMIT_MS)
}
