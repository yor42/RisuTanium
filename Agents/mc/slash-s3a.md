# MC entries, #1401 slash stage S3a, 2026-12-06 (block 8250..8259)

Source: the #1401 S3a ticket session's AskUserQuestion answers of 2026-12-06, asked after Gate 2 round 1 finding F1, round 2 finding R2-F1 and the senior-advisor review after round 3 (`Agents/stages/slash/gates/s3a-gate2.md`). Every answer was the option the session recommended.

### MC-8250 — #1401: a failed typed line puts the draft back from its first /setinput on, 2026-12-06

When a typed command line fails (MC-8066) after a `/setinput` in it already ran, the composer draft gets the line from the first `/setinput` segment on, not only from the failed segment: `/setinput x | /preset zz` (no preset `zz`) puts back `/setinput x | /preset zz`, and `/send a | /setinput x | /preset zz` puts back `/setinput x | /preset zz` with a notice naming `/send`. `/setinput` only writes the draft, so sending the line again repeats nothing; the commands before it are named, not repeated (R28 otherwise unchanged). Chosen over keeping R28 literally (the `/setinput` value dropped) and over putting back the `/setinput` value alone (the failed part only named). Confidence: high (maintainer answer).

### MC-8251 — #1401: the put-back moves back to a /setinput or deferred /reroll only when nothing else ran in between, 2026-12-06

Refines MC-8250 after Gate 2 round 2 (finding R2-F1): the draft goes back from the first `/setinput` or deferred `/reroll`/`/continue` segment only when no other command ran between that segment and the failed one. Otherwise it goes back from the failed segment on (R28) and the notice names what ran; in that case the `/setinput` value or the deferred follow-up is lost, a known limitation. Example: `/setinput x | /send a | /preset zz` posts `a`, puts back `/preset zz` and names `/setinput, /send`, so sending again never posts `a` twice. Chosen over splicing the unrun segments back together. Confidence: high (maintainer answer, the session's recommended option).

### MC-8252 — #1401: a put-back line starts with an empty pipe on resend; accepted as a known limitation, 2026-12-06

After a typed line fails (MC-8066, MC-8251), the part put back into the composer runs with an empty pipe when it is sent again, so a later command that reads the pipe acts on empty text: `/pass hello | /preset zz | /send` puts back `/preset zz | /send`, and after the preset exists the resend posts an empty message instead of `hello`. Accepted as a known limitation named in the PR; carrying the pipe value into the draft would need its own quoting rules and was not chosen. Confidence: high (maintainer answer, the session's recommended option, asked on the senior advisor's advice after Gate 2 round 3).
