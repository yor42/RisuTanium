# #3012: a voice without a voice name can start sending to a speech server without a confirm (apps)

Base: `origin/main` `d62b8090d`. Source reading only; nothing was run yet. Tier 2: the change decides when the user is asked before reply text leaves the device.

## Mechanism

A confirm is needed when `needsConfirm(preview)` says so or when the sender changes (`confirmFor` in `src/ts/manager/voiceEdits.ts`).

- The preview compares two `routeSnapshot` results. A speech server voice without a voice name cannot be built (`buildVoiceAdapter` answers `settings`), so its snapshot is `NO_ROUTE`: no destination, nothing to confirm.
- The sender (`connectionSender`, `profileSender` in `src/ts/process/utility/speech/voiceAdapters.ts`, from #2984) reads the stored connection and no voice name. It returns null unless the page is served by the Node server, so in the apps only the preview counts.
- `profileEditConfirm` returns null when the connection id is unchanged. Naming the voice therefore asks nothing on any platform; on Node pages the earlier step already asked.

Unasked in the apps today, for a voice without a voice name: its connection becomes a speech server; the address of that connection changes; an assistant picks it; it becomes the device default. A guard on main (T13g c in `tests/voiceAdapters.test.ts`) states exactly this and must change.

0.1.4 (`5c72b686f`) and 0.1.5 (`038304591`) ship the same three confirm functions without any sender.

A plain web page without the Node server has no storage (#509), so it holds no saved voice.

## Likely smallest correction

Let the sender be read on every platform, and let the apps show the existing line `confirmNetwork` ("Reply text will be sent to ...") for it. No new text, no saved format change.

Alternative considered: ask when the voice gets its name (compare the built routes in `profileEditConfirm`). It is one place, but a device voice with a rate or language already gets a confirm at the connection change, because those settings are lost. The user would then be asked twice in a row, and the first question would not name the server.

## To settle in the plan

- The app ignores a stored `route` (T11b). Two connections with one address and different stored routes must not ask in the app.
- Lines in the app: a confirm shown today for a named voice should keep its lines (T12f and T15 pin one case). On loopback today's confirm of a named voice shows only `confirmDestination`.
- `NO_ROUTE` has locality `unknown`, so a device voice that becomes an unnamed speech server voice at `127.0.0.1` can show `confirmOffDevice` ("Speech will no longer stay on this device"), which is false for loopback in the app and for the browser route on a Node page.
- No confirm may be added where today's confirm was already given and nothing changed, and one setup step must not lead to two confirms in a row for the same change.

## Decisions

`MC-13850` item 4 (confirm any switch to a network locality or another destination host), `MC-16696` (Node pages, route changes), `MC-16860` (existing voices stay as they are, also when they are named later).

## Affected files

`src/ts/process/utility/speech/voiceAdapters.ts`, `src/ts/manager/voiceEdits.ts`, `src/ts/process/utility/speech/tests/voiceAdapters.test.ts`, `src/lib/Manager/ManagerVoice.svelte.test.ts`. No file of another running ticket.

## Stages

One PR.
