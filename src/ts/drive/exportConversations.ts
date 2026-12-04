/**
 * The conversation side of a full `.rtb` export. A saved Utility conversation this build could not read is kept on the
 * device and is left out of the file; before the export starts, one confirm names those conversations. Declining writes
 * nothing. A conversation that is damaged only after the page opened is not named here: the export walk leaves it out
 * and the saved report names it.
 */
import { language } from 'src/lang'
import { alertConfirm } from '../alert'
import { isPlaceholder } from '../process/utility/conversations/conversationModel'
import { getDatabase } from '../storage/database.svelte'
import { shownPromptNames } from './backupUpstreamSizes'
import { confirmDuringExport, type ExportSession } from './exportShell'

/** The conversation side of a `.rtb` export, injected so a test can stand in for the page. */
export interface RtbExportConversations {
    /** The names of the conversations the file will leave out because they could not be read; empty when there are none. */
    unreadable(): string[]
    /** One confirm naming them; `false` is a decline and nothing is written. Nothing is asked for an empty list. */
    confirm(session: ExportSession, names: readonly string[]): Promise<boolean>
}

/** The text of the confirm, or null when nothing is left out. */
export function exportConversationsConfirmText(names: readonly string[]): string | null {
    return names.length === 0 ? null : language.rtbExportConversationsConfirm(names.length, shownPromptNames(names))
}

/** Asks the one confirm; `true` when nothing is named or the person confirms. Declining writes nothing. */
export async function confirmExportConversations(session: ExportSession, names: readonly string[]): Promise<boolean> {
    const text = exportConversationsConfirmText(names)
    return await confirmDuringExport(session, text !== null, async () => text === null || await alertConfirm(text))
}

/** The placeholders whose units could not be read, by title, or "Untitled conversation" when the record does not read. */
export function unreadableConversationNames(): string[] {
    return (getDatabase().utilityConversations ?? [])
        .filter(isPlaceholder)
        .filter((item) => item.cause === 'damaged')
        .map((item) => typeof item.title === 'string' && item.title.trim() !== '' ? item.title : language.rtbExportConversationUntitled)
}

export function liveRtbExportConversations(): RtbExportConversations {
    return {
        unreadable: unreadableConversationNames,
        confirm: confirmExportConversations,
    }
}
