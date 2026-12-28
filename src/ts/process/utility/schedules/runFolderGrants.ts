import type { ToolLoopGrants } from '../../request/toolLoop'

/**
 * The real folders of a scheduled run in the desktop app: the ones its assistant may use permanently (MC-17056). A folder allowed
 * until the app closes, a one-time one and another assistant's are never opened. It decides no call: the gate, the folder client
 * and the native side judge every one of them as in a chat. The grant module is loaded when a run starts.
 */

/** The folders one run holds. */
export type RunFolders = {
    /** The open native run and its folders; null when none could be opened. */
    grants: ToolLoopGrants | null
    /** Why the run holds fewer folders than it could, or null: `none` for no permanently allowed folder, `failed` for one that could not be opened. */
    lacking: 'none' | 'failed' | null
    /** Drops the native handles and ends the count of the run. Later calls do nothing. */
    close: () => void
}

export type OpenRunFolders = (assistantId: string) => Promise<RunFolders>

/**
 * Opens the folders of one run. The run counts as one of the assistant (MC-13512) from before the first native call until
 * `close`, which the owner calls on every end. Never rejects: a failure answers no folder and `failed`.
 */
export const openRunFolders: OpenRunFolders = async (assistantId) => {
    const {
        closeFolderRun, folderGrantRunEnded, folderGrantRunStarted, grantRunEntries, listFolderGrants, openFolderRun, OPEN_GRANTS_MAX,
    } = await import('../../mcp/folder/folderGrants')
    const subject = { kind: 'assistant' as const, id: assistantId }
    let run: string | null = null
    let closed = false
    const close = (): void => {
        if (closed) {
            return
        }
        closed = true
        if (run !== null) {
            void closeFolderRun(run).catch(() => { })
        }
        folderGrantRunEnded(subject)
    }
    folderGrantRunStarted(subject)
    try {
        const listed = await listFolderGrants()
        if (listed.ok === false) {
            return { grants: null, lacking: 'failed', close }
        }
        const views = listed.grants
            .filter((view) => view.subject.kind === 'assistant' && view.subject.id === assistantId && view.duration === 'remembered')
            .sort((a, b) => b.at - a.at)
            .slice(0, OPEN_GRANTS_MAX)
        if (views.length === 0) {
            return { grants: null, lacking: 'none', close }
        }
        const opened = await openFolderRun(subject, views.map((view) => view.id))
        if (opened.ok === false) {
            return { grants: null, lacking: 'failed', close }
        }
        run = opened.run
        const entries = await grantRunEntries(subject, opened.handles, views)
        return {
            grants: entries.length > 0 ? { run: opened.run, entries } : null,
            lacking: entries.length < views.length ? 'failed' : null,
            close,
        }
    } catch (error) {
        console.error('Schedules: The folders of a run could not be opened:', error)
        return { grants: null, lacking: 'failed', close }
    }
}

/** What the card says of the folders a run of this assistant would use: their names, the most new files a run may add without asking and whether any of them allows deleting. */
export async function permanentFoldersOf(assistantId: string): Promise<{ names: string[], newFiles: number, deletable: boolean } | null> {
    const { grantAlias, listFolderGrants } = await import('../../mcp/folder/folderGrants')
    const listed = await listFolderGrants()
    if (listed.ok === false) {
        return null
    }
    const views = listed.grants
        .filter((view) => view.subject.kind === 'assistant' && view.subject.id === assistantId && view.duration === 'remembered')
        .sort((a, b) => b.at - a.at)
    return { names: views.map(grantAlias), newFiles: views.reduce((sum, view) => sum + (view.auto?.create ?? 0), 0), deletable: views.some((view) => view.rights.includes('read') && view.rights.includes('delete')) }
}
