import type { Chat, OnboardingQuestion } from './storage/database.svelte'
import { getChatVar } from './parser/chatVar.svelte'
import { DBState } from './stores.svelte'
import { onboardingChatReady } from './onboarding'

// The `key=value` lines of a defaults template; a non-string template yields no entries.
function parseDefaults(template: string | undefined): [string, string][] {
    const entries: [string, string][] = []
    if (typeof template !== 'string') {
        return entries
    }
    for (const line of template.split('\n')) {
        const [key, value] = line.split('=')
        if (key && value) {
            entries.push([key, value])
        }
    }
    return entries
}

type ScriptState = NonNullable<Chat['scriptstate']>

/**
 * Reads the current value of a chat variable, or undefined when it is unset. With `chat` the value is read from that
 * chat, falling back to the character's and the template's defaults like `getChatVar`; without it, from the selection.
 */
export function readOnboardingVar(varName: string, chat?: Chat, defaultVariables?: string): string | undefined {
    if (!chat) {
        const value = getChatVar(varName)
        return value === 'null' ? undefined : value
    }
    const state = chat.scriptstate?.['$' + varName]
    if (state !== undefined && state !== null) {
        const stored = state.toString()
        return stored === 'null' ? undefined : stored
    }
    const found = parseDefaults(defaultVariables)
        .concat(parseDefaults(DBState.db.templateDefaultVariables))
        .find((entry) => entry[0] === varName)
    return found && found[1] !== 'null' ? found[1] : undefined
}

export function readFormAnswers(questions: OnboardingQuestion[], chat?: Chat, defaultVariables?: string): Record<string, string> {
    const answers: Record<string, string> = {}
    for (const question of questions) {
        if (!question.varName) {
            continue
        }
        const value = readOnboardingVar(question.varName, chat, defaultVariables)
        if (value !== undefined) {
            answers[question.varName] = value
        }
    }
    return answers
}

/** Writes the answers to the given chat's variables and marks that same chat's onboarding as done. */
export function applyOnboardingAnswers(chat: Chat, answers: Record<string, string>) {
    for (const [varName, value] of Object.entries(answers)) {
        if (varName) {
            chat.scriptstate ??= {}
            chat.scriptstate['$' + varName] = value
        }
    }
    chat.onboardingDone = true
}

/**
 * The variables an open HTML onboarding wrote, bound to one chat object for the whole session. Every later write,
 * restore and done mark goes to that object, never to the current selection, so a chat switch cannot redirect them.
 * A plugin that replaces the chat object while the layer is open leaves the writes in the replacement.
 */
export interface HtmlVarSession {
    readonly chat: Chat
    /** The variables at open time; a touched name missing here was absent. */
    readonly before: Readonly<ScriptState>
    /** The `$`-prefixed keys written during the session. */
    readonly touched: Set<string>
    state: 'open' | 'restored' | 'settled'
}

/**
 * Starts a session on `chat`, or returns null while its variables are not the real ones (a cold-storage pointer),
 * because the open-time values of a stub would make the restore delete keys the load later assigns.
 */
export function beginHtmlVarSession(chat: Chat | undefined): HtmlVarSession | null {
    if (!onboardingChatReady(chat)) {
        return null
    }
    return {
        chat,
        before: { ...(chat.scriptstate ?? {}) },
        touched: new Set(),
        state: 'open',
    }
}

/** Writes one variable on the session's chat while the session is open; otherwise it changes and records nothing. */
export function writeHtmlVar(session: HtmlVarSession, name: string, value: string): boolean {
    if (session.state !== 'open') {
        return false
    }
    const key = '$' + name
    session.chat.scriptstate ??= {}
    session.chat.scriptstate[key] = value
    session.touched.add(key)
    return true
}

/**
 * Puts back exactly the touched keys on the session's chat: the open-time value with its type, or removed when it was
 * absent. Runs at most once; a settled or restored session does nothing. Returns whether any key was restored.
 */
export function restoreHtmlVars(session: HtmlVarSession): boolean {
    if (session.state !== 'open') {
        return false
    }
    session.state = 'restored'
    const scriptstate = session.chat.scriptstate
    if (!scriptstate) {
        return false
    }
    for (const key of session.touched) {
        if (Object.prototype.hasOwnProperty.call(session.before, key)) {
            scriptstate[key] = session.before[key]
        } else {
            delete scriptstate[key]
        }
    }
    return session.touched.size > 0
}

/** Done: keeps the written values, settles the session so no later restore acts, and marks the chat's onboarding done. */
export function finishHtmlSession(session: HtmlVarSession) {
    session.state = 'settled'
    session.chat.onboardingDone = true
}

/** Skip: restores the touched keys and marks the session's chat's onboarding done. */
export function skipHtmlSession(session: HtmlVarSession) {
    restoreHtmlVars(session)
    session.chat.onboardingDone = true
}
