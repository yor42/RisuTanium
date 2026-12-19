# MC entries from studioflake (flaky unit shard 1 teardown, #2313)

Block MC-13730..MC-13739 (lane A). Lane A folds these into Maintainer-Context.

### MC-13730 — Studio tests settle or replace the stub-module loader import, 2026-12-20

A Studio test that selects a module stub makes the detail call `requestStudioModuleLoad`, which imports `process/moduleLoader` (most of the app) without anything awaiting it. When the test file ends first, that import lands after the environment teardown and Vitest reports `EnvironmentTeardownError` against whichever file ran last. A test that does not assert on the real load path mocks `src/ts/process/moduleLoader` with a refusal (`StudioDetail.moduleToggles`, `StudioTogglePreview.module`). A test whose assertion is that the real load path writes nothing (`Studio.noWrite`) keeps the real loader and waits in `afterEach` until no stub id is loading. A path is mocked once per file, never twice.
