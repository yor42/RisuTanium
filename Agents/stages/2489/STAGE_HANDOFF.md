# Stage handoff: #2489 (T20 shared model picker)

PR: branch `claude/portG` (Closes #2489; Refs #2448, #2150). Records: `Agents/mc/portG.md` (MC-14474..14477). Upstream: 406b2e572, 3afabe771, 1d54e23ab, 09906a56d (hand port).

Architecture: `ModelGridSource` registry (`modelGridSources.ts`) + `ModelGridPicker.svelte`; model list cache with TTL/limit/in-flight sharing in `modelGrid.ts`; BotSettings renders one picker per provider. Persisted: `openrouterRequestModelName`, `openrouterInputMode`, `nanogptInputMode` (migration: manual when a model is set without a name), preset field `openrouterRequestModelName`; registered in `PRESET_RECORD_FIELDS`, settings `.rtb` fields, `fieldClass`, `chatRowInertKeys`. Nine i18n keys renamed to `modelGrid*` in en + 7 locales.

Intentional guard changes: `presetNullishKeys` T1 (MC-14476), `chatRowInertKeys.test.ts` count 75 to 78, `providerMatrix.test-helpers.ts` OpenRouter golden `['pending','loaded']` to `['loaded']` (one grid mount).

Left out by decision: Studio preset-form name sync (MC-14475), `connectionEditor` (upstream keeps the mode on key clear), `upstreamPresetMirror.ts` (pinned before 3afabe771).
Proposed known limitation (not accepted by the maintainer): unreadable wrapped key shares the empty-key cache id for up to 10 minutes (MC-14477).
