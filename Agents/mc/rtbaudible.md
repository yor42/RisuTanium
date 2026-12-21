# MC entries from rtbaudible (#2396 option D)

Block MC-14140..MC-14149 (named in lane A's staging brief, 2026-12-20). Lane A folds these into Maintainer-Context.

### MC-14140 — Android backup restore plays the keep-alive tone for its whole length, 2026-12-20

Kind: product ruling

**Maintainer ruling** (AskUserQuestion, 2026-12-20): build option D; holding audio focus for the length of a restore is accepted. A bounded exception to MC-260 item 3 (tone is web-only) for busy kind `backupLoad` only; `App.svelte` and every other busy kind are unchanged. Probe P6 measured about 18 to 21 MiB/s hidden with the tone against 0 after about 70 s without it.

### MC-14141 — The tone follows the busy kind, so every backup load on Android plays it, 2026-12-21

Kind: product ruling

**Session decision under MC-14140** (Gate 1 finding 1). The tone is tied to the `backupLoad` busy entry, the same place as the restore token and the screen hold, so it stops on every outcome through `end()`. That kind is also taken by the `.bin` and store restores, so those play it too; only `.rtb` was measured. The tone never changes the entry, token or screen hold when it fails (autoplay refused, no audio support): the restore goes on untoned.

### MC-14142 — No retry after an OS pause; hidden line unchanged, 2026-12-21

Kind: product ruling

**Session decision under MC-14140** (Gate 1 plan, both questions left at the recommended default). When the OS or another app pauses the element, the tone is not restarted: a retry would take permanent audio focus back from audio the user started. The restore then behaves as shipped by MC-14020 to MC-14023. The hidden-state line ("Progress may pause until you return to the app.") stays: it is true when the tone is blocked and a hedge, not false, when it works (progress runs slowed, the card counter is frozen while hidden). No `en.ts` or locale change. The maintainer may redirect either default.

### MC-14143 — Restores started hidden or at boot stay untoned; follow-up, 2026-12-21

Kind: scope cut

Decided only to bound this ticket (maintainer, 2026-12-20): a restore begun while hidden or from boot or an opened file, where autoplay or the foreground-service start rule may refuse, is not part of #2396 option D. The rejection is handled, the restore proceeds untoned. Deferred part: making those entries audible (and an optional one-shot retry of `play()` on return to visible). Follow-up issue: #2430.
