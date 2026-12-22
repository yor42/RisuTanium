# MC entries from mcfold (records fold of Agents/mc/*.md, 2026-12-22)

Block MC-14840..MC-14844 (lane A). Lane A folds this file into Maintainer-Context. No maintainer question was asked in this session; every entry below is an orchestrator disposition (records), tagged as such, and none changes a ruling.

### MC-14840 — MC-14694's location part is superseded by MC-14760 (nodews-design), 2026-12-22

Kind: scope cut

- Tag: orchestrator disposition (records). Source: MC-14760 as folded (its own text says it supersedes MC-14694 after the maintainer was asked again and kept MC-14760), and lane A's handoff `Agents/Handoffs/laneA-2026-12-20.md` (2026-12-22 conflict line).
- Supersedes, in the part named here, MC-14694 ("The Node assistant workspace lives under an operator-set root outside save/, one subfolder per assistant"): the location part. MC-14760 (nodews-design, #2457 and #2460) places the workspace root under `save/`, its root overridable by the operator. MC-14694's other parts (one subfolder per assistant, unreachable through key routes, not in `.bin` or `.rtb`) agree and stand. Deferred part: none; the design follows nodews-design. Follow-up issue: #2457.

### MC-14841 — MC-14691's design part yields to nodews-design, and the QW-1 caps answer is withdrawn in favour of MC-14764, 2026-12-22

Kind: scope cut

- Tag: orchestrator disposition (records). Source: the second bullet of MC-14691 as folded (it already states this), and lane A's handoff.
- The ruling MC-14691 chose to design the Node assistant workspace (#2457) inside the S3b/S4a pass. The parallel session nodews-design designs it (`Agents/stages/2457/DESIGN.md`), so MC-14691's design part yields to it; its own deferred part (the workspace build) stays #2457. The QW-1 answer given in the nodes3b4a pass (fixed 1 MiB per file, 64 MiB, 2,000 files) is withdrawn; the maintainer confirmed MC-14764's caps (1 GiB and 10,000 files per workspace, settable by the operator) instead. This entry only makes the supersession findable from the log's index; it does not edit MC-14691.

### MC-14842 — The approve hook (MC-14703) is not the authority seam; S3b owns the cover-level ceiling and the advertised-set rule, 2026-12-22

Kind: product ruling

- Tag: review finding (senior-advisor C6, `Agents/stages/2323/ADVISOR.md`) adopted by an orchestrator disposition. Source: that report, section C6, and lane A's handoff request "record ADVISOR C6 correction beside MC-14703".
- Corrects MC-14703, whose stated purpose is half wrong: the `approve` hook (#2322) carries `onException` and the remote asker only. Grants act at the covers before the asker, so a schedule row cannot narrow a covered call from the asker; reads never reach the covers or the asker, so narrowing reads is a third point, the advertised set. S3b (#2454) therefore owns a cover-level ceiling (root-resolved, consulted in `covered()` and the folder tier) and an advertised-set rule for reads. No later designer cites the hook as the authority seam. `authorityCeiling` is not generalised in the hook ticket.

### MC-14843 — MC-14602's deferred credential classes are issue #2577, 2026-12-22

Kind: scope cut

- Tag: orchestrator disposition (records). Source: lane A handoff (2026-12-22 "filed MC-14602 follow-up", "#2577 filed"); issue #2577 title "Assistant tool reads: deferred credential classes for the global floor (Chromium, Vivaldi, Opera, channels, Thunderbird, application_default_credentials.json, .kdb) (MC-14602)".
- The ruling MC-14602 deferred more browsers and credential files. Its follow-up issue is #2577, open at the time of this fold. Deferred part: those classes; not a "never".

### MC-14844 — Fold of 2026-12-22: id assignment and what stayed unassigned, 2026-12-22

Kind: scope cut

- Tag: orchestrator disposition (records). Source: this fold (`Agents/Maintainer-Context.md`, entries appended in merge order of the record files).
- Ids from block MC-14820..14839 (lane A's request) were assigned in file order: unattended-design-P1..P3 = MC-14820..14822; nodes3b4a-P1..P7 = MC-14823..14829; nodews-design-P1..P4 = MC-14830..14833 (nodews-design merged as #2627 while this fold was open and was folded too). The folded headings were rewritten to the final id and carry an "Assigned MC-N at fold" line; no other entry text was changed. `runnowfix.md` held no entry and was deleted.
- Left unassigned and folded under their placeholder headings, outside this request's scope: d0design-P1..P8 (8 entries, block exhausted in the original file) and 3 guardpick entries headed "MC-(pending, block exhausted)". Neither group matches the log's `### MC-NNN —` heading shape, so the index does not list them until lane A assigns ids. Deferred part: id assignment; follow-up: lane A, next records batch.
