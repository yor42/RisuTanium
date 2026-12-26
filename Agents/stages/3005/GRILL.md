STATUS: QUESTIONS

## Summary
Two product questions (Q1 rare, Q2 scope) and one record wording to correct before Gate 1 (R1). None stops the whole plan: Q1 changes one row of plan section C, Q2 changes nothing in this plan.

## Questions

### Q1. A recovered reply that broke off with a server error, whose chat is gone or in Trash: keep the text or discard it?
- How a user gets there: the chat is deleted or trashed while (or after) its reply is being received, and the app is closed or killed before the page settles the reply. Rare.
- User-visible effect: either the "Reply could not be added" dialog offers the half reply (Copy, Save as .txt, Discard, Later), or only the note appears and the received text is gone, also if the chat is later restored from Trash.
- Which MC: not settled cleanly. MC-3560 P3 says a partial whose chat is gone or trashed is noted and discarded. MC-16880 says this reply gets what a broken connection gets, which would mean discard. Today a `done` record is parked. The plan (section C) parks.
- The plan is also uneven: if the server keeps the connection open after the error, the record ends `stopped` (section F), stays a partial and is discarded. If the server closes it, the record is `done` and is parked. Same error to the user, different result.
- Options:
  - A (recommended): park when the record can be parked, as the plan does. No received text that is kept today gets lost. The open-connection case stays discarded under MC-3560 P3 (Rust parks only finished records); name it as a known limitation.
  - B: discard with the note, exactly as for a broken connection. Uniform, but drops text that today is kept.

### Q2. Gemini replies with a server error inside the stream: this ticket, later, or never?
- How a user gets there: a Gemini or Vertex streamed reply where the service sends an `error` object after some text. Rare; whether the service really does this was not checked (no provider request, no documentation check).
- User-visible effect: the half reply would still look finished. `geminiStreamTransform.ts` reads no `error` field (grep: the only `error` hits are catch blocks).
- Which MC: none. The ticket text says "OpenAI format"; MC-16882 and MC-16883 add Responses and Claude only. The plan puts Gemini out of scope (open item 1).
- Options:
  - A (recommended): not in this ticket, build later (file a follow-up).
  - B: in this ticket.
  - C: never / not wanted.

## Record correction (not a question, unless the orchestrator reads the entry as intended)

### R1. MC-16882 promises the server's message after a restart and in scheduled runs; MC-16880 and the plan do not show it
- MC-16882: "Such a reply fails, shows the server's message and keeps its text: live, after a restart (MC-16880) and in scheduled runs (MC-16881)."
- MC-16880: after a restart only the "{name}'s reply failed" note appears. MC-16881: a scheduled run keeps no text. The plan returns only a `failed` flag from the replay and reports the fixed reason `request failed` (open app: `attemptOnce` in `scheduledRun.ts`; Android: section D). No server message and no kept text on either path.
- The question put to the maintainer about the Responses API was only whether the ticket should fix it, so the sentence looks like the recorder's summary. As written, a later review could cite it as a failed requirement.
- Suggested wording: live, the reply shows the server's message and keeps its text; after a restart it follows MC-16880; in scheduled runs it follows MC-16881.
- If the server's message is in fact wanted after a restart or in the report, that is a maintainer question (recommended answer: no, the note and the reason line only, same as a broken connection).

## Looked at and not raised
Settled by an MC: the text dropped and no retry after text (MC-16881); the "reply ready" notification already shown (MC-16881, MC-3557); the note and no triggers or voice (MC-16880); how a report is shown and repeated (MC-14040, MC-13930). Rare and losing nothing saved (MC-16770): scripts and the subtitle tool now getting a failure instead of half text, a repeated note or report after a crash, the up to 2 s delay.

One point for Gate 1, not a product question: section D says token usage is "not added to the conversation, as for every failed background run", but the open-app `usageSink` in `scheduledRun.ts` calls `addUsageTo` per entry, also for attempts that then fail. The premise is worth checking.

## Evidence and limits
Read: SIZING.md, PLAN.md, Agents/mc/streamerr.md, MC-16752, MC-16761, MC-16764, MC-16765, MC-3557, MC-3560, MC-3563, MC-14040, MC-13930, MC-13934; `gh issue view 3005` (body and comment); parts of `reconcile.ts` (`handleStream`, `placeFinished`, `endNote`), `parkedDialog.ts`, `scheduledRun.ts` (`attemptOnce`), the parked and failed strings in `en.ts`. No tests run, no code design review. Section F's record states are taken from the plan, not re-read in Rust.
