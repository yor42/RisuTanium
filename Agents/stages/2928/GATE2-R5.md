[EDITORIAL]

# Gate 2, round 5: F1 and the new README lines (#2928)

## Summary

- F1 is closed.
- One README sentence is wrong: "`import` brings Home back". One more is incomplete. Both are wording fixes and need no further review round.
- The other new README lines are right.

Snapshot: HEAD `388322221` plus the uncommitted tree. The three hashes of `SHA256-r8.txt` match. I took it from you that the other files are unchanged since round 4 and did not hash them again.

## F1: closed

- `risutl` is in `UNTYPED_ON_ANDROID`, and in the Android row and the desktop row of the test.
- Run: the three test files, 65 of 65 pass. My own probe from round 4, which failed on the old code, now passes: `.risutl` is asked for as `application/octet-stream`.
- `vtt` as a known limitation in the PR text: agreed.

## README findings

### E1 EDITORIAL: "`import` brings Home back" is not true when a chat was open

- **From source:** the last open chat is remembered in the page's local storage (`risutanium.character.last`). No import code clears it, and it is not among the settings an `.rtb` carries. `import` ends with a page reload, and the start-up then opens that chat again if the restored data has the same character. That is the normal case for a backup of the same test app.
- **The phone run does not show otherwise:** all three imports (S5, S6, S7) started from Home. No import from an open chat was run.
- **Effect:** an agent with a chat open runs `import`, then `check`, gets 6 `not-home`, and does not know why. Nothing is lost.
- **Correction:** replace the last two sentences of that point with:
  "The app can reopen its last chat, also after an `import`, and `check` then says 6 `not-home`. A person then goes to Home."
- The heading of the point can say "`done` from `start` or `import`".

### E2 EDITORIAL: `import` needs the last used place too

- "`save` also needs the test folder to be the last place Android's save screen showed" is right, but `import` needs the same for the file screen. With no last place, Android's file screen opens on "Recent" (Android 16 source), and the guard then refuses it with 6 `picker`.
- **Correction:** "`save` and `import` also need the test folder to be the last place Android's file screens showed; `grant` sees to that."

### Lines checked and right

| Line | Basis |
|---|---|
| No `start` between `save` and another `save` or `import` | phone rows S4 and S5; guard source |
| Welcome steps and the new Settings screen by hand, off by default, under Accessibility | app source; first phone run |
| `grant` makes the test folder the last place | phone rows S1 and S2: the first save after a fresh `grant` worked. Seen on Android 10 only |
| `done` from `start` does not mean Home | phone rows 31 and 32 |
| Every `import` drops the folder access; `grant` before `workspace` | MC-16445; phone row 33 fits, though that run did not separate the causes |
| `file` in `save`: `rm`, then again | guard source; phone row 27. If `rm` also says 4, the row's "Others" applies |
| `picker` in `save --format rtb`: older build | first phone run |

Leaving out the timing case is fine: the table's "`start` once" covers it.

My round 4 advice to run `start` a second time to reach Home was rightly left out. It is not confirmed on a device.

## Maintainer questions

None.

## Run against read

**Run:** the three app test files and the `.risutl` probe. **Only read:** the README diff, the guard, the app's last-chat and reload code, Android's public source, the phone report and one of its screenshots. **Not checked:** any device, `pnpm check`, CI.

## Artifacts

`%TEMP%/risu-tf-review10/`: `r5-app.log`, `r5-risutl.log`, an empty `r7/`. One stalled `python` process of my own was stopped. No repository file, git state or device was changed.
