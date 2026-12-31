# #3153: replies with tools on the real Google Gemini and OpenRouter

Checked on 2026-12-31 on the maintainer's Windows PC, session keychk. Until now only imitation servers had answered these replies (#3066, #3081).

**Result: every row that reached a tool passed.** No reply failed after a tool, no tool call ran a second time, and shown text never got shorter. One reply (row 1, first) ended in mid-sentence, see note 1. No fault was found that has to be fixed before 0.1.7.

- **Tested build:** debug desktop build of commit `25825dd8788473cad0ef5751db6558ada44da1c2`, own identifier `io.github.yor42.rel017keys`, unsigned.
- **Approved scope:** Google Gemini and OpenRouter only, with the maintainer's own keys, typed by the maintainer. DeepSeek, Vertex and every other service were not approved and not contacted.
- **Used:** 20 of at most 30 replies. A reply with tools takes several requests. The app opened 45 connections to the two hosts while the rows ran (33 Google, 12 OpenRouter); every other host was refused by the test proxy.
- **Settings:** at most 2,500 response tokens per request, request retries 0, made-up prompts, a new conversation or chat per reply. "Simplified tool usage" off and "Response Streaming" on unless the row says otherwise.

## Rows

Growth means: how often the shown text was longer than at the previous look (one look about every 150 ms), with the first and the last time and length. "Complete" means the text ends with the word END that the prompt asked for. No reply started with a blank line.

Replies g2r, g5off and g5on ran in a normal chat. All other replies ran in Hybrid, so OpenRouter, Google's OpenAI-style API, Stop after a tool, and two rounds with streaming off and "Simplified tool usage" off were not tried in a normal chat.

| Row | Model | Reply | Tools run | Growth | Result |
|---|---|---|---|---|---|
| 1 Hybrid, two tool rounds | Gemini 3.8 Flash, effort medium | g1 | `current_time`, `roll_dice`, once each | 10 steps, 2.3 s / 363 to 21.2 s / 2,476 characters | Tools pass; text cut in mid-sentence, see note 1 |
| 1, repeated | same | g1b | same | 11 steps, 2.1 s / 351 to 14.4 s / 2,755 | PASS, complete |
| 2 Three calls in the first round, which had thoughts and no text | same | g2 | `current_time` once, `roll_dice` with 2d6 and with 1d20 | 8 steps, 3.0 s / 397 to 10.8 s / 1,873 | PASS, complete |
| 2 One tool with two results, normal chat | same | g2r | local test tool `light_lamp`, once, after "Allow once" | 6 steps, 2.6 s / 28 to 5.6 s / 721 | PASS, complete, the story uses both results |
| 3 Gemini 2.5 | Gemini 2.5 Flash-Lite | g3, g3p | none | none | NOT TESTABLE, refused by Google, see note 2 |
| 3 Two rounds, successor | Gemini 3.5 Flash-Lite | g3b | `current_time`, `roll_dice`, once each | 8 steps, 3.1 s / 321 to 5.9 s / 2,098 | PASS, complete |
| 3 Two calls in one round, successor | same | g3pb | same | 5 steps, 2.2 s / 362 to 3.8 s / 1,564 | PASS, complete |
| 4 Response streaming off, two rounds | Gemini 3.8 Flash | g4 | same | appears at once after 15.5 s, 2,605 | PASS, complete |
| 5 Simplified tool usage, normal chat, streaming off | same | g5off | `rollDice` with two calls, two asked for | appears at once after 10.3 s, 625 | PASS, complete |
| 5 The same, streaming on | same | g5on | same | 5 steps, 2.7 s / 26 to 7.4 s / 605 | PASS, complete |
| 6 Stop after a tool | same | g6 | `current_time` once | stopped at 959, still in the thoughts | PASS: same text after 8 s and after opening the conversation again |
| 6, repeated, stop inside the story | Gemini 3.5 Flash-Lite | g6b | `current_time` once | stopped at 1,336 | PASS: same |
| 7 Google's OpenAI-style API as a custom server, two calls in one round | Gemini 3.5 Flash-Lite | g7 | none | none | Refused before the first tool, see note 3 |
| 7, repeated with those values switched off | same | g7b | `current_time`, `roll_dice`, once each | 5 steps, 1.3 s / 9 to 1.9 s / 711 | PASS, complete |
| 8 OpenRouter, Claude with thinking, two rounds | Claude Haiku 5.5 | o8 | same | 10 steps, 3.3 s / 505 to 4.8 s / 1,173 | PASS, complete |
| 9 OpenRouter, OpenAI reasoning model, two rounds | GPT-6 Luna | o9g | same | 44 steps, 2.8 s / 80 to 12.7 s / 2,432 | PASS, complete |
| 9 OpenRouter, Gemini 2.5, two rounds | Gemini 2.5 Flash-Lite | o9a | same | 8 steps, 1.4 s / 309 to 5.5 s / 1,337 | PASS, complete |
| 9 OpenRouter, Gemini 3, two calls in one round | Gemini 3.5 Flash-Lite | o9b | same | 5 steps, 1.9 s / 90 to 2.5 s / 653 | PASS, complete |
| 10 Refused request | a made-up model name on OpenRouter | o10 | none | none | PASS, readable: "made-up/no-such-model is not a valid model ID" |

### Notes

1. The first reply of row 1 ended in mid-sentence. The likely cause is the limit of 2,500 tokens set for this test, with much of it used by thoughts (the thought summaries show the model counting words). Neither the stop reason nor the token use of the thoughts was read. The repeat did not ask for a word count and was complete.
2. Google answers for `gemini-2.5-flash-lite`: "This model models/gemini-2.5-flash-lite is no longer available to new users", and names `gemini-3.5-flash-lite` as the replacement. `gemini-2.5-flash` was not called: Google's public deprecation page says it is answered by `gemini-3.5-flash-lite` since 2026-12-01. Older accounts may still reach 2.5; that was not tested. Through OpenRouter, Gemini 2.5 Flash-Lite worked (row 9).
3. With the app's default parameters a custom server receives `frequency_penalty`, `repetition_penalty`, `min_p`, `top_a`, `top_k` and `thinking_tokens`. Google's OpenAI-style API refuses unknown names and lists them in its message. Switching these values off in Settings > Chat Bot > Parameters was enough. They are then left out for every model that uses the same settings, not only for this server.

## Tool approval while the window is hidden (#3050, Windows, local test server, no key)

| Case | Result |
|---|---|
| Window minimized | PASS: a Windows notice "Waiting for you / Open the app to answer and continue." appears. A mouse click on it brings the window to the front with the question still open. After "Allow once" the reply is finished. |
| Window closed to the tray | PASS: the same. |

The click was a real mouse click made by a script, with the maintainer's consent. The test build is not installed, so a Start menu shortcut and a link type stood in for the installer's entries. Both were removed afterwards.

## Keys

- The rehearsal ran first against a local test server with made-up keys, including removing a key.
- The maintainer typed the keys into the test app. The session did not read, print or photograph them. The driver refused to read pages with key fields while the keys were in the app.
- After the last row the keys were removed in the app. All three connections showed no key, also after a restart.
- The maintainer was asked to revoke both keys. With the maintainer's consent the two data folders of the test app and its notice entry in the registry were deleted.

## Small observations, no action needed for 0.1.7

- Hybrid does not say that a reply was cut at the token limit; it just ends (row 1, first reply).
- The Home page's "Continue your story" preview shows the raw tool marker and the thought at the start of a reply that used a tool, for example "call_18_1 rollDice Mock thought." The chat itself shows it correctly. Seen with the local test server.

- In the reply of GPT-6 Luna (row 9) some thought headings run into the paragraph before them and show their `**`. Whether the app or the service causes this was not traced.

## Not tested

- Gemini 2.5 directly at Google.
- A refused follow-up after a tool on a real service. Only the local test server produced one: the text stayed and a readable message appeared.
- A normal chat with OpenRouter or a custom server, and Stop in a normal chat.
- A release or installed build (this was a debug build that was not installed), and the Node server edition.
- Android, and any service other than these two.
