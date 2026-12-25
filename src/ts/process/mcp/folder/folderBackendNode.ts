import { getPageStorageMode } from '../../../storage/pageStorageMode'
import { withinLimit } from '../../../storage/requestLimit'
import { transportKind } from '../../../storage/tauriByteTransport'
import { nodeWorkspaceCanon, parseNodeWorkspaceCanon } from '../../utility/nodeWorkspace/nodeWorkspaceAddress'
import type { FolderAddress, FolderBackend, FolderFailure, FolderResult, FolderUnknown, FolderWriteResult } from './folderBackend'
import {
    addressArgs, asFields, failure, folderWriteArgs, isCode, parseCheckRoot, parseFlushed, parseHash, parseList, parseReadMany, parseRemoveTemp, parseWalk,
    UNKNOWN, type FolderCode,
} from './folderWireParse'

/**
 * The folder backend of a Node-served page: the assistant workspace on the server, over the `fs/*` routes. A root is the
 * canon `node-workspace:<uuid>` and nothing else; a handle, a pick, a retain or a forget has no meaning here and answers
 * `folder-unsupported` without a request, and any other root answers `invalid` without one. The server names every refusal
 * by code; an answer that names none is `io` for a read and leaves a write's outcome `unknown`. A request that passes the
 * page's time limit (`setNodeFolderRequestLimit`, the runner page only) is one that failed in transit.
 */

const WRITE_ARGS_HEADER = 'x-risu-folder-args'
const UNSUPPORTED: FolderFailure = { ok: false, code: 'folder-unsupported' }
const INVALID: FolderFailure = { ok: false, code: 'invalid' }
const IO_FAILURE: FolderFailure = { ok: false, code: 'io' }
const NOT_CONSENTED: FolderFailure = { ok: false, code: 'not-consented' }

/** Where the Node backend sends its requests; the defaults are the page's own origin, `fetch` and auth. */
export type NodeFolderSource = {
    origin?: string
    fetch?: (url: string, init: RequestInit) => Promise<Response>
    authHeader?: () => Promise<string>
}

let testSource: NodeFolderSource | undefined

/** Test seam: the source of every Node backend made without its own deps, and of `readBoundWorkspaceIds`. */
export function setNodeFolderSourceForTests(source?: NodeFolderSource): void {
    testSource = source
    heldWorkspaces.clear()
}

let requestLimitMs: number | null = null

/**
 * The longest every request of this module may take from now on, the reading of its answer included; null is no limit. Only
 * the start-up of the runner page sets one: nobody is there to end a run whose folder never answers, and such a run would hold
 * back every schedule. The server may still finish a write whose request was given up.
 */
export function setNodeFolderRequestLimit(ms: number | null): void {
    requestLimitMs = ms
}

/** Whether this page is served by the Node server and is not a Tauri shell. */
export function nodeFolderPage(): boolean {
    return !!(globalThis as typeof globalThis & { __NODE__?: boolean }).__NODE__ && transportKind() === 'other'
}

/** Whether the assistant workspace can be used on this page: a Node page on store2 whose server offers it. Never rejects. */
export async function nodeWorkspaceAvailable(): Promise<boolean> {
    try {
        if (!nodeFolderPage() || getPageStorageMode().kind !== 'store2') {
            return false
        }
        const { nodeCaps } = await import('src/ts/storage/nodeStorage')
        return (await nodeCaps()).workspace
    } catch {
        return false
    }
}

type Wire = { status: number, response: Response }

function sourceOf(deps: NodeFolderSource | undefined): NodeFolderSource {
    return deps ?? testSource ?? {}
}

/**
 * One request to `/api/workspace<path>` with the page's auth; null when it failed in transit or passed the limit. Every request
 * of this module goes through here. With a limit the body is read here, so that the limit covers it, and handed on in memory.
 */
async function send(deps: NodeFolderSource | undefined, method: string, path: string, headers: Record<string, string>, body?: BodyInit): Promise<Wire | null> {
    const source = sourceOf(deps)
    try {
        return await withinLimit(requestLimitMs, async (signal) => {
            const auth = await (source.authHeader ?? (async () => (await import('src/ts/storage/nodeStorage')).nodeServerAuthHeader()))()
            // A write already reported as unknown must not be sent afterwards.
            signal?.throwIfAborted()
            const doFetch = source.fetch ?? ((url, init) => globalThis.fetch(url, init))
            const response = await doFetch(`${source.origin ?? ''}/api/workspace${path}`, {
                method, cache: 'no-store', headers: { ...headers, 'risu-auth': auth }, ...(body === undefined ? {} : { body }), ...(signal === undefined ? {} : { signal }),
            })
            if (signal === undefined) {
                return { status: response.status, response }
            }
            const bytes = await response.arrayBuffer()
            const held = new Response(bytes.byteLength === 0 ? null : bytes, { status: response.status, statusText: response.statusText, headers: response.headers })
            return { status: response.status, response: held }
        })
    } catch {
        return null
    }
}

/** One POST to `fs/<route>`; null when the request failed in transit. */
function post(deps: NodeFolderSource | undefined, route: string, body: BodyInit, headers: Record<string, string>): Promise<Wire | null> {
    return send(deps, 'POST', `/fs/${route}`, headers, body)
}

/**
 * One request to a `/api/workspace/...` route outside `fs/*` (the switch, the list, the delete, the restore clear), with the
 * page's auth; null when it failed in transit. `response` is the raw answer, read by the caller.
 */
export function nodeWorkspaceRequest(method: 'GET' | 'PUT' | 'DELETE' | 'POST', path: string, body?: unknown, deps?: NodeFolderSource): Promise<{ status: number, response: Response } | null> {
    return body === undefined
        ? send(deps, method, path, {})
        : send(deps, method, path, { 'content-type': 'application/json' }, JSON.stringify(body))
}

// The ids whose assistant is being deleted with its folder: a folder op under such an id answers `not-consented` without a
// request, so nothing writes into a folder the delete is about to remove. Page-local; released when the delete ends.
const heldWorkspaces = new Set<string>()

/** From now on every folder op of this assistant's workspace on this page answers `not-consented`. */
export function holdNodeWorkspace(id: string): void {
    heldWorkspaces.add(id)
}

/** Ends `holdNodeWorkspace`. */
export function releaseNodeWorkspace(id: string): void {
    heldWorkspaces.delete(id)
}

async function jsonOf(wire: Wire): Promise<unknown> {
    try {
        return await wire.response.json()
    } catch {
        return undefined
    }
}

async function codeOf(wire: Wire): Promise<FolderCode | null> {
    const code = asFields(await jsonOf(wire))?.code
    return isCode(code) ? code : null
}

/** The root a call names as the canon the server takes, or the failure that answers it without a request. */
function rootOf(at: string | FolderAddress): { root: string } | FolderFailure {
    const address = addressArgs(at)
    if (address === null) {
        return INVALID
    }
    if ('handle' in address) {
        return UNSUPPORTED
    }
    const id = parseNodeWorkspaceCanon(address.root)
    if (id === null) {
        return INVALID
    }
    return heldWorkspaces.has(id) ? NOT_CONSENTED : { root: address.root }
}

export function createNodeFolderBackend(deps?: NodeFolderSource): FolderBackend {
    /** A read-side call: 200 parses, a refusal is its code (an unknown code is `io`), a missing route is unsupported. */
    async function read<T>(at: string | FolderAddress, route: string, args: Record<string, unknown>, parse: (wire: Wire) => Promise<FolderResult<T>>): Promise<FolderResult<T>> {
        const root = rootOf(at)
        if ('ok' in root) {
            return root
        }
        const wire = await post(deps, route, JSON.stringify({ ...root, ...args }), { 'content-type': 'application/json' })
        if (wire === null) {
            return IO_FAILURE
        }
        if (wire.status === 200) {
            return await parse(wire)
        }
        if (wire.status === 400 || wire.status === 409) {
            return failure(await codeOf(wire))
        }
        return wire.status === 404 ? UNSUPPORTED : IO_FAILURE
    }

    /** A write-side call: a known refusal is definite, anything unclassifiable leaves the outcome unknown. */
    async function sendWrite<T>(route: string, body: BodyInit, headers: Record<string, string>, parse: (raw: unknown) => ({ ok: true } & T) | FolderUnknown): Promise<FolderWriteResult<T>> {
        const wire = await post(deps, route, body, headers)
        if (wire === null) {
            return UNKNOWN
        }
        if (wire.status === 200) {
            return parse(await jsonOf(wire))
        }
        if (wire.status === 400 || wire.status === 409) {
            const code = await codeOf(wire)
            return code === null ? UNKNOWN : { ok: false, code }
        }
        if (wire.status === 404) {
            return UNSUPPORTED
        }
        if (wire.status === 413) {
            return { ok: false, code: 'too-large' }
        }
        if (wire.status === 401 || wire.status === 403 || wire.status === 429) {
            return IO_FAILURE
        }
        return UNKNOWN
    }

    /** The write-side calls check their address first, then send JSON. */
    function writeJson<T>(at: string | FolderAddress, route: string, args: Record<string, unknown>, parse: (raw: unknown) => ({ ok: true } & T) | FolderUnknown): Promise<FolderWriteResult<T>> {
        const root = rootOf(at)
        if ('ok' in root) {
            return Promise.resolve(root)
        }
        return sendWrite(route, JSON.stringify({ ...root, ...args }), { 'content-type': 'application/json' }, parse)
    }

    return {
        pick: async () => UNSUPPORTED,
        retain: async () => UNSUPPORTED,
        forget: async () => UNSUPPORTED,
        forgetAll: async () => UNSUPPORTED,
        checkRoot: (at) => read(at, 'check', {}, async (wire) => parseCheckRoot(await jsonOf(wire))),
        list: (at, dir, cap) => read(at, 'list', { dir, cap }, async (wire) => parseList(await jsonOf(wire))),
        walk: (at, prefix, caps) => read(at, 'walk', { prefix, caps }, async (wire) => parseWalk(await jsonOf(wire))),
        readMany: (at, rels, options) => read(at, 'read-many', { rels, options }, async (wire) => {
            try {
                return parseReadMany(await wire.response.arrayBuffer(), rels)
            } catch {
                return IO_FAILURE
            }
        }),
        hash: (at, rel) => read(at, 'hash', { rel }, async (wire) => parseHash(await jsonOf(wire))),
        write: (at, rel, bytes, expectPreHash, tmp, mode) => {
            const root = rootOf(at)
            if ('ok' in root) {
                return Promise.resolve(root)
            }
            const args = folderWriteArgs(root, rel, bytes.byteLength, expectPreHash, tmp, mode)
            return sendWrite('write', bytes as BodyInit, { 'content-type': 'application/octet-stream', [WRITE_ARGS_HEADER]: encodeURIComponent(JSON.stringify(args)) }, parseFlushed)
        },
        move: (at, from, to, expectPreHash, token) => writeJson(at, 'move', { from, to, expectPreHash, token }, parseFlushed),
        delete: (at, rel, expectPreHash, token) => writeJson(at, 'delete', { rel, expectPreHash, token }, parseFlushed),
        removeTemp: (at, dir, tmp, token) => writeJson(at, 'remove-temp', { dir, tmp, token }, parseRemoveTemp),
        writesOutstanding: async () => false,
    }
}

/**
 * The ids of the assistants whose workspace switch is on, from `fs/bound`, or null when the server cannot say: a failed or
 * refused request, a missing route or an `on` that is not a list of lowercase uuids. The `epochs` member is not read.
 */
export async function readBoundWorkspaceIds(): Promise<string[] | null> {
    const wire = await post(undefined, 'bound', '{}', { 'content-type': 'application/json' })
    if (wire === null || wire.status !== 200) {
        return null
    }
    const on = asFields(await jsonOf(wire))?.on
    if (!Array.isArray(on)) {
        return null
    }
    const ids: string[] = []
    for (const id of on) {
        if (typeof id !== 'string' || nodeWorkspaceCanon(id) === null) {
            return null
        }
        ids.push(id)
    }
    return ids
}
