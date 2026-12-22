# MC entries from pickname (#2718, guard pick --name exit 4 on the Open picker list)

Block MC-15290..MC-15299 (lane A). Lane A folds this file into Maintainer-Context.

### MC-15290 — A protected picker node with empty bounds is dropped at pick time; an inverted rect stays malformed, 2026-12-22

Kind: product ruling

- Tag: orchestrator decision under the maintainer's 2026-12-22 guard rulings (honest-agent guard for the empty-playground Note 9s; do not harden or weaken PICK-LOCK or the protected-node checks). Related: #2718, MC-14172, MC-14177, MC-14179.
- Cause (measured on Note 9 phone 1 through the guard, the same screen failing on the unfixed guard and passing on the fixed one): the Open-document picker's dump lists `container_save` with bounds `[0,0][0,0]`. `pnrRects` read that as a malformed protected-node answer, so every `pick --name` there exited 4. The save sheet and tree picker give it real bounds, which is why `pick --id android:id/button1` worked in the same run.
- Rule: a protected node whose rect has no area covers no pixel, so no locate can overlap it. `pnrRects` drops it and records the remaining rects. A rect with `r < l` or `b < t`, an unclean status, or more than 64 real rects still returns null (pick error 4, no lock). Nothing else about the gesture-time overlap check, the stored-record check or PICK-LOCK changes.
