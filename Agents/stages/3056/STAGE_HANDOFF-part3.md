# Stage handoff: #3056 part 3, first PR (L69, L70)

- Deliverable: PR #3088 from `claude/limits5`, "Refs #3056". L82 (local embedding models on phones) is a second PR from `claude/limits5b`; its measurement is below and its decision is MC-17250 (`Agents/mc/limits5.md`).
- L69: `voicevoxFetch` in `tts.ts` sends the three VOICEVOX requests through `fetchNative` when the address is `http:` and the app runs on Android (`isAndroidHttp`). Every other case keeps the page's own fetch.
- L70: `onlineVoices.ts` holds the switch, one localStorage value of the device. `onlineVoicesActive` is false, without reading storage, wherever the phone's own engine does not speak. The page marks an online voice with an eighth `tts.speak` argument that is exactly `true`; the host refuses a network voice without it, for every chunk. The unnamed default voice stays on the device (MC-14438).
- Gate 2 (`opus-reviewer`, commit 32380c9d3): `[EDITORIAL]`, behavior accepted. Fixed in the one round (4eed979b9): the host also refuses when the engine keeps a held network voice in place of the on-device one, and a test pins the mark on every chunk.
- Ten deliberate breaks in the page code: a test fails for each. `TtsHost.speak` has no JVM test; the phone run covers it.

## Note 9 run, 2026-12-27 (SM-N960N, Android 10, WebView 159, release measurement build of 4eed979b9)

| Row | Seen |
|---|---|
| VOICEVOX (local fake server, local fake translator) | Speaker list, query and synthesis answered 200 with no page origin; the sound played |
| VOICEVOX server stopped | A readable error, no hang; it worked again without an app restart |
| Switch for online voices | Warning first; Cancel keeps it off; still on after an app restart |
| Google's engine, Wi-Fi off | 9 voices with the switch off; 198 with it on, 189 of them marked online |
| Online voice, Wi-Fi on, one made-up sentence (approved for this run only) | The engine logged a dispatch to its server voice and it spoke |
| Online voice, Wi-Fi off | Google's engine used its local version of the voice; the app does not say so |
| Switch turned off, profile still names the online voice | No speech; "The chosen device voice isn't on this device" |
| Default voice after an online one | An on-device voice spoke |

- Samsung's engine, the phone's default, listed no online voice with Wi-Fi off. It was not tried with a network.
- While Wi-Fi was on, Google's engine updated its own voice files without being asked. That is the engine's doing and was not reverted. The engine setting is back to its default.
- Not tested: a VOICEVOX server at a LAN address (the run used the phone's loopback through `adb reverse`), the real VOICEVOX engine, a real translator.

## L82 numbers from the same run (Playground, Embedding: the app's own `runEmbedding` path)

| Model | First use after an app start | Longest freeze | Each text after that | App memory (PSS), before and at its peak |
|---|---|---|---|---|
| Multilingual E5 Small | 6.3 s | 3.6 s | 177 ms | 0.36 GB, 1.35 GB |
| MiniLM L6 v2 | 3.8 s | 2.9 s | 139 ms | 0.37 GB, 0.85 GB |

- 200 texts with E5 Small finished while the app was hidden for 120 s, and again with the screen off for 120 s: same page, no process lost. A force-stop during a run was followed by a normal start.
- The model files were put into the page's cache from the PC, so the download itself was not measured.
- Earlier numbers for the larger models: `Agents/Reports/689-s3a-data/m1-note9-mainthread-timings.md` (freezes of about 25 s for Nomic and BGE M3).

## Leftovers

- A VOICEVOX speaker without a chosen style sends an empty speaker number, and a refused `/audio_query` shows nothing. This was so before and on every platform; no issue filed.
- Next: the L82 PR. The refusals are in `denseEmbedder.ts` (`chroMemoryEmbedder`, `loreEmbedder`) and `loreStatus.ts` (`loreStaticRefusal`); HypaMemory, the Playground and the emotion pick already run local models on phones without a switch.

# Stage handoff: #3056 part 3, second PR (L82)

- Deliverable: PR #3100 from `claude/limits5b`, "Closes #3056" (L82 was its last open row). Decision: MC-17250.
- `localModelsOnPhone.svelte.ts` holds the switch, one localStorage value of the device. `localModelsBlocked()` is the one question to ask: true only on a phone whose user has not allowed local models. `denseEmbedder.ts` (ChroMemory and lore) and the two lorebook status lines use it.
- The checkbox (`LocalModelsOnPhone.svelte`) sits under the embedding model in `OtherBotSettings.svelte`, only on a phone, with a local model, where ChroMemory or LoreBook+ can run.
- A model loads only on a send or in the idle time after one. `prefetchChroMemoryVectors` reads saved vectors and embeds nothing, so a load that kills the app cannot repeat at the next start.
- The first messages after an app start match by keywords only: loading takes longer than the default wait of 1.5 s (`queryWaitMs`), and in ChroMemory a timeout also pauses matching by meaning for 60 s, as for any slow provider.
- Turning the switch off does not stop an indexing job that is already running; the loaded model stays in memory until a restart.
- Gate 2 (`adversarial-reviewer`, commit a0fa60169): `[EDITORIAL]`, nothing blocks. Fixed in the one round: a test row for a user who has only ChroMemory on, and the warning now names the freeze of about 25 s that larger models showed in the older measurement.
- Ten deliberate breaks: a test fails for each.

## Note 9 run of the switch, 2026-12-28 (SM-N960N, Android 10, release measurement build of dc4032336, LoreBook+ with five made-up entries)

| Row | Seen |
|---|---|
| Switch | Off at first; "No" to the warning keeps it off; still on after an app restart; turning it off asks nothing |
| On, no model, no network | The reply arrived normally; no error dialog, no freeze |
| Download over Wi-Fi (approved for one time) | All four files, 135 MB in total, were there 29 s after the message was sent; the app could be used meanwhile; longest freeze 5.1 s, while the model loaded |
| Next message | "Matching by keywords and meaning." |
| After a restart, no network | The model came from the phone; the first two messages, 70 s apart, matched by keywords only; longest freeze 3.7 s |
| Switch off again | "Keywords only: local embedding models are turned off on this phone." |

- No process was lost in the run.
- Not tested: a third message after the restart, ChroMemory with a local model on a phone, the larger models in this build, a phone browser on a self-hosted server (over plain http the model can't load there, as in a desktop browser; read from the code).
