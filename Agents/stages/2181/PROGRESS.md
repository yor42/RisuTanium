# Stage progress #2181 (resumable)
Branch claude/rel013verify. Maintainer approved (2026-12-17, AskUserQuestion): Wi-Fi window one run on a Note 9 (by hand) + desktop updater GitHub reach once. Ping maintainer before A1 download.
Lease: request rel013verify-a (note9 pool, phone 1 serial 29f3cde9193f7ece, ports 6270-6309), token in %TEMP%\rel013verify\leasetok.txt. Lease ttl 1800s: renew.
## Pinned inputs (recomputed after gh release download)
- 0.1.2 APK 330262069 cd9384c0c2aa5b4cc2d5800bc188a888fba510e26c273c5fd098d0b7875d44ab
- 0.1.3 APK 330257973 8a72f208d022a3d7d6bcefd5ae4f7131e62535f080bd58ce66809a86507693f0 (latest-android.json versionCode 1003)
- 0.1.2 x64 setup 63961126 cf668669953a8bc102606fff5709c02dca5d619f83d233c29249165c881da030
- 0.1.3 x64 setup 63978159 24bf4f273b3fbedb6a70d939e028017b02c60c7d4b2fda649eb92256813023df
- downloads in %TEMP%\rel013verify\dl012, dl013
## Rows
- inputs pinned: done
- A0: DONE (scratch a0\result.md): published 0.1.2 on phone 1 after allowed signer-mismatch uninstall (debuggable build was installed); census a0-census.json
- A1..A6: DONE (scratch a1\result.md): notes equal to latest-android.json (1873 chars), versionCode 1003, firstInstallTime unchanged, apk-readback match, census a5 equals a0 (161/164 equal; 3 diffs label/at/versionLine), logcat 0 hits, no 2nd offer. Wi-Fi window closed by maintainer, net-status read off by session.
- E: DONE (scratch e\result.md): flag on during restore, off ~20-26s after; notice only on progress card. Lease ended via helper end (baseline equal, pm clear). Findings drafted: Agents/Findings-2026-12-17-0.1.3-update-verify.md; next: doc-verifier, PR
- D0..D6: DONE (desktop runner result in scratch desk\result.md): update 0.1.2->0.1.3 PASS; pre-update UI census/version line NOT RUN (UI not mounted behind offer; Not now opens a reminder chooser Ignore/1 day/3/5/1 week, wrote no reminder); post-update 50 chars, 29 names, 2 groups, 37/37 images; file census equal; uninstall clean. Judge/verify before findings.

- Gate 2: doc-verifier 41 claims, 36 verified, 5 corrected (scratch gv\result.md). Next: PR Refs #2181, autofix, message Lane A.
