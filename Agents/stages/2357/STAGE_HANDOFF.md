# #2357 stage handoff
- PR: claude/vertextoken (Closes #2357). Decisions: MC-13770, MC-13771 in Agents/mc/vertextoken.md.
- Changed: src/ts/process/request/google.ts (`useGlobalVertexAuth` = Vertex format and no customURL gates the key read and the token mint); requestTarget.request.test.ts (two regression reproducers, Vertex token and blank-key Gemini fallback, custom model and reverse proxy, fail on base); google.ts also sends an empty key, not the global Gemini key, when a route with its own url has a blank key.
- Tests: src/ts/process/request/ 64 files, 1563 tests pass.
- Unresolved: none known. Next stage: none.
