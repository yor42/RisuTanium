export type PluginPermission = 'fetchLogs' | 'db' | 'dbWrite' | 'mainDom' | 'replacer' | 'provider' | 'sendChat' | 'embedding' | 'inlay'

type PluginScriptHasher = (data: Uint8Array) => Promise<string>

export async function runWithPluginPermission<T>(
    requestPermission: () => Promise<boolean>,
    onAllowed: () => Promise<T>,
    deniedResult: T,
): Promise<T> {
    if (!(await requestPermission())) {
        return deniedResult
    }

    return onAllowed()
}

export function createPluginScriptHashGetter(script: string, hasher: PluginScriptHasher): () => Promise<string> {
    let scriptHash: Promise<string> | undefined

    return () => {
        scriptHash ??= hasher(new TextEncoder().encode(script))
        return scriptHash
    }
}

export function getPluginPermissionKey(scriptHash: string, permission: PluginPermission): string {
    return `${scriptHash}_${permission}`
}

/** How long a grant of a 'periodically' permission stays valid before the user is asked again. */
export const PLUGIN_PERMISSION_RECONFIRM_MS = 3 * 24 * 60 * 60 * 1000

type SessionDecision = {
    granted: boolean
    /** Last instant the decision is valid; absent for a decision that never expires in the session. */
    expiresAt?: number
}

export class PluginPermissionSessionCache {
    private decisions = new Map<string, SessionDecision>()

    get(scriptHash: string, permission: PluginPermission, now: number = Date.now()): boolean | undefined {
        const key = getPluginPermissionKey(scriptHash, permission)
        const decision = this.decisions.get(key)
        if (decision === undefined) {
            return undefined
        }
        if (decision.expiresAt !== undefined && now > decision.expiresAt) {
            this.decisions.delete(key)
            return undefined
        }
        return decision.granted
    }

    set(scriptHash: string, permission: PluginPermission, granted: boolean, expiresAt?: number): void {
        this.decisions.set(getPluginPermissionKey(scriptHash, permission), { granted, expiresAt })
    }

    /** Drops a "no" of this session, so the next request asks the user again. A "yes" stays. */
    forgetDenial(scriptHash: string, permission: PluginPermission): void {
        const key = getPluginPermissionKey(scriptHash, permission)
        if (this.decisions.get(key)?.granted === false) {
            this.decisions.delete(key)
        }
    }
}
