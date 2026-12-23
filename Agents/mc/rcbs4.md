### MC-15820 — RapidCBS S4 (#2814), 2026-12-24: the T33 prompt column and the T35 runVar half move to S5

Kind: scope cut

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-24: "Move to S5", recommended). Date: 2026-12-24. Sweep ref: none.
- Decided: S4 runs the T33 whole-table differential in display and display-script options and the display half of T35. The T33 prompt-options column and the T35 `runVar` (prompt-write) half move to S5 (#2815), whose acceptance now includes both (comments on #2814 and #2815). Reason: S4 builds only the display path, so in S4 every prompt write refuses and those checks would pass without testing anything. "Keep in S4, run them host-direct" was not chosen.
- Deferred part and follow-up: the two checks above, in #2815. As a scope cut this binds only S4.
- Related: `MC-15701`, #2814, #2815, `Agents/stages/2794/DESIGN.md` (S4, Required tests T33, T35).

### MC-15821 — RapidCBS S4 (#2814), 2026-12-24: assembled no-argument getglobalvar is a recorded Tier C limitation

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-24: "Accept as Tier C", recommended). Date: 2026-12-24. Sweep ref: none.
- Decided: a no-argument `{{getglobalvar}}` that a card builds while rendering (braces from char codes, or a name from a temp variable, for example inside `#each`) renders `null` on the RapidCBS engine and keeps the tag as written on the JS parser. This is accepted as a recorded Tier C limitation under MC-15780's terms: display output only, in the opt-in experiment, no effect on save format, commit order or fallback. Written-out forms (`{{getglobalvar}}`, `{#getglobalvar}}`, `{{get_global_var}}`) are routed to JS by the Tier B denied-name row (`DENIED_NAMES`, found by the T33 whole-table differential). The case is added to the upstream request draft in `Agents/stages/2794/DESIGN.md` (MC-15781). "Apply kill rule 1" and "hold S4 for an SDK fix" were not chosen.
- Why it needed a ruling: S4 code cannot catch the assembled form. The engine makes no host callback for it and its output holds no tag, so it fired the MC-15780 reopen trigger and MC-15708 kill rule 1 (Gate 2 r1 F1).
- Reopen: as MC-15780; also if a real card is seen relying on the kept tag.
- Related: `MC-15708`, `MC-15780`, `MC-15781`, `MC-15782`, `MC-15783`, #2814.