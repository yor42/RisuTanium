# MC entries from keycache (#2635, 2026-12-22)

Block MC-14935..MC-14939 (lane A). Lane A folds this file into Maintainer-Context.

### MC-14935 — The model picker neither fetches nor serves a cached list while the slot's saved key is temporarily unreadable, 2026-12-22

Kind: product ruling

- Tag: maintainer ruling "Fix it" on #2635 (2026-12-22), reversing the accepted limitation of #2547 (MC-14474..14477). Implements it in `ModelGridPicker`: while the OpenRouter, NanoGPT or Ollama Cloud key is wrapped and not yet readable, the picker reads and fills no list cache, starts no list request, shows the existing "Key temporarily unavailable" hint in place of the grid, and keeps manual input working. When the key becomes readable the list loads at once.
- Why: the empty key reads as `''` both for "no key" and "not decrypted yet", so a list fetched with the real key could be stored under the no-key cache id for up to 10 minutes, and a no-key list could be shown while a key existed.
- Unchanged: cache ids stay digest-only (MC-14477); no write path, persisted format or `.bin`/`.rtb` change (MC-3074, MC-3076 untouched).

### MC-14936 — While the hint shows, the picker retries the saved key once per mount or mode switch, never on a timer, 2026-12-22

Kind: product ruling

- Tag: orchestrator disposition from Gate 1 (finding F1), recorded as the behaviour built. The hint says "Try again in a moment", so the gated picker starts one read of the key per effect run (mount, manual to list, connection edit). It does not retry on a timer, so a key that keeps failing causes no steady vault traffic. The picker never touches the list cache for this retry.
