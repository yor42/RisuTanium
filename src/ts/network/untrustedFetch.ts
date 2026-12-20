import { language } from "src/lang";
import { fetchNative, globalFetch, type GlobalFetchArgs, type NativeInternal } from "../globalApi.svelte";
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

/**
 * Native fetch for the workspace-server transport and the speech clip transport (libraryTransport.ts and
 * speech/transport.ts are its callers). The caller
 * names the private-network decision; every request refuses a redirect that changes scheme, host or port.
 * Both flags travel in the third parameter and never through `arg`, so no plugin-facing options object
 * can set them. `redactHeaders` masks those header values in the fetch log.
 */
export async function libraryNativeFetch(
    url: string,
    arg: LibraryNativeFetchArgs,
    policy: { allowPrivate: boolean, redactHeaders?: readonly string[], log?: false },
): Promise<Response> {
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
