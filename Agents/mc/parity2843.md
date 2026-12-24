### MC-15960 — #2843, 2026-12-24: move scripts drop `g` as upstream does (supersedes MC-208 item 5)

Kind: product ruling

- Tag: decision (maintainer ruling 2026-12-24 in the #2843 issue and its staging prompt: "match upstream behaviour for parts 1 and 2 (this reverses MC-208 for the move g flag)"). Date: 2026-12-24. Sweep ref: none.
- Decided: `@@move_top`, `@@move_bottom` and the `<move_top>`/`<move_bottom>` actions act on the first match only, as upstream: the first `g` of the raw flag text (or of the box-off default `g`) is dropped before the flags are cleaned, and an empty result falls back to `u`. This applies in the chat script pass (where a move is an `@@move_` replacement or a move action, whichever branch then runs it, inject included) and in the edittrans pass (move actions only). The Studio regex checks use the same flags. Reason: the real upstream user base is card-heavy, and cards are written against upstream's behaviour; MC-208 was decided before that picture.
- Consequences: a flag text `gg<move_top>` keeps one `g` and stays global, as upstream. A box-off move script compiles with `u`, so a pattern invalid under `u` (for example `\-`) makes that script do nothing, as upstream. The fork keeps resetting `lastIndex` after the test, so a sticky (`y`) move still finds its match at 0 where upstream's would read from the advanced position (accepted, edge case).
- Supersedes: `MC-208` item 5 and its rule "move scripts honour `g`". MC-208's other items stay.
- Related: #2843, `MC-208`, `MC-15962`.

### MC-15961 — #2843, 2026-12-24: the lorebook scan window is not clamped, as upstream (supersedes MC-540 answer 1)

Kind: product ruling

- Tag: decision (maintainer ruling 2026-12-24, as MC-15960). Date: 2026-12-24. Sweep ref: none.
- Decided: the messages a lorebook key scan reads are `messages.slice(length - depth, length)`, with no floor, as upstream. A depth up to the message count scans the last `depth` messages; a depth between the count and twice the count scans only the last `depth - count` (for example depth 5 over 3 messages scans 2); from twice the count on, every message. Depth 0 scans none. The probe's message indexes count from the real first scanned message.
- Supersedes: `MC-540` answer 1 and its first rule ("a scan depth larger than the number of scanned messages scans every message"), and the CHORE-178 fix. MC-540's `@@scan_depth` rules (a non-number or negative value keeps the configured depth) stay.
- Note: the #2843 issue text gives the kept count as `2*length - depth`; the code and tests show `depth - length`.
- Related: #2843, `MC-540`, CHORE-178.

### MC-15962 — #2843, 2026-12-24: Studio compile check without a replacement text reads only move actions

Kind: scope cut

- Tag: decision (orchestrator, derived from MC-15960 to bound this ticket). Date: 2026-12-24. Sweep ref: none.
- Decided: `regexProblems` uses the move flags when the entry has a move action, or an `@@move_` replacement outside edittrans. The Studio regex form and list call it without the replacement text, so there an `@@move_` entry with the flag box off and a pattern valid only without `u` is not reported invalid; the Studio try panel and the engines are exact.
- Deferred part and follow-up: passing the replacement text from the form and list, recorded as a leftover in the #2843 PR. As a scope cut this binds only #2843.
- Related: `MC-15960`.

### MC-15963 — #2843 part 3, 2026-12-24: file S1, loosen the Lua time cap and give a tripped script a way back

Kind: product ruling

- Tag: decision (maintainer answer via AskUserQuestion, 2026-12-24: "File stage ticket (Recommended)"). Date: 2026-12-24. Sweep ref: none.
- Decided: a stage ticket (#2845) sizes a looser 5 s cap and a way back for a tripped script (timed retry or re-enable), keeping some cap so Android cannot hang. The limit value, the retry rule and any setting are that ticket's questions; MC-10440, MC-10442, MC-10731 and MC-10733 stay in force until it rules. "Not now, build later" and "Never, keep as is" were not chosen.
- Related: #2843, #2845, `Agents/stages/2843/SIZING-part3.md`.

### MC-15964 — #2843 part 3, 2026-12-24: file S2, a depth-only guard for low-level nested triggers

Kind: product ruling

- Tag: decision (maintainer answer via AskUserQuestion, 2026-12-24: "File stage ticket (Recommended)"). Date: 2026-12-24. Sweep ref: none.
- Decided: a stage ticket (#2846) replaces the cumulative low-level cap of 50 with a depth-only guard whose limit comes from a Note 9 stack measurement. Normal triggers keep upstream's cumulative 10. MC-208's cap stays until #2846 rules.
- Related: #2843, #2846, `MC-208`.

### MC-15965 — #2843 part 3, 2026-12-24: file S3, an idle-release policy that keeps open Lua chats' globals

Kind: product ruling

- Tag: decision (maintainer answer via AskUserQuestion, 2026-12-24: "File stage ticket (Recommended)"). Date: 2026-12-24. Sweep ref: none.
- Decided: a stage ticket (#2847) changes the 5-minute release of Lua globals (a longer timer, or no release while a Lua-trigger chat is open) and re-runs the #1716 Note 9 memory rows. MC-10691 and MC-10693 stay until #2847 rules.
- Related: #2843, #2847, `MC-10691`, `MC-10693`, `MC-10695`.

### MC-15966 — #2843 part 3, 2026-12-24: the per-mode Lua engine limit is not changed now (S4 deferred)

Kind: scope cut

- Tag: decision (maintainer answer via AskUserQuestion, 2026-12-24: "Not now, build later (Recommended)"). Date: 2026-12-24. Sweep ref: none.
- Decided: the limit of 8 Lua engines per mode, found during the part 3 sizing (upstream keeps one engine per mode; an evicted engine loses its globals), is not changed in #2843 or its stages.
- Deferred part and follow-up: measuring state loss for cards with more than 8 Lua scripts in one mode and adjusting the limit, in #2848 (not scheduled). As a scope cut this binds only #2843.
- Related: #2843, #2848.

### MC-15967 — #2843, 2026-12-24: an edittrans flag text of tags alone gives `u`, as upstream

Kind: product ruling

- Tag: decision (maintainer answer via AskUserQuestion, 2026-12-24: "Include in this PR (Recommended)", after Gate 2 found the difference). Date: 2026-12-24. Sweep ref: none.
- Decided: in the translation pass (`edittrans`) and its Studio checks, a flag text with the box on that holds only tags (for example `<order 1>`, `<cbs>`) gives the flags `u`, as upstream applies the default `g` before stripping the tags. An empty or absent flag text and an off box keep `g`. The chat script pass keeps its rule (tags alone fall back to `g`, also upstream). "Not now, build later" and "Never, keep fork's g" were not chosen.
- Related: #2843, `MC-15960`.
