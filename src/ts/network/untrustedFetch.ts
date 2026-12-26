import { language } from "src/lang";
import { addFetchLog, fetchLogRedactor, fetchNative, globalFetch, type GlobalFetchArgs, type NativeInternal } from "../globalApi.svelte";
import { attachFetchLogResponse } from "../fetchLogResponse";
import { detach } from "../process/abortRace";
import type { NodeCaps } from "../storage/nodeStorage";
import { getAllowPrivate } from "./privateNetworkConsent";

type NativeFetchArgs = Parameters<typeof fetchNative>[1];
type GlobalFetchOutcome = Awaited<ReturnType<typeof globalFetch>>;

const BLOCKED_MARKER = /NATIVE_DESTINATION_BLOCKED \(private\): (\S+)/;

/**
 * The only module that supplies a native destination policy. Plugins, cards and MCP import these wrappers
 * instead of `fetchNative` and `globalFetch`, so their requests cannot reach a private destination unless
 * the device-local toggle is on. The toggle is read on every request.
 */
async function currentPolicy(): Promise<NativeInternal> {
    let allowPrivate = false;
    try {
        allowPrivate = await getAllowPrivate();
    } catch (error) {
        console.error('Network: Failed to read the private-network setting:', error);
    }
    return { nativePolicy: { allowPrivate } };
}

function blockedMessage(text: string, url: string): string | null {
    const match = BLOCKED_MARKER.exec(text);
    if (match === null) {
        return null;
    }
    let host = match[1];
    if (!host) {
        try {
            host = new URL(url).hostname;
        } catch {
            host = url;
        }
    }
    return language.nativePrivateNetworkBlocked(host);
}

export async function untrustedNativeFetch(url: string, arg: NativeFetchArgs): Promise<Response> {
    const internal = await currentPolicy();
    try {
        return await fetchNative(url, arg, internal);
    } catch (error) {
        const message = blockedMessage(error instanceof Error ? error.message : String(error), url);
        if (message !== null) {
            throw new Error(message);
        }
        throw error;
    }
}

const REDIRECT_MARKER = /NATIVE_REDIRECT_REFUSED \(cross-origin\): (\S*)/;

export type NativeDestinationErrorKind = 'blocked-private' | 'redirect-refused';

/** A library request the native side refused: a private destination or a redirect that left the origin. */
export class NativeDestinationError extends Error {
    readonly kind: NativeDestinationErrorKind;
    readonly host: string;

    constructor(kind: NativeDestinationErrorKind, host: string, message: string) {
        super(message);
        this.name = 'NativeDestinationError';
        this.kind = kind;
        this.host = host;
    }
}

export type LibraryNativeFetchArgs = {
    method: 'GET' | 'POST',
    headers: { [key: string]: string },
    body?: string,
    signal: AbortSignal,
};

/** A refusal the Node server marked that is neither a private destination nor a cross-origin redirect. */
export class NodeProxyRefusal extends Error {
    readonly mark: string;

    constructor(mark: string) {
        super(`MCP proxy refused the request: ${mark}`);
        this.mark = mark;
    }
}

/**
 * Native fetch for the workspace-server transport and the speech clip transport (libraryTransport.ts and
 * speech/transport.ts are its callers; on a Node page the speech transport reaches it only for the server route). The caller names the private-network decision; on the desktop and
 * Android apps the native side refuses a redirect that changes scheme, host or port. On a Node-served page the
 * request goes to the page's own server (`nodeLibraryFetch`), which enforces the destination and redirect rules
 * itself; `allowPrivate` is not read there.
 * Both flags travel in the third parameter and never through `arg`, so no plugin-facing options object
 * can set them. `redactHeaders` masks those header values in the fetch log.
 */
export async function libraryNativeFetch(
    url: string,
    arg: LibraryNativeFetchArgs,
    policy: { allowPrivate: boolean, redactHeaders?: readonly string[], log?: false },
): Promise<Response> {
    if (await onNodePage()) {
        return nodeLibraryFetch(url, arg, policy);
    }
    const internal: NativeInternal = {
        nativePolicy: { allowPrivate: policy.allowPrivate, sameOriginRedirects: true },
    };
    if (policy.redactHeaders !== undefined && policy.redactHeaders.length > 0) {
        internal.redactHeaders = policy.redactHeaders;
    }
    const nativeArg: NativeFetchArgs = {
        method: arg.method,
        headers: arg.headers,
        signal: arg.signal,
    };
    if (arg.method === 'POST') {
        nativeArg.body = arg.body ?? '';
    }
    if (policy.log === false) {
        // OAuth bodies and token responses carry credentials the log redactor cannot name; keep them out of it.
        nativeArg.logFetch = false;
    }
    try {
        return await fetchNative(url, nativeArg, internal);
    } catch (error) {
        const text = error instanceof Error ? error.message : String(error);
        const redirect = REDIRECT_MARKER.exec(text);
        if (redirect !== null) {
            throw new NativeDestinationError('redirect-refused', redirect[1], text);
        }
        const blocked = BLOCKED_MARKER.exec(text);
        if (blocked !== null) {
            throw new NativeDestinationError('blocked-private', blocked[1], text);
        }
        throw error;
    }
}

const PROXY_ERROR_HEADER = 'risu-proxy-error';
const PROXY_MARK_PATTERN = /^[A-Z][A-Z_]{0,63}$/;
const NULL_BODY_STATUS = new Set([101, 204, 205, 304]);

/** Most legacy SSE GET streams one page holds open at once; a browser keeps only a few connections per origin. */
export const NODE_LIBRARY_GET_STREAMS = 2;

/** Where the Node sender sends its requests; the defaults are the page's own origin, `fetch` and auth. */
export type NodeLibrarySource = {
    origin?: string
    fetch?: (url: string, init: RequestInit) => Promise<Response>
    authHeader?: () => Promise<string>
};

let nodeSource: NodeLibrarySource = {};
let openStreams = 0;

/** Test seam: replaces the source of `nodeLibraryFetch` and forgets every open stream. */
export function setNodeLibrarySourceForTests(source?: NodeLibrarySource): void {
    nodeSource = source ?? {};
    openStreams = 0;
}

/**
 * Whether this page is served by the Node server and is not a Tauri shell. The platform module is read when needed, and a
 * failed read answers false, so no request is ever refused for want of the answer.
 */
async function onNodePage(): Promise<boolean> {
    try {
        const platform = await import("../platform");
        return !platform.isTauri && platform.isNodeServer;
    } catch {
        return false;
    }
}

/**
 * The Node server's capabilities when this page may send MCP requests through `/proxy-library`, else null. Never rejects:
 * a page that is not Node-served, a Tauri page, a server without the route and a failed read all answer null.
 */
export async function nodeLibraryCaps(): Promise<NodeCaps | null> {
    try {
        if (!(await onNodePage())) {
            return null;
        }
        const { nodeCaps } = await import("../storage/nodeStorage");
        const caps = await nodeCaps();
        return caps.libraryProxy ? caps : null;
    } catch {
        return null;
    }
}

/** Whether `nodeLibraryFetch` can reach a server route on this page. */
export async function nodeLibraryAvailable(): Promise<boolean> {
    return (await nodeLibraryCaps()) !== null;
}

function withoutFragment(url: string): string {
    try {
        const parsed = new URL(url);
        parsed.hash = '';
        return parsed.href;
    } catch {
        const cut = url.indexOf('#');
        return cut < 0 ? url : url.slice(0, cut);
    }
}

function hostOf(url: string): string {
    try {
        return new URL(url).hostname;
    } catch {
        return url;
    }
}

/**
 * Passes the body through unchanged and calls `release` once when it ends, errors or is cancelled; a response with no body
 * releases at once.
 */
function releasingBody(response: Response, release: () => void): Response {
    const body = response.body;
    if (body === null || NULL_BODY_STATUS.has(response.status)) {
        release();
        return response;
    }
    const reader = body.getReader();
    const stream = new ReadableStream<Uint8Array>({
        async pull(controller) {
            try {
                const result = await reader.read();
                if (result.done) {
                    release();
                    controller.close();
                    return;
                }
                controller.enqueue(result.value);
            } catch (error) {
                release();
                controller.error(error);
            }
        },
        cancel(reason) {
            release();
            return reader.cancel(reason);
        },
    }, { highWaterMark: 0 });
    return new Response(stream, { status: response.status, statusText: response.statusText, headers: response.headers });
}

async function defaultNodeAuth(): Promise<string> {
    const { nodeServerAuthHeader } = await import("../storage/nodeStorage");
    return await nodeServerAuthHeader();
}

/**
 * The library request of a Node-served page: one request to the page's own `/proxy-library`, which enforces the private
 * destination and same-origin redirect rules. The `${NAME}` tripwire runs before anything is built, so a reference is never
 * handed to a server that would substitute it. A GET (the legacy SSE stream) counts against `NODE_LIBRARY_GET_STREAMS` and
 * its slot frees exactly once: when the request fails, the body ends, errors or is cancelled, or `arg.signal` aborts.
 * Only an answer that carries the server's `risu-proxy-error` mark is a refusal; anything else is the upstream's own answer.
 */
export async function nodeLibraryFetch(
    url: string,
    arg: LibraryNativeFetchArgs,
    policy: { allowPrivate: boolean, redactHeaders?: readonly string[], log?: false },
): Promise<Response> {
    // A native request never sends a fragment; the checked address and the sent address stay the same string.
    const target = withoutFragment(url);
    const { assertNoSecretRef } = await import("../secretRef");
    assertNoSecretRef(arg.headers, target);
    // Serialized right after the check, before any further await, so what was checked is what is sent.
    const proxyUrl = encodeURIComponent(target);
    const proxyHeader = encodeURIComponent(JSON.stringify(arg.headers));
    const bytes = arg.method === 'POST' ? new TextEncoder().encode(arg.body ?? '') : undefined;

    const counted = arg.method === 'GET';
    let released = !counted;
    const release = () => {
        if (released) {
            return;
        }
        released = true;
        openStreams--;
        arg.signal.removeEventListener('abort', release);
    };
    if (counted) {
        if (openStreams >= NODE_LIBRARY_GET_STREAMS) {
            throw new Error('Too many MCP streams are open on this page');
        }
        openStreams++;
        if (arg.signal.aborted) {
            release();
        } else {
            arg.signal.addEventListener('abort', release, { once: true });
        }
    }

    try {
        const source = nodeSource;
        const logEntry = policy.log === false ? undefined : addFetchLog({
            body: bytes === undefined ? '' : new TextDecoder().decode(bytes),
            headers: arg.headers,
            response: 'Streamed Fetch',
            success: true,
            url: target,
            resType: 'stream',
            redactHeaders: policy.redactHeaders,
        });
        const auth = await (source.authHeader ?? defaultNodeAuth)();
        const headers: Record<string, string> = { 'risu-url': proxyUrl, 'risu-header': proxyHeader, 'risu-auth': auth };
        if (bytes !== undefined) {
            headers['content-type'] = 'application/octet-stream';
        }
        const doFetch = source.fetch ?? ((requestUrl, init) => globalThis.fetch(requestUrl, init));
        const response = await doFetch(`${source.origin ?? ''}/proxy-library`, {
            method: arg.method,
            headers,
            body: bytes,
            signal: arg.signal,
            redirect: 'error',
            cache: 'no-store',
        });

        const rawMark = response.headers.get(PROXY_ERROR_HEADER);
        if (rawMark !== null) {
            const mark = PROXY_MARK_PATTERN.test(rawMark) ? rawMark : 'PROXY_UNKNOWN';
            const refused = response.body;
            if (refused !== null) {
                detach('Cancelling a refused MCP proxy answer', () => refused.cancel());
            }
            if (logEntry !== undefined) {
                logEntry.success = false;
                logEntry.status = response.status;
                logEntry.response = mark;
            }
            if (mark === 'PROXY_DESTINATION_BLOCKED') {
                throw new NativeDestinationError('blocked-private', hostOf(target), mark);
            }
            if (mark === 'PROXY_REDIRECT_CROSS_ORIGIN') {
                throw new NativeDestinationError('redirect-refused', hostOf(target), mark);
            }
            throw new NodeProxyRefusal(mark);
        }
        const out = counted ? releasingBody(response, release) : response;
        return logEntry === undefined ? out : attachFetchLogResponse(logEntry, out, fetchLogRedactor());
    } catch (error) {
        release();
        throw error;
    }
}

export async function untrustedGlobalFetch(url: string, arg: GlobalFetchArgs = {}): Promise<GlobalFetchOutcome> {
    const internal = await currentPolicy();
    const result = await globalFetch(url, arg, internal);
    if (!result.ok && typeof result.data === 'string') {
        const message = blockedMessage(result.data, url);
        if (message !== null) {
            return { ...result, data: message };
        }
    }
    return result;
}
