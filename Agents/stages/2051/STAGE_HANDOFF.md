# Stage handoff: smalltools (#2041, #2051)

- Branch claude/smalltools. Changed: Agents/Tools/save-gen/make-chat-scene-fixture.mjs (--mock-port, per-character rewritesReplyMarker, header notes), its .accept.mjs (3 new checks), Agents/mc/smalltools.md, this file.
- Tests: `node Agents/Tools/save-gen/make-chat-scene-fixture.accept.mjs` ALL PASSED. No app code changed, so no pnpm check.
- #2041: fixed both items. #2051: source trace only (system sheet decides; app has no clash hook); no code change; no device run.
- Next: Gate 2 review, PR, maintainer answer on #2051.
