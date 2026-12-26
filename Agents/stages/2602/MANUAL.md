# Manual try of #2602, 2026-12-26 and 2026-12-27

Stand: local Node server serving a **production build**, a fake model on loopback, one headless Chrome (app tab, and the runner page in its own context), invented data, English UI. The build was made from this branch before the merge of origin/main and before the T35 test (710273a42 has no other application change of this ticket). Three things in it differ from a release: the model address points at the fake model, a small hook exposes some modules to the test scripts, and `Notification` is a recording stand-in, because headless Chrome shows none. A real system notification was NOT seen.

| # | Tried | Result |
|---|---|---|
| 1 | A task with three files. Question 1 allowed, question 2 denied, question 3 allowed | The run went on after each answer and replied. Files 1 and 3 exist, file 2 does not. One notification per question. Windows 2 and 3 show "Earlier in this run: a1.txt (new), a2.txt (not allowed)". The conversation shows the reply, three step lines and Undo |
| 2 | What the model got | The "Done earlier" and "not allowed" notes, naming the files, on each continuation |
| 3 | The model asks again for the change that was made | Refused: "this change was already done earlier in this task". One write |
| 4 | Same question open in two tabs: allowed in one, then denied in the other | The first answer stands; the second tab says "Allowed. Waiting for the server to make the change." |
| 5 | Stop while the continued run waits for its reply | "Answered. The run is continuing." with Stop; the run ended within about 10 seconds; "Change made after you allowed it. The run was then stopped, so there is no reply." |
| 6 | The model fails after the change | Change kept, "The run then ended without a reply.", one "Scheduled run failed" notice |
| 7 | Runner page crashed while the continued run waits, then opened again | One write, the model was not asked again, "The run was then cut off, so there is no reply. It may have changed other files." |
| 8 | Server killed at the same moment, restarted after about 10 seconds | One write, the model was not asked again. The page kept the reply and it arrived about 3 minutes after the restart |
| 9 | Expired question (its end time was set to the past in the store file) | "Not changed. The time limit passed first.", no file, the model was not asked again |
| 10 | `.rtb` backup saved, then restored through the page while a question waits | The question is gone, with the notice "A question from a scheduled run was removed because a restore was started" and its text. No file written |
| 11 | Card text | OpenAI-compatible model: "... up to 3 times. It continues and replies after you answer ...". Vertex model (selected only, nothing run): "This model type can't continue after your answer yet ..." |

Rows 9 and 10, the two tabs of row 4 and the production build were the untried rows of #2601.

Seen and expected: after a continued run has replied, the row in Settings still reads "Last: stopped to ask you" until the next slot (MC-16916). An answer is picked up at the runner's next pass, up to about a minute later.

Not tried by hand: a fourth change after three questions, "This schedule has run again since", "Always" in a continued run, an outside server in a continued run, a restore while the run is continuing, a real provider, a phone, languages other than English.
