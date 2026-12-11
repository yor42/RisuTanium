# #1832 text proposals and URL sweep (Tier 0; nothing here is applied except where marked)

## 1. `src/` upstream URL sweep (source grep only, no requests)

Pattern: `risuai.(xyz|net)`, `kwaroran`, `realm`, `discord.gg`, case-insensitive, excluding tests and `src/lang`.

| Location | Role | Disposition |
|---|---|---|
| `CommunityList.svelte:34-56` (support mailto, Discord, risuai.net) | Upstream community links flagged `upstream: true` (MC-054) | Kept: intentional |
| `Realm/RealmFrame.svelte`, `RealmPopUp.svelte`, `realmUploadUrl.ts`, `characterCards.ts:2977` (realm.risuai.net) | Realm integration (compat) | Kept: AGENTS.md compat |
| `characterCards.ts:53-54` (`sv.risuai.xyz`, nightly) | Upstream hub (compat) | Kept |
| `transformers.ts:24` (`sv.risuai.xyz/transformers/`) | Cache-key namespace, never fetched (code comment) | Kept: changing it would orphan existing cache keys |
| `scriptings.ts:640-642`, `plugins/apiV3/v3.svelte.ts:786-787` | Banned-URL lists for scripts/plugins | Kept: security |
| `SourceDisclosure.svelte:60-61` | Source disclosure, fork entries first, upstream flagged | Kept: intentional |
| `util.ts:699-704` | JSDoc examples of `appendLastPath` | Kept: not user-facing |
| `preload.ts:6` | Code comment | Kept |
| `requests.ts:579-580` OpenRouter `X-Title`, `HTTP-Referer` | App attribution header sent to OpenRouter | **Changed** (maintainer, 2026-12-11): `RisuTanium`, `https://github.com/yor42/RisuTanium`. The approval judge drops these headers on purpose (`approvalJudgeRoute.ts`), unaffected |
| `rpack/LICENSE_MIT` (Kwaroran copyright), `storage/tests/nodeHubStub.cjs` (test stub) | License text; test stub | Kept |
| `templates.ts:223` "modified by Kwaroran" | Preset authorship credit | Kept: attribution |

No other src hit is user-facing upstream wording beyond `en.ts` strings that name "upstream RisuAI" on purpose (compat explanations); none changed.

## 2. Changed in this PR

- `.github/ISSUE_TEMPLATE/config.yml`: link kept (maintainer choice: keep); about text now "If a problem also happens in upstream RisuAI, report it there."
- `src-tauri/risutanium-mime.xml`: comments "RisuAI module/preset/character card" are now "RisuTanium ...". MIME type names and globs unchanged (pinned by `fileAssociations.test.ts`). The Linux deb/rpm package ships this file, so the desktop-file association text changes with the next installer; no data effect.
- OpenRouter headers as above. No `en.ts` key added, so no locale work.

## 3. Release body proposal (`release-desktop.yml:196-205`, not applied: workflow edit is the maintainer's call, and the text depends on MQ5)

```
{{releaseNotes}}

Desktop builds of RisuTanium. The installers are unsigned; the update files are signed with this project's own key.

- Windows: SmartScreen warns about an unknown publisher. Choose "More info", then "Run anyway".
- macOS: the app is not signed or notarized. Right-click the app, choose Open, and confirm.
- Linux: use the AppImage, deb or rpm for your architecture.

Back up your data in Settings, Backup and Files before installing. Coming from upstream RisuAI? See the Migrating from upstream wiki page.
```

Changes against the current body: drops "No release of this fork has been announced yet" (stale once published; a release is itself the announcement), "fork's own key" to "this project's own key", American "notarized", "Back up your data with ..." tightened. The wiki link text matches the page title `Migrating from upstream`. Keep the Android and Docker lines out until MQ5 is answered.

## 4. Wiki copy check (`docs/wiki/`, source of the published wiki via wiki-sync; not applied)

- `Home.md:1` heading "Welcome to the RisuAI wiki" names upstream; proposal: "Welcome to the RisuTanium wiki". Line 3 already says this is a fork wiki. The page links `[[RisuAI Basics]]`; renaming `RisuAI-Basics.md` breaks inbound links, so keep the file name.
- `Migrating-from-upstream.md` exists in source (86 lines), matches the release body link. The published page is UNVERIFIED (no network check made).
- No "not announced", "coming soon", TBD or pre-release wording found in `docs/wiki` (grep).
- MQ5 (are desktop updates, the Docker image and Android all wanted) is still open in a workflow comment, `release-desktop.yml:49-51`; maintainer only.

## 5. Left for the maintainer

`src-tauri/Cargo.toml` crate name `risuai` and `Theme.risuai` are internal identifiers (findings section 3); not changed.
