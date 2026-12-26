import { get } from 'svelte/store'
import { restoreInProgress } from 'src/ts/drive/restoreInProgress'
import { busyKinds } from '../../memory/busyActions'

/**
 * Opening a saved conversation from outside the app: a tap or a click on a notification. It writes no reminder state and
 * starts no run.
 */

/** Whether a backup restore or an import is running; a notification then opens nothing. */
export function noticeOpenBlocked(): boolean {
    return restoreInProgress() || busyKinds().some((kind) => kind === 'import' || kind === 'backupLoad')
}

/**
 * Opens the saved conversation on the Utility screen, asking before an unsaved one is left, and then leaves
 * whatever lies over it. Settings > Reminders instead when there is no conversation to name, this page offers no Utility,
 * the conversation is not opened (gone, declined, a send being prepared) or anything fails. The Utility modules load here so
 * the callers do not carry them.
 */
export async function openConversationTarget(conversationId: string | null): Promise<void> {
    try {
        if (conversationId !== null) {
            const { utilityVisible } = await import('../../../../lib/Utility/utilityGate')
            const { pageStorageModeStore } = await import('../../../storage/pageStorageMode')
            if (utilityVisible(get(pageStorageModeStore))) {
                const entry = await import('../../../../lib/Utility/hybridEntry')
                if (await entry.openHomeConversation(conversationId)) {
                    await entry.openWaitingQuestions()
                    return
                }
            }
        }
    } catch (error) {
        console.error(error)
    }
    try {
        const { openRemindersSettings } = await import('../../../../lib/Utility/remindersSettingsEntry')
        openRemindersSettings()
    } catch (error) {
        console.error(error)
    }
}

/** What a click on a notification that names a conversation does. Never rejects. */
export async function openNoticeConversation(conversationId: string | null): Promise<void> {
    try {
        if (noticeOpenBlocked()) {
            console.warn('A notification click was dropped while a restore or an import runs')
            return
        }
        await openConversationTarget(conversationId)
    } catch (error) {
        console.error(error)
    }
}
