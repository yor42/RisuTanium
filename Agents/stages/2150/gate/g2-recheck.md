[APPROVE]

Checked d613f03c2 vs 99d2fa609 (read-only; git diff, git ls-files --eol, byte tails).

- IrisTurnCards.svelte: the only class change is `disabled:opacity-40` on the state-row Discard button, next to the existing `disabled={readOnly}`. The remaining diff is the read-only/stub-count work Gate 2 described. 21+/4-, CRLF only, 0 bare LF.
- The three test files are CRLF throughout (0 bare LF) and end `})\r\n`. Git diff shows pure additions (no whole-file line-ending churn). Index blobs are LF with w/crlf worktree (autocrlf), the same as base.
- Base endings: SideChatLayer and compactController ended with a newline, and still do. Their worktree CRLF tail matches the base convention.
- IrisTurnCards.liveState.svelte.test.ts: base had NO trailing newline (diff shows `-})` / "No newline at end of file"). It now ends with CRLF. This is a harmless one-line deviation from "match base", and consistent with the other two files. EDITORIAL, no action needed.
- No other stray changes in these four files. The stat shows the same 37-file set (docs, locales, Iris sources and tests) as Gate 2 described.

Not run: tests (the brief asked for a diff and bytes check only).
