import { hasServerLanConsent } from '../../network/mcpServerNetworkConsent'
import { isTauri } from '../../platform'
import { DBState } from '../../stores.svelte'
import { admitServerUrl } from './library/mcpServerRecord'
import type { LibrarySend } from './libraryTransport'

/**
 * The address rule of a module's MCP server. Every request takes the untrusted path, with the network rules of cards and
 * plugins. The one exception is an address the user typed into Import MCP and confirmed: the answer is kept on this device
 * for that module and that origin. A module that arrives in a file, a card or a restored backup brings no answer with it; it
 * reaches the address only when it names the same URL as a confirmed module, or replaces that module under its id.
 */

/** The consent key of a module; a library server's id never holds `:`, so the two never meet. */
export function moduleConsentId(moduleId: string): string {
    return `module:${moduleId}`
}

/** The module id of an import that is running, by its MCP URL: its module is not in the database yet. */
const importing = new Map<string, string>()

export function beginModuleImport(mcp: string, moduleId: string): () => void {
    importing.set(mcp, moduleId)
    return () => {
        if (importing.get(mcp) === moduleId) {
            importing.delete(mcp)
        }
    }
}

function originOf(url: string): string | null {
    try {
        return new URL(url).origin
    } catch {
        return null
    }
}

/** Whether a module server at `address` works only after the user confirmed the address. */
export function moduleAddressNeedsConsent(address: string): boolean {
    const admission = admitServerUrl(address, false)
    return admission.ok === false && (admission.reason === 'needs-lan' || admission.reason === 'needs-consent')
}

async function addressConfirmed(mcp: string, address: string): Promise<boolean> {
    const ids = (DBState.db.modules ?? []).filter((module) => module?.mcp?.url === mcp).map((module) => module.id)
    const running = importing.get(mcp)
    if (running !== undefined) {
        ids.push(running)
    }
    for (const id of ids) {
        if (await hasServerLanConsent(moduleConsentId(id), address)) {
            return true
        }
    }
    return false
}

/**
 * The send path of the module client that serves `mcp` at `address`. In the app, a request to the confirmed origin may reach
 * a private address and may not be redirected to another origin; every other request, and every request on a Node page,
 * whose server judges addresses itself, takes the untrusted path.
 */
export function moduleSend(mcp: string, address: string): LibrarySend {
    const origin = originOf(address)
    const asks = moduleAddressNeedsConsent(address)
    return async (url, init) => {
        // Loaded with the first request: the network module starts page listeners, which importing the client list must not do.
        const { libraryNativeFetch, untrustedNativeFetch } = await import('../../network/untrustedFetch')
        if (isTauri && asks && originOf(url) === origin && await addressConfirmed(mcp, address)) {
            return await libraryNativeFetch(url, {
                method: init.method,
                headers: init.headers ?? {},
                signal: init.signal ?? new AbortController().signal,
                ...(init.body === undefined ? {} : { body: init.body }),
            }, { allowPrivate: true, ...(init.logFetch === false ? { log: false as const } : {}) })
        }
        return await untrustedNativeFetch(url, init)
    }
}
