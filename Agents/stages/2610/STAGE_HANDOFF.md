# Stage handoff: #2610, #2459, #2986 (sizing, documents only)

- **Done:** sizing of push notices for the Node server. No application code, nothing run.
- **Decisions:** MC-17380 to MC-17386 in `Agents/mc/approvesize.md`. 17387 to 17389 are unused.
- **Files:** `SIZING.md` (start here), `check1.md` (the independent check).
- **#2610:** nothing to build (MC-17380). Closing it needs the maintainer's yes; the question must say that a run waits only on a schedule set to "Pause and ask me".

## Next: #2459, push with waiting questions and blocked steps

Start after #3058 part 1 is merged and the maintainer was asked (MC-3622). Tier 2.

1. Read `SIZING.md` sections 3 and 4, then N/schedulePauses.cjs (`create`, `again`), N/scheduleOutbox.cjs (`appendOnce`), S/pageCanNotify.ts and S/pauseNotify.ts (N = `server/node`, S = `src/ts/process/utility/schedules`).
2. Check on the merged main what #3058 changed in `ScheduledRunsSection.svelte`, `ScheduleRunCard.svelte` and `scheduleRunRule.ts`.
3. Build the encryption first, against the RFC 8291 example, then the server part with a fake push service, then the page.
4. Keep these: the service worker has no `fetch` handler and is registered only after a press; a push never carries a file name, an argument or a token; push addresses are https and public only, whatever `RISU_PROXY_ALLOW_PRIVATE` says, and addresses written as numbers need `literalHostKind`, because the checked lookup never sees them; a failed push never changes the runner's answer; no contact address of the user in the sender's token.
5. No request to a real push service from a session. The one real check on a phone needs the maintainer's yes.

Then #2986, `SIZING.md` section 5. Ask the maintainer first: the size is about twice what they were told, and the per-device reminder switch needs a ruling.

## Open

- Whether an iPhone is at hand for a check.
- Read in the source, not seen: a phone answers a waiting question.
