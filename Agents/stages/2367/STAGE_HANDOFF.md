# Stage handoff #2367 (HV-TTS-01 voice profiles and bindings engine)

**Delivered:** one PR from `claude/hvprofiles`, engine only: `src/ts/process/utility/speech/` (`voiceTypes.ts` shared types, `voiceDoc.ts`, `voiceResolve.ts`, `voiceEvents.ts`, `voiceStore.ts`, `voiceAssistantLookup.ts`) plus a 5-line hook in `assistants/assistantLifecycle.ts` (announce the deletion; remove the binding after the record is gone, unawaited, never throws).

**Decisions (MC-13840, MC-13841 in `Agents/mc/hvprofiles.md`):** one byte-store key `consent/voice-profiles.json` v1, never DB/.bin/.rtb, no secrets; restore leaves it alone; Node server may write; unreadable/newer file kept byte for byte, edits held in memory (`unreadable-kept`), unreachable store gives `session-only`. Explicit `selection` plus `defaultProfileId`; Quick Chat Off blocks manual replay; duplicate ids resolve silent.

**Gates:** plan Gate 1 r1 REJECT (3 small items, fixed in plan addendum); Gate 2 r1 REJECT (S1 unguarded edits while unreadable, S2 clone depth, S3 type error), fixed; Gate 2 r2 (fresh opus-reviewer) EDITORIAL only.

**Leftovers for later tickets / follow-up:** E1 secret walker stops at depth 32 under a foreign deep chain; E2 a write while the file is unreadable accepts an edit other paths refuse (memory only, never reaches disk); E3 test gaps (reviewer mutants MD, ML, MT, MN, MV survive). No Node-store test (T17). UI ticket #2369 calls the writers directly; it must say in copy that voices stay on this device (the server on Node) and are not carried by a restore.

**Next stage:** #2369 Voice editor reads `getVoiceSnapshot`/writers and subscribes via `subscribeVoiceEvents`; #2368 adapters import `voiceTypes.ts`. Starts only after the maintainer is asked.
