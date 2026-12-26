/**
 * The system notification of something that belongs to a saved conversation: a click brings the window forward and opens that
 * conversation. It imports nothing statically, so the timer that posts it stays light; a constructor that throws throws to the
 * caller.
 */
export function postConversationNotice(title: string, options: NotificationOptions, conversationId: string | null): void {
    const notification = new Notification(title, options)
    notification.onclick = () => {
        window.focus()
        void import('./conversationOpen')
            .then((open) => open.openNoticeConversation(conversationId))
            .catch((error: unknown) => { console.error(error) })
    }
}
