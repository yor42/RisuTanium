# rowsweep build design (scratch only; ef18e6644 detached tree, nothing committed)
Paths relative to the scratch tree %TEMP%\risu-b715\rowsweep\src. Labels: READ = source opened, INFERRED = reasoning.

## What blocks http / loopback today
- Rust build_client (src-tauri/src/streamed_fetch.rs, fn build_client) READ: a plain reqwest client; no https_only, so Rust does NOT refuse http. Cleartext is the OS-level concern only on the Kotlin side.
- Rust NetPolicy (src-tauri/src/net_policy.rs, is_allowed / address_allowed) READ: Kind::Loopback and Public are always allowed; only Private needs allow_private. 127.0.0.1 passes; literal_refusal and CheckedResolver therefore do not block it. No address-policy patch is needed.
- mock.test is not resolvable on the device (system_lookup -> to_socket_addrs, READ). Needs a name override.
- Kotlin scheduled-run job (E1) READ: SchedPlatform.kt builds UrlConnectionTransport(); SchedTransport.kt uses HttpURLConnection (platform stack, Android system trust store, system DNS). SchedSender.kt isHttps/prepare refuses any non-https URL ("prepare (scheme)"). So the job is Kotlin, not Rust, and needs https.
- Release manifest sets usesCleartextTraffic=false, debug true (build.gradle.kts). Irrelevant to https.

## Trust
- Android target uses reqwest 0.12.28 feature rustls-tls (Cargo.toml). Cargo.lock lists webpki-roots 1.0.12 in reqwest's deps (READ), so rustls-tls = bundled webpki roots, NOT the platform store (INFERRED from feature graph; reqwest 0.12 rustls-tls aliases rustls-tls-webpki-roots). A test CA must be added explicitly: Certificate::from_pem + add_root_certificate adds to those roots.
- Kotlin HttpURLConnection trusts the system store only; a non-user CA is not trusted on Android 7+ without config. Patched per-connection with a custom SSLSocketFactory (no network_security_config, works on release or debug builds).

## Minimal patch (scratch-patch.diff, sha256 in mock\ and handback notes below)
1. streamed_fetch.rs: new fn rowsweep_mock_tls (marked ROWSWEEP SCRATCH BEGIN/END) = add_root_certificate(include_bytes!("rowsweep_ca.pem")) + .resolve("mock.test", 127.0.0.1). Wrapped around the builder in both branches of build_client (policy and no-policy). Other hosts unaffected: the extra root only adds a trust anchor for a CA that signs only mock.test; the resolve override covers only that name. reqwest consults .resolve overrides before dns_resolver (INFERRED from reqwest 0.12 DnsResolverWithOverrides; not executed).
2. src-tauri/src/rowsweep_ca.pem: public CA certificate only (intent-to-add in scratch index so the diff carries it).
3. SchedTransport.kt: default opener of UrlConnectionTransport now calls rowsweepOpen: for host mock.test only, opens https://127.0.0.1:<port>/... with an SSLSocketFactory trusting the embedded CA (base64 const). Other hosts take the original path. Leaf cert has SAN DNS:mock.test and IP:127.0.0.1 so default hostname verification passes for the rewritten host.
- The job still sees URL https://mock.test:<port>/v1/...; the isHttps check in SchedSender is untouched.

## Test endpoint
- URL: https://mock.test:<port>/v1 ; device side: adb reverse tcp:<port> tcp:<port> ; PC side: node mock\mock-https.mjs <port> (listens 127.0.0.1).
- Foreground send in the WebView: INFERRED to reach Rust only if the app routes it through streamed_fetch; if a send takes the WebView fetch path, mock.test will not resolve and the CA is not trusted there (not covered by this patch; a Utility conversation native send is the case asked about).
- CA valid 30 days from 2026-12-21. Keys only in mock\ (ca.key, leaf.key).

## Not done / caveats
- No cargo or gradle build was run, so both patches are unbuilt: Rust API use (Certificate::from_pem, ClientBuilder::resolve, add_root_certificate) is READ-from-memory of reqwest 0.12, not compiler-checked. A compile error is the first thing to check on the build step.
- Files keep CRLF; diff is whitespace-stable (git diff --stat identical with --ignore-cr-at-eol).
- Mock self-test (PC, node https client with CA only, lookup override): both stream and non-stream returned 200 "Synthetic reply one"; log lines carry only time, path, stream, status.
