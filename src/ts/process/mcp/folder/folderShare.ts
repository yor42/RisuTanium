/**
 * Network-share naming for the folder picks (#2229). The native side decides every refusal; these helpers only turn the
 * canons the page holds, and the user's profile directories, into the share a refusal text names. A share that cannot be
 * named is shown with an unnamed sentence, never guessed.
 */

/** The words `workspacePickRefusal` reads: the refusal texts of the workspace manager. */
export type WorkspacePickWords = {
    folderRefusedDriveRoot: string
    folderRefusedProfileRoot: string
    folderRefusedAppData: string
    folderRefusedFloorDir: string
    folderRefusedUnusable: string
    folderRefusedThisPc: string
    folderRefusedWsl: string
    folderRefusedOtherShare: (share: string) => string
    folderRefusedOtherShareUnnamed: string
    folderRefusedProfileShare: (share: string) => string
    folderRefusedProfileShareUnnamed: string
    folderRefusedUnverifiable: string
    folderRefusedOverlap: string
    folderRefusedSyncFolder: string
}

/** The words `androidPickRefusal` reads: the Android-only refusal texts of the workspace manager. */
export type AndroidPickWords = {
    folderStoreUnreadable: string
    folderStoreReadRetry: string
    folderPickNoAccess: string
    folderPickLinkNotSaved: string
    folderProviderUnsupported: string
    folderRefusedPhoneRoot: string
    folderOverlapWorkspace: string
}

const VERBATIM_UNC = /^\\\\\?\\UNC\\([^\\]+)\\([^\\]+)/i
const PLAIN_UNC = /^\\\\([^\\?][^\\]*)\\([^\\]+)/

/**
 * The share of a verbatim UNC canon (`\\?\UNC\server\share\...`) as `\\server\share`, with the spelling kept. Only UNC
 * canons are named: any other canon, a remote drive letter included, is `null`.
 */
export function networkShareOf(canon: string): string | null {
    const match = VERBATIM_UNC.exec(canon)
    return match === null ? null : `\\\\${match[1]}\\${match[2]}`
}

/** The host as the native name rules read it: a WebDAV `@...` suffix and IPv6 brackets removed, case folded. */
function hostCore(host: string): string {
    return host.split('@')[0].replace(/^\[/, '').replace(/\]$/, '').toLowerCase()
}

/** A loopback name or address, or a WSL file-system host: the roots the native side never counts as a share in use. */
function hostNeverCounts(host: string): boolean {
    const core = hostCore(host)
    if (core === 'localhost' || core === 'wsl.localhost' || core === 'wsl$' || core === '::1') {
        return true
    }
    const v4 = /^(?:::ffff:)?(\d{1,3})\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.exec(core)
    return v4 !== null && Number(v4[1]) === 127
}

/**
 * The share of a canon that counts as a network share in use: a UNC canon whose host is not loopback, WSL or a WebDAV
 * spelling of either. This PC's own names are not known here, so such a canon counts.
 */
export function countedShareOf(canon: string): string | null {
    const share = networkShareOf(canon)
    if (share === null) {
        return null
    }
    const host = share.slice(2).split('\\')[0]
    return hostNeverCounts(host) ? null : share
}

/**
 * The one share the canons hold, named, or `null` when none counts or the counted canons span more than one share (the
 * first would be one the native refusal does not point at). Shares compare case-folded.
 */
export function shareInUse(canons: readonly string[]): string | null {
    let first: string | null = null
    for (const canon of canons) {
        const share = countedShareOf(canon)
        if (share === null) {
            continue
        }
        if (first === null) {
            first = share
        } else if (first.toLowerCase() !== share.toLowerCase()) {
            return null
        }
    }
    return first
}

/** The share of the first raw profile directory spelled as a UNC path (`\\server\share\...` or `\\?\UNC\...`), else `null`. */
export function profileShareOf(dirs: readonly string[]): string | null {
    for (const dir of dirs) {
        const verbatim = networkShareOf(dir)
        if (verbatim !== null) {
            return verbatim
        }
        const plain = PLAIN_UNC.exec(dir)
        if (plain !== null) {
            return `\\\\${plain[1]}\\${plain[2]}`
        }
    }
    return null
}

/** The share of the profile directories the readers answer, or `null` when none is a UNC path or any reader rejects. */
export async function profileShareFrom(readers: readonly (() => Promise<string>)[]): Promise<string | null> {
    try {
        return profileShareOf(await Promise.all(readers.map((read) => read())))
    } catch {
        return null
    }
}

/**
 * The text of a pick the Android native side refused, or `null` for a code without an Android text (the caller then uses
 * `workspacePickRefusal`). Only the Android transport may call this; the desktop texts for the same codes differ.
 */
export function androidPickRefusal(code: string, words: AndroidPickWords): string | null {
    switch (code) {
        case 'not-saved': return words.folderStoreUnreadable
        case 'io': return words.folderStoreReadRetry
        case 'unverifiable': return words.folderPickNoAccess
        case 'store-write-failed': return words.folderPickLinkNotSaved
        case 'provider-unsupported': return words.folderProviderUnsupported
        case 'drive-root': return words.folderRefusedPhoneRoot
        case 'overlap': return words.folderOverlapWorkspace
        default: return null
    }
}

/**
 * The text of a refused workspace pick. `share` is the share the code concerns, `null` when it cannot be named. Every code
 * without its own text reads as the generic one.
 */
export function workspacePickRefusal(code: string, share: string | null, words: WorkspacePickWords): string {
    switch (code) {
        case 'drive-root': return words.folderRefusedDriveRoot
        case 'profile-root': return words.folderRefusedProfileRoot
        case 'app-data': return words.folderRefusedAppData
        case 'floor-dir': return words.folderRefusedFloorDir
        case 'this-pc': return words.folderRefusedThisPc
        case 'wsl-folder': return words.folderRefusedWsl
        case 'other-share': return share === null ? words.folderRefusedOtherShareUnnamed : words.folderRefusedOtherShare(share)
        case 'profile-share': return share === null ? words.folderRefusedProfileShareUnnamed : words.folderRefusedProfileShare(share)
        case 'unverifiable': return words.folderRefusedUnverifiable
        case 'overlap': return words.folderRefusedOverlap
        case 'sync-folder': return words.folderRefusedSyncFolder
        default: return words.folderRefusedUnusable
    }
}
