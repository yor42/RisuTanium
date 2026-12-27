import { get, writable } from "svelte/store"
import { untrack } from "svelte"
import { language } from "../lang"
import { isTauri, isNodeServer } from "src/ts/platform"
import { getDatabase, type MessageGenerationInfo } from "./storage/database.svelte"
import { alertStore as alertStoreImported } from "./stores.svelte"
import { answerShownPrompt, askPrompt, noticeShowing, promptShowing, promptWaiting, queueErrorNotice, STALE_ACCOUNT_NOTICE_ACK } from "./alertPrompts"
import type { PromptCancel } from "./alertCancel"
import { taskActionSettled, taskResultRead, taskResultShowing, taskShown } from "./alertTask.svelte"
import { postToast, toastHost } from "./toast/toastHost.svelte"

/** What the per-record conflict dialog shows for one record: text already in the person's language, and the choices offered. */
export interface PeerConflictRowView {
    id: string
    label: string
    choices: Array<'mine' | 'theirs' | 'both'>
    preselect: 'mine' | 'theirs' | 'both'
    /** The sentence that says what keep both does for this record; null for a record without that choice. */
    note: string | null
}

/** A piece of a tool approval's action line: a path is shown isolated from the text around it. */
export interface ToolApprovalActionPart {
    text: string
    path?: boolean
}

/** The classes "allow for this reply" can cover, the two workspace file classes, the file changes and deletes of a workspace folder and the two workspace server classes; the dialog words the button for the class. */
export type ToolApprovalRunClass = 'workspace-write' | 'workspace-delete' | 'folder-write' | 'folder-delete' | 'network-mcp' | 'stdio-call'

/** What a folder write does, with the paths it names (normalized, escaped and cut); the dialog words the line from it. */
export type ToolApprovalFolderAction =
    | { kind: 'create' | 'replace' | 'edit' | 'delete', path: string }
    | { kind: 'move', from: string, to: string }

/** One shown line of a folder write's diff: added, removed or an unchanged line next to a change. */
export interface ToolApprovalFolderDiffLine {
    kind: 'add' | 'del' | 'ctx'
    text: string
}

/**
 * The card of a folder write, built from the bytes that will be written: the diff of the file's text (null when the change has
 * no text diff: a move, a binary delete, a delete with no copy), the file size of a delete, and whether Undo is promised.
 * `added` and `removed` count the whole change; `hidden` counts the lines that were left out of `lines` to keep the card short.
 */
export interface ToolApprovalFolderCard {
    action: ToolApprovalFolderAction
    diff: { lines: ToolApprovalFolderDiffLine[], added: number, removed: number, hidden: number } | null
    size: string | null
    undo: 'available' | 'none'
    /** A create or replace on an Android phone folder: the file is overwritten in place, so an interrupted write can leave it incomplete. */
    inPlace?: boolean
    /** The folder is an Android phone folder: the file-changes note is followed by the in-place sentence. */
    inPlaceTier?: boolean
}

/**
 * What a tool approval shows. Everything comes from a model's tool call and renders as text only. Its answer is
 * `once`, `always` (only when `offerAlways`), `run` (only when `offerRun`), `server` (only when `offerServer`) or `deny`.
 */
export interface ToolApprovalView {
    /** Display-only lines naming the run that asks (conversation, assistant, workspace). Untrusted text: the card shows each as one line. */
    run?: readonly string[]
    /** The client the call is routed to. */
    server: string
    /** The leading line: what the call will do, with its paths marked. Empty when the tool has none. */
    action: ToolApprovalActionPart[]
    /** The call and its arguments as plain text. */
    summary: string
    /** The call changes AGENTS.md or SKILL.md, which steer later runs in the workspace. */
    instructionTarget: boolean
    offerAlways: boolean
    /** Display only. Set when the run has no workspace: "always" then covers all chats without one. */
    noWorkspace?: boolean
    /** "Allow this server for the rest of this chat" is offered (a third-party server, in the chat on screen). */
    offerServer?: boolean
    /** "Allow this class for this reply" is offered, worded for `runClass`; never offered together with `offerServer`. */
    offerRun?: boolean
    runClass?: ToolApprovalRunClass
    /** Set by `alertToolApproval` when the run owner can stop the reply: the card then offers a Stop button of this label. */
    stopLabel?: string
    /** The text an edit puts in place of the matched text; null for any other call. Empty is shown as empty. */
    replacement: string | null
    /** Set for a write to a real folder: the card shows what changes; "this reply" and "always" are offered only while the change is eligible. */
    folder?: ToolApprovalFolderCard
    /** Set on a folder card that asks because the reply has already made this many changes without asking; the dialog says so. */
    capReached?: number
    /** Set on a folder card that offers the file-changes answers: the per-reply count the note names. */
    changeLimit?: number
    /** Display only. Replaces the note of `changeLimit` for a card whose "always" works differently. */
    changesNote?: string
    /** Display only. Set on every card of an assistant folder grant: the folder's alias, escaped. The card names it and words its answers for it. */
    grantFolder?: string
    /** Display only. Set on a Session grant's card that offers "always": the card says that "always" ends with the session. */
    grantSession?: boolean
    /** Display only. Set on a folder card of an assistant's server folder: its "always" is the assistant's saved file-changes approval. */
    assistantFolder?: boolean
    /** Display only. Set on a folder_write card of an armed assistant folder grant that asks although it allows new files without asking: why. */
    autoReason?: 'exists' | 'runnable' | 'no-undo' | 'spent'
    /** Display only. Set with `autoReason` `spent`: the allowance per reply that is used up. */
    autoLimit?: number
    /** Set by a card that may be left unanswered: a last button of this label answers `later`. */
    laterLabel?: string
    /** Lines shown above the buttons. */
    notes?: readonly string[]
    /** Allow once is not offered. */
    onceBlocked?: boolean
}

/**
 * What a stdio consent prompt shows. `details` names who asks and the program, each argument and each environment entry,
 * already quoted for consent; `question` is the closing question with the disclosure. Both render as text only.
 */
export interface StdioConsentView {
    details: string
    question: string
}

/** The answer to a stdio consent prompt. */
export type StdioConsentAnswer = 'remember' | 'session' | 'once' | 'decline'

/** What an update offer shows. Every field is untrusted remote text. */
export interface UpdateOffer {
    currentVersion: string
    version: string
    notes: string
    /** Set on an Android offer, where Install downloads the file first: its size, and whether the connection is metered. Absent on desktop. */
    download?: { sizeBytes: number, metered: boolean }
}

export interface alertData{
    type: 'error'|'normal'|'none'|'ask'|'wait'|'selectChar'
            |'input'|'toast'|'wait2'|'markdown'|'select'
            |'tos'|'cardexport'|'requestdata'|'addchar'|'hypaV2'|'selectModule'
            |'chatOptions'|'branches'|'progress'|'requestlogs'
            |'staleAccountNotice'|'peerConflicts'|'parkedReply'|'updateOffer'|'presetBundle'|'toolApproval'|'stdioConsent',
    msg: string,
    submsg?: string
    datalist?: [string, string][],
    /** The rows of a `peerConflicts` prompt; its answer is the JSON of `{ [row id]: choice }`. */
    peerConflicts?: PeerConflictRowView[],
    /** The reply of a `parkedReply` prompt: the character's name and the reply text, both shown as text. Its answer is `discard` or `later`. */
    parkedReply?: { name: string, text: string },
    /** The update of an `updateOffer` prompt: the installed version, the offered version and the release notes. All three come from a remote file and render as text only. Its answer is `install` or `later`. */
    updateOffer?: UpdateOffer,
    /** The call a `toolApproval` prompt asks about. Its cancel answer is `deny`, and `later` for a waiting call of a scheduled run. */
    toolApproval?: ToolApprovalView,
    /** The program a `stdioConsent` prompt asks about. Its cancel answer is `decline`. */
    stdioConsent?: StdioConsentView,
    /** The rows of a `presetBundle` prompt and the preset names already in the list. Every string comes from a file and renders as text only. Its answer is `cancel` or the JSON of the ticked row indices. */
    presetBundle?: { rows: { name: string, folder: string | null, aiModel: string }[], existingNames: string[] },
    /** Set on a `markdown` alert whose `msg` is shown as literal text: no markdown, no chat rewrites, no HTML. */
    plain?: boolean
    stackTrace?: string;
    defaultValue?: string
    /** Set on a wait alert that can be cancelled: the action that ends the wait early. */
    onCancel?: () => void
    /** Set on a select or input prompt whose caller offered a cancel, and always on an `updateOffer` prompt: the answer its Cancel button, Back and Escape write. */
    cancelAnswer?: string
    /** Set on an error alert that has a place to fix it: a button that closes the alert, then runs `open`. */
    link?: { label: string, open: () => void }
    /** Set on an alert raised by the persistence machinery whose choice can lose data not yet durably saved or restored. Only the host that renders the alert reads it. */
    ownScheme?: 'saveGuard'
    /** Set on an `ask` prompt that offers a third button: its label. The button answers `stop`; Back and Escape still answer `no`. */
    stopLabel?: string
    /** Set on an `ask` prompt that offers a wider yes: its label. The button answers `wider` only when activated; Back still answers `no` and the global Enter `yes`. */
    widerLabel?: string
    /** Set on an `ask` prompt that offers to remember the yes: its label. The button answers `always` only when activated; Back still answers `no` and the global Enter `yes`. */
    alwaysLabel?: string
    /** Set on an `ask` prompt whose No and Yes buttons carry other words; the answers stay `no` and `yes`. */
    labels?: { yes: string, no: string }
}

type AlertGenerationInfoStoreData = {
    genInfo: MessageGenerationInfo,
    idx: number
}
export const alertGenerationInfoStore = writable<AlertGenerationInfoStoreData>(null)
export const alertStore = {
    set: (d:alertData) => {
        // Code never closes a prompt that is on screen, or a boot notice from the queue; only the user's answer does.
        if(d.type === 'none' && (promptShowing() || noticeShowing())){
            return
        }
        alertStoreImported.set(d)
    }
}

export interface AlertErrorOptions {
    link?: alertData['link']
    ownScheme?: alertData['ownScheme']
    /**
     * Marks the error as a reply's: it queues behind alerts the person can close instead of replacing them, and
     * only the person's close ends it. `chat` is the "Character: chat" label, or null when the chat cannot be named
     * (the message then shows alone).
     */
    reply?: { chat: string | null }
}

export function alertError(msg: string | Error, opts?: AlertErrorOptions) {
    console.error(msg)
    const db = getDatabase()

    let stackTrace: string | undefined = undefined; 

    if (typeof(msg) !== 'string') {
        try{
            if (msg instanceof Error) {
                stackTrace = msg.stack
                msg = msg.message
            } else {
                msg = JSON.stringify(msg)
            }
        } catch {
            msg = `${msg}`
        }
    }

    msg = msg.trim()

    const ignoredErrors = [
        '{}'
    ]

    if(ignoredErrors.includes(msg)){
        return
    }

    let submsg = ''

    //check if it's a known error
    if(msg.includes('Failed to fetch') || msg.includes("NetworkError when attempting to fetch resource.")){
        submsg =    (!isTauri && !isNodeServer) ? language.errors.networkFetchWeb : language.errors.networkFetch
    }

    if(opts?.reply){
        queueErrorNotice({
            'type': 'error',
            'msg': opts.reply.chat === null ? msg : opts.reply.chat + '\n' + msg,
            'submsg': submsg,
            'stackTrace': stackTrace,
            ...(opts.link ? { 'link': opts.link } : {}),
            ...(opts.ownScheme ? { 'ownScheme': opts.ownScheme } : {})
        })
        return
    }

    alertStoreImported.set({
        'type': 'error',
        'msg': msg,
        'submsg': submsg,
        'stackTrace': stackTrace,
        ...(opts?.link ? { 'link': opts.link } : {}),
        ...(opts?.ownScheme ? { 'ownScheme': opts.ownScheme } : {})
    })
}

/**
 * Resolves with the `msg` of the first `none` value the alert store takes, or
 * already holds. The answer comes from the value that ended the alert, as the
 * subscriber receives it, never from a later read of the store: whatever is put
 * in the store after the answer cannot replace it. Only the waiters of a notice
 * (`waitAlert`) use this, so they resolve when the notice closes. A prompt does
 * not: the first `none` may be the close of a notice that covered it, so a
 * prompt takes its answer through `askPrompt` in `alertPrompts.ts`.
 */
function alertEndMessage(): Promise<string> {
    return new Promise<string>((resolve) => {
        let settled = false
        let unsubscribe: (() => void) | undefined
        unsubscribe = alertStoreImported.subscribe((v) => {
            if (settled || v.type !== 'none') {
                return
            }
            settled = true
            resolve(v.msg)
            // On the synchronous first call `unsubscribe` is not assigned yet;
            // the check below `subscribe()` covers it.
            unsubscribe?.()
        })
        if (settled) {
            unsubscribe()
        }
    })
}

/** Waits until the alert store is `none`. */
export async function waitAlert(): Promise<void> {
    await alertEndMessage()
}

/** Alerts that are not a notice to read: nothing, a toast that closes itself, and a job's own wait or progress. */
const NOT_A_NOTICE: ReadonlySet<alertData['type']> = new Set(['none', 'toast', 'wait', 'progress'])

/**
 * When the alert on screen is a notice to read, waits until the store next takes `none`. A task result that waits for its
 * answer is a notice too, whether it is on screen or yielded under a legacy notice, so the wait ends only once it is read.
 * A running task is not a notice. Otherwise returns at once.
 */
export async function waitUnreadNotice(): Promise<void> {
    if(!NOT_A_NOTICE.has(get(alertStoreImported).type)){
        await alertEndMessage()
    }
    if(taskResultShowing()){
        await taskResultRead()
        //A Retry on the result starts another round under the same action: the notice is read only at its final answer.
        await taskActionSettled()
    }
}

export function alertNormal(msg:string){
    alertStoreImported.set({
        'type': 'normal',
        'msg': msg
    })
}

export async function alertNormalWait(msg:string){
    alertStoreImported.set({
        'type': 'normal',
        'msg': msg
    })
    await waitAlert()
}

export interface AddCharacterAnswer {
    choice: string
    files: File[] | null
}

// The prompt protocol resolves the answer's message only, so files picked inside the dialog travel here, keyed by the
// prompt object they were picked for. askPrompt gets no abort signal in alertAddCharacter, so the prompt is always
// answered and the slot is always taken or emptied.
let addCharacterFiles: { prompt: alertData, files: File[] } | null = null

/**
 * Answers the addchar prompt `prompt` with `importCharacter` and the picked `files`. Returns false, and keeps nothing,
 * unless that prompt is the value on screen, so a covered, closed or replaced dialog never takes a stale pick.
 */
export function answerAddCharacterImport(prompt: alertData, files: File[]): boolean {
    if (get(alertStoreImported) !== prompt) {
        return false
    }
    addCharacterFiles = { prompt, files }
    if (!answerShownPrompt('importCharacter')) {
        addCharacterFiles = null
        return false
    }
    return true
}

export async function alertAddCharacter(): Promise<AddCharacterAnswer> {
    const data: alertData = {
        'type': 'addchar',
        'msg': language.addCharacter
    }
    const choice = await askPrompt(data)
    const handed = addCharacterFiles
    addCharacterFiles = null
    const files = choice === 'importCharacter' && handed !== null && handed.prompt === data ? handed.files : null
    return { choice, files }
}

export async function alertChatOptions() {
    return parseInt(await askPrompt({
        'type': 'chatOptions',
        'msg': language.chatOptions
    }))
}

// Defined in alertPrompts.ts (the light module); re-exported for existing importers.
export { STALE_ACCOUNT_NOTICE_ACK }

/**
 * Posts the stale-RisuAccount-profile notice (I6) and keeps it in front of
 * any other alert until the user's own OK acknowledges it: whatever the
 * store holds while waiting -- an unrelated alert, a toast, a generic
 * 'yes', or anything else -- re-posts the notice instead of resolving. Once
 * the ack is seen, `settled` makes every later store write a no-op for this
 * subscription, including one delivered synchronously inside the same
 * `subscribe()` call that observes the ack as the store's already-current
 * value: nothing after the ack can re-post the notice or resolve twice.
 */
export function alertStaleAccountNotice(): Promise<void> {
    return new Promise<void>((resolve) => {
        const post = () => alertStoreImported.set({
            'type': 'staleAccountNotice',
            'msg': language.staleAccountProfileNotice
        })
        let settled = false
        let unsubscribe: () => void
        unsubscribe = alertStoreImported.subscribe((v) => {
            if (settled) {
                return
            }
            if (v.type === 'none' && v.msg === STALE_ACCOUNT_NOTICE_ACK) {
                settled = true
                resolve()
                // `subscribe()` calls this callback synchronously with the
                // store's current value before assigning its own return
                // value to `unsubscribe`, so on that first call this is a
                // no-op; the check below `subscribe()` covers it instead.
                unsubscribe?.()
            } else if (v.type !== 'staleAccountNotice') {
                post()
            }
        })
        // Covers the case the comment above describes: if the store already
        // held the ack when this subscription was created, `settled` is
        // already true here even though the in-callback `unsubscribe?.()`
        // had nothing to call yet.
        if (settled) {
            unsubscribe()
        }
    })
}

export async function alertSelect(msg:string[], display?:string, options?:PromptCancel & { ownScheme?: alertData['ownScheme'], signal?: AbortSignal }){
    const message = display !== undefined ? `__DISPLAY__${display}||${msg.join('||')}` : msg.join('||')
    const data: alertData = {
        'type': 'select',
        'msg': message
    }
    if(options?.cancel !== undefined){
        data.cancelAnswer = options.cancel
    }
    if(options?.ownScheme !== undefined){
        data.ownScheme = options.ownScheme
    }
    return await (options?.signal ? askPrompt(data, { signal: options.signal }) : askPrompt(data))
}

/**
 * Asks whether to install an update. Any answer other than `install`, including Escape and Back,
 * is `later`; nothing here installs.
 */
export async function alertUpdateOffer(offer: UpdateOffer): Promise<'install' | 'later'>{
    const answer = await askPrompt({
        type: 'updateOffer',
        msg: '',
        updateOffer: offer,
        cancelAnswer: 'later',
    })
    return answer === 'install' ? 'install' : 'later'
}

/**
 * Asks whether one tool call may run. Any answer other than `once`, an offered `always`, an offered `run` or an offered
 * `server`, including Escape, Back and a withdrawn prompt, is `deny`. The dialog shows `run` in place of `server`, so a
 * view that offers both honours only `run`.
 */
export async function alertToolApproval(view: ToolApprovalView, options?: { signal?: AbortSignal | null, stop?: { label: string, onStop: () => void } }): Promise<'once' | 'always' | 'server' | 'run' | 'deny'>{
    const answer = await askPrompt({
        type: 'toolApproval',
        msg: '',
        toolApproval: options?.stop === undefined ? view : { ...view, stopLabel: options.stop.label },
        cancelAnswer: 'deny',
    }, options)
    if(answer === 'stop' && options?.stop !== undefined){
        // Only the Stop button runs `onStop`; the call itself is denied and nothing is granted.
        try{
            options.stop.onStop()
        }catch{ /* a failing stop hook never turns the answer into an approval */ }
        return 'deny'
    }
    if(answer === 'once'){
        return 'once'
    }
    if(answer === 'run'){
        return view.offerRun === true ? 'run' : 'deny'
    }
    if(answer === 'server'){
        return view.offerServer === true && view.offerRun !== true ? 'server' : 'deny'
    }
    return answer === 'always' && view.offerAlways ? 'always' : 'deny'
}

/**
 * Asks about the change of a waiting call of a scheduled run, which stays open unless the person decides: only the Deny
 * button answers `deny`. Any answer other than an offered `once`, an offered `always` or `deny`, including Escape, Back
 * and a withdrawn prompt, is `later`.
 */
export async function alertPausedCall(view: ToolApprovalView): Promise<'once' | 'always' | 'deny' | 'later'>{
    const answer = await askPrompt({
        type: 'toolApproval',
        msg: '',
        toolApproval: view,
        cancelAnswer: 'later',
    })
    if(answer === 'once'){
        return view.onceBlocked === true ? 'later' : 'once'
    }
    if(answer === 'always'){
        return view.offerAlways ? 'always' : 'later'
    }
    return answer === 'deny' ? 'deny' : 'later'
}

/**
 * Asks whether a program may start for MCP tools. Any answer other than `remember`, `session` or `once`, including
 * Escape, Back and a withdrawn prompt, is `decline`.
 */
export async function alertStdioConsent(view: StdioConsentView): Promise<StdioConsentAnswer>{
    const answer = await askPrompt({
        type: 'stdioConsent',
        msg: '',
        stdioConsent: view,
        cancelAnswer: 'decline',
    })
    return answer === 'remember' || answer === 'session' || answer === 'once' ? answer : 'decline'
}

export async function alertErrorWait(msg:string){
    alertStoreImported.set({
        'type': 'wait2',
        'msg': msg
    })
    await waitAlert()
}

export function alertMd(msg:string){
    alertStoreImported.set({
        'type': 'markdown',
        'msg': msg
    })
}

/** Shows `msg` exactly as written, in a monospace block; nothing in it is parsed. */
export function alertPlain(msg:string){
    alertStoreImported.set({
        'type': 'markdown',
        'msg': msg,
        'plain': true
    })
}

export function doingAlert(){
    return taskShown() || promptWaiting() || (get(alertStoreImported).type !== 'none' && get(alertStoreImported).type !== 'toast' && get(alertStoreImported).type !== 'wait')
}

/**
 * Posts an `info` toast to the app's toast host; it never touches the alert store, so an alert that is open stays as it is.
 * A text an `info` toast already shows, held covered or paused included, is not posted again: a producer that repeats the
 * same text keeps one entry and one announcement. The read is untracked so a calling effect never subscribes to the list.
 */
export function alertToast(msg:string){
    if (untrack(() => toastHost.visible).some((toast) => toast.kind === 'info' && toast.text === msg)) {
        return
    }
    postToast({ kind: 'info', text: msg })
}

/**
 * Shows a wait notice and returns the exact object it put in the store, so a
 * caller can tell later whether the store still holds its notice. With
 * `onCancel` the notice offers a Cancel button and Escape runs it.
 */
export function alertWait(msg:string, onCancel?: () => void): alertData {
    const data: alertData = {
        'type': 'wait',
        'msg': msg
    }
    if (onCancel) {
        data.onCancel = onCancel
    }
    alertStoreImported.set(data)
    return data
}

/**
 * The text an alert shows. A wait or progress alert also shows `line` (a busy
 * refusal) under its message. The stored alert is never changed, so a caller that
 * compares the store with the object it posted still finds its own.
 */
export function displayAlertText(value: alertData, line: string | null): string {
    if(line && (value.type === 'wait' || value.type === 'progress')){
        return value.msg + '\n' + line
    }
    return value.msg
}


/** Closes the alert on screen. A prompt or a boot notice from the queue that is on screen is left alone: only the person's answer closes it. */
export function alertClear(){
    if(promptShowing() || noticeShowing()){
        return
    }
    alertStoreImported.set({
        'type': 'none',
        'msg': ''
    })
}

export async function alertSelectChar(){
    return await askPrompt({
        'type': 'selectChar',
        'msg': ''
    })
}

/**
 * Asks yes or no. With `stop`, the prompt also offers a third button: answering it runs `onStop` once and resolves false,
 * so a stop never reads as a yes. Only that button calls `onStop`; Back, Escape, a withdrawn prompt and a dropped one never do.
 * With `wider`, the prompt also offers a button that resolves `'wider'`, and with `always` one that resolves `'always'`;
 * without them the answer is only ever a boolean.
 */
export async function alertConfirm(msg:string, options?:{signal?:AbortSignal|null, ownScheme?:alertData['ownScheme'], stillWanted?:() => boolean, labels?:{yes:string, no:string}, stop?:{label:string, onStop:() => void}, wider?:undefined, always?:undefined}):Promise<boolean>
export async function alertConfirm(msg:string, options:{signal?:AbortSignal|null, ownScheme?:alertData['ownScheme'], stillWanted?:() => boolean, labels?:{yes:string, no:string}, stop?:{label:string, onStop:() => void}, wider:{label:string}, always?:undefined}):Promise<boolean|'wider'>
export async function alertConfirm(msg:string, options:{signal?:AbortSignal|null, ownScheme?:alertData['ownScheme'], stillWanted?:() => boolean, labels?:{yes:string, no:string}, stop?:{label:string, onStop:() => void}, wider?:{label:string}, always:{label:string}}):Promise<boolean|'wider'|'always'>
export async function alertConfirm(msg:string, options?:{signal?:AbortSignal|null, ownScheme?:alertData['ownScheme'], stillWanted?:() => boolean, labels?:{yes:string, no:string}, stop?:{label:string, onStop:() => void}, wider?:{label:string}, always?:{label:string}}):Promise<boolean|'wider'|'always'>{

    const answer = await askPrompt({
        'type': 'ask',
        'msg': msg,
        ...(options?.ownScheme !== undefined ? { 'ownScheme': options.ownScheme } : {}),
        ...(options?.stop !== undefined ? { 'stopLabel': options.stop.label } : {}),
        ...(options?.wider !== undefined ? { 'widerLabel': options.wider.label } : {}),
        ...(options?.always !== undefined ? { 'alwaysLabel': options.always.label } : {}),
        ...(options?.labels !== undefined ? { 'labels': options.labels } : {})
    }, options)
    if(answer === 'wider' && options?.wider !== undefined){
        return 'wider'
    }
    if(answer === 'always' && options?.always !== undefined){
        return 'always'
    }
    if(answer === 'stop' && options?.stop !== undefined){
        try{
            options.stop.onStop()
        }catch{ /* a failing stop hook never turns the answer into a yes */ }
        return false
    }
    return answer === 'yes'
}

export async function alertCardExport(type:string = ''){

    return JSON.parse(await askPrompt({
        'type': 'cardexport',
        'msg': '',
        'submsg': type
    })) as {
        type: string,
        type2: string,
    }
}

export async function alertInput(msg:string, datalist?:[string, string][], defaultValue?:string, options?:PromptCancel) {

    const data: alertData = {
        'type': 'input',
        'msg': msg,
        'datalist': datalist ?? [],
        'defaultValue': defaultValue ?? ''
    }
    if(options?.cancel !== undefined){
        data.cancelAnswer = options.cancel
    }
    return await askPrompt(data)
}

export async function alertModuleSelect(){

    return await askPrompt({
        'type': 'selectModule',
        'msg': ''
    })
}

export function alertRequestData(info:AlertGenerationInfoStoreData){
    alertGenerationInfoStore.set(info)
    alertStoreImported.set({
        'type': 'requestdata',
        'msg': info.genInfo.generationId ?? 'none'
    })
}

export function showHypaV2Alert(){
    alertStoreImported.set({
        'type': 'hypaV2',
        'msg': ""
    })
}

export function alertRequestLogs(){
    alertStoreImported.set({
        'type': 'requestlogs',
        'msg': ''
    })
}
