STATUS: PLAN READY

# Plan r1 for #3012 (Tier 2)

Base: `d62b8090d` (branch `claude/voiceask`). Line numbers below are of that base.

## Summary

- The sender that #2984 reads from the stored connection is today null off a Node page. Read it in the apps too, as a third kind of sender, `app`, which ignores the stored route.
- `confirmFor` then asks in all four steps without a change of its own. `confirmLines` shows the existing `confirmNetwork` line for an `app` sender only when the target voice cannot be built yet, so every confirm of a named voice keeps its lines.
- Two source files, about 12 changed lines plus comments. No Svelte file, no text, no format change.
- The plan was tried as a scratch overlay outside the repository. On the base, all 15 reproducer cases fail on the intended assertion. With the overlay the two test files pass, except the two T13g c cases that state the defect.
- All seven mutants are killed. Known limitations: two rare cases, under Risks.

## Requirements and scope

Product restriction fields: scope = four steps in the desktop and Android apps; authority = `MC-13850` item 4; asset = reply text; failure = text sent to a server that was never named; normal workflow affected = one extra confirm at that step; least restrictive = a confirm, not a block.

1. For a voice without a voice name, each of these asks first and names the server: its connection becomes a speech server; that connection's address changes to another origin; an assistant picks the voice; it becomes the device default. Naming the voice afterwards asks nothing.
2. A confirm shown today keeps its reason and lines. Nothing asks again without a change.
3. Node pages keep their behaviour (`MC-16690` to `MC-16698`).
4. No new text and no saved format change. Nothing in the voice file changes, so 0.1.4 and 0.1.5 read it as before.
5. `MC-16860`: nothing asks about voices that already have their server, also when they are named later. A new pick, default or address change of such a voice is a new step and asks.

Out of scope: when the form calls the confirm, Node page lines, voices with a credential.

## Approach and stages

One stage, one PR.

**`voiceAdapters.ts`**
1. `SpeechSender.by` gets the value `app`: this app (or a plain web page) sends the text itself.
2. `connectionSender` no longer returns null off a Node page. `by` is `app` when `env.inApp || !env.nodePage`, otherwise `connectionRoute(...)` as today. Its other null cases stay: another kind, or settings or an address that do not read.
3. Update the comments of `SpeechSender` and `connectionSender`, which say "on a Node page" and "null off a Node page".

**`voiceEdits.ts`**
4. `confirmLines`, for a sender with `by: 'app'`:
   - the target has a destination (the voice can be built): exactly today's rule, `confirmNetwork(to.destination)` only when `confirm.network` is set;
   - the target has no destination: `confirmNetwork(sender.origin)`.
   The `confirmVia...` and loopback lines stay for `server` and `browser` only.
5. Update the comment of `RouteConfirm.sender`.

`senderChanges`, `confirmFor`, `routeConfirm`, `profileEditConfirm`, `connectionEditConfirms`, `changeDefault`, `needsConfirm`, `routeSnapshot` and the four screens do not change.

**The points the sizing left open**

| Point | Settled |
|---|---|
| The app ignores a stored `route` | `by` is always `app` there, so two connections with one address and different routes have equal senders. Guard G2. |
| Lines of a named voice | Unchanged, because the new line needs a target without a destination. On loopback a named voice still shows only `confirmDestination`. Guard G4 and the existing T12f/T15. |
| `confirmOffDevice` on loopback | The sizing's case does not occur. Device speech has locality `unknown` (`nativeSpeech.ts:238`), the same as `NO_ROUTE`, so a device voice that becomes an unnamed server voice has no locality change and no such line (R1 at `127.0.0.1` shows one line). One rare case remains, see Risks. |
| No repeated or double confirm | For a named target the preview already asks on every change of origin, so the sender adds no confirm. It adds one only for a target that cannot be built. After that confirm the origin is stored, so an equal origin asks nothing (G3) and naming asks nothing (G1, S1). A device voice with a rate or language still gets one confirm at the connection change; it now also names the server (R1b). |

Alternatives rejected:
- Asking when the voice gets its name: two confirms in a row for a voice with a rate or language, and it would ask about voices that `MC-16860` leaves alone.
- Building the unnamed voice with a placeholder name in `routeSnapshot`: a pick from an unnamed voice to a named voice on the same server asks today and would stop asking.

## Expected files

- `src/ts/process/utility/speech/voiceAdapters.ts`
- `src/ts/manager/voiceEdits.ts`
- `src/ts/process/utility/speech/tests/voiceAdapters.test.ts`
- `src/lib/Manager/ManagerVoice.svelte.test.ts`

All four use CRLF; keep it.

## Invariants and compatibility

- On a Node page `by` is only ever `server` or `browser`, and the lines there are the same as today.
- The sender reads no voice name, model or credential.
- A confirm is only added, never removed. A device speech target has no sender and gets no new confirm.
- Nothing is written before Continue; Cancel writes nothing.
- The voice file, `.bin` and `.rtb` are not touched (`MC-175`, `MC-350`).

## Acceptance scenarios

| # | In an app, for a voice without a voice name | Result |
|---|---|---|
| A1 | Its device connection becomes a speech server (public or `127.0.0.1` address) | One confirm: "Reply text will be sent to (origin)." Cancel writes nothing |
| A2 | The connection's address changes to another origin | The same line with the new origin |
| A3 | An assistant picks the voice | The same line |
| A4 | The voice becomes the device default | The same line |
| A5 | The voice gets its name after A1 or A2, or after an old version set the server | No confirm |
| A6 | A pick or an edit that keeps the origin, or differs only in the stored route | No confirm |
| A7 | Any confirm of a named voice | The lines of today, in the same order |
| A8 | Any step on a Node page | As today |

## Required tests

Pre-fix base for every reproducer: `d62b8090d`. DEMONSTRATED means it was run in the scratch overlay. The committed tests must be shown failing on the base again.

Function level, in `voiceAdapters.test.ts`, through `confirmLines` with exact line lists. Fixtures are written by the real writers (`upsertConnection`, `upsertProfile`) and shaped like the connection form's patch. Run each for `{ inApp: true, nodePage: false }` and for a plain web page.

| Id | Scenario | Class | Failure on the base | Fixture |
|---|---|---|---|---|
| R1 | A1, public and loopback | reproducer, DEMONSTRATED | lines are `[]`, expected `[confirmNetwork(origin)]` | device connection, voice with no name |
| R1b | A1 with a rate and a language | reproducer, DEMONSTRATED | 2 lines (dropped, locale), expected 3 with `confirmNetwork` first | same, plus `settings.rate` and `language` |
| R2 | A2 | reproducer, DEMONSTRATED | lines are `[]` | server connection, voice with no name |
| R3 | A3 from no voice, from a device voice, from a named voice on another origin | reproducer, DEMONSTRATED for the first start; the base run stops there | `routeConfirm` is null | same, plus the two start voices |
| R4 | A4 through `changeDefault(..., false)` | reproducer, DEMONSTRATED | the kind is `done`: it writes unasked | same as R2 |
| G1 | A5: `profileEditConfirm` with only a voice name | guard, passes before and after | - | same as R2; also the state an old version leaves |
| G2 | A6, route: edit only the route (named and unnamed), pick between two such connections, move a voice between them | guard, passes before and after | - | two connections with one address, one with `route: 'server'` |
| G3 | A6, origin: pick between two unnamed voices with one address; change only the path; pick a device voice | guard, passes before and after | - | two server connections with one address |
| G4 | A7: a named device voice to loopback; pick a named loopback voice; a named voice from loopback to public | guard, passes before and after | - | voices with a name |

T13g c states the defect. Replace it: its route, named and device rows move to G2 to G4, and its unnamed rows become R1 to R4. Drop its "nothing names a sender" assertion. Leave the other T13 cases unchanged; they are the guard for A8.

Screens, in `ManagerVoice.svelte.test.ts`. Add an `isTauri` getter to its platform mock beside `isNodeServer` (default false, reset in `beforeEach`), so these run as the app.

| Id | Scenario | Class | Failure on the base |
|---|---|---|---|
| S1 | Connection form: device to server asks with exactly `confirmNetwork(origin)`; Cancel writes nothing; Continue writes once; an address change asks again with the new origin; then naming the voice in the voice form shows no confirm and writes | reproducer, DEMONSTRATED | no confirm at the first save |
| S2 | Assistant pick of an unnamed server voice: exact line, nothing written before Continue, then the binding is stored | reproducer, DEMONSTRATED | no confirm |
| S3 | Device default select: the same | reproducer, DEMONSTRATED | no confirm |

Existing guards that must stay green unchanged: T12f/T15 (exact lines of a named voice), T14, T14b, "the screens pass the page kind", T-M1, T-M7, T-M8, T-M9.

## Mutants to kill

Each was run in the overlay against `voiceAdapters.test.ts` and killed by the tests named here. Repeat them on the real change.

| Id | Mutant | Must fail |
|---|---|---|
| M1 | `connectionSender` returns null in the app | R1 to R4 |
| M2 | `by` follows the stored route in the app | G2 |
| M3 | `senderChanges` ignores `origin` | R2, R3 |
| M4 | `confirmLines` has no line for a target without a destination | R1 to R4 |
| M5 | `confirmLines` shows `confirmNetwork` for every `app` sender | G4 |
| M6 | A confirm is asked whenever the target has a sender | G2, G3 |
| M7 | `profileEditConfirm` also compares an edit that keeps the connection | G1 |

## Risks and trade-offs

Known limitations, one line each in the PR body:
- **A false line, rare.** An assistant that uses a named voice on `127.0.0.1` picks an unnamed voice on another local port. The confirm names the right server but also says "Speech will no longer stay on this device." It needs two local speech servers and a voice without a name. No data is lost and nothing is sent unasked.
- **A corrected address, rare.** A user turns an unnamed voice's connection into a speech server with an address the app refuses (with `?...`, or `user:pass@`), and later removes only that part. The first save names no server, and the form does not compare the second because the origin is the same (`moved` in `ManagerVoiceConnectionForm.svelte`). Node pages have the same gap today. The user typed the address, and the refused form never sends.

Other:
- The rule also applies to a plain web page. It has no storage, so no user meets it; one condition is simpler than two.
- A connection with a credential would now also ask in the apps. No released version can store one through its screens.

## Premises

REOPENED in source:
- `connectionSender` is null off a Node page (`voiceAdapters.ts:218`); an unnamed server voice cannot be built (`:172`) and becomes `NO_ROUTE` (`:259`).
- `confirmFor` asks on a preview or a sender change (`voiceEdits.ts:40`); `profileEditConfirm` returns null without a connection change (`:120`), and the voice form sends `connectionId` only when it changed (`ManagerVoiceProfileForm.svelte:140`).
- The app ignores a stored route (`voiceAdapters.ts:173`).
- The connection form compares on a change of kind or origin (`ManagerVoiceConnectionForm.svelte:121`), so A1 and A2 reach the confirm without a form change.
- The sender and the built voice check the address with the same `speechEndpoint`, so a named voice gets no extra confirm.
- Only the four Manager voice screens and `voiceEdits.ts` write connections, voices, picks or the default (search of `src`, tests and `voiceStore.ts` left out).

INHERITED FROM SIZING: 0.1.4 and 0.1.5 ship these confirm functions without a sender; a plain web page has no storage (#509); no other running ticket touches these files.

Runs: two test files through the shared queue, with a scratch config that swaps in the change and the added tests at load. Base: 15 failed, 154 passed. With the change: 2 failed (both T13g c), 167 passed. The repository was not written to. Not run: `pnpm check`, a build, a device.

Artifacts in `C:/Users/yoonc/AppData/Local/Temp/risu-b715/voiceask/design-scratch/`: `vitest.scratch.mjs`, `fn.txt`, `screen.txt`, `run.sh`, `base.log`, `fix.log`, `M1.log` to `M7.log`. They are evidence, not text to copy; test names and comments there are placeholders.

## Open items

None. No product question is open and no new decision is proposed.

## Gate 1

Round 1: EDITORIAL, no substantive finding (`Agents/stages/3012/STAGE_HANDOFF.md` has the record). Amendments, which win over the text above:

1. A6 means a pick or an edit between two unnamed or two named voices. From an unnamed to a named voice on the same server a confirm is shown today and stays.
2. The limitation "A corrected address" also covers a named voice.
3. The limitation "A false line" is removed: in the apps `confirmLines` leaves out `confirmOffDevice` for a loopback sender (test R5, mutant M8).
4. G3 creates the device voice that it picks.
5. A7 has one exception, found in Gate 2: because of item 3, a confirm for a named voice also leaves out "Speech will no longer stay on this device" when the new server is on this device under an unusual name (for example `0.0.0.0`, `[::]`, `localhost.` or a `*.localhost` name). The line was false there.
