/**
 * The notification deep link and the launch order. A tap on a reply notice names the chat that replied, a
 * tap on a reminder notification names a saved conversation; the host holds that target until the page asks
 * for it (`requestOpenTarget`) and answers through `window.__risuTaniumLaunchTarget`. The target comes from
 * outside the app, so it is validated here again. A chat target opens only an existing, non-trashed,
 * non-hidden character through the ordinary pick, and only a chat that exists exactly once in it. A
 * conversation target opens that conversation on the Utility screen with its ordinary leave question, or
 * Settings > Reminders when that is not possible; it writes no reminder state and starts no run. A tap on
 * the notice of a Hybrid or Utility reply names its conversation too, but never leads to Settings > Reminders:
 * a conversation that is gone is no tap at launch and leaves a running app where it was. Anything else is
 * treated as no tap. A click on a Windows or Node reply notice opens its chat by the same rules
 * (`openNoticeChat`).
 *
 * Launch order (`startLaunchNavigation`, the boot's last step): the target, when it resolves, is opened as
 * the user's own pick and the last-character restore is told the launch is claimed, so a cold tap shows
 * the target and not the remembered character. The recorder is armed before the pick, so the target is
 * remembered once its chat has opened. A refused or unknown target is no tap and the restore runs as usual.
 * With no target and the device's startup-resume preference on, a resume that plans to open claims the launch the
 * same way and opens the default assistant's chat instead of the remembered character; a resume that has
 * no plan changes nothing. A tap that arrives later (a warm tap, or an answer after the wait) opens the
 * same way, over whatever is open; a chat or a conversation it opens counts as user navigation: a pending
 * restore pick ends superseded.
 */
import { changeCharOrAlert } from '../characterPick'
import { openChatOf } from '../chatShell/chatOpen'
import { resolveRestoreIndex } from '../lastCharacterMemory'
import { startLastCharacterRestore } from '../lastCharacterRestore'
import { readAt } from '../process/chatOrigin'
import { noticeOpenBlocked, openConversationTarget, openReplyConversation } from '../process/utility/schedules/conversationOpen'
import { readStartupResume } from '../../lib/Utility/startupResumePref'
import { getDatabase } from '../storage/database.svelte'
import { onKeepAliveHost, type KeepAliveHostObject } from './keepAliveService'

declare global {
    interface Window {
        /** Called by the host with the target a notification tap named, or null when there is none. */
        __risuTaniumLaunchTarget?: (target: unknown) => void
        /** Called by the host when a tap arrives while the app is running; the page then asks again. */
        __risuTaniumLaunchTargetReady?: () => void
    }
}

/** How long the launch waits for the host's answer before it restores as usual. */
const ANSWER_WAIT_MS = 1000

/** The longest id the host accepts; the same limit is applied again here. */
const MAX_ID_LENGTH = 200

const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f-\u009f]/

interface ChatLaunchTarget {
    kind: 'chat'
    chaId: string
    chatId: string
}

interface ConversationLaunchTarget {
    kind: 'conversation'
    conversationId: string
}

interface ReplyConversationLaunchTarget {
    kind: 'replyConversation'
    conversationId: string
}

type LaunchTarget = ChatLaunchTarget | ConversationLaunchTarget | ReplyConversationLaunchTarget

type ResolvedTarget = (ChatLaunchTarget & { index: number }) | ConversationLaunchTarget | ReplyConversationLaunchTarget

/** none: no host, nothing to wait for. waiting: asked, no answer yet. held: answered, not yet taken. done: the launch order ran. */
type Phase = 'none' | 'waiting' | 'held' | 'done'

let phase: Phase = 'none'
let heldTarget: LaunchTarget | null = null
let activeHost: KeepAliveHostObject | null = null
let wakeLaunch: (() => void) | null = null

type StartupResumeModule = typeof import('../../lib/Utility/startupResume')

/** The resume module, loaded only for a launch with the preference on; null when it is off or the load failed. */
let resumeModule: StartupResumeModule | null = null

let settleLaunch: () => void = () => {}
let launchSettled = new Promise<void>((resolve) => { settleLaunch = resolve })

/** Resolves once the launch order has run and the tapped target or the startup resume has finished opening. Never rejects. */
export function whenLaunchSettled(): Promise<void> {
    return launchSettled
}

function idOf(value: unknown): string | null {
    if (typeof value !== 'string' || value.length < 1 || value.length > MAX_ID_LENGTH || CONTROL_CHARACTERS.test(value)) {
        return null
    }
    return value
}

/** The target in the host's answer, or null for no answer, no target, one that does not fit or one that is of two kinds. */
function targetOf(raw: unknown): LaunchTarget | null {
    if (typeof raw !== 'object' || raw === null) {
        return null
    }
    const chaId = idOf((raw as { chaId?: unknown }).chaId)
    const chatId = idOf((raw as { chatId?: unknown }).chatId)
    const conversationId = idOf((raw as { conversationId?: unknown }).conversationId)
    const replyConversationId = idOf((raw as { replyConversationId?: unknown }).replyConversationId)
    const named: LaunchTarget[] = []
    if (chaId !== null && chatId !== null) {
        named.push({ kind: 'chat', chaId, chatId })
    }
    if (conversationId !== null) {
        named.push({ kind: 'conversation', conversationId })
    }
    if (replyConversationId !== null) {
        named.push({ kind: 'replyConversation', conversationId: replyConversationId })
    }
    return named.length === 1 ? named[0] : null
}

/**
 * `target` ready to open, or null when it must not be: a backup restore or an import is running, or a chat
 * target's character is missing, trashed or hidden. A refusal is a console warning only. A reminder's conversation
 * that cannot be opened still resolves, because it then leads to Settings > Reminders. A reply's conversation resolves
 * too, because the open one may be unsaved; only the launch asks whether it still exists (`replyConversationGone`).
 */
function resolveLaunchTarget(target: LaunchTarget): ResolvedTarget | null {
    if (noticeOpenBlocked()) {
        console.warn('A notification tap was dropped while a restore or an import runs')
        return null
    }
    if (target.kind !== 'chat') {
        return target
    }
    const index = resolveRestoreIndex(getDatabase().characters, target.chaId)
    if (index === null) {
        console.warn('A notification tap named a character that cannot be opened')
        return null
    }
    return { ...target, index }
}

/** At launch no conversation is open yet, so a reply's conversation that is not saved is gone. */
function replyConversationGone(target: ResolvedTarget): boolean {
    return target.kind === 'replyConversation'
        && !(getDatabase().utilityConversations ?? []).some((saved) => saved.id === target.conversationId)
}

/**
 * Opens the target: a conversation through `openConversationTarget` or `openReplyConversation`, a chat as an ordinary, non-quiet pick.
 * For a chat, an archived character is restored first, and a failed restore shows the usual alert and
 * leaves the app where it was. The pick is given the chat, so a question about an unfinished chat is about that one
 * and the character is selected on it; `openChatOf` then switches a character that was already selected. A chat that
 * is gone or held twice, or a character id held twice, names nothing, so the character stays on its current chat.
 * A chat target closes and opens nothing else.
 */
async function openResolved(target: ResolvedTarget): Promise<void> {
    if (target.kind === 'conversation') {
        await openConversationTarget(target.conversationId)
        return
    }
    if (target.kind === 'replyConversation') {
        await openReplyConversation(target.conversationId)
        return
    }
    try {
        const outcome = await changeCharOrAlert('notification.openChat', target.index, { chatId: target.chatId })
        if (outcome !== 'selected') {
            return
        }
        readAt({ chaId: target.chaId, chatId: target.chatId }, (context) => {
            openChatOf(context.owner, context.chat)
        })
    } catch (error) {
        console.error(error)
    }
}

function openLater(target: LaunchTarget): void {
    try {
        const resolved = resolveLaunchTarget(target)
        if (resolved) {
            void openResolved(resolved)
        }
    } catch (error) {
        console.error(error)
    }
}

/** A click on a Windows or Node reply notice: the chat opens as for a warm tap on it. Never throws. */
export function openNoticeChat(chaId: string, chatId: string): void {
    openLater({ kind: 'chat', chaId, chatId })
}

/** The host's answer. It never throws: the host calls it through the page's script evaluation. */
function onAnswer(raw: unknown): void {
    try {
        const target = targetOf(raw)
        if (phase === 'done') {
            if (target) {
                openLater(target)
            }
            return
        }
        if (phase === 'none') {
            return
        }
        // A later "no target" never replaces a target that is already held.
        if (target) {
            heldTarget = target
        }
        phase = 'held'
        wakeLaunch?.()
    } catch (error) {
        console.error(error)
    }
}

function askHost(): boolean {
    try {
        // Called as a method: the host bridge object needs its receiver.
        activeHost?.requestOpenTarget?.()
        return true
    } catch (error) {
        console.error(error)
        return false
    }
}

function onReady(): void {
    if (phase !== 'none') {
        askHost()
    }
}

/**
 * Installs the answer hooks and asks the host for the pending target, when the host can give one. Without
 * `requestOpenTarget` (web, desktop, an old host) nothing is installed and the launch never waits. A host
 * that refuses the request is the same as no host. Never throws.
 */
export function installLaunchTarget(host: KeepAliveHostObject): void {
    if (typeof host.requestOpenTarget !== 'function') {
        return
    }
    activeHost = host
    heldTarget = null
    window.__risuTaniumLaunchTarget = onAnswer
    window.__risuTaniumLaunchTargetReady = onReady
    phase = 'waiting'
    if (!askHost()) {
        phase = 'none'
    }
}

// `startKeepAliveService` hands the host over before the boot's launch order is reached.
onKeepAliveHost(installLaunchTarget)

function waitForAnswer(): Promise<void> {
    return new Promise<void>((resolve) => {
        const timer = setTimeout(finish, ANSWER_WAIT_MS)
        function finish(): void {
            clearTimeout(timer)
            wakeLaunch = null
            resolve()
        }
        wakeLaunch = finish
    })
}

/**
 * One synchronous block: take the target, resolve it, plan the startup resume when no target resolved, tell the
 * restore whether the launch is claimed (this arms the recorder before the pick, so an unarchived target is
 * recorded), then open the target or the resume. The claim must come from the resolution and the plan and not
 * from a selection read after the pick: an archived target's pick waits with the selection still at Home, which
 * would let the restore pick a second character. A plan that throws is no plan, and the restore runs as usual.
 */
function runLaunchStretch(): void {
    const target = heldTarget
    heldTarget = null
    phase = 'done'
    let resolved: ResolvedTarget | null = null
    try {
        resolved = target ? resolveLaunchTarget(target) : null
        if (resolved !== null && replyConversationGone(resolved)) {
            console.warn('A notification tap named a conversation that is gone')
            resolved = null
        }
    } catch (error) {
        console.error(error)
    }
    const resume = resumeModule
    resumeModule = null
    let resumeDeps: ReturnType<StartupResumeModule['productionStartupResumeDeps']> | null = null
    let plan: ReturnType<StartupResumeModule['planStartupResume']> = null
    if (resolved === null && resume !== null) {
        try {
            resumeDeps = resume.productionStartupResumeDeps()
            plan = resume.planStartupResume(resumeDeps)
        } catch (error) {
            console.error(error)
            plan = null
        }
    }
    try {
        void startLastCharacterRestore(undefined, { launchClaimed: resolved !== null || plan !== null })
    } catch (error) {
        console.error(error)
    }
    let opening: Promise<unknown> = Promise.resolve()
    if (resolved) {
        opening = openResolved(resolved)
    } else if (resume !== null && resumeDeps !== null && plan !== null) {
        opening = resume.applyStartupResume(plan, resumeDeps)
    }
    void Promise.resolve(opening).then(settleLaunch, (error: unknown) => {
        console.error(error)
        settleLaunch()
    })
}

/**
 * The boot's last step. With no host, or an answer already in, the launch order runs before this returns;
 * while the host's answer is still pending it waits for it at most `ANSWER_WAIT_MS`, and an answer after that
 * opens as a warm tap. With the startup-resume preference on, the resume module is loaded first (an await
 * that does not happen with it off). Not awaited by the boot; never throws and never rejects.
 */
export async function startLaunchNavigation(): Promise<void> {
    resumeModule = null
    try {
        if (readStartupResume()) {
            resumeModule = await import('../../lib/Utility/startupResume')
        }
    } catch (error) {
        console.error(error)
        resumeModule = null
    }
    try {
        if (phase === 'waiting') {
            await waitForAnswer()
        }
    } catch (error) {
        console.error(error)
    }
    try {
        runLaunchStretch()
    } catch (error) {
        console.error(error)
        settleLaunch()
    }
}

/** Puts the module back to its initial state, for tests. */
export function resetLaunchTargetForTests(): void {
    phase = 'none'
    heldTarget = null
    activeHost = null
    wakeLaunch = null
    resumeModule = null
    launchSettled = new Promise<void>((resolve) => { settleLaunch = resolve })
    if (typeof window !== 'undefined') {
        delete window.__risuTaniumLaunchTarget
        delete window.__risuTaniumLaunchTargetReady
    }
}
