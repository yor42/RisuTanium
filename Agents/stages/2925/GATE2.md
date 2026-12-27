[APPROVE]

# Gate 2, #2925 (PR #3077), commit 596b36798e589bf50fdcf1b7bf303046d8288b7b

## Summary
Reviewed `git diff origin/main...596b36798` (39 files) in C:\Projects\RisuTanium\.claude\worktrees\voiceind. I found no defect that touches saved data, a key or an outsider, or that leaves the app stuck, and none that normal use would reach. There are no SUBSTANTIVE or EDITORIAL findings. Two advisory items are listed below. The plan's Windows and Note 9 rows are still open.

## Findings
None.

## Non-blocking improvements (advisory, no effect on the token)
1. Test gap in the manual reader. With `if (announced) notify(reading)` removed from `manualReader.ts`, all 65 tests in the four speech and state files still pass. The two manual-reader rows of T2 assert `reading.audible`, but not that a later context change reaches the listeners. Without that line, the mark in a manual server-voice reading would not go off on suspend or on wake. The committed code is correct. Benefit: an assertion on `seen` after `context().to('suspended')` pins it. User cost: none.
2. Wording. "Animate the speaking mark" uses the ticket's internal name for the bars. The UI shows that name nowhere else. The translations follow it. Benefit of a plainer label: the user can tell what the switch moves. This is taste; no ui-copy rule is broken.

## Falsification, by the brief's list
1. Mark without sound, or left on: not found. Traced the causes below.
   - Manual Stop, supersede, failure and end all go through `endReading`, which clears `audible` and notifies.
   - Automatic Stop, Skip, withdraw, failure and supersede tear the job down inside a drain, and `notifyAudible` runs after it.
   - Between sentences: `silence(job)`.
   - Tray: `onTray` stops both kinds of reading.
   - Late or repeated native start: owner check plus `started` flag; the Android shim drops another id.
   - Suspended or interrupted context: `watchAudible`.
   - Newer start preparing: `speaking` follows `live`.
   - Mark off while sound plays: not found. The Kotlin host sends `start` from `engineStart`, and the shim now forwards it. A browser that never reports start stays off (accepted, MC-17192).
2. `readAloudState`: `live` is written only through `setLive`, apart from the test reset. The voice-event handler and the manual listener sync afterwards. `announced` keeps the bar's phase and status written once, as before. Focus and notice paths are unchanged.
3. Motion-only change: `motionOnly` needs a stored binding and a patch with only `speakingMotion`. The only subscribers that stop speech are `readAloudState` and the Voice section, and both go through `readingShouldStop`. `ManagerVoicesDialog` only refreshes.
4. Saved data:
   - v0.1.5 and 85fd31b75 both write with `applyFields` onto the stored entry, so unknown members stay.
   - Their decode judges only `v` and the map shapes.
   - None of the three new names matches a `SECRET_FRAGMENTS` entry.
   - The copy carries the three members. Older builds' `copyBinding` creates a new entry without them, which only loses the choice on a new copy made there.
   - A write over the file bound is refused as before.
5. Request: `instructions` comes only from `styleInstructions(binding)`, in `resolveChecked` and `previewVoice`. Without a style the spread adds nothing to the body. No server or native layer of this repo filters or rebuilds the body. The adapter-switch preview does not list "style" as lost, because `routeSnapshot` options never carry it.
6. Test voice now has the assistant id. Besides reading the style, a running test is now stopped by that assistant's own binding change (not the motion switch) or by its deletion. This is consistent with "no speech on an edited-away setting", and not a problem.
7. Views: both mount the mark on the picture, or beside the title when there is no picture or it is broken. It is `aria-hidden`, still under reduced motion, low power or the switch, and leaves the picture's alt and source alone.
8. Tests: see the mutants below.

## Issue #2925 acceptance
| Point | Result | Evidence |
|---|---|---|
| Delivery preset from the assistant's configuration; no persona or memory text; model hints only select reviewed presets | met (model hints are not enabled) | `voiceStyles.ts` reads only `binding.style` and `styleText` |
| Indicator follows audible playback; paused, queued and decoding do not animate; a first-audible signal | met in code and tests; device check open | `onAudible`, `watchAudible`, `onstart`; mutants nosilence, nostate, nodrainnotify |
| Approval, working and error status stay independent | met | `SpeakingMark` writes no state; label test |
| Reduced motion respected; motion off while speech stays on | met | `moves` uses `imagesStill()`; `motionOnly` |
| No mood inferred from the conversation | met | fixed preset table and user text only |

## Evidence: commands and results
All runs used `lightrun.mjs node node_modules/vitest/vitest.mjs run <files> --maxWorkers=2`, two parts at a time, at most 5 files per part. All 8 parts exited 0.

| Part | Files | Tests passed |
|---|---|---|
| p1 (speaking, style, state, Android, clip request) | 5 | 93 |
| p2 (mark, ManagerVoice, lazy graph, speech NodeLoad) | 4 | 115 |
| q1 (auto, restore refusal, screen auto/covered/early) | 5 | 184 |
| q2 (screen read aloud/browser voice, Quick Chat voice, ttsBridge, in-flight) | 5 | 122 |
| q3 (ttsPlayback, autoRead, earlyRead, manualReader) | 5 | 76 |
| r1 (native, clip, playback, player bounds) | 5 | 102 |
| r2 (player lifecycle/native/open/order/stopTTS) | 5 | 42 |
| r3 (readAloud, stop, adapters, localeParity, utilityConversation NodeLoad) | 5 | 129 |

Total: 39 files, 863 tests. `pnpm check`, build and the full suite were not run; the brief leaves them to CI. CI results were not inspected.

Mutants (my own, applied in memory by a scratch vite plugin that throws if the replacement does not apply):

| Mutant | Result |
|---|---|
| no `statechange` listener | killed, 3 failed |
| Android shim forwards `start` for any id | killed, 1 |
| manual end keeps `audible` | killed, 2 |
| no audible report after a drain | killed, 7 |
| no silence between clips | killed, 2 |
| no `speaking` sync after a voice event | killed, 2 |
| `motionOnly` when any patch key is the motion key | killed, 1 |
| `motionOnly` for a binding that is being created | killed, 1 |
| preview ignores the style | killed, 1 |
| section omits the id in Test voice | killed, 1 |
| mark ignores the assistant id | killed, 3 (rerun after the plugin was fixed to skip the style sub-request) |
| broken picture gives no mark beside the title | killed, 1 |
| no placeholder | killed, 2 |
| manual reader: no later announce | survived (advisory 1) |
| `takeOver` without `setLive(null)` | survived; equivalent, since `setLive(entry)` follows at once |

I did not re-run the implementer's red-on-base run.

Also checked: CRLF files have no mixed endings. The nine strings are present in all 8 locales, sentence case, with no interpolations. `git status --short` was clean after the runs, and HEAD was 596b36798e589bf50fdcf1b7bf303046d8288b7b.

## Simpler path
Gate 2 only; not applicable.

## Limitations
- No device, browser or live speech-server run. The plan's Windows and Note 9 rows remain open.
- Accepted, not reopened: silence inside a sound file counts as audible; an engine's start report can precede the sound; a server may ignore or refuse the style.
- Scratch files are in C:\Users\yoonc\AppData\Local\Temp\risu-b715\voiceind\gate2\ (mut.config.mjs, mut.sh, parts.sh, logs).
