# Stage handoff: #2984, speech servers and device voices on Node pages

PR #3013, branch `claude/nodevoice`. One stage; nothing of #2984 is left for a later one.

## Decisions

Rulings MC-16690 to MC-16698 in `Agents/mc/nodevoice.md` (MC-16699 is unused). Sizing and plan with all amendments are in this folder.

- A speech connection can carry `settings.route: "server"` in `consent/voice-profiles.json` (still version 1). Without it the browser sends. New connections get it, saved ones do not, and no reading tries a second route.
- The server route is the existing `/proxy-library`. `server.cjs` is unchanged and `/proxy2` stays ruled out.
- The voice picked for a missing device voice is in `localStorage` only (`risutanium.speech.browserVoices.v1`).
- On Node pages only installed voices are listed and speak. The adapter waits up to 2 s in all for an installed voice, because Chrome lists its online voices first. It sets a default voice itself only while an online voice is listed.

## Main files

- Speech: `src/ts/process/utility/speech/` (`adapters/nativeSpeech.ts`, `voiceAdapters.ts`, `voiceUiEntry.ts` and the browser voice store)
- Screens: `src/lib/Utility/BrowserVoicePicker.svelte`, `UtilityReadAloud.svelte`, `src/lib/Manager/ManagerAssistantVoice.svelte`, `ManagerVoiceProfileForm.svelte`, `ManagerVoicesDialog.svelte`
- Texts: `src/lang/*` (16 strings in 8 languages)

## Checks

Gate 1 accepted in round 2. Gate 2: round 1 editorial, round 2 rejected (four findings, fixed), round 3 editorial on `db49ba28a`, with CI green on that commit. After it only main and records were added. Browser rows on Chrome 159 passed. Not run: Safari, Firefox, and https ended by `server.cjs` itself.

## Open

- #3012: a voice without a voice name can switch to a speech server without a confirm in the apps.
- The limitations in the PR text need no follow-up issue.
- Known and accepted: if Chrome first listed its voices offline, its own default can be an online voice after the network returns, until a reload (limitation 8 in the PR).

## Traps for the next change here

- A storage test must replace the whole `localStorage` object. In jsdom on Node 24 a spy on `setItem` stores an item instead. `NODE_OPTIONS=--no-experimental-webstorage` repeats this on a newer Node.
- A new component that passes `data-part` through props belongs in `FORWARDING_COMPONENTS` of `src/ts/themePack/areaParts.test.ts`.
- A browser check that presses a button right after Utility opens misses it: the opening movement still shifts the page.
