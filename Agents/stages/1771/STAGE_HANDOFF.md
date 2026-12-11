# Stage handoff #1771 (survey, single stage)

- Completed: read-only survey; PR closes #1771. Document: `Agents/Findings-2026-12-11-1771-toblob-survey.md`; MC-10560 in `Agents/mc/1771.md`.
- Decision: only two `toBlob` callers (A1 characterMetaThumb, owned by #1767; A2 portraitDisplay webp, unmeasured). Follow-ups T1, T2, optional T3 and a hygiene note are proposed, not filed.
- Changed files: the three documents above; no application code.
- Tests: none (documentation only; CI skips these paths).
- Unresolved: A2's webp `toBlob` cost needs a Note 9 measurement (T1); `lossyCompression.ts` quality 75 is a compat question; the investigator's report could not be written to %TEMP% (Write refused) and was returned as text.
- Next stage: none unless the maintainer picks T1; start only after asking.
