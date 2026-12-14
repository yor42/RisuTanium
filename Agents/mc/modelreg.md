### MC-11830 - #2032: model-data downloads default off for a new profile, on after the first-run provider choice, 2026-12-14

- Tag: maintainer decision (AskUserQuestion in the modelreg ticket session). Related: MC-11791, MC-280, MC-350, #2032.

**Rulings.** (a) A profile with no saved `dynamicModelRegistry` that already finished first-run setup keeps the earlier default of on (`??= didFirstSetup === true`); a saved true or false is never touched. (b) Every provider the first run offers except set-up-later (claude, openai, gemini, openrouter, horde) turns it on when setup finishes; set-up-later and Skip leave it off. (c) No new copy: the Settings help text already discloses the downloads, so no `en.ts` keys. Stored key and type are unchanged (boolean, no migration, `.bin` lossless).

**Consequence.** The flag is read once at boot, so the first download happens on the next boot or on the Refresh model data button, not at the moment of the choice.
