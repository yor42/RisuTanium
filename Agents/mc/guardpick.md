### MC-14170 — Ticket guardpick (#2428), 2026-12-21: Wi-Fi window on a leased Note 9 is a standing rule, capped at 60 minutes, restored by a close verb and checked at lease release

- Tag: decisions (maintainer, AskUserQuestion in the guardpick session). Kind: product ruling (security). Date: 2026-12-21. Sweep ref: none.
- Source: the maintainer's answers to the guardpick session's #2428 design questions. Tracker #2150.
- Alternatives rejected: a per-run maintainer-approved window file like `--scope-file` (the issue text's "declared in the dispatch or session brief"; the maintainer chose a standing rule instead); 30-minute and 2-hour caps; restore as a runbook step only, with no lease-release check.
- Related: `MC-1666`, `MC-3773`, `MC-2776`, `MC-14171`.

**What was decided (maintainer).**
1. Standing rule: a run that holds a live lease on a Note 9 playground serial may open a Wi-Fi window without asking the maintainer each time. This replaces, for Wi-Fi windows, the per-run maintainer ruling that live-checks.md asked for (MC-3773).
2. One window lasts at most 60 minutes. A longer run opens a new window.
3. The guard records the prior Wi-Fi state when a window opens. A close verb restores that state and reads it back. Lease release refuses while a window on that serial is still open, and any guard call on that serial after the window's end first restores the prior state.
4. The guard still refuses `svc wifi enable` outside an open window, on the Fold 7, the Tab S9 and every unidentified serial.

### MC-14171 — Ticket guardpick (#2428), 2026-12-21: no Wi-Fi window on the Tab S9 in this ticket

- Tag: decisions (maintainer, AskUserQuestion in the guardpick session). Kind: scope cut. Date: 2026-12-21. Sweep ref: none.
- Source: the maintainer's answer "Not in this ticket, build later".
- Deferred: a Wi-Fi window on the Tab S9 behind a maintainer scope file. Follow-up issue #2437. Not a "never": a later ticket may build it.
- Related: `MC-14170`, `MC-2776`.

**What was decided (maintainer).** #2428 supports Wi-Fi windows on the two Note 9 playground serials only. The Tab S9 keeps refusing `svc` as a restricted serial (exit 95).

### MC-14172 — Ticket guardpick (#2436), 2026-12-21: the SAF folder pick runs through guard verbs, not raw dump-and-tap

- Tag: decisions (maintainer, AskUserQuestion in the guardpick session). Kind: product ruling (security). Date: 2026-12-21. Sweep ref: none.
- Source: the maintainer's answer after the #2436 sizing (`pick` cannot press the tree confirm or the Allow dialog; the 2026-12-20 #1920 run used raw `uiautomator dump` plus `input tap` on located bounds).
- Alternatives rejected: a runbook-only route allowing a filtered raw dump and a tap on the located bounds (the guard could not check which button was pressed).
- Related: `MC-12350`, `MC-1666`, `MC-14173`, `MC-14174`.

**What was decided (maintainer).** On the two Note 9 playground serials, the tree picker's "Use this folder" confirm and the system Allow dialog are pressed by the guard's `pick` verb, each only when the dump proves that screen and a synthetic folder name (fail-closed). `pick` gains a bounded wait for the picker. The ids come from one measuring run that records ids, class and bounds only. Raw `input tap` on picker controls stays outside the rule.

### MC-14173 — Ticket guardpick (#2436), 2026-12-21: picker drawer and toolbar controls may be tapped by resource id on the Note 9s

- Tag: decisions (maintainer, AskUserQuestion in the guardpick session). Kind: product ruling. Date: 2026-12-21. Sweep ref: none.
- Source: the question MC-12350 left open ("whether a toolbar icon of the picker may be tapped is the maintainer's to rule").
- Alternatives rejected: no drawer taps, with the row owed when the picker opens elsewhere.
- Related: `MC-12350`, `MC-14172`.

**What was decided (maintainer).** On the Note 9 playground serials, an agent may open the DocumentsUI navigation drawer and pick a root with `pick --id com.android.documentsui:id/<measured id>`. Taps on picker controls by hand-picked coordinates stay forbidden.

### MC-14174 — Ticket guardpick (#2436), 2026-12-21: the human-pick grant comparison stays owed to the maintainer

- Tag: decisions (maintainer, AskUserQuestion in the guardpick session). Kind: product ruling. Date: 2026-12-21. Sweep ref: none.
- Source: the maintainer's answer on persisted-grant parity between a scripted and a human SAF folder pick.
- Alternatives rejected: treating the app-level `getPersistedUriPermissions` read/write persisted grant as parity without a human pick.
- Related: `MC-14172`.

**What was decided (maintainer).** The automation ships. One comparison row (a human folder pick on a Note 9, compared with a scripted pick through the guard's dumpsys read and the app's persisted-permission list) stays owed to the maintainer as a leftover. Until it is done, scripted SAF rows are labelled as proving the app-level grant only.

### MC-14175 — Ticket guardpick (#2436), 2026-12-21: one raw tap on "Use this folder" in the measuring run only

- Tag: decisions (maintainer, AskUserQuestion in the guardpick session). Kind: product ruling (one run only). Date: 2026-12-21. Sweep ref: none.
- Source: the maintainer's answer before the #2436 measuring run on Note 9 phone 1 (`29f3cde9193f7ece`, lease `guardpick-measure`).
- Alternatives rejected: measuring the tree screen only and shipping the Allow form behind a placeholder; the maintainer tapping by hand.
- Related: `MC-14172`, `MC-12350`.

**What was decided (maintainer).** In the measuring run only, the runner opens the tree picker with a bare `am start` OPEN_DOCUMENT_TREE intent on a synthetic folder, presses "Use this folder" once with `input tap` on the bounds from a filtered dump, records the Allow dialog's ids, class and bounds, then cancels the dialog with Back. This is a recorded deviation from MC-14172 for that run; it widens nothing for later runs.

### MC-14176 — Ticket guardpick (#2428), 2026-12-21: Wi-Fi window error behaviour (late close, owed reset, bad record)

- Tag: decisions (maintainer, AskUserQuestion in the guardpick session; the plan's OQ-3, OQ-4, OQ-5). Kind: product ruling (security). Date: 2026-12-21. Sweep ref: none.
- Source: the maintainer's answers to the designer plan's open items.
- Alternatives rejected: refusing a close after the lease lapsed; opening a window over an owed reset; refusing only the Wi-Fi verbs on an unreadable record.
- Related: `MC-14170`.

**What was decided (maintainer).**
1. `wifi-window close` with the right token still works after the run's lease has lapsed, because restoring is the safe direction. The log records the close after the lapse.
2. A window cannot open while the lease owes a reset.
3. When the guard cannot read or verify a window record, it refuses every call on that serial (fail closed) until the record is repaired.

### MC-14177 — Ticket guardpick (#2436), 2026-12-21: measured picker ids; no drawer taps; proof-based confirm forms on both Note 9s

- Tag: decisions (maintainer, AskUserQuestion in the guardpick session, after the measuring run). Kind: product ruling. Date: 2026-12-21. Sweep ref: none.
- Source: the measuring run on Note 9 phone 1 (DocumentsUI versionCode 29, lease `guardpick-measure`, result `%TEMP%\guardpick\measure-run\measure-result.md`, not committed). "Use this folder" is `android:id/button1` with the quoted folder name in its label and no filename EditText on the screen. The Allow dialog has `com.android.documentsui:id/alertTitle`, `android:id/message` quoting the folder, and `android:id/button1` (right) and `button2` (left). The breadcrumb's `android:id/title` sits under `com.android.documentsui:id/dropdown_breadcrumb`. The drawer's ImageButton has no resource-id.
- Alternatives rejected: a drawer form keyed on a measured content-desc (locale-bound, and root rows would need a text allowlist); a second measuring run on phone 2 before the PR.
- Related: `MC-14172`, `MC-14173`, `MC-14175`.

**What was decided (maintainer).**
1. No drawer taps: MC-14173 stays "by resource id only", and the drawer button has none. Before the app opens the picker, the runner pre-seeds the location with a bare `am start` OPEN_DOCUMENT_TREE carrying INITIAL_URI on the synthetic folder, then Back. If the picker still opens elsewhere: Back, stop, and the row is owed.
2. The new confirm forms rely on structural proofs (button1, breadcrumb title, alertTitle id, message naming the synthetic folder), never on bounds, so they fail closed on another layout. Phone 2's first scripted pick is recorded as its check.

### MC-14178 — Ticket guardpick (#2436, #2428), 2026-12-21: synthetic folder names for the confirm forms; two PRs, #2436 first

- Tag: decisions (maintainer, AskUserQuestion in the guardpick session, after lane A's D-8 requirement). Kind: product ruling (item 1, security); scope cut (item 2: ordering only, #2428 follows in its own PR from this session). Date: 2026-12-21. Sweep ref: none.
- Source: lane A's message (D-8 of #1920 S1b is #2436's acceptance row; PR #2435 is held until D-8 passes) and the #1920 S1b plan (`saf_selftest` needs the folder leaf to be exactly `RisuSafSelftest`).
- Alternatives rejected: the `adbg-synth-` prefix only (D-8 would stay owed and #2435 held); one PR for both tickets.
- Related: `MC-14172`, `MC-14177`.

**What was decided (maintainer).**
1. The guard's tree-confirm and Allow forms accept a folder named `adbg-synth-*` or exactly `RisuSafSelftest`, as a fixed list in the guard. Any other name needs a guard change.
2. This session ships #2436 first in its own PR, with #1920 S1b D-8 as the acceptance device row. #2428 (Wi-Fi window) follows in a second PR built on the first after it merges.

### MC-14179 — Ticket guardpick (#2436), 2026-12-21: the Allow press is bound to the folder by a chain to the guard's own tree-confirm tap

- Tag: decisions (maintainer, AskUserQuestion in the guardpick session; plan OQ-A1). Kind: product ruling (security). Date: 2026-12-21. Sweep ref: none.
- Source: the measuring run's Allow dialog (`M6.xml`): `android:id/message` quotes the calling app's label, not the folder, so the dialog alone cannot prove which folder is granted. This corrects MC-14177's source line ("message quoting the folder").
- Alternatives rejected: an extra guard-driven measuring run of the dialog text before PR 1 merges, followed by an exact-text proof.
- Related: `MC-14172`, `MC-14175`, `MC-14177`, `MC-14178`.

**What was decided (maintainer).** The guard presses Allow only right after its own proved "Use this folder" tap on an accepted folder: same serial and folder, at most 15 s old, used once, and that tap must be the last action line in the log. The Allow screen's own structural proof still applies. The first scripted Allow (#1920 D-8) also records the dialog's title and message, as input for a later tightening.

### MC-(pending, block exhausted) — Ticket guardpick (#2436), 2026-12-21: guard enforcement against coordinate taps on the picker is not in this ticket

- Tag: decisions (maintainer, AskUserQuestion in the guardpick session; plan OI-1). Kind: scope cut. Date: 2026-12-21. Sweep ref: none. The id comes from lane A's next block for this session.
- Deferred: refusing raw `input tap` and `locate-shot` + `tap` on Note 9s while a DocumentsUI picker is in front. Follow-up issue #2439. Not a "never".
- Related: `MC-12350`, `MC-14172`, `MC-14173`.

**What was decided (maintainer).** PR 1 enforces only its own confirm forms and closes the `pick --id` container hole. Coordinate taps on picker controls stay forbidden by rule on the Note 9s and are not enforced by the guard in this ticket.

### MC-(pending, block exhausted) — Ticket guardpick (#2436), 2026-12-21: the Allow press folds into the tree-confirm call

- Tag: decisions (maintainer, AskUserQuestion in the guardpick session; plan OI-2). Kind: product ruling (security). Date: 2026-12-21. Sweep ref: none. The id comes from lane A's next block for this session.
- Source: Gate 1 rounds 1 and 2 on the two-call chain (a saved chain record and its checks).
- Alternatives rejected: a separate Allow call bound by a saved chain record (plan r4 as written).
- Related: `MC-14179`, `MC-14172`.

**What was decided (maintainer).** Reading of MC-14179: the guard's own read-only dumps after its tree-confirm tap do not break "that tap must be the last action". One guard call presses "Use this folder", re-reads the screen, proves the Allow dialog and presses Allow, all in one process. Every screen proof stays. The saved chain record is dropped.

### MC-(pending, block exhausted) — Ticket guardpick (#2436), 2026-12-21: folder_pick passes EXTRA_INITIAL_URI so D-8 can run fully scripted

- Tag: decisions (maintainer, AskUserQuestion in the guardpick session after the D-8 run). Kind: product ruling. Date: 2026-12-21. Sweep ref: none. The id comes from lane A's next block for this session.
- Source: the #1920 S1b D-8 run on Note 9 phone 1. The guard form `pick --confirm folder` pressed "Use this folder" and Allow. The picker had opened on the Downloads root, so the returned tree came through the Downloads provider, and `folder_pick` correctly refused it with `provider-unsupported`.
- Alternatives rejected: the drawer route (the drawer button has no resource id, MC-14177.1); a real-finger D-8.
- Follow-up: #2446 (app change in #1920's code, not in this guard PR). Related: `MC-14174`, `MC-14177`.

**What was decided (maintainer).** The app's tree-picker intent sets `EXTRA_INITIAL_URI` so the picker opens in Internal storage. The #1920 owner decides whether this applies to a measure build only or always. After that, D-8 reruns fully scripted through the guard.
