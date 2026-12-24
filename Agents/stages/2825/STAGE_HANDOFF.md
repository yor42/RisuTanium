# Stage handoff: #2825 cyclic reactive value refused early

- Change: `plainValue` in `src/ts/storage/store2/codec/normalize.ts` refuses nesting deeper than `MAX_PLAIN_DEPTH` (1000) with the same `CodecInputError` family as the cycle and bigint refusals. A `$state` root returns a new proxy per back-reference read, so the identity check never matches; the cap stops it after 1000 frames instead of a stack overflow (25-34 s).
- Persisted shape, `.bin`/`.rtb` and dirty tracking untouched: only input that would have thrown a RangeError (or nests beyond 1000) now throws earlier.
- Tests: `src/ts/storage/tests/store2/normalizeCycle.svelte.test.ts` (red before the fix: RangeError; cyclic reactive refused < 1 s, cyclic plain refused, shared acyclic references copy, 1000-deep nesting accepted and 1001 refused). Also run: codecStability, presetOpenrouter.
- Decisions: no maintainer decision, so no MC entry. Chosen over proxy unwrapping because unwrapping needs Svelte internals and the cap also covers any other fresh-identity wrapper.
- Gate 2: critical contract (normalization for persisted writes); opus-reviewer.
- Gate 2 round 1 [REJECT] S1: 256 narrowed input accepted before (engine ceiling ~3,200 cold to ~3,700 warm object levels in Node, ~half via toJSON), including upstream open-schema fields. Remediation: cap 1000, below the ceiling with margin; test pins 1000 accepted and 1001 refused. Android WebView ceiling not measured (same V8 default stack); owed if the maintainer wants it.
