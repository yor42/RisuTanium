# Device batch P1b raw results, 2026-12-08

Raw per-run result files written by the device runners (verbatim, only paths under %TEMP% unchanged). Superseded runs `persona` and `r274`/`r274b` are included where they carry a recorded cause. Batch figures: [Findings-2026-12-08-dev-p1b.md](Findings-2026-12-08-dev-p1b.md).

## #1574 persona run 1 (SUPERSEDED, invalid fixture) (`persona`)

    STATUS: FAIL (row observation; see Findings). Run folder: C:\Users\yor42\AppData\Local\Temp\risu-b715\p1b\run\persona\
    
    ## Summary
    Fixture p1b-persona-noid.bin (sha256 0044A727...22C7, 321,708 B, verified by fixture-push on the device) imported via the Welcome > "Restore a backup" UI route with `pick --name`. App booted, no error dialog (two info dialogs: "No saved data" before import, "To keep memory use low ... archive" after import; both dismissed with OK). Persona page listed three tiles; the editor showed P1B Beta. BUT the first switch through the persona tiles overwrote the "P1B Alpha" entry with P1B Beta's data; Alpha is gone and the loss survived two cold boots. The brief's "switch to Alpha" step could therefore not be done as written.
    
    ## Findings (observations)
    1. After import, no id: Home header button text "Persona: P1B Beta" (s07/s08). Settings > Persona (reached from the header persona button) tiles aria-label P1B Alpha, P1B Beta, P1B Gamma; editor Name field = "P1B Beta", note "note beta", description "beta prompt". aria-pressed (highlighted tile) was on tile 0 (P1B Alpha) while the editor showed Beta (s08, DOM read). Selected-persona header = Beta, highlighted tile = Alpha: mismatch.
    2. First tap on tile "P1B Alpha" (s11): tile 0's label became "P1B Beta", tile 0 pressed, editor name "P1B Beta", note "note beta". Tile 1 stayed "P1B Beta", tile 2 "P1B Gamma". Tap on Gamma (s12): editor "P1B Gamma", note gamma. Tap tile 1 (s13): Beta; tile 0 (s14): editor "P1B Beta" (not Alpha). No error dialog appeared at any step.
    3. Tap tile 1, then force-stop with the page open, cold launch (pid 29054): Home header "Persona: P1B Beta"; persona page (s17) tiles = Beta, Beta, Gamma; pressed = tile 1; editor Beta. Three entries remain, but "P1B Alpha" no longer exists and Beta appears twice.
    4. Tile 0 then tile 1 again, force-stop, cold launch (pid 29454): same, tiles Beta, Beta, Gamma, tile 1 pressed, editor "P1B Beta", note beta (s19). Selection of Beta sticks.
    5. Home screen shows "Characters (5)" with 5 character cards (fixture brief says 6 chat-scene characters); not investigated.
    
    ## Per-expectation
    - Boots, no error dialog: observed yes. Three personas listed after import: yes (labels Alpha, Beta, Gamma). Selected persona P1B Beta (header/editor): yes. Active/checked tile: tile 0 (Alpha) highlighted, not Beta: differs from expectation.
    - Cold boot keeps three personas, none duplicated or lost: NOT met (Alpha replaced by a second Beta after the first tile interaction; note this happened after a UI tap, not on boot alone; I did not cold-boot before touching a tile, so whether boot alone is clean is not tested).
    - Switch Alpha then Beta, no error, sticks after force-stop: no error, Beta sticks, but Alpha was not selectable (overwritten).
    - Interpretation (not verified in source): tile-0 tap copies the editor's current persona (Beta) into index 0, plausibly because ids are undefined and id comparison matches the first entry. No code was read.
    
    ## Commands (all via adbg, log: ...\persona\adb-commands.log; helpers g.ps1, h.ps1, cdp.mjs in the run folder; CDP use = Runtime.evaluate reads plus tagging DOM elements with ids p1b-*, and scrollIntoView; no state writes)
    - lease-renew (several times) ok. `ADB reverse --list` empty, `ADB forward --list` empty (exit 0 each). net-status start: wifi_enabled=off associated=no validated=no.
    - `shell pm clear io.github.yor42.risutanium` -> Success. fixture-push.ps1 (pass). `shell am start -n io.github.yor42.risutanium/.MainActivity`, pid 27044. `forward --no-rebind tcp:6272 localabstract:webview_devtools_remote_27044`. `offset --x 0 --y 64`.
    - Taps via locate-css + tap: OK dialog, English radio, "Restore a backup" (#p1b-restore), YES, YES (second confirm); `shell dumpsys activity activities` showed documentsui PickActivity; `pick --name p1b-persona-noid.bin` -> `match bounds=[189,552][633,619]` exit 0; tap exit 0. Import completed within 12 s.
    - Failed locates (exit 6, no input sent, tap then exit 99): `button[aria-label^="Persona:"]` 0 matches; `#p1b-menu0` outside viewport; `#p1b-c` 0 matches (syntax error in my tagging expression). No guard exit 89/97/98 and no PICK-LOCK.
    - Two force-stops (`shell am force-stop`), relaunches (pids 29054, 29454), forward re-made each time.
    - Screenshots (viewed): s01 s02 s03 s04 s06 s07 s08 s11 s12 s16 s19 in the run folder; s05, s09, s10, s13, s14, s15, s17, s18 also saved (s05, s09 viewed; s10, s13-s15, s17, s18 backed by DOM reads in the output above, not viewed).
    - Cleanup: fixture-push -Remove -> removed /sdcard/Download/p1b-persona-noid.bin (pass). `forward --remove tcp:6272` exit 0. No reverse was ever created. `reverse --list` empty, `forward --list` empty. net-status end: wifi_enabled=off associated=no validated=no. No host processes spawned.
    - Profile left: the imported fixture profile (Beta, Beta, Gamma personas, 5 C664 characters), app installed, on the Persona page. Lease not released.

## #1574 persona run 2 (counted) (`persona2`)

    STATUS: PASS (all 5 steps). Run folder: C:\Users\yor42\AppData\Local\Temp\risu-b715\p1b\run\persona2\ (replaces invalid-fixture run `persona`)
    
    ## Summary
    Fixture p1b-persona-noid.bin (sha256 92EC58C0...5984, verified on device by fixture-push) imported via Welcome > "Restore a backup" > YES > YES > guard `pick --name p1b-persona-noid.bin` (match bounds=[189,552][633,619], exit 0). No error dialog; only the expected info dialogs ("No saved data" before import, "To keep memory use low..." after; both dismissed with OK). Selected persona P1B Beta persisted across import, two cold boots and a tile switch round trip; Alpha, Beta, Gamma all stayed distinct.
    
    ## Per-step (observation)
    1. After import reload, before touching any persona tile: Home header button text "Persona: P1B Beta Used for chats without one..." (DOM read), screenshot s07 viewed (header persona icon, Home visible, Characters (5)). PASS.
    2. force-stop + cold launch (pid 30790): header text "Persona: P1B Beta Used for chats without one Manage in Setti..."; s08 viewed. PASS.
    3. Header persona button > Persona page (s09 viewed): tiles aria-label P1B Alpha (pressed=false), P1B Beta (pressed=true), P1B Gamma (false); highlighted tile in screenshot is the middle one; editor Name "P1B Beta", Note "note beta", Description "beta prompt". PASS.
    4. Tap tile "P1B Alpha" (s10 viewed): Alpha pressed=true, editor "P1B Alpha" / "note alpha" / "alpha prompt". Tap tile "P1B Beta" (s11 viewed): Beta pressed=true, editor "P1B Beta" / "note beta". Labels after both taps still Alpha, Beta, Gamma. No dialogs. PASS.
    5. force-stop + cold launch (pid 31168): header "Persona: P1B Beta Used for chats without..." (s12 saved, DOM read); Persona page (s13 viewed): labels Alpha, Beta, Gamma, Beta pressed, editor "P1B Beta"/"note beta". PASS.
    
    ## Other observation
    Home shows "Characters (5)" (same as earlier run; not investigated).
    
    ## Commands (all through adbg; log: ...\persona2\adb-commands.log; helpers g.ps1, h.ps1, cdp.mjs copied from the persona folder with the run path changed)
    - lease-renew before each step: ok. net-status start: wifi_enabled=off associated=no validated=no. `reverse --list` empty, `forward --list` empty (exit 0). Guard exits seen: all 0; no 89/92/93/97/98, no PICK-LOCK.
    - `shell pm clear io.github.yor42.risutanium` Success. fixture-push.ps1 (-OutDir persona2\fp) pass. `shell am start -n io.github.yor42.risutanium/.MainActivity` pid 30045; `forward --no-rebind tcp:6272 localabstract:webview_devtools_remote_30045`; `offset --x 0 --y 64`.
    - Taps via locate-css + tap: OK dialog, English label, #p1b-restore (tagged by me via a CDP DOM id, scrollIntoView), YES, YES, picker file via pick, OK dialog, #p1b-pbtn (header persona button), aria-label tiles Alpha/Beta. CDP use = Runtime.evaluate reads plus setting DOM ids p1b-* and scrollIntoView; no state writes.
    - Two force-stops + cold launches (pids 30790, 31168), forward removed/remade each time.
    - Screenshots viewed: s01 s02 s03 s04 s05 s06 s07 s08 s09 s10 s11 s13; s12 saved, backed by DOM read.
    - Cleanup: fixture-push -Remove removed /sdcard/Download/p1b-persona-noid.bin (pass); `forward --remove tcp:6272`; `reverse --list` empty, `forward --list` empty; net-status end: wifi_enabled=off associated=no validated=no. No reverse created, no host processes spawned.
    - Profile left: imported fixture profile (personas Alpha, Beta (selected), Gamma; 5 C664 characters); app installed, on the Persona page (pid 31168). Lease not released.

## R1 boot 2 (`r1`)

    STATUS: PASS (R1 boots 0, 1, 2 consistent; 25 h leg NOT RUN by design)
    
    ## Summary
    Fresh pm clear, assets20k.bin imported via Welcome "Restore a backup" (touch + MEDIA_SCANNER_SCAN_FILE, content query row _id=3555 before picker; `pick --name assets20k.bin` match [189,552][482,619]; 'memory' second confirm shown, s04 viewed, YES). Home "Characters (20)" after import (s05 viewed). Boots 0/1/2 each: force-stop, `am start`, `__risuSweepDryRun.run()` at T+60/120/180 s. All 9 reads identical in content: status done, assets.count 20026 (listed 20026), limit 50000, auto true, limitReason within-limit, candidates.count 0, ageRecord state ok, at 1796716293577, items 0, stillCandidates 0, Home "Characters (20)". ageRecord.at unchanged across boots.
    
    ## Observations (raw)
    Start: lease ok; net-status wifi_enabled=off associated=no validated=no; reverse --list empty; forward --list only foreign 2ac80128013f7ece tcp:6311 (untouched); `pm clear` Success. fixture-push verdict=pass.
    Import: native route; Home Characters (20) by ~25 s after final YES. After import, one probe `run()` returned ageRecord state absent (before any boot; not a counted read).
    Launch/reads (host launch time, pid; ageMs = ageRecord.ageMs reported by the app; phone `date +%s`):
    | Boot | launch | pid | T+60 phone / ageMs | T+120 | T+180 |
    |---|---|---|---|---|---|
    | 0 | 16:53:56 | 4242 | 1796716509 / 212343 | 1796716569 / 272383 | 1796716628 / 331537 |
    | 1 | 16:57:12 | 5042 | 1796716704 / 408567 | 1796716764 / 467788 | 1796716824 / 527599 |
    | 2 | 17:00:21 | 5584 | 1796716894 / 597834 | 1796716955 / 657955 | 1796717014 / 717682 |
    Raw lines: boot0.txt, boot1.txt, boot2.txt. Home text "Characters (20)" at every read.
    PSS (meminfo-snapshot.ps1 -GuardLog, after T+180): boot 0 app 205602 KiB (java 27404, native 32832, graphics 61474), sandbox 186237 KiB; boot 2 app 201477 KiB (java 27364, native 28340, graphics 61784), sandbox 183656 KiB. Battery temp 31.8 C (318) at boot 0 end, 31.4 C (314) at boot 2 end, level 100. s06 (viewed) shows Home Characters (20) with thumbnails at the end.
    
    ## Deviations
    - First boot-0 attempt: my script overwrote its own `$R` variable (PowerShell case-insensitive `$r`), so only the T+60 read succeeded and T+120/180 failed on node path errors; kept as boot0-superseded.txt (its T+60: same numbers, ageRecord.at 1796716293577, ageMs 23796). Boot 0 was then redone completely (launch 16:53:56) and is the counted boot 0. Because boot 0 was a relaunch of the same imported profile, ageMs in the counted boot 0 starts at 212 s.
    - Quiet-trigger and orphan scenarios not observed (not required). 25 h leg NOT RUN.
    
    ## Cleanup
    fixture-push -Remove assets20k.bin: pass. forward tcp:6272 removed; reverse --list empty; forward --list only foreign 2ac8 tcp:6311; end net-status wifi_enabled=off associated=no validated=no. No host processes spawned beyond short-lived node/pwsh calls (pids.txt not needed). Device left on the imported 20-character profile on Home. Lease renewed, not released.
    
    ## Files
    adb-commands.log, boot0.txt, boot1.txt, boot2.txt, boot0-superseded.txt, pss-boot0.txt, pss-boot2.txt, s01-s06.png (s01,s03,s04,s05,s06 viewed), g.ps1, h.ps1, boot.ps1, cdp2.mjs.

## R6 second arms (`r6`)

    STATUS: DONE. B2 and A2 both ran (order B2 then A2). No PASS/FAIL (perf bars are soft). Run folder C:\Users\yor42\AppData\Local\Temp\risu-b715\p1b\run\r6\
    
    ## Summary
    Fixture cssheavy.bin imported by Welcome > Restore a backup (pm clear first; touch + MEDIA_SCANNER_SCAN_FILE + MediaStore row _id=3552 before the picker; `pick --name cssheavy.bin` matched, exit 0). Chat CSSHEAVY Card opened (31 message nodes). Both arms were measured with the chat open and the chat sidebar panel (C04 Chat A list) open over it (screens s17, s22, s24; same view in both arms).
    
    | arm | cooling before | start / end / max temp C (battery, dumpsys battery) | app CPU s/min | renderer CPU s/min | running animations (13 samples) | data-card-motion-off | gfxinfo | PSS KiB app / sandbox start -> end |
    |---|---|---|---|---|---|---|---|---|
    | B2 (Reduce card effects ON) | none needed: battery 31.8, CPU zone 35.2 at gate read (both under 34.0/36.0) | 31.8 / 31.6 / 31.8 | 1.39 (5293-4736 ticks over 240 s) | 1.23 (11385-10894) | 0 in all 13 | "" (attribute present on html) | after reset: 1 frame at end (1 janky, 89 ms), static screen | 224,928 / 291,817 -> 221,721 / 277,096 |
    | A2 (OFF) | none needed: battery 31.6, CPU zone 33.1 | 31.6 / 32.6 / 32.6 | 3.98 (7477-5886) | 51.78 (35222-14510) | 96 in all 13 | absent (null) | after reset: 0 frames rendered at end (static read; 67 frames at reset moment) | 222,619 / 645,749 -> 222,711 / 651,502 |
    
    Thermal zones (dumpsys thermalservice, first read of each block): B2 start PA 31.9, CPU 33.8, battery 31.8; B2 end PA 30.7, CPU 31.6, battery 31.7. A2 start PA 30.9, CPU 33.1, battery 31.6; A2 end PA 34.5, CPU 40.0, battery 32.6. usedJSHeapSize 42,100,000 in every sample of both arms (constant). Battery level 100 on USB, so drain cannot be read.
    
    Reproduction notes (observations): B2 reproduces B1 (0 animations; renderer 1.23 vs 0.90 s/min; app 1.39 vs 0.97). A2 reproduces A1 on CPU (renderer 51.78 vs 54.49 s/min; app 3.98 vs 4.03) and on the motion-off attribute, but NOT on the animation count: 96 here vs 2688 in A1. Before the B2 toggle the same chat showed 1536 running animations at first look (s08) and 2688 at A1 time. In A2 the count was 96 from the first read after the toggle (15:53) through the end. Cause not investigated (messages mounted/visibility after the settings round trip is a possibility; unverified).
    
    ## Deviations
    - Thermal protocol: no screen-off cooling was needed or done; both gates (<=34.0 battery, <=36.0 CPU zone) were already met at each arm start. Settle before B2 about 1 min after Back to Chat (animation reads at s21 time); before A2 about 15 s after the setting round trip (anims read 96 and 96). The sampler's own first sample was at +1 s.
    - Window: sampler 13 samples at t=1..241 s each arm; CPU rates use t=1 to t=241 (240 s).
    - gfxinfo: `reset` printed pre-reset stats (B2: 1269 frames, 795 janky, since app start; not an arm figure). End reads: B2 1 frame, A2 0 frames.
    - Sandbox pid 6747 was identified from `dumpsys activity processes` (u0a467i90, the app uid tag), app pid 6684; neither changed during the run.
    - Early taps: the first attempt to tag the language dialog tap and a few locates failed (locate exit 6 'not fully inside' / 'covers centre', exit 99 stale locate); in each case I took a fresh screenshot/locate before the next tap. One earlier `pick` was done when the app was in the background (the DOM read at that time was Welcome); the retry after fresh pick matched. No blind taps.
    - A content query quoting error (first try) re-issued once with embedded quotes (as in r274b).
    - The classic Settings screen was used once to turn on "New Settings screen (preview)" (Accessibility checkbox), then the new screen via Menu > Settings. The classic Accessibility screen was then closed.
    
    ## Restore state
    - Reduce card effects: was found OFF; left OFF (verified checked=false after A2 toggle, s23).
    - New Settings screen (preview): was found OFF; turned off via new screen Input & accessibility > Previews and switches (s26 viewed region; DOM checked=false). The screen stays the new one until Settings is reopened.
    - Chat profile left: cssheavy.bin import (2 characters), app on the Input & accessibility new-settings page, pid 6684. The `pm clear` + import replaced the earlier profile (allowed by the row).
    
    ## Commands (all through adbg; log adb-commands.log; helpers g.ps1 h.ps1 cdp.mjs sampler.mjs in the run folder)
    - Lease-renew before every step: ok throughout. net-status at start wifi_enabled=off associated=no validated=no; at end the same. Start: `reverse --list` empty; `forward --list` only foreign `2ac80128013f7ece tcp:6311` (never touched; a different remote id appeared at the end, still that serial). End: `forward --remove tcp:6272` exit 0; `reverse --list` empty; `forward --list` only the foreign line.
    - `shell pm clear io.github.yor42.risutanium` Success; fixture-push (sha verified on device, verdict=pass); `shell touch`, MEDIA_SCANNER broadcast result=0, content query row; `am start -n io.github.yor42.risutanium/.MainActivity` pid 6684; `forward --no-rebind tcp:6272 localabstract:webview_devtools_remote_6684`; `offset --x 0 --y 64`.
    - UI taps by locate-css + tap (ids tagged by CDP DOM id; CDP use = Runtime.evaluate reads, DOM id tagging, scrollIntoView; settings changed only by taps). `pick --name cssheavy.bin` match bounds=[189,552][461,619] exit 0.
    - Sampler: node sampler.mjs (host pids 69448 first arm job, second arm job also recorded in pids.txt); it uses the guard for `shell dumpsys battery` and `shell cat /proc/<pid>/stat` (own app pid and its sandbox pid) and one CDP Runtime.evaluate per sample. Samples: samples-b2.jsonl (B2), samples.jsonl (A2). Mem snapshots: mem-b2-start/end.txt, mem-a2-start/end.txt (meminfo-snapshot.ps1 -GuardLog). Both sampler jobs exited (done markers present). Note: pid 69448 now belongs to an unrelated `sleep` process (pid reuse); not killed.
    - Cleanup: fixture-push -Remove removed /sdcard/Download/cssheavy.bin (pass). No reverse created. Lease not released.
    - Guard log scan for exit 89/92/93/95/97/98/99 lines: the exit 99 locate/tap refusals above appeared (stale or used locate records); no 89, 92, 93, 95, 97, 98, no PICK-LOCK.
    - Screenshots viewed: s01 s03 s04 s05 s07 s09 s10 s12 s13 s14 s17 s18 s19 s20 s22 s23 s24 s25 (s02 s06 s08 s11 s15 s16 s21 s26 saved, backed by DOM reads).

## R7 part 2 / #205 D1-D7 (`r7a`)

    STATUS: PART 2 (#205 D1-D7) DONE as far as reachable. D1 FAIL, D2 PASS, D3 NOT RUN, D4 FAIL, D5 INCONCLUSIVE, D6 observation recorded, D7 NOT RUN. PART 1 not in this dispatch. Run folder C:\Users\yor42\AppData\Local\Temp\risu-b715\p1b\run\r7a\
    
    ## Summary
    - Setup: pm clear, fixture-push c664-scene.bin (sha D0527EF7...28BC verified on device, verdict=pass), touch + MEDIA_SCANNER_SCAN_FILE + MediaStore row `_id=3553` confirmed before the picker. Welcome (Korean UI) > Restore a backup > 예 > 예 > `pick --name c664-scene.bin` (first pick matched but the tap came 22.7 s later and was refused exit 99 stale; second pick + tap immediately, exit 0). Import ran; the "To keep memory use low" info dialog dismissed with OK. Home showed Characters (6); chat "C664 N600" opened by tagging its span with a CDP DOM id and locate-css + tap. Screens s01..s16 viewed where noted below.
    - Chat state at start: 30 mounted `.chat-message-container` (data-chat-index 570..599), scroller = div `flex-1 min-h-0 ... flex-col-reverse overflow-y-auto default-chat-screen`, scrollTop 0 at newest and NEGATIVE going older, scrollHeight 28000, clientHeight 726 (the brief said 773). localStorage had no `risuChatShell.*` keys (defaults: shell as shipped, low power not set = OFF). New-chat-shell UI was visible (shell back button, composer, "More actions"). Low power ON second pass: NOT RUN (time; no setting touched).
    - Flings: guard `ADB shell input swipe 540 700 540 1900 120` (plain input is allowed on the Note 9 r3 profile; exit 0). Each such fling moved scrollTop about -2400 px (about 20 px/ms peak at the start, decays over ~1.8 s). Slow reader: `input swipe 540 500 540 1400 3000` (finger 300 px/s) moved scrollTop about -340 px per swipe (about 113 px/s); `540 700 540 1000 1000` moved only about -110 px per swipe.
    - Sampler: sampler.mjs, read-only CDP `Runtime.evaluate` every ~32 ms (round trip; host ms relative to sampler t0 in column 0). Row = [host ms, performance.now, scrollTop, scrollHeight, mounted count, oldest mounted data-chat-index, newest, DOM node count]. Raw: d-t1/t2 (older format array), d-t3..d-t6 (.json {t0, rows} plus *-swipes.json with host start/end of each swipe command). analysis script an.ps1.
    - Window grew 30 -> 45 -> 60 -> 75 -> 90 -> 105 mounted (oldest index 570 -> 555 -> 540 -> 525 -> 510 -> 495), scrollHeight 28000 -> 41117 -> 55968 -> 69204 -> 84015 -> 97152. Five older-loads observed (L1 t2, L2 and L3 in t3, L4 in t5, L5 in t6). Old top of a window = -(scrollHeight - 726).
    
    ## Load table (observations; "above top" = distance from the main-thread scrollTop last read before the gap to the old top)
    | load | trigger | last scrollTop before main-thread gap | old top | above top | gap | scrollTop right after |
    |---|---|---|---|---|---|---|
    | L1 (t2, fast flick 8 of 10) | fling | -27118 | -27274 | 156 px | 263 ms (15683 -> 15946) | -27180 then -27274, held at -27274 for 1585 ms until the next swipe (17552) |
    | L2 (t3, swipe 3) | fling | -40245 | -40391 | 146 px | 274 ms | -40301, -40391 (4 ms-class samples later), constant at -40391 for >=1.7 s |
    | L3 (t3, swipe 10) | fling | -55122 | -55242 | 120 px | 298 ms | -55241, held |
    | L4 (t5, slow reader swipe 4) | finger 300 px/s | -68376 | -68478 | 102 px | 350 ms | -68413, then kept moving with the finger -> -69097 (7th swipe) |
    | L5 (t6, very fast 540 300->2100 in 40 ms from 2067 px below top) | fling | -83088 | -83289 | 201 px | 272 ms | -83212 then -83290 = old top, held |
    
    ## D1 momentum continues past the old top: FAIL (observation)
    In the four finger-up flings that reached a load (L1, L2, L3, L5) scrollTop stopped at the old top value (-27274, -40391, -55241, -83290) and stayed there until the next swipe (L1 1585 ms, others at least 1.4 s); it never decreased further after the load although the fling velocity just before the gap was about 4 px/ms (L1: -26684, -26810, -26874, -27118 at 30 ms steps). In the slow-finger case (L4) the finger kept moving so scrollTop continued (-68413 -> -69097). Interpretation (mine): the fling is cancelled at the old top boundary; not verified against the code.
    
    ## D2 no pull-back after the load: PASS (observation)
    Zero scrollTop steps toward newer larger than 20 px in d-t3 (about 877 samples); in t2, t3, t4, t5, t6 no scrollTop increase after any of the 5 loads (the values after loads are equal or lower). scrollHeight increased only at the loads (no other height events seen; the earlier PC-style run's separate height events did not reappear).
    
    ## D3 stall begins while the compositor offset is above 0: NOT RUN
    The compositor offset is not readable from this sampler. Observation only: the main-thread gap (263-350 ms, 5/5) began with the last main-thread scrollTop 102-201 px short of the old top, never at the top; that main-thread value is not the compositor offset.
    
    ## D4 slow reader loads about one screen early: FAIL against the stated expectation (observation)
    Slow swipe (finger 300 px/s, scroll speed about 113 px/s): older rows mounted at scrollTop -68376, 102 px above the old top -68478 (clientHeight 726, expected distance about max(100, 726) + speed x load time, i.e. about 726+). Mounted rows 75 -> 90 at host 20634 ms after a 350 ms gap. The three loads from fast flings were also only 120-201 px early.
    
    ## D5 one long fling across several loads: INCONCLUSIVE
    Each guard fling moved only about 2400 px and a load interval is about 13-15k px (scrollHeight grows 13-15k per load), so no single fling spanned more than one load (0 flings with 2 loads out of 25 flings). Not reachable with `input swipe` on this device; no jump seen across the 5 loads (no scrollTop reversal).
    
    ## D6 very fast fling starting near the top (accepted limitation): observation
    t6 swipe 5 (540 300 -> 540 2100 over 40 ms) started 2067 px below the old top (not "near the top"), a load fired 201 px above the top (gap 272 ms) and scrollTop ended at the old top -83290 (it reached the top; then stopped). A fling starting within a few hundred px of the top was not run (time).
    
    ## D7 jump near the window top keeps its 1 s hold: NOT RUN
    No plain-tap route: the composer Menu lists only Continue Response, Screenshot, Post File, Auto Suggest, Modules (s13); the jump sheet is opened by Ctrl+G (shellJumpKeys.ts) and `[data-part=chat-scrubber]` was not in the DOM when queried (null), no "Go to" entry reachable. One Back key press with the menu open only showed "Press Back again to quit" (s14, no second press); closed the menu by tapping Menu again (s15).
    
    ## Deviations
    - Wall time: about 19 minutes used; no thermal cooling protocol run (not asked for D1-D7); battery 100% on USB all run (status bar in screenshots); no temperature sampling.
    - PART 1 (R7 matched control) not run (later dispatch).
    - Low power ON pass not run. The pushed fixture is removed.
    - A first `A shell content query` quoting error (re-run with embedded quotes) and one PowerShell parameter-binding error on `-a` (re-run via a direct node call): no device effect.
    - t1 (4 flings, 14 s) and the first 7 swipes of t2 happened before the timing log existed (t1/t2 have no swipe time file); analysis uses scrollTop only.
    
    ## Commands
    - Guard wrapper: `node C:\Projects\RisuAI\Agents\Tools\device-guard\adbg.mjs --serial 29f3cde9193f7ece --log <run>\adb-commands.log --state <run>\state.json --own-ports 6271,6272 --own-package io.github.yor42.risutanium -- <args>` (helpers g.ps1 h.ps1; lease-renew before every step: ok throughout). net-status start: wifi_enabled=off associated=no validated=no; end: the same. `reverse --list` empty at start and end; `forward --list` only the foreign `2ac80128013f7ece tcp:6311` (never touched). `forward --no-rebind tcp:6272 localabstract:webview_devtools_remote_13497` ... `forward --remove tcp:6272` exit 0 at the end. `offset --x 0 --y 64`.
    - Guard exits: all 0 except one stale `tap` exit 99 (22.7 s old locate after pick; re-picked) and one locate exit 6 (2 matching `Menu` buttons; re-tagged by CDP id). No 89/92/93/95/97, no PICK-LOCK. Back key sent once (see D7).
    - CDP use: Runtime.evaluate reads, DOM id tagging (`p1b-n600`, `p1b-menu`, `p1b-restore`) and scrollIntoView before locating; no state writes. Sampler pids in pids.txt (6 samplers, all exited by themselves).
    - Cleanup: `fixture-push -Remove` removed /sdcard/Download/c664-scene.bin (verdict=pass).
    
    ## Restore state
    Profile left: c664-scene.bin import (6 characters: C664 N30, N300, N600, N600 Prose, R1, N10000, persona Synthetic User), app (pid 13497) in front on the C664 N600 chat scrolled to the old top of a 105-row mounted window (scrollTop about -83290). The N600 Prose chat has not been opened (PART 1 will open it). Language prompt left at Korean (browser default). Lease not released.
    
    ## Screenshots viewed
    s01 s03 s06 (picker, before the tap) s11 s13 s14 s15 (others saved: s02 s04 s05 s07 s08 s09 s10 s12 s16, backed by DOM reads).

## R7 part 1 matched control (`r7b`)

    STATUS: PART 1 (R7 matched control) DONE: both arms ran in the same session (Prose control first, then C664 N600). No PASS/FAIL (soft targets). PART 2 not in this dispatch.
    
    ## Summary
    - Run folder C:\Users\yor42\AppData\Local\Temp\risu-b715\p1b\run\r7b\ . Phone 1 (29f3cde9193f7ece) only, guard adbg for every adb call, own ports 6271,6272 (forward tcp:6272 -> webview_devtools_remote_13497, removed at the end). Profile kept from r7a (no pm clear, no re-import). App pid 13497, renderer (sandboxed_process0 under webview_zygote) pid 13556. Wall time about 17 minutes.
    - Protocol per arm: 160 swipes through the guard, `input swipe 540 700 540 1500 300` on a 1.5 s schedule, every 10th swipe `540 1500 540 1000 300`; sample at 0,30,...,240 s (9 samples): mounted `.chat-message-container`, DOM node count, scrollTop/scrollHeight of the scroller (CDP read-only Runtime.evaluate), app and renderer CPU ticks (/proc/<pid>/stat utime+stime, CLK_TCK 100), battery temperature (dumpsys battery); PSS (dumpsys meminfo <pid>) at start and end; one cdp-session probe-longtask-rebuild (60 s, started at swipe 41, --console-filter ^NOMATCH$, exit 0) per arm. Script: arm.ps1; logs prose-log.txt, n600-log.txt; samples prose-samples.json, n600-samples.json; probes prose-probe.json, n600-probe.json.
    - Each arm started from a freshly opened chat: 30 mounted, scrollTop 0 (Prose scrollHeight 17321, N600 28000), by switching away to the other chat and back via the sidebar tiles (screenshots s06-s12 viewed: s09 Prose fresh, s12 N600 fresh).
    
    ## Thermal protocol (observation)
    Cooling by screen-off was NOT run: the thresholds were already met at each start, so no cooling steps were needed (deviation from "screen off in 30 s steps until..." only in that zero steps were required). Readings just before each arm (thermalservice / dumpsys battery): Prose start CPU zone 35.2 C, battery 32.4 C (dumpsys temperature 325); N600 start CPU zone 34.5 C, battery 32.8 C (328). Both under 34.0 battery and 36.0 CPU. Screen stayed on; battery 100% on USB.
    
    ## Results (observations)
    | arm | battery C start-end | mounted at 0..240 s | DOM nodes min-max | scrollHeight start -> end | scrollTop at 240 s | app CPU | renderer CPU |
    |---|---|---|---|---|---|---|---|
    | C664 N600 Prose (control) | 32.5 -> 32.8 | 30,30,45,60,60,75,90,105,120 | 1212 - 3462 | 17321 -> 69108 | -65589 | 12804 ticks / 240 s = 32.0 s/min | 8027 ticks = 20.1 s/min |
    | C664 N600 | 32.8 -> 33.0 | 30,30,30,30,45,60,60,75,75 | 2157 - 4671 | 28000 -> 69204 | -66311 | 12856 ticks = 32.1 s/min | 7873 ticks = 19.7 s/min |
    
    Per-30 s ticks (8 intervals). Prose app: 1673 1579 1709 1687 1588 1517 1574 1477; Prose renderer: 969 925 1160 1089 949 941 1076 918. N600 app: 1661 1603 1676 1660 1557 1613 1536 1550; N600 renderer: 948 913 1120 1110 975 958 925 924. Battery temp (dumpsys, tenths C) Prose 325 325 325 325 326 327 327 327 328; N600 328 328 328 328 328 328 329 329 330.
    
    Full 9 samples, [mounted, DOM, scrollTop, scrollHeight]:
    - Prose: [30,1212,0,17321] [30,1212,-8780,17321] [45,1587,-16776,25955] [60,1962,-25206,34570] [60,1962,-33538,34570] [75,2337,-41696,43184] [90,2712,-49808,51819] [105,3087,-57980,60433] [120,3462,-65589,69108]
    - N600: [30,2157,0,28000] [30,2157,-8856,28000] [30,2157,-17171,28000] [30,2157,-25534,28000] [45,2976,-33626,41117] [60,3852,-41962,55968] [60,3852,-50312,55968] [75,4671,-58380,69204] [75,4671,-66311,69204]
    
    PSS (KiB, dumpsys meminfo TOTAL):
    - N600: app 211,552 -> 234,261; renderer 242,888 -> 223,278.
    - Prose: END only (read right after the run ended): app 223,494; renderer 226,090. Prose START PSS NOT CAPTURED (script parse bug on the TOTAL line in the Prose arm, fixed before the N600 arm).
    
    Probe (probe-longtask-rebuild, 60 s overlapping swipes 41-80; not a MEASURE build, rings absent):
    - Prose: 3495 frames; histogram <=17 ms 3409, <=34 80, <=50 0, <=100 4, <=200 1, <=500 0, >500 0; largest gaps 150.4, 50.2, 50.2, 50.1, 50.1 ms; long tasks 1 (163 ms); mutation burst added 15, removed 0.
    - N600: 3497 frames; histogram <=17 3419, <=34 73, <=50 0, <=100 3, <=200 0, <=500 1, >500 0; largest gaps 234, 83.5, 66.8, 50.3 ms; long tasks 2 (64 ms, 237 ms); burst added 15, removed 0.
    - The earlier N600 arm of r7 (dispatch d6) had 5 long tasks (longest 517 ms) and app 31.34 / sandbox 21.54 CPU s/min; this run's N600 shows 2 long tasks (longest 237 ms), app 32.1 / renderer 19.7 s/min. Not the same build/profile state necessarily; recorded as observation only.
    
    ## Observations kept apart from interpretation
    - Observed: with the same swipe schedule Prose and N600 had almost identical app CPU (32.0 vs 32.1 s/min) and renderer CPU (20.1 vs 19.7 s/min); Prose reached 120 mounted rows and N600 75 in 240 s (Prose rows are shorter, so each swipe crosses more of them); DOM nodes at 240 s 3462 vs 4671; Prose had 1 long task of 163 ms, N600 2 (64, 237 ms); battery rose 0.3 C (Prose) and 0.2 C (N600).
    - Interpretation (mine, not verified): the CPU rate with the mounted-message cap is similar for a script-free prose chat and the heavy-markup chat, so in this pair the warmth does not look specific to the heavy markup; the mounted count above 100 (120 on Prose) shows the window is not capped at 100 here.
    
    ## Superseded attempt
    prose-attempt1-SUPERSEDED-* (log, samples where saved, probe): first Prose run, 4:11-4:17 device clock, valid for mounted/DOM/scroll/battery/probe (mounted 30,30,45,60,75,75,90,105,120; probe 3489 frames, 1 long task of 181 ms, largest gap 167 ms) but CPU ticks and PSS empty (`$pid` is a reserved PowerShell variable; fixed to $procId). Not used in the table. Its chat was not reset before attempt 2 except by switching away and back (both observed to give 30 mounted, scrollTop 0).
    
    ## Commands and exit statuses
    - Guard wrapper via g.ps1/h.ps1 (copied from r7a, run path changed): `node adbg.mjs --serial 29f3cde9193f7ece --log <run>\adb-commands.log --state <run>\state.json --own-ports 6271,6272 --own-package io.github.yor42.risutanium -- <args>`. Lease-renew before each step: ok throughout.
    - net-status start: wifi_enabled=off associated=no validated=no; end: the same. reverse --list empty at start and end; forward --list only the foreign 2ac80128013f7ece tcp:6311 (never touched). `forward --no-rebind tcp:6272 localabstract:webview_devtools_remote_13497` exit 0; `forward --remove tcp:6272` exit 0. `offset --x 0 --y 64`.
    - Swipes: 160 + 160 + 160 (including the superseded run), all exit 0 (no swipe error line in any log). `shell input swipe`, `shell cat /proc/<pid>/stat`, `shell dumpsys battery|thermalservice|meminfo <pid>`.
    - Guard refusals: one `tap` exit 99 (locate 9.2 s old; re-located and re-tapped, same target); one earlier `locate-css` exit 2 (offset not recorded yet) and exit 6 (0 matches for a mis-tagged id). No 89/92/93/95/97, no PICK-LOCK.
    - Taps (each after a locate; screenshots viewed before moving on): header Sidebar button, sidebar avatar tiles (N600 tile 3, Prose tile 4, via CDP-set ids), sidebar close X. One mis-targeted tap: I tagged the 4th-level wrapper div instead of the X button (bounds 210,64-954,2095) and the guard tapped its center in the empty sidebar area; screenshot s04 viewed afterwards, nothing changed (sidebar stayed open, no row/setting touched). Then the correct X was tagged and tapped (s04b).
    - CDP use: read-only Runtime.evaluate; DOM id tagging (p1b-x, p1b-prose, p1b-n600t) only; cdp-session probe runs. No settings/key fields read or printed.
    
    ## Not run / deviations
    - Not run: PART 2 (#205 D1-D7), low-power pass, Prose start PSS (see above). No cooling steps (thresholds already met). All processes spawned (pids.txt: 3 cdp-session probes plus the superseded one) exited on their own.
    
    ## Restore state
    Profile unchanged (c664-scene import, 6 characters). App in front on the C664 N600 chat scrolled to about -66311 of a 75-row mounted window. No fixtures pushed this run. Lease not released.
    
    ## Screenshots viewed
    s01 s02 s03 s04 s04b s06 s09 s10 s11 s12 (others saved: s05, s07, s08).

## #274 attempt 1 (picker not found) (`r274`)

    STATUS: BLOCKED (PICK-LOCK at the import picker; no message row ran)
    
    ## Summary
    Setup reached the system picker, but `pick --name c68-fixture.bin` returned no-match, so PICK-LOCK engaged. Per common.md I pressed Back once, confirmed the app in front, and stopped. Rows M1-M6 (label polling, clipboard read) did NOT run. Paste half: NOT RUN-no-route.
    
    ## Observations
    - Start: lease-renew ok. net-status wifi_enabled=off associated=no validated=no. `reverse --list` empty, `forward --list` empty (exit 0).
    - `shell pm clear io.github.yor42.risutanium` -> Success.
    - fixture-push.ps1 (c68-fixture.bin, 41 MB): verdict=pass, pushed and verified by device SHA-256 (fp\result.json).
    - Launch via `am start -n io.github.yor42.risutanium/.MainActivity`, pid 32209; `forward --no-rebind tcp:6272 localabstract:webview_devtools_remote_32209`; `offset --x 0 --y 64`.
    - UI route (locate-css + tap, screenshots s01-s04 viewed): "No saved data" dialog OK, English radio, "Restore a backup" (needed CDP scrollIntoView and tag id p1b-restore; first plain locate exit 6 outside viewport, then tap exit 99, no input sent), YES ("Load this backup? All current data will be lost."), YES ("Are you sure?...").
    - Picker opened: `dumpsys activity activities` showed com.android.documentsui/.picker.PickActivity. `pick --name c68-fixture.bin` -> `no-match`, exit 3, log line `PICK-LOCK pick "c68-fixture.bin": no-match`.
    - Screenshot s05 (viewed) of the picker, Downloads list (Korean UI): visible rows cp1-medium.png, cp1-card.png, cp1-triggers.json, local-20261208.rtb, local-20261208.bin, exp349-3/2/1.bin, local-20261205.bin; c68-fixture.bin NOT among the visible rows; list was scrolled at top and not further inspected (no scroll sent; no input after failed locate).
    - After the lock: `input keyevent KEYCODE_BACK` exit 0; `dumpsys activity activities` mResumedActivity = io.github.yor42.risutanium/.MainActivity. s06 (viewed) shows the Welcome screen, English selected.
    - Interpretation (not verified): the picker list is virtualised and the fixture row was off-screen at the dump (the Download folder holds many large files); the pick helper only greps visible nodes. Not tested whether the file exists in the picker.
    
    ## Rows
    - #274 M1..M6 label polling, clipboard img counts: NOT RUN. Import not completed. Paste half: NOT RUN-no-route.
    
    ## Cleanup
    - fixture-push -Remove: removed /sdcard/Download/c68-fixture.bin (pass).
    - `forward --remove tcp:6272` exit 0. No reverse created. `reverse --list` empty. `forward --list` shows one line for serial 2ac80128013f7ece (tcp:6311 -> webview_devtools_remote_27553): foreign, not mine, untouched.
    - net-status end: wifi_enabled=off associated=no validated=no. No host processes spawned (pids.txt untouched).
    - Device state left: fresh app profile (pm clear) at Welcome screen, English selected, no data imported. Lease renewed, not released.
    - Files in the run folder: adb-commands.log, g.ps1, h.ps1, cdp.mjs, s01-s06.png, fp\, fprm\.
    
    ## Needed to proceed
    A new run with a fresh state/log (PICK-LOCK is per run) and either a picker scroll/search step the guard allows, or the fixture renamed/pushed so it sits in the visible top rows of the picker.

## #274 attempt 2 (no Copy-as-card item) (`r274b`)

    STATUS: BLOCKED (import fixed and worked; row control "Copy as card" absent from the message menu; no M1..M6 label/clipboard row ran)
    
    ## Summary
    The picker fix worked: after touch + MEDIA_SCANNER_SCAN_FILE the content query returned a row and `pick --name c68-fixture.bin` matched. Import completed, chat of "C68 Card" opened. But the per-message "More actions" menu (M6, screenshot s08 viewed) lists only Remove, Branch, Disable Message, Cut Messages for AI. There is no "Copy as card". I stopped (no setting toggles, no workaround). Rows M1-M6 did NOT run. Paste half: NOT RUN-no-route.
    
    ## Observations
    - Start: lease ok; net-status wifi_enabled=off associated=no validated=no; `reverse --list` empty; `forward --list` only foreign 2ac80128013f7ece tcp:6311 (untouched); `shell pm clear` -> Success.
    - fixture-push.ps1 c68-fixture.bin (41,161,146 B): verdict=pass, sha256 21FE9E23...19E9 verified on device.
    - `shell touch /sdcard/Download/c68-fixture.bin` exit 0; `am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///sdcard/Download/c68-fixture.bin` -> result=0 (first attempt via g.ps1 failed on PowerShell binding `-a`, re-issued directly through adbg); first content query had a quoting error (no such column c68), re-issued once with embedded double quotes: `Row: 0 _id=3551, _display_name=c68-fixture.bin`.
    - Launched via am start, pid 761, `forward --no-rebind tcp:6272 localabstract:webview_devtools_remote_761`, `offset --x 0 --y 64`.
    - UI route: OK on "No saved data" dialog, English label, "Restore a backup" (tagged #p1b-restore, scrolled), YES, YES; PickActivity in front; `pick --name c68-fixture.bin` -> `match bounds=[189,552][489,619]` exit 0; tap exit 0. Import done in under 15 s; Home shows "Characters (1)", C68 Card; info dialog about archive dismissed with OK.
    - Opened chat via #p1b-card tag + tap (s07 viewed): messages M6 text only, M5 two small, M4 asset 9 MiB, M3 inlay 18 MiB, M2 inlay 10 MiB, then M1/greeting. Six "More actions" buttons (aria-label) exist; tagged #p1b-ma0..5. Tapped #p1b-ma0 (M6): menu items per DOM and s08: Remove | Branch | Disable Message | Cut Messages for AI. No "Copy as card".
    - Source read (not interpretation of device): Chat.svelte shows the copy-as-card item only when `DBState.db.useChatCopy` is on and ClipboardItem/clipboard.write exist (copyAsCardShown). Likely cause (unverified on device): useChatCopy is off in the imported fixture profile or the setting default is off. Not checked in Settings; not changed.
    
    ## Rows
    - #274 M1..M6 label polling and clipboard img count: NOT RUN. Paste half: NOT RUN-no-route.
    
    ## Needed to proceed
    A decision whether enabling the chat copy-button setting through Settings (UI toggle) is allowed for this row, then re-run (import now known to work with the touch/scan fix).
    
    ## Cleanup
    - fixture-push -Remove: removed /sdcard/Download/c68-fixture.bin (pass). `forward --remove tcp:6272` exit 0; no reverse created; reverse --list empty; forward --list only foreign 2ac8... line. net-status end: wifi_enabled=off associated=no validated=no. No host processes spawned.
    - Device state left: imported C68 fixture profile, app in the C68 Card chat with the More-actions menu for M6 left open. Lease renewed, not released.
    - Screenshots viewed: s01, s06 (from r274 naming here s01,s06,s07,s08); s02-s05 saved, backed by DOM reads.

## #274 counted run (`r274c`)

    STATUS: DONE (CDP half complete for M1-M6; paste half NOT RUN-no-route)
    
    ## Summary
    Enabled "Use Chat Message Copy" through the Settings UI (Settings > Display & Audio > Others, screenshots s06-s09), ran Copy as card on M2, M4, M5 and controls M3, M6, M1, then restored the toggle OFF through the same route (r2.png: unchecked). No pm clear or re-import was needed (C68 Card profile was present). All adb via adbg, own port 6272, lease renewed before each step.
    
    ## Method
    - Taps: every tap located with adbg locate-css (elements tagged by id via CDP after a same-read DOM check) then adbg tap. One hidden zero-size "Sidebar" button was mis-tagged first; locate refused, nothing tapped; re-tagged the visible button.
    - Back keyevent (KEYCODE_BACK, once) closed the open M6 menu left from r274b.
    - Status label poll: in-page setInterval every 150 ms on span[aria-live=polite], recording each distinct text with performance.now() (not a node-side poll; runs inside the page, installed via CDP Runtime.evaluate). Label values and times below come from that log.
    - Clipboard: my proposal, label as interpretation aid: a pass-through wrapper on navigator.clipboard.write (original Clipboard.prototype.write called first, result returned unchanged) that reads each ClipboardItem blob the app wrote and counts `<img ... src="data:image` and src attribute lengths. navigator.clipboard.read() was not used. Each write resolved ok:true.
    - Screenshots right after the tap: m1b, m2b, m3b, m4b, m5b, m6b (m2b shows "Loading", m1b "Copied", m3b "Copied (simple card)" viewed); menu screenshots m*a (m2a, m4a viewed, "Copy as card" present in menu).
    
    ## Rows (message, label sequence with ms offsets from first change, clipboard)
    | Msg | Fixture | Label observed | text/html size | data:image img count | data-URI attr lengths (chars) |
    |---|---|---|---|---|---|
    | M2 | inlay 10 MiB | Loading (0), Copied (+581), cleared (+3583) | 16192 B | 1 | 15049 |
    | M4 | asset 9 MiB | Loading (0), Copied (+449), cleared (+3451) | 17856 B | 1 | 16705 |
    | M5 | two small | Loading (0), Copied (+420), cleared (+3421) | 28835 B | 2 | 14153, 13489 |
    | M3 (control) | inlay 18 MiB | Copied (simple card) (0), cleared (+4975) | 1112 B | 0 | none |
    | M6 (control) | text only | Loading (0), Copied (+120), cleared (+3118) | 1161 B | 0 | none |
    | M1 (control) | inlay 2 MiB | Loading (0), Copied (+152), cleared (+3300) | 15295 B | 1 | 14153 |
    
    text/plain sizes: M2 66, M4 39, M5 88, M3 66, M6 35, M1 65 bytes.
    
    ## Observations (not interpretation)
    - No failure label or "Copied as text" appeared for any message. M2/M4/M5 produced "Copied", M3 "Copied (simple card)".
    - Embedded images are small data URIs (about 13-17 KB each) in all image cases, far below the stored 2/9/10 MiB sources; image counts match the expectation of 1 for M2, 1 for M4, 2 for M5.
    - Interpretation (proposal): images exist in the card for M2, M4, M5 (and M1); M3 over-cap yields a simple card with no image. Whether a receiving app keeps data: images is not tested.
    
    ## Setting change record
    - Location: Settings (gear in sidebar rail) > Display & Audio > Others tab > "Use Chat Message Copy". Was unchecked, set checked (s09, input.checked true), restored unchecked at end (r2.png viewed; input.checked false).
    
    ## Not run
    - Paste into an app that keeps data: images: NOT RUN-no-route (no other app opened).
    
    ## Cleanup
    - `forward --remove tcp:6272` exit 0; reverse --list empty; forward --list only the foreign 2ac80128013f7ece tcp:6311 (untouched); net-status start and end wifi_enabled=off associated=no validated=no. No host processes spawned; no files pushed this run. Lease renewed, not released. App left in the C68 Card chat with the sidebar open (r3.png).

## #372 slower import (`r372`)

    STATUS: DONE (gate passed, 2 reps run). Observation only, no acceptance judgement.
    
    # Row #372 slower import, Note 9 phone 1 (29f3cde9193f7ece), run r372
    Run folder: C:\Users\yor42\AppData\Local\Temp\risu-b715\p1b\run\r372. Guard log: adb-commands.log (all adb via adbg). Fixture cp1-large.png = card-large.png (60,002,939 B, 12 assets; app showed "0.0 MiB / 57.2 MiB").
    
    ## Summary
    - GATE PASSED: `tb.mjs focus` returned a NON-null a11y node after `tb.mjs next` on Home (android.webkit.WebView, a11yFocused true; then Menu, RisuTanium, Tasks ... walked with next, each non-null).
    - a11y focus on Cancel (the 취소 equivalent) during the pending import card: NO in both reps. Observation: `tb.mjs focus` a11y was null at every post-pick sample: rep 1 0 of 145, rep 2 0 of 145 (~300 ms cadence, 45 s each). Input focus went from Button "Import Character" to TextView "Importing characters" (card heading), later TextView "Imported 1 item". DOM activeElement: BUTTON Import Character -> H2 "Importing characters" -> H3 "Imported 1 item". Never Cancel.
    - Pending card with the Cancel button WAS visible after the return (screenshot rep1-after-tap.png, rep 1; poll rep 2: Cancel visible in 5 samples, +207 ms to +1456 ms after tap return, gone by +1795 ms while the heading was still "Importing characters").
    - Import durations (tap return to first "Imported 1 item" sample): rep 1 about 9.2 s (last "Importing" sample +8895 ms), rep 2 about 4.3 s. Pending window (heading "Importing characters" in DOM) +288 ms to +8895 ms (rep 1), +207 ms to ~+4 s (rep 2).
    - Deviations: (1) UI language English, not Korean: the phone library already held 6 synthetic characters from earlier runs and I did not switch language or pm clear (not authorised in the brief); the control is "Cancel" not "취소". (2) Library not empty, so the picker was reached through Home > Characters (6) > "Add Character" button > "Import Character" in the bottom sheet, not the empty-Home Import control of run3c. (3) Rep 1 poll matched only the Korean label 취소, so it recorded no Cancel samples (its "cancel" field is empty throughout); rep 1 Cancel visibility rests on the screenshot only. Rep 2 poll (poll2.mjs) matched Cancel and 취소. (4) Reps sampled 45 s, not 15 s.
    - Caveat (README): guard `pick` makes one UiAutomation dump per rep, BEFORE the return. The tbdriver event log shows it in both reps: speech "Voice Assistant 꺼짐" then "켜짐" (TalkBack unbound and rebound), then TYPE_VIEW_FOCUSED "Import Character" on the app window return. Any a11y focus state before the pick was therefore reset by the harness path; the null a11y focus after return is measured with that caveat.
    
    ## Gate (before any import)
    - Before: enabled_accessibility_services null, accessibility_enabled 0, tts_default_synth null (guard `shell settings get secure ...`, exit 0 each). net-status start: wifi_enabled=off associated=no validated=no. reverse --list start: empty; forward --list start: only foreign `2ac80128013f7ece tcp:6311` (not touched). `pm list packages io.github.yor42.tbdriver` -> installed.
    - `session.ps1 -Action on` (TB_SERIAL 29f3cde9193f7ece, TB_OWN_PORTS 6271,6272, TB_HOST_PORT 6271): exit 0; read-back services = com.samsung.accessibility TalkBackService:io.github.yor42.tbdriver DriverService, accessibility_enabled 1, tts_default_synth io.github.yor42.tbdriver, wifi_on 0, mobile_data 0. `tb.mjs ping` -> ok, service true.
    - Home reached via app Sidebar > Menu > Home (guarded locate-css + tap, offset x=0 y=63, screenshots s01-s04). `tb.mjs next` -> speech "Webview", "RisuTanium"; `tb.mjs focus` -> a11y cls android.webkit.WebView bounds [0,63,1080,2094] a11yFocused true. Gate = non-null: passed.
    
    ## Setup
    - Push: `fixture-push.ps1 -FixturePath ...\fx\card\card-large.png -RemoteName cp1-large.png -Serial 29f3cde9193f7ece` -> "verdict=pass reason=pushed and verified by the device SHA-256". `shell touch /sdcard/Download/cp1-large.png` exit 0; `am broadcast MEDIA_SCANNER_SCAN_FILE -d file:///sdcard/Download/cp1-large.png` completed result=0; `content query ... _display_name='cp1-large.png'` -> `_id=3554`. (A first attempt of the broadcast/query via a wrapper had a PowerShell argument-binding error and a quoting error; nothing was sent for the broadcast; re-issued correctly.)
    - Path to Import: `tb.mjs next` x5 from Menu to "Characters (6)", activate, then `tb.mjs explore 930 1999` (focus "Add Character" Button), activate (AlertDialog "Add Character"), `next` x3 to Button "Import Character", `tb.mjs activate`. Speech after activate "다운로드", "27개 항목 중에서 1부터 10까지 표시 중"; `dumpsys activity activities` mResumedActivity `com.android.documentsui/.picker.PickActivity` (checked before each pick). (tbq.mjs in the run folder issues the same swipe/double-tap endpoints as tb.mjs next/activate and prints the a11y focus; tb.mjs itself was used for explore/activate before the picker.)
    
    ## Rep 1
    - events last before pick 278; poller poll.mjs (hidden Start-Process, pid 49648, 45 s) -> rep1-poll.txt; `pick --name cp1-large.png` -> `match bounds=[189,552][477,619]` exit 0; `tap` exit 0, tap return 1796715294134 (epoch ms).
    - Timeline (ms after tap return; a11y null in all 145 samples): -4156 activeElement BUTTON Import Character; +288 input Button Import Character, activeElement H2 "Importing characters"; +553 input TextView "Importing characters"; +9221 input TextView and activeElement "Imported 1 item" (last Importing sample +8895).
    - rep1-after-tap.png (viewed): bottom card "Importing characters / cp1-large.png", step "Read file" (next "Check contents"), "0.0 MiB / 57.2 MiB", buttons "Cancel" and "Keep going in the background". rep1-end.png: "Imported 1 item", buttons "Undo import", "OK"; header "7 Character".
    - `tb.mjs events 278` (rep1-events.json, 101 items): only one focus event, TYPE_VIEW_FOCUSED "Import Character"; no TYPE_VIEW_ACCESSIBILITY_FOCUSED.
    - Between reps: guard locate-css `button` text "Undo import" + tap (setup bypass via raw tap, not a TalkBack check). rep1-undo.png: toast "Moved 1 to the Trash", header "6 Character".
    
    ## Rep 2
    - events last before pick 469; poll2.mjs (pid 52072) -> rep2-poll.txt; `pick --name cp1-large.png` -> match bounds=[189,552][477,619] exit 0; `tap` exit 0, tap return 1796715404235.
    - Timeline (ms after tap return; a11y null in all 145 samples): +207 input TextView "Importing characters", activeElement H2 "Importing characters", Cancel visible (samples +207, +518, +830, +1136, +1456); +1795 Cancel gone, heading still Importing; +4281 "Imported 1 item" (input TextView, activeElement H3).
    - TalkBack speech since the pre-pick event (rep2-speech.json): "Voice Assistant 꺼짐", "Voice Assistant 켜짐", "Read file, 상태", "서비스, Working…", "RisuTanium", "Check contents, 상태", "Save assets, 상태", "Imported 1 item, 상태". Cancel is not spoken. Events (rep2-events.json, 94 items): one focus event, TYPE_VIEW_FOCUSED "Import Character" (seq 485), none on Cancel.
    - rep2-after-tap.png (viewed): the card caught mid fade-in, "Cancel" and "Keep going in the background" faint; rep2-end.png: "Imported 1 item", "Undo import", "OK".
    
    ## Cleanup (all read back)
    - Undo import via the app's own button (locate-css + tap); undo2.png and DOM text: "6 Character". The undone card "C322 Large Card" x2 sits in the app Trash (not emptied).
    - `session.ps1 -Action off` exit 0; read-back enabled_accessibility_services null, accessibility_enabled 0, tts_default_synth null, wifi_on 0, mobile_data 0; independent guard reads: null / 0 / null (equal to before).
    - `rm -f /sdcard/Download/cp1-large.png` exit 0; `ls` -> "No such file or directory" (exit 1, expected).
    - `forward --remove tcp:6272` exit 0 (tcp:6271 removed by session off). reverse --list empty; forward --list empty at the end (the foreign 6311 line seen at start was no longer listed; I did not remove it). net-status end: wifi_enabled=off associated=no validated=no.
    - Own pollers (pids 49648, 52072, recorded in pids.txt) ended at their 45 s limit.
    
    ## Rows
    Gate: ran, passed. Row #372 reps 1 and 2: ran. Not run: nothing from the brief (Korean UI and empty-Home route not used, see deviations).
    Phone state left: app on Characters list, UI English, 6 characters, trash holds the undone synthetic card(s) from the two imports; lease not released or stop-renewed by me.
