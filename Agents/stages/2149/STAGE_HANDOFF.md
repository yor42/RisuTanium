# #2149 stage handoff

Change: `ShellComposer.svelte` (ring around the stop square, `data-stage` / `data-auto` colors from the `--color-hue-*` tokens, stage text in the button `title`), new `src/ts/chatShell/composerStage.ts` (+ test), 6 `chatShellStage*` keys in `en.ts` and the 7 other locales, tests in `ShellComposer.svelte.test.ts` and `spinnerCss.test.ts`.

Tests: 284 files / 3674 tests green (ChatShell, chatShell, spinner CSS, lang, sharedTokenConsumers); `pnpm check` 0 errors. Visual: isolated render, `evidence/contact-390.png` and `contact-1280.png` (before rows, then after rows: stages 1, 2, 3, 4, 0, auto, rotated).

Open: live-app PC row and a phone row not run (PR is `Refs #2149`); no visible stage label.
