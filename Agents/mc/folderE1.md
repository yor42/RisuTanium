# MC entries from folderE1 (#2676, access-manager stage E1: native auto-create counter)

Block MC-15190..MC-15199 (lane A). Lane A folds this file into Maintainer-Context.

### MC-15190 — An auto-create that carries a file mode is refused, 2026-12-22

Kind: product ruling

- Tag: maintainer answer (AskUserQuestion, recommended option; security enforcement). Related: #2676, #2636, MC-12923, MC-12926, MC-14941.
- Asked: native code refuses runnable file names for card-free auto-creates (MC-12923), but a native create can also carry a file mode such as 0o755, which makes an executable file on Linux or macOS without a card. Assistant creates never send a mode; only Undo restore does. Offered "Refuse any mode (Recommended)", "Refuse execute bits only", "Name rule only (as designed)", "Not in this ticket, build later". Answer: **Refuse any mode.** A `folder_write` with `auto: true` that carries a `mode` answers `invalid` natively, with no I/O and no count spent; the call can still go through the usual card.
