# MC block 6160-6169 (#1114 investigation session, 2026-12-01)

## MC-6160 (2026-12-01, session; classification)
The classic delete of a non-active preset resets the active index to 0 in upstream's code (`upstream/main` `botpreset.svelte`: `changeToPreset(0)`, splice, `changeToPreset(0, false)`, unchanged since `96ad8b493`, 2023) and in the pre-#148-B1a fork code; B1a kept the three calls. Classified: upstream behaviour, not a regression. Studio's non-active delete keeps the active preset (`removePresetKeepingActive`) by design; its active delete resets to 0 like classic. Whether classic should match Studio is the maintainer's product choice; nothing was changed. See Agents/Findings-2026-12-01-1114-delete-active-index.md.
