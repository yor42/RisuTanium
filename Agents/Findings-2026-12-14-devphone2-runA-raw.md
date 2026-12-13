# Run A (R-A0, R-A1) result, phone 2 (2ac80128013f7ece), origin/main 8ca3aeb8b release APK

Rows run: R-A0, R-A1. Not run: R-A2..R-A4 (out of this window). Run folder: C:\Users\yor42\AppData\Local\Temp\risu-devphone2\runA. Guard log: runA\adb-commands.log.
Method note: all page input was CDP touch (Input.dispatchTouchEvent) and Input.insertText, so it shows page pointer logic, not OS touch delivery. Offset recorded (0,63); WebView 411x773 CSS px, DPR 2.625, screen 1080x2220. No locate-css taps were used.

## R-A0 Setup
- net-status at start: `wifi_enabled=off associated=no validated=no`; at end: same.
- `reverse --list` at start: empty (no foreign reverse). At end after `reverse --remove tcp:6315`, `forward --remove tcp:6316`: empty.
- apk-readback `--expect-sha256 F732A2CB...676A`: `base_apk_sha256=f732a2cb...676a match=yes`.
- Census `shell pm list packages -3`: runA\census-a0.txt (26 packages, includes io.github.yor42.risutanium, io.github.yor42.tbprobe, io.github.yor42.tbdriver).
- Mock: node mock-openai.mjs --port 6315 (PID 23988, runA\pids.txt), `/__ping` -> `{"ok":true,"mock":"openai"}`; `reverse tcp:6315 tcp:6315` exit 0. Killed by PID at the end (port 6315/6316 no longer listening). No chat message was sent, so the mock served nothing of note (mock.log 2 lines).
- App launched (`am start -n io.github.yor42.risutanium/.MainActivity`), pid 25347, forward 6316 -> webview_devtools_remote_25347.
- Observation: the app started as a fresh empty profile: screenshot s0.png showed "No saved data was found, so RisuTanium created a new empty profile" dialog over the onboarding wizard (step 1 of 6, language list). No leftover library.
- Import route: fixture pushed with `push ...fx\c664-scene.bin /sdcard/Android/data/io.github.yor42.risutanium/files/c664-scene.bin` (exit 0). In the wizard: "Restore a backup" -> confirm "Restore from a backup? All current data will be lost" -> YES; the guard `file-chooser` verb was tried twice (selector button, text "Restore a backup" then "YES"), both exit 7 "chooser did not open" (first press only raised the confirm, second press raised a second confirm "Continue with the restore?"; screenshots s2.png, s3.png). That left the guard cap at 2 counted errors (guard-state.json fileChooserErrors=2), so I did not use the guard verb again. Third step used own CDP per brief (MC-10710): Page.enable, Page.setInterceptFileChooserDialog, CDP touch tap on the second confirm's YES, Page.fileChooserOpened (mode selectSingle, backendNodeId 9), DOM.setFileInputFiles with the exact pushed path, interception off (script runA\fc.mjs). Each step returned ok.
- Result: home page shows "Characters (6)"; library rows C664 N30, N300, N600, N600 Prose, R1, N10000 (s4.png, DOM). An info dialog about archiving characters at startup was dismissed with OK.
- Pushed file removed: `shell rm -f /sdcard/Android/data/io.github.yor42.risutanium/files/c664-scene.bin` exit 0; `shell ls` of the exact name: No such file (exit 1). (First attempt without `shell` was refused exit 97, no effect.)
- R-A0 observed: six characters in the list.

## R-A1 persona tab
(iii) New chat screen: Settings > Accessibility checkbox "New chat screen (preview)" was UNCHECKED at first (s5-accessibility.png), I checked it (s6-accessibility-on.png, DOM checked=true). The chats below used the new chat shell (chat-header-*, chat-composer-persona parts present).

Persona setup (Settings > Persona; labels from screenshots): imported default persona was "Synthetic User" (note "Synthetic user note.", prompt "Synthetic persona prompt."). Renamed it to "Ann" by typing into the Name input. "+" opens a dialog (Create from Scratch / Import Character / Cancel); Create from Scratch created "New Persona" and selected it in the editor; renamed to "Bea". Again: created and renamed to `Long persona name aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa` (value length read back = 60, runA\val.js). Settings closed (Close X twice).
Note: the editor's top icon row kept the stale aria text "New Persona" for the Bea icon after rename (DOM list read in the session), not examined further.

### (ii) D1 sequence: new persona created and named, no other persona selected, then chat opened
- After closing Settings, the Home persona chip (`[data-part=home-persona-chip]`) read: "Persona: Long persona name aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa / Used for chats without one / Manage in Settings > Personas" (DOM text). So the default persona is the last created one.
- Chat 1 (C664 N30) opened from Home, before any drop-up choice: tab text `as Long persona name aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa` (tab 288 px wide, text visually "as Long persona name aa..."; screenshot s9-chat1.png). Tab rect [0,643.7,288,687.7].
- Drop-up (a1-d1-dropup.json, s10-d1-dropup.png): menu role=menu aria-label "Choose persona", rect [0,275.2,340,644.4]; menu bottom minus tab top = +0.7 px overlap (gap value -0.7; within 8 px). Items (all role=menuitemradio unless noted):
  1. "Long persona name aaaa... / Default persona", aria-checked=true, data-part=chat-sheet-item, data-kind=button, data-sheet-initial="" (this is the default entry)
  2. "Ann" false; 3. "Bea" false; 4. "Long persona name aaaa..." (named, no sub label) false; 5. "Persona settings" role=menuitem, data-part=chat-persona-settings, no aria-checked. No item has an aria-label attribute.
  Menu ends with "Persona settings". Document scrollWidth 411 = innerWidth 411.
- Observation: the default entry (checked) and the label on the tab are the same persona (Long); consistent.

### Step 2/3 Bea in chat 1
- Tap Bea: reads (via DOM, taken right after the touchEnd reply, then +300 ms, +1500 ms): `menu:false, tab:"as Bea", activeElement.dataset.part:"chat-composer-persona", aria-expanded:false` at all three times. Screenshot s11-bea.png (tab "as Bea", menu closed).
- Reopen (a1-reopen-after-bea.json, s12-reopen-bea.png): tab "as Bea"; items aria-checked: default entry false, Ann false, **Bea true**, Long(named) false. Exactly one true.
### Step 4 sequence in chat 1 (each: tab text and aria-checked after re-open; pick reads at +0/+300/+1500 all identical: menu closed, active element = tab)
- Ann: tab "as Ann"; checked: default false, Ann TRUE, Bea false, Long false (a1-reopen-after-ann.json, s13-ann.png).
- Long (the named 4th item): tab "as Long persona name aaaa..." ; checked: default entry FALSE, Ann false, Bea false, named Long TRUE (a1-reopen-after-long.json, s15-long-menu.png, s14-long.png). Truncation (a1-trunc-long.json): tab width 288 px = 70.07% of innerWidth 411 (composer 411.4); inner span text-overflow ellipsis, span scrollWidth 585 vs clientWidth 214; tab scrollWidth 288 = clientWidth 288; document scrollWidth 411 = innerWidth (no horizontal scroll). Screenshot s14-long.png: tab reads "as Long persona name aa..." with chevron. Drop-up item shows the whole name wrapped on three lines (item heights 96 px; s15 and s10 screenshots).
- Bea again: tab "as Bea"; checked: Bea TRUE only (a1-reopen-after-bea2.json, s16-bea2.png, s17-bea2-menu.png).
### Step 5 (mandatory) chat 2 (C664 N300), reached through Back (sidebar with recent-character strip) then the strip avatar
- Chat 2 first open: tab "as Long persona name aaaa..." (the default persona, not Bea); drop-up default entry checked true, others false (a1-chat2-first.json, a1-chat2-menu-before.json, s19-chat2.png).
- In chat 2 explicitly chose Ann: tab "as Ann" at +0/+300/+1500; re-open: Ann TRUE only (a1-chat2-menu-after-ann.json, s20-chat2-ann.png).
- Back to chat 1 (via sidebar strip avatar): tab "as Bea"; drop-up: Bea TRUE only (a1-back-chat1.json, a1-back-chat1-menu.json, s21-back-chat1.png). Note: one intermediate strip tap re-selected chat 2 (the strip lists the current character first), so chat 2 was visited once more before chat 1: tab "as Ann", Ann checked only (a1-back-chat1.json first block, s22). Sequence of observations: chat2 Ann -> chat2 Ann (re-entered) -> chat1 Bea -> chat2 Ann.
- Back to chat 2 final: tab "as Ann", drop-up Ann TRUE only, others false (a1-final-chat2.json, a1-final-chat2-menu.json, s23-final-chat2.png, s24-final-chat2-menu.png).
### Step 6 mismatch label vs aria-checked
- Checked at every step above (chat 1: default, Bea, Ann, Long, Bea; chat 2: default, Ann, Ann again; chat 1 again). In every read the tab text and the single aria-checked=true item agreed. Mismatch observed: none. No step reproduced "as X" with aria-checked on a different item.

### Other observations (not in the brief, recorded only)
- The existing last message in chat 1 shows author label "Long persona name aaaaaaaaaaaaaaaa..." with avatar "L" at all times, including after choosing Bea in the tab (s11-bea.png, s14-long.png).
- Back in the chat header opens a sidebar (not Home); Home is reached from the sidebar. The strip lists the current character first.
- Persona state left in the app: personas Ann, Bea, Long(60 chars); default persona = Long; chat 1 override Bea; chat 2 override Ann. New chat screen preference ON. App left installed, no pm clear.

## Cleanup
- reverse --remove tcp:6315 exit 0; forward --remove tcp:6316 exit 0; reverse --list empty; net-status `wifi_enabled=off associated=no validated=no`; mock killed by PID 23988 (stdout task ended, ports free); pushed file removed by exact name.
- Files in runA include helper scripts (cdp.mjs, fc.mjs, lib.ps1, *.js) and screenshots s*.png (all read: s0, s1, s3, s4, s5, s6, s7, s8, s9, s10, s11, s14, s18-after-back, s23b, s24; the rest were not opened but the DOM reads accompany them).
