# #3042 plan: the reply notice on Android

Tier 1: no saved data, no manifest change, no new text, no engine change. One review, one round of fixes.

1. `utilityReplyNotice.ts` already hears every finished Hybrid or Utility reply (#3040). On Android it now posts too: chip and one sound as for a character reply (MC-17000), and the v2 reply notification behind the Reply notifications switch. Key `utility:reply:<conversation>`, one per conversation. It names who replied and never the title.
2. The v2 notice may carry `conversationId` instead of a chat. Its tap has its own intent action. A shared action would share the reminder's PendingIntent, and a reminder leads to Settings > Reminders when the conversation is gone, which makes no sense for a reply.
3. Page: a tap opens the conversation with `openReplyConversation` (#3040). At launch a conversation that is not saved is no tap, so the last character is restored (MC-1375). In a running app it changes nothing.
4. The notification is cancelled whenever its conversation comes on screen, also one an earlier process posted (`utilityOnScreen.svelte.ts`).
5. No second notice: only a reply that ended finished is reported, and the run's keep-alive and its waiting notice have ended before that.

Measured on the phone (ROWS.md, N13): #2195 row D4 once saw a page that was hidden for more than a minute finish its reply only on return, which would post this notice late. Six replies of 45 to 150 seconds, screen on and off, posted within about 0.6 seconds of the answer's end. No change was needed.
