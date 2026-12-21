/**
 * The asker of an app-data run: one confirm card per question, shown through the page's confirm dialog. A question for the
 * same character and kind that is already open shares that card, so concurrent tool calls never stack two prompts. The
 * answer counts only when the user said yes and the run was not aborted meanwhile; an abort withdraws the open card. The run
 * owner hears of the wait through `onUserWait`, as for a tool approval.
 */
import { language } from 'src/lang'
import { consentLabelText } from '../mcp/consentLabel'
import type { AppDataAsker, AppDataQuestion } from '../mcp/appdata/appDataRun'

export type AppDataConfirm = (text: string, options: { signal: AbortSignal, stillWanted?: () => boolean }) => Promise<boolean>

export interface AppDataAskerInput {
    readonly signal: AbortSignal
    /** Called when a card opens; the function it returns is called when the card closes. */
    readonly onUserWait?: () => () => void
    /** A card still queued is never shown once this says false. */
    readonly stillWanted?: () => boolean
    /** Defaults to the page's confirm dialog, loaded when the first question is asked. */
    readonly confirm?: AppDataConfirm
}

async function pageConfirm(text: string, options: { signal: AbortSignal, stillWanted?: () => boolean }): Promise<boolean> {
    const { alertConfirm } = await import('../../alert')
    return await alertConfirm(text, options)
}

function messageOf(question: AppDataQuestion): string {
    const name = consentLabelText(question.name)
    return question.kind === 'private-character' ? language.utility.appDataAskPrivate(name) : language.utility.appDataAskCharacter(name)
}

export function createAppDataAsker(input: AppDataAskerInput): AppDataAsker {
    const confirm = input.confirm ?? pageConfirm
    const open = new Map<string, Promise<boolean>>()
    return (question) => {
        const key = `${question.kind}:${question.id}`
        const shared = open.get(key)
        if (shared !== undefined) {
            return shared
        }
        const asked = (async (): Promise<boolean> => {
            let endWait: (() => void) | undefined
            try {
                endWait = input.onUserWait?.()
            } catch {
                endWait = undefined
            }
            try {
                const answer = await confirm(messageOf(question), { signal: input.signal, ...(input.stillWanted === undefined ? {} : { stillWanted: input.stillWanted }) })
                return answer === true && !input.signal.aborted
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
