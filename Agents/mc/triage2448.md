# Upstream triage #2448 rulings (2026-12-21)

Source: maintainer AskUserQuestion answers in the #2448 ticket session, 2026-12-21. MC block 14270..14279 (14274..14279 unused).

### MC-14270 — Upstream sionyw account stack is skipped for good, 2026-12-21

Kind: product ruling

- Tag: upstream, account. Question: adopt, port or skip upstream's sionyw account work (login popup, single-flight refresh, keypair DB, Drive saves, Realm removal, device login, risuailocal deep link, logout revoke, username).
- Ruling (maintainer, "Skip for good"): none of it is ported. It stays recorded as SKIPPED in the `-s ours` merge. The fork keeps MC-080, MC-087 and MC-092 (RisuAccount, Drive removed); a later account login would be a new decision and design under MC-350 and MC-477, not a cherry-pick.
- Applies at: the `-s ours` merge PR for upstream `95b12369d` (Agents/Upstream-Merges.md).

### MC-14271 — Plugin V3 API: field-filtered getDatabase with patchDatabase, and the plugin embedding API, are wanted, 2026-12-21

Kind: product ruling

- Tag: plugins, upstream. Question: port upstream's getDatabase field filters plus patchDatabase (13 commits) and the plugin embedding API (new `embedding` permission)?
- Ruling (maintainer): both are ported, as hand ports over the fork's setDatabase, markCharacterForSave and permission machinery (not cherry-picks). The patchDatabase port is Tier 2 (critical contracts: dirty tracking, persisted read/write, permission order); the embedding API adds a plugin permission and consent copy (en.ts key plus 7 locales).
- Applies at: tickets T16 and T17 of Agents/stages/2448/TRIAGE.md.

### MC-14272 — Upstream features selected for porting: truncated-generation badge, token breakdown, shared model picker, bookmark sort, 2026-12-21

Kind: scope cut

- Tag: upstream, ui. Question: which of the larger upstream UI features to port.
- Ruling (maintainer): port the truncated-generation badge, the input token breakdown by prompt source, the shared model picker for OpenRouter-like providers and the bookmark sort by message order. Not selected and therefore skipped by this triage only: message button layout, corner roundness slider and radius tokens, folder settings dialog, iOS 1px rest, confirm before leaving, HypaV3 max-memory breakdown. Deferred, not rejected: a later ticket may re-open any of them; no follow-up issue is filed by this triage.
- Applies at: tickets T18, T19, T20, T21 of Agents/stages/2448/TRIAGE.md.

### MC-14273 — Hide All Images: port the leak fix with the themed placeholder; inlay options not now, 2026-12-21

Kind: scope cut

- Tag: upstream, images. Question: scope of the images work.
- Ruling (maintainer, "Hide-images leak fix with themed placeholder"): port upstream's final hide-images state (CSS url, srcset, poster, SVG, escaped function names, themed placeholder) as ticket T15. The inlay format/quality/metadata options (e496e3c30) are deferred: they need an Android-safe encode path, `.rtb` field registration and a parser for untrusted PNG metadata; no follow-up issue is filed by this triage.
- Applies at: ticket T15 of Agents/stages/2448/TRIAGE.md and the `-s ours` merge record for `e496e3c30`.
