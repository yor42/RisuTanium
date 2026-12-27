/**
 * The asker of an app-data run: one confirm card per question, shown through the page's confirm dialog. A question for the
 * same character and kind that is already open shares that card, so concurrent tool calls never stack two prompts. The
 * answer counts only when the user said yes and the run was not aborted meanwhile; an abort withdraws the open card. The run
 * owner hears of the wait through `onUserWait`, as for a tool approval.
 */
import { language } from 'src/lang'
import { consentLabelText } from '../mcp/consentLabel'
import type { AppDataAsker, AppDataQuestion } from '../mcp/appdata/appDataRun'

interface AppDataConfirmOptions {
    signal: AbortSignal
    stillWanted?: () => boolean
    stop?: { label: string, onStop: () => void }
    wider?: { label: string }
    always?: { label: string }
}

export type AppDataConfirm = (text: string, options: AppDataConfirmOptions) => Promise<boolean | 'wider' | 'always'>

export interface AppDataAskerInput {
    readonly signal: AbortSignal
    /** Stops the whole reply. Offered as a third button on every question; the answer is still no and grants nothing. */
    readonly onStop?: () => void
    /** Called when a card opens; the function it returns is called when the card closes. */
    readonly onUserWait?: () => () => void
    /** A card still queued is never shown once this says false. */
    readonly stillWanted?: () => boolean
    /** Offers 'Allow for this conversation' on a character question, and 'Always allow' on a rememberable one; never on a private one. */
    readonly offerConversation?: boolean
    /** Read when a question comes up: true answers it with the user's "auto-approve everything" instead of a card. */
    readonly autoApproved?: () => Promise<boolean>
    /** Defaults to the page's confirm dialog, loaded when the first question is asked. */
    readonly confirm?: AppDataConfirm
}

async function pageConfirm(text: string, options: AppDataConfirmOptions): Promise<boolean | 'wider' | 'always'> {
    const { alertConfirm } = await import('../../alert')
    const { wider, always, ...plain } = options
    if (wider === undefined) {
        return await alertConfirm(text, plain)
    }
    return always === undefined ? await alertConfirm(text, { ...plain, wider }) : await alertConfirm(text, { ...plain, wider, always })
}

function messageOf(question: AppDataQuestion): string {
    const name = consentLabelText(question.name)
    return question.kind === 'private-character' ? language.utility.appDataAskPrivate(name) : language.utility.appDataAskCharacter(name)
}

export function createAppDataAsker(input: AppDataAskerInput): AppDataAsker {
    const confirm = input.confirm ?? pageConfirm
    const open = new Map<string, Promise<boolean | 'conversation' | 'always' | 'auto'>>()
    return (question) => {
        const key = `${question.kind}:${question.id}`
        const shared = open.get(key)
        if (shared !== undefined) {
            return shared
        }
        const asked = (async (): Promise<boolean | 'conversation' | 'always' | 'auto'> => {
            let endWait: (() => void) | undefined
            try {
                if (input.autoApproved !== undefined && await input.autoApproved()) {
                    open.delete(key)
                    return input.signal.aborted ? false : 'auto'
                }
            } catch { /* a choice that can't be read asks */ }
            try {
                endWait = input.onUserWait?.()
            } catch {
                endWait = undefined
            }
            try {
                const offered = input.offerConversation === true && question.kind === 'character'
                const offeredAlways = offered && question.rememberable === true
                const answer = await confirm(messageOf(question), {
                    signal: input.signal,
                    ...(input.stillWanted === undefined ? {} : { stillWanted: input.stillWanted }),
                    ...(input.onStop === undefined ? {} : { stop: { label: language.utility.appDataAskStop, onStop: input.onStop } }),
                    ...(offered ? { wider: { label: language.utility.appDataAskConversation } } : {}),
                    ...(offeredAlways ? { always: { label: language.utility.appDataAskAlways } } : {}),
                })
                if (input.signal.aborted) {
                    return false
                }
                if (answer === 'always') {
                    return offeredAlways ? 'always' : false
                }
                return answer === 'wider' && offered ? 'conversation' : answer === true
            } finally {
                open.delete(key)
                try {
                    endWait?.()
                } catch { /* the owner's hook never changes the answer */ }
            }
        })()
        open.set(key, asked)
        return asked
    }
}
