# Stage handoff #1854: native-side updater traffic (docs only)

- Deliverable: `Agents/Findings-2026-12-12-1854-updater-traffic.md`, `Agents/mc/1854.md` (MC-10940). No application code changed.
- Result: endpoint `CONNECT github.com:443` (UA `tauri-plugin-updater/2.13.3`) observed natively at boot; refusal and untrusted-certificate TLS both fail closed and silent, boot completes. Signature check and install legs NOT RUN (#515).
- Tested build: CI test-build 0.1.0 (`0207d4150`), payload extracted from the NSIS installer, run in place; updater endpoint and pubkey equal main's.
- Scratch: `%TEMP%\risu-1854` (scripts, raw logs). Nothing persisted in the repo beyond the findings.
- Unresolved: none new. Next stage: none; PR is `Refs #1854` because the signature and install rows are not observed.
