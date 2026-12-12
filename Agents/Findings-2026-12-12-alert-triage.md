# #1893 — triage of the open security and quality alerts, 2026-12-12

This file records findings only. No dependency, alert or application code was changed. Related: #1847 (zip via tauri-plugin-updater), #1846 (first tracked `src-tauri/Cargo.lock`, MC-10718), `Agents/Findings-2026-12-12-1854-updater-traffic.md`.

## Inputs

- The alert lists were taken on 2026-12-12 with `gh api "repos/yor42/RisuTanium/{dependabot,code-scanning,secret-scanning}/alerts?state=open&per_page=100"`. That gave Dependabot 29, code scanning 1 (#135) and secret scanning 0 (`[]`).
- Code: worktree `claude/1893` at origin/main `9bd6f811e`. In the main checkout, `pnpm-lock.yaml`, `package.json`, `src-tauri/Cargo.lock` and `src-tauri/Cargo.toml` showed no diff against origin/main. The installed `node_modules` there is older than the lock for tar: `pnpm why` reports the installed tar 7.5.22, while the tracked lock resolves tar 7.5.24. Both are below the fixed 8.0.x, and the dependency path is the same.
- Rust: `cargo tree --locked --offline` in `src-tauri`, and crate sources in the local registry cache (`~/.cargo/registry/src/index.crates.io-*`).
- npm metadata: `pnpm view` for fixed versions and release times. No other network probes were made.

## Summary

| Group | Alerts | Severity | Reaches the shipped app? | Fix route | Recommendation |
|---|---|---|---|---|---|
| A. Rust `zip` 4.6.1 | 214 (critical), 215 (high), 216 (medium) | up to critical | **Yes, on Windows desktop only.** The code is linked and runs inside the updater install path, but only after the downloaded update's minisign signature has been verified. | Bump `tauri-plugin-updater` from ~2.13 to ~2.14.1, which depends on `zip` "9". The npm `@tauri-apps/plugin-updater` must move to 2.14.1 in step. | **Fix before 0.1.1**, under the existing #1847. Tier 1. |
| B. npm `tar` 7.5.24 (lock) | 184, 186–193, 195–204, 207–209 (22 alerts) | high/medium | **No.** Its only user is onnxruntime-node's `postinstall` script, and `pnpm-workspace.yaml` `allowBuilds: onnxruntime-node: false` blocks that script. | pnpm override `'onnxruntime-node>tar': ^8.0.2`, or dismiss. | **Override (Tier 0/1), before 0.1.1**, so the 22 alerts and later tar advisories close for good. Dismissing as "vulnerable code is not actually used" is an equally sound alternative. |
| C. npm `css-what` 6.2.2 | 210, 211, 212 | medium | **No attacker input.** Reached only by the Node server's `htmlparser.parse(index.html).querySelector('head')`, a constant selector run on the server's own built page. | Needs `node-html-parser` 9 (major), whose css-select 7 and css-what 8 are ESM-only and need Node ≥20.19. | **Dismiss: vulnerable code is not actually used.** |
| D. Rust `glib` 0.18.5 | 213 | medium | **Linked into Linux desktop builds only.** The unsound `VariantStrIter` is not called by any crate in the tree. | None inside Tauri 2: gtk-rs 0.18 is pinned through tauri/wry/tao/muda (GTK3). | **Dismiss: tolerable risk / not used.** Revisit when Tauri moves off gtk-rs 0.18. |
| E. Code scanning `js/incomplete-multi-character-sanitization` | 135 | warning ("high" on the issue) | **Not a sanitizer.** The flagged function strips text for display, and its output is only rendered as escaped Svelte text. | No change proposed. | **Dismiss: false positive.** Any change to the function would get an opus-reviewer gate. |

## A. `zip` 4.6.1 (alerts 214, 215, 216)

- **Advisories.**
  - 214, GHSA-m665-v7pm-7grj, critical: a parser differential between dual headers ("zip cloaking") can lead to arbitrary file overwrite. Affects ≤ 9.0.4; fixed in 9.0.5.
  - 215, GHSA-q7v9-x93c-xqv3, high: unbounded symlink-target handling can abort the process or exhaust memory during extraction. Affects 1.3.0 to < 9.0.0; fixed in 9.0.0.
  - 216, GHSA-8hxf-qr8p-62x4, medium: the HMAC check on AES entries is bypassed at premature EOF. Affects 0.6.0 to < 9.0.0; fixed in 9.0.0.
  - These overlap #1847's six RUSTSEC IDs.
- **Path.** `cargo tree -i zip` gives `zip v4.6.1 ← tauri-plugin-updater v2.13.3 ← risuai`. In the updater crate's `Cargo.toml` (2.13.3), `zip` is a `[target.'cfg(target_os = "windows")']` dependency, so Linux, macOS and Android builds do not compile it. The fork's `src-tauri/Cargo.toml` excludes the updater on Android and iOS.
- **Runtime reach.**
  - The plugin is registered on desktop (`src-tauri/src/lib.rs`, `tauri_plugin_updater::Builder::new().build()`). `src/ts/update.ts` calls `check()` at boot on Tauri desktop against `https://github.com/yor42/RisuTanium/releases/latest/download/latest.json`.
  - In 2.13.3, `Update::download` collects the whole body and then calls `verify_signature(…, pubkey, …)` before returning the bytes. `install` → `install_inner` → the Windows extraction (`zip::ZipArchive::new`) runs only on those verified bytes.
  - So an attacker needs an archive signed with the fork's updater key (the release key, not quoted here), or the release channel itself. TLS falls back to nothing (`Findings-2026-12-12-1854-updater-traffic.md`).
  - Exposure is therefore low but real: the code is defence in depth behind the signature, and it ships.
- **Fix version.** `tauri-plugin-updater` 2.14.1 (in the local registry cache) declares the Windows `zip` dependency as `version = "9"`. A fresh lock resolves the newest 9.x; 9.1.3 to 9.8.1 are in the local cache, and every one of them is ≥ 9.0.5, which covers all three alerts. 2.14.1 keeps `tauri = "2.12"`, `rust-version = 1.90`, `minisign-verify 0.3` and `reqwest 0.13`, all the same as 2.13.3. npm `@tauri-apps/plugin-updater` latest is 2.14.1.
- **Bump route.**
  - `src-tauri/Cargo.toml`: `tauri-plugin-updater = "~2.13.1"` becomes `"~2.14.1"`.
  - `package.json`: `@tauri-apps/plugin-updater` goes from `2.13.1` to `2.14.1`. `src/ts/tauriVersionParity.test.ts` fails unless the crate's tilde range, the locked crate and the npm package share major.minor.
  - Regenerate both locks with `cargo update -p tauri-plugin-updater -p zip` and pnpm.
- **Bump risk.**
  - Lock churn should be small: the plugin, `zip` and zip 9's own dependencies. The Windows-only dependencies only show up in the tracked `Cargo.lock`. Review the lock diff (MC-10718).
  - The updater JS API minor change needs a look at `src/ts/update.ts` and its tests.
  - The Windows install leg (NSIS `.exe` / `.msi`, or a legacy `.zip` bundle) cannot be exercised before #515's first signed release.
  - Android is unaffected.
- **Recommendation.** Fix before 0.1.1 as Tier 1, and do it under #1847, not a new ticket: #1847 is "done when `cargo audit` on the tracked lock shows no `zip` advisory". Verify with `cargo audit`, `pnpm check`, `tauriVersionParity.test.ts`, `update.test.ts` and a desktop build in CI.

## B. `tar` 7.5.24 in the lock (22 alerts)

- **Alerts.**
  - Alert numbers: 184, 186, 187, 188, 189, 190, 191, 192, 193, 195, 196, 197, 198, 199, 200, 201, 202, 203, 204, 207, 208, 209.
  - Classes: symlink and linkpath escapes from the extraction directory; PAX/GNU header parsing differentials and field injection; uncatchable OOM or quadratic DoS on crafted archives; hangs and deadlocks in async extraction.
  - Most are fixed in 8.0.0; alert 196 (GHSA-7c32-79xj-j3jp) needs 8.0.2.
- **Path.** The lock has one tar version, 7.5.24 (`pnpm why tar` on the older install gives `tar@7.5.22`), on one path: `tar ← onnxruntime-node@1.21.0 ← @huggingface/transformers@3.8.1 ← risutanium`.
- **Runtime reach: none.**
  - onnxruntime-node declares `tar: ^7.0.1` and requires it only in `script/install.js`, its `postinstall` (CUDA binary download). A search of the package's other `.js` files found no `require('tar')`.
  - `pnpm-workspace.yaml` sets `allowBuilds: onnxruntime-node: false`, so pnpm does not run that script in dev, CI or the Docker image (`pnpm install --prod`).
  - The web app and the Tauri apps use transformers through onnxruntime-web, in the page. The Node server (`server/node/server.cjs`) does not import transformers or tar.
  - The Docker runtime image copies the prod `node_modules`, so tar 7.5.24 ships as files but is never executed.
- **Fix route.**
  - Add an override `'onnxruntime-node>tar': ^8.0.2` to `pnpm-workspace.yaml` `overrides`, matching the existing parent-scoped entries.
  - `pnpm view tar time`: 8.0.0 to 8.1.7 were released 2026-11-28 to 12-10. `minimumReleaseAge: 4320` (3 days) lets pnpm pick the newest one past that age.
  - There is no parent route: onnxruntime-node 1.31.1 swaps tar for `adm-zip`, but `@huggingface/transformers` 3.8.1 pins onnxruntime-node 1.21.0. Moving to transformers 4.x is a major bump of the in-page embedding, TTS and tokenizer engine, which this triage does not recommend.
- **Bump risk.**
  - Very low: the overridden package is only used by a script that never runs.
  - If `allowBuilds` were ever switched on, `install.js` would `require` tar 8. Its `tar.t` API still exists, but it was not exercised here.
  - The lockfile change is one package.
- **Recommendation.** Override in a Tier 0/1 ticket before 0.1.1: it closes 22 alerts and keeps later tar advisories from reopening them. The alternative is to dismiss all 22 as "vulnerable code is not actually used", citing `allowBuilds: onnxruntime-node: false`; each new tar advisory would then need dismissing again.

## C. `css-what` 6.2.2 (alerts 210, 211, 212)

- **Advisories.** All three are medium and fixed in 8.1.0:
  - 210, GHSA-9j36-46c5-8qff: serializing a deeply nested selector AST exhausts the call stack.
  - 211, GHSA-2xp8-p559-r942: parsing deeply nested selectors overflows the stack.
  - 212, GHSA-4x64-245j-54h4: raw CSS structural delimiters are accepted and re-emitted (CSS injection in consumers that serialize selectors).
- **Path.** `css-what@6.2.2 ← css-select@5.2.2 ← node-html-parser@6.1.13 ← risutanium`.
- **Runtime reach.**
  - `src/` has no `node-html-parser` import. Its only use is `server/node/server.cjs`, which runs `htmlparser.parse(mainIndex)` and then `root.querySelector('head')` on the server's own built `index.html`.
  - The only selector parsed is the constant `'head'`; no request data reaches css-what, and nothing serializes a selector.
  - The Node server is the self-hosted (LAN/VPN) build.
- **Fix route.**
  - css-select 5 depends on css-what ^6.1, so a parent-scoped override to 8 would break semver. css-what 8 is `"type": "module"`, engines `node >=20.19.0`.
  - The clean route is `node-html-parser` 9.0.20 (css-select ^7, css-what ^8), a major bump. It has to be checked against the CommonJS `server.cjs` `require`, and require(esm) needs Node ≥20.19 / 22.12. The Pi 3 server floor needs checking.
  - A third route removes `node-html-parser` and inserts into `<head>` by string. That is small, but it is an app-code change.
- **Recommendation.** Dismiss all three as "vulnerable code is not actually used", with the reason "only css selector parsed is the constant 'head' on the server's own index.html". If the maintainer prefers to close the dependency, there is an optional Tier 1 ticket to replace `node-html-parser` in `server.cjs`.

## D. `glib` 0.18.5 (alert 213)

- **Advisory.** GHSA-wrw7-89jp-8q8g (RUSTSEC-2024-0429), medium: unsound `Iterator`/`DoubleEndedIterator` impls for `glib::VariantStrIter`. Affects 0.15 to < 0.20; fixed in 0.20.0.
- **Path.**
  - `cargo tree -i glib --target all`: `glib` 0.18.5 is pulled in by atk, cairo-rs, gdk, gdk-pixbuf, gdkx11, gio, gtk, javascriptcore-rs, pango, soup3 and webkit2gtk.
  - Those come through tauri, wry, tao and muda on Linux.
  - Linux desktop is a release target in `release-desktop.yml` (ubuntu x86_64 and arm64; deb/rpm/AppImage).
  - Windows, macOS and Android builds do not compile it.
- **Runtime reach.** A search of every crate source in the local registry cache except glib itself found no use of `VariantStrIter`, `.str_iter()` or `array_iter_str`. The cache includes gtk 0.18.2, webkit2gtk 2.0.2, gio 0.18.4, soup3, javascriptcore-rs, libappindicator, tao 0.37.x, wry 0.57.x and muda 0.20. The fork's own Rust code does not use glib directly. The unsound API is linked but not called.
- **Fix route.** None found inside Tauri 2 (an inference from the tree, not a proof of absence): glib 0.20 needs gtk-rs 0.20+, which has no GTK3 `gtk` crate, and Tauri 2's Linux stack is GTK3 webkit2gtk 4.1. The same fork-wide warning shows as "unmaintained" in `cargo audit` (#1847).
- **Recommendation.** Dismiss as "risk is tolerable to this project" (unsound API not called; no fixed version is compatible with Tauri 2's GTK3 stack).

## E. Code scanning #135, `js/incomplete-multi-character-sanitization`

- **Location.** `src/ts/iris/irisDialogue.ts`, `trimDialogueMeta`, line 215 in the analysed commit `04d7d463`:
  ```ts
  text.replace(/\(.*?\)|\{\{.*?\}\}/g, '').replace(/<.*?>(.*?)<\/.*?>/g, '').trim()
  ```
  CodeQL's message: "This string may still contain `<script`".
- **What it protects.** Nothing security-relevant.
  - Its doc comment calls it "A reply without its parenthesised asides, its CBS tags and its tagged spans, for the novel view".
  - The only caller is `src/lib/Others/IrisModal.svelte`'s `dialogue` derivation. Its output flows to `displayedText` and `line.text`, which are rendered as `{displayedText}`, `{line.text}` and an `aria-label` attribute through `fillLang`.
  - These are all Svelte text and attribute interpolation, which escape. No `{@html}` or `innerHTML` in the Iris components takes this text.
  - A bypass string such as `<scr<a>x</a>ipt>` survives as `<script>`, but it is shown as literal characters and never parsed as markup.
- **Bypass?** Not an injection. The worst case is cosmetic: an unpaired or nested tag shows in the novel view as text.
- **Recommendation.** Dismiss as "false positive" (not a sanitizer; output is only rendered as escaped text). No code change is proposed.
  - If the maintainer still wants the alert gone through code (for example, repeating the replace until the string stops changing, or rewording the function so CodeQL no longer treats it as a sanitizer), a Tier 1 ticket carries that change.
  - That ticket gets an opus-reviewer gate, as the brief requires for sanitizer-shaped code, plus a regression guard that `IrisModal` never renders this text with `{@html}`.

## Verification

An independent doc-verifier checked 21 claims from local sources (dispatch 1893-docver-1). 17 were confirmed. B1 was corrected above: the lock has tar 7.5.24, not 7.5.22. Three are only partly verifiable offline: the GHSA fixed versions come from the alert API, not an advisory database; css-what 8 being ESM-only comes from `pnpm view`; and `server/hono` is untracked, so it is not in the tree. The negative claim in D2 is now worded as an inference. No other omission or overstated confidence was found.

## Maintainer decisions (2026-12-12)

See `Agents/mc/1893.md`, MC-11000..MC-11004.

- A: fix under #1847 before 0.1.1.
- B: a new ticket adds the tar override.
- C, D, E: dismissed by this session with the reasons above.

## Secret scanning

0 open alerts.

## Proposed fix tickets

| Ticket | Covers | Size | When |
|---|---|---|---|
| #1847 (existing): bump tauri-plugin-updater to 2.14.1, crate and npm in step | A (214, 215, 216) and #1847's RUSTSEC set | Tier 1 | before 0.1.1 |
| New: pnpm override `onnxruntime-node>tar ^8.0.2` | B (22 alerts) | Tier 0/1 | before 0.1.1 (or dismiss instead) |
| Optional new: drop `node-html-parser` from `server.cjs` | C (3 alerts) | Tier 1 | only if the maintainer prefers fixing over dismissing |
| Optional new: reword `trimDialogueMeta` with an opus-reviewer gate | E | Tier 1 | only if the maintainer prefers fixing over dismissing |

Dismissals (C, D, E, and B if chosen) are the maintainer's to make in the GitHub UI or on their instruction. This ticket dismisses nothing.
