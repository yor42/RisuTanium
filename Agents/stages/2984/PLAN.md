STATUS: PLAN READY

Plan r2 for #2984, complete (it replaces r1). Base 70782a365 (HEAD checked). Source reading only: no test was run by this revision. Every reproducer is DESIGNED, NOT DEMONSTRATED. The reviewer's diagnostics on the base are cited where they exist; they do not replace the implementer's pre-fix failure.

## Summary

- Part 1: a third speech transport, used only on a Node page and only for a connection whose stored `settings.route` is `"server"`. It sends one request through the existing `/proxy-library` client. No `server/node/*.cjs` file changes.
- Part 2: on a Node page, a device voice this browser lacks ends as a new typed failure. Its notice holds a picker. The pick is kept in this browser's `localStorage`, keyed by the missing voice id.
- The confirm (F1) is now decided from the stored connection, never from a built adapter, so a voice that cannot be built yet is covered. The same rule covers the switch of an assistant or the device default. `capabilityPreview.ts` and `needsConfirm` do not change.
- The probe is removed with `signed-out`, `server-route-missing`, two strings and the caps reader. Four new failure kinds and 16 strings remain.
- One PR, two commits. Tier 2. No open product question. One existing gap in the apps is named as a leftover (Open items).

## Requirements and scope

Authority: MC-16690 to MC-16697, MC-13850 items 2 to 4, MC-13852 to MC-13854 (product rulings). MC-13850 item 5 is amended by MC-16690.

In scope:
1. A per-connection route on Node pages. New connections made there start with the server; a saved one without a route goes from the browser.
2. Loopback follows the route, and the form names the machine.
3. Failure notices that state the cause and lead to the place where it can be fixed.
4. A confirm before a route change of a connection that a saved voice uses, whether or not that voice can speak yet.
5. A per-browser replacement for a missing device voice, made only by the user.
6. The redirect message, in the apps too.
7. `RISU_PROXY_ALLOW_PRIVATE` explained for speech in `server/node/readme.md`.

Out of scope: server code and network rules, keyed connections (`buildVoiceAdapter` still passes `key: null`), an automatic second try, plain web pages, and the character TTS paths.

Expected workflow: on a Node page the user adds a speech server. "Connect through" is already "RisuTanium server", and reading works without CORS headers and from an https page. On a phone that lacks the PC's voice, the notice offers the phone's voices; "Use this voice" reads the reply and the phone remembers the pick.

## Approach and stages

### Commit 1: the route

**Saved form.** `connections[id].settings.route`. The only value written is `"server"`. "This browser" is the absence of the member (`mergeSettings` removes it with `null`). Any other value reads as the browser.
- Add `connectionRoute(settings): 'server' | 'browser'` to `voiceAdapters.ts`. `readServerSettings` stays as it is.
- **When the form names `route` in its patch (E4).** Only on a Node page, and only in these three cases:

| Case | Value in the patch |
|---|---|
| a new connection | the select's value for a speech server; `null` for a device |
| a change of kind (`connection.adapter !== patch.adapter`) | the same |
| the select differs from the value it had when the form opened | the select's value |

In every other save, and always in an app, the patch does not name `route`, so `mergeSettings` keeps what is stored, including a value this build does not know. `"server"` is written as is and "This browser" as `null`.

What 0.1.4 (`5c72b686f`) and 0.1.5 (`038304591`) do. `git diff --name-only <commit> HEAD` lists none of `voiceDoc.ts`, `voiceStore.ts`, `voiceAdapters.ts`, `transport.ts`, `voiceEdits.ts` and `ManagerVoiceConnectionForm.svelte` (repeated for this revision, empty for both), so the base source of these files is the released source:

| Action there | Result |
|---|---|
| Read | `readServerSettings` checks four members and ignores `route`. The connection works, from the browser. |
| Edit in their form | `mergeSettings(previous, ...)` keeps members it does not name, so `route` stays. |
| Change the kind to device | The four known members go and `route` stays. Changed back there, the next new build uses the server route: the user's own last choice. |
| Other writes, unreadable file | Unknown members and unreadable bytes are kept as before. |

**How speech modules learn the page kind.** The caller injects it, as `inApp` is injected today.
- `BuildEnv` and `RouteEnv` get a required `nodePage: boolean`. The eight call sites pass `isNodeServer`: `ManagerAssistantVoice` (two), `ManagerVoiceConnectionForm`, `ManagerVoiceProfileForm`, `ManagerVoicesDialog`, `readAloudState` (three). It is required so that the type check finds a missed one.
- `buildVoiceAdapter` computes `viaServer = env.nodePage && !env.inApp && connectionRoute(settings) === 'server'`. It passes through optional members of `ApprovedClipConnection` and `TransportPolicy`.
- `selectTransport` keeps its lazy import of `src/ts/platform`. No speech module gains a static import of the platform, storage or network modules.

| Page | `viaServer` | Transport |
|---|---|---|
| no window | any | `unavailable`, as today |
| app | any | native, as today |
| Node page | false | browser, as today; a `TypeError` from `fetch` becomes `browser-unreachable` |
| Node page | true | relay (new) |
| plain web page | false | browser, as today, still `network` |
| plain web page | true | `unavailable`: a wrong flag must not send text by another route |

**Relay transport** (in `transport.ts`):
1. The connection's own approval first: `!allowPrivate && isPrivateNetworkHost(hostname)` gives `blocked-private` with nothing sent, as on the browser route. Loopback needs no approval (MC-13854).
2. Call `libraryNativeFetch` with `log: false`. On a Node page it goes to `nodeLibraryFetch`. Keep that entry: `gateBypassInventory.test.ts` (T33b) pins its callers.
3. Run the call inside `raceAbort(request.signal, ...)`, and cancel the body of a late response. `nodeLibraryFetch` awaits the page's sign-in before it looks at the signal, and that wait can include the password prompt.
4. One page request per `start()`. No retry and no other route after a failure.

The adapter's `locality` is `'network'` when `viaServer`, whatever the address.

**Failure mapping.** `nodeLibraryFetch` throws a plain `Error('MCP proxy refused the request: MARK')` for most marks. Replace it with an exported subclass `NodeProxyRefusal { mark }` with the same message, so MCP callers see no change. The relay classifies by type and never shows that text.

| What happened | Seen by the page as | Failure kind | Copy key | Button |
|---|---|---|---|---|
| Private literal not approved on the connection | page check, nothing sent | `blocked-private` | `failPrivate` (both existing) | Voice settings |
| Server refuses a private literal, or a name that resolves to one | mark `PROXY_DESTINATION_BLOCKED` | `server-blocked-private` | `failServerPrivate` | Voice settings |
| Redirect to another origin | mark `PROXY_REDIRECT_CROSS_ORIGIN` | `redirect-refused` (existing) | `failRedirect`, on every platform | Voice settings |
| Server cannot reach it: refused, DNS, certificate, server time limit, redirect loop, any other mark | `NodeProxyRefusal` | `server-unreachable` | `failServerUnreachable` | Voice settings |
| The page cannot reach its own server | `TypeError` | `network` (existing) | `failServer` | Try again |
| Unmarked error answer | its status | existing kinds (`rejected`, `unauthorized`, `not-found`, ...) | `failServer` | Try again |
| Browser route on a Node page: CORS, mixed content, server off, no network | `TypeError` | `browser-unreachable` | `failBrowserRoute` | Voice settings |

- The browser cannot tell the causes of the last row apart, so its text claims none.
- There is no probe. A page that is signed out (400 or 401 before the proxy handler) and an old server process without `/proxy-library` (404) set no mark, so they take the "unmarked error answer" row and read "Voice server didn't answer". Accepted; see "For the PR body".
- An abort still wins in every row: `openaiClip` asks `interrupted()` before it reads the error.

**Confirm (MC-16696, F1).** Who sends the text is read from the stored connection. Whether a voice can be built plays no part in it.

1. `voiceAdapters.ts` gets a type and two small functions, exported through `voiceUiEntry`:
   - `SpeechSender { by: 'server' | 'browser', origin: string, loopback: boolean }`; `loopback` is `classifyHost(hostname) === 'loopback'`.
   - `connectionSender(snapshot, connectionId, env): SpeechSender | null`. It is null when the page is not a Node page (`env.inApp || !env.nodePage`), the kind is not "Speech server", or the settings or the address do not read. It reads no voice name, model or credential.
   - `profileSender(snapshot, profileId, env)`: the sender of the profile's connection, or null for no profile or no connection.
2. One rule in `voiceEdits.ts`: the sender **changes** when the new sender is not null and the old one is null or differs in `by` or `origin`.
3. `RouteConfirm` gets the optional member `sender`, set only when the sender changes. A confirm is needed when `api.needsConfirm(...)` says so, as today, **or** when the sender changes:

| Function | Old and new sender |
|---|---|
| `connectionEditConfirms` | `connectionSender` before and after the patch; it applies to every id in `affectedProfiles(connectionId)` |
| `routeConfirm` (an assistant's pick, and the device default through `changeDefault`) | `profileSender` of the old and the new profile |
| `profileEditConfirm`, when the connection changes | `profileSender` before and after the patch |

4. `ManagerVoiceConnectionForm.save()` adds an actual change of the select to its `moved` condition. A connection no voice uses still saves at once.
5. `confirmLines`: with `sender` set, `confirmViaServer(origin)` or `confirmViaBrowser(origin)` replaces the `confirmNetwork` line, and a loopback address adds `loopbackServer` or `loopbackBrowser`. Every other line stays. For a named voice on loopback, browser to server also shows `confirmOffDevice` through the locality rule, which is true.
6. `voiceReset` is untouched, so the voice name is kept.

Why this closes F1, and the same gap when switching. A voice without a voice name can reach a speech server connection in three ways, and each now asks on a Node page before the write:

| Way | Asked when |
|---|---|
| Its connection changes kind, address or route (steps 2 and 3 of F1) | that connection edit is saved |
| An assistant, or the device default, is set to such a voice. r1 had the same gap here: the target was `NO_ROUTE`, so nothing was asked | the pick is made |
| The voice is moved to another connection | that move is saved. The form already requires a voice name for a speech server |

So the later voice-name edit needs no confirm of its own: the machine and the address were already confirmed, and `profileEditConfirm` may keep returning null when the connection id is unchanged. Settings that do not read give no sender; the connection edit that makes them readable then asks, because the old sender is null.

The comparison includes `origin` because the address of a connection whose voice has no name could otherwise change unasked and be used after the voice-name edit. That is MC-13850 item 4 and costs one comparison. A side effect: on a Node page, an address confirm names the sender ("This browser will send reply text directly to ...") where it said "Reply text will be sent to ...". The apps and plain web pages have no sender, so their confirms are unchanged, line for line.

**Form**, on a Node page and kind "Speech server", directly under the address:
- a select "Connect through" with "RisuTanium server" and "This browser", and one line naming the machine that `127.0.0.1` and `localhost` mean for the selected route;
- initial value: `server` for a new connection and for a device connection being turned into a speech server; otherwise the stored route, also when the other settings do not read;
- on the server route, the help of "Allow this server on my local network" is `allowPrivateHelpServer`.

### Commit 2: a voice for this browser

**Failure.** `NativeSpeechConfig` gets an optional `substitute`: `undefined` (not a Node page), `null` (nothing chosen) or `{ voice: string | null }` (`null` is the device's default). `buildVoiceAdapter` fills it only when `env.nodePage && !env.inApp` and a voice id is set. In `start()`:
1. The shared voice is present: use it, always.
2. Absent, `substitute` undefined: `voice-unavailable`, as today. The apps and plain web pages stay here.
3. Absent, and the chosen voice is present: use it. Chosen default: speak with no voice set.
4. Absent, and nothing chosen or the chosen one is gone too: `{ kind: 'voice-not-here', voice: <shared id> }`. Nothing is spoken. `SpeechFailure` gets the optional member `voice`.

The substitute is read when the adapter is built, so one reading keeps one voice.

**The empty voice list.** Chromium can answer an empty `getVoices()` until `voiceschanged`; `listVoices` waits up to 2 s for that and `start()` does not. On a Node page that would call a present voice missing and offer to replace it. So, when `substitute !== undefined` and the list is empty, `start()` runs the same wait (extracted from `listVoices`), then checks `aborted`, `stopped` and `hidden` again, in the order used after `host.ready`.
- Only once per adapter: when a wait ran its full time and the list is still empty, later `start()` calls of that adapter do not wait. Without this, a browser that lists no voices and uses the chosen default would pause up to 2 s before every sentence.
- An aborted wait does not count as that answer.
- The apps and a voice without an id never wait.

**Storage.** New `speech/browserVoice.ts`, safe to load in Node, exported through `voiceUiEntry`: `browserVoiceFor(sharedId)` and `chooseBrowserVoice(sharedId, voice | null): boolean`.

| Point | Rule |
|---|---|
| Key | `localStorage` `risutanium.speech.browserVoices.v1` |
| Shape | `{ "v": 1, "voices": [ { "for": "<shared id>", "use": "<voice id here>" or null } ] }`. A list, because object keys that look like numbers would lose their age order |
| Keyed by | the missing voice id (MC-16694) |
| Bound | 64 entries, the limit of saved voices; a new or changed entry goes last and the oldest is dropped |
| Unreadable (not JSON, another shape, a newer `v`) | kept byte for byte, honoured as no choice, never overwritten; a new choice is held in memory for the page |
| Malformed entry, unknown member | ignored and kept |
| No storage, or a refused write | held in memory for the page; `chooseBrowserVoice` answers false and the Voice section shows the existing `statusSessionOnly` |
| Two tabs | every read is a fresh `getItem`; each write is one synchronous read-change-write, no lock |

What ends a choice: the shared voice changes (another key; changed back, the earlier choice applies again); the shared voice appears here (rule 1); the chosen voice disappears here (rule 4, the notice returns); browser data is cleared. A removed profile leaves an unused entry until the bound drops it.

**Notice.** `failureCopy` maps `voice-not-here` to `failVoiceNotHere`, and `actionOfFailure` answers the new action `'choose-voice'`. `ReadAloudNotice` and `HeldNotice` carry `voice`. For that action `UtilityReadAloud.svelte` shows a new `BrowserVoicePicker.svelte` in place of the button:
- a select with the device's default voice, then this device's voices grouped by language (`deviceVoiceGroups`); the help line `browserVoiceHelp`, which says what the pick covers (MC-16694); the button "Use this voice";
- nothing is preselected (a disabled `voiceNotSet` option shows), and the button is disabled until the pick is the default or a listed voice;
- the button stores the pick and starts reading the reply the picker is under (MC-16695), through the path of "Try again". A select change alone never speaks;
- it sits beside the `role="status"` element, not inside it, in an element with `data-read-aloud-notice={turn}`, so the existing focus rules apply and the voice list is not announced;
- it loads `voiceUiEntry` lazily, so the static graph of `UtilityScreen` stays free of speech files.

**An unsaved pick survives the next reply (D1).** `readAloudUi.notice` is one slot, and every automatic start clears it in `takeOver`. The pick therefore does not live in the picker component. `readAloudUi` gets `pick: { voice: string, value: string } | null`: the select writes it, a picker for the same missing voice shows it, and "Use this voice" clears it. When a reply finishes while the user is choosing, the picker moves under that reply with the pick still made. While the voice list loads, a held pick stays and the button waits. Focus that was in the old picker goes to the "Read aloud" button of the reply it was under, by the existing rule of `setNotice`.

**Changing it later.** The Voice section shows the same picker, labelled "Voice in this browser", when the page is a Node page, the assistant's voice is a device voice with an id, and that id is not in this browser's loaded list. It starts with the stored choice. There the button only stores, and it is disabled while the select equals the stored choice.

**Automatic and early reading.** At most one notice exists on the page:

| Level | Before a choice | After a choice |
|---|---|---|
| On demand | nothing is spoken; the picker appears under the reply that was pressed | speaks with the choice |
| After each reply | nothing is spoken; the picker is under the newest finished reply, and the earlier reply loses it | speaks with the choice, no notice |
| As the reply is written | nothing is spoken; an earlier picker goes away at the first complete sentence, and the picker appears under the new reply when it is finished | speaks early with the choice |

A choice made in a notice starts reading that reply only. An earlier reply without a notice can still be read with its own "Read aloud" button.

### Strings

16 new `language.utility.voice` keys, each also in the seven other locales (translator):

| Key | English |
|---|---|
| `routeLabel` | Connect through |
| `routeServer` | RisuTanium server |
| `routeBrowser` | This browser |
| `loopbackServer` | 127.0.0.1 and localhost mean the machine the RisuTanium server runs on. |
| `loopbackBrowser` | 127.0.0.1 and localhost mean the device this browser runs on. |
| `allowPrivateHelpServer` | Turn on only for a server you run at home or at work. 127.0.0.1 and localhost work without it. |
| `confirmViaServer(origin)` | The RisuTanium server will send reply text to ${origin}. |
| `confirmViaBrowser(origin)` | This browser will send reply text directly to ${origin}. |
| `failServerPrivate` | The RisuTanium server doesn't allow local network addresses. To allow them, set RISU_PROXY_ALLOW_PRIVATE=1 on the server and restart it. |
| `failServerUnreachable` | The RisuTanium server couldn't reach the voice server. Check that it's running, and check its connection in Voices on this device. |
| `failBrowserRoute` | This browser couldn't reach the voice server. Check that it's running, or connect through the RisuTanium server in Voices on this device. |
| `failRedirect` | The voice server redirects to another address. Enter that address in Voices on this device. |
| `failVoiceNotHere` | The chosen device voice isn't on this device. Choose a voice for this browser. |
| `browserVoice` | Voice in this browser |
| `browserVoiceHelp` | This browser will use it for every saved voice set to the missing one. |
| `useBrowserVoice` | Use this voice |

Removed from r1: `failServerOld`, `failSignedOut`. Unchanged: `failServer`, `serverAddressHelp`, `failPrivate`, `failVoiceMissing` (apps), `allowPrivateHelp` (browser route and apps), `allowPrivateLiteral`, `confirmNetwork` (apps, plain web pages). The picker reuses `voiceNotSet`, `profileVoiceDefault`, `deviceVoiceOption`, `deviceVoiceMissing` and `deviceVoicesNone`.

`server/node/readme.md`: a short "Speech servers" section next to "MCP server route": what goes through `/proxy-library`, that `127.0.0.1` is then the server's machine, that a home-network address needs `RISU_PROXY_ALLOW_PRIVATE=1`, and that the setting also lets cards, scripts and plugins reach the home network.

## Expected files

| File | Change |
|---|---|
| `src/ts/process/utility/speech/transport.ts` | relay, selection, `browser-unreachable`; header comment |
| `.../speech/adapters/openaiClip.ts` | `viaServer`, locality |
| `.../speech/adapters/nativeSpeech.ts` | substitute rules, shared wait |
| `.../speech/browserVoice.ts` | new |
| `.../speech/voiceAdapters.ts` | `connectionRoute`, `connectionSender`, `profileSender`, `nodePage` |
| `.../speech/types.ts`, `voiceView.ts`, `voiceUiEntry.ts` | four failure kinds, copy keys, exports |
| `src/ts/network/untrustedFetch.ts` | `NodeProxyRefusal`; caller comments |
| `src/ts/manager/voiceEdits.ts` | sender rule, confirm lines, `RouteEnv` |
| `src/lib/Manager/ManagerVoiceConnectionForm.svelte` | route select, env |
| `src/lib/Manager/ManagerAssistantVoice.svelte` | picker, env |
| `src/lib/Manager/ManagerVoiceProfileForm.svelte`, `ManagerVoicesDialog.svelte` | env only |
| `src/lib/Utility/readAloudState.svelte.ts`, `UtilityReadAloud.svelte`, new `BrowserVoicePicker.svelte` | env, notice action, held pick, picker |
| `src/lang/en.ts`, 7 locales, `server/node/readme.md` | strings, guide |
| Tests | table below, with the new files `nodeSpeechRoute.test.ts`, `voiceEdits.test.ts`, `browserVoice.test.ts` and `UtilityScreen.browserVoice.svelte.test.ts`; `nodePage` in the env fixtures of `autoRead`, `readAloud`, `voiceAdapters` and `speechNodeLoad` tests; `isNodeServer` in the platform mocks of `transport.redirect`, `voiceAdapters` and `speechNodeLoad` tests |

No longer changed, compared with r1: `src/ts/storage/nodeStorage.ts` and `.../speech/capabilityPreview.ts`.

In the Manager the new controls carry the existing `data-part` names (`manager-field`, `manager-field-label`), passed to the picker by the Voice section. In the Utility notice it carries none, like the notice itself. No theme registry changes.

## Invariants and compatibility

- I1. One `start()` makes at most one request from the page, over the connection's selected route. No failure sends the text over the other route. On the server route, the server follows a redirect only within the speech server's own origin; the browser route refuses every redirect.
- I2. A saved connection without `route` keeps sending from the browser. Opening it, or editing another field, writes no `route`, and a stored value this build does not know stays as it is.
- I3. On a Node page, a change of the sending machine or of the address, for a connection a saved voice uses or through a switch of voice or default, is not saved without a confirm that names the sender and, for loopback, the machine. Whether the voice can already speak makes no difference.
- I4. The connection's own `allowPrivate` is judged in the page before anything is sent, on both routes.
- I5. The apps never use the relay, never wait for a voice list in `start()`, never read or write the browser-voice key, and show the confirms they show today.
- I6. A missing device voice is never replaced without a stored user choice, and a choice never replaces a voice that is present.
- I7. The voice file stays `v: 1`, with no migration. The browser choice is never written to the voice file, the database, `.bin` or `.rtb`.
- I8. Speech stays out of the eager graph, and the speech modules load without a window.
- I9. Speech requests write no fetch log entry (`log: false`).
- I10. MC-13852 and MC-13853 are untouched (`speechEndpoint` does not change).
- I11. No failure text of the server route advises the browser route.

## Acceptance scenarios

- S1. Node page, server route, a speech server without CORS headers that answers without a redirect: the reply is read, with one POST to the speech server and no direct request from the page.
- S2. The same from an https page with an http speech server.
- S3. A cross-origin redirect is refused with its reason; the second origin receives nothing.
- S4. A private literal, and a name resolving to a private address, are refused with a notice naming the setting; no connection is attempted. With the setting on, the server attempts it.
- S5. A name whose DNS answer turns private after a first success: the next clip is refused.
- S6. A loopback address on the server route reaches the server's machine without `allowPrivate`; the form, the confirm and the locality say so.
- S7. An unreachable speech server shows its own notice. The speech server's own 400, 401 and 404 still read as its own.
- S8. A saved connection behaves and is stored as before, an unknown route value included; a new one on a Node page is stored with the server route.
- S9. A route-only change of a connection in use asks first, in both directions, also when its voice has no voice name; without a voice using it, it saves at once.
- S9b. On a Node page, turning a device connection in use into a speech server, and switching an assistant or the default to a server voice without a voice name, ask first and name the sender. Entering the voice name afterwards saves at once.
- S10. A missing voice: notice, picker with its scope, pick, reading; remembered after a reload; the shared file is unchanged. A second saved voice with the same missing voice uses the pick too.
- S11. Each ending of a choice behaves as stated, and nothing falls back silently.
- S12. Automatic and early reading follow their table.
- S13. A reply that finishes while a pick is made but not saved leaves one picker, under that reply, with the pick still made, and focus on the earlier reply's button.
- S14. The desktop and Android apps behave as before, except for the redirect message and its button.
- S15. 0.1.4 and 0.1.5 read, edit and keep a file this build wrote.

## Required tests

Classes: R regression reproducer, G compatibility guard or new-behaviour check, D diagnostic. The base for every R is 70782a365. All R rows are DESIGNED, NOT DEMONSTRATED: the implementer records the failure on the base before the fix. An R row must fail on the assertion named. A missing export, mock or import does not count, so R rows import only what the base has, touch only controls the base has, and new `localStorage` texts are written by hand.

New file `src/ts/storage/tests/nodeSpeechRoute.test.ts` (node environment, stubbed `window`, platform mocked as a Node page) holds T1 to T7. It starts the real `server.cjs` through `startNodeServer` with the `nodeNetGuard.cjs` preload, as `nodeLibrarySender.test.ts` does, and calls `buildVoiceAdapter(...).adapter.start(...)`. `setNodeLibrarySourceForTests` (on the base) points the page at that server; no caps source is needed. The synthetic speech server is on 127.0.0.1, answers `audio/mpeg` bytes, sends no CORS headers and sends `connection: close`. The page's `fetch` is wrapped: a request to any origin but the page's own is counted and rejects with `TypeError`. Node enforces no CORS, so this models the browser's refusal; T-D1 is the real check.

New file `src/ts/manager/voiceEdits.test.ts` holds T13. It uses the real voice store over the memory byte store, the real `voiceUiEntry` as the API, and mocks only the platform and the two assistant modules (the reviewer's `base.test.ts` shows that this loads on the base). `env` is `{ inApp: false, nodePage: true }`; the base ignores the extra member at run time.

New file `src/lib/Utility/tests/UtilityScreen.browserVoice.svelte.test.ts` holds T24, T25 and T26: the rig of `UtilityScreen.autoRead` and `earlyRead` (real screen, engine, voice store and player) with a platform mock that answers `isNodeServer: true`.

| Id | Scenario | Class | Pre-fix base and expected failure | Fixture |
|---|---|---|---|---|
| T1 | S1, S6: `route: 'server'` returns the clip; one POST upstream with the exact JSON body and no `risu-*` header; no direct request from the page | R | base ignores `route` and uses the browser fetch: a `network` failure, not a clip | real server, loopback speech server |
| T2 | S3: a 307 to a second port gives `redirect-refused`; the second server has 0 hits | R | base: `network` | two speech servers |
| T3 | S4: `10.0.0.7` with `allowPrivate`, and `private.test`, give `server-blocked-private`; no logged connection attempt | R | base: `network` | guard names `private.test` |
| T4 | S4: with the setting on, the same literal is attempted | G | new | second server with the setting |
| T5 | S5: `turning.test` answers 127.0.0.1, then 10.0.0.7: first a clip, then `server-blocked-private`, no attempt | R | base: the first call fails with `network` | `NAMES` with two answers; `connection: close`, because a pooled socket makes no lookup |
| T6 | I4: a private literal without `allowPrivate` gives `blocked-private`; neither server gets a request | G | passes on both | same |
| T7 | S7, I1: a closed port gives `server-unreachable`; an upstream 400, 401 and 404 keep `rejected`, `unauthorized` and `not-found` with the upstream's own detail; in every case no direct request and one page request | R | base: `network` for all four | same |
| T8 | REMOVED with the probe | | | |
| T9 | Stop and the time limit settle `start()` while the sign-in never settles | G | new | `authHeader` that never resolves |
| T10 | S8, I1: Node page without `route`: one direct request, none to `/proxy-library`; a rejected fetch gives `browser-unreachable` and still one request in total | R (the kind) | base: `network` | stubbed fetch and platform |
| T11 | S14, I5. (a) In the app with `route: 'server'`, `libraryNativeFetch` gets today's arguments. (b) `buildVoiceAdapter` with `{ inApp: true, nodePage: true }`, `route: 'server'` and a loopback address: `locality` is `device`. (c) `selectTransport({ viaServer: true, ... })` called directly with `isTauri` true, for a private literal without `allowPrivate`: `libraryNativeFetch` is reached once, and the answer is not a page-side `blocked-private`. (d) On a plain web page a rejected fetch stays `network`. (e) `selectTransport({ viaServer: true, ... })` on a plain web page: `unavailable`, no request | G | a to d pass on both; e is new | platform mock; `transport.redirect.test.ts` and `voiceAdapters.test.ts` |
| T12 | S8, E4. (a) A new speech server saved on a Node page stores `route: 'server'`. (b) A label edit of a saved one stores no `route`. (c) A stored `route` of an unknown value shows "This browser" and survives a label edit and an address edit byte for byte. (d) The select changed to the server writes `server`; changed back in a later edit removes the member. (e) A kind change to device removes it. (f) In an app nothing is stored, a stored `route` is kept, and no control is shown | R (a); G (b to f) | a: base stores settings without `route`. b, f and the label edit of c pass on both | `ManagerVoice.svelte.test.ts`, `rig.node`; (a) touches only controls the base has |
| T13 | S9, S9b, I3, on the edit functions. Each row expects a confirm with `sender` naming `by`, `origin` and `loopback`: (a) route change of a connection with a **named** voice, both directions, loopback and public address; (b) the same with a voice **without a voice name**, rate and language; (c) device to server kind change with that voice; (d) address change with that voice; (e) `routeConfirm` from no voice, and from a device voice, to a server voice without a voice name, and `changeDefault` to it; (f) `routeConfirm` and `profileEditConfirm` between two connections with one address and different routes | R | base: the count is 0, or the result is null, for every row (executed by the reviewer for b and c; the rest by source) | `voiceEdits.test.ts` |
| T13g | (a) No voice uses the connection: no confirm. (b) After T13 (b) or (c) is saved, the voice-name edit needs no confirm. (c) With `inApp: true`, and with `nodePage: false`, rows (a) to (f) return no `sender` and the same number of confirms as the base. (d) Same sender and address: no added confirm | G | passes on both | same |
| T14 | S6, S9 in the form, with a named voice: the select asks before saving in both directions, Cancel writes nothing, an unused connection saves at once; the lines name the sender, and the machine for loopback; the line under the address follows the select | G | new | `ManagerVoice.svelte.test.ts` |
| T14b | F1 as the user does it, Node page, a device connection and a voice without a voice name, **rate or language** (the file's seeded voice `V` has both and asks on the base for that reason): (1) kind to "Speech server" with a loopback address: a confirm names the server and the machine; Cancel writes nothing; Continue writes once; (2) "Connect through" to "This browser": a confirm names the browser and the device; (3) the voice name is entered and saved at once | R (step 1); G (2, 3) | step 1 on base: no confirm, the change is written at once | same; step 1 touches only controls the base has |
| T15 | The existing address and kind confirms in an app keep their exact lines | G | passes on both | existing tests kept, `rig.node` false |
| T16 | MC-16697: `redirect-refused` maps to `failRedirect`, and in the notice to the action `settings` | R | base: `failServer` and `retry` | `voiceView.test.ts`; `readAloudState.auto.svelte.test.ts` with a failed snapshot, not a Node page |
| T17 | S15: `upsertConnection` with the form's patch writes `route`; the file is `v: 1` with the four released members typed as released | G | passes on both | file produced by the real writer |
| T18 | S10, I6: Node page, shared voice absent, choice stored: `play()` speaks with the chosen voice; stored default speaks with no voice; no choice, and a stored choice that is absent too, give `voice-not-here` with the id and 0 utterances; two profiles with one missing voice both use the pick | R (choice) | base: `voice-unavailable` despite the stored choice | fake synth, `voiceAdapters.test.ts` |
| T19 | I6: shared voice present and a choice stored: the shared voice speaks | G | passes on both | fake synth |
| T20 | Empty list first: the list arrives with `voiceschanged` and the shared voice speaks | R | base: `voice-unavailable` | fake synth and timers |
| T21 | The wait: Stop during it speaks nothing; with a list that stays empty and the default chosen, the second `start()` of one adapter does not wait; an aborted wait does not switch the next one off | G | new | same |
| T22 | I5, E3: voice absent, choice stored, empty list: `voice-unavailable` at once and no `localStorage` read, for `{ inApp: true, nodePage: false }`, `{ inApp: true, nodePage: true }` and the plain web page `{ inApp: false, nodePage: false }` | G | passes on both | storage spy |
| T23 | Store rules: bound and order with number-like ids, not JSON and `v: 2` kept byte for byte, malformed entry and unknown member kept, no storage, throwing `setItem` | G | new module | `browserVoice.test.ts`, texts written by hand |
| T24 | S10, MC-16694, MC-16695: the notice shows the picker and its scope line; a select change speaks nothing; the button stores, reads that reply with the chosen voice and moves focus to the reply's button; no voice-file write | R (picker shown) | base: the notice shows "Voice settings" and no select | `UtilityScreen.browserVoice` |
| T25 | S12: after-reply and streaming with a stored choice speak with it and show no notice; without one, two replies leave exactly one picker, under the second | R (first part) | base: nothing is spoken | same |
| T26 | S13, D1: after-reply, no choice: focus the select under reply 1 and pick a voice, do not press; reply 2 finishes: one picker, under reply 2, the pick still made and the button enabled; `document.activeElement` is reply 1's `[data-read-aloud-turn]` button, not the body and not the new picker; pressing the picker's button reads reply 2 only | G | new; the base has no picker | same |
| T27 | The Voice section shows the picker only for an absent device voice on a Node page, with the stored choice; its button stores and speaks nothing; a refused store shows `statusSessionOnly` | G | new | `ManagerVoice.svelte.test.ts` |
| T28 | I8: `speechNodeLoad` also loads `browserVoice`; `speechLazyGraph` unchanged and passing | G | passes on both | existing files |
| T29 | `NodeProxyRefusal` keeps the message and carries the mark | G | message passes on both | `nodeLibraryFetch.test.ts` |
| T30 | Locale parity | G | | existing `localeParity.test.ts` |
| T-D1 | S2: PC browser check, below | D | base: a notice, no sound | real browser |
| T-D2 | S15: a scratch script takes `voiceDoc.ts` and `voiceAdapters.ts` from `git show 5c72b686f:...` and `038304591:...`, reads and edits the file T17 produces, and checks that `route` is kept. Do not use the local tag v0.1.4 | D | | scratch outside the repository; log to Gate 2 |

**T-D1.** On this PC, start the worktree's Node server over https (certificate from `server/node/ssl/Generate Certificate.sh`) with `RISU_PROXY_ALLOW_PRIVATE=1`. Run a synthetic http speech server without CORS headers on the PC's LAN address, because browsers exempt loopback from the mixed-content rule. (a) Route "This browser": `failBrowserRoute`, and the speech server logs nothing. (b) Route "RisuTanium server": the test sentence is heard. (c) Restart without the setting: `failServerPrivate`. (d) Put a made-up device voice id in the voice file: pick a voice, hear it, reload, hear it again.

**Server tests that already prove a rule; do not repeat them:**
- `nodeLibraryProxy.test.ts`: redirect codes and origin variants, same-origin redirects and the loop, destinations and loopback, marks, client abort, missing auth unmarked.
- `nodeProxyPolicy.test.ts`: names with mixed answers, and rebinding, through `/proxy2`, which shares `requestChecked` and the policy object.
- `proxyPolicy.test.ts`: address classes. `nodeAuthFailClosed.test.ts`: authentication on the route. `nodeLibraryFetch.test.ts`: request shape, encoding and reference check.

T1 to T7 prove only that the speech path uses that route, plus the typed result.

**Rules for test runs on this PC (for the coder):** small vitest runs only through `node C:/Users/yoonc/AppData/Local/Temp/risu-b715/laneA/lightrun.mjs node node_modules/vitest/vitest.mjs run <files> --maxWorkers=2`. Exit 75 means it did not run, and is not a pass. No pnpm outside a worktree. The type check and the full suite run in the PR's CI.

## Mutants to kill

| Id | Mutant | Must fail |
|---|---|---|
| M1 | relay selection ignores `viaServer` and uses the browser | T1 |
| M2 | after `server-unreachable`, retry through the browser | T7 (direct requests) |
| M3 | after a rejected browser fetch, retry through the server | T10 |
| M4 | drop the page's private check on the relay | T6 |
| M5 | map the server's private refusal to `blocked-private` | T3 |
| M6 | an absent `route` reads as the server | T10 |
| M7 | the form writes `route: 'server'` on every save | T12 (b) |
| M8 | the sender comparison ignores `by` | T13 (a) |
| M9 | the form's `moved` condition ignores the route | T14 |
| M10 | locality stays `device` for loopback on the relay | T14 (`confirmOffDevice` line) |
| M11, M12, M13 | REMOVED with the probe | |
| M14 | remove `raceAbort` | T9 |
| M15a | `buildVoiceAdapter` drops `!env.inApp` | T11 (b) |
| M15b | `selectTransport` looks at `viaServer` before `isTauri` | T11 (c) |
| M16 | the choice is tried before the shared voice | T19 |
| M17 | an absent voice with no choice, or with an absent choice, speaks with the default | T18 |
| M18 | an unreadable store text is overwritten | T23 |
| M19a | `substitute` drops `!env.inApp` | T22 (second environment) |
| M19b | `substitute` drops `env.nodePage` | T22 (plain web page) |
| M20 | no wait on an empty list | T20 |
| M21 | wait on every `start()` | T21 |
| M22 | a select change starts reading | T24 |
| M23 | the pick lives in the picker component | T26 |
| M24 | the Voice section's button also reads | T27 |
| M25 | `redirect-refused` keeps the action `retry` | T16 |
| M26 | the sender is taken only from a voice that builds (r1's exemption) | T13 (b), (c), (e); T14b |
| M27 | the sender comparison ignores `origin` | T13 (d) |
| M28 | `connectionSender` answers in an app or on a plain web page | T13g (c) |
| M29 | the form names `route` on every save, with the select's value | T12 (c) |
| M30 | the picker's element lacks `data-read-aloud-notice` | T26 (focus) |
| M31 | a plain web page with `viaServer` uses the relay or the browser | T11 (e) |

## Risks and trade-offs

- The confirm can ask about a voice that cannot speak yet. That is what MC-16696 says, and it is one question at the moment the change is made.
- On a Node page, an address change of a connection whose voice has no voice name now asks too. It did not before. MC-13850 item 4 wants it.
- D1's remaining cost: a reply that finishes while the user has the voice list open closes the list, and a picker under an earlier reply is gone while a streamed reply is being written. A pick already made is kept. Holding the old picker in place would need a rule for a picker left behind and would leave newer replies silent without a notice.
- A browser that first lists only part of its voices can still report a present voice as missing. A later reading finds it, because the shared voice always wins.
- A browser that lists no voices delays the notice by up to 2 s per reading, so up to twice for a streamed reply.
- A reading with the chosen default still sends the saved voice's language, so the device picks a voice for that language.
- Four new failure kinds are the cost of stating causes truthfully. One text for all would fail the issue's second acceptance box.

### For the PR body

1. **Repeated sending (E1).** On the server route, a speech server that answers 307 or 308 to its own origin makes the server post the text again to that origin. The browser route refuses every redirect. In "As the reply is written", a failed early clip that was not heard is followed by the reading after the reply, which sends the first sentences again over the same route. Neither sends text to another origin or over the other route.
2. **Names are not checked in the page (E2).** The connection's approval, the form, the confirm and the "off this device" line judge the typed address only. A name that resolves to the server's own machine is contacted without `allowPrivate` and with the setting off, and the form does not say it is that machine. With `RISU_PROXY_ALLOW_PRIVATE=1`, a name that resolves to a home address is contacted without `allowPrivate` too. These are the server's existing rules (MC-16692).
3. **A stale form (E5).** Saving a connection replaces its settings as a whole. If another browser changed the route while the form was open here, saving any field here puts the old route back without a confirm. The address already behaves this way.
4. **No separate notice for a signed-out page or an old server process.** Both show "Voice server didn't answer" with "Try again". So does the login page of a reverse proxy in front of the server. Reloading the page or restarting the server fixes them.
5. **Older builds.** 0.1.4 and 0.1.5 ignore the route, so after a downgrade a server-route connection is called from the browser and `127.0.0.1` means the browser's device. A tab still open on the old page after a server update does the same until it is reloaded. The stored route is kept.
6. **Address of the reader.** The server adds the reader's IP address to the request (`x-forwarded-for`), as for MCP.
7. **A pick that could not be saved.** If the browser refuses its storage, a pick made in the notice works until the page closes, and only the Voice section says so. The notice cannot: pressing the button starts the reading, which removes the notice, so a line there would need new state.
8. **Confirms on Node pages** name the sending machine, also when only the address changes.
9. **The redirect message** also changes in the desktop and Android apps (MC-16697).
10. **Leftover:** the voice without a voice name in the apps, see Open items.

## Finding dispositions

Gate 1 round 1:

- **F1** (route change saved without a confirm): ADDRESSED with the reviewer's mechanism. The exempting sentence is gone. `connectionEditConfirms` compares the old and new connection and applies the result to every id in `affectedProfiles`. Step 2 (device to server) is covered by the same rule, because the old sender is null. Beyond the finding, the same gap existed for an assistant's pick and the device default, and for an address change of such a voice; one rule closes all of them on a Node page. Nothing needed `sender` on `AdapterSnapshot` any more, so that member is removed rather than kept. T13, T13g, T14b; M8, M26, M27, M28.
- **E1** ("one POST"): ADDRESSED. I1 and S1 reworded; PR body item 1.
- **E2** (names that lead to the server's machine): ADDRESSED. PR body item 2.
- **E3** (M15, M19 and two transport rows): ADDRESSED. T11 (b), (c) and (e), T22 with three environments; M15 and M19 split, M31 added.
- **E4** (unknown `route` value erased): ADDRESSED. The three cases in which the patch names `route`; T12 (c); M29.
- **E5** (stale form): ADDRESSED as a known limitation. PR body item 3.

Simpler path and non-blocking items:

- **Probe: REMOVED**, with `signed-out`, `server-route-missing`, `failServerOld`, `failSignedOut`, the caps reader in `nodeStorage.ts`, T8 and M11 to M13. An unmarked 400, 401 or 404 keeps its existing kind. PR body item 4. What else used it, checked: T7 lost its sign-in row and the caps test source; T9 lost its probe half (`raceAbort` stays, for the sign-in); S7 was reworded; r1's answers S-3, S-5 and S-7 and the `failServerOld` part of D2 are moot. `nodeLibraryFetch` itself never reads the caps.
- **Confirm from settings:** taken (F1).
- **Focus in T26:** added, with M30.
- **Refused browser store in the notice:** listed as a known limitation (PR body item 7). It is more than a line or two, for the reason given there.
- **Open tab after an update:** added to PR body item 5. No separate adapter id.

Carried from r1, still valid: r0 open items 1 and 2 (T16, T24, T27); D1 (`pick` outside the component, T26); D2 as far as `failServerPrivate`, `failServerUnreachable` and `failBrowserRoute` go (I11); D3 (loopback wording); S-1, S-2, S-4 and S-6.

## Premises

REOPENED at 70782a365 by this revision:
- `profileEditConfirm` returns null when the connection id is unchanged; `routeSnapshot` answers `NO_ROUTE` for a voice that does not build; `needsConfirm` finds nothing between two `NO_ROUTE` snapshots (`voiceEdits.ts`, `voiceAdapters.ts`).
- The Voice section and the default select offer server voices without a voice name (they filter by kind only), so the switching gap is reachable. The voice form refuses a speech server without a voice name.
- `routeConfirm`, `profileEditConfirm`, `connectionEditConfirms` and `changeDefault` are the only production users of `previewAdapterChange` and `needsConfirm`. Removing a voice or a connection never leads to a new sender.
- `readConnection` needs only a non-empty `adapter`, and `affectedProfiles` counts a profile by its `connectionId` alone, so the sender of a connection edit does not depend on the profile.
- The eight `inApp` call sites are complete by `grep`. The existing `isNodeServer` rig of `ManagerVoice.svelte.test.ts` is on the base, so T12 (a) and T14b (1) can run there.
- `classifyStatus` maps 400, 401 and 404 to `rejected`, `unauthorized` and `not-found`; all three map to `failServer`.
- `nodeLibraryFetch` awaits the sign-in before the fetch, types two marks only, throws the plain error for the rest, and reads no caps.
- `libraryProxy.cjs` answers a failed sign-in before it sets a mark. `requestChecked` with `sameOriginOnly` refuses another origin before the destination check, keeps the body on 307 and 308, and drops it on 301, 302 and 303.
- `setNotice` moves focus from inside `[data-read-aloud-notice]` to that notice's own reply, and `takeOver` and `startReadAloud` clear the notice.
- `nativeSpeech.start()` does not wait for a voice list and `listVoices` does.
- The six named files are unchanged since both released commits.

INHERITED FROM r1 (reopened there; Gate 1 challenged them and they held): `settles('failure', false)` is false; the lookup per new connection and the pooled socket; the player's 120 s limit for `start()`; both releases have `/proxy-library`.

INHERITED FROM SIZING: no other running ticket edits these files; one PR is enough.

Not verified by execution: how Chromium reports a mixed-content refusal (T-D1), and the pre-fix failure of every R row, apart from the reviewer's diagnostics.

## Open items

- No open product question, and no edit of `server.cjs` or `proxyPolicy.cjs` is needed.
- **Leftover for the orchestrator to disposition.** In the desktop and Android apps, and on a plain web page, a voice without a voice name still escapes the confirm of MC-13850 item 4: its connection can become a speech server or change address unasked, or an assistant can be switched to it, and the later voice-name edit starts the sending. This exists on the base and in both releases. #2984 says that the apps behave as before, so this plan leaves it. Recommended: a small follow-up issue that drops the Node-page condition for the destination part and keeps `confirmNetwork` as the line.
- Two technical choices are not maintainer rulings, and Gate 1 may challenge them: the picker moves to the newest reply with its pick (D1), and the form gives no early warning about the server setting.
- Artifacts of this revision: this file only; `designer2-scratch` was not used.

## Amendments after Gate 1 round 2 ([EDITORIAL])

These win over the text above.

- **N1.** "Already confirmed" holds only for connections edited in a build with this change. A connection that was turned into a speech server on a Node page by an older build, or in a tab still open on one, keeps today's gap: naming its voice asks nothing. Goes into PR body item 10 and the follow-up issue for the apps.
- **N2.** `RouteConfirm.sender` is set whenever a confirm is shown on a Node page and the target has a sender, not only when the sender changes. A changed sender still decides, together with `needsConfirm`, whether a confirm is shown. Every such confirm therefore names the machine. The sender line is added whenever `sender` is set, also when there is no `confirmNetwork` line to replace.
- **N3.** T16 also checks the copy key and the action `settings` for `server-blocked-private`, `server-unreachable` and `browser-unreachable`, and T-V1 lists the four new kinds. M25 also covers a wrong key or `retry` for these kinds.
- **Unreadable browser store.** `chooseBrowserVoice` answers false when the choice is only held in memory because the stored text is unreadable. T23 asserts it.
- **T13.** On the base, `changeDefault` returns `kind: 'done'` and writes; that is the expected pre-fix failure of that row.
- **T-D1 (d).** Look at where focus goes when the next automatic reading removes a focused picker.

## Amendment after the browser check (MC-16698)

- **N4. Installed voices only on Node pages.** `NativeSpeechConfig.installedOnly`, set by `buildVoiceAdapter` for a Node page and by `listDeviceVoices(signal, env)`. With it a voice with `localService === false` is not listed and never speaks; an absent `localService` counts as installed. A saved or chosen online voice reads as missing (`voice-not-here`).
- **Default voice under N4.** The engine could choose an online voice itself, above all for a language no installed voice has, so a voice is always set: the request's locale, then the same primary language, then the voice marked `default`, then the first installed one; without a request locale, from `default` on. A list with only online voices gives `engine-unavailable`. A list that stays empty speaks as before.
- **PR body, added:** item 3 also covers an assistant's pick and the device default made on a page that has not seen another browser's route change (Gate 2, E2). On a Node page a saved online voice now asks for an installed one, and a computer with only online voices has no device speech.
- **T-D1 correction.** Row (a): the speech server sees an empty `OPTIONS` request. Chrome 159 does not block a private address as mixed content; the missing CORS answer stops the request before any text is sent.

### Amendment after Gate 2 round 2 (N4)

- **Waiting for an installed voice.** Chrome's first list after a browser start can hold only its online voices; the installed ones come with a later `voiceschanged`. With `installedOnly`, a list without an installed voice therefore counts as still loading, in `start` (default and saved voice) and in `listVoices`: the wait goes on over further events until one is listed, for at most 2 s in all. After a full wait that adapter does not wait again. A list that keeps only online voices still gives `engine-unavailable`, or `voice-not-here` for a saved voice.
- **Default voice, replaces the order above.** The `default` mark is not the user's default everywhere: WebKit marks every voice, Chromium the first one. When no listed voice is online the engine chooses, with no voice set, as before N4. When one is online a voice is always set: the request's locale, else the browser's own language, each as exact tag and then as primary language, and within a match the marked voice before the first; then the marked voice, then the first installed one.
