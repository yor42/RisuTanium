# Findings 2026-12-14: boot requests to openrouter.ai and raw.githubusercontent.com (#2032)

Refs #2032. Investigation only, docs only. Base: `origin/main` at `da633acd3`, clean worktree `claude/bootreq`. Method: source reading with rg and file reads (no LSP), plus one targeted run of the existing model-data tests (`modelDataService.svelte.test.ts`, `modelDataStore.test.ts`: 2 files, 75 tests passed). The app was not run and no host was contacted; what a request carries on the wire is therefore inferred from the call sites and labelled so. Source observation: `Agents/Findings-2026-12-14-pcbatch.md` O1.

## Answer in short

Both requests come from one feature, the **Dynamic Model Registry**, whose option `dynamicModelRegistry` defaults to **on** for every profile, including an empty one. At the end of boot the app starts the model data service, which downloads the OpenRouter model list (context windows and prices) and the LiteLLM price list when the saved copy is missing or older than 24 hours. An empty profile has no saved copy, so both go out on the first boot, and again on every later boot until one succeeds. Nothing in the boot path waits for a provider or a pricing feature to be configured. The behaviour is deliberate and disclosed in the option's help text (MC-280), not an accident of a stray call.

## Trace

| Step | Evidence | Confidence |
|---|---|---|
| Option default on: `data.dynamicModelRegistry ??= true`, in `prepareDatabase`, which `bootstrap.ts` runs on the loaded tree before `setDatabase` (also reached from `database.svelte.ts:798`; `src/ts/storage/database.svelte.ts:771`, called at `src/ts/bootstrap.ts:642`). An empty profile has no value, so it gets `true`. | read | HIGH |
| Boot reaches `registerModelDynamic()` once the store is loaded, not awaited (`src/ts/bootstrap.ts:501`), on every page storage mode (a read-only legacy page included: the call sits above the `read-only` check at line 502). No `isTauri`/platform condition surrounds it. | read | HIGH |
| `registerModelDynamic` calls `startModelData(!!DBState.db.dynamicModelRegistry)` first (`src/ts/model/modellist.ts:809-811`), which dynamic-imports `modelDataStore` and calls `startModelData(autoRefresh, seed)` (`modellist.ts:629-632`, `src/ts/model/modelData/modelDataStore.ts:40`). | read | HIGH |
| `service.boot(true)` loads the two saved files, then `refreshIfStale()` (`modelDataService.svelte.ts:410-415`, `396-399`). A source with no saved data has `fetchedAt === null`, so it is not skipped (`:334-341`); stale means older than 24 h (`OPENROUTER_TTL_MS`, `openrouterData.ts:15`). | read | HIGH |
| Request 1: `fetchBody(OPENROUTER_MODELS_URL)` = `https://openrouter.ai/api/v1/models` (`modelDataService.svelte.ts:349-362`, URL at `openrouterData.ts:13`). Request 2: `fetchBody(LITELLM_DATA_URL)` = `https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json` (`:364-378`, URL at `litellmData.ts:16`). Both run together, 15 s timeout each (`FETCH_TIMEOUT_MS`, `:185`). | read | HIGH |
| The fetch is the page's own: `fetchImpl: (url, init) => globalThis.fetch(url, init)` (`modelDataStore.ts:27-32`). No native HTTP, no proxy: it appears in the page's network log, as the pcbatch CDP log saw it. | read | HIGH |
| The provider list pass that follows (`modellist.ts:815`, `refreshFamilyList` at `:754`) skips a family with no key (`:759-762`), so an empty profile sends nothing to Google, Anthropic or OpenAI. | read | HIGH |
| The pcbatch observation (two blocked requests, `ERR_PROXY_CONNECTION_FAILED`) matches exactly this pair. | pcbatch O1 | HIGH that these two calls are the source; not re-run here |

Other `openrouter.ai` call sites are **not** boot-time: `getOpenRouterModels` (`src/ts/model/openrouter.ts:53-61`, with the user's key as a bearer) runs from a `{#await}` in `BotSettings.svelte:410` and `StudioPresetOpenrouterModel.svelte:21`, which render only when an OpenRouter model is selected; `getOpenRouterProviders` (`openrouter.ts:~40`) runs from the OpenRouter settings page; `connectionTest.ts:24` runs on a Test button. (MEDIUM: I read their call sites and their guards, not every transitive caller.) The fonts.googleapis.com request that DV-E2b saw (MC-1437) is a separate item and is not traced here.

## Platforms

Desktop and Android run this path from source (web page and Node server share the same code, not run). The code has no platform gate, and the fetch is the WebView's or browser's own `fetch`. Android is therefore expected to request both hosts on first boot too (HIGH from source; not run on a device, which this session did not do). `src-tauri/tauri.conf.json:85` sets `"csp": null`, so no policy blocks them.

## What is sent

INFERRED from the call sites, not captured on the wire (the app was not run; no probe of an external host):

- Method GET, `credentials: 'omit'` and an abort signal only (`modelDataService.svelte.ts:254`). No `Authorization` header, no body, no API key, no profile or character data. Nothing personal is added by the app (HIGH).
- The browser adds its default request headers (user agent, accept-language, and whatever referrer/origin the WebView's referrer policy gives; on desktop that origin is the app's own `tauri.localhost`-style origin). The remote hosts also see the machine's IP address. The exact header set is not verified (LOW on specifics, HIGH that no app-added secret is in it).
- The saved help text already tells the user (`src/lang/en.ts:1677`, `dynamicModelRegistry`): "downloads public model limits and prices, at most once a day, from openrouter.ai and from the LiteLLM dataset on raw.githubusercontent.com ... no key is sent to either of those two." The disclosure is in Settings, not before first boot (HIGH).

## What breaks if they are blocked

Nothing hard. Each failure is caught: `runRefresh` logs `console.error('Model data refresh failed', ...)` and returns `failed` (`modelDataService.svelte.ts:307-317`); `runAggregate` records the outcome and never rejects (`:77-101`); boot is not awaited (`bootstrap.ts:501`). Costs of blocking:

- No saved copy means no retry memory: the refresh runs again on **every** boot and waits up to 15 s in the background each time (HIGH from `refreshIfStale`).
- The context-window comparison in bot settings has no actual maximum (`botSettingsParamsData.ts:24`, `actualMax` undefined), and the utility conversation reports the window as unknown (`src/ts/process/utility/utilityConversation.svelte.ts:1467`, `:1697`).
- Usage view prices from the catalog are missing, so the view shows no catalog price unless the user set an override (`usageView.ts:132-146`, `resolvePrice`).
- Provider-dataset-only added models do not appear (`addedModels.svelte.ts:153`, `getListedAddedModels`).
- The settings status line shows "failed" or "never updated" (`ModelDataRefresh.svelte:19-24`).

The Refresh model data button works regardless of the option (`ModelDataRefresh.svelte:32-37`, `modelDataStore.ts:48-63`; the help text says so), so a user can get the data on demand.

## Should they wait?

The data feeds three features (context-window hints, usage prices, added-model list), none of which an empty profile can use before a model or key exists. So **yes, waiting costs nothing the user can see on a first run**; the cost appears only if the data is not there by the time the user opens bot settings or the usage view.

## Options and recommendation

| Option | What changes | Size tier (MC-2746) | Trade-off |
|---|---|---|---|
| A. Leave as is | Nothing (maybe a first-run line saying the app downloads public model data) | docs/copy only, Tier 0 or 1 | First boot still reaches two third-party hosts before any choice. |
| B. Default off for new profiles: `??= false` | One line in `prepareDatabase`, test update, wiki row (`docs/wiki/Settings-Advanced.md:52`) | Tier 1 | No data, no added models until the user turns the option on or presses Refresh. The fork has never shipped (MC-011), so there is no existing-profile concern before the first release-signed install (MC-350); after it, a changed default only reaches profiles that lack the field. Fork-vs-upstream: the field is fork-local, no `.bin` effect (not verified here). |
| C. Off until the user chooses a provider in the first-run flow: first-run sets `dynamicModelRegistry = true` when a provider with a key is chosen, `later` leaves it off | `firstRunChoices.ts` (`:274-296`), default off as in B, tests, probably first-run copy in 8 locales | Tier 1, possibly 2 if copy and locale parity are in scope | Closest to "wait until configured"; the first-run copy carries the disclosure at the point of choice. Needs a decision on whether choosing a provider is consent to the downloads. |
| D. Gate on a configured OpenRouter key or on opening the usage view | Per-source conditions in `refreshIfStale` | Tier 2 | Splits one option into several rules and conflicts with MC-280 item 8 ("OpenRouter: tied to the registry"). Not recommended. |

**Recommendation: C, falling back to B.** Smallest coherent fix is B (default off) plus a first-run opt-in line; C adds the wizard hook. Do not choose D. Whichever is chosen, the stale-retry-every-boot behaviour when requests fail is separate and cheap to bound (back off after a failed attempt), but it is not required by this question.

## Decisions the maintainer must make

1. Is a fresh install reaching openrouter.ai and raw.githubusercontent.com at first boot acceptable (option A), or should it wait (B or C)? This is a privacy-posture and product choice (MC-280 chose "daily refresh tied to the registry" and "registry on by default" before this was framed as a first-boot question).
2. If it waits: is **choosing a provider in first run** the consent point (C), or must the user turn the option on in Settings (B)?
3. Whether a failed-boot retry every launch is acceptable (a backoff is a separate small ticket).

## Not verified

The wire-level headers; whether Android reaches the hosts (source says yes, no device run); the full transitive caller set of `getOpenRouterModels`; fork-to-upstream `.bin` effect of a changed default (the field is read from the stored tree; not checked).

## Reproduce

Read the files above at `da633acd3`. Run `node node_modules/vitest/vitest.mjs run src/ts/model/modelData/tests/modelDataService.svelte.test.ts src/ts/model/modelData/tests/modelDataStore.test.ts` (75 tests pass). To observe the requests, launch the desktop exe on a synthetic profile behind the fail-closed proxy of `Agents/Tools/launch-chrome.mjs` (as pcbatch did) and read the CDP network log.
