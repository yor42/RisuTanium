[REJECT]

# #1651 Gate 1 round 1 (fresh opus-reviewer, dispatch 1651-g1-1), 2026-12-11

## Summary

- Plan reviewed: `C:\Users\yor42\AppData\Local\Temp\risu-b715\1651\plan2.md`, SHA-256 4F0520D42668F926CFC7E6CA72FA6051482F2A4AAD1E471350FB6449D6AEE5F2 (verified with Get-FileHash; it matches the brief).
- The recommendation (PARK, no M1-M3, A5 before A1 on any reopen) is supported by the repository evidence I re-checked. I found nothing in the conditional design that would weaken containment or key isolation compared with the Worker. I also found no silent product decision that changes behaviour.
- One SUBSTANTIVE defect, small to fix: the written reopen trigger R-a, which is the go/no-go mechanism this ticket exists to record, is ambiguous in its grouping. It has one clause that is always true. And it cannot be evaluated from the instrument the plan proposes for it (X1 records neither a script call in flight nor a memory reading). As written, it could fire on M0 itself, which contradicts the plan's own M0 text, or never become decidable on the Fold 7.
- Eight EDITORIAL findings (wording, citation and disposition precision).
- Blocking caveat: none beyond F1. No rebuttals carried from an earlier round (this is round 1).

## Findings

### F1. SUBSTANTIVE (fix-in-this-PR). Reopen trigger R-a is ambiguous, contains an always-true clause, and X1 as specified cannot supply its inputs.

- Text (plan2.md:89): "R-a: an exit record (X1 on the Fold 7) or a mechanism row attributes a loss to renderer memory outside the JS heap, or to a low-memory kill, **and** a tool-script call was in flight, or the renderer was within 136 MiB of the recorded loss point."
- Defect 1 (grouping): the "or ... and ... or" chain can be read as (A or B) and (C or D), or as A or (B and C) or D. The plan does not say which.
- Defect 2 (always-true clause): "the renderer was within 136 MiB of the recorded loss point" holds for every loss: just before it dies, the renderer is at the loss point. The clause needs a time anchor, for example "while a script call ran, or within N s of one ending". Without one, under the (A or B) and (C or D) reading, any memory-class loss satisfies R-a. That includes the M0 row itself (allocation until failure; an lmkd outcome satisfies "low-memory kill" plus the always-true clause). This contradicts plan2.md:117, which says "Its outcome cannot reopen #1651 without R-a's in-flight condition".
- Defect 3 (the instrument lacks the fields): X1 (plan2.md:107-114) records exit reasons, RendererLoss events (time, `didCrash`, action, foreground) and optionally renderer-unresponsive events. It records no "tool-script call in flight" and no renderer memory reading. The advisor's cheaper lever 1 (advisor1.md:65) named both, and they were dropped without a disposition. `ApplicationExitInfo` pss/rss at exit covers the app process, and whether the WebView renderer's exits even appear is UNKNOWN by the plan's own statement (plan2.md:113). So R-a cannot be decided from X1 on the Fold 7, the only device where the crashes occur.
- Why it matters for the changed contract: the go/no-go reasoning is the deliverable (AC0). A trigger that fires on noise leads back toward the expensive build (the brief's failure scenario, although a reopen is softened by re-asking OQ-1 and the A5 spike). A trigger that cannot be evaluated leaves PARK with no exit.
- Smallest correction: (i) write R-a with explicit grouping: "[(loss attributed to non-JS-heap renderer memory) OR (low-memory kill)] AND [(a script call in flight at the loss) OR (a script call ended within N s before the loss while the renderer was within 136 MiB of the loss point)]"; (ii) add to X1's stated requirements a durable page-side "script call started/ended" mark (time only, no content) and a coarse renderer or app memory reading at the RendererLoss event, or state that R-a can only be decided by a Note 9 mechanism row and say so in OQ-3; (iii) make the M0 sentence at plan2.md:117 consistent with the corrected R-a.
- Evidence: plan2.md:89,107-117; advisor1.md:65; no `ApplicationExitInfo` or `WebViewRenderProcessClient` use in the worktree outside node_modules (Grep, 0 files; this confirms the plan's premise).

### F2. EDITORIAL (known-limitation wording). "The reported crashes cannot involve the script Worker" is stated more strongly than the evidence.

- The timeline holds: MC-9737 (`Agents/mc/1447-replan.md:29-31`, 2026-12-08) records the maintainer's question before scripts existed. Scripts became callable only with Stage C1/C2, merged 2026-12-09 (`git log --grep=1447`: `ab752d4dd`, `25bfe75ca`). The last recorded Fold 7 build is `a3b5d706e` (`Agents/Maintainer-Context.md:28430`, MC-1697; commit dated 2026-11-05).
- But the plan itself lists the Fold 7's current build as UNKNOWN (plan2.md:244). Suggested wording: "the crashes the maintainer asked about predate the Worker; the last recorded Fold 7 build has no script host; a script call needs an approved script and a per-call prompt (MC-9735, MC-9736), which OQ-2 can confirm". The conclusion is unchanged.

### F3. EDITORIAL. The basis of "`didCrash=true` rules out a system kill" is not stated, and its confidence label is inconsistent.

- Observed (`Agents/Findings-2026-12-08-dev-p1c-raw.md:220-225`): `onServiceDisconnected (crash or killed by oom)`, `Renderer process (24140) crash detected (code 5)`, `renderer gone: didCrash=true action=RELAUNCH`, and no low-memory-killer lines in that pid's log. The raw report's own interpretation (raw:229) calls the kill reason UNCERTAIN.
- The F2 disposition (plan2.md:208) says "This rules out a system kill". M0 (plan2.md:116) says "the evidence is weak". The inference depends on how WebView sets `didCrash` (from a crash signal that Chromium observed, as opposed to a SIGKILL from the system), which the plan neither cites nor labels. Label it INFERRED-platform, say "supports" rather than "rules out", and let X1's sizing confirm it. The correction of the advisor's "0 matches" is right: Grep of `Agents/Findings-2026-12-0*.md` for `didCrash` returns 1 match, in that raw file.

### F4. EDITORIAL. Q9 deciding fact 4 cites a rule the plan deletes.

- plan2.md:86 counts "Plan v1's own NO-GO headroom leg is already met (about 1.15 GB against 544 MiB)" as a deciding fact. plan2.md:87 and :208 delete that rule (adv:F2/F3), and the advisor shows that it compares unrelated quantities. Reword it as "the plan v1 rule, now withdrawn, would itself have given NO-GO", or drop it.

### F5. EDITORIAL. Q8 headroom mixes RSS and PSS.

- plan2.md:76: "idle (~216 MiB RSS) to the lowest loss is ~1.49 GB". The loss point is PSS (1,667,464 kB peak, raw:211), and idle renderer PSS is about 157-161 MB (raw:211, :234). With PSS on both sides the result is about 1.5 GB; with idle RSS it is about 1.44 GB. Neither changes the conclusion (more than 10x the 136.1 MiB bound). State one unit.

### F6. EDITORIAL. M4 is "moved to #1447", which is closed.

- `gh issue view 1447 --repo yor42/RisuTanium`: CLOSED 2026-12-09T11:21:34Z. A row moved to a closed issue is not a disposition (MC-2747). Either make it a proposed ticket (as with X1 and M0) or record it as a #1447 leftover owned by an open item. #1619 is OPEN, so the X1 and M0 routing is valid. But "#1619 R-5" is a risk bullet (`Agents/stages/1619/PLAN.md:163`), not a ticket or stage, so say "proposed ticket linked to #1619 (R-5)".
- Also under F13 (plan2.md:219): the advisor's "Worker arm on the accepted corpus" item (advisor1.md:116) has no stated disposition. Say "dropped with M1" if that is the intent.

### F7. EDITORIAL. Small precision items.

- Q2 (plan2.md:37) says "INHERITED FROM SIZING", but its 12-20 ms and 25-45 ms figures come from plan v1 Q2 (plan1.md:44). The sizing says about 10-30 ms per invoke and "likely 30-60 ms steady" (sizing.md:56). Cite plan v1. The source numbers check out: 16 B median 10.0 ms and 1 MiB median 192.4 ms (`Agents/Findings-2026-11-28-async-measurements.md:15`).
- plan2.md:69 calls `scriptTool.ts:28` "the selection". Today it is the single creation point `host ??= createScriptHost()`; there is no selection yet. Say "where a selection would go".
- plan2.md:33 cites `keyVaultStore.svelte.ts:21-22` without its directory. The file is `src/ts/connections/keyVaultStore.svelte.ts`. The claim holds: `VaultPlatform = 'vault' | 'android-legacy' | 'none'`, with "`none`: everything else", so desktop has no vault and stores a plain `key`. Also, `keyAccess.ts:37` reads "Android with a vault only".
- Q4 (plan2.md:55) reads "so desktop keeps the Worker" as if it were decided. Add "(recommended; C-OQ-c)", since narrowing "Tauri" to Android is an MC-091 amendment for the maintainer.
- Expected files (plan2.md:134) names `Agents/stages/1651/DESIGN.md or equivalent`; the brief says the plan becomes `Agents/stages/1651/PLAN.md`. Align them.

### F8. EDITORIAL. The A1 fixed-region design claims "stays refused for the rest of the call" without a latch.

- Today the refusal is sticky because wasm linear memory never shrinks and `growthRefusal` refuses every growing request once `align64k(max(linearNow + block + 1 MiB, 1.2 x linearNow)) > bound` (`src/ts/process/mcp/script/scriptSandbox.ts:112-121`, re-read). That holds even when dlmalloc has free space. A fixed native region refuses only when a block does not fit, so after Lua frees memory a later request can succeed. The plan's "stays refused for the rest of the call. That is the shape today" (plan2.md:47) is true only if the native allocator latches a high-water refusal.
- Either state the latch as a design requirement (with RT3b checking it), or list it under the declared near-bound divergences and C-OQ-b. This is conditional design for a parked ticket, so it does not block.

### F9. EDITORIAL. X1 and the Fold 7 observation rule.

- live-checks.md:35 and MC-510 limit the Fold 7 to observation and "the maintainer answers yes/no" (`Agents/Maintainer-Context.md:14566`). X1 has the maintainer read and relay a copyable diagnostic record. That goes beyond yes/no (although it carries no content). OQ-3 should say that choosing (a) also approves relaying the record's text. OQ-4(a) depends on OQ-3(a); say that it falls away if OQ-3 is (c).

## Required-question coverage (issue #1651 and brief)

| Question | Answered | Sourced numbers | Notes |
|---|---|---|---|
| Process model, Android against desktop | yes (Q1) | n/a | A5, A1, A2, A3, D1/D2; A5 facts INHERITED FROM ADVISOR and not refetched; spike G0 comes first |
| IPC cost per call | yes (Q2) | yes (11-28 findings:15) | cold start UNMEASURED, flagged as dominant; source label F7 |
| Memory and kill enforcement from outside | yes (Q3), conditional | yes | F8 latch |
| No key or consent reach | yes (Q4) | n/a | verified: isolatedProcess absent today; desktop has no vault |
| Consent and audit unchanged | yes (Q5) | n/a | order verified (below) |
| Second-build burden | yes (Q6) | n/a | conditional on route |
| Web and Node keep the Worker | yes (Q7, I-N5) | n/a | binding constraint kept; C-OQ-a caveats stated |
| Gain measurable on Note 9 (D1-D5, D9) | yes (Q8) | yes (handoff:47-53) | F5 unit mix |
| Go/no-go with deciding numbers | yes (Q9) | yes | F1 trigger defect; F4 |
| Staged tickets if go | yes (Q10) | n/a | G2 lands dark, G3 a separate decision |
| Extra measurements only as proposed tickets | yes (Q11) | n/a | F6 M4 on a closed issue |

Count: 11 of 11 answered; 1 defective (Q9 trigger, F1).

## Advisor flag dispositions

- F1-F16 all ACCEPTED or NOTED. I checked each against the plan text. They are sound, with three gaps: F2's correction is right but over-strong (F3 here); F13 lacks the corpus Worker-arm disposition (F6 here); the cheaper-lever-1 fields were dropped (F1 here).
- The F11 premise "`unbindAll` redundant" is verified: `runRendererLoss` always ends in `fx.exitProcess()` inside `finally` (RendererLoss.kt:143-145), and `exitProcess = Process.killProcess(Process.myPid())` (MainActivity.kt:435). The renderer-loss client is installed only from API 26 (MainActivity.kt:374-376). The legacy bridge path calls `addSeparateHostObjects` (MainActivity.kt:348-368).

## Product decisions

- None made silently that change behaviour. PARK, X1, the Fold 7 build, cheaper levers, desktop scope, fallback, the second bound and the heap count all go to OQ-1 to OQ-5 or C-OQ-a to C-OQ-d, each with the recommended option first. Closing or parking by hand is marked as asked (AC0b, MC-2744). Q4's "desktop keeps the Worker" wording is F7.
- The open questions are well-formed. OQ-4(a) depends on OQ-3 (F9).

## Containment check (conditional design against the Worker)

- Time: the JS timer still decides `time-cap`; there is one `terminate()` per call (I-N4, RT7). Kill: A1 unbinds plus a child self-exit watchdog at timeMs + grace; A5 calls sandbox `close()`. The Worker's own run-on after a kill (about 0.4-0.55 core for about 3 s, handoff:48) is comparable to AC2's grace. Not weaker.
- Memory: the renderer contribution falls (Q8). The 32 MiB catchable refusal is kept; the 128 MiB bound stays a catchable refusal under the fixed region (F8 latch). An OS or RSS death maps to `unavailable` with a prompt binder-death notice (RT9). Not weaker.
- Keys and consent: only the five `run` fields cross (I-N3). The approval lookup and the synchronous re-check stay page-side before `host.run` (scriptTool.ts:135-154, verified: `scriptHash` then `lookupScriptApproval` at :141, `unchanged()` at :145 with no await before `run` at :154). A1 requires `isolatedProcess` and `exported=false` (RT5/MU6). Not weaker. Desktop native is declined without OS sandboxes.
- Fallback: the C-OQ-a(b) caveat (isolation lost under pressure) is stated; I-N5 is conditional. The Worker remains the floor.

## Premises spot-checked (reasoning from source unless marked as a command)

| Premise | Result | Source |
|---|---|---|
| Stage A numbers: D1 ~200 ms; D2 ~10.00 s; D4 +86.6 MiB; D5 +84.4-98.1 MiB against a 136.1 MiB bound; D9 10.9 s; corpus 57.6 MiB; staircase 119.6 MiB; "Nothing calls the host yet" | CONFIRMED | `Agents/stages/1447/STAGE_A_HANDOFF.md:5,40,47-53` |
| 1583 crash data: 2.07 GB RSS with no crash, `jsHeapSizeLimit` 1459 MB, `deviceMemory` 4; the 1.65 GB PSS fast death | CONFIRMED | `Agents/Findings-2026-12-09-1583-plugin-offload.md:70,72` |
| Raw loss record: `didCrash=true`, code 5, heap limit 1.53 GB, plateau 09:16:28 to 09:16:51 (about 23 s) | CONFIRMED (interpretation F3) | `Agents/Findings-2026-12-08-dev-p1c-raw.md:209,211,220-225` |
| Desktop keys plain (no vault) | CONFIRMED | `src/ts/connections/keyVaultStore.svelte.ts:21-22`, `src/ts/connections/keyAccess.ts:37` |
| Consent order in scriptTool.ts | CONFIRMED | `src/ts/process/mcp/scriptTool.ts:135-154`; creation point :27-29 |
| Manifest: one `<service>` (:108), no `isolatedProcess` or `android:process`; minSdk 24, targetSdk 36; release `isMinifyEnabled = true` | CONFIRMED | Grep of `src-tauri/gen/android/app` *.xml, *.kts: `build.gradle.kts:43,44,84`, `AndroidManifest.xml:108` |
| RendererLoss always exits; RELAUNCH or EXIT rule | CONFIRMED | `RendererLoss.kt:62-79,112-146` |
| CHORE-667 = `8aa854112` (2026-11-09); not an ancestor of `a3b5d706e` | CONFIRMED (command) | `git log -1 8aa854112`; `git merge-base --is-ancestor 8aa854112 a3b5d706e` exit 1 |
| Last recorded Fold 7 build `a3b5d706e` | CONFIRMED as the last recorded one; the current build is UNKNOWN | `Agents/Maintainer-Context.md:28430` (MC-1697); Grep of other `Agents/` files found no later record |
| Fold 7 observation only; Tab S9 asked | CONFIRMED | `docs/workflow/live-checks.md:34-35` |
| `growthRefusal` rule; R1 rung arithmetic (64 MiB refuses at 57.6; 72 gives max 68.8; 96 gives max 82.6) | CONFIRMED (arithmetic re-derived) | `scriptSandbox.ts:112-121` |
| `SCRIPT_CAPS` and the sticky linear refusal in the contract text | CONFIRMED | `scriptHost.ts:14-17,31-36` |
| Trigger-Lua factory | CONFIRMED | `scriptings.ts:33,257,1502-1541` |
| #1619 R-5 and native rows | CONFIRMED (R-5 is a risk bullet; F6) | `Agents/stages/1619/PLAN.md:81,85,163` |
| Issue states | #1447 CLOSED, #1619 OPEN, #1651 OPEN (command) | `gh issue view --repo yor42/RisuTanium` |

Not re-checked: the AndroidX JavaScriptSandbox reference facts (no external fetch; the advisor marks them VERIFIED against the public pages, and G0 must re-confirm them), the Binder size and the Android 12+ child limits (RECALLED-platform in the plan), the sizing's CI and build facts.

## Proposed tickets: runnable under live-checks.md?

- M0: Note 9 MEASURE build, synthetic data, renderer-killing allocation. Allowed on the Note 9 playground profile, with `dumpsys meminfo` at marks and a guard dry run (handoff:58 shows earlier refusals). Runnable.
- R1 corpus check: PC only. Runnable.
- X1: an application feature; Tier 2 sizing of its own; it reaches the Fold 7 only through a maintainer-installed release build. Runnable subject to F9 wording.
- G0 (only on reopen): scratch spike, emulator for API 24-28. Runnable.
- Nothing touches the Fold 7 or the Tab S9.

## Simpler path (advisory, MC-777)

- The complexity comes from the subsystem's structure: a second process boundary plus a second engine. PARK is already the simplest path, and the plan's A5-first order is the bounded simpler mechanism if the ticket reopens (one engine, platform isolation, no JNI ABI). Beyond that, none found.

## Open items

- F1 must be fixed before AC0 can pass. F2 to F9 are wording fixes in the same revision.
- A fresh reviewer can verify the remediation by reading R-a, X1's field list and the M0 sentence. No source re-check is needed beyond F1's cited lines.

## Evidence and artifacts

- Commands: `Get-FileHash` (plan hash); `git rev-parse HEAD` in the worktree (b97b1948a369aaa35b13defc1074924ad8cbbca1, clean status); `git log -1 8aa854112`, `git merge-base --is-ancestor 8aa854112 a3b5d706e` (exit 1), `git log -1 a3b5d706e`; `git log --grep=1447 origin/main`; `gh issue view 1447|1619|1651 --repo yor42/RisuTanium` (read only). Grep and Read as cited. No test, device or PC run; no LSP; no secret or Plugin Export read; no repository write.
- Artifacts: this file only.
