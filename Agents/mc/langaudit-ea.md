# MC entries · langaudit-ea (block 11550-11559)

## MC-11550 · 2026-12-13 · #1995 slice (b) East Asian locales
Decision (session, within the approved ticket): East Asian review proceeds by exposure class, one PR per class, with the inventory and per-class decisions in `docs/workflow/ui-copy-coverage-inventory-eastasian.md`. Class E1 (`errors.*`, 122 paths) is PR 1. The remaining 26,108 pairs are queued, not reviewed. Retained cells are "read against English", not call-site verified, where a translator pass left no per-key record. Confidence: medium.

## MC-11551 · 2026-12-13 · coldStorageChatLoadFailed quotes the real button label
Maintainer ruling relayed by lane A: the English warning must quote the button label "Clean Unused Archived Data and Assets" (`cleanColdStorage`), not "clean cold storage". The ruling authorizes this one English string only. `en.ts` `errors.coldStorageChatLoadFailed` now quotes the label. ko, ja, cn and zh-Hant already quote their own `cleanColdStorage` label since #1998; de, es and vi are for the original #1995 session. A search of `en.ts` and `src` found no other string that quotes the cleanup action as "clean cold storage". Confidence: high (source grep).
