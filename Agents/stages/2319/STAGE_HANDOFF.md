# STAGE_HANDOFF #2319

- Change: `requestChatDataByFormat` in `src/ts/process/request/request.ts` returns `{type:'fail', noRetry:true, result: language.utility.customModelNotFound}` when the unpinned `xcustom:::` identity has `url === undefined` (no custom model owns the id), before any send. Known models without a connection keep the relative path. Pinned requests have their own gate.
- New key `utility.customModelNotFound` in en.ts and the 7 locales (translator; localeParity passes).
- Test: `requestTarget.request.test.ts` now asserts zero network calls and the fail result for `xcustom:::ghost`; red with the gate removed.
- Leftover: a user-configured fallback model list still runs after the refusal (explicit user choice, not a silent fallback).
