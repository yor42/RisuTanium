# Findings 2026-12-09: S1 device row for T1, T2 and T3 of #1619 (#1625, #1626, #1627)

Raw files: `%TEMP%\risu-1619s1\` (`run\` phone 2: `A-result.md`, `B-result.md`, `D-result.md`, `warm-1..5.json`, `warm2-1..5.json`, `cold-1..5.json` and `.logcat.txt`; `p1\run\` phone 1: `C-result.md`, `E-result.md`, `en-cold-*`, `ko-cold-*`, `ko-poll-1..3.txt`, `chat-open-*.cpuprofile`, `chat-reload-*.cpuprofile`, screenshots; `build\result.json`; `an.mjs`, `p1\prof.mjs`). Ranges are min-max. Perf bars are soft (MC-7895). Confidence: MEASURED = read from the raw files of this run; INFERENCE = reasoned, not measured.

## Conditions

- Code: origin/main `eaa0d42a1` (merges of #1627, #1626, #1625 in that order, on top of `2bb44e36f`). MEASUREMENT build (`VITE_RISU_MEASURE=1`, release kind, re-signed with the test key; not for the release key). Unsigned APK SHA-256 `C594E9FB2143546DB3B96FAAC11B28389152D2C972BE081F985CA9CA19BC793B`; device base.apk (signed) `001b713b...302ce` on both phones. Built from a detached worktree with only the gitignored generated Android files copied in; build-apk.ps1 verdict pass, head eaa0d42a1, not dirty.
- Hardware: Samsung Galaxy Note 9 SM-N960N, Android 10, WebView 156.0.8078.47. **Phone 2** (`...013f7ece`, the 965-character `home-1000-shelf` library of T0a/T0b) for every boot cell; **phone 1** (`...f3cde9193f7ece`) for the Korean boot and the long-chat profiles, with a different, smaller profile (below). Battery 30.5-30.9 C on phone 2 during the cells, 29.9-31.1 C on phone 1. Wi-Fi off, read back by `net-status` at start and end of every run. Both leases released clean.
- Method: same scripts and anchors as T0a/T0b (MC-9770). Cold = `START u0` line of the launch intent (logcat epoch) to the `loadedStore-set` mark converted by `performance.timeOrigin`; warm = `location.reload()` in the live process, `timeOrigin` to the mark. Cold n=5, warm n=10 (two batches of 5 in one session), no atrace. T0b's warm figure excludes the old document's unload, as here.
- Baselines: T0a (Findings-2026-12-08-1619-boot-breakdown.md; main 136dc2554 plus marks; marks are ms from document start) and T0b (Findings-2026-12-09-1619-cold-gap.md; same build and phone 2). Both baselines come from a build 14+ commits older than `2bb44e36f`; nothing between them touches `store2` or `src-tauri` (T0b section "Conditions"), but other Home code did change. The per-ticket split below is therefore by build bytes only, not by device time: one APK of current main was measured, not one per ticket.

## 1. Eager bytes (MEASURED, from `dist\index.html`: modulepreload chunks plus the entry chunk)

Three `vite build`s with `VITE_RISU_MEASURE=1` on a fresh detached worktree each (the base, the base plus T3 and T2, and current main, which is the APK's `dist`).

| state | preload chunks | preload raw | preload gzip | entry raw | entry gzip | eager raw total | eager gzip total |
|---|---|---|---|---|---|---|---|
| base `2bb44e36f` (before T1-T3) | 233 | 8,310,365 | 2,569,068 | 2,333,874 | 628,611 | 10,644,239 | 3,197,679 |
| T3 + T2 `9981b40fe` | 263 | 8,863,605 | 2,699,751 | 1,242,749 | 368,941 | 10,106,354 | 3,068,692 |
| all three `eaa0d42a1` | 264 | 5,435,854 | 1,722,157 | 1,243,401 | 369,021 | 6,679,255 | 2,091,178 |

- T3 touches `nearViewport.svelte.ts` only; it has no byte effect and no row of its own.
- **T1 (#1625): improved.** The `lang` chunk falls from 3,866,621 to 437,565 bytes (-88.7%); eager total -3,427,099 raw (-33.9%) and -977,514 gzip (-31.9%) against the state without T1. On the device the saved language's table is a separate chunk (`ko-D0cvXd_y.js` etc.; seven locale chunks exist in the build).
- **T2 (#1626): improved, smaller than the plan's hope.** The entry chunk falls by 1,091,125 raw, but 553,240 of it reappears as preloaded chunks (263 preload chunks against 233): net -537,885 raw (-5.1%) and -128,987 gzip (-4.0%). `settingsOrigin-*.js` (417,978 bytes) is still in `index.html` modulepreload and is imported by name from the entry chunk; the Settings UI is lazy, but this shared chunk named after its first module stays eager (INFERENCE: Rollup placed shared code into it; not inspected). `RealmPopUp-*.js` and `SettingRenderer-*.js` also appear in the boot's loaded chunks. A candidate follow-up: check which statically imported symbols keep these chunks eager (MC-9726 accepted the first-open load, so the payoff of the lazy surfaces depends on this).
- Total, base to current: -3,964,984 raw (-37.3%), -1,106,501 gzip (-34.6%). For the T0a build (non-MEASURE `vite build` of 136dc2554: 8,241,672 preload plus 2,321,197 entry raw) the same two numbers are 10,562,869 and 6,679,255, so the reduction against T0a is 3.88 MB raw; the marks add a few KB and that build is older, so the base build above is the cleaner comparison.
- Build-graph counts: 233 -> 264 preload chunks (more, smaller chunks).

## 2. Boot time on phone 2 (MEASURED; ms)

| quantity | T0a (marks, n=5) | T0b (n=5) | now |
|---|---|---|---|
| warm module graph (document start to `main-body-start`) | 1114 | 1022 (936-1034) | **918** (807-955), n=10 |
| cold module graph | 1160 | 1173 (1154-1335) | **1023** (992-1134), n=5 |
| warm `loadedStore-set`, `timeOrigin` to mark | 1990 | 1867 (1825-1924) | **1908** (1643-2076), n=10; batch 1 1940, batch 2 1876 |
| cold `loadedStore-set`, `timeOrigin` to mark | 2097 | 2103 (2068-2295) | **2032** (1951-2112) |
| **cold, intent to mark (device clock)** | - | 2579 (2517-2856) | **2453** (2365-2546) |
| document start after the intent (cold) | - | 462 (449-561) | 418 (414-457) |
| cold minus warm | - | about 710 | about 545 |
| warm FCP / cold FCP | 744 / 628 | 664 / 644 | 680 / 644 |
| `am start -W` TotalTime (cold) | 217 (204-226) | 230-292 | 206 (202-220) |


Per-phase medians now (warm n=10 / cold n=5), with the T0b value where it has one:

| phase | warm now | warm T0b | cold now | cold T0b |
|---|---|---|---|---|
| `main-body-start` to `store2-boot-start` | 125 | 115 | 137 | 136 |
| store2 boot (`store2-boot-start` to `-end`) | 538 | 452 | 417 | 446 |
| `store2-boot-end` to `checkNewFormat-start` | 55 | 56 | 176 | 122 |
| `checkNewFormat` | 144 | 222 (with the wait to the mark) | 159 | 226 (same) |
| `checkNewFormat-end` to `loadedStore-set` | 71 | | 107 | |

Readings:
- **The module graph is the one phase the tickets target, and it improved**: warm -104 ms against T0b (-196 against T0a), cold -150 ms against T0b. This matches the INFERENCE of T0b that fewer eager bytes help the cold start at least as much as the warm one.
- **Warm `loadedStore-set` held** (1908 against 1867; the within-session spread is 1643-2076, and the two batches give 1940 and 1876), because the store2 boot phase read longer on this session's warm cells (538 against 452, session open about 305 against 221 in T0a's phone-2 run). Nothing in T1, T2 or T3 touches `store2` or the boot order; this is named as an **unexplained warm slowdown of about 85 ms in the store2 phase, candidate follow-up if it repeats**, not attributed to a ticket. The cold store2 phase (417) did not show it.
- **Cold improved on the device clock**: intent to mark 2453 against 2579 (-126 ms, -4.9%); in-document 2032 against 2103 (-71 ms). The cold-warm gap shrank from about 710 to about 545 ms.
- FCP held (cold 644, warm 680 against 664). The cold span `store2-boot-end` to `checkNewFormat-start` is 176 against T0b's 122: it is unattributed (T0b rank 3), not touched here, and within the spread (T0b saw 122 with its own range).
- Gains under about 100 ms are at the edge of what n=5-10 resolves on this phone (plan R-4). The module-graph gain (104-150 ms, consistent in warm and cold, matching the byte reduction) is above that; the loadedStore-set improvements are not individually significant.

## 3. Korean boot and the saved-language table (T1 A3; MEASURED on phone 1)

Phone 1 holds the synthetic `small` fixture with the long chat (53 characters in the manifest, Home shows 51; not investigated), imported by the onboarding restore (about 20 s).
- `en-cold-1/2`: `lang`=en, no other locale chunk requested by name.
- `ko-cold-1..3` (language set to 한국어 in Settings, then cold launches) and the tight text poll `ko-poll-1..3` (page text polled from attach; the poll interval was not recorded, only state changes are logged): in every run the body went (in runs 1 and 3 from the empty shell, in run 2 from the first logged row) to a 33-character boot text with `<html lang>`=en, to a 48-52 character text with `lang`=ko (Korean boot text), to the full Korean Home (663 characters, "캐릭터 (51)", "이야기 이어가기") at page time 1858/1948/2164, after `loadedStore-set` (1523/1616/1829). **English Home text ("Continue your story", "Characters (") never appeared in any run** (`en=False` on every line). Screenshots `ko-cold-N-b.png`: Home fully Korean (viewed by the runner for run 1); `-a.png` (taken 1.1 s after launch, right after the devtools forward) is the dark boot background, no Home yet in run 1 (runs 2 and 3 only by file size).
- Not shown: a `ko-*.js` resource entry. The page's Resource Timing buffer holds 250 entries by default and every boot on this build reads exactly 237 JS entries (cold and warm, both phones, both languages, whatever the saved language), which is a count independent of the language and of the loaded table: the signature of a cap (the non-JS entries are not in the raw files, so the 250 total itself is not shown). The 237 here is therefore treated as a floor, not a request count. T0a's 236 may be capped the same way (233 preload chunks plus the entry is about the uncapped count there); it must not be compared with 237 (MC-9810). The byte table in section 1 comes from the build instead.
- Verdict: the saved language's text is what Home shows at its first paint; no English flash was seen. The load-order claim (table before `setDatabase`) rests on the unit tests and on this absence of an English Home state, not on a resource-timing line.

## 4. Chat open and reload with the long chat (T3; phone 1, MEASURED)

Chat: the "LTM Bench" character of the `small --ltm-bench short` fixture, two chats of 2000 and 5000 messages by the manifest order (the app shows no counts; Chat 2 is assumed to be the 5000-message chat). CPU profiles through `cdp-session.mjs profile` (sampling 1 ms): two chat opens from Home and four reloads with the chat open (the app returns to the chat after every reload; the profiler survived the reload each time).

| profile | window | busy (non-idle) | GC | `getComputedStyle` (self = inclusive) |
|---|---|---|---|---|
| chat open 1 | 21.0 s | 3230 ms | 751 | 0.0 ms |
| chat open 2 | 20.4 s | 1865 ms | 129 | 1.2 ms (0.07% of busy) |
| chat reload 1-4 | 18.4-18.5 s | 5830 / 5885 / 5915 / 6186 ms | 528-627 | 0.0 ms in all four |

- **T3 measured at a negligible share; no baseline, no improvement or no-regression claim.** `getComputedStyle` costs 0-1.2 ms in a profile of 1.9-6.2 s of busy time on a 5000-message chat. The anchor is the 1.1 s of one 4x PC profile of a chat reload (bottleneck-hunt F9, a different, longer fixture, different hardware, 4x throttle): the phone number is far below it, but **no pre-T3 APK was measured, so "improved" cannot be claimed, only that the post-fix share is negligible**. A pre-T3 APK (about 25 min build plus the same rows) would settle it if wanted. INFERENCE: how many rows call the walk on this fixture is not shown (the chat may window its rows); minified function names were not mapped, so the profile carries no `findScrollRoot` entry by name.
- The reload profile's busy time (5.8-6.2 s per reload, of which GC 0.5-0.6 s and the `transformers.web` module 0.9-1.05 s of main-thread self time in the top functions) is where the chat reload goes, not style reads: a candidate for a later attribution (not opened here).
- No time-to-first-message mark exists in the app, so the screenshots only show that the chat is open at its bottom; this row says nothing about visible latency.

## 5. Statement per ticket (hardware: Note 9 SM-N960N, Android 10, WebView 156, phone 2 for time, phone 1 for chat and Korean)

| ticket | number | verdict |
|---|---|---|
| T1 #1625 lazy locales | eager raw -3.43 MB (-34%), `lang` chunk -88.7%; Korean Home first paint correct | **improved** (bytes); its share of the module-graph gain (-104 ms warm, -150 ms cold against T0b) is not separated from T2's |
| T2 #1626 lazy App surfaces | eager raw -0.54 MB (-5%), entry -1.09 MB with +0.55 MB moving into preloaded chunks; `settingsOrigin` 418 KB still eager | **improved slightly**; far smaller than the entry-chunk drop suggests; follow-up candidate |
| T3 #1627 scroll-root cache | `getComputedStyle` 0-1.2 ms of 1.9-6.2 s busy in chat open and reload profiles | **measured at a negligible share (INFERENCE only for the cause: the profile shows the function name, not forced style recalculation under callers or `(program)`, and no `findScrollRoot` frame); no baseline, so no improvement and no regression claim** |
| all three, boot | module graph -104 ms warm / -150 ms cold; cold intent-to-mark -126 ms; warm `loadedStore-set` 1908 against 1867 (held, within spread) | cold **improved**, warm **held**; store2 phase +85 ms warm unexplained (candidate follow-up) |

No regression was found in a phase the tickets touch. The one worse number (warm store2 boot) is in untouched code and is reported as unexplained.

## Limits

- One build of current main, not per ticket; baselines T0a/T0b are on older builds and one library; phone 2 for time, a second phone and a different profile for chat and Korean; n=5 cold, n=10 warm in one session; battery 30.5-31.1 C; no cooling waits needed.
- The chat is the manifest's 5000-message chat by order, not verified in the app. The Home character count (51 against 53) was not investigated.
- No forced-English-fallback row, no Settings first-open row, no home-bench run value (not asked).


## Device rows owed (not run here)

The APK of this run was built from `eaa0d42a1` before lane A's note arrived, so these two rows are owed to their own sessions or a later batch:
- T7 #1631 (tokenizer worker, merged as PR #1647, after the measured build): on a real WebView, the worker and the tiktoken wasm start, a send gives the same token counts, heap after a send and after 5 minutes idle.
- T4 #1628 (Argon2id worker, PR #1649, not merged): Note 9 gap probe, 128 MiB t=3 password export and restore n=3, wall time, PSS before, peak and 5 s after, with the real Worker and with the fallback; needs a separate build of branch `claude/1628-t4`.
