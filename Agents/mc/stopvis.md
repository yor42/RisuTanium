### MC-14845 — Stop-hidden-by-question (#2560), 2026-12-22: the tool-approval card of a Utility run offers Stop reply

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-22: "Yes, Stop reply on tool approval only", recommended). Date: 2026-12-22. Sweep ref: none.
- Decided: the tool-approval card of a Utility (Iris) run carries a Stop reply button. It stops the whole reply, denies that call and grants nothing; Back and Deny stay deny and the run goes on. The run owner supplies the stop (`toolLoop.onStop`, read from the root so a sub-task's card offers it); a run with no owner stop, such as plain chat, shows no button.
- Related: `MC-14561`, `MC-14562`.

### MC-14846 — Stop-hidden-by-question (#2560), 2026-12-22: the token-cap and delete-oldest questions get no Stop button

Kind: product ruling

- Tag: decisions (derived from source and the answer to MC-14845). Date: 2026-12-22. Sweep ref: none.
- Decided: the in-run token-cap question already stops the run on No and its pre-send form sends nothing; the delete-oldest question is asked before any reply exists. Neither hides a running reply's Stop, so neither gets a third button.
- Related: `MC-14845`.
