# MC entries from #2607 (Node always-on S3b-1a)

Block MC-15310..15319 (lane A assignment). Lane A folds these into Maintainer-Context (MC-3044).

## MC-15310 (2026-12-22): schedule tool switches show only with an assistant

Kind: product ruling

The schedule card's tool switches ("May use tools", "File operations", "If a step isn't allowed") show only for a scheduled run in a Utility conversation that has an assistant. A conversation with no assistant shows none of them, and saving there writes neither the members nor an arm `auth`. Asked as QS-1a of the S3b-1a plan; the maintainer chose the recommended option.

## MC-15311 (2026-12-22): a tools-marked run can be made tool-free on a host without tools

Kind: product ruling

A scheduled run marked "May use tools" that reaches a host without tools (Tauri desktop, Android, e.g. through a `.rtb` restore) is skipped there at every slot. On such a host the card shows one "Use tools" switch for that run only: shown on, and editable only to off. Turning it off and saving removes `tools` (and the arm `auth`), so the run runs tool-free there. The card never offers turning tools on where no tools run. Asked as MQ-1 at Gate 1 r1 of the S3b-1a plan; the maintainer chose to include it in this PR.
