### MC-16560 — #2786: a self-hosted server without a paired runner has no Iris, 2026-12-25

Kind: product ruling

Maintainer ruling (2026-12-25, AskUserQuestion, lane A). Since 0.1.4, Iris needs a paired schedule runner on a self-hosted server; without one it is not available, and its old history is kept. This stays as it is. #2786 is closed.

### MC-16561 — #2848: the limit for Lua scripts of a card stays, 2026-12-25

Kind: product ruling

Maintainer ruling (2026-12-25, AskUserQuestion, lane A). The question said that a card with more than 8 Lua scripts does not lose its script variables, because the limit grows with the card's script count. Variables are lost only when several cards or group members together use more than 8 different scripts, or when a script that has not run lately is dropped while another is edited; upstream loses them in these cases too. No change is made. #2848 is closed.

### MC-16562 — The README names no latest version, 2026-12-25

Kind: product ruling

Maintainer ruling (2026-12-25, in chat, lane A): "how about we remove latest version mention from readme altogether?" `README.md` links the releases page and does not say which version is the latest.

### MC-16563 — Conditional follow-ups whose trigger was not shown are closed, 2026-12-25

Kind: product ruling

Maintainer ruling (2026-12-25, in chat, lane A): "you can close the issues that is completed or was never reproduced." Closed on it: #2377 and #2194 as completed, #2521 and #2522 as not planned. The hang of #2522 was not seen in the phone runs. For #2521 the time spent on per-file saves was not measured separately. Both can be reopened if the problem appears.

### MC-16564 — Gaps found in the old roadmap are filed as issues, 2026-12-25

Kind: product ruling

Maintainer ruling (2026-12-25, AskUserQuestion, lane A): file #2957 (card styles load from the web), #2958 (Back in a phone browser), #2959 (arrow keys in the character grid), #2960 (Playground changes the memory settings), #2961 (memory copies of kept rerolls) and #2962 (module icons). Filing is not an approval of a particular solution; #2957 starts with a compatibility decision.
