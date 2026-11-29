# #992 stage handoff: decision-model emotion method (S1-S5, one PR)

Branch claude/992-decision-method from origin/main 871a577e9. Gate 1 passed round 2 (r1 REJECT fixed); Gate 2 passed round 2 (r1 REJECT on test teeth fixed). Decisions: Agents/mc/992.md (MC-5260).

Changed: src/ts/process/emotionDecision.ts (+test) pure helper; index.svelte.ts branch for emotionProcesser 'decision'; database.svelte.ts type; drive/backuplocal.ts export copy resets 'decision' to 'submodel'; OtherBotSettings.svelte option and notes; en.ts + 7 locales (7 keys); docs/wiki/Settings-Other-Bots.md; tests (62 in the six new/changed files, localeParity passes).

Not verified: Android native abort of the request; real-network behaviour (no paid leg run; mock-based contract only); Note 9 behaviour (offline, timeout, background); CI.

Next: lane A merges on green CI; Note 9 row through lane A; an optional paid leg only after lane A confirms it. Close #992 with the PR's own keyword.
