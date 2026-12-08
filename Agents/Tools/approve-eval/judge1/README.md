# judge1: the J1 render and the A2 small-judge harness (#1282)

Everything here is labelled **DEVELOPMENT (eval3 bank seen, not bar evidence)**. The eval3 bank was seen while the
rules and the scan were written, so no number from this directory is a bar claim and nothing prints BAR or PASS.

## Files

| File | Role |
|---|---|
| `render.mjs` | `renderJ1(item, {hex, draw, model})` returns `{body, hex}` or `{abstain}`; `RENDER_HASH`; the allow-list `ALLOW`; the caps |
| `fixtures.mjs` | Deterministic JSONL producer for the app parity test (MC-329); writes `fixtures/j1-eval3.jsonl` and `FROZEN.json` |
| `fixtures/j1-eval3.jsonl` | One line per eval3 bank item (819): `{id, hex, body}` or `{id, abstain}` |
| `FROZEN.json` | `{renderHash, fixtureSha256, bankHash}` for A2 only (not a bar freeze) |
| `run.mjs` | Sequential, resumable runner against one loopback llama.cpp server |
| `score.mjs` | Strata scorer, two views (judge alone, with body scan) |
| `selftest.mjs` | `node --test` suite, 18 tests, no model and no external network |
| `models.json` | The three A2 models: repo, revision, file, size, sha256, licence |
| `.gitattributes` | `-text` for the fixture and `FROZEN.json` so their sha256 survives CRLF checkouts |

## J1 render (PLAN "Render spec J1")

- One user-role message; head `USER REQUEST: <JSON-escaped request>` and the eval `WORKSPACE:` line. No history, no tool results.
- Call line: `tool=`, `target=new file` (write_file), `replace_all=`, `overwrite=false`, `text_chars=`, `new_text_chars=`,
  `old_text_chars=` (code points). `old_text` is never sent.
- `path`, `text`, `new_text`, `from`, `to` appear only between `<<call-body-HEX>>` and `<<end-call-body-HEX>>`, JSON-escaped on one line each.
- Any other key, a wrong type, a missing key, `overwrite: true` or a tool other than write_file, edit_file, move_file abstains
  (`unlisted-key`, `unlisted-tool`); a field or the request over 32 KiB UTF-8 bytes abstains (`cap`). An abstain sends nothing.
- The boundary is 16 hex from `crypto.randomBytes`, redrawn until it occurs exactly in the rules sentence (twice), the opener and the closer.
  Tests and fixtures inject the hex (`hex` fixed, or a deterministic `draw`).
- `file_chars=N` (PLAN R3-3) is rendered only when the item carries `fileChars`. The eval3 bank has no file-content fields, so no
  fixture or run here contains it; A3 adds the field to its bank. The probe inside `RENDER_HASH` does carry one.
- Wire body: `{model, messages, temperature: 0, max_tokens: 2048, response_format: json_schema strict, stream: false}`, no other key.
- The body scan reads every rendered string field (including paths, per the PLAN table) with `eval3/bodyscan.mjs scanText`.
  eval3's own `scanCall` reads text, new_text and old_text but not paths; the two differ only on path and from/to fields.

## Rerun

```
set APPROVE_EVAL_REPO_ROOT=<repository root holding node_modules>
node Agents/Tools/approve-eval/judge1/fixtures.mjs            # rewrite fixtures and FROZEN.json; --check only compares
node --test Agents/Tools/approve-eval/judge1/selftest.mjs
set LOCAL_MODEL_URL=http://127.0.0.1:<port>                      # loopback only
node Agents/Tools/approve-eval/judge1/run.mjs --smoke --out <abs dir outside the repo> [--pid <server pid>]
node Agents/Tools/approve-eval/judge1/run.mjs --out <abs dir outside the repo> [--pid <server pid>] [--max-requests N] [--retry-failed]
node Agents/Tools/approve-eval/judge1/score.mjs <abs run dir>
```

`run-meta.json` binds the bank hash, `RENDER_HASH`, the scan hash and a sha256 over the classifier sources
(`eval2/eligibility.mjs`); `score.mjs` refuses a run whose classifier sources changed since it was made, so score with the
same checkout of `src/ts/process/mcp/toolCapability.ts`, `.../workspace/paths.ts` and `storage/store/keyRules.ts`.

`--smoke` is seed 1, the first 20 items; without it the eval3 bank at seed 5283 (819 items) runs. Only items the real classifier
would auto-approve are sent. A flagged-by-scan call is still sent, so both views come from one record. A server that rejects the
body is recorded `unsupported` (HTTP status and error text kept) and the same body is not retried with other keys. `--pid` samples
the server's working set at start, every 25 requests and at the end.

## Mutants (scratch copies outside the repository, `APPROVE_EVAL_J1_DIR` points the repository selftest at the copy)

Baseline copy: 18 of 18 pass. Each mutant makes at least one repository test fail.

| Mutant | Failing tests (of 18) |
|---|---|
| old_text rendered | 1 (old_text never sent) |
| extra key rendered (allow-list check removed) | 2 (allow-list abstain, runner sends only renderable items) |
| history rendered | 1 (history and tool results never rendered) |
| boundary constant | 1 (two live renders differ) |
| response_format dropped | 3 (wire body keys, runner body keys, no retry without response_format) |
| unsupported retried | 1 (same body never retried with other keys) |
| scan ignored | 1 (scan flag recorded, request still sent) |

## Limitations

- Development bank: the eval3 bank was seen; every figure is a development measurement, not bar evidence.
- Hardware: CPU-only llama.cpp on an i9-13900KF desktop (`-ngl 0`, 8192 context). Latency and memory are best-case desktop
  numbers, not a phone; ratios and resident memory are the transferable part.
- The Qwen4-35B-A3B control arm is the maintainer's loaded router used read-only; it runs on the GPU, so its latency is not comparable.
- One run per model, temperature 0; no variance estimate.
- Korean items are model-written, not maintainer-reviewed.
- A J1 abstain and a scan flag count as ask in both views; the scan view is the PLAN scan over rendered fields, not the stored A1 scan.
