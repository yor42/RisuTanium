### MC-11400 — #1941 closes on the Note 9 hide rows: a batch held across a hide is delayed, not lost, 2026-12-12

- Tag: decisions (AskUserQuestion answer in the binbatch batch session). Date: 2026-12-12. Related: #1941, #1726, MC-11232, MC-10281.

**What the maintainer chose (label verbatim).** "Close with evidence (Recommended)". The binbatch findings PR closes #1941 with no code change. On Note 9 phone 2 (D41, 24 of 24 attempts), a store2 or asset batch held across a HOME-key hide of 5, 30 or 90 s committed about 40 ms after resume, with no base64 resend, no latch and exact read-back. The 60 s stage cap evicts only at the next put, and a hidden page posts none. If another write's put evicts the held frame first, the commit's missing-frame fault resends the batch on base64 (MC-10281), so nothing is lost either way. Reopen if a device shows a stall after resume.

### MC-11401 — #1928 closes: unitDigest is not the bottleneck; memo coverage goes to #1967, 2026-12-12

- Tag: decisions (AskUserQuestion answer in the binbatch batch session). Date: 2026-12-12. Related: #1928, #1795, MC-11211, #1967.

**What the maintainer chose (label verbatim).** "Close #1928, file memo ticket (Recommended)". The PC measurement on the real encoder (500 characters, 180 modules, n=3) gave `unitDigestMs` about 1.5 ms for a normal character edit and about 172 ms of a 696 ms pass for a character with 56 MiB of chat. The encoder yields on an 8 ms budget at stage boundaries, and a worker digest would remove at most about a quarter of the pass. No digest change is built. The re-encoding of a heavy character's unchanged chats on every pass is filed as #1967 (measure first).

MC-11402 (#1923, the 256 KiB floor) is in `Agents/mc/1923.md` on the #1923 PR.

### MC-11403 — #1922 is built: Android .rtb export appends move to the binary stage, 2026-12-13

- Tag: decisions (AskUserQuestion answer in the binbatch batch session). Date: 2026-12-13. Related: #1922, #1709, MC-10200, MC-11402.

**What the maintainer chose (label verbatim).** "Build it (Recommended)". On a Note 9 with a synthetic 500-character library, the `.rtb` export (`TauriWriter` -> `export_append_b64`, every byte as base64) wrote 368558811 bytes in about 45.5 s without the picker (two reps, 45302 and 45621 ms), about 7.7 MiB/s, of the same order as the D23 base64 writes (4 MiB: 641.6 ms base64 against 135.0 ms staged); the transport share of the `.rtb` time is not yet measured. The `.bin` export, which writes assets through the native exporter, wrote 440627263 bytes in about 25 s; raw /sdcard writes ran at 182 to 188 MB/s. The fix is its own Tier 2 PR (export write path): a designer plan, Gate 1 with a senior-advisor challenge, Gate 2 with opus-reviewer. A measure-only split of the `.rtb` time (append against encode) comes first, so the gain is measured rather than inferred.

### MC-11404 — #1696 closes as answered by #1709 and PR #1708, 2026-12-13

- Tag: decisions (AskUserQuestion answer in the binbatch batch session). Date: 2026-12-13. Related: #1696, #1708, #1709, #1924.

**What the maintainer chose (label verbatim).** "Close with evidence (Recommended)". The spike's D2/D3 questions are answered: PR #1708 merged the spike dark, #1709 shipped the staged routes S2 to S6 in release builds (MC-10283), and the S6 audit (PR #1924) left only picker exports (#1922) and sub-1 MiB writes (#1923) unstaged; both are now handled in their own tickets.

### MC-11405 — #1922 closes on the measured split; a native .rtb asset route is filed as #1985, 2026-12-13

- Tag: decisions (AskUserQuestion answer in the binbatch batch session). Date: 2026-12-13. Related: #1922, #1985, MC-11403 (superseded by this entry).

**What the maintainer chose (label verbatim).** "Close, file native .rtb ticket (Recommended)". The page-side IPC timer on the Note 9 split the `.rtb` export of the synthetic 500-character library (about 45.5 s without the picker, n=2). The 111 `export_append_b64` calls took 20.6 to 21.0 s (median 174 ms per 3.2 MiB). About 21 s of page work ran between them, overlapping `get_assets_batch` (about 12 s of waits) and `read_store2_units` (about 7.5 s). Staging the appends alone would bring the export to roughly 31 to 38 s, not the 15 to 20 s that MC-11403 was decided on. No staged export commit is built. #1985 (measure first) proposes a native asset route for `.rtb`, like the one `.bin` already has (420 MiB in about 25 s), which would take both the reads and the appends off the WebView.
