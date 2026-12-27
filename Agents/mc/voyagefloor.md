Block MC-17040..17049. #2682, the Voyage Context 4 lore floor.

### MC-17040 — The Voyage Context 4 lore floor is measured now, and the maintainer runs the script with their own key, 2026-12-27

Kind: product ruling

- Tag: decision (maintainer answer to lane A via AskUserQuestion, 2026-12-27: "Measure it, I run the script"). Date: 2026-12-27.
- Decided: the session writes and tests the measuring script; the maintainer runs it with their own Voyage key and hands back only the numbers. No session reads, asks for, stores or uses the key.
- Derived, not asked: the set and script of MC-8128 and MC-8771 were kept only in a temporary folder on another PC. A new synthetic set is committed in `Agents/Tools/lore-floor/`, and Voyage Context 3 (recorded floor 0.39) is measured with it as the link to the older numbers.
- Related: `MC-8128`, `MC-8771`, `MC-14916`.
