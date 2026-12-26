# #2957 sizing: what a card can load from the web (2026-12-26)

Base: `02856529b` (origin/main); upstream `d7eba8929`. No product change was made.

## Answer
A block on `@import` alone would protect very little. A card has at least a dozen other ways to contact a server when its chat opens, and any one of them shows that server the same network address. The maintainer decided to leave all of it as in upstream (`MC-16710`).

## Method
A temporary jsdom test sent synthetic snippets through `risuChatParser` and `ParseMarkdown`, in message mode (`normal`) and background mode (`back`), with Hide All Images off and on. Headless Chrome on Windows then inserted each result as `innerHTML` in a `.chattext` element. A local server on 127.0.0.1 logged the requests; Chrome could resolve no other host. "Loads" means that the server received the request. The server and the browser were stopped afterwards.

The settings were the defaults of the test's synthetic profile, quote formatting included. Most kinds were tested in one spelling only.

## Results

| Card content | Message | Background | With Hide All Images on |
|---|---|---|---|
| `@import` with a web address (`url()`, plain string, with a media query) | loads | loads | still loads |
| `@import` of a `data:` stylesheet that itself imports from the web | loads | loads | still loads |
| `@font-face` in `<style>` | loads | loads | still loads |
| `<video src>`, `<audio src>` | loads | loads | still loads |
| CSS `background` and `content` with `url()`, inline `style` | loads | loads | blocked |
| `<img src>`, `<img srcset>`, `<picture>`, `<video poster>`, `<input type="image">`, `<table background>`, SVG `<image>` | loads | loads | blocked |
| Markdown image | loads | not rendered (no Markdown pass) | blocked |
| `<img>` whose address contains `{{lastmessage}}` | loads; the server received the message text | same | blocked |
| `@import`, `@font-face` or `<video>` whose address contains `{{lastmessage}}` | loads; the server received the message text | same | still loads, with the text |
| `<style>` with an attribute (`type`, `media`) and `@import`, on its own line after other content | loads | loads | still loads |
| The same with a CSS background | loads | loads | blocked |
| `<style type="text/css">` on the same line as text, address without quotes, `@import` | loads | loads | still loads |
| `<style type="text/css">` on the same line as text, address in quotes, `@import` | removed | loads | still loads (background) |
| `<style type="text/css">` as the first content of the message | removed | removed | removed |
| `<link rel="stylesheet">`, `<script src>`, `<object>`, `<embed>`, `<meta>` refresh, an iframe that is not YouTube | removed | removed | removed |

Read from source, not run:
- **Background music.** The `risu-ctrl="bgm___..."` attribute passes the sanitizer, and `src/ts/observer.svelte.ts` starts `new Audio(src)` with its address. Hide All Images is not consulted.
- **YouTube iframes** (`https://www.youtube.com/embed/`) are kept, so they contact YouTube.
- **Gaps in Hide All Images.** With it on, `cursor:url()` in an ordinary `<style>` block and images named by an imported stylesheet still load.

## The existing `data:` rule does nothing
`decodeStyleRule` blanks an import when `rule.import.startsWith('data:')`. The CSS parser keeps the quotes or the `url(` in `rule.import`, so none of the three spellings tested (`url("data:...")`, `"data:..."`, `url(data:...)`) matched. Upstream has the same rule. Making it match would not add protection while web addresses are allowed, so it stays. The wiki said that the rule works; that sentence is corrected.

A block placed in `decodeStyleRule` would also miss any `<style>` that carries an attribute, in messages and backgrounds alike: `encodeStyle` matches only a bare `<style>`.

## Platforms (from configuration; the browser check ran on Windows Chrome only)

| Platform | Content security policy | Other limits |
|---|---|---|
| Desktop | none (`"csp": null` in `src-tauri/tauri.conf.json`; the `<meta>` in `index.html` is commented out) | none found |
| Android | none (same files) | release builds set `usesCleartextTraffic` to false, so `http://` addresses should fail; `https://` is not affected |
| Node page | none on the page (only stored assets get `sandbox`) | `Referrer-Policy: strict-origin-when-cross-origin`, which lets another server see the page's origin (scheme, host and port), except from an `https://` page to an `http://` address |

## Upstream
The `@import` rule is the same text. The sanitizer hooks for elements and attributes allow the same web sources, and the page has no content security policy either. Background music also starts from an address in the card.

## What a real block would need
It would have to cover every "loads" row, background music and both style paths, or use a content security policy that still lets the app reach model providers, plugins and stored assets. Web-hosted pictures, fonts and music would then be missing from existing cards. How many cards use them was not measured.
