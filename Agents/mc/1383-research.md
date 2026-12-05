# MC entries, #1383 Lore Plus research, 2026-12-05 (block 8070..8079)

Source for all entries: the #1383 research session's AskUserQuestion answers of 2026-12-05, and `Agents/stages/1383/RESEARCH.md` in the same PR. MC-8076..8079 are unused, held for #1383.

### MC-8070 — #1383: Lore Plus becomes a semantic recall add-on, not a replacement for key matching, 2026-12-05

The maintainer chose the recommended direction among four options (semantic recall add-on, faithful revival of upstream's 2023 embedding matcher, layered lore index, cleanup only). Key matching and every decorator keep working as they do. Lore Plus adds entries chosen by meaning (lexical BM25 plus dense similarity) after the budget cut, building on ChroMemory's lore-recall step and its reserved dense-ranking slot. No implementation before the stage tickets are scheduled. Confidence: high (maintainer answer).

### MC-8071 — #1383: the existing `lorePlus` character flag is the switch, 2026-12-05

The maintainer chose to reuse the upstream `character.lorePlus` boolean (exported in `.bin` and in `extensions.risuai.lorePlus`) as the real switch, rather than a new fork setting. Consequences named in the question and accepted: the editor fields the flag hides today become visible again, and a card imported with the flag on starts using Lore Plus in this fork. The field keeps its upstream shape and round-trips unchanged. Confidence: high (maintainer answer).

### MC-8072 — #1383: on the phone, Lore Plus uses a remote embedding provider and falls back to lexical with a notice, 2026-12-05

The maintainer chose the recommended Android behaviour: dense ranking on the phone needs a remote embedding provider (custom URL, OpenAI or Voyage), matching ChroMemory's existing refusal of local models on phones. With none set, Lore Plus runs lexical-only and the settings say so. A local model may still run on PC. An offline on-device path was not chosen. Confidence: high (maintainer answer).

### MC-8073 — #1383: Lore Plus works whatever memory engine is selected, 2026-12-05

The maintainer chose engine independence: the recall step leaves the ChroMemory-only gate and runs under any memory engine (or none), reusing ChroMemory's lore index and ranking code. How the existing ChroMemory "search lore" setting relates to `lorePlus` stays open for Stage 1 (RESEARCH.md Q1). Confidence: high (maintainer answer).

### MC-8074 — #1383: Lore Plus vectors live only in a fork-local, rebuildable cache; `loreCache` is never written, 2026-12-05

Persisted-format ruling: entry embedding vectors are cached fork-locally, keyed by entry content and embedding model, and rebuilt when missing or stale. They are never written into the upstream `loreBook.loreCache` field, which keeps round-tripping untouched, so cards and `.bin` exports do not grow. Confidence: high (maintainer answer).

### MC-8075 — #1383: Lore Plus fills only unused lore budget, up to a per-character pick cap (default 3), 2026-12-05

The maintainer chose the recommended budget rule: semantic picks use only the budget the key scan left unused, up to a per-character pick cap (default 3) and the existing recall token cap. Key-matched lore is never displaced. A reserved budget share was not chosen. Confidence: high (maintainer answer); the default of 3 was the value proposed in the question.
