/**
 * The kind of page that runs schedules for the card: `node` for a Node page, `desktop` for the desktop app, each only with a store2
 * tree, and null for everything else (Android, a web page, a read-only or undecided page) and for any failure while asking. The card
 * picks its words by this answer. The store and transport modules stay lazy imports.
 */
export async function scheduleHostKind(): Promise<'node' | 'desktop' | null> {
    try {
        const store = await import('src/ts/storage/store/appStore')
        const kind = await store.getAppStoreKind()
        const { getPageStorageMode } = await import('src/ts/storage/pageStorageMode')
        if (getPageStorageMode().kind !== 'store2') {
            return null
        }
        if (kind === 'node') {
            return 'node'
        }
        if (kind !== 'tauri') {
            return null
        }
        const { transportKind } = await import('src/ts/storage/tauriByteTransport')
        return transportKind() === 'android' ? null : 'desktop'
    } catch {
        return null
    }
}

/**
 * The seam that says whether this page may offer a scheduled run the use of tools: the desktop app, or a Node page whose schedule
 * commands are open, in both cases with a store2 tree. Every other page answers `false`, and so does any failure while asking. The
 * answer is asynchronous because the Node backend must stay a lazy import (no schedule module value-imports it). Nothing here
 * checks a provider.
 */
export async function scheduleToolHost(): Promise<boolean> {
    try {
        const kind = await scheduleHostKind()
        if (kind !== 'node') {
            return kind === 'desktop'
        }
        return (await import('./scheduleStateNode')).nodeCommandsOpen()
    } catch {
        return false
    }
}

/**
 * Whether a scheduled run may be allowed file operations: the desktop app, where they are the assistant's permanently allowed
 * folders, or a page with a server workspace (a Node page in store2 mode whose server offers it). The Node backend stays a lazy
 * import, as for `scheduleToolHost`. Any failure answers `false`.
 */
export async function fileOperationsAvailable(): Promise<boolean> {
    try {
        if (await scheduleHostKind() === 'desktop') {
            return true
        }
        const { nodeWorkspaceAvailable } = await import('../../mcp/folder/folderBackendNode')
        return await nodeWorkspaceAvailable()
    } catch {
        return false
    }
}

/**
 * Whether a scheduled run of this page can hold a file change and ask: the desktop app, or a Node page whose server keeps
 * waiting calls. The transport stays a lazy import, as for `scheduleToolHost`. Any failure answers `false`.
 */
export async function pauseAvailable(): Promise<boolean> {
    try {
        const store = await import('src/ts/storage/store/appStore')
        if (await store.getAppStoreKind() !== 'node') {
            return await scheduleHostKind() === 'desktop'
        }
        const { schedulePauseCapable } = await import('./nodeRunnerTransport')
        return await schedulePauseCapable()
    } catch {
        return false
    }
}

/**
 * Whether this page can offer a scheduled run MCP servers: the desktop app, or a page whose server has the library route. The
 * network module stays a lazy import, as for `scheduleToolHost`. Any failure answers `false`.
 */
export async function libraryServersAvailable(): Promise<boolean> {
    try {
        if (await scheduleHostKind() === 'desktop') {
            return true
        }
        const { nodeLibraryCaps } = await import('../../../network/untrustedFetch')
        return (await nodeLibraryCaps()) !== null
    } catch {
        return false
    }
}

/** Whether that server lets library requests reach private addresses. Any failure answers `false`. */
export async function libraryPrivateAllowed(): Promise<boolean> {
    try {
        const { nodeLibraryCaps } = await import('../../../network/untrustedFetch')
        return (await nodeLibraryCaps())?.privateProxy === true
    } catch {
        return false
    }
}

/**
 * The folders a run of this assistant would use in the desktop app, for the card: their names, the most new files a run may add
 * without a saved approval and whether any of them allows deleting. Null when they cannot be listed.
 */
export async function fileOperationFolders(assistantId: string): Promise<{ names: string[], newFiles: number, deletable: boolean } | null> {
    return await (await import('./runFolderGrants')).permanentFoldersOf(assistantId)
}

/** The limits the card states for file operations: changes per run (the setting's value) and the megabyte size limit of a file. */
export async function fileOperationLimits(): Promise<{ changes: number, megabytes: number }> {
    const { readFolderChangeLimit } = await import('../../mcp/folder/folderTier')
    const { FOLDER_UNDO_BLOB_MAX } = await import('../../mcp/folder/folderUndoPlan')
    return { changes: await readFolderChangeLimit(), megabytes: FOLDER_UNDO_BLOB_MAX / 2 ** 20 }
}

/** What the server keeps for Undo in each assistant's workspace, for the card. Null when the page does not know it. */
export async function serverUndoLimits(): Promise<{ changes: number, megabytes: number, days: number } | null> {
    try {
        const { nodeCaps } = await import('../../../storage/nodeStorage')
        const { FOLDER_UNDO_CAPS } = await import('../../mcp/folder/folderUndoPlan')
        const limits = (await nodeCaps()).workspaceUndo
        if (limits === null) {
            return null
        }
        const { changes, bytes, days } = limits === 'default' ? { changes: FOLDER_UNDO_CAPS.entries, bytes: FOLDER_UNDO_CAPS.bytes, days: FOLDER_UNDO_CAPS.days } : limits
        return { changes, megabytes: Math.floor(bytes / 2 ** 20), days }
    } catch {
        return null
    }
}
