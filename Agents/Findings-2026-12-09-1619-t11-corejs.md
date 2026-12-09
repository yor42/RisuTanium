# #1635 (T11 of #1619): core-js/actual trim, 2026-12-09

Decision D9 answered (b) by the maintainer (MC-9920).

## Measured eager bytes (esbuild 0.27.2, `import "core-js/actual"` alone, core-js 3.51.0)

| Build | Minified | Gzip | Eval in Node 24 (i9-class PC, warm, 4 runs after the first) |
|---|---|---|---|
| `core-js/actual` (before) | 257,255 B | 96,455 B | about 66-77 ms (first run 430 ms, cold) |
| `src/ts/corejsTargeted.ts` (after) | 116,676 B | 43,977 B | about 24-30 ms |

Saving: 140 KB minified, 52 KB gzip, 40-45 ms on this PC. The Note 9 figure is not measured; the S0/S1 findings do not break out core-js, so the phone effect is estimated at several times the PC figure and is owed a device A/B (below). Perf bars are soft (MC-7895).

## Minimum engines

| WebView | Where it comes from | Minimum used |
|---|---|---|
| WebView2 (Windows) | evergreen, Tauri 2.12 / wry 0.57.1 | Chromium 111 |
| Android System WebView | minSdk 24; test phone WebView 156 | Chromium 111 |
| WKWebView (macOS) | system | Safari 16.4 |
| WebKitGTK (Linux) | wry 0.57.1 needs webkit2gtk 4.1 | Safari 16.4 equivalent (2.40+) |
| Hosted web | browsers | Firefox 111 |

These are the engines `build.target: 'baseline-widely-available'` in vite.config.ts already assumes.

## Method

`core-js-compat` 3.51.0 (fetched with `npm pack` into a scratch directory, not added as a dependency) `entries.json["core-js/actual"]` filtered by `data.json`: a module stays when it is missing or newer than the minimum in any target engine. 174 of 429 modules stay. Rest are supported natively by every target.

## Owed

- Smoke on WKWebView and WebKitGTK: no such machine reachable from this PC.
- Note 9 boot A/B (before/after) for the real phone saving.

## Smoke (reachable engine: WebView2's Chromium via Edge)

`vite build` of this branch, `dist` served statically, Edge headless (`--dump-dom`, 15 s virtual time): the Svelte app mounted (rendered `svelte-` nodes in the DOM) and no uncaught error reached the log. A plain web page has no storage, so this proves the module graph and polyfill load, not a library boot. Android System WebView (WebView 156) was not run; see Owed.

## Tests

`src/ts/corejsTargeted.test.ts` (20 tests): main.ts imports the list and not `core-js/actual|stable|full`; every listed module exists in the installed core-js, no duplicates, the file holds only module imports; 17 sentinel modules (Promise.withResolvers, groupBy, Set methods, iterator helpers, toSorted, Uint8Array base64, structuredClone, ...) stay listed. Mutant: removing `es.promise.with-resolvers` fails the sentinel test; restored. The four `main.*.test.ts` mocks now name the new module.
