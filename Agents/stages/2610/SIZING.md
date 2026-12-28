# #2610, #2459, #2986 sizing: answering from another device, push notices, reminders by push (Node server)

Date 2026-12-28, source main 20b096f39. Documents only: nothing was built, run or sent. Line counts are estimates of new or changed application lines, without tests and translations. "Inferred" marks what was not read in the source or in a cited web page.

Path keys: S = `src/ts/process/utility/schedules`, N = `server/node`.

## Short answer

- **#2610 is met for file changes.** When a schedule is set to "Pause and ask me", its run on the Node server waits before a file change it has no permission for, and any signed-in page of that server can answer (#2600 to #2602). The starting setting is to refuse and report. The maintainer agrees that nothing more is to be built for it (MC-17380).
- **What is missing is the notice.** Without an open page on a computer nobody learns that a run waits. #2459 fixes that with browser push, #2986 uses the same way for reminders.
- **Two PRs**, one after the other: push with waiting questions and blocked steps (#2459), then reminders (#2986).
- **Limit to know before starting:** push needs https with a certificate the device trusts, and on an iPhone the page must be on the Home Screen. Over plain http in the home network nothing changes.

## 1. Today

### Who can answer a waiting run

| Question | Fact | Evidence |
|---|---|---|
| When a run waits | Only when "Pause and ask me" is chosen on the schedule's card; without a choice the step is refused and reported | `runOnExceptionOf`, `runPauseOf` in S/scheduleRunRule.ts |
| What waits | One kind of step only: a change in the assistant's folder. The server refuses to store any other. At most 8 waiting runs, 1 hour to 7 days, 3 questions per run | `readPause` (`url !== 'internal:folder'`), `PAUSE_LIMITS`, `RUN_ASKED_MAX` in N/schedulePauses.cjs |
| What happens to other steps | Refused, and reported as the schedule says. On a "Pause and ask me" schedule they count as "Skip it and report" | S/scheduleRunRule.ts; stage handoff of #2601 |
| Who may answer | Any browser key that has signed in with the server's password, except the runner's own key (403) | `POST /api/schedule/pauses/:key/answer` with `checkViewerKey`, N/server.cjs |
| How a page is signed in | The browser makes its own key pair; `/api/login` with the password puts the key's hash on a list; each request carries a short-lived signed token | `verifyToken`, `/api/login` in N/server.cjs; N/knownKeys.cjs |
| What an approval is worth | Only for the question it names and the permissions the page was shown; the first answer wins; no answer never means yes | `answer`, `voidedAnswer` in N/schedulePauses.cjs; MC-16912 |
| Phones | The watcher and the answer window start on every signed-in page without a check for phones, so a phone can answer. Read in the source, not tried on a phone | `bootNodeViewer` in S/scheduledRunBoot.ts; S/pauseAnswer.ts |

So #2610 asked for a store, routes, a window and an asker: all four exist. The difference to the older rulings (MC-14218, and MC-14855, "asks exactly as an attended run does") is the kinds of steps. The question to the maintainer did not say that waiting must be chosen on the schedule; lane A should say so when it asks about closing the issue. Online servers ticked on the schedule need no question per tool (MC-16191), and deleting gets its own switch in #3058.

### What a person misses

| Situation | Waiting question | Blocked step ("notify") | Reminder |
|---|---|---|---|
| Computer, page open, https or localhost, notices allowed | notice, in a background tab after up to about a minute | notice | notice |
| Phone, page open | shown in the page, no notice | toast in the page | only in the list; the assistant can't set one |
| Plain http, page open | shown in the page, no notice | toast in the page | only in the list; the assistant can't set one |
| No page open | nothing; the question ends at its time limit | shown at the next visit | missed, shown at the next visit |

Evidence: `canNotifyFrom` in S/pageCanNotify.ts, S/pauseNotify.ts, S/pauseWatch.ts, S/scheduleToolReport.ts, S/reminderTimer.ts.

Nothing for push exists: no service worker of the app (only the download helper under `public/streamsaver/`), no push keys, no package. `public/manifest.json` with `display: standalone` exists, which an iPhone needs.

## 2. Rulings (2026-12-28, `Agents/mc/approvesize.md`)

| ID | Ruling |
|---|---|
| MC-17380 | #2610 is done; no further kinds of questions there |
| MC-17381 | Browser push, not an ntfy address |
| MC-17382 | A reminder appears on every device with push on; existing ones join when their browser is next opened with push on |
| MC-17383 | The notice shows what today's notices show: the schedule's name, or the reminder's text; never a file name or chat content |
| MC-17384 | Push also for blocked steps of a schedule set to "notify"; nothing for finished replies |
| MC-17385 | A reminder the server could not send in time is sent late, up to 24 hours, with its due time; older ones are missed |
| MC-17386 | The assistant offers reminders on every page of the server once any device has push on |

## 3. How push would work

1. In Settings a person presses "Notify this device". The browser asks for permission; the page registers the service worker and sends the browser's push address to the server.
2. When a run starts to wait, the server itself sends a push to each address. It needs no open page and no work from the runner.
3. The device shows the notice. A press opens the page at the question; answering works as today, in the page, after the usual sign-in check.

### Parts

| Part | Content |
|---|---|
| N/push.cjs (new) | keys, the device list, encryption, sending, retry, removal of dead addresses |
| Routes in N/server.cjs | read the public key and the device list; add, rename and remove a device; send a test notice. All with `checkViewerKey` |
| `public/push-sw.js` (new) | shows a push, opens the page on a press. It has no `fetch` handler, so it can never serve an old app or break loading |
| Page | subscribe and unsubscribe, the device list in Settings > Reminders and scheduled runs, opening a question from a notice, no double notices |

**Encryption: own module, no package.** The standard (RFC 8291 for the content, RFC 8292 for the sender's key) needs ECDH, HKDF, AES-GCM and ES256, which Node's `crypto` has. About 150 lines, checked against the example in the RFC. The `web-push` package would add several dependencies for the same (inferred).

### When a push is sent

| Event | Hook | Rule |
|---|---|---|
| A question is stored | `create` and `again` in N/schedulePauses.cjs, only for an answer `stored`, never for `exists` | one push per question. When the write succeeded but its flush failed, the repeat answers `exists`: that question gets no push |
| A blocked step | `append` in N/scheduleOutbox.cjs, which `finish` in N/schedulePauses.cjs uses too, for an answer `stored`, when the record's `blob.tools` has `policy: 'notify'` and at least one exception. Schedules set to "Pause and ask me" are not among them | one push per record. The server checks the shape itself; a record it can't read this way sends nothing |
| A reminder is due (second PR) | a timer in the server | see section 5 |

A push is sent after the write is on disk and never delays or fails the runner's request. A failed push is tried again a few times and then given up; the question itself stays in the app as today.

### What goes through Google, Apple or Mozilla

- They can't read the content: it is encrypted for the one browser, and only that browser has the key ([RFC 8291](https://www.rfc-editor.org/info/rfc8291), [web.dev](https://web.dev/articles/push-notifications-web-push-protocol.md)).
- They do see that this server sent something to this device, when, how large, for how long it is valid and how urgent it is.
- Content: kind, title, the schedule's name or the reminder's text, the key to open. No file name, no chat content, no address of the server, no token. Today's notice for a blocked step also lists up to three reasons; the push leaves them out, because the server has no texts for them (derived; the reasons are in the page).
- The sender's contact line, which the standard asks for, is the project's public address, never the user's email.
- The message is valid only as long as the question (or 24 hours for a reminder), so a phone that was off does not show an expired question.

### Outsiders

| Who | What stops them |
|---|---|
| Someone who sees or steals a push | It holds no permission to answer. Answering needs a signed-in browser of this server |
| Someone who makes a link that looks like a pressed notice | It only opens the question; nothing is allowed without a press on Allow in the window |
| Someone who learns a device's push address | Sending to it needs the server's private push key |
| Another device that can reach the server without signing in | Every push route needs a signed-in key; the runner's key is refused |
| A signed-in page that gives a false push address, to make the server call something in the home network | https only, public addresses only, no redirects, the answer is not passed on. Two checks from N/proxyPolicy.cjs are needed: `literalHostKind` with `isKindAllowed` for an address written as numbers, and `createCheckedLookup` for names. The second alone lets `https://192.168.1.1` through, because no lookup happens for it. Push uses its own strict policy (`allowPublic` only, `allowLoopback: false`), also when `RISU_PROXY_ALLOW_PRIVATE` is on |
| A card, module, preset or model | None of them can switch push on: it needs the press in Settings and the browser's own question |

Known and unchanged: anyone who knows the password can sign in and answer (MC-14855), and there is no list of signed-in browsers to remove one from. The new device list removes push for a lost phone, not its sign-in. The screen must say this in one line.

The one warning, when push is switched on: the text appears on the lock screen, and Google, Apple or Mozilla deliver it without being able to read it.

### Saved data

| File | Content | Older versions (0.1.3 to 0.1.6) |
|---|---|---|
| `save/__push.json` (new, mode 0600) | the server's push key pair; per device: address, its two browser keys, a name, the browser key it belongs to, the notice texts in that device's language | never read, listed, served or removed. The key routes accept only hex names (`keyFileNamePattern`, present in all four), so a `__` file is invisible to them |
| `save/__push-reminders.json` (new, second PR) | section 5 | the same |

- Neither file is in the database, a `.bin` or a `.rtb`. A restore keeps the device list, because it describes devices and not saved content.
- A file this build can't read is kept and push stays off with a message; it is never written over.
- Losing the key pair makes all devices silent. The page compares the public key at each start and subscribes again by itself when the permission still stands.
- After a downgrade no push is sent. The service worker stays in the browser and does nothing.
- No new database field, so nothing for `settingsReport.ts`.

### Which pages can subscribe

| Page | Push |
|---|---|
| https with a trusted certificate, computer or Android browser | yes |
| `localhost` on the server's own computer | yes |
| https with the self-made certificate of `N/ssl` | no, until the device trusts that certificate: the browser refuses the service worker ([report](https://deanhume.com/testing-service-workers-locally-with-self-signed-certificates/)) |
| http in the home network | no |
| iPhone and iPad | from iOS 16.4, only when opened from the Home Screen, and permission only after a press ([WebKit](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados)). The Home Screen page signs in separately (inferred) |

The Settings line must name the reason on the page itself, and the server guide needs a section on it.

### How a subscription ends

- "Turn off" on the device; "Remove" for any device in the list, from any signed-in page.
- The push service answers 404 or 410: the server removes the address.
- The key it belongs to is no longer on the server's key list: not sent, and removed.
- The user takes back the permission in the browser: the next push ends with 404 or 410, or the page notices at its next start.

### No double notices

- A page whose own browser has push on does not post its own notice for waiting questions and blocked steps: both ask `pagePostsHere()` (S/pageCanNotify.ts), which then says no. Reminders do not: their timer asks `canNotify()`, which also decides whether the assistant offers reminders, so it must stay as it is and the timer needs its own check (section 5). Reload, second tab and hidden tab are covered with it, because push belongs to the browser and not to the tab.
- Each push carries the tag of its question, reminder version or record, so a repeated send replaces the notice instead of adding one.
- Two devices with push on both show it. That is wanted. After an answer on one, the notice stays on the other. A press on it says that the question is over (`pauseOver`), and a page that is opened there should close it, which is new code. Browsers require every push to show something, so a silent "take it back" push is not possible.

## 4. First PR: #2459, push with waiting questions and blocked steps

| | |
|---|---|
| Tier | 2: a new saved key, a new way out of the server, new routes. Gate 2 by `opus-reviewer` (outsider protection) |
| Size | 900 to 1,300 lines |
| New files | N/push.cjs, `public/push-sw.js`, `src/ts/push/` (subscribe, status, opening from a notice), a Settings block |
| Changed files | N/server.cjs, N/schedulePauses.cjs, N/scheduleOutbox.cjs, N/readme.md, S/pageCanNotify.ts, S/pauseNotify.ts, S/scheduleToolReport.ts, S/scheduledRunBoot.ts, `ScheduledRunsSection.svelte`, `ScheduleRunCard.svelte` (the line about notices), `en.ts` and 7 languages |
| Existing guard to respect | `src/ts/bootstrap.noServiceWorker.svelte.test.ts`: no page registers a service worker at start. It stays true when registration happens only after the press; the later check may only read an existing registration |

Tests:

- encryption against the RFC 8291 example; the sender's token verified with the public key;
- routes: no key, runner key and unknown key refused; limits on count and length; a private, loopback, http or redirecting address never reached, each written as a number and as a name, also with `RISU_PROXY_ALLOW_PRIVATE=1`;
- one push for `stored`, none for `exists`; one for `again`; none for a refused write; a push that hangs or fails does not change the runner's answer;
- content: a question with a file name and arguments gives a push with neither;
- 404 and 410 remove one device only; 429 and 5xx do not; a key removed from the key list ends its device;
- the file: unreadable is kept, a failed write leaves the old one, an old version of the server leaves it alone;
- page: with push on no own notice, without push as today; a link to a question sends no answer by itself;
- service worker: a broken or unknown push still shows a general notice, because a browser may withdraw push from a page that shows nothing (inferred);
- a fake push service on the same machine for all of this, through a test-only policy. No request to a real one.

By hand, by the maintainer or on a leased Note 9 with their yes, because it uses Google's real service: one push to Chrome on Android with the page closed. An iPhone check only if one is at hand; otherwise the release note says that it is untested.

## 5. Second PR: #2986, reminders

Answers to the questions in the issue:

| Question | Answer |
|---|---|
| Do reminders move to the server? | A confirmed reminder is also stored on the server once a device has push on. The browser's own store (`risutanium.remind.v1`) stays and keeps its format, so a browser without push works as today and an older version still finds its data |
| Existing reminders | The browser that holds them sends them when it is opened with push on (MC-17382) |
| Who checks what is due | The server process that holds the schedule lock, with one timer. The paired runner is not needed. The server can't read the reminder list in the database, so the page sends what the push needs |
| Shown twice when a page is open | The reminder timer of a browser with push on must record without posting; see "The way back" |
| Content | the reminder's text, cut at 500 characters as today, encrypted; late ones with the due time |
| Phone browser | reminders are offered once any device has push on (MC-17386), and the list names the devices |

Stored per reminder in `save/__push-reminders.json`: id, version (`updatedAt`), hash of the confirmed definition, due instant, the written due time, text, conversation id, and its state: waiting, sent (when), or missed. The file also has its own restore counter.

**The way back.** Today each browser decides alone what its list shows: a reminder that fell due while no page was open is recorded as missed (`scanReminders` in S/reminderTimer.ts), and one confirmed elsewhere reads as "needs confirmation" (`deriveRemindState` in S/remindDue.ts). With push both would be wrong. So every page must read the server's states and use them before its own: waiting on the server is upcoming, sent is notified, and "missed" may be recorded only when the server says so or doesn't know the reminder.

**Pages on plain http.** They have no store for confirmed reminders, because it needs Web Locks (S/remindArmsLocal.ts), so a reminder made there is saved unconfirmed today. For MC-17386 the same press must confirm it on the server directly; the server's copy is then the only one. The plan must check that the hash can be made on such a page.

**What an import can't do.** Only a press confirms a reminder. A page therefore never sends the server a reminder that neither this browser nor the server holds as confirmed, and never removes a server entry only because this browser has none.

Rules for the plan:

- Create, edit, "turn on again", delete and dismiss in S/remindCommands.ts, and the card in S/remindCardCommands.ts, also tell the server. A newer version replaces an older one, never the reverse; a delete wins.
- At its start a page corrects the server's copy from the reminder list: deleted reminders go, changed ones are no longer confirmed until a press.
- A restore clears the server's reminders in S/scheduleRestoreClear.ts, the place meant for it. The schedule file's restore generation is not enough: on a server without a schedule file it does not rise (`nodeClear` in S/scheduleStateNode.ts). The file's own counter refuses a page that still sends from before the restore.
- "Sent" is stored before the first try, and a cut-off try is repeated with the same tag, so a crash gives at most a replaced notice, not a second one.
- Due times follow the clock of the browser that sent the reminder last. After a move to another time zone they are right again once a page was opened there.
- The server's lock starts today only when schedule files exist (`startIfTriggered`); stored reminders must start it too.

**Open question for the maintainer, at the start of this PR:** "Reminder notifications on this device" is a switch per device today (`setSwitch` in S/remindCommands.ts). With reminders for all devices, does it silence only this device or all? Recommended: only this device, as today; it then also stops the server from sending reminders to it.

| | |
|---|---|
| Tier | 2: a new saved file and a change of who sends a confirmed reminder |
| Size | 900 to 1,300 lines. The maintainer was told 500 to 700 when choosing; the independent check then found the way back and the http pages missing |
| New files | N/pushReminders.cjs |
| Changed files | N/server.cjs, N/push.cjs, N/scheduleLease.cjs, N/readme.md, S/remindStore.ts, S/remindArmsLocal.ts, S/remindCommands.ts, S/remindCardCommands.ts, S/remindDue.ts, S/remindLedger.ts, S/remindCopy.ts, S/reminderTimer.ts, S/pageCanNotify.ts, S/scheduleRestoreClear.ts, `src/ts/process/utility/utilityConversation.svelte.ts` (offers the tool), `conversations/reminderNote.ts`, `RemindersSettings.svelte`, `en.ts` and 7 languages |

Tests: due, late by 23 hours and by 25 hours; server stopped and started across the due time; a reminder pushed while no page was open reads as notified in every browser; one confirmed on the PC reads as upcoming on the phone; confirmed on an http page; edit and delete from a second browser, also with an old list; an imported, unconfirmed reminder is never sent; restore, also without a schedule file; two server processes, one sends; a browser with and one without push on the same reminder; the tool offered on a phone page and on an http page only when a device has push on; an unreadable file kept; the local store keeps its format.

**Smaller option, if this is too much:** without plain http pages, about 150 to 250 lines less. It would change MC-17386, so it is the maintainer's choice.

## 6. Is it worth it?

- **#2610:** nothing left to build. The remaining kinds of questions would change the saved question format for steps that get a plain switch in #3058.
- **#2459:** worth it for a server that is opened over https. A question waits for hours, and today nobody hears of it without an open page on a computer. For a server on plain http it brings nothing. An ntfy address would have been a third of the size and worked there, but whoever runs that service reads the text; the maintainer chose push (MC-17381).
- **#2986:** about as large as #2459, although #2459 brings the sending. The desktop and Android apps already remind by themselves, so the gain is for people who use only the server's page. This is the weaker half: before it starts, the maintainer should confirm it with the new size.
- **Left out on purpose:** a push for finished replies (MC-17384), Allow and Deny buttons in the notice itself (the window shows what would be changed, the notice may not), a second push for a question nobody answered.

## 7. What #3058 part 1 may change

Session schedlimits is working on it now; its branch was not read.

| Point | Effect here |
|---|---|
| No maximum of 50 schedules | none. Reminders have their own maximum of 50 upcoming ones (`REMIND_UPCOMING_CAP`), which #3058 does not name; the server's file gets a size limit instead of a second count |
| No maximum of runs per day | more questions and more blocked steps, so more pushes. Waiting questions stay at 8 at a time |
| Changed files | `ScheduledRunsSection.svelte`, `ScheduleRunCard.svelte`, S/scheduleRunRule.ts and the languages are likely shared. #2459 starts after that PR is merged |
| L49, how late a missed run may start | a different value from the 24 hours for reminders; keep them apart in names and texts |
| L50, deletes on a switch | if deletes may ask one day, their questions get a push without a change here |

## 8. Not checked

- No push was sent and no browser was started. The rules of browsers come from the pages linked above and from general knowledge.
- That a phone can answer a question was read in the source, not seen.
- A server behind a company proxy that allows only `HTTPS_PROXY`: push would not get out. Not supported in the first version.

## 9. Order

| Order | Issue | PR | Waits for |
|---|---|---|---|
| none | #2610 | nothing to build | the maintainer's yes to closing it, asked by lane A |
| 1 | #2459 | push, waiting questions, blocked steps | #3058 part 1 merged |
| 2 | #2986 | reminders | #2459 merged; the maintainer's answers to the new size and the switch (section 5) |

No new issue is needed.

## Independent check

[check1](check1.md): `[REJECT]`, 21 of 34 claims confirmed, 13 to correct. The four that change the build: double reminder notices, addresses written as numbers, no way back from the server to the reminder lists, and pages on plain http. All 13 are worked in; the four were read again in the source by this session. No second check was run.
