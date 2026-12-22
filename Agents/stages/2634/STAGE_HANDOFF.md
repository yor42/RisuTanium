# Stage handoff: #2634 (batch H-4 ports), branch claude/optionals4

State: implemented, Gate 1 and Gate 2 passed (editorial only), PR opened from this branch.

Decisions: MC-14925..MC-14929 in Agents/mc/optionals4.md. Follow-up: #2684 (classic paste).

Items
1. Lua `getCharacterFirstMessage(id, index)` and last-message fallback via `firstMessageOf` (scriptings.ts; wiki Lua reference). No duplicate declarations existed in the fork.
2. HypaV3 modal-header: class-only wrap fix; DOM unchanged.
3. Plugin load-order drag in SettingsShell Arrange mode (`movePluginTo` in pluginOrder.ts, PluginsShellPage, PluginRow). The legacy PluginSettings.svelte has no drag.
4. Classic chat media drop: new `src/ts/process/files/composerDrop.ts` shared with ShellComposer; DefaultChatScreen composer row accepts drops.
5. getFileSrc: no change. The fork has no service worker or blob cache since #265 stage 4d; a guard test in globalApiNodeAssetRoute.svelte.test.ts pins empty-then-recovered reads.

Tests: targeted vitest per item green; red-before-green evidence in the coder reports (TEMP, not durable). Wasmoon-importing suites could not load locally; CI is the full run.

Open: the 320/360 px HypaV3 header look is unmeasured in a browser (jsdom has no layout); check on a device or CDP if desired. After merge: the upstream `git merge -s ours` PR and Agents/Upstream-Merges.md list this port (MC-2341).
