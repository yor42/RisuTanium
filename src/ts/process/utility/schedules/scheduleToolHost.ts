/**
 * The seam that says whether this page may offer a scheduled run the use of tools: a Node page whose persistence is a store2 tree
 * and whose schedule commands are open. Every other page (Tauri, Android, a read-only or undecided page, a closed gate) answers
 * `false`, and so does any failure while asking. The answer is asynchronous because the Node backend must stay a lazy import
 * (no schedule module value-imports it). Nothing here checks a provider.
 */
export async function scheduleToolHost(): Promise<boolean> {
    try {
        const store = await import('src/ts/storage/store/appStore')
        if (await store.getAppStoreKind() !== 'node') {
            return false
        }
        const { getPageStorageMode } = await import('src/ts/storage/pageStorageMode')
        if (getPageStorageMode().kind !== 'store2') {
            return false
        }
        return (await import('./scheduleStateNode')).nodeCommandsOpen()
    } catch {
        return false
    }
}

/**
 * Whether a scheduled run may be allowed file operations: this page has a server workspace (a Node page in store2 mode whose
 * server offers it). The Node backend stays a lazy import, as for `scheduleToolHost`. Any failure answers `false`.
 */
export async function fileOperationsAvailable(): Promise<boolean> {
    try {
        const { nodeWorkspaceAvailable } = await import('../../mcp/folder/folderBackendNode')
        return await nodeWorkspaceAvailable()
    } catch {
        return false
    }
}

/**
 * Whether a scheduled run of this page can hold a file change and ask: a Node page whose server keeps waiting calls. The
 * transport stays a lazy import, as for `scheduleToolHost`. Any failure answers `false`.
 */
export async function pauseAvailable(): Promise<boolean> {
    try {
        const store = await import('src/ts/storage/store/appStore')
        if (await store.getAppStoreKind() !== 'node') {
            return false
        }
        const { schedulePauseCapable } = await import('./nodeRunnerTransport')
        return await schedulePauseCapable()
    } catch {
        return false
    }
}

/**
 * Whether this page can offer a scheduled run MCP servers: its server has the library route. The network module stays a lazy
 * import, as for `scheduleToolHost`. Any failure answers `false`.
 */
export async function libraryServersAvailable(): Promise<boolean> {
    try {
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

/** The limits the card states for file operations: changes per run (the setting's value) and the megabyte size limit of a file. */
export async function fileOperationLimits(): Promise<{ changes: number, megabytes: number }> {
    const { readFolderChangeLimit } = await import('../../mcp/folder/folderTier')
    const { FOLDER_UNDO_BLOB_MAX } = await import('../../mcp/folder/folderUndoPlan')
    return { changes: await readFolderChangeLimit(), megabytes: FOLDER_UNDO_BLOB_MAX / 2 ** 20 }
}
