# Stage handoff: #2461, #2458, #2715 (sizing, documents only)

- **Done:** sizing of the three issues. No application code, nothing run.
- **Decisions:** MC-17390 to MC-17395 in `Agents/mc/schedsize.md`. 17396 to 17399 are unused.
- **Files:** `SIZING.md` (start here), `check1.md` (the independent check of the draft).

## Next: #2715 with the #2458 log fix

Start from a main that has #3058 part 1 (PR #3112, merged as d495346ee), after the maintainer was asked (MC-3622). Tier 1, one plan, Gate 2 by `opus-reviewer`.

1. Read `SIZING.md` sections 2 and 3, then `requestPluginPermission` in `src/ts/plugins/apiV3/v3.svelte.ts`, `src/ts/process/mcp/autoApprove.svelte.ts` (the model for the file and its clearing) and the `runner-plugin-model` skip in `src/ts/process/utility/schedules/scheduledRun.ts`.
2. First try a made-up plugin with a fake provider in the real runner. If its answer doesn't arrive there, stop and tell lane A: the size is then wrong.
3. Keep these: only a press by the user allows a plugin; the permission is bound to the script's hash and never exceeds what the plugin has in that browser; the runner reads it before `loadPlugins()`; other pages ask as today; an unreadable file allows nothing and is kept.
4. Log fix: one entry for a Deny and one for a timeout, on the server and the desktop. The log screens of 0.1.3 to 0.1.6 show a new value as an empty text, so only the new version needs a text for it.
5. The PR closes #2715 and #2458 (MC-17393: "After that #2458 is done").

## Then: #2461, desktop, then server

Tier 2, `SIZING.md` section 1. Three things that are easy to miss: closed characters are placeholders by default, delete cards have no fingerprint, and undecided cards block new ones at 3.

## Open

- Not traced: two pages and the sync folder with an applied change; whether 0.1.3 keeps a reply's cards.
