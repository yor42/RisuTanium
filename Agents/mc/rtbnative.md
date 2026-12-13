### MC-11510 — #1985 is built: a native asset route for Android .rtb export, sealed exports included, 2026-12-13

- Tag: decisions (AskUserQuestion answer in the rtbnative ticket session). Date: 2026-12-13. Related: #1985, #1922, MC-11403, MC-11405.

**What the maintainer chose (label verbatim).** "Build, sealed too". Measured on Note 9 29f3 (RS build of d86d2989d, the binbatch synthetic library of 500 characters and 714 assets, 368 MB `.rtb`), n=2 per variant, with the asset listing or the append transport intercepted at `window.ipc.postMessage` over CDP. Export time without the picker: unchanged 44.3 and 44.4 s; with assets removed (714 assets, 310385733 bytes) 23.4 and 24.2 s; with appends answered in the page (no transport, real asset reads) 27.8 and 27.0 s; both 21.0 and 20.4 s. A native asset route is predicted at about 26 to 28 s. That prediction adds an estimated 2 to 4 s for the native copy and CRC, which were not measured. The asset path costs about 65 ms/MB on the page today. Rust copies the asset bodies into the `.rtb` with no format change. Password-sealed exports take the native route too, which needs AES-256-GCM in Rust and the payload key inside the native job. The work is Tier 2 (format, commit order, key handling). The first stage benches the Rust copy, CRC and seal rate on the Note 9. Raw results: `%TEMP%\risu-rtbnative\device\run1\result.md` (scratch).

### MC-11511 — #1985 sealed: Rust holds the payload key for one export in a stateful native job, 2026-12-13

- Tag: decisions (AskUserQuestion answer in the rtbnative ticket session). Date: 2026-12-13. Related: #1985, MC-11510.

**What the maintainer chose (label verbatim).** "Rust holds key per export". The plan-v1 proposal sent the 32-byte payload key from the page to Rust as a JSON IPC argument once per asset batch, about 5 times per export. The maintainer chose instead to send it once and keep it in a stateful native job for the whole export (the plan's Option J direction). Plan v2 must define the job's key lifetime: when the key arrives, how it is zeroed on every exit (success, failure, cancel, page reload, app restart), and that it is never logged.

### MC-11512 — #1985 covers desktop Tauri as well as Android, 2026-12-13

- Tag: decisions (AskUserQuestion answer in the rtbnative ticket session). Date: 2026-12-13. Related: #1985, MC-11510.

**What the maintainer chose (label verbatim).** "Android and desktop". The native .rtb asset route also serves desktop Tauri exports by path. That needs the path, scope and app-root fences the .bin native route uses. Server and Node exports stay out of scope.

### MC-11513 — #1985: a reload or kill during the native copy keeps today's outcome, 2026-12-13

- Tag: decisions (AskUserQuestion answer in the rtbnative ticket session). Date: 2026-12-13. Related: #1985, MC-2621.

**What the maintainer chose (label verbatim).** "Keep today's behaviour (Recommended)". A partial .rtb left in Downloads by a reload or kill during the asset copy gets no new notice and no cleanup; readers refuse it as damaged, as they do a partial page-route file today.

### MC-11514 — #1985 stop rule: ship whatever is measurably faster than today, 2026-12-13

- Tag: decisions (AskUserQuestion answer in the rtbnative ticket session). Date: 2026-12-13. Related: #1985, MC-11510.

**What the maintainer chose (label verbatim).** "Ship if faster at all". The stage 1 bench bars and the about 30 s device target are soft. If a bar is missed, or sealed export ends up slower than plain, the session ships what is measurably faster than today's page route without asking. A route that is not faster than today stays off.

### MC-11515 — #1985 orchestrator rulings on the remaining grilling items, 2026-12-13

- Tag: rulings (session rtbnative, from grill1 recommendations; no new product trade-off). Date: 2026-12-13. Related: #1985, MC-791, MC-2621, MC-3076.

A native-route failure after bytes were written uses the page route's existing failed-export notice and file-kept wording, with no new strings. Cancel and progress move per asset batch, and the batch size is lowered if the device cancel lag exceeds about 2 s. A native refusal before any byte is written falls back to the page route silently. A concurrent .bin job keeps today's busy behaviour unchanged.

### MC-11516 — #1985 sealed key: handed to Rust inside prepareSeal, zeroing best-effort, no idle timeout, 2026-12-13

- Tag: decisions (three AskUserQuestion answers in the rtbnative ticket session). Date: 2026-12-13. Related: #1985, MC-11511, MC-11513.

**What the maintainer chose (labels verbatim).**
- "Hand over in prepareSeal (Recommended)". The page gives the raw payload key to the native job inside `prepareSeal`, before the save dialog. Rust holds it while the picker is open, and a picker cancel disposes the job. The page's raw-key lifetime is unchanged, and no WebCrypto key becomes extractable.
- "Accept best-effort (Recommended)". Rust zeroes its key copy and the boxed AES key schedule on every exit. Stack temporaries inside ring, Tauri's IPC request buffer and the WebView's JSON string are not zeroable; they are a known limitation, of the same class as the page-held key today.
- "No timeout (Recommended)". An orphan job (the page died without reloading) keeps the key until the next page boot, the next export or process exit. There is no idle timer.

### MC-11517 — #1985 stop race: a parked disposer wipes the job when a stop cannot take the lock, 2026-12-13

- Tag: decisions (AskUserQuestion answer at the second Gate 1 reject, rtbnative ticket session). Date: 2026-12-13. Related: #1985, MC-11516.

**What the maintainer chose (label verbatim).** "Fix with disposer (Recommended)". Gate 1 round 2 found a lost stop. If `abort` or `boot` arrives during an in-flight call's last write slice, the call ends normally, and a sealed job keeps its key after the reload that should have disposed it. The fix: when a stop cannot take the job lock, Rust parks a waiter thread. That thread disposes the job and zeroes the key as soon as the in-flight call releases the lock, and only if the job predates the stop. The maintainer was offered the simplification of accepting the residual and declined it. Also recorded from the same round: Tauri `.rtb` export offers no Cancel today (`exportShell.ts`, "Cancel is offered on the web only"), so the native stop path serves reload and failure only.
### MC-11518 — #1985 stop race: take/return job ownership replaces the parked waiter (amends MC-11517), 2026-12-13

- Tag: decisions (AskUserQuestion answer after the senior-advisor challenge rtbn-sa2, rtbnative ticket session). Date: 2026-12-13. Related: #1985, MC-11517. Amends MC-11517's mechanism; its outcome stands.

**What the maintainer chose (label verbatim).** "Use take/return (Recommended)". Each native job call takes the job out of its slot under the mutex, works without holding the lock, and hands the job back under the mutex. The lock is never held across I/O, a provider call or a drop. A stop that finds the job idle disposes it; a stop that finds it busy marks it, and the returning call disposes the job and wipes the key as soon as it hands back. Only a job that predates the stop is affected. No waiter thread exists. If a Gate 1 delta review substantively rejects this shape, the build falls back to plan v4's reviewed waiter with its five editorial fixes.

### MC-11519 — #1985 sealed native route kept on corrected facts, 2026-12-13

- Tag: decisions (AskUserQuestion security-choice confirmation after rtbn-sa2). Date: 2026-12-13. Related: #1985, MC-11510, MC-11511, MC-11516.

**Corrected premise.** The app seals with WebCrypto wherever `crypto.subtle` exists (`selectSealedAead` in aeadClient.ts), measured at about 1.8 ms/MiB on a Note 9 (Agents/Findings-2026-12-11-1634-stage-bench.md). The 74.6 ms/MiB noble figure applies only to pages without `crypto.subtle`, such as a plain-HTTP LAN page. Rust sealing therefore saves under 1 s, and the sealed gain is the same asset-transport gain as plain. Today the app holds the raw payload key only inside `prepareSeal`, zeroes it, and keeps a non-extractable WebCrypto key afterwards. MC-11516's "same class as the page-held key today" holds only for the noble case.

**What the maintainer chose (label verbatim).** "Keep sealed native (Recommended)". MC-11510, MC-11511 and MC-11516 stand. The accepted added exposure is memory-forensic: a base64 key string in the page heap that cannot be zeroed, the IPC message, Tauri's request buffer, and the Rust copy for the picker and the whole export. Do not cite 74.6 ms/MiB as the sealed baseline for the app on Android or desktop.
### MC-11580 — #1985 the Windows measurement stands for macOS and Linux desktop, 2026-12-13

- Tag: decisions (AskUserQuestion answer after Gate 2 delta rtbn-g2b, rtbnative ticket session). Date: 2026-12-13. Related: #1985, MC-11512, MC-11514.

**What the maintainer chose (label verbatim).** "Windows stands (Recommended)". The route table keeps one desktop cell per mode for every desktop OS, as plan v5 defines it. The Windows P1/P2 measurement turns the desktop plain and sealed cells on for macOS and Linux too. Native measured 5.1-5.9 s against page 8.8-10.1 s for a 368 MB backup. Gate 2 found by source reading that the route works on those OSes: a raw IPC body over the custom protocol, the not-raw base64 fallback, and a count mismatch that fails loudly with the file kept. Gate 2 found no mechanism that would make it slower there. macOS and Linux remain unmeasured, and the PR body says so.

### MC-11581 — #1985 S4 rulings: not-raw fallback in this PR, D6b reported unmet, 2026-12-13

- Tag: decisions (orchestrator rulings, rtbnative ticket session). Date: 2026-12-13. Related: #1985, MC-11513, MC-11515.

- Gate 2 F3 (the desktop put_raw had no base64 fallback) is fixed in this PR rather than kept as a limitation. A put refused with `not-raw:`, which Rust answers before touching the job, is resent through rtb_native_put_b64, and the rest of that export's pieces go as base64. The existing desktop transports already handle the same case this way. The memory lasts for one export, not for the page.
- D6b (a stop inside one 256 MiB entry) is reported unmet under the plan's attempt rule: 5 device attempts and 3 valid desktop attempts. Each time, the copy finished before the reloaded page's rtb_native_boot posted its stop. The in-slice stop is covered by the Rust test R12a, not by a device row. Every interrupt row showed the job disposed and the next export completing. Every interrupted file but one was refused by every reader. The exception is a desktop reload that landed during finish: Rust completed the file, and it verifies as a complete archive. The 400 ms figure in the stage notes was wrong; do not cite it.
