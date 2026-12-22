### MC-15200 — #2471 is widened to a Tier 2 re-port of the Svelte state-link patch, 2026-12-22

Kind: product ruling

**Maintainer answer** (AskUserQuestion, "Re-port the patch here (Tier 2)"). The fork serves a patched Svelte proxy runtime (patches/svelte-5.57.3, MC-1391) whose plugin refuses any other Svelte version, so the upstream bump to 5.61 cannot land as a lockfile change. The bump and the re-port of the patch onto svelte 5.61.1 ship in one PR, with a designer plan, Gate 1 and Gate 2 by opus-reviewer (dirty-dependencies contract). Related: #2471, MC-1391, MC-1548.

### MC-15201 — svelte is pinned exactly and dependabot ignores it, 2026-12-22

Kind: product ruling

**Maintainer answer** (AskUserQuestion, "Pin 5.61.1 + dependabot ignore"). `package.json` pins `"svelte": "5.61.1"` (upstream has `^5.61.0`) and `.github/dependabot.yml` ignores `svelte`. Every later Svelte bump is a deliberate ticket that re-ports `patches/svelte-*`. Note for the `-s ours` merge record: this differs from upstream on purpose.

### MC-15202 — The four Agents/Tools files that name the patch are updated in the same PR, 2026-12-22

Kind: product ruling

**Maintainer answer** (AskUserQuestion, "Yes, update all four here"). apply-cost/vite.config.mjs, ltm-eval/s4/vitest.s4.config.ts, device/apk-provenance.ps1 and save-gen/dirty-hook-cost.bench.mjs take the new folder path and marker so they keep working after the rename. Path and marker edits only.

### MC-15203 — Device rows gate the Svelte re-port: PC production row and Note 9 row, 2026-12-22

Kind: product ruling

**Maintainer answer** (AskUserQuestion, "PC row + Note 9 row"). A dead write hook is a release blocker (MC-1337), so before merge a production build on the PC (synthetic profile) and a Note 9 APK (synthetic data) each show the hook live and an edit surviving a restart, in addition to full PR CI.

### MC-15204 — The patch does not record initial_source proxies; a pending or discarded fork() is an accepted limit, 2026-12-22

Kind: scope cut

Gate 1 round 1 (E3). Svelte 5.61 proxies an untouched key's old value on first write (`initial_source`); that proxy gets no record and no link, which keeps 5.57.3 semantics. A write into it while a `fork()` is pending, or after one is discarded, would not be reported. The app calls no `fork()`. Deferred part: record those proxies if `fork()` is ever adopted; the follow-up is filed then, not now.

### MC-15205 — Svelte 5.61 behavior changes are met by test updates plus one ChatBody read, 2026-12-22

Kind: scope cut

CI on the first push found tests pinned to 5.57.3 behavior. Test-environment shim: only Svelte's own transition runtime sees `Element.prototype.animate` (zero-duration no-op), components still see it absent. D1 (focus teardown) and the lore teardown-scan tests now pin the 5.61 behavior; the translator Google row stubs fetch and drains its work. One app change: `ChatBody.svelte` reads `gatePending` in `sanitizeInput`, because 5.61 no longer re-runs a held derived on every upstream invalidation and a gate flip could leave a held streaming chunk with no timer. Deferred part: no audit of every derived for the old re-run quirk beyond a comment/keyword search (the investigation found no other candidate); a follow-up is filed only if a failure shows one.
