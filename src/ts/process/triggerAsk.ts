import { alertConfirm, alertToast } from '../alert'
import { language } from 'src/lang'
import { createRunSubject, type Origin, type RunSubject } from './chatOrigin'
import { isChatOnScreenOrInTray } from './chatOnScreen.svelte'
import type { CommandEntry } from './commandRegistry'
import type { RunShared, TriggerSource } from './runShared'

/**
 * The ask a trigger's command line needs before an asking command acts. A
 * trigger can run on its own, with no one looking, so each asking command is
 * confirmed with the person: which trigger, which chat, which line. The checks
 * run in a fixed order and the first that applies decides; none of them awaits
 * before the prompt is put up.
 */

const NAME_CAP = 60
const LINE_CAP = 160

// Sources answered no. A refused source stays silent for the page's life, whatever run it starts in.
const deniedSources = new Set<string>()

function capped(text: string, cap: number): string {
    return text.length > cap ? `${text.slice(0, cap)}…` : text
}

function chatNameOf(origin: Origin): string | null {
    const resolved = createRunSubject(origin).resolve()
    return resolved ? `${resolved.owner.name} / ${resolved.chat.name}` : null
}

export interface AskTriggerContext {
    shared: RunShared
    /** Where the trigger came from; a line with no label is refused. */
    from: TriggerSource | undefined
    /** The chat the line acts on now, which can differ from the run's origin after `/new` or `/chat`. */
    subject: RunSubject
    signal?: AbortSignal
}

function offScreen(originName: string): false {
    alertToast(language.slashNoticeAutoDenied(originName))
    return false
}

/**
 * Whether the trigger's line may run `entry`. False is silent unless the origin chat is off screen (a notice says so).
 * Checks, in order: the source was answered no; this run was answered no; this exact line was answered yes in this run
 * (not for an entry that asks each time); the run's origin chat is off screen; then the prompt.
 */
export function askTrigger(entry: CommandEntry, resolvedLine: string, ctx: AskTriggerContext): boolean | Promise<boolean> {
    const { shared, from } = ctx
    if (!from) {
        return false
    }
    if (deniedSources.has(from.key)) {
        return false
    }
    if (shared.deniedRun) {
        return false
    }
    const memoKey = `${from.key}\0${resolvedLine}`
    if (!entry.askEach && shared.asks.has(memoKey)) {
        return true
    }
    const originName = chatNameOf(shared.origin)
    if (originName === null) {
        return false
    }
    if (!isChatOnScreenOrInTray(shared.origin)) {
        return offScreen(originName)
    }
    const subject = ctx.subject
    const actsOn = subject.origin.chaId === shared.origin.chaId && subject.origin.chatId === shared.origin.chatId
        ? null
        : chatNameOf(subject.origin)
    const sourceName = capped(from.name, NAME_CAP)
    const sourceText = from.kind === 'character' ? language.slashSourceCharacter(sourceName) : language.slashSourceModule(sourceName)
    const lineText = capped(resolvedLine.replace(/\r?\n/g, '⏎'), LINE_CAP)
    const text = language.slashAskTrigger(sourceText, originName, lineText) + (actsOn === null ? '' : `\n${language.slashAskActsOn(actsOn)}`)
    return confirmAsk(entry, memoKey, text, originName, ctx, from)
}

async function confirmAsk(entry: CommandEntry, memoKey: string, text: string, originName: string, ctx: AskTriggerContext, from: TriggerSource): Promise<boolean> {
    const { shared, signal } = ctx
    const yes = await alertConfirm(text, { signal, stillWanted: () => isChatOnScreenOrInTray(shared.origin) })
    if (signal?.aborted) {
        return false
    }
    // The prompt may have waited behind another one while the chat left the screen: an answer then counts for nothing.
    if (!isChatOnScreenOrInTray(shared.origin)) {
        return offScreen(originName)
    }
    if (!yes) {
        deniedSources.add(from.key)
        shared.deniedRun = true
        return false
    }
    if (!entry.askEach) {
        shared.asks.add(memoKey)
    }
    return true
}

/** Test-only: forgets every refused source. */
export function resetTriggerAsksForTests(): void {
    deniedSources.clear()
}
