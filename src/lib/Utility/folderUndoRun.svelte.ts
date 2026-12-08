import { conflictView, executeLines, refusalLine, undoResultLines, type ConflictView, type UndoLine } from 'src/ts/process/mcp/folder/folderUndoUi'
import type { FolderUndoScope, FolderUndoTicket } from 'src/ts/process/mcp/folder/folderUndo'

/**
 * The run store of the folder undo surfaces: the lazily loaded engine modules, the Q7 rule (no undo starts while a reply in
 * the same workspace runs), one flight at a time, and the controller that drives the engine's pre-check, its conflict panel
 * and its execution for one surface. This file imports no engine module statically: a component whose steps carry no `undo`
 * never loads the engine, the folder consent or the conversation.
 */

type UndoModule = typeof import('src/ts/process/mcp/folder/folderUndo')
type ConsentModule = typeof import('src/ts/process/mcp/folder/folderConsent')
type ConversationModule = typeof import('src/ts/process/utility/utilityConversation.svelte')

export type FolderUndoModules = { undo: UndoModule, consent: ConsentModule, conv: ConversationModule }

let modules = $state.raw<FolderUndoModules | null>(null)
let loading: Promise<FolderUndoModules | null> | null = null
let flight = $state(false)

/** Loads the engine, the consent and the conversation once; a failed load is logged and answers null until the next attempt. */
export function loadFolderUndoModules(): Promise<FolderUndoModules | null> {
    if (modules !== null) {
        return Promise.resolve(modules)
    }
    loading ??= Promise.all([
        import('src/ts/process/mcp/folder/folderUndo'),
        import('src/ts/process/mcp/folder/folderConsent'),
        import('src/ts/process/utility/utilityConversation.svelte'),
    ]).then(([undo, consent, conv]) => {
        modules = { undo, consent, conv }
        return modules
    }).catch((error) => {
        console.error(error)
        loading = null
        return null
    })
    return loading
}

/**
 * Whether an undo of workspace `ws` must wait: a reply (or a compaction) of that workspace is running. Fail-closed until the
 * modules are loaded, which the surfaces do before they show any Undo control.
 */
export function folderUndoBlocked(ws: string): boolean {
    if (modules === null) {
        return true
    }
    const conversation = modules.conv.utilityConversation
    return conversation.runId !== null && conversation.workspaceId === ws
}

/** Whether a pre-check or an execution is under way. */
export function folderUndoBusy(): boolean {
    return flight
}

/** The open conflict panel of one surface. `origin` names what asked for it, so the surface can close it when that is gone. */
export type FolderUndoPanel = {
    ws: string
    origin: string
    ticket: FolderUndoTicket
    view: ConflictView
    executing: boolean
}

export function createFolderUndoController(onChange: () => void) {
    let panel = $state.raw<FolderUndoPanel | null>(null)
    let lines = $state.raw<UndoLine[]>([])
    let origin: string | null = null
    let destroyed = false

    function dropPanel(): void {
        const open = panel
        panel = null
        if (open !== null && !open.executing) {
            modules?.undo.cancelFolderUndo(open.ticket)
        }
    }

    async function start(ws: string, scope: FolderUndoScope, from: string): Promise<void> {
        if (folderUndoBlocked(ws) || flight) {
            return
        }
        flight = true
        try {
            const loaded = await loadFolderUndoModules()
            if (loaded === null || folderUndoBlocked(ws)) {
                return
            }
            const canon = await loaded.consent.getFolderConsent(ws)
            if (folderUndoBlocked(ws)) {
                return
            }
            dropPanel()
            origin = from
            if (canon === null) {
                lines = [refusalLine('not-consented')]
                return
            }
            lines = []
            const answer = await loaded.undo.precheckFolderUndo(ws, canon, scope)
            if (answer.kind === 'choose') {
                if (destroyed) {
                    loaded.undo.cancelFolderUndo(answer.ticket)
                    return
                }
                panel = { ws, origin: from, ticket: answer.ticket, view: conflictView(answer.conflicts, answer.restoreAnyway), executing: false }
                return
            }
            lines = answer.kind === 'refused' ? [refusalLine(answer.reason)] : undoResultLines(answer.result)
            onChange()
        }
        catch (error) {
            console.error(error)
        }
        finally {
            flight = false
        }
    }

    async function choose(choice: 'restore-anyway' | 'skip'): Promise<void> {
        const open = panel
        if (open === null || open.executing || flight || folderUndoBlocked(open.ws) || modules === null) {
            return
        }
        const loaded = modules
        panel = { ...open, executing: true }
        flight = true
        try {
            lines = executeLines(await loaded.undo.executeFolderUndo(open.ticket, choice))
        }
        catch (error) {
            console.error(error)
            lines = []
        }
        finally {
            panel = null
            flight = false
            onChange()
        }
    }

    /** Cancel or Close: the ticket's pins are released and the panel goes. Always allowed. */
    function cancel(): void {
        dropPanel()
    }

    /** The surface's reason for the open panel or the shown result is gone (a new reply, another workspace): both go. */
    function keepOnly(origins: ReadonlySet<string>): void {
        if (origin !== null && !origins.has(origin)) {
            dropPanel()
            lines = []
            origin = null
        }
    }

    function destroy(): void {
        destroyed = true
        dropPanel()
    }

    return {
        get panel() { return panel },
        get lines() { return lines },
        start,
        choose,
        cancel,
        keepOnly,
        destroy,
    }
}

export type FolderUndoController = ReturnType<typeof createFolderUndoController>
