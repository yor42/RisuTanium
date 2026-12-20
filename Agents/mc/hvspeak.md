### MC-14180 — Ticket 2372 (HV-TTS-06), 2026-12-21: After reply joins the assistant Voice section

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-21. Sweep ref: none.
- Kind: product ruling.
- Source: #2372 sizing; `MC-13912` deferred After reply to this ticket; the sizing report found the choice hidden in `ManagerAssistantVoice.svelte`.
- Alternatives rejected: engine only with a hand-edited voice file (offered as "Not in this ticket, build later").
- Related: `MC-13912`, `MC-13911`.

**What was decided (maintainer).** The Read replies control gains "After reply" for full Hybrid, with copy in all 8 locales. Volume, delivery style, pronunciation dictionary and content controls stay for later tickets.

### MC-14181 — Ticket 2372 (HV-TTS-06), 2026-12-21: a failed automatic reading shows one short notice in the reading bar

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-21. Sweep ref: none.
- Kind: product ruling.
- Source: #2372 sizing; fixture K18 and K21 (endpoint down, voice removed).
- Alternatives rejected: silent failure; deferring the notice to a later ticket.
- Related: `MC-13850`, `MC-13852`.

**What was decided (maintainer).** When automatic reading cannot start or fails (voice removed, server down, wrong key, audio blocked), the existing reading bar shows one short notice per answer. No fallback to another voice. The typed answer and its save complete regardless.

### MC-14182 — Ticket 2372 (HV-TTS-06), 2026-12-21: automatic reading placement, screen-open, hidden page and empty answers

- Tag: decisions (maintainer answers via the ask tool). Date: 2026-12-21. Sweep ref: none.
- Kind: product ruling for the notice place, hidden page and empty answers. Kind: scope cut for "screen open only": deferred is reading an answer that finishes while the Hybrid screen is not mounted, an app-wide listener; follow-up: HV-TTS-08 (Quick Chat and full Hybrid shared ownership), tracked under #2373.
- Source: #2372 plan r0 open items O1, O2, O3, O5.
- Alternatives rejected: notice inside the reading bar; an app-wide listener now; skipping speech when the page is hidden; a "nothing to read" notice for an unrequested answer.
- Related: `MC-14181`, `MC-13916`.

**What was decided (maintainer).**
1. The failure notice of an automatic reading is the existing per-reply notice row under the reply.
2. Automatic reading runs only while the Hybrid screen is open.
3. A page or app hidden at completion does not stop the reading; Stop stays available.
4. An answer with nothing speakable stays silent, with no notice.

- Notes, not the maintainer's words: the plan defaults O4 (binding content other than Conversation reads nothing), O6 (copying a binding keeps the clamp to On demand) and O7 (which cannot-start causes notify) stand as recommended unless the maintainer overrides at Gate 2.

### MC-14183 — Ticket 2372 (HV-TTS-06), 2026-12-21: a speech-code load failure before opt-in is known stays silent

- Tag: decisions (maintainer answer via the ask tool). Date: 2026-12-21. Sweep ref: none.
- Kind: product ruling.
- Source: #2372 plan r1 open item O8 (Gate 1 round 1 finding 3).
- Alternatives rejected: a generic failure notice for every answer, including assistants that never enabled After reply.
- Related: `MC-14181`.

**What was decided (maintainer).** If the lazy speech code fails to load or throws before it is known that the assistant has After reply on, nothing is shown (logged only). A failure after opt-in is known still shows one notice.

### MC-14184 — Ticket 2372 (HV-TTS-06), 2026-12-21: gate history and routing notes

- Tag: process. Date: 2026-12-21. Sweep ref: none.
- Source: this ticket session; reports under `%TEMP%\risu-b715\hvspeak` (`size1-report`, `g1r1`, `g1r2`, `g2r1`, `d1..d6-report`).
- Alternatives rejected: starting speech from `utilityConversation.svelte.ts` (it would put a speech import in the Node-loaded module); an app-wide listener (see `MC-14182`).
- Related: `MC-13921`, `MC-2748`.

**Facts recorded.** The sizing found no "branch edit" and no mid-conversation assistant switch in the code, and that Quick Chat shares `sendUtility`, so the send takes a `surface` option. Gate 1 round 1 rejected plan r0 (cancel emit and guard not exception-proof; unmounting must cancel a pending start; `startAuto` needs a catch); round 2 approved r1 with editorial notes. Gate 2 (`opus-reviewer`) returned EDITORIAL: no substantive finding on the `runSend` end order; the three editorial findings were fixed in a bounded correction, except that the slash-skill send's `surface` wiring has no test (leftover). As in `MC-13921`, `criticalContracts` has no playback lifecycle entry; the Gate 2 dispatch named `durability-commit-order` for the `runSend` order. No Kind-bearing decision in this entry.
