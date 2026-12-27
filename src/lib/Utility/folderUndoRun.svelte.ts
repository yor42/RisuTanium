import { conflictView, executeLines, grantExecuteLines, grantOpenFailureLine, grantRefusalLine, refusalLine, undoResultLines, type ConflictView, type UndoLine } from 'src/ts/process/mcp/folder/folderUndoUi'
import type { FolderUndoScope, FolderUndoTicket } from 'src/ts/process/mcp/folder/folderUndo'
import { language } from 'src/lang'
import type { FolderRunOpened, GrantSubject } from 'src/ts/process/mcp/folder/folderGrants'
import type { FolderResult } from 'src/ts/process/mcp/folder/folderBackend'
import { nodeWorkspaceScopeKey } from 'src/ts/process/utility/nodeWorkspace/nodeWorkspaceAddress'

/**
 * The run store of the folder undo surfaces: the lazily loaded engine modules, the Q7 rule (no undo starts while a reply in
 * the same workspace runs, and none starts for a grant's subject while any run of it is live, MC-13512), one flight at a
 * time, and the controller that drives the engine's pre-check, its panels and its execution for one surface. A reply known to
 * have lost older changes first gets a notice panel, and only its "Undo the rest" starts the undo (MC-16310). An answer is
 * shown only while the surface still shows what asked for it. This file imports no engine module statically: a component whose steps carry no `undo`
 * never loads the engine, the folder consent or the conversation.
 */

type UndoModule = typeof import('src/ts/process/mcp/folder/folderUndo')
type ConsentModule = typeof import('src/ts/process/mcp/folder/folderConsent')
type ConversationModule = typeof import('src/ts/process/utility/utilityConversation.svelte')
type GrantsModule = typeof import('src/ts/process/mcp/folder/folderGrants')

export type FolderUndoModules = { undo: UndoModule, consent: ConsentModule, conv: ConversationModule, grants: GrantsModule }

let modules = $state.raw<FolderUndoModules | null>(null)
let loading: Promise<FolderUndoModules | null> | null = null
let flight = $state(false)
let grantUndoEpoch = $state(0)

/** Loads the engine, the consent, the conversation and the grants once; a failed load is logged and answers null until the next attempt. */
export function loadFolderUndoModules(): Promise<FolderUndoModules | null> {
    if (modules !== null) {
        return Promise.resolve(modules)
    }
    loading ??= Promise.all([
        import('src/ts/process/mcp/folder/folderUndo'),
        import('src/ts/process/mcp/folder/folderConsent'),
        import('src/ts/process/utility/utilityConversation.svelte'),
        import('src/ts/process/mcp/folder/folderGrants'),
    ]).then(([undo, consent, conv, grants]) => {
        modules = { undo, consent, conv, grants }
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
    if (conversation.runId === null) {
        return false
    }
    // A run bound to an assistant works in that assistant's server folder, whose scope is the assistant's own.
    const scope = conversation.assistantId === null ? null : nodeWorkspaceScopeKey(conversation.assistantId)
    return conversation.workspaceId === ws || (scope !== null && scope === ws)
}

/**
 * Whether an undo of a grant's changes must wait: the subject has a run in progress, which includes the case where the page
 * has no way to tell (MC-13512). Fail-closed until the modules are loaded.
 */
export function folderGrantUndoBlocked(sub: GrantSubject): boolean {
    return modules === null || modules.grants.folderGrantSubjectRunning(sub)
}

/**
 * Counts the finished grant undo runs of the page. A surface that lists a grant's changes reads it in its relist trigger, so an
 * Undo finished on one surface refreshes the others (the step list and the manager row share no other signal).
 */
export function folderGrantUndoEpoch(): number {
    return grantUndoEpoch
}

/** Whether a pre-check or an execution is under way. */
export function folderUndoBusy(): boolean {
    return flight
}

/** The open panel of one surface, a conflict panel or a notice panel. `origin` names what asked for it, so the surface can close it when that is gone. */
export type FolderUndoPanelOwner = { kind: 'workspace', ws: string } | { kind: 'grant', sub: GrantSubject, grantId: string }

export type FolderUndoPanel = {
    ws: string | null
    owner: FolderUndoPanelOwner
    origin: string
    /** What the panel asks: a conflict panel holds its ticket, a notice panel holds nothing and only goes on. */
    ask: { ticket: FolderUndoTicket, view: ConflictView } | { rest: () => Promise<void> }
    /** The older-changes-gone sentence: the body of a notice panel, and above the buttons of a conflict panel after it. */
    notice: string | null
    executing: boolean
}

/** Whether the panel's Restore anyway, Skip and Undo the rest must wait: by the workspace's reply, or by the grant subject's run. */
export function folderUndoPanelBlocked(panel: FolderUndoPanel): boolean {
    return panel.owner.kind === 'workspace' ? folderUndoBlocked(panel.owner.ws) : folderGrantUndoBlocked(panel.owner.sub)
}

/** The handle grantId was given by an opened undo run, or undefined when the run refused that grant. */
function handleOf(handles: readonly { grant: string, handle: string }[], grantId: string): string | undefined {
    return handles.find((entry) => entry.grant === grantId)?.handle
}

/** The line of an undo run that gave no handle for the grant: the open's own failure, or the grant's refusal in it. */
function openFailureLine(opened: FolderResult<FolderRunOpened>, grantId: string): UndoLine {
    return grantOpenFailureLine(opened.ok === false ? opened.code : opened.refused.find((entry) => entry.grant === grantId)?.code)
}

/** Closes an undo run this module opened; a failure is logged, never thrown, so the caller's own outcome stands. */
async function closeGrantRun(grants: GrantsModule, run: string): Promise<void> {
    try {
        const closed = await grants.closeFolderRun(run)
        if (closed.ok === false) {
            console.error('folder undo run close failed', closed.code)
        }
    }
    catch (error) {
        console.error(error)
    }
}

/** The older-changes-gone sentence, saying "run" for a scheduled run's undo (MC-16313). */
function noticeOf(subject: 'reply' | 'run'): string {
    const words = language.utility.workspaces
    return subject === 'run' ? words.folderUndoOlderGoneRun : words.folderUndoOlderGone
}

export function createFolderUndoController(onChange: () => void) {
    let panel = $state.raw<FolderUndoPanel | null>(null)
    let lines = $state.raw<UndoLine[]>([])
    let origin: string | null = null
    let destroyed = false
    /** The origin of the latest pre-check, set before its first wait and cleared once the surface no longer has it. */
    let wanted: string | null = null
    /** The control that was focused when the latest pre-check was pressed; "Undo the rest" keeps it. */
    let opener: Element | null = null
    let confirmed = $state.raw<UndoLine[] | null>(null)

    function dropPanel(): void {
        const open = panel
        panel = null
        if (open !== null && !open.executing) {
            release(open)
        }
    }

    function release(open: FolderUndoPanel): void {
        if ('ticket' in open.ask) {
            modules?.undo.cancelFolderUndo(open.ask.ticket)
        }
    }

    /** Whether the surface no longer shows what asked for an answer. */
    const gone = (from: string): boolean => destroyed || origin !== from

    /** The only two places that show an answer (`openPanel`, `showLines`): a gone one is dropped, and its ticket released. */
    function openPanel(next: FolderUndoPanel): void {
        if (gone(next.origin)) {
            release(next)
        }
        else {
            panel = next
        }
    }

    function showLines(from: string, next: UndoLine[], fromPanel: boolean): void {
        if (!gone(from)) {
            lines = next
            confirmed = fromPanel ? next : null
        }
    }

    function begin(pressed: Element | null): void {
        dropPanel()
        origin = wanted
        opener = pressed
        lines = []
    }

    async function start(ws: string, scope: FolderUndoScope, from: string, subject: 'reply' | 'run' = 'reply'): Promise<void> {
        if (folderUndoBlocked(ws) || flight) {
            return
        }
        flight = true
        wanted = from
        const rest = scope.kind === 'reply' && scope.rest === true
        // The notice panel goes with the press, so its Cancel cannot stay on screen while the confirmed undo runs.
        if (rest) {
            dropPanel()
        }
        const pressed = rest ? opener : document.activeElement
        const notice = rest ? noticeOf(subject) : null
        try {
            const loaded = await loadFolderUndoModules()
            if (loaded === null || folderUndoBlocked(ws)) {
                return
            }
            const canon = await loaded.consent.getFolderConsent(ws)
            if (folderUndoBlocked(ws)) {
                return
            }
            begin(pressed)
            if (canon === null) {
                showLines(from, [refusalLine('not-consented')], rest)
                return
            }
            const answer = await loaded.undo.precheckFolderUndo(ws, canon, scope)
            const owner = { kind: 'workspace', ws } as const
            if (answer.kind === 'older-gone') {
                // Only a reply scope gets this answer.
                if (scope.kind === 'reply') {
                    openPanel({ ws, owner, origin: from, ask: { rest: () => start(ws, { ...scope, rest: true }, from, subject) }, notice: noticeOf(subject), executing: false })
                }
                return
            }
            if (answer.kind === 'choose') {
                openPanel({ ws, owner, origin: from, ask: { ticket: answer.ticket, view: conflictView(answer.conflicts, answer.offer) }, notice, executing: false })
                return
            }
            showLines(from, answer.kind === 'refused' ? [refusalLine(answer.reason)] : undoResultLines(answer.result, notice), rest)
            onChange()
        }
        catch (error) {
            console.error(error)
        }
        finally {
            flight = false
        }
    }

    /**
     * The grant's pre-check: one undo run is opened for this call and closed in `finally`, whatever the answer. The subject's
     * run state is read again after every await, so a run that starts meanwhile stops the undo before it touches a file.
     */
    async function startGrant(sub: GrantSubject, rootKey: string, scope: FolderUndoScope, from: string, subject: 'reply' | 'run' = 'reply'): Promise<void> {
        if (folderGrantUndoBlocked(sub) || flight) {
            return
        }
        flight = true
        wanted = from
        const rest = scope.kind === 'reply' && scope.rest === true
        if (rest) {
            dropPanel()
        }
        const pressed = rest ? opener : document.activeElement
        const notice = rest ? noticeOf(subject) : null
        let opened: { grants: GrantsModule, run: string } | null = null
        try {
            const loaded = await loadFolderUndoModules()
            if (loaded === null || folderGrantUndoBlocked(sub)) {
                return
            }
            const grantId = await loaded.undo.findFolderUndoGrant(sub, rootKey)
            if (folderGrantUndoBlocked(sub)) {
                return
            }
            begin(pressed)
            if (grantId === null) {
                showLines(from, [grantRefusalLine('not-consented')], rest)
                return
            }
            const run = await loaded.grants.openUndoRun(sub, grantId)
            if (run.ok) {
                opened = { grants: loaded.grants, run: run.run }
            }
            if (folderGrantUndoBlocked(sub)) {
                return
            }
            const handle = run.ok ? handleOf(run.handles, grantId) : undefined
            if (handle === undefined) {
                showLines(from, [openFailureLine(run, grantId)], rest)
                return
            }
            const answer = await loaded.undo.precheckGrantFolderUndo(
                { sub, grant: grantId, handle, rootKey, holds: () => loaded.grants.folderGrantSubjectHolds(sub) },
                scope,
            )
            const owner = { kind: 'grant', sub, grantId } as const
            if (answer.kind === 'older-gone') {
                if (scope.kind === 'reply') {
                    openPanel({ ws: null, owner, origin: from, ask: { rest: () => startGrant(sub, rootKey, { ...scope, rest: true }, from, subject) }, notice: noticeOf(subject), executing: false })
                }
                return
            }
            if (answer.kind === 'choose') {
                openPanel({ ws: null, owner, origin: from, ask: { ticket: answer.ticket, view: conflictView(answer.conflicts, answer.offer) }, notice, executing: false })
                return
            }
            showLines(from, answer.kind === 'refused' ? [grantRefusalLine(answer.reason)] : undoResultLines(answer.result, notice), rest)
            grantUndoEpoch++
            onChange()
        }
        catch (error) {
            console.error(error)
        }
        finally {
            if (opened !== null) {
                await closeGrantRun(opened.grants, opened.run)
            }
            flight = false
        }
    }

    async function choose(choice: 'restore-anyway' | 'skip'): Promise<void> {
        const open = panel
        if (open === null || !('ticket' in open.ask) || open.executing || flight || folderUndoPanelBlocked(open) || modules === null) {
            return
        }
        const { ticket } = open.ask
        const loaded = modules
        panel = { ...open, executing: true }
        flight = true
        let run: string | null = null
        let keepPanel = false
        try {
            const owner = open.owner
            if (owner.kind === 'workspace') {
                showLines(open.origin, executeLines(await loaded.undo.executeFolderUndo(ticket, choice), open.notice), true)
            }
            else {
                // A fresh undo run per execution: the pre-check's run is closed and its handle is never reused.
                const { sub, grantId } = owner
                const opened = await loaded.grants.openUndoRun(sub, grantId)
                if (opened.ok) {
                    run = opened.run
                }
                const handle = opened.ok ? handleOf(opened.handles, grantId) : undefined
                if (handle === undefined) {
                    loaded.undo.cancelFolderUndo(ticket)
                    showLines(open.origin, [openFailureLine(opened, grantId)], true)
                }
                else if (folderGrantUndoBlocked(sub)) {
                    keepPanel = true
                    lines = []
                }
                else {
                    showLines(open.origin, grantExecuteLines(await loaded.undo.executeGrantFolderUndo(ticket, choice, {
                        sub, grant: grantId, handle, holds: () => loaded.grants.folderGrantSubjectHolds(sub),
                    }), open.notice), true)
                }
            }
        }
        catch (error) {
            console.error(error)
            lines = []
        }
        finally {
            if (run !== null) {
                await closeGrantRun(loaded.grants, run)
            }
            panel = null
            if (keepPanel) {
                openPanel(open)
            }
            flight = false
            if (open.owner.kind === 'grant') {
                grantUndoEpoch++
            }
            onChange()
        }
    }

    /** Cancel or Close: a conflict panel's ticket is dropped and the panel goes. Always allowed. */
    function cancel(): void {
        dropPanel()
    }

    /** The surface's reason for the open panel or the shown result is gone (a new reply, another workspace): both go. */
    function keepOnly(origins: ReadonlySet<string>): void {
        if (wanted !== null && !origins.has(wanted)) {
            wanted = null
        }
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
        /** The last lines an undo confirmed in a panel wrote; an immediate Undo's lines reset it, clearing the lines does not. */
        get confirmed() { return confirmed },
        get opener() { return opener },
        start,
        startGrant,
        choose,
        cancel,
        keepOnly,
        destroy,
    }
}

export type FolderUndoController = ReturnType<typeof createFolderUndoController>
