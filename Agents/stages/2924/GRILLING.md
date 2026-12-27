STATUS: 5 OPEN PRODUCT QUESTIONS

# #2924 + #2580: product choices in PLAN r0 that no MC entry settles

## Summary
- Q1 and Q2 are the plan's own open items and are really open.
- Q3 is wrongly marked "no decision needed": the ruling it rests on was asked with a wrong fact, and the plan cuts a sound that plays on today.
- Q4 and Q5 are choices the plan makes without flagging them.
- Refuted premise (plan, "To tell the maintainer"): a decision is needed (Q3).
- Dependency, not a question: the "has replied" notice for Hybrid and Quick Chat replies is built by #3040 (its PLAN.md cites MC-17000). Today `announceReply` is called only from `src/ts/process/index.svelte.ts:561` (character chats). If this PR merges first, the MC-16973 "finished replies" part is not met for those replies until #3040 merges.
- Source opened at 160e51bcb. Nothing was run. "Today" is read from source, not observed.

## Open questions

### Q1. You send, close to tray, and reopen before the reply is finished. Is it read by itself?
- Today: the tray does not touch speech. The page is not told (#2580 measurement), and `UtilityScreen` stays attached (`src/lib/Utility/UtilityScreen.svelte:217-219`), so the reply is read, even while still in the tray.
- A. Stays silent; Read aloud works (planned). Same as Esc in Quick Chat. A user who returned to watch the reply hears nothing.
- B. If nothing of it was heard yet, it is read once when it finishes. Same as leaving the Hybrid screen and coming back.
- Recommendation: A. Closing to tray is a deliberate "go quiet", like closing Quick Chat.
- Checked: MC-16971 (Quick Chat only), MC-16972, MC-16465, MC-14182 item 3, MC-14725; #2924 line "Closing to the tray releases the audio" (stops the sound, says nothing about after the return).

### Q2. In Quick Chat you tap "Set up voice", "Fix voice" or "Voice settings". What is behind the settings?
- Today: Quick Chat has no Read aloud button or notice (`src/lib/QuickChat/QuickChatCompact.svelte`, turn list). On the full screen the button opens the manager over that screen (`src/lib/Utility/UtilityReadAloud.svelte`, `act` -> `openManager`).
- A. Open the full Hybrid chat, then the settings over it (planned). Closing returns to the reply. A character chat that was open underneath is left (still saved; `openFullChat`, `src/lib/Utility/hybridEntry.ts:99-111`).
- B. Leave Quick Chat and open settings over whatever was underneath. Closing does not return to the reply.
- Recommendation: A.
- Checked: MC-16974, MC-16975, MC-13111, MC-14181.

### Q3. A reply is being read by itself and you open Settings, Studio or the manager. Does the sound stop?
- Today: it goes on. The chat is only hidden (`src/App.svelte:399-404`), so the Hybrid screen stays mounted (`DefaultChatScreen.svelte:711-712`). This is also true on Android.
- MC-16972 says replies are read only where the chat shows. The plan records that the question behind it said a reply finishing behind Settings is not read today. That is wrong: it is.
- A. Stop it (planned). A part-heard reply is not resumed; an unheard one is read once when you come back. A manual Read aloud goes on, so the two differ.
- B. A reading you can already hear goes on to the end; only new automatic readings wait until the chat shows. No Stop button is visible behind Settings (same as manual today).
- C. Keep today's behavior: also read replies that finish behind Settings. This reverses MC-16972 for these three screens.
- Recommendation: B, and tell the maintainer the fact was wrong. It keeps the ruling for new replies without cutting a sentence on a short detour.
- Checked: MC-16972, MC-16975, MC-14182, MC-16465.

### Q4. A reply is still being written when you move between the full chat and Quick Chat. Whose setting decides whether it is read?
- Today: only the full screen reads; a Quick Chat send is never read (`SendSurface`, `utilityConversation.svelte.ts:1694`). A reply sent in the full screen is read even with Quick Chat open over it.
- Example: full screen "After each reply", Quick Chat "On demand" (the default). You send, press the Quick Chat shortcut, and the reply finishes there.
- A. The view you are looking at when reading would start (planned). The example stays silent; a reading already under way goes on.
- B. The view you sent from. The example is read; a Quick Chat send stays silent even after "Open full chat".
- Recommendation: A.
- Checked: MC-16975 ("later replies follow the Quick Chat choice" does not say what a reply already in flight is), MC-16972, MC-16970.

### Q5. You set Quick Chat to "After each reply" while "Read replies" is still "On demand". What should the setting do?
- Today: Quick Chat offers only Off and On demand (`ManagerAssistantVoice.svelte:315-321`). A new voice setup starts with both at On demand (`voiceStore.ts:429-430`). The help says "Quick Chat never reads more than this assistant allows."
- A. Offer all four and rely on that help line (planned). The likely first attempt picks the higher value and nothing is read, with no sign why.
- B. Offer only levels up to "Read replies". No silent setting, but the new choices are missing until the other one is raised.
- C. Offer all four and show one line when the choice is above "Read replies" (new text, 8 locales).
- D. Choosing a higher Quick Chat level also raises "Read replies". The full screen then starts reading too.
- Recommendation: C.
- Checked: MC-16970 (which values are gained, not how they relate), MC-13912 (scope cut, background only), MC-14180.

## Found settled
- Quick Chat starts at On demand, gains the two automatic levels: MC-16970.
- Esc or X stops automatic and manual sound at once; that reply is not read later, also if unfinished: MC-16971.
- Opening Quick Chat or "Open full chat" keeps a running reading, with no second request; Stop bar in Quick Chat: MC-16975.
- A notice's settings button does not end a running reading (it is a move to the full chat): MC-16975.
- Read aloud button and notice row in Quick Chat; "Off" tap says reading is off: MC-16974. The new wording naming Quick Chat states that fact; today's "off" notice has no button (`voiceView.ts` `silentCopy`), and none is added.
- "Try again" after a failed reading reads again in place: MC-14181, MC-16464.
- Leaving the Hybrid screen: heard is not resumed, unheard is read once: MC-16465.
- Tray stops the sound, the run goes on: #2924 acceptance line (ticket, not an MC); return behavior is Q1.
- Minimized is not the tray; reading goes on: MC-14182 item 3.
- Roleplay reply, waiting Utility question and due reminder post a system notice in the tray, under the existing switches; the reply chime and unread mark behave as for a minimized window: MC-16973, MC-13417.
- Reminder in the tray with notifications off is listed as missed (macOS, Linux; Windows already does): MC-16825.
- Saving, keep-alive and scheduled runs ignore the tray: MC-16973, MC-14723.
- Removing the "Another setting (kept...)" option follows from MC-16970.

## Not asked
- Side chats over a mounted Hybrid screen are read as today (unchanged, out of ticket scope).
- The 5-second limit when the full chat fails to load, and a lost tray event: rare.
