# MC entries, #1508 send-path token counts, 2026-12-07 (block 9030..9039)

Source: the #1508 ticket session's AskUserQuestion answer of 2026-12-07 on the second half of finding F6 (`Agents/Findings-2026-12-07-bottleneck-hunt.md`).

### MC-9030 — #1508: first-send HypaV3 summary embeddings stay on the send path, 2026-12-07

#1508 ships only the token-count cache. The first send on a HypaV3 chat whose summaries have no cached embeddings still embeds them before the request (on the PC calibration fixture 3.2 s and 19 embedding calls for 808 summaries; later sends make the 3 query-embedding calls). Nothing embeds in the background on chat open or right after a summary is written, so no embedding API call happens without a send. Chosen over embedding uncached summaries in the background when a HypaV3 chat opens (spends embedding API calls without a send) and over embedding each new summary right after it is created (does not help imported chats). The once-per-chat first-send cost is a leftover of #1508. Confidence: high (maintainer answer, the session's recommended option).
