### MC-11730 — #2024: an empty chat `alt` encodes like an absent one by design, not a defect, 2026-12-13

- Tag: ticket-session finding in #2024 (not a maintainer decision). Related: MC-350. Gate 2: opus-reviewer, report `altempty-g2`, verdict ACCEPT.

**Finding.** `chat.ts` takes a well-formed `alt` (the empty list included) out of the core and emits units only when it is non-empty, so `alt: []` reads back as no `alt` field. No reader, export path or plugin bridge treats `[]` differently from absent (`exportAlternatives`, `chatAltBridge`, `chatTree`, `exportBranches`, `scoped.ts`). The codec is unchanged; `codecChatAlt.test.ts` carries the round trip as a compatibility guard. #2024 is proposed for closing as not a defect.
