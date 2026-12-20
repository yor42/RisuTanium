STATUS: PLAN READY

#2371 plan r4. It replaces r3 after Gate 1 r3 [REJECT] (R3-1 substantive; R3-2/R3-3 editorial) and advisor `hvplayer-adv-r1.md` (H1-H4). Destination: `Agents/stages/2371/PLAN.md`, worktree `hvplayer`.

Rulings carried forward:
- Q1: Pause takes effect at the sentence boundary.
- Q2 (A): Skip while the cursor item is loading is refused.
- Q3 (A): an unwakeable suspended context fails `unavailable` and keeps the clip.
- T26: Skip on a failed item gives the next index, `paused`.
- 2026-12-20: input is an ORDERED LIST ONLY. No async iterable, pull or input-failure state; live feeding goes to HV-TTS-07 (L1).

## Summary
HV-TTS-05 player: an ordered `SpeechRequest[]` spoken through ONE approved `SpeechAdapter`, with Pause, Resume, Skip, Retry and Stop. One owner session, one future item, native strictly serial.

Kept from r3:
- the pure total reducer `transition(model, event) -> {model, effects, reply}` (`speech/playerModel.ts`);
- the thin effect driver (`speech/player.ts`);
- the table-driven completeness test X1.

New in r4:
- The pull machinery is deleted (R3-1 closed by removal).
- One driver rule dispatches by job liveness, never by failure kind (H1: a native utterance stopped from outside no longer hangs the session or its token).
- The dispatch, control and `onChange` contract is stated (H2).
- Record fixes: H3, H4, R3-2, R3-3.

Tier 2, critical contract (playback/cancel lifecycle); Gate 2 is opus-reviewer. No open product questions.

## Requirements and scope
In scope (issue checklist):
- deterministic order;
- no overlap, stale start, hanging token or double release;
- Pause stops submissions; Resume validates ownership; Skip never starts a superseded sentence;
- `stopTTS` stops everything and Web Speech still works;
- session Stop aborts no generation and no other TTS;
- a network failure leaves a recoverable position, with no route switch and no auto-retry;
- Node-safe at load.

Input is `SpeechRequest[]`, read once. The player does not import the #2370 segmenter. #2372 maps `segmentSpeech(raw)` (`segmenter.ts` 232-235; `SpeechSegment.text` 13-19) to requests.

Out of scope:
- #2370, UI and copy (#2369), consumer wiring (#2372);
- `stream` playback (reported `unavailable`);
- the Android bridge, `types.ts`, adapters;
- `append`/`end` (L1).

## Approach and stages
### S1 `src/ts/process/ttsPlayback.ts` (additive)
- `Clip` gets `ownsContext` and `onRelease`. `beginClip` is unchanged in behaviour.
- New exports:
  - `beginSharedOutput(ctx)`;
  - `releaseSharedOutput(out)`, delete-guarded and closing once;
  - `beginOutputClip(out, onRelease)`, `null` if `out` is unregistered;
  - `stopClip(clip)`, which stops a started node then calls `releaseClip`. It is NEW; r3 used it without listing it.
- `releaseClip` keeps its delete guard (32). It ends the token, disconnects a shared node, closes only an owned context, then calls `onRelease` once.
- All release paths go through `releaseClip`: `onended` (64), `stopClip`, the cancel sweep (85-99), the `startClip` refusal (50-52).
- `cancelTTSPlayback` aborts the era first, then releases clips and shared outputs.

### S2 `speech/playerModel.ts` (pure, type imports only)
`M`:
- `output: SpeechOutputType` (`types.ts` 9). `stream` occurs only in the initial model: `failed`/`unavailable`, slot `none` (R3-3).
- `count` (fixed), `nextIndex` (first index not yet given a job), `jobSeq`.
- `phase: active|failed|done|stopped`, plus `stopReason: stopped|aborted` and `failure`.
- `intent: play|pause` is the only pause flag.
- `audible: null|{job,index,started}`.
- `slot: none|loading{job,index}|ready{job,index}|failed{index,failure}`.

Requests, buffers, handles and timers live in the driver, keyed by index or job.

Derived values (exported):
- `cursor = audible?.index ?? slot.index ?? nextIndex`, which equals `count` when done.
- `remaining = nextIndex < count`.
- `reported`:
  - terminal and failed phases report as themselves;
  - active with intent play reports `running`;
  - with intent pause it reports `pausing` while something is audible or the slot is loading, otherwise `paused`.
- `tokenHeld = active && (audible || slot loading)`.
- `canFill = !audible || (clip && audible.started)`.

Interface:
- `initial(output, count) -> {model, effects}` is already settled; a count of 0 gives `done` + `finish`.
- Controls: `pause`, `resume`, `skip`, `retry`, `stop(reason)`.
- Completions: `loaded(job)`, `loadFailed(job,f)`, `playing(job)`, `audibleEnded(job)`, `audibleFailed(job,f,keep)`.
- Effects:
  - `start(job,index)`, `play(job)`;
  - `halt(job)` and `abortJob(job)`, which abort the job;
  - `discard(job)`, which drops a buffer or `stop()`s a handle;
  - `finish`, which releases the output, clears `activeSession` and settles `idle()`.
- Replies: `resume`/`retry` give a `SpeechPlayResult`, `skip` a boolean. A refusal changes nothing; its kind is `stopReason` if stopped, else `invalid-input`.

Rules, in order:
- T0, terminal (`done`/`stopped`): M is unchanged; a `loaded` emits `discard`.
- T1, stale:
  - `loaded`/`loadFailed` count only for the job of a `loading` slot;
  - `playing`/`audibleEnded`/`audibleFailed` count only for `audible.job`;
  - anything else leaves M unchanged, and a stale `loaded` emits only `discard`.
- C-stop: `stopped` with its reason. Emits `halt` for an audible item, `abortJob` for a loading slot, `discard` for a ready slot, then `finish`.
- C-pause: active with intent play sets intent pause; otherwise a no-op.
- C-resume: active with intent pause sets play and returns ok; otherwise refused.
- C-retry, only from `failed`:
  - with a `failed{k}` slot: active, intent play, failure cleared; the slot becomes `loading{new job,k}` with one `start`;
  - with a `ready` slot (Q3): the same state change, and settle plays it with no start;
  - otherwise refused.
- C-skip:
  - From `failed` with a `failed`/`ready` slot: discard a ready slot, set the slot to `none`, go active with intent pause and the failure cleared (T26).
  - Active with an audible item: `halt` it and clear `audible`; intent and slot are unchanged.
  - Active, nothing audible, `ready` slot: `discard`, slot `none`.
  - Active, nothing audible, slot `none`, `remaining` (only reachable while paused): `nextIndex++`. This is the list form of r3's Skip on a `pulled` slot, so it is derived.
  - Else refused: a loading slot (Q2), terminal, `failed` with slot `none`. Skip never aborts.
- Completions (active):
  - `loaded` sets the slot `ready`; `loadFailed` sets it `failed`.
  - `playing` sets `started`; `audibleEnded` clears `audible`.
  - `audibleFailed` clears `audible`, sets `failed`, and sets the slot to `ready{job}` with keep, else `failed{index,f}`. The slot was `none`: a clip fails only before `started`, and native never fills while audible.
- Settle, after every accepted event and in `initial`, while active, to a fixpoint:
  - S-a: nothing audible and slot `failed`: phase `failed` (a failure outranks Pause).
  - S-b: nothing audible, slot `ready`, intent play: emit `play`; the slot becomes audible `{started:false}`; slot `none`.
  - S-c: slot `none`, `remaining`, intent play, `canFill`: slot `loading{++jobSeq, nextIndex++}`; emit `start`.
  - S-e: nothing audible, slot `none`, not `remaining`: `done`; emit `finish`.

Consequences:
- Resume in `pausing` only flips intent, and Skip in `pausing` keeps the pause.
- An item that loads while paused is held.
- Native differs from clip only through `canFill`.

### S3 `speech/player.ts` (driver)
API (binding for #2369 and #2372):
- `startSpeechSession(adapter, items, {signal?, startTimeoutMs?, onChange?})` returns `stop`, `pause`, `resume`, `skip`, `retry`, `snapshot()` and `idle()`.
- Module export `resetSpeechPlayerForTest()`.
- `snapshot()` is `{state: reported, index: cursor, count, failure?, stopReason?}`.

Ownership:
- A module-level `activeSession`; a new session sends `stop('stopped')` to the previous one.
- `session.signal = linkedAbort(controller, era at creation, caller)` (`src/ts/process/abortRace.ts` 255).
- An abort dispatches `stop`: `aborted` for the caller signal, else `stopped`.

Contract (H2):
- D1: `dispatch` is non-reentrant. Events raised during a dispatch (abort listeners, synchronous effect callbacks) queue FIFO and drain before the outer dispatch returns. After each transition the driver reconciles the session `tts` token to `tokenHeld`.
- D2: effects never call public controls. A control called during a dispatch can only come from adapter code inside an effect. `resume`/`retry` are then refused `invalid-input`, and `skip` returns false, with no change. `pause`/`stop` have no reply and are queued.
- D3: `onChange(snapshot)` runs after the drain, outside any dispatch, and only if the snapshot differs from the last one delivered.
  - A listener may call controls.
  - A throwing listener is logged through `detach` (`abortRace.ts` 53) and does not affect the session.
  - `idle()` resolves at `finish`.

Jobs:
- `job.signal = linkedAbort(job.controller, session.signal)`; `halt` and `abortJob` abort it.
- Every job await is `step(job, work, {timeoutMs?, label, onLate})` over `raceAbort` (168-183).

Liveness rule (I10, H1). `step` checks `job.signal.aborted` at completion:
- Aborted: nothing is dispatched, whatever the result; `onLate` stops a late handle or drops a late clip.
- Live: the result is always dispatched, whatever its kind.
  - An abandon is a timeout: abort and timeout both resolve `{settled:false}` (88-100).
  - A rejection (114-118, 145-151) is the step's failure.

Steps:
- `start`, clip and native: `adapter.start(req, linked(job.signal, abandoned))`, timeout `startTimeoutMs ?? 120_000`.
  - Results: `loaded`, `loadFailed(result.failure)`, abandoned `loadFailed(timeout)`, rejection `loadFailed(malformed)` (defensive: adapters never reject, `types.ts` 6).
  - A `stream` output, or a kind other than `M.output`, is discarded and reported `loadFailed(unavailable)`.
- Decode: `decodeAudioData(bytes.slice(0))`, 30 s, on one context per session that is lazily created and registered as a shared output at the first decode.
  - Results: `loaded`, rejection `loadFailed(malformed)`, abandoned `loadFailed(timeout)`.
- Clip `play`:
  - A `suspended` context gets `resume()` with 2 s. Still not running, abandoned or rejected: `audibleFailed(unavailable, keep)` (Q3).
  - Otherwise `beginOutputClip`, `startClip(clip, buf, job.signal)`, dispatch `playing`. Then await `onRelease` under a watchdog of duration + 10 s that calls `stopClip`, and dispatch `audibleEnded`.
  - A `null` output or a `false` from `startClip` on a live job: `audibleFailed(unavailable, keep)`.
- Native `play`: dispatch `playing`, then `handle.play()` via `step`, bounded by the handle watchdog (`nativeSpeech.ts` 239-252).
  - `{ok:true}` dispatches `audibleEnded`.
  - `{ok:false}` on a live job, INCLUDING `stopped` and `aborted`, dispatches `audibleFailed(failure, keep:false)`.
  - Live `stopped` comes from supersede by another handle (173-177, 229-237) or an engine `interrupted`/`canceled` (263-267). The result is `failed` at that index with the token ended, recoverable by Retry or Skip.

Stop never calls `cancelTTSPlayback`, `stopTTS` or a generation controller. Nothing dispatches `start` or `retry` from a timer or listener of its own.

## Expected files
- New:
  - `speech/playerModel.ts`, `speech/player.ts`;
  - `speech/tests/` files `playerModel.table`, `player.order`, `player.lifecycle`, `player.bounds`, `player.native`, `player.stopTTS` (each `.test.ts`);
  - `src/ts/process/ttsPlayback.shared.test.ts`.
- Edited:
  - `ttsPlayback.ts` (additive);
  - `speech/tests/speechNodeLoad.test.ts`: imports both modules; with no window, one clip item gives `failed`/`unavailable` and zero items give `done`.
- Untouched: `types.ts`, `playback.ts`, `adapters/*`, `tts.ts`, `segmenter*.ts`.
- Test hygiene:
  - `afterEach` calls `resetSpeechPlayerForTest()`, `cancelTTSPlayback()` and `resetInFlightForTest()`, then restores real timers.
  - A `console.warn` spy counts the expected abandon warnings (`abortRace.ts` 95).

## Invariants and compatibility
- I1: `beginClip` clips behave as today.
- I2: cancel aborts the era first and closes every owned context and shared output once.
- I3: every clip is released once, and `onRelease` runs once.
- I4: at most one audible item and one slot.
- I5: session Stop touches no era, other TTS or generation.
- I6: nothing touches `window`, `AudioContext` or `speechSynthesis` at load.
- I7: `start` comes only from S-c or C-retry; Skip never aborts loading.
- I8: every job await is bounded except residue R6 (R3-2: there is no pull residue now).
- I9: `transition` and `initial` are pure and total.
- I10: liveness decides dispatch, never failure kind.
- I11: D1-D3.

Compatibility: nothing is persisted (MC-175/223/350/774). This is new code, not a rewrite (MC-697), and the adapters are unchanged.

## Acceptance scenarios
- A1: order with no overlap, even when fetch and decode finish out of order.
- A2: Stop while fetching, decoding, playing or holding a slot leaves no later start and no token, and closes the context once.
- A3: `stopTTS` acts as Stop, and a new session then plays.
- A4: a decode or network failure gives `failed` at that index, one start per index, and Retry adds exactly one.
- A5: late results are dropped and late handles are stopped.
- A6: an item that loads while paused is held.
- A7: Resume and Retry are refused after Stop, supersede, a caller abort or a global stop.
- A8: native is serial.
- A9: isolation.
- A10: Node load, including an empty list.
- A11: a hung `start` gives `timeout` and the token ends.
- A12: a suspended context gets a bounded resume, then `unavailable`, with the clip kept.
- A13: every reachable (class, event) pair for clip and native matches the golden table.
- A15 (H1): native stopped from outside on a live job gives `failed`/`stopped` at that index with no token; Retry and Skip recover; a global stop gives `stopped`, not `failed`.
- A16 (H2): `onChange` fires once per distinct snapshot after the drain; listeners may call controls; reentrant controls follow D2.
- A14 is withdrawn with the pull.

## Required tests
No regression reproducer is possible. The modules and exports are new, so on the pre-fix base (worktree HEAD 575e23cf7) tests fail only by a missing module or export, which does not qualify. All rows are NB (new behaviour) unless marked. Red evidence is the mutant kills: DESIGNED, NOT DEMONSTRATED.

X1 `playerModel.table.test.ts`:
- (a) Exploration:
  - BFS from `initial` for clip/3, native/3, clip/1, clip/0 and stream.
  - In each state apply all controls, `stop` with both reasons, and the producible completions: `loaded`/`loadFailed` for the loading job; `playing`, `audibleEnded`; `audibleFailed` (clip with keep before `started`; native without keep after `started`, kinds `network`, `stopped`, `aborted`); one stale completion of each kind.
  - Job ids are renamed by role and `jobSeq` is dropped.
- (b) Golden table keyed by `classOf(M)` = (output, phase, intent, audible none/starting/playing, slot kind, `remaining`).
  - Per event it records the reply, the resulting class and the effect-kind multiset.
  - It is hand-transcribed from S2, never from output (R9).
  - The test asserts that reachable classes equal the rows and that every explored transition matches its row.
- (c) Properties, an independent oracle:
  - p1: at most one `start` per transition, only from an S-c fill or C-retry.
  - p2: no `start`/`play` unless the result is active with intent play.
  - p3: `start(k)`: k is the prior `nextIndex` or the failed slot index; starts at k = 1 + retries at k.
  - p4: `skip` emits no `abortJob`.
  - p5: stale and terminal events leave M unchanged and emit only `discard`.
  - p6: `canFill` holds whenever a slot coexists with an audible item.
  - p7: the cursor never decreases.
  - p8: `tokenHeld` is false in `paused`, `failed`, `done` and `stopped`.
  - p9: effects target only current jobs.
  - p10: `done` only with nothing audible, slot `none` and not `remaining`.
  - p11: `retry` is accepted only from `failed`.
  - p12: `resume` is accepted only from active with intent pause.
  - p13: `finish` is emitted exactly once per run, on entering `done` or `stopped`.
- (d) Named rows, one `it` each. Ids are kept from r3: N7 is redefined, and N8, N10 and N11 are withdrawn. "more" means `remaining`.

| row | output; reported; audible; slot | events | expected |
|---|---|---|---|
| N1 | clip; pausing; playing; loading | resume, loaded, audibleEnded | ok; play(i+1), no second start(i+1) |
| N2 | clip; pausing; playing; ready | resume, audibleEnded | play(i+1), then start(i+2) |
| N3 | clip; pausing; playing; failed | resume, audibleEnded | `failed` at i+1, same failure object |
| N4 | clip; pausing; playing; ready | skip | halt(i); `paused` holding i+1; no play/start |
| N5 | clip; pausing; playing; loading | skip, loaded | `pausing`, then `paused`, holding |
| N6 | clip; pausing; playing; failed | skip | `failed` at i+1, intact |
| N7 | native; running; none; loading | pause, loaded | `paused`, no token, slot `ready`, no play |
| N9 | any; paused; none; none, more | resume | ok; exactly one start(nextIndex) |
| N12 | any; running; playing; none, no more | skip | halt(i); `done`; finish |
| N13 | native; running; playing; none, more | audibleEnded | no start before, start(i+1) after |
| N14 | native; running; none; loading | skip | false; no abortJob |
| N15 | native; failed k; none; failed | retry | exactly one start(k) |
| N16 | native; running; playing; none | pause, audibleEnded | `pausing`, then `paused`; no start |
| N17 | native; paused; none; ready k | resume, or skip | play(k), no start; or discard, `paused` at k+1 |
| N18 | native; paused; none; ready | stop | discard, finish |
| N19 | any; failed k; none; failed | skip | `paused` at k+1, failure cleared, no start |
| N20 | clip; failed k; none; ready | retry | play(k), no start |
| N21 | any; stopped | loaded | discard; M unchanged |
| N22 | clip; running; starting; none | playing | no start before `playing`, start after |
| N23 | clip; running; starting; none | audibleFailed(keep) | `failed` at i; slot `ready` |
| N24 | any; pausing; none; loading | loadFailed | `failed` |
| N25 | clip; running; playing; loading | skip, loaded | slot kept; play(i+1) once, then one start(i+2) |
| N26 | any; paused; none; none, more | skip; skip at the last index | true, cursor k+1, no start; at the last, `done` + finish |
| N27 | native; running; playing; none | audibleFailed(stopped) | `failed`/`stopped` at i, `tokenHeld` false; retry gives one start(i) |
| N28 | `initial(clip, 0)` | none | `done`, finish, no start |

Driver fixtures (MC-329):
- A scripted clip adapter that captures `currentTTSSignal()` and holds a token around a deferred result, like `openaiClip.ts` 114-124 and 220-224.
- A FakeAudioContext (`playback.test.ts` 24-49) with manual decode, a construction counter, `state` and a controllable `resume()`.
- The real native adapter with an injected host (`speechStop.test.ts`), firing `onend`/`onerror` on command.
- A scripted handle (`types.ts` 91-99).
- The real `openaiClip` with a fake transport.
- Fake timers.

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| X1 | A13, A6, A15 (model half) | NB | n/a (new module) | pure |
| P1 | A1; one source node at a time | NB | n/a | scripted clip, manual decode |
| P2 | One context per run; with `suspended` and a deferred `resume()`, no start(1) before clip 0 is scheduled | NB | n/a | Fake state/resume |
| P2b | 0 `AudioContext` constructions during the first fetch and for a whole native session | NB | n/a | counter |
| P3 | A2: Stop while (a) fetching, (b) decoding, (c) playing, (d) slot held gives 0 later starts, no token, context closed once | NB | n/a | scripted |
| P4 | A3: real `stopTTS` mid-fetch; a new session plays | NB | n/a | `speechStop.test.ts` style |
| P5 | A4: decode rejects: `failed`/`malformed`, no token; Retry gives one start | NB | n/a | manual decode |
| P6 | A4: prefetch network failure: i ends, then `failed` at i+1; no start for 10 min | NB | n/a | scripted |
| P7 | A5: a late clip is never decoded; a late handle is stopped | NB | n/a | deferreds |
| P8 | `onended` never fires: the watchdog releases at duration + 10 s, the next clip plays, no token | NB | n/a | fake timers |
| P8b | Decode never settles: `failed`/`timeout` at 30 s, token ended | NB | n/a | pending decode |
| P10 | A7 refusals after Stop, supersede, caller abort (`aborted`), global stop | NB | n/a | scripted |
| P12 | A8: (a) start(i+1) only after play(i) settles; (b) Skip speaks i+1 once; (c) a late handle is stopped and never played; (d) Pause during start holds the handle and Resume plays it with no start | NB | n/a | real native; scripted handle |
| P12e | A15. (i) A second real handle from the same adapter plays outside the player while i speaks. (ii) The host fires `onerror('interrupted')`. Both give `failed`/`stopped` at i, `tts` in-flight count 0, `idle()` pending, Retry one start(i), Skip `paused` at i+1. (iii) Real `stopTTS` mid-utterance gives `stopped`, never `failed` | NB | n/a | real native adapter, injected host |
| P13 | Real clip adapter; Stop aborts the prefetch transport | NB | n/a | `openaiClip` |
| P14 | A9: generation signal, era, `chat` token and a legacy clip untouched | NB | n/a | as r3 |
| P16 | A11: never-settling start gives `failed`/`timeout`, no token, `idle()` pending until Stop | NB | n/a | scripted |
| P17 | A12: (a) `resume()` hangs: after 2 s `unavailable`, clip kept, 0 nodes, Retry plays with no start; (b) `resume()` wakes and it plays | NB | n/a | Fake state |
| P19 | A16: (a) a 2-item run with failure, retry and end gives `onChange` running, failed, running, done, once each; (b) a listener calling `retry()` on `failed` gets ok synchronously; (c) an adapter calling `session.resume()` inside `start()` is refused `invalid-input`, nothing changes; (d) a throwing listener breaks nothing | NB | n/a | scripted |
| S1 | (a) a shared clip end does not close the context; (b) `stopClip` and the sweep each fire `onRelease` once; (c) `beginOutputClip` on a released output gives null; (d) cancel closes the output once; (e) a double release closes once | NB | n/a (new exports) | `ttsPlayback.test.ts` `fakeContext` |
| N0 | A10: Node load extended (1 item `unavailable`, 0 items `done`) | compat guard + NB | existing assertions pass before and after | as file |
| C1 | `ttsPlayback`, `ttsInFlight`, `tts.cancellation`, `ttsKeyDestination`, `ttsHooks`, `ttsHookStall`, `sendChatTts`, `DefaultChatScreen.ttsStop`, existing `speech/tests/*`, `segmenter.test.ts` | compat guard | pass before and after | existing |

Withdrawn: P3e, P18.

## Mutants to kill
Model mutants; X1 must fail at the named row or property.

| M | mutation | must fail |
|---|---|---|
| MR1 | Resume returns ok but leaves intent `pause` | N1, N2, N9 |
| MR3 | Skip with an audible item sets intent `play` | N4 |
| MR4 | S-c ignores intent | p2, N7 |
| MR5 | Skip aborts a loading slot | p4, N14 |
| MR6 | S-a ignores the audible guard | N3, N6; P6 |
| MR7 | S-a runs only with intent `play` | N24, N3 |
| MR8 | `canFill` lets native fill while audible | p6, N13 |
| MR9 | `canFill` ignores `started` | p6, N22; P2 |
| MR10 | T1 removed | p5 |
| MR11 | Retry on a kept `ready` slot emits `start` | N20; P17a |
| MR12 | Skip from `failed` sets intent `play` | N19 |
| MR14 | C-stop does not discard a ready slot | N18; P3d |
| MR15 | S-e ignores `remaining` | p10, N9, N26 |
| MR17 | `audibleFailed` with keep drops the clip | N23, N20 |
| MR18 | Skip with an audible item also clears the slot | N25 |
| MR19 | Retry allowed while active | p11 |
| MR20 | Resume allowed from `failed` | p12 |
| MR21 | S-c does not increment `nextIndex` | p3, p7 |
| MR22 | Skip on a paused `none` slot with items remaining is refused | N26 |
| MR23 | `initial` skips settle | N28; N0 |
| MR24 | `audibleFailed(stopped)` handled as `audibleEnded` | N27 |

Driver and `ttsPlayback` mutants:
- M1: `releaseClip` closes a shared context. Fails S1a, P2.
- M2: cancel skips shared outputs. Fails S1b, S1d (the driver sweep is defence in depth; P4 does not isolate it).
- M3: no output delete guard. Fails S1e.
- M4: `onRelease` only from `onended`. Fails S1b, P8.
- M6: start not through `step`. Fails P16.
- M7: no decode bound. Fails P8b.
- M8: era not linked. Fails P4, P12e(iii).
- M12: Stop calls `cancelTTSPlayback`. Fails P14.
- M13: caller signal not linked. Fails P10.
- M19: no watchdog. Fails P8.
- M20: a late or discarded handle is not stopped. Fails P12c, P7.
- M21: `AudioContext` at creation or load. Fails N0, P2b.
- M26: a start timeout emits no `loadFailed`. Fails P16.
- M27: `beginOutputClip` registers on a released output. Fails S1c.
- M28: no `state` check. Fails P17a.
- MD1: `playing` before `startClip`. Fails P2.
- MD3: token not reconciled per transition. Fails P5, P16.
- MD4: reentrant dispatch. Fails P3c, P8.
- MD5 (H1): native live-job `stopped`/`aborted` filtered out by kind. Fails P12e(i), (ii).
- MD6: dispatch by kind, not liveness, so an aborted-job `stopped` becomes `audibleFailed`. Fails the lifecycle onChange-Stop test (Gate 2 r1 G2-2; a second AudioContext opens and is never closed), not P12e(iii) or P10.
- MD7: `onChange` fired inside the dispatch loop. Fails P19b.
- MD8: reentrant `resume()` queued and answered ok. Fails P19c.

Withdrawn: MR2, MR13, MR16, MD2. Two defence layers keep no isolated mutant, as Gate 1 r2 accepted: the `live` re-check in `step` and `job.signal` passed to `startClip`. M6 and M8 cover them.

## Risks and trade-offs
- R1: nodes are disconnected on release; the player passes no gain.
- R2: autoplay suspension takes the Q3 path; device-unverified (Note 9 probe).
- R3: native `handle.stop()` also silences a legacy `sayTTS`. Conversely, a legacy or preview handle that supersedes the player now shows `failed`/`stopped` (H1). Android audio-focus `interrupted` is UNVERIFIED; the rule does not depend on it.
- R5: Pause only at the sentence boundary.
- R6: `openaiClip`'s internal, never-aging token can hang if its resolver or transport hangs. An adapter-owner leftover and the sole I8 exception.
- R7: a paused session holds a context and one buffer.
- R8: the 120 s default can cut a longer configured timeout; #2372 passes the configured value plus a margin (H3).
- R9: X1's golden table proves nothing if copied from output. p1-p13 are the independent oracle; Gate 2 checks the table against S2.
- R10: one more module boundary.
- R11: `onChange` is new API. Its firing point (after drain, distinct snapshots only) is fixed now because it is costly to change later.
- r3's R4 (token flapping while waiting for input) is gone with list input.

## Rewrite alternative
Not required; no subsystem is replaced. The advisor's only simpler path (list input) is applied.

## Finding dispositions
- R3-1 ADDRESSED BY REMOVAL (ruling 2026-12-20). No input completion event, `inputFailed` or input-ended state remains, so no row is owed. Removed:
  - slot kinds `pulling`/`pulled`, events `pulled`/`inputEnded`, effects `pull`/`closeInput`, rule S-d, fields `input`/`inputFailed`;
  - rows N8, N10, N11, the `pulled` half of N21;
  - tests P3e, P18; scenario A14;
  - mutants MR2, MR13, MR16, MD2.
- R3-2 ADDRESSED: no pull; I8 names only R6.
- R3-3 ADDRESSED: the path is `src/ts/process/abortRace.ts`; `output` is `SpeechOutputType`, with `stream` only in the initial failed model.
- H1 ADDRESSED: I10, the S3 liveness rule, A15, N27, P12e, MR24, MD5, MD6. Derived from "a failure leaves a recoverable position", so not a product ruling.
- H2 ADDRESSED: D1-D3, A16, P19, MD7, MD8. #2369 (manual reply controls, global and owner-scoped Stop) and #2372 need live state, so the listener ships now.
- H3 ADDRESSED: #2373 is the tracker; the API is confirmed with #2372/#2369, and R8 names #2372.
- H4 ADDRESSED: the worktree is at 575e23cf7 and contains #2370 (1c9d29789); the segmenter is cited, not imported.
- Advisor C, partly adopted: the table stays (brief), and p10-p12 cover MR15/MR19/MR20, which r3 left table-only.
- Own correction: `stopClip` is listed as a new export.
- Nothing is REBUTTED. r1/r2 findings closed earlier.

## Premises
REOPENED (worktree `hvplayer`, 575e23cf7):
- `speech/types.ts`: never-rejects 6, output kinds 9, capabilities 20-28, failure kinds 54-76, `SpeechPlayResult` 89, handle contract 91-99, outputs 101-123, `start` 128.
- `adapters/nativeSpeech.ts`:
  - `linkedAbort` 165; supersede gives `stopped` 173-177; `abortFailure` 179-181; `stop` 199-210;
  - `play`: settled-before-play 220-223, previous-owner supersede 229-237, token 240, watchdog 241-252, `onerror` `interrupted`/`canceled` gives `stopped` 263-267.
  - This confirms H1's paths.
- `src/ts/process/abortRace.ts`: `detach` 53, `race` 68-158 (abandon 88-100, warn 95, rejections 114-118 and 145-151), `raceAbort` 168-183, `linkedAbort` 255.
- `src/ts/process/ttsPlayback.ts`: `Clip` 3-8; exports at 21, 25, 31 (guard 32), 49 (refusal 50-52, `onended` 64), 72 and 85-99; no `stopClip` today.
- `speech/segmenter.ts`: `SpeechSegment` 13-19, `SpeechSegmenter` 157-167, `segmentSpeech` 232-235.
- `gh issue view` titles: #2369 HV-TTS-03 (manual reply controls), #2372 HV-TTS-06, #2373 tracker.

INHERITED FROM r3 / Gate 1 r2:
- `openaiClip.ts` 49, 57, 90, 114-124, 143-161 and 220-224;
- `inFlightWork.ts` 215;
- `playback.test.ts` 24-49, `ttsPlayback.test.ts` 111-118, `speechStop.test.ts`;
- `tts.ts` 641-649;
- zero suspend/`.state` matches in `speech/`.

INHERITED FROM the advisor: the Node async-generator rethrow (moot now).

No sizing packet.

## Open items
All rulings are settled: Q1, Q2 (A), Q3 (A), T26, list-only input.

Derived, not new:
- Skip in `pausing` keeps the pause.
- Skip while paused advances past an unloaded item (N26).
- Native stopped from outside reports `failed`/`stopped` (H1).

A contrary maintainer preference changes only C-skip, N4-N6/N26 or N27/P12e.

Leftovers to record:
- L1: HV-TTS-07 live feeding. Owner-pushed `append`/`end` is the designated extension, and the owner handles its own source failure. No code or tests in #2371.
- L2: R6.
- L3: Note 9 probes for R2 and R3.

Orchestrator:
- Copy this file in as PLAN.md (it replaces r3).
- Confirm the API (items list, `skip(): boolean`, `startTimeoutMs`, `onChange`, the `snapshot()` shape, `invalid-input` refusals) with #2372 and #2369.
- Fresh Gate 1. Gate 2 is opus-reviewer, who checks X1 against S2.

Size: about 30 KB, over the ~20 KB target. The retained table, rows and mutant lists carry the excess; the prose is by reference.

Artifacts: this file only, `C:\Users\yor42\AppData\Local\Temp\hvplayer-design-2371\PLAN-r4.md`. No repository writes, no code. Read-only `gh issue view` for #2369, #2372 and #2373.
