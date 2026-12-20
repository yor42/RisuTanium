# #2357 stage handoff
- PR: claude/vertextoken (Closes #2357). Decision: MC-13770 in Agents/mc/vertextoken.md.
- Changed: src/ts/process/request/google.ts (`useGlobalVertexAuth` = Vertex format and no customURL gates the key read and the token mint); requestTarget.request.test.ts (regression reproducer, custom model and reverse proxy, fails on base).
- Tests: src/ts/process/request/ 64 files, 1559 tests pass.
- Unresolved: none known. Next stage: none.
