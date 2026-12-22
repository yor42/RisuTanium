# Stage handoff: #2470 (T1) with rider #2632

One PR, one Gate 1, one implementation, one Gate 2. Branch `claude/t1sec` off origin/main 691c97519.

## What changed
- MCP OAuth helper login (`mcplib.ts`): the sent `state` is kept; a helper `state` that is present (non-null) and differs throws `OAuth state mismatch` before the token request. No state, or null, is accepted (MC-14895).
- MCP SSE (`mcplib.ts`, new `sseEvents.ts`): CRLF, CR, LF line ends, `data:`/`event:` without a space, data lines joined (MC-14896).
- Chat and Gemini stream lines (`chatStreamTransform.ts`, `geminiStreamTransform.ts`): optional space after `data:`, one trailing CR stripped; LF stays the only line end; bare `data:` is not a data line in Gemini (MC-14897). Three rows of `streamTransformEquivalence.test.ts` re-baselined because they pinned the old behaviour.
- Fetch log (`fetchLogResponse.ts`, three wrap points in `globalApi.svelte.ts`): userscript, proxy and plain routes log redacted, byte-capped response text through a pull pump (MC-14899).
- MC entries: `Agents/mc/t1sec.md` (MC-14895..14899).

## Decisions
- Maintainer 2026-12-22: state check only when present; SSE CRLF/space-less parse.
- Maintainer (this session): chat/Gemini multi-line `data:` join is not in this PR, build later (scope cut MC-14898, follow-up #2661).

## Evidence
- Gate 1: round 1 REJECT (S3 event-aware rewrite breaks stored-record replay; verification gaps; S4 tee), plan revised, round 2 EDITORIAL (accepted).
- Gate 2 (opus-reviewer, persisted-read replay contract): EDITORIAL, no substantive finding; differential run origin/main vs working tree over 1,000 synthetic records and 458,106 transform drives identical.
- Red-before-green recorded by the implementers (impl1.md, impl2-result.md in the session's TEMP); mutants: 23 killed, 2 survive (M14a/b, bare CR as a commit point, out of scope under MC-14898).
- `svelte-check`: 0 errors, 9 pre-existing warnings. Targeted vitest green (25 files / 329 tests and 18 files / 234 tests in Gate 2).

## Known limitations (from Gate 2)
- A lone-CR SSE server's last event waits for the next byte (CRLF and LF servers unaffected).
- If redaction shrinks the text by more than the 64 KiB margin, a secret cut at the capture limit can leave a prefix in the local log row.
- The proxy route builds its response without a statusText, so it stays empty there.

## Next
Lane A merges (merge commit) after CI is green, then removes the worktree. The upstream `-s ours` PR lists T1 and the rider's ports; #2661 stays open.
