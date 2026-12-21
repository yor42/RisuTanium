# MC entries from rowsweep (device-row sweep, 2026-12-21)

Block MC-14380..MC-14389 (named in lane A's brief). Lane A folds these into Maintainer-Context.

### MC-14380 — Device rows run on a scratch-patched debug build with a test CA, phone 2 only, 2026-12-21

Kind: scope cut

Decided by the ticket session within the maintainer's brief ("build an https mock ... with a test cert the app trusts only in the scratch build"). A scratch debug APK (origin/main ef18e6644 plus a diff that trusts one test CA and maps the endpoint to loopback) served the rows that need a successful reply; no pure-main build was made and nothing from the patch is to be committed. Deferred part: re-running DV-7 on a pure-main APK once the cause of #2512 is known. Wi-Fi stayed off and no Wi-Fi window was used. Evidence: `Agents/Findings-2026-12-21-device-row-sweep.md`.

### MC-14381 — Sweep failures filed as issues, not fixed, 2026-12-21

Kind: scope cut

Per the brief, no code was fixed in this session. Failures went to #2512 (hidden or swiped-away scheduled run never starts), #2513 (Run now leave question; pencil overlaps YES) and #2514 (no Web Speech in the Android WebView). Whether any of them is a product bug or a design limit stays with lane A and the maintainer.
