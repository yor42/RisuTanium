# Stage handoff, #2313 (claude/studioflake)

- Cause: `StudioDetail.svelte` effect calls `requestStudioModuleLoad` for a selected stub; it does `await import('process/moduleLoader')` unawaited by tests. Instrumentation showed the call fires in `StudioDetail.moduleToggles`, `Studio.noWrite`, `StudioTogglePreview.module` only (other stub-using Studio files mock the loader or never select a stub).
- Change (tests only): moduleToggles and TogglePreview mock the loader with `{kind:'refused'}`; noWrite waits for `isStudioModuleLoading` of both stub ids to clear in `afterEach` (its assertion is on the real load path, so it is not mocked). MC-13730.
- Evidence: three files pass 3 consecutive runs (35 tests). The teardown error did not reproduce on the base in isolated runs (it needs shard load), so no red-before; cause is shown by mechanism, not by reproduction.
- Next: merge on green CI; watch shard 1 for recurrence.
