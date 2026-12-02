### MC-6970 — #1223, 2026-12-02: the dead .rtb side pre-check is removed and an unreadable side entry no longer fails verify

Maintainer, 2026-12-02, via lane A (AskUserQuestion). Option A of #1223: delete the side pre-check from `verifyRtb`. An unreadable side entry no longer gives `could-not-read` in verify; it surfaces in restore pass 1 as `malformed` with that side's store untouched. Small and large backups now behave the same. Option B (making the check mean something) is not built.
