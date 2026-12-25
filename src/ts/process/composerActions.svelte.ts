import { get } from 'svelte/store'
import { SvelteSet } from 'svelte/reactivity'
import { DBState, selectedCharID } from '../stores.svelte'
import type { Message, character, Chat, groupChat } from '../storage/database.svelte'
import { loadSendModule, peekSendModule } from './sendChunk'
import { asError } from '../chunkLoader'
import { chatKeyOf, sendRefusalIn, starterRefusalIn } from './sendAdmission'
import { hasChimedFor, hasFailedFor, hasSilencedFor, replySoundFor } from './replyNotice'
import { replyChatLabel } from './replyErrorLabel'
import type { SendChatOriginHint } from './index.svelte'
import { sleep } from '../util'
import { language } from '../../lang'
import { alertError, alertToast } from '../alert'
import { refuseStartWhileNativeRestore } from './restoreSendRefusal'
import sendSound from '../../etc/send.mp3'
import { playUiSound } from '../uiSound/uiSound'
import { sendCharacterMessage } from './sendCharacterMessage'
import { processMultiCommand, splitCommandLine } from './command'
import { composerTextExpansion } from './customCommands'
import type { CommandLine } from './commandShortcuts'
import { createRunShared, settleRun, type RunShared } from './runShared'
import { ensureModulesOrAlert } from './moduleEnsure'
import { hasModuleStubs } from './moduleRefList'
import { isColdChat } from './coldstorageData'
import { isExpTranslator, translate } from '../translator/translator'
import { beginWork, busyTargets, isBusyIn, isShownChat, originStatus, stopAllReplyWork, stopWorkIn, writeAt, type Origin, type WorkHandle } from './chatOrigin'
import { rerollBase } from './rerollHistory'
import { detachTail, endTarget, refuseUnreadableAlt, siblingsAt, stampMissingIds, switchTo } from './chatTree'
import { markCharacterForSave } from '../storage/characterSaveMarks'
import { composerWindowFor, composerWindowTargets, isComposerWindowOpen, openComposerWindow, resetComposerWindowsForTests, turnsReachedCount, type ComposerWindow } from './generationOwnership.svelte'
import { registerDraft, unregisterDraft, COMPOSER_DRAFT_KIND } from '../localDrafts'
import * as composerDrafts from './composerDrafts.svelte'
import { PluginsReloadedError, sendBlockedByReload, stampSendStart } from '../plugins/pluginReload'
import type { ComposerDraftKey } from './composerDrafts.svelte'
import { v4 as uuidv4 } from 'uuid'

/**
 * Auto mode stops after this many consecutive ticks in which no turn reached
 * its generation setup. A random group order can pick no speaker by chance
 * (about 83% per tick in the worst setting), so the bound is set where a run
 * of that many quiet ticks in a group that can still speak is negligible.
 */
const MAX_QUIET_TICKS = 50

/**
 * Module-level state for the composer actions in flight (Send, Continue,
 * reroll, auto mode). Each action holds its own handles: a window in
 * `generationOwnership.svelte.ts` (where starters outside the composer read
 * it, open from a Send's take, from the start of a Continue, reroll, unreroll
 * or auto mode, until that action's generation hand-off returns), a lock (a
 * Send's own span, from the take until the moment before generation starts or
 * until the values go back). A handle is released only by its own holder and
 * releasing it twice changes nothing, so a late finally never clears a newer
 * action's state.
 * `autoRun` is the one running auto-mode loop; a toggle or an abort click in
 * any mounted composer instance -- including one mounted after the loop
 * started -- reaches it. All of this is global and survives a remount.
 * `isComposerBusy`/`isComposerLocked`/`isAutoModeActive` below expose "any"
 * of them read-only.
 */
interface ComposerLock {
    readonly target: { chaId: string, chatId: string }
    release(): void
}

const locks = new SvelteSet<ComposerLock>()

function acquireLock(target: { chaId: string, chatId: string }): ComposerLock {
    const lock: ComposerLock = {
        target: { chaId: target.chaId, chatId: target.chatId },
        release: () => { locks.delete(lock) },
    }
    locks.add(lock)
    return lock
}

/** One auto-mode loop, with the chat it runs in. The slot is compared by identity. */
interface AutoRun {
    readonly target: { chaId: string, chatId: string }
}

let autoRun = $state.raw<AutoRun | null>(null)

/**
 * The chat a generation writes into, and the objects it was read through.
 * `sendChatMain` hands both to `sendChat`, so a switch of chat, character or
 * Home while the reply is generated does not change where the reply goes.
 */
interface GenerationTarget {
    origin: Origin
    originHint: SendChatOriginHint
}


/**
 * A Send's own pre-append span: the taken values, its work
 * handle, abort controller, window and lock, the draft key it registered, and the
 * origin they came from (`workHandle.origin` is also the key every put-back writes
 * to). The draft key is registered under `COMPOSER_DRAFT_KIND` for as long as the
 * Send holds the taken values, so the multi-tab reload gate sees a draft in flight
 * even though the origin's per-chat record reads empty during that span; every
 * record has its own key, so one record's release never drops another's.
 * `cancelInflight` sets `settled`
 * to true when the busy button, or a delete of the take's chat or character, cancels this
 * record before its push; a
 * successful push never sets it, and instead removes the record from `inflights`
 * directly (see the `inflights.delete` call sites in `sendMain`), which is what stops a
 * later `stopTake` call (the Send's registration stop) from treating an
 * already-pushed send as still cancelable. `wrote` is true from the moment the take's own `/` pipe starts a
 * command that can change chat state or the composer draft, whether or not that command then changes
 * anything; nothing else sets it. `sendMain`'s own `finally` always runs
 * `inflights.delete` and ends the work handle -- both are harmless to
 * repeat -- but reads `settled` to decide the rest: when it is true, the busy
 * button already put the values back and closed the window and the lock, so
 * `finally` does not put them back a second time, and does not close a window
 * or a lock a later send may since have opened.
 */
interface InflightRecord {
    controller: AbortController
    workHandle: WorkHandle
    window: ComposerWindow
    lock: ComposerLock
    draftKey: string
    takenMessageInput: string
    takenMessageInputTranslate: string
    takenFileInput: string[]
    wrote: boolean
    /** The last `/setinput` value of the take's line; null when the line has none. */
    setInputText: string | null
    settled: boolean
}

/**
 * The text a put-back returns to the origin's record: the text as taken,
 * unless the take's own `/` pipe has started a command that can change chat
 * state. Then the command counts as handled however the take ended, and the
 * text is not returned: a resend would repeat what the pipe already did. The
 * draft that goes back instead is the line's last `/setinput` value, or empty
 * when it has none.
 */
function textToPutBack(record: InflightRecord): string {
    return record.wrote ? (record.setInputText ?? '') : record.takenMessageInput
}

/**
 * The Sends currently between their take and their push. A record leaves the
 * set the moment its span ends, whichever way -- so a later `stopTake` call
 * through the Send's registration (during generation, or with nothing in
 * flight) falls through to aborting the send's own controller, instead of
 * re-cancelling a send that has already finished with it.
 */
const inflights = new Set<InflightRecord>()

/**
 * Test-only reset: clears whatever in-flight record a stuck test left
 * behind, closes every window and lock, stops auto mode, and clears every
 * stored composer draft --
 * so a timed-out test cannot cascade into every test that runs after it.
 * Never called from production code.
 */
export function resetComposerActionsForTests(): void {
    for(const record of inflights){
        unregisterDraft(record.draftKey)
    }
    inflights.clear()
    locks.clear()
    resetComposerWindowsForTests()
    autoRun = null
    composerDrafts.resetComposerDraftsForTests()
}

/** True while the one-action window is open; the Send button's busy state. */
export function isComposerBusy(): boolean {
    return isComposerWindowOpen()
}

/**
 * True while a reply or preview is registered in `target`, or the composer
 * window is open for it. The shown chat's Send and Stop follow this, so a
 * reply written elsewhere does not turn them into a Stop for this chat.
 */
export function isComposerBusyIn(target: { chaId: string, chatId: string }): boolean {
    return isBusyIn(target) || composerWindowFor(target)
}

/**
 * Stops the work owned by `target` alone: its send, its unsettled take and its
 * auto mode. Another chat's work is never touched.
 */
export function stopComposerWorkIn(target: { chaId: string, chatId: string }): void {
    stopWorkIn(target)
}

/** True while any Send holds the composer, from its take until its hand-off or put-back. */
export function isComposerLocked(): boolean {
    return locks.size > 0
}

/** True while a Send holds the composer for `target` alone; a lock held for another chat does not count. */
export function isComposerLockedIn(target: { chaId: string, chatId: string }): boolean {
    for(const lock of locks){
        if(lock.target.chaId === target.chaId && lock.target.chatId === target.chatId){
            return true
        }
    }
    return false
}

/** True while auto mode's loop is running, in every composer instance. */
export function isAutoModeActive(): boolean {
    return autoRun !== null
}

/** Which generation entry point asks to run: the composer's Send, its Continue, or a new reply for the last message. */
export type GenerationAction = 'send' | 'continue' | 'regenerate'

/** What a source is asked before a generation takes anything: the chat the action addresses and the action. */
export interface GenerationRequest {
    origin: Origin
    action: GenerationAction
}

/**
 * The composer's live state, reached through its hooks. The menu-close hook
 * is required: the three text/file values are reached by key through
 * `composerDrafts.svelte.ts`, and auto mode's running state is this module's
 * own state, not per instance.
 *
 * `refuseGeneration` is optional. It runs synchronously, before a Send or
 * Send takes the draft, and before a Continue or a new reply starts, and returns
 * true when the caller refuses the action and has already shown why. A source
 * without it never refuses.
 *
 * `generationSkipped` is optional too. It runs when an action ends quietly
 * because there is nothing for it to act on (a Continue with no reply to
 * extend), so a source that recorded an earlier refusal of that action can
 * drop it.
 */
export interface ComposerActionsSource {
    closeMenu(): void
    refuseGeneration?(request: GenerationRequest): boolean
    generationSkipped?(request: GenerationRequest): void
}

/**
 * Refuses, with Send's own message, to act on the selected chat while its
 * first message is still a live cold-storage pointer. True when refused.
 */
function refuseColdSelectedChat(): boolean {
    const char = DBState.db.characters[get(selectedCharID)]
    const chat = char?.chats?.[char.chatPage]
    if(isColdChat(chat)){
        alertError(language.errors.coldStorageChatStillLoading)
        return true
    }
    return false
}

export async function send(source: ComposerActionsSource): Promise<void> {
    return sendMain(source, false)
}

export async function sendContinue(source: ComposerActionsSource): Promise<void> {
    return sendMain(source, true)
}

export async function sendMain(source: ComposerActionsSource, continueResponse: boolean): Promise<void> {
    // CHORE-07 stage 7b: refuse to run against a chat whose first
    // message is still a live cold-storage pointer -- checked before
    // processMultiCommand so /cut, /del, /multisend etc. can't mutate a
    // chat that hasn't finished loading. This runs before the take, so the
    // composer is never touched at all.
    if(refuseColdSelectedChat()){
        return
    }
    // A new send is refused while the native restore copy runs; the composer is not touched.
    if(refuseStartWhileNativeRestore()){
        return
    }

    const selectedChar = get(selectedCharID)
    const char = DBState.db.characters[selectedChar]
    if(!char){
        return
    }
    const startChat = char.chats?.[char.chatPage]
    if(!startChat){
        return
    }
    // Only this chat's own work, a native reply for it, or an open window in it refuses the send: another chat's
    // reply does not.
    if(starterRefusalIn(chatKeyOf(char, startChat)) !== null){
        return
    }

    // Continue extends the last reply and never touches the composer's draft,
    // so it takes the draft-free path.
    if(continueResponse){
        return continueLastReply(source, char, startChat)
    }

    // beginWork captures the origin (and refuses to take anything when the
    // character or chat cannot be found or given an id). The registration
    // carries the stop a delete of this chat uses on the take.
    const controller = new AbortController()
    stampSendStart(controller.signal)
    const workHandle = beginWork(char, startChat, undefined, () => stopTake(controller))
    if(!workHandle){
        return
    }

    // The first send loads the send module before anything is taken, so a failed load leaves the draft, the files and the
    // chat as they were. Nothing held meanwhile counts for admission (the registration is only 'work'), so after the load a
    // delete of this chat ends the send, and a second press or a window opened meanwhile is refused here, then the refusal
    // block and the take below run in this same synchronous stretch.
    if(peekSendModule() === null){
        try{
            await loadSendModule((error) => alertError(asError(error)))
        }
        catch{
            workHandle.end()
            return
        }
        if(controller.signal.aborted || starterRefusalIn(chatKeyOf(char, startChat)) !== null){
            workHandle.end()
            return
        }
    }

    // The source may refuse before anything is taken: the draft, the window,
    // the lock and the draft registration stay as they were. A slash command
    // is not a generation, so it is never asked, but a custom text command is
    // sent as a message, so it is. The work registration ends on every exit
    // of the check, including a hook that throws.
    let textExpansion: string | null = null
    {
        let refused = true
        try {
            const draft = composerDrafts.peek(workHandle.origin).messageInput
            textExpansion = draft.startsWith('/') ? composerTextExpansion(draft, DBState.db.slashCommands) : null
            refused = (!draft.startsWith('/') || textExpansion !== null)
                ? source.refuseGeneration?.({ origin: workHandle.origin, action: 'send' }) === true
                : false
        }
        finally {
            if(refused){
                workHandle.end()
            }
        }
        if(refused){
            return
        }
    }

    // The take: the origin's per-chat record's three values move into the
    // module-level in-flight slot synchronously, leaving that record empty
    // (composerDrafts.take drops an all-empty record at once); the send's
    // own abort controller is in place; the window and the lock open.
    const taken = composerDrafts.take(workHandle.origin)
    const takenMessageInput = taken.messageInput
    const takenMessageInputTranslate = taken.messageInputTranslate
    const takenFileInput = taken.fileInput

    const window = openComposerWindow(workHandle.origin)
    const lock = acquireLock(workHandle.origin)

    const record: InflightRecord = {
        controller,
        workHandle,
        window,
        lock,
        draftKey: uuidv4(),
        takenMessageInput,
        takenMessageInputTranslate,
        takenFileInput,
        wrote: false,
        setInputText: null,
        settled: false,
    }
    inflights.add(record)

    // Exactly one of these three outcomes is reached, and every exit from
    // the try block below goes through the one outermost finally, which
    // always ends the work handle. Past that: a handled command restores
    // the files and the translation itself, inside the try; an appended
    // message needs nothing restored; only 'refused' makes finally put the
    // taken values back. The window and the lock close in finally on every
    // outcome, unless the busy button already closed them for this record.
    // `registerDraft` runs inside the try, so a drafts-changed listener that
    // throws when the draft is registered still reaches this finally, which
    // puts the values back and closes the window and the lock. A listener
    // that also throws when the finally unregisters the draft is not covered.
    let outcome: 'appended' | 'commandHandled' | 'refused' = 'refused'
    let messageLanded = false
    // The state of a typed slash line and every trigger run it starts. The chat a `/new` or `/chat` of the line moved
    // to is shown, once, by `settleRun` in the finally, and only when the line ended well.
    let shared: RunShared | null = null
    let switchOutcome: 'ok' | 'failed' = 'failed'
    try {
        registerDraft(record.draftKey, COMPOSER_DRAFT_KIND)

        // A custom text command is sent as the message it stands for, never read as a command again; a refusal
        // later still puts back the text as typed.
        let workingText = textExpansion ?? takenMessageInput

        // Above the command branch: a slash command, the input triggers and the regex scripts all read module
        // bodies. A failed load leaves the outcome 'refused', so the finally puts the draft back; the busy button
        // aborts the wait and has already put it back.
        if(hasModuleStubs() && !(await ensureModulesOrAlert(workHandle.origin, controller.signal, { owner: char, chat: startChat }))){
            return
        }

        if(textExpansion === null && workingText.startsWith('/')){
            // The line acts on the chat the take started from, stops when the
            // take is cancelled, and owns the window the take opened.
            // The last `/setinput` of a line that ends well gives the draft that
            // goes back in place of the consumed text. A line that fails puts
            // back from the failed segment, moved back over the directly
            // preceding `/setinput` and deferred follow-up segments, so that
            // value travels in the text; the text always starts with `/`.
            let line: CommandLine | null = null
            shared = createRunShared(workHandle.origin, controller.signal)
            const commandProcessed = await processMultiCommand(workingText, {
                origin: workHandle.origin,
                shared,
                hint: { owner: char, chat: startChat },
                signal: controller.signal,
                ownsWindow: true,
                source: 'user',
                noteWrite: () => { record.wrote = true },
                setInput: (text) => { record.setInputText = text },
                onLine: (started) => { line = started },
            })
            if(controller.signal.aborted){
                return
            }
            const failedLine = line as CommandLine | null
            if(failedLine && failedLine.failedAt !== null){
                // A command failed: what did not run goes back in the draft. The start is the failed segment, moved
                // back over the directly preceding /setinput and deferred /reroll or /continue segments (a /setinput
                // keeps its value in the text, a deferred follow-up never ran and nothing posts it). It does not move
                // past any other command that ran, because that command would repeat when the line is sent again;
                // a /setinput or follow-up before such a command is lost. The commands before the start are named,
                // not repeated. Nothing is sent. A custom command that ran something and also deferred a follow-up
                // or wrote the draft is such a command, so it is never walked back over; what it left undone is named.
                const segments = splitCommandLine(takenMessageInput)
                const putBackSegments = new Set<number>(failedLine.followUps.map((followUp) => followUp.segment))
                failedLine.ran.forEach((name, at) => {
                    if(name === '/setinput'){
                        putBackSegments.add(failedLine.ranAt[at])
                    }
                })
                failedLine.ran.forEach((name, at) => {
                    if(name !== '/setinput'){
                        putBackSegments.delete(failedLine.ranAt[at])
                    }
                })
                let startAt = failedLine.failedAt
                while(startAt > 0 && putBackSegments.has(startAt - 1)){
                    startAt--
                }
                const segment = segments[startAt]
                // Postcondition on the text, whatever chose the start: the draft is a command line again, so
                // sending it never posts it as a chat message. An upstream command also matches with the slash.
                const fromStart = segment ? takenMessageInput.slice(segment.start).trimStart() : takenMessageInput
                const putBackText = fromStart.startsWith('/') ? fromStart : `/${fromStart}`
                // A custom that only wrote the draft is recorded as `/setinput` for the walk-back; it is named by its
                // own notice below, not as a command that ran.
                const pendingAt = new Set(failedLine.pending.map((pending) => pending.segment))
                const ranBefore = failedLine.ran.filter((name, at) => failedLine.ranAt[at] < startAt && !(name === '/setinput' && pendingAt.has(failedLine.ranAt[at])))
                const inside = failedLine.inside
                const insidePart = inside.segment === failedLine.failedAt && inside.ran.length > 0
                    ? `${inside.name} (${inside.ran.join(', ')})`
                    : null
                if(insidePart !== null){
                    alertToast(language.slashNoticeRanInside([...ranBefore, insidePart].join(', '), inside.name))
                }
                else if(ranBefore.length > 0){
                    alertToast(language.slashNoticeRan(ranBefore.join(', ')))
                }
                for(const pending of failedLine.pending){
                    if(pending.segment < startAt){
                        alertToast(language.slashNoticeLostInside(pending.name))
                    }
                }
                composerDrafts.putBack(workHandle.origin, {
                    messageInput: putBackText,
                    messageInputTranslate: takenMessageInputTranslate,
                    fileInput: takenFileInput,
                })
                outcome = 'commandHandled'
                inflights.delete(record)
                return
            }
            if(commandProcessed !== false || record.wrote){
                // A handled command consumes the text (as does a command line
                // that started a writing command before it failed); the
                // staged files and the translation go back into the origin's
                // record, in front of anything a late file result already
                // placed there.
                if(commandProcessed !== false){
                    switchOutcome = 'ok'
                }
                composerDrafts.putBack(workHandle.origin, {
                    messageInput: record.setInputText ?? '',
                    messageInputTranslate: takenMessageInputTranslate,
                    fileInput: takenFileInput,
                })
                outcome = 'commandHandled'
                inflights.delete(record)
                return
            }
        }

        let workingFiles = takenFileInput
        if(workingFiles.length > 0){
            for(const file of workingFiles){
                workingText = workingText + `{{inlayed::${file}}}`
            }
            workingFiles = []
        }

        if(workingText === ''){
            if(controller.signal.aborted){
                return
            }
            const status = originStatus(workHandle.origin)
            if(status === 'gone'){
                return
            }
            if(char.type !== 'group' && DBState.db.useSayNothing){
                const appendSayNothing = (chat: Chat) => {
                    if(chat.message.length === 0 || chat.message[chat.message.length - 1].role !== 'user'){
                        chat.message.push({ role: 'user', data: '*says nothing*' })
                        messageLanded = true
                    }
                }
                if(status === 'ambiguous'){
                    appendSayNothing(startChat)
                    markCharacterForSave(char.chaId)
                }
                else{
                    writeAt(workHandle.origin, (ctx) => { appendSayNothing(ctx.chat) })
                }
            }
            outcome = 'appended'
        }
        else if(char.type === 'character'){
            // `onAppended` fires inside sendCharacterMessage's own
            // synchronous push, before this await resolves, so the record
            // stops looking cancelable at the moment the message lands
            // rather than a few microtask turns later.
            await sendCharacterMessage(workHandle, char as character, startChat, workingText, controller.signal, () => {
                outcome = 'appended'
                messageLanded = true
                inflights.delete(record)
                unregisterDraft(record.draftKey)
            })
        }
        else{
            if(controller.signal.aborted){
                return
            }
            const status = originStatus(workHandle.origin)
            if(status === 'gone'){
                return
            }
            // Refused like a cut input edit: the put-back below returns the text and nothing is appended.
            if(sendBlockedByReload(controller.signal)){
                throw new PluginsReloadedError()
            }
            const message: Message = {
                role: 'user',
                data: workingText,
                time: Date.now()
            }
            if(status === 'ambiguous'){
                startChat.message.push(message)
                markCharacterForSave(char.chaId)
            }
            else{
                writeAt(workHandle.origin, (ctx) => { ctx.chat.message.push(message) })
            }
            outcome = 'appended'
            messageLanded = true
        }

        if(outcome !== 'appended'){
            return
        }
        // The cue says a user message landed: an empty send that pushed nothing still generates a reply but makes no send sound.
        if(messageLanded){
            playUiSound('send')
        }

        // Past this point a busy-button click aborts generation (the
        // fallback in stopTake), not this record: nothing is put back once
        // the message has landed.
        inflights.delete(record)
        unregisterDraft(record.draftKey)
        await sleep(10)
        // The hand-off: the lock ends the moment before the generation
        // callback is called.
        lock.release()
        await sendChatMain({ origin: workHandle.origin, originHint: { owner: char, chat: startChat } }, false, controller)
    }
    finally {
        // A finally acts only on its own action: once the busy button has
        // already cancelled this record, its cleanup already ran, and a
        // second pass here must not put the values back again. Its window and
        // lock are its own handles, released by identity and harmless to
        // release twice, so a newer send's are never touched.
        const alreadySettled = record.settled
        inflights.delete(record)
        workHandle.end()
        if(!alreadySettled){
            unregisterDraft(record.draftKey)
            if(outcome === 'refused'){
                // The taken values, exactly as they were taken (the text
                // before {{inlayed::}} inlining, and the files), go back to
                // the origin's own record by key -- whether or not that
                // record is on screen, and whichever composer instance, if
                // any, is mounted -- in front of whatever a late writer
                // already placed there.
                composerDrafts.putBack(workHandle.origin, {
                    messageInput: textToPutBack(record),
                    messageInputTranslate: takenMessageInputTranslate,
                    fileInput: takenFileInput,
                })
            }
        }
        lock.release()
        window.close()
        // After the window closes and in the same synchronous stretch, so every follow-up drain the release queues sees the
        // chat the line moved to.
        if(shared){
            settleRun(shared, alreadySettled || controller.signal.aborted ? 'aborted' : switchOutcome)
        }
    }
}

/**
 * Continue: extends the chat's last reply. The composer's draft is never read,
 * taken or cleared, so it is the same after the Continue whatever its outcome.
 * With no reply to extend (the last message is not a character's) it ends
 * before the source is asked and before the window opens, and the source may
 * drop a refusal it recorded for this action. The busy button reaches the
 * generation through the work registration, which aborts the controller;
 * nothing here is cancelable before it.
 */
async function continueLastReply(source: ComposerActionsSource, char: character | groupChat, startChat: Chat): Promise<void> {
    const controller = new AbortController()
    stampSendStart(controller.signal)
    const workHandle = beginWork(char, startChat, undefined, () => controller.abort())
    if(!workHandle){
        return
    }
    const last = startChat.message[startChat.message.length - 1]
    if(!last || last.role !== 'char'){
        workHandle.end()
        try {
            source.generationSkipped?.({ origin: workHandle.origin, action: 'continue' })
        }
        catch(error){
            console.error(error)
        }
        return
    }
    let refused = true
    try {
        refused = source.refuseGeneration?.({ origin: workHandle.origin, action: 'continue' }) === true
    }
    finally {
        if(refused){
            workHandle.end()
        }
    }
    if(refused){
        return
    }
    const window = openComposerWindow(workHandle.origin)
    try {
        await sendChatMain({ origin: workHandle.origin, originHint: { owner: char, chat: startChat } }, true, controller)
    }
    finally {
        workHandle.end()
        window.close()
    }
}

/**
 * What a tree action holds once it has passed the gate: the selected chat
 * under its work registration, and the path position it addresses. The caller
 * ends `workHandle`.
 */
interface TreeEntry {
    char: character | groupChat
    chat: Chat
    workHandle: WorkHandle
    index: number
}

/**
 * Which position a tree action addresses: the row `index` that was rendered
 * for the message `expectedId` (the last message's id for the position at the
 * end of the path), or the last message for the reroll and un-reroll buttons.
 */
type TreeTarget = { index: number, expectedId: string | undefined } | 'last'

function notifyUnreadableAlt(): void {
    alertError(language.errors.chatAltUnreadable)
}

/**
 * The gate every tree action passes before it changes anything: it refuses
 * while a generation or another composer action runs, when the selected chat
 * cannot be resolved, when the addressed row is no longer what the person
 * saw, and when the chat's alternatives cannot be read. It does not await, so
 * the checks and the mutation that follows happen in one synchronous run.
 * Null when refused; otherwise the caller owns the returned work handle.
 */
function enterTree(target: TreeTarget): TreeEntry | null {
    if(refuseColdSelectedChat()){
        return null
    }
    const char = DBState.db.characters[get(selectedCharID)]
    const chat = char?.chats?.[char.chatPage]
    if(!char || !chat){
        return null
    }
    // Every step is refused in a chat with work, a window or a native reply, including one that generates nothing.
    if(starterRefusalIn(chatKeyOf(char, chat)) !== null){
        return null
    }
    // Fills a missing chat id, as a reroll always has: the records that follow
    // are matched to their chat by it.
    const workHandle = beginWork(char, chat)
    if(!workHandle){
        return null
    }
    const entry = admitTreeTarget(char, chat, workHandle, target)
    if(!entry){
        workHandle.end()
    }
    return entry
}

function admitTreeTarget(char: character | groupChat, chat: Chat, workHandle: WorkHandle, target: TreeTarget): TreeEntry | null {
    const origin = workHandle.origin
    if(originStatus(origin) !== 'ok'){
        return null
    }
    const length = chat.message.length
    if(target === 'last'){
        if(length === 0){
            return null
        }
        if(refuseUnreadableAlt(chat, notifyUnreadableAlt)){
            return null
        }
        if(!chat.message[length - 1].chatId){
            writeAt(origin, (ctx) => { stampMissingIds(ctx.chat) })
        }
        return { char, chat, workHandle, index: length - 1 }
    }
    const { index, expectedId } = target
    if(!Number.isInteger(index) || index < 0 || index > length){
        return null
    }
    if(length === 0){
        return refuseUnreadableAlt(chat, notifyUnreadableAlt) ? null : { char, chat, workHandle, index }
    }
    const heldId = chat.message[index === length ? length - 1 : index].chatId
    if(typeof expectedId === 'string' && heldId !== expectedId){
        return null
    }
    if(refuseUnreadableAlt(chat, notifyUnreadableAlt)){
        return null
    }
    if(typeof expectedId !== 'string'){
        // A row mounted before its message had an id cannot be matched to it:
        // the ids are given now and nothing else changes; the row remounts
        // with its id and the next press acts.
        writeAt(origin, (ctx) => { stampMissingIds(ctx.chat) })
        return null
    }
    return { char, chat, workHandle, index }
}

/**
 * Moves the addressed position one sibling back or forward. True when the
 * press is a forward press past the last sibling of the last message that a
 * reroll can regenerate: the caller then regenerates.
 */
function stepInTree(entry: TreeEntry, direction: 'back' | 'forward'): boolean {
    const { chat, index } = entry
    const origin = entry.workHandle.origin
    if(index === chat.message.length){
        // The path ends here and the last message has children: the end
        // control brings back the most recently left continuation.
        if(direction === 'back'){
            const target = endTarget(chat)
            if(target !== null){
                writeAt(origin, (ctx) => { switchTo(ctx.chat, index, target) })
            }
        }
        return false
    }
    const siblings = siblingsAt(chat, index)
    const shownId = chat.message[index].chatId
    const at = siblings.findIndex((message) => message.chatId === shownId)
    if(at === -1){
        return false
    }
    const to = direction === 'back' ? at - 1 : at + 1
    if(to >= 0 && to < siblings.length){
        const headId = siblings[to].chatId
        if(headId){
            writeAt(origin, (ctx) => { switchTo(ctx.chat, index, headId) })
        }
        return false
    }
    return direction === 'forward' && index === chat.message.length - 1 && rerollBase(chat.message) !== null
}

async function stepFrom(source: ComposerActionsSource, entry: TreeEntry, direction: 'back' | 'forward', { generate = true }: { generate?: boolean } = {}): Promise<void> {
    let regenerates = false
    try {
        regenerates = stepInTree(entry, direction)
    }
    finally {
        entry.workHandle.end()
    }
    if(regenerates && generate){
        return regenerate(source)
    }
}

/**
 * Steps the position `index` to the previous or the next sibling. A forward
 * press past the last sibling generates a new reply only on the last message;
 * on any other row it changes nothing.
 */
export async function stepSibling(source: ComposerActionsSource, index: number, expectedId: string | undefined, direction: 'back' | 'forward', options: { generate?: boolean } = {}): Promise<void> {
    const entry = enterTree({ index, expectedId })
    if(!entry){
        return
    }
    return stepFrom(source, entry, direction, options)
}

/**
 * Ends the path at message `index`: the messages after it leave the path and
 * become the children of that message. Refused on the last message.
 */
export async function branchAt(source: ComposerActionsSource, index: number, expectedId: string | undefined): Promise<void> {
    const entry = enterTree({ index, expectedId })
    if(!entry){
        return
    }
    try {
        if(index >= entry.chat.message.length - 1){
            return
        }
        writeAt(entry.workHandle.origin, (ctx) => { detachTail(ctx.chat, index + 1) })
    }
    finally {
        entry.workHandle.end()
    }
}

/**
 * Replaces the last reply (the piece from `rerollBase`) with a new
 * generation. The piece leaves the path before the request, so it is kept as
 * a sibling whatever happens to the generation.
 */
async function regenerate(source: ComposerActionsSource): Promise<void> {
    const entry = enterTree('last')
    if(!entry){
        return
    }
    // No base means nothing to regenerate: that ends here, before the source is asked and before the window opens,
    // so a no-op never shows a refusal. The hook is synchronous, so the base stays valid for the cut below.
    const base = rerollBase(entry.chat.message)
    if(base === null){
        entry.workHandle.end()
        return
    }
    let refused = true
    try {
        refused = source.refuseGeneration?.({ origin: entry.workHandle.origin, action: 'regenerate' }) === true
    }
    finally {
        if(refused){
            entry.workHandle.end()
        }
    }
    if(refused){
        return
    }
    const window = openComposerWindow(entry.workHandle.origin)
    try {
        const { char, chat, workHandle } = entry
        // Closed before the chat is cut: nothing between the cut and the
        // hand-off to generation may throw.
        source.closeMenu()
        if(base < chat.message.length){
            writeAt(workHandle.origin, (ctx) => { detachTail(ctx.chat, base) })
        }
        await sendChatMain({ origin: workHandle.origin, originHint: { owner: char, chat } })
    }
    finally {
        entry.workHandle.end()
        window.close()
    }
}

/** Regeneration keeps its enterTree('last') and rerollBase guards; it skips stepInTree's last-sibling check. */
export async function regenerateNewest(source: ComposerActionsSource): Promise<void> {
    return regenerate(source)
}

/** The forward press on the last message: the next sibling, else a new generation. */
export async function reroll(source: ComposerActionsSource): Promise<void> {
    const entry = enterTree('last')
    if(!entry){
        return
    }
    return stepFrom(source, entry, 'forward')
}

/** The back press on the last message: the previous sibling. */
export async function unReroll(source: ComposerActionsSource): Promise<void> {
    const entry = enterTree('last')
    if(!entry){
        return
    }
    return stepFrom(source, entry, 'back')
}

/**
 * Hands one generation to `sendChat`. Resolves to whether the send
 * completed: false when it was refused, cancelled, or failed (the failure is
 * alerted here).
 */
export async function sendChatMain(target: GenerationTarget, continued: boolean = false, existingController?: AbortController): Promise<boolean> {

    // Every read around the send goes through the target's own chat, never
    // the selection, which may be another chat, another character or Home by
    // the time the send is handed over or has finished.
    // Only a take empties a record -- generation itself never writes one.
    const controller = existingController ?? new AbortController()
    let completed = false
    let threw = false
    try {
        const { sendChat } = peekSendModule() ?? await loadSendModule()
        completed = await sendChat(-1, {
            signal: controller.signal,
            continue: continued,
            origin: target.origin,
            originHint: target.originHint
        })
    } catch (error) {
        threw = true
        console.error(error)
        alertError(error, { reply: { chat: replyChatLabel(target.origin, target.originHint) } })
    }
    // A reply that finished off screen already sounded once in `announceReply`, whichever channel carried the sound. A stopped
    // reply plays nothing; a failed one plays only the error cue; the chime and the receive cue never both play for one reply.
    const sound = replySoundFor({
        completed,
        threw,
        aborted: controller.signal.aborted,
        failed: hasFailedFor(controller.signal),
        silenced: hasSilencedFor(controller.signal),
        chimed: hasChimedFor(controller.signal),
        playMessage: !!DBState.db.playMessage,
    })
    if(sound === 'chime'){
        const audio = new Audio(sendSound);
        audio.play().catch(() => {});
    }
    else if(sound === 'receive' || sound === 'error'){
        playUiSound(sound)
    }
    return completed
}

/**
 * Cancels a Send that is still between its take and its push: its
 * controller aborts, its registration ends, the taken values go back to the
 * origin's own record, and the window and the lock close at once.
 */
function cancelInflight(record: InflightRecord): void {
    record.settled = true
    inflights.delete(record)
    record.controller.abort()
    record.workHandle.end()
    unregisterDraft(record.draftKey)
    composerDrafts.putBack(record.workHandle.origin, {
        messageInput: textToPutBack(record),
        messageInputTranslate: record.takenMessageInputTranslate,
        fileInput: record.takenFileInput,
    })
    record.lock.release()
    record.window.close()
}

/**
 * What a delete of the take's chat does to the Send owning
 * `controller`, that one alone: before its push it is cancelled as the busy
 * button cancels it; after the push its controller is aborted, so a hand-off
 * that has not yet called `sendChat` finds the signal aborted and refuses.
 */
function stopTake(controller: AbortController): void {
    for(const record of inflights){
        if(record.controller === controller && !record.settled){
            cancelInflight(record)
            return
        }
    }
    controller.abort()
}

export function abortChat(): void {
    // Stop-all is each chat's own Stop (MC-3790): every chat that shows Stop,
    // by a reply or preview registration or an open composer window, gets
    // exactly what that chat's Stop does, so a take, an auto run, a
    // regenerate and a trigger run beside a reply stop through their own
    // registrations. The chats are fixed before the first stop, since each
    // stop closes windows and ends registrations. A throw in one registration's
    // stop is isolated by `stopRegistrations`, so it never skips another chat.
    // The sweep then stops every reply and preview, whatever chat holds it,
    // including a recovered apply.
    const targets = [...composerWindowTargets(), ...busyTargets()]
    for(const target of targets){
        stopComposerWorkIn(target)
    }
    stopAllReplyWork()
}

/** True while the chat on screen is the one `origin` names. */
function isShowingChat(origin: Origin): boolean {
    return isShownChat(origin)
}

/**
 * Resolves after the event loop has run other tasks. A message on a channel
 * is not delayed in a hidden tab or by nested timers, as `setTimeout(0)` is.
 */
function yieldToEventLoop(): Promise<void> {
    if(typeof MessageChannel === 'undefined'){
        return new Promise<void>((resolve) => setTimeout(resolve, 0))
    }
    return new Promise<void>((resolve) => {
        const { port1, port2 } = new MessageChannel()
        port1.onmessage = () => {
            port1.close()
            port2.close()
            resolve()
        }
        port2.postMessage(null)
    })
}

export async function runAutoMode(source: ComposerActionsSource): Promise<void> {
    // Running state is module-level, so stopping auto mode from any
    // instance -- including one mounted after the loop started -- is never
    // refused, even while its own loop below holds the window open.
    if(autoRun){
        autoRun = null
        return
    }
    const char = DBState.db.characters[get(selectedCharID)]
    const chat = char?.chats?.[char.chatPage]
    if(!char || !chat){
        return
    }
    if(refuseStartWhileNativeRestore()){
        return
    }
    if(starterRefusalIn(chatKeyOf(char, chat)) !== null){
        return
    }
    // Every tick generates into the chat auto mode was started in. A delete of
    // that chat switches the loop off; the tick in flight is a send of its own
    // and is stopped through its own registration.
    // The run is compared by identity: a loop that was switched off and ends
    // late must neither clear a newer run's slot nor go on ticking because a
    // newer run is active.
    let startedRun: AutoRun | null = null
    const workHandle = beginWork(char, chat, undefined, () => {
        if(startedRun && autoRun === startedRun){
            autoRun = null
        }
    })
    if(!workHandle){
        return
    }
    const target: GenerationTarget = { origin: workHandle.origin, originHint: { owner: char, chat } }
    const run: AutoRun = { target: { chaId: target.origin.chaId, chatId: target.origin.chatId } }
    startedRun = run
    autoRun = run
    const window = openComposerWindow(target.origin)
    try {
        let quietTicks = 0
        while(autoRun === run){
            // The run's chat and the chat on screen are read in the same
            // synchronous stretch as the tick's `sendChat`: no await between
            // the reads and the call. The run's own window is open, so only
            // the send rules apply here.
            if(sendRefusalIn(run.target) !== null || !isShowingChat(target.origin)){
                break
            }
            const turnsBefore = turnsReachedCount(target.origin)
            const completed = await sendChatMain(target)
            if(!completed || !isShowingChat(target.origin)){
                break
            }
            quietTicks = turnsReachedCount(target.origin) === turnsBefore ? quietTicks + 1 : 0
            if(quietTicks >= MAX_QUIET_TICKS){
                break
            }
            // A quiet tick (a group with nobody to speak) ends without awaiting
            // anything, and would otherwise let the next one start on resolved
            // promises alone and never hand control back to the page. A stop,
            // a switch of chat, or another send taking the chat that lands
            // here is seen at the top of the loop before another tick starts.
            await yieldToEventLoop()
        }
    }
    finally {
        // Every exit -- the loop's own stop, a switch to another chat or
        // character, a toggle from another instance, or a throw from
        // sendChatMain -- leaves this run's slot cleared, since it is module
        // state and a stuck run here would survive a remount. A newer run's
        // slot is never cleared.
        workHandle.end()
        if(autoRun === run){
            autoRun = null
        }
        window.close()
    }
}

/**
 * Both translation directions: captures `key`'s record's source field when
 * the request starts, and writes the derived field only while that same
 * record's source field still holds exactly that text when the result
 * comes back -- whether or not the record is on screen by then, and
 * regardless of which composer instance, if any, started the call. `key`
 * is resolved (filling any missing id) by the caller, from an event handler.
 */
export async function updateInputTransateMessage(key: ComposerDraftKey, reverse: boolean): Promise<void> {
    if(!DBState.db.useAutoTranslateInput){
        return
    }
    if(isExpTranslator()){
        if(!reverse){
            composerDrafts.write(key, (r) => { r.messageInputTranslate = '' })
            return
        }
        if(composerDrafts.peek(key).messageInputTranslate === '') {
            composerDrafts.write(key, (r) => { r.messageInput = '' })
            return
        }
        const lastMessageInputTranslate = composerDrafts.peek(key).messageInputTranslate
        await sleep(1500)
        if(lastMessageInputTranslate === composerDrafts.peek(key).messageInputTranslate){
            // The derived field is written only while the source field
            // still holds exactly the text that was sent for translation --
            // a result whose source changed while the request was in
            // flight is discarded rather than overwriting newer input.
            const sourceText = composerDrafts.peek(key).messageInputTranslate
            translate(sourceText, reverse).then((translatedMessage) => {
                if(translatedMessage && composerDrafts.peek(key).messageInputTranslate === sourceText){
                    composerDrafts.write(key, (r) => { r.messageInput = translatedMessage })
                }
            })
        }
        return

    }
    if(reverse && composerDrafts.peek(key).messageInputTranslate === '') {
        composerDrafts.write(key, (r) => { r.messageInput = '' })
        return
    }
    if(!reverse && composerDrafts.peek(key).messageInput === '') {
        composerDrafts.write(key, (r) => { r.messageInputTranslate = '' })
        return
    }
    const sourceText = reverse ? composerDrafts.peek(key).messageInputTranslate : composerDrafts.peek(key).messageInput
    translate(sourceText, reverse).then((translatedMessage) => {
        if(!translatedMessage){
            return
        }
        const currentSourceText = reverse ? composerDrafts.peek(key).messageInputTranslate : composerDrafts.peek(key).messageInput
        if(currentSourceText !== sourceText){
            return
        }
        if(reverse)
            composerDrafts.write(key, (r) => { r.messageInput = translatedMessage })
        else
            composerDrafts.write(key, (r) => { r.messageInputTranslate = translatedMessage })
    })
}
